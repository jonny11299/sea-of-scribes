/**
 * The effects in Web Audio, on the sum of both synths, before the limiter:
 *
 *   in → the effects in `fx.order` (pedal, saturator, EQ by default) → out
 *
 * Each effect can be bypassed; the switch crossfades in about 10 ms. A new order fades the chain out, rewires it and
 * fades it back in (about 30 ms). The clipping runs oversampled, which delays it slightly, so the dry side of the
 * pedal's and saturator's Mix goes through the same delay: blending them doesn't hollow the sound. Chorus, delay and
 * reverb add no such delay, so their dry side is straight.
 */
import {
	PEDALS,
	CHORUS_SWAY_MS,
	CHORUS_DELAY_MAX,
	DELAY_LIMIT_S,
	REVERB_PREDELAY_MAX,
	dbToGain,
	delaySeconds,
	reverbImpulse,
	pedalDrive,
	pedalShape,
	satShape,
	widthToQ,
	isCut,
	RES_FLAT,
	type Chorus,
	type Delay,
	type Eq,
	type EqBand,
	type Fx,
	type FxId,
	type Reverb,
	type Pedal,
	type PedalType,
	type SatCurve,
	type Saturator
} from './fx';

const SMOOTH = 0.015;
const FADE = 0.0035;
/** Curves cover inputs of ±RANGE after drive; anything louder is held at the end of the curve. */
const RANGE = 64;
const POINTS = 65537;

const curves = new Map<string, Float32Array<ArrayBuffer>>();
function table(name: string, fn: (x: number) => number) {
	let c = curves.get(name);
	if (!c) {
		c = new Float32Array(POINTS);
		for (let i = 0; i < POINTS; i++) c[i] = fn(((2 * i) / (POINTS - 1) - 1) * RANGE);
		curves.set(name, c);
	}
	return c;
}

type Set = (p: AudioParam, v: number, tc?: number) => void;

/** A waveshaper whose curve can be changed while playing: the old one fades into the new. */
class Shaper {
	readonly input: GainNode;
	readonly output: GainNode;
	private name = '';
	private now: { node: WaveShaperNode; fade: GainNode } | null = null;

	constructor(private ctx: BaseAudioContext) {
		this.input = new GainNode(ctx, { gain: 1 / RANGE });
		this.output = new GainNode(ctx);
	}

	/** Drive goes on `input`. */
	drive(set: Set, gain: number) {
		set(this.input.gain, gain / RANGE);
	}

	use(name: string, fn: (x: number) => number, set: Set) {
		if (name === this.name) return;
		this.name = name;
		const old = this.now;
		const node = new WaveShaperNode(this.ctx, { curve: table(name, fn), oversample: '4x' });
		const fade = new GainNode(this.ctx, { gain: old ? 0 : 1 });
		this.input.connect(node).connect(fade).connect(this.output);
		this.now = { node, fade };
		if (!old) return;
		set(fade.gain, 1, FADE);
		set(old.fade.gain, 0, FADE);
		setTimeout(() => {
			this.input.disconnect(old.node);
			old.node.disconnect();
			old.fade.disconnect();
		}, 100);
	}
}

/** Bypass switch and dry/wet around an effect. Build the effect between `wetIn` and `wetOut`. */
class Stage {
	readonly input: GainNode;
	readonly output: GainNode;
	readonly wetIn: GainNode;
	readonly wetOut: GainNode;
	private readonly on: GainNode;
	private readonly off: GainNode;
	private readonly dry: GainNode | null = null;

