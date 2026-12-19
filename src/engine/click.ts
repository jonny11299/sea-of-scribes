import { type Fraction, frac, toNumber, lt } from './fraction';
import type { ResolvedMeasure } from './meter';

export type ClickLevel = 'bar' | 'group' | 'pulse';

export interface Click {
	/** Position in the measure (whole notes). */
	at: Fraction;
	level: ClickLevel;
}

/**
 * The click for one measure. The pulse is the denominator unit for x/1…x/8 and the eighth note for /16 and finer,
 * restarting at every group so group starts always click. The bar start is the strongest accent,
 * other group starts are accented (when `accentGroups`), the rest are plain pulses.
 * 23/16 grouped 8+8+7 → clicks at 16ths 0,2,4,6 | 8,10,12,14 | 16,18,20,22.
 */
export function clickPattern(m: ResolvedMeasure, accentGroups = true): Click[] {
	const step = m.time.den >= 16 ? m.time.den / 8 : 1;
	const out: Click[] = [];
	let pos = 0;
	m.group.forEach((g, gi) => {
		for (let u = 0; u < g; u += step) {
			const level: ClickLevel = pos + u === 0 ? 'bar' : u === 0 && accentGroups && gi > 0 ? 'group' : 'pulse';
			out.push({ at: frac(pos + u, m.time.den), level });
		}
		pos += g;
	});
	return out;
}

/** Seconds per whole note at a quarter-note BPM. */
export const secondsPerWhole = (bpm: number) => (60 / bpm) * 4;

export interface TimedClick {
	time: number; // seconds from the start of the first measure
	level: ClickLevel;
	measure: number;
}

/**
 * Click times for a run of measures, following the measures' tempos (including mid-measure changes).
 */
export function clickTimes(measures: ResolvedMeasure[], accentGroups = true): TimedClick[] {
	const out: TimedClick[] = [];
	let t0 = 0;
	measures.forEach((m, mi) => {
		const seg = tempoSegments(m);
		for (const c of clickPattern(m, accentGroups)) out.push({ time: t0 + timeAt(seg, c.at), level: c.level, measure: mi });
		t0 += timeAt(seg, m.capacity);
	});
	return out;
}

interface Segment {
	at: Fraction;
	bpm: number;
}

export function tempoSegments(m: ResolvedMeasure): Segment[] {
	const segs: Segment[] = [{ at: frac(0), bpm: m.bpm }];
	for (const t of m.tempos) {
		if (toNumber(t.at) === 0) segs[0] = { at: frac(0), bpm: t.bpm };
		else segs.push({ at: t.at, bpm: t.bpm });
	}
	return segs;
}

/** Seconds from the start of the measure to position `pos`, through the tempo segments. */
export function timeAt(segs: Segment[], pos: Fraction): number {
	let t = 0;
	for (let i = 0; i < segs.length; i++) {
		const start = segs[i].at;
		const end = segs[i + 1]?.at;
		if (!lt(start, pos)) break;
		const stop = end && lt(end, pos) ? end : pos;
		t += (toNumber(stop) - toNumber(start)) * secondsPerWhole(segs[i].bpm);
	}
	return t;
}

