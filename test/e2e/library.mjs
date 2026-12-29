/**
 * Presets and samples on this device, in the browser (where the library is kept in IndexedDB; electron.mjs covers
 * the real folders).
 * Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { wav } from './wav.mjs';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
page.on('dialog', (d) => d.accept());
const url = process.env.URL ?? 'http://localhost:5287';
const openSynth = () => page.getByRole('button', { name: 'Synth Engine' }).first().click();
await page.goto(url);
await openSynth();

const card = page.getByRole('region', { name: 'Preset', exact: true });
const list = card.getByRole('group', { name: 'Presets' });
const names = () => list.locator('.item span:first-child').allTextContents();
const folder = (name) => card.getByRole('navigation').getByRole('button', { name }).click();
const slot = (i) => page.locator('.slots .row').nth(i);
const top = async (l) => (await l.boundingBox()).y;
assert.ok(
	(await top(card)) < (await top(page.getByRole('heading', { name: 'Synth Engine' }))),
	'presets come first'
);
assert.deepEqual((await names()).slice(0, 5), ['Sine Synth', 'Tri Synth', 'Saw Synth', 'Piano Simple', 'Bass']);
assert.equal((await names()).length, 13, 'a preset per multi-sample instrument');

// ---- a sound with its own sample, saved ----
await list.getByRole('button', { name: 'Saw Synth' }).click();
await slot(1)
	.locator('input[type=file]')
	.setInputFiles({ name: 'tone A3.wav', mimeType: 'audio/wav', buffer: wav() });
await slot(1).locator('.wave .peaks').waitFor();
const start = slot(1).getByRole('slider', { name: 'Start' });
await start.focus();
await start.press('PageUp');
await page.getByRole('button', { name: 'Pedal on' }).click();
const attack = page
	.getByRole('region', { name: 'Waveform synth' })
	.getByRole('slider', { name: 'Attack' })
	.last();
await attack.focus();
await attack.press('PageUp');
const saved = {
	start: await start.getAttribute('aria-valuetext'),
	attack: await attack.getAttribute('aria-valuetext')
};
await card.getByRole('button', { name: 'Save preset' }).click();
const form = card.getByRole('form', { name: 'Save preset' });
assert.ok(await form.getByRole('button', { name: 'Save' }).isDisabled(), 'needs a name');
await page.keyboard.type('My Lead c b'); // typing goes to the name, not to the score
await form.getByLabel('Tags').fill('Lead, tapping');
await page.keyboard.press('Enter');
await form.waitFor({ state: 'detached' });
assert.deepEqual(await names(), ['My Lead c b']);
assert.equal((await card.locator('.current').textContent()).trim(), 'My Lead c b');

await folder('Default');
await list.getByRole('button', { name: /^Piano Simple/ }).click();
assert.equal(
	await page.getByRole('button', { name: 'Pedal on' }).getAttribute('aria-pressed'),
	'false'
);
await page.reload();
await openSynth();
await folder('User');
await list.getByRole('button', { name: 'My Lead' }).click();
await slot(1).locator('.wave .peaks').waitFor();
assert.equal(await start.getAttribute('aria-valuetext'), saved.start, 'sample start comes back');
assert.equal(await attack.getAttribute('aria-valuetext'), saved.attack, 'envelope comes back');
assert.equal(
	await page.getByRole('button', { name: 'Pedal on' }).getAttribute('aria-pressed'),
	'true',
	'effects come back'
);

// ---- searching, replacing ----
await card.getByRole('searchbox').fill('tapp');
assert.deepEqual(await names(), ['My Lead c b'], 'found by tag');
await card.getByRole('searchbox').fill('');
await card.getByRole('button', { name: 'Save preset' }).click();
assert.equal(
	await form.getByLabel('Tags').inputValue(),
	'lead, tapping',
	'starts from the preset in use'
);
await form.getByLabel('Name').fill('my lead C B');
await form.getByRole('button', { name: 'Replace' }).click();
await form.waitFor({ state: 'detached' });
assert.equal((await names()).length, 1, 'the same name replaces');

// ---- recently used: newest first, ten at most ----
await folder('Recently used');
assert.deepEqual((await names()).slice(0, 3), ['my lead C B', 'Piano Simple', 'Saw Synth']);
for (let i = 1; i <= 10; i++) {
	await card.getByRole('button', { name: 'Save preset' }).click();
	await form.getByLabel('Name').fill(`Many ${i}`);
	await form.getByRole('button', { name: 'Save' }).click();
	await form.waitFor({ state: 'detached' });
}
assert.deepEqual((await names()).slice(-3, -1), ['Many 9', 'Many 10'], 'sorted by number');
await folder('Recently used');
assert.deepEqual(
	await names(),
	Array.from({ length: 10 }, (_, i) => `Many ${10 - i}`)
);

// ---- samples ----
const samples = page.getByRole('group', { name: 'Samples', exact: true });
const sampleNames = () => samples.locator('li .name').allTextContents();
const inFolder = (name) => samples.getByRole('button', { name, exact: true }).click();
assert.deepEqual(await sampleNames(), ['Bowed Guitar Db3', 'Bowed Guitar Eb3', 'GrandPiano C3 f']);
await inFolder('Multi-Sample');
assert.deepEqual((await sampleNames()).slice(-3), ['Piano Soft', 'Piano Hard', 'Piano Multi']);
await inFolder('User');
assert.deepEqual(await sampleNames(), ['tone A3'], 'the loaded file was copied');
const load = (i, name, step) =>
	slot(i)
		.locator('input[type=file]')
		.setInputFiles({ name, mimeType: 'audio/wav', buffer: wav(step) });
await load(2, 'again.wav', 20);
await page.waitForFunction(() =>
	document.querySelectorAll('.slots .name')[2]?.textContent.includes('again')
);
assert.deepEqual(await sampleNames(), ['tone A3'], 'the same sound is kept once');
await load(2, 'tone A3.wav', 31);
await samples.getByText('tone A3 2').waitFor();
await samples.getByRole('button', { name: 'Load GrandPiano' }).waitFor({ state: 'detached' });
await samples.getByRole('button', { name: 'Load tone A3 2 into slot 1' }).click();
await page.waitForFunction(() =>
	document.querySelector('.slots .name')?.textContent.includes('tone A3 2')
);
await inFolder('Default');
await samples.locator('li', { hasText: 'GrandPiano' }).dragTo(slot(2).locator('.wave'));
// Its name shows at once; its length once it has loaded (until then, the last sample's).
await page.waitForFunction(() => {
	const name = document.querySelectorAll('.slots .name')[2]?.textContent ?? '';
	return name.includes('GrandPiano') && !name.includes('· 1.0 s');
});
await inFolder('Recent');
assert.deepEqual((await sampleNames()).slice(0, 2), ['GrandPiano C3 f', 'tone A3 2']);
// Dropped on the panel: kept, without touching a slot. Something that isn't audio is refused.
const dropFile = (name, bytes) =>
	samples.evaluate(
		(el, { name, bytes }) => {
			const dataTransfer = new DataTransfer();
			dataTransfer.items.add(new File([new Uint8Array(bytes)], name));
			el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
		},
		{ name, bytes: [...bytes] }
	);
await dropFile('kick.wav', wav(90, 0.1));
await samples.getByText('kick').waitFor();
await dropFile('notes.txt', Buffer.from('hello'));
await samples.getByText("Can't add notes.txt").waitFor();
assert.deepEqual(await sampleNames(), ['kick', 'tone A3', 'tone A3 2']);
if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/library.png` });

// ---- opening a preset over unsaved changes ----
const ask = page.getByRole('dialog');
const sound = () =>
	page.evaluate(() =>
		[
			...document.querySelectorAll(
				'.synth-page .panel [role=slider], .effects [role=slider], .slots .name'
			)
		]
			.map((e) => e.ariaValueText ?? e.textContent)
			.join('|')
	);
const current = async () => (await card.locator('.current').textContent()).trim();
const pick = async (where, name) => {
	await folder(where);
	await list.getByRole('button', { name }).click();
};
const answer = (name) => ask.getByRole('button', { name }).click();
assert.match(await current(), /edited/, 'loading samples changed the sound');
const before = [await sound(), await current()];
await pick('Default', 'Tri Synth');
assert.match(await ask.textContent(), /Opening a new preset will lose unsaved changes to your instrument/);
if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/ask.png` });
await answer('Cancel');
await ask.waitFor({ state: 'hidden' });
assert.deepEqual([await sound(), await current()], before, 'Cancel changes nothing');
await pick('Default', 'Tri Synth');
await page.keyboard.press('Escape');
await ask.waitFor({ state: 'hidden' });
assert.deepEqual([await sound(), await current()], before, 'so does Esc');

await pick('Default', 'Tri Synth');
await answer('Save first');
await form.getByRole('button', { name: 'Cancel' }).click();
assert.deepEqual([await sound(), await current()], before, 'and backing out of the save');
await pick('Default', 'Tri Synth');
await answer('Save first');
await form.getByLabel('Name').fill('Kept');
await page.keyboard.press('Enter');
await form.waitFor({ state: 'detached' });
assert.equal(await current(), 'Tri Synth', 'opens the picked one after saving');
await pick('User', 'Kept');
assert.equal(await ask.isVisible(), false, 'nothing to lose, nothing asked');
await page.waitForFunction(() => !document.querySelector('.slots .placeholder'));
assert.equal(await sound(), before[0], 'the saved sound is what it was');

// Saving over the preset that was picked must not bring its old version back.
const octave = page.getByRole('slider', { name: 'Octave' });
await octave.focus();
await octave.press('End');
await pick('User', 'Kept');
await answer('Save first');
await form.getByRole('button', { name: 'Replace' }).click();
await form.waitFor({ state: 'detached' });
assert.equal(await octave.getAttribute('aria-valuetext'), '+3', 'the new version stays');
await octave.press('Home');
await pick('User', 'Kept');
await answer('Don’t save');
assert.equal(await octave.getAttribute('aria-valuetext'), '+3', "Don't save drops the change");
assert.equal(await current(), 'Kept');

assert.deepEqual(problems, []);
await browser.close();
console.log('library: ok');
