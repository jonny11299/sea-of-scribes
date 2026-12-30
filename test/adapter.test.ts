import { describe, it, expect } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import { toAlphaTab, exportGp, exportMidi, readGp } from '../src/engine/adapter/alphatab';
import { readScore } from '../src/engine/scoreXml';
import { clickPattern } from '../src/engine/click';
import { resolveMeasures } from '../src/engine/meter';
import { DRAFT } from './fixtures';
import { cloneWithNewIds } from '../src/engine/model';

const ODD = `<score version="0.1">
  <tuning id="drop-d" strings="D2 A2 D3 G3 B3 E4"/>
  <track name="Guitar" tuning="drop-d">
    <measure time="23/16" group="8+8+7" bpm="140" key="2#">
      <note dur="1/8" str="6" fret="0" accent="true"/>
      <tuplet n="3" m="2">
        <note dur="1/8" str="5" fret="2"/>
        <note dur="1/16" str="5" fret="4" tech="h"/>
        <note dur="1/16" str="5" fret="2" tech="p"/>
        <note dur="1/8" str="4" fret="0"/>
      </tuplet>
      <tuplet n="5" m="4">
        <note dur="1/16" str="3" fret="2"/>
        <tuplet n="3" m="2">
          <note dur="1/32" str="3" fret="4"/>
          <note dur="1/32" str="3" fret="5"/>
          <note dur="1/32" str="3" fret="4"/>
        </tuplet>
        <rest dur="1/16"/>
        <rest dur="1/16"/>
        <rest dur="1/16"/>
      </tuplet>
      <note dur="3/8" str="6" fret="0"/>
      <rest dur="1/16"/>
      <note dur="3/8" str="6" fret="3"/>
    </measure>
    <measure time="17/16" group="4+4+4+5">
      <tempo at="1/4" bpm="152"/>
      <chord dur="1/4"><note str="6" fret="0"/><note str="5" fret="0"/></chord>
      <note dur="1/4" str="1" fret="12" tie="true"/>
      <note dur="1/4" str="1" fret="12"/>
      <note dur="5/16" str="2" fret="3"/>
    </measure>
  </track>
</score>`;

describe('alphaTab adapter', () => {
	it('builds master bars with meter, key, tempo and beaming from the grouping', () => {
		const r = toAlphaTab(readScore(ODD), { view: 'both' });
		const [a, b] = r.score.masterBars;
		expect([a.timeSignatureNumerator, a.timeSignatureDenominator]).toEqual([23, 16]);
		expect([b.timeSignatureNumerator, b.timeSignatureDenominator]).toEqual([17, 16]);
		expect(r.score.tracks[0].staves[0].bars[0].keySignature).toBe(2);
		expect([...a.beamingRules!.groups.values()][0]).toEqual([8, 8, 7]);
		expect(a.tempoAutomations[0].value).toBe(140);
		expect(b.tempoAutomations.map((t) => [t.value, t.ratioPosition])).toEqual([[152, 4 / 17]]);
	});

	it('maps strings (ours: 1 = high; alphaTab: 1 = low), techniques, accents and ties', () => {
		const r = toAlphaTab(readScore(ODD), { view: 'both' });
		const beats = r.score.tracks[0].staves[0].bars[0].voices[0].beats;
		const first = beats[0].notes[0];
		expect([first.string, first.fret, first.accentuated]).toEqual([1, 0, 1]);
		// 5/2 (h on 5/4) → origin is the note before
		expect(beats[1].notes[0].isHammerPullOrigin).toBe(true);
		expect(beats[2].notes[0].isHammerPullOrigin).toBe(true);
		const bar2 = r.score.tracks[0].staves[0].bars[1].voices[0].beats;
		expect(bar2[0].notes).toHaveLength(2);
		expect(bar2[2].notes[0].isTieDestination).toBe(true); // user tie (T)
		// 5/16 drawn as quarter + 16th tied
		expect(bar2[4].notes[0].isTieDestination).toBe(true);
		expect(r.eventToBeats.get(r.beatToEvent.get(bar2[3].id)!.eventId)).toHaveLength(2);
	});

	it('flattens nested tuplets to one ratio, with a warning', () => {
		const r = toAlphaTab(readScore(ODD), { view: 'both' });
		const beats = r.score.tracks[0].staves[0].bars[0].voices[0].beats;
		const ratios = beats.filter((b) => b.hasTuplet).map((b) => `${b.tupletNumerator}:${b.tupletDenominator}`);
		expect(ratios).toEqual(['3:2', '3:2', '3:2', '3:2', '5:4', '15:8', '15:8', '15:8', '5:4', '5:4', '5:4']);
		expect(r.warnings[0]).toMatch(/Nested/);
	});

	it('plays in exact time: alphaTab bar lengths match our capacities', () => {
		const r = toAlphaTab(readScore(ODD), { view: 'both', clickTrack: true });
		const mb = r.score.masterBars;
		expect(mb[0].calculateDuration()).toBe((960 * 4 * 23) / 16);
		expect(mb[1].calculateDuration()).toBe((960 * 4 * 17) / 16);
		expect(r.score.tracks).toHaveLength(2);
	});

	it('exports .gp and reads it back with odd meters, groupings and tuplets intact', () => {
		const { bytes, warnings } = exportGp(readScore(ODD), 'Odd test');
		expect(bytes.length).toBeGreaterThan(1000);
		expect(warnings.length).toBe(1);
		const back = readGp(bytes);
		expect(back.title).toBe('Odd test');
		expect(back.masterBars.map((b) => `${b.timeSignatureNumerator}/${b.timeSignatureDenominator}`)).toEqual(['23/16', '17/16']);
		const groups = back.masterBars[0].beamingRules ? [...back.masterBars[0].beamingRules.groups.values()][0] : null;
		// Record what survives; Guitar Pro stores beaming per bar in GPIF.
		expect(groups).toEqual([8, 8, 7]);
		const beats = back.tracks[0].staves[0].bars[0].voices[0].beats;
		expect(beats.filter((b) => b.hasTuplet).map((b) => `${b.tupletNumerator}:${b.tupletDenominator}`)).toContain('15:8');
		expect(back.tracks[0].staves[0].tuning).toEqual([64, 59, 55, 50, 45, 38]);
		expect(beats[1].notes[0].isHammerPullOrigin).toBe(true);
	});

	it('reads the spec draft', () => {
		const r = toAlphaTab(readScore(DRAFT), { view: 'tab' });
		expect(r.score.masterBars).toHaveLength(2);
	});
});

