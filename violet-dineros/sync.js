// LWVD Family Sharing sync core (PR A). No UI here: PR B wires setup/status.
//
// Design (spec 2026-12-15 §3, §5–§7, §11):
// - Opt-in per device. While sharing is disabled this module makes no
//   connection calls and never touches today's local-only blob key
//   ('lando-world:lwvd:v1'); the family doc lives under its own key.
// - Per-entity rows (profile / transactions / goals), never a synced blob, so
//   a parent allowance and a kid expense entered at the same time are
//   independent edits. Deletes are tombstones, never hard deletes.
// - Every local mutation enqueues an op carrying baseVersion. Updates go
//   through versioned RPCs; a stale baseVersion is a conflict with both
//   versions kept — never silent last-write-wins on money. Identical
//   conflicts auto-clean (LLT precedent).
// - Money Progress is a local overlay only. Row mappers whitelist fields, so
//   it can never reach an upload row or a queue payload.
// - Over-reservation by merge is a usable warning state, governed by one
//   rule (canApplyChange): a change may not increase the shortfall.

import {
  currentBalance,
  dateParts,
  isAutomaticAllowance,
  reservedBalance,
  validAllowanceFields,
  validGoals,
  validTransactions,
} from './model.js';

export const FAMILY_STORAGE_KEY = 'lando-world:lwvd:family:v1';
export const PROFILE_KEYS = Object.freeze(['levi', 'violet']);

const TABLES = {
  profile: 'lwvd_profiles',
  transaction: 'lwvd_transactions',
  goal: 'lwvd_goals',
};
const RPCS = {
  profile: 'update_lwvd_profile_with_version',
  transaction: 'update_lwvd_transaction_with_version',
  goal: 'update_lwvd_goal_with_version',
};
// Deterministic server rejections: retrying unchanged will fail the same way,
// so the op flips to needs-attention and is never auto-retried. Anything else
// (network, 5xx) stops the drain with ops still pending.
const DETERMINISTIC_CODES = new Set(['23514', '23502', '42501', '22P02', '28000']);
const IDENTITIES = new Set(['Rolando', 'Emily', 'Levi', 'Violet', 'Unknown']);
const ROLES = new Set(['parent', 'levi', 'violet']);

const clone = value => (value == null ? value : JSON.parse(JSON.stringify(value)));
// Transactional snapshot/rollback that preserves object identity. A
// running sync holds references to the account, its queue ops, and the
// profile caches; replacing the doc with a clone on rollback would
// detach it — its acknowledgments would update dead objects while
// save() persists the replacement, leaving uploaded ops queued with
// stale local versions. So the snapshot remembers which live object
// each cloned node came from, and restore rewrites those same objects
// in place (re-inserting any the failed change removed).
function snapshotWithIdentity(value, originals = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  const copy = Array.isArray(value) ? [] : {};
  originals.set(copy, value);
  for (const [key, item] of Object.entries(value)) copy[key] = snapshotWithIdentity(item, originals);
  return copy;
}
function restoreSnapshot(target, snapshot, originals) {
  if (snapshot === null || typeof snapshot !== 'object') return snapshot;
  const original = originals.get(snapshot);
  if (Array.isArray(snapshot)) {
    const base = original || (Array.isArray(target) ? target : []);
    const items = snapshot.map(item => restoreSnapshot(originals.get(item), item, originals));
    base.length = 0;
    base.push(...items);
    return base;
  }
  const base = original || (target !== null && typeof target === 'object' && !Array.isArray(target) ? target : {});
  for (const key of Object.keys(base)) if (!(key in snapshot)) delete base[key];
  for (const [key, item] of Object.entries(snapshot)) {
    base[key] = restoreSnapshot(base[key], item, originals);
  }
  return base;
}

export const validIdentity = value => (IDENTITIES.has(value) ? value : 'Unknown');

// --- Money rule ------------------------------------------------------------

// How far reservations exceed the money actually available. 0 when funded.
export function shortfallCents(state) {
  if (!state) return 0;
  const available = BigInt(Math.max(0, currentBalance(state) ?? 0));
  const shortfall = reservedBalance(state) - available;
  return shortfall > 0n ? Number(shortfall) : 0;
}

// The one over-reservation rule, applied to adds, edits, deletes, and
// conflict resolutions alike: the resulting shortfall may not grow. A funded
// current state (shortfall 0) therefore requires the next state to stay
// funded; an over-reserved state stays usable for recovery (add income,
// release a reservation, shrink an expense) while anything that deepens the
// hole (new expense, bigger reservation, deleting income) is blocked.
export function canApplyChange(current, next) {
  if (!current) return true;
  return shortfallCents(next) <= shortfallCents(current);
}

// validState's shape checks, except over-reservation is a warning state
// after a merge, not corruption — so fundedReservations is not required.
export function validSyncedState(data) {
  return Boolean(
    data &&
      data.onboarded === true &&
      typeof data.firstName === 'string' &&
      data.firstName.trim().length > 0 &&
      data.firstName.length <= 40 &&
      Number.isSafeInteger(data.balanceCents) &&
      data.balanceCents >= 0 &&
      (!data.payday || dateParts(data.payday)) &&
      ['', 'weekly', 'biweekly', 'monthly'].includes(data.frequency ?? '') &&
      validAllowanceFields(data) &&
      validTransactions(data.transactions || []) &&
      validGoals(data.goals || []) &&
      currentBalance(data) !== null,
  );
}

// --- Row mappers (whitelisted: Money Progress can never leak into a row) ----

export function profileToRow(profile, { userId, profileKey }) {
  return {
    user_id: userId,
    profile_key: profileKey,
    first_name: profile.firstName,
    starting_balance_cents: profile.balanceCents,
    payday: profile.payday || null,
    frequency: profile.frequency || '',
    allowance_amount_cents: profile.allowanceAmountCents ?? null,
    allowance_enabled: Boolean(profile.allowanceEnabled),
    allowance_starts_on: profile.allowanceStartsOn || null,
    version: profile.version ?? 0,
    entered_by: validIdentity(profile.enteredBy),
    last_edited_by: validIdentity(profile.lastEditedBy),
    deleted_at: profile.deletedAt || null,
    deleted_by: profile.deletedBy || null,
  };
}
export function rowToProfile(row) {
  return {
    firstName: row.first_name,
    balanceCents: row.starting_balance_cents,
    payday: row.payday || '',
    frequency: row.frequency || '',
    allowanceAmountCents: row.allowance_amount_cents ?? null,
    allowanceEnabled: Boolean(row.allowance_enabled),
    allowanceStartsOn: row.allowance_starts_on || '',
    version: row.version ?? 0,
    enteredBy: validIdentity(row.entered_by),
    lastEditedBy: validIdentity(row.last_edited_by),
    deletedAt: row.deleted_at || null,
    deletedBy: row.deleted_by || null,
  };
}
export function transactionToRow(tx, { userId, profileKey }) {
  return {
    id: tx.id,
    user_id: userId,
    profile_key: profileKey,
    type: tx.type,
    amount_cents: tx.amountCents,
    label: tx.label,
    description: tx.description,
    recorded_at: tx.createdAt,
    version: tx.version ?? 0,
    entered_by: validIdentity(tx.enteredBy),
    last_edited_by: validIdentity(tx.lastEditedBy),
    deleted_at: tx.deletedAt || null,
    deleted_by: tx.deletedBy || null,
  };
}
export function rowToTransaction(row) {
  return {
    id: row.id,
    type: row.type,
    amountCents: row.amount_cents,
    label: row.label,
    description: row.description,
    createdAt: row.recorded_at,
    version: row.version ?? 0,
    enteredBy: validIdentity(row.entered_by),
    lastEditedBy: validIdentity(row.last_edited_by),
    deletedAt: row.deleted_at || null,
    deletedBy: row.deleted_by || null,
  };
}
export function goalToRow(goal, { userId, profileKey }) {
  return {
    id: goal.id,
    user_id: userId,
    profile_key: profileKey,
    name: goal.name,
    emoji: goal.emoji,
    target_cents: goal.targetCents,
    reserved_cents: goal.reservedCents,
    archived: goal.archived,
    sort_order: goal.sortOrder ?? 0,
    version: goal.version ?? 0,
    entered_by: validIdentity(goal.enteredBy),
    last_edited_by: validIdentity(goal.lastEditedBy),
    deleted_at: goal.deletedAt || null,
    deleted_by: goal.deletedBy || null,
  };
}
export function rowToGoal(row) {
  return {
    id: row.id,
    name: row.name,
    emoji: row.emoji,
    targetCents: row.target_cents,
    reservedCents: row.reserved_cents,
    archived: row.archived,
    sortOrder: row.sort_order ?? 0,
    version: row.version ?? 0,
    enteredBy: validIdentity(row.entered_by),
    lastEditedBy: validIdentity(row.last_edited_by),
    deletedAt: row.deleted_at || null,
    deletedBy: row.deleted_by || null,
  };
}