	/** `latency`: the effect is oversampled clipping, so the dry side is delayed to match it. */
	constructor(ctx: BaseAudioContext, on: boolean, mixed: { mix: number } | null, latency = true) {
		this.input = new GainNode(ctx);
		this.output = new GainNode(ctx);
		this.wetIn = new GainNode(ctx);
		this.wetOut = new GainNode(ctx, { gain: mixed?.mix ?? 1 });
		this.on = new GainNode(ctx, { gain: on ? 1 : 0 });
		this.off = new GainNode(ctx, { gain: on ? 0 : 1 });
		this.input.connect(this.off).connect(this.output);
		this.input.connect(this.wetIn);
		this.wetOut.connect(this.on).connect(this.output);
		if (mixed && !latency) {
			this.dry = new GainNode(ctx, { gain: 1 - mixed.mix });
			this.input.connect(this.dry).connect(this.on);
		} else if (mixed) {
			// A straight-line curve: changes nothing but takes as long as the real one.
			const same = new WaveShaperNode(ctx, {
				curve: table('straight', (x) => x),
				oversample: '4x'
			});
			this.dry = new GainNode(ctx, { gain: 1 - mixed.mix });
			this.input
				.connect(new GainNode(ctx, { gain: 1 / RANGE }))
				.connect(same)
				.connect(this.dry)
				.connect(this.on);
		}
	}

	/** `volume` (dB) is on the wet and dry sides together, and only while the effect is on. */
	update(set: Set, on: boolean, mix = 1, volume = 0) {
		set(this.on.gain, on ? dbToGain(volume) : 0, FADE);
		set(this.off.gain, on ? 0 : 1, FADE);
		set(this.wetOut.gain, mix);
		if (this.dry) set(this.dry.gain, 1 - mix);
	}
}

/** Lopsided curves shift the signal off centre; this takes the shift out again. */
function dcBlock(ctx: BaseAudioContext) {
	return new BiquadFilterNode(ctx, { type: 'highpass', frequency: 10, Q: -3 });
}

class PedalFx {
	readonly stage: Stage;
	private readonly shaper: Shaper;
	private readonly lowCut: BiquadFilterNode;
	private readonly highCut: BiquadFilterNode;
	private readonly sub: BiquadFilterNode;
	private readonly bass: BiquadFilterNode;
	private readonly mid: BiquadFilterNode;
	private readonly treble: BiquadFilterNode;
	private readonly out: GainNode;

	constructor(ctx: BaseAudioContext, p: Pedal) {
		this.stage = new Stage(ctx, p.on, p);
		this.shaper = new Shaper(ctx);
		this.lowCut = new BiquadFilterNode(ctx, { type: 'highpass', Q: -3 });
		this.highCut = new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3 });
		this.sub = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 250, gain: 0 });
		this.bass = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 120 });
		this.mid = new BiquadFilterNode(ctx, { type: 'peaking', Q: 0.7 });
		this.treble = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 3000 });
		this.out = new GainNode(ctx);
		this.stage.wetIn.connect(this.lowCut).connect(this.shaper.input);
		this.shaper.output
			.connect(dcBlock(ctx))
			.connect(this.highCut)
			.connect(this.sub)
			.connect(this.bass)
			.connect(this.mid)
			.connect(this.treble)
			.connect(this.out)
			.connect(this.stage.wetOut);
	}

	update(set: Set, p: Pedal) {
		const t = PEDALS[p.type];
		this.stage.update(set, p.on, p.mix, p.volume);
		this.shaper.use(`pedal-${p.type}`, (x) => pedalShape(p.type as PedalType, x), set);
		this.shaper.drive(set, pedalDrive(p.type, p.gain));
		set(this.lowCut.frequency, t.lowCut);
		set(this.highCut.frequency, t.highCut);
		set(this.sub.gain, p.sub ? 6 : 0);
		set(this.bass.gain, p.bass);
		set(this.mid.frequency, p.midFreq);
		set(this.mid.gain, p.mid);
		set(this.treble.gain, p.treble);
		set(this.out.gain, t.level * dbToGain(p.output));
	}
}

/** A filter that can be faded in or out of the path. */
class Insert {
	readonly input: GainNode;
	readonly output: GainNode;
	readonly filter: BiquadFilterNode;
	private readonly through: GainNode;
	private readonly past: GainNode;

	constructor(ctx: BaseAudioContext) {
		this.input = new GainNode(ctx);
		this.output = new GainNode(ctx);
		this.filter = new BiquadFilterNode(ctx);
		this.through = new GainNode(ctx, { gain: 0 });
		this.past = new GainNode(ctx, { gain: 1 });
		this.input.connect(this.filter).connect(this.through).connect(this.output);
		this.input.connect(this.past).connect(this.output);
	}

