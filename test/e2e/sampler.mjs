/**
 * Sample start: a loaded file shows its waveform, the Start knob moves the line on it, and notes really begin there.
 * Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { wav } from './wav.mjs';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
await page.goto(process.env.URL ?? 'http://localhost:5287');

// ---- sound: a one-second sample, 300 Hz for its first half and 1200 Hz for its second ----
const heard = (start) =>
	page.evaluate(async (start) => {
		const { Engine } = await import('/src/audio/engine.ts');
		const { PRESETS } = await import('/src/audio/patch.ts');
		const RATE = 48000;
		const patch = PRESETS.Piano();
		Object.assign(patch.sampler.slots[0], { src: 'user:0', start });
		const ctx = new OfflineAudioContext(1, RATE / 2, RATE);
		ctx.resume = async () => {}; // the engine resumes a suspended context
		const engine = new Engine(patch);
		engine.ctx = ctx;
		engine.bus = { wave: new GainNode(ctx), sampler: new GainNode(ctx) };
		engine.bus.sampler.connect(ctx.destination);
		const data = Float32Array.from({ length: RATE }, (_, i) =>
			Math.sin((2 * Math.PI * (i < RATE / 2 ? 300 : 1200) * i) / RATE)
		);
		engine.setSample(0, { sampleRate: RATE, channels: [data] });
		engine.noteOn(60, 127, 0);
		const d = (await ctx.startRendering()).getChannelData(0);
		const level = (f, from, to) => {
			let re = 0;
			let im = 0;
			for (let i = from; i < to; i++) {
				re += d[i] * Math.cos((2 * Math.PI * f * i) / RATE);
				im += d[i] * Math.sin((2 * Math.PI * f * i) / RATE);
			}
			return (Math.hypot(re, im) * 2) / (to - from);
		};
		// Early (50\u2013100 ms) and late (300\u2013350 ms) in the note.
		return [
			level(300, 2400, 4800),
			level(1200, 2400, 4800),
			level(300, 14400, 16800),
			level(1200, 14400, 16800)
		];
	}, start);
const loud = (levels) => levels.map((v) => v > 0.3);
assert.deepEqual(loud(await heard(0)), [true, false, true, false], 'from the beginning');
assert.deepEqual(loud(await heard(0.25)), [true, false, false, true], 'from a quarter in');
assert.deepEqual(loud(await heard(0.5)), [false, true, false, true], 'from halfway');
assert.deepEqual(loud(await heard(1)), [false, false, false, false], 'the very end is silent');

// ---- page ----
await page.getByRole('button', { name: 'Synth Engine' }).first().click();
const row = page.locator('.slots .row').nth(1);
await row
	.locator('input[type=file]')
	.setInputFiles({ name: 'tone A3.wav', mimeType: 'audio/wav', buffer: wav(20, 2) });
await row.locator('.wave .peaks').waitFor();
assert.ok(
	(await row.locator('.wave .peaks').boundingBox()).width > 60,
	'the loaded sample shows its waveform'
);
const knob = row.getByRole('slider', { name: 'Start' });
const line = async () => Number(await row.locator('.wave .start').getAttribute('x1'));
const width = (await row.locator('.wave').boundingBox()).width;
assert.equal(await knob.getAttribute('aria-valuetext'), '0 ms');
assert.ok((await line()) < 4, 'the line begins at the left');
await knob.focus();
for (let i = 0; i < 5; i++) await knob.press('PageUp');
assert.equal(await knob.getAttribute('aria-valuetext'), '1 s', 'half of two seconds');
assert.ok(Math.abs((await line()) - width / 2) < 3, 'the line is halfway');
if (process.env.SHOT)
	await page.locator('.slots').screenshot({ path: `${process.env.SHOT}/slots.png` });
await knob.press('End');
assert.ok((await line()) > width - 6, 'the line reaches the end');
await row
	.locator('input[type=file]')
	.setInputFiles({ name: 'other.wav', mimeType: 'audio/wav', buffer: wav(20, 2) });
await page.waitForFunction(() =>
	document.querySelectorAll('.slots .name')[1]?.textContent.includes('other')
);
assert.equal(
	await knob.getAttribute('aria-valuetext'),
	'0 ms',
	'a new sample starts at its beginning'
);
if (process.env.SHOT) {
	await page.setViewportSize({ width: 720, height: 1000 });
	await page.waitForTimeout(200);
	await page.locator('.slots').screenshot({ path: `${process.env.SHOT}/slots-720.png` });
}

assert.deepEqual(problems, []);
await browser.close();
console.log('sampler: ok');
