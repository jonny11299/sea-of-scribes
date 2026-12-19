/**
 * Exact rational numbers. All musical time in the engine is a fraction of a whole note.
 * Plain objects (not classes) so scores survive structuredClone / JSON for undo snapshots.
 */
export interface Fraction {
	readonly n: number;
	readonly d: number;
}

function gcd(a: number, b: number): number {
	a = Math.abs(a);
	b = Math.abs(b);
	while (b) [a, b] = [b, a % b];
	return a || 1;
}

export function frac(n: number, d = 1): Fraction {
	if (!Number.isInteger(n) || !Number.isInteger(d)) throw new Error(`Fraction needs integers: ${n}/${d}`);
	if (d === 0) throw new Error('Fraction with zero denominator');
	if (d < 0) {
		n = -n;
		d = -d;
	}
	const g = gcd(n, d);
	return { n: n / g, d: d / g };
}

export const ZERO = frac(0);
export const ONE = frac(1);

export const add = (a: Fraction, b: Fraction) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Fraction, b: Fraction) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Fraction, b: Fraction) => frac(a.n * b.n, a.d * b.d);
export const div = (a: Fraction, b: Fraction) => {
	if (b.n === 0) throw new Error('Division by zero fraction');
	return frac(a.n * b.d, a.d * b.n);
};
export const cmp = (a: Fraction, b: Fraction) => Math.sign(a.n * b.d - b.n * a.d);
export const eq = (a: Fraction, b: Fraction) => a.n === b.n && a.d === b.d;
export const lt = (a: Fraction, b: Fraction) => cmp(a, b) < 0;
export const lte = (a: Fraction, b: Fraction) => cmp(a, b) <= 0;
export const gt = (a: Fraction, b: Fraction) => cmp(a, b) > 0;
export const gte = (a: Fraction, b: Fraction) => cmp(a, b) >= 0;
export const isZero = (a: Fraction) => a.n === 0;
export const min = (a: Fraction, b: Fraction) => (lte(a, b) ? a : b);
export const max = (a: Fraction, b: Fraction) => (gte(a, b) ? a : b);
export const toNumber = (a: Fraction) => a.n / a.d;
export const sum = (xs: Fraction[]) => xs.reduce(add, ZERO);

export function toString(a: Fraction): string {
	return a.d === 1 ? `${a.n}` : `${a.n}/${a.d}`;
}

/** Parses "3/16", "1", "-2/4". */
export function parse(s: string): Fraction {
	const m = /^\s*(-?\d+)\s*(?:\/\s*(\d+))?\s*$/.exec(s);
	if (!m) throw new Error(`Not a fraction: "${s}"`);
	return frac(parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 1);
}

/** Nearest fraction with the given denominator (used by the quantizer). */
export function fromNumber(x: number, d: number): Fraction {
	return frac(Math.round(x * d), d);
}
