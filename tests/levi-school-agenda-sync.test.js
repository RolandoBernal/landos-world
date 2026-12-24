import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(projectRoot, file), 'utf8');

function loadSync() {
  const sandbox = { console, module: { exports: {} } };
  sandbox.window = undefined;
  vm.createContext(sandbox);
  vm.runInContext(read('js/levi-school-agenda-sync.js'), sandbox,
    { filename: 'js/levi-school-agenda-sync.js' });
  return sandbox.module.exports;
}
const syncApi = loadSync();
const plain = (value) => JSON.parse(JSON.stringify(value));

const USER = 'family-user';
const MONDAY = '2026-12-21';
const LINK_A = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda-a?e=synthetic';
const LINK_B = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda-b?e=synthetic';
const LINK_C = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda-c?e=synthetic';
const LINK_D = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda-d?e=synthetic';
const LINK_E = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda-e?e=synthetic';

// Fake Supabase: shared in-memory tables, version-checking RPCs,
// duplicate inserts raise 23505 like Postgres. Hooks can fail calls to
// simulate offline / signed-out / stale writes.
function makeDb() {
  return { lsa_family_settings: [], lsa_reviews: [] };
}

function makeClient(db, userId, hooks = {}) {
  const keyOf = (table, row) => (table === 'lsa_family_settings'
    ? row.user_id : `${row.user_id}|${row.monday_date}`);
  return {
    from(table) {
      return {
        select() {
          const filters = [];
          let orderColumn = null;
          let range = null;
          const query = {
            eq(column, value) { filters.push([column, value]); return query; },
            order(column) { orderColumn = column; return query; },
            range(from, to) { range = [from, to]; return query; },
            then(resolve, reject) {
              const injected = hooks.selectError?.(table);
              if (injected) {
                return Promise.resolve({ data: null, error: injected }).then(resolve, reject);
              }
              let rows = db[table]
                .filter((row) => filters.every(([c, v]) => row[c] === v))
                .map((row) => plain(row));
              if (orderColumn) {
                rows.sort((a, b) => String(a[orderColumn]).localeCompare(String(b[orderColumn])));
              }
              if (range) rows = rows.slice(range[0], range[1] + 1);
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            },
          };
          return query;
        },
        async insert(row) {
          hooks.onInsert?.(table, row);
          const injected = hooks.insertError?.(table, row);
          if (injected) return { data: null, error: injected };
          if (db[table].some((existing) => keyOf(table, existing) === keyOf(table, row))) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          }
          db[table].push(plain(row));
          return { data: null, error: null };
        },
      };
    },
    async rpc(name, params) {
      hooks.onRpc?.(name, params);
      const injected = hooks.rpcError?.(name, params);
      if (injected) return { data: null, error: injected };
      const table = name.includes('family_settings') ? 'lsa_family_settings' : 'lsa_reviews';
      const row = db[table].find((existing) => existing.user_id === userId
        && (table === 'lsa_family_settings' || existing.monday_date === params.p_monday_date));
      if (!row || row.version !== params.p_expected_version) {
        return { data: null, error: null };
      }
      for (const [key, value] of Object.entries(params)) {
        if (key.startsWith('p_')
          && !['p_expected_version', 'p_monday_date'].includes(key)) {
          row[key.slice(2)] = plain(value);
        }
      }
      row.version += 1;
      return { data: plain(row), error: null };
    },
  };
}

function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

// One simulated phone: local link + local review records + sync doc,
// all in memory, talking to the shared fake cloud.
function makeDevice(db, {
  role = 'parent', link = '', reviews = {}, enabled = false, signedIn = true, hooks,
} = {}) {
  const storage = makeStorage();
  const client = makeClient(db, USER, hooks);
  const device = {
    storage,
    client,
    link,
    reviews: plain(reviews),
    connectionCalls: 0,
    signedIn,
  };
  device.sync = syncApi.createLsaSync({
    storage,
    getConnection: async () => {
      device.connectionCalls += 1;
      return device.signedIn ? { client, userId: USER } : null;
    },
    getLocalLink: () => device.link,
    setLocalLink: (url) => { device.link = url; },
    getLocalReviews: () => device.reviews,
    setLocalReviews: (next) => { device.reviews = plain(next); },
    getRole: () => role,
    now: () => '2026-12-24T12:00:00.000Z',
  });
  if (enabled) device.sync.setEnabled(true);
  return device;
}

