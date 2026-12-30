/**
 * Electron main process. Allows Web MIDI (without it the page gets no MIDI access), owns file dialogs and
 * project folder I/O, and forwards menu shortcuts to the page so the editor handles them.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell, type MenuItemConstructorOptions } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_NAME = 'Sea of Scribes'; // placeholder; the app name isn't chosen yet
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
let win: BrowserWindow | null = null;

// The built page is served from app://sos/ instead of file://, where Chromium refuses the workers
// alphaTab needs for sound.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

function serveApp() {
	const root = path.join(__dirname, '..', 'dist');
	protocol.handle('app', (req) => {
		const file = path.normalize(path.join(root, decodeURIComponent(new URL(req.url).pathname)));
		if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
		return net.fetch(pathToFileURL(file).href);
	});
}

function createWindow() {
	win = new BrowserWindow({
		width: 1440,
		height: 900,
		minWidth: 720,
		minHeight: 480,
		title: APP_NAME,
		backgroundColor: '#000000',
		webPreferences: {
			preload: path.join(__dirname, 'preload.cjs'),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false
		}
	});
	if (DEV_URL) win.loadURL(DEV_URL);
	else win.loadURL('app://sos/index.html');
	win.webContents.setWindowOpenHandler(({ url }) => {
		shell.openExternal(url);
		return { action: 'deny' };
	});
	win.on('close', (e) => {
		// The page decides whether unsaved changes block closing.
		if (!win || (win as unknown as { forceClose?: boolean }).forceClose) return;
		if (win.webContents.isCrashed() || win.webContents.isLoading()) return;
		e.preventDefault();
		win.webContents.send('app:close-requested');
	});
}

function allowMidi() {
	const ok = new Set(['midi', 'midiSysex']);
	session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(ok.has(permission)));
	session.defaultSession.setPermissionCheckHandler((_wc, permission) => ok.has(permission));
}

/** Menu items send their action to the page instead of acting natively, so the score editor sees them. */
function buildMenu() {
	const send = (action: string) => () => win?.webContents.send('menu', action);
	const isMac = process.platform === 'darwin';
	const template: MenuItemConstructorOptions[] = [
		...(isMac ? [{ label: APP_NAME, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] } as MenuItemConstructorOptions] : []),
		{
			label: 'File',
			submenu: [
				{ label: 'New', accelerator: 'CmdOrCtrl+N', click: send('new') },
				{ label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: send('open') },
				{ label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
				{ label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: send('save-as') },
				{ type: 'separator' },
				{ label: 'Export…', accelerator: 'CmdOrCtrl+E', click: send('export') },
				{ label: 'Export Guitar Pro (.gp)…', click: send('export-gp') },
				{ label: 'Export MIDI (.mid)…', click: send('export-mid') },
				...(isMac ? [] : [{ type: 'separator' } as MenuItemConstructorOptions, { role: 'quit' } as MenuItemConstructorOptions])
			]
		},
		{
			label: 'Edit',
			submenu: [
				{ label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
				{ label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: send('redo') },
				{ type: 'separator' },
				{ label: 'Cut', accelerator: 'CmdOrCtrl+X', click: send('cut') },
				{ label: 'Copy', accelerator: 'CmdOrCtrl+C', click: send('copy') },
				{ label: 'Paste', accelerator: 'CmdOrCtrl+V', click: send('paste') },
				{ label: 'Select All', accelerator: 'CmdOrCtrl+A', click: send('select-all') }
			]
		},
		{
			label: 'View',
			submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }]
		}
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ───────────── project folders: score.xml + takes/ + synth.json + sounds/ ─────────────

interface SongSound {
	json: string;
	files: { name: string; bytes: Uint8Array }[];
	/** The Record tab's arrangement.xml. */
	arrangement?: string;
}

async function readProject(dir: string) {
	const score = await fs.readFile(path.join(dir, 'score.xml'), 'utf8');
	let synth: string | undefined;
	try {
		synth = await fs.readFile(path.join(dir, 'synth.json'), 'utf8');
	} catch {
		/* older project: default sound */
	}
	const sounds: { name: string; bytes: Uint8Array }[] = [];
	try {
		for (const f of await fs.readdir(path.join(dir, 'sounds'))) {
			if (f.startsWith('.')) continue;
			sounds.push({ name: f, bytes: new Uint8Array(await fs.readFile(path.join(dir, 'sounds', f))) });
		}
	} catch {
		/* no sounds */
	}
	const takes: { id: string; text: string }[] = [];
	try {
		for (const f of await fs.readdir(path.join(dir, 'takes'))) {
			if (!f.endsWith('.xml')) continue;
			takes.push({ id: f.slice(0, -4), text: await fs.readFile(path.join(dir, 'takes', f), 'utf8') });
		}
	} catch {
		/* no takes yet */
	}
	let arrangement: string | undefined;
	try {
		arrangement = await fs.readFile(path.join(dir, 'arrangement.xml'), 'utf8');
	} catch {
		/* no arrangement */
	}
	return { dir, name: path.basename(dir), score, takes, synth, sounds, arrangement };
}

function safeId(id: string) {
	if (!/^[\w.-]+$/.test(id)) throw new Error(`Bad take id: ${id}`);
	return id;
}

ipcMain.handle('project:choose-open', async () => {
	const r = await dialog.showOpenDialog(win!, { title: 'Open project folder', properties: ['openDirectory'] });
	if (r.canceled || !r.filePaths[0]) return null;
	return readProject(r.filePaths[0]);
});

ipcMain.handle('project:read', async (_e, dir: string) => readProject(dir));

/** A project name usable as a folder name on every system: no path separators or reserved characters. */
function folderName(name: string) {
	return name
		.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-')
		.replace(/^[\s.]+|[\s.]+$/g, '')
		.slice(0, 120);
}

async function isProject(dir: string) {
	try {
		return (await fs.stat(path.join(dir, 'score.xml'))).isFile();
	} catch {
		return false;
	}
}

/**
 * Save and Save As: the usual save window, its name field holding the project's name. The project is a new
 * folder of that name in the chosen place. Never one that already holds other files, nor another project.
 */
ipcMain.handle('project:choose-save', async (_e, name: string, current: string | null) => {
	const base = folderName(name) || 'Untitled';
	const r = await dialog.showSaveDialog(win!, {
		title: 'Save project',
		buttonLabel: 'Save',
		nameFieldLabel: 'Project name:',
		message: 'Projects are saved as a folder.',
		defaultPath: current ? path.join(path.dirname(current), base) : base,
		properties: ['createDirectory', 'showOverwriteConfirmation']
	});
	if (r.canceled || !r.filePath) return null;
	const dir = path.join(path.dirname(r.filePath), folderName(path.basename(r.filePath)) || base);
	let stat: import('node:fs').Stats | null = null;
	try {
		stat = await fs.stat(dir);
	} catch {
		/* new: made on write */
	}
	if (stat && dir !== current) {
		const shown = path.basename(dir);
		if (!stat.isDirectory()) throw new Error(`A file named “${shown}” is already there. Pick another name.`);
		if (await isProject(dir)) throw new Error(`“${shown}” there is another project. Pick another name, or open it.`);
		if ((await fs.readdir(dir)).some((f) => !f.startsWith('.'))) throw new Error(`The folder “${shown}” there already holds other files. Pick another name.`);
	}
	return dir;
});

/** Renames a saved project's folder (the project's name is its folder's name). */
ipcMain.handle('project:rename', async (_e, dir: string, name: string) => {
	const base = folderName(name);
	if (!base) throw new Error('A name needs at least one letter or number');
	if (!(await isProject(dir))) throw new Error('The project folder is gone; Save As puts it somewhere new');
	const to = path.join(path.dirname(dir), base);
	if (to === dir) return { dir, name: base };
	// A different folder by that name: never write over it. Case-only renames (macOS) are the same folder.
	const clash = await fs.stat(to).then(() => true, () => false);
	if (clash && to.toLowerCase() !== dir.toLowerCase()) throw new Error(`There is already a folder named “${base}” next to it`);
	await fs.rename(dir, to);
	return { dir: to, name: base };
});

ipcMain.handle('project:write', async (_e, dir: string, score: string, takes: { id: string; text: string }[], sound?: SongSound) => {
	await fs.mkdir(path.join(dir, 'takes'), { recursive: true }); // makes the project folder too, on a first save
	await fs.writeFile(path.join(dir, 'score.xml'), score, 'utf8');
	for (const t of takes) await fs.writeFile(path.join(dir, 'takes', `${safeId(t.id)}.xml`), t.text, 'utf8');
	if (sound) {
		await fs.writeFile(path.join(dir, 'synth.json'), sound.json, 'utf8');
		if (sound.arrangement) await fs.writeFile(path.join(dir, 'arrangement.xml'), sound.arrangement, 'utf8');
		if (sound.files.length) await fs.mkdir(path.join(dir, 'sounds'), { recursive: true });
		for (const f of sound.files) await fs.writeFile(path.join(dir, 'sounds', safeId(f.name)), Buffer.from(f.bytes));
	}
	return { dir, name: path.basename(dir) };
});

ipcMain.handle('take:write', async (_e, dir: string, id: string, text: string) => {
	await fs.mkdir(path.join(dir, 'takes'), { recursive: true });
	await fs.writeFile(path.join(dir, 'takes', `${safeId(id)}.xml`), text, 'utf8');
});

// ───────────── the user's library: Music/Sea of Scribes/{presets,samples}/user ─────────────

type LibraryKind = 'presets' | 'samples';
const LIBRARY_FILES: Record<LibraryKind, RegExp> = {
	presets: /\.json$/i,
	samples: /\.(aiff?|aifc|wav|mp3|flac|ogg|opus|m4a|aac)$/i
};

/** The user folder for presets or samples, made if missing. SOS_LIBRARY moves the library (tests use it). */
async function libraryDir(kind: LibraryKind) {
	if (!Object.hasOwn(LIBRARY_FILES, kind)) throw new Error(`Bad library folder: ${kind}`);
	const root = process.env.SOS_LIBRARY || path.join(app.getPath('music'), APP_NAME);
	const dir = path.join(root, kind, 'user');
	await fs.mkdir(dir, { recursive: true });
	return dir;
}

/** A file directly inside the user folder, never outside it. */
async function libraryPath(kind: LibraryKind, file: string) {
	const dir = await libraryDir(kind);
	if (file !== path.basename(file) || file.startsWith('.') || !LIBRARY_FILES[kind].test(file)) throw new Error(`Can't keep this file in the library: ${file}`);
	return path.join(dir, file);
}

async function libraryFiles(kind: LibraryKind) {
	const entries = await fs.readdir(await libraryDir(kind), { withFileTypes: true });
	return entries.filter((e) => e.isFile() && !e.name.startsWith('.') && LIBRARY_FILES[kind].test(e.name)).map((e) => e.name);
}

ipcMain.handle('library:list', async (_e, kind: LibraryKind) => {
	const files = await libraryFiles(kind);
	if (kind !== 'presets') return files.map((file) => ({ file }));
	return Promise.all(files.map(async (file) => ({ file, text: await fs.readFile(await libraryPath(kind, file), 'utf8').catch(() => '') })));
});

ipcMain.handle('library:read', async (_e, kind: LibraryKind, file: string) => {
	const p = await libraryPath(kind, file);
	try {
		return new Uint8Array(await fs.readFile(p));
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
		throw e;
	}
});

ipcMain.handle('library:save-preset', async (_e, file: string, bytes: Uint8Array) => {
	await fs.writeFile(await libraryPath('presets', file), Buffer.from(bytes));
});

ipcMain.handle('library:add-sample', async (_e, file: string, bytes: Uint8Array) => {
	const data = Buffer.from(bytes);
	await libraryPath('samples', file); // checks the name
	for (const name of await libraryFiles('samples')) {
		const p = await libraryPath('samples', name);
		if ((await fs.stat(p)).size === data.length && data.equals(await fs.readFile(p))) return name; // already there
	}
	const { name: stem, ext } = path.parse(file);
	for (let i = 1; ; i++) {
		const name = i === 1 ? file : `${stem} ${i}${ext}`;
		try {
			await fs.writeFile(await libraryPath('samples', name), data, { flag: 'wx' }); // never over another file
			return name;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
		}
	}
});

ipcMain.handle('library:open', async (_e, kind: LibraryKind) => {
	const problem = await shell.openPath(await libraryDir(kind));
	if (problem) throw new Error(problem);
});

const EXPORTS = {
	gp: { title: 'Export Guitar Pro file', filter: { name: 'Guitar Pro 7', extensions: ['gp'] } },
	mid: { title: 'Export MIDI file', filter: { name: 'MIDI', extensions: ['mid'] } }
} as const;

ipcMain.handle('export:save', async (_e, bytes: Uint8Array, defaultName: string, format: keyof typeof EXPORTS) => {
	const kind = EXPORTS[format];
	if (!Object.hasOwn(EXPORTS, format)) throw new Error(`Unknown export: ${format}`);
	const r = await dialog.showSaveDialog(win!, {
		title: kind.title,
		defaultPath: defaultName,
		filters: [{ ...kind.filter, extensions: [...kind.filter.extensions] }]
	});
	if (r.canceled || !r.filePath) return null;
	await fs.writeFile(r.filePath, Buffer.from(bytes));
	return r.filePath;
});

/**
 * Save after renaming a saved project: a new project under the new name (Save As; the old folder is left as it
 * was), or the same project with its folder renamed.
 */
ipcMain.handle('project:ask-save-renamed', async (_e, from: string, to: string) => {
	const r = await dialog.showMessageBox(win!, {
		type: 'question',
		buttons: ['Save as New Project', 'Rename Existing Project', 'Cancel'],
		defaultId: 0,
		cancelId: 2,
		message: 'Do you want to save as a new project, or modify the name of the existing project?',
		detail: `This project’s folder is “${from}”; its name is now “${to}”. A new project leaves “${from}” as it was.`
	});
	return r.response === 0 ? 'new' : r.response === 1 ? 'rename' : null;
});

ipcMain.handle('app:confirm-discard', async (_e, message: string) => {
	const r = await dialog.showMessageBox(win!, {
		type: 'warning',
		buttons: ['Discard', 'Cancel'],
		defaultId: 1,
		cancelId: 1,
		message
	});
	return r.response === 0;
});

// Escape that nothing in the page used (no field, box, menu or range) leaves fullscreen, as in browsers.
ipcMain.on('window:exit-fullscreen', () => {
	if (win?.isFullScreen()) win.setFullScreen(false);
});

ipcMain.on('app:close-now', () => {
	if (!win) return;
	(win as unknown as { forceClose?: boolean }).forceClose = true;
	win.close();
});

app.setName(APP_NAME);
app.whenReady().then(() => {
	serveApp();
	allowMidi();
	buildMenu();
	createWindow();
	app.on('activate', () => {
		if (BrowserWindow.getAllWindows().length === 0) createWindow();
	});
});

app.on('window-all-closed', () => {
	if (process.platform !== 'darwin') app.quit();
});
