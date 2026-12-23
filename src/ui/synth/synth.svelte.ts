/**
 * The Synth Engine's live state: the song's sound (the patch), the engine playing it, and what's loaded in the
 * sampler slots. The sound belongs to the song: it is saved in the project folder (synth.json, sample files
 * in sounds/), changing it marks the song unsaved, and a new song starts with the default (grand piano).
 * Score playback goes through `playback`, kept in step with alphaTab by the player.
 */
import { Engine } from '../../audio/engine';
import { Playback } from '../../audio/playback';
import { peaks, rootFromName, type DecodedSample } from '../../audio/aiff';
import { BUILTIN, decode, loadSource, forget, userFile, storeUserFile } from '../../audio/samples';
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
import type { SongSound } from '../platform';
import { addSample, fileNameFor, readFile, writePreset } from './library';
import { library, sampleName, type PresetEntry } from './library.svelte';
import { writePresetFile } from './presetFile';

export const synth = $state({
	patch: defaultPatch(),
	/** Per slot: a waveform picture, loading state and errors. */
	slots: [0, 1, 2].map(() => ({
		peaks: [] as { min: number; max: number }[],
		seconds: 0,
		loading: false,
		error: '',
		hasLoop: false
	}))
});

export const engine = new Engine($state.snapshot(synth.patch) as Patch);
export const playback = new Playback(engine);

/** Pushes the patch to the engine. */
function apply() {
	engine.patch = $state.snapshot(synth.patch) as Patch;
	engine.update();
	playback.enabled = synth.patch.engine === 'synth';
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

function show(i: number, s: DecodedSample | null) {
	const info = synth.slots[i];
	engine.setSample(i, s);
	info.peaks = s ? peaks(s.channels, 160) : [];
	info.seconds = s ? s.channels[0].length / s.sampleRate : 0;
	info.hasLoop = !!s?.loop;
}

/** Counts loads per slot, so a slow one that has been overtaken is dropped. */
const loads = [0, 0, 0];

/** (Re)loads a slot's audio from its source. */
export async function refreshSlot(i: number) {
	const { src } = synth.patch.sampler.slots[i];
	const info = synth.slots[i];
	const load = ++loads[i];
	info.error = '';
	info.loading = !!src;
	if (!src) return show(i, null);
	try {
		const s = await readSource(src);
		if (load !== loads[i]) return;
		show(i, s);
		if (!s) info.error = 'Sample missing — load it again';
	} catch (e) {
		if (load !== loads[i]) return;
		show(i, null);
		info.error = e instanceof Error ? e.message : String(e);
	} finally {
		if (load === loads[i]) info.loading = false;
	}
}

/** Puts a sample at its starting settings in a slot. */
function fillSlot(i: number, src: string, name: string) {
	const slot = synth.patch.sampler.slots[i];
	void forget(slot.src !== src ? slot.src : null);
	slot.src = src;
	slot.name = name;
	slot.tune = tuneForRoot(rootFromName(name)); // a note in the file name puts it in key
	slot.start = 0;
	slot.loop = false; // the file's loop is offered, not switched on
	synth.patch.sampler.on = true;
	changed();
	if (!src.startsWith('user:')) library.used('samples', src);
}

/** Loads a sample from the library, by its id. */
export async function loadLibrarySample(i: number, id: string) {
	const name = BUILTIN[id]?.name ?? sampleName(id.slice(LIB_PREFIX.length));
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
	const info = synth.slots[i];
	const load = ++loads[i];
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
			src = await storeUserFile(i, sampleName(file.name), file.name, bytes);
			note = `Not copied to your samples: ${e instanceof Error ? e.message : e}`;
		}
		if (load !== loads[i]) return;
		fillSlot(i, src, sampleName(file.name));
		show(i, sample);
		info.error = note;
		await library.refresh();
	} catch (e) {
		if (load === loads[i])
			info.error = `Can't read ${file.name}: ${e instanceof Error ? e.message : e}`;
	} finally {
		if (load === loads[i]) info.loading = false;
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

/** The sound to save with the song: the patch as JSON, with picked samples as files in sounds/. */
export async function songSound(): Promise<SongSound> {
	const patch = $state.snapshot(synth.patch) as Patch;
	const files: SongSound['files'] = [];
	for (const [i, slot] of patch.sampler.slots.entries()) {
		const f = await slotFile(slot.src);
		if (!f) continue; // shipped with the app, or gone
		const name = `slot${i + 1}-${f.fileName.replace(/[^\w.-]+/g, '_')}`;
		files.push({ name, bytes: new Uint8Array(f.bytes) });
		slot.src = SOUND_PREFIX + name;
	}
	return { json: JSON.stringify(patch, null, '\t'), files };
}

/** Loads a song's sound; a song without one (new, or saved before the Synth Engine) gets the default. */
export async function loadSongSound(json?: string, files: SongSound['files'] = []) {
	let patch = defaultPatch();
	const missing: string[] = [];
	if (json) {
		try {
			patch = migrate(JSON.parse(json));
		} catch {
			missing.push('synth.json could not be read');
		}
	}
	for (const [i, slot] of patch.sampler.slots.entries()) {
		if (slot.src?.startsWith('user:')) slot.src = null; // another song's slot: not ours
		if (!slot.src?.startsWith(SOUND_PREFIX)) continue;
		const name = slot.src.slice(SOUND_PREFIX.length);
		const f = files.find((x) => x.name === name);
		if (f) {
			const bytes = exact(f.bytes);
			slot.src = await storeUserFile(i, slot.name, name.replace(/^slot\d-/, ''), bytes);
		} else {
			missing.push(name);
			slot.src = null;
		}
	}
	engine.panic();
	synth.patch = patch;
	apply();
	await Promise.all(patch.sampler.slots.map((_, i) => refreshSlot(i)));
	return missing;
}

/** On startup: the default sound (no song is open yet). */
export function initSynth() {
	localStorage.removeItem('sos.synth.v1'); // the sound used to be saved app-wide
	apply();
	synth.patch.sampler.slots.forEach((_, i) => void refreshSlot(i));
	void library.refresh();
}
