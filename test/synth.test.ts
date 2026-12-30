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
	noteName,
	tuneForRoot,
	modLevel
} from '../src/audio/patch';
import { defaultDrums } from '../src/audio/patch';
import { bandDb, defaultFx, delaySeconds, migrateFx, pedalShape, reverbImpulse, satShape, START_ORDER } from '../src/audio/fx';
import { fileNameFor } from '../src/ui/synth/library';
import { parseTags, readPresetFile, writePresetFile } from '../src/ui/synth/presetFile';
import { used } from '../src/ui/synth/recent';
import { parseAiff, rootFromName, peaks } from '../src/audio/aiff';
import { songNotes, partNotes, eventsBetween, type SongEvent } from '../src/audio/song';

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
	it('has the synth presets, Piano Simple and one per instrument, with linked envelopes equal', () => {
		expect(Object.keys(PRESETS)).toEqual([
			'Sine Synth',
			'Tri Synth',
			'Saw Synth',
			'Piano Simple',
			'Bass',
			'E Piano',
			'Jazz Guitar',
			'Nylon Bridge',
			'Nylon Neck',
			'Nylon Multi',
			'Piano Soft',
			'Piano Hard',
			'Piano Multi'
		]);
		for (const make of Object.values(PRESETS)) {
			const p = make();
			expect(p.wave.amp).toEqual(p.sampler.amp);
			expect(p.wave.filter.env).toEqual(p.sampler.filter.env);
		}
		const piano = PRESETS['Piano Simple']();
		expect(piano.wave.on).toBe(false);
		expect(piano.sampler.slots[0].src).toBe('builtin:piano');
	});
	it('starts a song on the grand piano with a 3 ms release, loops off', () => {
		const p = defaultPatch();
		expect(p.preset).toBe('Piano Simple');
		expect(p.sampler.on).toBe(true);
		expect(p.sampler.slots[0].src).toBe('builtin:piano');
		expect(p.sampler.amp.r).toBe(3);
		expect(p.wave.amp.r).toBe(3);
		for (const make of Object.values(PRESETS)) {
			const q = make();
			// Slot 1 always holds a sound: the grand piano, or a preset's own instrument.
			expect(q.sampler.slots[0].src).toMatch(/^(builtin:piano|inst:)/);
			for (const slot of q.sampler.slots) expect(slot.loop).toBe(false);
			expect(q.wave.amp.r).toBe(3);
			expect(q.sampler.amp.r).toBe(3);
		}
	});
	it('has a preset per multi-sample instrument: the sampler alone, the instrument in slot 1, tagged multi', async () => {
		const { INSTRUMENTS } = await import('../src/audio/instruments');
		const { defaultPresets } = await import('../src/ui/synth/library.svelte');
		for (const inst of INSTRUMENTS) {
			const p = PRESETS[inst.name]();
			expect([p.preset, p.presetId]).toEqual([inst.name, `default:${inst.name}`]);
			expect([p.wave.on, p.sampler.on]).toEqual([false, true]);
			expect(p.sampler.slots.map((s) => s.src)).toEqual([`inst:${inst.id}`, null, null]);
			expect(p.sampler.slots[0]).toMatchObject({ name: inst.name, tune: 0, blend: 0.5 });
			expect(defaultPresets.find((x) => x.name === inst.name)?.tags).toContain('multi');
		}
		expect(defaultPresets.find((x) => x.name === 'Piano Simple')?.tags).not.toContain('multi');
	});
	it('gives the sampler its own voicing', () => {
		const p = defaultPatch();
		expect(p.sampler).toMatchObject({ voices: 16, mono: false, legato: false });
		const old = migrate({ sampler: { on: true, level: 0.5 } });
		expect(old.sampler.voices).toBe(16);
		expect(old.sampler.glide).toBeGreaterThan(0);
	});
	it('fills in missing fields from older saves', () => {
		const p = migrate({ master: 0.3, wave: { wave: 'square' } });
		expect(p.master).toBe(0.3);
		expect(p.wave.wave).toBe('square');
		expect(p.wave.amp.r).toBeGreaterThan(0);
		expect(p.sampler.slots).toHaveLength(3);
	});
});

