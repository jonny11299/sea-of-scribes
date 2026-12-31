/**
 * The Record tab's live state: the arrangement (clips of takes, lanes, the audio lane), what's selected, the
 * playhead, zoom and grid, its own undo, and its own playback and recording (the score plays through alphaTab; the
 * top bar's transport drives whichever one is running, see actions.ts).
 * Takes live in the shared `takes` map and are saved as takes/<id>.xml; the arrangement as arrangement.xml.
 */
import { app, editor, say, takes } from '../state.svelte';
import { audio } from '../../audio/context';
import { decode } from '../../audio/samples';
import { peaks } from '../../audio/aiff';
import { engineForTrack } from '../synth/synth.svelte';
import { onNote, mapMustang, type NoteMsg } from '../midi';
import { clickAt, ctxTimeFor } from '../recorder';
import { clickPattern, type ClickLevel } from '../../engine/click';
import { toNumber } from '../../engine/fraction';
import type { ResolvedMeasure } from '../../engine/meter';
import type { Engine } from '../../audio/engine';
import { type Take, type TakeNote, takeId } from '../../engine/take';
import { trackTuning } from '../../engine/model';
import { openStrings, findPreset, DEFAULT_TUNING, type TuningDef } from '../../engine/tunings';
import { fingerChord } from '../../engine/fingering';
import { timeline, qToSec, secToQ, bpmAt, measureAt, type Timeline, type TimelineMeasure } from '../../engine/timeline';
import { readMidiFile, hasTiming, midiBpmAt, type MidiFile } from '../../engine/midifile';
import { fileMeasures, takeFromMidi, type ImportTiming } from '../../engine/midiImport';
import {
	clipFor,
	clipEnd,
	clipNotes,
	splitClip,
	duplicateClip,
	copyClip,
	setNative,
	emptyArrangement,
	laneOf,
	readArrangement,
	writeArrangement,
	type Arrangement,
	type Clip
} from '../../engine/arrangement';

export type GridMode = 'adaptive' | 'fixed';
export type Adaptive = 'widest' | 'wide' | 'medium' | 'narrow' | 'narrowest';
/** Fixed grid sizes: a number of bars (negative) or a note value in quarters. 0 is Off. */
export const FIXED: { id: number; label: string }[] = [
	{ id: -8, label: '8 Bars' },
	{ id: -4, label: '4 Bars' },
	{ id: -2, label: '2 Bars' },
	{ id: -1, label: '1 Bar' },
	{ id: 2, label: '1/2' },
	{ id: 1, label: '1/4' },
	{ id: 0.5, label: '1/8' },
	{ id: 0.25, label: '1/16' },
	{ id: 0.125, label: '1/32' },
	{ id: 0, label: 'Off' }
];
/** Adaptive grid: the narrowest a grid cell may get on screen, in px. */
export const ADAPTIVE: { id: Adaptive; label: string; px: number }[] = [
	{ id: 'widest', label: 'Widest', px: 96 },
	{ id: 'wide', label: 'Wide', px: 56 },
	{ id: 'medium', label: 'Medium', px: 32 },
	{ id: 'narrow', label: 'Narrow', px: 18 },
	{ id: 'narrowest', label: 'Narrowest', px: 9 }
];

export const rec = $state({
	arrangement: emptyArrangement() as Arrangement,
	/** Bumped on every change, for anything drawn from the takes (a plain Map). */
	rev: 0,
	selected: null as string | null,
	/** Where playback and recording start (song quarters). */
	playhead: 0,
	/** Where the sound is while playing. */
	position: 0,
	pxPerQ: 28,
	follow: true,
	grid: { mode: 'adaptive' as GridMode, adaptive: 'narrow' as Adaptive, fixed: 1, triplet: false },
	/** The lane last clicked: where Paste puts a clip. */
	lane: null as string | null,
	/** A clip has been copied (Paste is possible). */
	copied: false,
	/** The lane recording goes into (an instrument id); null: the instrument being edited. */
	armed: null as string | null,
	playing: false,
	recording: false as false | 'count-in' | 'recording',
	/** A MIDI file waiting for the tempo question. */
	importing: null as null | { name: string; file: MidiFile; lane: string; at: number; fileBpm: number; songBpm: number },
	/** The score's playback position (song quarters) while alphaTab plays it, so the Record tab can show it. */
	scoreAt: null as number | null,
	/** The audio lane's waveform. */
	audioPeaks: [] as { min: number; max: number }[],
	audioSeconds: 0,
	canUndo: false,
	canRedo: false
});

