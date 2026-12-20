import { expect, test } from '@playwright/test';
import { createIPhoneDevServer } from '../../scripts/dev-iphone.mjs';

let server;
let baseURL;
const key = 'lando-world:lee-lees-tracker:v1';
test.beforeAll(async () => {
  server = createIPhoneDevServer({ bindAddress: { address: '127.0.0.1', netmask: '255.0.0.0' }, getMetadata: async () => ({ environment: 'local-device', appVersion: '1.0.0', branch: 'fix/llt-tap-reliability', commit: 'test', commitFull: 'test', dirty: true, sourceId: 'tap-reliability-test' }) });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server?.listening) await new Promise(resolve => server.close(resolve)); });

const seedDocument = (records = []) => ({ schemaVersion: 1, records, settings: { glucoseTargetMin: 70, glucoseTargetMax: 180 }, insulinPlans: [], foodLibrary: [], savedMeals: [], metadata: {} });
const root = page => page.locator('#lee-lee-diabetes-root');
const plusButton = page => root(page).locator('.lee_lee_diabetes_floating_log[data-action="log-entry"]');

// An external storage update is the same re-render path a sync reconcile
// takes into renderHome: merge, then re-render Today whether or not
// anything actually changed.
async function dispatchStorageUpdate(page, document_) {
  await page.evaluate(({ key, value }) => {
    window.scrollTo(0, 0);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  }, { key, value: JSON.stringify(document_) });
}

async function rememberPlusButton(page) {
  await page.evaluate(() => {
    window.__tapReliabilityPlus = document.querySelector('#lee-lee-diabetes-root .lee_lee_diabetes_floating_log[data-action="log-entry"]');
  });
}
const plusButtonPreserved = page => page.evaluate(() => {
  const current = document.querySelector('#lee-lee-diabetes-root .lee_lee_diabetes_floating_log[data-action="log-entry"]');
  return Boolean(current) && current === window.__tapReliabilityPlus && current.isConnected;
});

test('identical Today re-render preserves the + button node; changed data still re-renders', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(({ key, seed }) => { localStorage.setItem(key, JSON.stringify(seed)); }, { key, seed: seedDocument() });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');
  await expect(plusButton(page)).toBeVisible();
  await expect(root(page)).toContainText('No entries today.');
  // No double-tap-zoom delay on the tap targets that were eating taps.
  await expect(plusButton(page)).toHaveCSS('touch-action', 'manipulation');

  // First external update changes the persistence status line, so the
  // markup differs and Today re-renders for real.
  await rememberPlusButton(page);
  await dispatchStorageUpdate(page, seedDocument());
  await expect(root(page)).toContainText('Newer tracker data was loaded from this device.');
  expect(await plusButtonPreserved(page)).toBe(false);

  // The same update again produces identical markup: the re-render is
  // skipped and the + button node a tap may already be landing on survives.
  await rememberPlusButton(page);
  await dispatchStorageUpdate(page, seedDocument());
  await expect(root(page)).toContainText('Newer tracker data was loaded from this device.');
  expect(await plusButtonPreserved(page)).toBe(true);

  // Changed data still re-renders and shows up.
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:00`;
  await dispatchStorageUpdate(page, seedDocument([
    { id: 'tap-reliability-1', type: 'Correction', eventType: 'check-insulin', recordTimestamp: timestamp, createdAt: timestamp, updatedAt: timestamp, bloodSugar: 123, notes: 'tap reliability' },
  ]));
  await expect(root(page)).toContainText('Correction');
  expect(await plusButtonPreserved(page)).toBe(false);

  // The context header and options carry the same touch-action.
  await plusButton(page).click();
  await expect(root(page).locator('[data-action="toggle-context-panel"]')).toHaveCSS('touch-action', 'manipulation');
  await expect(root(page).locator('[data-action="choose-context"]').first()).toHaveCSS('touch-action', 'manipulation');
});
