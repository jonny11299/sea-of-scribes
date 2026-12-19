import {
	type Fraction,
	ZERO,
	add,
	sub,
	mul,
	frac,
	gt,
	lt,
	lte,
	gte,
	min,
	isZero,
	sum,
	eq
} from './fraction';
import { decompose, decomposeRests, isNoteValue } from './durations';
import type { NoteEvent, RestEvent, ScoreEvent, Track, TupletEvent } from './model';
import { type ResolvedMeasure, resolveMeasures } from './meter';

/** Real length of an event (written length scaled by its own tuplet ratio, if it is a tuplet). */
export function realLength(e: ScoreEvent): Fraction {
	if (e.kind === 'tuplet') return mul(writtenLength(e.events.map(realLength)), frac(e.m, e.n));
	return e.dur;
}

/** Written length of a tuplet's contents (before the ratio is applied). */
export function tupletWrittenLength(t: TupletEvent): Fraction {
	return sum(t.events.map(realLength));
}

const writtenLength = (xs: Fraction[]) => sum(xs);

export function eventsLength(events: ScoreEvent[]): Fraction {
	return sum(events.map(realLength));
}

export interface TupletRef {
	id: string;
	n: number;
	m: number;
}

/** One drawn glyph (note, chord or rest). A logical event can be drawn as several tied beats. */
export interface LayoutBeat {
	event: NoteEvent | RestEvent;
	measureIndex: number;
	/** Start within the measure, real time. */
	start: Fraction;
	/** The glyph's written value (standard or single-dotted). */
	written: Fraction;
	/** Real length after tuplets. */
	real: Fraction;
	/** Enclosing tuplets, outermost first. */
	tuplets: TupletRef[];
	/** Automatic ties from splitting a long note (not the user's T tie). */
	tieFromPrev: boolean;
	tieToNext: boolean;
	part: number;
	parts: number;
	/** True for segments of a note that started in an earlier measure. */
	carried: boolean;
}

export type FillStatus = 'full' | 'underfull' | 'overfull';

export interface MeasureLayout {
	index: number;
	resolved: ResolvedMeasure;
	carryIn: Fraction;
	beats: LayoutBeat[];
	/** Length of what is in the measure (carried part + own events, clipped spill). */
	content: Fraction;
	fill: FillStatus;
	/** How much is missing (underfull) or extra (overfull). Zero when full. */
	delta: Fraction;
	/** Part of the last event that continues into the next measure. */
	spillOut: Fraction;
}

export interface EventPosition {
	measureIndex: number;
	/** Start in the measure, real time. */
	start: Fraction;
	length: Fraction;
}

export interface TrackLayout {
	measures: MeasureLayout[];
	positions: Map<string, EventPosition>;
	/** Absolute start of each measure from the start of the track (whole notes). */
	measureStarts: Fraction[];
}

