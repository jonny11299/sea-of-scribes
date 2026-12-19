import type { Measure, ScoreEvent, Track, TupletEvent, NoteEvent, RestEvent } from './model';

export interface Location {
	measureIndex: number;
	/** The array holding the event: a measure's events or a tuplet's events. */
	container: ScoreEvent[];
	index: number;
	/** Enclosing tuplets, outermost first. */
	parents: TupletEvent[];
	event: ScoreEvent;
}

export function locate(track: Track, id: string): Location | null {
	for (let mi = 0; mi < track.measures.length; mi++) {
		const r = find(track.measures[mi].events, id, []);
		if (r) return { measureIndex: mi, ...r };
	}
	return null;
}

function find(
	container: ScoreEvent[],
	id: string,
	parents: TupletEvent[]
): Omit<Location, 'measureIndex'> | null {
	for (let i = 0; i < container.length; i++) {
		const e = container[i];
		if (e.id === id) return { container, index: i, parents, event: e };
		if (e.kind === 'tuplet') {
			const r = find(e.events, id, [...parents, e]);
			if (r) return r;
		}
	}
	return null;
}

export type Leaf = NoteEvent | RestEvent;

export interface LeafRef {
	event: Leaf;
	measureIndex: number;
}

/** Notes and rests of a track in written order. */
export function leaves(track: Track): LeafRef[] {
	const out: LeafRef[] = [];
	track.measures.forEach((m: Measure, measureIndex) => {
		const rec = (events: ScoreEvent[]) => {
			for (const e of events) {
				if (e.kind === 'tuplet') rec(e.events);
				else out.push({ event: e, measureIndex });
			}
		};
		rec(m.events);
	});
	return out;
}

export function leavesOf(e: ScoreEvent): Leaf[] {
	if (e.kind !== 'tuplet') return [e];
	return e.events.flatMap(leavesOf);
}

/**
 * The sibling range covering a set of leaves: the deepest container holding them all,
 * and the first and last child indices in it. Null if they are in different measures.
 */
export function siblingRange(
	track: Track,
	ids: string[]
): { measureIndex: number; container: ScoreEvent[]; start: number; end: number; parents: TupletEvent[] } | null {
	const locs = ids.map((id) => locate(track, id)).filter((l): l is Location => !!l);
	if (!locs.length) return null;
	const mi = locs[0].measureIndex;
	if (locs.some((l) => l.measureIndex !== mi)) return null;
	// Common parent chain prefix.
	let depth = 0;
	for (;;) {
		const p = locs[0].parents[depth];
		if (!p || locs.some((l) => l.parents[depth] !== p)) break;
		depth++;
	}
	const parents = locs[0].parents.slice(0, depth);
	const container = depth === 0 ? track.measures[mi].events : parents[depth - 1].events;
	const topIndex = (l: Location) => {
		const child = l.parents[depth] ?? l.event;
		return container.indexOf(child);
	};
	const idx = locs.map(topIndex);
	return { measureIndex: mi, container, start: Math.min(...idx), end: Math.max(...idx), parents };
}
