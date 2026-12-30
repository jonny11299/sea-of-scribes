import { mount } from 'svelte';
import '@fontsource/metamorphous';
import '@fontsource/medievalsharp';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/700.css';
import '@fontsource-variable/roboto-mono';
// global.css is linked from index.html, so the loading screen is styled before this loads.
import App from './App.svelte';
import { bootDone } from './ui/boot';
import { app as state, editor, sound } from './ui/state.svelte';
import { synth, engine, playback } from './ui/synth/synth.svelte';
import * as record from './ui/record/record.svelte';

// The music font alphaTab ships (public/font), for the toolbar's note glyphs.
const bravura = new FontFace(
	'Bravura Toolbar',
	`url("${new URL('font/Bravura.woff2', document.baseURI).href}")`
);
document.fonts.add(bravura);
void bravura.load();

// The browser tests read the live state through this; not in the built app.
if (import.meta.env.DEV)
	Object.assign(window, { sos: { app: state, editor, sound, synth, engine, playback, record } });

const app = mount(App, { target: document.getElementById('app')! });
// If the score never draws (an error is reported in the status bar), don't stay on the loading screen.
setTimeout(bootDone, 20000);

export default app;
