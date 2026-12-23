/**
 * The user's presets and samples on this device. In the desktop app they are ordinary files in the user's Music
 * folder (Sea of Scribes/presets/user and samples/user); in a plain browser they are kept in IndexedDB.
 * What ships with the app ("default") is in the app itself: PRESETS and samples/audio.
 */
import { host } from '../platform';

export type LibraryKind = 'presets' | 'samples';

export interface LibraryFile {
	file: string;
	/** The file's contents, for presets. */
	text?: string;
}

/** A name that works as a file name on Mac and Windows. */
export function fileNameFor(name: string): string {
	const clean = name
		.normalize('NFC')
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
		.replace(/^[.\s]+|[.\s]+$/g, '')
		.slice(0, 100)
		.trim();
	// Names Windows keeps for itself.
	return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `_${clean}` : clean;
}

export async function listFiles(kind: LibraryKind): Promise<LibraryFile[]> {
	if (host) return host.libraryList(kind);
	const out: LibraryFile[] = [];
	await store('readonly', (s) => {
		const req = s.openCursor(IDBKeyRange.bound(`${kind}/`, `${kind}/\uffff`));
		req.onsuccess = () => {
			const c = req.result;
			if (!c) return;
			const file = String(c.key).slice(kind.length + 1);
			out.push(
				kind === 'presets'
					? { file, text: new TextDecoder().decode(c.value as Uint8Array) }
					: { file }
			);
			c.continue();
		};
	});
	return out;
}

/** The file's bytes, or null if it isn't there any more. */
export async function readFile(kind: LibraryKind, file: string): Promise<Uint8Array | null> {
	if (host) return host.libraryRead(kind, file);
	let found: Uint8Array | null = null;
	await store('readonly', (s) => {
		const req = s.get(`${kind}/${file}`);
		req.onsuccess = () => (found = req.result ?? null);
	});
	return found;
}

/** Saves a preset under exactly this file name, replacing one already there. */
export async function writePreset(file: string, text: string): Promise<void> {
	const bytes = new TextEncoder().encode(text);
	if (host) return host.librarySavePreset(file, bytes);
	await store('readwrite', (s) => s.put(bytes, `presets/${file}`));
}

/**
 * Copies a sample in and returns its file name there. A sample that is already in the folder isn't copied twice,
 * and a different one with the same name gets a number.
 */
export async function addSample(file: string, bytes: Uint8Array): Promise<string> {
	const name = fileNameFor(file) || 'sample';
	if (host) return host.libraryAddSample(name, bytes);
	const names = (await listFiles('samples')).map((f) => f.file);
	for (const n of names) {
		const other = await readFile('samples', n);
		if (other && other.length === bytes.length && other.every((b, i) => b === bytes[i])) return n;
	}
	const [, stem, ext] = /^(.*?)(\.[^.]*)?$/.exec(name)!;
	let free = name;
	for (let i = 2; names.includes(free); i++) free = `${stem} ${i}${ext ?? ''}`;
	await store('readwrite', (s) => s.put(bytes, `samples/${free}`));
	return free;
}

/** Opens the user folder in Finder / Explorer. */
export async function openFolder(kind: LibraryKind): Promise<void> {
	await host?.libraryOpen(kind);
}

// ---- IndexedDB (browser only) ----

async function store(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => void): Promise<void> {
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const req = indexedDB.open('sos.library', 1);
		req.onupgradeneeded = () => req.result.createObjectStore('files');
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('files', mode);
			tx.oncomplete = () => resolve();
			tx.onerror = tx.onabort = () => reject(tx.error);
			fn(tx.objectStore('files'));
		});
	} finally {
		db.close();
	}
}
