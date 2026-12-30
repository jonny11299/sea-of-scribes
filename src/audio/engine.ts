/**
 * The Synth Engine: a waveform synth and a three-slot sampler on Web Audio. A slot holds one sample, or a
 * multi-sample instrument whose notes each play the nearest recorded note (two recordings mixed by Blend).
 *
 *   wave:    oscillator (← modulator) ┐        ┌→ filter (← filter env) → wet ┐
 *   sampler: slot 1 ─ slot 2 ─ slot 3 ┴→ mix ─┤                              ├→ amp env → velocity → synth level ┐
 *                                             └→ dry ────────────────────────┘                                  → effects → limiter → master
 *
 * Every voice has its filter and filter envelope running; the filter switch only crossfades between the wet
 * and dry paths. So the filter can be set up while off, and switching it on is heard at once, on notes
 * already sounding too.
 *
 * The modulator (waveform synth only) is a second oscillator per note. FM drives the main oscillator's
 * frequency; AM drives a gain right after it. It too runs all the time, and its switch only opens or closes it.
 *
 * Both synths have the same voicing: poly (1–16 voices, oldest stolen) or mono, legato, glide.
 *
 * Notes may be scheduled ahead (`t` in context seconds), but calls must come in time order: mono, legato and
 * glide follow the order notes arrive in. Envelope settings are read when a note starts or is released;
 * levels, filter settings and the filter switch also change notes already sounding.
 */
import { audio } from './context';
import type { DecodedSample } from './aiff';
import { FxChain } from './fxChain';
import { blendGains, zoneFor, type LoadedMulti } from './instruments';
import { DRUM_LOW } from '../engine/drums';
import {
	DRUM_PAD_COUNT,
	ENV_CURVE,
	ENV_OCTAVES,
	FM_MAX_INDEX,
	MAX_VOICES,
	SAMPLE_CENTER,
	TIME_MIN,
	filterQ,
	midiToHz,
	type Env,
	type Filter,
	type Mod,
	type Patch,
	type SynthId
} from './patch';

const STEAL_S = 0.006;
const SWITCH_S = 0.01;
const SYNTHS: SynthId[] = ['wave', 'sampler'];
/** The most drum hits sounding at once in one part. */
const DRUM_VOICES = 32;

export interface LoadedSample {
	buffer: AudioBuffer;
	/** Sustain loop in seconds. */
	loop?: { start: number; end: number };
	decoded: DecodedSample;
}

/** What the envelope displays need to draw a moving dot per sounding note. Times in context seconds. */
export interface VoiceView {
	synth: SynthId;
	key: number;
	start: number;
	release: number | null;
	amp: Env;
	filter: Env;
	/** The modulator's envelope; only the waveform synth has one. */
	mod: Env | null;
}

type Param = AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };

/** Freezes a parameter at its value at `t`, dropping everything scheduled after. */
function hold(p: Param, t: number) {
	if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
	else {
		p.cancelScheduledValues(t);
		p.setValueAtTime(p.value, t);
	}
}

/** Attack (linear) then decay to sustain (exponential). From zero, or from wherever it is (retrigger). */
function envAttack(p: Param, e: Env, t: number, fromZero: boolean) {
	hold(p, t);
	if (fromZero) p.setValueAtTime(0, t);
	const a = Math.max(e.a, TIME_MIN) / 1000;
	p.linearRampToValueAtTime(1, t + a);
	p.setTargetAtTime(e.s, t + a, Math.max(e.d, TIME_MIN) / 1000 / ENV_CURVE);
}

function envRelease(p: Param, e: Env, t: number) {
	hold(p, t);
	p.setTargetAtTime(0, t, Math.max(e.r, TIME_MIN) / 1000 / ENV_CURVE);
}

export function velocityGain(vel: number): number {
	return Math.pow(Math.min(127, Math.max(1, vel)) / 127, 1.5);
}

/** A sound source whose pitch follows the voice's note: an oscillator, or a sample played at a rate. */
interface Pitched {
	param: Param;
	value: (key: number) => number;
}

/**
 * One note's modulator.
 *
 *   base ───────────────┐
 *   envelope → envGain ─┴→ clamp 0–1 = amount ─→ (sets depth's gain)
 *   osc → depth ─┬→ hz → ratio → fm → main oscillator's frequency
 *                └→ ½ ┐
 *   amount → −½ ──────┴→ am → level's gain (at rest 1)
 *
 * FM: the swing is index × modulator frequency, so a sound keeps its character across the keyboard. AM: the
 * level swings between 1 and 1 − amount, so it never gets louder than the plain oscillator.
 */
