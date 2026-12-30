/**
 * The effects, by their sound: the real chain rendered offline and its spectrum checked. Then the Effects section
 * on the Synth Engine page: switches, colours in each theme, the EQ's points, and saving.
 * Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const url = process.env.URL ?? 'http://localhost:5287';
const problems = [];
const watch = (page) => {
	page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
	page.on('pageerror', (e) => problems.push(e.message));
	return page;
};

// ---- sound ----
const lab = watch(await browser.newPage());
await lab.goto(url);
/**
 * Puts a sine through the effects. Returns its level at each multiple of its frequency (1 = as loud as the
 * input), the loudest sample, and how far the output is from the input. `later` settings are applied by update().
 */
const run = (change, { freq = 200, amp = 0.25, multiples = [1], later } = {}) =>
	lab.evaluate(
		async ({ change, freq, amp, multiples, later }) => {
			const { FxChain } = await import('/src/audio/fxChain.ts');
			const { defaultFx } = await import('/src/audio/fx.ts');
			const RATE = 48000;
			const merge = (a, b) => {
				for (const k in b)
					if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) merge(a[k], b[k]);
					else a[k] = b[k];
				return a;
			};
			const fx = merge(defaultFx(), change);
			const ctx = new OfflineAudioContext(1, RATE, RATE);
			const osc = new OscillatorNode(ctx, { frequency: freq });
			const level = new GainNode(ctx, { gain: amp });
			const chain = new FxChain(ctx, fx);
			osc.connect(level).connect(chain.input);
			chain.output.connect(ctx.destination);
			osc.start(0);
			if (later) chain.update(merge(fx, later));
			const d = (await ctx.startRendering()).getChannelData(0);
			const n = RATE / 2;
			const levels = multiples.map((m) => {
				let re = 0;
				let im = 0;
				for (let i = 0; i < n; i++) {
					const a = (2 * Math.PI * freq * m * i) / RATE;
					re += d[n + i] * Math.cos(a);
					im += d[n + i] * Math.sin(a);
				}
				return (Math.hypot(re, im) * 2) / n / amp;
			});
			let peak = 0;
			let off = 0;
			for (let i = n; i < 2 * n; i++) {
				peak = Math.max(peak, Math.abs(d[i]));
				off = Math.max(off, Math.abs(d[i] - amp * Math.sin((2 * Math.PI * freq * i) / RATE)));
			}
			return { levels, peak, off };
		},
		{ change, freq, amp, multiples, later }
	);
const near = (got, want, what, by = 0.02) =>
	assert.ok(Math.abs(got - want) <= by, `${what}: got ${got.toFixed(4)}, want ${want}`);
const db = (x) => 20 * Math.log10(x);

near((await run({})).off, 0, 'all off leaves the sound alone', 0.001);

for (const id of ['pedal', 'saturator'])
	for (const freq of [200, 5000])
		near(
			(await run({ [id]: { on: true, mix: 0 } }, { freq })).levels[0],
			1,
			`${id} fully dry at ${freq} Hz`
		);
// Below clipping, wet and dry are the same sound; out of step they would cancel at high frequencies.
near(
	(await run({ saturator: { on: true, curve: 'hard', drive: 0, mix: 0.5 } }, { freq: 6000 }))
		.levels[0],
	1,
	'saturator half mix stays in step'
);

// Hard clipping a loud sine gives a square: 4/π, then a third and a fifth of it, and no even harmonics.
const sq = await run(
	{ saturator: { on: true, curve: 'hard', drive: 36 } },
	{ amp: 1, multiples: [1, 2, 3, 5] }
);
[4 / Math.PI, 0, 4 / Math.PI / 3, 4 / Math.PI / 5].forEach((w, i) =>
	near(sq.levels[i], w, `hard clip harmonic ${i}`, 0.03)
);
const rect = await run(
	{ saturator: { on: true, curve: 'rectify', drive: 0 } },
	{ amp: 0.8, multiples: [1, 2] }
);
near(rect.levels[0], 0, 'rectify removes the note');
near(rect.levels[1], 4 / (3 * Math.PI), 'rectify puts it an octave up');
const swapped = await run(
	{ saturator: { on: true, curve: 'tube', drive: 0 } },
	{ amp: 0.8, multiples: [1, 2], later: { saturator: { curve: 'rectify' } } }
);
near(swapped.levels[1], rect.levels[1], 'curve changed while playing');

