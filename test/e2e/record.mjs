/**
 * Live recording with a simulated Mustang: a fake Web MIDI input that listens for the app's own click, like a player,
 * and sends note messages (channel per string) at exact times from it. Everything after the cable is the real app.
 * Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-audio-output'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
await page.addInitScript(() => {
	const input = { id: 'fake-1', name: 'Fender Mustang Pro-Guitar', state: 'connected', onmidimessage: null };
	const access = { inputs: new Map(), onstatechange: null };
	navigator.requestMIDIAccess = async () => access;
	const OPEN = [64, 59, 55, 50, 45, 40];
	const clicks = [];
	let ctx;
	const start = OscillatorNode.prototype.start;
	OscillatorNode.prototype.start = function (t) {
		ctx = this.context;
		clicks.push({ t, f: this.frequency.value });
		return start.call(this, t);
	};
	const send = (data, timeStamp) => input.onmidimessage?.({ data: new Uint8Array(data), timeStamp });
	window.mustang = {
		clicks,
		plug() { access.inputs.set(input.id, input); access.onstatechange?.({}); },
		send,
		/** One note now: string, fret, velocity. */
		now(str, fret, vel = 80) {
			send([0x90 | (str - 1), OPEN[str - 1] + fret, vel], performance.now());
			setTimeout(() => send([0x80 | (str - 1), OPEN[str - 1] + fret, 0], performance.now()), 60);
		},
		/** Plays [beat, length, string, fret, velocity] notes from the downbeat after `countIn` bar clicks. */
		async play(notes, bpm, countIn) {
			clicks.length = 0;
			while (clicks.filter((c) => c.f === 1760).length <= countIn) await new Promise((r) => setTimeout(r, 5));
			const ts = ctx.getOutputTimestamp();
			const downbeat = ts.performanceTime + (clicks.filter((c) => c.f === 1760)[countIn].t - ts.contextTime) * 1000;
			const q = 60000 / bpm;
			const msgs = notes.flatMap(([beat, len, str, fret, vel = 80]) => [
				[downbeat + beat * q, [0x90 | (str - 1), OPEN[str - 1] + fret, vel]],
				[downbeat + (beat + len) * q, [0x80 | (str - 1), OPEN[str - 1] + fret, 0]]
			]).sort((a, b) => a[0] - b[0]);
			for (const [t, data] of msgs) {
				const wait = t - performance.now();
				if (wait > 0) await new Promise((r) => setTimeout(r, wait));
				send(data, t); // its own time, however late the page gets to it
			}
		}
	};
	const files = {};
	const folder = (name) => ({ name, getDirectoryHandle: async (n) => folder(n), keys: async function* () {}, getFileHandle: async (n) => ({ createWritable: async () => ({ write: async (t) => (files[n] = t), close: async () => {} }) }) });
	window.saved = files;
	window.showDirectoryPicker = async () => folder('takes-song');
});
await page.goto(process.env.URL ?? 'http://localhost:5287');
await page.waitForSelector('.cursor');
const settle = (ms = 300) => page.waitForTimeout(ms);
const button = async (name) => { await page.getByRole('button', { name, exact: true }).click(); await settle(); };
const grid = (label) => page.locator('section', { hasText: 'Render take' }).getByLabel(label, { exact: true });
const shape = () => page.evaluate(() => {
	const s = (e) => (e.kind === 'tuplet' ? `${e.n}:${e.m}[${e.events.map(s).join(' ')}]` : `${e.kind === 'rest' ? 'r' : e.pitches.map((p) => `${p.str}.${p.fret}${p.tech ?? ''}`).join('+') + (e.accent ? '>' : '')}_${e.dur.n}/${e.dur.d}`);
	return window.sos.editor().track.measures.map((m) => m.events.map(s).join(' '));
});
const check = async (name, fn) => {
	await fn();
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/r-${name.replace(/\W+/g, '-')}.png` });
	console.log('ok  ', name);
};
/** Records from Notate or Tab: Record goes to the Record tab; then Write to score opens Render take on Notate. */
const record = async (notes, bpm) => {
	const done = page.evaluate(([n, b]) => window.mustang.play(n, b, 1), [notes, bpm]);
	await page.getByRole('button', { name: '● Record' }).click();
	await done;
	await button('■ Stop');
	await button('Write to score…');
};
/** The newest clip's take on the Record tab. */
const lastTake = () => page.evaluate(() => window.sos.record.takeOf(window.sos.record.rec.arrangement.clips.at(-1)));

try {
	await check('a guitar plugged in after launch is picked up; step entry writes notes and chords', async () => {
		await page.evaluate(() => { window.mustang.plug(); window.mustang.now(3, 2); });
		await settle();
		await page.evaluate(() => { for (const [s, f] of [[5, 3], [4, 2], [3, 0]]) window.mustang.now(s, f); });
		await settle();
		assert.deepEqual(await shape(), ['3.2_1/8 3.0+4.2+5.3_1/8']);
		await page.keyboard.press('Meta+z'); await page.keyboard.press('Meta+z');
		await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
		await settle();
		assert.deepEqual(await shape(), ['']);
	});
	const riff = [
		// a strummed chord spread over 20 ms, accented
		[0, 0.95, 6, 3, 120], [0.02, 0.93, 5, 2, 110], [0.04, 0.91, 4, 0, 105],
		// two 8ths, a little late and a little early
		[1.04, 0.4, 3, 2, 70], [1.46, 0.45, 3, 4, 82],
		// an 8th-note triplet
		[2.01, 0.3, 2, 1, 75], [2.34, 0.3, 2, 3, 85], [2.66, 0.3, 2, 5, 77],
		// hammer-on and pull-off: same velocity, no new strum
		[3, 0.24, 3, 5, 90], [3.25, 0.24, 3, 7, 90], [3.5, 0.48, 3, 5, 90],
		// the same note strummed twice at one velocity is not a hammer-on
		[4, 0.45, 1, 3, 115], [4.5, 0.45, 1, 3, 115]
	];
	await check('Record on Notate records on the Record tab, in time with the click; the score waits; editing keys are ignored', async () => {
		const done = page.evaluate(([n]) => window.mustang.play(n, 120, 1), [riff]);
		await page.getByRole('button', { name: '● Record' }).click();
		assert.equal(await page.evaluate(() => window.sos.app.tab), 'record');
		await page.keyboard.press('a');
		await done;
		assert.deepEqual(await shape(), ['']);
		await button('■ Stop');
		const take = await lastTake();
		const worst = Math.max(...take.notes.map((n, i) => Math.abs(n.beat - riff[i][0]) * 500));
		console.log(`       worst timing error ${worst.toFixed(2)} ms`);
		assert.ok(worst < 10, `${worst} ms`);
		assert.equal(take.notes.length, riff.length, 'every note, the first on the downbeat too');
		assert.deepEqual(
			take.notes.map((n) => !!n.legato),
			riff.map((_, i) => i === 9 || i === 10),
			'the hammer-on and pull-off, not the repeated strum'
		);
		await button('Write to score…');
		assert.equal(await page.evaluate(() => window.sos.app.tab), 'notate');
	});
	await check('render panel previews live and commits triplets, chord, H/P and accents', async () => {
		await grid('1/8 triplet').check();
		await settle();
		assert.equal(await page.evaluate(() => window.sos.app.previewOn), true);
		assert.deepEqual(await shape(), ['']);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/r-preview.png` });
		await button('Commit');
		assert.deepEqual(await shape(), [
			'4.0+5.2+6.3>_1/4 3.2_1/8 3.4_1/8 3:2[2.1_1/8 2.3_1/8 2.5_1/8] 3.5_1/16 3.7h_1/16 3.5p_1/8',
			'1.3>_1/8 1.3>_1/8 r_3/4'
		]);
	});
	await check('re-render reopens the take on another grid, and undo brings the first back', async () => {
		const first = await shape();
		await button('Re-render take');
		await grid('1/16').uncheck();
		await grid('1/4').check();
		await button('Commit');
		assert.notDeepEqual(await shape(), first);
		await page.evaluate(() => window.sos.editor().undo());
		assert.deepEqual(await shape(), first);
	});
	await check('snap to tuplets already written', async () => {
		await page.evaluate(() => {
			const ed = window.sos.editor();
			ed.selectAll(); ed.deleteMeasures();
			while (ed.track.measures[0].events.length < 5) ed.letter('E');
			ed.selectAll(); ed.tuplet('5'); ed.goTo(0);
		});
		await settle();
		await record([0, 1, 2, 3, 4].map((i) => [i * 0.4 + 0.02, 0.38, 3, i, 70 + i * 5]), 120);
		const box = page.getByLabel('Snap to tuplets already written');
		await box.check();
		await settle();
		await button('Commit');
		assert.match((await shape())[0], /^5:4\[3\.0_1\/8 3\.1_1\/8 3\.2_1\/8 3\.3_1\/8 3\.4_1\/8\]/);
	});
	await check('23/16 grouped 8+8+7 on the Tab page fills its measure', async () => {
		await page.evaluate(() => { const ed = window.sos.editor(); ed.selectAll(); ed.deleteMeasures(); ed.meter('8+8+7/16'); ed.tempo(200); });
		await button('Tab');
		await record(Array.from({ length: 23 }, (_, i) => [i / 4, 0.22, (i % 6) + 1, i % 5, 60 + ((i * 7) % 40)]), 200);
		await button('Commit');
		const m = (await shape())[0].split(' ');
		assert.equal(m.length, 23);
		assert.ok(m.every((x) => x.endsWith('_1/16')), m.join(' '));
		const last = await page.evaluate(() => window.mustang.clicks.map((c) => c.f).slice(0, 12));
		assert.deepEqual(last, [1760, 880, 880, 880, 1320, 880, 880, 880, 1320, 880, 880, 880]);
	});
	await check('saving writes the takes next to the score', async () => {
		await button('Save');
		const names = await page.evaluate(() => Object.keys(window.saved));
		assert.ok(names.includes('score.xml'));
		assert.ok(names.includes('synth.json'), 'the song keeps its sound');
		assert.ok(names.includes('arrangement.xml'), 'the Record tab keeps its clips');
		// Three recordings, and the take each wrote to the score (for Re-render).
		assert.equal(names.filter((n) => /^\d{4}-.*\.xml$/.test(n)).length, 6, names.join());
	});
	await check('MIDI logger and calibration', async () => {
		await button('Settings');
		await button('Start logging');
		await page.evaluate(() => { window.mustang.now(1, 0); window.mustang.now(2, 5); });
		await settle();
		assert.match(await page.locator('.summary').innerText(), /4 messages/);
		await page.getByRole('button', { name: /Calibrate/ }).click();
		await page.evaluate(() => { for (let s = 1; s <= 6; s++) window.mustang.now(s, 1); });
		await settle();
		assert.deepEqual(await page.evaluate(() => [...window.sos.app.settings.mustangOpen]), [65, 60, 56, 51, 46, 41]);
	});
	assert.deepEqual(problems, []);
	console.log('ok   no console errors');
} finally {
	await browser.close();
}
