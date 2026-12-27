import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function cardGesture(page: Page, points: Array<[number, number]>, mode: 'end' | 'cancel' | 'multi' = 'end') {
  await page.locator('.flashcard').evaluate((element, { points, mode }) => {
    const touch = ([clientX, clientY]: [number, number], identifier = 1) => ({ identifier, clientX, clientY, target: element });
    const fire = (type: string, active: ReturnType<typeof touch>[], changed: ReturnType<typeof touch>[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { touches: { value: active }, changedTouches: { value: changed } });
      element.dispatchEvent(event);
    };
    const first = touch(points[0]);
    fire('touchstart', [first], [first]);
    if (mode === 'multi') { const second = touch(points[0], 2); fire('touchstart', [first, second], [second]); }
    for (const point of points.slice(1)) { const moved = touch(point); fire('touchmove', [moved], [moved]); }
    fire(mode === 'cancel' ? 'touchcancel' : 'touchend', [], [touch(points.at(-1)!)]);
    // Exercise the compatibility click browsers can emit after touch input.
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  }, { points, mode });
}

const browserErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = []; browserErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(async ({ page }) => { expect(browserErrors.get(page)).toEqual([]); });

async function importVocabulary(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import vocabulary', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New deck name').fill('Everyday Japanese');
  await dialog.getByLabel('Or paste spreadsheet data').fill('Japanese\tEnglish\tRomaji\n統計\tStatistics\tToukei\n傾向\tTrend\tKeikou\n取り組む\tTo tackle\tTorikumu');
  await dialog.getByRole('button', { name: 'Preview vocabulary' }).click();
  await expect(dialog.getByText('3 valid cards', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status')).toHaveText('Imported 3 cards.');
}

test('deck lifecycle, spreadsheet editing, mapping, duplicate import, and persistence', async ({ page }) => {
  await importVocabulary(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('english row 1', { exact: true }).fill('Statistical data');
  await page.getByRole('heading', { name: 'Everyday Japanese' }).click();
  await expect(page.locator('.compact-head').getByRole('status')).toContainText('All changes saved');
  await page.getByLabel('english row 1', { exact: true }).fill('Temporary text');
  await page.getByLabel('english row 1', { exact: true }).fill('Statistical data');
  await expect(page.locator('.compact-head').getByRole('status')).toContainText('All changes saved');
  await page.reload();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('english row 1', { exact: true })).toHaveValue('Statistical data');
  // Browser ClipboardEvent carries a real DataTransfer for the spreadsheet paste path.
  await page.getByLabel('japanese row 3', { exact: true }).evaluate(el => {
    const data = new DataTransfer(); data.setData('text/plain', '新しい\tNew\tAtarashii\n長い文です。\tA long sentence, with punctuation.\t');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel('japanese row 4', { exact: true })).toHaveValue('長い文です。');
  await page.getByLabel('Move row 4 up', { exact: true }).click();
  await expect(page.getByLabel('japanese row 3', { exact: true })).toHaveValue('長い文です。');
  await page.getByRole('button', { name: 'Back to decks' }).click();
  await page.getByLabel('Options for Everyday Japanese').click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Everyday Japanese (copy)', exact: true })).toBeVisible();
  const copy = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Everyday Japanese (copy)', exact: true }) });
  await copy.getByLabel('Options for Everyday Japanese (copy)').click();
  await copy.getByRole('button', { name: 'Delete deck' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete deck' }).click();
  await expect(page.getByRole('heading', { name: 'Everyday Japanese (copy)', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Import vocabulary', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('1. Destination deck').selectOption({ label: 'Everyday Japanese' });
  await dialog.getByLabel('Or paste spreadsheet data').fill('English,Japanese,Romaji\nStatistical data,統計,Toukei\nStatistics,統計,Toukei');
  await dialog.getByRole('button', { name: 'Preview vocabulary' }).click();
  await dialog.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status')).toHaveText('Imported 1 cards.');
  await expect(page.getByText('5 cards', { exact: true })).toBeVisible();
});

test('file import with manual mapping, CSV export, rename, search, and bulk deletion', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import vocabulary', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New deck name').fill('File import');
  await dialog.getByLabel('2. Choose a CSV or TSV file').setInputFiles({ name: 'words.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFFNo,Meaning,Term,Reading\r\n1,"A trend, tendency",傾向,Keikou\r\n2,Statistics,統計,Toukei') });
  await dialog.getByLabel('First row contains column headers').check();
  await dialog.getByRole('combobox', { name: 'Japanese *', exact: true }).selectOption('2');
  await dialog.getByRole('combobox', { name: 'English *', exact: true }).selectOption('1');
  await dialog.getByRole('combobox', { name: 'Romaji', exact: true }).selectOption('3');
  await expect(dialog.getByText('2 valid cards', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm import' }).click();
  await page.getByLabel('Options for File import').click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const file = await downloading;
  const csv = await readFile((await file.path())!, 'utf8');
  expect(csv).toContain('\uFEFFJapanese,English,Romaji');
  expect(csv).toContain('傾向,"A trend, tendency",Keikou');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Deck name').fill('Renamed deck');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Renamed deck', exact: true })).toBeVisible();
  await page.getByLabel('Search decks').fill('no match');
  await expect(page.getByText('No decks match your search.')).toBeVisible();
  await page.getByLabel('Search decks').fill('Renamed');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Search vocabulary').fill('Statistics');
  await expect(page.getByLabel('japanese row 2', { exact: true })).toBeVisible();
  await expect(page.getByLabel('japanese row 1', { exact: true })).toHaveCount(0);
  await page.getByLabel('Search vocabulary').fill('');
  await page.getByLabel('Select visible rows').check();
  await page.getByRole('button', { name: 'Delete selected (2)' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete rows', exact: true }).click();
  await expect(page.getByText('Your deck is ready for its first words.')).toBeVisible();
});

test('study direction, Romaji, stable random sequence, shortcuts, completion, and restart', async ({ page }) => {
  await importVocabulary(page);
  await page.getByRole('button', { name: 'Study deck', exact: true }).click();
  const card = page.locator('.flashcard');
  await expect(card).toContainText('統計'); await expect(card).not.toContainText('Toukei');
  await page.getByRole('button', { name: 'Romaji OFF' }).click();
  await expect(card).toContainText('FRONT'); await expect(card).not.toContainText('Toukei');
  await card.click(); await expect(card).toContainText('Statistics'); await expect(card).toContainText('Toukei');
  await page.getByRole('button', { name: 'Romaji ON' }).click();
  await expect(card).toContainText('BACK'); await expect(card).toContainText('Statistics'); await expect(card).not.toContainText('Toukei');
  await page.getByRole('button', { name: 'Romaji OFF' }).click();
  await expect(card).toContainText('BACK'); await expect(card).toContainText('Statistics'); await expect(card).toContainText('Toukei');
  await page.getByRole('button', { name: 'Study direction: Japanese to English', exact: true }).click();
  await expect(card).toContainText('FRONT'); await expect(card).toContainText('Statistics');
  await expect(card).not.toContainText('Toukei');
  await card.click(); await expect(card).toContainText('Toukei');
  await page.getByRole('button', { name: 'Romaji ON' }).click();
  await expect(card).toContainText('BACK'); await expect(card).not.toContainText('Toukei');
  await page.getByRole('button', { name: 'Romaji OFF' }).click();
  await expect(card).toContainText('BACK'); await expect(card).toContainText('Toukei');
  await card.click(); await expect(card).toContainText('FRONT'); await expect(card).not.toContainText('Toukei');
  await page.getByRole('button', { name: 'Romaji ON' }).click();
  await page.getByRole('button', { name: 'Card order: Ordered', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Card order: Random', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await card.focus();
  const words: string[] = [];
  for (let i = 0; i < 3; i++) {
    await expect(page.locator('.study-heading > span')).toHaveText(`${i + 1} / 3`);
    await expect(card).toContainText('FRONT'); words.push(await page.locator('.card-word').innerText());
    if (i === 0) { await page.keyboard.press('Space'); await expect(card).toContainText('BACK'); await page.keyboard.press('Space'); }
    if (i < 2) await page.keyboard.press('ArrowRight');
  }
  expect(new Set(words).size).toBe(3);
  await page.keyboard.press('ArrowLeft'); await expect(page.locator('.study-heading > span')).toHaveText('2 / 3'); await expect(page.locator('.card-word')).toHaveText(words[1]);
  await page.keyboard.press('ArrowRight'); await expect(page.locator('.study-heading > span')).toHaveText('3 / 3'); await expect(page.locator('.card-word')).toHaveText(words[2]);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'You’ve reached the end.' })).toBeVisible();
  await page.getByRole('button', { name: 'Study again', exact: true }).click();
  await expect(page.locator('.card-word')).toHaveText(words[0]);
  await page.getByRole('button', { name: 'Card order: Random', exact: true }).click();
  await expect(card).toContainText('Statistics');
  await page.getByRole('button', { name: 'Study direction: English to Japanese', exact: true }).click();
  await expect(card).toContainText('統計');
});

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('right swipes advance and left swipes retrace ordered and random decks', async ({ page, context, browserName }) => {
    await importVocabulary(page);
    await page.getByRole('button', { name: 'Study deck', exact: true }).click();
    const card = page.locator('.flashcard');
    const counter = page.locator('.study-heading > span');
    const native = browserName === 'chromium' ? await context.newCDPSession(page) : null;
    const swipe = async (right: boolean) => {
      if (!native) { await cardGesture(page, right ? [[100, 200], [170, 200], [240, 200]] : [[240, 200], [170, 200], [100, 200]]); return; }
      const box = (await card.boundingBox())!;
      const x = box.x + box.width * (right ? 0.25 : 0.75); const y = box.y + box.height / 2;
      await native.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      for (let step = 1; step <= 3; step++) await native.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (right ? 1 : -1) * step * 40, y, id: 1 }] });
      await native.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await card.tap(); await expect(card).toContainText('BACK');
    await swipe(false); await expect(counter).toHaveText('1 / 3'); await expect(card).toContainText('BACK');
    await swipe(true); await expect(counter).toHaveText('2 / 3'); await expect(card).toContainText('傾向'); await expect(card).toContainText('FRONT');
    await swipe(false); await expect(counter).toHaveText('1 / 3'); await expect(card).toContainText('統計'); await expect(card).toContainText('FRONT');
    await page.getByRole('button', { name: 'Card order: Ordered', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Card order: Random', exact: true })).toBeVisible();
    const words: string[] = [];
    for (let i = 0; i < 3; i++) {
      await expect(counter).toHaveText(`${i + 1} / 3`); await expect(card).toContainText('FRONT');
      words.push(await page.locator('.card-word').innerText());
      if (i < 2) await swipe(true);
    }
    expect(new Set(words).size).toBe(3);
    await swipe(false); await expect(counter).toHaveText('2 / 3'); await expect(page.locator('.card-word')).toHaveText(words[1]);
    await swipe(true); await expect(counter).toHaveText('3 / 3'); await expect(page.locator('.card-word')).toHaveText(words[2]);
    await swipe(true); await expect(page.getByRole('heading', { name: 'You’ve reached the end.' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous card' }).click();
    await expect(card).toContainText('FRONT'); await expect(page.locator('.card-word')).toHaveText(words[2]);
    if (native) await native.detach();
  });

  test('taps flip while short, vertical, diagonal, cancelled and multitouch gestures do not navigate', async ({ page }) => {
    await importVocabulary(page);
    await page.getByRole('button', { name: 'Study deck', exact: true }).click();
    const card = page.locator('.flashcard');
    await expect(card).toHaveCSS('touch-action', 'pan-y pinch-zoom');
    for (const points of [
      [[100, 200], [125, 200]],
      [[100, 200], [104, 260]],
      [[100, 200], [180, 275]],
      [[100, 200], [104, 240], [240, 250]],
    ] as Array<Array<[number, number]>>) {
      await cardGesture(page, points);
      await expect(page.locator('.study-heading > span')).toHaveText('1 / 3'); await expect(card).toContainText('FRONT');
    }
    for (const mode of ['cancel', 'multi'] as const) {
      await cardGesture(page, [[100, 200], [240, 200]], mode);
      await expect(page.locator('.study-heading > span')).toHaveText('1 / 3'); await expect(card).toContainText('FRONT');
    }
    await card.tap(); await expect(card).toContainText('BACK');
    await card.tap(); await expect(card).toContainText('FRONT');
    await cardGesture(page, [[100, 200], [240, 200]]);
    await expect(page.locator('.study-heading > span')).toHaveText('2 / 3'); await expect(card).toContainText('FRONT');
    await card.tap(); await expect(card).toContainText('BACK');
  });
});

test('backup download, validation and confirmed restore', async ({ page }) => {
  await importVocabulary(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const saved = await download;
  const path = await saved.path();
  expect(path).toBeTruthy();
  await page.getByLabel('Restore JSON backup').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":1}') });
  await expect(page.getByRole('alert')).toContainText('Invalid backup');
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.getByLabel('Restore JSON backup').setInputFiles(path!);
  await expect(page.getByRole('dialog')).toContainText('1 decks and 3 cards');
  await page.getByRole('button', { name: 'Replace and restore' }).click();
  await expect(page.getByRole('status')).toHaveText('Backup restored.');
  await page.getByRole('button', { name: 'Decks', exact: true }).click();
  await expect(page.getByText('3 cards', { exact: true })).toBeVisible();
});

test('mobile layouts and offline cached app survive reload and editing', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Everyday Japanese', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Study deck', exact: true }).click();
  await expect(page.locator('.flashcard')).toContainText('統計');
  const controls = page.getByRole('group', { name: 'Study preferences' });
  await expect(controls.getByRole('button')).toHaveCount(3);
  const checkCompactControls = async () => {
    const sizes = await controls.getByRole('button').evaluateAll(buttons => buttons.map(button => {
      const box = button.getBoundingClientRect(); return { width: box.width, height: box.height, top: box.top };
    }));
    for (const size of sizes) { expect(size.width).toBe(44); expect(size.height).toBe(44); expect(size.top).toBe(sizes[0].top); }
    expect((await controls.boundingBox())!.height).toBe(44);
  };
  await checkCompactControls();
  await page.setViewportSize({ width: 320, height: 844 });
  await checkCompactControls();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  const bounds = await page.locator('.study-navigation').boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThan(844 - 66);
  await page.screenshot({ path: 'test-results/mobile-study.png', fullPage: true });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('.flashcard')).toBeVisible();
  await checkCompactControls();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Back to decks' }).click();
  await page.getByRole('button', { name: 'New deck', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Deck name').fill('Offline deck');
  await page.getByRole('dialog').getByRole('button', { name: 'Create deck' }).click();
  await expect(page.getByRole('heading', { name: 'Offline deck', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/mobile-decks.png', fullPage: true });
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Everyday Japanese', exact: true }) }).getByRole('button', { name: 'Edit', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.getByLabel('english row 1', { exact: true }).fill('Offline edit');
  await page.getByRole('heading', { name: 'Everyday Japanese', exact: true }).click();
  await expect(page.locator('.compact-head').getByRole('status')).toHaveText('All changes saved');
  await page.screenshot({ path: 'test-results/mobile-editor.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Back to decks' }).click();
  await page.screenshot({ path: 'test-results/desktop-decks.png', fullPage: true });
  await context.setOffline(false);
});
