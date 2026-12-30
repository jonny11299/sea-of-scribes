/**
 * Every control, in the order a newcomer would want to learn them. The Settings glossary and the
 * F1 list both read this, so they can't drift apart. Keep it in step with keys.ts.
 */
import { isMac } from './state.svelte';

export interface GlossaryRow {
	keys: string;
	does: string;
	/** Where Tab differs from Notate. */
	tab?: string;
}

export interface GlossarySection {
	title: string;
	intro?: string;
	rows: GlossaryRow[];
}

export const MOD = isMac ? '⌘ Cmd' : 'Ctrl';
export const ALT = isMac ? '⌥ Option' : 'Alt';

export const GLOSSARY: GlossarySection[] = [
	{
		title: 'Getting around',
		intro:
			'Notate shows the music as notes on a staff; Tab shows guitar strings and frets. Both edit the same song. A yellow box is the cursor: the note you are on.',
		rows: [
			{ keys: '← →', does: 'Previous / next note. Going past the last note adds a new one.', tab: 'Past the end adds an empty slot for a fret.' },
			{ keys: '↑ ↓', does: 'Move the note up or down one step of the key.', tab: 'Move the cursor to the string above or below.' },
			{ keys: 'Click a note', does: 'Put the cursor on it.', tab: 'Also picks that string.' },
			{ keys: 'Click after the last note, or on a rest', does: 'Place a note at the pitch you clicked. A faint note under the mouse shows where it will go.', tab: 'Place an open-string note on the string you clicked.' },
			{ keys: 'Click the key or time signature', does: 'Change it from that measure. With no sharps or flats, the key is the thin strip after the clef.', tab: 'Time signature only.' },
			{ keys: 'Hover a barline', does: '+ adds a measure there; ≡ changes the time signature, key or tempo from the next measure.' },
			{ keys: 'Instrument tabs', does: 'Under the toolbar (and above Preset on the Synth Engine page): click one to edit that instrument. Click the current name to rename it; the dot picks its colour; + Instrument adds one (up to six).' },
			{ keys: 'This instrument / All instruments', does: 'Show the instrument you are editing, or every instrument stacked. In All, click a staff (or its coloured bar) to edit that instrument.' },
			{ keys: 'Mixer tab', does: 'Each instrument’s level, pan, mute (M) and solo (S). Click the current one’s name to rename it.' },
			{ keys: 'Space', does: 'Play from the cursor. Space again stops.' },
			{ keys: 'Escape', does: 'Drop a selected range back to a single note. With nothing open or selected, leave full screen.' }
		]
	},
	{
		title: 'Writing notes',
		intro: 'A new note takes the length shown at the bottom of the window ("new: 8th"). Change it with Shift + ← → before typing, or with the note buttons in the toolbar.',
		rows: [
			{ keys: 'A B C D E F G', does: 'Write that note, in the octave closest to the note before, and move on.', tab: 'Letters do nothing in Tab; type frets.' },
			{ keys: '0 – 9', does: 'With a few notes selected: make them a tuplet (see Hotkeys).', tab: 'Type a fret on the cursor string. Two digits quickly make 10 – 24.' },
			{ keys: 'R', does: 'Turn the note into a rest.' },
			{ keys: 'N', does: 'Turn a rest back into a note, with the pitch of the note before it.' },
			{ keys: 'Delete / Backspace', does: 'A note becomes a rest; a rest is removed.' },
			{ keys: 'Your guitar', does: 'With step entry on (Editing settings), notes you play land at the cursor.' }
		]
	},
	{
		title: 'Shift: bigger moves',
		intro: 'Shift makes the arrow keys change the note instead of moving around.',
		rows: [
			{ keys: 'Shift + ↑ ↓', does: 'Move the note up or down an octave.', tab: 'Fret up or down one on the same string.' },
			{ keys: 'Shift + ← →', does: 'Shorter / longer: 8th ↔ quarter ↔ half…, in place: nothing after it moves. Shorter leaves rests after it. Longer writes over its own measure, and over the barline only into rests (at the end of the song it ties into a new measure).', tab: 'Same; + and − work too.' },
			{ keys: 'Shift + click', does: 'Select everything from the cursor to that note.' },
			{ keys: 'Shift + B', does: 'Tempo (BPM) box.' },
			{ keys: 'Shift + /', does: 'Beam this note to the one before it, even across a beat group. Press again to undo.' }
		]
	},
	{
		title: `${MOD}: half steps, measures and the file`,
		intro: isMac ? 'On a Mac this is the ⌘ Command key.' : 'On Windows this is the Ctrl key.',
		rows: [
			{ keys: `${MOD} + ↑ ↓`, does: 'Move the note a half step (B → B♭, C → C♯; a note in the key keeps its name).', tab: 'Nothing in Tab.' },
			{ keys: `${MOD} + ← →`, does: 'Jump to the previous / next measure.' },
			{ keys: `${MOD} + Shift + ← →`, does: 'Grow or shrink the selection a note at a time.' },
			{ keys: `${MOD} + A`, does: 'Select every note.' },
			{ keys: `${MOD} + B`, does: 'Add a measure after this one.' },
			{ keys: `${MOD} + Backspace`, does: 'Delete the selected measures.' },
			{ keys: 'Click above or below the selected note', does: 'Add that pitch to the chord; the ghost note shows it first. The first click on a note selects it.', tab: 'In Tab, type a fret on another string.' },
			{ keys: `${MOD} + click a note head`, does: 'Take that pitch out of the chord.' },
			{ keys: `${MOD} + T  /  ${MOD} + K`, does: 'Time signature box / key signature box.' },
			{ keys: `${MOD} + Z  /  ${MOD} + Shift + Z`, does: isMac ? 'Undo / redo.' : 'Undo / redo. Ctrl + Y redoes too.' },
			{ keys: `${MOD} + C  X  V`, does: 'Copy, cut, paste. Paste writes over the selection from its start; paste again to repeat it after.' },
			{ keys: `${MOD} + S  /  ${MOD} + Shift + S`, does: 'Save / save as. Projects are saved as a folder, named after the project, in the place you pick. After a rename, Save asks: a new project, or this one renamed.' },
			{ keys: 'Click the project name (top right)', does: 'Rename the project; Enter or a click away keeps it, Esc doesn’t. A saved project’s folder is renamed too.' },
			{ keys: `${MOD} + O  /  ${MOD} + N`, does: 'Open a song / start a new one.' },
			{ keys: `${MOD} + E`, does: 'Open the export list: Guitar Pro 7 (.gp) or MIDI (.mid). Esc closes it.' }
		]
	},
	{
		title: `${ALT}`,
		rows: [
			{ keys: `${ALT} + G`, does: 'Rotate how the measure is grouped: 3+2+2 → 2+2+3 → 2+3+2.' },
			{ keys: `${ALT} + ↑ ↓`, does: 'Move the note to the string above or below, keeping its pitch (the fret changes).', tab: 'The note on the cursor string; the cursor goes with it.' },
			{ keys: `${ALT} + 2 … 9`, does: 'Add a note that interval above the chord: 3 a third, 5 a fifth (in the key). With Shift, below.' }
		]
	},
	{
		title: 'Hotkeys',
		intro: 'Single keys that change the note at the cursor (or every selected note).',
		rows: [
			{ keys: '.', does: 'Dotted on / off.' },
			{ keys: 'L', does: 'Tie to the next note of the same pitch.' },
			{ keys: 'V', does: 'Accent.' },
			{ keys: 'H', does: 'Hammer-on or pull-off from the note before.' },
			{ keys: 'S', does: 'Slide from the note before.' },
			{ keys: 'T', does: 'Time signature box.' },
			{ keys: '/', does: 'Beams are the bars that link 8th notes and shorter. / starts a new beam at this note, cutting it off from the note before. Press again to undo.' },
			{ keys: '0 – 9 with notes selected', does: 'Tuplet box: 3 makes a triplet, 5:4 five in the time of four. The time it frees becomes rests; a longer one writes over what follows and splits over the barline.' },
			{ keys: 'F1', does: 'This list, anywhere.' }
		]
	},
	{
		title: 'The boxes',
		intro: 'Time signature, key, tempo and tuplet boxes all work the same way.',
		rows: [
			{ keys: 'Enter', does: 'Apply here: the selected measures.' },
			{ keys: 'Shift + Enter', does: 'Time signature only: apply onwards, until the next time signature change or the end of the song.' },
			{ keys: 'Escape', does: 'Close without changing anything.' },
			{ keys: 'What to type', does: 'Time: 7/8 or 8+7+8/16 (the plus signs set the grouping). Key: 2#, 3b, 0 or a name like D. Tempo: a number. Tuplet: 3 or 5:4.' }
		]
	},
	{
		title: 'Recording',
		rows: [
			{ keys: 'Record button', does: 'Count in and record from the cursor measure to the click.' },
			{ keys: 'Space', does: 'Stop recording.' },
			{ keys: 'Render take panel', does: 'After a take: choose its rhythm grid, preview it, then commit it to the score.' },
			{ keys: 'Click checkbox', does: 'Metronome on or off.' }
		]
	},
	{
		title: 'The Record tab',
		intro:
			'An arrangement of takes over time, a lane per instrument and an audio lane, kept apart from the score until you write a clip into it. On this tab the transport above plays and records the arrangement.',
		rows: [
			{ keys: 'Drop a MIDI file on a lane', does: 'A clip of its notes where you drop it. A file with its own tempo asks: take on its tempo and meter, fit it to the song, or keep its timing exact.' },
			{ keys: 'Drop an audio file', does: 'Puts it on the audio lane, to play along with. Drag it to move it in time.' },
			{ keys: 'Click the ruler or a lane', does: 'Put the playhead there (on the grid; Alt: anywhere).' },
			{ keys: 'Drag a clip', does: 'Move it, also to another lane. Its edges trim it; the corner handles of a selected clip stretch it. Alt: off the grid.' },
			{ keys: 'S', does: 'Split the selected clip at the playhead.' },
			{ keys: `${MOD} D`, does: 'Duplicate the selected clip, right after it.' },
			{ keys: 'Delete', does: 'Remove the selected clip (its take stays with the song).' },
			{ keys: `${MOD} Z, ${MOD} ⇧ Z`, does: 'Undo and redo on the Record tab.' },
			{ keys: '+ / −, or ' + MOD + ' scroll', does: 'Zoom in and out.' },
			{ keys: 'Space', does: 'Play the arrangement from the playhead, or stop.' },
			{ keys: '● on a lane', does: 'Arm it: Record records into it, and MIDI you play is heard through its instrument.' },
			{ keys: 'Offset knob', does: 'Play a lane (and write it to the score) earlier or later, to undo a steady latency.' },
			{ keys: 'Write to score…, or double-click a clip', does: 'Quantize the clip into its instrument’s score through the Render panel.' }
		]
	}
];
