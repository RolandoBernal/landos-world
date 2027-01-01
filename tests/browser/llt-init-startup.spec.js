import { expect, test } from '@playwright/test';
import { createIPhoneDevServer, readAuthenticationPreviewConfig } from '../../scripts/dev-iphone.mjs';

// LLT startup: a usable session must render and wire the tracker even while
// startup reconciliation is still hanging (offline/slow network). Synthetic
// data only; Supabase is fully mocked in-page and all non-localhost traffic
// is aborted. The first records reconcile is held open with a deferred
// promise until the test releases it.

let server;
let baseURL;
let storedSessionKey;
const TRACKER_KEY = 'lando-world:lee-lees-tracker:v1';
const IDENTITY_KEY = 'lando-world:lee-lees-tracker:device-identity:v1';

test.beforeAll(async () => {
  const authOrigin = await readAuthenticationPreviewConfig();
  storedSessionKey = `sb-${new URL(authOrigin).hostname.split('.')[0]}-auth-token`;
  server = createIPhoneDevServer({
    bindAddress: { address: '127.0.0.1', netmask: '255.0.0.0' },
    getMetadata: async () => ({ environment: 'production', branch: 'fix/llt-init-listener-order', commit: 'synthetic', sourceId: 'synthetic', dirty: true }),
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
});

async function prepare(page, { mode = 'usable', storedSession = true } = {}) {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.addInitScript(({ trackerKey, identityKey, storedSessionKey, storedSession, mode }) => {
    const now = new Date().toISOString();
    localStorage.setItem(trackerKey, JSON.stringify({
      schemaVersion: 1,
      records: [],
      settings: {},
      insulinPlans: [],
      foodLibrary: [{
        id: 'food-oats', name: 'Synthetic Oats', carbs: 27, servingLabel: '1 cup',
        favorite: true, createdAt: now, updatedAt: now, version: 1,
      }],
      savedMeals: [],
      metadata: {},
    }));
    localStorage.setItem(identityKey, 'Levi');
    if (storedSession) {
      localStorage.setItem(storedSessionKey, JSON.stringify({ refresh_token: 'synthetic-refresh', user: { id: 'synthetic-user' } }));
    }
    window.__mockMode = mode;
    window.__mockDataCalls = [];
    window.__reconcileHeld = false;
    window.__reconcileReleased = false;
    let releaseReconcile;
    window.__holdPromise = new Promise((resolve) => { releaseReconcile = resolve; });
    window.__releaseReconcile = () => {
      window.__reconcileReleased = true;
      releaseReconcile({ data: [], error: null });
    };
    const usableSession = () => ({ user: { id: 'synthetic-user' }, expires_at: Math.floor(Date.now() / 1000) + 3600 });
    window.supabase = {
      createClient() {
        return {
          auth: {
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async getSession() {
              if (window.__mockMode === 'usable') return { data: { session: usableSession() }, error: null };
              if (window.__mockMode === 'expired') return { data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'offline' } };
              return { data: { session: null }, error: null };
            },
            async signInWithPassword() { return { data: { session: usableSession() }, error: null }; },
            async signOut() { return { error: null }; },
            async resetPasswordForEmail() { return { data: {}, error: null }; },
          },
          from(table) {
            window.__mockDataCalls.push(`from:${table}`);
            const builder = {
              payload: null,
              select() { return builder; },
              eq() { return builder; },
              order() {
                // Hold only the first startup reconcile open; everything
                // after the release resolves empty like the limited mock.
                if (!window.__reconcileHeld) {
                  window.__reconcileHeld = true;
                  return window.__holdPromise;
                }
                return Promise.resolve({ data: [], error: null });
              },
              insert(payload) { builder.payload = payload; return builder; },
              upsert(payload) { builder.payload = payload; return builder; },
              single() { return Promise.resolve({ data: { ...builder.payload, version: builder.payload?.version || 1 }, error: null }); },
              maybeSingle() { return Promise.resolve({ data: null, error: null }); },
            };
            return builder;
          },
          rpc(name) { window.__mockDataCalls.push(`rpc:${name}`); return Promise.resolve({ data: null, error: null }); },
          channel(name) {
            window.__mockDataCalls.push(`channel:${name}`);
            return { on() { return this; }, subscribe(callback) { callback?.('SUBSCRIBED'); return this; }, unsubscribe() {} };
          },
          removeChannel() {},
        };
      },
    };
  }, { trackerKey: TRACKER_KEY, identityKey: IDENTITY_KEY, storedSessionKey, storedSession, mode });
}

const root = (page) => page.locator('#lee-lee-diabetes-root');
const nav = (page) => root(page).getByRole('navigation', { name: 'Lee-Lee’s Tracker mobile navigation' });
const state = (page) => page.evaluate(() => window.LeeLeeTrackerAccess.getState());

test('usable session: Today renders and tabs work while startup reconciliation hangs', async ({ page }) => {
  await prepare(page, { mode: 'usable' });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);

  // Session is known and the first reconcile is held open.
  await expect.poll(() => page.evaluate(() => window.__reconcileHeld)).toBe(true);
  await expect.poll(() => state(page)).toBe('production-authorized');

  // Authorized Today renders instead of sticking on Checking access.
  await expect(root(page).locator('[data-access-gate]')).toHaveCount(0);
  await expect(nav(page).getByRole('button', { name: 'Today', exact: true })).toBeVisible();
  await expect(nav(page).getByRole('button')).toHaveCount(5);
  expect(await page.evaluate(() => window.__reconcileReleased)).toBe(false);

  // Bottom tabs navigate before reconciliation settles.
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  await expect(root(page).getByRole('heading', { name: /History/ }).first()).toBeVisible();

  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await expect(root(page)).toContainText('Synthetic Oats');

  await nav(page).getByRole('button', { name: 'Carb Calc', exact: true }).click();
  await expect(root(page).locator('[name="carbFoodSearch"]')).toBeVisible();

  await nav(page).getByRole('button', { name: 'Today', exact: true }).click();
  await expect(nav(page).getByRole('button', { name: 'Today', exact: true })).toBeVisible();

  // Settings gear opens and closes; tabs still work after close.
  const gear = page.locator('#lee_lee_settings_toggle');
  await expect(gear).toBeVisible();
  await gear.click();
  await expect(root(page)).toContainText('Settings');
  await gear.click();
  await nav(page).getByRole('button', { name: 'History', exact: true }).click();
  await expect(root(page).getByRole('heading', { name: /History/ }).first()).toBeVisible();
  expect(await page.evaluate(() => window.__reconcileReleased)).toBe(false);

  // Release reconciliation: startup completes without yanking the user off
  // History or breaking navigation.
  await page.evaluate(() => window.__releaseReconcile());
  await expect.poll(() => page.evaluate(() => window.__mockDataCalls.filter((call) => call.startsWith('from:')).length)).toBeGreaterThan(1);
  await page.waitForTimeout(300);
  await expect(root(page).getByRole('heading', { name: /History/ }).first()).toBeVisible();
  await expect.poll(() => state(page)).toBe('production-authorized');
  await nav(page).getByRole('button', { name: 'Today', exact: true }).click();
  await expect(nav(page).getByRole('button', { name: 'Today', exact: true })).toBeVisible();
});

test('expired stored session still lands in Limited Mode at startup', async ({ page }) => {
  await prepare(page, { mode: 'expired' });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(root(page).locator('[data-limited-mode]')).toBeVisible();
  await expect(nav(page).getByRole('button')).toHaveCount(3);
  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await expect(root(page)).toContainText('Synthetic Oats');
});

test('no stored session still lands on the sign-in wall at startup', async ({ page }) => {
  await prepare(page, { mode: 'none', storedSession: false });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect.poll(() => state(page)).toBe('denied');
  await expect(root(page).getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(root(page).locator('[data-limited-mode]')).toHaveCount(0);
});
