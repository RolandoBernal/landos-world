// Regression coverage for Chief's 2026-12-15 New Food recording.
//
// Two related keyboard-pan failures showed up together:
// 1. The shared focus-visibility watcher answered visualViewport
//    pan/resize events by scrolling the document back to the focused
//    field. Page editors opt out with
//    data-preserve-document-scroll-on-viewport-pan; the Foods page
//    did not carry it, so the page fought every user scroll. The same
//    audit found the standalone Carb Calculator and Settings editor
//    missing it too (reproduced snapping back 353px and 310px), and
//    Reports snapped too. The watcher now honors deliberate user
//    scroll intent on every surface, opt-out or not.
// 2. iOS pans the visual viewport away from layout-viewport zero when
//    the keyboard opens. The fixed status scrim stayed at layout top,
//    leaving Foods content sharp and unblurred under the clock. LLT's
//    scrim must follow visualViewport.offsetTop while that pan lasts.
import { expect, test } from '@playwright/test';
import { createIPhoneDevServer } from '../../scripts/dev-iphone.mjs';

let server;
let baseURL;
test.beforeAll(async () => {
  server = createIPhoneDevServer({ bindAddress: { address: '127.0.0.1', netmask: '255.0.0.0' }, getMetadata: async () => ({ environment: 'local-device', appVersion: '1.0.0', branch: 'food-editor-scroll-test', commit: 'test', commitFull: 'test', dirty: true, sourceId: 'food-editor-scroll-test' }) });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server?.listening) await new Promise((resolve) => server.close(resolve)); });

async function openFoodEditor(page, { native = false } = {}) {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  if (native) {
    await page.addInitScript(() => {
      window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
    });
  }
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');
  await page.getByLabel('Lee-Lee’s Tracker mobile navigation').getByRole('button', { name: 'Foods', exact: true }).click();
  await page.locator('[data-action="toggle-add-menu"]').click();
  await page.getByRole('button', { name: 'Add New Food', exact: true }).click();
  await expect(page.locator('[data-food-library-editor-dialog]')).toBeVisible();
}

// Mobile WebKit has no mouse.wheel. A real touch scroll also matters to
// the watcher: touchmove marks the user's scroll intent, which is what
// lets the resize path leave a preserved surface alone as well.
async function touchScroll(page, deltaY, selector = '[data-food-library-editor-dialog]') {
  await page.evaluate(({ dy, surfaceSelector }) => {
    const surface = document.querySelector(surfaceSelector);
    const fire = (type, y) => {
      const event = new Event(type, { bubbles: true, composed: true });
      Object.defineProperty(event, 'touches', { value: [{ clientX: 195, clientY: y }] });
      surface.dispatchEvent(event);
    };
    fire('touchstart', 420);
    fire('touchmove', 420 - Math.sign(dy) * 60);
    window.scrollBy(0, dy);
    fire('touchend', 420);
  }, { dy: deltaY, surfaceSelector: selector });
}

async function fireViewportPan(page) {
  await page.evaluate(() => {
    window.visualViewport?.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(400);
}

test('scrolling in the food editor is not undone by viewport-pan corrections', async ({ page }) => {
  await openFoodEditor(page);
  await expect(page.locator('#lee-lee-foods-panel')).toHaveAttribute('data-preserve-document-scroll-on-viewport-pan', '');

  const name = page.locator('[data-food-library-editor] [name="foodName"]');
  await name.click();
  const scrollY = () => page.evaluate(() => window.scrollY);
  await touchScroll(page, 600);
  await page.waitForTimeout(150);
  const userPosition = await scrollY();
  expect(userPosition).toBeGreaterThan(250);
  await fireViewportPan(page);
  expect(await scrollY()).toBe(userPosition);

  // Same protection from a lower field, scrolling back up.
  const brand = page.locator('[data-food-library-editor] [name="foodBrand"]');
  await brand.scrollIntoViewIfNeeded();
  await brand.click();
  await touchScroll(page, -350);
  await page.waitForTimeout(150);
  const brandPosition = await scrollY();
  await fireViewportPan(page);
  expect(await scrollY()).toBe(brandPosition);

  // Editing and saving still work end to end.
  await name.fill('Scroll test food');
  await page.locator('[data-food-library-editor] [name="foodCarbs"]').fill('12');
  await page.locator('[data-food-library-editor] [data-action="save-food-library-item"]').click();
  await expect(page.locator('[data-food-library-editor-dialog]')).toHaveCount(0);
  await page.locator('[name="foodLibrarySearch"]').fill('Scroll test food');
  await expect(page.locator('#lee-lee-foods-panel')).toContainText('Scroll test food');
});

test('native LLT status scrim follows the keyboard visual-viewport pan', async ({ page }) => {
  await openFoodEditor(page, { native: true });
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--status-inset', '59px');
  });
  await expect(page.locator('html')).toHaveAttribute('data-status-app', 'llt');
  await expect(page.locator('html')).toHaveAttribute('data-native-app', 'true');

  const scrim = () => page.evaluate(() => {
    const style = getComputedStyle(document.body, '::after');
    return {
      top: style.top,
      height: style.height,
      position: style.position,
      backdropFilter: style.backdropFilter || style.webkitBackdropFilter,
      viewportTop: document.documentElement.style.getPropertyValue('--status-viewport-top'),
    };
  });
  expect(await scrim()).toMatchObject({ top: '0px', height: '71px', position: 'fixed' });
  expect((await scrim()).backdropFilter).toContain('blur(18px)');

  // Desktop WebKit cannot pan its visual viewport for a keyboard, so
  // drive the same offsetTop signal iOS reports and fire its events.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, get: () => 120 });
    window.visualViewport.dispatchEvent(new Event('scroll'));
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect.poll(async () => (await scrim()).top).toBe('120px');
  expect((await scrim()).viewportTop).toBe('120px');

  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, get: () => 0 });
    window.visualViewport.dispatchEvent(new Event('scroll'));
  });
  await expect.poll(async () => (await scrim()).top).toBe('0px');
});