	update(set: Set, on: boolean, f: Saturator['filter']) {
		if (this.filter.type !== f.type) this.filter.type = f.type;
		set(this.filter.frequency, f.freq);
		set(this.filter.Q, f.type === 'bandpass' ? 0.5 * Math.pow(2, f.res * 5) : -3 + f.res * 21);
		set(this.through.gain, on ? 1 : 0, FADE);
		set(this.past.gain, on ? 0 : 1, FADE);
	}
}

class SaturatorFx {
	readonly stage: Stage;
	private readonly shaper: Shaper;
	private readonly pre: Insert;
	private readonly post: Insert;
	private readonly boost: BiquadFilterNode;
	private readonly cut: BiquadFilterNode;
	private readonly out: GainNode;
	private readonly clipped: GainNode;
	private readonly unclipped: GainNode;

	constructor(ctx: BaseAudioContext, s: Saturator) {
		this.stage = new Stage(ctx, s.on, s);
		this.shaper = new Shaper(ctx);
		this.pre = new Insert(ctx);
		this.post = new Insert(ctx);
		this.boost = new BiquadFilterNode(ctx, { type: 'peaking', gain: 0 });
		this.cut = new BiquadFilterNode(ctx, { type: 'peaking', gain: 0 });
		this.out = new GainNode(ctx);
		this.clipped = new GainNode(ctx, { gain: s.softClip ? 1 : 0 });
		this.unclipped = new GainNode(ctx, { gain: s.softClip ? 0 : 1 });

		this.stage.wetIn.connect(this.pre.input);
		this.pre.output.connect(this.boost).connect(this.shaper.input);
		this.shaper.output.connect(dcBlock(ctx)).connect(this.cut).connect(this.post.input);
		this.post.output.connect(this.out);
		// Not oversampled: it is gentle, and this way it adds no delay.
		this.out
			.connect(new GainNode(ctx, { gain: 1 / RANGE }))
			.connect(new WaveShaperNode(ctx, { curve: table('sat-soft', (x) => satShape('soft', x)) }))
			.connect(this.clipped)
			.connect(this.stage.wetOut);
		this.out.connect(this.unclipped).connect(this.stage.wetOut);
	}

	update(set: Set, s: Saturator) {
		this.stage.update(set, s.on, s.mix, s.volume);
		this.shaper.use(`sat-${s.curve}`, (x) => satShape(s.curve as SatCurve, x), set);
		this.shaper.drive(set, dbToGain(s.drive));
		this.pre.update(set, s.filter.place === 'pre', s.filter);
		this.post.update(set, s.filter.place === 'post', s.filter);
		const depth = s.color.on ? s.color.depth : 0;
		for (const f of [this.boost, this.cut]) {
			set(f.frequency, s.color.freq);
			set(f.Q, widthToQ(s.color.width));
		}
		set(this.boost.gain, depth);
		set(this.cut.gain, -depth);
		set(this.out.gain, dbToGain(s.output));
		set(this.clipped.gain, s.softClip ? 1 : 0, FADE);
		set(this.unclipped.gain, s.softClip ? 0 : 1, FADE);
	}
}

class EqFx {
	readonly stage: Stage;
	private readonly bands: BiquadFilterNode[];

	constructor(
		private ctx: BaseAudioContext,
		eq: Eq
	) {
		this.stage = new Stage(ctx, eq.on, null);
		this.bands = eq.bands.map((b) => {
			const v = this.values(b);
			return new BiquadFilterNode(ctx, { type: b.type, frequency: v.freq, gain: b.gain, Q: v.q });
		});
		let at: AudioNode = this.stage.wetIn;
		for (const b of this.bands) at = at.connect(b);
		at.connect(this.stage.wetOut);
	}

