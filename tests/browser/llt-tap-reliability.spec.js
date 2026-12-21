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

test('canceling End Without Confirmed Recovery dismisses the dialog and un-inerts Today even when the re-render is skipped', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(({ key, seed }) => { localStorage.setItem(key, JSON.stringify(seed)); }, { key, seed: seedDocument() });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');

  // Create an open Low Glucose episode through the UI.
  await plusButton(page).click();
  await root(page).getByRole('button', { name: 'Low Glucose', exact: true }).click();
  await root(page).locator('[name=bloodSugar]').fill('53');
  await root(page).locator('[name=mealCarbs]').fill('15');
  await root(page).locator('[data-save-record]').click();
  await expect(page.getByRole('heading', { name: 'Episode Saved' })).toBeVisible();
  await root(page).locator('[data-action="low-done"]').click();
  await expect(root(page).locator('[data-low-dialog]')).toHaveCount(0);
  await expect(root(page).locator('[data-low-glucose-episode]')).toContainText('Open');

  const recordsBefore = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records, key);
  expect(recordsBefore).toHaveLength(1);
  expect(recordsBefore[0].lowGlucoseEpisode.closure).toBeNull();

  // Force one fresh Today render at the top via an external storage
  // update (the status line changes, so it really re-renders). From here
  // the markup renderHome regenerates is byte-identical, so Cancel takes
  // the identical-markup skip path. Click via evaluate below so
  // Playwright does not scroll the button into view and change the
  // nav's scroll anchor in the regenerated markup.
  await page.evaluate(key => {
    window.scrollTo(0, 0);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  }, key);
  await expect(root(page)).toContainText('Newer tracker data was loaded from this device.');
  await rememberPlusButton(page);
  await root(page).locator('[data-action="low-end-episode"]').evaluate(button => button.click());
  await expect(page.getByRole('heading', { name: 'End Without Confirmed Recovery?' })).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll('#lee-lee-diabetes-root > *')]
    .filter(child => !child.hasAttribute('data-low-dialog'))
    .every(child => child.inert))).toBe(true);

  // Cancel: Today's markup is unchanged, so renderHome skips the swap
  // (the + node survives) — the dialog must still dismiss and the
  // background must become interactive again.
  await root(page).locator('[data-low-dialog] [data-action="low-done"]').click();
  await expect(root(page).locator('[data-low-dialog]')).toHaveCount(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('#lee-lee-diabetes-root > *')]
    .some(child => child.inert))).toBe(false);
  expect(await plusButtonPreserved(page)).toBe(true);

  // The active episode is untouched and Today fully works again.
  await expect(root(page).locator('[data-low-glucose-episode]')).toContainText('Open');
  const recordsAfter = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records, key);
  expect(recordsAfter).toEqual(recordsBefore);
  // Focus restore scrolled the nav into its hidden state; back to the
  // top it returns, and the + opens Log Entry with a real click.
  await page.evaluate(() => window.scrollTo(0, 0));
  await plusButton(page).click();
  await expect(root(page).locator('[data-action="toggle-context-panel"]')).toBeVisible();
});