const partial = (days, overrides = {}) => ({
  monday: MONDAY,
  daysReviewed: days,
  reviewedAt: null,
  contentState: null,
  weekLabel: 'Week 9',
  recordedBy: null,
  contentFingerprint: null,
  ...overrides,
});
const done = (reviewedAt, overrides = {}) => partial(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  {
    reviewedAt, contentState: 'structured', recordedBy: 'levi', ...overrides,
  },
);

test('merge: Done is monotonic — earliest wins, days union, never un-done', () => {
  const leviDone = done('2026-12-20T19:03:00.000Z');
  const parentPartial = partial(['monday', 'tuesday']);
  for (const merged of [
    syncApi.mergeReviewRecords(leviDone, parentPartial),
    syncApi.mergeReviewRecords(parentPartial, leviDone),
  ]) {
    assert.equal(merged.reviewedAt, '2026-12-20T19:03:00.000Z');
    assert.deepEqual(plain(merged.daysReviewed),
      ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']);
    assert.equal(merged.recordedBy, 'levi');
  }

  // Two Dones: earliest time and its attribution stand.
  const parentDone = done('2026-12-21T14:00:00.000Z', { recordedBy: 'parent' });
  const merged = syncApi.mergeReviewRecords(parentDone, leviDone);
  assert.equal(merged.reviewedAt, '2026-12-20T19:03:00.000Z');
  assert.equal(merged.recordedBy, 'levi');

  // Parent-phone Done is labeled; a later partial cannot un-label it.
  const labeled = syncApi.mergeReviewRecords(partial(['monday']), parentDone);
  assert.equal(labeled.recordedBy, 'parent');

  // Source-order warning survives a merge with a structured partial.
  const warned = syncApi.mergeReviewRecords(
    partial(['monday']),
    done('2026-12-20T19:03:00.000Z', { contentState: 'source-order' }),
  );
  assert.equal(warned.contentState, 'source-order');
});

test('row mapper whitelists review status — no content, classes, or fingerprint', () => {
  const row = syncApi.reviewRecordToRow({
    ...done('2026-12-20T19:03:00.000Z'),
    contentFingerprint: 'deadbeef',
    classes: { science: { selected: true } },
    agendaContent: 'Quiz on cells',
  }, USER);
  assert.deepEqual(plain(Object.keys(row).sort()), [
    'content_state', 'days_reviewed', 'monday_date', 'recorded_by',
    'reviewed_at', 'user_id', 'version', 'week_label',
  ]);
});

test('sync off: no connection calls, Done queues locally, nothing written until a mark', async () => {
  const db = makeDb();
  const device = makeDevice(db, { role: 'levi', link: LINK_A });
  // Creating the instance and reading status writes nothing.
  assert.equal(device.storage.map.size, 0);
  assert.equal(device.sync.getStatus().enabled, false);

  const result = await device.sync.syncNow();
  assert.equal(result.status, 'disabled');
  assert.equal(device.connectionCalls, 0, 'sync off must not touch the network');

  // Done while off: queues (dirty flag only), still no network.
  device.reviews = { [MONDAY]: done('2026-12-20T19:03:00.000Z') };
  device.sync.noteReviewChanged(MONDAY);
  assert.equal(device.sync.getStatus().pendingCount, 1);
  await device.sync.syncNow();
  assert.equal(device.connectionCalls, 0);
  assert.deepEqual(db, { lsa_family_settings: [], lsa_reviews: [] });
});

test('turning sync off mid-flight stops the run before any push', async () => {
  const db = makeDb();
  const storage = makeStorage();
  const client = makeClient(db, USER);
  let releaseConnection;
  const sync = syncApi.createLsaSync({
    storage,
    getConnection: () => new Promise((resolve) => {
      releaseConnection = () => resolve({ client, userId: USER });
    }),
    getLocalLink: () => LINK_A,
    setLocalLink: () => {},
    getLocalReviews: () => ({ [MONDAY]: done('2026-12-20T19:03:00.000Z') }),
    setLocalReviews: () => {},
    getRole: () => 'levi',
    now: () => '2026-12-24T12:00:00.000Z',
  });
  sync.setEnabled(true);
  const pending = sync.syncNow();
  sync.setEnabled(false);
  releaseConnection();
  const result = await pending;
  assert.equal(result.status, 'disabled');
  assert.deepEqual(db, { lsa_family_settings: [], lsa_reviews: [] },
    'nothing is read or pushed after sync is turned off');
});

test('disabling sync after the first queued review stops the next upload', async () => {
  const db = makeDb();
  let device;
  let disabledOnce = false;
  const hooks = {
    onInsert: (table) => {
      // The first review write is in flight when sync is turned off.
      if (table === 'lsa_reviews' && !disabledOnce) {
        disabledOnce = true;
        device.sync.setEnabled(false);
      }
    },
  };
  device = makeDevice(db, {
    role: 'levi',
    link: LINK_A,
    reviews: {
      '2026-12-14': done('2026-12-13T19:03:00.000Z', { monday: '2026-12-14' }),
      [MONDAY]: done('2026-12-20T19:03:00.000Z'),
    },
    enabled: true,
    hooks,
  });
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'disabled',
    'an interrupted run reports disabled, never success');
  assert.equal(result.lastSyncedAt, null,
    'lastSyncedAt does not move on an interrupted run');
  assert.deepEqual(db.lsa_reviews.map((row) => row.monday_date), ['2026-12-14'],
    'the in-flight write landed; the next queued review was not uploaded');
  assert.equal(device.sync.getStatus().pendingCount, 1,
    'the un-uploaded review stays queued');

  // Turning sync back on uploads exactly what was left queued.
  device.sync.setEnabled(true);
  const recovered = await device.sync.syncNow();
  assert.equal(recovered.status, 'ok');
  assert.equal(db.lsa_reviews.length, 2);
  assert.equal(device.sync.getStatus().pendingCount, 0);
});

