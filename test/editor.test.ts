import { describe, it, expect } from 'vitest';
import { Editor } from '../src/engine/editor';
import { emptyScore, partGain, type NoteEvent } from '../src/engine/model';
import { frac, toString, add, sub, parse, type Fraction } from '../src/engine/fraction';
import { applyTuplet, parseTupletEntry } from '../src/engine/tuplets';
import { leaves } from '../src/engine/tree';
import { resolveMeasures } from '../src/engine/meter';
import { pitchOf } from '../src/engine/fingering';
import { findPreset } from '../src/engine/tunings';
import { realLength, layoutTrack } from '../src/engine/layout';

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
		// Written as two notes tied over the barline, each one selectable.
		expect(durs(ed)).toEqual(['1/2', '1/4', '1/4', '1/4']);
		expect((notes(ed)[2] as NoteEvent).tie).toBe(true);
		expect((notes(ed)[3] as NoteEvent).tie).toBeUndefined();
		expect(ed.layout().measures[0].spillOut).toEqual(frac(0));
		// The cursor is after the last piece, ready for the next note.
		expect(ed.cursor).toEqual({ measure: 1, id: null });
	});

	it('Right past the end keeps creating notes, across barlines; Left and Right then only move', () => {
		const ed = fresh();
		for (let i = 0; i < 20; i++) ed.right();
		expect(notes(ed).map((e) => e.kind)).toEqual(Array(20).fill('note'));
		expect(ed.track.measures.map((m) => m.events.length)).toEqual([8, 8, 4]);
		const before = ed.toXml();
		for (let i = 0; i < 19; i++) ed.left();
		expect(ed.cursor.id).toBe(notes(ed)[0].id);
		for (let i = 0; i < 19; i++) ed.right();
		expect(ed.cursor.id).toBe(notes(ed)[19].id);
		expect(ed.toXml()).toBe(before);
		expect(new Set(durs(ed))).toEqual(new Set(['1/8']));
	});

	it('letters finish an unfilled measure before overwriting the next one', () => {
		const ed = fresh();
		for (let i = 0; i < 9; i++) ed.letter('E');
		ed.select(notes(ed)[7].id);
		ed.toRest();
		ed.deleteSelection(); // measure 1 is now one 8th short
		const nextMeasure = ed.track.measures[1].events[0].id;
		ed.selectEnd(0);
		ed.letter('G');
		expect(ed.track.measures.map((m) => m.events.length)).toEqual([8, 1]);
		expect(ed.cursor.id).toBe(nextMeasure); // full again, so on to the next measure
	});

	it('Tab: digits type a fret on the cursor string; Up/Down moves strings; Shift+Up nudges the fret', () => {
		const ed = fresh();
		ed.right('tab'); // a rest to type into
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

	it('paste writes over the selection in place; the cursor goes past it, so pasting again repeats it', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 8);
		for (const l of ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'] as const) ed.letter(l);
		ed.select(notes(ed)[0].id);
		ed.select(notes(ed)[1].id, true);
		ed.copy();
		ed.select(notes(ed)[4].id);
		ed.select(notes(ed)[5].id, true);
		ed.paste();
		expect(midis(ed)).toEqual([48, 50, 52, 53, 48, 50, 59, 60].map((m) => m + 12));
		expect(new Set(notes(ed).map((e) => e.id)).size).toBe(8);
		expect(ed.cursorEvent()?.id).toBe(notes(ed)[6].id);
		expect(ed.hasRange()).toBe(false);
		ed.paste(); // over the last two
		expect(midis(ed).slice(6)).toEqual([60, 62]);
		expect(ed.cursor.id).toBeNull();
		ed.paste(); // at the end: added after
		expect(notes(ed)).toHaveLength(10);
	});

	it('pasting something shorter leaves rests for the rest of the selection; longer writes over what follows', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		for (let i = 0; i < 8; i++) ed.letter('E');
		ed.entryDur = frac(1, 8);
		ed.select(notes(ed)[0].id);
		ed.changeValue('shorter'); // an 8th and an 8th rest
		ed.copy(); // the 8th
		ed.select(notes(ed)[2].id);
		ed.select(notes(ed)[3].id, true);
		ed.paste(); // an 8th over two quarters: 3/8 of rests after it
		const kinds = (ed: Editor, mi: number) => ed.track.measures[mi].events.map((e) => `${e.kind[0]}${e.kind === 'tuplet' ? '' : toString(e.dur)}`);
		expect(kinds(ed, 0)).toEqual(['n1/8', 'r1/8', 'n1/8', 'r1/4', 'r1/8', 'n1/4']);
		// 3/8 pasted over the last quarter: across the barline, half of the next quarter becomes a rest.
		ed.select(notes(ed)[0].id);
		ed.select(notes(ed)[2].id, true);
		ed.copy();
		ed.select(notes(ed)[5].id);
		ed.paste();
		expect(ed.layout().measures.map((m) => m.fill)).toEqual(['full', 'full']);
		expect(kinds(ed, 0).slice(5)).toEqual(['n1/8', 'r1/8']);
		expect(kinds(ed, 1)).toEqual(['n1/8', 'r1/8', 'n1/4', 'n1/4', 'n1/4']);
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
		// The eighth the triplet freed is a rest, so later notes keep their time.
		const after = ed.track.measures[0].events[1];
		expect(after.kind === 'rest' && toString(after.dur)).toBe('1/8');
		// Nest: two notes inside the triplet → duplet 2:3, which takes the third note's time.
		ed.select(ids[0]);
		ed.select(ids[1], true);
		expect(ed.tuplet('2')).toBe(true);
		const outer = ed.track.measures[0].events[0];
		expect(outer.kind === 'tuplet' && outer.events[0].kind).toBe('tuplet');
		expect(outer.kind === 'tuplet' && outer.events).toHaveLength(1);
		expect(realLength(outer)).toEqual(frac(1, 4));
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
	it('changing the tuning keeps the pitches and re-fingers the tab', () => {
		const ed = fresh();
		ed.right('tab');
		ed.moveString(1);
		ed.moveString(1);
		ed.moveString(1);
		ed.moveString(1);
		ed.moveString(1); // string 6
		ed.fret(2);
		ed.setTuning(findPreset('drop-d')!);
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toEqual({ str: 6, fret: 4 });
		ed.setTuning(findPreset('standard')!);
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toEqual({ str: 6, fret: 2 });
		expect(ed.score.tunings.map((t) => t.id)).toEqual(['standard']);
	});

	it("a note the new tuning can't reach stays, with a negative fret and a message", () => {
		const ed = fresh();
		ed.right('tab');
		for (let i = 0; i < 5; i++) ed.moveString(1); // string 6
		ed.fret(0); // E2
		const up = { id: 'up', name: 'F standard', group: 'Custom' as const, kind: 'guitar' as const, strings: ['F2', 'A#2', 'D#3', 'G#3', 'C4', 'F4'] };
		ed.setTuning(up);
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toEqual({ str: 6, fret: -1 });
		expect(ed.message).toMatch(/out of range.*red on Tab/i);
	});
});

