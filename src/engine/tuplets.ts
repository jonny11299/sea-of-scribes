import { type Fraction, frac, mul, sub, gte, sum } from './fraction';
import { STANDARD, decomposeRests, isPowerOfTwo } from './durations';
import { type ScoreEvent, type TupletEvent, rest, tuplet } from './model';
import { realLength } from './layout';

/**
 * Default M for N: the largest power of two below N (3:2, 5:4, 7:4, 9:8, 13:8).
 * A duplet is 2:3. Other powers of two (4, 8, 16) follow the duplet: 4:3, 8:6, 16:12.
 */
export function defaultM(n: number): number {
	if (n < 2) throw new Error('A tuplet needs at least 2 notes');
	if (isPowerOfTwo(n)) return (n * 3) / 2;
	let p = 1;
	while (p * 2 < n) p *= 2;
	return p;
}

/** Parses the tuplet box: "5" or "5:3". */
export function parseTupletEntry(text: string): { n: number; m: number } {
	const m = /^\s*(\d+)\s*(?::\s*(\d+))?\s*$/.exec(text);
	if (!m) throw new Error('Type N or N:M, e.g. 5 or 7:8');
	const n = parseInt(m[1], 10);
	if (n < 2) throw new Error('A tuplet needs at least 2 notes');
	if (n > 64) throw new Error('That tuplet is too large');
	const mm = m[2] ? parseInt(m[2], 10) : defaultM(n);
	if (mm < 1) throw new Error('M must be at least 1');
	if (mm === n) throw new Error(`${n}:${mm} doesn't change anything`);
	return { n, m: mm };
}

/** The smallest standard value u with n × u ≥ length. */
export function tupletUnit(n: number, length: Fraction): Fraction {
	const ascending = STANDARD.slice().reverse(); // 1/128 … 1
	for (const u of ascending) if (gte(mul(u, frac(n)), length)) return u;
	throw new Error('Selection is too long for that tuplet');
}

/**
 * Wraps events[start..end] (inclusive) of a container in an N:M tuplet, padding with rests
 * to N units. The written values of the selected notes don't change. Returns the new tuplet.
 */
export function applyTuplet(
	container: ScoreEvent[],
	start: number,
	end: number,
	n: number,
	m: number
): TupletEvent {
	if (start < 0 || end >= container.length || start > end) throw new Error('Nothing selected');
	const selected = container.slice(start, end + 1);
	const written = sum(selected.map(realLength));
	const unit = tupletUnit(n, written);
	const padding = padRests(sub(mul(unit, frac(n)), written), unit).map(rest);
	const t = tuplet(n, m, [...selected, ...padding]);
	container.splice(start, end - start + 1, t);
	return t;
}

/** Rests that pad a tuplet out: whole units, with any smaller remainder first. */
export function padRests(pad: Fraction, unit: Fraction): Fraction[] {
	const units = Math.floor((pad.n * unit.d) / (pad.d * unit.n));
	const remainder = sub(pad, mul(unit, frac(units)));
	return [...decomposeRests(remainder), ...Array<Fraction>(units).fill(unit)];
}

/** Replaces a tuplet with its contents, unscaled (the inverse of applying it). */
export function removeTuplet(container: ScoreEvent[], index: number): void {
	const t = container[index];
	if (!t || t.kind !== 'tuplet') throw new Error('Not a tuplet');
	container.splice(index, 1, ...t.events);
}

/** The unit a tuplet was built on (its written length divided by N). */
export function unitOf(t: TupletEvent): Fraction {
	return mul(sum(t.events.map(realLength)), frac(1, t.n));
}
