import { chromium } from '/Users/jonny/Desktop/claude code/SeaOfScribes/sea-of-scribes/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const css = readFileSync('/Users/jonny/Desktop/claude code/SeaOfScribes/sea-of-scribes/design/prototype/ornament.css', 'utf8');
const out = process.argv[2];
const only = process.argv[3];
const browser = await chromium.launch();
for (const theme of only ? [only] : ['papyrus', 'light', 'dark']) {
  for (const width of (process.argv[4] ? [Number(process.argv[4])] : [1440])) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await page.goto('http://localhost:5391');
    await page.waitForTimeout(3500);
    const setTheme = () => page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await setTheme();
    await page.addStyleTag({ content: css });
    for (const k of 'cdefgabcbagfedcdefgabagfedc') await page.keyboard.press(k);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${theme}${width === 1440 ? "" : "-" + width}-notate.png` });
    const tab = (n) => page.getByRole('button', { name: n, exact: true }).first().click();
    await tab('Mixer'); await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${theme}${width === 1440 ? "" : "-" + width}-mixer.png` });
    await tab('Mixer');
    await tab('Settings'); await page.waitForTimeout(700);
    await page.evaluate((t) => {
      for (const b of document.querySelectorAll('section button')) {
        const l = b.textContent.trim();
        if (['Light', 'Dark (night)', 'Papyrus'].includes(l)) {
          b.classList.add('theme-card');
          const id = l === 'Dark (night)' ? 'dark' : l.toLowerCase();
          b.setAttribute('data-theme', id);
          b.setAttribute('aria-pressed', String(id === t));
        }
      }
    }, theme);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${theme}${width === 1440 ? "" : "-" + width}-settings.png` });
    await tab('Synth Engine'); await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/${theme}${width === 1440 ? "" : "-" + width}-synth.png` });
    await page.close();
  }
}
await browser.close();
