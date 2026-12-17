import assert from 'node:assert/strict';
import test from 'node:test';

import { allowanceDeposit, currentBalance, dueAllowancePaydays } from '../violet-dineros/model.js';
import {
  FAMILY_STORAGE_KEY,
  canApplyChange,
  createFamilySync,
  goalToRow,
  profileToRow,
  rowToGoal,
  rowToProfile,
  rowToTransaction,
  shortfallCents,
  transactionToRow,
  validSyncedState,
} from '../violet-dineros/sync.js';

const clone = value => JSON.parse(JSON.stringify(value));
const USER = 'family-user';

// --- Fake Supabase: shared in-memory tables, version-checking RPCs, -------
// --- duplicate inserts raise 23505 like Postgres. --------------------------

function makeDb() {
  return { lwvd_profiles: [], lwvd_transactions: [], lwvd_goals: [], channels: [] };
}

function makeClient(db, userId, hooks = {}) {
  return {
    from(table) {
      return {
        select() {
          const filters = [];
          let orderColumn = null;
          let range = null;
          const query = {
            eq(column, value) {
              filters.push([column, value]);
              return query;
            },
            order(column) {
              orderColumn = column;
              return query;
            },
            range(from, to) {
              range = [from, to];
              return query;
            },
            then(resolve, reject) {
              let rows = db[table]
                .filter(row => filters.every(([column, value]) => row[column] === value))
                .map(clone);
              if (orderColumn) {
                rows.sort((a, b) => String(a[orderColumn]).localeCompare(String(b[orderColumn])));
              }
              if (range) rows = rows.slice(range[0], range[1] + 1);
              // Supabase caps one response at 1,000 rows by default.
              rows = rows.slice(0, 1000);
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            },
          };
          return query;
        },
        async insert(row) {
          hooks.onInsert?.(table, row);
          const injected = hooks.insertError?.(table, row);
          if (injected) return { data: null, error: injected };
          const duplicate = db[table].some(
            existing =>
              existing.user_id === row.user_id &&
              existing.profile_key === row.profile_key &&
              (table === 'lwvd_profiles' || existing.id === row.id),
          );
          if (duplicate) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          }
          db[table].push(clone(row));
          return { data: null, error: null };
        },
      };
    },
    async rpc(name, params) {
      hooks.onRpc?.(name, params);
      const table = name.includes('_profile_')
        ? 'lwvd_profiles'
        : name.includes('_transaction_')
          ? 'lwvd_transactions'
          : 'lwvd_goals';
      const row = db[table].find(
        existing =>
          existing.user_id === userId &&
          existing.profile_key === params.p_profile_key &&
          (table === 'lwvd_profiles' || existing.id === params.p_id),
      );
      if (!row || row.version !== params.p_expected_version) return { data: null, error: null };
      for (const [key, value] of Object.entries(params)) {
        if (key.startsWith('p_') && !['p_profile_key', 'p_expected_version', 'p_id'].includes(key)) {
          row[key.slice(2)] = value;
        }
      }
      row.version += 1;
      return { data: clone(row), error: null };
    },
    channel(name) {
      const channel = {
        name,
        handlers: [],
        on(event, filter, callback) {
          channel.handlers.push({ event, filter, callback });
          return channel;
        },
        subscribe() {
          db.channels.push(channel);
          return channel;
        },
      };
      return channel;
    },
    removeChannel(channel) {
      db.channels = db.channels.filter(open => open !== channel);
    },
  };
}

function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
}

let idSequence = 0;
function makeDevice(db, { role = 'parent', identity = 'Rolando', userId = USER, enabled = true, hooks } = {}) {
  const storage = makeStorage();
  const client = makeClient(db, userId, hooks);
  let connectionOverride = null;
  let connectionCalls = 0;
  const sync = createFamilySync({
    storage,
    deviceIdentity: identity,
    createId: () => `op-${++idSequence}`,
    now: () => '2026-12-15T12:00:00.000Z',
    getConnection: async () => {
      connectionCalls += 1;
      return connectionOverride ? connectionOverride() : { client, userId };
    },
  });
  if (role) sync.setRole(role);
  sync.setAccount(userId);
  if (enabled) sync.setEnabled(true);
  return {
    sync,
    storage,
    client,
    get connectionCalls() {
      return connectionCalls;
    },
    setConnection(fn) {
      connectionOverride = fn;
    },
  };
}

const tx = (id, type, amountCents, label, description = id) => ({
  id,
  type,
  amountCents,
  label,
  description,
  createdAt: '2026-12-01T12:00:00.000Z',
});
const goal = (id, targetCents, reservedCents, name = id) => ({
  id,
  name,
  emoji: '🎯',
  targetCents,
  reservedCents,
  archived: false,
});
const blob = (overrides = {}) => ({
  onboarded: true,
  firstName: 'Levi',
  balanceCents: 5000,
  payday: '',
  frequency: '',
  transactions: [tx('tx-allowance', 'income', 1000, 'Allowance'), tx('tx-food', 'expense', 500, 'Food')],
  goals: [goal('goal-bike', 10000, 1000, 'Bike')],
  ...overrides,
});
const docOf = device => JSON.parse(device.storage.getItem(FAMILY_STORAGE_KEY));
const queueOf = device => docOf(device).accounts[USER].queue;
const editTx = (workingCopy, id, amountCents) => ({
  ...workingCopy,
  transactions: workingCopy.transactions.map(item =>
    item.id === id ? { ...item, amountCents } : item,
  ),
});

async function seedFamily(db, profileKey = 'levi', seedBlob = blob()) {
  const parent = makeDevice(db);
  parent.sync.seedFromLocal(profileKey, seedBlob);
  const result = await parent.sync.syncNow();
  assert.equal(result.status, 'ok');
  return parent;
}

test('concurrent parent allowance + kid expense both survive exactly once', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  parent.sync.applyLocalChange('levi', {
    ...parent.sync.getWorkingCopy('levi'),
    transactions: [
      ...parent.sync.getWorkingCopy('levi').transactions,
      tx('tx-parent-allowance', 'income', 2000, 'Allowance'),
    ],
  });
  kid.sync.applyLocalChange('levi', {
    ...kid.sync.getWorkingCopy('levi'),
    transactions: [
      ...kid.sync.getWorkingCopy('levi').transactions,
      tx('tx-kid-expense', 'expense', 300, 'Fun'),
    ],
  });

  await parent.sync.syncNow();
  await kid.sync.syncNow();
  await parent.sync.syncNow();

  for (const device of [parent, kid]) {
    const copy = device.sync.getWorkingCopy('levi');
    const ids = copy.transactions.map(item => item.id);
    assert.equal(new Set(ids).size, ids.length, 'no duplicates');
    assert.deepEqual(
      [...ids].sort(),
      ['tx-allowance', 'tx-food', 'tx-kid-expense', 'tx-parent-allowance'],
    );
    assert.equal(currentBalance(copy), 7200);
    assert.equal(device.sync.getStatus().pendingCount, 0);
    assert.equal(device.sync.getStatus().conflictCount, 0);
  }
  assert.equal(db.lwvd_transactions.filter(row => row.profile_key === 'levi').length, 4);
});

