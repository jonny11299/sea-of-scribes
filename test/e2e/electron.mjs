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

	// Name the project in the top bar first: the first save makes a folder of that name where the user picks.
	await page.getByRole('button', { name: /Untitled/ }).click();
	await page.getByRole('textbox', { name: 'Project name' }).fill('My Song');
	await page.keyboard.press('Enter');
	let project = path.join(tmp, 'My Song');
	// The save window: the place picked, with the name field as it was filled in (the project's name).
	const dialogs = (p) =>
		el.evaluate(({ dialog }, { p, tmp }) => {
			globalThis.saveAsked = [];
			dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
			dialog.showSaveDialog = async (_w, o) => {
				globalThis.saveAsked.push(o.defaultPath);
				return { canceled: false, filePath: o.title === 'Save project' ? `${globalThis.saveTo ?? tmp}/${o.defaultPath.split('/').pop()}` : `${p}/out.gp` };
			};
		}, { p, tmp });
	await dialogs(project);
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
	assert.deepEqual(await el.evaluate(() => globalThis.saveAsked.slice(0, 1)), ['My Song']);
	assert.equal(await page.locator('.project .name').textContent().then((t) => t.trim()), 'My Song');
	assert.equal((await page.locator('.save-note').textContent()).trim(), 'Saved ✓');
	console.log('ok   menus edit the score and save to disk, in a new folder named after the project');
	await menu('Export Guitar Pro');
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

	// A multi-sample instrument loads from the packaged files, and the song refers to it rather than copying it.
	const sampleBox = page.getByRole('group', { name: 'Samples', exact: true });
	await sampleBox.getByRole('button', { name: 'Multi-Sample', exact: true }).click();
	await sampleBox.getByRole('button', { name: 'Load Piano Multi into slot 3' }).click();
	const third = page.locator('.slots .row').nth(2);
	await third.locator('.multi-label', { hasText: 'Multi-sample' }).waitFor();
	assert.equal(await third.locator('.error').count(), 0, 'loaded without an error');
	await menu('Save');
	await page.waitForTimeout(500);
	const saved = JSON.parse(await fs.readFile(path.join(project, 'synth.json'), 'utf8'));
	assert.equal(saved.sampler.slots[2].src, 'inst:piano-multi');
	assert.ok(!(await fs.readdir(path.join(project, 'sounds'))).some((f) => f.startsWith('slot3')), 'not copied');
	console.log('ok   a multi-sample instrument loads and is saved by name');

	// Renaming only renames; Save then asks: a new project, or this one renamed.
	const answer = (n) =>
		el.evaluate(({ dialog }, n) => {
			globalThis.asked = [];
			const plain = globalThis.plainMessageBox ?? (globalThis.plainMessageBox = dialog.showMessageBox);
			dialog.showMessageBox = async (w, o) => {
				if (!o.message.startsWith('Do you want to save as a new project')) return plain.call(dialog, w, o);
				globalThis.asked.push(o.buttons);
				return { response: n };
			};
		}, n);
	const rename = async (name) => {
		await page.locator('.project .name').click();
		await page.getByRole('textbox', { name: 'Project name' }).fill(name);
		await page.locator('.cursor').click({ force: true }).catch(() => {}); // a click away keeps the name
		await page.waitForTimeout(300);
	};
	await rename('Ballad');
	assert.ok(await fs.stat(path.join(project, 'score.xml')), 'renaming leaves the folder as it was');
	await assert.rejects(fs.stat(path.join(tmp, 'Ballad')));
	// Rename Existing Project: the folder takes the new name, and the song is saved into it.
	await answer(1);
	await menu('Save');
	await page.waitForTimeout(500);
	assert.deepEqual(await el.evaluate(() => globalThis.asked), [['Save as New Project', 'Rename Existing Project', 'Cancel']]);
	project = path.join(tmp, 'Ballad');
	assert.ok(await fs.stat(path.join(project, 'score.xml')), 'the folder took the new name');
	await assert.rejects(fs.stat(path.join(tmp, 'My Song')), "and the old one isn't made again");
	// Save as New Project: a new folder; the old project isn't touched.
	await rename('Ballad 2');
	const oldTime = (await fs.stat(path.join(project, 'score.xml'))).mtimeMs;
	await answer(0);
	await dialogs(project);
	await menu('Save');
	await page.waitForTimeout(500);
	assert.ok(await fs.stat(path.join(tmp, 'Ballad 2', 'score.xml')), 'a new project folder');
	assert.equal((await fs.stat(path.join(project, 'score.xml'))).mtimeMs, oldTime, 'the old project is left as it was');
	project = path.join(tmp, 'Ballad 2');
	// Cancel saves nothing; once saved, Save no longer asks.
	await rename('Ballad 3');
	await answer(2);
	await menu('Save');
	await page.waitForTimeout(300);
	await assert.rejects(fs.stat(path.join(tmp, 'Ballad 3')));
	await rename('Ballad 2');
	await answer(1);
	await menu('Save');
	await page.waitForTimeout(300);
	assert.deepEqual(await el.evaluate(() => globalThis.asked), [], 'the name matches its folder again: no question');
	// Save As never writes into a folder of that name holding other things.
	const busy = path.join(tmp, 'busy');
	await fs.mkdir(path.join(busy, 'Ballad 2'), { recursive: true });
	await fs.writeFile(path.join(busy, 'Ballad 2', 'notes.txt'), 'mine');
	await el.evaluate((_m, b) => (globalThis.saveTo = b), busy);
	await menu('Save As');
	await page.waitForTimeout(400);
	assert.deepEqual(await fs.readdir(path.join(busy, 'Ballad 2')), ['notes.txt']);
	assert.match(await page.locator('.status').textContent(), /already holds other files/);
	assert.equal((await page.locator('.save-note').textContent()).trim(), 'Saved ✓', 'a refused place is no failed save');
	console.log('ok   renaming asks on Save: a new project or this one renamed; Save As leaves a folder with other files alone');
	// The Record tab: a MIDI file dropped on a lane is saved as arrangement.xml beside score.xml, and opens again.
	await page.getByRole('button', { name: 'Record', exact: true }).first().click();
	const notes = [];
	for (let i = 0; i < 4; i++) notes.push(0, 0x90, 60 + i, 100, 0x60, 0x80, 60 + i, 0);
	const body = [...notes, 0, 0xff, 0x2f, 0];
	const mid = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body];
	const lane = page.locator('.lanes .lane').first();
	const lb = await lane.boundingBox();
	const dt = await page.evaluateHandle((b) => {
		const d = new DataTransfer();
		d.items.add(new File([new Uint8Array(b)], 'four.mid'));
		return d;
	}, mid);
	await lane.dispatchEvent('drop', { dataTransfer: dt, clientX: lb.x + 40, clientY: lb.y + 20 });
	await page.waitForSelector('.lanes .clip');
	await menu('Save');
	await page.waitForTimeout(600);
	const songs = [];
	for (const d of await fs.readdir(tmp, { recursive: true })) if (d.endsWith('score.xml')) songs.push(path.dirname(path.join(tmp, d)));
	const stamp = async (d) => (await fs.stat(path.join(d, 'score.xml'))).mtimeMs;
	const times = await Promise.all(songs.map(stamp));
	const song = songs[times.indexOf(Math.max(...times))];
	const arrangement = await fs.readFile(path.join(song, 'arrangement.xml'), 'utf8');
	assert.match(arrangement, /<clip [^>]*take="([^"]+)"/);
	const takeFile = arrangement.match(/take="([^"]+)"/)[1];
	assert.match(await fs.readFile(path.join(song, 'takes', `${takeFile}.xml`), 'utf8'), /name="four"/);
	await dialogs(song);
	await menu('New');
	await page.waitForTimeout(400);
	assert.equal(await page.locator('.lanes .clip').count(), 0);
	await menu('Open');
	await page.waitForSelector('.lanes .clip', { timeout: 5000 });
	console.log('ok   the Record tab: a dropped MIDI file is saved as arrangement.xml with its take, and opens again');
	await page.getByRole('button', { name: 'Notate', exact: true }).click();
	// Escape closes the innermost thing first; only an Escape nothing used leaves fullscreen. Failures go in problems,
	// so one run reports every step. (Not checked here: Escape dropping a range first.)
	const full = () => el.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
	const waitFull = async (want) => {
		for (let i = 0; i < 50 && (await full()) !== want; i++) await page.waitForTimeout(100);
		return (await full()) === want;
	};
	await page.evaluate(() => document.activeElement?.blur()); // the project name field may still have focus
	await el.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(true));
	if (!(await waitFull(true))) problems.push('the window did not go fullscreen');
	await page.waitForTimeout(800); // macOS animates into fullscreen
	await page.keyboard.press('F1');
	await page.waitForSelector('[role=dialog][aria-label=Controls]');
	await page.keyboard.press('Escape');
	await page.waitForSelector('[role=dialog][aria-label=Controls]', { state: 'detached' });
	await page.waitForTimeout(300);
	if (!(await full())) problems.push('Escape closing the keys list also left fullscreen');
	await page.keyboard.press('Escape');
	if (!(await waitFull(false))) problems.push('Escape with nothing to close did not leave fullscreen');
	await page.waitForTimeout(800);
	console.log('ok   Escape closes the keys list without leaving fullscreen; the next Escape leaves it');
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/electron.png` });
	assert.deepEqual(problems, []);
	console.log('ok   no console errors');
} finally {
	await el.evaluate(({ app }) => app.exit(0)).catch(() => {});
	await fs.rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // Electron may still be writing its profile
}