describe('editor: toolbar commands', () => {
	const line = (frets: number[], str = 3) => {
		const ed = fresh();
		for (const fret of frets) ed.inputPitches([{ str, fret }]);
		return ed;
	};
	const techs = (ed: Editor) => notes(ed).map((e) => (e as NoteEvent).pitches[0].tech);

	it('a range joins into hammer-ons and pull-offs by fret direction, and toggles off', () => {
		const ed = line([2, 4, 2]);
		ed.selectAll();
		ed.join('legato');
		expect(techs(ed)).toEqual([undefined, 'h', 'p']);
		ed.join('legato');
		expect(techs(ed)).toEqual([undefined, undefined, undefined]);
		ed.select(notes(ed)[0].id);
		ed.join('slide');
		expect(ed.message).toMatch(/same string/);
	});

	it('setValue changes the selection, or the next note at the end; a dot is kept', () => {
		const ed = line([2, 4]);
		ed.setValue(frac(1, 4));
		expect(durs(ed)).toEqual(['1/8', '1/8']);
		ed.letter('E');
		expect(durs(ed)[2]).toBe('1/4');
		ed.left();
		ed.toggleDot();
		ed.setValue(frac(1, 8));
		expect(durs(ed)[2]).toBe('3/16');
	});

	it('deleting measures keeps the meter, key and tempo of the ones after', () => {
		const ed = line([1]);
		ed.meter('7/8', true);
		ed.key('2#');
		ed.tempo(90);
		ed.insertMeasure();
		ed.letter('E');
		ed.goTo(0);
		ed.deleteMeasures();
		const r = resolveMeasures(ed.track)[0];
		expect([r.time.num, r.key, r.bpm, ed.track.measures.length]).toEqual([7, 2, 90, 1]);
		expect(notes(ed)).toHaveLength(1);
		ed.deleteMeasures();
		expect(ed.track.measures).toHaveLength(1);
		expect(notes(ed)).toHaveLength(0);
		expect(resolveMeasures(ed.track)[0].time.num).toBe(7);
		Editor.fromXml(ed.toXml());
	});

	it('extend grows and shrinks the selection; jumpMeasure moves by measure', () => {
		const ed = line(Array(10).fill(2));
		ed.goTo(0);
		ed.extend(1);
		ed.extend(1);
		expect(ed.selectedIds()).toHaveLength(3);
		ed.extend(-1);
		expect(ed.selectedIds()).toHaveLength(2);
		ed.jumpMeasure(1);
		expect(ed.cursor).toEqual({ measure: 1, id: notes(ed)[8].id });
	});
});

