/**
 * Multi-sample instruments: shipped recordings where each key plays the nearest of several recorded notes (as in
 * Kontakt), loaded into a sampler slot as `inst:<id>`. The files and their note map come from
 * scripts/instruments.py (samples/instruments/). Loading decodes a recording once, as an AudioBuffer shared by
 * every slot and part that uses it.
 */
import catalogue from '../../samples/instruments/instruments.json';
import { audio } from './context';

/** One recorded note in a recording's packed file. Times in seconds. */
export interface Zone {
	/** The MIDI note it was recorded at. */
	root: number;
	start: number;
	length: number;
	/** Tuning correction, played on top of the root. */
	cents: number;
}

export interface Instrument {
	id: string;
	name: string;
	/** Recording ids: one, or two that the slot's Blend knob mixes. */
	layers: string[];
	/** What Blend's ends are called (0% = the first layer, 100% = the second). */
	blend?: [string, string];
}

/** An instrument ready to play: a buffer and note map per layer. Layers have the same notes. */
export interface LoadedMulti {
	layers: { buffer: AudioBuffer; zones: Zone[] }[];
}

export const INST_PREFIX = 'inst:';

const recordings = catalogue.recordings as Record<string, { file: string; zones: Zone[] }>;
export const INSTRUMENTS = catalogue.instruments as Instrument[];

const urls = import.meta.glob<string>('../../samples/instruments/*.flac', {
	query: '?url',
	import: 'default',
	eager: true
});
const urlFor = (file: string) =>
	Object.entries(urls).find(([path]) => path.endsWith(`/${file}`))?.[1];

/** The instrument a slot source names, if it names one. */
export function instrumentFor(src: string | null | undefined): Instrument | undefined {
	if (!src?.startsWith(INST_PREFIX)) return undefined;
	const id = src.slice(INST_PREFIX.length);
	return INSTRUMENTS.find((i) => i.id === id);
}

/** The roots of an instrument's notes, low to high. */
export function rootsOf(inst: Instrument): number[] {
	return recordings[inst.layers[0]]?.zones.map((z) => z.root) ?? [];
}

/**
 * Which recorded note plays `pitch` (the key plus Tune): the nearest. Halfway between two, the lower one, shifted
 * up. Beyond either end, the end one.
 */
export function zoneFor(roots: number[], pitch: number): number {
	// Roots rise, so on a tie the one found first is the lower.
	let best = 0;
	for (let i = 1; i < roots.length; i++)
		if (Math.abs(pitch - roots[i]) < Math.abs(pitch - roots[best])) best = i;
	return best;
}

/** Each layer's gain at a Blend of 0–1: a straight crossfade (the recordings are lined up, see DECISIONS.md). */
export function blendGains(layers: number, blend: number): number[] {
	if (layers < 2) return [1];
	const b = Math.min(1, Math.max(0, blend));
	return [1 - b, b];
}

const buffers = new Map<string, Promise<AudioBuffer>>();

function recordingBuffer(id: string): Promise<AudioBuffer> {
	let p = buffers.get(id);
	if (!p) {
		const rec = recordings[id];
		const url = rec && urlFor(rec.file);
		p = (async () => {
			if (!url) throw new Error(`Missing recording ${id}`);
			const res = await fetch(url);
			if (!res.ok) throw new Error(`Couldn't load ${rec.file}`);
			return audio().decodeAudioData(await res.arrayBuffer());
		})();
		p.catch(() => buffers.delete(id));
		buffers.set(id, p);
	}
	return p;
}

/** Loads an instrument's recordings (once each, however many slots use them). */
export async function loadInstrument(inst: Instrument): Promise<LoadedMulti> {
	const layers = await Promise.all(
		inst.layers.map(async (id) => ({
			buffer: await recordingBuffer(id),
			zones: recordings[id].zones
		}))
	);
	return { layers };
}

/** Drops loaded recordings that no instrument in `inUse` (slot sources) needs, to free their memory. */
export function keepInstruments(inUse: Iterable<string | null>) {
	const keep = new Set<string>();
	for (const src of inUse) for (const id of instrumentFor(src)?.layers ?? []) keep.add(id);
	for (const id of [...buffers.keys()]) if (!keep.has(id)) buffers.delete(id);
}
