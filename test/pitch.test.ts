import { describe, it, expect } from 'vitest';
import { parseNoteName, spell, spellingToString, scaleStep, letterToMidi, parseKey, keyName, midiToName } from '../src/engine/pitch';
import { openStrings, PRESETS, findPreset } from '../src/engine/tunings';
import { fingerChord, pitchOf, transposePitches, retargetPitches, outOfRange } from '../src/engine/fingering';
import { note, chord } from '../src/engine/model';
import { frac } from '../src/engine/fraction';

describe('pitch names', () => {
	it('parses sounding pitch with C4 = 60', () => {
		expect(parseNoteName('C4')).toBe(60);
		expect(parseNoteName('E2')).toBe(40);
		expect(parseNoteName('F#3')).toBe(54);
		expect(parseNoteName('B0')).toBe(23);
	});

	it('spells by key signature: sharps in sharp keys, flats in flat keys', () => {
		expect(midiToName(66, 2)).toBe('F#4');
		expect(midiToName(66, -2)).toBe('Gb4');
		expect(midiToName(70, -1)).toBe('Bb4');
		expect(midiToName(61, 0)).toBe('C#4');
		expect(midiToName(71, -6)).toBe('Cb5');
	});

	it('a spell attribute overrides the key', () => {
		expect(spellingToString(spell(66, 2, 'Gb'))).toBe('Gb4');
		// An override that doesn't match the pitch is ignored.
		expect(spellingToString(spell(66, 2, 'G'))).toBe('F#4');
	});

	it('scale steps follow the key signature', () => {
		expect(scaleStep(62, 1, 2)).toBe(64); // D → E in D major
		expect(scaleStep(64, 1, 2)).toBe(66); // E → F#
		expect(scaleStep(66, 1, 0)).toBe(67); // F# (not in C) → G
		expect(scaleStep(60, -1, 0)).toBe(59);
	});

	it('letters land in the octave nearest the previous note; a tritone rounds up', () => {
		expect(letterToMidi('D', 0, 60)).toBe(62);
		expect(letterToMidi('B', 0, 60)).toBe(59);
		expect(letterToMidi('F', 0, 59)).toBe(65); // B → F is a tritone either way: up
		expect(letterToMidi('F', 2, 60)).toBe(66); // F in D major is F#: C → F# tritone rounds up
		expect(letterToMidi('C', 0, 60)).toBe(60);
	});

	it('parses key entries', () => {
		expect(parseKey('2#')).toBe(2);
		expect(parseKey('3b')).toBe(-3);
		expect(parseKey('0')).toBe(0);
		expect(parseKey('Bb')).toBe(-2);
		expect(parseKey('F#')).toBe(6);
		expect(keyName(-3)).toBe('Eb');
		expect(() => parseKey('9#')).toThrow();
	});
});

describe('tunings', () => {
	it('every preset has six strings, str 1 = highest', () => {
		for (const p of PRESETS) expect(p.strings).toHaveLength(6);
		const open = openStrings(findPreset('drop-d')!);
		expect(open[1]).toBe(64);
		expect(open[6]).toBe(38);
	});
});

describe('fingering and transpose', () => {
	const std = findPreset('standard')!;
	const dropD = findPreset('drop-d')!;

	it('fingers chords on distinct strings', () => {
		const f = fingerChord([40, 47, 52], std)!;
		expect(new Set(f.map((p) => p.str)).size).toBe(3);
		expect(f.map((p) => pitchOf(std, p))).toEqual([40, 47, 52]);
	});

	it('transposing slides shapes along their strings when it can', () => {
		const ev = [note(frac(1, 8), 6, 3), chord(frac(1, 8), [{ str: 5, fret: 5 }, { str: 4, fret: 5 }])];
		transposePitches(ev, 2, std);
		expect(ev[0].kind === 'note' && ev[0].pitches[0]).toEqual({ str: 6, fret: 5 });
		expect(ev[1].kind === 'note' && ev[1].pitches).toEqual([
			{ str: 5, fret: 7 },
			{ str: 4, fret: 7 }
		]);
	});

	it("a pitch the tuning can't reach is written anyway, its fret out of range", () => {
		// D2 in standard: two half steps below the low E string.
		expect(fingerChord([38], std)).toEqual([{ str: 6, fret: -2 }]);
		// Past the 24th fret of the high E string.
		expect(fingerChord([64 + 27], std)).toEqual([{ str: 1, fret: 27 }]);
		expect([outOfRange(-1), outOfRange(0), outOfRange(24), outOfRange(25)]).toEqual([true, false, false, true]);
		// A playable fingering always wins over an unplayable one, even on the string asked for (A2 on the D string
		// would be fret −5).
		const a2 = fingerChord([45], std, [4])![0];
		expect(outOfRange(a2.fret)).toBe(false);
		expect(pitchOf(std, a2)).toBe(45);
		// Only more notes than strings is refused.
		expect(fingerChord([40, 45, 50, 55, 59, 64, 69], std)).toBeNull();
	});

	it('transposing below the lowest string goes negative instead of refusing', () => {
		const ev = [note(frac(1, 4), 6, 1)]; // F2
		transposePitches(ev, -3, std); // D2
		expect(ev[0].kind === 'note' && ev[0].pitches[0]).toEqual({ str: 6, fret: -2 });
	});

	it('a chord stretching past 5 frets is allowed, not refused', () => {
		// E2 open, then a fret-9 C#3 on the A string and a fret-2 E3 on D: only spread voicings exist for some.
		const f = fingerChord([40, 54, 71], std)!;
		expect(f.map((p) => pitchOf(std, p))).toEqual([40, 54, 71]);
	});

	it('keep pitches: re-fingers for a new tuning', () => {
		const ev = [note(frac(1, 4), 6, 2)]; // F#2 in standard
		retargetPitches(ev, std, dropD);
		const n = ev[0];
		expect(n.kind === 'note' && pitchOf(dropD, n.pitches[0])).toBe(42);
		expect(n.kind === 'note' && n.pitches[0]).toEqual({ str: 6, fret: 4 });
	});

	it('transpose by pitch re-fingers notes that would go below the open string', () => {
		const ev = [note(frac(1, 4), 5, 0)]; // A2
		transposePitches(ev, -2, std); // G2: 6th string, fret 3
		expect(ev[0].kind === 'note' && ev[0].pitches[0]).toEqual({ str: 6, fret: 3 });
	});
});
