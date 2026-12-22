/**
 * The Synth Engine: a waveform synth and a three-slot sampler on Web Audio.
 *
 *   wave:    oscillator ─────────────┐
 *   sampler: slot 1 ─ slot 2 ─ slot 3 ┴→ [filter ← filter env] → amp env → velocity → synth level ┐
 *                                                                                               → limiter → master → out
 *
 * Notes may be scheduled ahead (`t` in context seconds), but calls must come in time order: mono, legato and
 * glide follow the order notes arrive in. Envelope settings are read when a note starts or is released;
 * levels, cutoff, resonance and envelope amount also change notes already sounding.
 */
import { audio } from './context';
import type { DecodedSample } from './aiff';
import {
	ENV_CURVE,
	ENV_OCTAVES,
	MAX_VOICES,
	TIME_MIN,
	filterQ,
	midiToHz,
	type Env,
	type Filter,
	type Patch,
	type SynthId
} from './patch';

const SAMPLER_VOICES = 32;
const STEAL_S = 0.006;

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

function velocityGain(vel: number): number {
	return Math.pow(Math.min(127, Math.max(1, vel)) / 127, 1.5);
}

class Voice {
	release: number | null = null;
	/** Context time after which it is silent. */
	end = Infinity;
	stopped = false;
	ampEnv: Env;
	filterEnv: Env;
	readonly sources: AudioScheduledSourceNode[] = [];
	readonly slotGains: GainNode[] = [];
	osc?: OscillatorNode;
	filter?: BiquadFilterNode;
	filterAmount?: GainNode;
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
		this.amp = new GainNode(ctx, { gain: 0 });
		this.vel = new GainNode(ctx, { gain: velocityGain(velocity) });
		this.amp.connect(this.vel).connect(out);
		this.nodes.push(this.amp, this.vel);
		if (f.on) {
			this.filter = new BiquadFilterNode(ctx, {
				type: f.type,
				frequency: f.cutoff,
				Q: filterQ(f.type, f.res)
			});
			const env = new ConstantSourceNode(ctx, { offset: 0 });
			this.filterAmount = new GainNode(ctx, { gain: f.amount * ENV_OCTAVES * 1200 });
			env.connect(this.filterAmount).connect(this.filter.detune);
			this.filter.connect(this.amp);
			env.start(start);
			this.sources.push(env);
			this.nodes.push(this.filter, this.filterAmount, env);
		}
	}

	/** Where sound sources connect. */
	get input(): AudioNode {
		return this.filter ?? this.amp;
	}

	private get filterEnvParam(): Param | null {
		const env = this.sources.find((s) => s instanceof ConstantSourceNode) as
			ConstantSourceNode | undefined;
		return env ? env.offset : null;
	}

	addSource(src: AudioScheduledSourceNode, via?: AudioNode) {
		src.connect(via ?? this.input);
		if (via) via.connect(this.input);
		this.sources.push(src);
		this.nodes.push(src);
		if (via) this.nodes.push(via);
	}

	attack(t: number, fromZero: boolean, ampEnv: Env, filterEnv: Env) {
		this.ampEnv = { ...ampEnv };
		this.filterEnv = { ...filterEnv };
		this.release = null;
		this.end = Infinity;
		envAttack(this.amp.gain, ampEnv, t, fromZero);
		const fp = this.filterEnvParam;
		if (fp) envAttack(fp, filterEnv, t, fromZero);
	}

	noteOff(t: number) {
		if (this.release !== null) return;
		this.release = t;
		envRelease(this.amp.gain, this.ampEnv, t);
		const fp = this.filterEnvParam;
		if (fp) envRelease(fp, this.filterEnv, t);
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

	glideTo(key: number, t: number, glideMs: number) {
		this.key = key;
		if (!this.osc) return;
		const f = this.osc.frequency as Param;
		hold(f, t);
		if (glideMs > TIME_MIN * 1.5) f.exponentialRampToValueAtTime(midiToHz(key), t + glideMs / 1000);
		else f.setValueAtTime(midiToHz(key), t);
	}

	alive(now: number): boolean {
		return !this.stopped && this.end > now;
	}
}

