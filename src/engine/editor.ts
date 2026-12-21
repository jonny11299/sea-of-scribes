import { type Fraction, frac, isZero, eq, add, sub, gt, gte, lt, lte, sum, ZERO } from './fraction';
import { shorter, longer, toggleDot, isDotted, decomposeRests } from './durations';
import {
	type Score,
	type ScoreEvent,
	type NoteEvent,
	type Pitch,
	type Track,
	type Measure,
	measure as newMeasure,
	newId,
	trackTuning,
	cloneWithNewIds
} from './model';
import { layoutTrack, spaceLeft, realLength, type TrackLayout } from './layout';
import { type ResolvedMeasure, parseMeterEntry, resolveMeasures, rotateGrouping } from './meter';
import { type Letter, letterToMidi, scaleStep, parseKey, halfStepSpelling } from './pitch';
import { applyTuplet, parseTupletEntry } from './tuplets';
import { locate, leaves, siblingRange, type Leaf } from './tree';
import { type Item, item, flatten, growInto, pack } from './reflow';
import { fingerChord, runFinger, pitchOf, refingerPitch, MAX_FRET, transposeShapes, transposePitches, retargetPitches } from './fingering';
import { openStrings, type TuningDef } from './tunings';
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

	constructor(score: Score) {
		this.score = score;
		const first = leaves(this.track)[0];
		this.cursor = first ? { measure: first.measureIndex, id: first.event.id } : { measure: 0, id: null };
	}

	// ───────────── state access ─────────────

	get track(): Track {
		return this.score.tracks[0];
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

	// ───────────── undo machinery ─────────────

	private snapshot(): Snapshot {
		return {
			score: structuredClone(this.score),
			cursor: { ...this.cursor },
			anchor: this.anchor,
			string: this.string
		};
	}

	private restore(s: Snapshot) {
		this.score = s.score;
		this.cursor = s.cursor;
		this.anchor = s.anchor;
		this.string = s.string;
	}

	/** Runs an edit atomically: undoable, rolled back on error. Returns false on error. */
	edit(fn: () => void): boolean {
		const before = this.snapshot();
		this.message = null;
		try {
			fn();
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

	toXml(): string {
		return writeScore(this.score);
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

	clearRange() {
		if (this.anchor) this.move(() => (this.anchor = null));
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
			const prevMidi = prev ? pitchOf(t, prev.pitches[0]) : t.kind === 'bass' ? 40 : 57;
			const key = this.resolved()[this.cursor.measure]?.key ?? 0;
			const midi = letterToMidi(letter, key, prevMidi);
			f = this.fingerAt(midi, this.cursor.id);
			if (!f) throw new Error(`${letter} is out of range for this tuning`);
			this.writePitches(f);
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
				if (!f) throw new Error('That pitch is out of range for this tuning');
				this.writePitches(f);
			} else if (view === 'tab') this.writePitches([{ str: this.string, fret: 0 }]);
			else {
				const prev = this.previousNote();
				this.writePitches(prev ? prev.pitches.map((p) => ({ str: p.str, fret: p.fret })) : [this.defaultPitch()]);
			}
		}) && this.soundNote();
	}

	private defaultPitch(): Pitch {
		const t = this.tuning;
		const f = fingerChord([t.kind === 'bass' ? 40 : 57], t)!;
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
					if (!r) throw new Error('That pitch is out of range for this tuning');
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
	 * Changes the value of the selected notes. A single note that grows writes over what follows it,
	 * as MuseScore does; past the barline it carries on as tied notes in the next measure.
	 */
	private resizeSelected(f: (d: Fraction) => Fraction) {
		const sel = this.selectedLeaves();
		if (sel.length === 1) {
			const e = sel[0];
			const dur = f(e.dur);
			if (!gt(dur, e.dur)) this.mapSelected((x) => (x.dur = dur));
			else
				this.edit(() => {
					this.growOver(e.id, dur);
					this.ensureRoomForSpill();
				});
		} else this.mapSelected((e) => (e.dur = f(e.dur)));
		const cur = this.cursorEvent();
		if (cur) this.entryDur = cur.dur;
	}

	/** Lengthens an event and removes (or trims to rests) whatever it now covers. */
	private growOver(id: string, dur: Fraction) {
		const loc = locate(this.track, id);
		if (!loc || loc.event.kind === 'tuplet') return;
		const e = loc.event;
		if (loc.parents.length) {
			// Inside a tuplet the tuplet's length would change; keep the plain behaviour.
			e.dur = dur;
			return;
		}
		this.reflow(loc.measureIndex, (items) => {
			const a = items.findIndex((it) => it.e === e);
			const old = items[a].len;
			e.dur = dur;
			items[a] = item(e);
			return growInto(items, a + 1, sub(items[a].len, old));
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
		this.edit(() => {
			const [, b] = this.selectedMeasures();
			this.track.measures.splice(b + 1, 0, newMeasure());
			this.cursor = { measure: b + 1, id: null };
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

	copy() {
		const ids = this.selectedIds();
		if (!ids.length) return;
		const r = siblingRange(this.track, ids);
		this.clipboard = r
			? r.container.slice(r.start, r.end + 1).map((e) => structuredClone(e))
			: this.selectedLeaves().map((e) => structuredClone(e));
		this.message = `Copied ${this.clipboard.length} ${this.clipboard.length === 1 ? 'item' : 'items'}`;
		this.emit();
	}

	/** Pastes before the cursor note, or at the append position. */
	paste() {
		if (!this.clipboard.length) return;
		this.edit(() => {
			const items = this.clipboard.map((e) => cloneWithNewIds(e));
			if (this.cursor.id) {
				const loc = locate(this.track, this.cursor.id)!;
				loc.container.splice(loc.index, 0, ...items);
			} else for (const e of items) this.append(e);
			this.ensureRoomForSpill();
		});
	}

	// ───────────── transpose and tuning ─────────────

	private scopeEvents(): ScoreEvent[] {
		const ids = this.selectedIds();
		if (ids.length > 1) return this.selectedLeaves();
		return this.track.measures.flatMap((m: Measure) => m.events);
	}

	/** Transposes the selection (or the whole track) keeping shapes or keeping pitches playable. */
	transpose(semitones: number, mode: 'shapes' | 'pitches') {
		this.edit(() => {
			const ev = this.scopeEvents();
			if (mode === 'shapes') transposeShapes(ev, semitones, this.settings.maxFret);
			else transposePitches(ev, semitones, this.tuning, this.settings.maxFret);
		});
	}

	/** Picks up a different instrument. keep 'frets' leaves fingerings; 'pitches' re-fingers to keep the sound. */
	setTuning(def: TuningDef, keep: 'frets' | 'pitches') {
		this.edit(() => {
			const from = this.tuning;
			if (keep === 'pitches')
				retargetPitches(this.track.measures.flatMap((m) => m.events), from, def, 0, this.settings.maxFret);
			const i = this.score.tunings.findIndex((t) => t.id === def.id);
			if (i >= 0) this.score.tunings[i] = structuredClone(def);
			else this.score.tunings.push(structuredClone(def));
			this.track.tuning = def.id;
			// Drop tunings no track uses any more.
			this.score.tunings = this.score.tunings.filter((t) => this.score.tracks.some((tr) => tr.tuning === t.id));
		});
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
