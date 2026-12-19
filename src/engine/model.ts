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

export interface Track {
	name: string;
	tuning: string;
	measures: Measure[];
}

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
				name: 'Guitar',
				tuning: tuning.id,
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