// One place builds a profile entity from a blob, so the Automatic
// Allowance fields ride along in every flow (normal save, migration seed,
// replace) and no flow can silently drop or reset them. Blobs saved
// before the feature have no allowance fields: amount null, off, no start.
export function profileFromBlob(blob, existing, identity) {
  return {
    firstName: blob.firstName,
    balanceCents: blob.balanceCents,
    payday: blob.payday || '',
    frequency: blob.frequency || '',
    allowanceAmountCents: blob.allowanceAmountCents ?? null,
    allowanceEnabled: Boolean(blob.allowanceEnabled),
    allowanceStartsOn: blob.allowanceStartsOn || '',
    version: existing?.version ?? 0,
    enteredBy: existing?.enteredBy || identity,
    lastEditedBy: identity,
    deletedAt: null,
    deletedBy: null,
  };
}

const TO_ROW = { profile: profileToRow, transaction: transactionToRow, goal: goalToRow };
const FROM_ROW = { profile: rowToProfile, transaction: rowToTransaction, goal: rowToGoal };

// Content equality ignores version and attribution: two devices making the
// same edit (or both deleting) is identical, not a conflict. Timestamps
// compare by instant, since Postgres may reformat an ISO string.
function contentEqual(entity, a, b) {
  if (!a || !b) return a === b;
  if (Boolean(a.deletedAt) !== Boolean(b.deletedAt)) return false;
  if (entity === 'profile') {
    return (
      a.firstName === b.firstName &&
      a.balanceCents === b.balanceCents &&
      (a.payday || '') === (b.payday || '') &&
      (a.frequency || '') === (b.frequency || '') &&
      (a.allowanceAmountCents ?? null) === (b.allowanceAmountCents ?? null) &&
      Boolean(a.allowanceEnabled) === Boolean(b.allowanceEnabled) &&
      (a.allowanceStartsOn || '') === (b.allowanceStartsOn || '')
    );
  }
  if (entity === 'transaction') {
    return (
      a.type === b.type &&
      a.amountCents === b.amountCents &&
      a.label === b.label &&
      a.description === b.description &&
      Date.parse(a.createdAt) === Date.parse(b.createdAt)
    );
  }
  return (
    a.name === b.name &&
    a.emoji === b.emoji &&
    a.targetCents === b.targetCents &&
    a.reservedCents === b.reservedCents &&
    a.archived === b.archived &&
    (a.sortOrder ?? 0) === (b.sortOrder ?? 0)
  );
}

// RPC arguments follow the LLT convention: p_<column> for every field, plus
// p_expected_version for the optimistic-concurrency check.
function rpcParams(entity, payload, { profileKey, baseVersion }) {
  const row = TO_ROW[entity](payload, { userId: null, profileKey });
  const params = { p_profile_key: profileKey, p_expected_version: baseVersion };
  for (const [column, value] of Object.entries(row)) {
    if (column === 'user_id' || column === 'profile_key' || column === 'version') continue;
    params[`p_${column}`] = value;
  }
  return params;
}

// --- Persisted doc ----------------------------------------------------------

const emptyCache = () => ({ profile: null, transactions: [], goals: [] });
const emptyAccount = () => ({
  profiles: { levi: null, violet: null },
  queue: [],
  conflicts: [],
  migration: null,
  backup: null,
  replacementBackup: null,
  moneyProgress: { levi: null, violet: null },
  lastSyncedAt: null,
  needsReconcile: true,
});
const emptyDoc = () => ({
  schemaVersion: 1,
  enabled: false,
  role: null,
  activeAccountId: null,
  accounts: {},
});

let fallbackIdCounter = 0;
const defaultCreateId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `lwvd-${Date.now()}-${++fallbackIdCounter}-${Math.random().toString(16).slice(2)}`;