export class Engine {
	private ctx: AudioContext | null = null;
	private master!: GainNode;
	private bus!: Record<SynthId, GainNode>;
	private voices: Voice[] = [];
	private mono: { held: { key: number; vel: number }[]; voice: Voice | null } = {
		held: [],
		voice: null
	};
	private lastKey: number | null = null;
	readonly samples: (LoadedSample | null)[] = [null, null, null];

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
		limiter.connect(this.master).connect(ctx.destination);
		this.bus = {
			wave: new GainNode(ctx, { gain: 0 }),
			sampler: new GainNode(ctx, { gain: 0 })
		};
		this.bus.wave.connect(limiter);
		this.bus.sampler.connect(limiter);
		this.update();
		return ctx;
	}

	now(): number {
		return this.ctx?.currentTime ?? 0;
	}

	/** Applies the patch's live values (levels, filter) to the output and to sounding notes. */
	update() {
		const ctx = this.ctx;
		if (!ctx) return;
		const p = this.patch;
		const now = ctx.currentTime;
		const glideTo = (param: AudioParam, v: number) => param.setTargetAtTime(v, now, 0.015);
		glideTo(this.master.gain, p.master);
		// Headroom: the wave synth is loud and sums per voice.
		glideTo(this.bus.wave.gain, p.wave.on ? p.wave.level * 0.35 : 0);
		glideTo(this.bus.sampler.gain, p.sampler.on ? p.sampler.level : 0);
		for (const v of this.voices) {
			const f = p[v.synth].filter;
			if (v.filter) {
				if (v.filter.type !== f.type) v.filter.type = f.type;
				glideTo(v.filter.frequency, f.cutoff);
				glideTo(v.filter.Q, filterQ(f.type, f.res));
				glideTo(v.filterAmount!.gain, f.amount * ENV_OCTAVES * 1200);
			}
			if (v.osc) {
				if (v.osc.type !== p.wave.wave) v.osc.type = p.wave.wave;
				glideTo(v.osc.detune, p.wave.octave * 1200 + p.wave.fine);
			}
			v.slotGains.forEach((g, i) => glideTo(g.gain, p.sampler.slots[i]?.level ?? 0));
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

	noteOn(key: number, vel: number, t?: number) {
		const ctx = this.context();
		const at = Math.max(t ?? 0, ctx.currentTime);
		this.prune(ctx.currentTime);
		if (this.patch.wave.on) this.waveOn(key, vel, at);
		if (this.patch.sampler.on) this.samplerOn(key, vel, at);
	}

	noteOff(key: number, t?: number) {
		if (!this.ctx) return;
		const at = Math.max(t ?? 0, this.ctx.currentTime);
		this.waveOff(key, at);
		for (const v of this.voices)
			if (v.synth === 'sampler' && v.key === key && v.release === null) v.noteOff(at);
	}

	/** Releases everything (normal release tails). */
	releaseAll(t?: number) {
		if (!this.ctx) return;
		const at = Math.max(t ?? 0, this.ctx.currentTime);
		this.mono = { held: [], voice: null };
		for (const v of this.voices) v.noteOff(at);
	}

	/** Silences everything at once, cancelling anything scheduled. */
	panic() {
		if (!this.ctx) return;
		this.mono = { held: [], voice: null };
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
				filter: v.filterEnv
			}));
	}

	// ---- wave synth ----

	private newWaveVoice(key: number, vel: number, t: number, glideFrom: number | null): Voice {
		const ctx = this.ctx!;
		const w = this.patch.wave;
		const v = new Voice(ctx, 'wave', key, vel, t, w.filter, w.amp, this.bus.wave);
		const osc = new OscillatorNode(ctx, {
			type: w.wave,
			frequency: midiToHz(glideFrom ?? key),
			detune: w.octave * 1200 + w.fine
		});
		v.osc = osc;
		v.addSource(osc);
		osc.start(t);
		if (glideFrom !== null && glideFrom !== key) v.glideTo(key, t, w.glide);
		v.attack(t, true, w.amp, w.filter.env);
		this.voices.push(v);
		return v;
	}

	private waveOn(key: number, vel: number, t: number) {
		const w = this.patch.wave;
		const glideFrom = w.glide > TIME_MIN * 1.5 ? this.lastKey : null;
		this.lastKey = key;
		if (w.mono) {
			const m = this.mono;
			const held = m.held.length > 0;
			m.held = m.held.filter((h) => h.key !== key);
			m.held.push({ key, vel });
			const v = m.voice;
			if (v && v.alive(t)) {
				v.glideTo(key, t, w.glide);
				// Legato: a note played over a held one keeps the envelopes going.
				if (!(w.legato && held && v.release === null)) v.attack(t, false, w.amp, w.filter.env);
				return;
			}
			m.voice = this.newWaveVoice(key, vel, t, glideFrom);
			return;
		}
		for (const v of this.voices)
			if (v.synth === 'wave' && v.key === key && v.release === null) v.noteOff(t);
		this.steal('wave', Math.min(MAX_VOICES, Math.max(1, w.voices)), t);
		this.newWaveVoice(key, vel, t, glideFrom);
	}

	private waveOff(key: number, t: number) {
		const w = this.patch.wave;
		const m = this.mono;
		if (m.voice) {
			const was = m.held.at(-1)?.key;
			m.held = m.held.filter((h) => h.key !== key);
			if (was === key || m.held.length === 0) {
				const back = m.held.at(-1);
				if (back) {
					// Back to the note still held.
					m.voice.glideTo(back.key, t, w.glide);
					if (!w.legato) m.voice.attack(t, false, m.voice.ampEnv, m.voice.filterEnv);
				} else {
					m.voice.noteOff(t);
					m.voice = null;
				}
			}
		}
		for (const v of this.voices)
			if (v.synth === 'wave' && v !== m.voice && v.key === key && v.release === null) v.noteOff(t);
	}

	// ---- sampler ----

	private samplerOn(key: number, vel: number, t: number) {
		const ctx = this.ctx!;
		const s = this.patch.sampler;
		if (!this.samples.some(Boolean)) return;
		for (const v of this.voices)
			if (v.synth === 'sampler' && v.key === key && v.release === null) v.noteOff(t);
		this.steal('sampler', SAMPLER_VOICES, t);
		const v = new Voice(ctx, 'sampler', key, vel, t, s.filter, s.amp, this.bus.sampler);
		s.slots.forEach((slot, i) => {
			const loaded = this.samples[i];
			if (!loaded || !slot.src) return;
			const src = new AudioBufferSourceNode(ctx, {
				buffer: loaded.buffer,
				playbackRate: Math.pow(2, (key - slot.root + slot.tune) / 12)
			});
			if (slot.loop && loaded.loop) {
				src.loop = true;
				src.loopStart = loaded.loop.start;
				src.loopEnd = loaded.loop.end;
			}
			const g = new GainNode(ctx, { gain: slot.level });
			v.slotGains[i] = g;
			v.addSource(src, g);
			src.start(t);
		});
		v.attack(t, true, s.amp, s.filter.env);
		this.voices.push(v);
	}

	// ---- voices ----

	/** Makes room for one more voice of `synth`, cutting the oldest (released ones first). */
	private steal(synth: SynthId, limit: number, t: number) {
		const mine = this.voices.filter(
			(v) => v.synth === synth && v.alive(t) && v !== this.mono.voice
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