// Color cancels itself out where nothing distorts, and brings up harmonics where something does.
const color = (on, drive, amp) =>
	run(
		{ saturator: { on: true, curve: 'soft', drive, color: { on, freq: 200, depth: 12 } } },
		{ amp, multiples: [1, 3] }
	);
near((await color(true, 0, 0.01)).levels[0], 1, 'color on a quiet sound');
assert.ok(
	(await color(true, 0, 0.3)).levels[1] > 3 * (await color(false, 0, 0.3)).levels[1],
	'color distorts its band'
);
const lp = (place) =>
	run(
		{
			saturator: {
				on: true,
				curve: 'hard',
				drive: 36,
				filter: { place, type: 'lowpass', freq: 250 }
			}
		},
		{ amp: 0.5, multiples: [5] }
	);
assert.ok(
	(await lp('post')).levels[0] < 0.1 * (await lp('pre')).levels[0],
	'filter before and after differ'
);
const loud = { on: true, curve: 'hard', drive: 36, output: 12 };
assert.ok((await run({ saturator: loud })).peak > 2, 'output raises the level');
assert.ok(
	(await run({ saturator: { ...loud, softClip: true } })).peak <= 1.01,
	'soft clip holds the peaks'
);

for (const id of ['pedal', 'saturator'])
	for (const mix of [0, 1]) {
		const at = async (volume, on = true) => (await run({ [id]: { on, mix, volume } })).levels[0];
		near(db(await at(12)) - db(await at(0)), 12, `${id} volume up, mix ${mix}`, 0.05);
		near(db(await at(-12)) - db(await at(0)), -12, `${id} volume down, mix ${mix}`, 0.05);
		near(await at(12, false), 1, `${id} volume does nothing while off`);
	}

const pedals = {};
for (const type of ['overdrive', 'distortion', 'fuzz']) {
	const r = await run({ pedal: { on: true, type } }, { multiples: [1, 2, 3, 5] });
	pedals[type] = r;
	assert.ok(r.levels[2] > 0.02, `${type} adds harmonics`);
	assert.ok(r.peak < 1, `${type} isn't wildly loud (${r.peak.toFixed(2)})`);
}
if (process.env.SHOT) console.log(pedals);
const ratio = (t, i) => pedals[t].levels[i] / pedals[t].levels[0];
assert.ok(ratio('overdrive', 3) < ratio('distortion', 3), 'overdrive is the mildest');
// As a note fades, fuzz leans to one side (even harmonics); distortion stays even.
const quiet = async (type) => {
	const [note, octave] = (
		await run({ pedal: { on: true, type } }, { amp: 0.06, multiples: [1, 2] })
	).levels;
	return octave / note;
};
assert.ok((await quiet('fuzz')) > 0.1, 'fuzz is lopsided');
assert.ok((await quiet('distortion')) < 0.01, 'distortion is even');
const bass = async (b) => (await run({ pedal: { on: true, bass: b } }, { freq: 60 })).levels[0];
near(db(await bass(12)) - db(await bass(0)), 11, 'bass knob', 2);

