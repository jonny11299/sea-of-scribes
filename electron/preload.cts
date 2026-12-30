import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('host', {
	platform: process.platform,
	chooseOpenProject: () => ipcRenderer.invoke('project:choose-open'),
	readProject: (dir: string) => ipcRenderer.invoke('project:read', dir),
	chooseSaveFolder: (name: string, current: string | null) => ipcRenderer.invoke('project:choose-save', name, current),
	renameProject: (dir: string, name: string) => ipcRenderer.invoke('project:rename', dir, name),
	writeProject: (
		dir: string,
		score: string,
		takes: { id: string; text: string }[],
		sound?: { json: string; files: { name: string; bytes: Uint8Array }[] }
	) => ipcRenderer.invoke('project:write', dir, score, takes, sound),
	writeTake: (dir: string, id: string, text: string) => ipcRenderer.invoke('take:write', dir, id, text),
	saveExport: (bytes: Uint8Array, defaultName: string, format: string) => ipcRenderer.invoke('export:save', bytes, defaultName, format),
	libraryList: (kind: string) => ipcRenderer.invoke('library:list', kind),
	libraryRead: (kind: string, file: string) => ipcRenderer.invoke('library:read', kind, file),
	librarySavePreset: (file: string, bytes: Uint8Array) => ipcRenderer.invoke('library:save-preset', file, bytes),
	libraryAddSample: (file: string, bytes: Uint8Array) => ipcRenderer.invoke('library:add-sample', file, bytes),
	libraryOpen: (kind: string) => ipcRenderer.invoke('library:open', kind),
	confirmDiscard: (message: string) => ipcRenderer.invoke('app:confirm-discard', message),
	askSaveRenamed: (from: string, to: string) => ipcRenderer.invoke('project:ask-save-renamed', from, to),
	closeNow: () => ipcRenderer.send('app:close-now'),
	exitFullscreen: () => ipcRenderer.send('window:exit-fullscreen'),
	onMenu: (fn: (action: string) => void) => {
		const h = (_e: unknown, action: string) => fn(action);
		ipcRenderer.on('menu', h);
		return () => ipcRenderer.removeListener('menu', h);
	},
	onCloseRequested: (fn: () => void) => {
		ipcRenderer.on('app:close-requested', fn);
	}
});
