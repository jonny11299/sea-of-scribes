import { describe, it, expect } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import { Editor } from '../src/engine/editor';
import { emptyScore, type NoteEvent } from '../src/engine/model';
import { toAlphaTab, exportGp, readGp, soundBeat } from '../src/engine/adapter/alphatab';
import { pitchOf } from '../src/engine/fingering';
import { leaves } from '../src/engine/tree';
import { clickTarget, pitchAt, stringAt } from '../src/ui/hit';

/** Draws the score with alphaTab (no browser) and clicks it the way ScoreView does. */
function draw(ed: Editor) {
	const result = toAlphaTab(ed.score, { view: 'notate', clickTrack: true });
	const s = new alphaTab.Settings();
	s.core.engine = 'svg';
	s.core.useWorkers = false;
	s.core.enableLazyLoading = false;
	s.core.includeNoteBounds = true;
	const r = new alphaTab.rendering.ScoreRenderer(s);
	r.width = 1000;
	r.error.on((e) => {
		throw e;
	});
	r.renderScore(result.score, [0]);
	const lookup = r.boundsLookup!;
	const bars = lookup.staffSystems.flatMap((x) => x.bars);
	const click = (x: number, y: number) => {
		const t = clickTarget(lookup, result, x, y);
		if (t?.kind === 'select') ed.select(t.eventId);
		else if (t) ed.placeAtEnd(t.measure, 'notate');
		return t?.kind;
	};
	return { bars, click };
}

describe('Notate: clicking the drawn score', () => {
	it('clicking right of the music keeps adding notes, past full measures and onto new lines', () => {
		const ed = new Editor(emptyScore());
		for (let i = 0; i < 60; i++) {
			const { bars, click } = draw(ed);
			const v = bars[bars.length - 1].visualBounds;
			expect(click(Math.max(v.x + v.w + 20, 900), v.y + v.h / 2)).toBe('place');
			expect(leaves(ed.track)).toHaveLength(i + 1);
		}
		expect(ed.track.measures.length).toBe(8);
	});

	it('clicking each drawn note selects that note and adds nothing', () => {
		const ed = new Editor(emptyScore());
		for (let i = 0; i < 12; i++) ed.letter('E');
		const ids = leaves(ed.track).map((l) => l.event.id);
		const { bars, click } = draw(ed);
		const beats = bars.flatMap((b) => b.bars[0].beats);
		beats.forEach((b, i) => {
			expect(click(b.visualBounds.x + 5, b.visualBounds.y + 10)).toBe('select');
			expect(ed.cursor.id).toBe(ids[i]);
		});
		expect(leaves(ed.track)).toHaveLength(12);
	});
});

describe('where a click lands on the staff', () => {
	it('reads pitches off the staff, with the key', () => {
		expect(pitchAt(1, 'guitar', 0)).toBe(52); // bottom line: E3 sounding
		expect(pitchAt(0.75, 'guitar', 0)).toBe(55); // second line: G3
		expect(pitchAt(0, 'guitar', 0)).toBe(65); // top line: F4
		expect(pitchAt(0, 'guitar', 2)).toBe(66); // F# in D major
		expect(pitchAt(1, 'bass', 0)).toBe(31); // bottom line: G1
	});
	it('reads strings off the tab lines', () => {
		expect([0, 0.2, 1, -3, 9].map((y) => stringAt(y, 6))).toEqual([1, 2, 6, 1, 6]);
	});
});

describe('Notate: typed notes reach the XML and playback', () => {
	it('C D E F G plays the same pitches at the same times after a save and reload', () => {
		const ed = new Editor(emptyScore());
		for (const l of ['C', 'D', 'E', 'F', 'G'] as const) ed.letter(l);
		const back = Editor.fromXml(ed.toXml());
		const want = leaves(back.track).map((l) => pitchOf(back.tuning, (l.event as NoteEvent).pitches[0]));
		const { score } = toAlphaTab(back.score, { view: 'notate', clickTrack: true });
		const file = new alphaTab.midi.MidiFile();
		const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(file);
		new alphaTab.midi.MidiFileGenerator(score, new alphaTab.Settings(), handler).generate();
		const on = file.events.filter((e): e is alphaTab.midi.NoteOnEvent => e instanceof alphaTab.midi.NoteOnEvent && e.channel < 2);
		expect(on.map((e) => e.noteKey)).toEqual(want);
		expect(on.map((e) => e.tick)).toEqual([0, 480, 960, 1440, 1920]);
	});
});

describe('spelling reaches alphaTab and the .gp file', () => {
	it('a Bb made by Mod+Down is drawn and exported as a flat', () => {
		const ed = new Editor(emptyScore());
		ed.letter('B');
		ed.left();
		ed.movePitch(-1, 'half');
		const note = toAlphaTab(ed.score, { view: 'notate' }).score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
		expect(note.accidentalMode).toBe(alphaTab.model.NoteAccidentalMode.ForceFlat);
		const back = readGp(exportGp(ed.score).bytes).tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
		expect(back.accidentalMode).toBe(alphaTab.model.NoteAccidentalMode.ForceFlat);
	});

	it('the sound preview is a one-note score', () => {
		const ed = new Editor(emptyScore());
		const beat = soundBeat(ed.score, [{ str: 3, fret: 2 }]);
		expect(beat.notes).toHaveLength(1);
		expect(beat.voice.bar.staff.track.score.tracks).toHaveLength(1);
	});
});
