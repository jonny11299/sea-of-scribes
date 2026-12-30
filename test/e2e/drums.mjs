/**
 * Drums (IDEAS 7): an instrument made a drum part, the Drum Sampler's pads, banks, a sample dropped on a pad and
 * heard, Start/End, envelopes copied to every pad, the drum staff (clicking where a drum is drawn places that drum),
 * and saving. Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { wav } from './wav.mjs';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1300 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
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
await page.waitForSelector('.cursor', { timeout: 20000 });
const ok = (what) => console.log(`ok   ${what}`);

// ---- the instrument type ----
await page.getByRole('button', { name: 'Synth Engine' }).first().click();
const type = page.getByRole('group', { name: 'Instrument type' });
assert.equal(await type.getByRole('button', { name: 'Pitched' }).getAttribute('aria-pressed'), 'true');
await type.getByRole('button', { name: 'Drums' }).click();
const sampler = page.getByRole('region', { name: 'Drum Sampler' });
await sampler.waitFor();
assert.equal(await page.getByRole('region', { name: 'Waveform synth' }).count(), 0, 'the Drum Sampler takes the synths\' place');
assert.equal(await page.getByRole('region', { name: 'Sampler', exact: true }).count(), 0);
assert.equal(await page.evaluate(() => window.sos.editor().track.name), 'Drums', 'a part still called Guitar is called Drums');
ok('an instrument made drums shows the Drum Sampler');

// ---- banks and pads ----
const pads = sampler.getByRole('group', { name: /^Pads, bank/ });
assert.equal(await pads.getByRole('button').count(), 16);
// MPC order: pad 1 bottom left, pad 13 top left.
const labels = await pads.getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label').split(',')[0]));
assert.deepEqual(labels.slice(0, 4), ['Pad 13', 'Pad 14', 'Pad 15', 'Pad 16']);
assert.deepEqual(labels.slice(12), ['Pad 1', 'Pad 2', 'Pad 3', 'Pad 4']);
await sampler.getByRole('button', { name: 'B', exact: true }).click();
assert.match(await pads.getByRole('button').last().getAttribute('aria-label'), /^Pad 20, G3/);
assert.equal(await sampler.getByRole('button', { name: 'B', exact: true }).getAttribute('aria-pressed'), 'true');
await sampler.getByRole('button', { name: 'A', exact: true }).click();
assert.match(await pads.getByRole('button', { name: /^Pad 1,/ }).getAttribute('aria-label'), /C2, empty/);
ok('four banks of 16 pads, pad 1 bottom left, C2 (MIDI 36) up');

// ---- a sample dropped on a pad, heard ----
const item = sampler.locator('li[draggable]').first();
const sampleName = (await item.locator('.name').textContent()).trim();
const transfer = await page.evaluateHandle(() => new DataTransfer());
await item.dispatchEvent('dragstart', { dataTransfer: transfer });
const pad1 = pads.getByRole('button', { name: /^Pad 1,/ });
await pad1.dispatchEvent('drop', { dataTransfer: transfer });
await page.waitForFunction(() => window.sos.engine.pads[0] !== null, null, { timeout: 15000 });
assert.match(await pad1.getAttribute('aria-label'), new RegExp(`Pad 1, C2, ${sampleName}`));
assert.equal(await sampler.locator('.wave path.peaks').count(), 1, 'its waveform shows');
const hits = await page.evaluate(async () => {
	const e = window.sos.engine;
	e.preview([36], 100, 50);
	e.preview([37], 100, 50); // an empty pad: nothing
	await new Promise((r) => setTimeout(r, 30));
	return e.views().map((v) => v.key);
});
assert.deepEqual(hits, [36], 'pad 1 plays; an empty pad is silent');
// The browser's button loads the selected pad.
await pads.getByRole('button', { name: /^Pad 2,/ }).click();
await sampler.getByRole('button', { name: `Load ${sampleName} onto pad 2` }).click();
await page.waitForFunction(() => window.sos.engine.pads[1] !== null);
assert.equal(await page.evaluate(() => window.sos.engine.pads[0] === window.sos.engine.pads[1]), true, 'the same sample is decoded once');
// Audio files dropped together fill pads from the one dropped on up.
const files = await page.evaluateHandle(
	(sounds) => {
		const dt = new DataTransfer();
		sounds.forEach((bytes, i) => dt.items.add(new File([new Uint8Array(bytes)], `hit ${i + 1}.wav`, { type: 'audio/wav' })));
		return dt;
	},
	[[...wav(9, 0.3)], [...wav(14, 0.3)]]
);
await pads.getByRole('button', { name: /^Pad 5,/ }).dispatchEvent('drop', { dataTransfer: files });
await page.waitForFunction(() => window.sos.engine.pads[4] !== null && window.sos.engine.pads[5] !== null, null, { timeout: 15000 });
assert.match(await pads.getByRole('button', { name: /^Pad 6,/ }).getAttribute('aria-label'), /hit 2/);
ok('a sample dropped on a pad plays from it; pads share decoded samples; files dropped together fill pads in turn');

// ---- the selected pad's settings ----
await pad1.click();
const end = sampler.getByRole('slider', { name: 'End' });
await end.focus();
for (let i = 0; i < 5; i++) await end.press('ArrowDown');
const padState = () => page.evaluate(() => window.sos.synth.patch.drums.pads[0]);
assert.ok((await padState()).end < 1, 'End moves in');
const attack = sampler.locator('.stack').nth(1).getByRole('slider', { name: 'Attack' });
await attack.focus();
for (let i = 0; i < 10; i++) await attack.press('ArrowUp');
const a = (await padState()).amp.a;
assert.ok(a > 1, 'the amp attack changed');
await sampler.getByRole('button', { name: 'Assign this amp envelope to all pads' }).click();
assert.equal(await page.evaluate((a) => window.sos.synth.patch.drums.pads.every((p) => p.amp.a === a), a), true);
ok('Start/End and envelopes per pad; an envelope copied to all 64 pads');

// ---- the drum staff ----
await page.getByRole('button', { name: 'Notate', exact: true }).click();
await page.waitForTimeout(400);
for (const k of 'cdgab') await page.keyboard.press(k);
await page.waitForTimeout(800);
assert.deepEqual(
	await page.evaluate(() => window.sos.editor().track.measures[0].events.map((e) => e.pitches[0].fret)),
	[36, 38, 43, 45, 47],
	'C is the kick, D the snare, then the toms'
);
// Pointing beside each drawn head offers the drum drawn there.
const heads = await page.evaluate(() =>
	[...document.querySelectorAll('.at svg text')].filter((t) => t.textContent === '\uE0A4').map((t) => {
		const r = t.getBoundingClientRect();
		return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
	})
);
assert.equal(heads.length, 5);
const endX = Math.max(...heads.map((h) => h.x)) + 28;
const offered = [];
for (const h of heads) {
	await page.mouse.move(endX, h.y);
	await page.waitForTimeout(60);
	offered.push(await page.evaluate(() => document.querySelector('.ghost-label')?.textContent));
}
assert.deepEqual(offered, ['Kick', 'Snare', 'High Floor Tom', 'Low Tom', 'Low-Mid Tom']);
await page.getByRole('button', { name: 'Tab', exact: true }).first().click();
assert.ok(await page.getByText('Drums have no tab').isVisible());
await page.getByRole('button', { name: 'Notate', exact: true }).click();
ok('a drum staff: each drum in its place, and a click places the drum drawn there');

// ---- saving, and opening again ----
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForFunction(() => window.folder.dirs.Untitled?.files['synth.json']);
const song = await page.evaluate(() => {
	const d = window.folder.dirs.Untitled;
	return { synth: d.files['synth.json'], score: d.files['score.xml'], sounds: Object.keys(d.dirs.sounds?.files ?? {}) };
});
const synth = JSON.parse(song.synth);
assert.match(synth.drums.pads[0].src, /^builtin:/, 'a sample that ships with the app is named, not copied');
assert.match(synth.drums.pads[4].src, /^file:pad5-/, 'a dropped file is saved with the song');
assert.equal(synth.drums.pads[9].src, null);
assert.equal(synth.drums.pads[9].amp.a, a, 'an empty pad keeps its envelope (copied to all pads above)');
assert.ok(song.sounds.some((k) => k.startsWith('pad5-')), 'its file is in sounds/');
assert.match(song.score, /tuning="drums"/);
await page.evaluate(() => (window.pick = window.folder.dirs.Untitled));
await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+n`);
await page.waitForTimeout(400);
assert.equal(await page.evaluate(() => window.sos.editor().tuning.id), 'standard', 'a new song');
await page.getByRole('button', { name: 'Open', exact: true }).click();
await page.waitForFunction(() => window.sos.editor().tuning.id === 'drums', null, { timeout: 10000 });
await page.waitForFunction(() => window.sos.synth.patch.drums.pads[5].name === 'hit 2', null, { timeout: 5000 }).catch(async () => {
	throw new Error(`after Open: ${JSON.stringify(await page.evaluate(() => window.sos.synth.patch.drums.pads.slice(0, 7).map((p) => p.name)))}`);
});
await page.waitForFunction(() => window.sos.engine.pads[4] !== null && window.sos.engine.pads[5] !== null && window.sos.engine.isDrums, null, { timeout: 15000 });
ok('saved and opened again: the drum part, its pads and their samples');

// ---- back to pitched ----
await page.getByRole('button', { name: 'Synth Engine' }).first().click();
await type.getByRole('button', { name: 'Pitched' }).click();
await page.getByRole('region', { name: 'Waveform synth' }).waitFor();
assert.equal(await page.evaluate(() => window.sos.editor().track.name), 'Guitar');
ok('Pitched brings the synths back');

assert.deepEqual(problems, []);
await browser.close();
console.log('drums: ok');
