import { test, expect } from '@playwright/test';
import assert from 'node:assert/strict';

// LWVD Automatic Allowance against a mocked Supabase (same fake as
// lwvd-family-sharing.spec.js): deterministic allowance-YYYY-MM-DD
// deposits, parent controls, kid locks, onboarding validation.
// Dates are relative to today so payday is always due when seeded so.

const USER = 'family-user';
const LEGACY_KEY = 'lando-world:lwvd:v1';
const FAMILY_KEY = 'lando-world:lwvd:family:v1';

const STUB = `(() => {
  const clone = v => JSON.parse(JSON.stringify(v));
  const loadDb = () => JSON.parse(localStorage.getItem('fake-lwvd-db') || '{"lwvd_profiles":[],"lwvd_transactions":[],"lwvd_goals":[]}');
  const saveDb = db => localStorage.setItem('fake-lwvd-db', JSON.stringify(db));
  window.__ensureCalls = 0;
  const client = {
    auth: {
      async getSession() {
        const id = localStorage.getItem('fake-lwvd-session');
        return { data: { session: id ? { user: { id }, expires_at: Math.floor(Date.now() / 1000) + 3600 } : null }, error: null };
      },
      async refreshSession() { return this.getSession(); },
      async signOut() { localStorage.removeItem('fake-lwvd-session'); return { error: null }; },
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
    },
    from(table) {
      return {
        select() {
          const filters = []; let orderColumn = null; let range = null;
          const query = {
            eq(c, v) { filters.push([c, v]); return query; },
            order(c) { orderColumn = c; return query; },
            range(f, t) { range = [f, t]; return query; },
            then(resolve, reject) {
              let rows = loadDb()[table].filter(r => filters.every(([c, v]) => r[c] === v)).map(clone);
              if (orderColumn) rows.sort((a, b) => String(a[orderColumn]).localeCompare(String(b[orderColumn])));
              if (range) rows = rows.slice(range[0], range[1] + 1);
              return Promise.resolve({ data: rows.slice(0, 1000), error: null }).then(resolve, reject);
            },
          };
          return query;
        },
        async insert(row) {
          const db = loadDb();
          const duplicate = db[table].some(r => r.user_id === row.user_id && r.profile_key === row.profile_key &&
            (table === 'lwvd_profiles' || r.id === row.id));
          if (duplicate) return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          db[table].push(clone(row)); saveDb(db);
          return { data: null, error: null };
        },
      };
    },
    async rpc(name, params) {
      const table = name.includes('_profile_') ? 'lwvd_profiles'
        : name.includes('_transaction_') ? 'lwvd_transactions' : 'lwvd_goals';
      const db = loadDb();
      const row = db[table].find(r => r.user_id === '${USER}' && r.profile_key === params.p_profile_key &&
        (table === 'lwvd_profiles' || r.id === params.p_id));
      if (!row || row.version !== params.p_expected_version) return { data: null, error: null };
      for (const [k, v] of Object.entries(params)) {
        if (k.startsWith('p_') && !['p_profile_key', 'p_expected_version', 'p_id'].includes(k)) row[k.slice(2)] = v;
      }
      row.version += 1; saveDb(db);
      return { data: clone(row), error: null };
    },
    channel(name) {
      const channel = { name, on() { return channel; }, subscribe() { return channel; } };
      return channel;
    },
    removeChannel() {},
  };
  window.__fakeDb = loadDb;
  globalThis.LandoSupabaseClient = {
    getConfig: () => ({ url: 'https://fake.supabase.co', publishableKey: 'fake-key', configured: true }),
    ensureClient: async () => { window.__ensureCalls += 1; return client; },
  };
})();`;

const day = offset => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const longDay = value => new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC',
}).format(new Date(`${value}T12:00:00.000Z`));
const weekday = value => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
  .format(new Date(`${value}T12:00:00.000Z`));

const localBlob = (overrides = {}) => ({
  onboarded: true, firstName: 'Levi', balanceCents: 5000,
  payday: day(-7), frequency: 'weekly',
  allowanceAmountCents: 1500, allowanceEnabled: true, allowanceStartsOn: day(-7),
  transactions: [], goals: [],
  ...overrides,
});
const profileRow = (profileKey, overrides = {}) => ({
  user_id: USER, profile_key: profileKey,
  first_name: profileKey === 'levi' ? 'Levi' : 'Violet',
  starting_balance_cents: 5000, payday: day(0), frequency: 'weekly',
  allowance_amount_cents: 1500, allowance_enabled: true, allowance_starts_on: day(0),
  version: 1, entered_by: 'Rolando', last_edited_by: 'Rolando',
  deleted_at: null, deleted_by: null,
  ...overrides,
});
const familyDoc = role => ({
  schemaVersion: 1, enabled: true, role, activeAccountId: USER,
  accounts: {
    [USER]: {
      profiles: { levi: null, violet: null }, queue: [], conflicts: [],
      migration: null, backup: null,
      moneyProgress: { levi: null, violet: null },
      lastSyncedAt: null, needsReconcile: true,
    },
  },
});

