/**
 * Keyboard editing for Notate and Tab. Keys are matched by KeyboardEvent.code so Alt/Option combinations work
 * on Mac. "Mod" is Cmd on Mac and Ctrl elsewhere. Every control here is listed in CONTROLS.md.
 */
import { app, editor, isMac } from './state.svelte';
import { recordKey, undo as undoRecord, redo as redoRecord, rec, copySelected, cutSelected, paste } from './record/record.svelte';
import { host, inElectron } from './platform';
import * as actions from './actions';
import type { Letter } from '../engine/pitch';

let fretBuffer: { value: number; at: number } | null = null;
const FRET_TYPING_MS = 700;

function digitOf(code: string): number | null {
	const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
	return m ? parseInt(m[1], 10) : null;
}

function isTyping(target: EventTarget | null): boolean {
	const el = target as HTMLElement | null;
	if (!el) return false;
	const tag = el.tagName;
	// A focused checkbox or button must not swallow the score's keys.
	if (tag === 'INPUT' && ['checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type)) return false;
	return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Menu-driven actions (Electron menus forward them; in a browser they arrive as keys). */
export function menuAction(action: string) {
	// In a text field these act on the text. Electron's menu takes the shortcut, so it has to be done by hand.
	const textActions: Record<string, string> = { undo: 'undo', redo: 'redo', copy: 'copy', cut: 'cut', paste: 'paste', 'select-all': 'selectAll' };
	if (textActions[action] && isTyping(document.activeElement)) {
		document.execCommand(textActions[action]);
		return;
	}
	// The Record tab has its own undo (its arrangement), and its own copy, cut and paste (clips).
	if (app.tab === 'record' && !app.box && !app.help) {
		const own: Record<string, () => void> = { undo: undoRecord, redo: redoRecord, copy: copySelected, cut: cutSelected, paste };
		if (own[action]) return own[action]();
	}
	if (textActions[action] && (rec.recording || app.render || app.box || app.help || (app.tab !== 'notate' && app.tab !== 'tab'))) return;
	const ed = editor();
	switch (action) {
		case 'undo':
			return ed.undo();
		case 'redo':
			return ed.redo();
		case 'copy':
			return ed.copy();
		case 'cut':
			ed.copy();
			return ed.deleteSelection();
		case 'paste':
			return ed.paste();
		case 'select-all':
			return ed.selectAll();
		case 'save':
			return actions.saveProject();
		case 'save-as':
			return actions.saveProject(true);
		case 'open':
			return actions.openProject();
		case 'new':
			return actions.newProject();
		case 'export':
			app.exporting = !app.exporting;
			return;
		case 'export-gp':
			return actions.exportFile('gp');
		case 'export-mid':
			return actions.exportFile('mid');
	}
}

/**
 * Escape closes the innermost thing first: a field or box (their own handlers), a dialog, menu or list, then a
 * range. Only an Escape none of them used leaves fullscreen, as in browsers and video players.
 */
export function handleKey(e: KeyboardEvent) {
	editKey(e);
	if (e.code === 'Escape' && !e.defaultPrevented && !isTyping(e.target) && !app.box) host?.exitFullscreen();
}

function editKey(e: KeyboardEvent) {
	if (app.help || e.code === 'F1') {
		if (e.code === 'F1') app.help = !app.help;
		else if (e.code === 'Escape') app.help = false;
		else return;
		e.preventDefault();
		return;
	}
	// The export list takes no keys but Esc (and Mod+E, which closes it again).
	if (app.exporting && !((isMac ? e.metaKey : e.ctrlKey) && e.code === 'KeyE')) {
		if (e.code === 'Escape') {
			app.exporting = false;
			e.preventDefault();
		}
		return;
	}
	// Space is the one transport's, on every tab: it stops whatever is playing, or plays this tab's.
	if (e.code === 'Space' && !isTyping(e.target) && !app.box && !e.metaKey && !e.ctrlKey && !e.altKey) {
		e.preventDefault();
		actions.togglePlay();
		return;
	}
	if (app.tab === 'record') {
		if (!isTyping(e.target) && !app.box) recordKey(e, isMac ? e.metaKey : e.ctrlKey);
		return;
	}
	if (app.tab !== 'notate' && app.tab !== 'tab') return;
	if (isTyping(e.target) || app.box) return;
	// While previewing a take the score on screen isn't the one the keys would edit.
	if (app.render) return;
	const ed = editor();
	const mod = isMac ? e.metaKey : e.ctrlKey;
	const view = app.tab;
	const code = e.code;
	const handled = () => e.preventDefault();

	// Mod shortcuts. In Electron the menu delivers undo/redo/copy/paste/save, so skip those keys here.
	// The menu has no Ctrl+Y (an item gets one shortcut), so redo on Y is always handled here.
	if (mod) {
		const menuKeys: Record<string, string> = { KeyZ: e.shiftKey ? 'redo' : 'undo', KeyY: 'redo', KeyC: 'copy', KeyX: 'cut', KeyV: 'paste', KeyS: e.shiftKey ? 'save-as' : 'save', KeyO: 'open', KeyN: 'new', KeyE: 'export', KeyA: 'select-all' };
		if (menuKeys[code]) {
			if (!inElectron || code === 'KeyY') {
				handled();
				menuAction(menuKeys[code]);
			}
			return;
		}
		if (code === 'KeyT') {
			handled();
			app.box = { kind: 'meter', initial: '' };
			return;
		}
		if (code === 'KeyK') {
			handled();
			app.box = { kind: 'key', initial: '' };
			return;
		}
		if (code === 'KeyB') {
			handled();
			ed.insertMeasure();
			return;
		}
		if (code === 'Backspace' || code === 'Delete') {
			handled();
			ed.deleteMeasures();
			return;
		}
		if (code === 'ArrowLeft' || code === 'ArrowRight') {
			handled();
			const dir = code === 'ArrowRight' ? 1 : -1;
			if (e.shiftKey) ed.extend(dir);
			else ed.jumpMeasure(dir);
			return;
		}
		if (view === 'notate' && (code === 'ArrowUp' || code === 'ArrowDown')) {
			handled();
			ed.movePitch(code === 'ArrowUp' ? 1 : -1, 'half');
			return;
		}
		return;
	}

	if (e.altKey) {
		if (code === 'KeyG') {
			handled();
			ed.cycleGrouping();
			return;
		}
		// Alt+Up/Down: the same note on the string above or below (the fret changes, the pitch doesn't).
		if (code === 'ArrowUp' || code === 'ArrowDown') {
			handled();
			ed.shiftString(code === 'ArrowUp' ? -1 : 1);
			return;
		}
		// Alt+2…9: add the note that interval above the chord (Shift: below), as in MuseScore.
		const interval = digitOf(code);
		if (interval !== null && interval >= 2) {
			handled();
			ed.addInterval(interval, e.shiftKey ? -1 : 1);
		}
		return;
	}

	if (e.ctrlKey || e.metaKey) return;

	switch (code) {
		case 'ArrowUp':
		case 'ArrowDown': {
			handled();
			const up = code === 'ArrowUp';
			if (view === 'notate') ed.movePitch(up ? 1 : -1, e.shiftKey ? 'octave' : 'step');
			else if (e.shiftKey) ed.nudgeFret(up ? 1 : -1);
			else ed.moveString(up ? -1 : 1);
			return;
		}
		case 'ArrowLeft':
			handled();
			if (e.shiftKey) ed.changeValue('shorter');
			else ed.left();
			fretBuffer = null;
			return;
		case 'ArrowRight':
			handled();
			if (e.shiftKey) ed.changeValue('longer');
			else ed.right(view);
			fretBuffer = null;
			return;
		case 'Equal':
		case 'NumpadAdd':
			if (view === 'tab') {
				handled();
				ed.changeValue('longer');
			}
			return;
		case 'Minus':
		case 'NumpadSubtract':
			if (view === 'tab') {
				handled();
				ed.changeValue('shorter');
			}
			return;
		case 'Period':
		case 'NumpadDecimal':
			handled();
			ed.toggleDot();
			return;
		case 'KeyT':
			handled();
			app.box = { kind: 'meter', initial: '' };
			return;
		case 'KeyV':
			handled();
			ed.toggleAccent();
			return;
		case 'KeyH':
			handled();
			ed.join('legato');
			return;
		case 'KeyS':
			handled();
			ed.join('slide');
			return;
		case 'KeyR':
			handled();
			ed.toRest();
			return;
		case 'KeyN':
			handled();
			ed.toNote(view);
			return;
		case 'KeyL':
			handled();
			ed.toggleTie();
			return;
		case 'Delete':
		case 'Backspace':
			handled();
			ed.deleteSelection();
			return;
		case 'Slash':
		case 'NumpadDivide':
			handled();
			ed.beam(e.shiftKey ? 'join' : 'break');
			return;
		case 'Escape':
			if (ed.clearRange()) handled();
			return;
	}

	// Shift+B: tempo box. Plain B is the note B.
	if (code === 'KeyB' && e.shiftKey) {
		handled();
		app.box = { kind: 'bpm', initial: '' };
		return;
	}

	if (view === 'notate' && /^Key[A-G]$/.test(code) && !e.shiftKey) {
		handled();
		ed.letter(code.slice(3) as Letter);
		return;
	}

	const digit = digitOf(code);
	if (digit !== null && !e.shiftKey) {
		handled();
		// A range (or any selection in Notate) opens the tuplet box with the digit typed.
		if (ed.hasRange() || view === 'notate') {
			app.box = { kind: 'tuplet', initial: String(digit) };
			return;
		}
		const now = performance.now();
		let fret = digit;
		if (fretBuffer && now - fretBuffer.at < FRET_TYPING_MS) {
			const two = fretBuffer.value * 10 + digit;
			if (two <= ed.settings.maxFret) fret = two;
		}
		fretBuffer = { value: fret, at: now };
		ed.fret(fret);
	}
}
