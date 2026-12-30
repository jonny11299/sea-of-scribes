import type { NoteEvent, Pitch, ScoreEvent } from './model';
import { walk } from './model';
import { type TuningDef, openStrings } from './tunings';

export const MAX_FRET = 24;

export function pitchOf(tuning: TuningDef, p: Pitch): number {
	return openStrings(tuning)[p.str] + p.fret;
}

/** Whether a fret is past what the instrument can play (below the open string, or above the highest fret). */
export function outOfRange(fret: number, maxFret = MAX_FRET): boolean {
	return fret < 0 || fret > maxFret;
}

/** Cost per half step a fret is outside 0 … maxFret: any playable fingering beats one that isn't. */
const OUT_COST = 1000;
/** Cost per fret a chord stretches past 5 (it was refused before; writing is never blocked now). */
const SPAN_COST = 40;

/**
 * Finds string/fret pairs for a set of MIDI pitches, one string each.
 * Prefers the given strings (keeps the hand where it was), then a small fret span, then low frets.
 * A pitch the tuning can't reach still gets a string: the one it is nearest to playable on, with its fret outside
 * 0 … maxFret (negative below the open string). Tab marks those in red (`outOfRange`). Returns null only when there
 * are more pitches than strings.
 */
export function fingerChord(
	pitches: number[],
	tuning: TuningDef,
	prefer: (number | undefined)[] = [],
	maxFret = MAX_FRET,
	nearFret?: number
): Pitch[] | null {
	const open = openStrings(tuning);
	const strings = open.length - 1;
	if (pitches.length > strings) return null;
	let best: { cost: number; result: Pitch[] } | null = null;
	const used = new Set<number>();
	const current: Pitch[] = [];
	const search = (i: number) => {
		if (i === pitches.length) {
			const frets = current.map((p) => p.fret).filter((f) => f > 0 && f <= maxFret);
			const span = frets.length ? Math.max(...frets) - Math.min(...frets) : 0;
			let cost = span * 4 + (pitches.length > 1 ? Math.max(0, span - 5) * SPAN_COST : 0);
			current.forEach((p, j) => {
				cost += (p.fret < 0 ? -p.fret : Math.max(0, p.fret - maxFret)) * OUT_COST;
				if (prefer[j] !== undefined && prefer[j] !== p.str) cost += 10 + Math.abs(prefer[j]! - p.str) * 2;
				cost += nearFret !== undefined ? Math.abs(p.fret - nearFret) : Math.abs(p.fret) * 0.5;
			});
			if (!best || cost < best.cost) best = { cost, result: current.map((p) => ({ ...p })) };
			return;
		}
		for (let s = 1; s <= strings; s++) {
			if (used.has(s)) continue;
			used.add(s);
			current.push({ str: s, fret: pitches[i] - open[s] });
			search(i + 1);
			current.pop();
			used.delete(s);
		}
	};
	search(0);
	return best ? (best as { result: Pitch[] }).result : null;
}

/** Re-fingers one note so it sounds `midi`, staying on its string if it can. */
export function refingerPitch(p: Pitch, midi: number, tuning: TuningDef, maxFret = MAX_FRET): Pitch | null {
	const open = openStrings(tuning);
	const fret = midi - open[p.str];
	if (fret >= 0 && fret <= maxFret) return { ...p, fret };
	const r = fingerChord([midi], tuning, [p.str], maxFret, p.fret);
	return r ? { ...p, ...r[0] } : null;
}

function noteEvents(events: ScoreEvent[]): NoteEvent[] {
	return [...walk(events)].filter((e): e is NoteEvent => e.kind === 'note');
}

/**
 * Transposes: pitches move by `semitones` and are re-fingered. Each note keeps its string when the new fret is
 * playable, so a shape slides along the neck; it changes string only when it must.
 */
export function transposePitches(
	events: ScoreEvent[],
	semitones: number,
	tuning: TuningDef,
	maxFret = MAX_FRET
): void {
	retargetPitches(events, tuning, tuning, semitones, maxFret);
}

/**
 * Re-fingers events for a new tuning so they keep sounding the same pitches (plus an optional shift). A pitch the
 * tuning can't reach gets an out-of-range fret (see fingerChord); only a chord with more notes than strings throws.
 */
export function retargetPitches(
	events: ScoreEvent[],
	from: TuningDef,
	to: TuningDef,
	semitones = 0,
	maxFret = MAX_FRET
): void {
	const notes = noteEvents(events);
	const planned = notes.map((n) => {
		const midis = n.pitches.map((p) => pitchOf(from, p) + semitones);
		const fing = fingerChord(
			midis,
			to,
			n.pitches.map((p) => p.str),
			maxFret,
			Math.round(n.pitches.reduce((a, p) => a + p.fret, 0) / n.pitches.length) + (from === to ? semitones : 0)
		);
		if (!fing) throw new Error(`A chord of ${midis.length} notes needs ${midis.length} strings`);
		return fing;
	});
	notes.forEach((n, i) => {
		n.pitches = n.pitches.map((p, j) => ({ ...p, str: planned[i][j].str, fret: planned[i][j].fret }));
	});
}

/** A run's lowest fret counts as at least this: open strings and the first frets are easy to reach. */
export const RUN_FLOOR = 3;
/** A note this many frets or more above the run's lowest fret goes up a string. */
export const RUN_REACH = 5;

/**
 * String and fret for a single note that follows a run. `run` is the notes just before it that sit on one
 * string, nearest last. The note stays on the run's string unless it is RUN_REACH frets or more above
 * the run's lowest fret (counted as at least RUN_FLOOR), when it moves to the next higher string.
 * A note below the string's open note goes to the nearest lower string that has it.
 * Returns null when there's no run to follow.
 */
export function runFinger(midi: number, tuning: TuningDef, run: Pitch[], maxFret = MAX_FRET): Pitch | null {
	if (!run.length) return null;
	const open = openStrings(tuning);
	const count = open.length - 1;
	const s = run[run.length - 1].str;
	const low = Math.max(RUN_FLOOR, Math.min(...run.map((p) => p.fret)));
	const f = midi - open[s];
	if (f >= 0 && f <= maxFret && f < low + RUN_REACH) return { str: s, fret: f };
	if (f >= 0) {
		const up = s - 1; // 1 = highest string
		if (up >= 1) {
			const f2 = midi - open[up];
			if (f2 >= 0 && f2 <= maxFret) return { str: up, fret: f2 };
		}
		return f <= maxFret ? { str: s, fret: f } : null;
	}
	for (let t = s + 1; t <= count; t++) {
		const f2 = midi - open[t];
		if (f2 >= 0 && f2 <= maxFret) return { str: t, fret: f2 };
	}
	return null;
}
