import { describe, it, expect } from 'vitest';
import { renderTake, groupHits, buildWindows, tupletSpans, DEFAULT_RENDER, type RenderOptions } from '../src/engine/quantize';
import { readTake, writeTake, type Take, type TakeNote } from '../src/engine/take';
import { mapVelocity, isAccent, DEFAULT_VELOCITY } from '../src/engine/velocity';
import { toString, frac } from '../src/engine/fraction';
import { layoutTrack } from '../src/engine/layout';
import { Editor } from '../src/engine/editor';
import { emptyScore, type ScoreEvent } from '../src/engine/model';

const BPM = 120; // a quarter = 0.5 s
const q = 0.5;
const mk = (beat: number, len: number, str = 1, fret = 0, extra: Partial<TakeNote> = {}): TakeNote => ({
	on: beat * q,
	off: (beat + len) * q,
	beat,
	str,
	fret,
	vel: 80,
	...extra
});
const take = (notes: TakeNote[]): Take => ({ id: 't1', bpm: BPM, countIn: 1, tuning: 'standard', measure: 0, meters: [], notes });
const FOUR = [{ time: { num: 4, den: 4 }, group: [1, 1, 1, 1] }];
const opts = (o: Partial<RenderOptions> = {}): RenderOptions => ({ ...DEFAULT_RENDER, ...o });

const shape = (events: ScoreEvent[]): string[] =>
	events.map((e) =>
		e.kind === 'tuplet' ? `${e.n}:${e.m}[${shape(e.events).join(' ')}]` : `${e.kind === 'rest' ? 'r' : 'n'}${toString(e.dur)}`
	);

describe('take files', () => {
	it('round-trips', () => {
		const t = take([mk(0, 0.5, 6, 0, { vel: 112 }), mk(0.5, 0.25, 5, 2, { legato: true, vel: 74 })]);
		t.meters = [{ at: 0, time: { num: 23, den: 16 }, group: [8, 8, 7] }];
		const back = readTake(writeTake(t));
		expect(back).toEqual(t);
	});
});

