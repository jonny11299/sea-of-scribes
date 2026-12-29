import { describe, it, expect } from 'vitest';
import { frac, add, mul, eq, parse, toString, cmp } from '../src/engine/fraction';
import { decompose, toggleDot, shorter, longer, isDotted } from '../src/engine/durations';
import { note, rest, tuplet, measure, type Track } from '../src/engine/model';
import { realLength, layoutTrack, fillReport } from '../src/engine/layout';
import { applyTuplet, defaultM, parseTupletEntry, tupletUnit } from '../src/engine/tuplets';
import { defaultGrouping, parseMeterEntry, rotateGrouping, resolveMeasures } from '../src/engine/meter';

const f = (s: string) => parse(s);
const track = (...measures: ReturnType<typeof measure>[]): Track => ({ id: 't', name: 'G', tuning: 'standard', measures });

describe('fractions', () => {
	it('reduces and does exact arithmetic', () => {
		expect(frac(2, 8)).toEqual({ n: 1, d: 4 });
		expect(add(frac(1, 8), frac(1, 16))).toEqual(frac(3, 16));
		expect(cmp(frac(1, 3), frac(1, 4))).toBe(1);
		expect(toString(frac(4, 2))).toBe('2');
		expect(parse('23/16')).toEqual({ n: 23, d: 16 });
	});
});

describe('durations (time model)', () => {
	it('quarter = 1/4, dotted eighth = 3/16, triplet eighth = 1/12', () => {
		expect(toggleDot(frac(1, 8))).toEqual(frac(3, 16));
		expect(isDotted(frac(3, 16))).toBe(true);
		expect(mul(frac(1, 8), frac(2, 3))).toEqual(frac(1, 12));
		const t = tuplet(3, 2, [note(frac(1, 8), 1, 0), note(frac(1, 8), 1, 0), note(frac(1, 8), 1, 0)]);
		const layout = layoutTrack(track(measure([t], { time: { num: 1, den: 4 } })));
		expect(layout.measures[0].beats.map((b) => b.real)).toEqual([frac(1, 12), frac(1, 12), frac(1, 12)]);
	});

	it('shorter / longer keep the dot and stop at the ends', () => {
		expect(shorter(frac(1, 4))).toEqual(frac(1, 8));
		expect(shorter(frac(3, 8))).toEqual(frac(3, 16));
		expect(longer(frac(1, 8))).toEqual(frac(1, 4));
		expect(longer(frac(1, 1))).toEqual(frac(1, 1));
		expect(shorter(frac(1, 128))).toEqual(frac(1, 128));
	});

	it('decomposes lengths into tied standard values', () => {
		expect(decompose(frac(5, 16))).toEqual([frac(1, 4), frac(1, 16)]);
		expect(decompose(frac(7, 16))).toEqual([frac(3, 8), frac(1, 16)]);
		expect(decompose(frac(3, 8))).toEqual([frac(3, 8)]);
	});
});

