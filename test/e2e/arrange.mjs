/**
 * The Record tab (IDEAS 6, the arrangement view): MIDI files dropped on lanes with the tempo question, clips moved,
 * cut, duplicated, trimmed and stretched, its own undo, playback through the instruments, the audio lane, recording
 * from a MIDI keyboard, a clip written into the score, and saving (arrangement.xml beside score.xml).
 * Start the app first (npm run web), then npm run test:e2e.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { wav } from './wav.mjs';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-audio-output'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
// A MIDI keyboard (one channel).
await page.addInitScript(() => {
	const input = { id: 'kbd', name: 'Keys', state: 'connected', onmidimessage: null };
	const access = { inputs: new Map([[input.id, input]]), onstatechange: null };
	navigator.requestMIDIAccess = async () => access;
	window.keys = (on, note, vel = 90) =>
		input.onmidimessage?.({
			data: new Uint8Array([on ? 0x90 : 0x80, note, on ? vel : 0]),
			timeStamp: performance.now()
		});
});
await page.addInitScript(() => {
	const dir = (name) => {
		const files = {};
		const dirs = {};
		return {
			name,
			kind: 'directory',
			files,
			dirs,
			dirs,
			async getFileHandle(n, o) {
				if (!(n in files) && !o?.create) throw new Error(`no ${n}`);
				files[n] ??= '';
				const f = () => files[n];
				return {
					kind: 'file',
					getFile: async () => ({
						text: async () => (typeof f() === 'string' ? f() : new TextDecoder().decode(f())),
						arrayBuffer: async () =>
							typeof f() === 'string' ? new TextEncoder().encode(f()).buffer : f().buffer
					}),
					createWritable: async () => ({
						write: async (t) => (files[n] = t),
						close: async () => {}
					})
				};
			},
			async getDirectoryHandle(n, o) {
				if (!(n in dirs) && !o?.create) throw new Error(`no ${n}`);
				return (dirs[n] ??= dir(n));
			},
			async *keys() {
				yield* Object.keys(files);
				yield* Object.keys(dirs);
			},
			async *[Symbol.asyncIterator]() {
				for (const n of Object.keys(files)) yield [n, await this.getFileHandle(n)];
			}
		};
	};
	window.folder = dir('band');
	// Save picks where the project folder goes; Open picks the project folder (window.pick, once saved).
	window.showDirectoryPicker = async () => window.pick ?? window.folder;
});

await page.goto(process.env.URL ?? 'http://localhost:5287');
await page.waitForSelector('.cursor', { timeout: 20000 });
const ok = (what) => console.log(`ok   ${what}`);
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const settle = () => page.waitForTimeout(150);

/** A type-1 MIDI file: 12 quarter notes at `bpm` in `num`/4, with a name. */
function midi(bpm, num) {
	const vlq = (n) => {
		const o = [n & 127];
		while ((n >>= 7)) o.unshift((n & 127) | 128);
		return o;
	};
	const trk = (ev) => {
		const body = [];
		let at = 0;
		for (const [t, by] of ev) {
			body.push(...vlq(t - at), ...by);
			at = t;
		}
		body.push(0, 255, 47, 0);
		return [77, 84, 114, 107, 0, 0, (body.length >> 8) & 255, body.length & 255, ...body];
	};
	const ev = [];
	for (let i = 0; i < 12; i++)
		ev.push([i * 96, [144, 60 + (i % 5), 100]], [i * 96 + 80, [128, 60 + (i % 5), 0]]);
	ev.sort((a, b) => a[0] - b[0]);
	const us = Math.round(60e6 / bpm);
	return [
		77,
		84,
		104,
		100,
		0,
		0,
		0,
		6,
		0,
		1,
		0,
		2,
		0,
		96,
		...trk([
			[0, [255, 81, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]],
			[0, [255, 88, 4, num, 2, 24, 8]]
		]),
		...trk(ev)
	];
}
const drop = async (target, files, xOffset = 120) => {
	const box = await target.boundingBox();
	const dt = await page.evaluateHandle((files) => {
		const d = new DataTransfer();
		for (const f of files) d.items.add(new File([new Uint8Array(f.bytes)], f.name));
		return d;
	}, files);
	await target.dispatchEvent('drop', {
		dataTransfer: dt,
		clientX: box.x + xOffset,
		clientY: box.y + 20
	});
	await settle();
};
const rec = () =>
	page.evaluate(async () => {
		const { rec } = window.sos.record;
		return JSON.parse(
			JSON.stringify({
				clips: rec.arrangement.clips,
				audio: rec.arrangement.audio,
				lanes: rec.arrangement.lanes,
				playhead: rec.playhead,
				selected: rec.selected
			})
		);
	});