// The EQ sounds like its picture.
const eq = {
	on: true,
	bands: {
		0: { on: true, freq: 60, q: 1.5 },
		1: { gain: 6 },
		2: { gain: -9, q: 4 },
		3: { gain: 5 },
		4: { gain: -4, q: 0.5 },
		5: { gain: 8 },
		6: { on: true, freq: 9000 }
	}
};
for (const freq of [40, 60, 300, 420, 1000, 3500, 12000]) {
	const drawn = await lab.evaluate(
		async ({ eq, freq }) => {
			const { defaultFx, eqDb } = await import('/src/audio/fx.ts');
			const e = defaultFx().eq;
			for (const i in eq.bands) Object.assign(e.bands[i], eq.bands[i]);
			return eqDb(e, freq);
		},
		{ eq, freq }
	);
	near(db((await run({ eq }, { freq })).levels[0]), drawn, `EQ at ${freq} Hz`, 0.1);
}

// ---- chorus, delay, reverb, and the order of the chain ----
const START = ['pedal', 'saturator', 'eq'];
near((await run({ chorus: { on: true, mix: 0 }, order: [...START, 'chorus'] })).levels[0], 1, 'chorus fully dry');
near((await run({ chorus: { on: true, mix: 1, depth: 0 }, order: ['chorus'] })).levels[0], 1, 'a still chorus only delays', 0.03);
assert.ok(
	(await run({ chorus: { on: true, mix: 1, depth: 1, rate: 3 }, order: ['chorus'] })).levels[0] < 0.8,
	'a swaying chorus moves the pitch'
);
near((await run({ chorus: { on: true, mix: 1 } })).levels[0], 1, 'an effect not in the chain does nothing', 0.001);
/**
 * A click at 0.1 s through the effects (stereo). Returns each side's level in 10 ms windows, and the time of the
 * loudest window after `after` seconds. `tempo` is given to the chain before rendering.
 */
const click = (change, { seconds = 1.5, tempo } = {}) =>
	lab.evaluate(
		async ({ change, seconds, tempo }) => {
			const { FxChain } = await import('/src/audio/fxChain.ts');
			const { defaultFx } = await import('/src/audio/fx.ts');
			const RATE = 48000;
			const merge = (a, b) => {
				for (const k in b)
					if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) merge(a[k], b[k]);
					else a[k] = b[k];
				return a;
			};
			const ctx = new OfflineAudioContext(2, RATE * seconds, RATE);
			const buffer = new AudioBuffer({ length: RATE, sampleRate: RATE, numberOfChannels: 1 });
			buffer.getChannelData(0)[RATE / 10] = 1;
			const src = new AudioBufferSourceNode(ctx, { buffer });
			const chain = new FxChain(ctx, merge(defaultFx(), change));
			if (tempo) chain.setTempo(tempo);
			src.connect(chain.input);
			chain.output.connect(ctx.destination);
			src.start(0);
			const out = await ctx.startRendering();
			return [0, 1].map((c) => {
				const d = out.getChannelData(c);
				const w = RATE / 100;
				return Array.from({ length: Math.floor(d.length / w) }, (_, i) => {
					let e = 0;
					for (let j = i * w; j < (i + 1) * w; j++) e += d[j] * d[j];
					return Math.sqrt(e);
				});
			});
		},
		{ change, seconds, tempo }
	);
