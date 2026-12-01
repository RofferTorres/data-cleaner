// Screenshots of the running app for the VT Studio portfolio peek and for og.png.
// Needs the preview server (make serve) and Playwright, taken from the It's 4 You e2e workspace.
// Usage: node design/capture.cjs <out dir>
// Writes peek-<lang>.png (1440 x 900, sample file loaded, duplicates and median selected) and app-en.png for og.html.
const path = require('path');
const { chromium } = require('/Volumes/SSD2T/Progetti Python/NerdsDoItBetterSaaS/e2e/node_modules/playwright');

const out = process.argv[2];
const samples = { it: 'it/clienti.csv', en: 'en/customers.csv', es: 'es/clientes.csv' };

(async () => {
  const browser = await chromium.launch();
  for (const [lang, sample] of Object.entries(samples)) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:8767/' + (lang === 'en' ? '' : lang + '/'), { waitUntil: 'networkidle' });
    await page.setInputFiles('#file', path.join(__dirname, 'samples', sample));
    await page.waitForSelector('#settings:not([hidden])');
    await page.check('#dedupe');
    // amount column: fill the empty cells with the median
    const amount = (await page.$$('#columns tbody tr'))[3];
    await (await amount.$$('select'))[1].selectOption('median');
    await page.evaluate(() => window.scrollTo(0, document.querySelector('#settings').getBoundingClientRect().top + window.scrollY - 32));
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/peek-${lang}.png` });
    if (lang === 'en') await page.screenshot({ path: `${out}/app-en.png` });
    await context.close();
  }
  await browser.close();
})();
