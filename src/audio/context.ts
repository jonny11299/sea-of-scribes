/** The app's one AudioContext: recording click, Synth Engine. Created on first use, resumed if suspended. */
let ctx: AudioContext | null = null;

export function audio(): AudioContext {
	if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' });
	if (ctx.state === 'suspended') void ctx.resume();
	return ctx;
}

/** The context if it exists already (doesn't create one). */
export function audioIfStarted(): AudioContext | null {
	return ctx;
}