const peakAfter = (side, from) => {
	let at = from;
	for (let i = from; i < side.length; i++) if (side[i] > side[at]) at = i;
	return at;
};
const echo = { on: true, sync: false, time: 250, feedback: 0.5, mix: 1, lowCut: 20, highCut: 20000 };
{
	const [l, r] = await click({ delay: echo, order: ['delay'] });
	assert.equal(peakAfter(l, 20), 35, 'first echo 250 ms after the click');
	assert.equal(peakAfter(l, 45), 60, 'then another');
	near(db(l[60] / l[35]), db(0.5), 'each echo at the feedback level', 1.5);
	assert.ok(l[10] < l[35] / 100, 'mix 1: no dry click');
	near(db(r[35] / l[35]), 0, 'straight: both sides alike', 0.5);
}
{
	const [l, r] = await click({ delay: { ...echo, pingPong: true }, order: ['delay'] });
	assert.ok(l[35] > 10 * r[35], 'ping-pong: the first echo on the left');
	assert.ok(r[60] > 10 * l[60], 'the second on the right');
}
{
	const [l] = await click({ delay: { ...echo, sync: true, note: 4, feel: 'straight' }, order: ['delay'] }, { seconds: 2, tempo: 60 });
	assert.equal(peakAfter(l, 20), 110, 'synced: a quarter note at 60 BPM is a second');
}
{
	const room = { on: true, decay: 1, preDelay: 50, mix: 1, lowCut: 20, highCut: 20000 };
	const [l, r] = await click({ reverb: room, order: ['reverb'] }, { seconds: 2 });
	assert.ok(l[12] < l[17] / 30, 'nothing until the pre-delay is over');
	const early = l[17];
	near(db(l[100] / early), -60 * (0.85 / 1), 'the room dies away over its decay', 8);
	assert.ok(Math.abs(l[30] - r[30]) > 0.05 * l[30], 'wide: the sides differ');
	const [off] = await click({ reverb: { ...room, on: false }, order: ['reverb'] }, { seconds: 2 });
	assert.ok(off[60] < 1e-6, 'switched off, no tail');
}
// The order is the order: clipping after a low-pass makes highs again; clipping before it doesn't.
const lowThenClip = (order) =>
	run(
		{ saturator: { on: true, curve: 'hard', drive: 36 }, eq: { on: true, bands: { 6: { on: true, freq: 300 } } }, order },
		{ amp: 0.5, multiples: [5] }
	);
assert.ok(
	(await lowThenClip(['eq', 'saturator'])).levels[0] > 10 * (await lowThenClip(['saturator', 'eq'])).levels[0],
	'effects run in the chain order'
);
await lab.close();

// ---- page ----
const page = watch(await browser.newPage({ viewport: { width: 1440, height: 1250 } }));
await page.addInitScript(() => {
	// Save writes here instead of to a folder.
	const files = (window.saved = {});
	const folder = (name) => ({
		name,
		getDirectoryHandle: async (n) => folder(n),
		keys: async function* () {},
		getFileHandle: async (n) => ({
			createWritable: async () => ({ write: async (t) => (files[n] = t), close: async () => {} })
		})
	});
	window.showDirectoryPicker = async () => folder('song');
});
await page.goto(url);
await page.getByRole('button', { name: 'Synth Engine' }).first().click();
const effects = page.getByRole('region', { name: 'Effects', exact: true });
const names = ['Pedal', 'Saturator', 'EQ'];
assert.deepEqual(
	await effects.locator('.fx h3').allTextContents(),
	names,
	'stacked in signal order'
);
const sampler = await page.getByRole('region', { name: 'Sampler', exact: true }).boundingBox();
assert.ok((await effects.boundingBox()).y > sampler.y + sampler.height - 1, 'below the sampler');

const colors = () =>
	page.evaluate(() =>
		[...document.querySelectorAll('.fx')].map((e) => getComputedStyle(e).borderLeftColor)
	);
const settle = () => page.waitForTimeout(250);
const rgb = (c) =>
	c
		.match(/[\d.]+/g)
		.slice(0, 3)
		.map(Number);
// Hue in degrees and saturation 0..1: the light themes use darker reds and oranges (so traces read on their pale
// screens), so the check is on hue, not brightness.
const hs = ([r, g, b]) => {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const d = max - min || 1;
	const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return [(h * 60 + 360) % 360, (max - min) / (max || 1)];
};
const grey = await colors();
assert.equal(new Set(grey).size, 1, 'all the same grey while off');
for (const n of names) await effects.getByRole('button', { name: `${n} on` }).click();
const darkThemes = ['dark', 'rosesmoke', 'inkmoon', 'charcoal'];
for (const theme of [...darkThemes, 'light', 'papyrus', 'heathermist', 'jade', 'mossbrook', 'silverpoint']) {
	await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
	await settle();
	const [red, orange, eqc] = (await colors()).map(rgb);
	const [redHue, redSat] = hs(red);
	const [orangeHue, orangeSat] = hs(orange);
	assert.ok((redHue < 12 || redHue > 348) && redSat > 0.6 && red[0] > 150, `${theme}: pedal is red (${red})`);
	assert.ok(
		orangeHue > 18 && orangeHue < 42 && orangeSat > 0.6 && orange[0] > 150,
		`${theme}: saturator is orange (${orange})`
	);
	assert.ok(
		darkThemes.includes(theme) ? Math.min(...eqc) > 220 : Math.max(...eqc) < 50,
		`${theme}: EQ (${eqc})`
	);
	if (process.env.SHOT) await effects.screenshot({ path: `${process.env.SHOT}/fx-${theme}.png` });
}
await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));

