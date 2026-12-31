/**
 * The Record tab's arrangement: clips of recorded (or imported) takes laid out on a timeline, one lane per
 * instrument, and an audio lane. Kept apart from the score: a take keeps its exact timing in its own file
 * (takes/<id>.xml, see take.ts), a clip only says which part of which take plays where, and nothing reaches the
 * score until a clip is written to it (quantized) in a separate step. Saved as arrangement.xml.
 *
 * Positions are quarter notes from the song's start (timeline.ts turns them into seconds), so a clip keeps its
 * beats when the song's tempo changes. A clip plays its take from `from` to `to` (quarters of the take) starting at
 * `at`, every quarter `stretch` times as long.
 */
import { parseXml, writeXml, el } from './xml';
import type { Take, TakeNote } from './take';

export interface Clip {
	id: string;
	take: string;
	/** The lane: the instrument's id while the song is open (saved as its index). */
	lane: string;
	at: number;
	from: number;
	to: number;
	stretch: number;
	/**
	 * Native BPM: the tempo the take was really played at, when its own (the file's, or the song's when recorded) is
	 * wrong. The clip is stretched by native / the take's tempo, so each of those beats is one of the song's. Absent:
	 * the take's beats as they are.
	 */
	native?: number;
}

export interface LaneSettings {
	/** Plays (and writes to the score) this much later; negative is earlier. Undoes a steady latency. */
	offsetMs: number;
	mute: boolean;
}

export interface AudioLane {
	/** The file in the song's sounds/ folder (or, before saving, where the app keeps it). */
	src: string;
	name: string;
	/** Where it starts on the song's timeline, in seconds (audio keeps its time when the tempo changes). */
	offset: number;
	gainDb: number;
	mute: boolean;
}

export interface Arrangement {
	clips: Clip[];
	/** By instrument id. A lane missing here has no offset and isn't muted. */
	lanes: Record<string, LaneSettings>;
	audio: AudioLane | null;
}

export const emptyArrangement = (): Arrangement => ({ clips: [], lanes: {}, audio: null });
export const laneOf = (a: Arrangement, id: string): LaneSettings => a.lanes[id] ?? { offsetMs: 0, mute: false };

let counter = 0;
export const clipId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A take's length in quarters: to the end of its last note. */
export function takeLength(t: Take): number {
	return t.notes.reduce((m, n) => Math.max(m, noteEnd(t, n)), 0);
}
const noteEnd = (t: Take, n: TakeNote) => n.beat + ((n.off - n.on) * t.bpm) / 60;

export const clipLength = (c: Clip) => (c.to - c.from) * c.stretch;
export const clipEnd = (c: Clip) => c.at + clipLength(c);

/** A new clip holding a whole take. */
export function clipFor(take: Take, lane: string, at: number): Clip {
	return { id: clipId(), take: take.id, lane, at, from: 0, to: Math.max(takeLength(take), 0.25), stretch: 1 };
}

export interface PlacedNote {
	/** Song position and length, quarters. */
	q: number;
	len: number;
	pitch: number;
	vel: number;
	/** The take's note, for its string and fret. */
	note: TakeNote;
}

/** The notes a clip plays (those starting inside it), placed on the song's timeline. `pitch` reads a take note's MIDI pitch. */
export function clipNotes(c: Clip, take: Take, pitch: (n: TakeNote) => number): PlacedNote[] {
	const out: PlacedNote[] = [];
	for (const n of take.notes) {
		if (n.beat < c.from - 1e-9 || n.beat >= c.to - 1e-9) continue;
		const len = Math.min(noteEnd(take, n), c.to) - n.beat;
		out.push({ q: c.at + (n.beat - c.from) * c.stretch, len: Math.max(0.01, len * c.stretch), pitch: pitch(n), vel: n.vel, note: n });
	}
	return out;
}

// ---- edits: each returns new clips, leaving the old ones as they were (for undo) ----

/** Cuts a clip in two at song position `q`; null when `q` isn't inside it. */
export function splitClip(c: Clip, q: number): [Clip, Clip] | null {
	if (q <= c.at + 1e-6 || q >= clipEnd(c) - 1e-6) return null;
	const cut = c.from + (q - c.at) / c.stretch;
	return [{ ...c, to: cut }, { ...c, id: clipId(), at: q, from: cut }];
}

/** A copy right after it. */
export const duplicateClip = (c: Clip): Clip => ({ ...c, id: clipId(), at: clipEnd(c) });