describe('editor: a longer value writes over what follows', () => {
	/** Measure 1: three eighths, a half (G) and an eighth (A); measure 2: `second` (eighths, or rests with 'r'). */
	const g = (second: string) => {
		const ed = fresh();
		ed.entryDur = frac(1, 8);
		for (let i = 0; i < 3; i++) ed.letter('E'); // 3/8
		ed.entryDur = frac(1, 2);
		ed.letter('G'); // 3/8 + 1/2 = 7/8
		ed.entryDur = frac(1, 8);
		ed.letter('A'); // fills the bar
		for (let i = 0; i < second.length; i++) ed.letter('B');
		[...second].forEach((c, i) => {
			if (c !== 'r') return;
			ed.select(notes(ed)[5 + i].id);
			ed.toRest();
		});
		const id = notes(ed)[3].id;
		ed.select(id);
		return { ed, id };
	};
	const bars = (ed: Editor) =>
		ed.track.measures.map((m) => m.events.map((e) => `${e.kind === 'rest' ? 'r' : ''}${toString((e as NoteEvent).dur)}${(e as NoteEvent).tie ? '~' : ''}`));

	it('half → whole at beat 3/8, with rests after the barline: ties a dotted quarter into them', () => {
		const { ed, id } = g('rrrnnnnn');
		ed.changeValue('longer');
		// Half tied to an eighth (the A written over), tied to a dotted quarter over the three rests.
		const ms = bars(ed);
		expect(ms[0]).toEqual(['1/8', '1/8', '1/8', '1/2~', '1/8~']);
		expect(ms[1]).toEqual(['3/8', '1/8', '1/8', '1/8', '1/8', '1/8']);
		expect(ed.cursor.id).toBe(id);
		const gPitch = pitchOf(ed.tuning, (notes(ed)[3] as NoteEvent).pitches[0]);
		expect(pitchOf(ed.tuning, (ed.track.measures[1].events[0] as NoteEvent).pitches[0])).toBe(gPitch);
		const lay = layoutTrack(ed.track);
		expect(lay.measures[0].fill).toBe('full');
		expect(lay.measures[1].fill).toBe('full');
		// Right walks through each tied piece.
		ed.right('notate');
		ed.right('notate');
		expect(ed.cursor.measure).toBe(1);
		expect(toString(ed.cursorEvent()!.dur)).toBe('3/8');
	});

	it('a longer value never writes over notes in the next measure: it is refused and nothing changes', () => {
		const { ed, id } = g('nnnnnnnn');
		const before = ed.toXml();
		ed.changeValue('longer');
		expect(ed.toXml()).toBe(before);
		expect(ed.message).toMatch(/next measure/);
		expect(ed.cursor.id).toBe(id);
	});

	it('at the end of the song a longer value ties into a new measure', () => {
		const { ed } = g('');
		ed.changeValue('longer');
		expect(bars(ed)).toEqual([
			['1/8', '1/8', '1/8', '1/2~', '1/8~'],
			['3/8']
		]);
	});

	it('cutting into a note leaves rests for the rest of it', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		ed.letter('E');
		ed.entryDur = frac(1, 2);
		ed.letter('G');
		ed.entryDur = frac(1, 4);
		ed.letter('A');
		ed.select(notes(ed)[0].id);
		ed.toggleDot(); // 1/4 → 3/8 eats an eighth of the half
		expect(ed.track.measures[0].events.map((e) => `${e.kind}:${toString((e as unknown as NoteEvent).dur)}`)).toEqual([
			'note:3/8',
			'rest:1/4',
			'rest:1/8',
			'note:1/4'
		]);
	});
});

describe('editor: half-step spelling', () => {
	const at = (name: 'B' | 'C' | 'F', key = '0') => {
		const ed = fresh();
		if (key !== '0') ed.key(key);
		ed.entryDur = frac(1, 4);
		ed.letter(name);
		ed.left();
		return ed;
	};
	const spellOf = (ed: Editor) => (notes(ed)[0] as NoteEvent).pitches[0].spell;

	it('Mod+Down from B gives Bb, not A#', () => {
		const ed = at('B');
		ed.movePitch(-1, 'half');
		expect(spellOf(ed)).toBe('Bb');
	});
	it('a lower note in the key keeps its own name (C → B)', () => {
		const ed = at('C');
		ed.movePitch(-1, 'half');
		expect(spellOf(ed)).toBeUndefined();
	});
	it('Mod+Up from C gives C#; in a flat key, C → C# still', () => {
		const ed = at('C', '3b');
		ed.movePitch(1, 'half');
		expect(spellOf(ed)).toBe('C#');
	});
	it('F# in G major down a half step is F natural (not E#)', () => {
		const ed = at('F', '1#');
		ed.movePitch(-1, 'half');
		expect(spellOf(ed)).toBe('F');
		expect(midis(ed)[0] % 12).toBe(5);
	});
});

describe('editor: sounding notes', () => {
	it('sounds placed and moved notes', () => {
		const ed = fresh();
		const heard: number[][] = [];
		ed.onSound = (ps) => heard.push(ps.map((p) => pitchOf(ed.tuning, p)));
		ed.letter('A');
		ed.left();
		ed.movePitch(1, 'half');
		expect(heard).toEqual([[57], [58]]);
	});
});

