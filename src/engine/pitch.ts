/**
 * Pitch, key signatures and spelling. MIDI numbers with C4 = 60 (sounding pitch).
 * A key signature is an integer: positive = sharps, negative = flats (2 = D major, -3 = Eb major).
 */

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type Letter = (typeof LETTERS)[number];
const NATURAL_PC: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_ORDER: Letter[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: Letter[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

export interface Spelling {
	letter: Letter;
	alter: number; // -2..2
	octave: number;
}

const mod = (a: number, m: number) => ((a % m) + m) % m;

/** "F#3" → 54, "Bb0" → 22, "C4" → 60. */
export function parseNoteName(s: string): number {
	const m = /^\s*([A-Ga-g])(#{1,2}|b{1,2})?(-?\d+)\s*$/.exec(s);
	if (!m) throw new Error(`Not a note name: "${s}"`);
	const letter = m[1].toUpperCase() as Letter;
	const acc = m[2] ?? '';
	const alter = acc.startsWith('#') ? acc.length : -acc.length;
	const octave = parseInt(m[3], 10);
	return (octave + 1) * 12 + NATURAL_PC[letter] + alter;
}

/** Parses a spell override like "Gb" or "F#" (no octave). */
export function parseSpell(s: string): { letter: Letter; alter: number } {
	const m = /^\s*([A-Ga-g])(#{1,2}|b{1,2})?\s*$/.exec(s);
	if (!m) throw new Error(`Not a spelling: "${s}"`);
	const acc = m[2] ?? '';
	return {
		letter: m[1].toUpperCase() as Letter,
		alter: acc.startsWith('#') ? acc.length : -acc.length
	};
}

export function accidentalText(alter: number): string {
	return alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter);
}

export function spellingToString(sp: Spelling, withOctave = true): string {
	return `${sp.letter}${accidentalText(sp.alter)}${withOctave ? sp.octave : ''}`;
}

/** Alteration the key signature applies to each letter. */
export function keyAlters(key: number): Record<Letter, number> {
	const r: Record<Letter, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
	if (key > 0) SHARP_ORDER.slice(0, key).forEach((l) => (r[l] = 1));
	if (key < 0) FLAT_ORDER.slice(0, -key).forEach((l) => (r[l] = -1));
	return r;
}

/** Pitch classes of the major scale for a key. */
export function scalePitchClasses(key: number): number[] {
	const alters = keyAlters(key);
	return LETTERS.map((l) => mod(NATURAL_PC[l] + alters[l], 12));
}

/** Spells a MIDI pitch. Scale tones use the key's letters; others use sharps in sharp keys and C, flats in flat keys. */
export function spell(midi: number, key = 0, override?: string): Spelling {
	const pc = mod(midi, 12);
	const pick = (letter: Letter, alter: number): Spelling => {
		// Octave follows the letter: B#3 sounds as C4, Cb4 sounds as B3.
		const naturalMidiNear = midi - alter;
		const octave = Math.floor((naturalMidiNear - NATURAL_PC[letter]) / 12) - 1;
		return { letter, alter, octave };
	};
	if (override) {
		const o = parseSpell(override);
		if (mod(NATURAL_PC[o.letter] + o.alter, 12) === pc) return pick(o.letter, o.alter);
	}
	const alters = keyAlters(key);
	for (const l of LETTERS) {
		if (mod(NATURAL_PC[l] + alters[l], 12) === pc) return pick(l, alters[l]);
	}
	const preferFlats = key < 0;
	for (const l of LETTERS) {
		const alter = preferFlats ? -1 : 1;
		if (mod(NATURAL_PC[l] + alter, 12) === pc) return pick(l, alter);
	}
	for (const l of LETTERS) if (NATURAL_PC[l] === pc) return pick(l, 0);
	throw new Error('unreachable');
}

export function midiToName(midi: number, key = 0): string {
	return spellingToString(spell(midi, key));
}

/**
 * Spelling override after moving a note from `from` to `to` (a half step): a note in the key takes
 * its key spelling; otherwise the same letter, flattened going down or sharpened going up
 * (B → Bb, not A#; C → C#, not Db). Returns undefined when the key spelling is already right.
 */
export function halfStepSpelling(from: number, to: number, key: number, override?: string): string | undefined {
	if (Math.abs(to - from) !== 1) return undefined;
	if (scalePitchClasses(key).includes(mod(to, 12))) return undefined;
	const cur = spell(from, key, override);
	const alter = cur.alter + (to - from);
	if (Math.abs(alter) > 1) return undefined;
	const wanted = { letter: cur.letter, alter };
	const plain = spell(to, key);
	if (plain.letter === wanted.letter && plain.alter === wanted.alter) return undefined;
	return `${wanted.letter}${accidentalText(alter)}`;
}

/** Next scale tone above (dir 1) or below (dir -1). From a non-scale tone, the nearest scale tone that way. */
export function scaleStep(midi: number, dir: 1 | -1, key = 0): number {
	const pcs = new Set(scalePitchClasses(key));
	let m = midi;
	for (let i = 0; i < 12; i++) {
		m += dir;
		if (pcs.has(mod(m, 12))) return m;
	}
	return midi + dir;
}

/**
 * Pitch for a typed letter: the letter as the key signature alters it, in the octave nearest
 * the previous note. A tritone (6 semitones either way) rounds up.
 */
export function letterToMidi(letter: Letter, key: number, prevMidi: number): number {
	const pc = mod(NATURAL_PC[letter] + keyAlters(key)[letter], 12);
	const below = prevMidi - mod(prevMidi - pc, 12); // nearest at or below
	const up = below + 12;
	const dDown = prevMidi - below;
	const dUp = up - prevMidi;
	if (dDown === 0) return below;
	return dUp <= dDown ? up : below;
}

/** Parses a key signature box entry: "2#", "3b", "0", "#", or a major key name "D", "Bb", "F#". */
export function parseKey(s: string): number {
	const t = s.trim();
	let m = /^([0-7])\s*([#b])?$/.exec(t);
	if (m) {
		const n = parseInt(m[1], 10);
		if (n === 0) return 0;
		if (!m[2]) throw new Error('Say # or b, e.g. 2# or 3b');
		return m[2] === '#' ? n : -n;
	}
	m = /^([#b])$/.exec(t);
	if (m) return m[1] === '#' ? 1 : -1;
	m = /^([A-Ga-g])([#b]?)$/.exec(t);
	if (m) {
		const letter = m[1].toUpperCase() as Letter;
		const alter = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
		const pc = mod(NATURAL_PC[letter] + alter, 12);
		for (let k = -7; k <= 7; k++) {
			const tonicPc = mod(k * 7, 12);
			const tonicLetter = LETTERS[mod(k * 4, 7)];
			if (tonicPc === pc && tonicLetter === letter) return k;
		}
	}
	throw new Error(`Not a key: "${s}". Try 2#, 3b, 0 or D`);
}

export function keyToString(key: number): string {
	if (key === 0) return '0';
	return key > 0 ? `${key}#` : `${-key}b`;
}

export function keyName(key: number): string {
	const tonicLetter = LETTERS[mod(key * 4, 7)];
	const alter = keyAlters(key)[tonicLetter];
	return `${tonicLetter}${accidentalText(alter)}`;
}
