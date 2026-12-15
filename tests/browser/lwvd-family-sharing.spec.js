import { test, expect } from '@playwright/test';
import assert from 'node:assert/strict';

// LWVD Family Sharing (PR B) against a mocked Supabase: the shared-client
// script is route-stubbed with an in-memory fake (persisted to
// localStorage so reloads keep the "cloud"), seeded per test. No real
// account or family data is ever touched.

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
      async signInWithPassword({ email, password }) {
        if (password !== 'correct-horse') return { data: null, error: { message: 'Invalid login credentials' } };
        localStorage.setItem('fake-lwvd-session', '${USER}');
        return { data: { session: { user: { id: '${USER}' } } }, error: null };
      },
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

const tx = (id, type, amountCents, label, description = id) => ({
  id, type, amountCents, label, description, createdAt: '2026-12-01T12:00:00.000Z',
});
const legacyBlob = (overrides = {}) => ({
  onboarded: true, firstName: 'Levi', balanceCents: 5000, payday: '', frequency: '',
  transactions: [tx('tx-allowance', 'income', 1000, 'Allowance'), tx('tx-food', 'expense', 500, 'Food', 'Snack')],
  goals: [{ id: 'goal-bike', name: 'Bike', emoji: '🚲', targetCents: 10000, reservedCents: 1000, archived: false }],
  ...overrides,
});
const profileRow = (profileKey, overrides = {}) => ({
  user_id: USER, profile_key: profileKey, first_name: profileKey === 'levi' ? 'Levi' : 'Violet',
  starting_balance_cents: 5000, payday: null, frequency: '', version: 1,
  entered_by: 'Rolando', last_edited_by: 'Rolando', deleted_at: null, deleted_by: null,
  ...overrides,
});
const txRow = (profileKey, item, overrides = {}) => ({
  user_id: USER, profile_key: profileKey, id: item.id, type: item.type,
  amount_cents: item.amountCents, label: item.label, description: item.description,
  recorded_at: item.createdAt, version: 1, entered_by: 'Rolando', last_edited_by: 'Rolando',
  deleted_at: null, deleted_by: null, ...overrides,
});

async function openLwvd(page, { legacy = null, db = null, signedIn = true } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/js/landos-world-supabase-client.js*', route =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.addInitScript(({ legacy, db, signedIn, LEGACY_KEY }) => {
    if (sessionStorage.getItem('lwvd-family-seeded')) return;
    sessionStorage.setItem('lwvd-family-seeded', 'yes');
    if (legacy) localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy));
    if (db) localStorage.setItem('fake-lwvd-db', JSON.stringify(db));
    if (signedIn) localStorage.setItem('fake-lwvd-session', 'family-user');
  }, { legacy, db, signedIn, LEGACY_KEY });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/violet-dineros');
  return errors;
}

test('local-only LWVD is unchanged: no client calls, no family doc, no switcher', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  // Baseline on main is 1 (shell/LLT startup); LWVD local-only adds none.
  assert.ok(await page.evaluate(() => window.__ensureCalls) <= 1);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), FAMILY_KEY), null);
  assert.equal(await page.locator('.family-switcher').count(), 0);
  assert.equal(await page.locator('.family-status').count(), 0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).waitFor();
  assert.match(await page.locator('.family-card').innerText(), /Off · This device only/);
  assert.deepEqual(errors, []);
});

test('kid setup seeds the family copy, keeps the local backup, then syncs edits', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('heading', { name: 'Family Sharing' }).waitFor();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('heading', { name: 'Whose Phone Is This?' }).waitFor();
  await page.getByRole('button', { name: /Levi Only Levi/ }).click();
  await page.getByRole('heading', { name: 'Move Levi’s Money' }).waitFor();
  await expect(page.getByRole('button', { name: 'Export Backup' })).toBeVisible();
  await page.getByRole('button', { name: 'Move to Family Copy' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Family Sync Active');
  assert.equal(await page.locator('.family-switcher').count(), 0); // kid: no switcher
  const db = await page.evaluate(() => window.__fakeDb());
  assert.equal(db.lwvd_profiles.length, 1);
  assert.equal(db.lwvd_transactions.length, 2);
  assert.equal(db.lwvd_goals.length, 1);
  // Legacy blob untouched as the pre-migration backup.
  const legacy = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), LEGACY_KEY);
  assert.equal(legacy.transactions.length, 2);
  // A new expense syncs to the family copy.
  await page.getByRole('button', { name: 'Quick actions' }).click();
  await page.getByRole('button', { name: 'Add Expense' }).click();
  await page.getByLabel('How much?').fill('3.25');
  await page.getByLabel('Category').selectOption('Food');
  await page.getByRole('button', { name: 'Save Expense' }).click();
  await expect.poll(async () => (await page.evaluate(() => window.__fakeDb())).lwvd_transactions.length).toBe(3);
  assert.deepEqual(errors, []);
});

