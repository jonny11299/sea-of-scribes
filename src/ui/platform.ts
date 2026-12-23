/**
 * Host bridge. In Electron the preload exposes `window.host` (file dialogs, project folders).
 * In a plain browser (npm run web) the File System Access API stands in where Chrome offers it.
 */
export interface ProjectFiles {
	dir: string;
	name: string;
	score: string;
	takes: { id: string; text: string }[];
	/** The song's sound (synth.json); missing in projects saved before the Synth Engine. */
	synth?: string;
	/** Sample files from the song's sounds/ folder. */
	sounds?: { name: string; bytes: Uint8Array }[];
}

/** The song's sound as saved: the patch, and the sample files it uses. */
export interface SongSound {
	json: string;
	files: { name: string; bytes: Uint8Array }[];
}

interface Host {
	platform: string;
	chooseOpenProject(): Promise<ProjectFiles | null>;
	readProject(dir: string): Promise<ProjectFiles>;
	chooseSaveFolder(): Promise<string | null>;
	writeProject(dir: string, score: string, takes: { id: string; text: string }[], sound?: SongSound): Promise<{ dir: string; name: string }>;
	writeTake(dir: string, id: string, text: string): Promise<void>;
	saveGp(bytes: Uint8Array, defaultName: string): Promise<string | null>;
	libraryList(kind: 'presets' | 'samples'): Promise<{ file: string; text?: string }[]>;
	libraryRead(kind: 'presets' | 'samples', file: string): Promise<Uint8Array | null>;
	librarySavePreset(file: string, bytes: Uint8Array): Promise<void>;
	libraryAddSample(file: string, bytes: Uint8Array): Promise<string>;
	libraryOpen(kind: 'presets' | 'samples'): Promise<void>;
	confirmDiscard(message: string): Promise<boolean>;
	closeNow(): void;
	onMenu(fn: (action: string) => void): () => void;
	onCloseRequested(fn: () => void): void;
}

declare global {
	interface Window {
		host?: Host;
		showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
	}
}

export const host: Host | undefined = typeof window !== 'undefined' ? window.host : undefined;
export const inElectron = !!host;

// Browser fallback: directory handles by a fake path.
const handles = new Map<string, FileSystemDirectoryHandle>();

async function readDirHandle(h: FileSystemDirectoryHandle): Promise<ProjectFiles> {
	const scoreFile = await (await h.getFileHandle('score.xml')).getFile();
	const takes: { id: string; text: string }[] = [];
	try {
		const td = await h.getDirectoryHandle('takes');
		for await (const [name, entry] of (td as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
			if (entry.kind === 'file' && name.endsWith('.xml'))
				takes.push({ id: name.slice(0, -4), text: await (await (entry as FileSystemFileHandle).getFile()).text() });
		}
	} catch {
		/* no takes */
	}
	let synth: string | undefined;
	try {
		synth = await (await (await h.getFileHandle('synth.json')).getFile()).text();
	} catch {
		/* older project */
	}
	const sounds: { name: string; bytes: Uint8Array }[] = [];
	try {
		const sd = await h.getDirectoryHandle('sounds');
		for await (const [name, entry] of (sd as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
			if (entry.kind === 'file') sounds.push({ name, bytes: new Uint8Array(await (await (entry as FileSystemFileHandle).getFile()).arrayBuffer()) });
		}
	} catch {
		/* no sounds */
	}
	const dir = `browser:${h.name}`;
	handles.set(dir, h);
	return { dir, name: h.name, score: await scoreFile.text(), takes, synth, sounds };
}

async function writeText(dir: FileSystemDirectoryHandle, name: string, text: string | Uint8Array) {
	const fh = await dir.getFileHandle(name, { create: true });
	const w = await fh.createWritable();
	await w.write(text as FileSystemWriteChunkType);
	await w.close();
}

export async function chooseOpenProject(): Promise<ProjectFiles | null> {
	if (host) return host.chooseOpenProject();
	if (!window.showDirectoryPicker) throw new Error('Opening folders needs the desktop app or Chrome');
	return readDirHandle(await window.showDirectoryPicker({ mode: 'readwrite' }));
}

export async function chooseSaveFolder(): Promise<string | null> {
	if (host) return host.chooseSaveFolder();
	if (!window.showDirectoryPicker) throw new Error('Saving folders needs the desktop app or Chrome');
	const h = await window.showDirectoryPicker({ mode: 'readwrite' });
	const dir = `browser:${h.name}`;
	handles.set(dir, h);
	return dir;
}

export async function writeProject(dir: string, score: string, takes: { id: string; text: string }[], sound?: SongSound) {
	if (host) return host.writeProject(dir, score, takes, sound);
	const h = handles.get(dir);
	if (!h) throw new Error('Lost access to the folder; use Save As');
	await writeText(h, 'score.xml', score);
	const td = await h.getDirectoryHandle('takes', { create: true });
	for (const t of takes) await writeText(td, `${t.id}.xml`, t.text);
	if (sound) {
		await writeText(h, 'synth.json', sound.json);
		if (sound.files.length) {
			const sd = await h.getDirectoryHandle('sounds', { create: true });
			for (const f of sound.files) await writeText(sd, f.name, f.bytes);
		}
	}
	return { dir, name: h.name };
}

export async function writeTake(dir: string, id: string, text: string) {
	if (host) return host.writeTake(dir, id, text);
	const h = handles.get(dir);
	if (!h) return;
	await writeText(await h.getDirectoryHandle('takes', { create: true }), `${id}.xml`, text);
}

export async function saveGp(bytes: Uint8Array, name: string): Promise<string | null> {
	if (host) return host.saveGp(bytes, name);
	const blob = new Blob([bytes as BlobPart], { type: 'application/octet-stream' });
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	return name;
}

export async function confirmDiscard(message: string): Promise<boolean> {
	if (host) return host.confirmDiscard(message);
	return window.confirm(message);
}
