/**
 * The Animations setting (off by default: nothing moves or keeps redrawing during playback) and the checkbox in each
 * theme.
 * Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
await page.addInitScript(() => {
	window.frames = 0;
	const raf = window.requestAnimationFrame;
	window.requestAnimationFrame = (fn) => {
		// The app's own drawing. alphaTab also uses frames, to pass on its playback position.
		if (new Error().stack.split('\n')[2]?.includes('/src/')) window.frames++;
		return raf(fn);
	};
});
const openSynth = () => page.getByRole('button', { name: 'Synth Engine' }).first().click();
await page.goto(process.env.URL ?? 'http://localhost:5287');
await openSynth();

// ---- animations: off to begin with ----
await page.getByRole('button', { name: 'Sine Synth' }).click();
const tabButton = (name) => page.getByRole('button', { name, exact: true }).first().click();
await tabButton('Notate');
for (const k of 'cdefgfedcdefgfedcdefgfedcdefgfed') await page.keyboard.press(k);
await page.waitForSelector('.transport button:has-text("Play"):not([disabled])', {
	timeout: 15000
});
/** Plays the score and reports what moves on the synth page and how the playhead moves. */
async function moving() {
	await tabButton('Notate');
	for (let i = 0; i < 34; i++) await page.keyboard.press('ArrowLeft'); // back to the first note
	await page.getByRole('button', { name: /Play/ }).click();
	await page.waitForFunction(() => document.querySelector('.at.playing'));
	await page.waitForTimeout(500);
	const glide = await page.evaluate(() =>
		parseFloat(getComputedStyle(document.querySelector('.at-cursor-beat')).transitionDuration)
	);
	await openSynth();
	await page.waitForTimeout(100);
	const seen = await page.evaluate(async () => {
		const before = window.frames;
		let dots = 0;
		let running = 0;
		for (let i = 0; i < 10; i++) {
			await new Promise((r) => setTimeout(r, 50));
			dots = Math.max(dots, document.querySelectorAll('.env .dot').length);
			running = Math.max(
				running,
				document.querySelector('.synth-page').getAnimations({ subtree: true }).length
			);
		}
		return {
			frames: window.frames - before,
			dots,
			running,
			playing: !!document.querySelector('.at.playing')
		};
	});
	assert.ok(seen.playing, 'still playing');
	await page.getByRole('button', { name: /Stop/ }).click();
	return { ...seen, glide };
}
const setAnimations = async (on) => {
	await tabButton('Settings');
	await page.getByRole('checkbox', { name: 'Animations' }).setChecked(on);
};
await tabButton('Settings');
assert.equal(
	await page.getByRole('checkbox', { name: 'Animations' }).isChecked(),
	false,
	'off by default'
);
const still = await moving();
assert.deepEqual([still.dots, still.running, still.glide], [0, 0, 0], 'nothing moves');
assert.equal(still.frames, 0, 'no drawing loop');
await setAnimations(true);
const lively = await moving();
assert.ok(
	lively.dots > 0 && lively.running > 0 && lively.glide > 0 && lively.frames > 20,
	`moves: ${JSON.stringify(lively)}`
);
await setAnimations(false);
assert.deepEqual((await moving()).dots, 0, 'and still again');

// ---- the checkbox, in each theme ----
await setAnimations(true);
const box = page.getByRole('checkbox', { name: 'Animations' });
for (const theme of ['dark', 'light', 'papyrus']) {
	await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
	const look = () =>
		box.evaluate((e) => [getComputedStyle(e).appearance, getComputedStyle(e).backgroundColor]);
	await box.setChecked(true);
	const on = await look();
	await box.setChecked(false);
	await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
	const off = await look();
	assert.equal(on[0], 'none');
	assert.notEqual(on[1], off[1], `${theme}: ticked looks different`);
	if (process.env.SHOT) {
		await page.getByRole('checkbox', { name: /Sound notes/ }).scrollIntoViewIfNeeded();
		await page.screenshot({
			path: `${process.env.SHOT}/check-${theme}.png`,
			clip: { x: 0, y: 60, width: 760, height: 420 }
		});
	}
}

assert.deepEqual(problems, []);
await browser.close();
console.log('appearance: ok');
