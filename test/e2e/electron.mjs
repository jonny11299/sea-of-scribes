/** Boots the built desktop app (npm run build first) and checks what differs from the browser: file:// assets, menus, disk. */
import { _electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { wav } from './wav.mjs';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sos-e2e-'));
// Never the real library in the user's Music folder.
const library = path.join(tmp, 'library');
const el = await _electron.launch({
	args: ['.', `--user-data-dir=${tmp}/profile`],
	env: { ...process.env, SOS_LIBRARY: library }
});
const problems = [];
try {
	const page = await el.firstWindow();
	page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
	page.on('pageerror', (e) => problems.push(e.message));
	await page.waitForSelector('.cursor', { timeout: 15000 });
	await page.waitForSelector('.transport button:has-text("Play"):not([disabled])', { timeout: 15000 });
	console.log('ok   score drawn and sound font loaded');
	for (const k of 'cdefg') await page.keyboard.press(k);
	await page.waitForTimeout(400);
	await page.keyboard.press('Space');
	await page.waitForFunction(() => document.querySelector('.at.playing'), null, { timeout: 5000 });
	await page.keyboard.press('Space');
	console.log('ok   plays');

	const project = path.join(tmp, 'song');
	await fs.mkdir(project);
	await el.evaluate(({ dialog }, p) => {
		dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
		dialog.showSaveDialog = async () => ({ canceled: false, filePath: `${p}/out.gp` });
	}, project);
	const menu = (label) => el.evaluate(({ Menu }, label) => {
		for (const top of Menu.getApplicationMenu().items) for (const i of top.submenu?.items ?? []) if (i.label.startsWith(label)) return i.click();
		throw new Error(`no menu item ${label}`);
	}, label);
	const count = async () => { await page.waitForTimeout(300); await menu('Save'); await page.waitForTimeout(400); return ((await fs.readFile(path.join(project, 'score.xml'), 'utf8')).match(/<note/g) ?? []).length; };
	assert.equal(await count(), 5);
	await menu('Undo');
	assert.equal(await count(), 4);
	await menu('Redo');
	assert.equal(await count(), 5);
	await menu('Select All');
	await menu('Copy');
	await menu('Paste'); // over the selection, in place
	assert.equal(await count(), 5);
	await menu('Paste'); // the cursor is now past it: a second copy
	assert.equal(await count(), 10);
	console.log('ok   menus edit the score and save to disk');
	await menu('Export');
	await page.waitForTimeout(500);
	assert.equal((await fs.readFile(path.join(project, 'out.gp'))).subarray(0, 2).toString(), 'PK');
	console.log('ok   exports .gp');

	await page.getByRole('button', { name: 'Synth Engine' }).first().click();
	const slot = page.locator('.slots .row').nth(1);
	await slot.locator('input[type=file]').setInputFiles({ name: 'tone A3.wav', mimeType: 'audio/wav', buffer: wav() });
	await slot.locator('.wave .peaks').waitFor();
	const samples = path.join(library, 'samples/user');
	assert.deepEqual(await fs.readdir(samples), ['tone A3.wav']);
	assert.ok((await fs.readFile(path.join(samples, 'tone A3.wav'))).equals(wav()), 'an exact copy');
	await page.evaluate((b) => window.host.libraryAddSample('tone A3.wav', new Uint8Array(b)), [...wav(31, 0.1)]);
	assert.deepEqual((await fs.readdir(samples)).sort(), ['tone A3 2.wav', 'tone A3.wav'], 'never written over');
	for (const bad of ['../out.wav', '/tmp/out.wav', '.hidden.wav', 'run.sh'])
		assert.ok(await page.evaluate((f) => window.host.libraryAddSample(f, new Uint8Array(4)).then(() => false, () => true), bad), `refuses ${bad}`);

	const card = page.getByRole('region', { name: 'Preset', exact: true });
	await card.getByRole('button', { name: 'Save preset' }).click();
	await card.getByLabel('Name').fill('Disk / Lead');
	await card.getByLabel('Tags').fill('lead');
	await card.getByRole('button', { name: 'Save', exact: true }).click();
	await card.getByRole('button', { name: 'Disk / Lead' }).waitFor();
	const presets = path.join(library, 'presets/user');
	const preset = JSON.parse(await fs.readFile(path.join(presets, 'Disk _ Lead.json'), 'utf8'));
	assert.deepEqual([preset.name, preset.tags, preset.patch.sampler.slots[1].src], ['Disk / Lead', ['lead'], 'lib:tone A3.wav']);

	// Renamed by hand: picked up when the window gets the focus back.
	await fs.rename(path.join(presets, 'Disk _ Lead.json'), path.join(presets, 'Renamed.json'));
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await card.getByRole('button', { name: 'Renamed' }).waitFor();

	await el.evaluate(({ shell }) => {
		globalThis.opened = [];
		shell.openPath = async (p) => (globalThis.opened.push(p), '');
	});
	for (const b of await page.getByRole('button', { name: /Browse in/ }).all()) await b.click();
	await page.waitForTimeout(300);
	assert.deepEqual(await el.evaluate(() => globalThis.opened), [presets, samples]);

	await menu('Save');
	await page.waitForTimeout(500);
	assert.ok((await fs.readFile(path.join(project, 'sounds/slot2-tone_A3.wav'))).equals(wav()), 'the song carries its samples');
	console.log('ok   presets and samples are files in the library folders');
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/electron.png` });
	assert.deepEqual(problems, []);
	console.log('ok   no console errors');
} finally {
	await el.evaluate(({ app }) => app.exit(0)).catch(() => {});
	await fs.rm(tmp, { recursive: true, force: true });
}