describe('editor: tuplets keep later notes in their time', () => {
	/** A 4/4 measure of the given values (as "1/8" strings), with the range [a, b] selected. */
	const bar = (values: string[], a: number, b: number) => {
		const ed = fresh();
		for (const v of values) {
			const [n, d] = v.split('/').map(Number);
			ed.entryDur = frac(n, d);
			ed.letter('E');
		}
		const ids = notes(ed).map((e) => e.id);
		ed.select(ids[a]);
		ed.select(ids[b], true);
		return { ed, ids };
	};
	const top = (ed: Editor, mi = 0) =>
		ed.track.measures[mi].events.map((e) => (e.kind === 'tuplet' ? `${e.n}:${e.m}` : `${e.kind[0]}${toString(e.dur)}`));
	const starts = (ed: Editor, ids: string[]) => {
		const lay = layoutTrack(ed.track);
		return ids.map((id) => {
			const p = lay.positions.get(id);
			return p ? toString(add(lay.measureStarts[p.measureIndex], p.start)) : null;
		});
	};

	it('three eighths as a triplet leave an eighth rest', () => {
		const { ed, ids } = bar(['1/8', '1/8', '1/8', '1/8', '1/2'], 0, 2);
		const before = starts(ed, ids.slice(3));
		expect(ed.tuplet('3')).toBe(true);
		expect(top(ed)).toEqual(['3:2', 'r1/8', 'n1/8', 'n1/2']);
		expect(starts(ed, ids.slice(3))).toEqual(before);
	});

	it('five sixteenths as a triplet: padded inside, a sixteenth rest after', () => {
		const { ed } = bar(['1/16', '1/16', '1/16', '1/16', '1/16', '1/16', '1/16', '1/16', '1/2'], 0, 4);
		expect(ed.tuplet('3')).toBe(true);
		expect(top(ed)).toEqual(['3:2', 'r1/16', 'n1/16', 'n1/16', 'n1/16', 'n1/2']);
	});

	it('seven sixteenths as 7:4 free a dotted eighth, written as plain rests', () => {
		const { ed } = bar(['1/16', '1/16', '1/16', '1/16', '1/16', '1/16', '1/16', '1/16', '1/2'], 0, 6);
		expect(ed.tuplet('7:4')).toBe(true);
		expect(top(ed)).toEqual(['7:4', 'r1/8', 'r1/16', 'n1/16', 'n1/2']);
	});

	it('a ratio that keeps the length adds nothing (four sixteenths as 5:4)', () => {
		const { ed } = bar(['1/16', '1/16', '1/16', '1/16', '1/4', '1/2'], 0, 3);
		expect(ed.tuplet('5')).toBe(true);
		expect(top(ed)).toEqual(['5:4', 'n1/4', 'n1/2']);
	});

	it('a longer tuplet (duplet 2:3) writes over the next note', () => {
		const { ed, ids } = bar(['1/8', '1/8', '1/8', '1/8', '1/2'], 0, 1);
		const before = starts(ed, ids.slice(3));
		expect(ed.tuplet('2')).toBe(true);
		expect(top(ed)).toEqual(['2:3', 'n1/8', 'n1/2']);
		expect(starts(ed, ids.slice(3))).toEqual(before);
	});

	it('a longer tuplet cuts into a longer note, leaving rests for the rest of it', () => {
		const { ed } = bar(['1/8', '1/8', '1/4', '1/2'], 0, 1);
		expect(ed.tuplet('2')).toBe(true);
		expect(top(ed)).toEqual(['2:3', 'r1/8', 'n1/2']);
	});

	it('a tuplet past the barline is split over it, tied, when the split can be written', () => {
		// h q 8 8 | eight 8ths; the last two 8ths as 3:4 (real 1/2) run a quarter into bar 2.
		const { ed } = bar(['1/2', '1/4', '1/8', '1/8', '1/8', '1/8', '1/8', '1/8', '1/8', '1/8', '1/8', '1/8'], 2, 3);
		expect(ed.tuplet('3:4')).toBe(true);
		const [m0, m1] = ed.track.measures;
		const a = m0.events[2];
		const b = m1.events[0];
		expect(a.kind === 'tuplet' && b.kind === 'tuplet' && [a.n, a.m, b.n, b.m]).toEqual([3, 4, 3, 4]);
		expect(a.kind === 'tuplet' && a.events.map((e) => `${e.kind[0]}${toString((e as NoteEvent).dur)}${(e as NoteEvent).tie ? '~' : ''}`)).toEqual(['n1/8', 'n1/16~']);
		expect(b.kind === 'tuplet' && b.events.map((e) => `${e.kind[0]}${toString((e as NoteEvent).dur)}`)).toEqual(['n1/16', 'r1/8']);
		expect(top(ed, 1)).toEqual(['3:4', 'n1/8', 'n1/8', 'n1/8', 'n1/8', 'n1/8', 'n1/8']);
		const lay = layoutTrack(ed.track);
		expect([lay.measures[0].fill, lay.measures[1].fill]).toEqual(['full', 'full']);
	});

	it("a tuplet that can't be split at the barline moves to the next measure, rests before it", () => {
		const { ed } = bar(['1/4', '1/4', '1/4', '1/4'], 2, 3);
		expect(ed.tuplet('2')).toBe(true); // real 3/4 from beat 3: 2:3 can't be cut at the barline
		expect(top(ed, 0)).toEqual(['n1/4', 'n1/4', 'r1/2']);
		expect(top(ed, 1)).toEqual(['2:3']);
	});

	it('a longer note writes over a whole tuplet in its own measure', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		ed.letter('C');
		ed.entryDur = frac(1, 8);
		for (let i = 0; i < 4; i++) ed.letter('E');
		ed.entryDur = frac(1, 4);
		ed.letter('G');
		ed.insertMeasure();
		const ids = notes(ed).map((e) => e.id);
		ed.select(ids[1]);
		ed.select(ids[3], true);
		expect(ed.tuplet('3')).toBe(true);
		ed.select(ids[5]);
		ed.toRest();
		expect(top(ed)).toEqual(['n1/4', '3:2', 'r1/8', 'n1/8', 'r1/4']);
		ed.select(ids[0]);
		ed.changeValue('longer');
		// The tuplet is in the note's own measure, so it is written over like any note; nothing later moves.
		expect(top(ed)).toEqual(['n1/2', 'r1/8', 'n1/8', 'r1/4']);
		expect(ed.track.measures[1].events).toEqual([]);
	});

	it('random measures, ranges and ratios: the tuplet keeps its length and later notes keep their timing', () => {
		let seed = 12345;
		const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
		const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
		const VALUES = ['1/4', '1/8', '1/16', '3/16', '3/8', '1/32'];
		const in32 = (v: string) => (32 * Number(v.split('/')[0])) / Number(v.split('/')[1]);
		const kinds = { split: 0, moved: 0, inside: 0, refused: 0 };
		let nested = 0;
		for (let trial = 0; trial < 400; trial++) {
			// Two full 4/4 measures and a marker quarter.
			const vals: string[] = [];
			for (let m = 0; m < 2; m++) {
				let left = 32;
				while (left > 0) {
					const v = pick(VALUES.filter((x) => in32(x) <= left));
					vals.push(v);
					left -= in32(v);
				}
			}
			vals.push('1/4');
			const firstBar = (() => {
				let t = 0;
				return vals.findIndex((v) => (t += in32(v)) >= 32);
			})();
			const a = Math.floor(rnd() * (firstBar + 1));
			const b = Math.min(firstBar, a + Math.floor(rnd() * 5));
			const { ed, ids } = bar(vals, a, b);
			const n = 2 + Math.floor(rnd() * 12);
			const entry = rnd() < 0.5 ? String(n) : `${n}:${1 + Math.floor(rnd() * 12)}`;
			const label = `${vals} [${a},${b}] ${entry}`;
			// What the tuplet should come to, worked out on a copy.
			let expected: Fraction | null = null;
			try {
				const { n: tn, m: tm } = parseTupletEntry(entry);
				const copy = structuredClone(ed.track.measures[0].events.slice(a, b + 1));
				expected = realLength(applyTuplet(copy, 0, copy.length - 1, tn, tm));
			} catch {
				/* the editor refuses it too */
			}
			const later = ids.slice(b + 1);
			const before = starts(ed, later);
			if (!ed.tuplet(entry)) {
				kinds.refused++;
				if (expected) expect(ed.message, label).toMatch(/longer than a measure/);
				continue;
			}
			const lay = layoutTrack(ed.track);
			const tuplets = ed.track.measures.flatMap((m, mi) => m.events.filter((e) => e.kind === 'tuplet').map((e) => ({ e, mi })));
			const total = tuplets.reduce((x, t) => add(x, realLength(t.e)), frac(0));
			expect(toString(total), label).toBe(toString(expected!));
			kinds[tuplets.length > 1 ? 'split' : tuplets[0].mi > 0 ? 'moved' : 'inside']++;
			// Every measure but the last is exactly full.
			lay.measures.slice(0, -1).forEach((m, i) => expect(m.fill, `${label} bar ${i + 1}`).toBe('full'));
			// Later notes that survive all move by the same amount (nothing, unless a tuplet had to move).
			const now = starts(ed, later);
			const shifts = new Set(later.map((_, i) => (now[i] === null ? null : toString(sub(parse(now[i]!), parse(before[i]!))))).filter((x) => x !== null));
			expect(shifts.size, label).toBeLessThanOrEqual(1);
			// Nest a second tuplet inside the first piece.
			const t = tuplets[0].e;
			const inner = t.kind === 'tuplet' ? t.events.filter((e) => e.kind !== 'tuplet') : [];
			if (inner.length >= 2) {
				const i = Math.floor(rnd() * (inner.length - 1));
				const j = Math.min(inner.length - 1, i + 1 + Math.floor(rnd() * 3));
				ed.select(inner[i].id);
				ed.select(inner[j].id, true);
				const outerLen = toString(realLength(t));
				const m2 = 2 + Math.floor(rnd() * 8);
				if (ed.tuplet(rnd() < 0.5 ? String(m2) : `${m2}:${1 + Math.floor(rnd() * 8)}`)) {
					nested++;
					expect(toString(realLength(t))).toBe(outerLen);
				}
			}
		}
		console.log('tuplet trials', kinds, 'nested', nested);
		expect(kinds.inside).toBeGreaterThan(100);
		expect(kinds.split).toBeGreaterThan(10);
		expect(kinds.moved).toBeGreaterThan(5);
		expect(nested).toBeGreaterThan(30);
	});
});

