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

async function openLwvd(page, { legacy = null, db = null, signedIn = true, familyDoc = null } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/js/landos-world-supabase-client.js*', route =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.addInitScript(({ legacy, db, signedIn, familyDoc, LEGACY_KEY, FAMILY_KEY }) => {
    if (sessionStorage.getItem('lwvd-family-seeded')) return;
    sessionStorage.setItem('lwvd-family-seeded', 'yes');
    if (legacy) localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy));
    if (db) localStorage.setItem('fake-lwvd-db', JSON.stringify(db));
    if (signedIn) localStorage.setItem('fake-lwvd-session', 'family-user');
    if (familyDoc) localStorage.setItem(FAMILY_KEY, JSON.stringify(familyDoc));
  }, { legacy, db, signedIn, familyDoc, LEGACY_KEY, FAMILY_KEY });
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
  assert.match(await page.locator('.family-card').innerText(), /Off · This phone only/);
  assert.deepEqual(errors, []);
});

test('kid setup shares this phone money, keeps the local backup, then syncs edits', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('heading', { name: 'Share Levi’s and Violet’s Money' }).waitFor();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('heading', { name: 'Share Levi’s Money' }).waitFor();
  await expect(page.getByRole('button', { name: 'Export Backup' })).toBeVisible();
  await page.getByRole('button', { name: 'Share This Money' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Sharing is on');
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

test('parent setup: switcher, two versions, keep both with conflict choice', async ({ page }) => {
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
  await page.getByRole('button', { name: /A parent’s phone/ }).click();
  await page.getByRole('heading', { name: 'Who’s Adding Money on This Phone?' }).waitFor();
  await page.getByRole('button', { name: 'Rolando' }).click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Use Money Saved on This Phone' }).click();
  await page.getByRole('heading', { name: 'Whose Money Is Saved Here?' }).waitFor();
  await page.locator('[data-target="violet"]').click();
  await page.getByRole('heading', { name: 'Violet’s Money Is in Two Places' }).waitFor();
  await expect(page.locator('.family-compare')).toContainText('Already shared');
  await expect(page.locator('.family-compare')).toContainText('On this phone');
  await page.getByRole('button', { name: 'Keep Both', exact: true }).click();
  await page.getByRole('heading', { name: 'Keep Both Versions?' }).waitFor();
  const review = await page.locator('.family-screen').innerText();
  assert.match(review, /1 entry from this phone will be added/);
  assert.match(review, /Resulting balance: \$65\.00/); // 5000 family start - 500 family snack + 2000 gift
  assert.match(review, /Already shared \$5\.00 · This phone \$7\.00/);
  await page.getByRole('button', { name: 'Use This Phone’s' }).click();
  await page.getByRole('button', { name: 'Keep Both', exact: true }).click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  await expect(page.locator('.family-switcher')).toBeVisible();
  await expect.poll(async () => {
    const rows = (await page.evaluate(() => window.__fakeDb())).lwvd_transactions;
    return rows.map(row => `${row.id}:${row.amount_cents}`).sort().join(',');
  }).toBe('tx-food:700,tx-gift:2000');
  // Switching to Levi (not set up yet) is a normal Home, never a dead end:
  // gear, nav, and switcher present, no + button, a way to start Levi here.
  await page.locator('.family-switcher [data-profile="levi"]').click();
  await page.getByRole('heading', { name: 'Levi isn’t set up yet' }).waitFor();
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start Levi’s Money Here' })).toBeVisible();
  await page.locator('.family-switcher [data-profile="violet"]').click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  assert.deepEqual(errors, []);
});

test('conflicting edit surfaces a review card; keep the shared one wins', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('button', { name: 'Share This Money' }).click();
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
  await expect(page.locator('.family-conflict')).toContainText('Already shared $9.00 · This phone $7.00');
  await page.getByRole('button', { name: 'Keep the Shared One' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Sharing is on');
  assert.deepEqual(errors, []);
});

test('turning sharing off keeps the working copy; turning it on reconciles and uploads', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('button', { name: 'Share This Money' }).click();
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
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('heading', { name: 'Sign in to share' }).waitFor();
  await page.locator('#fam-email').fill('family@example.com');
  await page.locator('#fam-password').fill('wrong');
  await page.getByRole('button', { name: 'Sign In and Turn On Sharing' }).click();
  await expect(page.locator('.family-screen .error')).toContainText('wasn’t accepted');
  await page.locator('#fam-password').fill('correct-horse');
  await page.getByRole('button', { name: 'Sign In and Turn On Sharing' }).click();
  await page.getByRole('heading', { name: 'Share Levi’s Money' }).waitFor();
  assert.deepEqual(errors, []);
});

async function setupKid(page) {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('button', { name: 'Share This Money' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Sharing is on');
  return errors;
}

// Another phone writes to the family copy, then a background sync pulls
// it while an editor is open on this phone.
async function pullRemoteChange(page, mutate) {
  await page.evaluate(mutateSource => {
    const db = JSON.parse(localStorage.getItem('fake-lwvd-db'));
    // eslint-disable-next-line no-eval
    eval(mutateSource)(db);
    localStorage.setItem('fake-lwvd-db', JSON.stringify(db));
    window.dispatchEvent(new Event('online'));
  }, mutate.toString());
}

test('stale Settings save cannot delete a pulled allowance; close and reopen recovers', async ({ page }) => {
  const errors = await setupKid(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('First name').fill('Levi Changed');
  // A parent allowance lands and is pulled while Settings is open.
  await pullRemoteChange(page, db => {
    db.lwvd_transactions.push({
      user_id: 'family-user', profile_key: 'levi', id: 'tx-parent', type: 'income',
      amount_cents: 2000, label: 'Allowance', description: 'Allowance',
      recorded_at: '2026-12-02T12:00:00.000Z', version: 1,
      entered_by: 'Rolando', last_edited_by: 'Rolando', deleted_at: null, deleted_by: null,
    });
  });
  await expect.poll(async () =>
    page.evaluate(key => localStorage.getItem(key).includes('tx-parent'), FAMILY_KEY)).toBe(true);

  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.locator('#notice')).toContainText('changed on another phone');
  await expect(page.locator('#notice')).toContainText('Close this, reopen it');
  // Retry in the same editor is still rejected; nothing was written.
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.locator('#notice')).toContainText('changed on another phone');
  const db = await page.evaluate(() => window.__fakeDb());
  const allowance = db.lwvd_transactions.find(row => row.id === 'tx-parent');
  assert.ok(allowance && !allowance.deleted_at, 'pulled allowance survives');
  const doc = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), FAMILY_KEY);
  assert.equal(doc.accounts['family-user'].conflicts.length, 0);
  assert.ok(!doc.accounts['family-user'].queue.some(op => op.entityId === 'tx-parent'),
    'no tombstone queued for the pulled allowance');

  // Close and reopen: fresh data, save works cleanly.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.balance')).toContainText('$65.00'); // 50 + 10 - 5 + 20 - 10 reserved
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('First name')).toHaveValue('Levi');
  await page.getByLabel('First name').fill('Levi Changed');
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi Changed!' }).waitFor();
  await expect.poll(async () => {
    const rows = (await page.evaluate(() => window.__fakeDb())).lwvd_transactions;
    return rows.some(row => row.id === 'tx-parent' && !row.deleted_at);
  }).toBe(true);
  assert.deepEqual(errors, []);
});

test('stale transaction editor cannot overwrite a remote change to the same item', async ({ page }) => {
  const errors = await setupKid(page);
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.locator('[data-transaction-id="tx-food"]').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('How much?')).toHaveValue('5.00');
  // Another phone changes the same expense; background sync pulls it
  // while this editor (holding the old object) is open.
  await pullRemoteChange(page, db => {
    const row = db.lwvd_transactions.find(item => item.id === 'tx-food');
    row.amount_cents = 900;
    row.version += 1;
  });
  await expect.poll(async () =>
    page.evaluate(key => localStorage.getItem(key).includes('"amountCents":900'), FAMILY_KEY)).toBe(true);

  await page.getByLabel('How much?').fill('7.00');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.locator('#notice')).toContainText('changed on another phone');
  // Retry in the same editor still cannot overwrite the remote $9.00.
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.locator('#notice')).toContainText('changed on another phone');
  let db = await page.evaluate(() => window.__fakeDb());
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents, 900);

  // Close and reopen: the editor shows the remote value and saves cleanly.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('[data-transaction-id="tx-food"]').click();
  await expect(page.locator('.detail-amount')).toContainText('$9.00');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('How much?')).toHaveValue('9.00');
  await page.getByLabel('How much?').fill('8.00');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect.poll(async () => {
    db = await page.evaluate(() => window.__fakeDb());
    return db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents;
  }).toBe(800);
  assert.deepEqual(errors, []);
});

