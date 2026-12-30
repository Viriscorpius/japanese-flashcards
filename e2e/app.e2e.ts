import { expect, test, type Page, type Locator, type CDPSession } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function deckAction(page: Page, name: string) {
  const trigger = page.getByRole('button', { name: 'Deck actions', exact: true });
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await page.getByRole('group', { name: 'Deck actions' }).getByRole('button', { name, exact: true }).click();
}

async function editDeck(page: Page, name?: string) {
  const deck = name ? page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) }) : page.locator('.deck').first();
  const menu = deck.locator('details');
  if (await menu.getAttribute('open') === null) await menu.locator('summary').click();
  await menu.getByRole('button', { name: 'Edit', exact: true }).click();
}

async function toggleStudyOption(page: Page, name: string) {
  const trigger = page.getByRole('button', { name: 'Study options', exact: true });
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const panel = page.getByRole('group', { name: 'Study preferences' });
  const row = panel.getByRole('button').nth(name.startsWith('Study direction:') ? 0 : name.startsWith('Card order:') ? 1 : 2);
  await expect(row).toHaveAccessibleName(name);
  const pressed = await row.getAttribute('aria-pressed');
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', pressed === 'true' ? 'false' : 'true');
  await trigger.click();
  await expect(panel).toHaveCount(0);
}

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
  await waitForCardSettlement(page);
}

async function waitForCardSettlement(page: Page) {
  await expect.poll(async () => {
    const track = page.locator('.card-track');
    return await track.count() === 0 || await track.getAttribute('data-swipe-phase') === 'idle';
  }).toBe(true);
}

async function cardTouch(page: Page, type: 'touchstart' | 'touchmove' | 'touchend', x: number, y = 200) {
  await page.locator('.flashcard').evaluate((element, { type, x, y }) => {
    const touch = { identifier: 1, clientX: x, clientY: y, target: element };
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, { touches: { value: type === 'touchend' ? [] : [touch] }, changedTouches: { value: [touch] } });
    element.dispatchEvent(event);
  }, { type, x, y });
}

async function deckTouch(target: Locator, type: string, x: number, y: number, count = 1) {
  await target.evaluate((element, { type, x, y, count }) => {
    const point = { identifier: 1, clientX: x, clientY: y, target: element };
    const touches = type === 'touchend' || type === 'touchcancel' ? [] : Array.from({ length: count }, (_, index) => ({ ...point, identifier: index + 1 }));
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, { touches: { value: touches }, changedTouches: { value: [point] } });
    element.dispatchEvent(event);
  }, { type, x, y, count });
}

async function dragDeck(page: Page, from: string, to: string, native: CDPSession | null = null) {
  await expect.poll(() => page.locator('.deck').evaluateAll(cards => cards.every(card => card.getAnimations().every(animation => animation.playState !== 'running')))).toBe(true);
  const initialOrder = await page.locator('.deck-name').allTextContents();
  const expectedOrder = [...initialOrder];
  expectedOrder.splice(expectedOrder.indexOf(from), 1); expectedOrder.splice(initialOrder.indexOf(to), 0, from);
  const source = page.getByRole('button', { name: from, exact: true });
  const destination = page.getByRole('button', { name: to, exact: true });
  const start = (await source.boundingBox())!, end = (await destination.boundingBox())!;
  const x = start.x + start.width / 2, y = start.y + start.height / 2;
  const tx = end.x + end.width / 2, ty = end.y + end.height / 2;
  if (native) await native.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  else await deckTouch(source, 'touchstart', x, y);
  await expect(page.locator('.deck-drag-preview')).toBeVisible();
  for (let step = 1; step <= 5; step++) {
    const nextX = x + (tx - x) * step / 5, nextY = y + (ty - y) * step / 5;
    if (native) await native.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: nextX, y: nextY }] });
    else await deckTouch(source, 'touchmove', nextX, nextY);
  }
  await expect(page.locator('.deck-drop-target')).toHaveCount(1);
  await expect(page.locator('.deck-name')).toHaveText(expectedOrder);
  await expect(page.locator('.drag-source > h3')).toHaveCSS('opacity', '0');
  await expect.poll(() => page.locator('.deck').evaluateAll(cards => cards.every(card => card.getAnimations().every(animation => animation.playState !== 'running')))).toBe(true);
  await expect(page.locator('.deck-name')).toHaveText(expectedOrder);
  await page.screenshot({ path: `test-results/deck-drag-${test.info().project.name}.png` });
  if (native) await native.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  else {
    await deckTouch(source, 'touchend', tx, ty);
    await source.evaluate(element => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
  }
  await expect(page.locator('.deck-drag-preview')).toHaveCount(0);
  await expect(page.locator('.flashcard')).toHaveCount(0);
  await expect(page.locator('.collection')).toHaveAttribute('aria-busy', 'false');
}

const browserErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = []; browserErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(async ({ page }) => { expect(browserErrors.get(page)).toEqual([]); });