describe('click', () => {
	it("draws frets the tuning can't reach in the colour given, and plays their real pitch", () => {
		const x = `<score version="0.1"><tuning id="standard" strings="E2 A2 D3 G3 B3 E4"/><track name="Guitar" tuning="standard"><measure time="3/4"><note dur="1/4" str="6" fret="-2"/><note dur="1/4" str="1" fret="27"/><note dur="1/4" str="6" fret="3"/></measure></track></score>`;
		const red = new alphaTab.model.Color(255, 0, 0, 255);
		const r = toAlphaTab(readScore(x), { view: 'both', outOfRange: { maxFret: 24, color: red } });
		const ns = r.score.tracks[0].staves[0].bars[0].voices[0].beats.map((b) => b.notes[0]);
		expect(ns.map((n) => n.realValue)).toEqual([38, 91, 43]);
		const fretColor = (n: alphaTab.model.Note) => n.style?.colors.get(alphaTab.model.NoteSubElement.GuitarTabFretNumber);
		expect(ns.map((n) => fretColor(n) === red)).toEqual([true, true, false]);
	});

	it('plays notes without an accent at 0.65 of an accented one through the Synth Engine', async () => {
		const { velocityGain } = await import('../src/audio/engine');
		const r = toAlphaTab(readScore(ODD), { view: 'both' });
		const file = new alphaTab.midi.MidiFile();
		const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(file, true);
		new alphaTab.midi.MidiFileGenerator(r.score, new alphaTab.Settings(), handler).generate();
		const ons = file.tracks[0].events.filter((e) => e instanceof alphaTab.midi.NoteOnEvent) as alphaTab.midi.NoteOnEvent[];
		// The first note is accented; the open D string later in the bar (3/8, no accent, no technique) isn't.
		const accented = ons[0].noteVelocity;
		const plain = ons.find((e, i) => i > 0 && e.noteKey === ons[0].noteKey)!.noteVelocity;
		expect([accented, plain]).toEqual([127, 95]);
		expect(velocityGain(plain) / velocityGain(accented)).toBeCloseTo(0.65, 2);
	});

	it('accents bar and group starts; eighth pulse for /16 meters', () => {
		const t = readScore(ODD).tracks[0];
		const r = resolveMeasures(t);
		const c = clickPattern(r[0]);
		expect(c.map((x) => x.at.n * (16 / x.at.d))).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
		expect(c.filter((x) => x.level !== 'pulse').map((x) => x.level)).toEqual(['bar', 'group', 'group']);
		const four = resolveMeasures({ id: 't', name: '', tuning: 'standard', measures: [{ id: 'x', events: [] }] })[0];
		expect(clickPattern(four).map((x) => x.level)).toEqual(['bar', 'group', 'group', 'group']);
	});
});