test('same entity edited on two devices conflicts with both versions; mine and family resolve', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  parent.sync.applyLocalChange('levi', editTx(parent.sync.getWorkingCopy('levi'), 'tx-food', 600));
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-food', 700));
  await parent.sync.syncNow();
  const result = await kid.sync.syncNow();

  assert.equal(result.conflictCount, 1);
  const [conflict] = kid.sync.getConflicts();
  assert.equal(conflict.local.amountCents, 700);
  assert.equal(conflict.remote.amountCents, 600);
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents, 600);

  kid.sync.resolveConflict(conflict.id, 'family');
  assert.equal(
    kid.sync.getWorkingCopy('levi').transactions.find(item => item.id === 'tx-food').amountCents,
    600,
  );
  assert.equal(kid.sync.getStatus().conflictCount, 0);

  // Resolve 'mine' on a second conflict: the kid version wins everywhere.
  parent.sync.applyLocalChange('levi', editTx(parent.sync.getWorkingCopy('levi'), 'tx-allowance', 1100));
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-allowance', 1200));
  await parent.sync.syncNow();
  await kid.sync.syncNow();
  const [second] = kid.sync.getConflicts();
  kid.sync.resolveConflict(second.id, 'mine');
  await kid.sync.syncNow();
  await parent.sync.syncNow();
  assert.equal(
    parent.sync.getWorkingCopy('levi').transactions.find(item => item.id === 'tx-allowance')
      .amountCents,
    1200,
  );

  // Identical edits on both devices auto-clean instead of conflicting.
  parent.sync.applyLocalChange('levi', editTx(parent.sync.getWorkingCopy('levi'), 'tx-food', 650));
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-food', 650));
  await parent.sync.syncNow();
  const identical = await kid.sync.syncNow();
  assert.equal(identical.conflictCount, 0);
  assert.equal(identical.pendingCount, 0);
  assert.equal(
    kid.sync.getWorkingCopy('levi').transactions.find(item => item.id === 'tx-food').amountCents,
    650,
  );
});

test('interrupted migration retries without duplicates; backup kept until verified', async () => {
  const db = makeDb();
  let insertsAllowed = 2;
  const hooks = {
    insertError: () => {
      if (insertsAllowed > 0) {
        insertsAllowed -= 1;
        return null;
      }
      return { code: '08006', message: 'connection lost' };
    },
  };
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi', hooks });
  const seedBlob = blob({
    transactions: [
      tx('tx-1', 'income', 1000, 'Allowance'),
      tx('tx-2', 'expense', 200, 'Food'),
      tx('tx-3', 'expense', 300, 'Fun'),
    ],
  });
  kid.sync.seedFromLocal('levi', seedBlob);
  assert.ok(kid.sync.getBackup(), 'backup saved before migration');

  const interrupted = await kid.sync.syncNow();
  assert.equal(interrupted.status, 'partial');
  assert.equal(interrupted.pendingCount, 3); // profile + tx-1 landed, rest waiting
  const unverified = await kid.sync.verifyMigration();
  assert.equal(unverified.verified, false);
  assert.deepEqual([...unverified.missingIds].sort(), ['goal-bike', 'tx-2', 'tx-3']);
  assert.ok(kid.sync.getBackup(), 'backup preserved while unverified');

  insertsAllowed = Number.POSITIVE_INFINITY;
  kid.sync.seedFromLocal('levi', seedBlob); // retrying the seed itself is safe
  assert.equal(kid.sync.getStatus().pendingCount, 3, 'no duplicate ops enqueued');
  const retried = await kid.sync.syncNow();
  assert.equal(retried.status, 'ok');
  assert.equal(db.lwvd_profiles.length, 1);
  assert.equal(db.lwvd_transactions.length, 3);
  assert.equal(db.lwvd_goals.length, 1);

  const verified = await kid.sync.verifyMigration();
  assert.deepEqual(verified, { verified: true, missingIds: [] });
  assert.equal(kid.sync.getBackup(), null, 'backup cleared only after verification');

  await kid.sync.syncNow();
  assert.equal(db.lwvd_transactions.length, 3, 'further syncs create no duplicates');
});

test('stale device cannot resurrect a cloud deletion', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Kid goes offline with a stale copy and adds an unrelated expense.
  const stale = kid.sync.getWorkingCopy('levi');
  kid.sync.applyLocalChange('levi', {
    ...stale,
    transactions: [...stale.transactions, tx('tx-kid-new', 'expense', 100, 'Fun')],
  });
  // Parent deletes tx-food in the meantime.
  const parentCopy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', {
    ...parentCopy,
    transactions: parentCopy.transactions.filter(item => item.id !== 'tx-food'),
  });
  await parent.sync.syncNow();

  await kid.sync.syncNow();
  const kidCopy = kid.sync.getWorkingCopy('levi');
  assert.ok(!kidCopy.transactions.some(item => item.id === 'tx-food'), 'tombstone pulled');
  assert.ok(kidCopy.transactions.some(item => item.id === 'tx-kid-new'), 'own edit kept');

  // A stale save that still contains the deleted transaction re-inserts nothing.
  kid.sync.applyLocalChange('levi', {
    ...kidCopy,
    transactions: [...kidCopy.transactions, tx('tx-food', 'expense', 500, 'Food')],
  });
  assert.equal(kid.sync.getStatus().pendingCount, 0);
  assert.ok(!kid.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-food'));
  await kid.sync.syncNow();
  const foodRows = db.lwvd_transactions.filter(row => row.id === 'tx-food');
  assert.equal(foodRows.length, 1);
  assert.ok(foodRows[0].deleted_at, 'still tombstoned in the cloud');
});