const notesOfClip = (i = 0) =>
	page.evaluate(async (i) => {
		const m = window.sos.record;
		return m
			.notesOf(m.rec.arrangement.clips[i])
			.map((n) => [Math.round(n.q * 1000) / 1000, n.pitch]);
	}, i);

// ---- the tab ----
await page.getByRole('button', { name: '+ Instrument' }).first().click();
await page.getByRole('button', { name: 'Record', exact: true }).first().click();
const lanes = page.locator('.lanes .lane');
assert.equal(await lanes.count(), 2, 'a lane per instrument');
assert.ok(await page.getByRole('combobox', { name: 'Grid' }).isVisible());
ok('the Record tab: a lane per instrument, the grid');

// ---- MIDI files and the tempo question ----
await drop(lanes.first(), [{ name: 'riff.mid', bytes: midi(90, 3) }]);
const dialog = page.getByRole('dialog', { name: 'MIDI file tempo' });
assert.match(await dialog.textContent(), /90 BPM in 3\/4; the song is at 120 BPM/);
await dialog.getByRole('button', { name: /^No\b/ }).click();
let a = await rec();
assert.equal(a.clips.length, 1);
assert.equal(a.clips[0].at, 4, 'dropped on bar 2, on the grid');
assert.deepEqual(
	(await notesOfClip()).slice(0, 3),
	[
		[4, 60],
		[5, 61],
		[6, 62]
	],
	"fit: its beats at the song's tempo"
);
await page.keyboard.press(`${mod}+z`);
assert.equal((await rec()).clips.length, 0, 'undo on the Record tab');
await page.keyboard.press(`${mod}+Shift+z`);
assert.equal((await rec()).clips.length, 1, 'and redo');
// Native BPM: the file says 90; played really at 120, each of its beats is 120/90 of the song's.
const native = page.getByRole('spinbutton', { name: 'Native BPM' });
assert.equal(await native.getAttribute('placeholder'), '90', "the take's own tempo, the file's");
await native.fill('120');
await native.press('Enter');
assert.ok(Math.abs((await rec()).clips[0].stretch - 4 / 3) < 1e-9, 'stretched by 120 / 90');
assert.ok(Math.abs((await notesOfClip())[1][0] - (4 + 4 / 3)) < 1e-2, 'its beats 4/3 of a quarter apart');
await native.fill('');
await native.press('Enter');
assert.equal((await rec()).clips[0].stretch, 1, 'cleared: its own beats again');
await page.keyboard.press(`${mod}+z`);
await page.keyboard.press(`${mod}+z`);
await page.keyboard.press(`${mod}+z`);
assert.equal((await rec()).clips.length, 0);
// Yes, everywhere: the whole song takes the file's tempo, and its meter from bar 2.
await drop(lanes.first(), [{ name: 'riff.mid', bytes: midi(90, 3) }]);
await dialog.getByRole('button', { name: /Yes, everywhere/ }).click();
assert.deepEqual(
	await page.evaluate(() =>
		window.sos
			.editor()
			.resolved()
			.slice(0, 3)
			.map((m) => [m.bpm, `${m.time.num}/${m.time.den}`])
	),
	[
		[90, '4/4'],
		[90, '3/4'],
		[90, '3/4']
	],
	'everywhere: the tempo before bar 2 too'
);
await page.keyboard.press(`${mod}+z`); // the clip
await page.getByRole('button', { name: 'Notate', exact: true }).click();
await page.keyboard.press(`${mod}+z`); // the song's timing
await page.getByRole('button', { name: 'Record', exact: true }).first().click();
// Yes, from bar 2 on.
await drop(lanes.first(), [{ name: 'riff.mid', bytes: midi(90, 3) }]);
await dialog.getByRole('button', { name: /Yes, from bar 2 on/ }).click();
const timing = await page.evaluate(() =>
	window.sos
		.editor()
		.resolved()
		.slice(0, 3)
		.map((m) => [m.bpm, `${m.time.num}/${m.time.den}`])
);
assert.deepEqual(
	timing,
	[
		[120, '4/4'],
		[90, '3/4'],
		[90, '3/4']
	],
	'file: the song takes its tempo and meter from bar 2'
);
assert.deepEqual((await notesOfClip()).slice(0, 2), [
	[4, 60],
	[5, 61]
]);
await page.keyboard.press(`${mod}+z`); // the clip
await page.getByRole('button', { name: 'Notate', exact: true }).click();
await page.keyboard.press(`${mod}+z`); // the song's timing (the score's own undo)
await page.getByRole('button', { name: 'Record', exact: true }).first().click();
assert.deepEqual(
	await page.evaluate(() =>
		window.sos
			.editor()
			.resolved()
			.map((m) => m.bpm)
	),
	[120],
	'undo in the score takes the timing back'
);
ok("a MIDI file with its own tempo: use it everywhere, from where it's dropped, or not (with a Native BPM)");