describe('adapter: several parts', () => {
	it('every part becomes a track with its own channels (never 10, the GM drums); the click comes last', () => {
		const score = readScore(DRAFT);
		const copy = (id: string, name: string) => ({
			...score.tracks[0],
			id,
			name,
			measures: score.tracks[0].measures.map((m) => ({ ...m, events: m.events.map((e) => cloneWithNewIds(e)) }))
		});
		score.tracks.push(copy('t2', 'Two'), copy('t3', 'Three'));
		const r = toAlphaTab(score, { view: 'notate', clickTrack: true, part: 1 });
		expect(r.score.tracks.map((t) => t.name)).toEqual([score.tracks[0].name, 'Two', 'Three', 'Click']);
		const channels = r.score.tracks.flatMap((t) => [t.playbackInfo.primaryChannel, t.playbackInfo.secondaryChannel]);
		expect(new Set(channels).size).toBe(channels.length);
		expect(channels).not.toContain(9);
		// The drawn part's events map to its beats.
		const id = score.tracks[1].measures[0].events[0].id;
		expect(r.eventToBeats.get(id)?.[0].voice.bar.staff.track.name).toBe('Two');
	});

	it('MIDI export: a type 1 file with the instruments\' notes and no click', () => {
		const score = readScore(DRAFT);
		score.tracks.push({ ...score.tracks[0], id: 't2', name: 'Two', measures: score.tracks[0].measures.map((m) => ({ ...m, events: m.events.map((e) => cloneWithNewIds(e)) })) });
		const { bytes } = exportMidi(score, 'Song');
		const text = new TextDecoder('latin1').decode(bytes);
		expect(text.slice(0, 4)).toBe('MThd');
		expect((bytes[8] << 8) | bytes[9]).toBe(1); // format 1
		const tracks = (bytes[10] << 8) | bytes[11];
		expect(text.split('MTrk').length - 1).toBe(tracks);
		// One per instrument, perhaps a tempo track before them; no click track.
		expect(tracks).toBeGreaterThanOrEqual(2);
		expect(tracks).toBeLessThanOrEqual(3);
		// Note-ons (0x9n with velocity > 0) on the two instruments' channels only.
		const notes = score.tracks[0].measures.flatMap((m) => m.events).filter((e) => e.kind === 'note').length;
		let ons = 0;
		for (let i = 0; i + 2 < bytes.length; i++) if ((bytes[i] & 0xf0) === 0x90 && bytes[i + 1] < 128 && bytes[i + 2] > 0 && bytes[i + 2] < 128) ons++;
		expect(ons).toBeGreaterThanOrEqual(2 * notes);
	});
});

describe('drums', () => {
	const KIT = `<score version="0.1">
  <tuning id="standard" strings="E2 A2 D3 G3 B3 E4"/>
  <track name="Guitar" tuning="standard">
    <measure time="4/4" group="1+1+1+1" bpm="120"><note dur="1/1" str="6" fret="0"/></measure>
  </track>
  <track name="Drums" tuning="drums">
    <measure>
      <note dur="1/4" str="1" fret="36"/>
      <chord dur="1/4"><note str="1" fret="38"/><note str="2" fret="42"/></chord>
      <note dur="1/4" str="1" fret="70" accent="true"/>
      <note dur="1/4" str="1" fret="99"/>
    </measure>
  </track>
</score>`;
	it('are a percussion staff on channel 10, each note its MIDI number, written where a drum kit goes', () => {
		const r = toAlphaTab(readScore(KIT), { view: 'tab', part: 1 });
		const t = r.score.tracks[1];
		const staff = t.staves[0];
		expect(staff.isPercussion).toBe(true);
		expect([staff.showStandardNotation, staff.showTablature]).toEqual([true, false]);
		expect(t.playbackInfo.primaryChannel).toBe(9);
		expect(r.score.tracks[0].playbackInfo.primaryChannel).not.toBe(9);
		const notes = staff.bars[0].voices[0].beats.flatMap((b) => b.notes);
		expect(notes.map((n) => n.realValue)).toEqual([36, 38, 42, 70, 99]);
		const lines = notes.map((n) => t.percussionArticulations[n.percussionArticulation].staffLine);
		expect(lines[0]).toBeGreaterThan(lines[1]); // kick below snare
		expect(lines[2]).toBeLessThan(lines[1]); // hi-hat above
		expect(notes[3].accentuated).toBe(alphaTab.model.AccentuationType.Normal);
		expect(staff.bars[0].clef).toBe(alphaTab.model.Clef.Neutral);
	});
	it('survive a Guitar Pro export and a MIDI export on channel 10', () => {
		const { bytes } = exportGp(readScore(KIT), 'Kit');
		const back = readGp(bytes);
		const staff = back.tracks[1].staves[0];
		expect(staff.isPercussion).toBe(true);
		expect(staff.bars[0].voices[0].beats.flatMap((b) => b.notes).map((n) => n.realValue)).toEqual([36, 38, 42, 70, 99]);
		const midi = exportMidi(readScore(KIT)).bytes;
		// A note-on on channel 10 (0x99) for the kick, 36.
		expect([...midi.keys()].some((i) => midi[i] === 0x99 && midi[i + 1] === 36)).toBe(true);
	});
});
