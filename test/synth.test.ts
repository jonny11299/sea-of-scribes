import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
	knobToTime,
	timeToKnob,
	formatTime,
	defaultPatch,
	editEnv,
	toggleLink,
	PRESETS,
	migrate,
	envHeldLevel,
	envReleaseLevel,
	noteName
} from '../src/audio/patch';
import { parseAiff, rootFromName, peaks } from '../src/audio/aiff';
import { songNotes, eventsBetween, type SongEvent } from '../src/audio/song';

describe('time knobs', () => {
	it('runs 1 ms to 5 s on a log scale', () => {
		expect(knobToTime(0)).toBeCloseTo(1);
		expect(knobToTime(1)).toBeCloseTo(5000);
		expect(knobToTime(0.5)).toBeCloseTo(Math.sqrt(5000));
		// Most of the knob is under a second.
		expect(timeToKnob(1000)).toBeGreaterThan(0.8);
		for (const ms of [1, 3.3, 70, 999, 4321]) expect(knobToTime(timeToKnob(ms))).toBeCloseTo(ms);
	});
	it('reads in ms under a second and seconds above', () => {
		expect(formatTime(1)).toBe('1 ms');
		expect(formatTime(3.25)).toBe('3.3 ms');
		expect(formatTime(250)).toBe('250 ms');
		expect(formatTime(999.4)).toBe('999 ms');
		expect(formatTime(1000)).toBe('1 s');
		expect(formatTime(1250)).toBe('1.25 s');
		expect(formatTime(5000)).toBe('5 s');
	});
});

describe('envelope linking', () => {
	it('links amp and filter envelopes by default', () => {
		const p = defaultPatch();
		editEnv(p, 'wave', 'amp', { a: 123 });
		expect(p.sampler.amp.a).toBe(123);
		editEnv(p, 'sampler', 'filter', { r: 77 });
		expect(p.wave.filter.env.r).toBe(77);
	});
	it('unlinked envelopes move on their own; linking snaps the other synth to this one', () => {
		const p = defaultPatch();
		toggleLink(p, 'wave', 'filter');
		expect(p.link.filter).toBe(false);
		editEnv(p, 'wave', 'filter', { d: 900, s: 0.2 });
		editEnv(p, 'sampler', 'filter', { d: 50 });
		expect(p.wave.filter.env.d).toBe(900);
		expect(p.sampler.filter.env.d).toBe(50);
		// Amp stays linked meanwhile.
		editEnv(p, 'sampler', 'amp', { s: 0.4 });
		expect(p.wave.amp.s).toBe(0.4);
		// Link from the sampler: the wave synth's filter envelope snaps to the sampler's.
		toggleLink(p, 'sampler', 'filter');
		expect(p.link.filter).toBe(true);
		expect(p.wave.filter.env).toEqual(p.sampler.filter.env);
		expect(p.wave.filter.env.d).toBe(50);
		expect(p.wave.filter.env).not.toBe(p.sampler.filter.env); // copies, not shared
	});
});

describe('presets', () => {
	it('has the four presets, with linked envelopes equal', () => {
		expect(Object.keys(PRESETS)).toEqual(['Sine Synth', 'Tri Synth', 'Saw Synth', 'Piano']);
		for (const make of Object.values(PRESETS)) {
			const p = make();
			expect(p.wave.amp).toEqual(p.sampler.amp);
			expect(p.wave.filter.env).toEqual(p.sampler.filter.env);
		}
		const piano = PRESETS.Piano();
		expect(piano.wave.on).toBe(false);
		expect(piano.sampler.slots[0].src).toBe('builtin:piano');
	});
	it('fills in missing fields from older saves', () => {
		const p = migrate({ master: 0.3, wave: { wave: 'square' } });
		expect(p.master).toBe(0.3);
		expect(p.wave.wave).toBe('square');
		expect(p.wave.amp.r).toBeGreaterThan(0);
		expect(p.sampler.slots).toHaveLength(3);
	});
});

describe('envelope shape', () => {
	it('rises linearly, decays to sustain, releases to silence', () => {
		const e = { a: 100, d: 200, s: 0.5, r: 300 };
		expect(envHeldLevel(e, 50)).toBeCloseTo(0.5);
		expect(envHeldLevel(e, 100)).toBeCloseTo(1);
		expect(envHeldLevel(e, 300)).toBeCloseTo(0.5, 1);
		expect(envReleaseLevel(e, 0.5, 300)).toBeLessThan(0.01);
	});
	it('names notes with C4 = 60', () => {
		expect(noteName(60)).toBe('C4');
		expect(noteName(40)).toBe('E2');
	});
});

describe('AIFF', () => {
	const bytes = readFileSync('samples/audio/piano-simple/GrandPiano C3 f.aif');
	const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
	it('reads the piano sample, its root note and sustain loop', () => {
		const s = parseAiff(ab);
		expect(s.sampleRate).toBe(44100);
		expect(s.channels).toHaveLength(2);
		expect(s.channels[0].length).toBe(612623);
		expect(s.root).toBe(60);
		expect(s.loop).toEqual({ start: 525159, end: 612623 });
		const max = s.channels[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
		expect(max).toBeGreaterThan(0.1);
		expect(max).toBeLessThanOrEqual(1);
		expect(peaks(s.channels, 50)).toHaveLength(50);
	});
	it('reads a root note from a file name (Ableton: C3 = 60)', () => {
		expect(rootFromName('GrandPiano C3 f')).toBe(60);
		expect(rootFromName('Bass A#1')).toBe(46);
		expect(rootFromName('kick')).toBeUndefined();
	});
});

describe('score notes', () => {
	const on = (tick: number, key: number, track = 0): SongEvent => ({
		kind: 'on',
		tick,
		track,
		channel: 0,
		key,
		vel: 100
	});
	const off = (tick: number, key: number, track = 0): SongEvent => ({
		kind: 'off',
		tick,
		track,
		channel: 0,
		key,
		vel: 0
	});
	it('pairs notes and follows tempo changes', () => {
		// 960 ticks per quarter; 120 bpm then 60 bpm from tick 1920.
		const notes = songNotes(
			[
				{ kind: 'tempo', tick: 0, usq: 500000 },
				on(0, 60),
				off(960, 60),
				{ kind: 'tempo', tick: 1920, usq: 1000000 },
				on(1920, 62),
				off(2880, 62),
				on(0, 84, 1), // click track: ignored
				off(100, 84, 1)
			],
			960
		);
		expect(notes).toEqual([
			{ on: 0, off: 500, key: 60, vel: 100 },
			{ on: 1000, off: 2000, key: 62, vel: 100 }
		]);
	});
	it('gives offs before ons at the same time, across windows', () => {
		const notes = songNotes([on(0, 60), off(960, 60), on(960, 60), off(1920, 60)], 960);
		const a = eventsBetween(notes, 0, 500);
		const b = eventsBetween(notes, 500, 900);
		const c = eventsBetween(notes, 900, 2000);
		expect(a.map((e) => e.kind)).toEqual(['on']);
		expect(b.map((e) => `${e.kind}@${e.at}`)).toEqual(['off@500', 'on@500']);
		expect(c.map((e) => `${e.kind}@${e.at}`)).toEqual(['off@1000']);
	});
});