async function openLwvd(page, { legacy = null, db = null, doc = null, theme = 'light' } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/js/landos-world-supabase-client.js*', route =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.addInitScript(({ legacy, db, doc, theme, LEGACY_KEY, FAMILY_KEY }) => {
    localStorage.setItem('landos_world_appearance_preference_v1', theme);
    if (sessionStorage.getItem('lwvd-allowance-seeded')) return;
    sessionStorage.setItem('lwvd-allowance-seeded', 'yes');
    if (legacy) localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy));
    if (db) localStorage.setItem('fake-lwvd-db', JSON.stringify(db));
    localStorage.setItem('fake-lwvd-session', 'family-user');
    if (doc) localStorage.setItem(FAMILY_KEY, JSON.stringify(doc));
    localStorage.setItem('lando-world:lwvd:family-ui:v1',
      JSON.stringify({ activeProfile: 'levi', parentIdentity: 'Rolando', legacyHandled: {} }));
  }, { legacy, db, doc, theme, LEGACY_KEY, FAMILY_KEY });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/violet-dineros');
  return errors;
}
const savedLocal = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), LEGACY_KEY);

test('local-only: catch-up posts on open, card names the total, Home shows next allowance', async ({ page }, testInfo) => {
  const errors = await openLwvd(page, { legacy: localBlob() });
  await expect(page.locator('#notice')).toContainText('2 allowances added: $30.00');
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.screenshot({ path: testInfo.outputPath('success-card.png') });
  await expect(page.locator('.balance')).toContainText('$80.00');
  await expect(page.locator('.payday-card')).toContainText('Next allowance');
  await expect(page.locator('.payday-card')).toContainText('$15.00');
  await expect(page.locator('.payday-card')).toContainText(longDay(day(7)));
  const saved = await savedLocal(page);
  assert.deepEqual(saved.transactions.map(t => t.id), [`allowance-${day(-7)}`, `allowance-${day(0)}`]);
  assert.equal(saved.transactions[0].createdAt, `${day(-7)}T12:00:00.000Z`);

  await expect(page.locator('#notice')).toBeEmpty({ timeout: 5000 });
  await page.screenshot({ path: testInfo.outputPath('home-next-allowance.png') });
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await expect(page.locator('.transaction-row')).toHaveCount(2);
  await expect(page.locator('.transaction-row').first()).toContainText('Money In · Allowance · Automatic');
  await page.screenshot({ path: testInfo.outputPath('activity.png'), fullPage: true });
  await page.locator('.transaction-row').first().click();
  await expect(page.locator('.details-centered')).toContainText(`Added automatically for payday ${longDay(day(0))}.`);
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

  // Local-only delete is a hard delete: the confirmation warns it will
  // be added again, and reopening re-posts exactly that one period.
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#transaction-sheet')).toContainText(
    'This allowance will be added again next time you open Violet Dineros, because automatic allowance is on.');
  await page.locator('#confirm-delete').click();
  await expect(page.locator('#notice')).toContainText('Transaction deleted.');
  await page.reload();
  await expect(page.locator('#notice')).toContainText('Allowance added: $15.00');
  assert.equal((await savedLocal(page)).transactions.length, 2);
  assert.deepEqual(errors, []);
});

for (const theme of ['light', 'dark']) {
  test(`${theme}: Settings switch is part of the form — Cancel cancels, Save applies`, async ({ page }, testInfo) => {
    const payday = day(3);
    const errors = await openLwvd(page, {
      theme,
      legacy: localBlob({
        payday, allowanceAmountCents: null, allowanceEnabled: false, allowanceStartsOn: '',
      }),
    });
    await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
    await page.locator('#settings').click();
    const toggle = page.getByRole('switch', { name: 'Automatic Allowance' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#allowance-summary')).toContainText('Automatic allowance is off.');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#allowance-summary')).toContainText('Add an allowance amount');
    // Saving without an amount is an inline error, never a silent no-op.
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.locator('.settings-panel .error')).toContainText('Add an allowance amount');
    await page.locator('#allowance-amount').fill('15');
    await expect(page.locator('#allowance-summary')).toContainText(
      `You get $15.00 every ${weekday(payday)}. First automatic allowance: ${longDay(payday)}.`);
    await page.screenshot({ path: testInfo.outputPath(`${theme}-settings-on.png`), fullPage: true });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    let saved = await savedLocal(page);
    assert.equal(saved.allowanceEnabled, false, 'Cancel discards the switch');
    assert.equal(saved.allowanceAmountCents, null);

    await page.locator('#settings').click();
    await toggle.click();
    await page.locator('#allowance-amount').fill('15');
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.locator('.payday-card')).toContainText('Next allowance');
    saved = await savedLocal(page);
    assert.equal(saved.allowanceEnabled, true);
    assert.equal(saved.allowanceAmountCents, 1500);
    assert.equal(saved.allowanceStartsOn, payday, 'first deposit is the next payday, not setup day');
    assert.deepEqual(errors, []);
  });
}