describe('editor: R and N', () => {
	it('N turns a rest back into a note with the pitch before it', () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		ed.letter('G');
		ed.letter('A');
		const id = notes(ed)[1].id;
		ed.select(id);
		ed.toRest();
		expect(notes(ed)[1].kind).toBe('rest');
		ed.toNote();
		expect(notes(ed)[1].kind).toBe('note');
		expect(midis(ed)).toEqual([55, 55]);
		expect(notes(ed)[1].id).toBe(id);
	});
});

describe('editor: runs move up a string', () => {
	const tabOf = (ed: Editor) => notes(ed).map((e) => (e.kind === 'note' ? `${e.pitches[0].str}/${e.pitches[0].fret}` : 'r'));

	it('a run up the low E string moves to the A string 5 frets above its lowest fret', () => {
		const ed = fresh();
		ed.setString(6);
		ed.fret(3); // G on the low E
		ed.right('tab');
		ed.entryDur = frac(1, 8);
		// Notate letters from here: A (5), B (7), C (8 → A string 3), D, E (A string 5, 7)
		for (const l of ['A', 'B', 'C', 'D', 'E'] as const) ed.letter(l);
		expect(tabOf(ed).filter((x) => x !== 'r')).toEqual(['6/3', '6/5', '6/7', '5/3', '5/5', '5/7']);
	});

	it('open-string runs stay put: 6 5 3 0 3 5 6', () => {
		const ed = fresh();
		ed.setString(1);
		ed.entryDur = frac(1, 8);
		for (const f of [6, 5, 3, 0]) {
			ed.fret(f);
			ed.right('tab');
		}
		// Back up with letters: G (3), A (5), Bb isn't in C, so B (7)…
		ed.key('0');
		for (const l of ['G', 'A'] as const) ed.letter(l);
		expect(tabOf(ed).filter((x) => x !== 'r').slice(-2)).toEqual(['1/3', '1/5']);
		ed.letter('B'); // fret 7: 7 - 3 = 4, still on the string
		expect(tabOf(ed).filter((x) => x !== 'r').at(-1)).toBe('1/7');
	});

	it('Up arrows climb a string, then move up a string at 5 frets above the run', () => {
		const ed = fresh();
		ed.setString(5);
		ed.entryDur = frac(1, 4);
		ed.fret(5); // D on the A string
		ed.right('tab');
		ed.fret(5);
		const last = notes(ed).at(-1)!.id;
		ed.select(last);
		for (let i = 0; i < 4; i++) ed.movePitch(1, 'half'); // A string 6, 7, 8, 9
		expect(tabOf(ed).at(-1)).toBe('5/9');
		ed.movePitch(1, 'half'); // 10 is 5 above 5 → D string 5
		expect(tabOf(ed).at(-1)).toBe('4/5');
		ed.movePitch(-1, 'half'); // back below the reach → A string 9
		expect(tabOf(ed).at(-1)).toBe('5/9');
	});
});

