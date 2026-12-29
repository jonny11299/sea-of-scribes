/**
 * The score's notes as timed note-on/off pairs, for the Synth Engine to play. Built from the MIDI alphaTab
 * generates from the score, so ties, tuplets, tempo changes and let-ring come out the same as alphaTab's
 * playback and cursor: each note sounds for its written length (tied notes as one) and is then released.
 */

export type SongEvent =
	| { kind: 'on' | 'off'; tick: number; track: number; channel: number; key: number; vel: number }
	| { kind: 'tempo'; tick: number; usq: number };

export interface SongNote {
	/** ms from the start of the song. */
	on: number;
	off: number;
	key: number;
	vel: number;
	/** The part (track) it belongs to: its instrument plays it. */
	part: number;
}

/** Pairs note-ons with note-offs on `track` and converts ticks to ms through the tempo changes. */
export function songNotes(events: SongEvent[], division: number, track = 0): SongNote[] {
	const sorted = events.slice().sort((a, b) => a.tick - b.tick);
	// Tempo map: tick → ms.
	const tempos: { tick: number; ms: number; usq: number }[] = [{ tick: 0, ms: 0, usq: 500000 }];
	for (const e of sorted) {
		if (e.kind !== 'tempo') continue;
		const last = tempos[tempos.length - 1];
		const ms = last.ms + ((e.tick - last.tick) * last.usq) / division / 1000;
		if (e.tick === last.tick) {
			last.usq = e.usq;
		} else tempos.push({ tick: e.tick, ms, usq: e.usq });
	}
	const toMs = (tick: number): number => {
		let i = tempos.length - 1;
		while (i > 0 && tempos[i].tick > tick) i--;
		const t = tempos[i];
		return t.ms + ((tick - t.tick) * t.usq) / division / 1000;
	};

	const open = new Map<string, { on: number; key: number; vel: number }[]>();
	const notes: SongNote[] = [];
	for (const e of sorted) {
		if (e.kind === 'tempo' || e.track !== track) continue;
		const id = `${e.channel}:${e.key}`;
		if (e.kind === 'on' && e.vel > 0) {
			const list = open.get(id) ?? [];
			list.push({ on: toMs(e.tick), key: e.key, vel: e.vel });
			open.set(id, list);
		} else {
			const n = open.get(id)?.shift();
			if (n)
				notes.push({ on: n.on, off: Math.max(n.on + 1, toMs(e.tick)), key: n.key, vel: n.vel, part: track });
		}
	}
	return notes.sort((a, b) => a.on - b.on || a.key - b.key);
}

/** Every part's notes (tracks 0 … parts − 1), in time order. */
export function partNotes(events: SongEvent[], division: number, parts: number): SongNote[] {
	const all: SongNote[] = [];
	for (let p = 0; p < parts; p++) all.push(...songNotes(events, division, p));
	return all.sort((a, b) => a.on - b.on || a.part - b.part || a.key - b.key);
}

export type Timed = { at: number; kind: 'on' | 'off'; note: SongNote };

/**
 * Note-ons and note-offs between `from` (inclusive) and `to` (exclusive) ms, in time order, offs before ons at
 * the same time (so a repeated note restarts and back-to-back notes aren't legato).
 */
export function eventsBetween(notes: SongNote[], from: number, to: number): Timed[] {
	const out: Timed[] = [];
	for (const n of notes) {
		if (n.on >= from && n.on < to) out.push({ at: n.on, kind: 'on', note: n });
		if (n.off >= from && n.off < to) out.push({ at: n.off, kind: 'off', note: n });
	}
	return out.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === 'off' ? -1 : 1));
}
