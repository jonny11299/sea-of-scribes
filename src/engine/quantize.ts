/**
 * The render step: a raw take → notation, on a chosen grid (or several).
 *
 * The take is cut into windows: quarter notes, restarting at every group start, with a shorter window
 * where a group doesn't divide into quarters (23/16 grouped 8+8+7 → 5 quarters and a 3/16 window).
 * Each window picks the grid that fits its notes best, with a bias toward the simpler grid, so straight
 * passages don't turn into needless triplets. Tuplet grids only apply to full quarter windows.
 */
import { type Fraction, frac, add, sub, mul, div, toNumber, lt, gt, lte, eq, ZERO, max as fmax } from './fraction';
import type { NoteEvent, Pitch, ScoreEvent, TimeSig, Tech, TupletEvent } from './model';
import { newId, type Track } from './model';
import type { TrackLayout } from './layout';
import type { Take } from './take';
import { type VelocitySettings, DEFAULT_VELOCITY, isAccent } from './velocity';
import { defaultM } from './tuplets';

export type GridId = '1/4' | '1/8' | '1/16' | '1/32' | '1/8t' | '1/16t' | '1/16q' | '1/32t';

export interface GridDef {
	id: GridId;
	label: string;
	/** Grid points per quarter note. */
	perQuarter: number;
	/** Simplicity rank: lower is preferred when fits are close. */
	rank: number;
}

export const GRIDS: GridDef[] = [
	{ id: '1/4', label: '1/4', perQuarter: 1, rank: 0 },
	{ id: '1/8', label: '1/8', perQuarter: 2, rank: 1 },
	{ id: '1/16', label: '1/16', perQuarter: 4, rank: 2 },
	{ id: '1/32', label: '1/32', perQuarter: 8, rank: 4 },
	{ id: '1/8t', label: '1/8 triplet', perQuarter: 3, rank: 3 },
	{ id: '1/16t', label: '1/16 triplet', perQuarter: 6, rank: 5 },
	{ id: '1/16q', label: '1/16 quintuplet', perQuarter: 5, rank: 6 },
	{ id: '1/32t', label: '1/32 triplet', perQuarter: 12, rank: 7 }
];

const gridById = (id: GridId) => GRIDS.find((g) => g.id === id)!;
const isStraight = (g: GridDef) => (g.perQuarter & (g.perQuarter - 1)) === 0;

export interface MeterSpec {
	time: TimeSig;
	group: number[];
}

/** A written tuplet, placed from the start of the render (whole notes, real time). */
export interface TupletSpan {
	at: Fraction;
	len: Fraction;
	n: number;
	m: number;
}

/** The outermost tuplets of a layout from a measure on, for `RenderOptions.tuplets`. */
export function tupletSpans(track: Track, layout: TrackLayout, start: number): TupletSpan[] {
	const out: TupletSpan[] = [];
	const origin = layout.measureStarts[start];
	if (!origin) return out;
	for (const m of track.measures.slice(start))
		for (const e of m.events) {
			if (e.kind !== 'tuplet') continue;
			const p = layout.positions.get(e.id)!;
			out.push({ at: sub(add(layout.measureStarts[p.measureIndex], p.start), origin), len: p.length, n: e.n, m: e.m });
		}
	return out;
}

export interface RenderOptions {
	grids: GridId[];
	/** Extend each note to the next one instead of keeping the played note-off. */
	legato: boolean;
	chordWindowMs: number;
	velocity: VelocitySettings;
	/** Tuplets already written in the target measures; notes played there snap to them. */
	tuplets?: TupletSpan[];
	/** Weight of the simplicity bias. */
	bias?: number;
}

export const DEFAULT_RENDER: RenderOptions = {
	grids: ['1/16'],
	legato: false,
	chordWindowMs: 30,
	velocity: DEFAULT_VELOCITY
};

interface Hit {
	pos: number; // whole notes from take start
	off: number;
	pitches: Pitch[];
	vel: number;
	legato: boolean;
	tech?: Tech;
	// after snapping:
	at?: Fraction;
	end?: Fraction;
}

export interface Window {
	measure: number;
	start: Fraction; // absolute, whole notes
	len: Fraction;
	full: boolean; // a full quarter
	grid: GridDef;
	k: number; // slots in the window
	/** Set when the window is a tuplet that was already written. */
	written?: TupletSpan;
}

export interface RenderResult {
	/** Events for each target measure, in order. */
	measures: ScoreEvent[][];
	meters: MeterSpec[];
	windows: Window[];
	warnings: string[];
}

