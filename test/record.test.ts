import { describe, it, expect } from 'vitest';
import { readMidiFile, midiSeconds, midiBpmAt } from '../src/engine/midifile';
import { fileMeasures, takeFromMidi } from '../src/engine/midiImport';
import { timeline, qToSec, secToQ, measureAt } from '../src/engine/timeline';
import {
	clipFor,
	clipEnd,
	clipNotes,
	splitClip,
	duplicateClip,
	copyClip,
	setNative,
	trimStart,
	trimEnd,
	stretchEnd,
	stretchStart,
	writeArrangement,
	readArrangement,
	emptyArrangement
} from '../src/engine/arrangement';
import { readTake, writeTake, shiftTake, type Take } from '../src/engine/take';
import { Editor } from '../src/engine/editor';
import { resolveMeasures } from '../src/engine/meter';
import { emptyScore, measure } from '../src/engine/model';
import { frac } from '../src/engine/fraction';

/** A type-1 MIDI file: a tempo track (tempos and meters) and a note track. Events are [tick, bytes]. */
function smf(ppq: number, tempo: [number, number[]][], notes: [number, number[]][]): Uint8Array {
	const vlq = (n: number) => {
		const out = [n & 0x7f];
		while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
		return out;
	};
	const track = (events: [number, number[]][]) => {
		const body: number[] = [];
		let at = 0;
		for (const [tick, bytes] of [...events].sort((a, b) => a[0] - b[0])) {
			body.push(...vlq(tick - at), ...bytes);
			at = tick;
		}
		body.push(0, 0xff, 0x2f, 0);
		return [
			0x4d,
			0x54,
			0x72,
			0x6b,
			(body.length >>> 24) & 255,
			(body.length >>> 16) & 255,
			(body.length >>> 8) & 255,
			body.length & 255,
			...body
		];
	};
	return new Uint8Array([
		0x4d,
		0x54,
		0x68,
		0x64,
		0,
		0,
		0,
		6,
		0,
		1,
		0,
		2,
		ppq >> 8,
		ppq & 255,
		...track(tempo),
		...track(notes)
	]);
}
const tempo = (bpm: number) => [
	0xff,
	0x51,
	3,
	...[16, 8, 0].map((s) => (Math.round(60e6 / bpm) >> s) & 255)
];
const meter = (num: number, den: number) => [0xff, 0x58, 4, num, Math.log2(den), 24, 8];
const on = (pitch: number, vel = 100): number[] => [0x90, pitch, vel];
const off = (pitch: number): number[] => [0x80, pitch, 0];

// 96 ticks a quarter: 90 BPM, 3/4; the second measure 60 BPM. A note on every beat of two measures.
const FILE = smf(
	96,
	[
		[0, tempo(90)],
		[0, meter(3, 4)],
		[288, tempo(60)]
	],
	[0, 1, 2, 3, 4, 5].flatMap((b) => [
		[b * 96, on(60 + b)] as [number, number[]],
		[b * 96 + 48, off(60 + b)] as [number, number[]]
	])
);

describe('MIDI files', () => {
	it('read notes, tempos and meters, with running status', () => {
		const f = readMidiFile(FILE);
		expect(f.ppq).toBe(96);
		expect(f.notes.map((n) => [n.tick, n.ticks, n.pitch])).toEqual(
			[0, 1, 2, 3, 4, 5].map((b) => [b * 96, 48, 60 + b])
		);
		expect(f.tempos.map((t) => t.tick)).toEqual([0, 288]);
		expect(f.meters).toEqual([{ tick: 0, num: 3, den: 4 }]);
		expect(midiBpmAt(f, 300)).toBe(60);
		// Three beats at 90 (2 s), then one at 60 (1 s).
		expect(midiSeconds(f, 384)).toBeCloseTo(3);
		// Running status: two note-ons after one status byte.
		const rs = readMidiFile(
			smf(
				96,
				[],
				[
					[0, [0x90, 60, 90, 0, 64, 90]],
					[96, [0x80, 60, 0]],
					[96, [0x80, 64, 0]]
				]
			)
		);
		expect(rs.notes.map((n) => n.pitch)).toEqual([60, 64]);
	});
	it("give the file's measures for the song to take on", () => {
		const m = fileMeasures(readMidiFile(FILE));
		expect(m).toHaveLength(2);
		expect(m.map((x) => [x.time, x.bpm])).toEqual([
			[{ num: 3, den: 4 }, 90],
			[{ num: 3, den: 4 }, 60]
		]);
	});
	it("become a take by beats (the song's tempo) or by seconds (the file's), stored as exact MIDI pitches", () => {
		const f = readMidiFile(FILE);
		const tl = timeline(resolveMeasures(emptyScore().tracks[0])); // 4/4 at 120
		const beats = takeFromMidi(f, { id: 't', name: 'f', timing: 'song', tl, at: 4 });
		expect(beats.notes.map((n) => n.beat)).toEqual([0, 1, 2, 3, 4, 5]);
		expect(beats.notes.map((n) => n.fret)).toEqual([60, 61, 62, 63, 64, 65]);
		expect(beats.tuning).toBe('drums');
		// At 120 a quarter is 0.5 s: the file's 2/3 s beats are 4/3 quarters, its 1 s beats 2 quarters.
		const exact = takeFromMidi(f, { id: 't', name: 'f', timing: 'exact', tl, at: 4 });
		expect(exact.notes[1].beat).toBeCloseTo(4 / 3);
		expect(exact.notes[4].beat).toBeCloseTo(4 + 2);
		expect(readTake(writeTake(exact)).name).toBe('f');
	});
});