describe('modulator', () => {
	it('is off in every preset, and only the waveform synth has one', () => {
		for (const make of Object.values(PRESETS)) {
			expect(make().wave.mod.on).toBe(false);
			expect('mod' in make().sampler).toBe(false);
		}
	});
	it('adds the envelope to the base amount, kept within 0–1', () => {
		const m = { ...defaultPatch().wave.mod, amount: 0.2, envAmount: 0.5 };
		expect(modLevel(m, 0)).toBeCloseTo(0.2);
		expect(modLevel(m, 1)).toBeCloseTo(0.7);
		expect(modLevel({ ...m, amount: 0.8 }, 1)).toBe(1);
		expect(modLevel({ ...m, envAmount: -1 }, 1)).toBe(0);
	});
	it('is filled in for songs saved before it, and kept for later ones', () => {
		const old = migrate({ wave: { wave: 'square' } });
		expect(old.wave.mod).toEqual(defaultPatch().wave.mod);
		const p = migrate({ wave: { mod: { on: true, type: 'am', pitch: -12, env: { a: 40 } } } });
		expect(p.wave.mod).toMatchObject({ on: true, type: 'am', pitch: -12, wave: 'sine' });
		expect(p.wave.mod.env).toEqual({ ...defaultPatch().wave.mod.env, a: 40 });
	});
});