/** Groups notes that start within the chord window on different strings. Marks H/P on legato notes. */
export function groupHits(take: Take, chordWindowMs: number): Hit[] {
	const notes = take.notes.slice().sort((a, b) => a.on - b.on);
	const qps = take.bpm / 60; // quarters per second
	const hits: Hit[] = [];
	for (const n of notes) {
		const pos = n.beat / 4;
		const off = pos + ((n.off - n.on) * qps) / 4;
		const last = hits[hits.length - 1];
		const lastOnSec = last ? (last as Hit & { onSec: number }).onSec : -Infinity;
		if (last && (n.on - lastOnSec) * 1000 <= chordWindowMs && !last.pitches.some((p) => p.str === n.str)) {
			last.pitches.push({ str: n.str, fret: n.fret });
			last.off = Math.max(last.off, off);
			last.vel = Math.max(last.vel, n.vel);
			last.legato = last.legato && !!n.legato;
			continue;
		}
		const h = { pos, off, pitches: [{ str: n.str, fret: n.fret }], vel: n.vel, legato: !!n.legato, onSec: n.on };
		hits.push(h);
	}
	// Hammer-ons and pull-offs: a legato single note after a note on the same string.
	for (let i = 1; i < hits.length; i++) {
		const h = hits[i];
		if (!h.legato || h.pitches.length !== 1) continue;
		const prev = hits[i - 1].pitches.find((p) => p.str === h.pitches[0].str);
		if (!prev || prev.fret === h.pitches[0].fret) continue;
		h.tech = h.pitches[0].fret > prev.fret ? 'h' : 'p';
		h.pitches[0].tech = h.tech;
	}
	return hits.map(({ pos, off, pitches, vel, legato, tech }) => ({ pos, off, pitches, vel, legato, tech }));
}

/** Windows for a run of measures. */
export function buildWindows(meters: MeterSpec[]): { windows: Omit<Window, 'grid' | 'k'>[]; measureStarts: Fraction[] } {
	const windows: Omit<Window, 'grid' | 'k'>[] = [];
	const measureStarts: Fraction[] = [];
	let abs = ZERO;
	const q = frac(1, 4);
	meters.forEach((m, mi) => {
		measureStarts.push(abs);
		let pos = abs;
		for (const g of m.group) {
			let left = frac(g, m.time.den);
			while (gt(left, ZERO)) {
				const len = lte(q, left) ? q : left;
				windows.push({ measure: mi, start: pos, len, full: eq(len, q) });
				pos = add(pos, len);
				left = sub(left, len);
			}
		}
		abs = add(abs, frac(m.time.num, m.time.den));
	});
	measureStarts.push(abs);
	return { windows, measureStarts };
}

/** Cuts the written tuplets out of the windows and gives each its own. */
function withWritten(windows: RawWindow[], spans: TupletSpan[]): RawWindow[] {
	let out = windows;
	for (const s of spans) {
		const end = add(s.at, s.len);
		const next: RawWindow[] = [];
		let placed = false;
		for (const w of out) {
			const wEnd = add(w.start, w.len);
			if (lte(wEnd, s.at) || lte(end, w.start)) {
				next.push(w);
				continue;
			}
			if (lt(w.start, s.at)) next.push({ ...w, len: sub(s.at, w.start), full: false });
			if (!placed) next.push({ measure: w.measure, start: s.at, len: s.len, full: false, written: s });
			placed = true;
			if (lt(end, wEnd)) next.push({ ...w, start: end, len: sub(wEnd, end), full: false });
		}
		out = next;
	}
	return out;
}

type RawWindow = Omit<Window, 'grid' | 'k'>;

/** Straight grid step (whole notes) for a grid. */
const stepOf = (g: GridDef) => frac(1, 4 * g.perQuarter);

function allowedGrids(w: Omit<Window, 'grid' | 'k'>, grids: GridDef[], fallback: GridDef): { grid: GridDef; k: number }[] {
	// A written tuplet offers its own units, or halves of them for faster playing.
	if (w.written) return [1, 2].map((x) => ({ grid: { ...fallback, rank: x }, k: w.written!.n * x }));
	const out: { grid: GridDef; k: number }[] = [];
	for (const g of grids) {
		if (w.full) out.push({ grid: g, k: g.perQuarter });
		else if (isStraight(g)) {
			const k = div(w.len, stepOf(g));
			if (k.d === 1 && k.n >= 1) out.push({ grid: g, k: k.n });
		}
	}
	if (!out.length) {
		const k = div(w.len, stepOf(fallback));
		out.push({ grid: fallback, k: Math.max(1, Math.round(toNumber(k))) });
	}
	return out;
}

/**
 * Renders a take into measures. `meters` gives the target measures' meters; more are added with the
 * last meter until the take fits.
 */