// ---- the song's timeline (rebuilt when the score changes) ----

let tlCache: { rev: number; tl: Timeline } | null = null;
export function songTimeline(): Timeline {
	if (!tlCache || tlCache.rev !== app.rev) tlCache = { rev: app.rev, tl: timeline(editor().resolved(), 256) };
	return tlCache.tl;
}

/** Where the song ends on the Record tab: past the score, the clips and the audio, with room to add more. */
export function songEnd(): number {
	const tl = songTimeline();
	const written = tl.measures.filter((m) => m.written).at(-1);
	let end = written ? written.q + written.len : 16;
	for (const c of rec.arrangement.clips) end = Math.max(end, clipEnd(c));
	const a = rec.arrangement.audio;
	if (a) end = Math.max(end, secToQ(tl, a.offset + rec.audioSeconds));
	return end + 16;
}

// ---- takes and pitches ----

export const takeOf = (c: Clip): Take | undefined => takes.get(c.take)?.take;

function tuningOf(id: string): TuningDef {
	return editor().score.tunings.find((t) => t.id === id) ?? findPreset(id) ?? DEFAULT_TUNING;
}
/** A take note's MIDI pitch, under the tuning it was played in. */
export function pitchFn(take: Take) {
	const open = openStrings(tuningOf(take.tuning));
	return (n: TakeNote) => (open[n.str] ?? 0) + n.fret;
}
export const notesOf = (c: Clip) => {
	const t = takeOf(c);
	return t ? clipNotes(c, t, pitchFn(t)) : [];
};

/** A clip's name: the take's (an imported file's), or when it was recorded. */
export const clipName = (c: Clip) => {
	const t = takeOf(c);
	return t?.name ?? (t ? `Take ${t.id.slice(5, 16).replace('T', ' ').replace(/-(\d\d)$/, ':$1')}` : 'Missing take');
};

// ---- undo ----

const undoStack: string[] = [];
const redoStack: string[] = [];
const snapshot = () => JSON.stringify(rec.arrangement);
function changedArrangement() {
	rec.rev++;
	rec.canUndo = undoStack.length > 0;
	rec.canRedo = redoStack.length > 0;
	const ed = editor();
	if (!ed.dirty) {
		ed.dirty = true;
		app.rev++;
	}
}
/** Runs an arrangement edit as one undo step. */
export function change(fn: (a: Arrangement) => void) {
	undoStack.push(snapshot());
	if (undoStack.length > 200) undoStack.shift();
	redoStack.length = 0;
	fn(rec.arrangement);
	changedArrangement();
}
/** For drags: one undo step for the whole drag (begin), then changes without a step each. */
export function beginDrag() {
	undoStack.push(snapshot());
	redoStack.length = 0;
}
export function dragTo(fn: (a: Arrangement) => void) {
	fn(rec.arrangement);
	changedArrangement();
}
export function undo() {
	const s = undoStack.pop();
	if (!s) return;
	redoStack.push(snapshot());
	rec.arrangement = JSON.parse(s);
	changedArrangement();
}
export function redo() {
	const s = redoStack.pop();
	if (!s) return;
	undoStack.push(snapshot());
	rec.arrangement = JSON.parse(s);
	changedArrangement();
}

// ---- clip edits ----

const selectedClip = () => rec.arrangement.clips.find((c) => c.id === rec.selected) ?? null;

/** Cuts the selected clip at the playhead. */
export const splitSelected = () => splitAt(rec.selected, rec.playhead);

/** Cuts a clip in two at song position `q`; the second part is selected. */
export function splitAt(id: string | null, q: number) {
	const c = rec.arrangement.clips.find((x) => x.id === id);
	const parts = c && splitClip(c, q);
	if (!c || !parts) return say(c ? 'Put the playhead inside the clip to cut it there' : 'Select a clip to split');
	change((a) => a.clips.splice(a.clips.indexOf(a.clips.find((x) => x.id === c.id)!), 1, ...parts));
	rec.selected = parts[1].id;
}

