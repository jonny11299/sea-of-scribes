/**
 * Edits that change how much time something takes (lengthening a note, making a tuplet) work on the
 * music as one stream of time, then lay it back into measures:
 *
 * 1. `flatten`: the top-level events from a measure on, in order, with the gap at the end of any
 *    short measure (except the last) turned into rests, so the stream keeps everyone's time.
 * 2. The edit changes the stream. `growInto` makes room after something that got longer: it writes
 *    over notes and rests, but never over a tuplet; a tuplet in the way is pushed right, and the
 *    push is taken up by the next rests so the rest of the song stays in place.
 * 3. `pack`: lays the stream into measures by their capacities. A note or rest that crosses a barline
 *    becomes separate pieces, notes tied. A tuplet that crosses is split at the barline into two
 *    tuplets of the same ratio, when the split lands on values that can be written; otherwise it
 *    moves to the next measure and rests fill the gap. Packing stops as soon as the stream is back in
 *    step with the measures as they were, so the rest of the score isn't touched.
 */
import { type Fraction, ZERO, add, sub, mul, frac, eq, gt, lt, lte, isZero, min } from './fraction';
import { decompose, decomposeRests, isNoteValue } from './durations';
import { type Leaf } from './tree';
import { type ScoreEvent, type Track, type NoteEvent, type TupletEvent, newId, measure as newMeasure } from './model';
import { type TrackLayout, realLength } from './layout';
import type { ResolvedMeasure } from './meter';

export interface Item {
	e: ScoreEvent;
	/** Real length. */
	len: Fraction;
	/** Where it was before the edit; null for anything the edit made or changed. */
	orig: { measure: number; start: Fraction; first: boolean } | null;
}

export const item = (e: ScoreEvent): Item => ({ e, len: realLength(e), orig: null });

/** Rests lasting `len`, as plain values. Throws if `len` can't be written. */
export function restsFor(len: Fraction): ScoreEvent[] {
	try {
		return decomposeRests(len).map((d) => ({ kind: 'rest' as const, id: newId(), dur: d }));
	} catch {
		throw new Error("That leaves a length that can't be written as rests");
	}
}

/** The stream from measure `m0` to the end. */
export function flatten(track: Track, layout: TrackLayout, m0: number): Item[] {
	const items: Item[] = [];
	const last = track.measures.length - 1;
	for (let k = m0; k <= last; k++) {
		const ml = layout.measures[k];
		track.measures[k].events.forEach((e, i) => {
			const p = layout.positions.get(e.id)!;
			items.push({ e, len: realLength(e), orig: { measure: k, start: add(layout.measureStarts[k], p.start), first: i === 0 } });
		});
		if (k < last && ml.fill === 'underfull') items.push(...restsFor(ml.delta).map(item));
	}
	return items;
}

/**
 * Makes `amount` of room at index `i`: covered notes and rests go, a partly covered one leaves rests
 * for its remainder. A tuplet is never written over: it and what follows are pushed right, and the
 * push is taken out of the next rests. Returns the index of the first item the edit didn't touch.
 */
export function growInto(items: Item[], i: number, amount: Fraction): number {
	let left = amount;
	while (gt(left, ZERO) && i < items.length) {
		const it = items[i];
		if (it.e.kind === 'tuplet') break;
		if (lte(it.len, left)) {
			items.splice(i, 1);
			left = sub(left, it.len);
			continue;
		}
		const rem = restsFor(sub(it.len, left)).map(item);
		items.splice(i, 1, ...rem);
		return i + rem.length;
	}
	if (isZero(left)) return i;
	// Pushed right: take the push out of the rests that follow.
	let j = i;
	while (gt(left, ZERO) && j < items.length) {
		const it = items[j];
		if (it.e.kind !== 'rest') {
			j++;
			continue;
		}
		const take = min(it.len, left);
		left = sub(left, take);
		if (eq(take, it.len)) items.splice(j, 1);
		else {
			const rem = restsFor(sub(it.len, take)).map(item);
			items.splice(j, 1, ...rem);
			j += rem.length;
		}
	}
	return j;
}

/** A leaf as pieces of the given values: the first keeps the id and marks, notes are tied in between. */
function pieces(e: Leaf, values: Fraction[], tieAtEnd: boolean | undefined): Leaf[] {
	return values.map((v, i) => {
		const last = i === values.length - 1;
		let x: Leaf;
		if (i === 0) x = e;
		else if (e.kind === 'note') {
			const { accent: _a, beam: _b, ...rest } = e;
			void _a;
			void _b;
			x = { ...rest, id: newId(), pitches: e.pitches.map(({ tech: _t, ...p }) => (void _t, { ...p })) } as NoteEvent;
		} else x = { kind: 'rest', id: newId(), dur: v };
		x.dur = v;
		if (x.kind === 'note') {
			if (!last || tieAtEnd) x.tie = true;
			else delete x.tie;
		}
		return x;
	});
}

const values = (e: Leaf, len: Fraction) => (e.kind === 'rest' ? decomposeRests(len) : decompose(len));

/**
 * Cuts a leaf at written position `at`: tied pieces before the cut, and one leaf for the rest
 * (keeping the original tie). Null if the part before can't be written.
 */
