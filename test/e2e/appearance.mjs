/**
 * The Animations setting (off by default: nothing moves or keeps redrawing during playback), the checkbox in each
 * theme, and Text size (the same in every theme).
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
for (const theme of [
	'dark',
	'light',
	'papyrus',
	'rosesmoke',
	'inkmoon',
	'heathermist',
	'jade',
	'mossbrook',
	'charcoal',
	'silverpoint'
]) {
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

// ---- text size: 70% to 130% in steps of 5, the same in every theme ----
const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
const textSize = () => page.getByRole('combobox', { name: 'Text size' });
const choices = await textSize().locator('option').allInnerTexts();
assert.equal(choices.length, 13);
assert.deepEqual([choices[0], choices[1], choices.at(-1)], ['70%', '75%', '130%']);
assert.equal(await textSize().inputValue(), '110', 'defaults to 110%');
const sizes = new Set();
for (const theme of [
	'dark',
	'light',
	'papyrus',
	'rosesmoke',
	'inkmoon',
	'heathermist',
	'jade',
	'mossbrook',
	'charcoal',
	'silverpoint'
]) {
	await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
	sizes.add(await size());
}
assert.equal(sizes.size, 1, `one size in every theme: ${[...sizes]}`);
const at110 = await size();
const ratio = async () => (await size()) / at110;
const fret = page.getByRole('spinbutton', { name: 'Highest fret' });
const fretAt110 = (await fret.boundingBox()).width;
const cardSizes = () =>
	page
		.locator('.themes button')
		.evaluateAll((bs) => new Set(bs.map((b) => getComputedStyle(b).fontSize)).size);
await textSize().selectOption('70');
assert.ok(Math.abs((await ratio()) - 70 / 110) < 0.01, '70% scales the text');
assert.equal(await cardSizes(), 1, 'every theme card follows it, Light too');
assert.ok(
	(await fret.boundingBox()).width >= fretAt110 - 0.5,
	'number boxes are never narrower than at 110%'
);
await textSize().selectOption('125');
await page.reload();
await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
assert.equal(await textSize().inputValue(), '125', 'and is remembered');
assert.ok(Math.abs((await ratio()) - 125 / 110) < 0.01, 'from the first paint after a reload');
// A size saved by the number box (any whole percent, 50–150) snaps to the nearest choice.
await page.evaluate(() => {
	const k = 'sos.settings.v1';
	localStorage.setItem(
		k,
		JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), textScale: 1.48 })
	);
});
await page.reload();
await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
assert.equal(await textSize().inputValue(), '130', '148% snaps to 130%');
await textSize().selectOption('110');

// ---- theme cards: at least three a row, in every window width and text size ----
const perRow = () =>
	page.evaluate(() => {
		const tops = [...document.querySelectorAll('.themes button')].map((b) =>
			Math.round(b.getBoundingClientRect().top)
		);
		return tops.filter((t) => t === tops[0]).length;
	});
for (const width of [720, 1100, 1800]) {
	await page.setViewportSize({ width, height: 1100 });
	for (const n of ['70', '110', '130']) {
		await textSize().selectOption(n);
		assert.ok((await perRow()) >= 3, `${width}px at ${n}%: ${await perRow()} cards a row`);
	}
}
await textSize().selectOption('110');
await page.setViewportSize({ width: 1440, height: 1100 });

// ---- instrument colours: readable on every theme's page and screens; the first eight apart in the light themes ----
const inks = await page.evaluate(() => {
	const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
	const rgb = (s) => {
		c.clearRect(0, 0, 1, 1);
		c.fillStyle = s;
		c.fillRect(0, 0, 1, 1);
		return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((x) => x / 255);
	};
	const probe = document.body.appendChild(document.createElement('div'));
	const was = document.documentElement.dataset.theme;
	const out = {};
	for (const b of document.querySelectorAll('.themes button')) {
		const t = b.dataset.theme;
		document.documentElement.dataset.theme = t;
		const get = (v) => {
			probe.style.color = `var(${v})`;
			return rgb(getComputedStyle(probe).color);
		};
		out[t] = {
			backs: ['--bg', '--surface', '--sheet', '--screen'].map(get),
			inst: Array.from({ length: 32 }, (_, i) => get(`--inst-${i + 1}`))
		};
	}
	document.documentElement.dataset.theme = was;
	probe.remove();
	return out;
});
const lin = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const oklab = (c) => {
	const [r, g, b] = c.map(lin);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const distance = (a, b) => 100 * Math.hypot(...oklab(a).map((x, i) => x - oklab(b)[i]));
const light = ['light', 'papyrus', 'heathermist', 'jade', 'mossbrook', 'silverpoint'];
for (const [theme, { backs, inst }] of Object.entries(inks)) {
	inst.forEach((c, i) => {
		const worst = Math.min(...backs.map((b) => contrast(c, b)));
		assert.ok(worst >= 3, `${theme}: instrument ${i + 1} is ${worst.toFixed(2)} : 1 on its page or screen`);
	});
	if (light.includes(theme))
		for (let i = 0; i < 8; i++)
			for (let j = i + 1; j < 8; j++)
				assert.ok(distance(inst[i], inst[j]) >= 7.5, `${theme}: instruments ${i + 1} and ${j + 1} look alike`);
}
assert.equal(Object.keys(inks).length, 10);

assert.deepEqual(problems, []);
await browser.close();
console.log('appearance: ok');
