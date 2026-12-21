/**
 * Thin handle on the alphaTab player, owned by the ScoreView that creates the API.
 */
import type * as alphaTab from '@coderline/alphatab';
import { app, say, editor, sound } from './state.svelte';
import { soundBeat } from '../engine/adapter/alphatab';
import type { Pitch } from '../engine/model';

let api: alphaTab.AlphaTabApi | null = null;
let startTick: () => number = () => 0;

// Note sounds. Every edit redraws the score, and alphaTab stops its synth when it loads the new
// playback, which would cut a note sound off at once. So a sound waits for that load (or a short
// timeout, if nothing redraws).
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

export const player = {
	/** `from` gives the tick playback starts at (the cursor). */
	attach(a: alphaTab.AlphaTabApi | null, from: () => number = () => 0) {
		api = a;
		startTick = from;
		a?.midiLoaded.on(() => {
			if (api === a && pending) playPending();
		});
	},
	toggle() {
		if (!api) return;
		if (app.playing) return this.stop();
		if (!api.isReadyForPlayback) return say('Loading the sound font…');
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
		app.playing = false;
	},
	/** Sounds a note or chord briefly (placing or moving a note). */
	sound(pitches: Pitch[]) {
		if (!app.settings.soundOnEdit || app.playing || app.recording) return;
		pending = pitches;
		clearTimeout(pendingTimer);
		pendingTimer = setTimeout(playPending, 250);
	},
	setClick(on: boolean, volume: number) {
		const click = api?.score?.tracks.find((t) => t.name === 'Click');
		if (!api || !click) return;
		api.changeTrackMute([click], !on);
		api.changeTrackVolume([click], volume);
	}
};

sound.fn = (p) => player.sound(p);