// ---- clips: split, duplicate, delete, drag, trim, stretch ----
await drop(lanes.first(), [{ name: 'riff.mid', bytes: midi(120, 4) }]); // no question: same tempo and meter
assert.equal(await dialog.count(), 0);
a = await rec();
assert.equal(a.clips.length, 1);
const ruler = page.locator('.ruler');
const px = await page.evaluate(async () => window.sos.record.rec.pxPerQ);
const rb = await ruler.boundingBox();
const scrollX = await page.locator('.record-page .scroll').evaluate((e) => e.scrollLeft);
await page.mouse.click(rb.x + 8 * px - scrollX + 1, rb.y + 5);
assert.equal((await rec()).playhead, 8, 'a click on the ruler puts the playhead there');
await page
	.locator('.clip')
	.first()
	.click({ position: { x: 30, y: 30 } });
await page.keyboard.press('s');
a = await rec();
assert.deepEqual(
	a.clips.map((c) => [c.at, Math.round((c.at + (c.to - c.from) * c.stretch) * 100) / 100]),
	[
		[4, 8],
		[8, 15.83]
	],
	'S cuts at the playhead'
);
await page.keyboard.press(`${mod}+d`);
assert.equal((await rec()).clips.length, 3, `${mod}+D duplicates`);
await page.keyboard.press('Delete');
assert.equal((await rec()).clips.length, 2, 'Delete removes');
// Drag the first clip a bar later and onto the second lane.
const c0 = page.locator('.clip').first();
let cb = await c0.boundingBox();
const lane2 = await lanes.nth(1).boundingBox();
await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
await page.mouse.down();
await page.mouse.move(cb.x + cb.width / 2 + 4 * px, lane2.y + lane2.height / 2, { steps: 6 });
await page.mouse.up();
a = await rec();
const ids = await page.evaluate(() => window.sos.editor().score.tracks.map((t) => t.id));
const moved = a.clips.find((c) => c.lane === ids[1]);
assert.ok(moved, 'dragged onto the other lane');
assert.equal(moved.at, 8, 'a bar later, on the grid');
// Trim its end in by a bar, then stretch it from its end handle to twice as long.
const clip2 = page.locator('.lanes .lane').nth(1).locator('.clip');
cb = await clip2.boundingBox();
await page.mouse.move(cb.x + cb.width - 3, cb.y + cb.height / 2);
await page.mouse.down();
await page.mouse.move(cb.x + cb.width - 3 - 2 * px, cb.y + cb.height / 2, { steps: 4 });
await page.mouse.up();
let m2 = (await rec()).clips.find((c) => c.lane === ids[1]);
assert.equal(m2.to - m2.from, 2, 'trimmed to two quarters');
await clip2.click({ position: { x: 20, y: 40 } });
cb = await clip2.boundingBox();
const handle = clip2.locator('.handle.end');
const hb = await handle.boundingBox();
await page.mouse.move(hb.x + 4, hb.y + 4);
await page.mouse.down();
await page.mouse.move(hb.x + 4 + 2 * px, hb.y + 4, { steps: 4 });
await page.mouse.up();
m2 = (await rec()).clips.find((c) => c.lane === ids[1]);
assert.equal(m2.stretch, 2, 'stretched to twice as long');
assert.deepEqual(
	await page.evaluate(async () => {
		const m = window.sos.record;
		const c = m.rec.arrangement.clips.find((x) => x.stretch === 2);
		return m.notesOf(c).map((n) => n.q);
	}),
	[8, 10],
	'its notes twice as far apart'
);
// Alt-drag copies: the clip stays, its copy goes where it is dropped (one undo step).
cb = await clip2.boundingBox();
await page.keyboard.down('Alt');
await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
await page.mouse.down();
await page.mouse.move(cb.x + cb.width / 2 + 8 * px, cb.y + cb.height / 2, { steps: 6 });
await page.mouse.up();
await page.keyboard.up('Alt');
assert.deepEqual(
	(await rec()).clips.filter((c) => c.lane === ids[1]).map((c) => c.at),
	[8, 16],
	'Alt-drag leaves the clip and drops a copy two bars on'
);
await page.keyboard.press(`${mod}+z`);
assert.equal((await rec()).clips.filter((c) => c.lane === ids[1]).length, 1, 'one undo takes the copy back');
// Copy, then paste at the playhead in the lane last clicked; the playhead moves to the copy's end.
await clip2.click({ position: { x: 20, y: 40 } });
await page.keyboard.press(`${mod}+c`);
await page.mouse.click(rb.x + 24 * px - scrollX + 1, rb.y + 5);
await page.keyboard.press(`${mod}+v`);
a = await rec();
assert.deepEqual(
	a.clips.filter((c) => c.lane === ids[1]).map((c) => c.at),
	[8, 24],
	'pasted at the playhead'
);
assert.equal(a.playhead, 28, 'the playhead at its end');
// The right-click menu: Split here cuts where it was clicked.
const pasted = page.locator('.lanes .lane').nth(1).locator('.clip').nth(1);
const pb = await pasted.boundingBox();
await page.mouse.click(pb.x + 2 * px, pb.y + pb.height / 2, { button: 'right' });
await page.getByRole('menuitem', { name: /Split here/ }).click();
assert.deepEqual(
	(await rec()).clips.filter((c) => c.lane === ids[1]).map((c) => c.at),
	[8, 24, 26],
	'split where it was right-clicked'
);
await page.keyboard.press(`${mod}+z`);
await page.keyboard.press(`${mod}+z`);
// Dragging the ruler down zooms in around the pointer; a click without a drag only moves the playhead.
const z0 = await page.evaluate(() => window.sos.record.rec.pxPerQ);
await page.mouse.move(rb.x + 200, rb.y + 8);
await page.mouse.down();
await page.mouse.move(rb.x + 200, rb.y + 80, { steps: 6 });
await page.mouse.up();
const z1 = await page.evaluate(() => window.sos.record.rec.pxPerQ);
assert.ok(z1 > z0 * 1.5, `dragging the ruler down zooms in (${z0} → ${z1})`);
await page.evaluate((z) => (window.sos.record.rec.pxPerQ = z), z0);
await page.locator('.record-page .scroll').evaluate((e) => (e.scrollLeft = 0));
ok('clips: split, duplicate, delete, move across lanes, trim and stretch, on the grid; copy, paste, Alt-drag, the menu; zoom by the ruler');