test('disabling sync during the only review write does not report success', async () => {
  const db = makeDb();
  let device;
  const hooks = {
    onInsert: (table) => {
      if (table === 'lsa_reviews') device.sync.setEnabled(false);
    },
  };
  device = makeDevice(db, {
    role: 'levi',
    link: LINK_A,
    reviews: { [MONDAY]: done('2026-12-20T19:03:00.000Z') },
    enabled: true,
    hooks,
  });
  const result = await device.sync.syncNow();
  assert.equal(db.lsa_reviews.length, 1, 'the in-flight write landed');
  assert.equal(result.status, 'disabled');
  assert.equal(result.lastSyncedAt, null);
  assert.equal(result.lastError, null, 'disabled is not an error');
});

test('stale link write preserves a newer edit made while it was in flight', async () => {
  const db = makeDb();
  const parent = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  await parent.sync.syncNow(); // family link A, version 1

  let device;
  const hooks = {
    onRpc: (name) => {
      if (name !== 'update_lsa_family_settings_with_version') return;
      // While this phone's link-D upload is in flight, another phone
      // moves the family link to C (version 2) — making the upload
      // stale — and this phone's link is edited again, to E.
      db.lsa_family_settings[0].source_url = LINK_C;
      db.lsa_family_settings[0].version = 2;
      device.link = LINK_E;
      device.sync.noteLinkChanged(LINK_E);
    },
  };
  device = makeDevice(db, { role: 'parent', enabled: true, hooks });
  await device.sync.syncNow(); // adopts A, version 1

  // This phone edits to D and syncs; the RPC goes stale mid-flight.
  device.link = LINK_D;
  device.sync.noteLinkChanged(LINK_D);
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(device.link, LINK_E, 'the newer edit is not overwritten');
  assert.equal(result.linkConflict.localUrl, LINK_E,
    'the conflict offers the newest edit, not the stale upload');
  assert.equal(result.linkConflict.familyUrl, LINK_C);

  const resolved = await device.sync.resolveLinkConflict('mine');
  assert.equal(resolved.status, 'ok');
  assert.equal(db.lsa_family_settings[0].source_url, LINK_E,
    'resolving pushes the newest edit');
  assert.equal(device.link, LINK_E);
});

test('stale recovery converging on the pushed link still preserves a newer edit', async () => {
  const db = makeDb();
  const parent = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  await parent.sync.syncNow(); // family link A, version 1

  let device;
  const hooks = {
    onRpc: (name) => {
      if (name !== 'update_lsa_family_settings_with_version') return;
      // Another phone set the family link to D (the same link this
      // phone is uploading) while the upload was in flight, and this
      // phone's link was edited again, to E.
      db.lsa_family_settings[0].source_url = LINK_D;
      db.lsa_family_settings[0].version = 2;
      device.link = LINK_E;
      device.sync.noteLinkChanged(LINK_E);
    },
  };
  device = makeDevice(db, { role: 'parent', enabled: true, hooks });
  await device.sync.syncNow(); // adopts A, version 1

  device.link = LINK_D;
  device.sync.noteLinkChanged(LINK_D);
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(device.link, LINK_E,
    'adopting the converged family link does not overwrite the newer edit');
  assert.equal(result.linkConflict, null);
  assert.equal(result.pendingCount, 1, 'the newer edit stays queued');

  const pushed = await device.sync.syncNow();
  assert.equal(pushed.status, 'ok');
  assert.equal(db.lsa_family_settings[0].source_url, LINK_E);
  assert.equal(device.sync.getStatus().pendingCount, 0);
});

