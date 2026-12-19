import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('host', {
	platform: process.platform,
	chooseOpenProject: () => ipcRenderer.invoke('project:choose-open'),
	readProject: (dir: string) => ipcRenderer.invoke('project:read', dir),
	chooseSaveFolder: () => ipcRenderer.invoke('project:choose-save'),
	writeProject: (dir: string, score: string, takes: { id: string; text: string }[]) =>
		ipcRenderer.invoke('project:write', dir, score, takes),
	writeTake: (dir: string, id: string, text: string) => ipcRenderer.invoke('take:write', dir, id, text),
	saveGp: (bytes: Uint8Array, defaultName: string) => ipcRenderer.invoke('gp:save', bytes, defaultName),
	confirmDiscard: (message: string) => ipcRenderer.invoke('app:confirm-discard', message),
	closeNow: () => ipcRenderer.send('app:close-now'),
	onMenu: (fn: (action: string) => void) => {
		const h = (_e: unknown, action: string) => fn(action);
		ipcRenderer.on('menu', h);
		return () => ipcRenderer.removeListener('menu', h);
	},
	onCloseRequested: (fn: () => void) => {
		ipcRenderer.on('app:close-requested', fn);
	}
});