describe('effects', () => {
	it('are off in every preset, in the order high-pass, low shelf, three mids, high shelf, low-pass', () => {
		for (const make of Object.values(PRESETS)) {
			const { pedal, saturator, eq } = make().fx;
			expect([pedal.on, saturator.on, eq.on]).toEqual([false, false, false]);
			expect(eq.bands.map((b) => b.type)).toEqual([
				'highpass',
				'lowshelf',
				'peaking',
				'peaking',
				'peaking',
				'highshelf',
				'lowpass'
			]);
			expect([eq.bands[0].on, eq.bands[6].on]).toEqual([false, false]);
		}
	});
	it('EQs saved with five bands come back as the middle five', () => {
		const five = [100, 300, 1000, 3500, 8000].map((freq, i) => ({ freq, gain: i + 1, q: 1 }));
		const p = migrate({ fx: { eq: { on: true, bands: five } } });
		expect(p.fx.eq.bands.map((b) => b.gain)).toEqual([0, 1, 2, 3, 4, 5, 0]);
		expect(p.fx.eq.bands[1]).toMatchObject({ type: 'lowshelf', gain: 1 });
	});
	it('are filled in for songs saved before them, and kept for later ones', () => {
		expect(migrate({ wave: { wave: 'square' } }).fx).toEqual(defaultFx());
		const p = migrate({
			fx: {
				pedal: { on: true, type: 'fuzz' },
				saturator: { color: { depth: -3 } },
				eq: { on: true, bands: [{ on: true, freq: 80 }, { gain: 4 }] }
			}
		});
		expect(p.fx.pedal).toMatchObject({ on: true, type: 'fuzz', mix: 1 });
		expect(p.fx.saturator.color).toMatchObject({ on: false, depth: -3, freq: 1000 });
		expect(p.fx.eq.bands).toHaveLength(7);
		expect(p.fx.eq.bands[0]).toMatchObject({ type: 'highpass', on: true, freq: 80 });
		expect(p.fx.eq.bands[1]).toMatchObject({ type: 'lowshelf', gain: 4, freq: 100 });
	});
	it('start with pedal, saturator and EQ in the chain; an order saved with the song is kept, without repeats or unknowns', () => {
		expect(defaultFx().order).toEqual(['pedal', 'saturator', 'eq']);
		expect(migrate({ wave: { wave: 'square' } }).fx.order).toEqual(START_ORDER);
		expect(migrateFx({ order: ['reverb', 'eq', 'reverb', 'flanger', 'pedal'] }).order).toEqual(['reverb', 'eq', 'pedal']);
		expect(migrateFx({ order: [] }).order).toEqual([]);
		const p = migrateFx({ delay: { feedback: 0.6 }, reverb: { decay: 5 } });
		expect(p.delay).toMatchObject({ feedback: 0.6, sync: true, note: 8 });
		expect(p.reverb).toMatchObject({ decay: 5, mix: 0.3 });
		expect(p.chorus).toEqual(defaultFx().chorus);
	});
	it('a synced delay is its note value at the tempo; unsynced, the time knob; never past five seconds', () => {
		const d = { ...defaultFx().delay, note: 4 as const, feel: 'straight' as const };
		expect(delaySeconds(d, 120)).toBeCloseTo(0.5);
		expect(delaySeconds({ ...d, feel: 'dotted' }, 120)).toBeCloseTo(0.75);
		expect(delaySeconds({ ...d, note: 8, feel: 'triplet' }, 120)).toBeCloseTo(1 / 6);
		expect(delaySeconds({ ...d, note: 1 }, 30)).toBe(5);
		expect(delaySeconds({ ...d, sync: false, time: 333 }, 120)).toBeCloseTo(0.333);
	});
	it("a reverb's response falls 60 dB over its decay, the highs faster with damping, and narrows with width", () => {
		const rate = 16000;
		const rms = (x: Float32Array, from: number, to: number) => {
			let e = 0;
			for (let i = Math.round(from * rate); i < Math.round(to * rate); i++) e += x[i] * x[i];
			return Math.sqrt(e / (to - from) / rate);
		};
		const [l, r] = reverbImpulse({ decay: 1, damping: 0, width: 1 }, rate);
		const db = 20 * Math.log10(rms(l, 0.95, 1.0) / rms(l, 0.0, 0.05));
		expect(db).toBeGreaterThan(-66);
		expect(db).toBeLessThan(-54);
		expect(Array.from(l.slice(1000, 1100))).not.toEqual(Array.from(r.slice(1000, 1100)));
		const [m1, m2] = reverbImpulse({ decay: 1, damping: 0, width: 0 }, rate);
		expect(Array.from(m1.slice(1000, 1100))).toEqual(Array.from(m2.slice(1000, 1100)));
		// Damped: late on, little is left above a few kHz, so neighbouring samples move together.
		const smooth = (x: Float32Array) => {
			let d = 0;
			let e = 0;
			for (let i = rate * 0.6; i < rate * 0.7; i++) {
				d += (x[i] - x[i - 1]) ** 2;
				e += x[i] ** 2;
			}
			return d / e;
		};
		const [damped] = reverbImpulse({ decay: 1, damping: 1, width: 1 }, rate);
		expect(smooth(damped)).toBeLessThan(smooth(l) / 3);
		// The same room every time it is made.
		expect(Array.from(reverbImpulse({ decay: 1, damping: 0.5, width: 1 }, rate)[0].slice(0, 50))).toEqual(
			Array.from(reverbImpulse({ decay: 1, damping: 0.5, width: 1 }, rate)[0].slice(0, 50))
		);
	});
	it('drum pads: 64, filled in around the ones a song saved (empty ones are saved as null)', () => {
		expect(defaultDrums().pads).toHaveLength(64);
		const p = migrate({ drums: { level: 0.5, pads: [null, { src: 'lib:snare.wav', name: 'snare', gain: -3, filter: { on: true } }] } });
		expect(p.drums.level).toBe(0.5);
		expect(p.drums.pads).toHaveLength(64);
		expect(p.drums.pads[0]).toEqual(defaultDrums().pads[0]);
		expect(p.drums.pads[1]).toMatchObject({ src: 'lib:snare.wav', gain: -3, end: 1, filter: { on: true, type: 'lowpass' } });
		expect(p.drums.pads[1].filter.env).toEqual(defaultDrums().pads[1].filter.env);
		expect(migrate({}).drums).toEqual(defaultDrums());
	});
	it('curves are silent at rest and stay within bounds', () => {
		const sat = [
			'tube',
			'soft',
			'hard',
			'diode',
			'linfold',
			'sinefold',
			'rectify',
			'crush'
		] as const;
		const pedal = ['overdrive', 'distortion', 'fuzz'] as const;
		const all = [
			...sat.map((c) => (x: number) => satShape(c, x)),
			...pedal.map((c) => (x: number) => pedalShape(c, x))
		];
		for (const f of all) {
			expect(f(0)).toBeCloseTo(0);
			for (let x = -64; x <= 64; x += 0.37) expect(Math.abs(f(x))).toBeLessThanOrEqual(1.01);
		}
	});
	it('EQ bands reach their gain where they should', () => {
		const at = (type: 'lowshelf' | 'peaking' | 'highshelf', f: number, q = 1) =>
			bandDb({ type, freq: 1000, gain: 9, q }, f);
		expect(at('peaking', 1000)).toBeCloseTo(9);
		expect(at('lowshelf', 20)).toBeCloseTo(9, 1);
		expect(at('lowshelf', 15000)).toBeCloseTo(0, 1);
		expect(at('highshelf', 15000)).toBeCloseTo(9, 1);
		expect(at('highshelf', 20)).toBeCloseTo(0, 1);
		expect(at('peaking', 2000, 8)).toBeLessThan(at('peaking', 2000, 0.5)); // higher Q is narrower
	});
	it('the high- and low-pass cut where they should, 12 dB an octave, and change nothing while off', () => {
		const cut = (type: 'highpass' | 'lowpass', f: number, on = true, q = Math.SQRT1_2) =>
			bandDb({ type, freq: 1000, gain: 0, q, on }, f);
		expect(cut('highpass', 1000)).toBeCloseTo(-3, 0);
		expect(cut('highpass', 10000)).toBeCloseTo(0, 1);
		expect(cut('highpass', 250)).toBeCloseTo(-24, 0);
		expect(cut('lowpass', 1000)).toBeCloseTo(-3, 0);
		expect(cut('lowpass', 100)).toBeCloseTo(0, 1);
		expect(cut('lowpass', 4000)).toBeLessThan(-20);
		expect(cut('lowpass', 1000, true, 4)).toBeGreaterThan(10); // resonance peaks at the cutoff
		expect(cut('highpass', 250, false)).toBe(0);
	});
});