describe('the song timeline', () => {
	it('places measures in quarters and seconds through tempo changes, and runs on past the score', () => {
		const t = emptyScore().tracks[0];
		t.measures = [
			measure([], { time: { num: 3, den: 4 }, bpm: 60 }),
			measure([], { bpm: 120, tempos: [{ at: frac(1, 4), bpm: 60 }] })
		];
		const tl = timeline(resolveMeasures(t), 2);
		expect(tl.measures.map((m) => [m.q, m.sec])).toEqual([
			[0, 0],
			[3, 3],
			[6, 5.5],
			[9, 8.5]
		]);
		expect(qToSec(tl, 4)).toBeCloseTo(3.5);
		expect(secToQ(tl, 4)).toBeCloseTo(4.5);
		expect(measureAt(tl, 7).index).toBe(2);
		expect(tl.measures[2].written).toBe(false);
	});
});

describe('clips', () => {
	const take = readTake(
		writeTake({
			id: 'k',
			bpm: 120,
			countIn: 0,
			tuning: 'drums',
			measure: 0,
			meters: [],
			notes: [0, 1, 2, 3].map((b) => ({
				on: b / 2,
				off: b / 2 + 0.25,
				beat: b,
				str: 1,
				fret: 60 + b,
				vel: 90
			}))
		})
	);
	const pitch = (n: { fret: number }) => n.fret;
	it('hold a take; split, duplicate, trim and stretch it', () => {
		const c = clipFor(take, 'lane', 8);
		expect([c.from, c.to, clipEnd(c)]).toEqual([0, 3.5, 11.5]);
		expect(clipNotes(c, take, pitch).map((n) => [n.q, n.pitch])).toEqual([
			[8, 60],
			[9, 61],
			[10, 62],
			[11, 63]
		]);
		const [a, b] = splitClip(c, 10)!;
		expect(clipNotes(a, take, pitch).map((n) => n.q)).toEqual([8, 9]);
		expect(clipNotes(b, take, pitch).map((n) => n.q)).toEqual([10, 11]);
		expect(splitClip(c, 20)).toBeNull();
		expect(duplicateClip(c).at).toBe(11.5);
		expect(clipNotes(trimStart(c, 9), take, pitch).map((n) => n.q)).toEqual([9, 10, 11]);
		expect(clipNotes(trimEnd(c, 10), take, pitch).map((n) => n.q)).toEqual([8, 9]);
		const twice = stretchEnd(c, 15);
		expect(twice.stretch).toBe(2);
		expect(clipNotes(twice, take, pitch).map((n) => [n.q, n.len])).toEqual([
			[8, 1],
			[10, 1],
			[12, 1],
			[14, 1]
		]);
		const fromLeft = stretchStart(c, 4.5);
		expect([fromLeft.at, clipEnd(fromLeft)]).toEqual([4.5, 11.5]);
	});
	it('are saved in arrangement.xml by instrument index, with lane offsets and the audio lane', () => {
		const a = emptyArrangement();
		a.clips.push({ ...clipFor(take, 'B', 2), stretch: 1.5 }, clipFor(take, 'gone', 0));
		a.lanes.B = { offsetMs: -20, mute: true };
		a.audio = { src: 'audio-backing.wav', name: 'backing', offset: 1.25, gainDb: -3, mute: false };
		const text = writeArrangement(a, ['A', 'B']);
		const back = readArrangement(text, ['X', 'Y']);
		expect(back.clips).toHaveLength(1);
		expect(back.clips[0]).toMatchObject({ lane: 'Y', at: 2, stretch: 1.5, take: 'k' });
		expect(back.lanes.Y).toEqual({ offsetMs: -20, mute: true });
		expect(back.audio).toEqual(a.audio);
	});
});

