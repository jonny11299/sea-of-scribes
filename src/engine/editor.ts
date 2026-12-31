import { type Fraction, frac, isZero, eq, add, sub, gt, gte, lt, lte, sum, ZERO } from './fraction';
import { shorter, longer, toggleDot, isDotted, decomposeRests } from './durations';
import {
	type Score,
	type ScoreEvent,
	type NoteEvent,
	type Pitch,
	type Track,
	type Measure,
	type TimeSig,
	type TempoChange,
	measure as newMeasure,
	newId,
	trackTuning,
	cloneWithNewIds,
	MAX_PARTS
} from './model';
import { layoutTrack, spaceLeft, realLength, type TrackLayout } from './layout';
import { type ResolvedMeasure, parseMeterEntry, resolveMeasures, rotateGrouping } from './meter';
import { type Letter, letterToMidi, scaleStep, parseKey, halfStepSpelling } from './pitch';
import { applyTuplet, parseTupletEntry } from './tuplets';
import { locate, leaves, leavesOf, siblingRange, type Leaf, type Location } from './tree';
import { type Item, item, flatten, growInto, pack } from './reflow';
import { fingerChord, runFinger, pitchOf, refingerPitch, MAX_FRET, transposePitches, retargetPitches, outOfRange } from './fingering';
import { openStrings, DEFAULT_TUNING, type TuningDef } from './tunings';
import { DRUMS_TUNING, isDrumTuning, padFor } from './drums';
import { readScore, writeScore } from './scoreXml';
import type { RenderResult } from './quantize';
import { walk } from './model';

export type View = 'notate' | 'tab';

export interface Cursor {
	measure: number;
	/** The selected note or rest; null means the append position at the end of `measure`. */
	id: string | null;
}

export interface EditorSettings {
	groupSize: number;
	maxFret: number;
}

interface Snapshot {
	score: Score;
	cursor: Cursor;
	anchor: string | null;
	string: number;
	part: number;
}

/**
 * The editing engine behind the keyboard and mouse. No UI: every hotkey in the spec maps to a method.
 * Methods that change the score are undoable; on error the score is left unchanged and `message` set.
 */
/** Rests lasting `len` (written values of the container they go in). */
function restsFor(len: Fraction): ScoreEvent[] {
	try {
		return decomposeRests(len).map((d) => ({ kind: 'rest' as const, id: newId(), dur: d }));
	} catch {
		throw new Error('That would cut a tuplet in half');
	}
}

/**
 * Removes `amount` of time from a container starting at index `at`: covered events go, a partly
 * covered note or rest leaves rests for its remainder. Returns the time it couldn't find there.
 */
function writeOver(container: ScoreEvent[], at: number, amount: Fraction): Fraction {
	let left = amount;
	while (gt(left, ZERO) && at < container.length) {
		const x = container[at];
		const len = realLength(x);
		if (lte(len, left)) {
			container.splice(at, 1);
			left = sub(left, len);
			continue;
		}
		if (x.kind === 'tuplet') throw new Error('That would cut into the next tuplet');
		container.splice(at, 1, ...restsFor(sub(len, left)));
		return ZERO;
	}
	return left;
}

export class Editor {
	score: Score;
	cursor: Cursor = { measure: 0, id: null };
	anchor: string | null = null;
	/** Tab cursor string, 1 = highest. */
	string = 1;
	entryDur: Fraction = frac(1, 8);
	message: string | null = null;
	settings: EditorSettings = { groupSize: 8, maxFret: MAX_FRET };
	/** Increments on every change, for UI reactivity. */
	revision = 0;
	dirty = false;
	/** Called with the pitches of a note just placed or moved, so the UI can sound it. */
	onSound: ((pitches: Pitch[]) => void) | null = null;

	private undoStack: Snapshot[] = [];
	private redoStack: Snapshot[] = [];
	private clipboard: ScoreEvent[] = [];
	private listeners = new Set<() => void>();
	private cachedLayout: { rev: number; layout: TrackLayout } | null = null;

	/** The part (track) being edited. */
	part = 0;

	constructor(score: Score) {
		this.score = score;
		this.syncParts(null);
		const first = leaves(this.track)[0];
		this.cursor = first ? { measure: first.measureIndex, id: first.event.id } : { measure: 0, id: null };
	}

	// ───────────── state access ─────────────

	get track(): Track {
		return this.score.tracks[this.part] ?? this.score.tracks[0];
	}

	get tuning(): TuningDef {
		return trackTuning(this.score, this.track);
	}

	layout(): TrackLayout {
		if (!this.cachedLayout || this.cachedLayout.rev !== this.revision)
			this.cachedLayout = { rev: this.revision, layout: layoutTrack(this.track, this.settings.groupSize) };
		return this.cachedLayout.layout;
	}

	resolved(): ResolvedMeasure[] {
		return resolveMeasures(this.track, this.settings.groupSize);
	}

	onChange(fn: () => void): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	private emit() {
		this.revision++;
		for (const l of this.listeners) l();
	}

	/** Selected leaf ids in written order (a range if an anchor is set). */
	selectedIds(): string[] {
		if (!this.cursor.id) return [];
		if (!this.anchor || this.anchor === this.cursor.id) return [this.cursor.id];
		const all = leaves(this.track).map((l) => l.event.id);
		const a = all.indexOf(this.anchor);
		const b = all.indexOf(this.cursor.id);
		if (a < 0 || b < 0) return [this.cursor.id];
		return all.slice(Math.min(a, b), Math.max(a, b) + 1);
	}

	selectedLeaves(): Leaf[] {
		return this.selectedIds()
			.map((id) => locate(this.track, id)?.event)
			.filter((e): e is Leaf => !!e && e.kind !== 'tuplet');
	}

	hasRange(): boolean {
		return this.selectedIds().length > 1;
	}

	/** First and last measure index of the selection (or the cursor's measure). */
	selectedMeasures(): [number, number] {
		const ids = this.selectedIds();
		if (!ids.length) return [this.cursor.measure, this.cursor.measure];
		const ms = ids.map((id) => locate(this.track, id)!.measureIndex);
		return [Math.min(...ms), Math.max(...ms)];
	}

	cursorEvent(): Leaf | null {
		if (!this.cursor.id) return null;
		const e = locate(this.track, this.cursor.id)?.event;
		return e && e.kind !== 'tuplet' ? e : null;
	}

	// ───────────── parts (instruments) ─────────────

	/**
	 * Keeps every part's measures in step with the part being edited. `ids` are that part's measure ids before
	 * the edit: the other parts keep their measure for each id still there, drop the ones removed, and get an
	 * empty measure where one was added. Null when the part being edited changed (or on opening): the parts are
	 * only padded to the same length. Then meter, grouping, key and tempo are copied from the edited part.
	 */
	private syncParts(ids: string[] | null) {
		const main = this.track;
		if (!ids) {
			const count = Math.max(...this.score.tracks.map((t) => t.measures.length));
			for (const t of this.score.tracks) while (t.measures.length < count) t.measures.push(newMeasure());
		}
		for (const t of this.score.tracks) {
			if (t === main) continue;
			if (ids) {
				const old = t.measures;
				t.measures = main.measures.map((m) => {
					const j = ids.indexOf(m.id);
					return j >= 0 && old[j] ? old[j] : newMeasure();
				});
			}
			t.measures.forEach((m, i) => {
				const src = main.measures[i];
				for (const k of ['time', 'group', 'bpm', 'key', 'tempos'] as const) {
					if (src[k] === undefined) delete m[k];
					else (m as unknown as Record<string, unknown>)[k] = structuredClone(src[k]);
				}
			});
		}
	}

	/** Switches the part being edited. The cursor stays in the same measure. Not an edit (not undoable). */
	setPart(i: number) {
		if (i === this.part || !this.score.tracks[i]) return;
		this.move(() => {
			const measure = Math.min(this.cursor.measure, this.score.tracks[i].measures.length - 1);
			this.part = i;
			const first = leaves(this.track).find((l) => l.measureIndex === measure);
			this.cursor = { measure, id: first?.event.id ?? null };
			this.anchor = null;
			this.string = 1;
		});
	}

