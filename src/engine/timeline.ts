/**
 * The song as a line in time, for the Record tab: where each measure starts in quarter notes and in seconds, and
 * the tempo between. Positions on the Record tab are in quarter notes from the song's start (MIDI keeps its beats
 * when the tempo changes); seconds come from here. Past the last written measure the song goes on in its last
 * meter and tempo.
 */
import { toNumber } from './fraction';
import type { ResolvedMeasure } from './meter';
import type { TimeSig } from './model';

export interface TimelineMeasure {
	index: number;
	/** Start, in quarter notes and in seconds. */
	q: number;
	sec: number;
	/** Length in quarter notes. */
	len: number;
	time: TimeSig;
	group: number[];
	/** Written in the score (not one of the measures the song is extended by). */
	written: boolean;
}

export interface Timeline {
	measures: TimelineMeasure[];
	/** Tempo from each point on: quarter note, seconds there, BPM (quarters a minute). */
	segments: { q: number; sec: number; bpm: number }[];
}

/** The song's timeline, with `extra` measures after the written ones. */
export function timeline(resolved: ResolvedMeasure[], extra = 64): Timeline {
	const measures: TimelineMeasure[] = [];
	const segments: Timeline['segments'] = [];
	let q = 0;
	let sec = 0;
	let bpm = resolved[0]?.bpm ?? 120;
	const tempoAt = (at: number, to: number) => {
		sec += ((at - q) * 60) / bpm;
		q = at;
		if (to !== bpm || !segments.length) segments.push({ q, sec, bpm: to });
		bpm = to;
	};
	const last = resolved[resolved.length - 1];
	// The song goes on in its last meter, at the tempo in force at its end.
	const endBpm = last ? (last.tempos.at(-1)?.bpm ?? last.bpm) : 120;
	const all = [...resolved, ...Array.from({ length: extra }, () => last && { ...last, bpm: endBpm, tempos: [], changes: { time: false, group: false, bpm: false, key: false } })].filter(Boolean);
	all.forEach((m, i) => {
		tempoAt(q, m.bpm);
		const start = { q, sec };
		const len = toNumber(m.capacity) * 4;
		for (const t of m.tempos) tempoAt(start.q + toNumber(t.at) * 4, t.bpm);
		measures.push({ index: i, q: start.q, sec: start.sec, len, time: m.time, group: m.group, written: i < resolved.length });
		tempoAt(start.q + len, bpm);
	});
	if (!segments.length) segments.push({ q: 0, sec: 0, bpm });
	return { measures, segments };
}

/** The segment in force at quarter `q` (or the one at seconds `sec`). */
function segmentAt(tl: Timeline, q: number, by: 'q' | 'sec' = 'q') {
	let s = tl.segments[0];
	for (const x of tl.segments) if (x[by] <= q + 1e-9) s = x;
	return s;
}

export function qToSec(tl: Timeline, q: number): number {
	const s = segmentAt(tl, q);
	return s.sec + ((q - s.q) * 60) / s.bpm;
}

export function secToQ(tl: Timeline, sec: number): number {
	const s = segmentAt(tl, sec, 'sec');
	return s.q + ((sec - s.sec) * s.bpm) / 60;
}

export const bpmAt = (tl: Timeline, q: number) => segmentAt(tl, q).bpm;

/** The measure holding quarter `q` (the first or last one when outside). */
export function measureAt(tl: Timeline, q: number): TimelineMeasure {
	let m = tl.measures[0];
	for (const x of tl.measures) if (x.q <= q + 1e-9) m = x;
	return m;
}

/** A measure's beat positions in quarters: its grouping's pulses (an 8th-note meter's pulses are 8ths). */
export function beatsOf(m: TimelineMeasure): number[] {
	const unit = 4 / m.time.den;
	const out: number[] = [];
	for (let i = 0; i < m.time.num; i++) out.push(m.q + i * unit);
	return out;
}
