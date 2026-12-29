import { type Fraction, frac } from './fraction';
import { type TuningDef, DEFAULT_TUNING } from './tunings';

export type Tech = 'h' | 'p' | 'sl';
export type BeamMark = 'break' | 'join';

/** One string/fret pair. Pitch comes from the tuning. */
export interface Pitch {
	str: number; // 1 = highest string
	fret: number;
	tech?: Tech;
	spell?: string;
}

interface EventBase {
	id: string;
	beam?: BeamMark;
}

/** A note or a chord: one written duration and one or more string/fret pairs. */
export interface NoteEvent extends EventBase {
	kind: 'note';
	/** Written duration. Real length is scaled by enclosing tuplets. */
	dur: Fraction;
	pitches: Pitch[];
	accent?: boolean;
	/** User tie (T): joins this note to the next note of the same pitch. */
	tie?: boolean;
	take?: string;
	vel?: number;
}

export interface RestEvent extends EventBase {
	kind: 'rest';
	dur: Fraction;
}

/** N of the inner unit in the time of M. */
export interface TupletEvent extends EventBase {
	kind: 'tuplet';
	n: number;
	m: number;
	events: ScoreEvent[];
}

export type ScoreEvent = NoteEvent | RestEvent | TupletEvent;

export interface TimeSig {
	num: number;
	den: number;
}

export interface TempoChange {
	at: Fraction;
	bpm: number;
}

/** Measure attributes are optional: an absent value is inherited from the previous measure. */
export interface Measure {
	id: string;
	time?: TimeSig;
	group?: number[];
	bpm?: number;
	key?: number;
	tempos?: TempoChange[];
	events: ScoreEvent[];
}

/**
 * One instrument (a part). Every track has the same measures, and their meter, key and tempo are kept the same
 * (the editor copies them from the track being edited to the others).
 */
export interface Track {
	/** For this session only (not saved): links the part to its sound while the song is open. */
	id: string;
	name: string;
	tuning: string;
	/** Index into the instrument colours (`--inst-1` …); the part being edited colours the Synth Engine. */
	color?: number;
	/** Mixer: level in dB (0 when absent), pan −1 … 1, mute and solo. */
	volume?: number;
	pan?: number;
	mute?: boolean;
	solo?: boolean;
	measures: Measure[];
}

/** The most instruments a song can have. */
export const MAX_PARTS = 6;
/** Mixer level range in dB. */
export const MIX_MIN_DB = -60;
export const MIX_MAX_DB = 6;

/** A part's mixer level as a gain: 0 when muted, or when another part is soloed and this one isn't. */
export function partGain(score: Score, t: Track): number {
	const soloing = score.tracks.some((x) => x.solo);
	if (t.mute || (soloing && !t.solo)) return 0;
	const db = t.volume ?? 0;
	return db <= MIX_MIN_DB ? 0 : Math.pow(10, db / 20);
}

/** How many instrument colours there are (`--inst-1` … in global.css). */
export const INSTRUMENT_COLORS = 32;

export interface Score {
	version: string;
	tunings: TuningDef[];
	tracks: Track[];
}

let counter = 0;
const session = Math.random().toString(36).slice(2, 6);
export function newId(prefix = 'e'): string {
	counter += 1;
	return `${prefix}${session}${counter.toString(36)}`;
}

export function note(dur: Fraction, str: number, fret: number, extra: Partial<NoteEvent> = {}): NoteEvent {
	return { kind: 'note', id: newId(), dur, pitches: [{ str, fret }], ...extra };
}

export function chord(dur: Fraction, pitches: Pitch[], extra: Partial<NoteEvent> = {}): NoteEvent {
	return { kind: 'note', id: newId(), dur, pitches, ...extra };
}

export function rest(dur: Fraction): RestEvent {
	return { kind: 'rest', id: newId(), dur };
}

export function tuplet(n: number, m: number, events: ScoreEvent[]): TupletEvent {
	return { kind: 'tuplet', id: newId(), n, m, events };
}

export function measure(events: ScoreEvent[] = [], attrs: Partial<Measure> = {}): Measure {
	return { id: newId('m'), events, ...attrs };
}

export function emptyScore(tuning: TuningDef = DEFAULT_TUNING): Score {
	return {
		version: '0.1',
		tunings: [structuredClone(tuning)],
		tracks: [
			{
				id: newId('t'),
				name: 'Guitar',
				tuning: tuning.id,
				color: 0,
				measures: [measure([], { time: { num: 4, den: 4 }, group: [1, 1, 1, 1], bpm: 120, key: 0 })]
			}
		]
	};
}

export function trackTuning(score: Score, track: Track): TuningDef {
	return score.tunings.find((t) => t.id === track.tuning) ?? DEFAULT_TUNING;
}

/** Visits every event, depth first, in written order. */
export function* walk(events: ScoreEvent[]): Generator<ScoreEvent> {
	for (const e of events) {
		yield e;
		if (e.kind === 'tuplet') yield* walk(e.events);
	}
}

/** Deep copy with fresh ids (for paste). */
export function cloneWithNewIds<T extends ScoreEvent>(e: T): T {
	const c = structuredClone(e);
	const renew = (x: ScoreEvent) => {
		x.id = newId();
		if (x.kind === 'tuplet') x.events.forEach(renew);
	};
	renew(c);
	return c;
}

export const timeFraction = (t: TimeSig) => frac(t.num, t.den);
