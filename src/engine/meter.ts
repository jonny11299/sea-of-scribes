import type { Measure, TimeSig, TempoChange, Track } from './model';
import { type Fraction, frac, parse as parseFrac } from './fraction';

/**
 * Default grouping for a meter, in units of the denominator.
 * - Simple meters over 1, 2 or 4: one group per beat (4/4 → 1+1+1+1).
 * - 6, 9, 12 over 8 or 16: groups of three (6/8 → 3+3).
 * - Otherwise: groups of `size`, remainder last (23/16, size 8 → 8+8+7).
 */
export function defaultGrouping(t: TimeSig, size: number): number[] {
	if (t.den <= 4) return Array(t.num).fill(1);
	if (t.num % 3 === 0 && [6, 9, 12].includes(t.num)) return Array(t.num / 3).fill(3);
	const s = Math.max(1, Math.floor(size));
	const out: number[] = [];
	let left = t.num;
	while (left > s) {
		out.push(s);
		left -= s;
	}
	if (left > 0) out.push(left);
	return out;
}

/** Alt+G: 8+8+7 → 8+7+8 → 7+8+8 → 8+8+7. */
export function rotateGrouping(g: number[]): number[] {
	return g.length < 2 ? g.slice() : [...g.slice(1), g[0]];
}

export const groupingToString = (g: number[]) => g.join('+');
export const timeToString = (t: TimeSig) => `${t.num}/${t.den}`;

export type MeterEntry =
	| { kind: 'time'; time: TimeSig; group?: number[] }
	| { kind: 'group'; group: number[] };

/**
 * Parses the meter box: "23/16", "8+7+8/16", or "8+7+8" (grouping only).
 * Throws with a user-facing message.
 */
export function parseMeterEntry(text: string): MeterEntry {
	const t = text.replace(/\s+/g, '');
	if (!t) throw new Error('Type a meter like 23/16 or 8+7+8/16');
	let m = /^(\d+(?:\+\d+)*)\/(\d+)$/.exec(t);
	if (m) {
		const parts = m[1].split('+').map((x) => parseInt(x, 10));
		const den = parseInt(m[2], 10);
		if (!(den > 0 && (den & (den - 1)) === 0) || den > 64)
			throw new Error('The bottom number must be 1, 2, 4, 8, 16, 32 or 64');
		if (parts.some((p) => p <= 0)) throw new Error('Groups must be positive');
		const num = parts.reduce((a, b) => a + b, 0);
		if (num > 128) throw new Error('That meter is too long');
		return parts.length > 1
			? { kind: 'time', time: { num, den }, group: parts }
			: { kind: 'time', time: { num, den } };
	}
	m = /^(\d+(?:\+\d+)+)$/.exec(t);
	if (m) {
		const parts = m[1].split('+').map((x) => parseInt(x, 10));
		if (parts.some((p) => p <= 0)) throw new Error('Groups must be positive');
		return { kind: 'group', group: parts };
	}
	if (/^\d+$/.test(t)) throw new Error('Add a bottom number (e.g. 7/8) or a second group (e.g. 4+3)');
	throw new Error('Type a meter like 23/16, 8+7+8/16 or 8+7+8');
}

export interface ResolvedMeasure {
	index: number;
	time: TimeSig;
	group: number[];
	/** Tempo at the start of the measure. */
	bpm: number;
	key: number;
	tempos: TempoChange[];
	capacity: Fraction;
	/** Attributes that change at this measure (for display). */
	changes: { time: boolean; group: boolean; bpm: boolean; key: boolean };
}

export const DEFAULTS = { time: { num: 4, den: 4 }, bpm: 120, key: 0 };

/** Effective attributes per measure, following inheritance and the default grouping rules. */
export function resolveMeasures(track: Track, groupSize = 8): ResolvedMeasure[] {
	const out: ResolvedMeasure[] = [];
	let time: TimeSig = DEFAULTS.time;
	let group: number[] | null = null;
	let bpm = DEFAULTS.bpm;
	let key = DEFAULTS.key;
	const lastGroupFor = new Map<string, number[]>();
	track.measures.forEach((m: Measure, index) => {
		const prev = { time, group, bpm, key };
		if (m.time) time = m.time;
		const timeChanged = index === 0 || prev.time.num !== time.num || prev.time.den !== time.den;
		if (m.group && sum(m.group) === time.num) group = m.group;
		else if (timeChanged || !group || sum(group) !== time.num)
			group = lastGroupFor.get(timeToString(time)) ?? defaultGrouping(time, groupSize);
		lastGroupFor.set(timeToString(time), group);
		if (m.bpm) bpm = m.bpm;
		const tempos = (m.tempos ?? []).slice();
		if (m.key !== undefined) key = m.key;
		out.push({
			index,
			time,
			group,
			bpm,
			key,
			tempos,
			capacity: frac(time.num, time.den),
			changes: {
				time: timeChanged,
				group: index === 0 || !prev.group || groupingToString(prev.group) !== groupingToString(group),
				bpm: index === 0 || prev.bpm !== bpm,
				key: index === 0 || prev.key !== key
			}
		});
		// Mid-measure tempo changes carry into later measures.
		if (tempos.length) bpm = tempos[tempos.length - 1].bpm;
	});
	return out;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function parseTime(s: string): TimeSig {
	const m = /^(\d+)\/(\d+)$/.exec(s.trim());
	if (!m) throw new Error(`Not a time signature: ${s}`);
	return { num: parseInt(m[1], 10), den: parseInt(m[2], 10) };
}

export function parseGroup(s: string): number[] {
	return s.split('+').map((x) => {
		const n = parseInt(x, 10);
		if (!(n > 0)) throw new Error(`Bad grouping: ${s}`);
		return n;
	});
}

export { parseFrac };
