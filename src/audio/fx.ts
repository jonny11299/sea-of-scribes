/**
 * The effects' settings and maths. Plain data and functions (no Web Audio here), shared by the audio chain
 * (fxChain.ts), the drawings and the tests, so the picture is what you hear. The sound goes through the effects in
 * `order`; each kind is in the chain at most once.
 */

export type PedalType = 'overdrive' | 'distortion' | 'fuzz';
export type SatCurve =
	'tube' | 'soft' | 'hard' | 'diode' | 'linfold' | 'sinefold' | 'rectify' | 'crush';
export type SatFilterPlace = 'off' | 'pre' | 'post';
export type SatFilterType = 'lowpass' | 'bandpass' | 'highpass';
export type FxId = 'pedal' | 'saturator' | 'eq' | 'chorus' | 'delay' | 'reverb';
/** Every kind, in the order the Add buttons list them. */
export const FX_IDS: FxId[] = ['pedal', 'saturator', 'eq', 'chorus', 'delay', 'reverb'];
export const FX_NAMES: Record<FxId, string> = {
	pedal: 'Pedal',
	saturator: 'Saturator',
	eq: 'EQ',
	chorus: 'Chorus',
	delay: 'Delay',
	reverb: 'Reverb'
};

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

/** Two copies of the sound, each delayed a little and swayed by a slow wave, one to each side. */
export interface Chorus {
	on: boolean;
	/** The sway's speed, Hz. */
	rate: number;
	/** How far the delay sways, 0–1 (of CHORUS_SWAY_MS). */
	depth: number;
	/** The delay the sway is centred on, ms. */
	delay: number;
	/** Fed back into itself, 0–CHORUS_FEEDBACK_MAX: a metallic, flanger-like ring. */
	feedback: number;
	/** 0 both copies in the middle, 1 one hard left and one hard right. */
	width: number;
	mix: number;
	/** dB, on the whole effect, after Mix. */
	volume: number;
}

export type DelayNote = 1 | 2 | 4 | 8 | 16 | 32;
export type DelayFeel = 'straight' | 'dotted' | 'triplet';
/** Echoes: a time in ms, or a note value at the song's tempo. Each echo goes through the low and high cut again. */
export interface Delay {
	on: boolean;
	sync: boolean;
	/** ms, when not synced. */
	time: number;
	/** When synced: a whole note (1) to a 32nd (32), straight, dotted or a triplet. */
	note: DelayNote;
	feel: DelayFeel;
	/** How much of each echo comes back, 0–DELAY_FEEDBACK_MAX. */
	feedback: number;
	/** Echoes bounce between left and right. */
	pingPong: boolean;
	/** Hz: the echoes lose what's below lowCut and above highCut, more with each repeat. */
	lowCut: number;
	highCut: number;
	mix: number;
	volume: number;
}

/** A room: echoes too close together to hear apart, dying away over `decay`. */
export interface Reverb {
	on: boolean;
	/** Seconds to fall 60 dB. */
	decay: number;
	/** ms before the room answers. */
	preDelay: number;
	/** 0–1: how much faster the highs die away than the lows. */
	damping: number;
	/** 0 mono, 1 wide. */
	width: number;
	/** Hz, on what goes into the room. */
	lowCut: number;
	highCut: number;
	mix: number;
	volume: number;
}

