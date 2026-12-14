import { expect, test } from '@playwright/test';
import { createIPhoneDevServer } from '../../scripts/dev-iphone.mjs';

let server;
let baseURL;
test.beforeAll(async () => {
  server = createIPhoneDevServer({ bindAddress: { address: '127.0.0.1', netmask: '255.0.0.0' }, getMetadata: async () => ({ environment: 'local-device', appVersion: '1.0.0', branch: 'fix/home-grid-scroll-jump', commit: 'test', commitFull: 'test', dirty: true, sourceId: 'launcher-cold-open-scroll-test' }) });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server?.listening) await new Promise(resolve => server.close(resolve)); });

// On a cold open the launcher paints before Lee-Lee's Tracker finishes
// initializing: production initialize() awaits the Supabase module, the
// stored session, and reconciliation. Hold that promise here (same
// createRepository harness as llt-history-reports-scroll.spec.js) so the
// reader can scroll the home grid first, exactly as on device.
async function holdTrackerInit(page) {
  await page.addInitScript(() => {
    let api;
    Object.defineProperty(window, 'LeeLeeTrackerSync', {
      configurable: true,
      get: () => api,
      set(value) {
        api = { ...value, createRepository(options) {
          const repository = value.createRepository(options);
          return { ...repository, initialize() {
            return new Promise((resolve) => {
              window.releaseTrackerInit = async () => resolve(await repository.initialize());
            });
          } };
        } };
      },
    });
  });
}

test('cold-open home grid keeps its scroll position when the tracker finishes initializing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort());
  await holdTrackerInit(page);
  await page.goto(`${baseURL}/#/`);
  await expect(page.locator('#lando-launcher .clock_utility_card').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.releaseTrackerInit)).toBe('function');

  // Scroll toward a card below the fold while the tracker is still
  // initializing in its hidden view.
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(150);
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(400);

  await page.evaluate(() => window.releaseTrackerInit());
  // The tracker really did render Today (in the hidden view) after release.
  await expect(page.locator('#lee-lee-diabetes-root')).toContainText('Today’s Activity');
  await page.waitForTimeout(300);

  const after = await page.evaluate(() => window.scrollY);
  expect(Math.abs(after - before)).toBeLessThanOrEqual(2);

  // Entering the tracker afterwards still starts at the top.
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lee-lees-tracker-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
