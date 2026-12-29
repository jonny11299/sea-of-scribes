// Screenshots of the whole Synth Engine page (scrolled in steps), with and without the prototype stylesheet.
// Usage: node design/prototype/shoot-synth.mjs <out dir> [theme]   (web build on port 5391)
import { chromium } from '../../node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('./ornament.css', import.meta.url), 'utf8');
const out = process.argv[2];
const themes = process.argv[3] ? [process.argv[3]] : ['light', 'papyrus', 'dark'];
const browser = await chromium.launch();
for (const theme of themes) {
	for (const styled of [true, false]) {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await page.goto('http://localhost:5391');
		await page.waitForTimeout(3500);
		await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
		if (styled) await page.addStyleTag({ content: css });
		await page.getByRole('button', { name: 'Synth Engine', exact: true }).first().click();
		await page.waitForTimeout(1200);
		for (let i = 0; i < 4; i++) {
			const done = await page.evaluate((i) => {
				const el = [...document.querySelectorAll('.synth, .synth *')].find((e) => e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== 'hidden');
				if (!el) return true;
				const y = i * (el.clientHeight - 120);
				el.scrollTop = y;
				return i > 0 && el.scrollTop < y - 5;
			}, i);
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${out}/${styled ? '' : 'before--'}${theme}-synth-${i + 1}.png` });
			if (done) break;
		}
		await page.close();
	}
}
await browser.close();