describe('render', () => {
	it('straight 16ths with timing jitter snap to 16ths', () => {
		const jitter = [0.02, -0.03, 0.01, -0.02];
		const notes = [0, 1, 2, 3].map((i) => mk(i * 0.25 + jitter[i], 0.2));
		const r = renderTake(take(notes), FOUR, opts({ grids: ['1/16'] }));
		expect(shape(r.measures[0])).toEqual(['n1/16', 'n1/16', 'n1/16', 'n1/16', 'r3/4']);
	});

	it('picks triplets where they fit and stays straight where it does, with 1/16 + 1/8t', () => {
		const trip = [0, 1 / 3, 2 / 3].map((b) => mk(b + 0.01, 0.3));
		const straight = [1, 1.5].map((b) => mk(b - 0.01, 0.45));
		const r = renderTake(take([...trip, ...straight]), FOUR, opts({ grids: ['1/16', '1/8t'] }));
		const s = shape(r.measures[0]);
		expect(s[0]).toMatch(/^3:2\[/);
		expect(s[1]).toBe('n1/8');
		expect(s[2]).toBe('n1/8');
		expect(r.windows[0].grid.id).toBe('1/8t');
		expect(r.windows[1].grid.id).toBe('1/16');
	});

	it('a single note in a window does not become a needless triplet', () => {
		const r = renderTake(take([mk(0, 1)]), FOUR, opts({ grids: ['1/16', '1/8t'] }));
		expect(shape(r.measures[0])).toEqual(['n1/4', 'r3/4']);
	});

	it('groups chords within the chord window', () => {
		const t = take([mk(0, 1, 6, 0), { ...mk(0, 1, 5, 2), on: 0.02 }, { ...mk(0, 1, 4, 2), on: 0.025 }]);
		expect(groupHits(t, 30)[0].pitches).toHaveLength(3);
		expect(groupHits(t, 10)).toHaveLength(2);
	});

	it('legato notes become H/P and are never accented', () => {
		const t = take([mk(0, 0.25, 3, 5, { vel: 120 }), mk(0.25, 0.25, 3, 7, { vel: 120, legato: true }), mk(0.5, 0.5, 3, 5, { vel: 120, legato: true })]);
		const r = renderTake(t, FOUR, opts());
		const [a, b, c] = r.measures[0] as Extract<ScoreEvent, { kind: 'note' }>[];
		expect(a.accent).toBe(true);
		expect([b.pitches[0].tech, b.accent]).toEqual(['h', undefined]);
		expect(c.pitches[0].tech).toBe('p');
		expect(a.take).toBe('t1');
	});

	it('legato option extends notes to the next one', () => {
		const t = take([mk(0, 0.1), mk(1, 0.1)]);
		expect(shape(renderTake(t, FOUR, opts({ legato: false })).measures[0])).toEqual(['n1/16', 'r3/16', 'n1/16', 'r11/16']);
		expect(shape(renderTake(t, FOUR, opts({ legato: true })).measures[0])).toEqual(['n1/4', 'n3/4']);
	});

	it('a note across the barline stays one logical note', () => {
		const t = take([mk(3, 2)]);
		const r = renderTake(t, FOUR, opts());
		expect(r.measures).toHaveLength(2);
		expect(shape(r.measures[0])).toEqual(['r3/4', 'n1/2']);
		expect(shape(r.measures[1])).toEqual(['r3/4']); // after the 1/4 carried over the barline
		const l = layoutTrack({ id: 't', name: '', tuning: 'standard', measures: r.measures.map((events, i) => ({ id: `m${i}`, events })) });
		expect(l.measures.map((m) => m.fill)).toEqual(['full', 'full']);
	});

	it('windows restart at group starts: 23/16 grouped 8+8+7', () => {
		const { windows } = buildWindows([{ time: { num: 23, den: 16 }, group: [8, 8, 7] }]);
		expect(windows.map((w) => toString(w.len))).toEqual(['1/4', '1/4', '1/4', '1/4', '1/4', '3/16']);
	});

	it('renders odd meters: measures fill exactly', () => {
		const notes = Array.from({ length: 23 }, (_, i) => mk(i * 0.25, 0.2));
		const meters = [{ time: { num: 23, den: 16 }, group: [8, 8, 7] }];
		const r = renderTake(take(notes), meters, opts());
		const l = layoutTrack({ id: 't', name: '', tuning: 'standard', measures: r.measures.map((events, i) => ({ id: `m${i}`, events, time: meters[0].time })) });
		expect(l.measures[0].fill).toBe('full');
		expect(l.measures[0].beats).toHaveLength(23);
	});

	it('snaps to tuplets already written in the target measures', () => {
		const ed = new Editor(emptyScore());
		ed.entryDur = frac(1, 4);
		ed.letter('E');
		ed.entryDur = frac(1, 8);
		for (let i = 0; i < 5; i++) ed.letter('E');
		ed.select(ed.track.measures[0].events[1].id);
		for (let i = 0; i < 4; i++) ed.extend(1);
		ed.tuplet('5');
		const tuplets = tupletSpans(ed.track, ed.layout(), 0);
		expect(tuplets.map((t) => [toString(t.at), toString(t.len), t.n, t.m])).toEqual([['1/4', '1/2', 5, 4]]);
		// A quarter, a quintuplet over two beats with a late hand, a quarter.
		const t = take([mk(0, 1), ...[0, 1, 2, 3, 4].map((i) => mk(1 + i * 0.4 + 0.03, 0.35)), mk(3, 1)]);
		const r = renderTake(t, FOUR, opts({ tuplets, legato: true }));
		expect(shape(r.measures[0])).toEqual(['n1/4', '5:4[n1/8 n1/8 n1/8 n1/8 n1/8]', 'n1/4']);
	});

	it('leaves out notes played in the count-in but keeps an early first note', () => {
		const t = take([mk(-2, 0.5), mk(-0.06, 1), mk(1, 1)]);
		const r = renderTake(t, FOUR, opts());
		expect(shape(r.measures[0])).toEqual(['n1/4', 'n1/4', 'r1/2']);
		expect(r.warnings[0]).toMatch(/1 notes? played in the count-in/);
	});

	it('commit and re-render through the editor', () => {
		const ed = new Editor(emptyScore());
		const r = renderTake(take([mk(0, 1), mk(1, 1)]), FOUR, opts());
		ed.commitRender(r, 0, 'overwrite');
		expect(ed.takeStart('t1')).toBe(0);
		const r2 = renderTake(take([mk(0, 0.5), mk(0.5, 0.5)]), FOUR, opts({ grids: ['1/8'] }));
		ed.commitRender(r2, ed.takeStart('t1'), 'overwrite', 't1');
		expect(shape(ed.track.measures[0].events)).toEqual(['n1/8', 'n1/8', 'r3/4']);
		ed.undo();
		expect(shape(ed.track.measures[0].events)).toEqual(['n1/4', 'n1/4', 'r1/2']);
	});
});

describe('velocity', () => {
	it('maps through ranges and curve; threshold splits accents', () => {
		expect(mapVelocity(64, DEFAULT_VELOCITY)).toBe(64);
		const s = { ...DEFAULT_VELOCITY, inLow: 20, inHigh: 100, outLow: 40, outHigh: 120 };
		expect(mapVelocity(10, s)).toBe(40);
		expect(mapVelocity(200, s)).toBe(120);
		expect(mapVelocity(60, { ...s, curve: 0.5 })).toBeGreaterThan(mapVelocity(60, s));
		expect(isAccent(115, DEFAULT_VELOCITY)).toBe(true);
		expect(isAccent(115, DEFAULT_VELOCITY, true)).toBe(false);
		expect(frac(1, 2)).toEqual({ n: 1, d: 2 });
	});
});