class Modulator {
	readonly osc: OscillatorNode;
	readonly envSource: ConstantSourceNode;
	/** The main oscillator goes through this (AM). */
	readonly level: GainNode;
	/** Hz of the unshifted note; follows the voice's pitch. */
	readonly hz: GainNode;
	readonly sources: AudioScheduledSourceNode[];
	readonly nodes: AudioNode[];
	private readonly base: ConstantSourceNode;
	private readonly envGain: GainNode;
	private readonly ratio: GainNode;
	private readonly fm: GainNode;
	private readonly am: GainNode;

	constructor(
		ctx: AudioContext,
		carrier: OscillatorNode,
		key: number,
		cents: number,
		m: Mod,
		t: number
	) {
		this.osc = new OscillatorNode(ctx, {
			type: m.wave,
			frequency: midiToHz(key),
			detune: cents + m.pitch * 100
		});
		this.envSource = new ConstantSourceNode(ctx, { offset: 0 });
		this.base = new ConstantSourceNode(ctx, { offset: m.amount });
		this.envGain = new GainNode(ctx, { gain: m.envAmount });
		// The curve spans −1…1: nothing below zero, straight up to 1, and 1 beyond.
		const clamp = new WaveShaperNode(ctx, { curve: new Float32Array([0, 0, 1]) });
		const depth = new GainNode(ctx, { gain: 0 });
		this.hz = new GainNode(ctx, { gain: midiToHz(key) });
		this.ratio = new GainNode(ctx, { gain: fmRatio(m) });
		this.fm = new GainNode(ctx, { gain: m.on && m.type === 'fm' ? 1 : 0 });
		this.am = new GainNode(ctx, { gain: m.on && m.type === 'am' ? 1 : 0 });
		this.level = new GainNode(ctx, { gain: 1 });
		const half = new GainNode(ctx, { gain: 0.5 });
		const minusHalf = new GainNode(ctx, { gain: -0.5 });

		this.base.connect(clamp);
		this.envSource.connect(this.envGain).connect(clamp);
		clamp.connect(depth.gain);
		this.osc.connect(depth);
		depth.connect(this.hz).connect(this.ratio).connect(this.fm).connect(carrier.frequency);
		depth.connect(half).connect(this.am);
		clamp.connect(minusHalf).connect(this.am);
		this.am.connect(this.level.gain);

		this.sources = [this.osc, this.envSource, this.base];
		for (const s of this.sources) s.start(t);
		this.nodes = [
			...this.sources,
			this.envGain,
			clamp,
			depth,
			this.hz,
			this.ratio,
			this.fm,
			this.am,
			half,
			minusHalf
		];
	}

	/** Applies changed settings to the sounding note. `cents` is the main oscillator's detune. */
	update(m: Mod, cents: number, glideTo: (p: AudioParam, v: number, tc?: number) => void) {
		if (this.osc.type !== m.wave) this.osc.type = m.wave;
		glideTo(this.osc.detune, cents + m.pitch * 100);
		glideTo(this.ratio.gain, fmRatio(m));
		glideTo(this.base.offset, m.amount);
		glideTo(this.envGain.gain, m.envAmount);
		glideTo(this.fm.gain, m.on && m.type === 'fm' ? 1 : 0, SWITCH_S / 3);
		glideTo(this.am.gain, m.on && m.type === 'am' ? 1 : 0, SWITCH_S / 3);
	}
}

/** Pitch swing at 100% as a multiple of the note's frequency. */
function fmRatio(m: Mod): number {
	return FM_MAX_INDEX * Math.pow(2, m.pitch / 12);
}

class Voice {
	release: number | null = null;
	/** Context time after which it is silent. */
	end = Infinity;
	stopped = false;
	ampEnv: Env;
	filterEnv: Env;
	modEnv: Env | null = null;
	mod?: Modulator;
	readonly sources: AudioScheduledSourceNode[] = [];
	readonly pitched: Pitched[] = [];
	readonly slotGains: GainNode[] = [];
	/** Per slot holding a two-recording instrument: each recording's gain (Blend). */
	readonly layerGains: GainNode[][] = [];
	osc?: OscillatorNode;
	readonly mix: GainNode;
	readonly filter: BiquadFilterNode;
	readonly filterAmount: GainNode;
	readonly filterEnvSource: ConstantSourceNode;
	readonly wet: GainNode;
	readonly dry: GainNode;
	readonly amp: GainNode;
	readonly vel: GainNode;
	private readonly nodes: AudioNode[] = [];