async function importVocabulary(page: Page, text?: string) {
  await page.goto('/');
  await deckAction(page, 'Import vocabulary');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New deck name').fill('Everyday Japanese');
  await dialog.getByLabel('Or paste spreadsheet data').fill(text ?? 'Japanese\tEnglish\tRomaji\n統計\tStatistics\tToukei\n傾向\tTrend\tKeikou\n取り組む\tTo tackle\tTorikumu');
  await dialog.getByRole('button', { name: 'Preview vocabulary' }).click();
  await expect(dialog.getByText(`${text ? text.trim().split('\n').length - 1 : 3} valid cards`, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status')).toHaveText(`Imported ${text ? text.trim().split('\n').length - 1 : 3} cards.`);
}

test('Deck actions keeps creation and import in a dismissible menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Deck actions', exact: true });
  const panel = page.getByRole('group', { name: 'Deck actions' });
  await expect(page.getByRole('button', { name: 'New deck', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import vocabulary', exact: true })).toHaveCount(0);
  await trigger.click();
  await expect(panel.getByRole('button')).toHaveCount(2);
  await page.screenshot({ path: `test-results/mobile-deck-actions-${test.info().project.name}.png` });
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('button', { name: 'Close deck actions', exact: true }).click({ position: { x: 10, y: 400 } });
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await deckAction(page, 'New deck');
  await page.getByRole('dialog').getByLabel('Deck name').fill('Menu deck');
  await page.getByRole('dialog').getByRole('button', { name: 'Create deck', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Menu deck', exact: true })).toBeVisible();
  await deckAction(page, 'Import vocabulary');
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Import vocabulary', exact: true })).toBeVisible();
});

test('compact decks switch between persistent grid and list views', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.getByLabel('Options for Everyday Japanese', { exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('.deck-menu[open]')).toHaveCount(0);
  const first = page.locator('.deck').first();
  const second = page.locator('.deck').nth(1);
  await expect(page.locator('.deck-symbol')).toHaveCount(0);
  expect((await first.boundingBox())!.height).toBeLessThan(150);
  expect((await second.boundingBox())!.x).toBeGreaterThan((await first.boundingBox())!.x);
  const view = page.getByRole('button', { name: 'Deck view', exact: true });
  const actions = page.getByRole('button', { name: 'Deck actions', exact: true });
  expect((await view.boundingBox())!.x).toBeLessThan((await actions.boundingBox())!.x);
  await view.click();
  const panel = page.getByRole('group', { name: 'Deck view', exact: true });
  await expect(panel.getByRole('button', { name: 'Grid view', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(view).toBeFocused();
  await view.click();
  await page.getByRole('button', { name: 'Close deck view', exact: true }).click({ position: { x: 10, y: 400 } });
  await expect(panel).toHaveCount(0);
  await view.click();
  await actions.click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Deck actions', exact: true })).toBeVisible();
  await view.click();
  await expect(page.getByRole('group', { name: 'Deck actions', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'List view', exact: true }).click();
  await expect(page.locator('.deck-grid')).toHaveClass(/deck-list/);
  expect((await second.boundingBox())!.y).toBeGreaterThan((await first.boundingBox())!.y);
  await page.reload();
  await expect(page.locator('.deck-grid')).toHaveClass(/deck-list/);
  await page.getByLabel('Search decks').fill('(copy)');
  await expect(page.locator('.deck')).toHaveCount(1);
  await page.locator('.deck-name').click();
  await expect(page.locator('.flashcard')).toContainText('統計');
  await page.getByRole('button', { name: 'Back to decks', exact: true }).click();
  await editDeck(page);
  await expect(page.getByLabel('japanese row 1', { exact: true })).toHaveValue('統計');
  await page.getByRole('button', { name: 'Back to decks' }).click();
  await page.getByLabel('Search decks').fill('');
  await page.screenshot({ path: `test-results/mobile-deck-list-${test.info().project.name}.png`, fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await view.click();
  await panel.getByRole('button', { name: 'Grid view', exact: true }).click();
  await expect(page.locator('.deck-grid')).not.toHaveClass(/deck-list/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `test-results/mobile-deck-grid-${test.info().project.name}.png`, fullPage: true });
  await page.reload();
  await expect(page.locator('.deck-grid')).not.toHaveClass(/deck-list/);
});

test('deck options stay inside the visible list in either grid column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.getByLabel('Options for Everyday Japanese', { exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('.deck-menu[open]')).toHaveCount(0);
  for (const width of [390, 320, 760, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const index of [0, 1]) {
      const deck = page.locator('.deck').nth(index);
      await deck.locator('summary').click();
      const menu = deck.locator('.menu-content');
      const box = (await menu.boundingBox())!;
      const list = (await page.locator('.collection').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(list.x);
      expect(box.x + box.width).toBeLessThanOrEqual(list.x + list.width);
      for (const button of await menu.getByRole('button').all()) {
        expect(await button.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        })).toBe(true);
      }
      if (width === 390) await page.screenshot({ path: `test-results/grid-menu-${index}-${test.info().project.name}.png` });
      await deck.locator('summary').click();
    }
  }
});

test.describe('deck menu dismissal', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('selecting any deck option closes its menu', async ({ page }) => {
    await importVocabulary(page);
    const deck = page.locator('.deck').first();
    for (const view of ['grid', 'list']) {
      await page.getByRole('button', { name: 'Deck view', exact: true }).tap();
      await page.getByRole('button', { name: view === 'list' ? 'List view' : 'Grid view', exact: true }).tap();
      for (const action of ['Rename', 'Import into deck', 'Delete deck', 'Duplicate', 'Export CSV', 'Edit']) {
        await deck.locator('summary').tap();
        const download = action === 'Export CSV' ? page.waitForEvent('download') : undefined;
        await deck.getByRole('button', { name: action, exact: true }).tap();
        if (action === 'Edit') {
          await expect(page.getByLabel('japanese row 1', { exact: true })).toHaveValue('統計');
          await page.getByRole('button', { name: 'Back to decks' }).tap();
        }
        await expect(deck.locator('details')).not.toHaveAttribute('open');
        if (download) expect((await download).suggestedFilename()).toMatch(/\.csv$/);
        if (action === 'Duplicate') await expect(page.locator('.deck')).toHaveCount(view === 'grid' ? 2 : 3);
        if (['Rename', 'Import into deck', 'Delete deck'].includes(action)) {
          await expect(page.getByRole('dialog')).toBeVisible();
          await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).tap();
        }
      }
    }
  });
  test('outside taps dismiss deck menus without blocking the tapped control', async ({ page }) => {
    await importVocabulary(page);
    const first = page.locator('.deck').first();
    await first.locator('summary').tap();
    await first.getByRole('button', { name: 'Duplicate', exact: true }).tap();
    await expect(page.locator('.deck')).toHaveCount(2);
    await expect(first.locator('details')).not.toHaveAttribute('open');
    for (const view of ['grid', 'list']) {
      await page.getByRole('button', { name: 'Deck view', exact: true }).tap();
      await page.getByRole('button', { name: view === 'list' ? 'List view' : 'Grid view', exact: true }).tap();
      const firstMenu = first.locator('details');
      const secondMenu = page.locator('.deck').nth(1).locator('details');
      await first.locator('summary').tap();
      await expect(firstMenu).toHaveAttribute('open', '');
      const list = (await page.locator('.collection').boundingBox())!;
      await page.touchscreen.tap(list.x + list.width - 4, list.y + list.height - 20);
      await expect(firstMenu).not.toHaveAttribute('open');
      await first.locator('summary').tap();
      await page.getByLabel('Search decks').tap();
      await expect(firstMenu).not.toHaveAttribute('open');
      await expect(page.getByLabel('Search decks')).toBeFocused();
      await secondMenu.locator('summary').tap();
      await first.locator('summary').tap();
      await expect(secondMenu).not.toHaveAttribute('open');
      await expect(firstMenu).toHaveAttribute('open', '');
      await page.keyboard.press('Escape');
      await expect(firstMenu).not.toHaveAttribute('open');
      await expect(first.locator('summary')).toBeFocused();
      await first.locator('summary').tap();
      await first.getByRole('button', { name: 'Rename', exact: true }).tap();
      await expect(page.getByRole('dialog').getByLabel('Deck name')).toHaveValue('Everyday Japanese');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).tap();
      await expect(firstMenu).not.toHaveAttribute('open');
      await first.locator('summary').tap();
      await page.locator('.deck').nth(1).locator('.deck-name').tap();
      await expect(page.locator('.flashcard')).toContainText('統計');
      await page.getByRole('button', { name: 'Back to decks', exact: true }).tap();
      await expect(page.locator('.deck-menu[open]')).toHaveCount(0);
    }
  });
});

test.describe('deck reordering', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('hold and drag saves deck order in Grid and List, across editing, reload, and filtered moves', async ({ page, context, browserName }) => {
    await importVocabulary(page);
    for (const name of ['Second', 'Third', 'Fourth']) {
      await deckAction(page, 'New deck');
      await page.getByRole('dialog').getByLabel('Deck name').fill(name);
      await page.getByRole('dialog').getByRole('button', { name: 'Create deck', exact: true }).click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    const titles = page.locator('.deck-name');
    const native = browserName === 'chromium' ? await context.newCDPSession(page) : null;
    await dragDeck(page, 'Everyday Japanese', 'Fourth', native);
    const gridOrder = ['Second', 'Third', 'Fourth', 'Everyday Japanese'];
    await expect(titles).toHaveText(gridOrder);
    await page.reload();
    await expect(titles).toHaveText(gridOrder);
    await editDeck(page, 'Everyday Japanese');
    await page.getByLabel('english row 1', { exact: true }).fill('Updated statistics');
    await page.getByRole('button', { name: 'Back to decks' }).click();
    await expect(titles).toHaveText(gridOrder);
    await page.getByRole('button', { name: 'Deck view', exact: true }).click();
    await page.getByRole('button', { name: 'List view', exact: true }).click();
    await expect(page.locator('.deck-grid')).toHaveClass(/deck-list/);
    await dragDeck(page, 'Fourth', 'Second', native);
    const listOrder = ['Fourth', 'Second', 'Third', 'Everyday Japanese'];
    await expect(titles).toHaveText(listOrder);
    await page.reload();
    await expect(page.locator('.deck-grid')).toHaveClass(/deck-list/);
    await expect(titles).toHaveText(listOrder);
    await deckAction(page, 'New deck');
    await page.getByRole('dialog').getByLabel('Deck name').fill('Fifth');
    await page.getByRole('dialog').getByRole('button', { name: 'Create deck', exact: true }).click();
    await expect(titles).toHaveText([...listOrder, 'Fifth']);
    await page.getByLabel('Options for Second', { exact: true }).click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(titles).toHaveText([...listOrder, 'Fifth', 'Second (copy)']);
    await page.getByLabel('Search decks').fill('Second');
    await dragDeck(page, 'Second (copy)', 'Second', native);
    await expect(titles).toHaveText(['Second (copy)', 'Second']);
    await page.getByLabel('Search decks').fill('');
    const finalOrder = ['Fourth', 'Second (copy)', 'Third', 'Everyday Japanese', 'Fifth', 'Second'];
    await expect(titles).toHaveText(finalOrder);
    await page.getByRole('button', { name: 'Fourth', exact: true }).press('Alt+ArrowDown');
    await expect(titles).toHaveText(['Second (copy)', 'Fourth', ...finalOrder.slice(2)]);
    await expect(page.locator('.collection')).toHaveAttribute('aria-busy', 'false');
    await page.getByRole('button', { name: 'Fourth', exact: true }).press('Alt+ArrowUp');
    await expect(titles).toHaveText(finalOrder);
    await expect(page.locator('.collection')).toHaveAttribute('aria-busy', 'false');
    await page.reload();
    await expect(titles).toHaveText(finalOrder);
  });

  test('the live gap shifts neighbors before release, rolls back on cancel, and supports reduced motion', async ({ page }) => {
    await importVocabulary(page);
    await page.getByLabel('Options for Everyday Japanese', { exact: true }).click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(page.locator('.deck')).toHaveCount(2);
    const original = ['Everyday Japanese', 'Everyday Japanese (copy)'];
    const reordered = [...original].reverse();
    const source = page.getByRole('button', { name: original[0], exact: true });
    const destination = page.getByRole('button', { name: original[1], exact: true });
    const first = (await page.locator('.deck').first().boundingBox())!;
    let start = (await source.boundingBox())!, end = (await destination.boundingBox())!;
    await deckTouch(source, 'touchstart', start.x + start.width / 2, start.y + start.height / 2);
    await expect(page.locator('.deck-drag-preview')).toBeVisible();
    await deckTouch(source, 'touchmove', end.x + end.width * .8, end.y + end.height / 2);
    await expect(page.locator('.deck-name')).toHaveText(reordered);
    await expect.poll(async () => Math.abs((await page.locator('.deck').first().boundingBox())!.x - first.x)).toBeLessThan(1);
    await expect(page.locator('.drag-source > h3')).toHaveCSS('opacity', '0');
    await expect(page.locator('.drag-source')).toHaveCSS('outline-style', 'dashed');
    await page.screenshot({ path: `test-results/deck-gap-${test.info().project.name}.png` });
    await deckTouch(source, 'touchcancel', end.x, end.y);
    await expect(page.locator('.deck-name')).toHaveText(original);
    await page.reload();
    await expect(page.locator('.deck-name')).toHaveText(original);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Deck view', exact: true }).click();
    await page.getByRole('button', { name: 'List view', exact: true }).click();
    await expect(page.locator('.deck-grid')).toHaveClass(/deck-list/);
    start = (await source.boundingBox())!; end = (await destination.boundingBox())!;
    await deckTouch(source, 'touchstart', start.x + start.width / 2, start.y + start.height / 2);
    await expect(page.locator('.deck-drag-preview')).toBeVisible();
    await deckTouch(source, 'touchmove', end.x + end.width / 2, end.y + end.height / 2);
    await expect(page.locator('.deck-name')).toHaveText(reordered);
    expect(await page.locator('.deck').evaluateAll(cards => cards.some(card => card.getAnimations().some(animation => animation.playState === 'running')))).toBe(false);
    await deckTouch(source, 'touchend', end.x + end.width / 2, end.y + end.height / 2);
    await source.evaluate(element => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
    await expect(page.locator('.collection')).toHaveAttribute('aria-busy', 'false');
    await page.reload();
    await expect(page.locator('.deck-name')).toHaveText(reordered);
  });

  test('scrolling, cancellation, multi-touch and menus do not accidentally reorder; dragging can auto-scroll', async ({ page, context, browserName }) => {
    await importVocabulary(page);
    await page.getByLabel('Options for Everyday Japanese', { exact: true }).click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(page.locator('.deck')).toHaveCount(2);
    const source = page.getByRole('button', { name: 'Everyday Japanese', exact: true });
    const box = (await source.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const order = await page.locator('.deck').evaluateAll(elements => elements.map(el => (el as HTMLElement).dataset.deckId));
    await deckTouch(source, 'touchstart', x, y);
    await deckTouch(source, 'touchmove', x, y + 60);
    await page.waitForTimeout(500);
    await expect(page.locator('.deck-drag-preview')).toHaveCount(0);
    await deckTouch(source, 'touchend', x, y + 60);
    for (const cancel of ['touchcancel', 'multitouch', 'escape', 'outside', 'resize']) {
      await deckTouch(source, 'touchstart', x, y);
      await expect(page.locator('.deck-drag-preview')).toBeVisible();
      if (cancel === 'touchcancel') await deckTouch(source, 'touchcancel', x, y);
      if (cancel === 'multitouch') await deckTouch(source, 'touchstart', x, y, 2);
      if (cancel === 'escape') await page.keyboard.press('Escape');
      if (cancel === 'outside') await deckTouch(source, 'touchend', 0, 0);
      if (cancel === 'resize') await page.setViewportSize({ width: 390, height: 843 });
      await expect(page.locator('.deck-drag-preview')).toHaveCount(0);
      await deckTouch(source, 'touchend', x, y);
      expect(await page.locator('.deck').evaluateAll(elements => elements.map(el => (el as HTMLElement).dataset.deckId))).toEqual(order);
    }
    // A fresh tap after cancellation still opens the deck.
    await source.tap();
    await expect(page.locator('.flashcard')).toBeVisible();
    await page.getByRole('button', { name: 'Back to decks', exact: true }).tap();
    const menu = page.getByLabel('Options for Everyday Japanese', { exact: true });
    const menuBox = (await menu.boundingBox())!;
    await deckTouch(menu, 'touchstart', menuBox.x + 20, menuBox.y + 20);
    await page.waitForTimeout(500);
    await expect(page.locator('.deck-drag-preview')).toHaveCount(0);
    await deckTouch(menu, 'touchend', menuBox.x + 20, menuBox.y + 20);
    for (let index = 0; index < 16; index++) {
      await menu.click();
      await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
      await expect(page.locator('.deck')).toHaveCount(index + 3);
    }
    const saved = await page.locator('.deck').evaluateAll(elements => elements.map(el => (el as HTMLElement).dataset.deckId));
    if (browserName === 'chromium') {
      const native = await context.newCDPSession(page);
      await native.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await native.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 40 }] });
      await native.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 95 }] });
      await native.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => page.locator('.collection').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await expect(page.locator('.deck-drag-preview')).toHaveCount(0);
      // Let the native fling settle before starting a synthetic hold gesture.
      await page.locator('.collection').evaluate(el => new Promise<void>(resolve => {
        let previous = el.scrollTop, stable = 0;
        const check = () => {
          stable = el.scrollTop === previous ? stable + 1 : 0;
          previous = el.scrollTop;
          if (stable >= 3) resolve(); else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }));
      await page.locator('.collection').evaluate(el => { el.scrollTop = 0; });
      await expect.poll(() => page.locator('.collection').evaluate(el => el.scrollTop)).toBe(0);
    }
    await deckTouch(source, 'touchstart', x, y);
    await expect(page.locator('.deck-drag-preview')).toBeVisible();
    const list = (await page.locator('.collection').boundingBox())!;
    await deckTouch(source, 'touchmove', list.x + list.width / 2, list.y + list.height - 10);
    await expect.poll(() => page.locator('.collection').evaluate(el => el.scrollTop)).toBeGreaterThan(100);
    await deckTouch(source, 'touchcancel', x, y);
    expect(await page.locator('.deck').evaluateAll(elements => elements.map(el => (el as HTMLElement).dataset.deckId))).toEqual(saved);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

test('deck lifecycle, spreadsheet editing, mapping, duplicate import, and persistence', async ({ page }) => {
  await importVocabulary(page);
  await expect(page.getByRole('button', { name: 'Study deck', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeHidden();
  await page.locator('.deck-name').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.flashcard')).toContainText('統計');
  await page.getByRole('button', { name: 'Back to decks', exact: true }).click();
  await editDeck(page);
  await page.getByLabel('english row 1', { exact: true }).fill('Statistical data');
  await page.getByRole('heading', { name: 'Everyday Japanese' }).click();
  await expect(page.locator('.compact-head').getByRole('status')).toContainText('All changes saved');
  await page.getByLabel('english row 1', { exact: true }).fill('Temporary text');
  await page.getByLabel('english row 1', { exact: true }).fill('Statistical data');
  await expect(page.locator('.compact-head').getByRole('status')).toContainText('All changes saved');
  await page.reload();
  await editDeck(page);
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
  await deckAction(page, 'Import vocabulary');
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
  await deckAction(page, 'Import vocabulary');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New deck name').fill('File import');
  await dialog.getByLabel('2. Choose a CSV or TSV file').setInputFiles({ name: 'words.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFFNo,Meaning,Term,Reading,Memo\r\n1,"A trend, tendency",傾向,Keikou,"A pattern, observed"\r\n2,Statistics,統計,Toukei,Used in reports') });
  await dialog.getByLabel('First row contains column headers').check();
  await dialog.getByRole('combobox', { name: 'Japanese *', exact: true }).selectOption('2');
  await dialog.getByRole('combobox', { name: 'English *', exact: true }).selectOption('1');
  await dialog.getByRole('combobox', { name: 'Romaji', exact: true }).selectOption('3');
  await dialog.getByRole('combobox', { name: 'Notes', exact: true }).selectOption('4');
  await expect(dialog.getByRole('combobox', { name: 'Side 3', exact: true })).toHaveValue('-1');
  await expect(dialog.getByText('2 valid cards', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm import' }).click();
  await page.getByLabel('Options for File import').click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const file = await downloading;
  const csv = await readFile((await file.path())!, 'utf8');
  expect(csv).toContain('\uFEFFJapanese,English,Romaji,Notes');
  expect(csv).toContain('傾向,"A trend, tendency",Keikou,"A pattern, observed"');
  await expect(page.locator('.deck-menu[open]')).toHaveCount(0);
  await page.getByLabel('Options for File import').click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Deck name').fill('Renamed deck');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Renamed deck', exact: true })).toBeVisible();
  await page.getByLabel('Search decks').fill('no match');
  await expect(page.getByText('No decks match your search.')).toBeVisible();
  await page.getByLabel('Search decks').fill('Renamed');
  await editDeck(page);
  await page.getByLabel('Search vocabulary').fill('Statistics');
  await expect(page.getByLabel('japanese row 2', { exact: true })).toBeVisible();
  await expect(page.getByLabel('japanese row 1', { exact: true })).toHaveCount(0);
  await page.getByLabel('Search vocabulary').fill('');
  await page.getByLabel('Select visible rows').check();
  await page.getByRole('button', { name: 'Delete selected (2)' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete rows', exact: true }).click();
  await expect(page.getByText('Your deck is ready for its first words.')).toBeVisible();
});

test('editor header and column headings stay fixed while card rows scroll', async ({ page }) => {
  await importVocabulary(page);
  await editDeck(page);
  await page.getByLabel('japanese row 1', { exact: true }).evaluate(el => {
    const data = new DataTransfer();
    data.setData('text/plain', Array.from({ length: 105 }, (_, index) => `語彙${index + 1}\tWord ${index + 1}\tReading ${index + 1}\tNote ${index + 1}`).join('\n'));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel('notes row 100', { exact: true })).toHaveValue('Note 100');
  await expect(page.locator('html')).toHaveClass(/editor-open/);
  await expect(page.locator('body')).toHaveCSS('position', 'fixed');
  const rows = page.getByRole('region', { name: 'Card rows', exact: true });
  const header = page.locator('.editor-header');
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(viewport);
    await rows.evaluate(el => { el.scrollTop = 0; el.scrollLeft = 0; });
    const top = (await header.boundingBox())!.y;
    const toolbarTop = (await page.locator('.editor-toolbar').boundingBox())!.y;
    const headingsTop = (await page.locator('.vocab-table th').first().boundingBox())!.y;
    const bounds = (await rows.boundingBox())!;
    expect(bounds.height).toBeGreaterThan(90);
    await page.mouse.move(bounds.x + bounds.width - 4, bounds.y + bounds.height / 2);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect((await header.boundingBox())!.y).toBe(top);
    expect((await page.locator('.editor-toolbar').boundingBox())!.y).toBe(toolbarTop);
    expect(Math.abs((await page.locator('.vocab-table th').first().boundingBox())!.y - headingsTop)).toBeLessThanOrEqual(1);
    await rows.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const column = page.locator('.vocab-table th').nth(5);
    const cell = page.locator('.vocab-table tbody tr').first().locator('td[data-label="Notes"]');
    expect(Math.abs((await column.boundingBox())!.x - (await cell.boundingBox())!.x)).toBeLessThan(1);
    await column.scrollIntoViewIfNeeded();
    await expect(column).toBeInViewport({ ratio: .99 });
    const headingBox = (await column.boundingBox())!;
    expect(headingBox.y).toBeGreaterThanOrEqual(bounds.y - 1);
    expect(headingBox.x).toBeGreaterThanOrEqual(bounds.x - 1);
    expect(headingBox.x + headingBox.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);
    await page.screenshot({ path: `test-results/editor-fixed-${viewport.width}-${test.info().project.name}.png` });
  }
  await page.getByRole('button', { name: 'Show next 100 rows (105 total)', exact: true }).click();
  const headerHeight = (await header.boundingBox())!.height;
  const columnTop = (await page.locator('.vocab-table th').first().boundingBox())!.y;
  await page.getByLabel('notes row 105', { exact: true }).fill('Edited after scrolling');
  expect((await header.boundingBox())!.height).toBe(headerHeight);
  expect(Math.abs((await page.locator('.vocab-table th').first().boundingBox())!.y - columnTop)).toBeLessThanOrEqual(1);
  await header.getByRole('heading').click();
  await expect(header.getByRole('status')).toHaveText('All changes saved');
  await page.reload();
  await editDeck(page);
  await page.getByRole('button', { name: 'Show next 100 rows (105 total)', exact: true }).click();
  await expect(page.getByLabel('notes row 105', { exact: true })).toHaveValue('Edited after scrolling');
  await page.getByRole('button', { name: 'Back to decks', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/editor-open/);
  await expect(page.locator('html')).toHaveClass(/decks-open/);
});

test('notes edit, paste, search and persist, and appear only below Romaji on answers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await editDeck(page);
  await expect(page.getByLabel('notes row 1', { exact: true })).toHaveValue('');
  const note = 'Used in reports.\nA reminder, with punctuation.';
  await page.getByLabel('notes row 1', { exact: true }).fill(note);
  await page.getByRole('heading', { name: 'Everyday Japanese', exact: true }).click();
  await expect(page.locator('.compact-head').getByRole('status')).toHaveText('All changes saved');
  await page.reload();
  await editDeck(page);
  await expect(page.getByLabel('notes row 1', { exact: true })).toHaveValue(note);
  await page.getByLabel('Search vocabulary').fill('A reminder');
  await expect(page.getByLabel('japanese row 1', { exact: true })).toBeVisible();
  await expect(page.getByLabel('japanese row 2', { exact: true })).toHaveCount(0);
  await page.getByLabel('Search vocabulary').fill('');
  await page.getByLabel('japanese row 2', { exact: true }).evaluate(el => {
    const data = new DataTransfer();
    data.setData('text/plain', '日本語\tJapanese\tNihongo\tLanguage name\n語彙\tVocabulary\tGoi\tRemember this');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel('notes row 2', { exact: true })).toHaveValue('Language name');
  await expect(page.getByLabel('notes row 3', { exact: true })).toHaveValue('Remember this');
  await page.getByRole('button', { name: 'Study deck', exact: true }).click();
  const card = page.locator('.flashcard');
  await expect(card.locator('.card-notes')).toHaveCount(0);
  await toggleStudyOption(page, 'Romaji OFF');
  await expect(card.locator('.card-notes')).toHaveCount(0);
  await card.click();
  await expect(card.locator('.card-notes')).toHaveText(note);
  expect((await card.locator('.card-notes').boundingBox())!.y).toBeGreaterThan((await card.locator('.romaji').boundingBox())!.y);
  expect(await card.locator('.card-notes').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(14);
  await page.screenshot({ path: `test-results/notes-with-romaji-${test.info().project.name}.png` });
  await toggleStudyOption(page, 'Study direction: Japanese to English');
  await expect(card.locator('.card-notes')).toHaveCount(0);
  await card.click();
  await expect(card.locator('.card-notes')).toHaveText(note);
  await toggleStudyOption(page, 'Romaji ON');
  await expect(card.locator('.romaji')).toHaveCount(0);
  await expect(card.locator('.card-notes')).toHaveText(note);
  await card.click();
  await expect(card.locator('.card-notes')).toHaveCount(0);
  await expect(page.locator('.flashcard-preview .card-notes')).toHaveCount(0);
  await card.click();
  await page.screenshot({ path: `test-results/notes-answer-${test.info().project.name}.png` });
  await page.getByRole('button', { name: 'Back to decks', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup', exact: true }).click();
  const file = await downloading;
  const backup = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(backup.cards.find((entry: { japanese: string }) => entry.japanese === '統計').notes).toBe(note);
  await page.getByRole('button', { name: 'Decks', exact: true }).click();
  await editDeck(page);
  await page.getByLabel('notes row 1', { exact: true }).fill(Array.from({ length: 80 }, (_, index) => `Reminder line ${index + 1}`).join('\n'));
  await page.getByRole('heading', { name: 'Everyday Japanese', exact: true }).click();
  await expect(page.locator('.compact-head').getByRole('status')).toHaveText('All changes saved');
  await page.getByRole('button', { name: 'Study deck', exact: true }).click();
  await card.click();
  await expect.poll(() => card.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await card.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the study plus adds cards without losing the current card or shuffled sequence', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.locator('.deck-name').click();
  const card = page.locator('.flashcard'), add = page.getByRole('button', { name: 'Add card', exact: true });
  const position = page.locator('.study-position');
  for (const random of [false, true]) {
    if (random) await toggleStudyOption(page, 'Card order: Ordered');
    const total = random ? 4 : 3;
    const sequence: string[] = [];
    for (let index = 0; index < total; index++) {
      sequence.push(await card.locator('.card-word').innerText());
      if (index < total - 1) await page.keyboard.press('ArrowRight');
    }
    for (let index = total - 1; index > 1; index--) await page.keyboard.press('ArrowLeft');
    await card.click();
    const answer = await card.locator('.card-word').innerText();
    await expect(position).toHaveText(`2 / ${total}`);
    await page.getByRole('button', { name: 'Study options', exact: true }).click();
    const addBox = (await add.boundingBox())!, menuBox = (await page.getByRole('button', { name: 'Study options', exact: true }).boundingBox())!;
    expect(addBox.width).toBe(44); expect(addBox.x).toBeLessThan(menuBox.x);
    await add.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Add card', exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Japanese', { exact: true })).toBeFocused();
    await expect(page.getByRole('group', { name: 'Study preferences' })).toHaveCount(0);
    const submit = dialog.getByRole('button', { name: 'Add card', exact: true });
    await expect(submit).toBeDisabled();
    await dialog.getByLabel('Japanese', { exact: true }).fill('   ');
    await dialog.getByLabel('English', { exact: true }).fill('Temporary');
    await expect(submit).toBeDisabled();
    const japanese = random ? '追加語二' : '追加語一';
    await dialog.getByLabel('Japanese', { exact: true }).fill(japanese);
    await dialog.getByLabel('English', { exact: true }).fill(random ? 'Another addition' : 'Added word');
    await page.keyboard.press('ArrowRight');
    await expect(position).toHaveText(`2 / ${total}`);
    if (!random) {
      await dialog.getByLabel('Romaji', { exact: true }).fill('Tsuikago');
      await dialog.getByLabel('Notes', { exact: true }).fill('Quick reminder');
      await page.screenshot({ path: `test-results/study-add-${test.info().project.name}.png` });
    }
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expect(position).toHaveText(`2 / ${total + 1}`);
    await expect(card).toHaveAttribute('aria-label', /Flashcard, answer,/);
    await expect(card.locator('.card-word')).toHaveText(answer, { useInnerText: true });
    await card.click();
    await page.keyboard.press('ArrowLeft');
    await expect(card.locator('.card-word')).toHaveText(sequence[0]);
    for (let index = 1; index < total; index++) {
      await page.keyboard.press('ArrowRight');
      await expect(card.locator('.card-word')).toHaveText(sequence[index]);
    }
    await page.keyboard.press('ArrowRight');
    await expect(card.locator('.card-word')).toHaveText(japanese);
    if (!random) {
      await card.click();
      await expect(card.locator('.card-notes')).toHaveText('Quick reminder');
    }
  }
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: 'You’ve reached the end.', exact: true })).toBeVisible();
  await add.focus(); await page.keyboard.press('Space');
  const completedDialog = page.getByRole('dialog');
  await expect(completedDialog).toBeVisible();
  await completedDialog.getByLabel('Japanese', { exact: true }).fill('追加語三');
  await completedDialog.getByLabel('English', { exact: true }).fill('From completion');
  await completedDialog.getByRole('button', { name: 'Add card', exact: true }).click();
  await expect(position).toHaveText('6 / 6');
  await expect(card.locator('.card-word')).toHaveText('追加語三');
  await page.reload();
  await editDeck(page);
  await expect(page.getByLabel('japanese row 4', { exact: true })).toHaveValue('追加語一');
  await expect(page.getByLabel('romaji row 4', { exact: true })).toHaveValue('Tsuikago');
  await expect(page.getByLabel('notes row 4', { exact: true })).toHaveValue('Quick reminder');
  await expect(page.getByLabel('japanese row 5', { exact: true })).toHaveValue('追加語二');
  await expect(page.getByLabel('notes row 5', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('japanese row 6', { exact: true })).toHaveValue('追加語三');
});

test('the study add-card form cancels cleanly and saves to an empty deck offline', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await deckAction(page, 'New deck');
  await page.getByRole('dialog').getByLabel('Deck name').fill('Empty deck');
  await page.getByRole('dialog').getByRole('button', { name: 'Create deck', exact: true }).click();
  await page.getByRole('button', { name: 'Empty deck', exact: true }).click();
  const add = page.getByRole('button', { name: 'Add card', exact: true });
  await add.focus(); await page.keyboard.press('Space');
  let dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Japanese', { exact: true }).fill('Cancelled');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
  await add.click();
  await dialog.getByLabel('English', { exact: true }).fill('Cancelled');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.study-position')).toHaveText('0 / 0');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.getByRole('button', { name: 'Empty deck', exact: true }).click();
  await add.click();
  for (const viewport of [{ width: 844, height: 390 }, { width: 320, height: 640 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await expect.poll(async () => {
      const box = (await dialog.boundingBox())!;
      return box.y >= 0 && box.y + box.height <= viewport.height;
    }).toBe(true);
    await dialog.getByRole('button', { name: 'Add card', exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole('button', { name: 'Add card', exact: true })).toBeInViewport({ ratio: .99 });
  }
  await dialog.getByLabel('Japanese', { exact: true }).fill('言葉');
  await dialog.getByLabel('English', { exact: true }).fill('Words');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Add card', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.study-position')).toHaveText('1 / 1');
  await expect(page.locator('.flashcard')).toContainText('言葉');
  await page.reload();
  await editDeck(page, 'Empty deck');
  await expect(page.getByLabel('japanese row 1', { exact: true })).toHaveValue('言葉');
  await expect(page.getByLabel('english row 1', { exact: true })).toHaveValue('Words');
  await expect(page.getByLabel('japanese row 2', { exact: true })).toHaveCount(0);
  await context.setOffline(false);
});

test('optional third sides import, cycle in both directions, and skip blank sides', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page, 'Japanese\tEnglish\tRomaji\tNotes\tSide 3\n統計\tStatistics\tToukei\tA reminder\t統計を調べます。\n傾向\tTrend\tKeikou\t\t');
  await page.locator('.deck-name').click();
  await toggleStudyOption(page, 'Romaji OFF');
  const card = page.locator('.flashcard');
  for (const englishFirst of [false, true]) {
    if (englishFirst) await toggleStudyOption(page, 'Study direction: Japanese to English');
    await expect(card.locator('.card-side-label')).toHaveText('Side 1');
    await expect(card.locator('.card-word')).toHaveText(englishFirst ? 'Statistics' : '統計');
    await expect(card.locator('.romaji,.card-notes,.card-third')).toHaveCount(0);
    await card.click();
    await expect(card.locator('.card-side-label')).toHaveText('Side 2');
    await expect(card.locator('.romaji')).toHaveText('Toukei');
    await expect(card.locator('.card-notes')).toHaveText('A reminder');
    await card.click();
    await expect(card.locator('.card-side-label')).toHaveText('Side 3');
    await expect(card.locator('.third-side-text')).toHaveText('統計を調べます。');
    await expect(card.locator('.romaji,.card-notes,.card-word')).toHaveCount(0);
    await expect(page.locator('.study-position')).toHaveText('1 / 2');
    await page.screenshot({ path: `test-results/third-side-text-${test.info().project.name}.png` });
    await card.click();
    await expect(card.locator('.card-side-label')).toHaveText('Side 1');
    await page.keyboard.press('Space'); await page.keyboard.press('Space');
    await expect(card.locator('.card-side-label')).toHaveText('Side 3');
    await cardGesture(page, [[300, 250], [100, 250]]);
    await expect(page.locator('.study-position')).toHaveText('2 / 2');
    await expect(card).toHaveAccessibleName(/Flashcard, question/);
    await expect(card.locator('.card-side-label')).toHaveCount(0);
    await card.click(); await card.click();
    await expect(card).toHaveAccessibleName(/Flashcard, question/);
    await cardGesture(page, [[100, 250], [300, 250]]);
    await expect(card.locator('.card-side-label')).toHaveText('Side 1');
  }
  await card.click(); await card.click();
  const options = page.getByRole('button', { name: 'Study options', exact: true });
  await options.click(); await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Side 3', { exact: true }).fill('Updated example');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(card.locator('.third-side-text')).toHaveText('Updated example');
  await expect(card.locator('.card-side-label')).toHaveText('Side 3');
  await options.click(); await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await dialog.getByLabel('Side 3', { exact: true }).fill('   ');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(card.locator('.card-side-label,.card-third')).toHaveCount(0);
  await expect(card).toHaveAccessibleName(/Flashcard, answer/);
  await card.click();
  await expect(card).toHaveAccessibleName(/Flashcard, question/);
});

test('third-side pictures save offline, cancel removals, and survive JSON backup and restore', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await editDeck(page);
  await page.getByRole('button', { name: 'Edit row 1', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('summary').click();
  const file = dialog.getByLabel('Side 3 picture', { exact: true });
  await file.setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(dialog.getByRole('alert')).toContainText('under 3 MB');
  await file.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(dialog.getByRole('alert')).toContainText('could not be opened');
  await file.setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(3_000_001) });
  await expect(dialog.getByRole('alert')).toContainText('under 3 MB');
  await file.setInputFiles('public/icon-192.png');
  await expect(dialog.getByAltText('Side 3 preview')).toBeVisible();
  await dialog.getByLabel('Side 3', { exact: true }).fill('An example with a picture');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.locator('.deck-name').click();
  const card = page.locator('.flashcard');
  await card.click(); await card.click();
  await expect(card.getByAltText('Side 3 picture')).toBeVisible();
  await expect.poll(() => card.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(192);
  await expect(card.locator('.third-side-text')).toHaveText('An example with a picture');
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect((await card.locator('img').boundingBox())!.width).toBeLessThanOrEqual((await card.boundingBox())!.width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `test-results/third-side-picture-${test.info().project.name}.png` });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  const openEdit = async () => {
    await page.getByRole('button', { name: 'Study options', exact: true }).click();
    await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  };
  await openEdit();
  await dialog.getByRole('button', { name: 'Remove picture', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(card.locator('img')).toBeVisible();
  await openEdit();
  await dialog.getByLabel('Side 3', { exact: true }).fill('');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(card.locator('.third-side-text')).toHaveCount(0);
  await expect(card.locator('img')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const path = (await (await download).path())!;
  const backup = JSON.parse(await readFile(path, 'utf-8'));
  expect(backup.cards.find((card: { sortOrder: number }) => card.sortOrder === 0).side3Image).toMatch(/^data:image\/png;base64,/);
  await page.getByRole('button', { name: 'Decks', exact: true }).click();
  await page.locator('.deck-name').click();
  await openEdit();
  await dialog.getByRole('button', { name: 'Remove picture', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await card.click(); await card.click();
  await expect(card).toHaveAccessibleName(/Flashcard, question/);
  await expect(card.locator('img,.card-third')).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Restore JSON backup').setInputFiles(path);
  await page.getByRole('button', { name: 'Replace and restore', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Backup restored.');
  await page.reload();
  await page.locator('.deck-name').click();
  await card.click(); await card.click();
  await expect(card.getByAltText('Side 3 picture')).toBeVisible();
  await expect(card.locator('.card-side-label')).toHaveText('Side 3');
  await context.setOffline(false);
});

test('third-side text pastes, searches, exports and reimports while pictures stay in backups', async ({ page }) => {
  await importVocabulary(page);
  await editDeck(page);
  await page.getByLabel('japanese row 1', { exact: true }).evaluate(element => {
    const data = new DataTransfer();
    data.setData('text/plain', '統計\tStatistics\tToukei\tReminder\t統計を調べます。');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel('side3 row 1', { exact: true })).toHaveValue('統計を調べます。');
  await page.getByLabel('Search vocabulary').fill('統計を調べ');
  await expect(page.locator('.vocab-table tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit row 1', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Side 3 picture', { exact: true }).setInputFiles('public/icon-192.png');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('button', { name: 'Back to decks', exact: true }).click();
  await page.getByLabel('Options for Everyday Japanese', { exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const path = (await (await download).path())!;
  const csv = await readFile(path, 'utf-8');
  expect(csv).toContain('Japanese,English,Romaji,Notes,Side 3');
  expect(csv).toContain('統計を調べます。'); expect(csv).not.toContain('data:image');
  await expect(page.getByRole('status')).toHaveText('CSV includes text only. Use a JSON backup to keep pictures.');
  await deckAction(page, 'Import vocabulary');
  await dialog.getByLabel('New deck name').fill('Imported examples');
  await dialog.getByLabel('2. Choose a CSV or TSV file').setInputFiles(path);
  await expect(dialog.getByRole('combobox', { name: 'Side 3', exact: true })).toHaveValue('4');
  await dialog.getByRole('button', { name: 'Confirm import', exact: true }).click();
  await page.getByRole('button', { name: 'Imported examples', exact: true }).click();
  const card = page.locator('.flashcard');
  await card.click(); await card.click();
  await expect(card.locator('.third-side-text')).toHaveText('統計を調べます。');
  await expect(card.locator('img')).toHaveCount(0);
});

test('study editing updates the current card and preserves its answer and position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.locator('.deck-name').click();
  await toggleStudyOption(page, 'Romaji OFF');
  const card = page.locator('.flashcard'), position = page.locator('.study-position');
  const options = page.getByRole('button', { name: 'Study options', exact: true });
  await page.keyboard.press('ArrowRight');
  await card.click();
  await options.click();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit card', exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Japanese', { exact: true })).toBeFocused();
  for (const [field, value] of Object.entries({ Japanese: '傾向', English: 'Trend', Romaji: 'Keikou', Notes: '' })) {
    await expect(dialog.getByLabel(field, { exact: true })).toHaveValue(value);
  }
  const save = dialog.getByRole('button', { name: 'Save changes', exact: true });
  await dialog.getByLabel('English', { exact: true }).fill('   ');
  await expect(save).toBeDisabled();
  for (const [field, value] of Object.entries({ Japanese: '変化', English: 'Change', Romaji: 'Henka', Notes: 'A useful reminder' })) {
    await dialog.getByLabel(field, { exact: true }).fill(value);
  }
  await page.keyboard.press('ArrowRight');
  await expect(position).toHaveText('2 / 3');
  await page.screenshot({ path: `test-results/study-edit-${test.info().project.name}.png` });
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(options).toBeFocused();
  await expect(position).toHaveText('2 / 3');
  await expect(card).toHaveAccessibleName(/Flashcard, answer, English/);
  await expect(card.locator('.romaji')).toHaveText('Henka');
  await expect(card.locator('.card-notes')).toHaveText('A useful reminder');
  await expect(card).toContainText('Change');
  await card.click();
  await expect(card.locator('.card-word')).toHaveText('変化');
  await expect(card.locator('.romaji,.card-notes')).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await expect(card.locator('.card-word')).toHaveText('統計');
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.card-word')).toHaveText('変化');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await options.click();
  await expect(page.getByRole('button', { name: 'Edit card', exact: true })).toHaveCount(0);
  await page.reload();
  await editDeck(page);
  await expect(page.getByLabel('japanese row 1', { exact: true })).toHaveValue('統計');
  for (const [field, value] of Object.entries({ japanese: '変化', english: 'Change', romaji: 'Henka', notes: 'A useful reminder' })) {
    await expect(page.getByLabel(`${field} row 2`, { exact: true })).toHaveValue(value);
  }
  await expect(page.getByLabel('japanese row 4', { exact: true })).toHaveCount(0);
});

test('study editing cancels cleanly and saves offline without reshuffling', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.locator('.deck-name').click();
  await toggleStudyOption(page, 'Study direction: Japanese to English');
  await toggleStudyOption(page, 'Card order: Ordered');
  const card = page.locator('.flashcard'), position = page.locator('.study-position');
  const options = page.getByRole('button', { name: 'Study options', exact: true });
  const words: string[] = [];
  for (let index = 0; index < 3; index++) {
    words.push(await card.locator('.card-word').innerText());
    if (index < 2) await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('ArrowLeft');
  await card.click();
  const answer = await card.locator('.card-word').innerText();
  const openEdit = async () => {
    await options.click();
    await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  };
  const dialog = page.getByRole('dialog');
  for (const escape of [false, true]) {
    await openEdit();
    await dialog.getByLabel('English', { exact: true }).fill('Discard this');
    if (escape) await page.keyboard.press('Escape');
    else await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(options).toBeFocused();
    await expect(position).toHaveText('2 / 3');
    await expect(card.locator('.card-word')).toHaveText(answer);
    await expect(card).toHaveAccessibleName(/Flashcard, answer, Japanese/);
  }
  await openEdit();
  await expect(dialog.getByLabel('English', { exact: true })).toHaveValue(words[1]);
  await dialog.getByLabel('English', { exact: true }).fill('Edited offline');
  await dialog.getByLabel('Notes', { exact: true }).fill('Offline note');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(position).toHaveText('2 / 3');
  await expect(card).toHaveAccessibleName(/Flashcard, answer, Japanese/);
  await expect(card.locator('.card-notes')).toHaveText('Offline note');
  await expect(card).toContainText(answer);
  await page.keyboard.press('ArrowLeft');
  await expect(card.locator('.card-word')).toHaveText(words[0]);
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.card-word')).toHaveText('Edited offline');
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.card-word')).toHaveText(words[2]);
  await page.reload();
  await editDeck(page);
  const row = ['Statistics', 'Trend', 'To tackle'].indexOf(words[1]) + 1;
  await expect(page.getByLabel(`english row ${row}`, { exact: true })).toHaveValue('Edited offline');
  await expect(page.getByLabel(`notes row ${row}`, { exact: true })).toHaveValue('Offline note');
  await expect(page.getByLabel('japanese row 4', { exact: true })).toHaveCount(0);
  await context.setOffline(false);
});

test('study direction, Romaji, stable random sequence, shortcuts, completion, and restart', async ({ page }) => {
  await importVocabulary(page);
  await page.locator('.deck-name').click();
  const card = page.locator('.flashcard');
  await expect(card).toContainText('統計'); await expect(card).not.toContainText('Toukei');
  await toggleStudyOption(page, 'Romaji OFF');
  await expect(card).toHaveAccessibleName(/Flashcard, question,/); await expect(card).not.toContainText('Toukei');
  await card.click(); await expect(card).toContainText('Statistics'); await expect(card).toContainText('Toukei');
  await toggleStudyOption(page, 'Romaji ON');
  await expect(card).toHaveAccessibleName(/Flashcard, answer,/); await expect(card).toContainText('Statistics'); await expect(card).not.toContainText('Toukei');
  await toggleStudyOption(page, 'Romaji OFF');
  await expect(card).toHaveAccessibleName(/Flashcard, answer,/); await expect(card).toContainText('Statistics'); await expect(card).toContainText('Toukei');
  await toggleStudyOption(page, 'Study direction: Japanese to English');
  await expect(card).toHaveAccessibleName(/Flashcard, question,/); await expect(card).toContainText('Statistics');
  await expect(card).not.toContainText('Toukei');
  await card.click(); await expect(card).toContainText('Toukei');
  await toggleStudyOption(page, 'Romaji ON');
  await expect(card).toHaveAccessibleName(/Flashcard, answer,/); await expect(card).not.toContainText('Toukei');
  await toggleStudyOption(page, 'Romaji OFF');
  await expect(card).toHaveAccessibleName(/Flashcard, answer,/); await expect(card).toContainText('Toukei');
  await card.click(); await expect(card).toHaveAccessibleName(/Flashcard, question,/); await expect(card).not.toContainText('Toukei');
  await toggleStudyOption(page, 'Romaji ON');
  await toggleStudyOption(page, 'Card order: Ordered');
  await card.focus();
  const words: string[] = [];
  for (let i = 0; i < 3; i++) {
    await expect(page.locator('.study-position')).toHaveText(`${i + 1} / 3`);
    await expect(card).toHaveAccessibleName(/Flashcard, question,/); words.push(await page.locator('.card-word').innerText());
    if (i === 0) { await page.keyboard.press('Space'); await expect(card).toHaveAccessibleName(/Flashcard, answer,/); await page.keyboard.press('Space'); }
    if (i < 2) await page.keyboard.press('ArrowRight');
  }
  expect(new Set(words).size).toBe(3);
  await page.keyboard.press('ArrowLeft'); await expect(page.locator('.study-position')).toHaveText('2 / 3'); await expect(page.locator('.card-word')).toHaveText(words[1]);
  await page.keyboard.press('ArrowRight'); await expect(page.locator('.study-position')).toHaveText('3 / 3'); await expect(page.locator('.card-word')).toHaveText(words[2]);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: 'You’ve reached the end.' })).toBeVisible();
  await page.getByRole('button', { name: 'Study again', exact: true }).click();
  await expect(page.locator('.card-word')).toHaveText(words[0]);
  await toggleStudyOption(page, 'Card order: Random');
  await expect(card).toContainText('Statistics');
  await toggleStudyOption(page, 'Study direction: English to Japanese');
  await expect(card).toContainText('統計');
});

test('study options stay in the menu and dismiss without flipping the card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importVocabulary(page);
  await page.locator('.deck-name').click();
  const card = page.locator('.flashcard');
  const trigger = page.getByRole('button', { name: 'Study options', exact: true });
  const panel = page.getByRole('group', { name: 'Study preferences' });
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await expect(panel.getByRole('button')).toHaveCount(4);
  await expect(panel.getByRole('button')).toHaveText(['J → E', 'Ordered', 'Romaji', 'Edit card']);
  expect((await panel.boundingBox())!.width).toBeLessThanOrEqual(180);
  const romaji = panel.getByRole('button').nth(2);
  await expect(romaji.locator('strong')).toHaveCSS('text-decoration-line', 'line-through');
  await page.screenshot({ path: `test-results/mobile-study-menu-off-${test.info().project.name}.png` });
  await romaji.focus(); await page.keyboard.press('Space');
  await expect(romaji).toHaveAttribute('aria-pressed', 'true');
  await expect(romaji.locator('strong')).toHaveCSS('text-decoration-line', 'none');
  await expect(romaji).toHaveText('Romaji');
  await expect(card).toHaveAccessibleName(/Flashcard, question,/);
  await page.keyboard.press('ArrowRight'); await expect(page.locator('.study-position')).toHaveText('1 / 3');
  await page.screenshot({ path: 'test-results/mobile-study-menu.png', fullPage: true });
  await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0); await expect(trigger).toBeFocused();
  await trigger.click();
  await panel.getByRole('button', { name: 'Study direction: Japanese to English', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Study direction: English to Japanese', exact: true })).toHaveText('E → J');
  await page.locator('.study-menu-backdrop').click();
  await expect(panel).toHaveCount(0); await expect(card).toHaveAccessibleName(/Flashcard, question, English/);
  await expect(card).not.toContainText('Toukei');
  await page.reload(); await page.locator('.deck-name').click();
  await expect(card).toHaveAccessibleName(/Flashcard, question, English/);
  await trigger.click(); await expect(panel.getByRole('button', { name: 'Romaji ON', exact: true })).toBeVisible();
});

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('Decks header and study viewport stay fixed and deck list position is restored', async ({ page }) => {
    await importVocabulary(page);
    const originalOptions = page.getByLabel('Options for Everyday Japanese', { exact: true });
    for (let i = 0; i < 16; i++) {
      await originalOptions.click();
      await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
      await expect(page.locator('.deck')).toHaveCount(i + 2);
    }
    await expect(page.locator('.deck-menu[open]')).toHaveCount(0);
    const deckHeader = page.locator('.decks-header');
    const headerTop = (await deckHeader.boundingBox())!.y;
    const study = page.locator('.deck').last().locator('.deck-name');
    await study.scrollIntoViewIfNeeded();
    const savedScroll = await page.locator('.collection').evaluate(el => el.scrollTop);
    expect((await deckHeader.boundingBox())!.y).toBe(headerTop);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(savedScroll).toBeGreaterThan(0);
    await study.click();
    await expect(page.locator('html')).toHaveClass(/study-open/);
    await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    const card = page.locator('.flashcard');
    if (await page.evaluate(() => CSS.supports('overscroll-behavior-y', 'none'))) await expect(card).toHaveCSS('overscroll-behavior-y', 'none');
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const header = page.locator('.study-heading');
      const top = (await header.boundingBox())!.y;
      const box = (await card.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 600); await page.mouse.wheel(0, -600);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      expect((await header.boundingBox())!.y).toBe(top);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      const appearance = await header.evaluate(el => ({ blur: getComputedStyle(el).getPropertyValue('backdrop-filter') || getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter') || 'none', color: getComputedStyle(el).backgroundColor }));
      expect(appearance.blur).toBe('none'); expect(appearance.color).not.toBe('rgba(0, 0, 0, 0)');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/mobile-study-stable.png', fullPage: true });
    await page.getByRole('button', { name: 'Back to decks', exact: true }).click();
    await expect(page.locator('html')).not.toHaveClass(/study-open/);
    await expect(page.locator('html')).toHaveClass(/decks-open/);
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    await expect.poll(() => page.locator('.collection').evaluate(el => el.scrollTop)).toBe(savedScroll);
    expect((await deckHeader.boundingBox())!.y).toBe(headerTop);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.locator('html')).not.toHaveClass(/decks-open|study-open/);
    await expect(page.locator('html')).toHaveClass(/settings-open/);
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    await page.getByRole('button', { name: 'Decks', exact: true }).click();
    await editDeck(page);
    await expect(page.locator('html')).not.toHaveClass(/decks-open|study-open|settings-open/);
    await expect(page.locator('html')).toHaveClass(/editor-open/);
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
  });

  test('left swipes advance and right swipes retrace ordered and random decks', async ({ page, context, browserName }) => {
    await importVocabulary(page);
    await page.locator('.deck-name').click();
    const card = page.locator('.flashcard');
    const counter = page.locator('.study-position');
    const native = browserName === 'chromium' ? await context.newCDPSession(page) : null;
    const swipe = async (right: boolean) => {
      if (!native) { await cardGesture(page, right ? [[100, 200], [170, 200], [240, 200]] : [[240, 200], [170, 200], [100, 200]]); return; }
      const box = (await card.boundingBox())!;
      const x = box.x + box.width * (right ? 0.25 : 0.75); const y = box.y + box.height / 2;
      await native.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      for (let step = 1; step <= 3; step++) await native.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (right ? 1 : -1) * step * 40, y, id: 1 }] });
      await native.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForCardSettlement(page);
    };
    await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
    await swipe(true); await expect(counter).toHaveText('1 / 3'); await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
    await swipe(false); await expect(counter).toHaveText('2 / 3'); await expect(card).toContainText('傾向'); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    await swipe(true); await expect(counter).toHaveText('1 / 3'); await expect(card).toContainText('統計'); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    await toggleStudyOption(page, 'Card order: Ordered');
    const words: string[] = [];
    for (let i = 0; i < 3; i++) {
      await expect(counter).toHaveText(`${i + 1} / 3`); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
      words.push(await page.locator('.card-word').innerText());
      if (i < 2) await swipe(false);
    }
    expect(new Set(words).size).toBe(3);
    await swipe(true); await expect(counter).toHaveText('2 / 3'); await expect(page.locator('.card-word')).toHaveText(words[1]);
    await swipe(false); await expect(counter).toHaveText('3 / 3'); await expect(page.locator('.card-word')).toHaveText(words[2]);
    await swipe(false); await expect(page.getByRole('heading', { name: 'You’ve reached the end.' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(card).toHaveAccessibleName(/Flashcard, question,/); await expect(page.locator('.card-word')).toHaveText(words[2]);
    if (native) await native.detach();
  });

  test('card follows the finger, snaps back, and slides to the next question', async ({ page }) => {
    await importVocabulary(page);
    await page.locator('.deck-name').click();
    const card = page.locator('.flashcard'); const track = page.locator('.card-track');
    const offset = () => track.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
    await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
    await cardTouch(page, 'touchstart', 240);
    await cardTouch(page, 'touchmove', 170);
    await expect(track).toHaveAttribute('data-swipe-phase', 'dragging');
    await expect.poll(offset).toBe(-70);
    await card.evaluate(element => {
      for (const x of [165, 160, 150, 140]) {
        const touch = { identifier: 1, clientX: x, clientY: 200, target: element };
        const event = new Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperties(event, { touches: { value: [touch] }, changedTouches: { value: [touch] } });
        element.dispatchEvent(event);
      }
    });
    await expect.poll(offset).toBe(-100);
    await expect(page.locator('.study-position')).toHaveText('1 / 3');
    await expect(card).toContainText('Statistics');
    await expect(page.locator('.flashcard-preview.next')).toHaveText('傾向');
    await cardTouch(page, 'touchmove', 215);
    await expect.poll(offset).toBe(-25);
    await cardTouch(page, 'touchend', 215);
    await waitForCardSettlement(page); await expect.poll(offset).toBe(0);
    await expect(page.locator('.study-position')).toHaveText('1 / 3');
    await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
    await cardTouch(page, 'touchstart', 240);
    await cardTouch(page, 'touchmove', 100);
    await expect.poll(offset).toBe(-140);
    await cardTouch(page, 'touchend', 100);
    await waitForCardSettlement(page);
    await expect(page.locator('.study-position')).toHaveText('2 / 3');
    await expect(card).toContainText('傾向'); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    await expect.poll(offset).toBe(0);
    await cardTouch(page, 'touchstart', 100); await cardTouch(page, 'touchmove', 175);
    await expect.poll(offset).toBe(75);
    await page.getByRole('button', { name: 'Study options', exact: true }).click();
    await expect.poll(offset).toBe(0);
    await cardTouch(page, 'touchend', 240);
    await expect(page.locator('.study-position')).toHaveText('2 / 3');
    await page.keyboard.press('Escape'); await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('reduced-motion preference settles swipes without an automatic slide', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await importVocabulary(page);
    await page.locator('.deck-name').click();
    await cardTouch(page, 'touchstart', 240); await cardTouch(page, 'touchmove', 100);
    await expect(page.locator('.card-track')).toHaveAttribute('data-swipe-phase', 'dragging');
    await cardTouch(page, 'touchend', 100);
    await expect(page.locator('.study-position')).toHaveText('2 / 3');
    await expect(page.locator('.card-track')).toHaveAttribute('data-swipe-phase', 'idle');
    await expect(page.locator('.card-track')).toHaveCSS('transition-duration', '0s');
    await cardGesture(page, [[100, 200], [240, 200]]);
    await expect(page.locator('.study-position')).toHaveText('1 / 3');
  });

  test('long sentences remain scrollable in the larger portrait and landscape card', async ({ page }) => {
    await importVocabulary(page);
    await editDeck(page);
    await page.getByLabel('japanese row 1', { exact: true }).fill('これは長い文章です。'.repeat(40));
    await page.getByLabel('english row 1', { exact: true }).fill('This is a long sentence that must remain readable. '.repeat(30));
    await page.getByRole('heading', { name: 'Everyday Japanese', exact: true }).click();
    await expect(page.locator('.compact-head').getByRole('status')).toHaveText('All changes saved');
    await page.getByRole('button', { name: 'Back to decks' }).click();
    await page.locator('.deck-name').click();
    const card = page.locator('.flashcard');
    const checkScrollable = async () => {
      await expect.poll(() => card.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await expect.poll(() => card.evaluate(el => el.scrollTop)).toBe(0);
      const start = await card.evaluate(el => ({ card: el.getBoundingClientRect().top, text: el.querySelector('.card-word')!.getBoundingClientRect().top }));
      expect(start.text).toBeGreaterThanOrEqual(start.card);
      await card.evaluate(el => { el.scrollTop = el.scrollHeight; });
      const end = await card.evaluate(el => ({ card: el.getBoundingClientRect().bottom, text: el.querySelector('.card-word')!.getBoundingClientRect().bottom, scroll: el.scrollTop }));
      expect(end.scroll).toBeGreaterThan(0); expect(end.text).toBeLessThanOrEqual(end.card + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    };
    await page.setViewportSize({ width: 390, height: 568 }); await checkScrollable();
    await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, answer, English/); await checkScrollable();
    await page.setViewportSize({ width: 844, height: 390 });
    await card.evaluate(el => { el.scrollTop = 0; }); await checkScrollable();
  });

  test('taps flip while short, vertical, diagonal, cancelled and multitouch gestures do not navigate', async ({ page }) => {
    await importVocabulary(page);
    await page.locator('.deck-name').click();
    const card = page.locator('.flashcard');
    await expect(card).toHaveCSS('touch-action', 'pan-y pinch-zoom');
    for (const points of [
      [[240, 200], [215, 200]],
      [[240, 200], [236, 260]],
      [[240, 200], [160, 275]],
      [[240, 200], [236, 240], [100, 250]],
    ] as Array<Array<[number, number]>>) {
      await cardGesture(page, points);
      await expect(page.locator('.study-position')).toHaveText('1 / 3'); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    }
    for (const mode of ['cancel', 'multi'] as const) {
      await cardGesture(page, [[240, 200], [100, 200]], mode);
      await expect(page.locator('.study-position')).toHaveText('1 / 3'); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    }
    await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
    await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    await cardGesture(page, [[240, 200], [100, 200]]);
    await expect(page.locator('.study-position')).toHaveText('2 / 3'); await expect(card).toHaveAccessibleName(/Flashcard, question,/);
    await card.tap(); await expect(card).toHaveAccessibleName(/Flashcard, answer,/);
  });
});

test('compact settings keep preferences accessible, touch-sized, and persistent', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.locator('.settings-page .eyebrow,.settings-page .subtitle,.font-preview')).toHaveCount(0);
  await expect(page.getByText('Changes you make while studying are remembered here, too.')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Study direction', exact: true }).selectOption('EJ');
  await page.getByRole('combobox', { name: 'Card order', exact: true }).selectOption('random');
  const romaji = page.getByRole('switch', { name: 'Show Romaji', exact: true });
  await romaji.focus(); await page.keyboard.press('Space');
  await expect(romaji).toHaveAttribute('aria-checked', 'true');
  const size = page.getByRole('slider', { name: 'Japanese font size', exact: true });
  await size.focus(); await page.keyboard.press('ArrowRight');
  await expect(size).toHaveValue('45');
  await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Study direction', exact: true })).toHaveValue('EJ');
  await expect(page.getByRole('combobox', { name: 'Card order', exact: true })).toHaveValue('random');
  await expect(romaji).toHaveAttribute('aria-checked', 'true');
  await expect(size).toHaveValue('45');
  await expect(page.getByRole('combobox', { name: 'Theme', exact: true })).toHaveValue('dark');
  for (const width of [390, 320, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const toggle = (await romaji.boundingBox())!;
    expect(toggle.width).toBeGreaterThanOrEqual(44); expect(toggle.height).toBeGreaterThanOrEqual(44);
    if (width < 760) {
      const actions = (await page.locator('.backup-actions').boundingBox())!;
      expect(actions.height).toBeLessThanOrEqual(48);
      const navigation = (await page.locator('.sidebar').boundingBox())!;
      expect(actions.y + actions.height).toBeLessThanOrEqual(navigation.y);
    }
    await page.screenshot({ path: `test-results/settings-${width}-${test.info().project.name}.png`, fullPage: true });
  }
  await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `test-results/settings-light-${test.info().project.name}.png`, fullPage: true, animations: 'disabled' });
});

test.describe('stationary settings', () => {
  test.use({ hasTouch: true });
  test('the page and header stay fixed while short screens can scroll the controls', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const header = page.locator('.settings-header'), grid = page.locator('.settings-grid');
    await expect(page.locator('html')).toHaveClass(/settings-open/);
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await grid.evaluate(el => { el.scrollTop = 0; });
      const top = (await header.boundingBox())!.y;
      const navigation = (await page.locator('.sidebar').boundingBox())!;
      const bounds = (await grid.boundingBox())!;
      await page.mouse.move(bounds.x + bounds.width - 4, bounds.y + bounds.height / 2);
      await page.mouse.wheel(0, 600);
      const overflows = await grid.evaluate(el => el.scrollHeight > el.clientHeight);
      if (overflows) await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      else expect(await grid.evaluate(el => el.scrollTop)).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 200));
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect((await header.boundingBox())!.y).toBe(top);
      expect((await page.locator('.sidebar').boundingBox())!.y).toBe(navigation.y);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      const backup = page.getByRole('button', { name: 'Download JSON backup', exact: true });
      await backup.scrollIntoViewIfNeeded();
      await expect(backup).toBeInViewport({ ratio: 1 });
      expect((await header.boundingBox())!.y).toBe(top);
      await page.getByRole('combobox', { name: 'Theme', exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/settings-fixed-${viewport.width}-${test.info().project.name}.png` });
    }
    await page.getByRole('button', { name: 'Decks', exact: true }).click();
    await expect(page.locator('html')).not.toHaveClass(/settings-open/);
    await expect(page.locator('html')).toHaveClass(/decks-open/);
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
  await page.locator('.deck-name').click();
  await expect(page.locator('.flashcard')).toContainText('統計');
  const options = page.getByRole('button', { name: 'Study options', exact: true });
  const checkFocusedStudy = async () => {
    await expect(page.getByRole('group', { name: 'Study preferences' })).toHaveCount(0);
    await expect(page.locator('.study-navigation,.study-bottom,.card-language,.flip-hint')).toHaveCount(0);
    const cardBox = (await page.locator('.flashcard').boundingBox())!;
    const menuBox = (await options.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(cardBox.height).toBeGreaterThan(viewport.height * 0.5);
    const navigation = (await page.locator('.sidebar').boundingBox())!;
    const availableBottom = navigation.width > viewport.width * 0.8 ? navigation.y : viewport.height;
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(availableBottom);
    expect(menuBox.width).toBe(44); expect(menuBox.height).toBe(44);
    expect(menuBox.x + menuBox.width).toBeGreaterThanOrEqual(cardBox.x + cardBox.width - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(false);
  };
  await checkFocusedStudy();
  await page.setViewportSize({ width: 320, height: 844 });
  await checkFocusedStudy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/mobile-study.png', fullPage: true });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('.flashcard')).toBeVisible();
  await checkFocusedStudy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Back to decks' }).click();
  await deckAction(page, 'New deck');
  await page.getByRole('dialog').getByLabel('Deck name').fill('Offline deck');
  await page.getByRole('dialog').getByRole('button', { name: 'Create deck' }).click();
  await expect(page.getByRole('heading', { name: 'Offline deck', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/mobile-decks.png', fullPage: true });
  await editDeck(page, 'Everyday Japanese');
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
