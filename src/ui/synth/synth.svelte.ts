/**
 * The Synth Engine's live state: each instrument's sound (its patch), the engine playing it, and what's loaded
 * in its sampler slots. `synth` and `engine` are the instrument being edited; switching instruments swaps
 * them, so the Synth Engine page always shows the current one. The sound belongs to the song: it is saved in the
 * project folder (synth.json, sample files in sounds/), changing it marks the song unsaved, and a new song (or a
 * new instrument) starts with the default (grand piano). Score playback goes through `playback`, which sends
 * each part's notes to its instrument's engine, kept in step with alphaTab by the player.
 */
import { Engine } from '../../audio/engine';
import { Playback } from '../../audio/playback';
import { peaks, rootFromName, type DecodedSample } from '../../audio/aiff';
import { BUILTIN, decode, loadSource, forget, userFile, storeUserFile } from '../../audio/samples';
import { instrumentFor, keepInstruments, loadInstrument } from '../../audio/instruments';
import {
	defaultPatch,
	migrate,
	editEnv,
	toggleLink,
	tuneForRoot,
	type Patch,
	type SynthId,
	type EnvKind,
	type Env
} from '../../audio/patch';
import { app, editor } from '../state.svelte';
import { partGain } from '../../engine/model';
import type { SongSound } from '../platform';
import { addSample, fileNameFor, readFile, writePreset } from './library';
import { library, sampleName, type PresetEntry } from './library.svelte';
import { writePresetFile } from './presetFile';

const newSlots = () =>
	[0, 1, 2].map(() => ({
		peaks: [] as { min: number; max: number }[],
		seconds: 0,
		loading: false,
		error: '',
		hasLoop: false
	}));
type SlotInfo = ReturnType<typeof newSlots>[number];

export const synth = $state({
	patch: defaultPatch(),
	/** Per slot: a waveform picture, loading state and errors. */
	slots: newSlots()
});

/** One instrument's sound. `patch` and `slots` are the live (reactive) objects `synth` shows while it is current. */
interface PartSound {
	patch: Patch;
	slots: SlotInfo[];
	engine: Engine;
	/** Counts loads per slot, so a slow one that has been overtaken is dropped. */
	loads: number[];
}

/**
 * Sounds by track id. A removed part's sound is kept, so undoing the removal brings it back; opening or
 * starting a song clears them.
 */
const sounds = new Map<string, PartSound>();
let currentId = '';

/** The engine of the instrument being edited (a live binding: it changes when the instrument does). */
export let engine = new Engine($state.snapshot(synth.patch) as Patch);

const first: PartSound = { patch: synth.patch, slots: synth.slots, engine, loads: [0, 0, 0] };
const cur = (): PartSound => sounds.get(currentId) ?? first;

/** The sound for a track, made with the default patch the first time. */
function soundFor(trackId: string): PartSound {
	let ps = sounds.get(trackId);
	if (!ps && !sounds.size) {
		// The app's first instrument: the sound the page started with.
		sounds.set(trackId, first);
		currentId ||= trackId;
		return first;
	}
	if (!ps) {
		const patch = defaultPatch();
		ps = { patch, slots: newSlots(), engine: new Engine(structuredClone(patch)), loads: [0, 0, 0] };
		ps.engine.setTempo(tempo);
		sounds.set(trackId, ps);
		apply(ps);
		ps.patch.sampler.slots.forEach((_, i) => void refreshSlot(i, ps));
	}
	return ps;
}

/** The sound playing part `p` of the song being edited. */
function soundForPart(p: number): PartSound | null {
	const t = editor().score.tracks[p];
	return t ? soundFor(t.id) : null;
}

/** Whether part `p` plays through the Synth Engine (otherwise through alphaTab's General MIDI). */
export function partPlaysSynth(p: number): boolean {
	return soundForPart(p)?.patch.engine === 'synth';
}

export const playback = new Playback(
	(p) => {
		const ps = soundForPart(p);
		return ps && ps.patch.engine === 'synth' ? ps.engine : null;
	},
	() => [...sounds.values()].map((s) => s.engine)
);

let tempo = 120;
/** The song's tempo onto every part's engine (a synced delay follows it). */
export function setTempo(bpm: number) {
	tempo = bpm;
	for (const s of new Set([first, ...sounds.values()])) s.engine.setTempo(bpm);
}