test('onboarding: amount requires payday and how often; blank amount stays off', async ({ page }, testInfo) => {
  const errors = await openLwvd(page);
  await page.locator('#name').fill('Levi');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#balance').fill('50');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: 'Next Payday' }).waitFor();
  await page.locator('#allowance-amount').fill('15');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.welcome .error')).toContainText(
    'Add a payday and how often to turn on automatic allowance, or clear the amount.');
  await expect(page.getByRole('heading', { name: 'Next Payday' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('onboarding-error.png'), fullPage: true });

  const payday = day(3);
  await page.locator('#payday').fill(payday);
  await page.locator('#onboarding-frequency').click();
  await page.locator('#onboarding-frequency-options button').filter({ hasText: 'Weekly' }).click();
  await expect(page.locator('#allowance-onboarding-hint')).toContainText(`starting ${longDay(payday)}`);
  await page.screenshot({ path: testInfo.outputPath('onboarding-step3.png'), fullPage: true });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Go to My Dashboard' }).click();
  await expect(page.locator('.payday-card')).toContainText('Next allowance');
  const saved = await savedLocal(page);
  assert.equal(saved.allowanceEnabled, true);
  assert.equal(saved.allowanceAmountCents, 1500);
  assert.equal(saved.allowanceStartsOn, payday);
  assert.equal(saved.frequency, 'weekly');
  assert.deepEqual(errors, []);
});

test('onboarding: $0 amount errors, blank amount with schedule saves off, skip skips all', async ({ page }) => {
  const errors = await openLwvd(page);
  await page.locator('#name').fill('Violet');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#balance').fill('20');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#payday').fill(day(3));
  await page.locator('#onboarding-frequency').click();
  await page.locator('#onboarding-frequency-options button').filter({ hasText: 'Weekly' }).click();
  await page.locator('#allowance-amount').fill('0');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.welcome .error')).toContainText('greater than zero');
  await page.locator('#allowance-amount').fill('');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Go to My Dashboard' }).click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  const saved = await savedLocal(page);
  assert.equal(saved.allowanceEnabled, false);
  assert.equal(saved.allowanceAmountCents, null);
  assert.equal(saved.frequency, 'weekly', 'payday/frequency still save for the daily guide');
  assert.deepEqual(errors, []);
});

test('parent phone posts for both kids with one card, one line each', async ({ page }, testInfo) => {
  const db = {
    lwvd_profiles: [
      profileRow('levi'),
      profileRow('violet', { allowance_amount_cents: 1000 }),
    ],
    lwvd_transactions: [],
    lwvd_goals: [],
  };
  const errors = await openLwvd(page, { db, doc: familyDoc('parent') });
  await expect(page.locator('#notice')).toContainText('Levi’s allowance added: $15.00');
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('#notice')).toContainText('Violet’s allowance added: $10.00');
  await page.screenshot({ path: testInfo.outputPath('parent-both-kids-card.png') });
  await expect.poll(async () =>
    (await page.evaluate(() => window.__fakeDb())).lwvd_transactions.length).toBe(2);
  const rows = (await page.evaluate(() => window.__fakeDb())).lwvd_transactions;
  assert.deepEqual(rows.map(r => `${r.profile_key}:${r.id}`).sort(),
    [`levi:allowance-${day(0)}`, `violet:allowance-${day(0)}`]);

  // Parent Settings for Levi: switch on, amount, next date shown.
  await page.locator('#settings').click();
  await expect(page.getByRole('switch', { name: 'Automatic Allowance' }))
    .toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#allowance-amount')).toHaveValue('15.00');
  await expect(page.locator('#allowance-summary')).toContainText(
    `Levi gets $15.00 every ${weekday(day(0))}. Next: ${longDay(day(7))}.`);
  await page.screenshot({ path: testInfo.outputPath('parent-settings.png'), fullPage: true });
  assert.deepEqual(errors, []);
});

