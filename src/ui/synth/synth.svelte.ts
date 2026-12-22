/**
 * The Synth Engine's live state: the patch (saved to localStorage), the engine playing it, and what's loaded in
 * the sampler slots. Score playback goes through `playback`, kept in step with alphaTab by the ScoreView.
 */
import { Engine } from '../../audio/engine';
import { Playback } from '../../audio/playback';
import { peaks } from '../../audio/aiff';
import { loadSource, loadFile, forget } from '../../audio/samples';
import {
	PRESETS,
	migrate,
	editEnv,
	toggleLink,
	type Patch,
	type SynthId,
	type EnvKind,
	type Env
} from '../../audio/patch';

const KEY = 'sos.synth.v1';

function load(): Patch {
	try {
		const raw = localStorage.getItem(KEY);
		if (raw) return migrate(JSON.parse(raw));
	} catch {
		/* first run */
	}
	return migrate(null);
}

export const synth = $state({
	patch: load(),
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

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Call after changing the patch: updates the engine at once and saves shortly after. */
export function changed(edit = true) {
	if (edit) synth.patch.edited = true;
	engine.patch = $state.snapshot(synth.patch) as Patch;
	engine.update();
	playback.enabled = synth.patch.engine === 'synth';
	clearTimeout(saveTimer);
	saveTimer = setTimeout(
		() => localStorage.setItem(KEY, JSON.stringify($state.snapshot(synth.patch))),
		300
	);
	onEngineChange?.();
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

export function linkEnv(id: SynthId, kind: EnvKind) {
	toggleLink(synth.patch, id, kind);
	changed();
}

export function applyPreset(name: string) {
	const make = PRESETS[name];
	if (!make) return;
	const engineChoice = synth.patch.engine;
	const old = synth.patch.sampler.slots.map((s) => s.src);
	synth.patch = make();
	synth.patch.engine = engineChoice;
	changed(false);
	synth.patch.sampler.slots.forEach((s, i) => {
		if (s.src !== old[i]) void refreshSlot(i);
	});
}

/** (Re)loads a slot's audio from its source. */
export async function refreshSlot(i: number) {
	const slot = synth.patch.sampler.slots[i];
	const info = synth.slots[i];
	info.error = '';
	if (!slot.src) {
		engine.setSample(i, null);
		info.peaks = [];
		info.seconds = 0;
		info.hasLoop = false;
		return;
	}
	info.loading = true;
	try {
		const s = await loadSource(slot.src);
		engine.setSample(i, s);
		info.peaks = s ? peaks(s.channels, 160) : [];
		info.seconds = s ? s.channels[0].length / s.sampleRate : 0;
		info.hasLoop = !!s?.loop;
		if (!s) info.error = 'Sample missing — load it again';
	} catch (e) {
		info.error = e instanceof Error ? e.message : String(e);
		engine.setSample(i, null);
	} finally {
		info.loading = false;
	}
}

export async function loadSlotFile(i: number, file: File) {
	const info = synth.slots[i];
	info.loading = true;
	info.error = '';
	try {
		const r = await loadFile(i, file);
		const slot = synth.patch.sampler.slots[i];
		slot.src = r.src;
		slot.name = r.name;
		slot.root = r.root;
		slot.loop = !!r.sample.loop;
		engine.setSample(i, r.sample);
		info.peaks = peaks(r.sample.channels, 160);
		info.seconds = r.sample.channels[0].length / r.sample.sampleRate;
		info.hasLoop = !!r.sample.loop;
		if (!synth.patch.sampler.on) synth.patch.sampler.on = true;
		changed();
	} catch (e) {
		info.error = `Can't read ${file.name}: ${e instanceof Error ? e.message : e}`;
	} finally {
		info.loading = false;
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

/** Loads the saved patch's samples on startup. */
export function initSynth() {
	changed(synth.patch.edited);
	synth.patch.sampler.slots.forEach((_, i) => void refreshSlot(i));
}
