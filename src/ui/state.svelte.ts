/**
 * App-wide UI state. The score itself lives in the engine's Editor (plain TypeScript); the UI re-reads it
 * whenever `app.rev` changes.
 */
import { untrack } from 'svelte';
import { Editor } from '../engine/editor';
import { emptyScore, type Score, type Pitch } from '../engine/model';
import type { Take } from '../engine/take';
import type { GridId } from '../engine/quantize';
import { DEFAULT_VELOCITY, type VelocitySettings } from '../engine/velocity';
import type { TuningDef } from '../engine/tunings';
import type { Theme } from './themes';

export type { Theme };

export type WindowTab = 'notate' | 'tab' | 'record' | 'synth' | 'settings';
export type Box = { kind: 'meter' | 'tuplet' | 'key' | 'bpm'; initial: string } | null;

export interface Settings {
	theme: Theme;
	/** Notation size. */
	zoom: number;
	groupSize: number;
	maxFret: number;
	midiInputId: string | null;
	stepEntry: boolean;
	/** Open-string MIDI note the Mustang reports on channels 1–6 (high E → low E). */
	mustangOpen: number[];
	chordWindowMs: number;
	countIn: number;
	metronome: boolean;
	metronomeVolume: number;
	accentGroups: boolean;
	defaultGrids: GridId[];
	commitMode: 'overwrite' | 'merge';
	legato: boolean;
	/** ms within which a same-string note with the strum's velocity counts as a hammer-on / pull-off. */
	legatoWindowMs: number;
	velocity: VelocitySettings;
	customTunings: TuningDef[];
	showAdditiveTime: boolean;
	/** Sound notes as they are placed or moved. */
	soundOnEdit: boolean;
	/** Settings › Appearance › Text size: scales every font size, in every theme (1 = 100%). */
	textScale: number;
	/** Moving displays, transitions and a gliding playhead. Off, nothing redraws just to move. */
	animations: boolean;
	/** Notate and Tab: the instrument being edited, or every instrument stacked as a full score. */
	scoreView: 'part' | 'all';
}

export const ZOOMS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const DEFAULT_SETTINGS: Settings = {
	theme: 'dark',
	zoom: 1.25,
	groupSize: 8,
	maxFret: 24,
	midiInputId: null,
	stepEntry: true,
	mustangOpen: [64, 59, 55, 50, 45, 40],
	chordWindowMs: 30,
	countIn: 1,
	metronome: true,
	metronomeVolume: 0.7,
	accentGroups: true,
	defaultGrids: ['1/16'],
	commitMode: 'overwrite',
	legato: false,
	legatoWindowMs: 400,
	velocity: DEFAULT_VELOCITY,
	customTunings: [],
	showAdditiveTime: false,
	soundOnEdit: true,
	animations: false,
	textScale: 1.1,
	scoreView: 'part'
};

const KEY = 'sos.settings.v1';

/** Text size is one of 70%–130% in steps of 5; any other saved size snaps to the nearest choice. */
export function textScaleChoice(scale: unknown): number {
	const n = Number(scale);
	if (!Number.isFinite(n)) return DEFAULT_SETTINGS.textScale;
	return Math.min(130, Math.max(70, Math.round(n * 20) * 5)) / 100;
}

function loadSettings(): Settings {
	try {
		const raw = localStorage.getItem(KEY);
		if (raw) {
			const s: Settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
			s.textScale = textScaleChoice(s.textScale);
			return s;
		}
	} catch {
		/* first run */
	}
	return structuredClone(DEFAULT_SETTINGS);
}

export const app = $state({
	tab: 'notate' as WindowTab,
	/** The open side tab, if any. */
	panel: null as 'recording' | 'tuning' | 'mixer' | null,
	settings: loadSettings(),
	rev: 0,
	project: { dir: null as string | null, name: 'Untitled' },
	/** The note beside the project name while and just after saving. */
	saving: null as null | 'saving' | 'saved' | 'failed',
	/** The export list (top bar) is open. */
	exporting: false,
	playing: false,
	playerReady: false,
	recording: false as false | 'count-in' | 'recording',
	box: null as Box,
	help: false,
	/** Render panel: the take being rendered, and whether it replaces an earlier render. */
	render: null as { take: Take; replaceTake?: string; start: number } | null,
	/** Bumped whenever the render preview changes (the preview score itself is kept un-proxied). */
	previewRev: 0,
	previewOn: false,
	status: '',
	warnings: [] as string[],
	/** Live velocity meter: recent incoming hits. */
	hits: [] as { vel: number; t: number }[]
});

export const takes = new Map<string, { take: Take; saved: boolean }>();

let current = new Editor(emptyScore());
let unsubscribe = current.onChange(() => app.rev++);
/** Set by the player; editors call it to sound placed and moved notes. */
export const sound: { fn: (pitches: Pitch[]) => void } = { fn: () => {} };
current.onSound = (p) => sound.fn(p);

export function editor(): Editor {
	return current;
}

export function setEditor(ed: Editor) {
	unsubscribe();
	current = ed;
	current.settings.groupSize = app.settings.groupSize;
	current.settings.maxFret = app.settings.maxFret;
	unsubscribe = current.onChange(() => app.rev++);
	current.onSound = (p) => sound.fn(p);
	app.rev++;
}

export function saveSettings() {
	localStorage.setItem(KEY, JSON.stringify($state.snapshot(app.settings)));
	current.settings.groupSize = app.settings.groupSize;
	current.settings.maxFret = app.settings.maxFret;
	applyAppearance();
	app.rev++;
}

/** Theme, animations and text size go on <html>: at start and whenever a setting is saved. */
function applyAppearance() {
	const root = document.documentElement;
	root.dataset.theme = app.settings.theme;
	root.dataset.animations = app.settings.animations ? 'on' : 'off';
	root.style.setProperty('--font-scale', String(app.settings.textScale));
}
applyAppearance();

let previewScore: Score | null = null;

/** Shows a score instead of the editor's while the render panel previews (null to stop). */
export function setPreview(score: Score | null) {
	previewScore = score;
	app.previewOn = !!score;
	// Untracked: the render panel calls this from an effect, which must not depend on what it bumps.
	untrack(() => app.previewRev++);
}

export function preview(): Score | null {
	return previewScore;
}

export function say(message: string) {
	app.status = message;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
