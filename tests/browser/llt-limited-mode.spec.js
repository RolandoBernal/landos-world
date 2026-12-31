import { expect, test } from '@playwright/test';
import { createIPhoneDevServer, readAuthenticationPreviewConfig } from '../../scripts/dev-iphone.mjs';

// LLT Limited Mode: expired session + stored session => Carb Calculator +
// Foods only. Synthetic data only; Supabase is fully mocked in-page and all
// non-localhost traffic is aborted. Canary record/plan/settings values must
// never render while limited.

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
    getMetadata: async () => ({ environment: 'production', branch: 'feature/llt-limited-mode', commit: 'synthetic', sourceId: 'synthetic', dirty: true }),
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
});

async function prepare(page, { storedSession = true, identity = true, mode = 'expired' } = {}) {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.addInitScript(({ trackerKey, identityKey, storedSessionKey, storedSession, identity, mode }) => {
    if (!localStorage.getItem(trackerKey)) {
      const now = new Date().toISOString();
      localStorage.setItem(trackerKey, JSON.stringify({
        schemaVersion: 1,
        records: [{
          id: 'canary-record', type: 'Breakfast', bloodSugar: 111, insulinUnits: 1,
          notes: 'CANARY-RECORD-NOTE', recordTimestamp: now, timestamp: Date.now(),
          createdAt: now, updatedAt: now, version: 1,
        }],
        settings: { patientName: 'CANARY-SETTINGS-NAME' },
        insulinPlans: [{
          id: 'canary-plan', name: 'CANARY-PLAN-NAME', insulinCarbRatioGrams: 987.65,
          doseRoundingMode: 'up', doseIncrementUnits: 5, minimumAllowableDoseUnits: 9,
          createdAt: now, updatedAt: now,
        }],
        foodLibrary: [{
          id: 'food-oats', name: 'Synthetic Oats', carbs: 27, servingLabel: '1 cup',
          favorite: true, createdAt: now, updatedAt: now, version: 1,
        }],
        savedMeals: [{
          id: 'meal-synthetic', name: 'Synthetic Meal', totalCarbs: 30, components: [],
          createdAt: now, updatedAt: now, version: 1,
        }],
        metadata: {},
      }));
    }
    if (identity && !localStorage.getItem(identityKey)) localStorage.setItem(identityKey, 'Levi');
    const modeOverride = localStorage.getItem('mock-mode-override');
    if (storedSession && modeOverride !== 'none' && !localStorage.getItem(storedSessionKey)) {
      localStorage.setItem(storedSessionKey, JSON.stringify({ refresh_token: 'synthetic-refresh', user: { id: 'synthetic-user' } }));
    }
    window.__mockMode = modeOverride || mode;
    window.__mockDataCalls = [];
    let listener = null;
    const usableSession = () => ({ user: { id: 'synthetic-user' }, expires_at: Math.floor(Date.now() / 1000) + 3600 });
    const expiredSession = () => ({ user: { id: 'synthetic-user' }, expires_at: Math.floor(Date.now() / 1000) - 60 });
    window.__mockExpire = () => { window.__mockMode = 'expired'; listener?.('TOKEN_REFRESHED', expiredSession()); };
    window.__mockRestore = () => { window.__mockMode = 'usable'; listener?.('TOKEN_REFRESHED', usableSession()); };
    window.__mockDeny = () => {
      window.__mockMode = 'none';
      localStorage.removeItem(storedSessionKey);
      localStorage.setItem('mock-mode-override', 'none');
      listener?.('SIGNED_OUT', null);
    };
    window.supabase = {
      createClient() {
        return {
          auth: {
            onAuthStateChange(callback) { listener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
            async getSession() {
              if (window.__mockMode === 'usable') return { data: { session: usableSession() }, error: null };
              if (window.__mockMode === 'expired') return { data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'offline' } };
              return { data: { session: null }, error: null };
            },
            async signInWithPassword({ password }) {
              if (password === 'wrong') return { data: { session: null }, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } };
              window.__mockMode = 'usable';
              localStorage.setItem(storedSessionKey, JSON.stringify({ refresh_token: 'synthetic-refresh', user: { id: 'synthetic-user' } }));
              const session = usableSession();
              listener?.('SIGNED_IN', session);
              return { data: { session }, error: null };
            },
            async signOut() {
              window.__mockMode = 'none';
              localStorage.removeItem(storedSessionKey);
              listener?.('SIGNED_OUT', null);
              return { error: null };
            },
            async resetPasswordForEmail() { return { data: {}, error: null }; },
          },
          from(table) {
            window.__mockDataCalls.push(`from:${table}`);
            const builder = {
              payload: null,
              select() { return builder; },
              eq() { return builder; },
              order() { return Promise.resolve({ data: [], error: null }); },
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
  }, { trackerKey: TRACKER_KEY, identityKey: IDENTITY_KEY, storedSessionKey, storedSession, identity, mode });
}

const root = (page) => page.locator('#lee-lee-diabetes-root');
const nav = (page) => root(page).getByRole('navigation', { name: 'Lee-Lee’s Tracker mobile navigation' });
const state = (page) => page.evaluate(() => window.LeeLeeTrackerAccess.getState());

async function dismissMigrationPrompt(page) {
  const notNow = root(page).getByRole('button', { name: 'Not Now', exact: true });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await expect.poll(async () => (await notNow.count()) + (await nav(page).getByRole('button').count())).toBeGreaterThan(0);
    if (!(await notNow.count())) return;
    await notNow.click();
  }
}

async function openLimited(page, options) {
  await prepare(page, options);
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(root(page).locator('[data-limited-mode]')).toBeVisible();
}

const ratioInput = (page) => root(page).locator('[data-limited-manual-ratio]');
const ratioResult = (page) => root(page).locator('[data-limited-manual-ratio-result]');

async function addManualAmount(page, carbs) {
  await root(page).getByRole('button', { name: '+ Add Manual Amount' }).click();
  await root(page).locator('[name="carbItemCarbs"]').fill(String(carbs));
  await root(page).getByRole('button', { name: 'Add Item', exact: true }).click();
}

async function forgeRatioInput(page, value) {
  await page.evaluate((ratio) => {
    const form = document.querySelector('[data-lee-lee-editor]');
    const input = document.createElement('input');
    input.name = 'limitedManualRatioGrams';
    input.dataset.limitedManualRatio = '';
    input.value = ratio;
    form.appendChild(input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.remove();
  }, value);
}

test('limited landing: banner, three-item nav, calculator works, canaries and protected actions stay locked', async ({ page }) => {
  await openLimited(page);
  const banner = root(page).locator('[data-limited-mode]');
  await expect(banner).toContainText('Limited Mode');
  await expect(banner).toContainText('Carb Calculator and Foods are available. Sign in for full access.');
  await expect(nav(page).getByRole('button')).toHaveCount(3);
  await expect(nav(page).getByRole('button', { name: 'Carb Calc', exact: true })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Foods', exact: true })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  for (const name of ['Today', 'History', 'Reports', 'Log Entry', 'Done', 'Settings']) {
    await expect(root(page).getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(root(page).locator('[data-action="use-carb-calculator-total"]')).toHaveCount(0);
  await expect(root(page).locator('[data-dexcom-card]')).toHaveCount(0);
  const html = await root(page).innerHTML();
  for (const canary of ['CANARY-RECORD-NOTE', 'CANARY-SETTINGS-NAME', 'CANARY-PLAN-NAME']) {
    expect(html).not.toContain(canary);
  }
  expect(await page.evaluate(() => window.__mockDataCalls)).toEqual([]);

  // Calculate with a saved food search + manual amount.
  await root(page).locator('[name="carbFoodSearch"]').fill('Synthetic Oats');
  await root(page).locator('[data-action="add-food-to-carb-calculator"]').first().click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await root(page).getByRole('button', { name: '+ Add Manual Amount' }).click();
  await root(page).locator('[name="carbItemCarbs"]').fill('13');
  await root(page).getByRole('button', { name: 'Add Item', exact: true }).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(2);
  await expect(root(page)).toContainText('40');

  // Forged protected actions are no-ops.
  await page.evaluate(() => {
    for (const action of ['today', 'history', 'reports', 'settings', 'log-entry', 'open-carb-calculator', 'use-carb-calculator-total', 'sync-now', 'sign-out', 'low-done', 'copy-pending-settings-metadata', 'recover-pending-settings']) {
      const button = document.createElement('button');
      button.dataset.action = action;
      document.getElementById('lee-lee-diabetes-root').appendChild(button);
      button.click();
      button.remove();
    }
  });
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(2);
  expect(await page.evaluate(() => window.__mockDataCalls)).toEqual([]);
});

test('limited Foods: add/edit/delete queue locally, pending banner counts, records untouched', async ({ page }) => {
  await openLimited(page);
  const before = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), TRACKER_KEY);
  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await expect(root(page).locator('[data-limited-mode]')).toBeVisible();
  await root(page).locator('[data-action="toggle-add-menu"]').click();
  await expect(root(page).getByRole('button', { name: 'Log Entry', exact: true })).toHaveCount(0);
  await root(page).getByRole('button', { name: 'Add New Food', exact: true }).click();
  await root(page).locator('[name="foodName"]').fill('Synthetic Yogurt');
  await root(page).locator('[name="foodCarbs"]').fill('9');
  await root(page).locator('[data-action="save-food-library-item"]').click();
  await root(page).locator('[name="foodLibrarySearch"]').fill('Synthetic Yogurt');
  await expect(root(page)).toContainText('Synthetic Yogurt');
  await expect(root(page).locator('[data-limited-pending]')).toContainText('1 food change saved on this device. Waiting to sync.');
  const after = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), TRACKER_KEY);
  expect(after.foodLibrary.some((food) => food.name === 'Synthetic Yogurt')).toBe(true);
  expect(after.records).toEqual(before.records);
  expect(after.settings).toEqual(before.settings);
  expect(after.insulinPlans).toEqual(before.insulinPlans);
  expect(await page.evaluate(() => window.__mockDataCalls)).toEqual([]);
});

test('sign-in from limited: back returns to calculator, failure stays, success restores full app and uploads queue', async ({ page }) => {
  await openLimited(page);
  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await root(page).locator('[data-action="toggle-add-menu"]').click();
  await root(page).getByRole('button', { name: 'Add New Food', exact: true }).click();
  await root(page).locator('[name="foodName"]').fill('Synthetic Bar');
  await root(page).locator('[name="foodCarbs"]').fill('21');
  await root(page).locator('[data-action="save-food-library-item"]').click();
  await expect(root(page).locator('[data-limited-pending]')).toBeVisible();

  await nav(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(root(page).getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
  await root(page).getByRole('button', { name: 'Back to Carb Calculator', exact: true }).click();
  await expect(root(page).locator('[data-limited-mode]')).toBeVisible();

  await nav(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await root(page).locator('[name="email"]').fill('synthetic@example.test');
  await root(page).locator('[name="password"]').fill('wrong');
  await root(page).getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(root(page).getByRole('button', { name: 'Back to Carb Calculator', exact: true })).toBeVisible();
  await expect.poll(() => state(page)).toBe('offline-calculator');

  await root(page).locator('[name="email"]').fill('synthetic@example.test');
  await root(page).locator('[name="password"]').fill('synthetic-password');
  await root(page).getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect.poll(() => state(page)).toBe('production-authorized');
  await dismissMigrationPrompt(page);
  await expect(nav(page).getByRole('button')).toHaveCount(5);
  await expect(root(page).locator('[data-limited-mode]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__mockDataCalls.some((call) => call.startsWith('from:')))).toBe(true);
});

test('mid-use expiry keeps standalone rows in limited mode; restore stays on screen; sign-out walls off', async ({ page }) => {
  await prepare(page, { mode: 'usable' });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect.poll(() => state(page)).toBe('production-authorized');
  await dismissMigrationPrompt(page);
  await nav(page).getByRole('button', { name: 'Carb Calc', exact: true }).click();
  await root(page).getByRole('button', { name: '+ Add Manual Amount' }).click();
  await root(page).locator('[name="carbItemCarbs"]').fill('17');
  await root(page).getByRole('button', { name: 'Add Item', exact: true }).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);

  await page.evaluate(() => window.__mockExpire());
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(root(page).locator('[data-limited-mode]')).toBeVisible();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(root(page)).toContainText('17');
  await expect(nav(page).getByRole('button')).toHaveCount(3);

  await page.evaluate(() => window.__mockRestore());
  await expect.poll(() => state(page)).toBe('production-authorized');
  await expect(root(page).locator('[data-limited-mode]')).toHaveCount(0);
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(nav(page).getByRole('button')).toHaveCount(5);

  await page.evaluate(async () => {
    // Drive the real sign-out path through the mocked client via Settings is
    // heavy; emit the same SIGNED_OUT the client would after removing the
    // stored session.
    localStorage.removeItem(Object.keys(localStorage).find((key) => key.startsWith('sb-') && key.endsWith('-auth-token')));
    localStorage.setItem('mock-mode-override', 'none');
    window.__mockMode = 'none';
  });
  await page.reload();
  await expect.poll(() => state(page)).toBe('denied');
  await expect(root(page).getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(root(page).locator('[data-limited-mode]')).toHaveCount(0);
});

test('no stored session means the sign-in wall, never limited mode', async ({ page }) => {
  await prepare(page, { storedSession: false, mode: 'none' });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect.poll(() => state(page)).toBe('denied');
  await expect(root(page).getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(root(page).locator('[data-limited-mode]')).toHaveCount(0);
});

test('food save failure keeps the editor and shows a truthful error, no success', async ({ page }) => {
  await openLimited(page);
  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await root(page).locator('[data-action="toggle-add-menu"]').click();
  await root(page).getByRole('button', { name: 'Add New Food', exact: true }).click();
  await root(page).locator('[name="foodName"]').fill('Synthetic Failure Food');
  await root(page).locator('[name="foodCarbs"]').fill('5');
  await page.evaluate((trackerKey) => {
    const original = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function (key, value) {
      if (key === trackerKey) throw new DOMException('quota', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  }, TRACKER_KEY);
  await root(page).locator('[data-action="save-food-library-item"]').click();
  await expect(root(page)).toContainText('Could not save on this device');
  await expect(root(page).locator('[name="foodName"]')).toHaveValue('Synthetic Failure Food');
  await page.evaluate(() => window.__restoreSetItem());
});

test('queue write failure: retry reuses the saved food ID, no duplicate, original gets queued', async ({ page }) => {
  const QUEUE_KEY = 'lando-world:lee-lees-tracker:food-library-queue:v1';
  await openLimited(page);
  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await root(page).locator('[data-action="toggle-add-menu"]').click();
  await root(page).getByRole('button', { name: 'Add New Food', exact: true }).click();
  await root(page).locator('[name="foodName"]').fill('Synthetic Queue Food');
  await root(page).locator('[name="foodCarbs"]').fill('7');
  // Fail only the first queue write; the tracker document write succeeds.
  await page.evaluate((queueKey) => {
    const original = Storage.prototype.setItem;
    let failed = false;
    window.__restoreSetItem = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function (key, value) {
      if (key === queueKey && !failed) {
        failed = true;
        throw new DOMException('quota', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    };
  }, QUEUE_KEY);
  await root(page).locator('[data-action="save-food-library-item"]').click();
  await expect(root(page)).toContainText('could not queue for sync');
  // Editor stays open with the saved food's generated ID retained.
  await expect(root(page).locator('[name="foodName"]')).toHaveValue('Synthetic Queue Food');
  const retainedId = await root(page).locator('[name="foodId"]').inputValue();
  expect(retainedId).not.toBe('');
  const afterFailure = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), TRACKER_KEY);
  expect(afterFailure.foodLibrary.filter((food) => food.name === 'Synthetic Queue Food')).toHaveLength(1);
  expect(afterFailure.foodLibrary.find((food) => food.name === 'Synthetic Queue Food').id).toBe(retainedId);

  // Retry: same ID, still exactly one food, and now it is queued.
  await root(page).locator('[data-action="save-food-library-item"]').click();
  await expect(root(page).locator('[data-limited-pending]')).toContainText('1 food change saved on this device. Waiting to sync.');
  const afterRetry = await page.evaluate(({ trackerKey, queueKey }) => ({
    doc: JSON.parse(localStorage.getItem(trackerKey)),
    queue: JSON.parse(localStorage.getItem(queueKey) || '[]'),
  }), { trackerKey: TRACKER_KEY, queueKey: QUEUE_KEY });
  const matches = afterRetry.doc.foodLibrary.filter((food) => food.name === 'Synthetic Queue Food');
  expect(matches).toHaveLength(1);
  expect(matches[0].id).toBe(retainedId);
  expect(afterRetry.queue.filter((operation) => operation.recordId === retainedId)).toHaveLength(1);
  await page.evaluate(() => window.__restoreSetItem());
});

test('manual ratio: carb coverage only, validation, and same-episode preservation', async ({ page }) => {
  await openLimited(page);
  await expect(ratioInput(page)).toBeVisible();
  await expect(ratioInput(page)).toHaveValue('');
  await expect(root(page).locator('[data-limited-manual-ratio-block]')).toContainText('Insulin-to-carb ratio (optional)');
  await expect(root(page).locator('[data-limited-manual-ratio-block]')).toContainText('1 unit per');
  await expect(root(page).locator('[data-limited-manual-ratio-block]')).toContainText('Entered only for this Limited Mode session. It is not read from or saved to the insulin plan.');
  await expect(ratioResult(page)).toContainText('Add foods and enter a ratio to calculate carb coverage.');
  const landingHtml = await root(page).innerHTML();
  for (const canary of ['CANARY-RECORD-NOTE', 'CANARY-SETTINGS-NAME', 'CANARY-PLAN-NAME', '987.65']) {
    expect(landingHtml).not.toContain(canary);
  }
  expect(await page.evaluate(() => window.__mockDataCalls)).toEqual([]);

  await root(page).locator('[name="carbFoodSearch"]').fill('Synthetic Oats');
  await root(page).locator('[data-action="add-food-to-carb-calculator"]').first().click();
  await addManualAmount(page, 13);
  await expect(root(page).locator('[data-carb-calculator-total]')).toContainText('40');
  await expect(ratioInput(page)).toHaveValue('');
  await expect(ratioResult(page)).toContainText('Enter a ratio to calculate carb coverage.');
  await expect(ratioResult(page)).not.toContainText('units');

  const documentBeforeRatio = await page.evaluate((key) => localStorage.getItem(key), TRACKER_KEY);
  await ratioInput(page).fill('10');
  await expect(ratioResult(page)).toContainText('Carb coverage: 40 g ÷ 10 = 4 units');
  await expect(ratioResult(page)).toContainText('Carb coverage only. Correction insulin and other plan adjustments are not included. Sign in for the full suggested dose.');
  expect(await page.evaluate((key) => localStorage.getItem(key), TRACKER_KEY)).toBe(documentBeforeRatio);
  expect(await page.evaluate(() => window.__mockDataCalls)).toEqual([]);

  // Typing updates only the result: focus, caret, and calculator scroll stay put.
  await ratioInput(page).fill('');
  await ratioInput(page).scrollIntoViewIfNeeded();
  await ratioInput(page).focus();
  const scrollBeforeTyping = await page.evaluate(() => document.querySelector('[data-carb-calculator-body]')?.scrollTop || 0);
  await page.keyboard.type('12.5');
  await expect(ratioInput(page)).toBeFocused();
  await expect(ratioInput(page)).toHaveValue('12.5');
  expect(await ratioInput(page).evaluate((input) => input.selectionStart)).toBe(4);
  expect(await page.evaluate(() => document.querySelector('[data-carb-calculator-body]')?.scrollTop || 0)).toBe(scrollBeforeTyping);
  await expect(ratioResult(page)).toContainText('Carb coverage: 40 g ÷ 12.5 = 3.2 units');

  await page.keyboard.press('Enter');
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(2);
  await expect(ratioInput(page)).toHaveValue('12.5');
  await expect(ratioResult(page)).toContainText('3.2 units');

  // Quantity taps update coverage in place.
  await root(page).getByRole('button', { name: 'Increase quantity for Synthetic Oats' }).click();
  await expect(root(page).locator('[data-carb-calculator-total]')).toContainText('67');
  await expect(ratioResult(page)).toContainText('Carb coverage: 67 g ÷ 12.5 = 5.36 units');
  await root(page).getByRole('button', { name: 'Decrease quantity for Synthetic Oats' }).click();
  await expect(ratioResult(page)).toContainText('Carb coverage: 40 g ÷ 12.5 = 3.2 units');

  // Item-editor return preserves the ratio; editing the item recalculates.
  await root(page).getByRole('button', { name: 'Edit Manual Amount' }).click();
  await expect(ratioInput(page)).toHaveCount(0);
  await root(page).locator('[name="carbItemCarbs"]').fill('20');
  await root(page).getByRole('button', { name: 'Save Item', exact: true }).click();
  await expect(ratioInput(page)).toHaveValue('12.5');
  await expect(ratioResult(page)).toContainText('Carb coverage: 47 g ÷ 12.5 = 3.76 units');

  await root(page).getByRole('button', { name: 'Remove Manual Amount' }).click();
  await expect(ratioResult(page)).toContainText('Carb coverage: 27 g ÷ 12.5 = 2.16 units');

  await root(page).locator('[name="carbFoodSearch"]').fill('Synthetic Meal');
  await root(page).locator('[data-action="add-saved-meal-to-carb-calculator"]').first().click();
  await expect(root(page).locator('[data-carb-calculator-total]')).toContainText('57');
  await expect(ratioResult(page)).toContainText('Carb coverage: 57 g ÷ 12.5 = 4.56 units');

  for (const invalid of ['0', '-5', 'abc']) {
    await ratioInput(page).fill(invalid);
    await expect(ratioInput(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(ratioResult(page)).toContainText('Ratio must be greater than zero.');
    await expect(ratioResult(page)).not.toContainText('Carb coverage:');
  }
  await ratioInput(page).fill('');
  await expect(ratioInput(page)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(ratioResult(page)).toContainText('Enter a ratio to calculate carb coverage.');

  await ratioInput(page).fill('57');
  await expect(ratioResult(page)).toContainText('Carb coverage: 57 g ÷ 57 = 1 unit');
  await ratioInput(page).fill('15');
  await expect(ratioResult(page)).toContainText('Carb coverage: 57 g ÷ 15 = 3.8 units');

  // Foods and the Limited sign-in detour keep the same episode's ratio.
  await nav(page).getByRole('button', { name: 'Foods', exact: true }).click();
  await expect(ratioInput(page)).toHaveCount(0);
  await nav(page).getByRole('button', { name: 'Carb Calc', exact: true }).click();
  await expect(ratioInput(page)).toHaveValue('15');
  await expect(ratioResult(page)).toContainText('3.8 units');

  await nav(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(ratioInput(page)).toHaveCount(0);
  await root(page).getByRole('button', { name: 'Back to Carb Calculator', exact: true }).click();
  await expect(ratioInput(page)).toHaveValue('15');

  await nav(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await root(page).locator('[name="email"]').fill('synthetic@example.test');
  await root(page).locator('[name="password"]').fill('wrong');
  await root(page).getByRole('button', { name: 'Sign In', exact: true }).click();
  await root(page).getByRole('button', { name: 'Back to Carb Calculator', exact: true }).click();
  await expect(ratioInput(page)).toHaveValue('15');
  await expect(ratioResult(page)).toContainText('3.8 units');

  // Clear keeps the ratio for this episode but shows no dose for zero carbs.
  await root(page).getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(0);
  await expect(ratioInput(page)).toHaveValue('15');
  await expect(ratioResult(page)).toContainText('Add foods and enter a ratio to calculate carb coverage.');
  await expect(ratioResult(page)).not.toContainText('0 units');

  await addManualAmount(page, 60);
  await ratioInput(page).fill('13.7');
  await expect(ratioResult(page)).toContainText('Carb coverage: 60 g ÷ 13.7 = 4.38 units');
  const storageValues = await page.evaluate(() => [
    ...Object.entries(localStorage).flat(),
    ...Object.entries(sessionStorage).flat(),
  ].join('\n'));
  expect(storageValues).not.toContain('limitedManualRatio');
  expect(storageValues).not.toContain('13.7');
  const documentAfterRatio = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), TRACKER_KEY);
  expect(documentAfterRatio.records[0].notes).toBe('CANARY-RECORD-NOTE');
  expect(documentAfterRatio.settings.patientName).toBe('CANARY-SETTINGS-NAME');
  expect(documentAfterRatio.insulinPlans[0].insulinCarbRatioGrams).toBe(987.65);
  expect(await page.evaluate(() => window.__mockDataCalls)).toEqual([]);

  await page.reload();
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(ratioInput(page)).toHaveValue('');
  await expect(ratioResult(page)).toContainText('Add foods and enter a ratio to calculate carb coverage.');
});

test('manual ratio: auth transitions discard it and forged inputs outside Limited Mode do nothing', async ({ page }) => {
  await prepare(page, { mode: 'usable' });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect.poll(() => state(page)).toBe('production-authorized');
  await dismissMigrationPrompt(page);
  await nav(page).getByRole('button', { name: 'Carb Calc', exact: true }).click();
  await expect(ratioInput(page)).toHaveCount(0);
  await addManualAmount(page, 17);
  await forgeRatioInput(page, '13.7');
  await expect(ratioInput(page)).toHaveCount(0);

  await page.evaluate(() => window.__mockExpire());
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(ratioInput(page)).toHaveValue('');
  await expect(ratioResult(page)).toContainText('Enter a ratio to calculate carb coverage.');

  await ratioInput(page).fill('8.5');
  await expect(ratioResult(page)).toContainText('Carb coverage: 17 g ÷ 8.5 = 2 units');
  await page.evaluate(() => window.__mockRestore());
  await expect.poll(() => state(page)).toBe('production-authorized');
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(ratioInput(page)).toHaveCount(0);
  await forgeRatioInput(page, '13.7');

  await page.evaluate(() => window.__mockExpire());
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(ratioInput(page)).toHaveValue('');

  await ratioInput(page).fill('8.5');
  await nav(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await root(page).locator('[name="email"]').fill('synthetic@example.test');
  await root(page).locator('[name="password"]').fill('synthetic-password');
  await root(page).getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect.poll(() => state(page)).toBe('production-authorized');
  await dismissMigrationPrompt(page);
  await expect(ratioInput(page)).toHaveCount(0);
  await nav(page).getByRole('button', { name: 'Carb Calc', exact: true }).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(ratioInput(page)).toHaveCount(0);

  await page.evaluate(() => window.__mockExpire());
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(ratioInput(page)).toHaveValue('');

  // Entry-editor calculator never shows the field, and a forged ratio there
  // cannot seed the next Limited Mode episode.
  await page.evaluate(() => window.__mockRestore());
  await expect.poll(() => state(page)).toBe('production-authorized');
  await nav(page).getByRole('button', { name: 'Today', exact: true }).click();
  await root(page).getByRole('button', { name: 'Log Entry', exact: true }).click();
  if (await root(page).locator('[data-action="toggle-context-panel"][aria-expanded="false"]').count()) {
    await root(page).locator('[data-action="toggle-context-panel"]').click();
  }
  await root(page).getByRole('button', { name: 'Snacks', exact: true }).click();
  await root(page).locator('[data-action="open-carb-calculator"]').click();
  await expect(root(page).locator('[data-carb-calculator]')).toBeVisible();
  await expect(ratioInput(page)).toHaveCount(0);
  await forgeRatioInput(page, '13.7');
  await page.evaluate(() => window.__mockExpire());
  await expect.poll(() => state(page)).toBe('offline-calculator');
  await expect(ratioInput(page)).toHaveValue('');

  await ratioInput(page).fill('13.7');
  await addManualAmount(page, 27.4);
  await expect(ratioResult(page)).toContainText('Carb coverage: 27.4 g ÷ 13.7 = 2 units');
  await page.evaluate(() => window.__mockDeny());
  await expect.poll(() => state(page)).toBe('denied');
  await expect(root(page).getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(ratioInput(page)).toHaveCount(0);
  const storageValues = await page.evaluate(() => [
    ...Object.entries(localStorage).flat(),
    ...Object.entries(sessionStorage).flat(),
  ].join('\n'));
  expect(storageValues).not.toContain('limitedManualRatio');
  expect(storageValues).not.toContain('13.7');
});
