/**
 * Thin handle on the alphaTab player, owned by the ScoreView that creates the API.
 *
 * alphaTab runs the transport, the cursor and the click. Each part's sound comes from its instrument's Synth
 * Engine: the MIDI alphaTab generates for the score is handed to them, and alphaTab's own track for that part is
 * silenced. A part set to General MIDI on the Synth Engine page plays through alphaTab as before.
 */
import * as alphaTab from '@coderline/alphatab';
import { app, say, editor, sound } from './state.svelte';
import { soundBeat } from '../engine/adapter/alphatab';
import type { Pitch } from '../engine/model';
import { trackTuning, partGain } from '../engine/model';
import { openStrings } from '../engine/tunings';
import { partNotes, type SongEvent } from '../audio/song';
import { engine, playback, synth, setOnEngineChange, partPlaysSynth } from './synth/synth.svelte';
import { rec, songTimeline } from './record/record.svelte';
import { secToQ } from '../engine/timeline';

let api: alphaTab.AlphaTabApi | null = null;
let startTick: () => number = () => 0;

const useSynth = () => synth.patch.engine === 'synth';

// General MIDI note sounds. Every edit redraws the score, and alphaTab stops its synth when it loads the new
// playback, which would cut a note sound off at once. So a sound waits for that load (or a short timeout, if
// nothing redraws). Synth Engine note sounds play at once.
let pending: Pitch[] | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
/** While a note sound rings alphaTab ignores play(), so Play clears it first. */
let ringingUntil = 0;
const RING_MS = 700;

function playPending() {
	clearTimeout(pendingTimer);
	const pitches = pending;
	pending = null;
	if (!pitches || !api || app.playing || rec.recording || !api.isReadyForPlayback) return;
	try {
		api.playBeat(soundBeat(editor().score, pitches, editor().part));
		ringingUntil = performance.now() + RING_MS;
	} catch (e) {
		// A missed note sound is harmless; dev builds report it so the browser tests catch it.
		if (import.meta.env.DEV) console.error('Note sound failed', e);
	}
}

/** alphaTab's MIDI → plain events for the Synth Engine. Tracks 0 … parts − 1 are the parts; the click is last. */
function toSongEvents(file: alphaTab.midi.MidiFile): SongEvent[] {
	const out: SongEvent[] = [];
	for (const e of file.events) {
		if (e instanceof alphaTab.midi.NoteOnEvent)
			out.push({
				kind: 'on',
				tick: e.tick,
				track: e.track,
				channel: e.channel,
				key: e.noteKey,
				vel: e.noteVelocity
			});
		else if (e instanceof alphaTab.midi.NoteOffEvent)
			out.push({
				kind: 'off',
				tick: e.tick,
				track: e.track,
				channel: e.channel,
				key: e.noteKey,
				vel: e.noteVelocity
			});
		else if (e instanceof alphaTab.midi.TempoChangeEvent)
			out.push({ kind: 'tempo', tick: e.tick, usq: e.microSecondsPerQuarterNote });
	}
	return out;
}


export const player = {
	/** `from` gives the tick playback starts at (the cursor). */
	attach(a: alphaTab.AlphaTabApi | null, from: () => number = () => 0) {
		api = a;
		startTick = from;
		if (!a) {
			playback.stop();
			return;
		}
		a.midiLoaded.on(() => {
			if (api !== a) return;
			this.setGuitarVolume();
			if (pending) playPending();
		});
		// alphaTab resets track volumes from the score right after it reports the player ready.
		a.playerReady.on(() => setTimeout(() => api === a && this.setGuitarVolume(), 0));
		a.midiLoad.on((file) => {
			if (api === a) playback.setSong(partNotes(toSongEvents(file), file.division, editor().score.tracks.length));
		});
		a.playerStateChanged.on((e) => {
			if (api !== a) return;
			if (e.state === alphaTab.synth.PlayerState.Playing)
				playback.start(a.timePosition, a.playbackSpeed);
			else {
				playback.stop();
				rec.scoreAt = null;
			}
		});
		a.playerPositionChanged.on((e) => {
			if (api !== a) return;
			playback.position(e.currentTime, e.isSeek);
			// Where the song is, for the Record tab (it shows the score's playback too).
			if (app.playing) rec.scoreAt = secToQ(songTimeline(), e.currentTime / 1000);
		});
		setOnEngineChange(() => this.setGuitarVolume());
	},
	toggle() {
		if (!api) return;
		if (app.playing) return this.stop();
		if (!api.isReadyForPlayback) return say('Loading the sound font…');
		engine.context(); // a click or key press: the audio context may start now
		pending = null;
		const from = startTick();
		if (performance.now() < ringingUntil) {
			// Seeking now would move the note sound, not the song: stop it, start the song, then seek.
			ringingUntil = 0;
			api.stop();
			api.play();
			api.tickPosition = from;
			return;
		}
		api.tickPosition = from;
		api.play();
	},
	stop() {
		api?.stop();
		playback.stop();
		app.playing = false;
		rec.scoreAt = null;
	},
	/** Sounds a note or chord briefly (placing or moving a note). */
	sound(pitches: Pitch[]) {
		if (!app.settings.soundOnEdit || app.playing || rec.recording) return;
		if (useSynth()) {
			const ed = editor();
			const open = openStrings(trackTuning(ed.score, ed.track));
			engine.preview(
				pitches.map((p) => open[p.str] + p.fret),
				100,
				600
			);
			return;
		}
		pending = pitches;
		clearTimeout(pendingTimer);
		pendingTimer = setTimeout(playPending, 250);
	},
	setClick(on: boolean, volume: number) {
		// The click comes after the parts.
		const click = api?.score?.tracks[editor().score.tracks.length];
		if (!api || !click) return;
		api.changeTrackMute([click], !on);
		api.changeTrackVolume([click], volume);
		this.setGuitarVolume();
	},
	/**
	 * alphaTab's track for a part is silent while that part's Synth Engine plays it; a part on General MIDI plays
	 * there at its mixer level.
	 */
	setGuitarVolume() {
		const score = editor().score;
		const tracks = api?.score?.tracks.filter((t) => t.index < score.tracks.length) ?? [];
		tracks.forEach((t) => api!.changeTrackVolume([t], partPlaysSynth(t.index) ? 0 : partGain(score, score.tracks[t.index])));
		if (!editor().score.tracks.some((_, i) => partPlaysSynth(i))) playback.stop();
	}
};

sound.fn = (p) => player.sound(p);