	/**
	 * The mixer: level (dB), pan, mute, solo of part `i`. Marks the song unsaved but isn't an undo step (a
	 * knob turned is many steps), and undoing other edits leaves the mix as it is.
	 */
	setMix(i: number, change: Partial<Pick<Track, 'volume' | 'pan' | 'mute' | 'solo'>>) {
		const t = this.score.tracks[i];
		if (!t) return;
		for (const [k, v] of Object.entries(change) as [keyof typeof change, unknown][]) {
			if (v === undefined || v === false || v === 0) delete t[k];
			else (t as unknown as Record<string, unknown>)[k] = v;
		}
		this.dirty = true;
		this.emit();
	}

	/** Adds a part after the others, with the tuning of the one being edited, and switches to it. */
	addPart(color: number, name?: string) {
		if (this.score.tracks.length >= MAX_PARTS) {
			this.fail(`A song can have up to ${MAX_PARTS} instruments`);
			return false;
		}
		return this.edit(() => {
			const n = this.score.tracks.length + 1;
			const t: Track = {
				id: newId('t'),
				name: name ?? `Instrument ${n}`,
				tuning: this.track.tuning,
				color,
				measures: this.track.measures.map(() => newMeasure())
			};
			this.score.tracks.push(t);
			this.part = this.score.tracks.length - 1;
			this.cursor = { measure: Math.min(this.cursor.measure, t.measures.length - 1), id: null };
			this.anchor = null;
		});
	}

	/** Removes a part and its notes. The last one can't go. */
	removePart(i: number) {
		if (this.score.tracks.length < 2) {
			this.fail('A song needs at least one instrument');
			return false;
		}
		return this.edit(() => {
			const measure = this.cursor.measure;
			// The meter, key and tempo live on every part; the one left first keeps them.
			this.score.tracks.splice(i, 1);
			// The part after it takes its place (or the one before, if it was last).
			if (this.part > i) this.part--;
			this.part = Math.min(this.part, this.score.tracks.length - 1);
			const first = leaves(this.track).find((l) => l.measureIndex === measure);
			this.cursor = { measure: Math.min(measure, this.track.measures.length - 1), id: first?.event.id ?? null };
			this.anchor = null;
			this.score.tunings = this.score.tunings.filter((t) => this.score.tracks.some((tr) => tr.tuning === t.id));
		});
	}

	renamePart(i: number, name: string) {
		const t = this.score.tracks[i];
		const clean = name.trim();
		if (!t || !clean || clean === t.name) return;
		this.edit(() => (t.name = clean));
	}

	setPartColor(i: number, color: number) {
		const t = this.score.tracks[i];
		if (!t || t.color === color) return;
		this.edit(() => (t.color = color));
	}

	// ───────────── undo machinery ─────────────

	private snapshot(): Snapshot {
		return {
			score: structuredClone(this.score),
			cursor: { ...this.cursor },
			anchor: this.anchor,
			string: this.string,
			part: this.part
		};
	}

	private restore(s: Snapshot) {
		// The mixer isn't undone: each part keeps the levels it has now.
		const mix = new Map(this.score.tracks.map((t) => [t.id, { volume: t.volume, pan: t.pan, mute: t.mute, solo: t.solo }]));
		for (const t of s.score.tracks) {
			const m = mix.get(t.id);
			if (!m) continue;
			for (const k of ['volume', 'pan', 'mute', 'solo'] as const) {
				if (m[k] === undefined) delete t[k];
				else (t as unknown as Record<string, unknown>)[k] = m[k];
			}
		}
		this.score = s.score;
		this.cursor = s.cursor;
		this.anchor = s.anchor;
		this.string = s.string;
		this.part = Math.min(s.part, this.score.tracks.length - 1);
	}

	/** Runs an edit atomically: undoable, rolled back on error. Returns false on error. */
	edit(fn: () => void): boolean {
		const before = this.snapshot();
		this.message = null;
		const track = this.track;
		const ids = track.measures.map((m) => m.id);
		try {
			fn();
			this.syncParts(this.track === track ? ids : null);
		} catch (err) {
			this.restore(before);
			this.message = err instanceof Error ? err.message : String(err);
			this.emit();
			return false;
		}
		this.undoStack.push(before);
		if (this.undoStack.length > 300) this.undoStack.shift();
		this.redoStack = [];
		this.dirty = true;
		this.emit();
		return true;
	}

	/** A non-score change (cursor, string, entry duration): not undoable. */
	private move(fn: () => void) {
		this.message = null;
		fn();
		this.emit();
	}

	private sound(pitches: Pitch[] | undefined) {
		if (pitches?.length) this.onSound?.(pitches.map((p) => ({ str: p.str, fret: p.fret })));
	}

	/** Sounds the note at the cursor (or the given note). */
	private soundNote(n: ScoreEvent | null | undefined = this.cursorEvent()) {
		if (n?.kind === 'note') this.sound(n.pitches);
	}

	fail(message: string) {
		this.message = message;
		this.emit();
	}

	/**
	 * After an edit: says when notes landed outside what the tuning can play. They are written anyway; Tab shows
	 * their frets in red (negative below the open string).
	 */
	private flagRange(notes: { pitches: Pitch[] }[]) {
		if (isDrumTuning(this.tuning)) {
			// A drum note's fret is its MIDI number: it is "out of range" only off the Drum Sampler's pads.
			const off = notes.filter((e) => e.pitches.some((p) => padFor(p.fret) === null)).length;
			if (off) this.message = `${off === 1 ? 'A note is' : `${off} notes are`} off the Drum Sampler's pads (C2 to D#7), so the Synth Engine won't play ${off === 1 ? 'it' : 'them'}`;
			return;
		}
		const n = notes.filter((e) => e.pitches.some((p) => outOfRange(p.fret, this.settings.maxFret))).length;
		if (n)
			this.message =
				n === 1
					? 'Out of range for this tuning: its fret is red on Tab'
					: `${n} notes are out of range for this tuning: their frets are red on Tab`;
	}

	undo() {
		const s = this.undoStack.pop();
		if (!s) return;
		this.redoStack.push(this.snapshot());
		this.restore(s);
		this.dirty = true;
		this.emit();
	}

	redo() {
		const s = this.redoStack.pop();
		if (!s) return;
		this.undoStack.push(this.snapshot());
		this.restore(s);
		this.dirty = true;
		this.emit();
	}

	canUndo() {
		return this.undoStack.length > 0;
	}
	canRedo() {
		return this.redoStack.length > 0;
	}

	/** Replaces the whole score (open, re-render commit), undoably. */
	replaceScore(score: Score) {
		this.edit(() => {
			this.score = score;
			const first = leaves(this.track)[0];
			this.cursor = first ? { measure: first.measureIndex, id: first.event.id } : { measure: 0, id: null };
			this.anchor = null;
		});
	}

	toXml(opts: { mix?: boolean } = {}): string {
		return writeScore(this.score, opts);
	}

	static fromXml(text: string): Editor {
		return new Editor(readScore(text));
	}

	// ───────────── selection and cursor ─────────────

	select(id: string, extend = false) {
		const loc = locate(this.track, id);
		if (!loc || loc.event.kind === 'tuplet') return;
		this.move(() => {
			if (extend) {
				if (!this.anchor) this.anchor = this.cursor.id;
			} else this.anchor = null;
			this.cursor = { measure: loc.measureIndex, id };
			const e = loc.event as Leaf;
			if (e.kind === 'note' && !extend) {
				this.entryDur = e.dur;
				if (!e.pitches.some((p) => p.str === this.string)) this.string = e.pitches[0].str;
			}
		});
	}

	/** Cursor to the append position after the last event of a measure. */
	selectEnd(measureIndex: number) {
		this.move(() => {
			this.anchor = null;
			this.cursor = { measure: Math.max(0, Math.min(measureIndex, this.track.measures.length - 1)), id: null };
		});
	}

	selectAll() {
		const all = leaves(this.track);
		if (!all.length) return;
		this.move(() => {
			const last = all[all.length - 1];
			this.anchor = all[0].event.id;
			this.cursor = { measure: last.measureIndex, id: last.event.id };
		});
	}

	/** Grows or shrinks the selection by one note. */
	extend(dir: 1 | -1) {
		const all = leaves(this.track);
		const i = all.findIndex((l) => l.event.id === this.cursor.id);
		const to = all[i + dir];
		if (i < 0 || !to) return;
		this.move(() => {
			this.anchor ??= this.cursor.id;
			this.cursor = { measure: to.measureIndex, id: to.event.id };
		});
	}