describe('Native BPM, copies', () => {
	const take: Take = { id: 't', bpm: 120, countIn: 0, tuning: 'drums', measure: 0, meters: [], notes: [{ on: 0, off: 0.5, beat: 0, str: 1, fret: 60, vel: 90 }, { on: 0.5, off: 1, beat: 1, str: 1, fret: 62, vel: 90 }] };
	it("stretches a clip by native / the take's tempo, keeps its start, and clears back to its own beats", () => {
		const c = { ...clipFor(take, 'a', 4), from: 0, to: 2 };
		const n = setNative(c, take, 172);
		expect(n.native).toBe(172);
		expect(n.stretch).toBeCloseTo(172 / 120);
		expect(n.at).toBe(4);
		expect(clipNotes(n, take, (x) => x.fret).map((x) => x.q)).toEqual([4, 4 + 172 / 120]);
		const cleared = setNative(n, take, null);
		expect(cleared.stretch).toBe(1);
		expect('native' in cleared).toBe(false);
		// Stretched by hand, it is no longer at its Native BPM.
		expect('native' in stretchEnd(n, 10)).toBe(false);
	});
	it('saves Native BPM in arrangement.xml', () => {
		const a = emptyArrangement();
		a.clips.push(setNative({ ...clipFor(take, 'x', 0) }, take, 90));
		const back = readArrangement(writeArrangement(a, ['x']), ['x']);
		expect(back.clips[0].native).toBe(90);
		expect(back.clips[0].stretch).toBeCloseTo(0.75);
	});
	it('copies a clip to another place and lane with a new id', () => {
		const c = clipFor(take, 'a', 4);
		const k = copyClip(c, 12, 'b');
		expect([k.at, k.lane, k.take]).toEqual([12, 'b', c.take]);
		expect(k.id).not.toBe(c.id);
		expect(copyClip(c, -3).at).toBe(0);
	});
});

describe('the Render offset', () => {
	const bar = { time: { num: 4, den: 4 }, group: [1, 1, 1, 1] };
	const take: Take = {
		id: 't',
		bpm: 120,
		countIn: 0,
		tuning: 'drums',
		measure: 3,
		meters: [{ at: 0, ...bar }],
		notes: [3.75, 4, 5].map((beat) => ({ on: beat / 2, off: beat / 2 + 0.2, beat, str: 1, fret: 60, vel: 90 }))
	};
	it('moves every note, in quarters and seconds', () => {
		const s = shiftTake(take, -0.25, () => bar);
		expect(s.shift).toBe(0);
		expect(s.take.notes.map((n) => n.beat)).toEqual([3.5, 3.75, 4.75]);
		expect(s.take.notes[0].on).toBeCloseTo(1.75);
	});
	it("starts the render at the measure the first note moves into, leaving the one it left alone", () => {
		// A 16th early, before bar 2: a 16th later puts it on bar 2's downbeat, so the render starts a bar later.
		const s = shiftTake(take, 0.25, () => bar);
		expect(s.shift).toBe(1);
		expect(s.take.notes.map((n) => n.beat)).toEqual([0, 0.25, 1.25]);
		expect(s.take.meters[0].at).toBe(0);
	});
	it('takes on the measures before the take when moved earlier than its start', () => {
		const early: Take = { ...take, notes: [{ on: 0, off: 0.2, beat: 0, str: 1, fret: 60, vel: 90 }] };
		const s = shiftTake(early, -1, (k) => (k === 1 ? { time: { num: 3, den: 4 }, group: [1, 1, 1] } : null));
		expect(s.shift).toBe(-1);
		expect(s.take.notes[0].beat).toBe(2); // 3/4 before, a quarter from its end
		expect(s.take.meters.map((m) => [m.at, m.time.num])).toEqual([
			[0, 3],
			[3, 4]
		]);
		// At the song's start there is nothing before: the notes that would fall there are left out.
		const none = shiftTake(early, -1, () => null);
		expect([none.shift, none.dropped, none.take.notes.length]).toEqual([0, 1, 0]);
	});
});

describe("the song takes a file's tempo", () => {
	it('from the bar it is dropped on, or everywhere', () => {
		const ed = new Editor(emptyScore());
		ed.insertMeasureAt(1);
		ed.insertMeasureAt(2);
		const list = [{ time: { num: 3, den: 4 }, bpm: 90, tempos: [] }];
		ed.applyTiming(2, list);
		expect(ed.resolved().map((m) => [m.bpm, m.time.num])).toEqual([
			[120, 4],
			[120, 4],
			[90, 3]
		]);
		ed.undo();
		ed.applyTiming(2, list, true);
		expect(ed.resolved().map((m) => [m.bpm, m.time.num])).toEqual([
			[90, 4],
			[90, 4],
			[90, 3]
		]);
	});
});
