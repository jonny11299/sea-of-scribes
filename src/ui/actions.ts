/**
 * App actions shared by the keyboard, the menus and the buttons.
 */
import { app, editor, setEditor, say, takes } from './state.svelte';
import { Editor } from '../engine/editor';
import { emptyScore } from '../engine/model';
import { readScore } from '../engine/scoreXml';
import { readTake, writeTake } from '../engine/take';
import { exportGp } from '../engine/adapter/alphatab';
import * as platform from './platform';
import { startRecording, stopRecording, isRecording, takeMeters } from './recorder';
import { player } from './player';
import { songSound, loadSongSound } from './synth/synth.svelte';

function errorText(e: unknown) {
	return e instanceof Error ? e.message : String(e);
}

async function okToDiscard(): Promise<boolean> {
	if (!editor().dirty) return true;
	return platform.confirmDiscard('Discard unsaved changes?');
}

export async function newProject() {
	if (!(await okToDiscard())) return;
	takes.clear();
	setEditor(new Editor(emptyScore()));
	app.project = { dir: null, name: 'Untitled' };
	await loadSongSound();
	say('New score');
}

export async function openProject() {
	if (!(await okToDiscard())) return;
	try {
		const p = await platform.chooseOpenProject();
		if (!p) return;
		const ed = new Editor(readScore(p.score));
		takes.clear();
		for (const t of p.takes) {
			try {
				takes.set(t.id, { take: readTake(t.text), saved: true });
			} catch (e) {
				say(`Take ${t.id} could not be read: ${errorText(e)}`);
			}
		}
		setEditor(ed);
		app.project = { dir: p.dir, name: p.name };
		const missing = await loadSongSound(p.synth, p.sounds);
		say(`Opened ${p.name}${missing.length ? ` — sound files missing: ${missing.join(', ')}` : ''}`);
	} catch (e) {
		say(`Open failed: ${errorText(e)}`);
	}
}

export async function saveProject(saveAs = false) {
	try {
		let dir = app.project.dir;
		if (!dir || saveAs) dir = await platform.chooseSaveFolder();
		if (!dir) return;
		const ed = editor();
		const all = [...takes.entries()]
			.filter(([, v]) => saveAs || !v.saved)
			.map(([id, v]) => ({ id, text: writeTake(v.take) }));
		const r = await platform.writeProject(dir, ed.toXml(), all, await songSound());
		for (const v of takes.values()) v.saved = true;
		ed.dirty = false;
		app.project = { dir: r.dir, name: r.name };
		app.rev++;
		say(`Saved ${r.name}`);
	} catch (e) {
		say(`Save failed: ${errorText(e)}`);
	}
}

export async function exportGuitarPro() {
	try {
		const { bytes, warnings } = exportGp(editor().score, app.project.name);
		const where = await platform.saveGp(bytes, `${app.project.name || 'score'}.gp`);
		if (where) say(`Exported ${where}${warnings.length ? ` — ${warnings.join(' ')}` : ''}`);
	} catch (e) {
		say(`Export failed: ${errorText(e)}`);
	}
}

export function togglePlay() {
	if (isRecording()) return stopRecord();
	player.toggle();
}

export function stop() {
	if (isRecording()) return stopRecord();
	player.stop();
}

export function toggleRecord() {
	if (isRecording()) return stopRecord();
	if (app.render) return say('Commit or cancel the render first');
	player.stop();
	startRecording();
}

function stopRecord() {
	const take = stopRecording();
	if (!take) return;
	takes.set(take.id, { take, saved: false });
	if (app.project.dir) {
		platform
			.writeTake(app.project.dir, take.id, writeTake(take))
			.then(() => {
				const t = takes.get(take.id);
				if (t) t.saved = true;
			})
			.catch((e) => say(`Take not saved: ${errorText(e)}`));
	}
	app.render = { take, start: take.measure };
	say(`Recorded ${take.notes.length} notes. Pick a grid and commit.`);
}

/** Re-render: reopen the render panel with the take of the selected notes. */
export function reRender() {
	const ed = editor();
	const ids = ed.selectedTakes();
	if (!ids.length) return say('Select notes that came from a recording');
	const entry = takes.get(ids[0]);
	if (!entry) return say(`Take ${ids[0]} isn't in this project`);
	const start = ed.takeStart(ids[0]);
	app.render = { take: entry.take, replaceTake: ids[0], start: start < 0 ? entry.take.measure : start };
}

export { takeMeters };
