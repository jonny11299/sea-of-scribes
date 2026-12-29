/**
 * Loading sampler slots: samples that ship with the app, and files from an opened song, which are kept in
 * IndexedDB by instrument and slot (`user:<track>-<slot>`) while it is open. The user's own library is in ui/synth/library.ts.
 */
import { isAiff, parseAiff, type DecodedSample } from './aiff';
import { audio } from './context';

/** The samples that ship with the app: every audio file under samples/audio. */
const shipped = import.meta.glob<string>(
	'../../samples/audio/**/*.{aif,aiff,wav,mp3,flac,ogg,m4a,AIF,AIFF,WAV,MP3,FLAC,OGG,M4A}',
	{ query: '?url', import: 'default', eager: true }
);
const PIANO = 'GrandPiano C3 f';

export const BUILTIN: Record<string, { url: string; name: string }> = Object.fromEntries(
	Object.entries(shipped).map(([path, url]) => {
		const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
		return [name === PIANO ? 'builtin:piano' : `builtin:${name}`, { url, name }];
	})
);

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

/** A slot's file, for saving it with the song. */
export async function userFile(
	src: string
): Promise<{ name: string; fileName: string; bytes: ArrayBuffer } | null> {
	const r = await dbGet(src);
	return r ? { name: r.name, fileName: r.fileName ?? r.name, bytes: r.bytes } : null;
}

/** Puts a file from a song's folder into a slot (`key`: which instrument and slot). Returns the slot's new source. */
export async function storeUserFile(
	slot: number | string,
	name: string,
	fileName: string,
	bytes: ArrayBuffer
) {
	const src = `user:${slot}`;
	await dbPut(src, { name, fileName, bytes });
	return src;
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

interface Stored {
	name: string;
	/** The original file name, extension included. */
	fileName?: string;
	bytes: ArrayBuffer;
}

function dbGet(key: string): Promise<Stored | undefined> {
	return run('readonly', (s) => s.get(key));
}
function dbPut(key: string, value: Stored): Promise<unknown> {
	return run('readwrite', (s) => s.put(value, key));
}
function dbDelete(key: string): Promise<unknown> {
	return run('readwrite', (s) => s.delete(key));
}
