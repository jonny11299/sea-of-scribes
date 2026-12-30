/**
 * Drums (IDEAS 7). A drum part is a part whose tuning is DRUMS: six "strings" whose open note is MIDI 0, so a
 * note's fret is its MIDI number, and up to six hits can sound at once. Everything that works on pitches (typing a
 * letter, moving a note, chords, saving) works unchanged; the tab means nothing and isn't shown.
 *
 * The Drum Sampler has 64 pads, MIDI 36 (C2 in this app, where middle C is C4; C1 in Ableton) to 99, in four banks
 * of 16. Notes on General MIDI drum numbers are written where drummers expect them on a percussion staff; others
 * get a place by pitch.
 */
import type { TuningDef } from './tunings';

export const DRUM_LOW = 36;
export const DRUM_PADS = 64;
export const PADS_PER_BANK = 16;
export const DRUM_BANKS = DRUM_PADS / PADS_PER_BANK;

export const DRUMS_TUNING: TuningDef = {
	id: 'drums',
	name: 'Drums',
	group: 'Drums',
	kind: 'drums',
	strings: ['C-1', 'C-1', 'C-1', 'C-1', 'C-1', 'C-1']
};

export const isDrumTuning = (t: TuningDef) => t.kind === 'drums';

/** The pad (0–63) a MIDI note plays, or null outside the pads. */
export function padFor(midi: number): number | null {
	const p = midi - DRUM_LOW;
	return p >= 0 && p < DRUM_PADS ? p : null;
}

/** General MIDI percussion names (channel 10), 35–81. */
export const GM_DRUMS: Record<number, string> = {
	35: 'Acoustic Bass Drum',
	36: 'Kick',
	37: 'Side Stick',
	38: 'Snare',
	39: 'Hand Clap',
	40: 'Electric Snare',
	41: 'Low Floor Tom',
	42: 'Closed Hi-Hat',
	43: 'High Floor Tom',
	44: 'Pedal Hi-Hat',
	45: 'Low Tom',
	46: 'Open Hi-Hat',
	47: 'Low-Mid Tom',
	48: 'Hi-Mid Tom',
	49: 'Crash',
	50: 'High Tom',
	51: 'Ride',
	52: 'China',
	53: 'Ride Bell',
	54: 'Tambourine',
	55: 'Splash',
	56: 'Cowbell',
	57: 'Crash 2',
	58: 'Vibraslap',
	59: 'Ride 2',
	60: 'High Bongo',
	61: 'Low Bongo',
	62: 'Mute High Conga',
	63: 'Open High Conga',
	64: 'Low Conga',
	65: 'High Timbale',
	66: 'Low Timbale',
	67: 'High Agogo',
	68: 'Low Agogo',
	69: 'Cabasa',
	70: 'Maracas',
	71: 'Short Whistle',
	72: 'Long Whistle',
	73: 'Short Guiro',
	74: 'Long Guiro',
	75: 'Claves',
	76: 'High Wood Block',
	77: 'Low Wood Block',
	78: 'Mute Cuica',
	79: 'Open Cuica',
	80: 'Mute Triangle',
	81: 'Open Triangle'
};

export type DrumHead = 'normal' | 'x' | 'circle-x' | 'crash' | 'diamond' | 'triangle';

/**
 * Where a drum note is written on the five-line percussion staff, in Guitar Pro's steps (lines and spaces) counting
 * down from the top line (0 as alphaTab draws it); negative is above the staff. After the common drum-kit layout:
 * kick in the bottom space, snare on the middle line's space above, toms stepping down, cymbals above the staff.
 */
const PLACES: Record<number, { line: number; head: DrumHead }> = {
	35: { line: 8, head: 'normal' },
	36: { line: 7, head: 'normal' },
	37: { line: 3, head: 'x' },
	38: { line: 3, head: 'normal' },
	39: { line: 3, head: 'x' },
	40: { line: 3, head: 'normal' },
	41: { line: 6, head: 'normal' },
	42: { line: -1, head: 'x' },
	43: { line: 6, head: 'normal' },
	44: { line: 9, head: 'x' },
	45: { line: 5, head: 'normal' },
	46: { line: -1, head: 'circle-x' },
	47: { line: 4, head: 'normal' },
	48: { line: 2, head: 'normal' },
	49: { line: -2, head: 'crash' },
	50: { line: 1, head: 'normal' },
	51: { line: 0, head: 'x' },
	52: { line: -3, head: 'x' },
	53: { line: 0, head: 'diamond' },
	54: { line: 1, head: 'x' },
	55: { line: -2, head: 'x' },
	56: { line: 0, head: 'triangle' },
	57: { line: -1, head: 'crash' },
	59: { line: 0, head: 'x' }
};

/** A drum note's place on the staff: its General MIDI place, or one by pitch (higher notes higher up). */
export function drumPlace(midi: number): { line: number; head: DrumHead } {
	const known = PLACES[midi];
	if (known) return known;
	const line = Math.round(10 - (midi - DRUM_LOW) / 4);
	return { line: Math.max(-6, Math.min(12, line)), head: 'normal' };
}

/** What a drum note is called: its General MIDI name, or "Pad N". */
export function drumName(midi: number): string {
	const pad = padFor(midi);
	return GM_DRUMS[midi] ?? (pad === null ? `Note ${midi}` : `Pad ${pad + 1}`);
}

/** The drum each place on the staff stands for when you click there: the usual one, nearest place wins. */
const BY_PLACE = [36, 38, 42, 49, 51, 43, 45, 47, 48, 50, 44, 35, 52];

/**
 * The drum at a height on the percussion staff (0 = top line, 1 = bottom line, as hit.ts measures it). The staff
 * has nine steps from the top line to the bottom line. As alphaTab draws them, a place counts steps down from the
 * top line, which is 0 (checked against the drawn heads in the drums e2e test).
 */
export function drumAt(staffY: number): number {
	const line = Math.round(staffY * 8);
	let best = BY_PLACE[0];
	for (const midi of BY_PLACE) if (Math.abs(PLACES[midi].line - line) < Math.abs(PLACES[best].line - line)) best = midi;
	return best;
}