test('over-reservation: one shortfall rule for adds, edits, deletes, resolutions', async () => {
  const overReserved = blob({
    balanceCents: 1200,
    transactions: [tx('tx-food', 'expense', 200, 'Food')],
    goals: [goal('goal-bike', 2000, 1500, 'Bike')],
  });
  assert.equal(shortfallCents(overReserved), 500);
  assert.equal(validSyncedState(overReserved), true, 'warning state, not corruption');
  assert.equal(canApplyChange(overReserved, overReserved), true);

  const db = makeDb();
  const parent = await seedFamily(db, 'levi', overReserved);
  assert.equal(parent.sync.getStatus().overReserved.levi, 500);
  assert.ok(parent.sync.getWorkingCopy('levi'), 'merged state stays usable');

  const apply = next => parent.sync.applyLocalChange('levi', next);
  const copy = () => parent.sync.getWorkingCopy('levi');

  // Adding income reduces the shortfall: allowed.
  apply({ ...copy(), transactions: [...copy().transactions, tx('tx-income', 'income', 100, 'Gift')] });
  assert.equal(parent.sync.getStatus().overReserved.levi, 400);
  // Releasing a reservation: allowed.
  apply({ ...copy(), goals: copy().goals.map(g => ({ ...g, reservedCents: 1400 })) });
  assert.equal(parent.sync.getStatus().overReserved.levi, 300);
  // New expense deepens the hole: blocked, state unchanged.
  assert.throws(
    () => apply({ ...copy(), transactions: [...copy().transactions, tx('tx-more', 'expense', 50, 'Fun')] }),
    /Reservations already exceed/,
  );
  // Reserving more: blocked.
  assert.throws(
    () => apply({ ...copy(), goals: copy().goals.map(g => ({ ...g, reservedCents: 1450 })) }),
    /Reservations already exceed/,
  );
  // Deleting income: blocked.
  assert.throws(
    () => apply({ ...copy(), transactions: copy().transactions.filter(item => item.id !== 'tx-income') }),
    /Reservations already exceed/,
  );
  assert.equal(parent.sync.getStatus().overReserved.levi, 300, 'blocked changes changed nothing');
  // Reducing an expense improves the shortfall: allowed.
  apply(editTx(copy(), 'tx-food', 100));
  assert.equal(parent.sync.getStatus().overReserved.levi, 200);

  // A conflict resolution that would increase the shortfall is blocked too.
  const db2 = makeDb();
  const family = await seedFamily(db2, 'levi', overReserved);
  const kid = makeDevice(db2, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  kid.sync.combineFromLocal('levi', blob({
    balanceCents: 9999,
    transactions: [tx('tx-food', 'expense', 900, 'Food')],
    goals: [],
  }));
  const [conflict] = kid.sync.getConflicts();
  assert.ok(conflict, 'same-id different content conflicted');
  assert.throws(() => kid.sync.resolveConflict(conflict.id, 'mine'), /shortfall/);
  assert.equal(kid.sync.getStatus().conflictCount, 1, 'conflict kept after blocked resolution');
  kid.sync.resolveConflict(conflict.id, 'family');
  assert.equal(kid.sync.getStatus().conflictCount, 0);
  assert.ok(family.sync.getWorkingCopy('levi'));
});

test('child-switch: drafts and queued ops stay bound to their profile; kid cannot see sibling', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi');
  parent.sync.seedFromLocal('violet', blob({
    firstName: 'Violet',
    balanceCents: 3000,
    transactions: [tx('tx-violet-income', 'income', 500, 'Gift')],
    goals: [],
  }));
  await parent.sync.syncNow();

  const draft = parent.sync.createDraft('levi', { amountCents: 250 });
  let selectedProfile = 'violet'; // parent switches child with the draft open
  const leviCopy = parent.sync.getWorkingCopy('levi');
  parent.sync.saveDraft(draft, {
    ...leviCopy,
    transactions: [...leviCopy.transactions, tx('tx-draft', 'expense', 250, 'Fun')],
  });
  assert.equal(selectedProfile, 'violet');
  assert.ok(parent.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-draft'));
  assert.ok(!parent.sync.getWorkingCopy('violet').transactions.some(item => item.id === 'tx-draft'));
  assert.ok(queueOf(parent).every(op => op.profileKey === 'levi'), 'ops carry their profile');
  await parent.sync.syncNow();
  assert.equal(db.lwvd_transactions.filter(row => row.profile_key === 'violet').length, 1);
  assert.ok(
    db.lwvd_transactions.some(row => row.id === 'tx-draft' && row.profile_key === 'levi'),
  );

  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  assert.ok(kid.sync.getWorkingCopy('levi'));
  assert.equal(kid.sync.getWorkingCopy('violet'), null, 'sibling never pulled or cached');
  assert.equal(docOf(kid).accounts[USER].profiles.violet, null);
  assert.throws(
    () => kid.sync.applyLocalChange('violet', blob({ firstName: 'Violet' })),
    /different profile/,
  );
});

test('disabled, signed-out, other account, and re-enable all preserve pending work', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Signed out: queue untouched, working copy (with pending edit) visible.
  kid.setConnection(() => null);
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-food', 550));
  const signedOut = await kid.sync.syncNow();
  assert.equal(signedOut.status, 'signed-out');
  assert.equal(signedOut.pendingCount, 1);
  assert.equal(
    kid.sync.getWorkingCopy('levi').transactions.find(item => item.id === 'tx-food').amountCents,
    550,
  );

  // A different account quarantines this account's copy and queue.
  kid.sync.setAccount('someone-else');
  assert.equal(kid.sync.getWorkingCopy('levi'), null);
  assert.equal(kid.sync.getStatus().pendingCount, 0);
  kid.sync.setAccount(USER);
  assert.equal(kid.sync.getStatus().pendingCount, 1, 'quarantined work restored, not merged away');
  kid.setConnection(null);
  await kid.sync.syncNow();
  assert.equal(kid.sync.getStatus().pendingCount, 0);

  // Disabled: zero connection calls, edits still preserved locally.
  const callsBefore = kid.connectionCalls;
  kid.sync.setEnabled(false);
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-food', 600));
  const disabled = await kid.sync.syncNow();
  assert.equal(disabled.status, 'disabled');
  assert.equal(kid.connectionCalls, callsBefore, 'disabled sync makes no connection calls');

  // Meanwhile the family copy moves on; re-enabling reconciles before upload,
  // so the stale pending edit conflicts instead of overwriting.
  await parent.sync.syncNow(); // parent pulls the kid's earlier synced edit first
  parent.sync.applyLocalChange('levi', editTx(parent.sync.getWorkingCopy('levi'), 'tx-food', 700));
  await parent.sync.syncNow();
  kid.sync.setEnabled(true);
  const reconciled = await kid.sync.syncNow();
  assert.equal(reconciled.conflictCount, 1);
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents, 700);

  // Signing in alone (setAccount) never enables sharing.
  const fresh = makeDevice(db, { role: null, enabled: false });
  fresh.sync.setAccount(USER);
  assert.equal(fresh.sync.getStatus().enabled, false);
  const calls = fresh.connectionCalls;
  assert.equal((await fresh.sync.syncNow()).status, 'disabled');
  assert.equal(fresh.connectionCalls, calls);
});

test('Money Progress stays local; local-only device writes nothing', async () => {
  // Creating an instance + reading status must not touch storage, including
  // today's local-only blob key.
  const storage = makeStorage();
  storage.setItem('lando-world:lwvd:v1', '{"sentinel":true}');
  let connectionCalls = 0;
  const inert = createFamilySync({
    storage,
    getConnection: async () => {
      connectionCalls += 1;
      return null;
    },
  });
  assert.equal(inert.getStatus().enabled, false);
  assert.equal((await inert.syncNow()).status, 'disabled');
  assert.equal(connectionCalls, 0);
  assert.deepEqual([...storage.map.keys()], ['lando-world:lwvd:v1']);
  assert.equal(storage.getItem('lando-world:lwvd:v1'), '{"sentinel":true}');

  const db = makeDb();
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  const progress = { xp: 50, week: '2026-12-14', count: 1, rewarded: false, signatures: [], day: '2026-12-15', expenses: 0, savings: false, peaks: {} };
  kid.sync.seedFromLocal('levi', blob({ moneyProgress: progress }));
  assert.ok(!JSON.stringify(queueOf(kid)).includes('moneyProgress'), 'not in queue payloads');
  assert.ok(!JSON.stringify(queueOf(kid)).includes('"xp"'));
  await kid.sync.syncNow();
  assert.ok(!JSON.stringify(db).includes('moneyProgress'), 'not in upload rows');
  assert.equal(kid.sync.getWorkingCopy('levi').moneyProgress.xp, 50, 'local overlay kept');

  kid.sync.applyLocalChange('levi', {
    ...kid.sync.getWorkingCopy('levi'),
    moneyProgress: { ...progress, xp: 60 },
  });
  assert.equal(kid.sync.getWorkingCopy('levi').moneyProgress.xp, 60);
  assert.equal(kid.sync.getStatus().pendingCount, 0, 'overlay change enqueues nothing');

  // Row mappers whitelist fields even if handed extra data.
  const profileRow = profileToRow(
    { firstName: 'Levi', balanceCents: 1, payday: '', frequency: '', version: 1, enteredBy: 'Levi', lastEditedBy: 'Levi', moneyProgress: progress },
    { userId: USER, profileKey: 'levi' },
  );
  assert.ok(!('moneyProgress' in profileRow));
  assert.deepEqual(rowToProfile(profileRow).firstName, 'Levi');
  const txRow = transactionToRow(
    { ...tx('tx-x', 'income', 100, 'Gift'), version: 1, enteredBy: 'Emily', lastEditedBy: 'Emily', moneyProgress: progress },
    { userId: USER, profileKey: 'levi' },
  );
  assert.equal(rowToTransaction(txRow).amountCents, 100);
  assert.equal(rowToTransaction(txRow).enteredBy, 'Emily');
  const goalRow = goalToRow(
    { ...goal('goal-x', 1000, 100), sortOrder: 2, version: 1, enteredBy: 'Levi', lastEditedBy: 'Levi' },
    { userId: USER, profileKey: 'levi' },
  );
  assert.equal(rowToGoal(goalRow).sortOrder, 2);
});

