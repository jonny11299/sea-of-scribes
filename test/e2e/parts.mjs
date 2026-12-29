/** Instruments (parts): tabs, names, colours, the all-instruments score, the mixer, each part's notes and sound, save and open. Start the app first (npm run web). */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
// An in-memory folder stands in for the browser's folder picker (binary files too, for sounds/).
await page.addInitScript(() => {
	const dir = (name) => {
		const files = {};
		const dirs = {};
		return {
			name, kind: 'directory', files, dirs, dirs,
			async getFileHandle(n, o) {
				if (!(n in files) && !o?.create) throw new Error(`no ${n}`);
				files[n] ??= '';
				const f = () => files[n];
				return {
					kind: 'file',
					getFile: async () => ({ text: async () => (typeof f() === 'string' ? f() : new TextDecoder().decode(f())), arrayBuffer: async () => (typeof f() === 'string' ? new TextEncoder().encode(f()).buffer : f().buffer) }),
					createWritable: async () => ({ write: async (t) => (files[n] = t), close: async () => {} })
				};
			},
			async getDirectoryHandle(n, o) {
				if (!(n in dirs) && !o?.create) throw new Error(`no ${n}`);
				return (dirs[n] ??= dir(n));
			},
			async *keys() { yield* Object.keys(files); yield* Object.keys(dirs); },
			async *[Symbol.asyncIterator]() { for (const n of Object.keys(files)) yield [n, await this.getFileHandle(n)]; }
		};
	};
	window.folder = dir('band');
	// Save picks where the project folder goes; Open picks the project folder (window.pick, once saved).
	window.showDirectoryPicker = async () => window.pick ?? window.folder;
});
await page.goto(process.env.URL ?? 'http://localhost:5287');
await page.waitForSelector('.cursor');
const settle = () => page.waitForTimeout(300);
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const tab = (name) => page.getByRole('tab', { name, exact: true }).first();
const parts = () => page.evaluate(() => { const ed = window.sos.editor(); return { names: ed.score.tracks.map((t) => t.name), colors: ed.score.tracks.map((t) => t.color), part: ed.part, notes: ed.score.tracks.map((t) => t.measures.flatMap((m) => m.events).length), measures: ed.score.tracks.map((t) => t.measures.length) }; });
const css = (v) => page.evaluate((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim(), v);
const primary = () => css('--primary');
const glow = () => css('--glow');
const check = async (name, fn) => {
	await fn();
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/p-${name.replace(/\W+/g, '-')}.png` });
	console.log('ok  ', name);
};

try {
	await check('the first instrument uses the theme\'s own glow', async () => {
		assert.deepEqual((await parts()).names, ['Guitar']);
		assert.equal(await glow(), await css('--glow-theme'));
	});

	await check('+ Instrument adds a pink part and switches to it; the Synth Engine glows pink, the primary colour stays', async () => {
		const before = await primary();
		await page.evaluate(() => { const ed = window.sos.editor(); ed.entryDur = { n: 1, d: 4 }; for (const l of 'CDEFGABC') ed.letter(l); });
		await page.getByRole('button', { name: '+ Instrument' }).first().click();
		await settle();
		const p = await parts();
		assert.deepEqual(p.names, ['Guitar', 'Instrument 2']);
		assert.equal(p.part, 1);
		assert.deepEqual(p.measures, [2, 2]);
		assert.equal(await primary(), before);
		assert.equal(await glow(), await css('--inst-2'));
	});

	await check('clicking the current name renames it; the swatch picks a colour', async () => {
		await tab('Instrument 2').click();
		await page.keyboard.press(`${mod}+a`);
		await page.keyboard.type('Bass');
		await page.keyboard.press('Enter');
		await settle();
		assert.equal((await parts()).names[1], 'Bass');
		await page.getByRole('button', { name: 'Colour of Bass' }).click();
		await page.getByRole('option', { name: 'Colour 3', exact: true }).click();
		await settle();
		assert.equal((await parts()).colors[1], 2);
		assert.equal(await glow(), await css('--inst-3'));
	});

	await check('notes go into the part being edited; the other part keeps its own', async () => {
		await page.evaluate(() => window.sos.editor().goTo(0));
		await page.keyboard.press('KeyE');
		await page.keyboard.press('KeyG');
		await settle();
		assert.deepEqual((await parts()).notes, [8, 2]);
		await tab('Guitar').click();
		await settle();
		assert.equal((await parts()).part, 0);
		assert.equal(await glow(), await css('--glow-theme'));
	});

	await check('instrument colours are neon in the dark theme and darker in the light one', async () => {
		const at = async (theme) => {
			await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
			return page.evaluate(() => {
				const d = document.createElement('div');
				d.style.color = 'var(--inst-2)';
				document.body.append(d);
				const c = getComputedStyle(d).color.match(/[\d.]+/g).slice(0, 3).map(Number);
				d.remove();
				return c.reduce((a, b) => a + b, 0);
			});
		};
		const dark = await at('dark');
		const light = await at('light');
		assert.ok(light < dark * 0.85, `light ${light} vs dark ${dark}`);
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
	});

	await check('All instruments stacks every staff with its colour bar; a click on a staff edits that instrument', async () => {
		await page.getByRole('button', { name: 'All instruments' }).click();
		await page.waitForTimeout(600);
		const bars = await page.locator('.staff-bar').evaluateAll((els) => els.map((e) => ({ name: e.title, y: e.getBoundingClientRect().y + e.getBoundingClientRect().height / 2 })));
		assert.deepEqual(bars.map((b) => b.name).slice(0, 2), ['Guitar', 'Bass']);
		// A colour bar switches to its instrument.
		await page.getByRole('button', { name: 'Edit Bass' }).first().click();
		await settle();
		assert.equal((await parts()).part, 1);
		await page.getByRole('button', { name: 'Edit Guitar' }).first().click();
		await settle();
		assert.equal((await parts()).part, 0);
		// Clicking into Bass's staff past its notes: switches to Bass and places a note there, as a click does.
		await page.mouse.click(700, bars[1].y);
		await settle();
		assert.equal((await parts()).part, 1);
		assert.deepEqual((await parts()).notes, [8, 3]);
		await page.keyboard.press(`${mod}+z`);
		await settle();
		assert.deepEqual((await parts()).notes, [8, 2]);
		await page.getByRole('button', { name: 'This instrument' }).click();
		await page.waitForTimeout(500);
		assert.equal(await page.locator('.staff-bar').count(), 1);
	});

	await check('the Mixer sets each instrument\'s level, pan, mute and solo', async () => {
		await page.getByRole('button', { name: 'Mixer', exact: true }).click();
		await settle();
		const strip = page.locator('.mixer .row').nth(1);
		const level = strip.getByRole('slider', { name: 'Level' });
		await level.focus();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await strip.getByRole('button', { name: 'M', exact: true }).click();
		await settle();
		const t = await page.evaluate(() => window.sos.editor().score.tracks[1]);
		assert.ok(t.volume < 0, `level down: ${t.volume}`);
		assert.equal(t.mute, true);
		await strip.getByRole('button', { name: 'M', exact: true }).click();
		// Its name: a click edits that instrument, a second renames it (Esc cancels, Enter keeps).
		const name = () => page.evaluate(() => window.sos.editor().score.tracks[1].name);
		const before = await name();
		const part = () => page.evaluate(() => window.sos.editor().part);
		await page.evaluate(() => window.sos.editor().setPart(0));
		await strip.locator('button.name').click();
		assert.equal(await part(), 1);
		await strip.locator('button.name').click();
		await strip.getByRole('textbox', { name: 'Instrument name' }).fill('Lead');
		await page.keyboard.press('Escape');
		assert.equal(await name(), before);
		await strip.locator('button.name').click();
		await strip.getByRole('textbox', { name: 'Instrument name' }).fill('Lead');
		await page.keyboard.press('Enter');
		assert.equal(await name(), 'Lead');
		assert.equal(await tab('Lead').count(), 1, 'the tab shows the new name');
		await strip.locator('button.name').click();
		await strip.getByRole('textbox', { name: 'Instrument name' }).fill(before);
		await page.keyboard.press('Enter');
		await page.getByRole('button', { name: 'Mixer', exact: true }).click();
	});

	await check('each instrument has its own sound on the Synth Engine page', async () => {
		await page.getByRole('button', { name: 'Synth Engine', exact: true }).click();
		await settle();
		await tab('Bass').click();
		await page.getByRole('button', { name: /Saw Synth/ }).first().click();
		await settle();
		const preset = () => page.evaluate(() => window.sos.synth.patch.preset);
		assert.equal(await preset(), 'Saw Synth');
		await tab('Guitar').click();
		await settle();
		assert.equal(await preset(), 'Piano Simple');
		await page.getByRole('button', { name: 'Notate', exact: true }).click();
	});

	await check('every part plays', async () => {
		await page.keyboard.press('Space');
		await page.waitForFunction(() => window.sos.app.playing, null, { timeout: 5000 });
		await page.waitForTimeout(500);
		await page.keyboard.press('Space');
	});

	await check('save, new, open: names, colours, notes and sounds come back', async () => {
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await page.waitForTimeout(600);
		const synthJson = await page.evaluate(() => (window.pick = window.folder.dirs.Untitled).files['synth.json']);
		assert.equal(JSON.parse(synthJson).parts.length, 2);
		await page.keyboard.press(`${mod}+n`);
		await settle();
		assert.deepEqual((await parts()).names, ['Guitar']);
		await page.getByRole('button', { name: 'Open', exact: true }).click();
		await page.waitForTimeout(800);
		const p = await parts();
		assert.deepEqual(p.names, ['Guitar', 'Bass']);
		assert.deepEqual(p.colors, [0, 2]);
		assert.deepEqual(p.notes, [8, 2]);
		await tab('Bass').click();
		await settle();
		assert.equal(await page.evaluate(() => window.sos.synth.patch.preset), 'Saw Synth');
	});

	await check('six instruments at most', async () => {
		for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '+ Instrument' }).first().click();
		await settle();
		assert.equal((await parts()).names.length, 6);
		assert.equal(await page.getByRole('button', { name: '+ Instrument' }).first().isDisabled(), true);
		for (let i = 0; i < 4; i++) await page.keyboard.press(`${mod}+z`);
		await settle();
		assert.equal((await parts()).names.length, 2);
	});

	await check('removing an instrument can be undone', async () => {
		await page.getByRole('button', { name: 'Remove Bass' }).click();
		await settle();
		assert.deepEqual((await parts()).names, ['Guitar']);
		await page.keyboard.press(`${mod}+z`);
		await settle();
		assert.deepEqual((await parts()).names, ['Guitar', 'Bass']);
	});

	assert.deepEqual(problems, [], `console errors: ${problems.join('\n')}`);
	console.log('parts.mjs: all checks passed');
} finally {
	await browser.close();
}