/** The mixer's levels and pans, onto every part's engine. */
export function applyMix() {
	const score = editor().score;
	for (const t of score.tracks) soundFor(t.id).engine.setMix(partGain(score, t), t.pan ?? 0);
}

/** Shows another instrument's sound on the Synth Engine page (the part being edited). */
export function selectSound(trackId: string) {
	if (trackId === currentId) return;
	const ps = soundFor(trackId);
	currentId = trackId;
	synth.patch = ps.patch;
	synth.slots = ps.slots;
	// The state now holds them as reactive proxies: keep those, so edits on the page reach this instrument.
	ps.patch = synth.patch;
	ps.slots = synth.slots;
	engine = ps.engine;
	onEngineChange?.();
}

/** Pushes a patch to its engine. */
function apply(ps: PartSound = cur()) {
	ps.engine.patch = $state.snapshot(ps.patch) as Patch;
	ps.engine.update();
	playback.enabled = [...sounds.values()].some((s) => s.patch.engine === 'synth') || cur().patch.engine === 'synth';
	onEngineChange?.();
}

/** Call after changing the patch: updates the engine at once and marks the song unsaved. */
export function changed(edit = true) {
	if (edit) synth.patch.edited = true;
	apply();
	const ed = editor();
	if (!ed.dirty) {
		ed.dirty = true;
		app.rev++; // the title's unsaved dot
	}
}

/** Set by the player: re-applies alphaTab's guitar volume when the engine choice changes. */
let onEngineChange: (() => void) | undefined;
export function setOnEngineChange(fn: () => void) {
	onEngineChange = fn;
}

export function setEnv(id: SynthId, kind: EnvKind, change: Partial<Env>) {
	editEnv(synth.patch, id, kind, change);
	changed();
}

/** The modulator's envelope; it has no counterpart on the sampler, so it is never linked. */
export function setModEnv(change: Partial<Env>) {
	Object.assign(synth.patch.wave.mod.env, change);
	changed();
}

export function linkEnv(id: SynthId, kind: EnvKind) {
	toggleLink(synth.patch, id, kind);
	changed();
}

export function applyPreset(preset: PresetEntry) {
	const old = synth.patch;
	const next = migrate(structuredClone(preset.patch()));
	// What plays the score is a choice about the app, not part of the sound.
	next.engine = old.engine;
	next.preset = preset.name;
	next.presetId = preset.id;
	next.edited = false;
	synth.patch = next;
	cur().patch = synth.patch; // the instrument keeps the new sound (as the live proxy)
	changed(false);
	next.sampler.slots.forEach((s, i) => {
		if (s.src !== old.sampler.slots[i].src) void refreshSlot(i);
	});
	library.used('presets', preset.id);
}

/** The file a preset of this name is kept in. */
export function presetFileFor(name: string): string {
	return `${fileNameFor(name)}.json`;
}

/** Saves the whole sound under `name` in the user's presets, replacing one of that name. */
export async function savePreset(name: string, tags: string[]) {
	const patch = $state.snapshot(synth.patch) as Patch;
	// Samples that came with a song live only in that song: copy them in, so the preset works anywhere.
	for (const [i, slot] of patch.sampler.slots.entries()) {
		if (!slot.src?.startsWith('user:')) continue;
		const f = await userFile(slot.src);
		if (!f) continue;
		const from = slot.src;
		slot.src = LIB_PREFIX + (await addSample(f.fileName, new Uint8Array(f.bytes)));
		const live = synth.patch.sampler.slots[i];
		if (live.src === from) live.src = slot.src; // the same audio, so nothing to reload
	}
	// The name as the folder already spells it, where upper and lower case are the same file.
	const file = presetFileFor(name);
	const same = library.presets.find((p) => p.id.toLowerCase() === `user:${file}`.toLowerCase());
	const id = same?.id ?? `user:${file}`;
	Object.assign(patch, { preset: name, presetId: id, edited: false });
	await writePreset(id.slice('user:'.length), writePresetFile({ name, tags, patch }));
	Object.assign(synth.patch, { preset: name, presetId: id, edited: false });
	changed(false);
	library.used('presets', id);
	await library.refresh();
}

/** Slot source for a sample in the user's library. */
const LIB_PREFIX = 'lib:';

async function readSource(src: string): Promise<DecodedSample | null> {
	if (!src.startsWith(LIB_PREFIX)) return loadSource(src);
	const bytes = await readFile('samples', src.slice(LIB_PREFIX.length));
	return bytes ? decode(exact(bytes)) : null;
}

