import { type Fraction, frac, mul, div, sub, gte, gt, eq, isZero, ZERO } from './fraction';

/** Standard (undotted) note values from whole down to 1/128. */
export const STANDARD: Fraction[] = [1, 2, 4, 8, 16, 32, 64, 128].map((d) => frac(1, d));
const DOT = frac(3, 2);

export const isPowerOfTwo = (x: number) => x > 0 && (x & (x - 1)) === 0;

/** A plain standard value (1/2^k). */
export function isStandard(f: Fraction): boolean {
	return f.n === 1 && isPowerOfTwo(f.d) && f.d <= 128;
}

/** A standard value with one dot (3/2^k). */
export function isDotted(f: Fraction): boolean {
	return f.n === 3 && isPowerOfTwo(f.d) && f.d >= 2 && f.d <= 256;
}

/** Single-glyph values: standard or single-dotted. */
export function isNoteValue(f: Fraction): boolean {
	return isStandard(f) || isDotted(f);
}

/** The undotted base of a note value (3/16 → 1/8). */
export function baseValue(f: Fraction): Fraction {
	return isDotted(f) ? div(f, DOT) : f;
}

/** Toggles the dot: 1/8 ↔ 3/16. Non note-values are returned unchanged. */
export function toggleDot(f: Fraction): Fraction {
	if (isDotted(f)) return div(f, DOT);
	if (isStandard(f) && f.d < 128) return mul(f, DOT);
	return f;
}

/** Halves a value (quarter → 8th), keeping a dot. Stops at 1/128. */
export function shorter(f: Fraction): Fraction {
	const b = baseValue(f);
	if (b.d >= 128) return f;
	return mul(f, frac(1, 2));
}

/** Doubles a value (8th → quarter), keeping a dot. Stops at whole (or dotted half). */
export function longer(f: Fraction): Fraction {
	const r = mul(f, frac(2));
	if (isDotted(f) ? r.d < 2 : r.d < 1 || r.n > 1) return f;
	return r;
}

/**
 * Splits a length into tied note values, largest first, greedy. Dotted values allowed.
 * 5/16 → [1/4, 1/16]; 3/8 → [3/8]; 7/16 → [3/8, 1/16].
 * Throws if the length is not a sum of values ≥ 1/128.
 */
export function decompose(len: Fraction, allowDots = true): Fraction[] {
	const out: Fraction[] = [];
	let rest = len;
	let guard = 0;
	while (gt(rest, ZERO)) {
		if (++guard > 64) throw new Error(`Cannot decompose ${len.n}/${len.d} into note values`);
		let picked: Fraction | null = null;
		for (const s of STANDARD) {
			if (allowDots && s.d <= 64) {
				const dotted = mul(s, DOT);
				if (gte(rest, dotted) && gt(dotted, ZERO)) {
					picked = dotted;
					break;
				}
			}
			if (gte(rest, s)) {
				picked = s;
				break;
			}
		}
		if (!picked) throw new Error(`Cannot decompose ${len.n}/${len.d} into note values`);
		out.push(picked);
		rest = sub(rest, picked);
	}
	return out;
}

/** Rests used for padding never use dots, which reads more clearly. */
export function decomposeRests(len: Fraction): Fraction[] {
	return isZero(len) ? [] : decompose(len, false);
}

export function valueName(f: Fraction): string {
	const b = baseValue(f);
	const names: Record<number, string> = {
		1: 'whole',
		2: 'half',
		4: 'quarter',
		8: '8th',
		16: '16th',
		32: '32nd',
		64: '64th',
		128: '128th'
	};
	const name = isNoteValue(f) ? names[b.d] : `${f.n}/${f.d}`;
	return isDotted(f) ? `dotted ${name}` : name;
}

export { eq };
