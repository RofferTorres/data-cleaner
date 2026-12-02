// Screenshots of the running app for the VT Studio portfolio and for og.png.
// Usage: node design/capture.cjs <out dir> [base url, default the preview server http://127.0.0.1:8767]
// Playwright comes from the It's 4 You e2e workspace.
// Writes, per language: bench-<lang>.png (1440 x 900, the sample CSV in the editor) and
// results-<lang>.png (1440 x 900, the sample file read, duplicates and median selected).
// app-en.png is bench-en.png at 2x, for og.html.
const fs = require('fs');
const path = require('path');
const { chromium } = require('/Volumes/SSD2T/Progetti Python/NerdsDoItBetterSaaS/e2e/node_modules/playwright');

const out = process.argv[2];
const base = (process.argv[3] || 'http://127.0.0.1:8767').replace(/\/$/, '');
const samples = { it: 'it/clienti.csv', en: 'en/customers.csv', es: 'es/clientes.csv' };

(async () => {
  const browser = await chromium.launch();
  for (const [lang, sample] of Object.entries(samples)) {
    const file = path.join(__dirname, 'samples', sample);
    for (const scale of lang === 'en' ? [1, 2] : [1]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.goto(base + '/' + (lang === 'en' ? '' : lang + '/'), { waitUntil: 'networkidle' });
      await page.fill('#paste', fs.readFileSync(file, 'utf8'));
      await page.mouse.move(5, 5);
      await page.waitForTimeout(300);
      if (scale === 2) {
        await page.screenshot({ path: `${out}/app-en.png` });
        await context.close();
        continue;
      }
      await page.screenshot({ path: `${out}/bench-${lang}.png` });
      await page.fill('#paste', '');
      await page.setInputFiles('#file', file);
      await page.waitForSelector('#settings:not([hidden])');
      await page.check('#dedupe');
      // amount column: fill the empty cells with the median
      const amount = (await page.$$('#columns tbody tr'))[3];
      await (await amount.$$('select'))[1].selectOption('median');
      await page.evaluate(() => window.scrollTo(0, document.querySelector('#settings').getBoundingClientRect().top + window.scrollY - 64));
      await page.mouse.move(5, 5);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/results-${lang}.png` });
      await context.close();
    }
  }
  await browser.close();
})();