/** A copy at `at` in `lane` (paste, Alt-drag). */
export const copyClip = (c: Clip, at: number, lane = c.lane): Clip => ({ ...c, id: clipId(), at: Math.max(0, at), lane });

/** Sets (or, with null, clears) the clip's Native BPM: its stretch becomes native / the take's tempo; the start stays. */
export function setNative(c: Clip, take: Take, native: number | null): Clip {
	const { native: _, ...rest } = c;
	if (!native || !(native > 0) || !(take.bpm > 0)) return { ...rest, stretch: 1 };
	return { ...rest, native, stretch: clampStretch(native / take.bpm) };
}

/** Moves the start edge to `q`, showing more or less of the take; the end stays. */
export function trimStart(c: Clip, q: number): Clip {
	const from = Math.max(0, Math.min(c.to - 0.01, c.from + (q - c.at) / c.stretch));
	return { ...c, from, at: c.at + (from - c.from) * c.stretch };
}

/** Moves the end edge to `q`; the start stays. */
export function trimEnd(c: Clip, q: number): Clip {
	return { ...c, to: Math.max(c.from + 0.01, c.from + (q - c.at) / c.stretch) };
}

/** Stretches (or squeezes) the clip so it ends at `q`; the start stays. */
export function stretchEnd(c: Clip, q: number): Clip {
	return { ...free(c), stretch: clampStretch((q - c.at) / (c.to - c.from)) };
}

/** Stretches the clip so it starts at `q`; the end stays. */
export function stretchStart(c: Clip, q: number): Clip {
	const end = clipEnd(c);
	const stretch = clampStretch((end - q) / (c.to - c.from));
	return { ...free(c), stretch, at: end - (c.to - c.from) * stretch };
}

/** Stretched by hand: no longer at its Native BPM. */
function free(c: Clip): Clip {
	const { native: _, ...rest } = c;
	return rest;
}

const clampStretch = (s: number) => Math.max(0.05, Math.min(20, s));

// ---- the file ----

const r6 = (x: number) => String(Math.round(x * 1e6) / 1e6);

/** arrangement.xml. Lanes and clips name instruments by their index in the score (`laneIds[i]` is instrument i's id). */
export function writeArrangement(a: Arrangement, laneIds: string[]): string {
	const index = (id: string) => laneIds.indexOf(id);
	const lanes = Object.entries(a.lanes)
		.filter(([id, l]) => index(id) >= 0 && (l.offsetMs || l.mute))
		.map(([id, l]) => el('lane', { index: index(id), offsetMs: l.offsetMs || undefined, mute: l.mute ? 'true' : undefined }));
	const clips = a.clips
		.filter((c) => index(c.lane) >= 0)
		.map((c) => el('clip', { id: c.id, take: c.take, lane: index(c.lane), at: r6(c.at), from: r6(c.from), to: r6(c.to), stretch: c.stretch === 1 ? undefined : r6(c.stretch), native: c.native ? r6(c.native) : undefined }));
	const audio = a.audio ? [el('audio', { src: a.audio.src, name: a.audio.name, offset: r6(a.audio.offset), gainDb: a.audio.gainDb || undefined, mute: a.audio.mute ? 'true' : undefined })] : [];
	return `${writeXml(el('arrangement', { version: '1' }, [...lanes, ...clips, ...audio]))}\n`;
}

export function readArrangement(text: string, laneIds: string[]): Arrangement {
	const root = parseXml(text);
	if (root.name !== 'arrangement') throw new Error(`Expected <arrangement>, found <${root.name}>`);
	const a = emptyArrangement();
	const lane = (i: string | undefined) => laneIds[Number(i)];
	for (const c of root.children) {
		const x = c.attrs;
		if (c.name === 'lane' && lane(x.index)) a.lanes[lane(x.index)] = { offsetMs: Number(x.offsetMs ?? 0), mute: x.mute === 'true' };
		else if (c.name === 'clip' && lane(x.lane) && x.take)
			a.clips.push({
				id: x.id ?? clipId(),
				take: x.take,
				lane: lane(x.lane),
				at: Number(x.at ?? 0),
				from: Number(x.from ?? 0),
				to: Number(x.to ?? 1),
				stretch: Number(x.stretch ?? 1),
				...(Number(x.native) > 0 ? { native: Number(x.native) } : {})
			});
		else if (c.name === 'audio' && x.src) a.audio = { src: x.src, name: x.name ?? x.src, offset: Number(x.offset ?? 0), gainDb: Number(x.gainDb ?? 0), mute: x.mute === 'true' };
	}
	return a;
}
