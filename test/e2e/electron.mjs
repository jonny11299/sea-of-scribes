/** Boots the built desktop app (npm run build first) and checks what differs from the browser: file:// assets, menus, disk. */
import { _electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sos-e2e-'));
const el = await _electron.launch({ args: ['.', `--user-data-dir=${tmp}/profile`] });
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
	await menu('Paste');
	assert.equal(await count(), 10);
	console.log('ok   menus edit the score and save to disk');
	await menu('Export');
	await page.waitForTimeout(500);
	assert.equal((await fs.readFile(path.join(project, 'out.gp'))).subarray(0, 2).toString(), 'PK');
	console.log('ok   exports .gp');
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/electron.png` });
	assert.deepEqual(problems, []);
	console.log('ok   no console errors');
} finally {
	await el.evaluate(({ app }) => app.exit(0)).catch(() => {});
	await fs.rm(tmp, { recursive: true, force: true });
}