export function duplicateSelected() {
	const c = selectedClip();
	if (!c) return;
	const copy = duplicateClip(c);
	change((a) => a.clips.push(copy));
	rec.selected = copy.id;
}

export function deleteSelected() {
	const id = rec.selected;
	if (!id) return;
	change((a) => (a.clips = a.clips.filter((c) => c.id !== id)));
	rec.selected = null;
}

// A copied clip, for Paste (the take it plays is shared, not copied).
let clipboard: Clip | null = null;

export function copySelected() {
	const c = selectedClip();
	if (!c) return say('Select a clip to copy');
	clipboard = { ...c };
	rec.copied = true;
}

export function cutSelected() {
	if (!selectedClip()) return say('Select a clip to cut');
	copySelected();
	deleteSelected();
}

/** Pastes the copied clip at the playhead, in the lane last clicked (or its own); the playhead moves to its end. */
export function paste() {
	if (!clipboard) return say('Copy a clip first');
	const lane = rec.lane && editor().score.tracks.some((t) => t.id === rec.lane) ? rec.lane : clipboard.lane;
	const c = copyClip(clipboard, rec.playhead, lane);
	change((a) => a.clips.push(c));
	rec.selected = c.id;
	rec.playhead = clipEnd(c);
	if (!rec.playing) rec.position = rec.playhead;
}

/** The selected clip's Native BPM (null clears it). */
export function setClipNative(id: string, native: number | null) {
	const c = rec.arrangement.clips.find((x) => x.id === id);
	const t = c && takeOf(c);
	if (!c || !t) return;
	change((a) => {
		const i = a.clips.findIndex((x) => x.id === id);
		if (i >= 0) a.clips[i] = setNative(a.clips[i], t, native);
	});
}

export function setLane(id: string, s: Partial<{ offsetMs: number; mute: boolean }>) {
	change((a) => (a.lanes[id] = { ...laneOf(a, id), ...s }));
}

// ---- the grid ----

/** The grid step at a place, in quarters: a note value, or a number of bars (that measure's length × n). 0: none. */
export function gridStep(q: number): number {
	const g = rec.grid;
	const m = measureAt(songTimeline(), q);
	const third = g.triplet ? 2 / 3 : 1;
	if (g.mode === 'fixed') return g.fixed === 0 ? 0 : g.fixed < 0 ? -g.fixed * m.len : g.fixed * third;
	const min = ADAPTIVE.find((x) => x.id === g.adaptive)!.px / rec.pxPerQ;
	for (const s of [0.125, 0.25, 0.5, 1, 2]) if (s * third >= min) return s * third;
	for (const bars of [1, 2, 4, 8, 16, 32]) if (bars * m.len >= min) return bars * m.len;
	return 64 * m.len;
}

/** The nearest grid line to `q` (counted from its measure's start; bars from the song's start). */
export function snap(q: number): number {
	const step = gridStep(q);
	if (!step) return Math.max(0, q);
	const tl = songTimeline();
	const m = measureAt(tl, q);
	if (step >= m.len - 1e-9) {
		const bars = Math.round(step / m.len);
		const near = tl.measures.reduce((best, x) => (x.index % bars === 0 && Math.abs(x.q - q) < Math.abs(best.q - q) ? x : best), tl.measures[0]);
		return near.q;
	}
	return Math.max(0, m.q + Math.round((q - m.q) / step) * step);
}

// ---- MIDI files ----