export function renderTake(take: Take, meters: MeterSpec[], opts: RenderOptions, takeIdAttr = take.id): RenderResult {
	const warnings: string[] = [];
	const grids = (opts.grids.length ? opts.grids : ['1/16' as GridId]).map(gridById);
	const straight = grids.filter(isStraight);
	const finestStraight = straight.length
		? straight.reduce((a, b) => (a.perQuarter > b.perQuarter ? a : b))
		: gridById(meters[0] && meters[0].time.den >= 16 ? '1/16' : '1/8');
	const bias = opts.bias ?? 0.004;

	// Notes from the count-in stay in the take but aren't rendered. A slightly early first note is.
	const played = take.notes.filter((n) => n.beat >= -0.5);
	if (played.length < take.notes.length) warnings.push(`${take.notes.length - played.length} notes played in the count-in left out`);
	const hits = groupHits({ ...take, notes: played }, opts.chordWindowMs);
	const lastOff = hits.reduce((m, h) => Math.max(m, h.off, h.pos), 0);

	// Enough measures to hold the take.
	const ms = meters.slice();
	if (!ms.length) ms.push({ time: { num: 4, den: 4 }, group: [1, 1, 1, 1] });
	let total = ms.reduce((s, m) => s + m.time.num / m.time.den, 0);
	while (total < lastOff - 1e-9) {
		ms.push(ms[ms.length - 1]);
		total += ms[ms.length - 1].time.num / ms[ms.length - 1].time.den;
	}
	const { windows: plain, measureStarts } = buildWindows(ms);
	const raw = withWritten(plain, opts.tuplets ?? []);

	// Assign each hit to the window containing it.
	const byWindow: Hit[][] = raw.map(() => []);
	for (const h of hits) {
		const p = Math.max(0, h.pos);
		let wi = raw.findIndex((w) => p >= toNumber(w.start) - 1e-9 && p < toNumber(add(w.start, w.len)) - 1e-9);
		if (wi < 0) wi = raw.length - 1;
		byWindow[wi].push(h);
	}

	// Choose a grid per window and snap.
	const windows: Window[] = raw.map((w, wi) => {
		const inside = byWindow[wi];
		const options = allowedGrids(w, grids, finestStraight);
		if (!inside.length) {
			const fine = allowedGrids(w, [finestStraight], finestStraight)[0];
			return { ...w, grid: fine.grid, k: fine.k };
		}
		let best: { grid: GridDef; k: number; cost: number } | null = null;
		const quarter = 0.25;
		for (const o of options) {
			const step = toNumber(w.len) / o.k;
			const used = new Set<number>();
			let cost = o.grid.rank * bias;
			for (const h of inside) {
				const i = Math.max(0, Math.min(o.k, Math.round((h.pos - toNumber(w.start)) / step)));
				const err = (h.pos - (toNumber(w.start) + i * step)) / quarter;
				cost += err * err;
				if (used.has(i)) cost += 1; // two hits on one point
				used.add(i);
			}
			if (!best || cost < best.cost) best = { ...o, cost };
		}
		return { ...w, grid: best!.grid, k: best!.k };
	});

	windows.forEach((w, wi) => {
		const step = div(w.len, frac(w.k));
		for (const h of byWindow[wi]) {
			const i = Math.max(0, Math.min(w.k, Math.round((h.pos - toNumber(w.start)) / toNumber(step))));
			h.at = add(w.start, mul(step, frac(i))); // i === k lands on the next window's start
		}
	});

	// Merge hits that snapped to the same point into one chord.
	const snapped: Hit[] = [];
	for (const h of hits.slice().sort((a, b) => toNumber(a.at!) - toNumber(b.at!))) {
		const last = snapped[snapped.length - 1];
		if (last && eq(last.at!, h.at!)) {
			for (const p of h.pitches) if (!last.pitches.some((q) => q.str === p.str)) last.pitches.push(p);
			last.off = Math.max(last.off, h.off);
			last.vel = Math.max(last.vel, h.vel);
			continue;
		}
		snapped.push(h);
	}
	if (snapped.length < hits.length) warnings.push(`${hits.length - snapped.length} notes merged into chords by the grid`);

	const endOfTake = measureStarts[measureStarts.length - 1];
	const windowAt = (x: number) =>
		windows.find((w) => x >= toNumber(w.start) - 1e-9 && x < toNumber(add(w.start, w.len)) - 1e-9) ?? windows[windows.length - 1];
	const snapPoint = (x: number): Fraction => {
		const w = windowAt(x);
		const step = div(w.len, frac(w.k));
		const i = Math.max(0, Math.min(w.k, Math.round((x - toNumber(w.start)) / toNumber(step))));
		return add(w.start, mul(step, frac(i)));
	};

	// Note ends.
	snapped.forEach((h, i) => {
		const next = snapped[i + 1]?.at ?? endOfTake;
		let end = opts.legato ? next : snapPoint(h.off);
		if (lt(next, end)) end = next;
		if (lte(end, h.at!)) {
			const w = windowAt(toNumber(h.at!));
			end = add(h.at!, div(w.len, frac(w.k)));
			if (lt(next, end)) end = next;
		}
		h.end = end;
	});

	const measures = buildEvents(snapped, windows, ms, opts, takeIdAttr, finestStraight);
	return { measures, meters: ms, windows, warnings };
}