function cutLeaf(e: Leaf, at: Fraction): [Leaf[], Leaf] | null {
	let a: Fraction[];
	try {
		a = values(e, at);
	} catch {
		return null;
	}
	const restLen = sub(e.dur, at);
	let rest: Leaf;
	if (e.kind === 'note') {
		const { accent: _a, beam: _b, ...r } = e;
		void _a;
		void _b;
		rest = { ...r, id: newId(), dur: restLen, pitches: e.pitches.map(({ tech: _t, ...p }) => (void _t, { ...p })) } as NoteEvent;
	} else rest = { kind: 'rest', id: newId(), dur: restLen };
	const before = pieces(e, a, true);
	return [before, rest];
}

/** Splits a leaf at written position `at` into pieces on both sides. Null if either side can't be written. */
function splitLeaf(e: Leaf, at: Fraction): [Leaf[], Leaf[]] | null {
	const c = cutLeaf(e, at);
	if (!c) return null;
	try {
		const r = c[1];
		return [c[0], pieces(r, values(r, r.dur), r.kind === 'note' ? r.tie : undefined)];
	} catch {
		return null;
	}
}

/** Splits a container's events at written position `w`. Null if the split can't be written. */
function splitEvents(events: ScoreEvent[], w: Fraction): [ScoreEvent[], ScoreEvent[]] | null {
	const first: ScoreEvent[] = [];
	const second: ScoreEvent[] = [];
	let acc = ZERO;
	for (const c of events) {
		const len = realLength(c);
		const end = add(acc, len);
		if (lte(end, w)) first.push(c);
		else if (lte(w, acc)) second.push(c);
		else {
			const at = sub(w, acc);
			if (c.kind === 'tuplet') {
				const r = splitTuplet(c, at);
				if (!r) return null;
				first.push(r[0]);
				second.push(r[1]);
			} else {
				const r = splitLeaf(c, at);
				if (!r) return null;
				first.push(...r[0]);
				second.push(...r[1]);
			}
		}
		acc = end;
	}
	return [first, second];
}

/** Splits a tuplet at real time `at` into two tuplets of the same ratio. Null if that can't be written. */
export function splitTuplet(t: TupletEvent, at: Fraction): [TupletEvent, TupletEvent] | null {
	const r = splitEvents(t.events, mul(at, frac(t.n, t.m)));
	if (!r || !r[0].length || !r[1].length) return null;
	return [
		{ ...t, events: r[0] },
		{ kind: 'tuplet', id: newId(), n: t.n, m: t.m, events: r[1] }
	];
}

/**
 * Lays the stream into measures from `m0` on. `editEnd` is the first item the edit didn't touch:
 * from there, at the first barline where an item sits where it was, packing stops.
 */
export function pack(track: Track, resolved: ResolvedMeasure[], layout: TrackLayout, m0: number, items: Item[], editEnd: number) {
	const cap = (k: number) => (resolved[k] ?? resolved[resolved.length - 1]).capacity;
	const out: ScoreEvent[][] = [[]];
	let k = m0;
	let space = cap(k);
	let stopAt: number | null = null;
	/** Rest time added to move a tuplet to the next measure, taken back out of the next rests. */
	let debt = ZERO;
	const queue = items.slice();
	let i = 0;
	const place = (e: ScoreEvent) => {
		out[k - m0].push(e);
		space = sub(space, realLength(e));
	};
	while (i < queue.length) {
		const it = queue[i];
		if (!gt(space, ZERO)) {
			k++;
			out.push([]);
			space = cap(k);
			const o = it.orig;
			if (i >= editEnd && o && o.first && o.measure === k && k < layout.measureStarts.length && eq(o.start, layout.measureStarts[k])) {
				stopAt = k;
				break;
			}
		}
		const e = it.e;
		if (gt(debt, ZERO) && e.kind === 'rest') {
			const take = min(it.len, debt);
			debt = sub(debt, take);
			queue.splice(i, 1, ...(eq(take, it.len) ? [] : restsFor(sub(it.len, take)).map(item)));
			continue;
		}
		if (lte(it.len, space)) {
			// Something the edit made that isn't one note value is written as tied pieces.
			if (e.kind !== 'tuplet' && !it.orig && !isNoteValue(e.dur)) {
				try {
					pieces(e, values(e, e.dur), e.kind === 'note' ? e.tie : undefined).forEach(place);
				} catch {
					place(e);
				}
			} else place(e);
			i++;
			continue;
		}
		if (e.kind !== 'tuplet') {
			const r = cutLeaf(e, space);
			if (r) {
				r[0].forEach(place);
				// The rest goes on as one item, cut again at the next barline if needed.
				queue[i] = item(r[1]);
				continue;
			}
			place(e);
			i++;
			continue;
		}
		const parts = splitTuplet(e, space);
		if (parts) {
			place(parts[0]);
			queue[i] = item(parts[1]);
			continue;
		}
		if (eq(space, cap(k))) throw new Error("That tuplet is longer than a measure and can't be split at the barline");
		// Can't be split here: move it to the next measure and rest until then.
		debt = add(debt, space);
		restsFor(space).forEach(place);
	}
	const end = stopAt ?? track.measures.length;
	for (let j = 0; j < out.length && m0 + j < (stopAt ?? Infinity); j++) {
		const idx = m0 + j;
		while (track.measures.length <= idx) track.measures.push(newMeasure());
		track.measures[idx].events = out[j];
	}
	// Measures the stream no longer reaches (it got shorter) are left empty.
	for (let idx = m0 + out.length; idx < end; idx++) track.measures[idx].events = [];
}
