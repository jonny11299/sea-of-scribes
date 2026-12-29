/**
 * The effects' settings and maths: pedal → saturator → EQ. Plain data and functions (no Web Audio here), shared
 * by the audio chain (fxChain.ts), the drawings and the tests, so the picture is what you hear.
 */

export type PedalType = 'overdrive' | 'distortion' | 'fuzz';
export type SatCurve =
	'tube' | 'soft' | 'hard' | 'diode' | 'linfold' | 'sinefold' | 'rectify' | 'crush';
export type SatFilterPlace = 'off' | 'pre' | 'post';
export type SatFilterType = 'lowpass' | 'bandpass' | 'highpass';
export type FxId = 'pedal' | 'saturator' | 'eq';

export interface Pedal {
	on: boolean;
	type: PedalType;
	/** 0–1, over the type's own range of dB. */
	gain: number;
	/** Tone controls, dB. */
	bass: number;
	mid: number;
	treble: number;
	/** Centre of the mid control, Hz: one of MID_FREQS. */
	midFreq: number;
	/** Extra low end. */
	sub: boolean;
	/** dB. */
	output: number;
	/** Dry/wet, 0–1. */
	mix: number;
	/** dB, on the whole effect, after Mix. */
	volume: number;
}

export interface Saturator {
	on: boolean;
	curve: SatCurve;
	/** dB. */
	drive: number;
	/** A filter before or after the curve. `res` 0–1. */
	filter: { place: SatFilterPlace; type: SatFilterType; freq: number; res: number };
	/** Boosts a band into the curve and cuts it by the same amount after, so that band distorts more (or less). */
	color: { on: boolean; freq: number; width: number; depth: number };
	/** Rounds off peaks at the very end. */
	softClip: boolean;
	/** dB. */
	output: number;
	mix: number;
	/** dB, on the whole effect, after Mix. */
	volume: number;
}

export type EqBandType = 'highpass' | 'lowshelf' | 'peaking' | 'highshelf' | 'lowpass';
export interface EqBand {
	type: EqBandType;
	freq: number;
	/** dB (shelves and mids; the cut filters have none). */
	gain: number;
	/** Mid bands: width. Cut filters: resonance (0.71 is flat, higher peaks at the cutoff). */
	q: number;
	/** Cut filters only: switched on (off by default, so they change nothing until used). */
	on?: boolean;
}
export interface Eq {
	on: boolean;
	/** High-pass, low shelf, three mids, high shelf, low-pass: left to right on the curve. */
	bands: EqBand[];
}

/** A high- or low-pass band (no gain; its own switch). */
export const isCut = (b: EqBand) => b.type === 'highpass' || b.type === 'lowpass';
/** The cut filters' resonance range, and the flat (Butterworth) value. */
export const RES_MIN = 0.5;
export const RES_MAX = 12;
export const RES_FLAT = Math.SQRT1_2;

export interface Fx {
	pedal: Pedal;
	saturator: Saturator;
	eq: Eq;
}

export const TONE_RANGE = 12;
export const OUTPUT_RANGE = 24;
export const VOLUME_RANGE = 12;
export const DRIVE_MAX = 36;
export const COLOR_RANGE = 18;
export const EQ_RANGE = 15;
export const Q_MIN = 0.3;
export const Q_MAX = 12;
export const MID_FREQS = [500, 1000, 2000];

export function defaultFx(): Fx {
	const band = (type: EqBandType, freq: number, q = 1): EqBand => ({ type, freq, gain: 0, q });
	return {
		pedal: {
			on: false,
			type: 'overdrive',
			gain: 0.5,
			bass: 0,
			mid: 0,
			treble: 0,
			midFreq: 1000,
			sub: false,
			output: 0,
			mix: 1,
			volume: 0
		},
		saturator: {
			on: false,
			curve: 'tube',
			drive: 12,
			filter: { place: 'off', type: 'lowpass', freq: 6000, res: 0.1 },
			color: { on: false, freq: 1000, width: 0.5, depth: 6 },
			softClip: false,
			output: 0,
			mix: 1,
			volume: 0
		},
		eq: {
			on: false,
			bands: [
				{ ...band('highpass', 40, RES_FLAT), on: false },
				band('lowshelf', 100),
				band('peaking', 300),
				band('peaking', 1000),
				band('peaking', 3500),
				band('highshelf', 8000),
				{ ...band('lowpass', 16000, RES_FLAT), on: false }
			]
		}
	};
}

/** Saved effects from an older song: fills in anything missing. */
export function migrateFx(raw: unknown): Fx {
	const d = defaultFx();
	if (!raw || typeof raw !== 'object') return d;
	const r = raw as Partial<Fx>;
	return {
		pedal: { ...d.pedal, ...r.pedal },
		saturator: {
			...d.saturator,
			...r.saturator,
			filter: { ...d.saturator.filter, ...r.saturator?.filter },
			color: { ...d.saturator.color, ...r.saturator?.color }
		},
		// The band's kind comes from its place, whatever was saved. Songs from before the cut filters saved five
		// bands (low shelf … high shelf): they are the middle five now.
		eq: {
			on: r.eq?.on ?? d.eq.on,
			bands: d.eq.bands.map((b, i) => {
				const saved = r.eq?.bands;
				const from = saved?.length === 5 ? saved[i - 1] : saved?.[i];
				return { ...b, ...from, type: b.type };
			})
		}
	};
}

