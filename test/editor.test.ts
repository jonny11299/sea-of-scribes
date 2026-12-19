import { describe, it, expect } from 'vitest';
import { Editor } from '../src/engine/editor';
import { emptyScore, type NoteEvent } from '../src/engine/model';
import { frac, toString } from '../src/engine/fraction';
import { leaves } from '../src/engine/tree';
import { resolveMeasures } from '../src/engine/meter';
import { pitchOf } from '../src/engine/fingering';
import { findPreset } from '../src/engine/tunings';
import { realLength } from '../src/engine/layout';

const fresh = () => new Editor(emptyScore());
const notes = (ed: Editor) => leaves(ed.track).map((l) => l.event);
const durs = (ed: Editor) => notes(ed).map((e) => toString(e.dur));
const midis = (ed: Editor) =>
	notes(ed)
		.filter((e): e is NoteEvent => e.kind === 'note')
		.map((e) => pitchOf(ed.tuning, e.pitches[0]));

describe('editor: entry', () => {
	it('A–G enters pitches in the nearest octave and advances', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		for (const l of ['A', 'C', 'E', 'G'] as const) ed.letter(l);
		expect(midis(ed)).toEqual([57, 60, 64, 67]);
		expect(ed.cursor.id).toBeNull(); // append position
	});

	it('barlines are automatic: when a measure fills, the next note starts the next measure', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		for (let i = 0; i < 5; i++) ed.letter('E');
		expect(ed.track.measures).toHaveLength(2);
		expect(ed.track.measures[0].events).toHaveLength(4);
		expect(ed.track.measures[1].events).toHaveLength(1);
	});

	it('a note longer than the space left spills and ties into a new measure', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 2);
		ed.letter('E');
		ed.entryDur = frac(1, 4);
		ed.letter('E');
		ed.entryDur = frac(1, 2);
		ed.letter('E');
		expect(ed.track.measures.length).toBe(2);
		const l = ed.layout();
		expect(l.measures[0].spillOut).toEqual(frac(1, 4));
		expect(l.measures[1].beats[0].tieFromPrev).toBe(true);
	});

	it('Right past the end creates a rest; Left goes back', () => {
		const ed = fresh();
		ed.right();
		expect(notes(ed).map((e) => e.kind)).toEqual(['rest']);
		ed.right();
		expect(notes(ed)).toHaveLength(2);
		ed.left();
		expect(ed.cursor.id).toBe(notes(ed)[0].id);
	});

	it('Tab: digits type a fret on the cursor string; Up/Down moves strings; Shift+Up nudges the fret', () => {
		const ed = fresh();
		ed.right(); // a rest to type into
		ed.moveString(1);
		ed.moveString(1); // string 3
		ed.fret(10);
		const n = notes(ed)[0] as NoteEvent;
		expect(n.pitches).toEqual([{ str: 3, fret: 10 }]);
		ed.nudgeFret(1);
		ed.nudgeFret(1);
		expect((notes(ed)[0] as NoteEvent).pitches[0].fret).toBe(12);
		ed.moveString(-1);
		ed.fret(5); // second string: makes a chord
		expect((notes(ed)[0] as NoteEvent).pitches).toEqual([
			{ str: 2, fret: 5 },
			{ str: 3, fret: 12 }
		]);
	});

	it('step entry from the guitar lands at the cursor with the selected value', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 16);
		ed.inputPitches([{ str: 6, fret: 0 }, { str: 5, fret: 2 }]);
		const n = notes(ed)[0] as NoteEvent;
		expect(n.pitches).toHaveLength(2);
		expect(n.dur).toEqual(frac(1, 16));
	});

	it('click past the last note places a note there', () => {
		const ed = fresh();
		ed.placeAtEnd(0, 'tab');
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toEqual({ str: 1, fret: 0 });
	});
});

describe('editor: pitch moves', () => {
	it('Notate Up/Down follows the key; Shift = octave; Mod = half step', () => {
		const ed = fresh();
		ed.key('2#');
		ed.entryDur = frac(1, 4);
		ed.letter('E');
		ed.left();
		const start = midis(ed)[0];
		ed.movePitch(1, 'step');
		expect(midis(ed)[0]).toBe(start + 2); // E → F#
		ed.movePitch(1, 'octave');
		expect(midis(ed)[0]).toBe(start + 14);
		ed.movePitch(-1, 'half');
		expect(midis(ed)[0]).toBe(start + 13);
	});
});

describe('editor: values and marks', () => {
	const fourEighths = () => {
		const ed = fresh();
		ed.entryDur = frac(1, 8);
		for (let i = 0; i < 4; i++) ed.letter('E');
		return ed;
	};

	it('Shift+Left/Right and +/− change the value; . toggles the dot', () => {
		const ed = fourEighths();
		ed.select(notes(ed)[0].id);
		ed.changeValue('shorter');
		expect(durs(ed)[0]).toBe('1/16');
		ed.changeValue('longer');
		ed.changeValue('longer');
		expect(durs(ed)[0]).toBe('1/4');
		ed.toggleDot();
		expect(durs(ed)[0]).toBe('3/8');
		ed.toggleDot();
		expect(durs(ed)[0]).toBe('1/4');
	});

	it('T ties, R makes a rest, Delete leaves rests then removes them', () => {
		const ed = fourEighths();
		const id = notes(ed)[1].id;
		ed.select(id);
		ed.toggleTie();
		expect((notes(ed)[1] as NoteEvent).tie).toBe(true);
		ed.toRest();
		expect(notes(ed)[1].kind).toBe('rest');
		ed.select(notes(ed)[2].id);
		ed.deleteSelection();
		expect(notes(ed).map((e) => e.kind)).toEqual(['note', 'rest', 'rest', 'note']);
		ed.deleteSelection();
		expect(notes(ed).map((e) => e.kind)).toEqual(['note', 'rest', 'note']);
	});

	it('/ and Shift+/ mark beams', () => {
		const ed = fourEighths();
		ed.select(notes(ed)[2].id);
		ed.beam('break');
		expect(notes(ed)[2].beam).toBe('break');
		ed.beam('join');
		expect(notes(ed)[2].beam).toBe('join');
		ed.beam('join');
		expect(notes(ed)[2].beam).toBeUndefined();
	});

	it('undo and redo', () => {
		const ed = fourEighths();
		ed.select(notes(ed)[0].id);
		ed.toRest();
		expect(notes(ed)[0].kind).toBe('rest');
		ed.undo();
		expect(notes(ed)[0].kind).toBe('note');
		ed.redo();
		expect(notes(ed)[0].kind).toBe('rest');
	});

	it('copy and paste the selection', () => {
		const ed = fourEighths();
		ed.select(notes(ed)[0].id);
		ed.select(notes(ed)[1].id, true);
		ed.copy();
		ed.select(notes(ed)[3].id);
		ed.paste();
		expect(notes(ed)).toHaveLength(6);
		expect(new Set(notes(ed).map((e) => e.id)).size).toBe(6);
	});
});