	constructor(
		readonly ctx: AudioContext,
		readonly synth: SynthId,
		public key: number,
		velocity: number,
		readonly start: number,
		f: Filter,
		ampEnv: Env,
		out: AudioNode
	) {
		this.ampEnv = { ...ampEnv };
		this.filterEnv = { ...f.env };
		this.mix = new GainNode(ctx);
		this.filter = new BiquadFilterNode(ctx, {
			type: f.type,
			frequency: f.cutoff,
			Q: filterQ(f.type, f.res)
		});
		this.filterEnvSource = new ConstantSourceNode(ctx, { offset: 0 });
		this.filterAmount = new GainNode(ctx, { gain: f.amount * ENV_OCTAVES * 1200 });
		this.wet = new GainNode(ctx, { gain: f.on ? 1 : 0 });
		this.dry = new GainNode(ctx, { gain: f.on ? 0 : 1 });
		this.amp = new GainNode(ctx, { gain: 0 });
		this.vel = new GainNode(ctx, { gain: velocityGain(velocity) });

		this.filterEnvSource.connect(this.filterAmount).connect(this.filter.detune);
		this.mix.connect(this.filter).connect(this.wet).connect(this.amp);
		this.mix.connect(this.dry).connect(this.amp);
		this.amp.connect(this.vel).connect(out);
		this.filterEnvSource.start(start);
		this.sources.push(this.filterEnvSource);
		this.nodes.push(
			this.mix,
			this.filter,
			this.filterEnvSource,
			this.filterAmount,
			this.wet,
			this.dry,
			this.amp,
			this.vel
		);
	}

	addSource(src: AudioScheduledSourceNode, via?: AudioNode) {
		src.connect(via ?? this.mix);
		if (via) via.connect(this.mix);
		this.sources.push(src);
		this.nodes.push(src);
		if (via) this.nodes.push(via);
	}

	/** A multi-sample slot: its recordings, each through its own gain, into the slot's gain. */
	addLayered(out: GainNode, layers: { src: AudioScheduledSourceNode; gain: GainNode }[]) {
		out.connect(this.mix);
		this.nodes.push(out);
		for (const { src, gain } of layers) {
			src.connect(gain).connect(out);
			this.sources.push(src);
			this.nodes.push(src, gain);
		}
	}

	addModulator(mod: Modulator) {
		this.mod = mod;
		this.sources.push(...mod.sources);
		this.nodes.push(...mod.nodes);
		this.pitched.push(
			{ param: mod.osc.frequency, value: midiToHz },
			{ param: mod.hz.gain, value: midiToHz }
		);
	}

	attack(t: number, fromZero: boolean, ampEnv: Env, filterEnv: Env, modEnv: Env | null) {
		this.ampEnv = { ...ampEnv };
		this.filterEnv = { ...filterEnv };
		this.release = null;
		this.end = Infinity;
		envAttack(this.amp.gain, ampEnv, t, fromZero);
		envAttack(this.filterEnvSource.offset, filterEnv, t, fromZero);
		if (this.mod && modEnv) {
			this.modEnv = { ...modEnv };
			envAttack(this.mod.envSource.offset, modEnv, t, fromZero);
		}
	}

	noteOff(t: number) {
		if (this.release !== null) return;
		this.release = t;
		envRelease(this.amp.gain, this.ampEnv, t);
		envRelease(this.filterEnvSource.offset, this.filterEnv, t);
		if (this.mod && this.modEnv) envRelease(this.mod.envSource.offset, this.modEnv, t);
		this.end = t + Math.max(this.ampEnv.r, TIME_MIN) / 1000 + 0.03;
		this.stopLater();
	}

	/** Fast fade for voice stealing. */
	cut(t: number) {
		this.release = t;
		hold(this.amp.gain, t);
		this.amp.gain.linearRampToValueAtTime(0, t + STEAL_S);
		this.end = t + STEAL_S + 0.002;
		this.stopLater();
	}