describe('editor: note values change in place', () => {
	/** A 4/4 measure of the given values ("1/8", or "r1/8" for a rest), then `after` measures of quarters. */
	const song = (values: string[], after = 0) => {
		const ed = fresh();
		for (const v of values) {
			const [n, d] = v.replace('r', '').split('/').map(Number);
			ed.entryDur = frac(n, d);
			ed.letter('E');
		}
		ed.entryDur = frac(1, 4);
		for (let i = 0; i < after * 4; i++) ed.letter('G');
		values.forEach((v, i) => {
			if (!v.startsWith('r')) return;
			ed.select(notes(ed)[i].id);
			ed.toRest();
		});
		return ed;
	};
	const bar = (ed: Editor, mi = 0) =>
		ed.track.measures[mi].events.map((e) =>
			e.kind === 'tuplet' ? `${e.n}:${e.m}` : `${e.kind === 'rest' ? 'r' : ''}${toString(e.dur)}${e.kind === 'note' && e.tie ? '~' : ''}`
		);
	const pick = (ed: Editor, i: number, j = i) => {
		ed.select(notes(ed)[i].id);
		if (j !== i) ed.select(notes(ed)[j].id, true);
	};

	it('shorter leaves rests right after the note; later notes stay where they were', () => {
		const ed = song(['1/4', '1/4', '1/4', '1/4'], 1);
		pick(ed, 1);
		ed.changeValue('shorter');
		expect(bar(ed)).toEqual(['1/4', '1/8', 'r1/8', '1/4', '1/4']);
		expect(bar(ed, 1)).toEqual(['1/4', '1/4', '1/4', '1/4']);
		ed.changeValue('shorter');
		// The new rest comes first, so the rests fill out to the 8th.
		expect(bar(ed)).toEqual(['1/4', '1/16', 'r1/16', 'r1/8', '1/4', '1/4']);
		// The cursor stays on the note, so the key can be pressed again.
		expect(ed.cursorEvent()?.dur).toEqual(frac(1, 16));
	});

	it('the last note of the song just gets shorter: no rests, so typing carries on after it', () => {
		const ed = song(['1/4', '1/4', '1/4', '1/4']);
		pick(ed, 3);
		ed.changeValue('shorter');
		expect(bar(ed)).toEqual(['1/4', '1/4', '1/4', '1/8']);
	});

	it('longer fills the rests after it first, then writes over notes in its measure', () => {
		const ed = song(['1/8', 'r1/8', '1/4', '1/2'], 1);
		pick(ed, 0);
		ed.changeValue('longer'); // the rest
		expect(bar(ed)).toEqual(['1/4', '1/4', '1/2']);
		ed.changeValue('longer'); // the quarter
		expect(bar(ed)).toEqual(['1/2', '1/2']);
		ed.toggleDot(); // half of the half: the rest of it becomes a rest
		expect(bar(ed)).toEqual(['3/4', 'r1/4']);
		expect(bar(ed, 1)).toEqual(['1/4', '1/4', '1/4', '1/4']);
	});

	it('longer crosses the barline only over rests', () => {
		const ed = song(['1/2', '1/4', '1/4'], 1);
		pick(ed, 3);
		ed.toRest(); // the next measure starts with a quarter rest
		pick(ed, 2);
		ed.changeValue('longer');
		expect(bar(ed)).toEqual(['1/2', '1/4', '1/4~']);
		expect(bar(ed, 1)).toEqual(['1/4', '1/4', '1/4', '1/4']);
		ed.changeValue('longer'); // would need the G on beat 2
		expect(ed.message).toMatch(/next measure/);
		expect(bar(ed, 1)).toEqual(['1/4', '1/4', '1/4', '1/4']);
	});

	it('a tie to a note that is written over, or rested away, is dropped', () => {
		const ed = song(['1/4', '1/4', '1/2']);
		pick(ed, 0);
		ed.toggleTie();
		ed.changeValue('shorter');
		expect(bar(ed)).toEqual(['1/8', 'r1/8', '1/4', '1/2']);
	});

	it('a range changes as one block: the rests, or the writing over, come after it', () => {
		const ed = song(['1/4', '1/4', '1/4', '1/4'], 1);
		pick(ed, 0, 1);
		ed.changeValue('shorter');
		expect(bar(ed)).toEqual(['1/8', '1/8', 'r1/4', '1/4', '1/4']);
		ed.changeValue('longer');
		ed.changeValue('longer');
		expect(bar(ed)).toEqual(['1/2', '1/2']);
		expect(bar(ed, 1)).toEqual(['1/4', '1/4', '1/4', '1/4']);
	});

	it('inside a tuplet, the tuplet keeps its length', () => {
		const ed = song(['1/8', '1/8', '1/8', '1/4', '1/4', '1/8'], 0);
		pick(ed, 0, 2);
		expect(ed.tuplet('3')).toBe(true);
		const len = realLength(ed.track.measures[0].events[0]);
		pick(ed, 0);
		ed.changeValue('shorter');
		expect(realLength(ed.track.measures[0].events[0])).toEqual(len);
		pick(ed, 0);
		ed.changeValue('longer');
		ed.changeValue('longer'); // the 8th rest and the second 8th
		expect(realLength(ed.track.measures[0].events[0])).toEqual(len);
		ed.changeValue('longer'); // past the tuplet's end
		expect(ed.message).toMatch(/inside the tuplet/);
		// Making the tuplet left an 8th rest after it.
		expect(bar(ed).slice(1)).toEqual(['r1/8', '1/4', '1/4', '1/8']);
	});
});