test('combine: family starting balance wins, dedupe, conflict, tombstone excluded', async () => {
  const db = makeDb();
  const familyBlob = blob({
    transactions: [
      tx('tx-a', 'income', 1000, 'Allowance'),
      tx('tx-c', 'expense', 400, 'Food'),
      tx('tx-d', 'expense', 100, 'Fun'),
    ],
    goals: [goal('goal-g1', 5000, 500, 'Bike')],
  });
  const parent = await seedFamily(db, 'levi', familyBlob);
  const parentCopy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', {
    ...parentCopy,
    transactions: parentCopy.transactions.filter(item => item.id !== 'tx-d'),
  });
  await parent.sync.syncNow();

  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  const localBlob = blob({
    balanceCents: 9999,
    transactions: [
      tx('tx-a', 'income', 1000, 'Allowance'), // identical: dedupe
      tx('tx-b', 'expense', 500, 'Shopping'), // addition
      tx('tx-c', 'expense', 450, 'Food'), // same id, different: conflict
      tx('tx-d', 'expense', 100, 'Fun'), // cloud-deleted: excluded
    ],
    goals: [goal('goal-g2', 3000, 0, 'Game'), goal('goal-g1', 5000, 500, 'Bike')],
  });

  const plan = kid.sync.planCombine('levi', localBlob);
  assert.equal(plan.familyExists, true);
  assert.equal(plan.resultingBalanceCents, 5100, 'family 5000 + 1000 - 400 - 500, never two starting balances');
  assert.deepEqual([...plan.dedupedIds].sort(), ['goal-g1', 'tx-a']);
  assert.deepEqual([...plan.additionIds].sort(), ['goal-g2', 'tx-b']);
  assert.deepEqual(plan.tombstonedIds, ['tx-d']);
  assert.deepEqual(plan.conflicts.map(c => c.entityId), ['tx-c']);
  assert.deepEqual(
    [plan.counts.localTransactions, plan.counts.familyTransactions, plan.counts.combinedTransactions],
    [4, 2, 3],
  );

  kid.sync.combineFromLocal('levi', localBlob);
  assert.ok(kid.sync.getBackup(), 'backup saved before combining');
  const copy = kid.sync.getWorkingCopy('levi');
  assert.equal(copy.balanceCents, 5000, 'family Starting Balance wins');
  assert.ok(copy.transactions.some(item => item.id === 'tx-b'));
  assert.ok(!copy.transactions.some(item => item.id === 'tx-d'));
  assert.equal(copy.transactions.find(item => item.id === 'tx-c').amountCents, 400, 'family version until resolved');
  assert.ok(copy.goals.some(item => item.id === 'goal-g2'));
  const [conflict] = kid.sync.getConflicts();
  assert.equal(conflict.local.amountCents, 450);
  assert.equal(conflict.remote.amountCents, 400);

  await kid.sync.syncNow();
  assert.ok(db.lwvd_transactions.some(row => row.id === 'tx-b'));
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-c').amount_cents, 400);
  kid.sync.resolveConflict(conflict.id, 'mine');
  await kid.sync.syncNow();
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-c').amount_cents, 450);
});

test('queue coalescing: insert+edit, insert+delete, update+delete', async () => {
  const db = makeDb();
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  kid.sync.applyLocalChange('levi', blob({
    transactions: [tx('tx-1', 'income', 1000, 'Allowance')],
    goals: [],
  }));
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-1', 1500));
  let txOps = queueOf(kid).filter(op => op.entityId === 'tx-1');
  assert.equal(txOps.length, 1);
  assert.equal(txOps[0].type, 'insert');
  assert.equal(txOps[0].payload.amountCents, 1500, 'newest payload wins');

  const withTx2 = {
    ...kid.sync.getWorkingCopy('levi'),
    transactions: [...kid.sync.getWorkingCopy('levi').transactions, tx('tx-2', 'expense', 100, 'Fun')],
  };
  kid.sync.applyLocalChange('levi', withTx2);
  kid.sync.applyLocalChange('levi', {
    ...kid.sync.getWorkingCopy('levi'),
    transactions: kid.sync.getWorkingCopy('levi').transactions.filter(item => item.id !== 'tx-2'),
  });
  assert.equal(queueOf(kid).filter(op => op.entityId === 'tx-2').length, 0, 'insert+delete cancels');
  assert.ok(!kid.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-2'));

  await kid.sync.syncNow();
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-1', 1600));
  kid.sync.applyLocalChange('levi', {
    ...kid.sync.getWorkingCopy('levi'),
    transactions: [],
  });
  txOps = queueOf(kid).filter(op => op.entityId === 'tx-1');
  assert.equal(txOps.length, 1);
  assert.equal(txOps[0].type, 'soft-delete');
  assert.equal(txOps[0].baseVersion, 1, 'original baseVersion kept');
  await kid.sync.syncNow();
  assert.ok(db.lwvd_transactions.find(row => row.id === 'tx-1').deleted_at);
});

test('deterministic errors flip to needs-attention and are never auto-retried', async () => {
  const db = makeDb();
  let badInsertAttempts = 0;
  const hooks = {
    onInsert: (table, row) => {
      if (row.id === 'tx-bad') badInsertAttempts += 1;
    },
    insertError: (table, row) =>
      row.id === 'tx-bad' ? { code: '23514', message: 'check constraint violated' } : null,
  };
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi', hooks });
  kid.sync.seedFromLocal('levi', blob({
    transactions: [tx('tx-good', 'income', 1000, 'Allowance'), tx('tx-bad', 'expense', 100, 'Food')],
    goals: [],
  }));
  const result = await kid.sync.syncNow();
  assert.equal(result.needsAttentionCount, 1);
  assert.equal(result.pendingCount, 0);
  assert.ok(db.lwvd_transactions.some(row => row.id === 'tx-good'), 'other ops still pushed');
  assert.ok(
    kid.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-bad'),
    'nothing dropped silently',
  );
  await kid.sync.syncNow();
  assert.equal(badInsertAttempts, 1, 'needs-attention op not retried');
});

test('realtime subscription triggers a sync; disabled is a no-op', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  let changes = 0;
  assert.equal(await kid.sync.subscribeRealtime(() => { changes += 1; }), true);
  const parentCopy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', {
    ...parentCopy,
    transactions: [...parentCopy.transactions, tx('tx-realtime', 'income', 500, 'Allowance')],
  });
  await parent.sync.syncNow();
  assert.ok(!kid.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-realtime'));

  const channel = db.channels.find(open => open.name === `lwvd:${USER}:levi`);
  assert.ok(channel);
  channel.handlers[0].callback({ eventType: 'INSERT' });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(changes, 1);
  assert.ok(kid.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-realtime'));
  assert.equal(kid.sync.unsubscribeRealtime(), true);
  assert.equal(db.channels.length, 0);

  const disabled = makeDevice(db, { role: 'levi', identity: 'Levi', enabled: false });
  assert.equal(await disabled.sync.subscribeRealtime(() => {}), false);
});

test('validation and attribution: bad labels rejected, unknown identity normalized', async () => {
  const db = makeDb();
  const device = makeDevice(db, { role: 'levi', identity: 'Not A Person' });
  assert.throws(
    () => device.sync.applyLocalChange('levi', blob({
      transactions: [tx('tx-x', 'expense', 100, 'Lottery')],
    })),
    /could not be saved/,
  );
  device.sync.applyLocalChange('levi', blob({ goals: [] }));
  assert.ok(queueOf(device).every(op => op.payload.enteredBy === 'Unknown'));
  assert.throws(
    () => createFamilySync({ storage: makeStorage(), getConnection: async () => null })
      .applyLocalChange('levi', blob()),
    /not set up/,
  );
});

test('edit during upload is not lost: mid-flight edit queues and pushes', async () => {
  const db = makeDb();
  let device;
  let edited = false;
  device = makeDevice(db, {
    hooks: {
      onInsert(table, row) {
        // The 500-cent expense insert is in flight; edit it to 900 now.
        if (table === 'lwvd_transactions' && row.id === 'tx-food' && !edited) {
          edited = true;
          device.sync.applyLocalChange(
            'levi',
            editTx(device.sync.getWorkingCopy('levi'), 'tx-food', 900),
          );
        }
      },
    },
  });
  device.sync.seedFromLocal('levi', blob());
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(edited, true);
  const cloud = db.lwvd_transactions.find(row => row.id === 'tx-food');
  assert.equal(cloud.amount_cents, 900, 'cloud holds the mid-flight edit');
  assert.equal(
    device.sync.getWorkingCopy('levi').transactions.find(item => item.id === 'tx-food')
      .amountCents,
    900,
    'local copy keeps the mid-flight edit',
  );
  assert.equal(queueOf(device).length, 0, 'nothing left pending');
});

