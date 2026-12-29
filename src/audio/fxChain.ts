/**
 * The effects in Web Audio, on the sum of both synths, before the limiter:
 *
 *   in → pedal → saturator → EQ → out
 *
 * Each effect can be bypassed; the switch crossfades in about 10 ms. The clipping runs oversampled, which delays
 * it slightly, so the dry side of each Mix goes through the same delay: blending them doesn't hollow the sound.
 */
import {
	PEDALS,
	dbToGain,
	pedalDrive,
	pedalShape,
	satShape,
	widthToQ,
	isCut,
	RES_FLAT,
	type Eq,
	type EqBand,
	type Fx,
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

	constructor(ctx: BaseAudioContext, on: boolean, mixed: { mix: number } | null) {
		this.input = new GainNode(ctx);
		this.output = new GainNode(ctx);
		this.wetIn = new GainNode(ctx);
		this.wetOut = new GainNode(ctx, { gain: mixed?.mix ?? 1 });
		this.on = new GainNode(ctx, { gain: on ? 1 : 0 });
		this.off = new GainNode(ctx, { gain: on ? 0 : 1 });
		this.input.connect(this.off).connect(this.output);
		this.input.connect(this.wetIn);
		this.wetOut.connect(this.on).connect(this.output);
		if (mixed) {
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

export class FxChain {
	readonly input: GainNode;
	readonly output: AudioNode;
	private readonly pedal: PedalFx;
	private readonly saturator: SaturatorFx;
	private readonly eq: EqFx;

	constructor(
		private ctx: BaseAudioContext,
		fx: Fx
	) {
		// Always stereo, so the filters don't restart when a stereo sample joins a mono synth.
		this.input = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
		this.pedal = new PedalFx(ctx, fx.pedal);
		this.saturator = new SaturatorFx(ctx, fx.saturator);
		this.eq = new EqFx(ctx, fx.eq);
		this.input.connect(this.pedal.stage.input);
		this.pedal.stage.output.connect(this.saturator.stage.input);
		this.saturator.stage.output.connect(this.eq.stage.input);
		this.output = this.eq.stage.output;
		this.apply(fx, (p, v) => (p.value = v));
	}

	/** Moves to changed settings without clicks. */
	update(fx: Fx) {
		const now = this.ctx.currentTime;
		this.apply(fx, (p, v, tc = SMOOTH) => p.setTargetAtTime(v, now, tc));
	}

	private apply(fx: Fx, set: Set) {
		this.pedal.update(set, fx.pedal);
		this.saturator.update(set, fx.saturator);
		this.eq.update(set, fx.eq);
	}
}
