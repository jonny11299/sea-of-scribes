/**
 * The waveform synth's modulator, by its sound: the real engine rendered offline, its spectrum checked against
 * FM and AM theory. Then the controls on the Synth Engine page.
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
 * Plays A3 (220 Hz) for a second with these modulator settings; returns the level at each multiple of 220 Hz,
 * relative to the plain oscillator. `live` settings are applied after the note has started; `notes` are
 * [key, time] pairs.
 */
const spectrum = (mod, multiples, { live, wave = {}, notes = [[57, 0]] } = {}) =>
	lab.evaluate(
		async ({ mod, multiples, live, wave, notes }) => {
			const { Engine } = await import('/src/audio/engine.ts');
			const { PRESETS } = await import('/src/audio/patch.ts');
			const RATE = 48000;
			const render = async (m, later) => {
				const patch = PRESETS['Sine Synth']();
				Object.assign(patch.wave, wave);
				patch.wave.amp = { a: 1, d: 1, s: 1, r: 3 };
				Object.assign(patch.wave.mod, m);
				const ctx = new OfflineAudioContext(1, RATE, RATE);
				ctx.resume = async () => {}; // the engine resumes a suspended context
				const engine = new Engine(patch);
				// Its output wired to this context instead of the app's, without the limiter.
				engine.ctx = ctx;
				engine.bus = {
					wave: new GainNode(ctx, { gain: patch.wave.level * 0.35 }),
					sampler: new GainNode(ctx)
				};
				engine.master = new GainNode(ctx);
				engine.bus.wave.connect(ctx.destination);
				for (const [key, t] of notes) engine.noteOn(key, 127, t);
				if (later) {
					Object.assign(patch.wave.mod, later);
					engine.update();
				}
				return (await ctx.startRendering()).getChannelData(0);
			};
			// The last half second: whole cycles of every quarter of 220 Hz, long after the attack.
			const level = (d, f) => {
				let re = 0;
				let im = 0;
				const n = RATE / 2;
				for (let i = 0; i < n; i++) {
					const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
					const a = (2 * Math.PI * f * i) / RATE;
					re += w * d[n + i] * Math.cos(a);
					im += w * d[n + i] * Math.sin(a);
				}
				return Math.hypot(re, im);
			};
			const plain = level(await render({ on: false }), 220);
			const out = await render(mod, live);
			return multiples.map((x) => level(out, 220 * x) / plain);
		},
		{ mod, multiples, live, wave, notes }
	);
const near = (got, want, what) =>
	got.forEach((v, i) =>
		assert.ok(
			Math.abs(v - want[i]) < 0.02,
			`${what}: got ${got.map((x) => x.toFixed(3))}, want ${want}`
		)
	);

const steady = { on: true, wave: 'sine', pitch: -24, envAmount: 0 };
const bands = [0.75, 1, 1.25, 1.5];
// Index 2 (25% of 8): Bessel J1, J0, J1, J2 of 2.
const FM2 = [0.577, 0.224, 0.577, 0.353];
near(await spectrum({ ...steady, on: false, amount: 1 }, bands), [0, 1, 0, 0], 'off');
near(await spectrum({ ...steady, type: 'fm', amount: 0 }, bands), [0, 1, 0, 0], 'FM at 0%');
near(await spectrum({ ...steady, type: 'fm', amount: 0.25 }, bands), FM2, 'FM');
// Level 1 − d/2 plus a swing of d/2: sidebands of d/4 each.
near(await spectrum({ ...steady, type: 'am', amount: 1 }, bands), [0.25, 0.5, 0.25, 0], 'AM 100%');
near(await spectrum({ ...steady, type: 'am', amount: 0.4 }, bands), [0.1, 0.8, 0.1, 0], 'AM 40%');
const held = { a: 1, d: 1, s: 1, r: 3 };
near(
	await spectrum({ ...steady, type: 'fm', amount: 0.15, envAmount: 0.1, env: held }, bands),
	FM2,
	'FM, amount + envelope'
);
near(
	await spectrum({ ...steady, type: 'am', amount: 1, envAmount: 1, env: held }, bands),
	[0.25, 0.5, 0.25, 0],
	'amount stops at 100%'
);
near(
	await spectrum({ ...steady, type: 'fm', amount: 0.25, envAmount: -1, env: held }, bands),
	[0, 1, 0, 0],
	'amount stops at 0%'
);
near(
	await spectrum({ ...steady, on: false, type: 'fm', amount: 0.25 }, bands, { live: { on: true } }),
	FM2,
	'FM switched on during a note'
);
near(
	await spectrum({ ...steady, type: 'fm', amount: 0.25 }, bands, {
		wave: { mono: true, legato: true, glide: 50 },
		notes: [
			[45, 0],
			[57, 0.1]
		]
	}),
	FM2,
	'FM follows a glide'
);
await lab.close();

// ---- page ----
const page = watch(await browser.newPage({ viewport: { width: 1440, height: 1000 } }));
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
await page.getByRole('button', { name: 'Sine Synth' }).click();
const box = page.locator('fieldset.mod');
assert.equal(
	await page.locator('fieldset.mod').count(),
	1,
	'only the waveform synth has a modulator'
);
await box.getByRole('checkbox', { name: 'Modulator' }).check();
await box.getByRole('button', { name: 'AM', exact: true }).click();
await box.getByRole('button', { name: 'Square' }).click();
const pitch = box.getByRole('slider', { name: 'Pitch' });
await pitch.focus();
await pitch.press('End');
assert.equal(await pitch.getAttribute('aria-valuetext'), '+24 st');
await pitch.press('Home');
assert.equal(await pitch.getAttribute('aria-valuetext'), '-24 st');
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForFunction(() => window.saved['synth.json']);
const saved = JSON.parse(await page.evaluate(() => window.saved['synth.json'])).wave.mod;
assert.equal(saved.on, true);
assert.equal(saved.type, 'am');
assert.equal(saved.wave, 'square');
assert.equal(saved.pitch, -24);
if (process.env.SHOT) {
	await page.screenshot({ path: `${process.env.SHOT}/wide.png` });
	await page.setViewportSize({ width: 1000, height: 1100 });
	await page.screenshot({ path: `${process.env.SHOT}/mid.png` });
	await page.setViewportSize({ width: 720, height: 1100 });
	await page.screenshot({ path: `${process.env.SHOT}/narrow.png` });
}

assert.deepEqual(problems, []);
await browser.close();
console.log('synth: ok');