describe('editor: tuplets', () => {
	it('range + 3 makes a triplet; nested with another number', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 8);
		for (let i = 0; i < 3; i++) ed.letter('E');
		const ids = notes(ed).map((e) => e.id);
		ed.select(ids[0]);
		ed.select(ids[2], true);
		expect(ed.tuplet('3')).toBe(true);
		const t = ed.track.measures[0].events[0];
		expect(t.kind === 'tuplet' && [t.n, t.m]).toEqual([3, 2]);
		expect(realLength(t)).toEqual(frac(1, 4));
		// Nest: two notes inside the triplet → duplet 2:3
		ed.select(ids[0]);
		ed.select(ids[1], true);
		expect(ed.tuplet('2')).toBe(true);
		const outer = ed.track.measures[0].events[0];
		expect(outer.kind === 'tuplet' && outer.events[0].kind).toBe('tuplet');
	});

	it('bad entries and cross-barline selections give messages and change nothing', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 2);
		for (let i = 0; i < 3; i++) ed.letter('E');
		const ids = notes(ed).map((e) => e.id);
		ed.select(ids[1]);
		ed.select(ids[2], true);
		const before = ed.toXml();
		expect(ed.tuplet('3')).toBe(false);
		expect(ed.message).toMatch(/barline/);
		expect(ed.tuplet('nope')).toBe(false);
		expect(ed.toXml()).toBe(before);
	});
});

describe('editor: meter, grouping, key, tempo', () => {
	const threeBars = () => {
		const ed = fresh();
		ed.insertMeasure();
		ed.insertMeasure();
		return ed;
	};

	it('Enter applies to the selected measures only', () => {
		const ed = threeBars();
		ed.selectEnd(1);
		expect(ed.meter('8+7+8/16')).toBe(true);
		const r = resolveMeasures(ed.track, 8);
		expect(r.map((m) => `${m.time.num}/${m.time.den}`)).toEqual(['4/4', '23/16', '4/4']);
		expect(r[1].group).toEqual([8, 7, 8]);
	});

	it('Shift+Enter applies until the next meter change', () => {
		const ed = threeBars();
		ed.insertMeasure();
		ed.selectEnd(3);
		ed.meter('5/4');
		ed.selectEnd(1);
		ed.meter('23/16', true);
		const r = resolveMeasures(ed.track, 8);
		expect(r.map((m) => `${m.time.num}/${m.time.den}`)).toEqual(['4/4', '23/16', '23/16', '5/4']);
		expect(r[1].group).toEqual([8, 8, 7]);
	});

	it('grouping-only entry must add up to the numerator', () => {
		const ed = threeBars();
		ed.selectEnd(0);
		ed.meter('7/8');
		expect(ed.meter('3+4')).toBe(true);
		expect(resolveMeasures(ed.track)[0].group).toEqual([3, 4]);
		expect(ed.meter('3+3')).toBe(false);
		expect(ed.message).toMatch(/add up/);
	});

	it('Alt+G cycles the grouping of the selected measures', () => {
		const ed = threeBars();
		ed.selectEnd(0);
		ed.meter('23/16');
		ed.cycleGrouping();
		expect(resolveMeasures(ed.track)[0].group).toEqual([8, 7, 8]);
		ed.cycleGrouping();
		expect(resolveMeasures(ed.track)[0].group).toEqual([7, 8, 8]);
		expect(resolveMeasures(ed.track)[1].group).toEqual([1, 1, 1, 1]);
	});

	it('key and tempo apply from the selected measure on', () => {
		const ed = threeBars();
		ed.selectEnd(1);
		ed.key('3b');
		ed.tempo(152);
		const r = resolveMeasures(ed.track);
		expect(r.map((m) => m.key)).toEqual([0, -3, -3]);
		expect(r.map((m) => m.bpm)).toEqual([120, 152, 152]);
	});
});

describe('editor: tuning', () => {
	it('keep pitches re-fingers; keep frets leaves fingerings', () => {
		const ed = fresh();
		ed.right();
		ed.moveString(1);
		ed.moveString(1);
		ed.moveString(1);
		ed.moveString(1);
		ed.moveString(1); // string 6
		ed.fret(2);
		ed.setTuning(findPreset('drop-d')!, 'pitches');
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toEqual({ str: 6, fret: 4 });
		ed.setTuning(findPreset('standard')!, 'frets');
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toEqual({ str: 6, fret: 4 });
		expect(ed.score.tunings.map((t) => t.id)).toEqual(['standard']);
	});
});
