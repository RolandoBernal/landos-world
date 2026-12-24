(() => {
  // LSA Phase 4B — Family sync.
  //
  // Syncs exactly two things through the shared family Supabase account
  // (the same account/session as Lee Lee's Tracker and Violet Dineros
  // Family Sharing): the agenda link and one review-status record per
  // week. Agenda content never syncs — each device fetches the document
  // from the link and parses it on-device — and class choices stay
  // per-device. No Realtime: reconcile on LSA open, on coming online,
  // and after a local review/link change while sync is on.
  //
  // Opt-in per device, off by default. While disabled this module makes
  // no connection calls at all; local review marks still record a dirty
  // flag here (a local storage write only) so Done queues and pushes
  // when sync is next on and the device is signed in and online. The
  // local records themselves stay in the app's own storage keys — this
  // module only keeps sync bookkeeping (versions, dirty flags, a queued
  // link edit, an unresolved link conflict) under its own key.
  //
  // Conflicts (spec §6): Done is monotonic — merging two review records
  // unions the marked days and keeps the earliest reviewed_at, so no
  // sync can un-done a week; a version conflict re-reads and merges
  // instead of asking anyone. The link is the opposite: a stale link
  // edit is never silently overwritten — it becomes a visible conflict
  // the parent resolves by choosing which link to keep.

  const SYNC_KEY = 'lando-world:levi-school-agenda:sync:v1';
  const SETTINGS_TABLE = 'lsa_family_settings';
  const REVIEWS_TABLE = 'lsa_reviews';
  const SETTINGS_RPC = 'update_lsa_family_settings_with_version';
  const REVIEW_RPC = 'update_lsa_review_with_version';
  const WEEKDAY_IDS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
  const CONTENT_STATES = ['structured', 'source-order', 'cached'];
  const RECORDED_BY = ['levi', 'parent', 'unset'];
  const PAGE_SIZE = 1000;
  const MAX_PUSH_ATTEMPTS = 4;

  const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));

  function normalizeRecord(value, monday) {
    if (!value || typeof value !== 'object' || !monday) return null;
    return {
      monday,
      daysReviewed: WEEKDAY_IDS.filter(
        (id) => Array.isArray(value.daysReviewed) && value.daysReviewed.includes(id),
      ),
      reviewedAt: typeof value.reviewedAt === 'string' && value.reviewedAt
        ? value.reviewedAt : null,
      contentState: CONTENT_STATES.includes(value.contentState) ? value.contentState : null,
      weekLabel: typeof value.weekLabel === 'string' ? value.weekLabel.slice(0, 200) : '',
      recordedBy: RECORDED_BY.includes(value.recordedBy) ? value.recordedBy : null,
      // Device-local annotation (mid-week refresh detection). It is
      // preserved through merges but whitelisted out of every upload row.
      contentFingerprint: typeof value.contentFingerprint === 'string'
        ? value.contentFingerprint : null,
    };
  }

  // Whitelisted row mapper: only the review-status fields can reach an
  // upload — no agenda content, no class choices, no fingerprint.
  function reviewRecordToRow(record, userId) {
    const normalized = normalizeRecord(record, record?.monday);
    return {
      user_id: userId,
      monday_date: normalized.monday,
      days_reviewed: [...normalized.daysReviewed],
      reviewed_at: normalized.reviewedAt,
      content_state: normalized.contentState,
      week_label: normalized.weekLabel,
      recorded_by: normalized.recordedBy,
      version: 1,
    };
  }

  function rowToReviewRecord(row) {
    if (!row) return null;
    return normalizeRecord({
      daysReviewed: row.days_reviewed,
      reviewedAt: row.reviewed_at,
      contentState: row.content_state,
      weekLabel: row.week_label,
      recordedBy: row.recorded_by,
      contentFingerprint: null,
    }, row.monday_date);
  }

  function reviewContentEqual(a, b) {
    if (!a || !b) return a === b;
    const instant = (iso) => (iso ? Date.parse(iso) : null);
    return a.monday === b.monday
      && a.daysReviewed.join(',') === b.daysReviewed.join(',')
      && instant(a.reviewedAt) === instant(b.reviewedAt)
      && (a.contentState || null) === (b.contentState || null)
      && (a.weekLabel || '') === (b.weekLabel || '')
      && (a.recordedBy || null) === (b.recordedBy || null);
  }

  // Monotonic merge: days union, earliest Done wins, never un-done.
  // The content state / label / recorded-by come from the earliest
  // Done (that is the review that counts); on a tie the more honest
  // warning wins (source-order > cached > structured) and a parent
  // phone is labeled as such. Partial + partial keeps whichever label
  // is known. The local fingerprint rides along untouched.
  function mergeReviewRecords(local, remote) {
    const a = normalizeRecord(local, local?.monday || remote?.monday);
    const b = normalizeRecord(remote, remote?.monday || local?.monday);
    if (!a) return b;
    if (!b) return a;
    const daysReviewed = WEEKDAY_IDS.filter(
      (id) => a.daysReviewed.includes(id) || b.daysReviewed.includes(id),
    );
    const aTime = a.reviewedAt ? Date.parse(a.reviewedAt) : null;
    const bTime = b.reviewedAt ? Date.parse(b.reviewedAt) : null;
    let winner = null;
    if (aTime !== null && bTime !== null) {
      if (aTime < bTime) winner = a;
      else if (bTime < aTime) winner = b;
    } else if (aTime !== null) winner = a;
    else if (bTime !== null) winner = b;

    let contentState;
    let recordedBy;
    if (winner) {
      contentState = winner.contentState;
      recordedBy = winner.recordedBy;
    } else if (aTime !== null && bTime !== null) {
      // Same Done instant on two phones.
      const rank = { 'source-order': 3, cached: 2, structured: 1 };
      contentState = (rank[a.contentState] || 0) >= (rank[b.contentState] || 0)
        ? a.contentState : b.contentState;
      recordedBy = a.recordedBy === 'parent' || b.recordedBy === 'parent'
        ? 'parent' : (a.recordedBy || b.recordedBy);
    } else {
      contentState = a.contentState || b.contentState;
      recordedBy = a.recordedBy || b.recordedBy;
    }
    return {
      monday: a.monday,
      daysReviewed,
      reviewedAt: winner ? winner.reviewedAt
        : (aTime !== null ? a.reviewedAt : b.reviewedAt),
      contentState: contentState || null,
      weekLabel: (winner?.weekLabel || a.weekLabel || b.weekLabel || '').slice(0, 200),
      recordedBy: recordedBy || null,
      contentFingerprint: a.contentFingerprint || null,
    };
  }

  function emptyDoc() {
    return {
      schemaVersion: 1,
      enabled: false,
      accountId: null,
      // version 0 = this device has never reconciled the family link.
      // syncedUrl = last known family link; pendingUrl = a queued local
      // edit not yet pushed; conflict = both links, awaiting a choice.
      link: { version: 0, syncedUrl: null, pendingUrl: null, conflict: null },
      // monday -> { version, dirty }. A local record with no entry has
      // never synced (e.g. recorded before Phase 4B) and counts dirty.
      reviews: {},
      lastSyncedAt: null,
      lastError: null,
    };
  }

  function normalizeDoc(value) {
    const doc = emptyDoc();
    if (!value || typeof value !== 'object' || value.schemaVersion !== 1) return doc;
    doc.enabled = value.enabled === true;
    doc.accountId = typeof value.accountId === 'string' && value.accountId
      ? value.accountId : null;
    const link = value.link && typeof value.link === 'object' ? value.link : {};
    doc.link.version = Number.isInteger(link.version) && link.version > 0 ? link.version : 0;
    doc.link.syncedUrl = typeof link.syncedUrl === 'string' ? link.syncedUrl : null;
    doc.link.pendingUrl = typeof link.pendingUrl === 'string' ? link.pendingUrl : null;
    const conflict = link.conflict;
    if (conflict && typeof conflict === 'object'
      && typeof conflict.localUrl === 'string'
      && typeof conflict.familyUrl === 'string') {
      doc.link.conflict = {
        localUrl: conflict.localUrl,
        familyUrl: conflict.familyUrl,
        familyVersion: Number.isInteger(conflict.familyVersion) && conflict.familyVersion > 0
          ? conflict.familyVersion : 0,
        updatedBy: RECORDED_BY.includes(conflict.updatedBy) ? conflict.updatedBy : null,
      };
    }
    if (value.reviews && typeof value.reviews === 'object') {
      Object.entries(value.reviews).forEach(([monday, entry]) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(monday) || !entry || typeof entry !== 'object') return;
        doc.reviews[monday] = {
          version: Number.isInteger(entry.version) && entry.version > 0 ? entry.version : 0,
          dirty: entry.dirty === true,
        };
      });
    }
    doc.lastSyncedAt = typeof value.lastSyncedAt === 'string' ? value.lastSyncedAt : null;
    doc.lastError = typeof value.lastError === 'string' ? value.lastError : null;
    return doc;
  }

  function createLsaSync({
    storage,
    getConnection,
    getLocalLink = () => '',
    setLocalLink = () => {},
    getLocalReviews = () => ({}),
    setLocalReviews = () => {},
    getRole = () => 'unset',
    now = () => new Date().toISOString(),
  } = {}) {
    let doc = emptyDoc();
    let lastRaw = null;
    try {
      lastRaw = storage?.getItem(SYNC_KEY) ?? null;
      doc = normalizeDoc(lastRaw ? JSON.parse(lastRaw) : null);
    } catch {
      doc = emptyDoc();
    }
    // Creating an instance writes nothing: a device that never turns
    // sync on keeps exactly today's storage.
    let syncPromise = null;
    let syncAgain = false;
    let lastResult = null; // 'ok' | 'signed-out' | 'error' | 'disabled'

    function save() {
      try {
        const raw = JSON.stringify(doc);
        storage?.setItem(SYNC_KEY, raw);
        lastRaw = raw;
      } catch {
        // Storage full/blocked: sync state holds for this session and
        // the queue is re-derived from local records next launch
        // (unknown records count as dirty), so nothing is lost.
      }
    }

    // Another tab may have rewritten the sync doc (it marked a review
    // dirty, resolved a conflict…). Re-read before mutating so this
    // instance never overwrites that with a stale copy.
    function refreshFromStorage() {
      try {
        const raw = storage?.getItem(SYNC_KEY) ?? null;
        if (raw !== lastRaw) {
          lastRaw = raw;
          doc = normalizeDoc(raw ? JSON.parse(raw) : null);
        }
      } catch {
        // Keep the in-memory doc; save() will surface storage trouble.
      }
    }

    function role() {
      const value = getRole();
      return RECORDED_BY.includes(value) ? value : 'unset';
    }

    function pendingReviewCount() {
      const local = getLocalReviews() || {};
      let count = 0;
      Object.keys(local).forEach((monday) => {
        const entry = doc.reviews[monday];
        if (!entry || entry.dirty) count += 1;
      });
      return count;
    }

    function getStatus() {
      return {
        enabled: doc.enabled,
        accountId: doc.accountId,
        syncing: Boolean(syncPromise),
        lastResult,
        lastSyncedAt: doc.lastSyncedAt,
        lastError: doc.lastError,
        pendingCount: pendingReviewCount()
          + (doc.link.pendingUrl !== null ? 1 : 0),
        linkConflict: clone(doc.link.conflict),
      };
    }

    function setEnabled(enabled) {
      refreshFromStorage();
      doc.enabled = Boolean(enabled);
      if (!doc.enabled) lastResult = null;
      save();
      return getStatus();
    }

    // A local review mark/Done. Local bookkeeping only — never a
    // network call — so it is safe (and required) while sync is off:
    // the record queues and pushes when sync is next on.
    function noteReviewChanged(monday) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(monday || '')) return getStatus();
      refreshFromStorage();
      const entry = doc.reviews[monday] || { version: 0, dirty: false };
      entry.dirty = true;
      doc.reviews[monday] = entry;
      save();
      return getStatus();
    }

    // A local link edit/removal. While sync is off nothing queues: the
    // toggle-on reconcile compares the typed link with the family link
    // and shows both if they differ. While on, the edit queues against
    // the last reconciled family version.
    function noteLinkChanged(url) {
      refreshFromStorage();
      if (!doc.enabled) return getStatus();
      const next = String(url || '');
      if (doc.link.conflict) {
        // Editing again while a conflict waits: the newest edit is
        // this phone's side of the choice.
        doc.link.conflict = { ...doc.link.conflict, localUrl: next };
      } else if (doc.link.version > 0 && next === doc.link.syncedUrl) {
        doc.link.pendingUrl = null; // edited back to the family link
      } else {
        doc.link.pendingUrl = next;
      }
      save();
      return getStatus();
    }

    function adoptFamilyLink(row) {
      doc.link = {
        version: row.version,
        syncedUrl: row.source_url || '',
        pendingUrl: null,
        conflict: null,
      };
      if ((getLocalLink() || '') !== doc.link.syncedUrl) {
        setLocalLink(doc.link.syncedUrl);
      }
    }

    function setLinkConflict(localUrl, row) {
      doc.link.pendingUrl = null;
      doc.link.conflict = {
        localUrl,
        familyUrl: row ? (row.source_url || '') : '',
        familyVersion: row ? row.version : 0,
        updatedBy: row && RECORDED_BY.includes(row.updated_by) ? row.updated_by : null,
      };
      if (row) {
        doc.link.version = row.version;
        doc.link.syncedUrl = row.source_url || '';
      }
    }

    async function fetchFamilyLink(client, userId) {
      const { data, error } = await client
        .from(SETTINGS_TABLE).select('*').eq('user_id', userId);
      if (error) throw error;
      return (data || [])[0] || null;
    }

    // Push a queued/seed link edit. A version conflict (or a family
    // row appearing under a seed) becomes a visible conflict, never a
    // silent overwrite.
    async function pushLink(client, userId, url, remote) {
      if (!remote) {
        if (!url) {
          doc.link.pendingUrl = null;
          return;
        }
        const { error } = await client.from(SETTINGS_TABLE).insert({
          user_id: userId, source_url: url, version: 1, updated_by: role(),
        });
        if (!error) {
          doc.link = { version: 1, syncedUrl: url, pendingUrl: null, conflict: null };
          return;
        }
        if (String(error.code || '') !== '23505') throw error;
        const current = await fetchFamilyLink(client, userId);
        if (current && (current.source_url || '') === url) adoptFamilyLink(current);
        else setLinkConflict(url, current);
        return;
      }
      if ((remote.source_url || '') === url) {
        adoptFamilyLink(remote);
        return;
      }
      const { data, error } = await client.rpc(SETTINGS_RPC, {
        p_expected_version: remote.version,
        p_source_url: url,
        p_updated_by: role(),
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      // A composite-typed RPC can surface a stale write as a row of
      // nulls rather than null itself; only a versioned row is an ack.
      if (row?.version) {
        doc.link = {
          version: row.version, syncedUrl: url, pendingUrl: null, conflict: null,
        };
        return;
      }
      // Stale: another phone changed the link first.
      const current = await fetchFamilyLink(client, userId);
      if (current && (current.source_url || '') === url) adoptFamilyLink(current);
      else setLinkConflict(url, current);
    }

    async function reconcileLink(client, userId) {
      const remote = await fetchFamilyLink(client, userId);
      const localUrl = getLocalLink() || '';

      if (doc.link.conflict) {
        if (remote && (remote.source_url || '') === doc.link.conflict.localUrl) {
          adoptFamilyLink(remote); // the family link became this phone's
        } else if (remote) {
          // Keep the choice current if the family link moved again.
          setLinkConflict(doc.link.conflict.localUrl, remote);
        }
        save();
        return;
      }

      let pending = doc.link.pendingUrl;
      if (pending === null && doc.link.version > 0 && localUrl !== doc.link.syncedUrl) {
        // Changed without noteLinkChanged (another tab, pre-4B edit):
        // it is a queued edit against the reconciled version.
        pending = localUrl;
        doc.link.pendingUrl = pending;
      }

      if (pending !== null) {
        if (remote && doc.link.version > 0 && remote.version !== doc.link.version
          && (remote.source_url || '') !== pending) {
          setLinkConflict(pending, remote);
          save();
          return;
        }
        await pushLink(client, userId, pending, remote);
        save();
        return;
      }

      // Clean: adopt the family link, seed it from this phone, or —
      // first sync with a typed link that differs — show both.
      if (remote) {
        if (doc.link.version === 0 && localUrl && localUrl !== (remote.source_url || '')) {
          setLinkConflict(localUrl, remote);
        } else {
          adoptFamilyLink(remote);
        }
      } else if (localUrl) {
        await pushLink(client, userId, localUrl, null);
      }
      save();
    }

    async function fetchReviews(client, userId) {
      const rows = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await client
          .from(REVIEWS_TABLE).select('*').eq('user_id', userId)
          .order('monday_date', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const page = data || [];
        rows.push(...page);
        if (page.length < PAGE_SIZE) return rows;
      }
    }

    async function fetchReview(client, userId, monday) {
      const { data, error } = await client
        .from(REVIEWS_TABLE).select('*').eq('user_id', userId)
        .eq('monday_date', monday);
      if (error) throw error;
      return (data || [])[0] || null;
    }

    // Push one merged record. Insert when the family has no row yet;
    // versioned RPC otherwise. Any version conflict re-reads, merges
    // (monotonic — nothing to decide), and retries.
    async function pushReview(client, userId, monday, record, knownVersion) {
      let merged = record;
      let version = knownVersion || 0;
      for (let attempt = 0; attempt < MAX_PUSH_ATTEMPTS; attempt += 1) {
        if (version === 0) {
          const { error } = await client.from(REVIEWS_TABLE)
            .insert(reviewRecordToRow(merged, userId));
          if (!error) return { record: merged, version: 1 };
          if (String(error.code || '') !== '23505') throw error;
        } else {
          const { data, error } = await client.rpc(REVIEW_RPC, {
            p_monday_date: monday,
            p_expected_version: version,
            p_days_reviewed: [...merged.daysReviewed],
            p_reviewed_at: merged.reviewedAt,
            p_content_state: merged.contentState,
            p_week_label: merged.weekLabel,
            p_recorded_by: merged.recordedBy,
          });
          if (error) throw error;
          const row = Array.isArray(data) ? data[0] : data;
          if (row?.version) return { record: merged, version: row.version };
        }
        const current = await fetchReview(client, userId, monday);
        if (!current) {
          version = 0;
          continue;
        }
        const remote = rowToReviewRecord(current);
        merged = mergeReviewRecords(merged, remote);
        version = current.version;
        if (reviewContentEqual(merged, remote)) {
          return { record: merged, version };
        }
      }
      throw new Error('Review sync kept conflicting. It will retry next sync.');
    }

    async function reconcileReviews(client, userId) {
      const rows = await fetchReviews(client, userId);
      const local = { ...(getLocalReviews() || {}) };
      const remoteByMonday = new Map();
      rows.forEach((row) => {
        const remote = rowToReviewRecord(row);
        if (!remote) return;
        remoteByMonday.set(remote.monday, { row, remote });
        const merged = mergeReviewRecords(local[remote.monday], remote);
        local[remote.monday] = merged;
        const entry = doc.reviews[remote.monday] || { version: 0, dirty: false };
        entry.version = row.version;
        entry.dirty = entry.dirty || !reviewContentEqual(merged, remote);
        doc.reviews[remote.monday] = entry;
      });
      Object.keys(local).forEach((monday) => {
        if (!doc.reviews[monday]) doc.reviews[monday] = { version: 0, dirty: true };
      });
      setLocalReviews(local);
      save();

      // Push everything dirty. A record edited again mid-push stays
      // dirty (its content no longer matches what was acked) and the
      // loop takes another pass, so partial marks are never dropped.
      for (let pass = 0; pass < MAX_PUSH_ATTEMPTS; pass += 1) {
        const dirtyMondays = Object.keys(getLocalReviews() || {})
          .filter((monday) => doc.reviews[monday]?.dirty)
          .sort();
        if (!dirtyMondays.length) return;
        let progressed = false;
        for (const monday of dirtyMondays) {
          const currentLocal = normalizeRecord(
            (getLocalReviews() || {})[monday], monday,
          );
          if (!currentLocal) {
            doc.reviews[monday].dirty = false;
            continue;
          }
          const entry = doc.reviews[monday];
          const acked = await pushReview(
            client, userId, monday, currentLocal, entry.version,
          );
          entry.version = acked.version;
          const after = { ...(getLocalReviews() || {}) };
          const latest = mergeReviewRecords(after[monday], acked.record);
          after[monday] = latest;
          setLocalReviews(after);
          entry.dirty = !reviewContentEqual(latest, acked.record);
          progressed = true;
          save();
        }
        if (!progressed) return;
      }
    }

    async function runSync() {
      refreshFromStorage();
      if (!doc.enabled) {
        lastResult = 'disabled';
        return { status: 'disabled', ...getStatus() };
      }
      let connection = null;
      try {
        connection = await getConnection();
      } catch {
        connection = null;
      }
      // Turning sync off while the connection was resolving stops the
      // run before anything is read or pushed.
      refreshFromStorage();
      if (!doc.enabled) {
        lastResult = 'disabled';
        return { status: 'disabled', ...getStatus() };
      }
      if (!connection?.client || !connection.userId) {
        // Signed out (or unconfigured build): queue untouched, local
        // behavior exactly as today.
        lastResult = 'signed-out';
        return { status: 'signed-out', ...getStatus() };
      }
      const { client, userId } = connection;
      if (doc.accountId !== userId) {
        // A different account: versions/conflicts from the old account
        // mean nothing here. Local records stay and re-queue; the link
        // goes through first-sync compare against the new family link.
        const enabled = doc.enabled;
        doc = emptyDoc();
        doc.enabled = enabled;
        doc.accountId = userId;
        Object.keys(getLocalReviews() || {}).forEach((monday) => {
          doc.reviews[monday] = { version: 0, dirty: true };
        });
        save();
      }

      const errors = [];
      try {
        await reconcileLink(client, userId);
      } catch (error) {
        errors.push(error);
      }
      // Off mid-run: whatever already landed stands, nothing more
      // is read or pushed until sync is turned back on.
      refreshFromStorage();
      if (!doc.enabled) {
        lastResult = 'disabled';
        return { status: 'disabled', ...getStatus() };
      }
      try {
        await reconcileReviews(client, userId);
      } catch (error) {
        errors.push(error);
      }
      if (errors.length) {
        doc.lastError = String(errors[0]?.message || 'Family sync could not finish.');
        lastResult = 'error';
        save();
        return { status: 'error', error: doc.lastError, ...getStatus() };
      }
      doc.lastError = null;
      doc.lastSyncedAt = now();
      lastResult = 'ok';
      save();
      return { status: 'ok', ...getStatus() };
    }

    function syncNow() {
      if (syncPromise) {
        syncAgain = true;
        return syncPromise;
      }
      syncPromise = (async () => {
        try {
          let result = await runSync();
          while (syncAgain) {
            syncAgain = false;
            result = await runSync();
          }
          return result;
        } finally {
          syncPromise = null;
          syncAgain = false;
        }
      })();
      return syncPromise;
    }

    // Parent's choice on a link conflict. 'family' replaces this
    // phone's link with the family link; 'mine' knowingly re-applies
    // this phone's link against the current family version.
    async function resolveLinkConflict(choice) {
      refreshFromStorage();
      const conflict = doc.link.conflict;
      if (!conflict) return { status: 'no-conflict', ...getStatus() };
      if (choice === 'family') {
        doc.link = {
          version: conflict.familyVersion,
          syncedUrl: conflict.familyUrl,
          pendingUrl: null,
          conflict: null,
        };
        save();
        if ((getLocalLink() || '') !== conflict.familyUrl) {
          setLocalLink(conflict.familyUrl);
        }
        return { status: 'ok', ...getStatus() };
      }
      if (choice === 'mine') {
        doc.link = {
          version: conflict.familyVersion,
          syncedUrl: conflict.familyUrl,
          pendingUrl: conflict.localUrl,
          conflict: null,
        };
        save();
        if ((getLocalLink() || '') !== conflict.localUrl) {
          setLocalLink(conflict.localUrl);
        }
        return syncNow();
      }
      return { status: 'error', error: `Unknown choice: ${choice}`, ...getStatus() };
    }

    function reload() {
      refreshFromStorage();
      return getStatus();
    }

    return {
      getStatus,
      setEnabled,
      noteReviewChanged,
      noteLinkChanged,
      resolveLinkConflict,
      syncNow,
      reload,
    };
  }

  const api = {
    SYNC_KEY,
    createLsaSync,
    mergeReviewRecords,
    reviewRecordToRow,
    rowToReviewRecord,
    reviewContentEqual,
    normalizeSyncDoc: normalizeDoc,
  };
  if (typeof window !== 'undefined') window.LandoLSASync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
