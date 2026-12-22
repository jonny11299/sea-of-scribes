/**
 * Thin handle on the alphaTab player, owned by the ScoreView that creates the API.
 *
 * alphaTab runs the transport, the cursor and the click. The guitar's sound comes from the Synth Engine: the
 * MIDI alphaTab generates for the score is handed to it, and alphaTab's own guitar track is silenced. With the
 * engine set to General MIDI on the Synth Engine page, alphaTab plays the guitar as before.
 */
import * as alphaTab from '@coderline/alphatab';
import { app, say, editor, sound } from './state.svelte';
import { soundBeat } from '../engine/adapter/alphatab';
import type { Pitch } from '../engine/model';
import { trackTuning } from '../engine/model';
import { openStrings } from '../engine/tunings';
import { songNotes, type SongEvent } from '../audio/song';
import { engine, playback, synth, setOnEngineChange } from './synth/synth.svelte';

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
	if (!pitches || !api || app.playing || app.recording || !api.isReadyForPlayback) return;
	try {
		api.playBeat(soundBeat(editor().score, pitches));
		ringingUntil = performance.now() + RING_MS;
	} catch (e) {
		// A missed note sound is harmless; dev builds report it so the browser tests catch it.
		if (import.meta.env.DEV) console.error('Note sound failed', e);
	}
}

/** alphaTab's MIDI → plain events for the Synth Engine. Track 0 is the guitar (1 is the click). */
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

function guitarTrack(): alphaTab.model.Track | undefined {
	return api?.score?.tracks.find((t) => t.name !== 'Click');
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
			if (api === a) playback.setSong(songNotes(toSongEvents(file), file.division, 0));
		});
		a.playerStateChanged.on((e) => {
			if (api !== a) return;
			if (e.state === alphaTab.synth.PlayerState.Playing)
				playback.start(a.timePosition, a.playbackSpeed);
			else playback.stop();
		});
		a.playerPositionChanged.on((e) => {
			if (api === a) playback.position(e.currentTime, e.isSeek);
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
	},
	/** Sounds a note or chord briefly (placing or moving a note). */
	sound(pitches: Pitch[]) {
		if (!app.settings.soundOnEdit || app.playing || app.recording) return;
		if (useSynth()) {
			const score = editor().score;
			const open = openStrings(trackTuning(score, score.tracks[0]));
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
		const click = api?.score?.tracks.find((t) => t.name === 'Click');
		if (!api || !click) return;
		api.changeTrackMute([click], !on);
		api.changeTrackVolume([click], volume);
		this.setGuitarVolume();
	},
	/** alphaTab's guitar is silent while the Synth Engine plays the score. */
	setGuitarVolume() {
		const g = guitarTrack();
		if (api && g) api.changeTrackVolume([g], useSynth() ? 0 : 1);
		if (!useSynth()) playback.stop();
	}
};

sound.fn = (p) => player.sound(p);