export function createFamilySync({
  storage,
  getConnection,
  deviceIdentity = 'Unknown',
  now = () => new Date().toISOString(),
  createId = defaultCreateId,
} = {}) {
  const identity = validIdentity(deviceIdentity);
  let doc = emptyDoc();
  try {
    const raw = storage?.getItem(FAMILY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.schemaVersion === 1 && parsed.accounts && typeof parsed.accounts === 'object') {
      doc = { ...emptyDoc(), ...parsed };
    }
  } catch {
    // Unreadable family doc: start inert in memory. Nothing is written until
    // an explicit mutation, and the local-only blob is never touched here.
    doc = emptyDoc();
  }
  // Creating an instance and reading status writes nothing (local-only LWVD
  // must be byte-for-byte unchanged until sharing is set up).
  // A disposed instance (replaced by a newer one) must never persist its
  // obsolete doc again — not from a stale realtime trigger, and not when
  // an in-flight sync resumes after disposal. The guard lives here, at
  // persist time, so every save() call site is covered by construction.
  let disposed = false;
  const save = () => {
    if (disposed) return;
    storage?.setItem(FAMILY_STORAGE_KEY, JSON.stringify(doc));
  };
  // Ops currently being pushed. An edit that lands while its entity's op is
  // in flight must never mutate that op — the payload already sent is the
  // one the cloud will hold — so it queues as a separate follow-up op.
  // In-memory only: after a restart nothing is in flight.
  const inFlightOps = new Set();

  const account = (accountId = doc.activeAccountId) =>
    accountId ? doc.accounts[accountId] || null : null;
  const ensureAccount = accountId => {
    if (!doc.accounts[accountId]) doc.accounts[accountId] = emptyAccount();
    return doc.accounts[accountId];
  };
  // A kid device only ever pulls/pushes/caches its own profile. Role is a UI
  // rule under the shared account, not a security boundary (spec §2–§3).
  const allowedProfiles = () =>
    doc.role === 'parent' ? [...PROFILE_KEYS] : doc.role ? [doc.role] : [];
  const assertProfileKey = profileKey => {
    if (!PROFILE_KEYS.includes(profileKey)) throw Error(`Unknown LWVD profile: ${profileKey}`);
  };
  const assertRoleAllows = profileKey => {
    if (doc.role && doc.role !== 'parent' && doc.role !== profileKey) {
      throw Error('This device is set up for a different profile.');
    }
  };
  const resolveAccountId = accountId => {
    const id = accountId || doc.activeAccountId;
    if (!id) throw Error('Family Sharing is not set up on this device.');
    return id;
  };

  // --- Cache entity helpers ---
  const collection = (cache, entity) =>
    entity === 'transaction' ? cache.transactions : cache.goals;
  const getEntity = (cache, entity, entityId) => {
    if (!cache) return null;
    if (entity === 'profile') return cache.profile;
    return collection(cache, entity).find(item => item.id === entityId) || null;
  };
  const setEntity = (cache, entity, entityId, value) => {
    if (entity === 'profile') {
      cache.profile = value;
      return;
    }
    const items = collection(cache, entity);
    const index = items.findIndex(item => item.id === entityId);
    if (value == null) {
      if (index >= 0) items.splice(index, 1);
    } else if (index >= 0) {
      items[index] = value;
    } else {
      items.push(value);
    }
  };
  const findOp = (acct, profileKey, entity, entityId) =>
    acct.queue.find(
      op => op.profileKey === profileKey && op.entity === entity && op.entityId === entityId,
    ) || null;
  const findConflict = (acct, profileKey, entity, entityId) =>
    acct.conflicts.find(
      c => c.profileKey === profileKey && c.entity === entity && c.entityId === entityId,
    ) || null;
  // A pull must never clobber unsynced local work.
  const isBusy = (acct, profileKey, entity, entityId) =>
    Boolean(findOp(acct, profileKey, entity, entityId) || findConflict(acct, profileKey, entity, entityId));

  // Enqueue with coalescing: repeated edits to one entity stay one op.
  // insert+edit stays an insert with the newest payload; update+delete
  // becomes a soft-delete; the original baseVersion always survives, so the
  // version check still compares against what the edit was based on.
  // Exception: an op already in flight is never mutated or cancelled — its
  // payload is what was actually sent. A mid-flight edit/delete queues as a
  // separate follow-up op (an update/soft-delete based on the version the
  // in-flight op will produce), rebased on ack to the acknowledged version.
  function enqueue(acct, accountId, profileKey, entity, entityId, type, payload, baseVersion) {
    const existing = acct.queue.find(
      op =>
        op.profileKey === profileKey &&
        op.entity === entity &&
        op.entityId === entityId &&
        !inFlightOps.has(op),
    );
    if (existing) {
      if (existing.type === 'insert' && type === 'soft-delete') {
        // Reconcile EVERY queued op for this entity, not just the insert:
        // a follow-up edit queued behind a failed insert must not survive
        // the delete and later update a nonexistent row into a conflict.
        const entityOps = acct.queue.filter(
          op => op.profileKey === profileKey && op.entity === entity && op.entityId === entityId,
        );
        acct.queue = acct.queue.filter(op => !entityOps.includes(op));
        if (!entityOps.some(op => op.attempted)) {
          // Never sent: insert+delete cancels out entirely — except a
          // deterministic allowance deposit, where deleting means "skip
          // this payday for good". Cancelling would erase the skip and
          // the deposit would re-post next open, so the tombstone itself
          // is inserted: every phone pulls it and honors the skip. (If
          // another phone already posted that payday, the insert hits
          // 23505 and surfaces as a conflict for the parent to resolve.)
          if (entity !== 'transaction' || !isAutomaticAllowance({ id: entityId })) return null;
          const skip = {
            id: createId(),
            accountId,
            profileKey,
            entity,
            entityId,
            type: 'insert',
            payload: clone(payload),
            baseVersion: 0,
            state: 'pending',
            createdAt: now(),
          };
          acct.queue.push(skip);
          return skip;
        }
        // The insert was attempted and failed transiently: it may have
        // landed with the response lost. Preserve the deletion intent as
        // a tombstone against version 1 — if the row never landed, the
        // soft-delete acks as already-gone instead of conflicting.
        const tombstone = {
          id: createId(),
          accountId,
          profileKey,
          entity,
          entityId,
          type: 'soft-delete',
          payload: clone(payload),
          baseVersion: 1,
          state: 'pending',
          createdAt: now(),
        };
        acct.queue.push(tombstone);
        return tombstone;
      }
      existing.payload = clone(payload);
      if (existing.type !== 'insert') existing.type = type;
      // Delete-then-re-add behind an in-flight op: the row will exist in
      // the cloud, so the follow-up is an update, not a fresh insert.
      if (existing.type === 'insert' && existing.baseVersion > 0) existing.type = 'update';
      // Editing a needs-attention op is the human fix: let it retry.
      if (existing.state === 'needs-attention') {
        existing.state = 'pending';
        delete existing.lastError;
      }
      return existing;
    }
    const inFlight = acct.queue.find(
      op =>
        op.profileKey === profileKey &&
        op.entity === entity &&
        op.entityId === entityId &&
        inFlightOps.has(op),
    );
    const op = {
      id: createId(),
      accountId,
      profileKey,
      entity,
      entityId,
      // A follow-up behind an in-flight insert/update is an update against
      // the version that op produces (insert lands at version 1), never a
      // second insert.
      type: inFlight && type === 'insert' ? 'update' : type,
      payload: clone(payload),
      baseVersion: inFlight
        ? inFlight.type === 'insert'
          ? 1
          : inFlight.baseVersion + 1
        : baseVersion,
      state: 'pending',
      createdAt: now(),
    };
    acct.queue.push(op);
    return op;
  }

  // Apply one entity mutation to the cache + queue (or into an open
  // conflict's local side, so editing a conflicted entity loses nothing).
  function mutateEntity(acct, accountId, profileKey, entity, entityId, next, baseVersion) {
    const cache = acct.profiles[profileKey];
    const conflict = findConflict(acct, profileKey, entity, entityId);
    if (conflict) {
      conflict.local = clone(next);
      setEntity(cache, entity, entityId, clone(next));
      return;
    }
    if (next?.deletedAt) {
      const existing = findOp(acct, profileKey, entity, entityId);
      if (existing?.type === 'insert') {
        enqueue(acct, accountId, profileKey, entity, entityId, 'soft-delete', next, baseVersion);
        // Queue reconciles: cancel, or tombstone if attempted. An
        // allowance skip keeps its cache tombstone so the posting check
        // sees it before and after the tombstone row syncs.
        const keepSkip = entity === 'transaction' && isAutomaticAllowance(next);
        setEntity(cache, entity, entityId, keepSkip ? clone(next) : null);
        return;
      }
      setEntity(cache, entity, entityId, clone(next));
      enqueue(acct, accountId, profileKey, entity, entityId, 'soft-delete', next, baseVersion);
      return;
    }
    setEntity(cache, entity, entityId, clone(next));
    enqueue(
      acct,
      accountId,
      profileKey,
      entity,
      entityId,
      baseVersion > 0 ? 'update' : 'insert',
      next,
      baseVersion,
    );
  }

  function workingCopyFromCache(acct, profileKey) {
    const cache = acct?.profiles[profileKey];
    if (!cache?.profile || cache.profile.deletedAt) return null;
    const blob = {
      onboarded: true,
      firstName: cache.profile.firstName,
      balanceCents: cache.profile.balanceCents,
      payday: cache.profile.payday || '',
      frequency: cache.profile.frequency || '',
      allowanceAmountCents: cache.profile.allowanceAmountCents ?? null,
      allowanceEnabled: Boolean(cache.profile.allowanceEnabled),
      allowanceStartsOn: cache.profile.allowanceStartsOn || '',
      transactions: cache.transactions
        .filter(tx => !tx.deletedAt)
        .map(tx => ({
          id: tx.id,
          type: tx.type,
          amountCents: tx.amountCents,
          label: tx.label,
          description: tx.description,
          createdAt: tx.createdAt,
        })),
      goals: cache.goals
        .filter(goal => !goal.deletedAt)
        .slice()
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map(goal => ({
          id: goal.id,
          name: goal.name,
          emoji: goal.emoji,
          targetCents: goal.targetCents,
          reservedCents: goal.reservedCents,
          archived: goal.archived,
        })),
    };
    const overlay = acct.moneyProgress?.[profileKey];
    if (overlay) blob.moneyProgress = clone(overlay);
    return blob;
  }

  function getStatus() {
    const acct = account();
    const visible = doc.role ? allowedProfiles() : [...PROFILE_KEYS];
    const ops = (acct?.queue || []).filter(op => visible.includes(op.profileKey));
    const overReserved = { levi: 0, violet: 0 };
    for (const key of visible) {
      const copy = acct ? workingCopyFromCache(acct, key) : null;
      if (copy) overReserved[key] = shortfallCents(copy);
    }
    return {
      enabled: doc.enabled,
      role: doc.role,
      activeAccountId: doc.activeAccountId,
      pendingCount: ops.filter(op => op.state === 'pending').length,
      needsAttentionCount: ops.filter(op => op.state === 'needs-attention').length,
      conflictCount: (acct?.conflicts || []).filter(c => visible.includes(c.profileKey)).length,
      lastSyncedAt: acct?.lastSyncedAt || null,
      needsReconcile: Boolean(acct?.needsReconcile),
      overReserved,
    };
  }

  function setRole(role) {
    if (role !== null && !ROLES.has(role)) throw Error(`Unknown LWVD role: ${role}`);
    doc.role = role;
    // A kid device caches only its own profile: drop a sibling cache left by
    // a previous parent role. Queued ops/conflicts stay bound and quarantined
    // (never drained or shown under the kid role), so nothing is discarded.
    if (role && role !== 'parent') {
      for (const acct of Object.values(doc.accounts)) {
        for (const key of PROFILE_KEYS) {
          if (key !== role) acct.profiles[key] = null;
        }
      }
    }
    save();
    return getStatus();
  }

  function setEnabled(enabled) {
    const next = Boolean(enabled);
    if (next && !doc.enabled) {
      // Re-enabling reconciles before anything uploads (syncNow pulls first).
      const acct = account();
      if (acct) acct.needsReconcile = true;
    }
    doc.enabled = next;
    save();
    return getStatus();
  }

  // Switching accounts quarantines the previous account's cache/queue: it is
  // never shown or merged into the new account. Signing in alone never
  // enables sharing — enabled is a separate, explicit device choice.
  function setAccount(userId) {
    if (!userId) return getStatus();
    ensureAccount(userId);
    doc.activeAccountId = userId;
    save();
    return getStatus();
  }

  function getWorkingCopy(profileKey) {
    assertProfileKey(profileKey);
    if (doc.role && doc.role !== 'parent' && doc.role !== profileKey) return null;
    const acct = account();
    return acct ? workingCopyFromCache(acct, profileKey) : null;
  }

  // Tombstoned transaction IDs for a profile. The working copy strips
  // tombstones, so the Automatic Allowance posting check consults this
  // list too: a parent-deleted (skipped) allowance must never re-post.
  function getDeletedTransactionIds(profileKey) {
    assertProfileKey(profileKey);
    if (doc.role && doc.role !== 'parent' && doc.role !== profileKey) return [];
    const acct = account();
    if (!acct) return [];
    const ids = new Set(
      (acct.profiles[profileKey]?.transactions || []).filter(tx => tx.deletedAt).map(tx => tx.id),
    );
    // A deletion still in the queue (or held in a conflict) counts too:
    // the posting check must not re-post what a parent already skipped.
    for (const op of acct.queue) {
      if (op.profileKey === profileKey && op.entity === 'transaction' && op.payload?.deletedAt) {
        ids.add(op.entityId);
      }
    }
    for (const conflict of acct.conflicts) {
      if (conflict.profileKey !== profileKey || conflict.entity !== 'transaction') continue;
      if (conflict.local?.deletedAt || conflict.remote?.deletedAt) ids.add(conflict.entityId);
    }
    return [...ids];
  }

  const candidateTransaction = (tx, existing) => ({
    id: tx.id,
    type: tx.type,
    amountCents: tx.amountCents,
    label: tx.label,
    description: tx.description,
    createdAt: tx.createdAt,
    version: existing?.version ?? 0,
    enteredBy: existing?.enteredBy || identity, // attribution survives edits
    lastEditedBy: identity,
    deletedAt: null,
    deletedBy: null,
  });
  const candidateGoal = (goal, existing, sortOrder) => ({
    id: goal.id,
    name: goal.name,
    emoji: goal.emoji,
    targetCents: goal.targetCents,
    reservedCents: goal.reservedCents,
    archived: goal.archived,
    // Existing goals keep their family sort order: the visible-list index
    // shifts when a sibling is tombstoned, and that must not enqueue a
    // spurious update (or conflict) for every goal after it.
    sortOrder: existing?.sortOrder ?? sortOrder,
    version: existing?.version ?? 0,
    enteredBy: existing?.enteredBy || identity,
    lastEditedBy: identity,
    deletedAt: null,
    deletedBy: null,
  });

  function validateBlob(nextBlob) {
    if (!validSyncedState(nextBlob)) {
      throw Error('This change could not be saved. Check the amounts and labels.');
    }
  }

  // Diff a whole next blob (the app's existing save shape) against the cache
  // and enqueue per-entity ops. Works while disabled or signed out: edits
  // stay visible in the working copy and bound to their account + profile.
  function applyLocalChange(profileKey, nextBlob, options) {
    // Transactional: the diff mutates cache + queue before save() writes
    // storage. If that write fails (quota), roll the whole doc back to
    // the last persisted state — otherwise the change would live on in
    // memory, retries would find nothing to do, and a later unrelated
    // save could persist it despite the error the user was shown.
    // Synchronous from snapshot to save: no sync ack can interleave, so
    // restoring the snapshot can never undo a concurrent acknowledgment.
    const originals = new Map();
    const snapshot = snapshotWithIdentity(doc, originals);
    try {
      return applyLocalChangeInner(profileKey, nextBlob, options);
    } catch (error) {
      restoreSnapshot(doc, snapshot, originals);
      throw error;
    }
  }

  function applyLocalChangeInner(profileKey, nextBlob, { accountId } = {}) {
    assertProfileKey(profileKey);
    assertRoleAllows(profileKey);
    const id = resolveAccountId(accountId);
    validateBlob(nextBlob);
    const acct = ensureAccount(id);
    if (!acct.profiles[profileKey]) acct.profiles[profileKey] = emptyCache();
    const cache = acct.profiles[profileKey];

    const current = workingCopyFromCache(acct, profileKey);
    if (current && !canApplyChange(current, nextBlob)) {
      throw Error(
        'Reservations already exceed the available balance. Add income or release a reservation first.',
      );
    }

    // Profile settings (incl. Starting Balance) are one versioned entity.
    const nextProfile = profileFromBlob(nextBlob, cache.profile, identity);
    if (!cache.profile || !contentEqual('profile', cache.profile, nextProfile)) {
      mutateEntity(acct, id, profileKey, 'profile', profileKey, nextProfile, nextProfile.version);
    }

    const diffCollection = (entity, nextItems, makeCandidate) => {
      const nextIds = new Set(nextItems.map(item => item.id));
      nextItems.forEach((item, index) => {
        const existing = getEntity(cache, entity, item.id);
        // A cloud tombstone is never resurrected by a stale local copy.
        if (existing?.deletedAt) return;
        const candidate = makeCandidate(item, existing, index);
        if (!existing || !contentEqual(entity, existing, candidate)) {
          mutateEntity(acct, id, profileKey, entity, item.id, candidate, existing?.version ?? 0);
        }
      });
      for (const existing of [...collection(cache, entity)]) {
        if (existing.deletedAt || nextIds.has(existing.id)) continue;
        const tombstone = {
          ...existing,
          lastEditedBy: identity,
          deletedAt: now(),
          deletedBy: identity,
        };
        mutateEntity(acct, id, profileKey, entity, existing.id, tombstone, existing.version ?? 0);
      }
    };
    diffCollection('transaction', nextBlob.transactions || [], candidateTransaction);
    diffCollection('goal', nextBlob.goals || [], candidateGoal);

    // Money Progress: local overlay only, never enqueued or uploaded.
    if ('moneyProgress' in nextBlob) {
      acct.moneyProgress[profileKey] = nextBlob.moneyProgress
        ? clone(nextBlob.moneyProgress)
        : null;
    }
    save();
    return getStatus();
  }

  // Drafts are bound to the child they were started for; saving after a
  // Levi↔Violet switch can never land in the other profile.
  function createDraft(profileKey, data) {
    assertProfileKey(profileKey);
    return Object.freeze({ profileKey, data: clone(data) });
  }
  function saveDraft(draft, nextBlob, options) {
    if (!draft?.profileKey) throw Error('This draft is no longer available.');
    return applyLocalChange(draft.profileKey, nextBlob, options);
  }

  // --- Pull / push ----------------------------------------------------------

  // Supabase caps one response at 1,000 rows by default. A full-history
  // pull must page through ALL rows (stable order: the primary key within
  // the filtered user+profile) or balances/history silently truncate once
  // a kid passes 1,000 transactions. Single-entity fetches stay one query.
  const PAGE_SIZE = 1000;
  async function selectRows(client, table, userId, profileKey, entityId) {
    const baseQuery = () =>
      client.from(table).select('*').eq('user_id', userId).eq('profile_key', profileKey);
    if (entityId && table !== TABLES.profile) {
      const { data, error } = await baseQuery().eq('id', entityId);
      if (error) throw error;
      return data || [];
    }
    const orderColumn = table === TABLES.profile ? 'profile_key' : 'id';
    const rows = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await baseQuery()
        .order(orderColumn, { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error; // incomplete history: fail, never reconcile on it
      const page = data || [];
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
  }

  // Full select per allowed profile (paginated, above), merged by id,
  // skipping entities with unsynced local work. Returns a remote snapshot
  // for migration verification. All pages are fetched before any merge, so
  // a failed page leaves the cache untouched and reconciliation incomplete.
  async function pull(client, userId, acct) {
    const snapshot = {};
    for (const profileKey of allowedProfiles()) {
      if (!acct.profiles[profileKey]) acct.profiles[profileKey] = emptyCache();
      const cache = acct.profiles[profileKey];
      const seen = { profile: false, ids: new Set() };
      const fetched = {};
      for (const entity of ['profile', 'transaction', 'goal']) {
        fetched[entity] = await selectRows(client, TABLES[entity], userId, profileKey);
      }
      for (const entity of ['profile', 'transaction', 'goal']) {
        for (const row of fetched[entity]) {
          const remote = FROM_ROW[entity](row);
          const entityId = entity === 'profile' ? profileKey : remote.id;
          if (entity === 'profile') seen.profile = true;
          else seen.ids.add(remote.id);
          if (isBusy(acct, profileKey, entity, entityId)) continue;
          setEntity(cache, entity, entityId, remote);
        }
      }
      snapshot[profileKey] = seen;
    }
    return snapshot;
  }

  function storeConflict(acct, op, remote, localOverride) {
    const cache = acct.profiles[op.profileKey];
    const local = getEntity(cache, op.entity, op.entityId) || localOverride || op.payload;
    const existing = findConflict(acct, op.profileKey, op.entity, op.entityId);
    if (existing) {
      existing.local = clone(local);
      existing.remote = clone(remote);
      return existing;
    }
    const conflict = {
      id: createId(),
      accountId: op.accountId,
      profileKey: op.profileKey,
      entity: op.entity,
      entityId: op.entityId,
      local: clone(local),
      remote: clone(remote),
      createdAt: now(),
    };
    acct.conflicts.push(conflict);
    return conflict;
  }

  // Follow-up ops queued behind an in-flight op for the same entity.
  const followUps = (acct, op) =>
    acct.queue.filter(
      item =>
        item !== op &&
        item.profileKey === op.profileKey &&
        item.entity === op.entity &&
        item.entityId === op.entityId,
    );

  // Acknowledge a pushed op. sentPayload is the snapshot actually sent —
  // never op.payload, which a mid-flight edit must not be able to rewrite.
  // If the entity was edited again while the push was in flight, that edit
  // is already queued as a follow-up: rebase it onto the acknowledged
  // version so it pushes next instead of being silently dropped.
  function ackOp(acct, op, remoteEntity, sentPayload) {
    acct.queue = acct.queue.filter(item => item !== op);
    const cache = acct.profiles[op.profileKey];
    const cached = getEntity(cache, op.entity, op.entityId);
    const [followUp] = followUps(acct, op);
    if (followUp) {
      if (contentEqual(op.entity, followUp.payload, remoteEntity)) {
        // Mid-flight edits netted back to what the cloud now holds.
        acct.queue = acct.queue.filter(item => item !== followUp);
        setEntity(cache, op.entity, op.entityId, clone(remoteEntity));
        return;
      }
      followUp.baseVersion = remoteEntity.version;
      followUp.payload = { ...followUp.payload, version: remoteEntity.version };
      if (followUp.type === 'insert') {
        followUp.type = followUp.payload.deletedAt ? 'soft-delete' : 'update';
      }
      if (cached) cached.version = remoteEntity.version;
      return;
    }
    if (cached && !contentEqual(op.entity, cached, sentPayload)) {
      cached.version = remoteEntity.version;
      enqueue(
        acct,
        op.accountId,
        op.profileKey,
        op.entity,
        op.entityId,
        cached.deletedAt ? 'soft-delete' : 'update',
        cached,
        remoteEntity.version,
      );
    } else if (cached) {
      setEntity(cache, op.entity, op.entityId, clone(remoteEntity));
    } else if (!remoteEntity.deletedAt) {
      // Deleted locally mid-flight with no follow-up recorded: honor the
      // delete with a tombstone instead of resurrecting the cloud copy.
      enqueue(
        acct,
        op.accountId,
        op.profileKey,
        op.entity,
        op.entityId,
        'soft-delete',
        { ...clone(remoteEntity), deletedAt: now(), deletedBy: identity },
        remoteEntity.version,
      );
    }
  }

  const errorCode = error => String(error?.code || '');
  const errorMessage = error => error?.message || 'Sync failed.';

  // Push one op. Returns 'ok' | 'conflict' | 'needs-attention' | 'stop'
  // ('stop' = transient failure: leave the queue pending and end the drain).
  // The payload actually sent is snapshotted up front and the op is marked
  // in flight, so edits landing during the upload queue as follow-ups
  // instead of mutating (and then being acked away with) this op.
  async function pushOp(client, userId, acct, op) {
    const sentPayload = clone(op.payload);
    inFlightOps.add(op);
    // Persist that this op was attempted before it goes on the wire: after
    // a transient failure, "attempted" is what distinguishes "may have
    // landed" from "never sent" when a later delete reconciles the queue.
    if (!op.attempted) {
      op.attempted = true;
      save();
    }
    // Mid-flight edits fold into a conflict's local side (newest cache
    // content) rather than pushing past the conflict afterwards.
    const conflictWith = remote => {
      const [followUp] = followUps(acct, op);
      acct.queue = acct.queue.filter(
        item => item !== op && !followUps(acct, op).includes(item),
      );
      storeConflict(acct, op, remote, followUp?.payload);
      return 'conflict';
    };
    try {
      if (op.type === 'insert') {
        const row = TO_ROW[op.entity](sentPayload, { userId, profileKey: op.profileKey });
        row.version = 1;
        const { error } = await client.from(TABLES[op.entity]).insert(row);
        if (!error) {
          ackOp(acct, op, { ...clone(sentPayload), version: 1 }, sentPayload);
          return 'ok';
        }
        if (errorCode(error) === '23505') {
          // Already there (interrupted migration retry, or another device
          // seeded first): identical content dedupes, different conflicts.
          const rows = await selectRows(client, TABLES[op.entity], userId, op.profileKey, op.entityId);
          const remote = rows[0] ? FROM_ROW[op.entity](rows[0]) : null;
          if (remote && contentEqual(op.entity, sentPayload, remote)) {
            ackOp(acct, op, remote, sentPayload);
            return 'ok';
          }
          return conflictWith(remote);
        }
        throw error;
      }

      const { data, error } = await client.rpc(
        RPCS[op.entity],
        rpcParams(op.entity, sentPayload, { profileKey: op.profileKey, baseVersion: op.baseVersion }),
      );
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (row) {
        ackOp(acct, op, FROM_ROW[op.entity](row), sentPayload);
        return 'ok';
      }
      // No row: the version moved under us. Fetch the family copy; identical
      // content auto-cleans, anything else becomes an explicit conflict.
      const rows = await selectRows(client, TABLES[op.entity], userId, op.profileKey, op.entityId);
      const remote = rows[0] ? FROM_ROW[op.entity](rows[0]) : null;
      if (!remote && op.type === 'soft-delete') {
        ackOp(acct, op, { ...clone(sentPayload), version: op.baseVersion }, sentPayload);
        return 'ok'; // already gone remotely: the delete's goal is met
      }
      if (remote && contentEqual(op.entity, sentPayload, remote)) {
        ackOp(acct, op, remote, sentPayload);
        return 'ok';
      }
      return conflictWith(remote);
    } catch (error) {
      if (DETERMINISTIC_CODES.has(errorCode(error))) {
        // A mid-flight edit is the human fix for a deterministic rejection:
        // fold it into this op and let the next sync retry the newest
        // payload, instead of stranding it behind a needs-attention op.
        const [followUp] = followUps(acct, op);
        if (followUp) {
          acct.queue = acct.queue.filter(item => item !== followUp);
          op.payload = clone(followUp.payload);
          if (op.type !== 'insert') op.type = followUp.type;
          op.state = 'pending';
          delete op.lastError;
          return 'needs-attention';
        }
        op.state = 'needs-attention';
        op.lastError = errorMessage(error);
        return 'needs-attention';
      }
      return 'stop';
    } finally {
      inFlightOps.delete(op);
    }
  }

  let syncPromise = null;
  function syncNow() {
    if (disposed) return Promise.resolve({ status: 'disposed', ...getStatus() });
    if (syncPromise) return syncPromise;
    syncPromise = (async () => {
      try {
        return await runSync();
      } finally {
        syncPromise = null;
      }
    })();
    return syncPromise;
  }

  async function runSync() {
    if (!doc.enabled) return { status: 'disabled', ...getStatus() };
    let connection;
    try {
      connection = await getConnection();
    } catch (error) {
      return { status: 'error', stage: 'connection', error: errorMessage(error), ...getStatus() };
    }
    if (!connection?.client || !connection.userId) {
      return { status: 'signed-out', ...getStatus() }; // queue untouched
    }
    const { client, userId } = connection;
    setAccount(userId);
    const acct = ensureAccount(userId);
    const allowed = allowedProfiles();

    // Pull-merge before any upload: re-enabled or stale devices reconcile
    // against the family copy first, so pending ops conflict explicitly
    // instead of overwriting newer family edits.
    try {
      await pull(client, userId, acct);
    } catch (error) {
      save();
      return { status: 'error', stage: 'pull', error: errorMessage(error), ...getStatus() };
    }
    acct.needsReconcile = false;
    save();

    let pushed = 0;
    let stopped = false;
    // Only this account's ops, only role-allowed profiles, never
    // needs-attention ops (those wait for a human). Ops queued while the
    // drain runs (mid-flight edits, new entries) drain in the same run;
    // each op is attempted at most once per run.
    const attempted = new Set();
    for (;;) {
      const op = acct.queue.find(
        item =>
          item.accountId === userId &&
          item.state === 'pending' &&
          allowed.includes(item.profileKey) &&
          !attempted.has(item),
      );
      if (!op) break;
      attempted.add(op);
      const outcome = await pushOp(client, userId, acct, op);
      if (outcome === 'ok') pushed += 1;
      save(); // persist after every op: an interruption loses nothing
      if (outcome === 'stop') {
        stopped = true;
        break;
      }
    }
    if (stopped) return { status: 'partial', pushed, ...getStatus() };

    try {
      await pull(client, userId, acct);
    } catch (error) {
      save();
      return { status: 'partial', pushed, stage: 'pull', error: errorMessage(error), ...getStatus() };
    }
    acct.lastSyncedAt = now();
    save();
    return { status: 'ok', pushed, ...getStatus() };
  }

  // --- Conflicts ------------------------------------------------------------

  function getConflicts() {
    const acct = account();
    if (!acct) return [];
    const visible = doc.role ? allowedProfiles() : [...PROFILE_KEYS];
    return clone(acct.conflicts.filter(c => visible.includes(c.profileKey)));
  }

  function resolveConflict(conflictId, choice) {
    const acct = account();
    const conflict = acct?.conflicts.find(c => c.id === conflictId);
    if (!conflict) throw Error('This conflict is no longer available.');
    if (!['family', 'mine'].includes(choice)) throw Error(`Unknown conflict choice: ${choice}`);
    const { profileKey, entity, entityId } = conflict;
    const chosen = choice === 'family' ? conflict.remote : conflict.local;

    // The shortfall rule governs resolutions too: build the resulting
    // working copy and refuse a choice that deepens over-reservation.
    const current = workingCopyFromCache(acct, profileKey);
    if (current) {
      const resulting = clone(current);
      delete resulting.moneyProgress;
      if (entity === 'profile' && chosen) {
        Object.assign(resulting, {
          firstName: chosen.firstName,
          balanceCents: chosen.balanceCents,
          payday: chosen.payday || '',
          frequency: chosen.frequency || '',
          allowanceAmountCents: chosen.allowanceAmountCents ?? null,
          allowanceEnabled: Boolean(chosen.allowanceEnabled),
          allowanceStartsOn: chosen.allowanceStartsOn || '',
        });
      } else if (entity === 'transaction') {
        resulting.transactions = resulting.transactions.filter(tx => tx.id !== entityId);
        if (chosen && !chosen.deletedAt) {
          resulting.transactions.push({
            id: chosen.id, type: chosen.type, amountCents: chosen.amountCents,
            label: chosen.label, description: chosen.description, createdAt: chosen.createdAt,
          });
        }
      } else if (entity === 'goal') {
        resulting.goals = resulting.goals.filter(goal => goal.id !== entityId);
        if (chosen && !chosen.deletedAt) {
          resulting.goals.push({
            id: chosen.id, name: chosen.name, emoji: chosen.emoji,
            targetCents: chosen.targetCents, reservedCents: chosen.reservedCents,
            archived: chosen.archived,
          });
        }
      }
      if (!canApplyChange(current, resulting)) {
        throw Error(
          'That choice would increase the reservation shortfall. Add income or release a reservation first.',
        );
      }
    }

    const cache = acct.profiles[profileKey];
    acct.conflicts = acct.conflicts.filter(c => c !== conflict);
    if (choice === 'family') {
      setEntity(cache, entity, entityId, chosen ? clone(chosen) : null);
    } else {
      const local = { ...clone(conflict.local), lastEditedBy: identity };
      setEntity(cache, entity, entityId, local);
      if (!conflict.remote) {
        enqueue(acct, doc.activeAccountId, profileKey, entity, entityId, 'insert', local, 0);
      } else {
        enqueue(
          acct,
          doc.activeAccountId,
          profileKey,
          entity,
          entityId,
          local.deletedAt ? 'soft-delete' : 'update',
          local,
          conflict.remote.version,
        );
      }
    }
    save();
    return getStatus();
  }

  // --- Migration / combine ----------------------------------------------------

  function planCombine(profileKey, localBlob) {
    assertProfileKey(profileKey);
    validateBlob(localBlob);
    const acct = account();
    const cache = acct?.profiles[profileKey] || null;
    const familyExists = Boolean(cache?.profile && cache.profile.version >= 1 && !cache.profile.deletedAt);

    const dedupedIds = [];
    const additionIds = [];
    const tombstonedIds = [];
    const conflicts = [];
    const combinedTransactions = [];
    if (cache) {
      combinedTransactions.push(...cache.transactions.filter(tx => !tx.deletedAt));
    }
    const classify = (entity, localItems, makeCandidate) => {
      localItems.forEach((item, index) => {
        const existing = cache ? getEntity(cache, entity, item.id) : null;
        if (!existing) {
          additionIds.push(item.id);
          if (entity === 'transaction') combinedTransactions.push(item);
        } else if (existing.deletedAt) {
          tombstonedIds.push(item.id); // cloud deletion wins, excluded
        } else {
          const candidate = makeCandidate(item, existing, index);
          // Goal position is family ordering during combine, not content:
          // the same goal at a different local index still dedupes.
          if (entity === 'goal') candidate.sortOrder = existing.sortOrder ?? 0;
          if (contentEqual(entity, existing, candidate)) {
            dedupedIds.push(item.id);
          } else {
            conflicts.push({ entity, entityId: item.id, local: candidate, remote: clone(existing) });
          }
        }
      });
    };
    classify('transaction', localBlob.transactions || [], candidateTransaction);
    classify('goal', localBlob.goals || [], candidateGoal);

    // Family Starting Balance and settings win when combining: two starting
    // balances are never counted. The preview shows the resulting balance.
    const startingBalanceCents = familyExists ? cache.profile.balanceCents : localBlob.balanceCents;
    const resulting = {
      balanceCents: startingBalanceCents,
      transactions: combinedTransactions,
      goals: [],
    };
    const familyTransactions = cache ? cache.transactions.filter(tx => !tx.deletedAt).length : 0;
    // Starting Balance / name / payday differences are a real choice too:
    // identical entries with $90 on this phone and $50 shared must not
    // silently pick the shared $50.
    const profileDiffers = familyExists && (
      cache.profile.balanceCents !== localBlob.balanceCents ||
      cache.profile.firstName !== localBlob.firstName ||
      (cache.profile.payday || '') !== (localBlob.payday || '') ||
      (cache.profile.frequency || '') !== (localBlob.frequency || '') ||
      (cache.profile.allowanceAmountCents ?? null) !== (localBlob.allowanceAmountCents ?? null) ||
      Boolean(cache.profile.allowanceEnabled) !== Boolean(localBlob.allowanceEnabled) ||
      (cache.profile.allowanceStartsOn || '') !== (localBlob.allowanceStartsOn || '')
    );
    return {
      familyExists,
      profileDiffers,
      resultingBalanceCents: currentBalance(resulting),
      dedupedIds,
      additionIds,
      tombstonedIds,
      conflicts,
      counts: {
        localTransactions: (localBlob.transactions || []).length,
        familyTransactions,
        combinedTransactions: combinedTransactions.length,
        localGoals: (localBlob.goals || []).length,
        familyGoals: cache ? cache.goals.filter(goal => !goal.deletedAt).length : 0,
      },
    };
  }

  // Backup first, always. A retry keeps the original pre-migration backup
  // rather than overwriting it with a partially merged blob.
  function beginMigration(acct, profileKey, localBlob, mode) {
    const keepBackup =
      acct.backup &&
      acct.backup.profileKey === profileKey &&
      acct.migration &&
      !acct.migration.confirmedSynced;
    if (!keepBackup) {
      acct.backup = { profileKey, blob: clone(localBlob), savedAt: now() };
    }
    acct.migration = { profileKey, mode, confirmedSynced: false };
    if ('moneyProgress' in localBlob && localBlob.moneyProgress) {
      acct.moneyProgress[profileKey] = clone(localBlob.moneyProgress);
    }
    if (!acct.profiles[profileKey]) acct.profiles[profileKey] = emptyCache();
  }

  // Seed an empty cloud profile from the local blob. Idempotent and
  // retry-safe: entities already cached/queued/acknowledged are left alone,
  // and duplicate inserts dedupe on push, so an interrupted migration can
  // simply run again.
  function seedFromLocal(profileKey, localBlob, { accountId } = {}) {
    assertProfileKey(profileKey);
    assertRoleAllows(profileKey);
    const id = resolveAccountId(accountId);
    validateBlob(localBlob);
    const acct = ensureAccount(id);
    beginMigration(acct, profileKey, localBlob, 'seed');
    const cache = acct.profiles[profileKey];

    if (!cache.profile) {
      const profile = profileFromBlob(localBlob, null, identity);
      setEntity(cache, 'profile', profileKey, profile);
      enqueue(acct, id, profileKey, 'profile', profileKey, 'insert', profile, 0);
    } else if (cache.profile.version === 0 && !findOp(acct, profileKey, 'profile', profileKey)
      && !findConflict(acct, profileKey, 'profile', profileKey)) {
      enqueue(acct, id, profileKey, 'profile', profileKey, 'insert', cache.profile, 0);
    }

    const seedCollection = (entity, items, makeCandidate) => {
      items.forEach((item, index) => {
        const existing = getEntity(cache, entity, item.id);
        if (!existing) {
          const candidate = makeCandidate(item, null, index);
          setEntity(cache, entity, item.id, candidate);
          enqueue(acct, id, profileKey, entity, item.id, 'insert', candidate, 0);
        } else if (
          existing.version === 0 &&
          !existing.deletedAt &&
          !findOp(acct, profileKey, entity, item.id) &&
          !findConflict(acct, profileKey, entity, item.id)
        ) {
          enqueue(acct, id, profileKey, entity, item.id, 'insert', existing, 0);
        }
      });
    };
    seedCollection('transaction', localBlob.transactions || [], candidateTransaction);
    seedCollection('goal', localBlob.goals || [], candidateGoal);
    save();
    return getStatus();
  }

  // Combine a local blob into an existing family profile: additions upload,
  // identical ids dedupe, cloud tombstones stay deleted, same-id-different
  // content becomes an explicit conflict (family version stays in the cache
  // until resolved), and family settings are untouched.
  function combineFromLocal(profileKey, localBlob, { resolutions = {}, accountId } = {}) {
    assertProfileKey(profileKey);
    assertRoleAllows(profileKey);
    const id = resolveAccountId(accountId);
    validateBlob(localBlob);
    const acct = ensureAccount(id);
    const plan = planCombine(profileKey, localBlob);
    beginMigration(acct, profileKey, localBlob, 'combine');
    const cache = acct.profiles[profileKey];

    const additionSet = new Set(plan.additionIds);
    const addCollection = (entity, items, makeCandidate) => {
      items.forEach((item, index) => {
        if (!additionSet.has(item.id) || getEntity(cache, entity, item.id)) return;
        const candidate = makeCandidate(item, null, index);
        setEntity(cache, entity, item.id, candidate);
        enqueue(acct, id, profileKey, entity, item.id, 'insert', candidate, 0);
      });
    };
    addCollection('transaction', localBlob.transactions || [], candidateTransaction);
    addCollection('goal', localBlob.goals || [], candidateGoal);

    for (const item of plan.conflicts) {
      const resolution = resolutions[item.entityId];
      if (resolution === 'family') continue;
      if (resolution === 'mine') {
        const local = { ...clone(item.local), version: item.remote.version, lastEditedBy: identity };
        setEntity(cache, item.entity, item.entityId, local);
        enqueue(
          acct, id, profileKey, item.entity, item.entityId,
          local.deletedAt ? 'soft-delete' : 'update', local, item.remote.version,
        );
      } else if (!findConflict(acct, profileKey, item.entity, item.entityId)) {
        acct.conflicts.push({
          id: createId(),
          accountId: id,
          profileKey,
          entity: item.entity,
          entityId: item.entityId,
          local: clone(item.local),
          remote: clone(item.remote),
          createdAt: now(),
        });
      }
    }
    save();
    return plan;
  }

  // What "use this phone's version" would do, for the confirm screen:
  // shared-only entries/goals are removed (tombstoned, never hard-deleted),
  // this phone's settings and Starting Balance win, and the resulting
  // balance is simply this phone's balance.
  function planReplace(profileKey, localBlob) {
    assertProfileKey(profileKey);
    validateBlob(localBlob);
    const acct = account();
    const cache = acct?.profiles[profileKey] || null;
    const removed = { transactions: 0, goals: 0 };
    const added = { transactions: 0, goals: 0 };
    const changed = { transactions: 0, goals: 0 };
    const classify = (entity, localItems, makeCandidate) => {
      const localIds = new Set(localItems.map(item => item.id));
      if (cache) {
        for (const existing of collection(cache, entity)) {
          if (!existing.deletedAt && !localIds.has(existing.id)) {
            removed[entity === 'transaction' ? 'transactions' : 'goals'] += 1;
          }
        }
      }
      localItems.forEach((item, index) => {
        const existing = cache ? getEntity(cache, entity, item.id) : null;
        if (!existing) {
          added[entity === 'transaction' ? 'transactions' : 'goals'] += 1;
        } else if (existing.deletedAt || !contentEqual(entity, existing, makeCandidate(item, existing, index))) {
          changed[entity === 'transaction' ? 'transactions' : 'goals'] += 1;
        }
      });
    };
    classify('transaction', localBlob.transactions || [], candidateTransaction);
    classify('goal', localBlob.goals || [], candidateGoal);
    return {
      removed,
      added,
      changed,
      resultingBalanceCents: currentBalance(localBlob),
      counts: {
        localTransactions: (localBlob.transactions || []).length,
        familyTransactions: cache ? cache.transactions.filter(tx => !tx.deletedAt).length : 0,
        localGoals: (localBlob.goals || []).length,
        familyGoals: cache ? cache.goals.filter(goal => !goal.deletedAt).length : 0,
      },
    };
  }

  // Replace the shared version with this phone's version. Built only from
  // the existing primitives: every entity moves through mutateEntity as a
  // version-checked op, so a change landing on another phone in the
  // meantime conflicts for review instead of being silently overwritten,
  // and shared-only records are tombstoned — never hard-deleted. A backup
  // of both versions is saved first: beginMigration keeps this phone's
  // blob, and the replaced shared copy goes in replacementBackup, which
  // verifyMigration never clears — overwritten balances and edited values
  // stay recoverable after sync, as the confirm screen promises. Refused
  // while same-item conflicts are waiting, so a replace can never fold
  // into a conflict's local side and half-apply.
  function replaceFromLocal(profileKey, localBlob, { accountId } = {}) {
    assertProfileKey(profileKey);
    assertRoleAllows(profileKey);
    const id = resolveAccountId(accountId);
    validateBlob(localBlob);
    const acct = ensureAccount(id);
    if (acct.conflicts.some(c => c.profileKey === profileKey)) {
      throw Error('Review the changes that need attention first, then try again.');
    }
    const plan = planReplace(profileKey, localBlob);
    const replacedBlob = workingCopyFromCache(acct, profileKey);
    // A retry of an unverified replace keeps the original recovery point;
    // only a completed (verified) earlier replace lets a new one replace it.
    const keepRecovery = acct.replacementBackup?.profileKey === profileKey
      && acct.migration?.mode === 'replace' && !acct.migration.confirmedSynced;
    beginMigration(acct, profileKey, localBlob, 'replace');
    if (replacedBlob && !keepRecovery) {
      acct.replacementBackup = { profileKey, blob: replacedBlob, savedAt: now() };
    }
    const cache = acct.profiles[profileKey];

    const nextProfile = profileFromBlob(localBlob, cache.profile, identity);
    if (!cache.profile || cache.profile.deletedAt || !contentEqual('profile', cache.profile, nextProfile)) {
      mutateEntity(acct, id, profileKey, 'profile', profileKey, nextProfile, nextProfile.version);
    }

    const replaceCollection = (entity, localItems, makeCandidate) => {
      const localIds = new Set(localItems.map(item => item.id));
      localItems.forEach((item, index) => {
        const existing = getEntity(cache, entity, item.id);
        const candidate = makeCandidate(item, existing, index);
        // This phone's goal order wins too (candidateGoal otherwise keeps
        // the shared sort order, which is combine semantics, not replace).
        if (entity === 'goal') candidate.sortOrder = index;
        if (!existing || existing.deletedAt || !contentEqual(entity, existing, candidate)) {
          mutateEntity(acct, id, profileKey, entity, item.id, candidate, existing?.version ?? 0);
        }
      });
      for (const existing of [...collection(cache, entity)]) {
        if (existing.deletedAt || localIds.has(existing.id)) continue;
        mutateEntity(acct, id, profileKey, entity, existing.id, {
          ...existing,
          lastEditedBy: identity,
          deletedAt: now(),
          deletedBy: identity,
        }, existing.version ?? 0);
      }
    };
    replaceCollection('transaction', localBlob.transactions || [], candidateTransaction);
    replaceCollection('goal', localBlob.goals || [], candidateGoal);
    save();
    return plan;
  }

  // The pre-migration backup is cleared only after every backed-up entity is
  // verified present in the cloud (or explicitly tombstoned/conflicted).
  async function verifyMigration() {
    const acct = account();
    if (!acct?.migration || !acct.backup) return { verified: false, missingIds: [] };
    if (!doc.enabled) return { verified: false, missingIds: [], status: 'disabled' };
    let connection;
    try {
      connection = await getConnection();
    } catch (error) {
      return { verified: false, missingIds: [], status: 'error', error: errorMessage(error) };
    }
    if (!connection?.client || !connection.userId) {
      return { verified: false, missingIds: [], status: 'signed-out' };
    }
    setAccount(connection.userId);
    const target = ensureAccount(connection.userId);
    if (!target.migration || !target.backup) return { verified: false, missingIds: [] };
    let snapshot;
    try {
      snapshot = await pull(connection.client, connection.userId, target);
    } catch (error) {
      return { verified: false, missingIds: [], status: 'error', error: errorMessage(error) };
    }
    const { profileKey } = target.migration;
    const seen = snapshot[profileKey] || { profile: false, ids: new Set() };
    const backupBlob = target.backup.blob;
    const missingIds = [];
    if (!seen.profile && !findConflict(target, profileKey, 'profile', profileKey)) {
      missingIds.push(profileKey);
    }
    for (const entity of ['transaction', 'goal']) {
      const items = entity === 'transaction' ? backupBlob.transactions || [] : backupBlob.goals || [];
      for (const item of items) {
        if (!seen.ids.has(item.id) && !findConflict(target, profileKey, entity, item.id)) {
          missingIds.push(item.id);
        }
      }
    }
    const verified = missingIds.length === 0;
    if (verified) {
      target.migration.confirmedSynced = true;
      target.backup = null;
    }
    save();
    return { verified, missingIds };
  }

  // Backups follow the same rule as profiles: a kid phone only ever sees
  // its own money, sibling included. The backup stays stored either way —
  // a parent phone can still export it — it is just not returned (and so
  // not offered in Settings) while this phone's role excludes that child.
  const visibleBackup = backup =>
    backup && allowedProfiles().includes(backup.profileKey) ? clone(backup) : null;

  function getBackup() {
    return visibleBackup(account()?.backup);
  }

  // The shared version a replace overwrote. Durable: survives sync
  // verification and reloads, so it can be exported from Settings.
  function getReplacementBackup() {
    return visibleBackup(account()?.replacementBackup);
  }

  // --- Realtime (enhancement over reconcile; PR B wires the triggers) -------

  let channels = [];
  let realtimeRunning = false;
  let realtimeDirty = false;

  async function subscribeRealtime(onChange) {
    if (disposed || !doc.enabled || channels.length) return false;
    let connection;
    try {
      connection = await getConnection();
    } catch {
      return false;
    }
    // Disposed while connecting: never leave live channels behind.
    if (disposed || !connection?.client?.channel || !connection.userId) return false;
    const { client, userId } = connection;
    const trigger = () => {
      if (realtimeRunning) {
        realtimeDirty = true;
        return;
      }
      realtimeRunning = true;
      queueMicrotask(async () => {
        do {
          realtimeDirty = false;
          try {
            await syncNow();
          } catch {
            // syncNow reports failures in its result; nothing to do here.
          }
          // Notify after the sync so the UI refresh sees the pulled data,
          // not the state from before it. A disposed instance stays silent.
          try {
            if (!disposed) onChange?.();
          } catch {
            // A UI callback failure must not break sync.
          }
        } while (realtimeDirty);
        realtimeRunning = false;
      });
    };
    try {
      for (const profileKey of allowedProfiles()) {
        const channel = client.channel(`lwvd:${userId}:${profileKey}`);
        for (const table of Object.values(TABLES)) {
          channel.on(
            'postgres_changes',
            { event: '*', schema: 'public', table, filter: `user_id=eq.${userId}` },
            trigger,
          );
        }
        channel.subscribe();
        channels.push({ client, channel });
      }
    } catch {
      unsubscribeRealtime();
      return false;
    }
    return channels.length > 0;
  }

  function unsubscribeRealtime() {
    const open = channels;
    channels = [];
    for (const { client, channel } of open) {
      try {
        client.removeChannel?.(channel);
      } catch {
        // Already gone; unsubscribing is best-effort.
      }
    }
    return open.length > 0;
  }

  // Retire this instance when a newer one replaces it: drop realtime
  // channels and bar every later persist (see save()). Requests already
  // sent may finish server-side, but their responses can never write
  // this obsolete doc back over the replacement's state.
  function dispose() {
    if (disposed) return false;
    disposed = true;
    unsubscribeRealtime();
    return true;
  }

  return {
    getStatus,
    setRole,
    setEnabled,
    setAccount,
    getWorkingCopy,
    getDeletedTransactionIds,
    applyLocalChange,
    createDraft,
    saveDraft,
    syncNow,
    getConflicts,
    resolveConflict,
    planCombine,
    planReplace,
    seedFromLocal,
    combineFromLocal,
    replaceFromLocal,
    verifyMigration,
    getBackup,
    getReplacementBackup,
    subscribeRealtime,
    unsubscribeRealtime,
    dispose,
  };
}