	/** To the first note of the previous / next measure. */
	jumpMeasure(dir: 1 | -1) {
		this.goTo(this.cursor.measure + dir);
	}

	/** To the first note of a measure, or its append position when empty. */
	goTo(measureIndex: number) {
		const m = Math.max(0, Math.min(measureIndex, this.track.measures.length - 1));
		const l = leaves(this.track).find((x) => x.measureIndex === m);
		if (l) this.select(l.event.id);
		else this.selectEnd(m);
	}

	/** Drops a range back to the cursor note. Returns false if there was no range. */
	clearRange(): boolean {
		if (!this.anchor) return false;
		this.move(() => (this.anchor = null));
		return true;
	}

	/** Left: previous note or rest. */
	left() {
		const all = leaves(this.track);
		this.move(() => {
			this.anchor = null;
			if (!this.cursor.id) {
				const before = all.filter((l) => l.measureIndex <= this.cursor.measure);
				const last = before[before.length - 1];
				if (last) this.cursor = { measure: last.measureIndex, id: last.event.id };
				return;
			}
			const i = all.findIndex((l) => l.event.id === this.cursor.id);
			if (i > 0) this.cursor = { measure: all[i - 1].measureIndex, id: all[i - 1].event.id };
		});
	}

	/** Right: next note or rest; past the end, Notate creates a note and Tab an empty slot (a rest). Never changes a value. */
	right(view: View = 'notate') {
		const all = leaves(this.track);
		const next = this.cursor.id
			? all[all.findIndex((l) => l.event.id === this.cursor.id) + 1]
			: this.hasSpace(this.cursor.measure)
				? undefined
				: all.find((l) => l.measureIndex > this.cursor.measure);
		if (next) {
			this.move(() => {
				this.anchor = null;
				this.cursor = { measure: next.measureIndex, id: next.event.id };
			});
			return;
		}
		if (view === 'notate') return this.placeAtEnd(this.cursor.measure, view);
		// Tab: an empty slot to type a fret into, on any string.
		this.edit(() => {
			this.anchor = null;
			this.cursor = { measure: this.cursor.measure, id: null };
			this.append({ kind: 'rest', id: newId(), dur: this.entryDur });
		});
	}

	/** Whether a measure has room for another event. */
	private hasSpace(measureIndex: number): boolean {
		return !isZero(spaceLeft(layoutTrack(this.track, this.settings.groupSize), measureIndex));
	}

	/**
	 * The single notes just before a position that sit on one string, nearest last (a chord ends the run).
	 * `beforeId` null means the append position of the cursor's measure.
	 */
	private runBefore(beforeId: string | null): Pitch[] {
		const all = leaves(this.track);
		let i = beforeId ? all.findIndex((l) => l.event.id === beforeId) : all.filter((l) => l.measureIndex <= this.cursor.measure).length;
		if (i < 0) i = all.length;
		const run: Pitch[] = [];
		for (let j = i - 1; j >= 0; j--) {
			const e = all[j].event;
			if (e.kind !== 'note') continue;
			if (e.pitches.length !== 1) break;
			if (run.length && e.pitches[0].str !== run[0].str) break;
			run.unshift(e.pitches[0]);
		}
		return run;
	}

	/** Fingering for one new pitch at a position: follow the run before it, or else stay near the note before. */
	private fingerAt(midi: number, beforeId: string | null): Pitch[] | null {
		const r = runFinger(midi, this.tuning, this.runBefore(beforeId), this.settings.maxFret);
		if (r) return [r];
		const near = this.previousNote()?.pitches[0];
		return fingerChord([midi], this.tuning, [near?.str], this.settings.maxFret, near?.fret);
	}

	/** The last note before the cursor (for octave choice and fingering). */
	private previousNote(): NoteEvent | null {
		const all = leaves(this.track);
		let i = this.cursor.id ? all.findIndex((l) => l.event.id === this.cursor.id) : all.length;
		if (!this.cursor.id) {
			// Append position: everything up to the end of the cursor's measure.
			i = all.filter((l) => l.measureIndex <= this.cursor.measure).length;
		} else {
			const self = all[i]?.event;
			if (self?.kind === 'note') return self;
		}
		for (let j = i - 1; j >= 0; j--) {
			const e = all[j].event;
			if (e.kind === 'note') return e;
		}
		return null;
	}

	/**
	 * Adds an event at the append position. If the measure is full, it goes to the next measure,
	 * which is created if needed. Moves the cursor onto the new event.
	 */
	private append(e: ScoreEvent) {
		let mi = this.cursor.measure;
		const layout = layoutTrack(this.track, this.settings.groupSize);
		const ml = layout.measures[mi];
		const full = ml && isZero(spaceLeft(layout, mi)) && (ml.beats.length > 0 || !isZero(ml.carryIn));
		if (full) {
			mi++;
			if (mi >= this.track.measures.length) this.track.measures.push(newMeasure());
		}
		const m = this.track.measures[mi];
		if (mi > this.cursor.measure) m.events.unshift(e);
		else m.events.push(e);
		this.cursor = { measure: mi, id: e.kind === 'tuplet' ? null : e.id };
		this.ensureRoomForSpill();
		// A note longer than the space left becomes tied notes; the cursor goes to the last one.
		const last = this.splitSpill(mi);
		if (last) this.cursor = { measure: locate(this.track, last)!.measureIndex, id: last };
	}

	/**
	 * Turns a note or rest that runs over the barline at the end of measure `mi` into separate
	 * notes, one per written value, joined by ties, so each piece can be selected and edited.
	 * Returns the id of the last piece, or null if nothing spills.
	 */
	private splitSpill(mi: number): string | null {
		const lay = layoutTrack(this.track, this.settings.groupSize);
		if (!lay.measures[mi] || isZero(lay.measures[mi].spillOut)) return null;
		const events = this.track.measures[mi].events;
		const e = events[events.length - 1];
		if (!e || e.kind === 'tuplet') return null;
		const parts = lay.measures.flatMap((m) => m.beats.filter((b) => b.event.id === e.id).map((b) => ({ mi: m.index, v: b.written })));
		const lastTie = e.kind === 'note' ? e.tie : undefined;
		const pieces = parts.map((p, i) => {
			let x: Leaf;
			if (i === 0) x = e;
			else if (e.kind === 'note') {
				const { accent: _a, beam: _b, ...rest } = e;
				void _a;
				void _b;
				x = { ...rest, id: newId(), pitches: e.pitches.map(({ tech: _t, ...p }) => (void _t, { ...p })) };
			} else x = { kind: 'rest', id: newId(), dur: e.dur };
			x.dur = p.v;
			if (x.kind === 'note') x.tie = true; // the last piece is fixed below
			return { mi: p.mi, x };
		});
		events.pop();
		events.push(...pieces.filter((p) => p.mi === mi).map((p) => p.x));
		const later = new Map<number, Leaf[]>();
		for (const p of pieces) if (p.mi !== mi) later.set(p.mi, [...(later.get(p.mi) ?? []), p.x]);
		for (const [k, xs] of later) this.track.measures[k].events.unshift(...xs);
		const end = pieces[pieces.length - 1].x;
		if (end.kind === 'note') {
			if (lastTie) end.tie = true;
			else delete end.tie;
		}
		return end.id;
	}

	/** Adds measures at the end while the last note spills past the final barline. */
	private ensureRoomForSpill() {
		for (let guard = 0; guard < 64; guard++) {
			const layout = layoutTrack(this.track, this.settings.groupSize);
			const last = layout.measures[layout.measures.length - 1];
			if (!last || isZero(last.spillOut)) return;
			this.track.measures.push(newMeasure());
		}
	}

	/** Moves the cursor past an event it just wrote: onto the next leaf, or to the append position. */
	private advance() {
		const all = leaves(this.track);
		const i = all.findIndex((l) => l.event.id === this.cursor.id);
		if (i < 0) return;
		const here = all[i].measureIndex;
		const next = all[i + 1];
		// Finish filling this measure before moving on to the notes of a later one.
		if (next && (next.measureIndex === here || !this.hasSpace(here))) this.cursor = { measure: next.measureIndex, id: next.event.id };
		else this.cursor = { measure: here, id: null };
	}

	private replaceEvent(id: string, next: ScoreEvent) {
		const loc = locate(this.track, id);
		if (!loc) throw new Error('Event not found');
		loc.container[loc.index] = next;
	}