	private stopLater() {
		const at = this.end;
		const ms = (at - this.ctx.currentTime) * 1000 + 50;
		setTimeout(
			() => {
				if (this.end === at) this.stop();
			},
			Math.max(0, ms)
		);
	}

	stop() {
		if (this.stopped) return;
		this.stopped = true;
		for (const s of this.sources) {
			try {
				s.stop();
			} catch {
				/* not started */
			}
		}
		setTimeout(() => this.nodes.forEach((n) => n.disconnect()), 100);
	}

	/** Moves every pitched source to `key`, sliding over `glideMs` (instant at the minimum). */
	glideTo(key: number, t: number, glideMs: number) {
		this.key = key;
		for (const p of this.pitched) {
			hold(p.param, t);
			if (glideMs > TIME_MIN * 1.5)
				p.param.exponentialRampToValueAtTime(p.value(key), t + glideMs / 1000);
			else p.param.setValueAtTime(p.value(key), t);
		}
	}

	alive(now: number): boolean {
		return !this.stopped && this.end > now;
	}
}

interface MonoState {
	held: { key: number; vel: number }[];
	voice: Voice | null;
}

export class Engine {
	private ctx: AudioContext | null = null;
	private master!: GainNode;
	/** The mixer's pan and level for this instrument, after the sound's own master level. */
	private panner!: StereoPannerNode;
	private fader!: GainNode;
	private mix = { gain: 1, pan: 0 };
	private bus!: Record<SynthId, GainNode>;
	/** The Drum Sampler's output, into the effects like the two synths. */
	private drumBus!: GainNode;
	/** A drum part: notes play the Drum Sampler's pads instead of the two synths. */
	private drums = false;
	/** Each pad's sample, decoded. */
	readonly pads: (AudioBuffer | null)[] = Array.from({ length: DRUM_PAD_COUNT }, () => null);
	private fx: FxChain | null = null;
	/** The song's tempo, for a delay synced to note values. */
	private tempo = 120;
	private voices: Voice[] = [];
	private mono: Record<SynthId, MonoState> = {
		wave: { held: [], voice: null },
		sampler: { held: [], voice: null }
	};
	private lastKey: Record<SynthId, number | null> = { wave: null, sampler: null };
	readonly samples: (LoadedSample | LoadedMulti | null)[] = [null, null, null];

	constructor(public patch: Patch) {}

	/** The context, created on first use (after a click or key press, so it may start). */
	context(): AudioContext {
		if (this.ctx) {
			if (this.ctx.state === 'suspended') void this.ctx.resume();
			return this.ctx;
		}
		const ctx = audio();
		this.ctx = ctx;
		const limiter = new DynamicsCompressorNode(ctx, {
			threshold: -6,
			knee: 6,
			ratio: 12,
			attack: 0.003,
			release: 0.15
		});
		this.master = new GainNode(ctx, { gain: this.patch.master });
		this.panner = new StereoPannerNode(ctx, { pan: this.mix.pan });
		this.fader = new GainNode(ctx, { gain: this.mix.gain });
		limiter.connect(this.master).connect(this.panner).connect(this.fader).connect(ctx.destination);
		this.bus = {
			wave: new GainNode(ctx, { gain: 0 }),
			sampler: new GainNode(ctx, { gain: 0 })
		};
		this.fx = new FxChain(ctx, this.patch.fx);
		this.fx.setTempo(this.tempo);
		this.fx.output.connect(limiter);
		this.bus.wave.connect(this.fx.input);
		this.bus.sampler.connect(this.fx.input);
		this.drumBus = new GainNode(ctx, { gain: 0 });
		this.drumBus.connect(this.fx.input);
		this.update();
		return ctx;
	}

	now(): number {
		return this.ctx?.currentTime ?? 0;
	}

	/** The song's tempo (BPM), for a delay synced to note values. */
	setTempo(bpm: number) {
		if (bpm === this.tempo) return;
		this.tempo = bpm;
		this.fx?.setTempo(bpm);
	}

	/** The mixer: level as a gain (0 when muted) and pan −1 (left) … 1 (right). Not part of the sound (patch). */
	setMix(gain: number, pan: number) {
		this.mix = { gain, pan };
		const ctx = this.ctx;
		if (!ctx) return;
		this.fader.gain.setTargetAtTime(gain, ctx.currentTime, 0.015);
		this.panner.pan.setTargetAtTime(pan, ctx.currentTime, 0.015);
	}

