/**
 * Thin handle on the alphaTab player, owned by the ScoreView that creates the API.
 */
import type * as alphaTab from '@coderline/alphatab';
import { app, say } from './state.svelte';

let api: alphaTab.AlphaTabApi | null = null;

export const player = {
	attach(a: alphaTab.AlphaTabApi | null) {
		api = a;
	},
	toggle() {
		if (!api) return;
		if (!api.isReadyForPlayback) return say('Loading the sound font…');
		api.playPause();
	},
	stop() {
		api?.stop();
		app.playing = false;
	},
	setClickMuted(muted: boolean) {
		if (!api?.score) return;
		const click = api.score.tracks.find((t) => t.name === 'Click');
		if (click) api.changeTrackMute([click], muted);
	},
	setVolume(v: number) {
		if (api) api.masterVolume = v;
	}
};