await effects.getByRole('button', { name: 'Fuzz' }).click();
await effects.getByRole('button', { name: 'Sine fold' }).click();
for (const n of ['Pedal', 'Saturator']) {
	const box = effects.getByRole('region', { name: n, exact: true });
	const volume = box.getByRole('slider', { name: 'Volume' });
	assert.equal(await volume.getAttribute('aria-valuetext'), '0 dB', `${n} volume default`);
	const right = async (k) => (await k.boundingBox()).x;
	for (const other of ['Output', 'Mix'])
		assert.ok(
			(await right(volume)) > (await right(box.getByRole('slider', { name: other }))),
			`${n} volume is last`
		);
	await volume.focus();
	await volume.press('End');
	assert.equal(await volume.getAttribute('aria-valuetext'), '+12 dB');
	await volume.press('Home');
	assert.equal(await volume.getAttribute('aria-valuetext'), '-12 dB');
	await volume.dblclick();
	assert.equal(await volume.getAttribute('aria-valuetext'), '0 dB');
}
const view = effects.getByRole('img', { name: 'EQ curve' });
await view.scrollIntoViewIfNeeded();
// Mid 2 (point 4, after the high-pass and the low shelf).
const point = await view.locator('.point circle').nth(3).boundingBox();
const [px, py] = [point.x + point.width / 2, point.y + point.height / 2];
await page.mouse.move(px, py);
await page.mouse.down();
await page.mouse.move(px + 60, py - 30, { steps: 4 });
await page.mouse.up();
await page.mouse.wheel(0, -100);
await settle();
// The high-pass (point 1): off until dragged; it moves sideways only.
const hp = await view.locator('.point circle').nth(0).boundingBox();
const [hx, hy] = [hp.x + hp.width / 2, hp.y + hp.height / 2];
await page.mouse.move(hx, hy);
await page.mouse.down();
await page.mouse.move(hx + 40, hy - 40, { steps: 4 });
await page.mouse.up();
await settle();
assert.ok(await effects.getByRole('checkbox', { name: /High-pass/ }).isChecked(), 'dragging the high-pass switches it on');
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForFunction(() => window.saved['synth.json']);
const saved = JSON.parse(await page.evaluate(() => window.saved['synth.json'])).fx;
assert.equal(saved.pedal.type, 'fuzz');
assert.equal(saved.saturator.curve, 'sinefold');
assert.ok(saved.pedal.on && saved.saturator.on && saved.eq.on);
assert.ok(saved.eq.bands[3].freq > 1200 && saved.eq.bands[3].gain > 3, 'dragging moves the band');
assert.ok(saved.eq.bands[3].q > 1, 'scrolling narrows it');
assert.ok(saved.eq.bands[0].on && saved.eq.bands[0].freq > 40 && saved.eq.bands[0].gain === 0, 'the high-pass moved, with no gain');
assert.deepEqual(saved.order, ['pedal', 'saturator', 'eq']);