test('standalone Carb Calculator and Settings editors keep user scroll too', async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');
  const scrollY = () => page.evaluate(() => window.scrollY);

  await page.getByLabel('Lee-Lee’s Tracker mobile navigation').getByRole('button', { name: 'Carb Calc', exact: true }).click();
  await expect(page.locator('[data-standalone-calculator]')).toHaveAttribute('data-preserve-document-scroll-on-viewport-pan', '');
  // Lengthen the page the way a long selected-items list would, so the
  // search field can actually leave the viewport while focused.
  await page.addStyleTag({ content: '#lee-lee-diabetes-root::after { content: ""; display: block; height: 2200px; }' });
  await page.locator('[name="carbFoodSearch"]').click();
  await touchScroll(page, 600, '[data-standalone-calculator]');
  await page.waitForTimeout(150);
  const calculatorPosition = await scrollY();
  expect(calculatorPosition).toBeGreaterThan(400);
  await fireViewportPan(page);
  expect(await scrollY()).toBe(calculatorPosition);

  await page.locator('[data-action="close-carb-calculator"]').click();
  await page.locator('#lee_lee_settings_toggle').click();
  await expect(page.locator('[data-plan-editor]')).toHaveAttribute('data-preserve-document-scroll-on-viewport-pan', '');
  await page.locator('details[data-settings-accordion]').evaluateAll((nodes) => nodes.forEach((node) => { node.open = true; }));
  const patientName = page.locator('[name="patientName"]');
  await patientName.scrollIntoViewIfNeeded();
  await patientName.click();
  await touchScroll(page, 600, '[data-plan-editor]');
  await page.waitForTimeout(150);
  const settingsPosition = await scrollY();
  await fireViewportPan(page);
  expect(await scrollY()).toBe(settingsPosition);
});

test('every LLT screen keeps deliberate user scroll while a field is focused', async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');
  const nav = page.getByLabel('Lee-Lee’s Tracker mobile navigation');
  const scrollY = () => page.evaluate(() => window.scrollY);
  const lengthen = () => page.addStyleTag({ content: '#lee-lee-diabetes-root::after { content: ""; display: block; height: 2200px; }' });
  const expectDocumentScrollKept = async (selector, surface) => {
    await page.evaluate((sel) => document.querySelector(sel).focus({ preventScroll: true }), selector);
    await touchScroll(page, 600, surface);
    await page.waitForTimeout(150);
    const userPosition = await scrollY();
    expect(userPosition).toBeGreaterThan(400);
    await fireViewportPan(page);
    expect(await scrollY()).toBe(userPosition);
  };

  // Today has no editable fields to fight over.
  await expect(page.locator('#lee-lee-diabetes-root input:visible, #lee-lee-diabetes-root select:visible, #lee-lee-diabetes-root textarea:visible')).toHaveCount(0);

  // Reports (no preserve opt-out; reproduced snapping 600 -> 546).
  await nav.getByRole('button', { name: 'Reports', exact: true }).click();
  await lengthen();
  await expectDocumentScrollKept('[name="layout"]', '#lee-lee-diabetes-root');

  // History filter sheet (its own scroll container).
  await page.evaluate(() => window.scrollTo(0, 0));
  await nav.getByRole('button', { name: 'History', exact: true }).click();
  await page.locator('[data-action="open-history-filters"]').click();
  await page.addStyleTag({ content: '.lee_lee_diabetes_sheet { height: 400px; } .lee_lee_diabetes_sheet form { padding-bottom: 1200px; }' });
  await page.evaluate(() => document.querySelector('[data-history-filter-sheet] [name="range"]').focus({ preventScroll: true }));
  await page.evaluate(() => {
    const sheet = document.querySelector('[data-history-filter-sheet]');
    const fire = (type, y) => {
      const event = new Event(type, { bubbles: true, composed: true });
      Object.defineProperty(event, 'touches', { value: [{ clientX: 195, clientY: y }] });
      sheet.dispatchEvent(event);
    };
    fire('touchstart', 420); fire('touchmove', 360);
    sheet.scrollTop += 600;
    fire('touchend', 420);
  });
  await page.waitForTimeout(150);
  const sheetPosition = await page.evaluate(() => document.querySelector('[data-history-filter-sheet]').scrollTop);
  expect(sheetPosition).toBeGreaterThan(400);
  await fireViewportPan(page);
  expect(await page.evaluate(() => document.querySelector('[data-history-filter-sheet]').scrollTop)).toBe(sheetPosition);
  await page.locator('[data-action="cancel-history-filters"]').last().click();

  // Log Entry and the Carb Calculator embedded in it.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[data-action="log-entry"]').first().click();
  await lengthen();
  await expectDocumentScrollKept('[name="bloodSugar"]', '[data-lee-lee-editor]');
  await page.getByRole('button', { name: /Breakfast/ }).click();
  await page.locator('[data-action="open-carb-calculator"]').click();
  await expect(page.locator('[data-carb-calculator]')).toBeVisible();
  await lengthen();
  await expectDocumentScrollKept('[name="carbFoodSearch"]', '[data-carb-calculator]');
});