// ---- playback ----
await page.mouse.click(rb.x + 4 * px - scrollX + 1, rb.y + 5);
await page.getByRole('button', { name: '▶ Play' }).click(); // the top bar's transport plays the arrangement here
await page.waitForFunction(() => window.sos.engine.views().length > 0, null, { timeout: 5000 });
const pos = await page.evaluate(async () => {
	await new Promise((r) => setTimeout(r, 400));
	return window.sos.record.rec.position;
});
assert.ok(pos > 4.3, 'the position moves');
assert.notEqual(
	await page.locator('.record-page .position').evaluate((e) => getComputedStyle(e).borderLeftColor),
	await page.evaluate(() => getComputedStyle(document.querySelector('.rec')).color),
	'not red: only recording is red'
);
// One transport: on Notate the arrangement keeps playing, Play shows it, and Space stops it.
await page.getByRole('button', { name: 'Notate', exact: true }).click();
assert.equal(await page.evaluate(() => window.sos.record.rec.playing), true, 'still playing on Notate');
assert.equal(await page.getByRole('button', { name: '▶ Play' }).getAttribute('aria-pressed'), 'true');
await page.keyboard.press('Space');
assert.equal(await page.evaluate(() => window.sos.record.rec.playing || window.sos.app.playing), false, 'Space on Notate stops it');
await page.getByRole('button', { name: 'Record', exact: true }).first().click();
// Following: once the line is 40% across, it stays there and the bars move under it.
await page.evaluate(() => {
	const r = window.sos.record.rec;
	r.pxPerQ = 120;
	r.follow = true;
	r.playhead = 0;
});
await page.keyboard.press('Space');
const line = async () =>
	page.evaluate(() => {
		const s = document.querySelector('.record-page .scroll');
		return { x: document.querySelector('.record-page .position').getBoundingClientRect().x - s.getBoundingClientRect().x, w: s.clientWidth, scroll: s.scrollLeft };
	});