test('conflict resolution does not discard a newer edit', async () => {
  const db = makeDb();
  const parent = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  await parent.sync.syncNow();

  const device = makeDevice(db, { role: 'parent', link: LINK_B, enabled: true });
  const conflicted = await device.sync.syncNow(); // B typed vs family A
  assert.equal(conflicted.linkConflict.localUrl, LINK_B);

  // A newer edit arrives after the conflict was shown, bypassing
  // noteLinkChanged (e.g. saved from another tab).
  device.link = LINK_E;
  const refused = await device.sync.resolveLinkConflict('family');
  assert.equal(refused.status, 'conflict',
    'resolution against stale local data is refused');
  assert.equal(device.link, LINK_E, 'the newer edit survives');
  assert.equal(refused.linkConflict.localUrl, LINK_E,
    'the choice now shows the newest edit');

  // Choosing again, knowingly, applies the family link.
  const resolved = await device.sync.resolveLinkConflict('family');
  assert.equal(resolved.status, 'ok');
  assert.equal(device.link, LINK_A);
});

test('turning sync on seeds the family link and pushes queued reviews', async () => {
  const db = makeDb();
  const device = makeDevice(db, {
    role: 'levi',
    link: LINK_A,
    reviews: { [MONDAY]: done('2026-12-20T19:03:00.000Z') },
  });
  device.sync.noteReviewChanged(MONDAY);
  device.sync.setEnabled(true);
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(result.pendingCount, 0);
  assert.equal(db.lsa_family_settings.length, 1);
  assert.equal(db.lsa_family_settings[0].source_url, LINK_A);
  assert.equal(db.lsa_family_settings[0].updated_by, 'levi');
  assert.equal(db.lsa_reviews.length, 1);
  assert.equal(db.lsa_reviews[0].reviewed_at, '2026-12-20T19:03:00.000Z');
  assert.equal(db.lsa_reviews[0].recorded_by, 'levi');
});

test('parent phone pulls link + partial progress, then Done', async () => {
  const db = makeDb();
  const levi = makeDevice(db, {
    role: 'levi',
    link: LINK_A,
    reviews: { [MONDAY]: partial(['monday', 'tuesday', 'wednesday']) },
    enabled: true,
  });
  await levi.sync.syncNow();

  const parent = makeDevice(db, { role: 'parent', enabled: true });
  const result = await parent.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(parent.link, LINK_A, 'family link adopted on a phone with none');
  assert.deepEqual(plain(parent.reviews[MONDAY].daysReviewed),
    ['monday', 'tuesday', 'wednesday']);
  assert.equal(parent.reviews[MONDAY].reviewedAt, null, 'partial stays partial');

  levi.reviews = { [MONDAY]: done('2026-12-20T19:03:00.000Z') };
  levi.sync.noteReviewChanged(MONDAY);
  await levi.sync.syncNow();
  await parent.sync.syncNow();
  assert.equal(parent.reviews[MONDAY].reviewedAt, '2026-12-20T19:03:00.000Z');
});

test('offline Done queues with its real timestamp and pushes on reconnect', async () => {
  const db = makeDb();
  let offline = true;
  const hooks = {
    selectError: () => (offline ? { code: '', message: 'Failed to fetch' } : null),
  };
  const device = makeDevice(db, {
    role: 'levi',
    link: LINK_A,
    reviews: { [MONDAY]: done('2026-12-20T19:03:00.000Z') },
    enabled: true,
    hooks,
  });
  device.sync.noteReviewChanged(MONDAY);
  const failed = await device.sync.syncNow();
  assert.equal(failed.status, 'error');
  assert.equal(device.sync.getStatus().pendingCount, 1, 'queue survives offline');
  assert.equal(db.lsa_reviews.length, 0);

  offline = false;
  const recovered = await device.sync.syncNow();
  assert.equal(recovered.status, 'ok');
  assert.equal(db.lsa_reviews[0].reviewed_at, '2026-12-20T19:03:00.000Z',
    'the real Done time syncs, not the reconnect time');
});