	/**
	 * What a band's node is set to. Web Audio reads a high- or low-pass Q in dB. A cut filter that is off glides out
	 * of the way (high-pass to 10 Hz, low-pass to the top of the range, both flat), so switching it doesn't click.
	 */
	private values(b: EqBand): { freq: number; q: number } {
		if (!isCut(b)) return { freq: b.freq, q: b.q };
		const flat = 20 * Math.log10(RES_FLAT);
		if (!b.on) return { freq: b.type === 'highpass' ? 10 : this.ctx.sampleRate / 2, q: flat };
		return { freq: b.freq, q: 20 * Math.log10(b.q) };
	}

	update(set: Set, eq: Eq) {
		this.stage.update(set, eq.on);
		eq.bands.forEach((b, i) => {
			const v = this.values(b);
			set(this.bands[i].frequency, v.freq);
			set(this.bands[i].gain, b.gain);
			set(this.bands[i].Q, v.q);
		});
	}
}

/**
 * Chorus: two delay lines a few ms long, their delay swayed by one slow wave (sine for the left copy, cosine for the
 * right, so they move a quarter turn apart), each fed back into itself and panned to its side by Width. The copies
 * are made from the mono sum.
 */
class ChorusFx {
	readonly stage: Stage;
	private readonly lfo: OscillatorNode;
	private readonly voices: { delay: DelayNode; sway: GainNode; back: GainNode; pan: StereoPannerNode }[];

	constructor(ctx: BaseAudioContext, c: Chorus) {
		this.stage = new Stage(ctx, c.on, c, false);
		const mono = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
		this.stage.wetIn.connect(mono);
		this.lfo = new OscillatorNode(ctx, { frequency: c.rate });
		const cosine = new OscillatorNode(ctx, {
			frequency: c.rate,
			periodicWave: new PeriodicWave(ctx, { real: [0, 1], imag: [0, 0], disableNormalization: true })
		});
		this.voices = [this.lfo, cosine].map((wave, i) => {
			const delay = new DelayNode(ctx, { maxDelayTime: (CHORUS_DELAY_MAX + CHORUS_SWAY_MS) / 1000 + 0.01 });
			const sway = new GainNode(ctx);
			const back = new GainNode(ctx, { gain: 0 });
			const pan = new StereoPannerNode(ctx, { pan: i ? 1 : -1 });
			wave.connect(sway).connect(delay.delayTime);
			mono.connect(delay).connect(pan).connect(this.stage.wetOut);
			delay.connect(back).connect(delay);
			return { delay, sway, back, pan };
		});
		this.lfo.start();
		cosine.start();
		this.rate = (set, hz) => {
			set(this.lfo.frequency, hz);
			set(cosine.frequency, hz);
		};
	}

	private rate: (set: Set, hz: number) => void;

	update(set: Set, c: Chorus) {
		this.stage.update(set, c.on, c.mix, c.volume);
		this.rate(set, c.rate);
		const sway = (c.depth * CHORUS_SWAY_MS) / 2000; // seconds either way of the centre
		const centre = Math.max(c.delay / 1000, sway + 0.0005);
		this.voices.forEach((v, i) => {
			set(v.delay.delayTime, centre);
			set(v.sway.gain, sway);
			set(v.back.gain, c.feedback);
			set(v.pan.pan, (i ? 1 : -1) * c.width);
		});
	}
}

/**
 * Delay: a delay line per side, each echo through a low and a high cut before it comes back. Straight, each side
 * repeats itself; ping-pong, the mono sum starts on the left and each repeat crosses to the other side.
 */
class DelayFx {
	readonly stage: Stage;
	private readonly lines: { delay: DelayNode; lowCut: BiquadFilterNode; highCut: BiquadFilterNode; self: GainNode; cross: GainNode; feed: GainNode; mono: GainNode }[];
	private bpm = 120;
	private last: Delay;