test('kid phone: allowance and schedule are read-only, deposit cannot be edited or deleted', async ({ page }, testInfo) => {
  const depositDay = day(-7);
  const db = {
    lwvd_profiles: [profileRow('levi', {
      payday: depositDay, allowance_starts_on: depositDay,
    })],
    lwvd_transactions: [{
      user_id: USER, profile_key: 'levi', id: `allowance-${depositDay}`,
      type: 'income', amount_cents: 1500, label: 'Allowance', description: '',
      recorded_at: `${depositDay}T12:00:00.000Z`, version: 1,
      entered_by: 'Rolando', last_edited_by: 'Rolando', deleted_at: null, deleted_by: null,
    }],
    lwvd_goals: [],
  };
  const errors = await openLwvd(page, { db, doc: familyDoc('levi') });
  // Today's payday posts on the kid phone too (whichever phone opens first).
  await expect(page.locator('#notice')).toContainText('Allowance added: $15.00');
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('#notice')).toBeEmpty({ timeout: 5000 });
  await page.locator('#settings').click();
  await expect(page.locator('.allowance-readonly')).toContainText(`$15.00 every ${weekday(depositDay)}`);
  await expect(page.locator('.allowance-readonly')).toContainText('Mom and Dad set your allowance.');
  await expect(page.getByRole('switch', { name: 'Automatic Allowance' })).toHaveCount(0);
  await expect(page.locator('#payday')).toHaveCount(0);
  await expect(page.locator('#frequency')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('kid-settings-locked.png'), fullPage: true });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.locator('.transaction-row').first().click();
  await expect(page.locator('.details-centered')).toContainText('Mom and Dad set your allowance.');
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('kid-deposit-detail.png'), fullPage: true });
  assert.deepEqual(errors, []);
});

test('kid phone with allowance off: no section, payday stays editable', async ({ page }) => {
  const db = {
    lwvd_profiles: [profileRow('levi', {
      allowance_amount_cents: null, allowance_enabled: false, allowance_starts_on: null,
    })],
    lwvd_transactions: [],
    lwvd_goals: [],
  };
  const errors = await openLwvd(page, { db, doc: familyDoc('levi') });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.locator('#settings').click();
  await expect(page.locator('.allowance-readonly')).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Automatic Allowance' })).toHaveCount(0);
  await expect(page.locator('#payday')).toBeVisible();
  await expect(page.locator('#frequency')).toBeVisible();
  assert.deepEqual(errors, []);
});

test('Home on payday shows the next payday and daily guide, no update nag', async ({ page }) => {
  const errors = await openLwvd(page, {
    legacy: localBlob({
      payday: day(0), allowanceAmountCents: null, allowanceEnabled: false, allowanceStartsOn: '',
    }),
  });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.payday-card')).toContainText('Next paycheck in');
  await expect(page.locator('.payday-card')).toContainText('7 days');
  await expect(page.locator('.daily-card')).toContainText('Aim for about');
  await expect(page.locator('.money-story')).not.toContainText('Update your payday');
  assert.deepEqual(errors, []);
});

test('midnight rollover posts from Activity, not just Home/Insights', async ({ page }) => {
  // Sharing off, payday tomorrow, allowance starts tomorrow: nothing due
  // tonight. Leaving Activity open across midnight must still post.
  const tonight = new Date();
  tonight.setHours(23, 59, 50, 0);
  await page.clock.install({ time: tonight });
  const errors = await openLwvd(page, {
    legacy: localBlob({ payday: day(1), allowanceStartsOn: day(1) }),
  });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  assert.deepEqual((await savedLocal(page)).transactions, [], 'nothing due before midnight');
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.clock.fastForward(40_000); // past midnight + the 30s rollover tick
  await expect(page.locator('#notice')).toContainText('Allowance added: $15.00');
  assert.deepEqual((await savedLocal(page)).transactions.map(t => t.id), [`allowance-${day(1)}`]);
  assert.deepEqual(errors, []);
});

for (const theme of ['light', 'dark']) {
  test(`${theme}: Settings tabs — name tab holds the form, Family Sharing its own tab`, async ({ page }, testInfo) => {
    const errors = await openLwvd(page, { theme, legacy: localBlob() });
    await expect(page.locator('#notice')).toContainText('allowances added');
    await expect(page.locator('#notice')).toBeEmpty({ timeout: 5000 });
    await page.locator('#settings').click();
    // The first tab is the viewed profile's name, not "General".
    const nameTab = page.getByRole('button', { name: 'Levi', exact: true });
    const familyTab = page.getByRole('button', { name: 'Family Sharing', exact: true });
    await expect(nameTab).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Save Settings' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set Up Family Sharing' })).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`${theme}-settings-name-tab.png`), fullPage: true });

    // Unsaved edits survive switching to Family Sharing and back.
    await page.locator('#allowance-amount').fill('20');
    await familyTab.click();
    await expect(familyTab).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Set Up Family Sharing' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save Settings' })).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`${theme}-settings-family-tab.png`), fullPage: true });
    await nameTab.click();
    await expect(page.locator('#allowance-amount')).toHaveValue('20');
    assert.deepEqual(errors, []);
  });
}