test('signed out: queue untouched, sync resumes after sign-in', async () => {
  const db = makeDb();
  const device = makeDevice(db, {
    role: 'parent',
    link: LINK_A,
    reviews: { [MONDAY]: partial(['monday']) },
    enabled: true,
    signedIn: false,
  });
  device.sync.noteReviewChanged(MONDAY);
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'signed-out');
  assert.deepEqual(db, { lsa_family_settings: [], lsa_reviews: [] });
  assert.equal(device.sync.getStatus().pendingCount, 1);

  device.signedIn = true;
  assert.equal((await device.sync.syncNow()).status, 'ok');
  assert.equal(db.lsa_reviews.length, 1);
  assert.equal(db.lsa_family_settings[0].source_url, LINK_A);
});

test('two-device Done: earliest wins after both sync, never un-done', async () => {
  const db = makeDb();
  const levi = makeDevice(db, { role: 'levi', link: LINK_A, enabled: true });
  const parent = makeDevice(db, { role: 'parent', enabled: true });
  await levi.sync.syncNow();
  await parent.sync.syncNow();

  // Levi finishes offline Sunday; a parent phone records Done Monday
  // without having seen Levi's.
  levi.reviews = { [MONDAY]: done('2026-12-20T19:03:00.000Z') };
  levi.sync.noteReviewChanged(MONDAY);
  parent.reviews = {
    [MONDAY]: done('2026-12-21T14:00:00.000Z', { recordedBy: 'parent' }),
  };
  parent.sync.noteReviewChanged(MONDAY);
  await parent.sync.syncNow();
  assert.equal(db.lsa_reviews[0].reviewed_at, '2026-12-21T14:00:00.000Z');

  await levi.sync.syncNow();
  assert.equal(db.lsa_reviews[0].reviewed_at, '2026-12-20T19:03:00.000Z',
    'earliest Done wins in the family copy');
  assert.equal(db.lsa_reviews[0].recorded_by, 'levi');
  await parent.sync.syncNow();
  assert.equal(parent.reviews[MONDAY].reviewedAt, '2026-12-20T19:03:00.000Z');
  assert.equal(parent.reviews[MONDAY].recordedBy, 'levi');

  // A stale partial from a third phone cannot un-done it.
  const stale = makeDevice(db, {
    role: 'parent',
    reviews: { [MONDAY]: partial(['monday']) },
    enabled: true,
  });
  stale.sync.noteReviewChanged(MONDAY);
  await stale.sync.syncNow();
  assert.equal(db.lsa_reviews[0].reviewed_at, '2026-12-20T19:03:00.000Z');
  assert.equal(stale.reviews[MONDAY].reviewedAt, '2026-12-20T19:03:00.000Z');
});

test('stale review write re-reads and merges instead of overwriting', async () => {
  const db = makeDb();
  const levi = makeDevice(db, {
    role: 'levi',
    reviews: { [MONDAY]: partial(['monday', 'tuesday']) },
    enabled: true,
  });
  const parent = makeDevice(db, { role: 'parent', enabled: true });
  await levi.sync.syncNow();
  await parent.sync.syncNow();

  // Both mark more days from the same base version.
  levi.reviews = { [MONDAY]: partial(['monday', 'tuesday', 'wednesday']) };
  levi.sync.noteReviewChanged(MONDAY);
  parent.reviews = { [MONDAY]: partial(['monday', 'tuesday', 'thursday']) };
  parent.sync.noteReviewChanged(MONDAY);
  await levi.sync.syncNow();
  const result = await parent.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.deepEqual(plain(db.lsa_reviews[0].days_reviewed),
    ['monday', 'tuesday', 'wednesday', 'thursday'], 'union, no lost marks');
  assert.deepEqual(plain(parent.reviews[MONDAY].daysReviewed),
    ['monday', 'tuesday', 'wednesday', 'thursday']);
});

test('toggle on with differing links shows both; no silent overwrite', async () => {
  const db = makeDb();
  const first = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  await first.sync.syncNow();

  const second = makeDevice(db, { role: 'parent', link: LINK_B });
  second.sync.setEnabled(true);
  const result = await second.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(second.link, LINK_B, 'typed link not silently replaced');
  assert.equal(db.lsa_family_settings[0].source_url, LINK_A,
    'family link not silently overwritten');
  const conflict = second.sync.getStatus().linkConflict;
  assert.equal(conflict.localUrl, LINK_B);
  assert.equal(conflict.familyUrl, LINK_A);

  // Choosing the family link replaces this phone's link.
  await second.sync.resolveLinkConflict('family');
  assert.equal(second.link, LINK_A);
  assert.equal(second.sync.getStatus().linkConflict, null);
});