	// ───────────── note entry ─────────────

	/** Notate: A–G enters that pitch at the cursor (nearest octave to the previous note) and advances. */
	letter(letter: Letter) {
		let f: Pitch[] | null = null;
		this.edit(() => {
			const prev = this.previousNote();
			const t = this.tuning;
			// Drums start by the kick and snare (C is the kick, D the snare) and have no key.
			const prevMidi = prev ? pitchOf(t, prev.pitches[0]) : startMidi(t.kind);
			const key = t.kind === 'drums' ? 0 : (this.resolved()[this.cursor.measure]?.key ?? 0);
			const midi = letterToMidi(letter, key, prevMidi);
			f = this.fingerAt(midi, this.cursor.id);
			if (!f) throw new Error(`No string for ${letter}`);
			this.writePitches(f);
			this.flagRange([{ pitches: f }]);
			this.advance();
		}) && this.sound(f!);
	}

	/** Step entry from the guitar: a note or chord lands at the cursor with the selected value. */
	inputPitches(pitches: Pitch[], vel?: number) {
		this.edit(() => {
			this.writePitches(pitches.map((p) => ({ str: p.str, fret: p.fret })), vel);
			this.advance();
		});
	}

	/** Writes pitches at the cursor: replaces a note/rest's pitches, or appends a new note. */
	private writePitches(pitches: Pitch[], vel?: number) {
		if (!this.cursor.id && !this.hasSpace(this.cursor.measure)) {
			// The end of a full measure: carry on at the first note of the next one, if it has any.
			const next = leaves(this.track).find((l) => l.measureIndex === this.cursor.measure + 1);
			if (next) this.cursor = { measure: next.measureIndex, id: next.event.id };
		}
		const cur = this.cursorEvent();
		if (cur) {
			const n: NoteEvent = {
				kind: 'note',
				id: cur.id,
				dur: cur.dur,
				pitches,
				...(cur.kind === 'note' ? { tie: cur.tie, accent: cur.accent, beam: cur.beam } : { beam: cur.beam })
			};
			if (vel !== undefined) n.vel = vel;
			this.replaceEvent(cur.id, n);
		} else {
			const n: NoteEvent = { kind: 'note', id: newId(), dur: this.entryDur, pitches };
			if (vel !== undefined) n.vel = vel;
			this.append(n);
		}
	}

	/** Tab: type a fret on the cursor string. Turns a rest into a note; adds to a chord. */
	fret(fret: number) {
		if (fret < 0 || fret > this.settings.maxFret) return this.fail(`Fret ${fret} is out of range`);
		this.edit(() => {
			const cur = this.cursorEvent();
			if (cur?.kind === 'note') {
				const pitches = cur.pitches.filter((p) => p.str !== this.string);
				const old = cur.pitches.find((p) => p.str === this.string);
				pitches.push({ ...(old ?? {}), str: this.string, fret });
				pitches.sort((a, b) => a.str - b.str);
				cur.pitches = pitches;
			} else this.writePitches([{ str: this.string, fret }]);
		}) && this.sound([{ str: this.string, fret }]);
	}

	/** Click (or Right) past the last note of a measure: place a note there, or in the next measure if it is full. */
	placeAtEnd(measureIndex: number, view: View, midi?: number) {
		this.edit(() => {
			this.anchor = null;
			this.cursor = { measure: measureIndex, id: null };
			if (midi !== undefined) {
				const f = this.fingerAt(midi, null);
				if (!f) throw new Error('No string for that pitch');
				this.writePitches(f);
				this.flagRange([{ pitches: f }]);
			} else if (view === 'tab') this.writePitches([{ str: this.string, fret: 0 }]);
			else {
				const prev = this.previousNote();
				this.writePitches(prev ? prev.pitches.map((p) => ({ str: p.str, fret: p.fret })) : [this.defaultPitch()]);
			}
		}) && this.soundNote();
	}

	/**
	 * Click on a rest: a note goes there, at the clicked pitch (Notate) or on the cursor string (Tab, open
	 * string, so the next digit sets the fret). The cursor stays on it.
	 */
	placeOnRest(id: string, view: View, midi?: number) {
		const r = locate(this.track, id);
		if (!r || r.event.kind !== 'rest') return;
		const dur = r.event.dur;
		this.edit(() => {
			this.anchor = null;
			this.cursor = { measure: r.measureIndex, id };
			if (view === 'tab') this.writePitches([{ str: this.string, fret: 0 }]);
			else {
				const f = midi !== undefined ? this.fingerAt(midi, id) : [this.defaultPitch()];
				if (!f) throw new Error('No string for that pitch');
				this.writePitches(f);
				this.flagRange([{ pitches: f }]);
			}
			this.entryDur = dur;
		}) && this.soundNote();
	}

	/**
	 * Chords in Notate: adds `midi` to the note at the cursor (or `id`), or takes it out if it is there already
	 * (a chord keeps at least one note). A rest becomes a note. The notes already there keep their strings when
	 * they can; the chord is fingered again if the new note needs one of them.
	 */
	toggleChordPitch(midi: number, id: string | null = this.cursor.id, onlyAdd = false) {
		const loc = id ? locate(this.track, id) : null;
		if (!loc || loc.event.kind === 'tuplet') return;
		if (loc.event.kind === 'rest') return this.placeOnRest(loc.event.id, 'notate', midi);
		const note = loc.event;
		const t = this.tuning;
		const midis = note.pitches.map((p) => pitchOf(t, p));
		// A click that only adds (one off the note heads) on a pitch the chord has, spelt another way: select it.
		if (onlyAdd && midis.includes(midi)) return this.select(note.id);
		let added = false;
		this.edit(() => {
			this.anchor = null;
			this.cursor = { measure: loc.measureIndex, id: note.id };
			const at = midis.indexOf(midi);
			if (at >= 0) {
				if (midis.length === 1) throw new Error('A chord keeps at least one note: R makes it a rest');
				note.pitches = note.pitches.filter((_, i) => i !== at);
				return;
			}
			const frets = note.pitches.map((p) => p.fret);
			const near = frets.reduce((a, b) => a + b, 0) / frets.length;
			const f = fingerChord([...midis, midi], t, note.pitches.map((p) => p.str), this.settings.maxFret, near);
			if (!f) throw new Error('No string is free for that note in this chord');
			// Keep each old note's spelling and marks on whichever string it ended up.
			note.pitches = f
				.map((p, i) => (i < midis.length ? { ...note.pitches[i], str: p.str, fret: p.fret } : p))
				.sort((a, b) => a.str - b.str);
			this.flagRange([note]);
			added = true;
		}) && added && this.sound(note.pitches);
	}

	/** Alt+2…9 (Shift: below): adds the note that diatonic interval above the chord's top note (below its lowest). */
	addInterval(interval: number, dir: 1 | -1 = 1) {
		const cur = this.cursorEvent();
		if (cur?.kind !== 'note' || interval < 2) return;
		const t = this.tuning;
		const midis = cur.pitches.map((p) => pitchOf(t, p));
		let m = dir > 0 ? Math.max(...midis) : Math.min(...midis);
		const key = this.resolved()[this.cursor.measure]?.key ?? 0;
		for (let i = 1; i < interval; i++) m = scaleStep(m, dir, key);
		if (midis.includes(m)) return this.fail('That note is in the chord already');
		this.toggleChordPitch(m);
	}

	/** A new note's pitch with nothing before it. */
	private defaultPitch(): Pitch {
		const t = this.tuning;
		const f = fingerChord([t.kind === 'drums' ? 36 : startMidi(t.kind)], t)!;
		return f[0];
	}

	// ───────────── pitch moves ─────────────

	private selectedNotes(): NoteEvent[] {
		return this.selectedLeaves().filter((e): e is NoteEvent => e.kind === 'note');
	}