test('parent setup: switcher, import compare, review combine with conflict choice', async ({ page }) => {
  const db = {
    lwvd_profiles: [profileRow('violet')],
    lwvd_transactions: [txRow('violet', tx('tx-food', 'expense', 500, 'Food', 'Snack'))],
    lwvd_goals: [],
  };
  const legacy = legacyBlob({
    firstName: 'Violet',
    transactions: [
      tx('tx-food', 'expense', 700, 'Food', 'Snack'), // same id, different amount -> conflict
      tx('tx-gift', 'income', 2000, 'Gift', 'Birthday'), // addition
    ],
    goals: [],
  });
  const errors = await openLwvd(page, { legacy, db });
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Parent See and edit/ }).click();
  await page.getByRole('heading', { name: 'Who Is This?' }).waitFor();
  await page.getByRole('button', { name: 'Rolando' }).click();
  await page.getByRole('heading', { name: 'Family Sharing Is On' }).waitFor();
  await page.getByRole('button', { name: 'Import This Phone’s Data' }).click();
  await page.getByRole('heading', { name: 'Import This Phone’s Data' }).waitFor();
  await page.locator('[data-target="violet"]').click();
  await page.getByRole('heading', { name: 'Compare Copies' }).waitFor();
  await expect(page.locator('.family-compare')).toContainText('Family copy');
  await page.getByRole('button', { name: 'Review Combining Data' }).click();
  await page.getByRole('heading', { name: 'Review Combining Data' }).waitFor();
  const review = await page.locator('.family-screen').innerText();
  assert.match(review, /1 entry from this phone will be added/);
  assert.match(review, /Resulting balance: \$65\.00/); // 5000 family start - 500 family snack + 2000 gift
  assert.match(review, /Family \$5\.00 · This phone \$7\.00/);
  await page.getByRole('button', { name: 'Use Mine' }).click();
  await page.getByRole('button', { name: 'Combine Data' }).click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  await expect(page.locator('.family-switcher')).toBeVisible();
  await expect.poll(async () => {
    const rows = (await page.evaluate(() => window.__fakeDb())).lwvd_transactions;
    return rows.map(row => `${row.id}:${row.amount_cents}`).sort().join(',');
  }).toBe('tx-food:700,tx-gift:2000');
  // Switching to Levi (no family copy) shows the empty-profile screen.
  await page.locator('.family-switcher [data-profile="levi"]').click();
  await page.getByRole('heading', { name: 'Levi’s Family Copy' }).waitFor();
  await page.locator('.family-switcher [data-profile="violet"]').click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  assert.deepEqual(errors, []);
});

test('conflicting edit surfaces a review card; keep family copy wins', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi Only Levi/ }).click();
  await page.getByRole('button', { name: 'Move to Family Copy' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  // Another phone edits the same expense in the family copy.
  await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('fake-lwvd-db'));
    const row = db.lwvd_transactions.find(item => item.id === 'tx-food');
    row.amount_cents = 900;
    row.version += 1;
    localStorage.setItem('fake-lwvd-db', JSON.stringify(db));
  });
  // This phone edits it too, from the stale copy.
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.locator('[data-transaction-id="tx-food"]').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('How much?').fill('7.00');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.locator('#family-conflicts-banner')).toContainText('1 change needs your review');
  await page.locator('#family-conflicts-banner').click();
  await page.getByRole('heading', { name: 'Review Changes' }).waitFor();
  await expect(page.locator('.family-conflict')).toContainText('Family $9.00 · This phone $7.00');
  await page.getByRole('button', { name: 'Keep Family Copy' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Family Sync Active');
  assert.deepEqual(errors, []);
});

test('turning sharing off keeps the working copy; turning it on reconciles and uploads', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi Only Levi/ }).click();
  await page.getByRole('button', { name: 'Move to Family Copy' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Turn Off Sharing' }).click();
  await expect(page.locator('.family-status')).toContainText('Sharing off');
  await page.getByRole('button', { name: 'Close Settings' }).click();
  await page.getByRole('button', { name: 'Quick actions' }).click();
  await page.getByRole('button', { name: 'Add Money' }).click();
  await page.getByLabel('How much?').fill('10.00');
  await page.getByLabel('Where did it come from?').selectOption('Allowance');
  await page.getByRole('button', { name: 'Add Money', exact: true }).last().click();
  await page.waitForTimeout(300);
  assert.equal((await page.evaluate(() => window.__fakeDb())).lwvd_transactions.length, 2);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.family-status')).toContainText('1 change waiting');
  await page.getByRole('button', { name: 'Turn On Sharing' }).click();
  await expect.poll(async () => (await page.evaluate(() => window.__fakeDb())).lwvd_transactions.length).toBe(3);
  assert.deepEqual(errors, []);
});

test('sign-in is offered when there is no session; wrong password stays put', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob(), signedIn: false });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi Only Levi/ }).click();
  await page.getByRole('heading', { name: 'Sign In' }).waitFor();
  await page.locator('#fam-email').fill('family@example.com');
  await page.locator('#fam-password').fill('wrong');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.locator('.family-screen .error')).toContainText('wasn’t accepted');
  await page.locator('#fam-password').fill('correct-horse');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.getByRole('heading', { name: 'Move Levi’s Money' }).waitFor();
  assert.deepEqual(errors, []);
});