	constructor(ctx: BaseAudioContext, d: Delay) {
		this.last = d;
		this.stage = new Stage(ctx, d.on, d, false);
		const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
		const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
		const sum = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
		this.stage.wetIn.connect(split);
		this.stage.wetIn.connect(sum);
		this.lines = [0, 1].map((side) => {
			const delay = new DelayNode(ctx, { maxDelayTime: DELAY_LIMIT_S + 0.05 });
			const lowCut = new BiquadFilterNode(ctx, { type: 'highpass', Q: -3 });
			const highCut = new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3 });
			const feed = new GainNode(ctx); // straight: this side's own input
			const mono = new GainNode(ctx, { gain: 0 }); // ping-pong: the mono sum, into the left only
			const self = new GainNode(ctx); // feedback to itself
			const cross = new GainNode(ctx, { gain: 0 }); // feedback to the other side
			split.connect(feed, side).connect(delay);
			if (side === 0) sum.connect(mono).connect(delay);
			delay.connect(lowCut).connect(highCut);
			highCut.connect(merge, 0, side);
			highCut.connect(self).connect(delay);
			return { delay, lowCut, highCut, self, cross, feed, mono };
		});
		this.lines[0].cross.connect(this.lines[1].delay);
		this.lines[1].cross.connect(this.lines[0].delay);
		for (const l of this.lines) l.highCut.connect(l.cross);
		merge.connect(this.stage.wetOut);
	}

	setTempo(set: Set, bpm: number) {
		this.bpm = bpm;
		if (this.last.sync) this.update(set, this.last);
	}

	update(set: Set, d: Delay) {
		this.last = d;
		this.stage.update(set, d.on, d.mix, d.volume);
		const time = delaySeconds(d, this.bpm);
		const pp = d.pingPong;
		this.lines.forEach((l, side) => {
			// A longer glide than the knobs': a sudden jump in delay time is a loud zip.
			set(l.delay.delayTime, time, 0.06);
			set(l.lowCut.frequency, d.lowCut);
			set(l.highCut.frequency, d.highCut);
			set(l.feed.gain, pp ? 0 : 1, FADE);
			set(l.mono.gain, pp && side === 0 ? 1 : 0, FADE);
			set(l.self.gain, pp ? 0 : d.feedback, FADE);
			set(l.cross.gain, pp ? d.feedback : 0, FADE);
		});
	}
}

/**
 * Reverb: a low and a high cut on what goes in, a pre-delay, then a convolver with a made-up room (reverbImpulse).
 * A new room is made only when Decay, Damping or Width change, at most every 150 ms while a knob turns, and it fades
 * in over the old one.
 */
class ReverbFx {
	readonly stage: Stage;
	private readonly lowCut: BiquadFilterNode;
	private readonly highCut: BiquadFilterNode;
	private readonly pre: DelayNode;
	private room: { node: ConvolverNode; fade: GainNode } | null = null;
	private made = '';
	private wanted: Reverb;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private lastMade = -Infinity;
	/** Rooms are only made once the reverb is in the chain (they take a moment, and memory). */
	used = false;

	constructor(
		private ctx: BaseAudioContext,
		r: Reverb
	) {
		this.wanted = r;
		this.stage = new Stage(ctx, r.on, r, false);
		this.lowCut = new BiquadFilterNode(ctx, { type: 'highpass', Q: -3 });
		this.highCut = new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3 });
		this.pre = new DelayNode(ctx, { maxDelayTime: REVERB_PREDELAY_MAX / 1000 + 0.01 });
		this.stage.wetIn.connect(this.lowCut).connect(this.highCut).connect(this.pre);
	}

	update(set: Set, r: Reverb) {
		this.wanted = r;
		this.stage.update(set, r.on, r.mix, r.volume);
		set(this.lowCut.frequency, r.lowCut);
		set(this.highCut.frequency, r.highCut);
		set(this.pre.delayTime, r.preDelay / 1000);
		if (this.used) this.build(set);
	}

	private build(set: Set) {
		const r = this.wanted;
		const key = `${r.decay}|${r.damping}|${r.width}`;
		if (key === this.made) return;
		const wait = this.lastMade + 150 - performance.now();
		if (this.room && wait > 0) {
			if (!this.timer)
				this.timer = setTimeout(() => {
					this.timer = null;
					this.build(set);
				}, wait);
			return;
		}
		this.made = key;
		this.lastMade = performance.now();
		const [l, rr] = reverbImpulse(r, this.ctx.sampleRate);
		const buffer = new AudioBuffer({ numberOfChannels: 2, length: l.length, sampleRate: this.ctx.sampleRate });
		buffer.copyToChannel(l, 0);
		buffer.copyToChannel(rr, 1);
		const node = new ConvolverNode(this.ctx, { buffer });
		const old = this.room;
		const fade = new GainNode(this.ctx, { gain: old ? 0 : 1 });
		this.pre.connect(node).connect(fade).connect(this.stage.wetOut);
		this.room = { node, fade };
		if (!old) return;
		const now = this.ctx.currentTime;
		fade.gain.setTargetAtTime(1, now, 0.03);
		old.fade.gain.setTargetAtTime(0, now, 0.03);
		setTimeout(() => {
			this.pre.disconnect(old.node);
			old.node.disconnect();
			old.fade.disconnect();
		}, 300);
	}
}