/** A MIDI file dropped on a lane at `at`: asks about its tempo when it has one of its own. */
export async function importMidi(file: File, lane: string, at: number) {
	let f: MidiFile;
	try {
		f = readMidiFile(new Uint8Array(await file.arrayBuffer()));
	} catch (e) {
		return say(`Can't read ${file.name}: ${e instanceof Error ? e.message : e}`);
	}
	if (!f.notes.length) return say(`${file.name} has no notes`);
	const name = file.name.replace(/\.(midi?|smf|kar)$/i, '');
	const songBpm = bpmAt(songTimeline(), at);
	const fileBpm = midiBpmAt(f, 0);
	const meterDiffers = f.meters.length > 0 && (() => {
		const m = measureAt(songTimeline(), at).time;
		return f.meters[0].num !== m.num || f.meters[0].den !== m.den;
	})();
	if (hasTiming(f) && (Math.abs(fileBpm - songBpm) > 0.01 || f.tempos.length > 1 || f.meters.length > 1 || meterDiffers))
		rec.importing = { name, file: f, lane, at, fileBpm, songBpm };
	else finishImport('no', { name, file: f, lane, at, fileBpm, songBpm });
}

/** The answer to the tempo question (see midiImport.ts); null cancels. */
export function finishImport(timing: ImportTiming | null, job = rec.importing) {
	rec.importing = null;
	if (!job || !timing) return;
	let at = job.at;
	if (timing !== 'no') {
		// The song takes the file's meters and tempos from the measure it was dropped on (the clip starts there), and
		// with "everywhere" its opening tempo before that too.
		const m = measureAt(songTimeline(), at);
		at = m.q;
		editor().applyTiming(m.index, fileMeasures(job.file), timing === 'everywhere');
		tlCache = null;
	}
	const take = takeFromMidi(job.file, { id: takeId(), name: job.name, timing: 'song', tl: songTimeline(), at });
	// Ids are by the second: two files dropped together need two.
	while (takes.has(take.id)) take.id += 'b';
	takes.set(take.id, { take, saved: false });
	const clip = clipFor(take, job.lane, at);
	change((a) => a.clips.push(clip));
	rec.selected = clip.id;
	say(
		`${job.name}: ${take.notes.length} notes${timing === 'everywhere' ? ', the whole song now has its tempo' : timing === 'here' ? `, the song has its tempo from bar ${measureAt(songTimeline(), at).index + 1}` : ', at the song\u2019s tempo'}`
	);
}

// ---- the audio lane ----

let audioFile: { name: string; bytes: Uint8Array } | null = null;
let audioBuffer: AudioBuffer | null = null;