// ---- Curves: input → output, about −1…1 out ----

export function dbToGain(db: number): number {
	return Math.pow(10, db / 20);
}

const TUBE_BIAS = 0.35;

export function satShape(curve: SatCurve, x: number): number {
	switch (curve) {
		case 'tube': {
			// Off-centre tanh: one side rounds off sooner. Scaled to unit slope at rest.
			const b = Math.tanh(TUBE_BIAS);
			return (Math.tanh(x + TUBE_BIAS) - b) / (1 - b * b) / 1.55;
		}
		case 'soft':
			return Math.tanh(x);
		case 'hard':
			return Math.max(-1, Math.min(1, x));
		case 'diode':
			return x >= 0 ? 1 - Math.exp(-x) : Math.max(-1, x) * 0.9;
		case 'linfold': {
			const p = (x - 1) / 4;
			return 4 * Math.abs(p - Math.floor(p) - 0.5) - 1;
		}
		case 'sinefold':
			return Math.sin((x * Math.PI) / 2);
		case 'rectify':
			return Math.min(1, Math.abs(x));
		case 'crush':
			return Math.max(-1, Math.min(1, Math.round(x * 6) / 6));
	}
}

/** What makes each pedal type itself: gain range (dB), low cut before the clipping, high cut and level after. */
export const PEDALS: Record<
	PedalType,
	{ min: number; max: number; lowCut: number; highCut: number; level: number }
> = {
	overdrive: { min: 6, max: 40, lowCut: 180, highCut: 5500, level: 0.5 },
	distortion: { min: 14, max: 54, lowCut: 90, highCut: 8000, level: 0.4 },
	fuzz: { min: 24, max: 64, lowCut: 30, highCut: 6500, level: 0.6 }
};

export function pedalDrive(type: PedalType, gain: number): number {
	const p = PEDALS[type];
	return dbToGain(p.min + gain * (p.max - p.min));
}

const FUZZ_BIAS = 2;
const fuzzSide = (x: number) => (x >= 0 ? 1 : -0.6) * (1 - Math.exp(-3 * Math.abs(x)));

export function pedalShape(type: PedalType, x: number): number {
	switch (type) {
		case 'overdrive': // soft, slightly lopsided
			return x >= 0 ? Math.tanh(x) : 0.8 * Math.tanh(x / 0.8);
		case 'distortion': // a hard knee, even on both sides
			return x / Math.pow(1 + Math.pow(Math.abs(x), 5), 1 / 5);
		case 'fuzz':
			// Close to a square, but resting well off centre: one half of the wave is wider than the other,
			// more so as a note dies away, until it can't get over the edge and sputters out.
			return (fuzzSide(x + FUZZ_BIAS) - fuzzSide(FUZZ_BIAS)) / 1.6;
	}
}

// ---- Filters ----

/** Color's width (0–1) as a Q: 0 is narrow, 1 is wide. */
export function widthToQ(width: number): number {
	return 6 * Math.pow(0.05, width);
}

/** Web Audio's biquad response in dB at `f`, for an EQ band. */
export function bandDb(b: EqBand, f: number, sampleRate = 48000): number {
	if (isCut(b) && !b.on) return 0;
	const A = Math.pow(10, b.gain / 40);
	const w0 = (2 * Math.PI * Math.min(b.freq, sampleRate / 2)) / sampleRate;
	const cos = Math.cos(w0);
	const sin = Math.sin(w0);
	let n: number[];
	let d: number[];
	if (isCut(b)) {
		const al = sin / (2 * b.q);
		const k = b.type === 'lowpass' ? 1 - cos : 1 + cos;
		const s = b.type === 'lowpass' ? 1 : -1;
		n = [k / 2, s * k, k / 2];
		d = [1 + al, -2 * cos, 1 - al];
	} else if (b.type === 'peaking') {
		const al = sin / (2 * b.q);
		n = [1 + al * A, -2 * cos, 1 - al * A];
		d = [1 + al / A, -2 * cos, 1 - al / A];
	} else {
		const s = b.type === 'lowshelf' ? 1 : -1;
		const k = 2 * Math.sqrt(A) * ((sin / 2) * Math.SQRT2);
		n = [
			A * (A + 1 - s * (A - 1) * cos + k),
			s * 2 * A * (A - 1 - s * (A + 1) * cos),
			A * (A + 1 - s * (A - 1) * cos - k)
		];
		d = [
			A + 1 + s * (A - 1) * cos + k,
			-s * 2 * (A - 1 + s * (A + 1) * cos),
			A + 1 + s * (A - 1) * cos - k
		];
	}
	const w = (2 * Math.PI * f) / sampleRate;
	const power = ([a, b1, c]: number[]) =>
		(a + b1 * Math.cos(w) + c * Math.cos(2 * w)) ** 2 +
		(b1 * Math.sin(w) + c * Math.sin(2 * w)) ** 2;
	return 10 * Math.log10(power(n) / power(d));
}

export function eqDb(eq: Eq, f: number, sampleRate = 48000): number {
	return eq.bands.reduce((sum, b) => sum + bandDb(b, f, sampleRate), 0);
}
