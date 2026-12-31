/**
 * App actions shared by the keyboard, the menus and the buttons.
 */
import { app, editor, setEditor, say, takes } from './state.svelte';
import { Editor } from '../engine/editor';
import { emptyScore } from '../engine/model';
import { readScore } from '../engine/scoreXml';
import { readTake, writeTake } from '../engine/take';
import { exportGp, exportMidi } from '../engine/adapter/alphatab';
import * as platform from './platform';
import { takeMeters } from './recorder';
import { player } from './player';
import { songSound, loadSongSound } from './synth/synth.svelte';
import * as arrangement from './record/record.svelte';
import { arrangementFiles, loadArrangement, rec, songTimeline } from './record/record.svelte';

function errorText(e: unknown) {
	return e instanceof Error ? e.message : String(e);
}

/** A saved project renamed in the top bar whose folder still has the old name (desktop): not saved yet. */
function renamedSinceSave(): string | null {
	const folder = platform.savedFolderName(app.project.dir);
	return folder && folder !== app.project.name ? folder : null;
}

async function okToDiscard(): Promise<boolean> {
	if (!editor().dirty && !renamedSinceSave()) return true;
	return platform.confirmDiscard('Discard unsaved changes?');
}

export async function newProject() {
	if (!(await okToDiscard())) return;
	takes.clear();
	setEditor(new Editor(emptyScore()));
	app.project = { dir: null, name: 'Untitled' };
	await loadSongSound();
	await loadArrangement();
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
		await loadArrangement(p.arrangement, p.sounds);
		say(`Opened ${p.name}${missing.length ? ` — sound files missing: ${missing.join(', ')}` : ''}`);
	} catch (e) {
		say(`Open failed: ${errorText(e)}`);
	}
}

let savingTimer: ReturnType<typeof setTimeout> | undefined;
/** "Saving…", then "Saved" (or "Not saved") beside the project name for a few seconds. */
function savingNote(state: 'saving' | 'saved' | 'failed') {
	clearTimeout(savingTimer);
	app.saving = state;
	if (state !== 'saving') savingTimer = setTimeout(() => (app.saving = null), state === 'saved' ? 2500 : 5000);
}

export async function saveProject(saveAs = false) {
	let started = false;
	try {
		let dir = app.project.dir;
		// Renamed since the last save: a new project (Save As, the old folder left alone), or this one renamed.
		const was = saveAs ? null : renamedSinceSave();
		if (was && dir) {
			const choice = await platform.askSaveRenamed(was, app.project.name);
			if (!choice) return;
			if (choice === 'new') saveAs = true;
			else {
				const r = await platform.renameProject(dir, app.project.name);
				dir = r.dir;
				app.project = { dir: r.dir, name: r.name };
			}
		}
		if (!dir || saveAs) dir = await platform.chooseSaveFolder(app.project.name, app.project.dir);
		if (!dir) return;
		started = true;
		savingNote('saving');
		const ed = editor();
		const all = [...takes.entries()]
			.filter(([, v]) => saveAs || !v.saved)
			.map(([id, v]) => ({ id, text: writeTake(v.take) }));
		const sound = await songSound();
		const arr = arrangementFiles();
		if (arr) {
			sound.arrangement = arr.text;
			if (arr.audio) sound.files.push(arr.audio);
		}
		const r = await platform.writeProject(dir, ed.toXml(), all, sound);
		for (const v of takes.values()) v.saved = true;
		ed.dirty = false;
		// The desktop app names the project after its folder; the browser keeps the name given (it can't rename one).
		const name = platform.inElectron ? r.name : app.project.name;
		app.project = { dir: r.dir, name };
		app.rev++;
		say(`Saved ${name}`);
		savingNote('saved');
	} catch (e) {
		say(`Save failed: ${errorText(e)}`);
		// A refused place (the save window) isn't a failed save: the project is as it was.
		if (started) savingNote('failed');
	}
}

/**
 * The name in the top bar. Only the name changes: a saved project's next Save asks whether it is a new project or
 * this one renamed (desktop), so renaming never moves a folder by itself.
 */
export async function renameProject(text: string): Promise<boolean> {
	const name = platform.folderName(text.trim());
	if (!name) {
		say('A name needs at least one letter or number');
		return false;
	}
	if (name === app.project.name) return true;
	try {
		const dir = app.project.dir;
		app.project = { dir, name };
		if (!dir) say(`Named ${name}. Projects are saved as a folder of that name.`);
		else if (platform.savedFolderName(dir))
			say(`Renamed to ${name}. Save asks whether it's a new project or this one renamed.`);
		else say(`Renamed to ${name}. In the browser its folder keeps its name; Save As makes a new one.`);
		return true;
	} catch (e) {
		say(`Rename failed: ${errorText(e)}`);
		return false;
	}
}

/** Exports the song as Guitar Pro 7 or MIDI, named after the project. */
export async function exportFile(format: platform.ExportFormat) {
	app.exporting = false;
	try {
		const { bytes, warnings } = (format === 'gp' ? exportGp : exportMidi)(editor().score, app.project.name);
		const where = await platform.saveExport(bytes, `${app.project.name || 'score'}.${format}`, format);
		if (where) say(`Exported ${where}${warnings.length ? ` — ${warnings.join(' ')}` : ''}`);
	} catch (e) {
		say(`Export failed: ${errorText(e)}`);
	}
}

/**
 * One transport for the whole app. Two things can play: the score (alphaTab, from the selected note, on Notate and
 * Tab) and the arrangement (the Record tab, from its playhead). Whichever is running keeps running when the window
 * tab changes, and Play, Stop and Space act on it from any tab; only when nothing is running does Play start the
 * one belonging to the tab in front. Recording always happens on the Record tab.
 */
export const arrangementRunning = () => rec.playing || !!rec.recording;

export function togglePlay() {
	if (arrangementRunning()) return arrangement.stop();
	if (app.playing) return player.stop();
	if (app.tab === 'record') return arrangement.play();
	player.toggle();
}

export function stop() {
	if (arrangementRunning()) arrangement.stop();
	player.stop();
}

/**
 * Record: on the Record tab, into the armed lane from the playhead. From Notate or Tab it goes to the Record tab first
 * and records from the selected measure.
 */
export function toggleRecord() {
	if (rec.recording) return arrangement.stop();
	if (app.render) return say('Commit or cancel the render first');
	player.stop();
	if (app.tab !== 'record') {
		const [m] = editor().selectedMeasures();
		rec.playhead = rec.position = songTimeline().measures[m]?.q ?? 0;
		app.tab = 'record';
	}
	arrangement.record();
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