export function layoutTrack(track: Track, groupSize = 8): TrackLayout {
	const resolved = resolveMeasures(track, groupSize);
	const measures: MeasureLayout[] = [];
	const positions = new Map<string, EventPosition>();
	const measureStarts: Fraction[] = [];
	let abs = ZERO;

	let carry: { event: NoteEvent | RestEvent; left: Fraction; part: number; parts: number } | null =
		null;

	track.measures.forEach((m, index) => {
		const r = resolved[index];
		const cap = r.capacity;
		measureStarts.push(abs);
		abs = add(abs, cap);
		const beats: LayoutBeat[] = [];
		let pos = ZERO;
		const carryIn = carry ? carry.left : ZERO;

		// 1. Segments carried from a note that started earlier.
		if (carry) {
			const here = min(carry.left, cap);
			const values = carry.event.kind === 'rest' ? decomposeRests(here) : decompose(here);
			const remaining = sub(carry.left, here);
			values.forEach((v, i) => {
				const last = i === values.length - 1 && isZero(remaining);
				beats.push({
					event: carry!.event,
					measureIndex: index,
					start: pos,
					written: v,
					real: v,
					tuplets: [],
					tieFromPrev: carry!.event.kind === 'note',
					tieToNext: carry!.event.kind === 'note' && !last,
					part: carry!.part + i,
					parts: 0,
					carried: true
				});
				pos = add(pos, v);
			});
			carry = isZero(remaining)
				? null
				: { ...carry, left: remaining, part: carry.part + values.length };
		}

		// 2. The measure's own events.
		let spillOut = ZERO;
		let over = false;
		const own = m.events;
		own.forEach((e, i) => {
			const len = realLength(e);
			positions.set(e.id, { measureIndex: index, start: pos, length: len });
			const space = sub(cap, pos);
			const isLast = i === own.length - 1;
			if (e.kind !== 'tuplet' && gt(len, space) && gt(space, ZERO) && isLast && !carry) {
				// Split at the barline; the rest spills into the next measure(s).
				const values = e.kind === 'rest' ? decomposeRests(space) : decompose(space);
				values.forEach((v, j) => {
					beats.push(leaf(e, index, pos, v, v, [], j > 0, e.kind === 'note', j));
					pos = add(pos, v);
				});
				spillOut = sub(len, space);
				carry = { event: e, left: spillOut, part: values.length, parts: 0 };
				return;
			}
			if (gt(add(pos, len), cap)) over = true;
			pos = layEvent(e, index, pos, [], frac(1), beats);
		});

		const content = carry && !isZero(spillOut) ? cap : pos;
		let fill: FillStatus = 'full';
		let delta = ZERO;
		if (over || gt(content, cap)) {
			fill = 'overfull';
			delta = sub(content, cap);
		} else if (lt(content, cap) && !(carry && carry.event && gte(carryIn, cap))) {
			fill = 'underfull';
			delta = sub(cap, content);
		}
		measures.push({ index, resolved: r, carryIn, beats, content, fill, delta, spillOut });
	});

	// Fix up parts counts across measures for split notes.
	const counts = new Map<string, number>();
	for (const ml of measures) for (const b of ml.beats) counts.set(b.event.id, (counts.get(b.event.id) ?? 0) + 1);
	for (const ml of measures) for (const b of ml.beats) b.parts = counts.get(b.event.id)!;

	return { measures, positions, measureStarts };
}

function leaf(
	e: NoteEvent | RestEvent,
	measureIndex: number,
	start: Fraction,
	written: Fraction,
	real: Fraction,
	tuplets: TupletRef[],
	tieFromPrev: boolean,
	tieToNext: boolean,
	part: number
): LayoutBeat {
	const isNote = e.kind === 'note';
	return {
		event: e,
		measureIndex,
		start,
		written,
		real,
		tuplets,
		tieFromPrev: isNote && tieFromPrev,
		tieToNext: isNote && tieToNext,
		part,
		parts: 0,
		carried: false
	};
}

/** Lays out an event (recursing into tuplets) and returns the position after it. */
function layEvent(
	e: ScoreEvent,
	measureIndex: number,
	pos: Fraction,
	tuplets: TupletRef[],
	scale: Fraction,
	out: LayoutBeat[]
): Fraction {
	if (e.kind === 'tuplet') {
		const inner = [...tuplets, { id: e.id, n: e.n, m: e.m }];
		const s = mul(scale, frac(e.m, e.n));
		for (const c of e.events) pos = layEvent(c, measureIndex, pos, inner, s, out);
		return pos;
	}
	const values = isNoteValue(e.dur) ? [e.dur] : e.kind === 'rest' ? decomposeRests(e.dur) : decompose(e.dur);
	values.forEach((v, j) => {
		const real = mul(v, scale);
		out.push(leaf(e, measureIndex, pos, v, real, tuplets, j > 0, j < values.length - 1, j));
		pos = add(pos, real);
	});
	return pos;
}

/** Measures whose fill is not exactly full. */
export function fillReport(layout: TrackLayout): { index: number; fill: FillStatus; delta: Fraction }[] {
	return layout.measures
		.filter((m) => m.fill !== 'full')
		.map((m) => ({ index: m.index, fill: m.fill, delta: m.delta }));
}

/** Free space at the end of a measure, counting carried notes. Never negative. */
export function spaceLeft(layout: TrackLayout, measureIndex: number): Fraction {
	const ml = layout.measures[measureIndex];
	if (!ml) return ZERO;
	if (ml.fill === 'overfull' || !isZero(ml.spillOut)) return ZERO;
	const used = ml.content;
	return lte(used, ml.resolved.capacity) ? sub(ml.resolved.capacity, used) : ZERO;
}

export { eq };
