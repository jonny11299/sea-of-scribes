/** Tab page, toolbar, panels, files and windows, in a real browser. Start the app first (npm run web), then npm run test:e2e. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
// An in-memory folder stands in for the browser's folder picker.
await page.addInitScript(() => {
	const dir = (name) => {
		const files = {};
		const dirs = {};
		return {
			name, kind: 'directory', files, dirs,
			async getFileHandle(n, o) {
				if (!(n in files) && !o?.create) throw new Error(`no ${n}`);
				files[n] ??= '';
				return { kind: 'file', getFile: async () => ({ text: async () => files[n] }), createWritable: async () => ({ write: async (t) => (files[n] = t), close: async () => {} }) };
			},
			async getDirectoryHandle(n) { return (dirs[n] ??= dir(n)); },
			async *keys() { yield* Object.keys(files); yield* Object.keys(dirs); },
			async *[Symbol.asyncIterator]() { for (const n of Object.keys(files)) yield [n, await this.getFileHandle(n)]; }
		};
	};
	window.folder = dir('my-song');
	// Save picks where the project folder goes; Open picks the project folder (window.pick, once saved).
	window.showDirectoryPicker = async () => window.pick ?? window.folder;
});
await page.goto(process.env.URL ?? 'http://localhost:5287');
await page.waitForSelector('.cursor');
const settle = () => page.waitForTimeout(300);
const press = async (...keys) => {
	for (const k of keys) { await page.keyboard.press(k); await page.waitForTimeout(30); }
	await settle();
};
const button = async (name) => { await page.getByRole('button', { name, exact: true }).click(); await settle(); };
const state = () => page.evaluate(() => {
	const { app, editor } = window.sos;
	const ed = editor();
	return { notes: ed.track.measures.flatMap((m) => m.events), count: ed.track.measures.length, str: ed.string, message: ed.message, status: app.status, dirty: ed.dirty, tuning: ed.tuning.name, rest: ed.cursorEvent()?.kind };
});
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const check = async (name, fn) => {
	await fn();
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/a-${name.replace(/\W+/g, '-')}.png` });
	console.log('ok  ', name);
};
const frets = (s) => s.notes.map((n) => n.pitches?.map((p) => `${p.str}:${p.fret}${p.tech ?? ''}`).join('+') ?? '-').join(' ');
const staff = () => page.evaluate(() => {
	const r = document.querySelector('.string').getBoundingClientRect();
	return { x: r.x + r.width / 2, y: r.y + r.height / 2, h: r.height, str: window.sos.editor().string };
});

try {
	await check('Tab: clicking a line picks that string, digits set the fret', async () => {
		await button('Tab');
		// Measured each time: the staff moves as notes are added.
		const lineY = async (str) => { const s = await staff(); return s.y + (str - s.str) * s.h; };
		for (const str of [1, 3, 6]) {
			await page.mouse.click(1000, await lineY(str));
			await settle();
			assert.equal((await state()).str, str);
			await press('5');
		}
		await press('1', '2');
		assert.equal(frets(await state()), '1:5 3:5 6:12');
	});
	await check('Tab: Right makes an empty slot, then hammer-on and slide buttons', async () => {
		await press('ArrowRight', '1', '4');
		await button('H/P');
		assert.equal(frets(await state()), '1:5 3:5 6:12 6:14h');
		await press('ArrowRight', '7');
		await button('Slide');
		assert.equal(frets(await state()), '1:5 3:5 6:12 6:14h 6:7sl');
		await button('Slide');
		await button('H/P');
		assert.match(frets(await state()), /6:7p$/);
	});
	await check('toolbar: values, dot, rest, tie, accent, undo, redo', async () => {
		const last = async () => (await state()).notes.at(-1);
		await button('Quarter note');
		assert.equal((await last()).dur.d, 4);
		await button('Dotted');
		assert.deepEqual((await last()).dur, { n: 3, d: 8 });
		await button('Undo');
		await button('Accent');
		assert.equal((await last()).accent, true);
		await button('Tie');
		assert.equal((await last()).tie, true);
		await button('Rest');
		assert.equal((await last()).kind, 'rest');
		await button('Undo');
		assert.equal((await last()).kind, 'note');
		await button('Redo');
		await button('Undo');
	});
	await check('toolbar: measures, transpose, zoom, key', async () => {
		const before = frets(await state());
		await button('+ Measure');
		assert.equal((await state()).count, 2);
		await button('− Measure');
		assert.equal((await state()).count, 1);
		// Transpose is a menu: hover opens it, its items stay until the pointer leaves.
		await page.getByRole('button', { name: 'Transpose', exact: true }).hover();
		const item = (name) => page.getByRole('menuitem', { name, exact: true }).click();
		await item('Transpose up a half step');
		assert.notEqual(frets(await state()), before);
		await item('Transpose down a half step');
		assert.equal(frets(await state()), before);
		await page.mouse.move(5, 600);
		assert.equal(await page.getByRole('menu', { name: 'Transpose' }).count(), 0, 'closes when the pointer leaves');
		// A click opens it too (keyboard and touch); Escape closes it.
		await page.getByRole('button', { name: 'Transpose', exact: true }).click();
		assert.equal(await page.getByRole('menu', { name: 'Transpose' }).count(), 1);
		await page.keyboard.press('Escape');
		await page.mouse.move(5, 600);
		assert.equal(await page.getByRole('menu', { name: 'Transpose' }).count(), 0);
		// Sharp and flat: a half step up and back on the selected note.
		await page.evaluate(() => window.sos.editor().left());
		const pitch = () => page.evaluate(() => JSON.stringify(window.sos.editor().cursorEvent()?.pitches));
		const p0 = await pitch();
		await button('Sharp');
		assert.notEqual(await pitch(), p0);
		await button('Flat');
		assert.equal(await pitch(), p0);
		await button('Zoom in');
		await button('Zoom out');
		await button('Key');
		await page.keyboard.type('2#');
		await press('Enter');
		assert.equal(await page.evaluate(() => window.sos.editor().resolved()[0].key), 2);
	});
	await check('score survives Settings, themes and panels; panels fit the window', async () => {
		await button('Settings');
		const cards = page.locator('.themes button');
		assert.deepEqual(
			(await cards.allInnerTexts()).map((t) => t.trim()),
			['Light', 'Dark (night)', 'Jade Pavilion', 'Heathermist', 'Mossbrook', 'Ink Moon', 'Rosesmoke', 'Papyrus', 'Charcoal', 'Silverpoint']
		);
		const look = () =>
			page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundImage]);
		for (const [label, id] of [['Rosesmoke', 'rosesmoke'], ['Ink Moon', 'inkmoon'], ['Heathermist', 'heathermist'], ['Jade Pavilion', 'jade'], ['Mossbrook', 'mossbrook'], ['Charcoal', 'charcoal'], ['Silverpoint', 'silverpoint']]) {
			await button(label);
			const [theme, wash] = await look();
			assert.equal(theme, id);
			// Heathermist, Jade Pavilion and Mossbrook paint a wash over the page; the others are flat.
			assert.equal(wash.includes('gradient'), ['heathermist', 'jade', 'mossbrook'].includes(id), `${id}: ${wash}`);
		}
		await button('Papyrus');
		await button('Notate');
		const fits = () => page.evaluate(() => { const p = document.querySelector('.panels'); return p.scrollWidth - p.clientWidth; });
		const headings = () => page.locator('.panels h2').allInnerTexts();
		// Recording is on the Record tab (velocity is part of Render take): Tuning and Mixer, one side tab at a time.
		assert.deepEqual(await page.locator('.toggles button').allInnerTexts(), ['Tuning', 'Mixer']);
		await button('Mixer');
		assert.deepEqual(await headings(), ['Mixer']);
		assert.equal(await fits(), 0);
		await button('Tuning');
		assert.deepEqual(await headings(), ['Tuning']);
		assert.equal(await page.locator('.toggles [aria-pressed=true]').count(), 1);
		assert.equal(await page.locator('.toggles button', { hasText: 'Velocity' }).count(), 0);
		assert.ok((await page.locator('.at.alphaTab svg').count()) > 0);
		assert.equal(await fits(), 0);
		await page.locator('button.pick', { hasText: 'Drop D' }).first().click();
		await settle();
		assert.match((await state()).tuning, /Drop D/i);
		await button('Tuning');
		assert.equal(await page.locator('.panels').count(), 0, 'clicking the open tab closes it');
	});
	await check('Notate: a click places the pitch at that height', async () => {
		await button('+ Measure');
		// The bottom staff line, from alphaTab's own five lines: use the cursor string box in Tab as the staff position.
		const before = (await state()).notes.length;
		const r = await page.evaluate(() => { const c = document.querySelector('.cursor').getBoundingClientRect(); return { y: c.y + c.height / 2 }; });
		await page.mouse.click(1200, r.y);
		await settle();
		const hi = (await state()).notes;
		await page.mouse.click(1200, r.y + 22);
		await settle();
		const lo = (await state()).notes;
		assert.equal(lo.length, before + 2);
		const midi = (i) => page.evaluate((i) => { const ed = window.sos.editor(); const p = ed.track.measures.flatMap((m) => m.events).at(i).pitches[0]; const base = [64, 59, 55, 50, 45, 38][p.str - 1]; return base + p.fret; }, i);
		assert.ok((await midi(-1)) < (await midi(-2)), 'lower click, lower pitch');
		assert.ok(hi.length);
	});
	await check('save, new, open round trip', async () => {
		const want = frets(await state());
		// Named in the top bar; saving makes a folder of that name in the place picked.
		await page.getByRole('button', { name: /Untitled/ }).click();
		await page.getByRole('textbox', { name: 'Project name' }).fill('Riff');
		await page.keyboard.press('Enter');
		await button('Save');
		assert.equal((await state()).dirty, false);
		assert.match(await page.evaluate(() => (window.pick = window.folder.dirs.Riff).files['score.xml']), /<note/);
		assert.equal(await page.evaluate(() => Object.keys(window.folder.files).length), 0, 'nothing loose in the place picked');
		// Beside the name: Saved, then it goes; a save to the same place says so again.
		const note = page.locator('.save-note');
		assert.equal((await note.textContent()).trim(), 'Saved ✓');
		await page.waitForFunction(() => !document.querySelector('.save-note.saved'), null, { timeout: 5000 });
		await button('Save');
		assert.equal((await note.textContent()).trim(), 'Saved ✓');
		assert.equal(await page.locator('.save-note.saved').count(), 1);
		if (process.env.SHOTS) await page.locator('.project').screenshot({ path: `${process.env.SHOTS}/saved.png` });
		await press(`${mod}+n`);
		assert.equal((await state()).notes.length, 0);
		await button('Open');
		assert.equal(frets(await state()), want);
	});
	await check('Export opens a list: Guitar Pro or MIDI, named after the project; Esc closes it', async () => {
		await button('Export');
		assert.equal(await page.locator('.exports .option').count(), 2);
		await page.keyboard.press('Escape');
		assert.equal(await page.locator('.exports').count(), 0);
		await button('Export');
		const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.exports .option', { hasText: 'Guitar Pro' }).click()]);
		assert.equal(d.suggestedFilename(), 'Riff.gp');
		assert.equal(await page.locator('.exports').count(), 0, 'closes on export');
		await press(`${mod}+e`);
		const [m] = await Promise.all([page.waitForEvent('download'), page.locator('.exports .option', { hasText: 'MIDI' }).click()]);
		assert.equal(m.suggestedFilename(), 'Riff.mid');
		const { readFile } = await import('node:fs/promises');
		assert.equal((await readFile(await m.path())).subarray(0, 4).toString(), 'MThd');
	});
	await check('the top bar: tabs, the song name and the file buttons above the transport, the name centred on it', async () => {
		const box = (sel) => page.locator(sel).first().boundingBox();
		// 110% text. Widths in between pick by measuring; these are well inside each layout.
		for (const [width, layout, folded] of [[2400, 'two', false], [1440, 'two', false], [900, 'three', false], [720, 'three', true]]) {
			await page.setViewportSize({ width, height: 900 });
			await page.waitForTimeout(150);
			const got = await page.evaluate(() => {
				const bar = document.querySelector('.bar');
				return { layout: bar.dataset.layout, folded: !!document.querySelector('.file-buttons.measure'), overflow: bar.scrollWidth > bar.clientWidth };
			});
			assert.deepEqual(got, { layout, folded, overflow: false }, `at ${width}`);
			const [bar, t, tabs, name, file] = [await box('.bar'), await box('.transport'), await box('.tabs'), await box('.title .name'), await box('.file')];
			assert.ok(Math.abs(t.x + t.width / 2 - (bar.x + bar.width / 2)) < 2, `transport centred at ${width}`);
			assert.ok(Math.abs(name.x + name.width / 2 - (t.x + t.width / 2)) < 1, `the name's middle is the transport's at ${width}`);
			assert.ok(tabs.y + tabs.height - 2 < t.y && name.y + name.height - 2 < t.y, `the transport below the tabs and the name at ${width}`);
			assert.ok(Math.abs(file.y + file.height / 2 - (tabs.y + tabs.height / 2)) < 6, `the file buttons on the tabs' row at ${width}`);
			if (layout === 'two') assert.ok(Math.abs(name.y + name.height / 2 - (tabs.y + tabs.height / 2)) < 6, `name on the tabs' row at ${width}`);
			else assert.ok(name.y > tabs.y + tabs.height - 2, `name on its own row below the tabs at ${width}`);
			assert.ok(file.x + file.width <= bar.x + bar.width, `buttons inside the bar at ${width}`);
			if (process.env.SHOTS) await page.locator('.bar').screenshot({ path: `${process.env.SHOTS}/bar-${width}.png` });
		}
		// Folded (720 px wide): New, Open, Save and Save As are in the File menu, not on the bar.
		await page.setViewportSize({ width: 720, height: 900 });
		await page.waitForTimeout(150);
		assert.equal(await page.getByRole('button', { name: 'Save As', exact: true }).count(), 0, 'the buttons are hidden');
		await page.getByRole('button', { name: 'File', exact: true }).hover();
		assert.deepEqual(
			(await page.getByRole('menu', { name: 'File' }).getByRole('menuitem').allInnerTexts()).map((t) => t.split('\n')[0].trim()),
			['New', 'Open', 'Save', 'Save As']
		);
		await page.mouse.move(5, 600);
		assert.equal(await page.getByRole('menu', { name: 'File' }).count(), 0, 'leaving closes it');
		// A click opens it too (keyboard and touch); Escape closes it.
		await page.getByRole('button', { name: 'File', exact: true }).click();
		assert.equal(await page.getByRole('menu', { name: 'File' }).count(), 1, 'a click opens it');
		await page.keyboard.press('Escape');
		assert.equal(await page.getByRole('menu', { name: 'File' }).count(), 0, 'Escape closes it');
		// Recording never changes the transport's width, so it never changes the layout.
		const tw = async () => (await box('.transport')).width;
		const before = await tw();
		for (const r of ['count-in', 'recording']) {
			await page.evaluate((r) => (window.sos.record.rec.recording = r), r);
			await page.waitForTimeout(50);
			assert.equal(await tw(), before, `same width while ${r}`);
		}
		await page.evaluate(() => (window.sos.record.rec.recording = false));
		await page.setViewportSize({ width: 1440, height: 860 });
		await page.waitForTimeout(150);
		assert.equal(await page.getByRole('button', { name: 'Save As', exact: true }).count(), 1, 'buttons again when there is room');
	});
	await check('BPM field, help, select all', async () => {
		const bpm = page.locator('input[type=number]').first();
		await bpm.fill('97');
		await bpm.press('Enter');
		await settle();
		assert.equal(await page.evaluate(() => window.sos.editor().resolved()[0].bpm), 97);
		await press('F1');
		assert.equal(await page.getByRole('dialog').count(), 1);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/a-help.png` });
		await press('Escape');
		assert.equal(await page.getByRole('dialog').count(), 0);
		await press(`${mod}+a`);
		assert.ok((await page.locator('.sel').count()) >= 1);
	});
	await check('playback starts at the selected note', async () => {
		await page.waitForFunction(() => window.sos.app.playerReady);
		await press('Escape', `${mod}+ArrowLeft`, `${mod}+ArrowLeft`, 'ArrowRight', 'ArrowRight', 'ArrowRight');
		await press('Space');
		await page.waitForTimeout(400);
		const x = await page.evaluate(() => [document.querySelector('.at-cursor-beat').getBoundingClientRect().x, document.querySelector('.cursor').getBoundingClientRect().x]);
		assert.ok(x[0] >= x[1] - 4, `play cursor ${x[0]} is at or after the edit cursor ${x[1]}`);
		await button('■ Stop');
		assert.equal(await page.evaluate(() => window.sos.app.playing), false);
	});
	assert.deepEqual(problems, []);
	console.log('ok   no console errors');
} finally {
	await browser.close();
}