describe('tuplet rules', () => {
	it('default M is the largest power of two below N; duplet is 2:3', () => {
		expect([3, 5, 6, 7, 9, 11, 13].map(defaultM)).toEqual([2, 4, 4, 4, 8, 8, 8]);
		expect(defaultM(2)).toBe(3);
	});

	it('parses N and N:M', () => {
		expect(parseTupletEntry('5')).toEqual({ n: 5, m: 4 });
		expect(parseTupletEntry('5:3')).toEqual({ n: 5, m: 3 });
		expect(parseTupletEntry('7:8')).toEqual({ n: 7, m: 8 });
		expect(() => parseTupletEntry('1')).toThrow();
		expect(() => parseTupletEntry('x')).toThrow();
	});

	it('unit is the smallest standard value u with N×u ≥ length', () => {
		expect(tupletUnit(3, frac(3, 8))).toEqual(frac(1, 8));
		expect(tupletUnit(5, frac(3, 8))).toEqual(frac(1, 8));
		expect(tupletUnit(5, frac(1, 4))).toEqual(frac(1, 16));
	});

	const sel = () => [note(f('1/8'), 6, 0), note(f('1/16'), 5, 2), note(f('1/16'), 5, 4), note(f('1/8'), 4, 0)];

	it('8th+16th+16th+8th, press 3 → 8th triplet lasting a quarter', () => {
		const c = sel();
		const t = applyTuplet(c, 0, 3, 3, defaultM(3));
		expect(c).toHaveLength(1);
		expect(t.events).toHaveLength(4); // no padding
		expect(realLength(t)).toEqual(frac(1, 4));
	});

	it('same notes, press 5 → five 8ths (two rests added) in the time of four, a half note', () => {
		const c = sel();
		const t = applyTuplet(c, 0, 3, 5, defaultM(5));
		expect(t.events).toHaveLength(6);
		expect(t.events.slice(4).map((e) => [e.kind, (e as { dur: unknown }).dur])).toEqual([
			['rest', frac(1, 8)],
			['rest', frac(1, 8)]
		]);
		expect(realLength(t)).toEqual(frac(1, 2));
	});

	it('a quintuplet lasting one quarter is five 16ths', () => {
		const c = [note(f('1/16'), 1, 0), note(f('1/16'), 1, 0), note(f('1/16'), 1, 0), note(f('1/16'), 1, 0), note(f('1/16'), 1, 0)];
		const t = applyTuplet(c, 0, 4, 5, 4);
		expect(realLength(t)).toEqual(frac(1, 4));
	});

	it('written notes keep their written values; real length scales by M/N', () => {
		const c = sel();
		applyTuplet(c, 0, 3, 3, 2);
		const layout = layoutTrack(track(measure(c, { time: { num: 1, den: 4 } })));
		const beats = layout.measures[0].beats;
		expect(beats.map((b) => b.written)).toEqual([f('1/8'), f('1/16'), f('1/16'), f('1/8')]);
		expect(beats.map((b) => b.real)).toEqual([f('1/12'), f('1/24'), f('1/24'), f('1/12')]);
		expect(layout.measures[0].fill).toBe('full');
	});

	it('nests: select notes inside a tuplet and press a number again', () => {
		const c = [note(f('1/16'), 3, 2), note(f('1/32'), 3, 4), note(f('1/32'), 3, 5), note(f('1/32'), 3, 4), rest(f('1/32'))];
		const outer = applyTuplet(c, 0, 4, 5, 4); // written 3/16 → u = 1/16, padded with a 1/8 rest to 5/16
		expect(realLength(outer)).toEqual(f('1/4'));
		const inner = applyTuplet(outer.events, 1, 3, 3, 2);
		expect(inner.events).toHaveLength(3);
		expect(realLength(inner)).toEqual(f('1/16'));
		// The nested triplet shortens the outer content: (1/16 + 1/16 + 1/32 + 1/8) × 4/5
		expect(realLength(outer)).toEqual(f('9/40'));
		const layout = layoutTrack(track(measure(c, { time: { num: 1, den: 4 } })));
		const inn = layout.measures[0].beats.filter((b) => b.tuplets.length === 2);
		expect(inn).toHaveLength(3);
		expect(inn[0].real).toEqual(mul(mul(f('1/32'), frac(2, 3)), frac(4, 5)));
	});

	it('the draft score measure (23/16 with nested tuplets) adds up', () => {
		const events = [
			note(f('1/8'), 6, 0),
			tuplet(3, 2, [note(f('1/8'), 5, 2), note(f('1/16'), 5, 4), note(f('1/16'), 5, 2), note(f('1/8'), 4, 0)]),
			tuplet(5, 4, [note(f('1/16'), 3, 2), tuplet(3, 2, [note(f('1/32'), 3, 4), note(f('1/32'), 3, 5), note(f('1/32'), 3, 4)]), rest(f('1/16'))])
		];
		// 1/8 + 1/4 + (1/16+1/16+1/16)*4/5 = 3/8 + 3/20
		const l = layoutTrack(track(measure(events, { time: { num: 23, den: 16 } })));
		expect(l.measures[0].content).toEqual(add(f('3/8'), f('3/20')));
		expect(l.measures[0].fill).toBe('underfull');
	});
});

describe('measure fill', () => {
	it('reports underfull and overfull measures', () => {
		const t = track(
			measure([note(f('1/4'), 1, 0)], { time: { num: 2, den: 4 } }),
			measure([note(f('1/4'), 1, 0), note(f('1/4'), 1, 0)]),
			measure([note(f('1/2'), 1, 0), note(f('1/4'), 1, 0), note(f('1/4'), 1, 0)])
		);
		const r = fillReport(layoutTrack(t));
		expect(r).toEqual([
			{ index: 0, fill: 'underfull', delta: f('1/4') },
			{ index: 2, fill: 'overfull', delta: f('1/2') }
		]);
	});

	it('an empty measure is underfull by its whole capacity', () => {
		const l = layoutTrack(track(measure([], { time: { num: 17, den: 16 } })));
		expect(l.measures[0].fill).toBe('underfull');
		expect(l.measures[0].delta).toEqual(f('17/16'));
	});
});