interface Piece {
	a: Fraction;
	b: Fraction;
	hit: Hit | null;
}

function piecesFor(w: Window, hits: Hit[]): Piece[] {
	const start = w.start;
	const end = add(w.start, w.len);
	const out: Piece[] = [];
	let pos = start;
	for (const h of hits) {
		if (!lt(h.at!, end) || !gt(h.end!, start)) continue;
		const a = fmax(h.at!, start);
		const b = lt(h.end!, end) ? h.end! : end;
		if (gt(a, pos)) out.push({ a: pos, b: a, hit: null });
		out.push({ a, b, hit: h });
		pos = b;
	}
	if (lt(pos, end)) out.push({ a: pos, b: end, hit: null });
	return out;
}

/** Whether every boundary in the window falls on the straight grid, so a tuplet isn't needed. */
function fitsStraight(pieces: Piece[], w: Window, straightStep: Fraction): boolean {
	return pieces.every((p) => div(sub(p.a, w.start), straightStep).d === 1 && div(sub(p.b, w.start), straightStep).d === 1);
}

function buildEvents(
	hits: Hit[],
	windows: Window[],
	meters: MeterSpec[],
	opts: RenderOptions,
	takeIdAttr: string,
	finestStraight: GridDef
): ScoreEvent[][] {
	const out: ScoreEvent[][] = meters.map(() => []);
	const straightStep = stepOf(finestStraight);
	// The event currently drawing each hit, so straight continuations extend it.
	const open = new Map<Hit, { event: NoteEvent; straight: boolean; endsAt: Fraction }>();
	let lastRest: { event: { dur: Fraction }; measure: number; endsAt: Fraction } | null = null;

	const newNote = (h: Hit, dur: Fraction, first: boolean): NoteEvent => {
		const n: NoteEvent = {
			kind: 'note',
			id: newId(),
			dur,
			// By string, as everywhere else, rather than in the order the strum hit them.
			pitches: h.pitches.map((p) => (first ? { ...p } : { str: p.str, fret: p.fret })).sort((x, y) => x.str - y.str),
			take: takeIdAttr,
			vel: h.vel
		};
		if (first && isAccent(h.vel, opts.velocity, h.legato)) n.accent = true;
		return n;
	};

	windows.forEach((w) => {
		const pieces = piecesFor(w, hits);
		const useTuplet = w.written ? pieces.some((p) => p.hit) : !isStraight(w.grid) && !fitsStraight(pieces, w, straightStep);
		const target = out[w.measure];
		if (!useTuplet) {
			for (const p of pieces) {
				const len = sub(p.b, p.a);
				if (p.hit) {
					const cur = open.get(p.hit);
					if (cur && cur.straight && eq(cur.endsAt, p.a)) {
						cur.event.dur = add(cur.event.dur, len);
						cur.endsAt = p.b;
					} else {
						if (cur) cur.event.tie = true;
						const n = newNote(p.hit, len, !cur);
						target.push(n);
						open.set(p.hit, { event: n, straight: true, endsAt: p.b });
					}
					lastRest = null;
				} else if (lastRest && lastRest.measure === w.measure && eq(lastRest.endsAt, p.a)) {
					lastRest.event.dur = add(lastRest.event.dur, len);
					lastRest.endsAt = p.b;
				} else {
					const r: ScoreEvent = { kind: 'rest', id: newId(), dur: len };
					target.push(r);
					lastRest = { event: r, measure: w.measure, endsAt: p.b };
				}
			}
			return;
		}
		// Tuplet window: n = slots, written in units so that n units take a quarter.
		const n = w.written?.n ?? w.k;
		const m = w.written?.m ?? defaultM(n);
		const unit = w.written ? div(mul(w.len, frac(n, m)), frac(w.k)) : frac(1, 4 * m);
		const step = div(w.len, frac(w.k));
		const t: TupletEvent = { kind: 'tuplet', id: newId(), n, m, events: [] };
		for (const p of pieces) {
			const slots = div(sub(p.b, p.a), step);
			const written = mul(unit, slots);
			if (p.hit) {
				const cur = open.get(p.hit);
				if (cur) cur.event.tie = true;
				const ev = newNote(p.hit, written, !cur);
				t.events.push(ev);
				open.set(p.hit, { event: ev, straight: false, endsAt: p.b });
			} else t.events.push({ kind: 'rest', id: newId(), dur: written });
		}
		target.push(t);
		lastRest = null;
	});
	return out;
}