	/** Applies the patch's live values (levels, filter, effects) to the output and to sounding notes. */
	update() {
		const ctx = this.ctx;
		if (!ctx) return;
		const p = this.patch;
		const now = ctx.currentTime;
		const glideTo = (param: AudioParam, v: number, tc = 0.015) => param.setTargetAtTime(v, now, tc);
		glideTo(this.master.gain, p.master);
		// Headroom: the wave synth is loud and sums per voice.
		glideTo(this.bus.wave.gain, p.wave.on ? p.wave.level * 0.35 : 0);
		glideTo(this.bus.sampler.gain, p.sampler.on ? p.sampler.level : 0);
		if (this.drumBus) glideTo(this.drumBus.gain, this.drums ? p.drums.level : 0);
		this.fx?.update(p.fx);
		for (const v of this.voices) {
			const f = p[v.synth].filter;
			if (v.filter.type !== f.type) v.filter.type = f.type;
			glideTo(v.filter.frequency, f.cutoff);
			glideTo(v.filter.Q, filterQ(f.type, f.res));
			glideTo(v.filterAmount.gain, f.amount * ENV_OCTAVES * 1200);
			glideTo(v.wet.gain, f.on ? 1 : 0, SWITCH_S / 3);
			glideTo(v.dry.gain, f.on ? 0 : 1, SWITCH_S / 3);
			if (v.osc) {
				if (v.osc.type !== p.wave.wave) v.osc.type = p.wave.wave;
				const cents = p.wave.octave * 1200 + p.wave.fine;
				glideTo(v.osc.detune, cents);
				v.mod?.update(p.wave.mod, cents, glideTo);
			}
			v.slotGains.forEach((g, i) => glideTo(g.gain, p.sampler.slots[i]?.level ?? 0));
			v.layerGains.forEach((gains, i) => {
				const to = blendGains(gains.length, p.sampler.slots[i]?.blend ?? 0.5);
				gains.forEach((g, l) => glideTo(g.gain, to[l]));
			});
		}
	}