describe('editor: parts (instruments)', () => {
	const two = () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		for (let i = 0; i < 8; i++) ed.letter('E');
		ed.addPart(1);
		return ed;
	};

	it('a new part has the same measures, empty, and becomes the one edited', () => {
		const ed = two();
		expect(ed.score.tracks).toHaveLength(2);
		expect(ed.part).toBe(1);
		expect(ed.track.name).toBe('Instrument 2');
		expect(ed.track.color).toBe(1);
		expect(ed.track.measures).toHaveLength(2);
		expect(notes(ed)).toHaveLength(0);
		ed.setPart(0);
		expect(notes(ed)).toHaveLength(8);
	});

	it('meter, key and tempo changes in one part reach every part', () => {
		const ed = two();
		ed.goTo(1);
		ed.meter('7/8');
		ed.key('2#');
		ed.tempo(90);
		for (const t of ed.score.tracks) {
			const r = resolveMeasures(t)[1];
			expect([r.time.num, r.key, r.bpm]).toEqual([7, 2, 90]);
		}
	});

	it('inserting, deleting and growing measures keeps the parts lined up', () => {
		const ed = two();
		ed.setPart(0);
		const second = ed.score.tracks[1].measures.map((m) => m.id);
		ed.insertMeasureAt(1);
		expect(ed.score.tracks.map((t) => t.measures.length)).toEqual([3, 3]);
		expect(ed.score.tracks[1].measures[0].id).toBe(second[0]);
		expect(ed.score.tracks[1].measures[2].id).toBe(second[1]);
		ed.goTo(1);
		ed.deleteMeasures();
		expect(ed.score.tracks[1].measures.map((m) => m.id)).toEqual(second);
		// Writing past the end of part 2 adds a measure to part 1 too.
		ed.setPart(1);
		ed.goTo(1);
		ed.entryDur = frac(1, 1);
		ed.letter('C');
		ed.letter('C');
		expect(ed.score.tracks.map((t) => t.measures.length)).toEqual([3, 3]);
	});

	it('undo goes back to the part the edit was in; removing a part can be undone', () => {
		const ed = two();
		ed.letter('G');
		ed.setPart(0);
		ed.undo();
		expect(ed.part).toBe(1);
		ed.removePart(1);
		expect(ed.score.tracks).toHaveLength(1);
		expect(ed.part).toBe(0);
		ed.undo();
		expect(ed.score.tracks).toHaveLength(2);
		ed.removePart(0);
		expect(ed.removePart(0)).toBe(false);
		expect(ed.message).toMatch(/at least one/);
	});

	it('names and colours are saved in score.xml; every part reads back in step', () => {
		const ed = two();
		ed.renamePart(1, 'Bass');
		ed.setPartColor(1, 5);
		ed.letter('A');
		const back = Editor.fromXml(ed.toXml());
		expect(back.score.tracks.map((t) => [t.name, t.color, t.measures.length])).toEqual([
			['Guitar', 0, 2],
			['Bass', 5, 2]
		]);
		expect(back.score.tracks[1].measures.flatMap((m) => m.events)).toHaveLength(1);
	});
});

describe('editor: chords in Notate', () => {
	const one = () => {
		const ed = fresh();
		ed.entryDur = frac(1, 4);
		ed.letter('C'); // C4 (60)
		ed.left();
		return ed;
	};
	const chordMidis = (ed: Editor) => (ed.cursorEvent() as NoteEvent).pitches.map((p) => pitchOf(ed.tuning, p)).sort((a, b) => a - b);

	it('Mod+click adds a pitch to the note, on a free string; again takes it out', () => {
		const ed = one();
		const before = chordMidis(ed);
		ed.toggleChordPitch(before[0] + 4);
		expect(chordMidis(ed)).toEqual([before[0], before[0] + 4]);
		const strs = (ed.cursorEvent() as NoteEvent).pitches.map((p) => p.str);
		expect(new Set(strs).size).toBe(2);
		ed.toggleChordPitch(before[0] + 4);
		expect(chordMidis(ed)).toEqual(before);
		ed.toggleChordPitch(before[0]);
		expect(ed.message).toMatch(/at least one/);
	});

	it('Alt+3 adds a third above in the key, Alt+5 a fifth above the top; Shift goes below', () => {
		const ed = one();
		const c = chordMidis(ed)[0];
		ed.addInterval(3);
		expect(chordMidis(ed)).toEqual([c, c + 4]); // C E
		ed.addInterval(3);
		expect(chordMidis(ed)).toEqual([c, c + 4, c + 7]); // C E G
		ed.addInterval(4, -1);
		expect(chordMidis(ed)).toEqual([c - 5, c, c + 4, c + 7]); // G below
	});

	it('a click with Mod on a rest makes it a note', () => {
		const ed = one();
		ed.toRest();
		ed.toggleChordPitch(64);
		expect(chordMidis(ed)).toEqual([64]);
	});
});