/** The bytes in a buffer of their own. */
function exact(b: Uint8Array): ArrayBuffer {
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

function show(ps: PartSound, i: number, s: DecodedSample | null) {
	const info = ps.slots[i];
	ps.engine.setSample(i, s);
	info.peaks = s ? peaks(s.channels, 160) : [];
	info.seconds = s ? s.channels[0].length / s.sampleRate : 0;
	info.hasLoop = !!s?.loop;
}

/** Frees the multi-sample instruments no slot of any instrument (part) uses any more. */
function dropUnusedInstruments() {
	keepInstruments([...sounds.values(), first].flatMap((s) => s.patch.sampler.slots.map((x) => x.src)));
}

/** (Re)loads a slot's audio from its source. */
export async function refreshSlot(i: number, ps: PartSound = cur()) {
	const { src } = ps.patch.sampler.slots[i];
	const info = ps.slots[i];
	const load = ++ps.loads[i];
	info.error = '';
	info.loading = !!src;
	dropUnusedInstruments();
	if (!src) return show(ps, i, null);
	const inst = instrumentFor(src);
	if (inst || src.startsWith('inst:')) {
		show(ps, i, null);
		try {
			if (!inst) throw new Error('Instrument missing');
			const m = await loadInstrument(inst);
			if (load === ps.loads[i]) ps.engine.setMulti(i, m);
		} catch (e) {
			if (load === ps.loads[i]) info.error = e instanceof Error ? e.message : String(e);
		} finally {
			if (load === ps.loads[i]) info.loading = false;
		}
		return;
	}
	try {
		const s = await readSource(src);
		if (load !== ps.loads[i]) return;
		show(ps, i, s);
		if (!s) info.error = 'Sample missing — load it again';
	} catch (e) {
		if (load !== ps.loads[i]) return;
		show(ps, i, null);
		info.error = e instanceof Error ? e.message : String(e);
	} finally {
		if (load === ps.loads[i]) info.loading = false;
	}
}

/** Puts a sample at its starting settings in a slot. */
function fillSlot(i: number, src: string, name: string) {
	const slot = synth.patch.sampler.slots[i];
	void forget(slot.src !== src ? slot.src : null);
	slot.src = src;
	slot.name = name;
	// A note in the file name puts it in key; an instrument is in key as it is.
	slot.tune = instrumentFor(src) ? 0 : tuneForRoot(rootFromName(name));
	slot.start = 0;
	slot.loop = false; // the file's loop is offered, not switched on
	slot.blend = 0.5;
	synth.patch.sampler.on = true;
	changed();
	if (!src.startsWith('user:')) library.used('samples', src);
}

/** Loads a sample from the library, by its id. */
export async function loadLibrarySample(i: number, id: string) {
	const name =
		BUILTIN[id]?.name ?? instrumentFor(id)?.name ?? sampleName(id.slice(LIB_PREFIX.length));
	fillSlot(i, id, name);
	await refreshSlot(i);
}

/** Copies an audio file into the user's samples. Returns its id. */
export async function importSample(file: File): Promise<string> {
	const bytes = await file.arrayBuffer();
	await decode(bytes); // only what can be played
	const id = LIB_PREFIX + (await addSample(file.name, new Uint8Array(bytes)));
	await library.refresh();
	return id;
}

/** Loads a file from outside: it is copied into the user's samples and plays from there. */
export async function loadSlotFile(i: number, file: File) {
	const ps = cur();
	const info = ps.slots[i];
	const load = ++ps.loads[i];
	info.loading = true;
	info.error = '';
	try {
		const bytes = await file.arrayBuffer();
		const sample = await decode(bytes);
		let src: string;
		let note = '';
		try {
			src = LIB_PREFIX + (await addSample(file.name, new Uint8Array(bytes)));
		} catch (e) {
			// Still playable, and saved with the song.
			src = await storeUserFile(`${currentId}-${i}`, sampleName(file.name), file.name, bytes);
			note = `Not copied to your samples: ${e instanceof Error ? e.message : e}`;
		}
		if (load !== ps.loads[i]) return;
		fillSlot(i, src, sampleName(file.name));
		show(ps, i, sample);
		info.error = note;
		await library.refresh();
	} catch (e) {
		if (load === ps.loads[i])
			info.error = `Can't read ${file.name}: ${e instanceof Error ? e.message : e}`;
	} finally {
		if (load === ps.loads[i]) info.loading = false;
	}
}

export async function clearSlot(i: number) {
	const slot = synth.patch.sampler.slots[i];
	await forget(slot.src);
	slot.src = null;
	slot.name = '';
	changed();
	await refreshSlot(i);
}

// ---- the song's sound on disk ----

const SOUND_PREFIX = 'file:';

/** The file behind a slot, unless it ships with the app. */
async function slotFile(src: string | null) {
	if (src?.startsWith('user:')) return userFile(src);
	if (!src?.startsWith(LIB_PREFIX)) return null;
	const fileName = src.slice(LIB_PREFIX.length);
	const bytes = await readFile('samples', fileName);
	return bytes && { fileName, bytes: exact(bytes) };
}

/** Sample files of part `p` in sounds/: the first part's as before (slot1-…), the others' as p2-slot1-… */
const soundFilePrefix = (p: number) => (p === 0 ? '' : `p${p + 1}-`);

/**
 * The sound to save with the song: each instrument's patch as JSON, with picked samples as files in sounds/.
 * One instrument is saved as its patch alone, as before; several as `{ "parts": [patch, …] }`.
 */
export async function songSound(): Promise<SongSound> {
	const files: SongSound['files'] = [];
	const patches: Patch[] = [];
	for (const [p, track] of editor().score.tracks.entries()) {
		const patch = $state.snapshot(soundFor(track.id).patch) as Patch;
		for (const [i, slot] of patch.sampler.slots.entries()) {
			const f = await slotFile(slot.src);
			if (!f) continue; // shipped with the app, or gone
			const name = `${soundFilePrefix(p)}slot${i + 1}-${f.fileName.replace(/[^\w.-]+/g, '_')}`;
			files.push({ name, bytes: new Uint8Array(f.bytes) });
			slot.src = SOUND_PREFIX + name;
		}
		patches.push(patch);
	}
	const json = patches.length === 1 ? patches[0] : { parts: patches };
	return { json: JSON.stringify(json, null, '\t'), files };
}

/**
 * Loads a song's sound, one per instrument of the song now in the editor (set the editor first). An instrument
 * without one (a new song, or a song saved before the Synth Engine) gets the default.
 */
export async function loadSongSound(json?: string, files: SongSound['files'] = []) {
	let saved: unknown[] = [];
	const missing: string[] = [];
	if (json) {
		try {
			const data = JSON.parse(json);
			saved = Array.isArray(data?.parts) ? data.parts : [data];
		} catch {
			missing.push('synth.json could not be read');
		}
	}
	for (const ps of sounds.values()) ps.engine.panic();
	first.engine.panic();
	sounds.clear();
	currentId = '';
	const tracks = editor().score.tracks;
	const loaded: Promise<void>[] = [];
	for (const [p, track] of tracks.entries()) {
		let patch = defaultPatch();
		try {
			if (saved[p]) patch = migrate(saved[p] as Patch);
		} catch {
			missing.push(`the sound of ${track.name} could not be read`);
		}
		for (const [i, slot] of patch.sampler.slots.entries()) {
			if (slot.src?.startsWith('user:')) slot.src = null; // another song's slot: not ours
			if (!slot.src?.startsWith(SOUND_PREFIX)) continue;
			const name = slot.src.slice(SOUND_PREFIX.length);
			const f = files.find((x) => x.name === name);
			if (f) {
				const bytes = exact(f.bytes);
				slot.src = await storeUserFile(`${track.id}-${i}`, slot.name, name.replace(/^(p\d+-)?slot\d-/, ''), bytes);
			} else {
				missing.push(name);
				slot.src = null;
			}
		}
		// The first instrument reuses the engine the page started with.
		const engineFor = p === 0 ? first.engine : new Engine(structuredClone(patch));
		const ps: PartSound = { patch, slots: newSlots(), engine: engineFor, loads: [0, 0, 0] };
		sounds.set(track.id, ps);
	}
	selectSound(editor().track.id);
	for (const ps of sounds.values()) {
		apply(ps);
		loaded.push(...ps.patch.sampler.slots.map((_, i) => refreshSlot(i, ps)));
	}
	await Promise.all(loaded);
	return missing;
}

/** On startup: the default sound for the song's one instrument (no song is open yet). */
export function initSynth() {
	localStorage.removeItem('sos.synth.v1'); // the sound used to be saved app-wide
	soundFor(editor().track.id);
	apply(first);
	first.patch.sampler.slots.forEach((_, i) => void refreshSlot(i, first));
	void library.refresh();
}
