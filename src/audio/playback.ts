/**
 * Plays the score's notes through the Synth Engine, in step with alphaTab's player. alphaTab still runs the
 * transport, the cursor and the click (its tracks are silenced for parts played here); it reports its position,
 * and notes are scheduled on the audio clock a little ahead of it. Each part has its own engine.
 */
import type { Engine } from './engine';
import { audio } from './context';
import { eventsBetween, type SongNote } from './song';

const LOOKAHEAD_S = 0.12;
const TICK_MS = 20;
/** Further than this from where we think the song is: treat it as a jump (seek) and start again from there. */
const RESYNC_MS = 60;
/** Notes due longer ago than this when found (a late tick) are skipped rather than played late. */
const LATE_S = 0.05;
/**
 * alphaTab's start time comes from tick maths and can land a hair after the note it starts on (500.00000000000006
 * for a note at 500), so scheduling starts this far before it. Notes at the start point play even if found late.
 */
const START_SLACK_MS = 1;

export class Playback {
	private notes: SongNote[] = [];
	private timer: ReturnType<typeof setInterval> | null = null;
	/** Song ms at context time `anchorCtx`. */
	private anchorSong = 0;
	private anchorCtx = 0;
	private speed = 1;
	/** Song ms scheduled up to. */
	private done = 0;
	/** Notes up to here (the start or the last jump) play even when found late: they are the ones asked for. */
	private startUntil = -Infinity;
	/** Off when no part plays through the Synth Engine. */
	enabled = true;

	/**
	 * `engineFor` gives the engine playing a part, or null when that part plays through General MIDI; `engines`
	 * every part's engine, to silence them all.
	 */
	constructor(
		private engineFor: (part: number) => Engine | null,
		private engines: () => Engine[]
	) {}

	private now(): number {
		return audio().currentTime;
	}

	private releaseAll() {
		for (const e of this.engines()) e.releaseAll();
	}

	get playing(): boolean {
		return this.timer !== null;
	}

	setSong(notes: SongNote[]) {
		this.notes = notes;
	}

	/**
	 * alphaTab says it's playing from `songMs`. Its audio starts a little later (buffering), so scheduling waits
	 * for the first position report that moves past `songMs`.
	 */
	start(songMs: number, speed = 1) {
		this.stop();
		if (!this.enabled) return;
		audio();
		this.speed = speed || 1;
		this.waitingFrom = songMs;
		this.timer = setInterval(() => this.tick(), TICK_MS);
	}

	/** Set from start() until alphaTab's position starts moving. */
	private waitingFrom: number | null = null;

	/** alphaTab reported its position. */
	position(songMs: number, isSeek: boolean) {
		if (!this.timer) return;
		const now = this.now();
		if (this.waitingFrom !== null) {
			if (isSeek) this.waitingFrom = songMs;
			else if (songMs > this.waitingFrom) {
				this.anchorSong = songMs;
				this.anchorCtx = now;
				this.from(this.waitingFrom); // notes from the start point on, the first ones at once
				this.waitingFrom = null;
				this.tick();
			}
			return;
		}
		const expected = this.songAt(now);
		const off = songMs - expected;
		if (isSeek || Math.abs(off) > RESYNC_MS) {
			this.releaseAll();
			this.anchor(songMs, now);
		} else {
			// Drift slowly toward alphaTab's clock without jitter.
			this.anchorSong += off * 0.05;
		}
	}

	stop() {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
		this.waitingFrom = null;
		this.releaseAll();
	}

	private anchor(songMs: number, ctxTime: number) {
		this.anchorSong = songMs;
		this.anchorCtx = ctxTime;
		this.from(songMs);
	}

	/** Schedule from `songMs` on, including notes that start there. */
	private from(songMs: number) {
		this.done = songMs - START_SLACK_MS;
		this.startUntil = songMs + START_SLACK_MS;
	}

	private songAt(ctxTime: number): number {
		return this.anchorSong + (ctxTime - this.anchorCtx) * 1000 * this.speed;
	}

	private ctxAt(songMs: number): number {
		return this.anchorCtx + (songMs - this.anchorSong) / 1000 / this.speed;
	}

	private tick() {
		if (this.waitingFrom !== null) return;
		const now = this.now();
		const horizon = this.songAt(now + LOOKAHEAD_S);
		if (horizon <= this.done) return;
		for (const e of eventsBetween(this.notes, this.done, horizon)) {
			const t = this.ctxAt(e.at);
			const engine = this.engineFor(e.note.part);
			if (!engine) continue;
			if (e.kind === 'on') {
				if (t < now - LATE_S && e.at > this.startUntil) continue;
				engine.noteOn(e.note.key, e.note.vel, t);
			} else engine.noteOff(e.note.key, t);
		}
		this.done = horizon;
	}
}