test('delete during upload is not lost: mid-flight delete tombstones', async () => {
  const db = makeDb();
  let device;
  let deleted = false;
  device = makeDevice(db, {
    hooks: {
      onInsert(table, row) {
        if (table === 'lwvd_transactions' && row.id === 'tx-food' && !deleted) {
          deleted = true;
          const copy = device.sync.getWorkingCopy('levi');
          device.sync.applyLocalChange('levi', {
            ...copy,
            transactions: copy.transactions.filter(item => item.id !== 'tx-food'),
          });
        }
      },
    },
  });
  device.sync.seedFromLocal('levi', blob());
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'ok');
  const cloud = db.lwvd_transactions.find(row => row.id === 'tx-food');
  assert.ok(cloud.deleted_at, 'cloud row is tombstoned, not resurrected');
  assert.ok(
    !device.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-food'),
    'local copy stays deleted',
  );
  assert.equal(queueOf(device).length, 0);
});

test('pull paginates past the 1,000-row response cap', async () => {
  const db = makeDb();
  db.lwvd_profiles.push({
    user_id: USER, profile_key: 'levi', first_name: 'Levi',
    starting_balance_cents: 0, payday: null, frequency: '', version: 1,
    entered_by: 'Rolando', last_edited_by: 'Rolando', deleted_at: null, deleted_by: null,
  });
  // 1,002 transactions: ids sort in creation order, the last is a tombstone
  // that only arrives on the second page.
  for (let i = 0; i < 1002; i += 1) {
    const id = `tx-${String(i).padStart(4, '0')}`;
    db.lwvd_transactions.push({
      user_id: USER, profile_key: 'levi', id, type: 'income', amount_cents: 100,
      label: 'Allowance', description: id, recorded_at: '2026-12-01T12:00:00.000Z',
      version: 1, entered_by: 'Rolando', last_edited_by: 'Rolando',
      deleted_at: i === 1001 ? '2026-12-02T12:00:00.000Z' : null,
      deleted_by: i === 1001 ? 'Rolando' : null,
    });
  }
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  const result = await kid.sync.syncNow();
  assert.equal(result.status, 'ok');
  const copy = kid.sync.getWorkingCopy('levi');
  assert.equal(copy.transactions.length, 1001, 'every live transaction pulled');
  assert.ok(copy.transactions.some(item => item.id === 'tx-1000'), 'second page arrived');
  assert.ok(!copy.transactions.some(item => item.id === 'tx-1001'), 'tombstone honored');
  assert.equal(currentBalance(copy), 100100, 'balance uses the full history');
});

test('delete after failed insert cancels follow-up edits, no stale conflict', async () => {
  const db = makeDb();
  let device;
  let edited = false;
  let failed = false;
  device = makeDevice(db, {
    hooks: {
      onInsert(table, row) {
        if (table === 'lwvd_transactions' && row.id === 'tx-food' && !edited) {
          edited = true;
          device.sync.applyLocalChange(
            'levi',
            editTx(device.sync.getWorkingCopy('levi'), 'tx-food', 900),
          );
        }
      },
      insertError(table, row) {
        if (table === 'lwvd_transactions' && row.id === 'tx-food' && !failed) {
          failed = true;
          return { code: '08006', message: 'network unreachable' };
        }
        return null;
      },
    },
  });
  device.sync.seedFromLocal('levi', blob());
  const first = await device.sync.syncNow();
  assert.equal(first.status, 'partial', 'transient insert failure stops the drain');
  assert.equal(
    queueOf(device).filter(op => op.entityId === 'tx-food').length,
    2,
    'insert + 900-cent follow-up both queued',
  );

  const copy = device.sync.getWorkingCopy('levi');
  device.sync.applyLocalChange('levi', {
    ...copy,
    transactions: copy.transactions.filter(item => item.id !== 'tx-food'),
  });
  const txOps = queueOf(device).filter(op => op.entityId === 'tx-food');
  assert.ok(
    txOps.every(op => op.type === 'soft-delete'),
    'no stale insert/update survives the delete',
  );

  const second = await device.sync.syncNow();
  assert.equal(second.status, 'ok');
  assert.equal(device.sync.getConflicts().length, 0, 'no stale conflict created');
  assert.ok(
    !device.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-food'),
    'expense stays deleted locally',
  );
  const cloud = db.lwvd_transactions.find(row => row.id === 'tx-food');
  assert.ok(!cloud || cloud.deleted_at, 'cloud has no live expense');
  assert.equal(queueOf(device).length, 0);
});

test('delete after insert landed-but-response-lost still tombstones', async () => {
  const db = makeDb();
  let device;
  let edited = false;
  let failed = false;
  device = makeDevice(db, {
    hooks: {
      onInsert(table, row) {
        if (table === 'lwvd_transactions' && row.id === 'tx-food' && !edited) {
          edited = true;
          device.sync.applyLocalChange(
            'levi',
            editTx(device.sync.getWorkingCopy('levi'), 'tx-food', 900),
          );
        }
      },
      insertError(table, row) {
        if (table === 'lwvd_transactions' && row.id === 'tx-food' && !failed) {
          failed = true;
          db[table].push(clone(row)); // insert landed; the response was lost
          return { code: '08006', message: 'network unreachable' };
        }
        return null;
      },
    },
  });
  device.sync.seedFromLocal('levi', blob());
  await device.sync.syncNow();
  const copy = device.sync.getWorkingCopy('levi');
  device.sync.applyLocalChange('levi', {
    ...copy,
    transactions: copy.transactions.filter(item => item.id !== 'tx-food'),
  });
  const result = await device.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(device.sync.getConflicts().length, 0);
  assert.ok(db.lwvd_transactions.find(row => row.id === 'tx-food').deleted_at,
    'landed row is tombstoned, not resurrected');
  assert.ok(
    !device.sync.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-food'),
  );
  assert.equal(queueOf(device).length, 0);
});

test('dispose unsubscribes realtime and bars every later persist', async () => {
  const db = makeDb();
  await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  assert.equal(await kid.sync.subscribeRealtime(() => {}), true);
  assert.equal(db.channels.length, 1);

  assert.equal(kid.sync.dispose(), true);
  assert.equal(db.channels.length, 0, 'removeChannel called for the open channel');
  assert.equal(kid.sync.dispose(), false, 'dispose is idempotent');

  const persisted = kid.storage.getItem(FAMILY_STORAGE_KEY);
  kid.sync.setEnabled(false);
  kid.sync.setRole('parent');
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-food', 123));
  assert.equal((await kid.sync.syncNow()).status, 'disposed');
  assert.equal(await kid.sync.subscribeRealtime(() => {}), false);
  assert.equal(db.channels.length, 0);
  assert.equal(
    kid.storage.getItem(FAMILY_STORAGE_KEY),
    persisted,
    'disposed instance never writes its obsolete doc back',
  );
});

test('replaced instance: old listener cannot re-enable sharing or overwrite an offline edit', async () => {
  const db = makeDb();
  await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  assert.equal(await kid.sync.subscribeRealtime(() => {}), true);
  const oldChannel = db.channels.find(open => open.name === `lwvd:${USER}:levi`);
  assert.ok(oldChannel);
  const oldTrigger = oldChannel.handlers[0].callback;

  // makeFamily() replacement: dispose old, create new over the same storage.
  kid.sync.dispose();
  const replacement = createFamilySync({
    storage: kid.storage,
    deviceIdentity: 'Levi',
    createId: () => `op-${++idSequence}`,
    now: () => '2026-12-15T12:00:00.000Z',
    getConnection: async () => ({ client: kid.client, userId: USER }),
  });
  replacement.setEnabled(false);
  const copy = replacement.getWorkingCopy('levi');
  replacement.applyLocalChange('levi', {
    ...copy,
    transactions: [...copy.transactions, tx('tx-offline', 'expense', 250, 'Food')],
  });

  // The old instance's listener fires after replacement.
  oldTrigger({ eventType: 'INSERT' });
  await new Promise(resolve => setTimeout(resolve, 30));

  const doc = JSON.parse(kid.storage.getItem(FAMILY_STORAGE_KEY));
  assert.equal(doc.enabled, false, 'sharing stays off');
  assert.ok(
    doc.accounts[USER].profiles.levi.transactions.some(item => item.id === 'tx-offline'),
    'offline edit intact',
  );
  assert.ok(replacement.getWorkingCopy('levi').transactions.some(item => item.id === 'tx-offline'));
});

