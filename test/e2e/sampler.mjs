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
		const patch = PRESETS['Piano Simple']();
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

// ---- multi-sample instruments: the nearest recorded note, tuned, and Blend ----
await page.setViewportSize({ width: 1440, height: 1000 });
/** Plays `key` on an instrument in slot 1 for a second; returns its RMS and its pitch in cents from `key`. */
const played = (inst, key, blend = 0.5) =>
	page.evaluate(
		async ({ inst, key, blend }) => {
			const { Engine } = await import('/src/audio/engine.ts');
			const { PRESETS } = await import('/src/audio/patch.ts');
			const { instrumentFor, loadInstrument } = await import('/src/audio/instruments.ts');
			const RATE = 48000;
			const patch = PRESETS['Piano Simple']();
			Object.assign(patch.sampler.slots[0], { src: `inst:${inst}`, tune: 0, blend });
			const ctx = new OfflineAudioContext(1, RATE, RATE);
			ctx.resume = async () => {};
			const engine = new Engine(patch);
			engine.ctx = ctx;
			engine.bus = { wave: new GainNode(ctx), sampler: new GainNode(ctx) };
			engine.bus.sampler.connect(ctx.destination);
			engine.setMulti(0, await loadInstrument(instrumentFor(`inst:${inst}`)));
			engine.noteOn(key, 127, 0);
			const d = (await ctx.startRendering()).getChannelData(0);
			const from = RATE * 0.05;
			const to = RATE * 0.45;
			const level = (f) => {
				let re = 0;
				let im = 0;
				for (let i = from; i < to; i++) {
					re += d[i] * Math.cos((2 * Math.PI * f * i) / RATE);
					im += d[i] * Math.sin((2 * Math.PI * f * i) / RATE);
				}
				return Math.hypot(re, im);
			};
			const hz = 440 * Math.pow(2, (key - 69) / 12);
			let best = 0;
			for (let c = -60; c <= 60; c++)
				if (level(hz * Math.pow(2, c / 1200)) > level(hz * Math.pow(2, best / 1200))) best = c;
			let sum = 0;
			for (const x of d) sum += x * x;
			return { rms: Math.sqrt(sum / d.length), cents: best };
		},
		{ inst, key, blend }
	);
// Between recordings (E4 plays F#4 shifted down 2, G4 plays F#4 shifted up 1), and in tune.
for (const key of [64, 67]) {
	const { cents } = await played('piano-soft', key);
	assert.ok(Math.abs(cents) <= 8, `piano soft ${key} in tune (${cents} cents)`);
}
// The jazz guitar's top notes were recorded 19 cents sharp; the correction puts them back.
const jazz = await played('jazz-guitar', 102);
assert.ok(Math.abs(jazz.cents) <= 5, `jazz guitar F#7 corrected (${jazz.cents} cents)`);
// Blend's ends are its two recordings alone; the middle is a mix, about as loud.
const soft = (await played('piano-soft', 60)).rms;
const hard = (await played('piano-hard', 60)).rms;
assert.ok(Math.abs((await played('piano-multi', 60, 0)).rms / soft - 1) < 0.01, 'Blend 0% is Soft');
assert.ok(Math.abs((await played('piano-multi', 60, 1)).rms / hard - 1) < 0.01, 'Blend 100% is Hard');
const mid = (await played('piano-multi', 60, 0.5)).rms;
assert.ok(mid > Math.min(soft, hard) * 0.7 && mid < Math.max(soft, hard) * 1.1, 'Blend 50% mixes both');

// ---- the page: the Multi-Sample folder, a multi-sample slot ----
await page.getByRole('button', { name: 'Multi-Sample', exact: true }).click();
await page.getByRole('button', { name: 'Load Piano Multi into slot 3' }).click();
const third = page.locator('.slots .row').nth(2);
await third.locator('.multi-label', { hasText: 'Multi-sample' }).waitFor();
assert.equal(await third.locator('.zone').count(), 15, 'a tick per recorded note');
assert.match(await third.locator('.name').textContent(), /Piano Multi/);
const blendKnob = third.getByRole('slider', { name: 'Blend' });
assert.equal(await blendKnob.getAttribute('aria-valuetext'), '50%');
assert.equal(await third.getByRole('slider', { name: 'Start' }).count(), 0, 'no Start');
assert.ok(!(await third.locator('.loop').isVisible()), 'no Loop');
await blendKnob.focus();
await blendKnob.press('Home');
assert.equal(await blendKnob.getAttribute('aria-valuetext'), 'Soft');
await blendKnob.press('End');
assert.equal(await blendKnob.getAttribute('aria-valuetext'), 'Hard');
if (process.env.SHOT) await page.locator('.slots').screenshot({ path: `${process.env.SHOT}/multi.png` });
await page.getByRole('button', { name: 'Load Bass into slot 3' }).click();
await page.waitForFunction(
	() => document.querySelectorAll('.slots .row')[2]?.querySelectorAll('.zone').length === 7
);
assert.equal(await third.getByRole('slider', { name: 'Blend' }).count(), 0, 'one recording: no Blend');
assert.equal(await third.getByRole('slider', { name: 'Tune' }).getAttribute('aria-valuetext'), '0 st');
// Back to a plain sample: its waveform and Start return.
await page.getByRole('button', { name: 'Default', exact: true }).click();
await page.getByRole('button', { name: 'Load GrandPiano C3 f into slot 3' }).click();
await third.locator('.wave .peaks').waitFor();
assert.equal(await third.getByRole('slider', { name: 'Start' }).count(), 1);

assert.deepEqual(problems, []);
await browser.close();
console.log('sampler: ok');