export interface Fx {
	pedal: Pedal;
	saturator: Saturator;
	eq: Eq;
	chorus: Chorus;
	delay: Delay;
	reverb: Reverb;
	/** The effects in the chain, in the order the sound goes through them. Settings of the others are kept. */
	order: FxId[];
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
export const CHORUS_SWAY_MS = 6;
export const CHORUS_DELAY_MIN = 2;
export const CHORUS_DELAY_MAX = 30;
export const CHORUS_RATE_MIN = 0.05;
export const CHORUS_RATE_MAX = 8;
export const CHORUS_FEEDBACK_MAX = 0.9;
export const DELAY_MIN_MS = 1;
export const DELAY_MAX_MS = 2000;
/** The longest echo the chain can make (a synced whole note at 48 BPM). */
export const DELAY_LIMIT_S = 5;
export const DELAY_FEEDBACK_MAX = 0.95;
export const DELAY_NOTES: DelayNote[] = [1, 2, 4, 8, 16, 32];
export const REVERB_DECAY_MIN = 0.2;
export const REVERB_DECAY_MAX = 12;
export const REVERB_PREDELAY_MAX = 250;
/** The effects a new sound starts with (all off): the three there were before effects could be added. */
export const START_ORDER: FxId[] = ['pedal', 'saturator', 'eq'];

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
		},
		chorus: { on: false, rate: 0.8, depth: 0.5, delay: 12, feedback: 0, width: 1, mix: 0.5, volume: 0 },
		delay: {
			on: false,
			sync: true,
			time: 350,
			note: 8,
			feel: 'dotted',
			feedback: 0.35,
			pingPong: false,
			lowCut: 200,
			highCut: 6000,
			mix: 0.3,
			volume: 0
		},
		reverb: {
			on: false,
			decay: 2.2,
			preDelay: 20,
			damping: 0.5,
			width: 1,
			lowCut: 150,
			highCut: 9000,
			mix: 0.3,
			volume: 0
		},
		order: [...START_ORDER]
	};
}

/** An echo's length in seconds: the time knob, or the note value at `bpm`. Never longer than DELAY_LIMIT_S. */
export function delaySeconds(d: Delay, bpm: number): number {
	const s = d.sync ? (60 / bpm) * (4 / d.note) * (d.feel === 'dotted' ? 1.5 : d.feel === 'triplet' ? 2 / 3 : 1) : d.time / 1000;
	return Math.min(DELAY_LIMIT_S, Math.max(DELAY_MIN_MS / 1000, s));
}

/** The note value as written: 1/8, 1/8 dotted (1/8.), 1/8 triplet (1/8T). */
export function delayNoteName(d: Pick<Delay, 'note' | 'feel'>): string {
	return `1/${d.note}${d.feel === 'dotted' ? '.' : d.feel === 'triplet' ? 'T' : ''}`;
}

/** A small, repeatable random sequence (mulberry32), so a reverb sounds the same every time it is built. */
function random(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** How long the reverb's response is: until it has fallen 60 dB, and a little more. */
export const reverbLength = (decay: number) => decay * 1.1 + 0.05;

/**
 * The reverb's impulse response, left and right: noise falling 60 dB over `decay`, its highs dying faster as
 * `damping` rises (a filter that closes over time), the two sides different noise blended toward mono as `width`
 * falls. The first few ms swell in, so the attack isn't a click.
 */
export function reverbImpulse(r: Pick<Reverb, 'decay' | 'damping' | 'width'>, sampleRate: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
	const n = Math.max(1, Math.round(reverbLength(r.decay) * sampleRate));
	const sides = [random(1), random(2)].map((rand) => {
		const out = new Float32Array(n);
		let low = 0;
		for (let i = 0; i < n; i++) {
			const t = i / sampleRate;
			// The filter's cutoff: from 16 kHz down toward 600 Hz over the decay, faster with more damping.
			const cutoff = 600 + 15400 * Math.exp((-t / r.decay) * 8 * r.damping);
			const k = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
			low += k * (rand() * 2 - 1 - low);
			const swell = Math.min(1, t / 0.004);
			out[i] = low * Math.pow(10, (-3 * t) / r.decay) * swell;
		}
		return out;
	});
	const [l, rr] = sides;
	const w = Math.max(0, Math.min(1, r.width));
	for (let i = 0; i < n; i++) {
		const mid = (l[i] + rr[i]) / 2;
		const side = ((l[i] - rr[i]) / 2) * w;
		l[i] = mid + side;
		rr[i] = mid - side;
	}
	return [l, rr];
}

/** Saved effects from an older song: fills in anything missing. */
export function migrateFx(raw: unknown): Fx {
	const d = defaultFx();
	if (!raw || typeof raw !== 'object') return d;
	const r = raw as Partial<Fx>;
	const order = Array.isArray(r.order) ? r.order.filter((id, i, all): id is FxId => FX_IDS.includes(id) && all.indexOf(id) === i) : d.order;
	return {
		pedal: { ...d.pedal, ...r.pedal },
		chorus: { ...d.chorus, ...r.chorus },
		delay: { ...d.delay, ...r.delay },
		reverb: { ...d.reverb, ...r.reverb },
		// Songs from before effects could be added had the first three, in this order.
		order,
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