async function useAudio(name: string, bytes: Uint8Array) {
	const s = await decode(bytes.slice().buffer);
	audioBuffer = new AudioBuffer({ numberOfChannels: s.channels.length, length: s.channels[0].length, sampleRate: s.sampleRate });
	s.channels.forEach((ch, i) => audioBuffer!.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
	audioFile = { name, bytes };
	rec.audioSeconds = audioBuffer.duration;
	rec.audioPeaks = peaks(s.channels, Math.min(4000, Math.ceil(audioBuffer.duration * 20)));
}

/** An audio file to play the parts against: the backbone of the song. */
export async function loadAudioFile(file: File) {
	try {
		const bytes = new Uint8Array(await file.arrayBuffer());
		const src = `audio-${file.name.replace(/[^\w.-]+/g, '_')}`;
		await useAudio(src, bytes);
		change((a) => (a.audio = { src, name: file.name.replace(/\.\w+$/, ''), offset: a.audio?.offset ?? 0, gainDb: a.audio?.gainDb ?? 0, mute: false }));
	} catch (e) {
		say(`Can't play ${file.name}: ${e instanceof Error ? e.message : e}`);
	}
}

export function removeAudio() {
	change((a) => (a.audio = null));
	audioBuffer = null;
	audioFile = null;
	rec.audioPeaks = [];
	rec.audioSeconds = 0;
}

// ---- saving and opening ----

const laneIds = () => editor().score.tracks.map((t) => t.id);

/** arrangement.xml and the audio lane's file, for saving with the song (null when there's nothing to keep). */
export function arrangementFiles(): { text: string; audio: { name: string; bytes: Uint8Array } | null } | null {
	const a = rec.arrangement;
	if (!a.clips.length && !a.audio && !Object.keys(a.lanes).length) return null;
	return { text: writeArrangement(a, laneIds()), audio: a.audio && audioFile ? { name: a.audio.src, bytes: audioFile.bytes } : null };
}

/** Starts the Record tab over for the song now in the editor: from its arrangement.xml, or empty. */
export async function loadArrangement(text?: string, sounds: { name: string; bytes: Uint8Array }[] = []) {
	stop();
	undoStack.length = 0;
	redoStack.length = 0;
	Object.assign(rec, { selected: null, playhead: 0, position: 0, armed: null, lane: null, importing: null, audioPeaks: [], audioSeconds: 0 });
	audioBuffer = null;
	audioFile = null;
	tlCache = null;
	rec.arrangement = emptyArrangement();
	if (text) {
		try {
			rec.arrangement = readArrangement(text, laneIds());
		} catch (e) {
			say(`arrangement.xml could not be read: ${e instanceof Error ? e.message : e}`);
		}
		const a = rec.arrangement.audio;
		const f = a && sounds.find((s) => s.name === a.src);
		if (a && f) await useAudio(a.src, f.bytes).catch(() => say(`The audio file ${a.name} could not be played`));
		else if (a) say(`The audio file ${a.src} is missing`);
	}
	rec.rev++;
	rec.canUndo = rec.canRedo = false;
}

// ---- playback ----

interface Run {
	t0: number;
	startSec: number;
	timer: number;
	frame: number;
	events: { time: number; on: boolean; engine: Engine; pitch: number; vel: number }[];
	next: number;
	clicks: { time: number; level: ClickLevel }[];
	nextClick: number;
	engines: Set<Engine>;
	source: AudioBufferSourceNode | null;
	endSec: number;
}
let run: Run | null = null;

/** The lanes' notes from `startSec` on, as note-ons and note-offs in song seconds (each lane's offset applied). */
function noteEvents(tl: Timeline, startSec: number, except?: string) {
	const out: Run['events'] = [];
	const tracks = editor().score.tracks;
	for (const c of rec.arrangement.clips) {
		const lane = laneOf(rec.arrangement, c.lane);
		if (lane.mute || c.lane === except || !tracks.some((t) => t.id === c.lane)) continue;
		const engine = engineForTrack(c.lane);
		for (const n of notesOf(c)) {
			const on = qToSec(tl, n.q) + lane.offsetMs / 1000;
			const off = qToSec(tl, n.q + n.len) + lane.offsetMs / 1000;
			if (on < startSec - 1e-6) continue;
			out.push({ time: on, on: true, engine, pitch: n.pitch, vel: n.vel }, { time: off, on: false, engine, pitch: n.pitch, vel: 0 });
		}
	}
	return out.sort((a, b) => a.time - b.time || Number(a.on) - Number(b.on));
}

/** A measure's clicks, in quarters from its start: the bar, each group's start (when accented), the pulses. */
const measureClicks = (m: { time: TimelineMeasure['time']; group: number[] }) =>
	clickPattern({ time: m.time, group: m.group } as ResolvedMeasure, app.settings.accentGroups).map((c) => ({ q: toNumber(c.at) * 4, level: c.level }));

/** Clicks from `fromSec` to `toSec`: the song's pulses, each measure's first and (accented) each group's marked. */
function clickTimes(tl: Timeline, fromSec: number, toSec: number) {
	const out: Run['clicks'] = [];
	for (const m of tl.measures) {
		if (m.sec > toSec) break;
		for (const c of measureClicks(m)) {
			const t = qToSec(tl, m.q + c.q);
			if (t >= fromSec - 1e-6 && t <= toSec) out.push({ time: t, level: c.level });
		}
	}
	return out;
}

/** Plays the arrangement from the playhead (with `countIn` measures of clicks first when recording). */
function start(countIn = 0, except?: string) {
	stop();
	const ctx = audio();
	const tl = songTimeline();
	const startSec = qToSec(tl, rec.playhead);
	const m = measureAt(tl, rec.playhead);
	const preRoll = countIn * ((m.len * 60) / bpmAt(tl, m.q));
	const t0 = ctx.currentTime + 0.12 + preRoll;
	const endSec = qToSec(tl, songEnd());
	const r: Run = {
		t0,
		startSec,
		timer: 0,
		frame: 0,
		events: noteEvents(tl, startSec, except),
		next: 0,
		clicks: clickTimes(tl, startSec, endSec),
		nextClick: 0,
		engines: new Set(),
		source: null,
		endSec
	};
	// Count-in clicks: always heard, the song's meter at the playhead.
	for (let i = 0; i < countIn; i++) for (const c of measureClicks(m)) clickAt(t0 - preRoll + (i * m.len + c.q) * (60 / bpmAt(tl, m.q)), c.level, app.settings.metronomeVolume);
	const a = rec.arrangement.audio;
	if (a && audioBuffer && !a.mute) {
		const into = startSec - a.offset;
		if (into < audioBuffer.duration) {
			const src = new AudioBufferSourceNode(ctx, { buffer: audioBuffer });
			src.connect(new GainNode(ctx, { gain: Math.pow(10, a.gainDb / 20) })).connect(ctx.destination);
			src.start(t0 + Math.max(0, -into), Math.max(0, into));
			r.source = src;
		}
	}
	const at = (sec: number) => r.t0 + sec - r.startSec;
	const tick = () => {
		const horizon = ctx.currentTime + 0.25;
		while (r.next < r.events.length && at(r.events[r.next].time) < horizon) {
			const e = r.events[r.next++];
			r.engines.add(e.engine);
			if (e.on) e.engine.noteOn(e.pitch, e.vel, at(e.time));
			else e.engine.noteOff(e.pitch, at(e.time));
		}
		while (r.nextClick < r.clicks.length && at(r.clicks[r.nextClick].time) < horizon) {
			const k = r.clicks[r.nextClick++];
			if (app.settings.metronome) clickAt(at(k.time), k.level, app.settings.metronomeVolume);
		}
		if (ctx.currentTime - r.t0 + r.startSec > r.endSec) stop();
	};
	const frame = () => {
		if (run !== r) return;
		const now = ctx.currentTime;
		if (rec.recording === 'count-in' && now >= r.t0) rec.recording = 'recording';
		rec.position = now < r.t0 ? rec.playhead : secToQ(tl, r.startSec + now - r.t0);
		r.frame = requestAnimationFrame(frame);
	};
	run = r;
	rec.playing = true;
	rec.position = rec.playhead;
	tick();
	r.timer = window.setInterval(tick, 40);
	r.frame = requestAnimationFrame(frame);
	return r;
}

export function play() {
	if (rec.recording) return;
	start();
}

export function stop(): void {
	if (rec.recording) return stopRecording();
	const r = run;
	run = null;
	rec.playing = false;
	if (!r) return;
	clearInterval(r.timer);
	cancelAnimationFrame(r.frame);
	for (const e of r.engines) e.releaseAll();
	try {
		r.source?.stop();
	} catch {
		/* not started */
	}
	rec.position = rec.playhead;
}

export const togglePlay = () => (rec.playing ? stop() : play());

// ---- recording ----

/** The lane recording goes into: the armed one, or the instrument being edited. */
export const armedLane = () => (rec.armed && editor().score.tracks.some((t) => t.id === rec.armed) ? rec.armed : editor().track.id);

type RecNote = TakeNote & { pitch: number; mapped: boolean; channel: number };
interface Rec {
	lane: string;
	run: Run;
	startQ: number;
	notes: RecNote[];
	open: Map<number, RecNote>;
	unsub: () => void;
}
let taking: Rec | null = null;

/** Records MIDI into the armed lane from the playhead, the other lanes and the audio playing along. */
export function record() {
	if (rec.recording) return stopRecording();
	const lane = armedLane();
	const r = start(app.settings.countIn, lane);
	const tl = songTimeline();
	const startQ = rec.playhead;
	const notes: Rec['notes'] = [];
	const open: Rec['open'] = new Map();
	// A Mustang's last strum on each string, for hammer-ons and pull-offs.
	const lastVel = new Map<number, { vel: number; t: number; fret: number }>();
	const close = (key: number, sec: number) => {
		const n = open.get(key);
		if (n) n.off = Math.max(n.on, sec);
		open.delete(key);
	};
	const unsub = onNote((m: NoteMsg) => {
		if (!taking) return;
		// A note a little ahead of the first downbeat (up to an 8th) is on it; anything earlier was the count-in.
		const sec = r.startSec + ctxTimeFor(m.t) - r.t0;
		if (m.on && sec < r.startSec - 30 / bpmAt(tl, startQ)) return;
		const beat = Math.max(0, secToQ(tl, Math.max(sec, r.startSec)) - startQ);
		const onSec = Math.max(0, sec - r.startSec);
		close(m.note, onSec);
		if (!m.on) return;
		const pos = mapMustang(m.channel, m.note, app.settings.mustangOpen);
		const n: RecNote = { on: onSec, off: onSec, beat, str: pos?.str ?? 1, fret: pos?.fret ?? m.note, vel: m.vel, pitch: m.note, mapped: !!pos, channel: m.channel };
		if (pos) {
			// A string sounds one note at a time: a new one ends the last.
			for (const [key, o] of open) if (o.mapped && o.str === pos.str) close(key, onSec);
			// Synth Mode hammer-ons / pull-offs reuse the last strum's velocity (see DECISIONS.md); a repeat of the same
			// fret must have been picked again.
			const last = lastVel.get(pos.str);
			if (last && last.vel === m.vel && last.fret !== pos.fret && m.t - last.t <= app.settings.legatoWindowMs) n.legato = true;
			lastVel.set(pos.str, { vel: m.vel, t: m.t, fret: pos.fret });
		}
		notes.push(n);
		open.set(m.note, n);
	});
	taking = { lane, run: r, startQ, notes, open, unsub };
	rec.recording = app.settings.countIn > 0 ? 'count-in' : 'recording';
	say(`Recording into ${editor().score.tracks.find((t) => t.id === lane)?.name ?? 'the instrument'} from bar ${measureAt(tl, startQ).index + 1}`);
}

function stopRecording(): void {
	const t = taking;
	taking = null;
	rec.recording = false;
	if (!t) return stop();
	t.unsub();
	const ctx = audio();
	const endSec = ctx.currentTime - t.run.t0;
	for (const n of t.open.values()) n.off = Math.max(n.on, endSec);
	stop();
	if (!t.notes.length) return say('Nothing was recorded');
	const tl = songTimeline();
	const track = editor().score.tracks.find((x) => x.id === t.lane);
	// A Mustang tells the string and fret played (a channel per string): keep them. Anything else (a keyboard sends
	// on one channel, usually the first) keeps the exact pitch, fret = MIDI number. A phrase on one string of a Mustang
	// is one channel too, but not the first unless it is all on the top string.
	const channels = new Set(t.notes.map((n) => n.channel));
	const mapped = t.notes.every((n) => n.mapped) && (channels.size > 1 || !channels.has(1)) && track;
	const bpm = bpmAt(tl, t.startQ);
	const take: Take = {
		id: takeId(),
		bpm,
		countIn: app.settings.countIn,
		tuning: mapped ? trackTuning(editor().score, track).id : 'drums',
		measure: measureAt(tl, t.startQ).index,
		meters: [],
		notes: t.notes.map((n, i) => ({
			on: n.on,
			off: n.off,
			beat: n.beat,
			str: mapped ? n.str : (i % 6) + 1,
			fret: mapped ? n.fret : n.pitch,
			vel: n.vel,
			...(mapped && n.legato ? { legato: true } : {})
		}))
	};
	while (takes.has(take.id)) take.id += 'b';
	takes.set(take.id, { take, saved: false });
	const clip = clipFor(take, t.lane, t.startQ);
	change((a) => a.clips.push(clip));
	rec.selected = clip.id;
	say(`Recorded ${take.notes.length} notes`);
}

/** MIDI played into the armed lane is heard through its instrument while the Record tab is open. */
let monitorOff: (() => void) | null = null;
export function monitor(on: boolean) {
	monitorOff?.();
	monitorOff = null;
	if (!on) return;
	monitorOff = onNote((m) => {
		const e = engineForTrack(armedLane());
		if (m.on) e.noteOn(m.note, m.vel);
		else e.noteOff(m.note);
	});
}

// ---- to the score ----

/**
 * Writes a clip into its instrument's score, through the Render panel (grid choice, preview, commit): its notes
 * as the song places them (offset, trim and stretch applied), from the measure the first one falls in, fingered for
 * the instrument's tuning. The clip stays on the Record tab.
 */
export function writeToScore(id = rec.selected) {
	const c = rec.arrangement.clips.find((x) => x.id === id);
	const take = c && takeOf(c);
	if (!c || !take) return say('Select a clip to write to the score');
	const ed = editor();
	const part = ed.score.tracks.findIndex((t) => t.id === c.lane);
	if (part < 0) return;
	const tl = songTimeline();
	const lane = laneOf(rec.arrangement, c.lane);
	const placed = notesOf(c).map((n) => {
		const shift = (q: number) => secToQ(tl, qToSec(tl, q) + lane.offsetMs / 1000);
		return { ...n, q: shift(n.q), len: shift(n.q + n.len) - shift(n.q) };
	});
	if (!placed.length) return say('This clip has no notes');
	const first = measureAt(tl, Math.min(...placed.map((n) => n.q)));
	const bpm = bpmAt(tl, first.q);
	const tuning = trackTuning(ed.score, ed.score.tracks[part]);
	const strings = openStrings(tuning).length - 1;
	const toNote = (n: (typeof placed)[number], str: number, fret: number): TakeNote => {
		const beat = n.q - first.q;
		return { on: (beat * 60) / bpm, off: ((beat + n.len) * 60) / bpm, beat, str, fret, vel: n.vel, ...(n.note.legato ? { legato: true } : {}) };
	};
	placed.sort((a, b) => a.q - b.q || a.pitch - b.pitch);
	const notes: TakeNote[] = [];
	// Played on a Mustang in this instrument's tuning: the strings and frets played (and hammer-ons) are kept.
	const keep = take.tuning === tuning.id && take.tuning !== 'drums';
	if (keep) for (const n of placed) notes.push(toNote(n, n.note.str, n.note.fret));
	// Otherwise notes struck together (within the chord window) are fingered as one chord.
	for (let i = 0; !keep && i < placed.length; ) {
		let j = i + 1;
		while (j < placed.length && ((placed[j].q - placed[i].q) * 60000) / bpm <= app.settings.chordWindowMs) j++;
		const group = placed.slice(i, j).filter((n, k, all) => all.findIndex((x) => x.pitch === n.pitch) === k).slice(0, strings);
		const f = fingerChord(group.map((n) => n.pitch), tuning, [], app.settings.maxFret) ?? [];
		group.forEach((n, k) => f[k] && notes.push(toNote(n, f[k].str, f[k].fret)));
		i = j;
	}
	const last = Math.max(...placed.map((n) => n.q + n.len));
	const meters = tl.measures.filter((m) => m.q >= first.q - 1e-9 && m.q <= last).map((m) => ({ at: m.q - first.q, time: m.time, group: m.group }));
	const derived: Take = { id: `${take.id}-${c.id}`, name: clipName(c), bpm, countIn: 0, tuning: tuning.id, measure: first.index, meters, notes };
	takes.set(derived.id, { take: derived, saved: false });
	stop();
	ed.setPart(part);
	app.tab = 'notate';
	app.render = { take: derived, start: first.index };
}

/** Keys on the Record tab. Returns whether it took the key. */
export function recordKey(e: KeyboardEvent, mod: boolean): boolean {
	const k = e.code;
	if (mod && k === 'KeyZ') e.shiftKey ? redo() : undo();
	else if (mod && k === 'KeyD') duplicateSelected();
	else if (mod && k === 'KeyC') copySelected();
	else if (mod && k === 'KeyX') cutSelected();
	else if (mod && k === 'KeyV') paste();
	else if (!mod && k === 'KeyS') splitSelected();
	else if (!mod && (k === 'Delete' || k === 'Backspace')) deleteSelected();
	else if (!mod && k === 'Home') rec.playhead = rec.position = 0;
	else if (!mod && (k === 'Equal' || k === 'NumpadAdd')) zoom(1.25);
	else if (!mod && (k === 'Minus' || k === 'NumpadSubtract')) zoom(0.8);
	else return false;
	e.preventDefault();
	return true;
}

export function zoom(by: number) {
	rec.pxPerQ = Math.max(2, Math.min(400, rec.pxPerQ * by));
}