describe('preset files', () => {
	it('keep the whole sound, the name and the tags', () => {
		const patch = PRESETS['Saw Synth']();
		patch.wave.amp.a = 321;
		patch.sampler.slots[1] = { ...patch.sampler.slots[1], src: 'lib:tone A3.wav', start: 0.25 };
		patch.fx.pedal.on = true;
		const text = writePresetFile({ name: 'Big / Lead?', tags: ['lead'], patch });
		const back = readPresetFile(`${fileNameFor('Big / Lead?')}.json`, text)!;
		expect(back.name).toBe('Big / Lead?');
		expect(back.tags).toEqual(['lead']);
		expect(migrate(back.patch)).toEqual(patch);
	});
	it('go by their file name once renamed, and skip files that are not presets', () => {
		const text = writePresetFile({ name: 'Old', tags: [], patch: {} });
		expect(readPresetFile('New.json', text)?.name).toBe('New');
		for (const bad of ['', '{', 'null', '[]', '{"name":"x"}', '{"patch":3}'])
			expect(readPresetFile('x.json', bad)).toBeNull();
	});
	it('get names both Mac and Windows accept', () => {
		expect(fileNameFor('a/b\\c:d*?"<>|')).toBe('a_b_c_d______');
		expect(fileNameFor('  ..hidden. ')).toBe('hidden');
		expect(fileNameFor('../../etc')).not.toContain('/');
		expect(fileNameFor('con')).toBe('_con');
		expect(fileNameFor(' . ')).toBe('');
	});
	it('read tags from a comma-separated line', () => {
		expect(parseTags(' Lead, #dark ,,LEAD, two words')).toEqual(['lead', 'dark', 'two words']);
	});
	it('know which preset an older song used', () => {
		expect(migrate({ preset: 'Saw Synth' }).presetId).toBe('default:Saw Synth');
		expect(migrate({}).presetId).toBe('default:Piano Simple');
		// Songs from before the rename keep showing it as the preset in use.
		const old = migrate({ preset: 'Piano', presetId: 'default:Piano' });
		expect([old.preset, old.presetId]).toEqual(['Piano Simple', 'default:Piano Simple']);
		expect(migrate({ preset: 'Piano' }).presetId).toBe('default:Piano Simple');
		// A user's own preset called Piano stays theirs.
		const own = migrate({ preset: 'Piano', presetId: 'user:Piano.json' });
		expect([own.preset, own.presetId]).toEqual(['Piano', 'user:Piano.json']);
	});
	it('list what was used last first, once each', () => {
		expect(used(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
		expect(used(['a'], 'z')).toEqual(['z', 'a']);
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
		expect(rootFromName('A3')).toBe(69);
		expect(rootFromName('Sub D0')).toBe(26);
		expect(rootFromName('Sub_D1')).toBe(38);
		expect(rootFromName('Lead-F#4')).toBe(78);
		expect(rootFromName('Pad Bb2')).toBe(58);
		expect(rootFromName('Bass3')).toBeUndefined();
		expect(rootFromName('Track01')).toBeUndefined();
	});
	it('turns a file name note into Tune: distance from the sample to C3', () => {
		expect(tuneForRoot(rootFromName('GrandPiano C3 f'))).toBe(0);
		expect(tuneForRoot(rootFromName('tone A3'))).toBe(-9);
		expect(tuneForRoot(rootFromName('Sub D0'))).toBe(34);
		expect(tuneForRoot(undefined)).toBe(0);
	});
	it('starts samples at their beginning, also in songs saved before Start', () => {
		for (const slot of defaultPatch().sampler.slots) expect(slot.start).toBe(0);
		const p = migrate({ sampler: { slots: [{ src: 'user:0', name: 'x' }, { start: 0.4 }] } });
		expect(p.sampler.slots.map((s) => s.start)).toEqual([0, 0.4, 0]);
	});
	it('folds an old saved root note into Tune', () => {
		const p = migrate({ sampler: { slots: [{ src: 'user:0', name: 'x', root: 69, tune: 2 }] } });
		expect(p.sampler.slots[0].tune).toBe(-7);
		expect('root' in p.sampler.slots[0]).toBe(false);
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
			{ on: 0, off: 500, key: 60, vel: 100, part: 0 },
			{ on: 1000, off: 2000, key: 62, vel: 100, part: 0 }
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
	it('collects every part, each note marked with its part', () => {
		const notes = partNotes([on(0, 60), off(960, 60), on(480, 40, 1), off(960, 40, 1), on(0, 84, 2), off(100, 84, 2)], 960, 2);
		expect(notes.map((n) => `${n.part}:${n.key}@${n.on}`)).toEqual(['0:60@0', '1:40@250']);
	});
});

describe('multi-sample instruments', async () => {
	const { INSTRUMENTS, instrumentFor, rootsOf, zoneFor, blendGains } = await import(
		'../src/audio/instruments'
	);
	const catalogue = JSON.parse(readFileSync('samples/instruments/instruments.json', 'utf8'));
	const roots = [24, 30, 36, 42, 48];

	it('plays the nearest recorded note', () => {
		expect(zoneFor(roots, 24)).toBe(0);
		expect(zoneFor(roots, 25)).toBe(0);
		expect(zoneFor(roots, 26)).toBe(0);
		expect(zoneFor(roots, 28)).toBe(1); // 2 below F#
		expect(zoneFor(roots, 43)).toBe(3); // G above F#: F# shifted up a half step
		expect(zoneFor(roots, 48)).toBe(4);
	});
	it('takes the lower note halfway between two, and stretches the ends', () => {
		expect(zoneFor(roots, 27)).toBe(0); // D#: 3 above C, 3 below F#
		expect(zoneFor(roots, 33)).toBe(1); // A: 3 above F#, 3 below C
		expect(zoneFor(roots, 0)).toBe(0);
		expect(zoneFor(roots, 127)).toBe(4);
	});
	it('blends two recordings with a straight crossfade, and one at full level', () => {
		expect(blendGains(1, 0.3)).toEqual([1]);
		expect(blendGains(2, 0)).toEqual([1, 0]);
		expect(blendGains(2, 1)).toEqual([0, 1]);
		expect(blendGains(2, 0.25)).toEqual([0.75, 0.25]);
		expect(blendGains(2, 7)).toEqual([0, 1]);
	});
	it('ships nine instruments, every recording a ladder of half octaves from C1', () => {
		expect(INSTRUMENTS.map((i) => i.name)).toEqual([
			'Bass',
			'E Piano',
			'Jazz Guitar',
			'Nylon Bridge',
			'Nylon Neck',
			'Nylon Multi',
			'Piano Soft',
			'Piano Hard',
			'Piano Multi'
		]);
		for (const [id, rec] of Object.entries(catalogue.recordings) as [string, any][]) {
			rec.zones.forEach((z: any, i: number) => {
				expect(z.root, id).toBe(24 + 6 * i);
				expect(z.length, id).toBeGreaterThan(0.5);
				expect(z.length, id).toBeLessThanOrEqual(8);
				expect(Math.abs(z.cents), id).toBeLessThan(25);
			});
			for (let i = 1; i < rec.zones.length; i++)
				expect(rec.zones[i].start, id).toBeGreaterThan(rec.zones[i - 1].start + rec.zones[i - 1].length);
		}
		expect(catalogue.recordings['nylon-bridge'].zones).toHaveLength(15); // the stray first 32 s are gone
		expect(catalogue.recordings.bass.zones).toHaveLength(7);
	});
	it('blends pairs whose recordings have the same notes and lengths', () => {
		const pairs = INSTRUMENTS.filter((i) => i.layers.length === 2);
		expect(pairs.map((i) => [i.id, i.blend])).toEqual([
			['nylon-multi', ['Bridge', 'Neck']],
			['piano-multi', ['Soft', 'Hard']]
		]);
		for (const p of pairs) {
			const [a, b] = p.layers.map((l) => catalogue.recordings[l].zones);
			expect(b.map((z: any) => z.length)).toEqual(a.map((z: any) => z.length));
		}
	});
	it('finds instruments by slot source', () => {
		expect(instrumentFor('inst:piano-multi')?.name).toBe('Piano Multi');
		expect(instrumentFor('builtin:piano')).toBeUndefined();
		expect(instrumentFor('inst:nope')).toBeUndefined();
		expect(rootsOf(instrumentFor('inst:bass')!)).toEqual([24, 30, 36, 42, 48, 54, 60]);
	});
	it('gives older songs a Blend of 50%', () => {
		const old = JSON.parse(JSON.stringify(defaultPatch()));
		delete old.sampler.slots[1].blend;
		expect(migrate(old).sampler.slots[1].blend).toBe(0.5);
	});
});
