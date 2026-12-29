/**
 * Lengthening over a barline, half-step spelling on screen, and sounding notes as they are placed or moved.
 * Start the app first (npm run web), then: node test/e2e/edits.mjs   (SHOTS=/folder saves screenshots)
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
await page.waitForFunction(() => window.sos.app.playerReady, null, { timeout: 30000 });
await page.locator('.at.alphaTab').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
await page.evaluate(() => {
	window.heard = [];
	const orig = window.sos.sound.fn;
	window.sos.sound.fn = (p) => {
		window.heard.push(p.map((x) => `${x.str}/${x.fret}`).join('+'));
		orig(p);
	};
});
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const press = async (key, times = 1) => {
	for (let i = 0; i < times; i++) {
		await page.keyboard.press(key);
		await page.waitForTimeout(40);
	}
	await page.waitForTimeout(300);
};
const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

// 3 eighths, a half, an eighth: the half starts at 3/8.
await page.evaluate(() => window.sos.editor().setValue({ n: 1, d: 8 }));
await press('KeyE', 3);
await press(`Shift+ArrowRight`, 2); // eighth → half for the next entry
await press('KeyG');
await press(`Shift+ArrowLeft`, 2);
await press('KeyA');
await press('KeyB', 8);
const heardTyping = await page.evaluate(() => window.heard.length);
assert.equal(heardTyping, 13, 'every typed note sounds');

// Select the half (4th note) and lengthen it to a whole.
await press('ArrowLeft', 10); // from the end back onto the G
const lay = await page.evaluate(() => {
	const ed = window.sos.editor();
	const cur = ed.cursorEvent();
	return { dur: `${cur.dur.n}/${cur.dur.d}` };
});
assert.equal(lay.dur, '1/2', 'cursor is on the half note');
// Bar 2 is full of notes: a longer value may not write over them.
const bars = () => page.evaluate(() => window.sos.editor().track.measures.map((m) => m.events.map((e) => `${e.kind[0]}${e.dur.n}/${e.dur.d}`).join(' ')));
const before = await bars();
await press('Shift+ArrowRight');
assert.deepEqual(await bars(), before, 'refused: it would write over the next measure');
assert.match(await page.evaluate(() => window.sos.editor().message), /next measure/);
// With rests at the start of bar 2, it ties into them.
await page.evaluate(() => {
	const ed = window.sos.editor();
	const [b1, , b3] = ed.track.measures[1].events;
	const g = ed.track.measures[0].events[3].id;
	ed.select(b1.id);
	ed.select(b3.id, true);
	ed.toRest();
	ed.select(g);
});
await press('Shift+ArrowRight');
const after = await page.evaluate(() => {
	const ed = window.sos.editor();
	return ed.track.measures.map((m) => m.events.map((e) => `${e.kind[0]}${e.dur.n}/${e.dur.d}`).join(' '));
});
assert.deepEqual(after.slice(0, 2), ['n1/8 n1/8 n1/8 n1/2 n1/8', 'n3/8 n1/8 n1/8 n1/8 n1/8 n1/8']);
const warnings = await page.locator('.status').innerText().catch(() => '');
assert.ok(!/unfilled/i.test(warnings), `no unfilled measures: ${warnings}`);
await shot('whole-over-barline');

// Every tied piece is its own note: Right walks onto each, and a click on the piece in bar 2 selects it.
const curDur = () => page.evaluate(() => { const c = window.sos.editor().cursorEvent(); return `${c.dur.n}/${c.dur.d}@${window.sos.editor().cursor.measure}`; });
await press('ArrowRight');
assert.equal(await curDur(), '1/8@0');
await press('ArrowRight');
assert.equal(await curDur(), '3/8@1');
await press('ArrowLeft', 2);
const pieceXY = await page.evaluate(() => {
	const ed = window.sos.editor();
	const id = ed.track.measures[1].events[0].id;
	return id;
});
// Click the drawn dotted quarter: the note head of the first beat in bar 2.
const box = await page.evaluate(() => {
	const heads = [...document.querySelectorAll('.at.alphaTab svg g[class^="b"]')].filter((g) => g.getBoundingClientRect().width > 0);
	return heads.map((g) => { const r = g.getBoundingClientRect(); return [r.x + 5, r.y + r.height / 2]; });
});
let clicked = false;
for (const [x, y] of box) {
	await page.mouse.click(x, y);
	await page.waitForTimeout(80);
	if ((await page.evaluate(() => window.sos.editor().cursor.id)) === pieceXY) {
		clicked = true;
		break;
	}
}
assert.ok(clicked, 'the tied piece in bar 2 can be clicked');
await press('ArrowLeft', 2);
assert.equal(await curDur(), '1/2@0', 'back on the half');

// Mod+Down: G whole → Gb, drawn with a flat.
await press(`${mod}+ArrowDown`);
const spell = await page.evaluate(() => window.sos.editor().cursorEvent().pitches[0].spell);
assert.equal(spell, 'Gb');
assert.match(await page.locator('.status').innerText(), /Gb3/, 'status bar names it Gb');
await shot('g-flat');
const moved = await page.evaluate(() => window.heard.at(-1));
assert.ok(moved, 'the moved note sounds');
await press('ArrowUp');
await press('ArrowDown');
const total = await page.evaluate(() => window.heard.length);
assert.equal(total, heardTyping + 3, 'each pitch move sounds once; lengthening is silent');

// R / N turn the note into a rest and back; L ties; T opens the meter box; B the tempo box.
const kind = () => page.evaluate(() => window.sos.editor().cursorEvent()?.kind);
await press('KeyR');
assert.equal(await kind(), 'rest');
await press('KeyN');
assert.equal(await kind(), 'note');
const tie = () => page.evaluate(() => !!window.sos.editor().cursorEvent()?.tie);
const tied = await tie();
await press('KeyL');
assert.equal(await tie(), !tied, 'L toggles the tie');
await press('KeyL');
const box2 = () => page.evaluate(() => window.sos.app.box?.kind ?? null);
await press('KeyT');
assert.equal(await box2(), 'meter');
await press('Escape');
await press('Shift+KeyB');
assert.equal(await box2(), 'bpm');
await press('Escape');
await press('KeyB');
assert.equal(await box2(), null, 'plain B in Notate still enters a B');

// A triplet of three eighths leaves an eighth rest after it.
await page.evaluate(() => window.sos.editor().clearRange());
const firstIds = await page.evaluate(() => window.sos.editor().track.measures[0].events.slice(0, 3).map((e) => e.id));
await page.evaluate((ids) => { const ed = window.sos.editor(); ed.select(ids[0]); ed.select(ids[2], true); }, firstIds);
await press('Digit3');
await press('Enter');
const bar1 = await page.evaluate(() => window.sos.editor().track.measures[0].events.map((e) => e.kind === 'tuplet' ? `${e.n}:${e.m}` : `${e.kind[0]}${e.dur.n}/${e.dur.d}`));
assert.deepEqual(bar1.slice(0, 2), ['3:2', 'r1/8']);
await shot('triplet-rest');

// The glossary: at the foot of Settings, and the same list on F1.
await page.click('text=Settings');
await page.click('text=Glossary: every key');
const titles = await page.locator('#glossary h3').allInnerTexts();
assert.equal(titles[0], 'Getting around');
assert.ok(titles.some((t) => /Hotkeys/.test(t)) && titles.length >= 6, titles.join(' | '));
await page.keyboard.press('F1');
assert.equal(await page.locator('[role=dialog] h3').first().innerText(), 'Getting around');
await page.keyboard.press('Escape');

assert.deepEqual(problems, [], 'no console errors');
await browser.close();
console.log('edits.mjs: all checks passed');
