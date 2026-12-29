/**
 * Drives the Notate page in a real browser. Start the app first (npm run web or npm run dev), then: npm run test:e2e
 * Set SHOTS=/some/folder to save screenshots.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
await page.goto(process.env.URL ?? 'http://localhost:5287');
await page.waitForSelector('.cursor');

const state = () =>
	page.evaluate(() => {
		const { app, editor } = window.sos;
		const ed = editor();
		const cur = ed.cursorEvent();
		return {
			measures: ed.track.measures.map((m) => m.events.length),
			durs: ed.track.measures.flatMap((m) => m.events.map((e) => (e.dur ? `${e.dur.n}/${e.dur.d}` : `${e.n}:${e.m}`))),
			kind: cur?.kind ?? 'end',
			fret: cur?.pitches?.[0].fret,
			midi: (() => {
				const p = cur?.pitches?.[0];
				if (!p) return undefined;
				// Sounding pitch from the tuning's note names (strings low → high; str 1 = highest).
				const names = ed.tuning.strings;
				const m = /^([A-G])(#|b)?(-?\d+)$/.exec(names[names.length - p.str]);
				const nat = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
				return (Number(m[3]) + 1) * 12 + nat + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + p.fret;
			})(),
			selected: ed.selectedIds().length,
			meter: ed.resolved()[ed.cursor.measure],
			playing: app.playing,
			ready: app.playerReady
		};
	});
const settle = () => page.waitForTimeout(350);
const press = async (key, times = 1) => {
	for (let i = 0; i < times; i++) {
		await page.keyboard.press(key);
		await page.waitForTimeout(40);
	}
	await settle();
};
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const score = page.locator('.at.alphaTab');
const total = (s) => s.measures.reduce((a, b) => a + b, 0);
const check = async (name, fn) => {
	await fn();
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, '-')}.png` });
	console.log('ok  ', name);
};
const playCursorShown = () => page.evaluate(() => getComputedStyle(document.querySelector('.at-cursors')).visibility === 'visible');

try {
	await check('clicking keeps adding notes', async () => {
		const box = await score.boundingBox();
		for (let i = 1; i <= 10; i++) {
			await page.mouse.click(box.x + 1000, box.y + 80);
			await settle();
			assert.equal(total(await state()), i);
		}
		assert.deepEqual((await state()).measures, [8, 2]);
	});
	await check('arrows move and add but never change a length', async () => {
		await press('ArrowRight', 5);
		await press('ArrowLeft', 10);
		const s = await state();
		assert.equal(total(s), 15);
		assert.ok(s.durs.every((d) => d === '1/8'));
	});
	await check('only the edit cursor shows while stopped', async () => {
		assert.equal(await page.locator('.cursor').count(), 1);
		assert.equal(await playCursorShown(), false);
	});
	await check('pitch keys', async () => {
		const { midi } = await state();
		await press('Shift+ArrowUp');
		assert.equal((await state()).midi, midi + 12);
		await press('Shift+ArrowDown');
		assert.equal((await state()).midi, midi);
		await press(`${mod}+ArrowUp`);
		assert.equal((await state()).midi, midi + 1);
		await press(`${mod}+ArrowDown`);
	});
	await check('value keys and undo', async () => {
		const before = total(await state());
		await press('Shift+ArrowRight');
		assert.equal((await state()).durs[4], '1/4');
		assert.equal(total(await state()), before - 1, 'a longer note writes over the next eighth');
		await press(`${mod}+z`);
		await press('.');
		assert.equal((await state()).durs[4], '3/16');
		await press(`${mod}+z`);
		assert.equal((await state()).durs[4], '1/8');
		await press('r');
		assert.equal((await state()).kind, 'rest');
		await press(`${mod}+z`);
	});
	await check('clicking and shift-clicking drawn notes', async () => {
		const at = (i) =>
			page.evaluate(async (i) => {
				const heads = [...document.querySelectorAll('.at.alphaTab svg g[class^="b"]')];
				const r = heads[i].getBoundingClientRect();
				return [r.x + 5, r.y + r.height / 2];
			}, i);
		await page.mouse.click(...(await at(0)));
		await settle();
		assert.equal((await state()).selected, 1);
		await page.keyboard.down('Shift');
		await page.mouse.click(...(await at(2)));
		await page.keyboard.up('Shift');
		await settle();
		assert.equal((await state()).selected, 3);
		assert.equal(total(await state()), 15);
	});
	await check('tuplet box', async () => {
		await press('3');
		await press('Enter');
		assert.equal((await state()).durs[0], '3:2');
	});
	await check('meter box and Alt+G', async () => {
		await press(`${mod}+t`);
		await page.keyboard.type('23/16');
		await press('Enter');
		assert.deepEqual((await state()).meter.group, [8, 8, 7]);
		await press('Alt+g');
		assert.deepEqual((await state()).meter.group, [8, 7, 8]);
	});
	await check('hotkeys work after clicking the Click checkbox', async () => {
		await page.getByLabel('Click').click();
		const n = total(await state());
		await press('ArrowRight', 30);
		assert.ok(total(await state()) > n);
	});
	await check('Space plays and stops', async () => {
		await page.waitForFunction(() => window.sos.app.playerReady);
		await press('Space');
		await page.waitForTimeout(800);
		assert.equal((await state()).playing, true);
		assert.equal(await playCursorShown(), true);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/playing.png` });
		await press('Space');
		assert.equal((await state()).playing, false);
	});
	await check('chords: Alt+3 adds a third above; a click selects a note, then a click above its heads adds that pitch (ghost first), Mod+click on it takes it out, a click on a head selects', async () => {
		const chord = () => page.evaluate(() => { const ed = window.sos.editor(); const o = [64, 59, 55, 50, 45, 40]; return ed.cursorEvent().pitches.map((q) => o[q.str - 1] + q.fret).sort((a, b) => a - b); });
		await page.evaluate(() => { const ed = window.sos.editor(); ed.entryDur = { n: 1, d: 2 }; ed.letter('C'); ed.left(); });
		await settle();
		const [root] = await chord();
		await press('Alt+Digit3');
		assert.deepEqual(await chord(), [root, root + 4]);
		// The top line of the staff is F (written; sounding an octave lower).
		// The staff lines (thin, wide rects) inside the cursor's box: the top one.
		const { c, staffTop } = await page.evaluate(() => {
			const r = document.querySelector('.cursor').getBoundingClientRect();
			const ys = [...document.querySelectorAll('div.at.alphaTab svg rect')]
				.map((l) => l.getBoundingClientRect())
				.filter((l) => l.width > 40 && l.height < 3 && l.y >= r.y && l.y <= r.y + r.height && l.x <= r.x && l.x + l.width >= r.x)
				.map((l) => l.y);
			return { c: { x: r.x + r.width / 2 }, staffTop: Math.min(...ys) };
		});
		// Not selected: the first click only selects it, with no ghost before.
		const chordId = await page.evaluate(() => window.sos.editor().cursor.id);
		await page.evaluate(() => window.sos.editor().right());
		await settle();
		assert.notEqual(await page.evaluate(() => window.sos.editor().cursor.id), chordId);
		await page.mouse.move(c.x, staffTop + 1);
		assert.equal(await page.locator('.ghost-head').count(), 0, 'no ghost over a note not selected');
		await page.mouse.click(c.x, staffTop + 1);
		await settle();
		assert.equal(await page.evaluate(() => window.sos.editor().cursor.id), chordId);
		assert.deepEqual(await chord(), [root, root + 4]);
		await page.mouse.move(c.x, staffTop + 2);
		await page.mouse.move(c.x, staffTop + 1);
		assert.equal(await page.locator('.ghost-head').count(), 1, 'ghost over the selected chord');
		assert.equal(await page.locator('.ghost-label').textContent(), 'F4');
		await page.mouse.click(c.x, staffTop + 1);
		await settle();
		const added = await chord();
		assert.equal(added.length, 3, `F added: ${added}`);
		assert.equal(added[2] % 12, 5);
		// Now on F's head: no ghost, and a plain click only selects.
		await page.mouse.move(c.x, staffTop + 2);
		assert.equal(await page.locator('.ghost-head').count(), 0, 'no ghost on a head');
		await page.mouse.click(c.x, staffTop + 1);
		await settle();
		assert.equal((await chord()).length, 3);
		await page.keyboard.down(mod);
		await page.mouse.click(c.x, staffTop + 1);
		await page.keyboard.up(mod);
		await settle();
		assert.deepEqual(await chord(), [root, root + 4]);
	});
	assert.deepEqual(problems, []);
	console.log('ok   no console errors');
} finally {
	await browser.close();
}
