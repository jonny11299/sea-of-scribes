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
	/** The Record tab's arrangement.xml (missing when the song has none). */
	arrangement?: string;
}

/** The song's sound as saved: the patch, and the sample files it uses. */
export interface SongSound {
	json: string;
	files: { name: string; bytes: Uint8Array }[];
	/** The Record tab's arrangement.xml, written beside score.xml (its audio file is one of `files`). */
	arrangement?: string;
}

interface Host {
	platform: string;
	chooseOpenProject(): Promise<ProjectFiles | null>;
	readProject(dir: string): Promise<ProjectFiles>;
	chooseSaveFolder(name: string, current: string | null): Promise<string | null>;
	renameProject(dir: string, name: string): Promise<{ dir: string; name: string }>;
	writeProject(dir: string, score: string, takes: { id: string; text: string }[], sound?: SongSound): Promise<{ dir: string; name: string }>;
	writeTake(dir: string, id: string, text: string): Promise<void>;
	saveExport(bytes: Uint8Array, defaultName: string, format: ExportFormat): Promise<string | null>;
	libraryList(kind: 'presets' | 'samples'): Promise<{ file: string; text?: string }[]>;
	libraryRead(kind: 'presets' | 'samples', file: string): Promise<Uint8Array | null>;
	librarySavePreset(file: string, bytes: Uint8Array): Promise<void>;
	libraryAddSample(file: string, bytes: Uint8Array): Promise<string>;
	libraryOpen(kind: 'presets' | 'samples'): Promise<void>;
	confirmDiscard(message: string): Promise<boolean>;
	askSaveRenamed(from: string, to: string): Promise<'new' | 'rename' | null>;
	closeNow(): void;
	exitFullscreen(): void;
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
	let arrangement: string | undefined;
	try {
		arrangement = await (await (await h.getFileHandle('arrangement.xml')).getFile()).text();
	} catch {
		/* none */
	}
	const dir = `browser:${h.name}`;
	handles.set(dir, h);
	return { dir, name: h.name, score: await scoreFile.text(), takes, synth, sounds, arrangement };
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

/** Electron puts "Error invoking remote method '…': Error: " before a message from the main process. */
async function bridged<T>(p: Promise<T>): Promise<T> {
	try {
		return await p;
	} catch (e) {
		const m = e instanceof Error ? e.message : String(e);
		throw new Error(m.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''));
	}
}

/** A project name usable as a folder name: no path separators or reserved characters (as the desktop app). */
export function folderName(name: string) {
	return name
		.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-')
		.replace(/^[\s.]+|[\s.]+$/g, '')
		.slice(0, 120);
}

/**
 * Where a project is saved: a new folder named after it, in a place the user picks. Desktop: the save window,
 * its name field holding `name`. Browser: a folder picker for the place.
 */
export async function chooseSaveFolder(name: string, current: string | null): Promise<string | null> {
	if (host) return bridged(host.chooseSaveFolder(name, current));
	if (!window.showDirectoryPicker) throw new Error('Saving folders needs the desktop app or Chrome');
	const parent = await window.showDirectoryPicker({ mode: 'readwrite' });
	const base = folderName(name) || 'Untitled';
	let existing: FileSystemDirectoryHandle | null = null;
	try {
		existing = await parent.getDirectoryHandle(base);
	} catch {
		/* new */
	}
	if (existing) {
		for await (const key of (existing as unknown as { keys(): AsyncIterable<string> }).keys())
			if (!key.startsWith('.')) throw new Error(`“${base}” already exists in ${parent.name}. Rename the project or pick another place.`);
	}
	const h = existing ?? (await parent.getDirectoryHandle(base, { create: true }));
	const dir = `browser:${parent.name}/${base}`;
	handles.set(dir, h);
	return dir;
}

/**
 * A saved project's new name. Desktop: its folder is renamed. The browser can't rename a folder, so there the
 * name changes and the folder keeps its own.
 */
/**
 * The folder a saved project is in, by name. Desktop only: in the browser a project's name isn't tied to its
 * folder (it can't rename one), so there is nothing to compare.
 */
export function savedFolderName(dir: string | null): string | null {
	if (!host || !dir) return null;
	return dir.split(/[\\/]/).filter(Boolean).pop() ?? null;
}

/** Saving a renamed project (desktop): a new project under the new name, or this one's folder renamed. */
export async function askSaveRenamed(from: string, to: string): Promise<'new' | 'rename' | null> {
	if (host) return host.askSaveRenamed(from, to);
	return 'rename';
}

export async function renameProject(dir: string, name: string): Promise<{ dir: string; name: string }> {
	if (host) return bridged(host.renameProject(dir, name));
	return { dir, name };
}

export async function writeProject(dir: string, score: string, takes: { id: string; text: string }[], sound?: SongSound) {
	if (host) return bridged(host.writeProject(dir, score, takes, sound));
	const h = handles.get(dir);
	if (!h) throw new Error('Lost access to the folder; use Save As');
	await writeText(h, 'score.xml', score);
	const td = await h.getDirectoryHandle('takes', { create: true });
	for (const t of takes) await writeText(td, `${t.id}.xml`, t.text);
	if (sound) {
		await writeText(h, 'synth.json', sound.json);
		if (sound.arrangement) await writeText(h, 'arrangement.xml', sound.arrangement);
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

export type ExportFormat = 'gp' | 'mid';

/** Saves an exported file: the save window (desktop), a download (browser). */
export async function saveExport(bytes: Uint8Array, name: string, format: ExportFormat): Promise<string | null> {
	if (host) return bridged(host.saveExport(bytes, name, format));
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