test('parent first, kids not set up: normal Home, turn off exits, start each kid here', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /A parent’s phone/ }).click();
  await page.getByRole('button', { name: 'Rolando' }).click();
  // The old dead end is now a normal Home: gear, nav, switcher, status,
  // no + button, and start-here paths for both kids.
  await page.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Sharing is on');
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start Levi’s Money Here' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Violet’s Money Here' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I’ll Set Up Their Phones' })).toBeVisible();

  // Chief's exact loop: Turn Off Sharing returns to this phone's own
  // money and stays there.
  await page.getByRole('button', { name: 'Turn Off Sharing' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeVisible();
  assert.equal(await page.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).count(), 0);

  // Turning it back on lands on the same sensible Home card.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Turn On Sharing' }).click();
  await page.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).waitFor();

  // Start Levi from the money saved on this phone.
  await page.getByRole('button', { name: 'Start Levi’s Money Here' }).click();
  await page.getByRole('heading', { name: 'Share Levi’s Money' }).waitFor();
  await expect(page.locator('.family-compare')).toContainText('On this phone');
  await expect(page.locator('.family-compare')).toContainText('$55.00');
  await page.getByRole('button', { name: 'Share This Money' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeVisible();

  // Violet is still not set up; starting her fresh works from here too.
  await page.locator('.family-switcher [data-profile="violet"]').click();
  await page.getByRole('heading', { name: 'Violet isn’t set up yet' }).waitFor();
  await page.getByRole('button', { name: 'Start Violet’s Money Here' }).click();
  await page.getByRole('heading', { name: 'Share Violet’s Money' }).waitFor();
  await page.getByRole('button', { name: 'Start Violet Fresh Instead' }).click();
  await page.getByRole('heading', { name: 'Hey, Violet!' }).waitFor();
  await expect(page.locator('.balance')).toContainText('$0.00');
  const db = await page.evaluate(() => window.__fakeDb());
  assert.deepEqual(db.lwvd_profiles.map(row => row.profile_key).sort(), ['levi', 'violet']);
  assert.deepEqual(errors, []);
});