	setSample(slot: number, s: DecodedSample | null) {
		if (!s) {
			this.samples[slot] = null;
			return;
		}
		const buffer = new AudioBuffer({
			numberOfChannels: s.channels.length,
			length: s.channels[0].length,
			sampleRate: s.sampleRate
		});
		s.channels.forEach((ch, i) => buffer.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
		this.samples[slot] = {
			buffer,
			decoded: s,
			loop: s.loop
				? { start: s.loop.start / s.sampleRate, end: s.loop.end / s.sampleRate }
				: undefined
		};
	}

	/** A drum part plays the Drum Sampler; any other part the two synths. */
	setDrums(on: boolean) {
		if (on === this.drums) return;
		this.drums = on;
		this.releaseAll();
		this.update();
	}

	get isDrums(): boolean {
		return this.drums;
	}

	/** A pad's sample (null empties it). Several pads and parts can share one buffer. */
	setPad(pad: number, buffer: AudioBuffer | null) {
		this.pads[pad] = buffer;
	}

	/** Puts a loaded multi-sample instrument in a slot (null empties it). */
	setMulti(slot: number, m: LoadedMulti | null) {
		this.samples[slot] = m;
	}

	noteOn(key: number, vel: number, t?: number) {
		const ctx = this.context();
		const at = Math.max(t ?? 0, ctx.currentTime);
		this.prune(ctx.currentTime);
		if (this.drums) return this.padOn(key, vel, at);
		for (const id of SYNTHS)
			if (this.patch[id].on && this.canSound(id)) this.synthOn(id, key, vel, at);
	}

	noteOff(key: number, t?: number) {
		if (!this.ctx || this.drums) return; // pads are one-shot
		const at = Math.max(t ?? 0, this.ctx.currentTime);
		for (const id of SYNTHS) this.synthOff(id, key, at);
	}

	/** Releases everything (normal release tails). */
	releaseAll(t?: number) {
		if (!this.ctx) return;
		const at = Math.max(t ?? 0, this.ctx.currentTime);
		this.resetMono();
		for (const v of this.voices) v.noteOff(at);
	}

	/** Silences everything at once, cancelling anything scheduled. */
	panic() {
		if (!this.ctx) return;
		this.resetMono();
		for (const v of this.voices) v.stop();
		this.voices = [];
	}

	/** Plays a note now for `ms`, for auditioning and sounding edits. */
	preview(keys: number[], vel = 100, ms = 600) {
		const ctx = this.context();
		const t = ctx.currentTime + 0.005;
		for (const k of keys) this.noteOn(k, vel, t);
		for (const k of keys) this.noteOff(k, t + ms / 1000);
	}

	views(): VoiceView[] {
		const now = this.now();
		return this.voices
			.filter((v) => v.alive(now) && v.start <= now + 0.05)
			.map((v) => ({
				synth: v.synth,
				key: v.key,
				start: v.start,
				release: v.release,
				amp: v.ampEnv,
				filter: v.filterEnv,
				mod: v.modEnv
			}));
	}

	// ---- voicing (both synths) ----

	private resetMono() {
		this.mono = { wave: { held: [], voice: null }, sampler: { held: [], voice: null } };
	}

	private modEnv(id: SynthId): Env | null {
		return id === 'wave' ? this.patch.wave.mod.env : null;
	}

	private canSound(id: SynthId): boolean {
		return id === 'wave' || this.patch.sampler.slots.some((s, i) => s.src && this.samples[i]);
	}

	private synthOn(id: SynthId, key: number, vel: number, t: number) {
		const s = this.patch[id];
		const glideFrom = s.glide > TIME_MIN * 1.5 ? this.lastKey[id] : null;
		this.lastKey[id] = key;
		if (s.mono) {
			const m = this.mono[id];
			const held = m.held.length > 0;
			m.held = m.held.filter((h) => h.key !== key);
			m.held.push({ key, vel });
			const v = m.voice;
			if (v && v.alive(t)) {
				v.glideTo(key, t, s.glide);
				// Legato: a note played over a held one keeps the envelopes going.
				if (!(s.legato && held && v.release === null))
					v.attack(t, false, s.amp, s.filter.env, this.modEnv(id));
				return;
			}
			m.voice = this.newVoice(id, key, vel, t, glideFrom);
			return;
		}
		for (const v of this.voices)
			if (v.synth === id && v.key === key && v.release === null) v.noteOff(t);
		this.steal(id, Math.min(MAX_VOICES, Math.max(1, s.voices)), t);
		this.newVoice(id, key, vel, t, glideFrom);
	}

	private synthOff(id: SynthId, key: number, t: number) {
		const s = this.patch[id];
		const m = this.mono[id];
		if (m.voice) {
			const was = m.held.at(-1)?.key;
			m.held = m.held.filter((h) => h.key !== key);
			if (was === key || m.held.length === 0) {
				const back = m.held.at(-1);
				if (back) {
					// Back to the note still held.
					m.voice.glideTo(back.key, t, s.glide);
					if (!s.legato)
						m.voice.attack(t, false, m.voice.ampEnv, m.voice.filterEnv, m.voice.modEnv);
				} else {
					m.voice.noteOff(t);
					m.voice = null;
				}
			}
		}
		for (const v of this.voices)
			if (v.synth === id && v !== m.voice && v.key === key && v.release === null) v.noteOff(t);
	}

	private newVoice(
		id: SynthId,
		key: number,
		vel: number,
		t: number,
		glideFrom: number | null
	): Voice {
		const ctx = this.ctx!;
		const s = this.patch[id];
		const v = new Voice(ctx, id, key, vel, t, s.filter, s.amp, this.bus[id]);
		const startKey = glideFrom ?? key;
		if (id === 'wave') {
			const w = this.patch.wave;
			const cents = w.octave * 1200 + w.fine;
			const osc = new OscillatorNode(ctx, {
				type: w.wave,
				frequency: midiToHz(startKey),
				detune: cents
			});
			v.osc = osc;
			v.pitched.push({ param: osc.frequency, value: midiToHz });
			const mod = new Modulator(ctx, osc, startKey, cents, w.mod, t);
			v.addModulator(mod);
			v.addSource(osc, mod.level);
			osc.start(t);
		} else {
			this.patch.sampler.slots.forEach((slot, i) => {
				const loaded = this.samples[i];
				if (!loaded || !slot.src) return;
				if ('layers' in loaded) return this.multiVoice(v, i, loaded, startKey, t);
				const rate = (k: number) => Math.pow(2, (k - SAMPLE_CENTER + slot.tune) / 12);
				const src = new AudioBufferSourceNode(ctx, {
					buffer: loaded.buffer,
					playbackRate: rate(startKey)
				});
				if (slot.loop && loaded.loop) {
					src.loop = true;
					src.loopStart = loaded.loop.start;
					src.loopEnd = loaded.loop.end;
				}
				const g = new GainNode(ctx, { gain: slot.level });
				v.slotGains[i] = g;
				v.pitched.push({ param: src.playbackRate, value: rate });
				v.addSource(src, g);
				src.start(t, Math.min(1, Math.max(0, slot.start)) * loaded.buffer.duration);
			});
		}
		if (startKey !== key) v.glideTo(key, t, s.glide);
		v.attack(t, true, s.amp, s.filter.env, this.modEnv(id));
		this.voices.push(v);
		return v;
	}

	/**
	 * A multi-sample slot's part of a note: the recorded note nearest the pitch, from each recording, mixed by
	 * Blend. It keeps that recorded note while the voice glides.
	 */
	private multiVoice(v: Voice, i: number, m: LoadedMulti, startKey: number, t: number) {
		const ctx = this.ctx!;
		const slot = this.patch.sampler.slots[i];
		const z = zoneFor(
			m.layers[0].zones.map((zone) => zone.root),
			startKey + slot.tune
		);
		const out = new GainNode(ctx, { gain: slot.level });
		const gains = blendGains(m.layers.length, slot.blend);
		const layers = m.layers.map((layer, l) => {
			const zone = layer.zones[z];
			const rate = (k: number) =>
				Math.pow(2, (k + slot.tune - zone.root) / 12 + zone.cents / 1200);
			const src = new AudioBufferSourceNode(ctx, {
				buffer: layer.buffer,
				playbackRate: rate(startKey)
			});
			v.pitched.push({ param: src.playbackRate, value: rate });
			src.start(t, zone.start, zone.length);
			return { src, gain: new GainNode(ctx, { gain: gains[l] }) };
		});
		v.slotGains[i] = out;
		if (layers.length > 1) v.layerGains[i] = layers.map((l) => l.gain);
		v.addLayered(out, layers);
	}

	/**
	 * A pad hit: its sample from Start to End, through its filter and envelopes. One-shot: the release starts so the
	 * sound has died away at End, whatever the note's length. A pad hit again cuts its last hit (as a drum
	 * machine does), and the oldest hits go past DRUM_VOICES.
	 */
	private padOn(key: number, vel: number, t: number) {
		const i = key - DRUM_LOW;
		const pad = this.patch.drums.pads[i];
		const buffer = this.pads[i];
		if (!pad?.src || !buffer) return;
		const ctx = this.ctx!;
		for (const v of this.voices) if (v.key === key && v.alive(t)) v.cut(t);
		const live = this.voices.filter((v) => v.alive(t));
		if (live.length >= DRUM_VOICES) live.sort((a, b) => a.start - b.start)[0].cut(t);
		const from = Math.min(1, Math.max(0, pad.start)) * buffer.duration;
		const to = Math.max(from + 0.001, Math.min(1, Math.max(0, pad.end)) * buffer.duration);
		const rate = Math.pow(2, pad.tune / 12);
		const length = (to - from) / rate;
		const v = new Voice(ctx, 'sampler', key, vel, t, pad.filter, pad.amp, this.drumBus);
		const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
		v.addSource(src, new GainNode(ctx, { gain: Math.pow(10, pad.gain / 20) }));
		src.start(t, from, to - from);
		v.attack(t, true, pad.amp, pad.filter.env, null);
		v.noteOff(t + Math.max(0.001, length - Math.max(pad.amp.r, TIME_MIN) / 1000));
		this.voices.push(v);
	}

	/** Makes room for one more voice of `synth`, cutting the oldest (released ones first). */
	private steal(synth: SynthId, limit: number, t: number) {
		const mine = this.voices.filter(
			(v) => v.synth === synth && v.alive(t) && v !== this.mono[synth].voice
		);
		const excess = mine.length - (limit - 1);
		if (excess <= 0) return;
		const order = mine
			.slice()
			.sort(
				(a, b) => (a.release === null ? 1 : 0) - (b.release === null ? 1 : 0) || a.start - b.start
			);
		for (const v of order.slice(0, excess)) v.cut(t);
	}

	private prune(now: number) {
		this.voices = this.voices.filter((v) => {
			if (v.alive(now)) return true;
			v.stop();
			return false;
		});
	}
}