test('link conflict: choosing this phone re-applies knowingly', async () => {
  const db = makeDb();
  const first = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  await first.sync.syncNow();
  const second = makeDevice(db, { role: 'parent', link: LINK_B, enabled: true });
  await second.sync.syncNow();
  assert.ok(second.sync.getStatus().linkConflict);

  const result = await second.sync.resolveLinkConflict('mine');
  assert.equal(result.status, 'ok');
  assert.equal(db.lsa_family_settings[0].source_url, LINK_B);
  assert.equal(second.sync.getStatus().linkConflict, null);

  // The first phone adopts the new family link on its next reconcile.
  await first.sync.syncNow();
  assert.equal(first.link, LINK_B);
});

test('link edited on two phones: second editor gets the conflict', async () => {
  const db = makeDb();
  const a = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  const b = makeDevice(db, { role: 'parent', enabled: true });
  await a.sync.syncNow();
  await b.sync.syncNow();
  assert.equal(b.link, LINK_A);

  const LINK_C = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda-c?e=synthetic';
  a.link = LINK_B;
  a.sync.noteLinkChanged(LINK_B);
  await a.sync.syncNow();
  assert.equal(db.lsa_family_settings[0].source_url, LINK_B);

  // B edits from the stale copy: its edit must not overwrite A's.
  b.link = LINK_C;
  b.sync.noteLinkChanged(LINK_C);
  const result = await b.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(db.lsa_family_settings[0].source_url, LINK_B, 'not overwritten');
  const conflict = b.sync.getStatus().linkConflict;
  assert.equal(conflict.localUrl, LINK_C);
  assert.equal(conflict.familyUrl, LINK_B);
  assert.equal(b.link, LINK_C, 'unsaved edit stays visible until chosen');

  await b.sync.resolveLinkConflict('family');
  assert.equal(b.link, LINK_B);
});

test('link removal syncs as an empty family link', async () => {
  const db = makeDb();
  const a = makeDevice(db, { role: 'parent', link: LINK_A, enabled: true });
  const b = makeDevice(db, { role: 'parent', enabled: true });
  await a.sync.syncNow();
  await b.sync.syncNow();
  a.link = '';
  a.sync.noteLinkChanged('');
  await a.sync.syncNow();
  assert.equal(db.lsa_family_settings[0].source_url, '');
  await b.sync.syncNow();
  assert.equal(b.link, '');
});

test('pre-4B local records push on first sync without a dirty flag', async () => {
  const db = makeDb();
  const device = makeDevice(db, {
    role: 'levi',
    reviews: { [MONDAY]: done('2026-12-20T19:03:00.000Z') },
    enabled: true,
  });
  assert.equal(device.sync.getStatus().pendingCount, 1);
  await device.sync.syncNow();
  assert.equal(db.lsa_reviews.length, 1);
  assert.equal(device.sync.getStatus().pendingCount, 0);
});

test('migration: RLS, revoke-all grants, versioned RPCs, no Realtime', () => {
  const sql = read('supabase/migrations/202612240001_create_lsa_family_sync.sql');
  for (const table of ['lsa_family_settings', 'lsa_reviews']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(sql, new RegExp(
      `revoke all on public\\.${table} from authenticated, anon, public;`));
    assert.match(sql, new RegExp(`grant select, insert on public\\.${table} to authenticated;`));
    assert.doesNotMatch(sql, new RegExp(
      `grant\\s+(?:[a-z]+,\\s*)*(?:update|delete)\\b[^;]*on public\\.${table}`, 'i'));
  }
  assert.match(sql, /update_lsa_family_settings_with_version/);
  assert.match(sql, /update_lsa_review_with_version/);
  assert.match(sql, /security definer/);
  assert.match(sql, /extract\(isodow from monday_date\) = 1/);
  // No Realtime publication adds (verification query mentions it only).
  assert.doesNotMatch(sql, /alter publication supabase_realtime add table public\.lsa/);
  // No real link or agenda content in the migration.
  assert.doesNotMatch(sql, /sharepoint\.com/);
});
