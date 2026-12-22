/**
 * Getting around the shelf: a case's label stays in view and opens the list of cases, and typing
 * anywhere finds a thing. Also the glide's landing: things stand on the stage's shelf line.
 * Runs against the built site: `npm run test:e2e` builds first.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, devices, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';

let server: PreviewServer, browser: Browser, base: string;

before(async () => {
  server = await preview({ logLevel: 'silent', preview: { port: 0, open: false } });
  base = server.resolvedUrls!.local[0].replace(/\/$/, '');
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise<void>((done) => server?.httpServer.close(() => done()));
});

async function shelf(path = '/', opts: BrowserContextOptions = { viewport: { width: 1280, height: 800 } }): Promise<Page> {
  const page = await (await browser.newContext(opts)).newPage();
  page.on('pageerror', (e) => assert.fail(`page error: ${e.message}`));
  await page.goto(base + path, { waitUntil: 'networkidle' });
  return page;
}

const things = (page: Page) => page.locator('a.thing-link').count();
const finderOpen = (page: Page) => page.locator('#finder').isVisible();
const detailOpen = (page: Page) => page.locator('#detail').isVisible();
const labelTop = (page: Page, id: string) => page.locator(`#${id} .case-label`).evaluate((n) => n.getBoundingClientRect().top);

test('a case’s label stays in view while its case goes by', async () => {
  const page = await shelf();
  await page.evaluate(() => scrollTo(0, 1600));
  await page.waitForTimeout(200);
  const top = await labelTop(page, 'case-home');
  assert.ok(top >= 0 && top < 60, `stuck at the top (${top})`);
  await page.close();
});

for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', devices['Pixel 7']]] as const) {
  test(`${name}: a label opens the cases, and one goes straight there`, async () => {
    const page = await shelf('/', opts);
    const label = page.locator('.case-open').first();
    await label.click();
    assert.equal(await label.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await page.locator('.finder-case').evaluateAll((l) => l.map((b) => b.firstChild!.textContent!.trim())), ['Office', 'Home', 'Music', 'Carry', 'Software']);
    assert.notEqual(await page.evaluate(() => document.activeElement?.className), 'finder-input', 'a phone’s keyboard stays down');
    await page.locator('.finder-case', { hasText: 'Carry' }).click();
    await page.waitForTimeout(1500);
    assert.equal(await finderOpen(page), false);
    const top = await labelTop(page, 'case-carry');
    assert.ok(top >= 0 && top < 60, `Carry is at the top (${top})`);
    assert.equal(await page.evaluate(() => document.activeElement?.closest('.case')?.id), 'case-carry');
    await page.close();
  });
}

test('typing anywhere finds a thing; Esc brings the shelf back to where it was', async () => {
  const page = await shelf();
  const all = await things(page);
  await page.evaluate(() => scrollTo(0, 1200));
  await page.waitForTimeout(150);
  await page.keyboard.type('nelson');
  assert.equal(await page.locator('.finder-input').inputValue(), 'nelson');
  assert.equal(await things(page), 1);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.keyboard.press('Escape');
  assert.equal(await finderOpen(page), false);
  assert.equal(await things(page), all);
  assert.equal(await page.evaluate(() => scrollY), 1200);
  await page.close();
});

test('Enter opens the first thing found, the arrows step among those found, and Esc closes only the view', async () => {
  const page = await shelf();
  await page.keyboard.type('peak');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  assert.equal(await page.locator('.bar-pos').textContent(), '1 of 3');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.bar-pos').textContent(), '2 of 3');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
  assert.equal(await detailOpen(page), false);
  assert.equal(await things(page), 3, 'what was found still stands');
  await page.keyboard.press('Escape');
  assert.ok((await things(page)) > 3);
  await page.close();
});

test('letters typed while a thing is open don’t start finding', async () => {
  const page = await shelf();
  await page.locator('a.thing-link').nth(1).click();
  await page.waitForTimeout(800);
  await page.keyboard.type('desk');
  assert.equal(await finderOpen(page), false);
  assert.equal(await detailOpen(page), true);
  await page.close();
});

test('clearing the line keeps it open for another try; nothing found says so', async () => {
  const page = await shelf();
  await page.evaluate(() => scrollTo(0, 1200));
  await page.waitForTimeout(150);
  await page.keyboard.type('zq');
  assert.equal(await things(page), 0);
  assert.match((await page.locator('#shelf').textContent())!, /Not on the shelf/);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  assert.equal(await finderOpen(page), true);
  assert.ok((await things(page)) > 50);
  await page.close();
});

test('up close, a thing’s foot is on the shelf line', async () => {
  for (const [path, opts] of [
    ['/t/apple-3facb22e', { viewport: { width: 1280, height: 800 } }], // wide
    ['/t/dwr-c60bfcc5', { viewport: { width: 1280, height: 800 } }], // tall, a lamp
    ['/t/raycast-3be38941', devices['Pixel 7']], // an icon
  ] as const) {
    const page = await shelf(path, opts);
    const gap = await page.evaluate(() => {
      const img = document.querySelector('.stage-pic img')!.getBoundingClientRect();
      const drop = parseFloat(getComputedStyle(document.querySelector('.stage-pic')!).getPropertyValue('--drop'));
      return Math.abs(img.bottom - drop * img.height - document.querySelector('.stage .lip')!.getBoundingClientRect().top);
    });
    assert.ok(gap < 1.5, `${path}: ${gap}px off the line`);
    await page.close();
  }
});