const chiefFamilyDoc = () => ({
  schemaVersion: 1,
  enabled: false,
  role: 'parent',
  activeAccountId: USER,
  accounts: {
    [USER]: {
      profiles: { levi: null, violet: null },
      queue: [],
      conflicts: [],
      migration: null,
      backup: null,
      moneyProgress: { levi: null, violet: null },
      lastSyncedAt: null,
      needsReconcile: true,
    },
  },
});

test('upgrade state parent + sharing off + nothing shared yet, with local money', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob(), familyDoc: chiefFamilyDoc() });
  // Home is this phone's own money, not the dead end.
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.family-card')).toContainText('A parent’s phone');
  await page.getByRole('button', { name: 'Turn On Sharing' }).click();
  await page.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).waitFor();
  await page.getByRole('button', { name: 'Turn Off Sharing' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  assert.deepEqual(errors, []);
});

test('upgrade state parent + sharing off + nothing shared yet, no local money', async ({ page }) => {
  const errors = await openLwvd(page, { familyDoc: chiefFamilyDoc() });
  await page.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).waitFor();
  await expect(page.locator('.family-status')).toContainText('Sharing off');
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeHidden();
  await page.getByRole('button', { name: 'Turn On Sharing' }).click();
  await expect(page.getByRole('button', { name: 'Start Levi’s Money Here' })).toBeVisible();
  await expect(page.locator('.family-status')).toContainText('Sharing is on');
  // Settings is reachable and shows only the sharing controls.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  await expect(page.getByRole('button', { name: 'Turn Off Sharing' })).toBeVisible();
  await page.getByRole('button', { name: 'Close Settings' }).click();
  await page.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).waitFor();
  assert.deepEqual(errors, []);
});

