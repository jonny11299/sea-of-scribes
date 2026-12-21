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
				{ label: 'Export Guitar Pro (.gp)…', accelerator: 'CmdOrCtrl+E', click: send('export-gp') },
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

// ───────────── project folders: score.xml + takes/ ─────────────

async function readProject(dir: string) {
	const score = await fs.readFile(path.join(dir, 'score.xml'), 'utf8');
	const takes: { id: string; text: string }[] = [];
	try {
		for (const f of await fs.readdir(path.join(dir, 'takes'))) {
			if (!f.endsWith('.xml')) continue;
			takes.push({ id: f.slice(0, -4), text: await fs.readFile(path.join(dir, 'takes', f), 'utf8') });
		}
	} catch {
		/* no takes yet */
	}
	return { dir, name: path.basename(dir), score, takes };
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

ipcMain.handle('project:choose-save', async () => {
	const r = await dialog.showOpenDialog(win!, {
		title: 'Choose or create a project folder',
		buttonLabel: 'Save here',
		properties: ['openDirectory', 'createDirectory']
	});
	if (r.canceled || !r.filePaths[0]) return null;
	return r.filePaths[0];
});

ipcMain.handle('project:write', async (_e, dir: string, score: string, takes: { id: string; text: string }[]) => {
	await fs.mkdir(path.join(dir, 'takes'), { recursive: true });
	await fs.writeFile(path.join(dir, 'score.xml'), score, 'utf8');
	for (const t of takes) await fs.writeFile(path.join(dir, 'takes', `${safeId(t.id)}.xml`), t.text, 'utf8');
	return { dir, name: path.basename(dir) };
});

ipcMain.handle('take:write', async (_e, dir: string, id: string, text: string) => {
	await fs.mkdir(path.join(dir, 'takes'), { recursive: true });
	await fs.writeFile(path.join(dir, 'takes', `${safeId(id)}.xml`), text, 'utf8');
});

ipcMain.handle('gp:save', async (_e, bytes: Uint8Array, defaultName: string) => {
	const r = await dialog.showSaveDialog(win!, {
		title: 'Export Guitar Pro file',
		defaultPath: defaultName,
		filters: [{ name: 'Guitar Pro 7', extensions: ['gp'] }]
	});
	if (r.canceled || !r.filePath) return null;
	await fs.writeFile(r.filePath, Buffer.from(bytes));
	return r.filePath;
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