	/** Notate Up/Down: one scale step. Shift: octave. Mod: half step. */
	movePitch(dir: 1 | -1, kind: 'step' | 'octave' | 'half') {
		const notes = this.selectedNotes();
		if (!notes.length) return;
		this.edit(() => {
			const t = this.tuning;
			const res = this.resolved();
			for (const n of notes) {
				const key = res[locate(this.track, n.id)!.measureIndex].key;
				const moved = n.pitches.map((p) => {
					const midi = pitchOf(t, p);
					const target = kind === 'octave' ? midi + 12 * dir : kind === 'half' ? midi + dir : scaleStep(midi, dir, key);
					// A single note follows the run of notes before it onto the right string.
					const run = n.pitches.length === 1 ? runFinger(target, t, this.runBefore(n.id), this.settings.maxFret) : null;
					const r = run ? { ...p, ...run } : refingerPitch(p, target, t, this.settings.maxFret);
					if (!r) throw new Error('No string for that pitch');
					const { spell: _s, ...rest } = r;
					void _s;
					const sp = kind === 'octave' ? p.spell : halfStepSpelling(midi, target, key, p.spell);
					return sp ? { ...rest, spell: sp } : rest;
				});
				const strs = new Set(moved.map((p) => p.str));
				n.pitches =
					strs.size === moved.length
						? moved
						: (fingerChord(moved.map((p) => pitchOf(t, p)), t, n.pitches.map((p) => p.str), this.settings.maxFret) ??
							(() => {
								throw new Error("Can't finger that chord");
							})());
			}
			this.flagRange(notes);
		}) && this.soundNote(notes.find((n) => n.id === this.cursor.id) ?? notes[notes.length - 1]);
	}

	/** Tab Up/Down: move the cursor to the string above / below. */
	moveString(dir: -1 | 1) {
		const count = openStrings(this.tuning).length - 1;
		this.move(() => (this.string = Math.max(1, Math.min(count, this.string + dir))));
	}

	/** Puts the Tab cursor on a string (clicking a tab line). */
	setString(str: number) {
		const count = openStrings(this.tuning).length - 1;
		this.move(() => (this.string = Math.max(1, Math.min(count, str))));
	}

	/** Tab Shift+Up/Down: fret up / down one on the cursor string. */
	nudgeFret(dir: 1 | -1) {
		const notes = this.selectedNotes();
		if (!notes.length) return;
		this.edit(() => {
			for (const n of notes) {
				const p = n.pitches.find((x) => x.str === this.string) ?? (n.pitches.length === 1 ? n.pitches[0] : undefined);
				if (!p) continue;
				const f = p.fret + dir;
				if (f < 0 || f > this.settings.maxFret) throw new Error(`Fret ${f} is out of range`);
				p.fret = f;
				delete p.spell;
			}
		}) && this.soundNote(notes.find((n) => n.id === this.cursor.id) ?? notes[notes.length - 1]);
	}

	/**
	 * Alt+Up/Down: moves the note to the string above (-1) or below (+1) at the same pitch; the fret changes to
	 * match. Tab: the note on the cursor string (or a single note), and the cursor string follows it. Notate: every
	 * note of the selected chords. Refused when the fret would be out of range or the string is taken.
	 */
	shiftString(dir: -1 | 1) {
		const notes = this.selectedNotes();
		if (!notes.length) return;
		const open = openStrings(this.tuning);
		const strings = open.length - 1;
		let follow: number | null = null;
		this.edit(() => {
			for (const n of notes) {
				const onCursor = n.pitches.find((x) => x.str === this.string);
				const moving = onCursor ? [onCursor] : n.pitches.length === 1 ? n.pitches : n.pitches.slice();
				// Move the far side first, so a chord on neighbouring strings doesn't run into itself.
				moving.sort((a, b) => (a.str - b.str) * -dir);
				for (const p of moving) {
					const str = p.str + dir;
					if (str < 1 || str > strings) throw new Error(`There is no string ${dir > 0 ? 'below' : 'above'} that one`);
					if (n.pitches.some((x) => x !== p && x.str === str)) throw new Error(`String ${str} already has a note in this chord`);
					const fret = open[p.str] + p.fret - open[str];
					if (fret < 0 || fret > this.settings.maxFret) throw new Error(`That would be fret ${fret} on string ${str}, out of range`);
					p.str = str;
					p.fret = fret;
					delete p.tech;
				}
				n.pitches.sort((a, b) => a.str - b.str);
				if (onCursor) follow = onCursor.str;
			}
			if (follow !== null) this.string = follow;
		});
	}

	// ───────────── durations and marks ─────────────

	private mapSelected(fn: (e: Leaf) => void) {
		const sel = this.selectedLeaves();
		if (!sel.length) return false;
		return this.edit(() => {
			sel.forEach(fn);
			this.ensureRoomForSpill();
		});
	}

	/** Shift+Left / − : shorter value. Shift+Right / + : longer value. */
	changeValue(dir: 'shorter' | 'longer') {
		const f = dir === 'shorter' ? shorter : longer;
		const sel = this.selectedLeaves();
		if (!sel.length) {
			this.move(() => (this.entryDur = f(this.entryDur)));
			return;
		}
		this.resizeSelected(f);
	}

	/**
	 * Changes the value of the selected notes and rests in place: nothing after them moves.
	 * Shorter: the time it frees becomes rests right after it (none after the last note of the song, which is
	 * still being written). Longer: it writes over rests and notes in its own measure, but past the barline
	 * only over rests; at the end of the song it carries on as tied notes. A range changes as one block.
	 * Inside a tuplet the same happens within the tuplet, which keeps its length.
	 */
	private resizeSelected(f: (d: Fraction) => Fraction) {
		const sel = this.selectedLeaves();
		if (!sel.length) return;
		// Runs of neighbours in one container, last first, so earlier runs are found where they were.
		const runs: string[][] = [];
		let prev: Location | null = null;
		for (const e of sel) {
			const loc = locate(this.track, e.id)!;
			const next =
				!!prev &&
				((prev.container === loc.container && prev.index === loc.index - 1) ||
					// Top level, across a barline.
					(!prev.parents.length &&
						!loc.parents.length &&
						loc.measureIndex === prev.measureIndex + 1 &&
						loc.index === 0 &&
						prev.index === prev.container.length - 1));
			if (next) runs[runs.length - 1].push(e.id);
			else runs.push([e.id]);
			prev = loc;
		}
		this.edit(() => {
			for (const run of runs.reverse()) this.resizeRun(run, f);
			this.ensureRoomForSpill();
		});
		const cur = this.cursorEvent();
		if (cur) this.entryDur = cur.dur;
	}

	/** One run of neighbouring leaves (see resizeSelected). */
	private resizeRun(ids: string[], f: (d: Fraction) => Fraction) {
		const first = locate(this.track, ids[0])!;
		const run = ids.map((id) => locate(this.track, id)!.event as Leaf);
		const last = run[run.length - 1];
		const dropTieIfAlone = (next: ScoreEvent | undefined) => {
			if (last.kind === 'note' && last.tie && next?.kind !== 'note') delete last.tie;
		};

		if (first.parents.length) {
			// Inside a tuplet: written values, within the tuplet.
			const c = first.container;
			const old = sum(run.map((e) => e.dur));
			for (const e of run) e.dur = f(e.dur);
			const delta = sub(sum(run.map((e) => e.dur)), old);
			const after = first.index + run.length;
			if (lt(delta, ZERO)) c.splice(after, 0, ...restsFor(sub(ZERO, delta)));
			else if (gt(delta, ZERO) && gt(writeOver(c, after, delta), ZERO)) throw new Error('No room for that inside the tuplet');
			dropTieIfAlone(c[after]);
			return;
		}

		const layout = layoutTrack(this.track, this.settings.groupSize);
		const resolved = resolveMeasures(this.track, this.settings.groupSize);
		const endMeasure = locate(this.track, last.id)!.measureIndex;
		const barline = add(layout.measureStarts[endMeasure], resolved[endMeasure].capacity);
		this.reflow(first.measureIndex, (items) => {
			const a = items.findIndex((it) => it.e === run[0]);
			const b = items.findIndex((it) => it.e === last);
			const runEnd = add(items[b].orig!.start, items[b].len);
			const old = sum(items.slice(a, b + 1).map((it) => it.len));
			const inRun = new Set<ScoreEvent>(run);
			for (let k = a; k <= b; k++) {
				// Between measures there may be rests for a short measure's gap; they stay as they are.
				if (!inRun.has(items[k].e)) continue;
				const e = items[k].e as Leaf;
				e.dur = f(e.dur);
				items[k] = item(e);
			}
			const delta = sub(sum(items.slice(a, b + 1).map((it) => it.len)), old);
			let i = b + 1;
			if (lt(delta, ZERO)) {
				// The end of the song is still being written: no rests after its last note.
				if (i < items.length) {
					const rests = restsFor(sub(ZERO, delta)).map(item);
					items.splice(i, 0, ...rests);
					i += rests.length;
				}
			} else if (gt(delta, ZERO)) {
				let left = delta;
				let pos = runEnd;
				while (gt(left, ZERO) && i < items.length) {
					const it = items[i];
					if (gte(pos, barline) && it.e.kind !== 'rest')
						throw new Error('No room: that would write over the next measure');
					if (lte(it.len, left)) {
						items.splice(i, 1);
						left = sub(left, it.len);
						pos = add(pos, it.len);
						continue;
					}
					if (it.e.kind === 'tuplet') throw new Error('No room: that would cut into a tuplet');
					const rem = restsFor(sub(it.len, left)).map(item);
					items.splice(i, 1, ...rem);
					i += rem.length;
					left = ZERO;
				}
				// Anything left over runs past the end of the song, as tied notes.
			}
			dropTieIfAlone(items[b + 1]?.e);
			return i;
		});
	}