test('two versions: decide later is safe, then use this phone version', async ({ page }) => {
  const db = {
    lwvd_profiles: [profileRow('levi')],
    lwvd_transactions: [
      txRow('levi', tx('tx-allowance', 'income', 1000, 'Allowance')),
      txRow('levi', tx('tx-food', 'expense', 500, 'Food', 'Snack')),
    ],
    lwvd_goals: [],
  };
  const legacy = legacyBlob({
    transactions: [
      tx('tx-food', 'expense', 700, 'Food', 'Snack'),
      tx('tx-gift', 'income', 2000, 'Gift', 'Birthday'),
    ],
    goals: [],
  });
  const errors = await openLwvd(page, { legacy, db });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('heading', { name: 'Levi’s Money Is in Two Places' }).waitFor();
  await expect(page.locator('.family-compare')).toContainText('$63.00'); // on this phone
  await expect(page.locator('.family-compare')).toContainText('$55.00'); // already shared
  await expect(page.locator('.family-compare')).toContainText('2 entries');

  // Decide Later: nothing moves, Home shows the shared money, and the
  // choice can be revisited from Settings.
  await page.getByRole('button', { name: 'Decide Later' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.balance')).toContainText('$55.00');
  let rows = (await page.evaluate(() => window.__fakeDb())).lwvd_transactions;
  assert.equal(rows.find(row => row.id === 'tx-food').amount_cents, 500);
  assert.ok(!rows.some(row => row.id === 'tx-gift'));

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Use Money Saved on This Phone' }).click();
  await page.getByRole('heading', { name: 'Levi’s Money Is in Two Places' }).waitFor();
  await page.getByRole('button', { name: 'Use This Phone’s' }).click();
  await page.getByRole('heading', { name: 'Use This Phone’s Version?' }).waitFor();
  const confirm = await page.locator('.family-screen').innerText();
  assert.match(confirm, /Balance becomes \$63\.00/);
  assert.match(confirm, /1 entry only in the shared version will be removed/);
  await expect(page.getByRole('button', { name: 'Export Backup of the Shared One' })).toBeVisible();
  await page.getByRole('button', { name: 'Use This Phone’s', exact: true }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.balance')).toContainText('$63.00');
  await expect.poll(async () => {
    rows = (await page.evaluate(() => window.__fakeDb())).lwvd_transactions;
    const allowance = rows.find(row => row.id === 'tx-allowance');
    return Boolean(allowance?.deleted_at)
      && rows.find(row => row.id === 'tx-food').amount_cents === 700
      && rows.some(row => row.id === 'tx-gift' && !row.deleted_at);
  }).toBe(true);
  // Decided: the same saved money is not offered again. The replaced
  // shared version stays exportable from Settings after syncing.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Use Money Saved on This Phone' }).count(), 0);
  await expect(page.getByRole('button', { name: 'Export Backup of What Was Replaced' })).toBeVisible();
  assert.deepEqual(errors, []);
});

test('change whose phone this is never traps', async ({ page }) => {
  const errors = await setupKid(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Whose Phone Is This?' }).click();
  await page.getByRole('heading', { name: 'Whose Phone Is This?' }).waitFor();
  await expect(page.getByRole('button', { name: '← Home' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Not Now' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  // Parent path with a back-out at the identity step.
  await page.getByRole('button', { name: 'Whose Phone Is This?' }).click();
  await page.getByRole('button', { name: /A parent’s phone/ }).click();
  await page.getByRole('heading', { name: 'Who’s Adding Money on This Phone?' }).waitFor();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Not Now' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  // Completing the change lands on a sensible Home with the switcher.
  await page.getByRole('button', { name: 'Whose Phone Is This?' }).click();
  await page.getByRole('button', { name: /A parent’s phone/ }).click();
  await page.getByRole('button', { name: 'Rolando' }).click();
  await page.getByRole('heading', { name: 'Violet isn’t set up yet' }).waitFor();
  await page.locator('.family-switcher [data-profile="levi"]').click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  assert.deepEqual(errors, []);
});

test('kid first with nothing saved starts fresh from onboarding', async ({ page }) => {
  const errors = await openLwvd(page, {});
  await page.getByRole('button', { name: 'Set up Family Sharing instead' }).click();
  await page.getByRole('heading', { name: 'Share Levi’s and Violet’s Money' }).waitFor();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await expect(page.locator('.balance')).toContainText('$0.00');
  await expect(page.getByRole('button', { name: 'Quick actions' })).toBeVisible();
  const db = await page.evaluate(() => window.__fakeDb());
  assert.deepEqual(db.lwvd_profiles.map(row => row.profile_key), ['levi']);
  assert.deepEqual(errors, []);
});

test('leaving setup by nav or Home link changes nothing', async ({ page }) => {
  const errors = await openLwvd(page, { legacy: legacyBlob() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('heading', { name: 'Share Levi’s and Violet’s Money' }).waitFor();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.getByRole('heading', { name: 'Activity' }).waitFor();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.family-card')).toContainText('Off · This phone only');
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: '← Home' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  assert.deepEqual(errors, []);
});

test('starting balance difference alone still offers the two-versions choice', async ({ page }) => {
  const db = { lwvd_profiles: [profileRow('levi')], lwvd_transactions: [], lwvd_goals: [] };
  const legacy = legacyBlob({ balanceCents: 9000, transactions: [], goals: [] });
  const errors = await openLwvd(page, { legacy, db });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Set Up Family Sharing' }).click();
  await page.getByRole('button', { name: /Levi’s phone/ }).click();
  // $90 here vs $50 shared, no entries: not silently decided.
  await page.getByRole('heading', { name: 'Levi’s Money Is in Two Places' }).waitFor();
  await expect(page.locator('.family-compare')).toContainText('$90.00');
  await expect(page.locator('.family-compare')).toContainText('$50.00');
  await page.getByRole('button', { name: 'Decide Later' }).click();
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use Money Saved on This Phone' })).toBeVisible();
  assert.deepEqual(errors, []);
});

test('family buttons share one standard: base pill, choices read as buttons', async ({ page }) => {
  const buttonStyle = locator => locator.evaluate(el => {
    const style = getComputedStyle(el);
    const chevron = getComputedStyle(el, '::after');
    return {
      radius: style.borderTopLeftRadius,
      background: style.backgroundColor,
      color: style.color,
      borderColor: style.borderTopColor,
      height: el.getBoundingClientRect().height,
      chevronContent: chevron.content,
      chevronBorder: chevron.borderRightWidth,
      chevronTop: parseFloat(chevron.top),
      textAlign: style.textAlign,
    };
  });
  // Settings panel: action buttons stack full-width as base pills,
  // labels on one line, full-size tap target, no balloon rows.
  const errors = await openLwvd(page, { legacy: legacyBlob(), familyDoc: chiefFamilyDoc() });
  await page.getByRole('heading', { name: 'Hey, Levi!' }).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const actions = page.locator('.family-card .family-actions button');
  await actions.first().waitFor();
  assert.ok(await actions.count() >= 4);
  for (let i = 0; i < await actions.count(); i += 1) {
    const style = await buttonStyle(actions.nth(i));
    assert.ok(parseFloat(style.radius) >= 100, `settings action ${i} pill radius ${style.radius}`);
    assert.ok(style.height >= 48 && style.height <= 56,
      `settings action ${i} height ${style.height}`);
  }
  // Role screen: the three choices use the same surface as Not Now and
  // carry a chevron, so all four read as buttons.
  await page.getByRole('button', { name: 'Whose Phone Is This?' }).click();
  await page.getByRole('heading', { name: 'Whose Phone Is This?' }).waitFor();
  const notNow = await buttonStyle(page.locator('#fam-role-not-now'));
  assert.ok(parseFloat(notNow.radius) >= 100, `Not Now pill radius ${notNow.radius}`);
  const choices = page.locator('.family-choice');
  assert.equal(await choices.count(), 3);
  for (let i = 0; i < 3; i += 1) {
    const style = await buttonStyle(choices.nth(i));
    assert.ok(parseFloat(style.radius) >= 100, `choice ${i} pill radius ${style.radius}`);
    assert.equal(style.background, notNow.background, `choice ${i} background`);
    assert.equal(style.color, notNow.color, `choice ${i} color`);
    assert.equal(style.borderColor, notNow.borderColor, `choice ${i} border`);
    assert.notEqual(style.chevronContent, 'none', `choice ${i} chevron`);
    assert.equal(style.chevronBorder, '2px', `choice ${i} chevron stroke`);
    assert.equal(style.textAlign, 'center', `choice ${i} label centered`);
    assert.ok(Math.abs(style.chevronTop - style.height / 2) <= 1,
      `choice ${i} chevron centered: top ${style.chevronTop} of ${style.height}`);
  }
  // Empty Home: switcher and the primary wide button match the standard.
  const emptyContext = await page.context().browser().newContext();
  const emptyPage = await emptyContext.newPage();
  const emptyErrors = await openLwvd(emptyPage, { familyDoc: chiefFamilyDoc() });
  await emptyPage.getByRole('heading', { name: 'Levi and Violet aren’t set up yet' }).waitFor();
  assert.ok(parseFloat((await buttonStyle(emptyPage.locator('.family-switcher button').first())).radius) >= 100);
  assert.ok(parseFloat((await buttonStyle(emptyPage.locator('#fam-empty-on'))).radius) >= 100);
  assert.deepEqual(errors, []);
  assert.deepEqual(emptyErrors, []);
  await emptyContext.close();
});
