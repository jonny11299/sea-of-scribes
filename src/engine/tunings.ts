import { parseNoteName } from './pitch';
import { DRUMS_TUNING } from './drums';

/** Drums: a drum part (see drums.ts); its "strings" all start at MIDI 0, so a fret is a MIDI note. */
export type InstrumentKind = 'guitar' | 'bass' | 'drums';

export interface TuningDef {
	id: string;
	name: string;
	group: 'Guitar' | '6-string bass' | 'Drums' | 'Custom';
	kind: InstrumentKind;
	/** Six note names, low string to high string (sounding pitch). */
	strings: string[];
}

export const PRESETS: TuningDef[] = [
	{ id: 'standard', name: 'Standard', group: 'Guitar', kind: 'guitar', strings: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
	{ id: 'drop-d', name: 'Drop D', group: 'Guitar', kind: 'guitar', strings: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
	{ id: 'dadgad', name: 'DADGAD', group: 'Guitar', kind: 'guitar', strings: ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'] },
	{ id: 'open-d', name: 'Open D', group: 'Guitar', kind: 'guitar', strings: ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'] },
	{ id: 'bass-fourths', name: 'All fourths', group: '6-string bass', kind: 'bass', strings: ['B0', 'E1', 'A1', 'D2', 'G2', 'C3'] },
	{ id: 'bass-drop-a', name: 'Drop A', group: '6-string bass', kind: 'bass', strings: ['A0', 'E1', 'A1', 'D2', 'G2', 'C3'] },
	{ id: 'bass-maj3', name: 'Major third on top', group: '6-string bass', kind: 'bass', strings: ['B0', 'E1', 'A1', 'D2', 'G2', 'B2'] },
	{ id: 'bass-guitar-style', name: 'Guitar-style, down a fourth', group: '6-string bass', kind: 'bass', strings: ['B0', 'E1', 'A1', 'D2', 'F#2', 'B2'] }
];

export const DEFAULT_TUNING = PRESETS[0];

/** A preset tuning, or the drums' one (which isn't offered in the Tuning panel). */
export function findPreset(id: string): TuningDef | undefined {
	return PRESETS.find((p) => p.id === id) ?? (id === DRUMS_TUNING.id ? DRUMS_TUNING : undefined);
}

/**
 * Open-string MIDI pitches indexed by our string number: str 1 = highest string, str 6 = lowest,
 * matching guitar convention and the Mustang's channel order (high E = channel 1).
 * Returned array index 0 is unused so that open[str] works.
 */
export function openStrings(t: TuningDef): number[] {
	const lowToHigh = t.strings.map(parseNoteName);
	const out = [NaN];
	for (let s = 1; s <= lowToHigh.length; s++) out.push(lowToHigh[lowToHigh.length - s]);
	return out;
}

export function stringCount(t: TuningDef): number {
	return t.strings.length;
}

/** Validates a custom tuning: exactly six parseable note names. */
export function validateStrings(strings: string[]): string | null {
	if (strings.length !== 6) return 'A tuning needs six strings';
	for (const s of strings) {
		try {
			parseNoteName(s);
		} catch {
			return `Not a note name: ${s}`;
		}
	}
	return null;
}