	/** Runs a timing edit on the stream of time from a measure on, then lays it back into measures (see reflow.ts). */
	private reflow(measureIndex: number, fn: (items: Item[]) => number) {
		const layout = layoutTrack(this.track, this.settings.groupSize);
		const resolved = resolveMeasures(this.track, this.settings.groupSize);
		let m0 = measureIndex;
		while (m0 > 0 && !isZero(layout.measures[m0].carryIn)) m0--;
		const items = flatten(this.track, layout, m0);
		const editEnd = fn(items);
		pack(this.track, resolved, layout, m0, items, editEnd);
	}

	/** Sets a plain value (toolbar): on the selection, or for the next note at the append position. Keeps dots. */
	setValue(value: Fraction) {
		const to = (d: Fraction) => (isDotted(d) ? toggleDot(value) : value);
		if (!this.selectedLeaves().length) {
			this.move(() => (this.entryDur = to(this.entryDur)));
			return;
		}
		this.resizeSelected(to);
	}

	toggleDot() {
		const sel = this.selectedLeaves();
		if (!sel.length) {
			this.move(() => (this.entryDur = toggleDot(this.entryDur)));
			return;
		}
		this.resizeSelected(toggleDot);
	}

	/** T: tie the selected note to the next one. */
	toggleTie() {
		const notes = this.selectedNotes();
		if (!notes.length) return;
		const on = !notes.every((n) => n.tie);
		this.edit(() => notes.forEach((n) => (on ? (n.tie = true) : delete n.tie)));
	}

	/** R: turn the selected notes into rests. */
	toRest() {
		const sel = this.selectedLeaves();
		if (!sel.length) return;
		this.edit(() => {
			for (const e of sel)
				if (e.kind === 'note') this.replaceEvent(e.id, { kind: 'rest', id: e.id, dur: e.dur, ...(e.beam ? { beam: e.beam } : {}) });
		});
	}

	/**
	 * N: turn the selected rests into notes, each with the pitch of the note before it.
	 * In Tab, a rest with no note before it gets the open string under the cursor.
	 */
	toNote(view: View = 'notate') {
		const rests = this.selectedLeaves().filter((e) => e.kind === 'rest');
		if (!rests.length) return;
		this.edit(() => {
			const all = leaves(this.track).map((l) => l.event);
			for (const r of rests) {
				const i = all.findIndex((e) => e.id === r.id);
				const prev = all.slice(0, i).reverse().find((e): e is NoteEvent => e.kind === 'note');
				const pitches = prev
					? prev.pitches.map((p) => ({ str: p.str, fret: p.fret, ...(p.spell ? { spell: p.spell } : {}) }))
					: view === 'tab'
						? [{ str: this.string, fret: 0 }]
						: [this.defaultPitch()];
				const n: NoteEvent = { kind: 'note', id: r.id, dur: r.dur, pitches, ...(r.beam ? { beam: r.beam } : {}) };
				this.replaceEvent(r.id, n);
				all[i] = n;
			}
		}) && this.soundNote();
	}

	/**
	 * Delete: notes become rests. Selected rests at the top level of a measure are removed
	 * (rests inside tuplets stay, so the tuplet keeps its length).
	 */
	deleteSelection() {
		const sel = this.selectedLeaves();
		if (!sel.length) return;
		this.edit(() => {
			const all = leaves(this.track).map((l) => l.event.id);
			if (sel.every((e) => e.kind === 'rest')) {
				const removable = sel.filter((e) => locate(this.track, e.id)!.parents.length === 0);
				if (!removable.length) return;
				const lastIdx = all.indexOf(removable[removable.length - 1].id);
				const firstIdx = all.indexOf(removable[0].id);
				for (const e of removable) {
					const loc = locate(this.track, e.id)!;
					loc.container.splice(loc.index, 1);
				}
				this.anchor = null;
				const remaining = leaves(this.track);
				const after = all.slice(lastIdx + 1).find((id) => remaining.some((l) => l.event.id === id));
				const before = all.slice(0, firstIdx).reverse().find((id) => remaining.some((l) => l.event.id === id));
				const target = remaining.find((l) => l.event.id === (after ?? before));
				this.cursor = target ? { measure: target.measureIndex, id: target.event.id } : { measure: Math.min(this.cursor.measure, this.track.measures.length - 1), id: null };
				return;
			}
			for (const e of sel)
				if (e.kind === 'note') this.replaceEvent(e.id, { kind: 'rest', id: e.id, dur: e.dur, ...(e.beam ? { beam: e.beam } : {}) });
		});
	}

	/** / : break the beam before the note. Shift+/ : join a beam across a group. Toggles. */
	beam(mark: 'break' | 'join') {
		const sel = this.selectedLeaves();
		if (!sel.length) return;
		const on = !sel.every((e) => e.beam === mark);
		this.mapSelected((e) => (on ? (e.beam = mark) : delete e.beam));
	}

	/** Toggles accent on the selected notes. */
	toggleAccent() {
		const notes = this.selectedNotes();
		if (!notes.length) return;
		const on = !notes.every((n) => n.accent);
		this.edit(() => notes.forEach((n) => (on ? (n.accent = true) : delete n.accent)));
	}

	/**
	 * Joins each selected note to the note before it on the same string: a hammer-on or pull-off (whichever the
	 * frets call for) or a slide. With a range, the first note only starts the run. Toggles.
	 */
	join(kind: 'legato' | 'slide') {
		const all = leaves(this.track).map((l) => l.event);
		const ids = this.selectedIds();
		const pairs: { p: Pitch; tech: 'h' | 'p' | 'sl' }[] = [];
		for (const id of ids.length > 1 ? ids.slice(1) : ids) {
			const i = all.findIndex((e) => e.id === id);
			const e = all[i];
			const prev = all[i - 1];
			if (e?.kind !== 'note' || prev?.kind !== 'note') continue;
			for (const p of e.pitches) {
				const from = prev.pitches.find((x) => x.str === p.str);
				if (from && from.fret !== p.fret) pairs.push({ p, tech: kind === 'slide' ? 'sl' : p.fret > from.fret ? 'h' : 'p' });
			}
		}
		if (!pairs.length) return this.fail('Needs a different fret on the same string just before the selected note');
		const off = pairs.every(({ p, tech }) => p.tech === tech);
		this.edit(() => pairs.forEach(({ p, tech }) => (off ? delete p.tech : (p.tech = tech))));
	}

	// ───────────── tuplets ─────────────