type Effect = PedalFx | SaturatorFx | EqFx | ChorusFx | DelayFx | ReverbFx;

export class FxChain {
	readonly input: GainNode;
	readonly output: GainNode;
	/** Between the last effect and the output: dips while the chain is rewired. */
	private readonly gate: GainNode;
	private readonly fx: Record<FxId, Effect>;
	private order = '';
	private rewiring: ReturnType<typeof setTimeout> | null = null;
	private latest: Fx;

	constructor(
		private ctx: BaseAudioContext,
		fx: Fx
	) {
		// Always stereo, so the filters don't restart when a stereo sample joins a mono synth.
		this.input = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
		this.gate = new GainNode(ctx);
		this.output = new GainNode(ctx);
		this.gate.connect(this.output);
		this.fx = {
			pedal: new PedalFx(ctx, fx.pedal),
			saturator: new SaturatorFx(ctx, fx.saturator),
			eq: new EqFx(ctx, fx.eq),
			chorus: new ChorusFx(ctx, fx.chorus),
			delay: new DelayFx(ctx, fx.delay),
			reverb: new ReverbFx(ctx, fx.reverb)
		};
		this.latest = fx;
		this.wire(fx.order);
		this.apply(fx, (p, v) => (p.value = v));
	}

	/** Connects input → each effect in `order` → output, and nothing else. */
	private wire(order: FxId[]) {
		this.order = order.join(' ');
		this.input.disconnect();
		for (const e of Object.values(this.fx)) e.stage.output.disconnect();
		let at: AudioNode = this.input;
		for (const id of order) {
			at.connect(this.fx[id].stage.input);
			at = this.fx[id].stage.output;
		}
		at.connect(this.gate);
		(this.fx.reverb as ReverbFx).used ||= order.includes('reverb');
	}

	/** Moves to changed settings without clicks. */
	update(fx: Fx) {
		const now = this.ctx.currentTime;
		const set: Set = (p, v, tc = SMOOTH) => p.setTargetAtTime(v, now, tc);
		this.latest = fx;
		if (fx.order.join(' ') !== this.order && !this.rewiring) {
			this.gate.gain.setTargetAtTime(0, now, 0.004);
			this.rewiring = setTimeout(() => {
				this.rewiring = null;
				const fx = this.latest;
				this.wire(fx.order);
				this.update(fx);
				this.gate.gain.setTargetAtTime(1, this.ctx.currentTime, 0.006);
			}, 25);
		}
		this.apply(fx, set);
	}

	/** The song's tempo, for a delay synced to note values. */
	setTempo(bpm: number) {
		const now = this.ctx.currentTime;
		(this.fx.delay as DelayFx).setTempo((p, v, tc = 0.06) => p.setTargetAtTime(v, now, tc), bpm);
	}

	private apply(fx: Fx, set: Set) {
		(this.fx.pedal as PedalFx).update(set, fx.pedal);
		(this.fx.saturator as SaturatorFx).update(set, fx.saturator);
		(this.fx.eq as EqFx).update(set, fx.eq);
		(this.fx.chorus as ChorusFx).update(set, fx.chorus);
		(this.fx.delay as DelayFx).update(set, fx.delay);
		(this.fx.reverb as ReverbFx).update(set, fx.reverb);
	}
}