describe('ties across barlines', () => {
	it('splits a long note at the barline into tied standard values, keeping one logical note', () => {
		const n = note(f('1/2'), 1, 5);
		const t = track(measure([note(f('3/8'), 1, 0), n], { time: { num: 3, den: 4 } }), measure([note(f('1/4'), 1, 0)]));
		const l = layoutTrack(t);
		const parts = l.measures.flatMap((m) => m.beats).filter((b) => b.event.id === n.id);
		expect(parts.map((p) => [p.measureIndex, toString(p.written), p.tieFromPrev, p.tieToNext])).toEqual([
			[0, '3/8', false, true],
			[1, '1/8', true, false]
		]);
		expect(l.measures[0].fill).toBe('full');
		expect(l.measures[0].spillOut).toEqual(f('1/8'));
		// next measure: 1/8 carried + 1/4 own = 3/8 of 3/4
		expect(l.measures[1].carryIn).toEqual(f('1/8'));
		expect(l.measures[1].fill).toBe('underfull');
		expect(l.measures[1].beats[1].start).toEqual(f('1/8'));
	});

	it('changing the meter re-splits the same logical note', () => {
		const n = note(f('1/2'), 1, 5);
		const m0 = measure([note(f('3/8'), 1, 0), n], { time: { num: 3, den: 4 } });
		const t = track(m0, measure([]));
		m0.time = { num: 7, den: 8 };
		const l = layoutTrack(t);
		const parts = l.measures.flatMap((m) => m.beats).filter((b) => b.event.id === n.id);
		expect(parts.map((p) => toString(p.written))).toEqual(['1/2']);
		expect(l.measures[0].fill).toBe('full');
		m0.time = { num: 5, den: 8 };
		const l2 = layoutTrack(t);
		const parts2 = l2.measures.flatMap((m) => m.beats).filter((b) => b.event.id === n.id);
		expect(parts2.map((p) => [p.measureIndex, toString(p.written)])).toEqual([
			[0, '1/4'],
			[1, '1/4']
		]);
		expect(parts2.every((p) => p.parts === 2)).toBe(true);
	});

	it('a note longer than a whole measure spills across several', () => {
		const n = note(f('3/4'), 1, 5);
		const t = track(measure([n], { time: { num: 1, den: 4 } }), measure([]), measure([]));
		const l = layoutTrack(t);
		expect(l.measures.map((m) => m.fill)).toEqual(['full', 'full', 'full']);
		expect(l.measures.map((m) => m.beats.length)).toEqual([1, 1, 1]);
	});

	it('non-standard lengths inside a measure are drawn as tied values', () => {
		const n = note(f('5/16'), 1, 0);
		const l = layoutTrack(track(measure([n], { time: { num: 5, den: 16 } })));
		expect(l.measures[0].beats.map((b) => [toString(b.written), b.tieToNext])).toEqual([
			['1/4', true],
			['1/16', false]
		]);
	});

	it('rests split without ties', () => {
		const r = rest(f('1/2'));
		const l = layoutTrack(track(measure([note(f('1/4'), 1, 0), r], { time: { num: 2, den: 4 } }), measure([])));
		const parts = l.measures.flatMap((m) => m.beats).filter((b) => b.event.id === r.id);
		expect(parts.every((p) => !p.tieToNext && !p.tieFromPrev)).toBe(true);
	});
});

describe('meter and grouping', () => {
	it('default grouping: size with remainder last; beats for x/4; threes for compound', () => {
		expect(defaultGrouping({ num: 23, den: 16 }, 8)).toEqual([8, 8, 7]);
		expect(defaultGrouping({ num: 7, den: 8 }, 4)).toEqual([4, 3]);
		expect(defaultGrouping({ num: 4, den: 4 }, 8)).toEqual([1, 1, 1, 1]);
		expect(defaultGrouping({ num: 6, den: 8 }, 4)).toEqual([3, 3]);
		expect(defaultGrouping({ num: 17, den: 16 }, 4)).toEqual([4, 4, 4, 4, 1]);
	});

	it('parses the meter box forms', () => {
		expect(parseMeterEntry('23/16')).toEqual({ kind: 'time', time: { num: 23, den: 16 } });
		expect(parseMeterEntry('8+7+8/16')).toEqual({ kind: 'time', time: { num: 23, den: 16 }, group: [8, 7, 8] });
		expect(parseMeterEntry('8+7+8')).toEqual({ kind: 'group', group: [8, 7, 8] });
		expect(() => parseMeterEntry('7/9')).toThrow();
		expect(() => parseMeterEntry('7')).toThrow();
	});

	it('Alt+G rotates 8+8+7 → 8+7+8 → 7+8+8 → 8+8+7', () => {
		let g = [8, 8, 7];
		g = rotateGrouping(g);
		expect(g).toEqual([8, 7, 8]);
		g = rotateGrouping(g);
		expect(g).toEqual([7, 8, 8]);
		expect(rotateGrouping(g)).toEqual([8, 8, 7]);
	});

	it('inherits attributes and reuses the last grouping of a meter', () => {
		const t = track(
			measure([], { time: { num: 23, den: 16 }, group: [8, 7, 8], bpm: 140 }),
			measure([], { time: { num: 4, den: 4 } }),
			measure([], { time: { num: 23, den: 16 } }),
			measure([], { key: 2 })
		);
		const r = resolveMeasures(t, 8);
		expect(r[1].group).toEqual([1, 1, 1, 1]);
		expect(r[2].group).toEqual([8, 7, 8]);
		expect(r[3].time).toEqual({ num: 23, den: 16 });
		expect(r[3].bpm).toBe(140);
		expect(r[3].key).toBe(2);
		expect(r[2].key).toBe(0);
	});

	it('mid-measure tempo changes carry into later measures', () => {
		const t = track(measure([], { bpm: 140, tempos: [{ at: f('3/16'), bpm: 152 }] }), measure([]));
		expect(resolveMeasures(t)[1].bpm).toBe(152);
	});

	it('eq works on reduced fractions', () => {
		expect(eq(frac(2, 4), frac(1, 2))).toBe(true);
	});
});