	/** Tuplet box: "N" or "N:M" applied to the selection. Nested if the selection is inside a tuplet. */
	tuplet(text: string): boolean {
		let entry: { n: number; m: number };
		try {
			entry = parseTupletEntry(text);
		} catch (e) {
			this.fail((e as Error).message);
			return false;
		}
		const ids = this.selectedIds();
		if (!ids.length) {
			this.fail('Select notes first');
			return false;
		}
		return this.edit(() => {
			const r = siblingRange(this.track, ids);
			if (!r) throw new Error("A tuplet can't cross a barline");
			if (!r.parents.length) {
				// Top level: rests fill the time a shorter tuplet frees; a longer one writes over what follows,
				// pushes later tuplets right, and is split over the barline if it runs past it.
				const sel = r.container.slice(r.start, r.end + 1);
				this.reflow(r.measureIndex, (items) => {
					const a = items.findIndex((it) => it.e === sel[0]);
					const b = items.findIndex((it) => it.e === sel[sel.length - 1]);
					const was = sum(items.slice(a, b + 1).map((it) => it.len));
					const inner = sel.slice();
					const t = applyTuplet(inner, 0, inner.length - 1, entry.n, entry.m);
					const now = realLength(t);
					items.splice(a, b - a + 1, item(t));
					if (lt(now, was)) {
						const rests = restsFor(sub(was, now)).map(item);
						items.splice(a + 1, 0, ...rests);
						return a + 1 + rests.length;
					}
					return growInto(items, a + 1, sub(now, was));
				});
				return;
			}
			// Inside another tuplet: the same, but it has to fit in the tuplet around it.
			const was = sum(r.container.slice(r.start, r.end + 1).map(realLength));
			const t = applyTuplet(r.container, r.start, r.end, entry.n, entry.m);
			const now = realLength(t);
			const at = r.container.indexOf(t) + 1;
			if (lt(now, was)) r.container.splice(at, 0, ...restsFor(sub(was, now)));
			else if (gt(now, was) && gt(writeOver(r.container, at, sub(now, was)), ZERO))
				throw new Error("That tuplet doesn't fit inside the tuplet around it");
		});
	}

	// ───────────── meter, grouping, key, tempo ─────────────

	/** Measures a meter edit covers: the selection, or with `untilNextChange` up to the next explicit meter change. */
	private meterScope(untilNextChange: boolean): [number, number] {
		let [a, b] = this.selectedMeasures();
		if (untilNextChange) {
			const ms = this.track.measures;
			b = a;
			while (b + 1 < ms.length && !ms[b + 1].time) b++;
		}
		return [a, b];
	}

	/** Pins the measure after a range to the meter in force before the edit, so the change stays inside the range. */
	private pinAfter(b: number, before: ResolvedMeasure[]) {
		const next = this.track.measures[b + 1];
		if (!next) return;
		if (!next.time) next.time = { ...before[b + 1].time };
		if (!next.group) next.group = before[b + 1].group.slice();
	}

	/**
	 * Meter box. Enter applies to the selected measures; Shift+Enter (untilNextChange) applies from there
	 * until the next meter change. Accepts 23/16, 8+7+8/16 or 8+7+8.
	 */
	meter(text: string, untilNextChange = false): boolean {
		let entry;
		try {
			entry = parseMeterEntry(text);
		} catch (e) {
			this.fail((e as Error).message);
			return false;
		}
		return this.edit(() => {
			const before = this.resolved();
			const [a, b] = this.meterScope(untilNextChange);
			this.pinAfter(b, before);
			for (let i = a; i <= b; i++) {
				const m = this.track.measures[i];
				if (entry.kind === 'time') {
					if (i === a) {
						m.time = { ...entry.time };
						if (entry.group) m.group = entry.group.slice();
						else delete m.group; // default grouping, or this meter's last grouping
					} else {
						// Later measures in the range inherit meter and grouping from the first.
						delete m.time;
						delete m.group;
					}
				} else {
					const num = before[i].time.num;
					const s = entry.group.reduce((x, y) => x + y, 0);
					if (s !== num) throw new Error(`The groups add up to ${s}, but the meter has ${num}`);
					m.group = entry.group.slice();
				}
			}
		});
	}

	/** Alt+G: cycle the grouping of the selected measures. */
	cycleGrouping() {
		this.edit(() => {
			const before = this.resolved();
			const [a, b] = this.selectedMeasures();
			this.pinAfter(b, before);
			for (let i = a; i <= b; i++) {
				const g = before[i].group;
				if (g.length < 2) continue;
				this.track.measures[i].group = rotateGrouping(g);
			}
		});
	}

	/** Key signature box: applies from the first selected measure until the next key change. */
	key(text: string): boolean {
		let k: number;
		try {
			k = parseKey(text);
		} catch (e) {
			this.fail((e as Error).message);
			return false;
		}
		return this.edit(() => {
			const [a] = this.selectedMeasures();
			this.track.measures[a].key = k;
		});
	}

	/** Top bar BPM: from the selected measure on (until the next tempo change). */
	tempo(bpm: number): boolean {
		if (!(bpm >= 10 && bpm <= 999)) {
			this.fail('BPM must be between 10 and 999');
			return false;
		}
		return this.edit(() => {
			const [a] = this.selectedMeasures();
			this.track.measures[a].bpm = Math.round(bpm * 100) / 100;
		});
	}

	/**
	 * The Record tab's "use the file's tempo": from measure `start` on, each measure takes these meters and tempos
	 * (measures are added as needed). With `everywhere`, the measures before `start` take the file's opening tempo
	 * too (their tempo changes go; their meters stay). Notes stay where they are written.
	 */
	applyTiming(start: number, list: { time: TimeSig; bpm: number; tempos: TempoChange[] }[], everywhere = false) {
		return this.edit(() => {
			while (this.track.measures.length < start + list.length) this.track.measures.push(newMeasure());
			if (everywhere && list.length)
				this.track.measures.slice(0, start).forEach((m, i) => {
					if (i === 0) m.bpm = Math.round(list[0].bpm * 100) / 100;
					else delete m.bpm;
					delete m.tempos;
				});
			list.forEach((x, i) => {
				const m = this.track.measures[start + i];
				m.time = { ...x.time };
				delete m.group;
				m.bpm = Math.round(x.bpm * 100) / 100;
				if (x.tempos.length) m.tempos = x.tempos.map((t) => ({ ...t }));
				else delete m.tempos;
			});
		});
	}

	/** A tempo change partway through a measure. */
	tempoAt(measureIndex: number, at: Fraction, bpm: number) {
		this.edit(() => {
			const m = this.track.measures[measureIndex];
			const list = (m.tempos ?? []).filter((t) => !eq(t.at, at));
			list.push({ at, bpm });
			list.sort((x, y) => x.at.n * y.at.d - y.at.n * x.at.d);
			m.tempos = list;
		});
	}

	/** Adds an empty measure after the selection. */
	insertMeasure() {
		this.insertMeasureAt(this.selectedMeasures()[1] + 1);
	}

	/**
	 * Adds an empty measure at `index` (the + on a barline). It takes the meter, key and tempo in force there;
	 * a change that started at the measure now after it still starts there.
	 */
	insertMeasureAt(index: number) {
		this.edit(() => {
			const i = Math.max(0, Math.min(index, this.track.measures.length));
			const m = newMeasure();
			if (i === 0) {
				// The first measure holds the song's opening meter, key and tempo; move them to the new first one.
				const old = this.track.measures[0];
				const r = this.resolved()[0];
				m.time = { ...r.time };
				m.group = r.group.slice();
				m.key = r.key;
				m.bpm = r.bpm;
				if (old) {
					delete old.time;
					delete old.group;
					delete old.key;
					delete old.bpm;
				}
			}
			this.track.measures.splice(i, 0, m);
			this.cursor = { measure: i, id: null };
			this.anchor = null;
		});
	}

	/** Removes the selected measures. Later measures keep their meter, key and tempo. One measure always stays. */
	deleteMeasures() {
		this.edit(() => {
			const ms = this.track.measures;
			const [a, b] = this.selectedMeasures();
			const before = this.resolved();
			const next = ms[b + 1];
			if (next) {
				const r = before[b + 1];
				next.time ??= { ...r.time };
				next.group ??= r.group.slice();
				next.key ??= r.key;
				next.bpm ??= r.bpm;
			}
			const first = ms[a];
			ms.splice(a, b - a + 1);
			if (!ms.length) ms.push({ ...first, id: newId(), events: [], tempos: undefined });
			this.ensureRoomForSpill();
			const at = Math.min(a, ms.length - 1);
			const leaf = leaves(this.track).find((l) => l.measureIndex === at);
			this.anchor = null;
			this.cursor = { measure: at, id: a === at && leaf ? leaf.event.id : null };
		});
	}

	// ───────────── clipboard ─────────────

	/**
	 * Copies the selection. Inside one tuplet: those notes. Otherwise whole top-level events, so a tuplet that is
	 * partly selected comes whole, and a selection across barlines keeps its tuplets.
	 */
	copy() {
		const ids = this.selectedIds();
		if (!ids.length) return;
		const r = siblingRange(this.track, ids);
		this.clipboard = (r?.parents.length ? r.container.slice(r.start, r.end + 1) : this.topLevelSpan(ids)).map((e) => structuredClone(e));
		this.message = `Copied ${this.clipboard.length} ${this.clipboard.length === 1 ? 'item' : 'items'}`;
		this.emit();
	}