// ---- the chain: add, move, drag, remove ----
const chain = () => effects.locator('.fx h3').allTextContents();
const adder = effects.getByRole('group', { name: 'Add an effect' });
assert.deepEqual(await adder.getByRole('button').allTextContents(), ['+ Chorus', '+ Delay', '+ Reverb']);
for (const n of ['Chorus', 'Delay', 'Reverb']) await adder.getByRole('button', { name: `+ ${n}` }).click();
assert.deepEqual(await chain(), ['Pedal', 'Saturator', 'EQ', 'Chorus', 'Delay', 'Reverb'], 'added at the end');
assert.equal(await adder.count(), 0, 'nothing left to add');
assert.equal(await effects.getByRole('button', { name: 'Reverb on' }).getAttribute('aria-pressed'), 'true', 'added switched on');
assert.ok(await effects.getByText('1/8 dotted at 120 BPM: 375 ms').isVisible(), 'the delay says its time');
await effects.getByRole('button', { name: 'Move Reverb earlier' }).click();
assert.deepEqual(await chain(), ['Pedal', 'Saturator', 'EQ', 'Chorus', 'Reverb', 'Delay']);
assert.ok(await effects.getByRole('button', { name: 'Move Pedal earlier' }).isDisabled(), 'the first can only go later');
assert.ok(await effects.getByRole('button', { name: 'Move Delay later' }).isDisabled(), 'the last can only go earlier');
// Drag the pedal by its header into the lower half of the last effect: it goes to the end. The drag's events are
// sent directly (a mouse drag across a page that scrolls under it is unreliable in a headless browser).
const last = effects.locator('.place').last();
await last.scrollIntoViewIfNeeded();
const lastBox = await last.boundingBox();
const transfer = await page.evaluateHandle(() => new DataTransfer());
const pedalHeader = effects.getByRole('region', { name: 'Pedal', exact: true }).locator('header');
await pedalHeader.dispatchEvent('dragstart', { dataTransfer: transfer });
await last.dispatchEvent('dragover', { dataTransfer: transfer, clientX: lastBox.x + 40, clientY: lastBox.y + lastBox.height - 10 });
assert.equal(await last.evaluate((e) => e.classList.contains('drop-after')), true, 'a line shows where it will land');
await last.dispatchEvent('drop', { dataTransfer: transfer, clientX: lastBox.x + 40, clientY: lastBox.y + lastBox.height - 10 });
await pedalHeader.dispatchEvent('dragend', { dataTransfer: transfer });
await settle();
assert.deepEqual(await chain(), ['Saturator', 'EQ', 'Chorus', 'Reverb', 'Delay', 'Pedal'], 'dragged to the end');
await effects.getByRole('button', { name: 'Remove Saturator' }).click();
assert.deepEqual(await chain(), ['EQ', 'Chorus', 'Reverb', 'Delay', 'Pedal']);
assert.deepEqual(await adder.getByRole('button').allTextContents(), ['+ Saturator'], 'and can be added again');
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForFunction(() => JSON.parse(window.saved['synth.json']).fx.order.length === 5);
const again = JSON.parse(await page.evaluate(() => window.saved['synth.json'])).fx;
assert.deepEqual(again.order, ['eq', 'chorus', 'reverb', 'delay', 'pedal'], 'the order is saved');
assert.equal(again.saturator.curve, 'sinefold', 'a removed effect keeps its settings');
await adder.getByRole('button', { name: '+ Saturator' }).click();
assert.equal(await effects.getByRole('region', { name: 'Saturator', exact: true }).getByRole('button', { name: 'Sine fold' }).getAttribute('aria-pressed'), 'true', 'and has them again when added back');
if (process.env.SHOT) await effects.screenshot({ path: `${process.env.SHOT}/fx-chain.png` });

for (const width of [1000, 720]) {
	await page.setViewportSize({ width, height: 1250 });
	await settle();
	const over = await page.locator('.synth-page').evaluate((e) => e.scrollWidth - e.clientWidth);
	assert.ok(over <= 0, `fits a ${width}px window (${over}px over)`);
	if (process.env.SHOT) await effects.screenshot({ path: `${process.env.SHOT}/fx-${width}.png` });
}

assert.deepEqual(problems, []);
await browser.close();
console.log('effects: ok');
