import { describe, it, expect } from 'vitest';
import { readScore, writeScore } from '../src/engine/scoreXml';
import { parseXml } from '../src/engine/xml';
import { layoutTrack } from '../src/engine/layout';
import { frac } from '../src/engine/fraction';
import { DRAFT } from './fixtures';
import { readFileSync } from 'node:fs';


describe('score XML', () => {
	it('reads the draft from the spec', () => {
		const s = readScore(DRAFT);
		const t = s.tracks[0];
		expect(t.tuning).toBe('drop-d');
		expect(t.measures).toHaveLength(2);
		const m = t.measures[0];
		expect(m.time).toEqual({ num: 23, den: 16 });
		expect(m.group).toEqual([8, 8, 7]);
		expect(m.bpm).toBe(140);
		expect(m.events.map((e) => e.kind)).toEqual(['note', 'tuplet', 'tuplet']);
		const first = m.events[0];
		expect(first.kind === 'note' && first.accent).toBe(true);
		const t3 = m.events[1];
		expect(t3.kind === 'tuplet' && t3.events[1].kind === 'note' && t3.events[1].pitches[0].tech).toBe('h');
		expect(t.measures[1].group).toEqual([4, 4, 4, 5]);
	});

	it('round-trips: write then read gives the same score', () => {
		const s = readScore(DRAFT);
		const xml = writeScore(s);
		const again = readScore(xml);
		const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v)));
		expect(strip(again)).toEqual(strip(s));
		expect(writeScore(again)).toBe(xml);
	});

	it('reads chords, key, spell, tempo changes, take links and beam marks', () => {
		const s = readScore(`<score version="0.1"><track tuning="standard">
			<measure time="4/4" key="2#" bpm="120">
				<tempo at="3/16" bpm="152"/>
				<chord dur="1/4" accent="true" take="2026-12-18T22-41-07"><note str="6" fret="0"/><note str="5" fret="2" spell="B"/></chord>
				<note dur="1/8" str="1" fret="2" spell="Gb" tie="true" beam="break"/>
			</measure></track></score>`);
		const m = s.tracks[0].measures[0];
		expect(m.key).toBe(2);
		expect(m.tempos).toEqual([{ at: frac(3, 16), bpm: 152 }]);
		const c = m.events[0];
		expect(c.kind === 'note' && c.pitches.length).toBe(2);
		expect(c.kind === 'note' && c.take).toBe('2026-12-18T22-41-07');
		const n = m.events[1];
		expect(n.kind === 'note' && [n.pitches[0].spell, n.tie, n.beam]).toEqual(['Gb', true, 'break']);
		// Preset tuning not declared in the file is filled in.
		expect(s.tunings[0].id).toBe('standard');
		const back = readScore(writeScore(s));
		expect(back.tracks[0].measures[0].tempos).toEqual(m.tempos);
	});

	it('gives readable errors', () => {
		expect(() => readScore('<score><track><measure><note dur="1/4" str="1"/></measure></track></score>')).toThrow(/fret/);
		expect(() => parseXml('<a><b></a>')).toThrow(/line 1/);
		expect(() => readScore('<foo/>')).toThrow(/score/);
	});

	it('lays out the draft measure from the file', () => {
		const l = layoutTrack(readScore(DRAFT).tracks[0]);
		expect(l.measures[0].beats.filter((b) => b.tuplets.length === 2)).toHaveLength(3);
		expect(l.measures[1].fill).toBe('underfull');
	});

	it('opens the sample project', () => {
		const s = readScore(readFileSync(new URL('../samples/odd-meters/score.xml', import.meta.url), 'utf8'));
		expect(s.tracks[0].measures.map((m) => m.time)).toEqual([{ num: 23, den: 16 }, { num: 17, den: 16 }]);
		const l = layoutTrack(s.tracks[0]);
		expect(l.measures.map((m) => m.fill)).toEqual(['full', 'full']);
	});
});