await page.waitForFunction(() => document.querySelector('.record-page .scroll').scrollLeft > 0, null, { timeout: 10000 });
const f1 = await line();
await page.waitForTimeout(500);
const f2 = await line();
assert.ok(f2.scroll > f1.scroll, 'the bars move');
assert.ok(Math.abs(f1.x - f1.w * 0.4) < 3 && Math.abs(f2.x - f2.w * 0.4) < 3, `the line stays put (${f1.x}, ${f2.x} of ${f1.w})`);
await page.keyboard.press('Space');
await page.evaluate(() => (window.sos.record.rec.pxPerQ = 28));
await page.locator('.record-page .scroll').evaluate((e) => (e.scrollLeft = 0));
await page.waitForTimeout(100);
ok('plays the clips through their instruments from the playhead; one transport across tabs; following glides');

// ---- the audio lane ----
await drop(page.locator('.audio-lane'), [{ name: 'backing.wav', bytes: [...wav(20, 2)] }]);
await page.waitForSelector('.clip.audio');
a = await rec();
assert.equal(a.audio.name, 'backing');
const ab = await page.locator('.clip.audio').boundingBox();
await page.mouse.move(ab.x + 30, ab.y + 30);
await page.mouse.down();
await page.mouse.move(ab.x + 30 + 4 * px, ab.y + 30, { steps: 4 });
await page.mouse.up();
assert.equal((await rec()).audio.offset, 2, 'dragged a bar later: 2 s at 120');
ok('an audio file on the audio lane, moved in time');

