/**
 * What a click on the score means: select a note, or place one at the end of a measure.
 * Works on alphaTab's bounds only (no DOM), so it is tested against real rendered positions.
 */
import type { InstrumentKind } from '../engine/tunings';
import { drumAt } from '../engine/drums';
import type * as alphaTab from '@coderline/alphatab';
import type { AdapterResult } from '../engine/adapter/alphatab';
import { LETTERS, letterToMidi, parseNoteName } from '../engine/pitch';

type Lookup = alphaTab.rendering.BoundsLookup;
type BarBounds = alphaTab.rendering.MasterBarBounds;

export type ClickTarget = ({ kind: 'select'; eventId: string; heads: number[] } | { kind: 'place'; measure: number }) & {
	/** The part (track index) whose staff was clicked. */
	track: number;
	/** Where the click is on the staff: 0 = top line, 1 = bottom line. */
	staffY: number;
	/** The staff it is on (top line and height), and where a note placed by the click would go across. */
	staff: { y: number; h: number };
	x: number;
};

/** How far above or below a system a click still counts. */
const SYSTEM_MARGIN = 40;
/** How far right of a note head a click still means that note. */
const NOTE_MARGIN = 4;

export function clickTarget(lookup: Lookup, result: AdapterResult, x: number, y: number): ClickTarget | null {
	// The system nearest the click.
	let bars: BarBounds[] | null = null;
	let best = SYSTEM_MARGIN;
	for (const sys of lookup.staffSystems) {
		if (!sys.bars.length) continue;
		const top = Math.min(...sys.bars.map((b) => b.visualBounds.y));
		const bottom = Math.max(...sys.bars.map((b) => b.visualBounds.y + b.visualBounds.h));
		const d = y < top ? top - y : y > bottom ? y - bottom : 0;
		if (d < best) {
			best = d;
			bars = sys.bars;
		}
	}
	if (!bars || x < bars[0].visualBounds.x) return null;

	// The bar under the click. The empty space right of the last bar belongs to that bar.
	const bar = bars.find((b) => x <= b.visualBounds.x + b.visualBounds.w) ?? bars[bars.length - 1];
	// With several parts drawn, the staff nearest the click (one per drawn track, in order).
	let k = 0;
	let near = Infinity;
	bar.bars.forEach((b, i) => {
		const v = b.visualBounds;
		const d = y < v.y ? v.y - y : y > v.y + v.h ? y - (v.y + v.h) : 0;
		if (d < near) {
			near = d;
			k = i;
		}
	});
	const track = result.rendered[k] ?? result.rendered[0] ?? 0;
	const ml = (result.layouts[track] ?? result.layout).measures[bar.index];
	if (!ml) return null;
	const sb = bar.bars[k]?.visualBounds;
	const staff = { y: sb?.y ?? 0, h: sb?.h ?? 0 };
	const staffY = staff.h ? (y - staff.y) / staff.h : 0;
	const drawn = bar.bars[k]?.beats ?? [];
	const last = drawn[drawn.length - 1];
	const isLastMeasure = bar.index === result.layout.measures.length - 1;
	// A note placed at the end goes just after the last one drawn; in an empty measure, where its rest is.
	const endX = !ml.beats.length || !last ? (drawn[0]?.visualBounds.x ?? bar.visualBounds.x + 24) : last.visualBounds.x + last.visualBounds.w + 2 * NOTE_MARGIN;

	if (!ml.beats.length) return { kind: 'place', measure: bar.index, track, staffY, staff, x: endX };
	const pastEnd = !!last && x > last.visualBounds.x + last.visualBounds.w + NOTE_MARGIN;
	if (pastEnd && (ml.fill === 'underfull' || isLastMeasure)) return { kind: 'place', measure: bar.index, track, staffY, staff, x: endX };

	// Otherwise the beat whose column holds the click (or the first one, for a click on the clef or meter).
	let hit = drawn[0];
	for (const b of drawn) if (x >= b.realBounds.x) hit = b;
	const ref = hit && result.beatToEvent.get(hit.beat.id);
	// The note heads drawn in that column, as heights on the staff like staffY.
	const heads = (hit?.notes ?? []).map((n) => (n.noteHeadBounds.y + n.noteHeadBounds.h / 2 - staff.y) / (staff.h || 1));
	return ref ? { kind: 'select', eventId: ref.eventId, heads, track, staffY, staff, x: hit.visualBounds.x } : null;
}

/** Whether a height on the staff is the line or space of one of these note heads (Notate: eight steps per staff). */
export function onHead(staffY: number, heads: number[]): boolean {
	const step = (y: number) => Math.round(y * 8);
	return heads.some((h) => step(h) === step(staffY));
}

/** The sounding pitch at a height on the staff, in the key. Both clefs are drawn an octave above the sound (8vb). */
export function pitchAt(staffY: number, kind: InstrumentKind, key: number): number {
	if (kind === 'drums') return drumAt(staffY);
	// Bottom line: written E4 in treble, G2 in bass. Eight diatonic steps span the five lines.
	const bottom = kind === 'bass' ? { letter: 4, octave: 1 } : { letter: 2, octave: 3 };
	const n = bottom.octave * 7 + bottom.letter + Math.round((1 - staffY) * 8);
	const letter = LETTERS[((n % 7) + 7) % 7];
	return letterToMidi(letter, key, parseNoteName(`${letter}${Math.floor(n / 7)}`));
}

/** The string at a height on the tab staff (1 = top line = highest string). */
export function stringAt(staffY: number, strings: number): number {
	return Math.max(1, Math.min(strings, Math.round(staffY * (strings - 1)) + 1));
}