test('in-flight sync disposed mid-flight does not persist on resume', async () => {
  const db = makeDb();
  await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  let releaseConnection;
  kid.setConnection(() => new Promise(resolve => { releaseConnection = resolve; }));
  const persisted = kid.storage.getItem(FAMILY_STORAGE_KEY);
  const inFlight = kid.sync.syncNow();
  kid.sync.dispose();
  releaseConnection({ client: kid.client, userId: USER });
  await inFlight;
  assert.equal(
    kid.storage.getItem(FAMILY_STORAGE_KEY),
    persisted,
    'resumed sync never writes the obsolete doc back',
  );
});

test('replace: this phone wins, shared-only records tombstone, backup saved first', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // This phone's version: different starting balance, snack edited, the
  // shared allowance and bike goal missing, one new gift entry.
  const local = blob({
    balanceCents: 4200,
    transactions: [
      tx('tx-food', 'expense', 700, 'Food'),
      tx('tx-gift', 'income', 2000, 'Gift'),
    ],
    goals: [],
  });
  const plan = kid.sync.planReplace('levi', local);
  assert.deepEqual(plan.removed, { transactions: 1, goals: 1 });
  assert.deepEqual(plan.added, { transactions: 1, goals: 0 });
  assert.deepEqual(plan.changed, { transactions: 1, goals: 0 });
  assert.equal(plan.resultingBalanceCents, 4200 - 700 + 2000);

  kid.sync.replaceFromLocal('levi', local);
  const backup = kid.sync.getBackup();
  assert.ok(backup, 'backup saved before replacing');
  assert.equal(backup.blob.balanceCents, 4200, 'this phone version backed up');
  assert.equal(
    kid.sync.getReplacementBackup().blob.balanceCents, 5000,
    'replaced shared version backed up durably',
  );
  assert.equal(currentBalance(kid.sync.getWorkingCopy('levi')), 5500);

  const result = await kid.sync.syncNow();
  assert.equal(result.status, 'ok');
  // Shared-only records are tombstoned in the cloud, never hard-deleted.
  const allowance = db.lwvd_transactions.find(row => row.id === 'tx-allowance');
  assert.ok(allowance.deleted_at, 'shared-only entry tombstoned');
  const bike = db.lwvd_goals.find(row => row.id === 'goal-bike');
  assert.ok(bike.deleted_at, 'shared-only goal tombstoned');
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents, 700);
  assert.equal(db.lwvd_profiles[0].starting_balance_cents, 4200);

  // Verification clears the migration backup, never the recovery backup:
  // overwritten balances and edited values stay recoverable after sync,
  // and across a reload (new instance over the same storage).
  const verified = await kid.sync.verifyMigration();
  assert.equal(verified.verified, true);
  assert.equal(kid.sync.getBackup(), null, 'migration backup cleared after verification');
  assert.equal(
    kid.sync.getReplacementBackup().blob.balanceCents, 5000,
    'replacement backup retained after verification',
  );
  const reloaded = createFamilySync({
    storage: kid.storage,
    deviceIdentity: 'Levi',
    getConnection: async () => ({ client: kid.client, userId: USER }),
  });
  assert.equal(
    reloaded.getReplacementBackup().blob.transactions.find(item => item.id === 'tx-food').amountCents,
    500,
    'edited shared value recoverable after reload',
  );

  // The parent phone converges on this phone's version.
  await parent.sync.syncNow();
  const copy = parent.sync.getWorkingCopy('levi');
  assert.equal(currentBalance(copy), 5500);
  assert.deepEqual(copy.transactions.map(item => item.id).sort(), ['tx-food', 'tx-gift']);
  assert.equal(copy.goals.length, 0);
});

test('replace: a change landing meanwhile conflicts instead of being overwritten', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Parent edits the snack after the kid phone last synced.
  parent.sync.applyLocalChange('levi', editTx(parent.sync.getWorkingCopy('levi'), 'tx-food', 900));
  await parent.sync.syncNow();

  kid.sync.replaceFromLocal('levi', blob({
    transactions: [tx('tx-allowance', 'income', 1000, 'Allowance'), tx('tx-food', 'expense', 700, 'Food')],
  }));
  await kid.sync.syncNow();
  const conflicts = kid.sync.getConflicts();
  assert.equal(conflicts.length, 1, 'stale replace surfaces a conflict');
  assert.equal(conflicts[0].entityId, 'tx-food');
  assert.equal(
    db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents, 900,
    'newer shared change not silently overwritten',
  );
});

test('replace: refused while same-item conflicts are waiting', async () => {
  const db = makeDb();
  const parent = await seedFamily(db);
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  parent.sync.applyLocalChange('levi', editTx(parent.sync.getWorkingCopy('levi'), 'tx-food', 900));
  await parent.sync.syncNow();
  kid.sync.applyLocalChange('levi', editTx(kid.sync.getWorkingCopy('levi'), 'tx-food', 700));
  await kid.sync.syncNow();
  assert.equal(kid.sync.getConflicts().length, 1);
  assert.throws(() => kid.sync.replaceFromLocal('levi', blob()), /Review the changes/);
});

test('planCombine: Starting Balance difference alone is a choice, not a silent skip', async () => {
  const db = makeDb();
  await seedFamily(db, 'levi', blob({ balanceCents: 5000, transactions: [], goals: [] }));
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // $90 on this phone, $50 shared, no entries either way.
  const plan = kid.sync.planCombine('levi', blob({ balanceCents: 9000, transactions: [], goals: [] }));
  assert.equal(plan.additionIds.length, 0);
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.profileDiffers, true, 'profile difference must surface the choice');

  const same = kid.sync.planCombine('levi', blob({ balanceCents: 5000, transactions: [], goals: [] }));
  assert.equal(same.profileDiffers, false, 'identical profile may skip');
});

test('replacement backup is filtered by role: sibling hidden, parent retains access', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'violet', blob({ firstName: 'Violet' }));
  await parent.sync.syncNow();
  parent.sync.replaceFromLocal('violet', blob({ firstName: 'Violet', balanceCents: 4200 }));
  assert.equal(parent.sync.getReplacementBackup().profileKey, 'violet', 'parent can export it');

  // Same phone becomes Levi's: Violet's backup is neither returned nor
  // offered for export, but it is retained, not deleted.
  parent.sync.setRole('levi');
  assert.equal(parent.sync.getReplacementBackup(), null, 'sibling backup hidden on a kid phone');
  assert.equal(parent.sync.getBackup(), null, 'migration backup filtered the same way');

  parent.sync.setRole('violet');
  assert.equal(parent.sync.getReplacementBackup().profileKey, 'violet', 'own backup visible');

  parent.sync.setRole('parent');
  assert.equal(
    parent.sync.getReplacementBackup().blob.balanceCents, 5000,
    'parent access retained after role round trip',
  );

  parent.sync.setRole(null);
  assert.equal(parent.sync.getReplacementBackup(), null, 'no role, no backup');
});

// --- Automatic Allowance ---------------------------------------------------
const allowanceBlob = (overrides = {}) => blob({
  payday: '2026-12-20',
  frequency: 'weekly',
  allowanceAmountCents: 1500,
  allowanceEnabled: true,
  allowanceStartsOn: '2026-12-20',
  transactions: [],
  goals: [],
  ...overrides,
});
const postDue = (device, profileKey, today) => {
  const copy = device.sync.getWorkingCopy(profileKey);
  const existing = new Set([
    ...copy.transactions.map(item => item.id),
    ...device.sync.getDeletedTransactionIds(profileKey),
  ]);
  const due = dueAllowancePaydays(copy, existing, today);
  if (due.length) {
    device.sync.applyLocalChange(profileKey, {
      ...copy,
      transactions: [...copy.transactions, ...due.map(payday => allowanceDeposit(payday, copy.allowanceAmountCents))],
    });
  }
  return due;
};