// ---- recording from a MIDI keyboard ----
await page
	.getByRole('button', {
		name: `Arm ${await page.evaluate(() => window.sos.editor().score.tracks[1].name)}`
	})
	.click();
await page.evaluate(() => (window.sos.app.settings.countIn = 0));
await page.mouse.click(rb.x + 16 * px - scrollX + 1, rb.y + 5);
await page
	.locator('.transport')
	.getByRole('button', { name: /Record/ })
	.click();
await page.waitForTimeout(200);
await page.evaluate(async () => {
	const wait = (ms) => new Promise((r) => setTimeout(r, ms));
	for (const n of [48, 52, 55]) {
		window.keys(true, n);
		await wait(120);
		window.keys(false, n);
		await wait(60);
	}
});
await page.getByRole('button', { name: '■ Stop' }).click();
a = await rec();
const taken = a.clips.find((c) => c.at === 16);
assert.ok(taken && taken.lane === ids[1], 'a clip in the armed lane at the playhead');
const pitches = await page.evaluate(async (id) => {
	const m = window.sos.record;
	return m.notesOf(m.rec.arrangement.clips.find((c) => c.id === id)).map((n) => n.pitch);
}, taken.id);
assert.deepEqual(pitches, [48, 52, 55], "a keyboard's notes keep their pitch");
ok('records a MIDI keyboard into the armed lane');

// ---- into the score ----
const first = a.clips.find((c) => c.lane === ids[0]);
await page
	.locator('.lanes .lane')
	.first()
	.locator('.clip')
	.click({ position: { x: 20, y: 40 } });
await page.getByRole('button', { name: 'Write to score…' }).click();
await page.waitForSelector('text=Render take');
assert.equal(await page.evaluate(() => window.sos.app.tab), 'notate');
await page.getByRole('button', { name: /Commit/ }).click();
await settle();
const written = await page.evaluate(
	() =>
		window.sos
			.editor()
			.score.tracks[0].measures.slice(1, 3)
			.flatMap((m) => m.events)
			.filter((e) => e.kind === 'note').length
);
assert.ok(written >= 4, `the clip's notes are in the score from bar 2 (${written})`);
ok('a clip written into the score through the Render panel');

// ---- saving and opening ----
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.waitForFunction(() => window.folder.dirs.Untitled?.files['arrangement.xml']);
const saved = await page.evaluate(() => {
	const d = window.folder.dirs.Untitled;
	return {
		xml: d.files['arrangement.xml'],
		takes: Object.keys(d.dirs.takes?.files ?? {}),
		sounds: Object.keys(d.dirs.sounds?.files ?? {})
	};
});
assert.match(saved.xml, /<clip [^>]*lane="1"[^>]*stretch="2"/);
assert.match(saved.xml, /<audio src="audio-backing.wav"/);
assert.ok(saved.sounds.includes('audio-backing.wav'));
assert.ok(saved.takes.length >= 3, 'every take is saved');
const before = await rec();
await page.evaluate(() => (window.pick = window.folder.dirs.Untitled));
await page.keyboard.press(`${mod}+n`);
await settle();
assert.equal((await rec()).clips.length, 0, 'a new song starts empty');
await page.getByRole('button', { name: 'Open', exact: true }).click();
await page.waitForFunction(async () => window.sos.record.rec.arrangement.clips.length > 0, null, {
	timeout: 10000
});
const after = await rec();
assert.deepEqual(
	after.clips.map((c) => [c.at, c.stretch]),
	before.clips.map((c) => [c.at, c.stretch])
);
assert.equal(after.audio.offset, 2);
await page.getByRole('button', { name: 'Record', exact: true }).first().click();
await page.waitForSelector('.clip.audio');
ok('saved as arrangement.xml with its takes and audio, and opened again');

assert.deepEqual(problems, []);
await browser.close();
console.log('arrange: ok');