describe('editor: moving a note to another string', () => {
	it('Alt+Down puts the same pitch on the string below, a higher fret; the Tab cursor follows', () => {
		const ed = fresh();
		ed.setString(2);
		ed.fret(5); // B string, fret 5 = E4
		const before = midis(ed);
		ed.shiftString(1);
		const p = (notes(ed)[0] as NoteEvent).pitches[0];
		expect([p.str, p.fret]).toEqual([3, 9]);
		expect(midis(ed)).toEqual(before);
		expect(ed.string).toBe(3);
		ed.shiftString(-1);
		ed.shiftString(-1);
		expect((notes(ed)[0] as NoteEvent).pitches[0]).toMatchObject({ str: 1, fret: 0 });
		ed.shiftString(-1);
		expect(ed.message).toMatch(/no string above/);
	});

	it('is refused when the fret would go below 0 or the string is taken', () => {
		const ed = fresh();
		ed.setString(6);
		ed.fret(2);
		ed.shiftString(-1); // A string: fret −3
		expect(ed.message).toMatch(/out of range/);
		ed.setString(5);
		ed.fret(7); // a chord: 6/2 + 5/7
		ed.setString(6);
		ed.shiftString(-1);
		expect(ed.message).toMatch(/already has a note/);
	});
});

describe('editor: mixer and instrument limit', () => {
	it('a song has at most six instruments', () => {
		const ed = fresh();
		for (let i = 1; i < 6; i++) expect(ed.addPart(i)).toBe(true);
		expect(ed.addPart(6)).toBe(false);
		expect(ed.score.tracks).toHaveLength(6);
		expect(ed.message).toMatch(/up to 6/);
	});

	it('mute and solo decide who is heard; the level is in dB', () => {
		const ed = fresh();
		ed.addPart(1);
		const [a, b] = ed.score.tracks;
		expect(partGain(ed.score, a)).toBe(1);
		ed.setMix(0, { volume: -6 });
		expect(partGain(ed.score, a)).toBeCloseTo(0.501, 2);
		ed.setMix(1, { solo: true });
		expect([partGain(ed.score, a), partGain(ed.score, b)]).toEqual([0, 1]);
		ed.setMix(1, { solo: false, mute: true });
		expect(partGain(ed.score, b)).toBe(0);
		ed.setMix(0, { volume: -60 });
		expect(partGain(ed.score, a)).toBe(0);
	});

	it('the mix is saved in score.xml, marks the song unsaved, and undo leaves it alone', () => {
		const ed = fresh();
		ed.letter('C');
		ed.setMix(0, { volume: -3.5, pan: -0.4, mute: true });
		expect(ed.dirty).toBe(true);
		ed.undo(); // the note goes; the mix stays
		expect(notes(ed)).toHaveLength(0);
		expect(ed.track).toMatchObject({ volume: -3.5, pan: -0.4, mute: true });
		const back = Editor.fromXml(ed.toXml());
		expect(back.track).toMatchObject({ volume: -3.5, pan: -0.4, mute: true });
		expect(ed.toXml({ mix: false })).not.toMatch(/volume|pan=|mute/);
	});
});

describe('editor: drums', () => {
	const midi = (ed: Editor) => notes(ed).map((e) => (e as NoteEvent).pitches.map((p) => pitchOf(ed.tuning, p)));
	it('a part becomes drums keeping its pitches, takes the name Drums, and one undo turns it back', () => {
		const ed = fresh();
		ed.letter('E');
		ed.letter('G');
		const before = midi(ed);
		expect(before).toEqual([[52], [55]]);
		ed.setInstrumentType('drums');
		expect(ed.tuning.id).toBe('drums');
		expect(ed.track.name).toBe('Drums');
		expect(midi(ed)).toEqual(before);
		// A drum note's fret is its MIDI number.
		expect((notes(ed)[0] as NoteEvent).pitches[0].fret).toBe(before[0][0]);
		ed.undo();
		expect([ed.tuning.id, ed.track.name]).toEqual(['standard', 'Guitar']);
		ed.redo();
		ed.setInstrumentType('pitched');
		expect([ed.tuning.id, ed.track.name]).toEqual(['standard', 'Guitar']);
		expect(midi(ed)).toEqual(before);
	});
	it('letters start at the kick and snare, chords hold up to six drums, and a note off the pads says so', () => {
		const ed = fresh();
		ed.setInstrumentType('drums');
		ed.letter('C');
		ed.letter('D');
		expect(midi(ed)).toEqual([[36], [38]]);
		expect(ed.message ?? '').not.toMatch(/off the Drum Sampler/);
		ed.left();
		for (let i = 0; i < 5; i++) ed.movePitch(1, 'octave');
		expect(midi(ed)[1]).toEqual([98]);
		ed.movePitch(1, 'half');
		expect(midi(ed)[1]).toEqual([99]);
		expect(ed.message ?? '').not.toMatch(/off the Drum Sampler/);
		ed.movePitch(1, 'half');
		expect(ed.message).toMatch(/off the Drum Sampler's pads/);
	});
	it('a new drum part on an empty score starts its notes on the kick', () => {
		const ed = fresh();
		ed.setInstrumentType('drums');
		ed.right('notate');
		expect(midi(ed)).toEqual([[36]]);
	});
});