test('allowance profile fields round-trip through row mappers and RPC params', async () => {
  const row = profileToRow(
    { firstName: 'Levi', balanceCents: 5000, payday: '2026-12-20', frequency: 'weekly', allowanceAmountCents: 1500, allowanceEnabled: true, allowanceStartsOn: '2026-12-20', version: 1, enteredBy: 'Rolando', lastEditedBy: 'Rolando' },
    { userId: USER, profileKey: 'levi' },
  );
  assert.equal(row.allowance_amount_cents, 1500);
  assert.equal(row.allowance_enabled, true);
  assert.equal(row.allowance_starts_on, '2026-12-20');
  const profile = rowToProfile(row);
  assert.equal(profile.allowanceAmountCents, 1500);
  assert.equal(profile.allowanceEnabled, true);
  assert.equal(profile.allowanceStartsOn, '2026-12-20');
  // A row from before the migration has no allowance columns: off.
  const legacy = rowToProfile({ first_name: 'Levi', starting_balance_cents: 5000, payday: null, frequency: '', version: 1 });
  assert.equal(legacy.allowanceAmountCents, null);
  assert.equal(legacy.allowanceEnabled, false);
  assert.equal(legacy.allowanceStartsOn, '');

  const rpcCalls = [];
  const db = makeDb();
  const parent = makeDevice(db, { hooks: { onRpc: (name, params) => rpcCalls.push([name, params]) } });
  parent.sync.seedFromLocal('levi', allowanceBlob());
  await parent.sync.syncNow();
  assert.equal(db.lwvd_profiles[0].allowance_amount_cents, 1500, 'seed insert carries the fields');
  parent.sync.applyLocalChange('levi', { ...parent.sync.getWorkingCopy('levi'), allowanceAmountCents: 2000 });
  await parent.sync.syncNow();
  const profileRpc = rpcCalls.filter(([name]) => name.includes('_profile_')).at(-1);
  assert.equal(profileRpc[1].p_allowance_amount_cents, 2000);
  assert.equal(profileRpc[1].p_allowance_enabled, true);
  assert.equal(profileRpc[1].p_allowance_starts_on, '2026-12-20');
  assert.equal(db.lwvd_profiles[0].allowance_amount_cents, 2000);
});

test('old blob without allowance fields seeds with the feature off', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', blob({ transactions: [], goals: [] }));
  const copy = parent.sync.getWorkingCopy('levi');
  assert.equal(copy.allowanceAmountCents, null);
  assert.equal(copy.allowanceEnabled, false);
  assert.equal(copy.allowanceStartsOn, '');
  assert.equal(db.lwvd_profiles[0].allowance_enabled, false);
  assert.deepEqual(postDue(parent, 'levi', '2027-01-10'), []);
});

test('parent and kid phones posting the same payday dedupe to one deposit', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Both open on payday before either syncs: identical deterministic rows.
  assert.deepEqual(postDue(parent, 'levi', '2026-12-20'), ['2026-12-20']);
  assert.deepEqual(postDue(kid, 'levi', '2026-12-20'), ['2026-12-20']);
  await parent.sync.syncNow();
  await kid.sync.syncNow();
  await parent.sync.syncNow();

  const rows = db.lwvd_transactions.filter(row => row.id === 'allowance-2026-12-20');
  assert.equal(rows.length, 1, 'exactly one deposit in the cloud');
  assert.equal(rows[0].amount_cents, 1500);
  assert.equal(kid.sync.getConflicts().length, 0, 'identical content is not a conflict');
  assert.equal(parent.sync.getConflicts().length, 0);
  assert.equal(currentBalance(kid.sync.getWorkingCopy('levi')), 6500);
  assert.equal(currentBalance(parent.sync.getWorkingCopy('levi')), 6500);
  // Catch-up after a month closed posts each missed Sunday once.
  assert.deepEqual(postDue(kid, 'levi', '2027-01-10'), ['2026-12-27', '2027-01-03', '2027-01-10']);
  await kid.sync.syncNow();
  assert.deepEqual(postDue(kid, 'levi', '2027-01-10'), [], 'nothing re-posts');
});

test('amount changed while a phone was offline becomes a conflict, never a double', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Kid phone posts offline at the old amount; parent raises the amount
  // and posts the same payday at the new amount, syncing first.
  postDue(kid, 'levi', '2026-12-20');
  parent.sync.applyLocalChange('levi', { ...parent.sync.getWorkingCopy('levi'), allowanceAmountCents: 2000 });
  postDue(parent, 'levi', '2026-12-20');
  await parent.sync.syncNow();
  await kid.sync.syncNow();

  const rows = db.lwvd_transactions.filter(row => row.id === 'allowance-2026-12-20');
  assert.equal(rows.length, 1, 'still one deposit');
  assert.equal(rows[0].amount_cents, 2000);
  const conflicts = kid.sync.getConflicts();
  assert.equal(conflicts.length, 1, 'a human chooses, nothing silently doubles');
  assert.equal(conflicts[0].entity, 'transaction');
  assert.equal(conflicts[0].local.amountCents, 1500);
  assert.equal(conflicts[0].remote.amountCents, 2000);
});

test('parent-deleted allowance stays skipped on every phone', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();
  postDue(parent, 'levi', '2026-12-20');
  await parent.sync.syncNow();
  await kid.sync.syncNow();

  // Parent deletes the deposit: skip this period for good.
  const parentCopy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', {
    ...parentCopy,
    transactions: parentCopy.transactions.filter(item => item.id !== 'allowance-2026-12-20'),
  });
  await parent.sync.syncNow();
  await kid.sync.syncNow();

  assert.deepEqual(kid.sync.getDeletedTransactionIds('levi'), ['allowance-2026-12-20']);
  assert.deepEqual(postDue(kid, 'levi', '2026-12-26'), [], 'skipped payday never re-posts');
  assert.deepEqual(postDue(parent, 'levi', '2026-12-26'), []);
  assert.equal(currentBalance(kid.sync.getWorkingCopy('levi')), 5000);
  // Later paydays still post normally.
  assert.deepEqual(postDue(kid, 'levi', '2026-12-27'), ['2026-12-27']);
});

test('known limitation: schedule changed while a phone is offline posts two visible deposits', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Parent moves payday Sunday -> Monday (restart: first Monday after
  // today) while the kid phone is offline on the old Sunday schedule.
  parent.sync.applyLocalChange('levi', {
    ...parent.sync.getWorkingCopy('levi'),
    payday: '2026-12-21',
    allowanceStartsOn: '2026-12-21',
  });
  await parent.sync.syncNow();
  // Kid phone opens Sunday offline and posts; parent phone posts Monday.
  assert.deepEqual(postDue(kid, 'levi', '2026-12-20'), ['2026-12-20']);
  assert.deepEqual(postDue(parent, 'levi', '2026-12-21'), ['2026-12-21']);
  await parent.sync.syncNow();
  await kid.sync.syncNow();
  await parent.sync.syncNow();

  // Two deposits for one week, both visible: dedupe cannot merge
  // different IDs. This is the documented limitation, not a silent loss.
  const ids = parent.sync.getWorkingCopy('levi').transactions.map(item => item.id).sort();
  assert.deepEqual(ids, ['allowance-2026-12-20', 'allowance-2026-12-21']);
  // Parent deletes the extra; the tombstone keeps it deleted everywhere.
  const copy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', {
    ...copy,
    transactions: copy.transactions.filter(item => item.id !== 'allowance-2026-12-20'),
  });
  await parent.sync.syncNow();
  await kid.sync.syncNow();
  assert.deepEqual(
    kid.sync.getWorkingCopy('levi').transactions.map(item => item.id),
    ['allowance-2026-12-21'],
  );
  assert.deepEqual(postDue(kid, 'levi', '2026-12-27'), [], 'deleted extra never re-posts');
});

