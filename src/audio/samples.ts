/**
 * Loading sampler slots: the built-in piano, or a file the user picks. User files are kept in IndexedDB (by
 * slot) so they're still loaded next time the app opens.
 */
import pianoUrl from '../../samples/audio/piano-simple/GrandPiano C3 f.aif?url';
import { isAiff, parseAiff, rootFromName, type DecodedSample } from './aiff';
import { audio } from './context';

export const BUILTIN: Record<string, { url: string; name: string }> = {
	'builtin:piano': { url: pianoUrl, name: 'GrandPiano C3 f' }
};

/** AIFF through our reader; anything else (WAV, MP3, FLAC, OGG, M4A) through the browser's decoder. */
export async function decode(bytes: ArrayBuffer): Promise<DecodedSample> {
	if (isAiff(bytes)) return parseAiff(bytes);
	const buf = await audio().decodeAudioData(bytes.slice(0));
	return {
		sampleRate: buf.sampleRate,
		channels: Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i))
	};
}

export async function loadSource(src: string): Promise<DecodedSample | null> {
	const builtin = BUILTIN[src];
	if (builtin) {
		const res = await fetch(builtin.url);
		if (!res.ok) throw new Error(`Couldn't load ${builtin.name}`);
		return decode(await res.arrayBuffer());
	}
	if (src.startsWith('user:')) {
		const stored = await dbGet(src);
		return stored ? decode(stored.bytes) : null;
	}
	return null;
}

/** Decodes a picked file and keeps it for the slot. Returns the decoded audio and a suggested root note. */
export async function loadFile(
	slot: number,
	file: File
): Promise<{ src: string; name: string; sample: DecodedSample; root: number }> {
	const bytes = await file.arrayBuffer();
	const sample = await decode(bytes);
	const src = `user:${slot}`;
	const name = file.name.replace(/\.[^.]+$/, '');
	await dbPut(src, { name, bytes });
	return { src, name, sample, root: sample.root ?? rootFromName(name) ?? 60 };
}

export async function forget(src: string | null) {
	if (src?.startsWith('user:')) await dbDelete(src).catch(() => {});
}

// ---- IndexedDB ----

const DB = 'sos.samples';
const STORE = 'files';

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
	const db = await open();
	return new Promise<T>((resolve, reject) => {
		const req = fn(db.transaction(STORE, mode).objectStore(STORE));
		req.onsuccess = () => resolve(req.result as T);
		req.onerror = () => reject(req.error);
	}).finally(() => db.close());
}

function dbGet(key: string): Promise<{ name: string; bytes: ArrayBuffer } | undefined> {
	return run('readonly', (s) => s.get(key));
}
function dbPut(key: string, value: { name: string; bytes: ArrayBuffer }): Promise<unknown> {
	return run('readwrite', (s) => s.put(value, key));
}
function dbDelete(key: string): Promise<unknown> {
	return run('readwrite', (s) => s.delete(key));
}