	/** The top-level events holding these leaves, in order. */
	private topLevelSpan(ids: string[]): ScoreEvent[] {
		const out: ScoreEvent[] = [];
		for (const id of ids) {
			const loc = locate(this.track, id);
			if (!loc) continue;
			const top = loc.parents[0] ?? loc.event;
			if (!out.includes(top)) out.push(top);
		}
		return out;
	}

	/**
	 * Pastes over the selection, in place, as other notation programs do: the clipboard starts where the
	 * selection starts and nothing after moves. Shorter than the selection, the rest of it becomes rests; longer,
	 * it writes over what follows, across barlines. A tuplet partly selected is pasted over whole. The cursor
	 * then goes just past the pasted music, so pasting again repeats it. At the append position it is added there.
	 */
	paste() {
		if (!this.clipboard.length) return;
		const ids = this.selectedIds();
		const r = ids.length ? siblingRange(this.track, ids) : null;
		if (r?.parents.length) {
			this.fail('Select whole tuplets, or notes outside them, to paste over');
			return;
		}
		this.edit(() => {
			const clip = this.clipboard.map((e) => cloneWithNewIds(e));
			if (!ids.length) {
				for (const e of clip) this.append(e);
				this.ensureRoomForSpill();
				return;
			}
			const span = this.topLevelSpan(ids);
			const m0 = locate(this.track, span[0].id)!.measureIndex;
			const after: { e?: ScoreEvent } = {};
			this.reflow(m0, (items) => {
				const a = items.findIndex((it) => it.e === span[0]);
				const b = items.findIndex((it) => it.e === span[span.length - 1]);
				const was = sum(items.slice(a, b + 1).map((it) => it.len));
				const pasted = clip.map(item);
				const now = sum(pasted.map((it) => it.len));
				items.splice(a, b - a + 1, ...pasted);
				let i = a + pasted.length;
				if (lt(now, was)) {
					const rests = restsFor(sub(was, now)).map(item);
					items.splice(i, 0, ...rests);
				} else if (gt(now, was)) {
					let left = sub(now, was);
					while (gt(left, ZERO) && i < items.length) {
						const it = items[i];
						if (lte(it.len, left)) {
							items.splice(i, 1);
							left = sub(left, it.len);
							continue;
						}
						if (it.e.kind === 'tuplet') throw new Error('That would paste into part of a tuplet');
						const rem = restsFor(sub(it.len, left)).map(item);
						items.splice(i, 1, ...rem);
						i += rem.length;
						left = ZERO;
					}
				}
				after.e = items[a + pasted.length]?.e;
				return i;
			});
			this.ensureRoomForSpill();
			const nextLeaf = after.e && leavesOf(after.e)[0];
			const at = nextLeaf && locate(this.track, nextLeaf.id);
			this.anchor = null;
			if (at) this.cursor = { measure: at.measureIndex, id: nextLeaf.id };
			else {
				// The paste reached the end of the song: the append position after it.
				let mi = this.track.measures.length - 1;
				while (mi > 0 && !this.track.measures[mi].events.length) mi--;
				this.cursor = { measure: mi, id: null };
			}
		});
	}

	// ───────────── transpose and tuning ─────────────

	private scopeEvents(): ScoreEvent[] {
		const ids = this.selectedIds();
		if (ids.length > 1) return this.selectedLeaves();
		return this.track.measures.flatMap((m: Measure) => m.events);
	}

	/**
	 * Transposes the selection (or the whole track) by half steps. The tab follows: each note keeps its string
	 * when it can, so shapes slide along the neck. Notes the tuning can't reach are written anyway, red on Tab.
	 */
	transpose(semitones: number) {
		this.edit(() => {
			const ev = this.scopeEvents();
			transposePitches(ev, semitones, this.tuning, this.settings.maxFret);
			this.flagRange([...walk(ev)].filter((e): e is NoteEvent => e.kind === 'note'));
		});
	}

	/** Makes the instrument a drum part (see drums.ts), or a guitar in standard tuning. The notes keep their pitches. */
	setInstrumentType(type: 'drums' | 'pitched') {
		if ((type === 'drums') === isDrumTuning(this.tuning)) return;
		this.edit(() => {
			this.applyTuning(type === 'drums' ? DRUMS_TUNING : DEFAULT_TUNING);
			// A part still called what new parts are called takes the new kind's name (one undo reverses both).
			const t = this.track;
			if (type === 'drums' && /^(Guitar|Instrument \d+)$/.test(t.name)) t.name = 'Drums';
			else if (type === 'pitched' && t.name === 'Drums') t.name = 'Guitar';
		});
	}

	/** A new tuning for the instrument. The notes keep their pitches; the tab is re-fingered to match. */
	setTuning(def: TuningDef) {
		this.edit(() => this.applyTuning(def));
	}

	private applyTuning(def: TuningDef) {
		const from = this.tuning;
		const events = this.track.measures.flatMap((m) => m.events);
		retargetPitches(events, from, def, 0, this.settings.maxFret);
		const i = this.score.tunings.findIndex((t) => t.id === def.id);
		if (i >= 0) this.score.tunings[i] = structuredClone(def);
		else this.score.tunings.push(structuredClone(def));
		this.track.tuning = def.id;
		// Drop tunings no track uses any more.
		this.score.tunings = this.score.tunings.filter((t) => this.score.tracks.some((tr) => tr.tuning === t.id));
		this.flagRange([...walk(events)].filter((e): e is NoteEvent => e.kind === 'note'));
	}

	// ───────────── recording ─────────────

	/** First measure holding notes from a take, or -1. */
	takeStart(takeId: string): number {
		return this.track.measures.findIndex((m) => [...walk(m.events)].some((e) => e.kind === 'note' && e.take === takeId));
	}

	/** Take ids of the selected notes. */
	selectedTakes(): string[] {
		const ids = new Set<string>();
		for (const e of this.selectedLeaves()) if (e.kind === 'note' && e.take) ids.add(e.take);
		return [...ids];
	}

	/**
	 * Writes a rendered take into the score. 'overwrite' replaces measures from `start`;
	 * 'merge' inserts the new measures at `start`, moving later measures along.
	 * With `replaceTake`, notes from that earlier render are turned into rests first (Re-render).
	 */
	commitRender(r: RenderResult, start: number, mode: 'overwrite' | 'merge', replaceTake?: string): boolean {
		return this.edit(() => {
			const ms = this.track.measures;
			if (replaceTake) {
				for (const m of ms)
					for (const e of walk(m.events))
						if (e.kind === 'note' && e.take === replaceTake) {
							const loc = locate(this.track, e.id)!;
							loc.container[loc.index] = { kind: 'rest', id: e.id, dur: e.dur };
						}
			}
			const before = this.resolved();
			if (mode === 'merge') {
				const fresh = r.measures.map((events) => newMeasure(events));
				if (start < ms.length) {
					// Keep the meter of the measures that move along.
					const moved = ms[start];
					if (!moved.time) moved.time = { ...before[start].time };
					if (!moved.group) moved.group = before[start].group.slice();
				}
				ms.splice(start, 0, ...fresh);
			} else {
				r.measures.forEach((events, i) => {
					const idx = start + i;
					while (ms.length <= idx) ms.push(newMeasure());
					ms[idx].events = events;
				});
			}
			// Measures beyond the old end inherit; make sure their meter matches what was rendered.
			const after = this.resolved();
			r.meters.forEach((mt, i) => {
				const idx = start + i;
				const res = after[idx];
				if (!res) return;
				if (res.time.num !== mt.time.num || res.time.den !== mt.time.den) ms[idx].time = { ...mt.time };
				if (res.group.join('+') !== mt.group.join('+')) ms[idx].group = mt.group.slice();
			});
			const first = leaves(this.track).find((l) => l.measureIndex === start);
			this.anchor = null;
			this.cursor = first ? { measure: start, id: first.event.id } : { measure: start, id: null };
		});
	}
}

/** Where letter entry starts with no note before it: the A below middle C (guitar), E2 (bass), the snare (drums). */
function startMidi(kind: TuningDef['kind']): number {
	return kind === 'bass' ? 40 : kind === 'drums' ? 38 : 57;
}