test('allowance fields survive combine (family wins) and replace (this phone wins)', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  const localDifferent = allowanceBlob({ allowanceAmountCents: 999, allowanceEnabled: false, allowanceStartsOn: '' });
  const plan = kid.sync.planCombine('levi', localDifferent);
  assert.equal(plan.profileDiffers, true, 'allowance difference surfaces the choice');
  kid.sync.combineFromLocal('levi', localDifferent);
  let copy = kid.sync.getWorkingCopy('levi');
  assert.equal(copy.allowanceAmountCents, 1500, 'combine keeps the family allowance');
  assert.equal(copy.allowanceEnabled, true);
  assert.equal(copy.allowanceStartsOn, '2026-12-20');

  kid.sync.replaceFromLocal('levi', allowanceBlob({ allowanceAmountCents: 2500, allowanceStartsOn: '2026-12-27' }));
  copy = kid.sync.getWorkingCopy('levi');
  assert.equal(copy.allowanceAmountCents, 2500, 'replace carries this phone allowance');
  assert.equal(copy.allowanceStartsOn, '2026-12-27');
  await kid.sync.syncNow();
  assert.equal(db.lwvd_profiles[0].allowance_amount_cents, 2500);
  assert.equal(db.lwvd_profiles[0].allowance_starts_on, '2026-12-27');
  await parent.sync.syncNow();
  assert.equal(parent.sync.getWorkingCopy('levi').allowanceAmountCents, 2500);
});

test('profile conflict carries allowance fields on both sides', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  parent.sync.applyLocalChange('levi', { ...parent.sync.getWorkingCopy('levi'), allowanceAmountCents: 2000 });
  await parent.sync.syncNow();
  // Kid phone, still on the old profile version, edits the name.
  kid.sync.applyLocalChange('levi', { ...kid.sync.getWorkingCopy('levi'), firstName: 'Levi B' });
  await kid.sync.syncNow();

  const conflicts = kid.sync.getConflicts();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].entity, 'profile');
  assert.equal(conflicts[0].remote.allowanceAmountCents, 2000);
  assert.equal(conflicts[0].local.allowanceAmountCents, 1500);
  assert.equal(conflicts[0].local.allowanceEnabled, true);
  kid.sync.resolveConflict(conflicts[0].id, 'family');
  const copy = kid.sync.getWorkingCopy('levi');
  assert.equal(copy.allowanceAmountCents, 2000, 'family allowance kept after resolution');
  assert.equal(copy.allowanceStartsOn, '2026-12-20');
});

test('parent deletes a never-synced deposit: skip survives sync, never re-posts', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const kid = makeDevice(db, { role: 'levi', identity: 'Levi' });
  await kid.sync.syncNow();

  // Payday deposit posts on the parent phone while offline (insert queued,
  // never attempted), and the parent deletes it before any sync. A plain
  // insert+delete would cancel out entirely and the allowance would
  // re-post next open; a deterministic allowance ID must keep its skip.
  assert.deepEqual(postDue(parent, 'levi', '2026-12-20'), ['2026-12-20']);
  const copy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', { ...copy, transactions: [] });
  assert.ok(parent.sync.getDeletedTransactionIds('levi').includes('allowance-2026-12-20'),
    'deleted ID visible to the posting check before sync');
  assert.deepEqual(postDue(parent, 'levi', '2026-12-20'), [], 'no re-post before sync');

  await parent.sync.syncNow();
  const row = db.lwvd_transactions.find(item => item.id === 'allowance-2026-12-20');
  assert.ok(row?.deleted_at, 'tombstone row lands in the cloud');
  assert.deepEqual(postDue(parent, 'levi', '2026-12-20'), [], 'no re-post after sync');

  await kid.sync.syncNow();
  assert.deepEqual(postDue(kid, 'levi', '2026-12-20'), [], 'kid phone honors the skip');
  assert.deepEqual(postDue(kid, 'levi', '2026-12-27'), ['2026-12-27'], 'later payday still posts');
});

test('failed storage write rolls back: allowance not left in memory, retry posts', async () => {
  const db = makeDb();
  const parent = await seedFamily(db, 'levi', allowanceBlob());
  const persistedBefore = parent.storage.getItem(FAMILY_STORAGE_KEY);

  // Storage quota failure on the posting save: applyLocalChange mutates
  // cache + queue before writing, so without rollback the deposit would
  // stay in memory, retries would find nothing due, and a later unrelated
  // save could persist it despite the "money is unchanged" error.
  const realSetItem = parent.storage.setItem;
  parent.storage.setItem = () => { throw Error('QuotaExceededError'); };
  assert.throws(() => postDue(parent, 'levi', '2026-12-20'), /QuotaExceededError/);
  parent.storage.setItem = realSetItem;

  const copy = parent.sync.getWorkingCopy('levi');
  assert.deepEqual(copy.transactions, [], 'deposit rolled back from the working copy');
  assert.equal(parent.sync.getStatus().pendingCount, 0, 'no queued op left behind');
  assert.equal(parent.storage.getItem(FAMILY_STORAGE_KEY), persistedBefore,
    'persisted doc untouched by the failed save');

  // Retry on next open finds the payday still due and posts it for real.
  assert.deepEqual(postDue(parent, 'levi', '2026-12-20'), ['2026-12-20']);
  assert.equal(parent.sync.getWorkingCopy('levi').transactions.length, 1);
});

test('failed save during an active sync does not detach it from the doc', async () => {
  const db = makeDb();
  let parent;
  let armed = false;
  const hooks = {
    onRpc() {
      if (!armed) return;
      armed = false;
      // A rejected edit lands while the first op is on the wire: storage
      // throws, so applyLocalChange rolls back. The rollback must not
      // swap the doc out from under the running sync — its acks would
      // update detached objects while save() persists the replacement,
      // leaving uploaded ops queued with stale local versions.
      const realSetItem = parent.storage.setItem;
      parent.storage.setItem = () => { throw Error('QuotaExceededError'); };
      const copy = parent.sync.getWorkingCopy('levi');
      assert.throws(() => parent.sync.applyLocalChange('levi', {
        ...copy,
        transactions: copy.transactions.map(item =>
          item.id === 'tx-food' ? { ...item, amountCents: 999 } : item),
        goals: copy.goals.map(item => ({ ...item, reservedCents: 999 })),
      }), /QuotaExceededError/);
      parent.storage.setItem = realSetItem;
    },
  };
  parent = makeDevice(db, { hooks });
  parent.sync.seedFromLocal('levi', blob());
  assert.equal((await parent.sync.syncNow()).status, 'ok');

  const copy = parent.sync.getWorkingCopy('levi');
  parent.sync.applyLocalChange('levi', {
    ...copy,
    transactions: copy.transactions.map(item =>
      item.id === 'tx-food' ? { ...item, amountCents: 600 } : item),
    goals: copy.goals.map(item => ({ ...item, reservedCents: 1500 })),
  });
  assert.equal(parent.sync.getStatus().pendingCount, 2);

  armed = true;
  const result = await parent.sync.syncNow();
  assert.equal(result.status, 'ok');
  assert.equal(parent.sync.getStatus().pendingCount, 0, 'uploaded ops acked out of the live queue');
  assert.deepEqual(queueOf(parent), [], 'persisted queue empty after sync');
  const after = parent.sync.getWorkingCopy('levi');
  assert.equal(after.transactions.find(item => item.id === 'tx-food').amountCents, 600,
    'uploaded edit kept, rejected edit rolled back');
  assert.equal(after.goals[0].reservedCents, 1500);
  assert.equal(db.lwvd_transactions.find(row => row.id === 'tx-food').amount_cents, 600);
  assert.equal(db.lwvd_goals[0].reserved_cents, 1500);
  // Local versions acked to the cloud versions, not stale.
  const cache = docOf(parent).accounts[USER].profiles.levi;
  assert.equal(cache.transactions.find(item => item.id === 'tx-food').version,
    db.lwvd_transactions.find(row => row.id === 'tx-food').version);
  assert.equal(cache.goals[0].version, db.lwvd_goals[0].version);
});
