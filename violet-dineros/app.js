import { STORAGE_KEY, money, parseMoney, dateParts, localToday, daysUntil, effectivePayday, firstPaydayAfter, allowanceIsOn, allowanceScheduleText, dueAllowancePaydays, nextAllowancePayday, allowanceDeposit, isAutomaticAllowance, automaticAllowancePayday, validState, validGoals, validTransactions, TRANSACTION_LABELS, currentBalance, dailyGuide, activityGroups, availableBalance, reservedBalance, fundedReservations, updateGoal, purchaseGoal, affordability, spendingSummary, smallPurchaseCost, moneyProgress, awardMoneyProgress, progressLevel } from './model.js';
import { createFamilySync, canApplyChange, shortfallCents, validSyncedState, FAMILY_STORAGE_KEY } from './sync.js';
import { profileLabel, roleLabel, familyStatusLine, shortfallBannerText, conflictDifferences, conflictTitle } from './family-ui.js';
const root = document.querySelector('.shell.lwvd-scope');
const content = root.querySelector('main'), nav = root.querySelector('nav'), gear = root.querySelector('#settings');
let appActive = true;
let pendingRaw = null;
let state = null, draft = { firstName: '', balanceCents: 0, payday: '', frequency: '', allowanceAmountCents: null, allowanceEnabled: false, allowanceStartsOn: '', onboarded: true }, step = 1, tab = 'Home', storageBlocked = false, lastRaw = null;
let noticeTimer = null, sheetOpener = null, sheetScroll = null, sheetExitDismissal = false;
let sheetPage = null, pageOpener = null, pageScroll = null, sheetMountId = 0, sheetReturnFocus = null;
let activitySearch = '', activityFilter = 'all', affordabilityInput = '';
let affordabilityRaw = null;
let insightFilter = 'budget', smallAmount = '', smallFrequency = 'weekly';
try { const stored = localStorage.getItem(STORAGE_KEY); lastRaw = stored; if (stored) { const parsed = JSON.parse(stored); if (!validState(parsed)) throw Error(); state = parsed; } } catch { storageBlocked = true; }
// --- Family Sharing (PR B) -------------------------------------------------
// Opt-in per device. Until setup is started this module makes no Supabase
// calls and writes nothing new: local-only LWVD behaves exactly as before.
// Once set up, the sync core's per-profile working copy is the source of
// truth (including while sharing is off or signed out — pending edits stay
// visible, editable, and bound to their account + profile). The legacy
// blob key is left untouched as the pre-migration backup.
const FAMILY_UI_KEY = 'lando-world:lwvd:family-ui:v1';
const LLT_IDENTITY_KEY = 'lando-world:lee-lees-tracker:device-identity:v1';
let family = null;
let familyUi = { activeProfile: 'violet', parentIdentity: '', legacyHandled: {} };
try {
  const parsedUi = JSON.parse(localStorage.getItem(FAMILY_UI_KEY) || 'null');
  if (parsedUi && ['levi', 'violet'].includes(parsedUi.activeProfile)) familyUi.activeProfile = parsedUi.activeProfile;
  if (parsedUi && ['Rolando', 'Emily'].includes(parsedUi.parentIdentity)) familyUi.parentIdentity = parsedUi.parentIdentity;
  if (parsedUi?.legacyHandled && typeof parsedUi.legacyHandled === 'object') {
    for (const key of ['levi', 'violet']) {
      if (typeof parsedUi.legacyHandled[key] === 'string') familyUi.legacyHandled[key] = parsedUi.legacyHandled[key];
    }
  }
} catch { /* UI prefs are disposable; defaults above apply. */ }
let sessionState = 'unknown'; // 'signed-in' | 'signed-out' | 'unavailable' | 'unknown'
let sessionUserId = null;
let familyView = null; // { step, ... } while a Family Sharing screen is open
let pendingFamilyRefresh = false;
// Another tab rewrote the family doc: this instance's in-memory doc is
// obsolete, so saves must reject until the pending refresh reloads it.
let familyDocStale = false;
let authListenerStarted = false;
function saveFamilyUi() {
  try { localStorage.setItem(FAMILY_UI_KEY, JSON.stringify(familyUi)); } catch { /* non-fatal */ }
}
function deviceIdentity() {
  try {
    const lltIdentity = localStorage.getItem(LLT_IDENTITY_KEY);
    if (['Rolando', 'Emily', 'Levi', 'Violet'].includes(lltIdentity)) return lltIdentity;
  } catch { /* fall through to role-derived identity */ }
  const role = family?.getStatus().role;
  if (role === 'levi') return 'Levi';
  if (role === 'violet') return 'Violet';
  if (role === 'parent' && familyUi.parentIdentity) return familyUi.parentIdentity;
  return 'Unknown';
}
function makeFamily() {
  const identity = deviceIdentity();
  // Dispose the replaced instance so its realtime listeners die with it
  // and it can never persist its obsolete doc over the new instance.
  family?.dispose();
  family = createFamilySync({ storage: localStorage, getConnection, deviceIdentity: identity });
  // Re-arm realtime on the replacement (no-op while sharing is off, so
  // local-only LWVD still makes no Supabase calls).
  family.subscribeRealtime(refreshAfterSync).catch(() => {});
  return family;
}
// The one shared Supabase client/session (same as LLT). Only ever called
// after the user opts into Family Sharing on this device.
async function getConnection() {
  const shared = globalThis.LandoSupabaseClient;
  if (!shared?.ensureClient) return null;
  let client;
  try { client = await shared.ensureClient(); } catch { return null; }
  if (!client) return null;
  let session = null;
  try {
    const { data } = await client.auth.getSession();
    session = data?.session || null;
    if (session?.expires_at && session.expires_at * 1000 <= Date.now()) {
      const refreshed = await client.auth.refreshSession();
      session = refreshed.data?.session || null;
    }
  } catch { return null; }
  if (!session?.user?.id) return null;
  return { client, userId: session.user.id };
}
function sharingConfigured() {
  const environment = globalThis.LandoWorldBuildMetadata?.environment;
  if (environment === 'local-device' || environment === 'local-auth-preview') return false;
  return Boolean(globalThis.LandoSupabaseClient?.getConfig?.().configured);
}
const familyStatus = () => family.getStatus();
const sharingSetup = () => Boolean(familyStatus().role && familyStatus().activeAccountId);
const activeProfile = () => familyStatus().role === 'parent' ? familyUi.activeProfile : familyStatus().role;
const workingCopy = () => sharingSetup() ? family.getWorkingCopy(activeProfile()) : null;
const usingFamily = () => Boolean(workingCopy());
function legacyBlob() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return parsed && validState(parsed) ? parsed : null;
  } catch { return null; }
}
// Money saved only on this phone (the pre-sharing blob) is offered for
// sharing until the family decides what to do with it for a child. Once
// decided (shared, kept both, shared version kept, or this phone's kept)
// the exact same blob is not offered again; if it later changes — local
// edits while sharing is off — it is offered again.
function legacyFingerprint(blob) {
  const text = JSON.stringify(blob);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return `${text.length}:${hash.toString(16)}`;
}
function markLegacyHandled(target) {
  const legacy = legacyBlob();
  if (!legacy || !target) return;
  familyUi.legacyHandled[target] = legacyFingerprint(legacy);
  saveFamilyUi();
}
function unhandledLegacy(target) {
  const legacy = legacyBlob();
  if (!legacy) return null;
  if (target && familyUi.legacyHandled[target] === legacyFingerprint(legacy)) return null;
  return legacy;
}
function refreshStateFromFamily() {
  const copy = workingCopy();
  if (!copy) return false;
  const changed = JSON.stringify(copy) !== JSON.stringify(state);
  state = copy;
  return changed;
}
// Apply a deferred family refresh now: reload the instance from storage
// (a cross-tab write may have replaced the doc) and re-base `state`.
// Only call when no editor draft is open, or the draft is being closed
// or discarded by the navigation that follows.
function applyFamilyRefresh() {
  if (!pendingFamilyRefresh) return false;
  pendingFamilyRefresh = false;
  familyDocStale = false;
  makeFamily();
  refreshStateFromFamily();
  return true;
}
async function refreshSessionState() {
  if (!sharingConfigured()) { sessionState = 'unavailable'; sessionUserId = null; return null; }
  const connection = await getConnection();
  sessionState = connection ? 'signed-in' : 'signed-out';
  sessionUserId = connection?.userId || null;
  // A different account quarantines the previous account's copy/queue in
  // the core; it is never shown or merged into the new account. Signing
  // in alone never enables sharing — enabled stays an explicit choice.
  if (connection && familyStatus().role && familyStatus().activeAccountId !== connection.userId) {
    family.setAccount(connection.userId);
  }
  return connection;
}
function refreshAfterSync() {
  if (sheetPage || transactionSheet.open || familyView || ['Settings', 'Balance'].includes(tab)) {
    pendingFamilyRefresh = true;
    allowanceCheckPending = true;
    return;
  }
  refreshStateFromFamily();
  if (appActive) render();
  // A successful pull is a posting trigger: another phone's deposit (or a
  // parent's amount change) is seen before this phone posts anything.
  requestAllowanceCheck();
}
async function runFamilySync() {
  const status = familyStatus();
  if (!status.enabled || !status.role) return null;
  await refreshSessionState();
  const result = await family.syncNow();
  if (result.status === 'ok') {
    await family.verifyMigration().catch(() => {});
    family.subscribeRealtime(refreshAfterSync).catch(() => {});
  }
  refreshAfterSync();
  return result;
}
function queueFamilySync() {
  if (familyStatus().enabled) runFamilySync().catch(() => {});
}
async function initAuthListener() {
  if (authListenerStarted || !familyStatus().role) return;
  authListenerStarted = true;
  try {
    const client = await globalThis.LandoSupabaseClient?.ensureClient();
    client?.auth?.onAuthStateChange(() => {
      refreshSessionState().then(() => {
        if (sessionState === 'signed-in') queueFamilySync();
        else { family.unsubscribeRealtime(); refreshAfterSync(); }
      }).catch(() => {});
    });
  } catch { /* status line carries the truth */ }
}
makeFamily();
if (sharingSetup()) refreshStateFromFamily();
if (familyStatus().role) {
  refreshSessionState()
    .then(() => { initAuthListener(); if (appActive) return runFamilySync(); })
    .catch(() => {});
}
const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icons = {
 check: '<path d="M5 13l4 4L19 7"/>',
 close: '<path d="M6 6l12 12M18 6 6 18"/>',
 info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
 home: '<path d="m3 11 9-8 9 8M5 10v11h5v-7h4v7h5V10"/>',
 activity: '<rect x="5" y="3" width="15" height="19" rx="2"/><path d="M10 8h6M10 13h6M10 18h6M8 8h.01M8 13h.01M8 18h.01"/>',
 goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 chevron: '<path d="m9 5 7 7-7 7"/>',
 search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
 insights: '<path d="M3 21V13h4v8M10 21V8h4v13M17 21V3h4v18"/>',
 calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18M7 14h2m3 0h2m3 0h1M7 18h2m3 0h2"/>',
 settings: '<circle cx="12" cy="12" r="3"></circle> <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"> </path>',
 plus: '<path d="M12 5v14M5 12h14"/>',
 expense: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M9 6h6m-6 4h6m-6 4h2m2 0h2m-6 4h2m2 0h2"/>',
 afford: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h2m4 0h2M8 15h2m4 0h2M8 18h2m4 0h2"/>',
 user: '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3Z"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const plant = '<img class="plant" src="icons/violet-dineros.svg" alt="" aria-hidden="true">';
function dismissNotice() {
  clearTimeout(noticeTimer);
  const notice = document.querySelector('#notice');
  notice.replaceChildren();
  root.append(notice);
}
function showNotice(message, kind, duration) {
  dismissNotice();
  const notice = document.querySelector('#notice');
  notice.dataset.kind = kind;
  const text = document.createElement('span'); text.textContent = message;
  if (kind === 'success') {
    // Success confirmations are a brief modal-style card (see styles.css):
    // a check badge, no decision and no dismiss control — the timer below
    // clears it. Errors keep the dismiss button.
    const badge = document.createElement('i');
    badge.className = 'notice-icon'; badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = icon('check');
    notice.append(badge, text);
  } else {
    const close = document.createElement('button');
    close.type = 'button'; close.setAttribute('aria-label', 'Dismiss notification'); close.textContent = '×';
    close.onclick = dismissNotice;
    notice.append(text, close);
  }
  const dialog = document.querySelector('#transaction-sheet[open]');
  if (dialog) {
    const error = dialog.querySelector('.error');
    (error || dialog.querySelector('.sheet-body') || dialog).append(notice);
  }
  noticeTimer = setTimeout(dismissNotice, duration);
}
document.addEventListener('submit', () => { if (appActive) dismissNotice(); }, true);
function announce(message) { showNotice(message, 'success', 2500); }
function showSaveError(message) { showNotice(message, 'error', 6000); }
// The existing reservation guard supplies the proposed state, including edits/deletions.
function insufficientFundsMessage(next) {
  const shortage = -BigInt(availableBalance(next));
  const reserved = reservedBalance(next);
  if (shortage <= reserved) return `You need ${money(shortage)} more for this purchase. You could release ${money(shortage)} from your savings goals, then try again.`;
  return `Even releasing all your savings wouldn't cover this purchase. You'd still be ${money(shortage - reserved)} short.`;
}
function save(next) {
  if (usingFamily()) {
    // Stale-editor guard: background sync may have advanced the family
    // cache while this editor was open (refreshAfterSync defers the
    // state/render refresh to protect typing). Saving the stale whole
    // blob would diff against the newer cache and tombstone records
    // pulled in the meantime. Reject without refreshing `state`, so a
    // retry in this same editor — whose closures may still hold the
    // old transaction/goal object — keeps rejecting instead of
    // overwriting the remote change. Closing the editor applies the
    // pending refresh (applyPendingSync); reopening shows fresh data.
    if (familyDocStale || JSON.stringify(workingCopy()) !== JSON.stringify(state)) {
      pendingFamilyRefresh = true;
      showSaveError('This changed on another phone. Close this, reopen it, and make your change again so nothing is overwritten.');
      return false;
    }
    // Synced state: over-reservation after a merge is a warning state,
    // governed by the one shortfall rule for adds, edits, and deletes.
    if (!validSyncedState(next)) { showSaveError('This change could not be saved. Check the amounts and labels.'); return false; }
    if (!canApplyChange(state, next)) {
      showSaveError('Reservations already exceed the available balance. Add income or release a reservation first.');
      return false;
    }
    try {
      next = awardMoneyProgress(state, next);
      family.applyLocalChange(activeProfile(), next);
      state = family.getWorkingCopy(activeProfile());
      pendingFamilyRefresh = false; // state is now the fresh base
      dismissNotice();
      queueFamilySync();
      return true;
    } catch (error) {
      showSaveError(error.message || 'Your changes could not be saved. Try again.');
      return false;
    }
  }
  if (reservedBalance(next) > 0n && !fundedReservations(next)) { showSaveError(insufficientFundsMessage(next)); return false; }
  if (!validState(next)) { showSaveError('This amount would make your balance too large to save. Try a smaller amount.'); return false; }
  try {
    if (localStorage.getItem(STORAGE_KEY) !== lastRaw) {
      showSaveError('Your information changed in another tab. Reload before saving so those changes stay safe.'); return false;
    }
    next = awardMoneyProgress(state, next);
    const raw = JSON.stringify(next);
    localStorage.setItem(STORAGE_KEY, raw);
    state = next; lastRaw = raw; dismissNotice(); return true;
  } catch {
    showSaveError('Your changes could not be saved. Check that browser storage is available and try again.');
    return false;
  }
}

// --- Automatic Allowance ---------------------------------------------------
// Parents are the bank: amount/frequency/on-off are parent controls (a
// local-only phone has no roles, so whoever holds it is the bank). The
// deposit itself posts on whichever phone opens LWVD first on/after
// payday. Role checks go through these helpers so a future parent PIN
// gates the role switch in one place.
const isParentPhone = () => !sharingSetup() || familyStatus().role === 'parent';
const isKidPhone = () => sharingSetup() && familyStatus().role !== 'parent';
let allowanceCheckScheduled = false;
let allowanceCheckPending = false;
// The posting success card must survive the renders that follow it
// (sync refresh, pageshow, route activation) for its brief lifetime;
// render() checks this before dismissing notices.
let allowanceNoticeUntil = 0;
const allowanceEditorOpen = () => Boolean(sheetPage || familyView
  || document.querySelector('#transaction-sheet[open]')
  || ['Settings', 'Balance'].includes(tab));
function requestAllowanceCheck() {
  if (allowanceCheckScheduled) { allowanceCheckPending = true; return; }
  allowanceCheckScheduled = true;
  setTimeout(() => { allowanceCheckScheduled = false; checkAutomaticAllowance(); }, 0);
}
function checkAutomaticAllowance() {
  // Never while an editor/sheet is open or LWVD is inactive: the check
  // runs when the editor closes or the app is entered again.
  if (!appActive || allowanceEditorOpen()) { allowanceCheckPending = true; return; }
  allowanceCheckPending = false;
  if (pendingFamilyRefresh) applyFamilyRefresh();
  const today = localToday();
  const posted = [];
  let failed = false;
  if (sharingSetup() && (family.getWorkingCopy('levi') || family.getWorkingCopy('violet'))) {
    // A parent phone checks both kids, whichever kid is on screen; a kid
    // phone checks only its own money. Each kid saves in one blob, so a
    // catch-up never posts partially.
    const keys = familyStatus().role === 'parent' ? ['levi', 'violet'] : [familyStatus().role];
    for (const key of keys) {
      const blob = family.getWorkingCopy(key);
      if (!blob) continue;
      // Tombstoned IDs count as existing: a parent-skipped allowance
      // stays skipped and never triggers the success card.
      const existing = new Set([
        ...(blob.transactions || []).map(t => t.id),
        ...family.getDeletedTransactionIds(key),
      ]);
      const due = dueAllowancePaydays(blob, existing, today);
      if (!due.length) continue;
      const next = {
        ...blob,
        transactions: [...(blob.transactions || []),
          ...due.map(payday => allowanceDeposit(payday, blob.allowanceAmountCents))],
      };
      if (!validSyncedState(next) || !canApplyChange(blob, next)) { failed = true; continue; }
      try { family.applyLocalChange(key, next); } catch { failed = true; continue; }
      posted.push({ name: blob.firstName, count: due.length, total: due.length * blob.allowanceAmountCents });
    }
    if (posted.length) { refreshStateFromFamily(); queueFamilySync(); }
  } else if (state && (!sharingSetup() || isKidPhone())) {
    // Local-only (or a kid phone still on its pre-sharing blob): post
    // into this phone's own saved money. Deletes here are hard deletes,
    // so a deleted auto-deposit re-posts while the feature is on; the
    // delete confirmation says so.
    const existing = new Set((state.transactions || []).map(t => t.id));
    const due = dueAllowancePaydays(state, existing, today);
    if (due.length) {
      const next = {
        ...state,
        transactions: [...(state.transactions || []),
          ...due.map(payday => allowanceDeposit(payday, state.allowanceAmountCents))],
      };
      if (!validState(next) || !save(next)) failed = true;
      else posted.push({ name: state.firstName, count: due.length, total: due.length * state.allowanceAmountCents });
    }
  }
  if (posted.length) render();
  if (failed) {
    // Nothing partial was saved for the kid that failed; it retries on
    // the next open. The error wins over the success card so a failure
    // is never hidden behind a celebration.
    showSaveError('Automatic allowance couldn’t be added. Your money is unchanged; it will try again next time you open Violet Dineros.');
  } else if (posted.length) {
    // One card on the phone that posted, naming the kid on a parent
    // phone (both kids = one line each). A deposit that arrives by sync
    // from another phone shows no card; it is simply there.
    allowanceNoticeUntil = Date.now() + 2400;
    const parent = sharingSetup() && familyStatus().role === 'parent';
    announce(posted.map(({ name, count, total }) => parent
      ? (count === 1 ? `${name}’s allowance added: ${money(total)}`
        : `${count} allowances added for ${name}: ${money(total)}`)
      : (count === 1 ? `Allowance added: ${money(total)}`
        : `${count} allowances added: ${money(total)}`)).join('\n'));
  }
}
const formatPaydayLong = payday => dateParts(payday)
  ? new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${payday}T12:00:00.000Z`))
  : '';
const formatPaydayFull = payday => dateParts(payday)
  ? new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${payday}T12:00:00.000Z`))
  : '';

function focusFirstField(root) {
  const field = root.querySelector('form input:enabled:not([type=hidden]):not([readonly]), form select:enabled, form textarea:enabled:not([readonly])');
  if (!field) return false;
  field.focus({preventScroll:root !== content}); return true;
}
function focusPageStart() {
  if (tab !== 'Insights' && focusFirstField(content)) return;
  const h = content.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus(); }
}
function onboarding() {
  gear.hidden = nav.hidden = true;
  if (storageBlocked) { content.innerHTML = '<section class="card"><h1>Your saved information needs attention</h1><p>We couldn’t read your local data. Please check browser storage and reload. Your saved information has not been replaced.</p></section>'; return; }
  root.dataset.screen = 'onboarding';
  const fields = step === 1 ? `<div class="welcome-brand">${plant}<h2>Violet Dineros</h2><p>Your money. Your goals.</p></div><h1>Hey!</h1><p class="onboarding-question">Let’s make money<br>a little easier. 💜</p><label for="name">What’s your first name?</label><input id="name" name="firstName" autocomplete="given-name" maxlength="40" required value="${escape(draft.firstName)}">` : step === 2 ? `<h1>Your Money</h1><p class="onboarding-question">How much money<br>do you have right now?</p><p>This will be your starting balance.<br>It isn’t recorded as income.</p><label for="balance">Your money ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="balance" name="balance" inputmode="decimal" required placeholder="0.00" value="${escape(draft.balanceInput || '')}"></div>` : `<h1>Next Payday</h1><p class="onboarding-question">When do you get<br>paid again?</p><p>This step is optional.<br>You can set or change it later<br>in Settings.</p><label for="payday">Next payday (optional)</label><input id="payday" name="payday" type="date" value="${draft.payday}"><span class="onboarding-label" id="onboarding-frequency-label">How often?</span><input type="hidden" name="frequency" value="${draft.frequency}"><button type="button" id="onboarding-frequency" class="frequency-toggle" aria-expanded="false" aria-controls="onboarding-frequency-options" aria-labelledby="onboarding-frequency-label onboarding-frequency-value"><span id="onboarding-frequency-value">${frequencyLabel(draft.frequency)}</span></button><div class="frequency-options" id="onboarding-frequency-options" hidden>${FREQUENCIES.map(([value, label]) => `<button type="button" data-frequency="${value}" aria-pressed="${draft.frequency === value}">${label}</button>`).join('')}</div><label for="allowance-amount">Allowance amount ($) (optional)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="allowance-amount" name="allowanceAmount" inputmode="decimal" placeholder="0.00" value="${escape(draft.allowanceAmountInput || '')}"></div><p class="hint" id="allowance-onboarding-hint"></p>`;
  content.innerHTML = `<section class="welcome">${step > 1 ? `<div class="steps" aria-label="Step ${step} of 3">${[1, 2, 3].map(n => `<span class="${n === step ? 'active' : ''}">${n}</span>`).join('<i></i>')}</div>` : ''}<form>${fields}<p class="error" role="alert"></p>${step === 3 ? '<button class="text-button" type="button" id="skip">Skip for now</button>' : ''}<div class="form-actions">${step > 1 ? '<button class="text-button" type="button" id="back">Back</button>' : ''}<button class="primary">Continue</button></div>${step === 1 ? '<button class="text-button family-setup-link" type="button" id="family-setup">Set up Family Sharing instead</button>' : ''}</form></section>`;
  content.querySelector('#family-setup')?.addEventListener('click', () => openFamilyView({ step: 'role', returnTo: 'onboarding' }));
  if (step === 3) {
    // How often reuses the Settings tappable panel (no dropdown). The
    // hint names the first automatic allowance date live: the first
    // payday strictly after today, so setup day never posts.
    const toggle = content.querySelector('#onboarding-frequency');
    const options = content.querySelector('#onboarding-frequency-options');
    const frequencyInput = content.querySelector('input[name=frequency]');
    const paydayInput = content.querySelector('#payday');
    const amountInput = content.querySelector('#allowance-amount');
    const hint = content.querySelector('#allowance-onboarding-hint');
    const updateHint = () => {
      const amount = amountInput.value.trim() ? parseMoney(amountInput.value) : null;
      const first = amount > 0 && dateParts(paydayInput.value) && frequencyInput.value
        ? firstPaydayAfter(paydayInput.value, frequencyInput.value) : null;
      if (first || !amountInput.value.trim()) content.querySelector('.welcome .error').textContent = '';
      hint.textContent = first
        ? `Set an amount and Violet Dineros adds it automatically every payday, starting ${formatPaydayLong(first)}. A parent can change this later in Settings.`
        : 'Optional. Set an amount and Violet Dineros adds it automatically every payday. A parent can change this later in Settings.';
    };
    const setOpen = open => { toggle.setAttribute('aria-expanded', String(open)); options.hidden = !open; };
    toggle.onclick = () => setOpen(options.hidden);
    options.querySelectorAll('button').forEach(option => option.onclick = () => {
      frequencyInput.value = option.dataset.frequency;
      content.querySelector('#onboarding-frequency-value').textContent = option.textContent;
      options.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === option)));
      setOpen(false); toggle.focus({ preventScroll: true }); updateHint();
    });
    options.addEventListener('keydown', event => { if (event.key === 'Escape') { setOpen(false); toggle.focus({ preventScroll: true }); } });
    paydayInput.addEventListener('input', updateHint);
    paydayInput.addEventListener('change', updateHint);
    amountInput.addEventListener('input', updateHint);
    updateHint();
  }
  const finish = () => {
    content.innerHTML = `<section class="welcome complete">${plant}<h1>You’re all set!</h1><p>Your money journey<br>starts now.<br>Let’s do this! ✨</p><button class="primary" id="dashboard">Go to My Dashboard</button></section>`;
    content.querySelector('#dashboard').onclick = () => { if (save({ ...draft, balanceInput: undefined, allowanceAmountInput: undefined })) { render(); focusPageStart(); requestAllowanceCheck(); } };
    focusPageStart();
  };
  content.querySelector('form').onsubmit = event => {
    event.preventDefault(); const data = new FormData(event.target);
    if (step === 1) { draft.firstName = data.get('firstName').trim(); if (!draft.firstName) { content.querySelector('.error').textContent = 'Please enter your first name.'; return; } }
    if (step === 2) { const amount = parseMoney(data.get('balance')); if (amount === null) { content.querySelector('.error').textContent = 'Enter a nonnegative dollar amount with up to two decimal places.'; return; } draft.balanceCents = amount; draft.balanceInput = data.get('balance'); }
    if (step === 3) {
      const payday = data.get('payday'), frequency = data.get('frequency');
      const amountRaw = data.get('allowanceAmount').trim();
      draft.payday = payday; draft.frequency = frequency; draft.allowanceAmountInput = amountRaw;
      if (payday && !dateParts(payday)) { content.querySelector('.error').textContent = 'Enter a valid payday date.'; return; }
      // Amount + payday + frequency are required together: an amount
      // without the schedule is an inline error and onboarding does not
      // finish. A blank amount keeps automatic allowance off, while
      // payday/frequency alone still save for the daily guide.
      if (amountRaw) {
        const amount = parseMoney(amountRaw);
        if (amount === null || amount <= 0) { content.querySelector('.error').textContent = 'Enter an allowance amount greater than zero, or clear the amount.'; content.querySelector('#allowance-amount').focus(); return; }
        if (!payday || !frequency) { content.querySelector('.error').textContent = 'Add a payday and how often to turn on automatic allowance, or clear the amount.'; return; }
        draft.allowanceAmountCents = amount;
        draft.allowanceEnabled = true;
        draft.allowanceStartsOn = firstPaydayAfter(payday, frequency);
      } else {
        draft.allowanceAmountCents = null;
        draft.allowanceEnabled = false;
        draft.allowanceStartsOn = '';
      }
      finish(); return;
    }
    step++; onboarding(); focusPageStart();
  };
  content.querySelector('#back')?.addEventListener('click', () => {
    if (step === 3) {
      const data = new FormData(content.querySelector('form'));
      draft.payday = data.get('payday'); draft.frequency = data.get('frequency');
      draft.allowanceAmountInput = data.get('allowanceAmount');
    }
    step--; onboarding(); focusPageStart();
  });
  content.querySelector('#skip')?.addEventListener('click', () => {
    draft.payday = ''; draft.frequency = ''; draft.allowanceAmountInput = '';
    draft.allowanceAmountCents = null; draft.allowanceEnabled = false; draft.allowanceStartsOn = '';
    finish();
  });
  focusPageStart();
}
const FREQUENCIES = [['', 'Not set'], ['weekly', 'Weekly'], ['biweekly', 'Every Two Weeks'], ['monthly', 'Monthly']];
const frequencyLabel = value => (FREQUENCIES.find(([v]) => v === value) || FREQUENCIES[0])[1];
// Settings is two tabs: the viewed profile's name (the Save-applied
// form) and Family Sharing (immediate-action buttons). Panels hide/show
// in place, so unsaved form edits survive switching tabs and back.
let settingsTab = 'profile';
function settings() {
  // No kid set up on this phone yet: Settings is the sharing controls
  // only. The money form would edit whoever `state` last held — the
  // wrong child — so it is not shown until a profile exists.
  if (sharingSetup() && !workingCopy() && (familyStatus().enabled || !legacyBlob())) {
    content.innerHTML = `<section class="settings-panel"><div class="settings-title"><h1>Settings</h1></div>${familySettingsSection()}</section>`;
    bindFamilySettings();
    return;
  }
  // Automatic Allowance controls belong to a parent phone (or a local-only
  // phone, where there are no roles). On a kid phone with it on, payday
  // and frequency lock too — they are the schedule — and the section is
  // read-only. With it off a kid sees no allowance section at all and
  // payday/frequency stay editable exactly as before.
  const controls = isParentPhone();
  const kidLocked = isKidPhone() && Boolean(state.allowanceEnabled);
  const paydayRow = kidLocked
    ? `<div class="setting-row"><div class="setting-icon">${icon('calendar')}</div><div><span class="setting-label">Next payday</span><span class="setting-readonly">${escape(formatPaydayFull(effectivePayday(state.payday, state.frequency)))}</span></div></div>`
    : `<div class="setting-row"><div class="setting-icon">${icon('calendar')}</div><div><label for="payday">Next payday</label><input id="payday" class="payday-control" name="payday" type="date" value="${effectivePayday(state.payday, state.frequency)}"></div></div>`;
  const frequencyRow = kidLocked
    ? `<div class="setting-row"><div class="setting-icon">${icon('calendar')}</div><div><span class="setting-label">Pay frequency</span><span class="setting-readonly">${escape(frequencyLabel(state.frequency))}</span></div></div>`
    : `<div class="setting-row frequency-row"><div class="setting-icon">${icon('calendar')}</div><div><span class="setting-label" id="frequency-label">Pay frequency (optional)</span><input type="hidden" name="frequency" value="${state.frequency}"><button type="button" id="frequency" class="frequency-toggle" aria-expanded="false" aria-controls="frequency-options" aria-labelledby="frequency-label frequency-value"><span id="frequency-value">${frequencyLabel(state.frequency)}</span></button><div class="frequency-options" id="frequency-options" hidden>${FREQUENCIES.map(([value, label]) => `<button type="button" data-frequency="${value}" aria-pressed="${state.frequency === value}">${label}</button>`).join('')}</div></div></div>`;
  const allowanceNext = kidLocked ? nextAllowancePayday(state, [
    ...(state.transactions || []).map(t => t.id),
    ...(usingFamily() ? family.getDeletedTransactionIds(activeProfile()) : []),
  ]) : null;
  const allowanceSection = controls
    ? `<div class="setting-row allowance-setting"><div class="setting-icon">${icon('calendar')}</div><div><button type="button" id="allowance-toggle" class="allowance-toggle" role="switch" aria-checked="${Boolean(state.allowanceEnabled)}" aria-label="Automatic Allowance"><span class="setting-label">Automatic Allowance</span><span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span></button><input type="hidden" name="allowanceEnabled" value="${state.allowanceEnabled ? 'on' : 'off'}"><label for="allowance-amount">Allowance amount ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="allowance-amount" name="allowanceAmount" inputmode="decimal" placeholder="0.00" value="${state.allowanceAmountCents != null ? (state.allowanceAmountCents / 100).toFixed(2) : ''}"></div><p class="allowance-summary" id="allowance-summary" aria-live="polite"></p></div></div>`
    : kidLocked
      ? `<h2>Automatic Allowance</h2><div class="family-card allowance-readonly"><p><strong>${state.allowanceAmountCents != null ? `${money(state.allowanceAmountCents)} ` : ''}${escape(allowanceScheduleText(state))}</strong>${allowanceNext ? `<br>Next: <strong>${escape(formatPaydayLong(allowanceNext))}</strong>` : ''}</p><p class="hint">Mom and Dad set your allowance.</p></div>`
      : '';
  const famStatus = familyStatus();
  const famAttention = famStatus.conflictCount || famStatus.needsAttentionCount;
  const tabsHtml = `<div class="family-switcher settings-tabs" role="group" aria-label="Settings sections"><button type="button" id="settings-tab-profile" aria-pressed="${settingsTab === 'profile'}"><span>${escape(state.firstName)}</span></button><button type="button" id="settings-tab-family" aria-pressed="${settingsTab === 'family'}"${famAttention ? ' aria-label="Family Sharing, needs attention"' : ''}>Family Sharing${famAttention ? '<span class="settings-tab-dot" aria-hidden="true"></span>' : ''}</button></div>`;
  content.innerHTML = `<section class="settings-panel"><div class="settings-title"><h1>Settings</h1></div>${tabsHtml}<form id="settings-profile-panel"${settingsTab === 'family' ? ' hidden' : ''}><h2>Personalization</h2><div class="setting-row"><div class="setting-icon">${icon('user')}</div><div><label for="name">First name</label><input id="name" name="firstName" required maxlength="40" autocomplete="given-name" value="${escape(state.firstName)}"></div></div><h2>Your Money</h2><button type="button" id="edit-starting-balance" class="setting-row balance-setting"><span class="setting-icon"><img src="icons/violet-dineros.svg" alt=""></span><div><span class="setting-label">Starting Balance</span><strong>${money(state.balanceCents)}</strong></div><span class="navigation-chevron" aria-hidden="true">${icon('chevron')}</span></button>${paydayRow}${frequencyRow}${allowanceSection}<p class="hint">Recurring dates move forward after payday. Monthly dates use the last day of shorter months, then return to your chosen day. Automatic allowance is added when Violet Dineros is opened on or after payday.</p><p class="error" role="alert"></p><div class="settings-actions"><button class="primary">Save Settings</button><button type="button" id="settings-cancel">Cancel</button></div></form><div id="settings-family-panel"${settingsTab === 'family' ? '' : ' hidden'}>${familySettingsSection()}</div></section>`;
  const showSettingsTab = which => {
    settingsTab = which;
    content.querySelector('#settings-tab-profile').setAttribute('aria-pressed', String(which === 'profile'));
    content.querySelector('#settings-tab-family').setAttribute('aria-pressed', String(which === 'family'));
    content.querySelector('#settings-profile-panel').hidden = which !== 'profile';
    content.querySelector('#settings-family-panel').hidden = which !== 'family';
  };
  content.querySelector('#settings-tab-profile').onclick = () => showSettingsTab('profile');
  content.querySelector('#settings-tab-family').onclick = () => showSettingsTab('family');
  // The switch is part of the Settings form: flipping it updates the
  // summary live and takes effect on Save Settings, so Cancel still
  // means cancel. One save model per screen.
  const updateAllowanceSummary = () => {
    const summary = content.querySelector('#allowance-summary');
    if (!summary) return;
    const enabled = content.querySelector('input[name=allowanceEnabled]').value === 'on';
    if (!enabled) { summary.textContent = 'Automatic allowance is off. Money is added by hand.'; return; }
    const amountRaw = content.querySelector('#allowance-amount').value.trim();
    const amount = amountRaw ? parseMoney(amountRaw) : null;
    const payday = content.querySelector('#payday').value;
    const frequency = content.querySelector('input[name=frequency]').value;
    const missing = [
      ...(!amount || amount <= 0 ? ['an allowance amount'] : []),
      ...(!dateParts(payday) ? ['a payday'] : []),
      ...(!frequency ? ['how often'] : []),
    ];
    if (missing.length) {
      summary.textContent = `Add ${missing.join(' and ')} to turn on automatic allowance.`;
      return;
    }
    const anchor = payday === effectivePayday(state.payday, state.frequency) && frequency === state.frequency ? state.payday : payday;
    const restart = !state.allowanceEnabled || anchor !== state.payday || frequency !== state.frequency || !dateParts(state.allowanceStartsOn);
    const next = restart
      ? firstPaydayAfter(anchor, frequency)
      : nextAllowancePayday({ ...state, allowanceAmountCents: amount }, [
        ...(state.transactions || []).map(t => t.id),
        ...(usingFamily() ? family.getDeletedTransactionIds(activeProfile()) : []),
      ]);
    content.querySelector('.settings-panel .error').textContent = '';
    const who = sharingSetup() ? `${state.firstName} gets` : 'You get';
    const schedule = allowanceScheduleText({ payday: anchor, frequency });
    summary.textContent = restart
      ? `${who} ${money(amount)} ${schedule}. First automatic allowance: ${formatPaydayLong(next)}.`
      : `${who} ${money(amount)} ${schedule}. Next: ${formatPaydayLong(next)}.`;
  };
  if (controls) {
    const toggle = content.querySelector('#allowance-toggle');
    const enabledInput = content.querySelector('input[name=allowanceEnabled]');
    toggle.onclick = () => {
      const on = enabledInput.value !== 'on';
      enabledInput.value = on ? 'on' : 'off';
      toggle.setAttribute('aria-checked', String(on));
      updateAllowanceSummary();
    };
    content.querySelector('#allowance-amount').addEventListener('input', updateAllowanceSummary);
    content.querySelector('#payday').addEventListener('input', updateAllowanceSummary);
    content.querySelector('#payday').addEventListener('change', updateAllowanceSummary);
    updateAllowanceSummary();
  }
  content.querySelector('form').onsubmit = event => { event.preventDefault(); const data = new FormData(event.target), firstName = data.get('firstName').trim(); if (!firstName) { content.querySelector('.error').textContent = 'Please enter your first name.'; return; }
    if (kidLocked) {
      // Payday, frequency, and allowance stay exactly as Mom and Dad set
      // them; only the name (and Starting Balance, separately) can change.
      if (save({ ...state, firstName })) { tab = 'Home'; render(); announce('Settings saved.'); focusPageStart(); requestAllowanceCheck(); }
      return;
    }
    const payday = data.get('payday'), frequency = data.get('frequency');
    // Keep the original monthly anchor when the displayed recurring date is unchanged.
    const anchor = payday === effectivePayday(state.payday, state.frequency) && frequency === state.frequency ? state.payday : payday;
    let next = { ...state, firstName, payday: anchor, frequency };
    if (controls) {
      const enabled = data.get('allowanceEnabled') === 'on';
      const amountRaw = data.get('allowanceAmount').trim();
      const amount = amountRaw ? parseMoney(amountRaw) : null;
      if (amountRaw && (amount === null || amount <= 0)) {
        content.querySelector('.error').textContent = 'Enter an allowance amount greater than zero, or clear the amount.';
        content.querySelector('#allowance-amount').focus();
        return;
      }
      if (enabled) {
        const missing = [
          ...(!amount ? ['an allowance amount'] : []),
          ...(!dateParts(anchor) ? ['a payday'] : []),
          ...(!frequency ? ['how often'] : []),
        ];
        if (missing.length) {
          content.querySelector('.error').textContent = `Add ${missing.join(' and ')} to turn on automatic allowance.`;
          return;
        }
      }
      // Turning on, turning back on, or changing the schedule while on
      // restarts from the first payday strictly after today: no catch-up
      // for the off period, nothing retroactive. The amount is
      // remembered while off.
      const restart = enabled && (!state.allowanceEnabled
        || anchor !== state.payday || frequency !== state.frequency
        || !dateParts(state.allowanceStartsOn));
      next = {
        ...next,
        allowanceAmountCents: amount,
        allowanceEnabled: enabled,
        allowanceStartsOn: restart ? firstPaydayAfter(anchor, frequency) : (state.allowanceStartsOn || ''),
      };
    }
    if (save(next)) { tab = 'Home'; render(); announce('Settings saved.'); focusPageStart(); requestAllowanceCheck(); }
  };
  // Cancel leaves Settings exactly like the header Close control: edits
  // are discarded (nothing is written until Save) and Home is shown.
  content.querySelector('#settings-cancel').onclick = () => { tab = 'Home'; render(); focusPageStart(); requestAllowanceCheck(); };
  // Pay frequency: TPC/LLT collapsible tappable-button panel instead of a
  // native select. The hidden input carries the value, so the submit,
  // anchor and Cancel behavior above is untouched.
  const frequencyToggle = content.querySelector('#frequency'), frequencyOptions = content.querySelector('#frequency-options'), frequencyInput = content.querySelector('input[name=frequency]');
  if (frequencyToggle) {
    const setFrequencyOpen = open => { frequencyToggle.setAttribute('aria-expanded', String(open)); frequencyOptions.hidden = !open; };
    frequencyToggle.onclick = () => setFrequencyOpen(frequencyOptions.hidden);
    frequencyOptions.querySelectorAll('button').forEach(option => option.onclick = () => {
      frequencyInput.value = option.dataset.frequency;
      content.querySelector('#frequency-value').textContent = option.textContent;
      frequencyOptions.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === option)));
      setFrequencyOpen(false); frequencyToggle.focus({ preventScroll: true }); updateAllowanceSummary();
    });
    frequencyOptions.addEventListener('keydown', event => { if (event.key === 'Escape') { setFrequencyOpen(false); frequencyToggle.focus({ preventScroll: true }); } });
  }
  // Navigating to Balance discards the Settings form anyway, so apply
  // any pending family refresh first: the Balance editor opens fresh.
  content.querySelector('#edit-starting-balance').onclick = () => { applyFamilyRefresh(); tab = 'Balance'; render(); focusPageStart(); };
  bindFamilySettings();
}
function editStartingBalance() {
  content.innerHTML = `${launcherBack}<section class="settings-panel"><div class="settings-title"><h1>Edit Starting Balance</h1></div><form><p>How much money did you start with?</p><label for="starting-balance">Starting Balance ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="starting-balance" name="startingBalance" inputmode="decimal" value="${(state.balanceCents / 100).toFixed(2)}" aria-describedby="balance-error"></div><p class="error" id="balance-error" role="alert"></p><div class="sheet-actions"><button type="button" id="balance-cancel">Cancel</button><button class="primary">Save</button></div></form></section>`;
  // Closing Balance re-creates Settings from scratch, so apply any
  // pending family refresh first: Settings reopens on fresh data
  // instead of the stale base this editor was rejected on.
  const back = () => { applyFamilyRefresh(); tab = 'Settings'; render(); focusPageStart(); };
  content.querySelector('#balance-cancel').onclick = back;
  content.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const amount = parseMoney(new FormData(event.target).get('startingBalance'));
    const input = content.querySelector('#starting-balance');
    if (amount === null) {
      content.querySelector('#balance-error').textContent = 'Enter zero or a positive dollar amount with up to two decimal places.';
      input.setAttribute('aria-invalid', 'true'); input.focus(); return;
    }
    input.removeAttribute('aria-invalid');
    if (amount === state.balanceCents) { back(); return; }
    if (save({ ...state, balanceCents: amount })) {
      back(); announce('Starting Balance saved.');
    }
  };
}
const launcherBack = `<a class="ecosystem_nav_back" href="#/" aria-label="Return to Lando's World home"><span aria-hidden="true">←</span><span>Lando’s World</span></a>`;
const quickActions = document.createElement('div');
quickActions.className = 'floating-actions';
quickActions.hidden = true;
quickActions.innerHTML = `<button type="button" id="quick-actions-toggle" aria-label="Quick actions" aria-expanded="false" aria-controls="quick-actions-menu"><span aria-hidden="true"><svg viewBox="0 0 32 32" width="32" height="32" focusable="false"><path d="M16 6v20M6 16h20"/></svg></span></button><div id="quick-actions-menu" class="floating-actions-menu" inert aria-label="Quick actions"><button type="button" data-transaction-type="income"><span class="floating-actions-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg></span>Add Money</button><button type="button" data-transaction-type="expense"><span class="floating-actions-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg></span>Add Expense</button><button type="button" id="check-affordability"><span class="floating-actions-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/><path d="M16 11h.01"/></svg></span>Can I Afford This?</button></div>`;
root.append(quickActions);
const quickToggle = quickActions.querySelector('#quick-actions-toggle');
function closeQuickActions() {
  quickToggle.setAttribute('aria-expanded', 'false');
  quickActions.querySelector('#quick-actions-menu').inert = true;
}
quickToggle.onclick = () => {
  dismissNotice();
  const open = quickToggle.getAttribute('aria-expanded') !== 'true';
  quickToggle.setAttribute('aria-expanded', String(open));
  quickActions.querySelector('#quick-actions-menu').inert = !open;
};
quickActions.querySelectorAll('[data-transaction-type]').forEach(button => button.onclick = () => {
  closeQuickActions(); quickToggle.focus({preventScroll:true}); openTransactionForm(button.dataset.transactionType);
});
quickActions.querySelector('#check-affordability').onclick = () => {
  closeQuickActions(); quickToggle.focus({preventScroll:true}); affordabilityInput = ''; tab = 'Afford'; render();
};
document.addEventListener('pointerdown', event => { if (!appActive) return; if (!quickActions.contains(event.target)) closeQuickActions(); });
document.addEventListener('focusin', event => { if (!appActive) return; if (!quickActions.contains(event.target)) closeQuickActions(); });
quickActions.addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeQuickActions(); quickToggle.focus({preventScroll:true}); }
});
window.addEventListener('hashchange', () => { if (appActive) closeQuickActions(); });
window.addEventListener('popstate', () => { if (appActive) closeQuickActions(); });
// Leaving the route with a confirmation open (browser Back from Archive
// Goal, say) must not strand the modal over the launcher: a showModal
// dialog lives in the top layer, so hiding the view does not hide it, and
// its document scroll lock would keep the visible launcher frozen.
// Dismiss it without running its action; restoreSheet releases the lock
// and the modal state, skipping scroll/focus restoration into the view
// being hidden. The view itself stays mounted, so the page underneath
// the confirmation (Goal Details, a form draft) survives the round trip.
function dismissSheetForRouteExit() {
  if (!transactionSheet.open) return;
  sheetExitDismissal = true;
  transactionSheet.close();
}
// The shell router flips this switch as routes change; the document/window
// handlers in this module check it first, so an inactive LWVD stays inert.
window.LandoLWVD = {
  setActive(value) {
    appActive = Boolean(value);
    if (!appActive) { closeQuickActions(); dismissSheetForRouteExit(); family.unsubscribeRealtime(); return; }
    // Entering LWVD posts due allowance: after a sync pull when sharing
    // is on, straight from the cached profile when it is off/local-only.
    if (familyStatus().role && familyStatus().enabled) runFamilySync().catch(() => {});
    else requestAllowanceCheck();
    // Pick up any cross-tab change deferred while inactive. If a draft
    // is open this is a no-op: the draft keeps its base revision (see
    // applyPendingSync), so its save still conflict-checks correctly.
    if (applyPendingSync()) render();
  },
  isActive: () => appActive,
};
let scrollAnchor = 0;
function showFloatingNav() {
  root.classList.remove('nav-scroll-hidden');
  scrollAnchor = Math.max(0, window.scrollY);
}
window.addEventListener('scroll', () => {
  if (!appActive) return;
  if (nav.hidden || document.querySelector('#transaction-sheet[open]')) return;
  const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - innerHeight));
  if (y <= 12) showFloatingNav();
  else if (Math.abs(y - scrollAnchor) >= 12) {
    root.classList.toggle('nav-scroll-hidden', y > scrollAnchor);
    scrollAnchor = y;
    closeQuickActions();
  }
}, {passive:true});
document.addEventListener('focusin', event => {
  if (!appActive) return;
  if (event.target.closest('nav,.floating-actions')) showFloatingNav();
});
function render() {
  applyPendingSync();
  if (Date.now() >= allowanceNoticeUntil) dismissNotice();
  showFloatingNav();
  closeQuickActions();
  // Keep `state` on the money this phone should show: the shared working
  // copy when there is one, otherwise this phone's own saved money while
  // sharing is off. Never while an editor is open — the stale-editor
  // guard in save() compares against the editor's base.
  if (!familyView && !sheetPage && !document.querySelector('#transaction-sheet[open]')
    && !['Settings', 'Balance'].includes(tab)) {
    const copy = workingCopy();
    if (copy) state = copy;
    else if (sharingSetup() && !familyStatus().enabled && legacyBlob()) state = legacyBlob();
  }
  const copy = workingCopy();
  // No + button until there is a kid set up to add money to.
  quickActions.hidden = Boolean(familyView) || !state
    || (sharingSetup() && !copy && (familyStatus().enabled || !legacyBlob()))
    || !['Home', 'Activity', 'Goals', 'Insights'].includes(tab);
  if (familyView) { renderFamily(); return; }
  // A kid who is not set up yet is a normal Home state (gear, nav, and a
  // way forward), never a dead end. While sharing is off and this phone
  // has its own saved money, Home is that money, full stop.
  if (sharingSetup() && !copy && tab !== 'Settings'
    && (familyStatus().enabled || !legacyBlob())) { renderFamilyEmptyHome(); return; }
  if (!state) {
    const legacy = legacyBlob();
    if (legacy) state = legacy;
    else if (!(tab === 'Settings' && sharingSetup() && !copy
      && (familyStatus().enabled || !legacy))) { onboarding(); return; }
  }
  if (sheetPage) { renderSheetPage(); return; }
  root.dataset.screen = tab.toLowerCase();
  gear.hidden = !['Home', 'Settings'].includes(tab); nav.hidden = ['Afford', 'Settings'].includes(tab);
  gear.innerHTML = icon(tab === 'Settings' ? 'close' : 'settings');
  gear.setAttribute('aria-label', tab === 'Settings' ? 'Close Settings' : 'Settings');
  gear.setAttribute('aria-expanded', String(tab === 'Settings'));
  renderNav(tab);
  nav.hidden = ['Afford', 'Settings'].includes(tab);
  if (tab === 'Afford') { renderAffordability(); return; }
  if (tab === 'Activity') { renderActivity(); return; }
  if (tab === 'Insights') { renderInsights(); return; }
  if (tab === 'Goals') { renderGoals(); return; }
  if (tab === 'Balance') { editStartingBalance(); return; }
  if (tab === 'Settings') { settings(); return; }
  const payday = effectivePayday(state.payday, state.frequency), days = daysUntil(payday), available = availableBalance(state);
  const allowanceOn = allowanceIsOn(state);
  const paydayLabel = dateParts(payday) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${payday}T12:00:00`)) : '';
  content.innerHTML = `${familyHomeHeader()}<div class="greeting"><h1>Hey, ${escape(state.firstName)}!</h1><p>Your money. Your goals.</p></div>${familyHomeBanners()}<section class="money-story" aria-label="Available to spend"><div class="story"><p>You have</p><p class="balance">${money(available)}</p><p>available to spend right now.</p>${reservedBalance(state) > 0n ? `<p>Plus <span class="numeric">${money(Number(reservedBalance(state)))}</span> saved for your goals.</p>` : ''}</div>${days > 0 ? `<div class="payday-grid"><div class="payday-card"><span class="calendar-icon">${icon('calendar')}</span><div>${allowanceOn ? `<p>Next allowance</p><strong>${money(state.allowanceAmountCents)}</strong><p>${escape(formatPaydayLong(payday))}</p>` : `<p>Next paycheck in</p><strong><span class="numeric">${days}</span> ${days === 1 ? 'day' : 'days'}</strong><p class="numeric">${paydayLabel}</p>`}</div></div><div class="daily-card"><p>Aim for about</p><p class="guide"><span class="numeric">${money(dailyGuide(available, days))}</span> a day</p><p>to make your money last.</p></div></div>` : `<div class="payday-prompt ${days !== null ? 'expired' : ''}"><div><span class="calendar-icon">${icon('calendar')}</span><p>${days === null ? 'Set your next payday<br>to see your daily guide.' : days === 0 ? 'Your payday is today.<br>Update your payday to see your daily guide.' : 'Your payday has passed.<br>Update your payday to see your daily guide.'}</p></div><button class="primary" id="set-payday">${days === null ? 'Set Payday' : 'Update Payday'}</button></div>`}</section>${featuredGoal()}${moneyProgressSection()}`;
  content.querySelector('#featured-goal')?.addEventListener('click', () => { const goal = (state.goals || []).find(g => !g.archived); if (goal) showGoal(goal.id); else { tab = 'Goals'; render(); focusPageStart(); } });
  content.querySelector('#set-payday')?.addEventListener('click', openSettings);
  bindFamilyHome();
}
function renderAffordability() {
  affordabilityRaw = lastRaw;
  openSheet(`<div class="sheet-heading"><h2 id="afford-title" tabindex="-1">Can I Afford This?</h2><button type="button" id="afford-back" aria-label="Back to Home">${icon('close')}</button></div><form id="affordability-form" novalidate><div class="sheet-body sheet-fields"><label for="afford-price">How much does it cost?</label><div class="currency-input"><span aria-hidden="true">$</span><input id="afford-price" autofocus name="price" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${escape(affordabilityInput)}" aria-describedby="afford-hint"></div><p class="hint" id="afford-hint">Enter a price like 25 or 25.50, without commas or a $ sign.</p><div class="story"><p>Available to spend</p><p class="afford-available numeric">${money(availableBalance(state))}</p><p>Money saved for your goals stays set aside.</p></div><div id="afford-result" class="afford-result" role="status" aria-live="polite" aria-atomic="true"></div><button type="submit" class="primary" id="afford-buy" disabled>Buy It</button><p class="hint">Just a preview. Buy It opens Add Expense; only Save Expense records a purchase.</p></div></form>`, '#afford-title', 'form');
  if (sheetPage) sheetPage.afford = true;
  const input = content.querySelector('#afford-price'), result = content.querySelector('#afford-result'), buy = content.querySelector('#afford-buy');
  if (!input || !result || !buy) return;
  const update = () => {
    affordabilityInput = input.value;
    const check = affordability(state, input.value);
    buy.disabled = !check.affordable;
    result.dataset.kind = check.status;
    input.setAttribute('aria-invalid', String(check.status === 'invalid'));
    result.innerHTML = check.status === 'blank' ? '<h2>Something caught your eye?</h2><p>Enter its price to see how it fits.</p>' : check.status === 'invalid' ? '<h2>Let’s check that price.</h2><p>Use an amount greater than zero with up to two decimal places.</p>' : check.affordable ? `<h2>Yes, it fits!</h2><p>You’d have <span class="numeric">${money(check.remainingCents)}</span> left to spend.${check.remainingCents === 0 ? ' That uses all your available spending money.' : ''}</p>` : `<h2>Not quite yet.</h2><p>You’d need <span class="numeric">${money(check.shortageCents)}</span> more, keeping your goal savings safe.</p>`;
  };
  input.oninput = update; update();
  content.querySelector('#afford-back').onclick = closeAffordability;
  content.querySelector('#affordability-form').onsubmit = event => {
    event.preventDefault();
    if (transactionSheet.open) return;
    if (!affordabilityIsCurrent(affordabilityRaw)) return;
    const check = affordability(state, input.value); update();
    if (check.affordable) { sheetReturnFocus = '#afford-buy'; pageOpener = buy; openTransactionForm('expense', null, check.priceCents); }
  };
}
function affordabilityIsCurrent(expectedRaw) {
  if (usingFamily()) return true;
  try { if (localStorage.getItem(STORAGE_KEY) === expectedRaw) return true; } catch { /* Keep the preview read-only if storage is unavailable. */ }
  showSaveError('Your money information changed or is unavailable. Reload to check the current available funds.');
  return false;
}
function goalProgress(goal) {
  return `<p><span class="numeric">${money(goal.reservedCents)}</span> of <span class="numeric">${money(goal.targetCents)}</span> reserved${goal.reservedCents === goal.targetCents ? ' · Fully Funded' : ''}</p><progress class="goal-progress" max="${goal.targetCents}" value="${goal.reservedCents}" aria-label="${escape(goal.name)} funding progress"></progress>`;
}
function featuredGoal() {
  const goal = (state.goals || []).find(g => !g.archived);
  return `<section class="goal featured"><span class="goal-star" aria-hidden="true">${icon('goals')}</span><div><h2>Featured Goal</h2>${goal ? `<h3>${escape(goal.emoji)} ${escape(goal.name)}</h3>${goalProgress(goal)}` : '<p>Start saving for something awesome.</p>'}</div><button type="button" id="featured-goal" aria-label="${goal ? `View Goal: ${escape(goal.name)}` : 'Create a Goal'}"><span class="navigation-chevron" aria-hidden="true">${icon('chevron')}</span></button></section>`;
}
function renderGoals() {
  const goals = state.goals || [];
  content.innerHTML = `${launcherBack}<section class="goals"><h1>Goals</h1><p><span class="numeric">${money(availableBalance(state))}</span> available to reserve</p><p>Reserved money stays in your total balance. Your Daily Guide uses what’s available to spend.</p><button class="primary" id="create-goal">Create Goal</button><div class="goal-list">${goals.length ? goals.map(g => `<article class="card goal-card"><h2>${escape(g.emoji)} ${escape(g.name)}</h2>${g.archived ? '<p>Archived</p>' : goalProgress(g)}<button type="button" data-goal="${escape(g.id)}" aria-label="${g.archived ? 'Manage Archived Goal' : 'Manage Goal'}: ${escape(g.name)}">${g.archived ? 'Manage Archived Goal' : 'Manage Goal'}</button></article>`).join('') : `<div class="empty-icon">${icon('goals')}</div><p>No goals yet. Create your first goal to start setting money aside.</p>`}</div></section>`;
  content.querySelector('#create-goal').onclick = () => openGoalForm();
  content.querySelectorAll('[data-goal]').forEach(b => b.onclick = () => showGoal(b.dataset.goal));
}
function newId() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); }
function goalNext(goal) {
  if (!usingFamily()) return updateGoal(state, goal);
  const goals = state.goals || [];
  const next = { ...state, goals: goals.some(g => g.id === goal.id) ? goals.map(g => g.id === goal.id ? goal : g) : [...goals, goal] };
  if (!validGoals(next.goals)) throw Error('Keep reservations within the goal target. Release funds before lowering a target.');
  return next;
}
function purchaseNext(id, transaction) {
  if (!usingFamily()) return purchaseGoal(state, id, transaction);
  const goal = (state.goals || []).find(g => g.id === id && !g.archived);
  if (!goal || transaction.type !== 'expense' || !validTransactions([transaction]) ||
    (state.transactions || []).some(t => t.id === transaction.id) || transaction.amountCents > availableBalance(state) + goal.reservedCents) {
    throw Error('The purchase must fit this goal’s reserved funds plus your available balance.');
  }
  return { ...state, goals: state.goals.map(g => g.id === id ? { ...g, archived: true, reservedCents: 0 } : g), transactions: [...(state.transactions || []), transaction] };
}
function commitGoal(next, message) {
  if (!save(next)) return false;
  render(); closeSheet(); announce(message); return true;
}
function goalForm(title, fields, button, submit) {
  openSheet(`${sheetHeading(title)}<form id="transaction-form" class="goal-form" novalidate><div class="sheet-body sheet-fields">${fields}<p class="error" role="alert"></p></div><div class="sheet-actions sheet-actions--stacked"><button class="primary">${button}</button><button type="button" data-cancel>Cancel</button></div></form>`, '#sheet-title', 'form', 'goal');
  bindSheetClose(); sheetRoot().querySelector('[data-cancel]').onclick = closeSheet;
  let submitted = false;
  sheetRoot().querySelector('form').onsubmit = event => {
    event.preventDefault(); if (submitted) return;
    try { submitted = true; if (!submit(new FormData(event.target))) submitted = false; }
    catch (error) { submitted = false; sheetRoot().querySelector('.error').textContent = error.message; }
  };
}
function openGoalForm(goal = null) {
  goalForm(goal ? 'Edit Goal' : 'Create Goal', `<label for="goal-name">Goal name</label><input id="goal-name" name="name" maxlength="80" value="${escape(goal?.name || '')}"><label for="goal-emoji">Emoji (optional)</label><input id="goal-emoji" name="emoji" value="${escape(goal?.emoji || '')}"><label for="goal-target">Target amount ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="goal-target" name="target" inputmode="decimal" placeholder="1500.00" aria-describedby="goal-target-hint" value="${goal ? (goal.targetCents / 100).toFixed(2) : ''}"></div><p id="goal-target-hint" class="hint">Enter 1500 or 1500.50, without commas or a $ sign. Use a period for cents.</p>`, 'Save Goal', data => {
    const name = data.get('name').trim(), emoji = data.get('emoji').trim(), targetCents = parseMoney(data.get('target'));
    if (!name || name.length > 80) throw Error('Enter a goal name of 80 characters or fewer.');
    if ([...emoji].length > 16) throw Error('Use a short emoji, up to 16 characters.');
    const target = sheetRoot().querySelector('#goal-target');
    target.removeAttribute('aria-invalid');
    if (!targetCents) {
      target.setAttribute('aria-invalid', 'true'); target.focus();
      throw Error('Enter a positive amount like 1500 or 1500.50. Do not include commas or a $ sign; use a period and up to two digits for cents.');
    }
    return commitGoal(goalNext({ ...(goal || {id: newId(), reservedCents: 0, archived: false}), name, emoji, targetCents }), 'Goal saved.');
  });
}
function showGoal(id) {
  const goal = (state.goals || []).find(g => g.id === id); if (!goal) return;
  openSheet(`${sheetHeading('Goal Details')}<div class="sheet-body goal-details-body"><h3>${escape(goal.emoji)} ${escape(goal.name)}</h3>${goalProgress(goal)}${goal.archived ? '<p>Archived. No funds are reserved.</p>' : '<p>Reservations are not expenses. Complete a purchase to record one expense and archive this goal, releasing any unused funds.</p>'}<div class="goal-actions"><button id="goal-edit">Edit Goal</button>${goal.archived ? '' : '<button id="goal-reserve">Reserve Funds</button><button id="goal-release">Release Funds</button><button id="goal-buy">Record Goal Purchase</button><button id="goal-archive">Archive Goal</button>'}<button id="goal-delete">Delete Goal</button></div></div>`, '#sheet-title', 'details', 'goal');
  bindSheetClose(); sheetRoot().querySelector('#goal-edit').onclick = () => openGoalForm(goal);
  for (const action of ['reserve','release']) {
    sheetRoot().querySelector(`#goal-${action}`)?.addEventListener('click', () => {
      goalForm(action === 'reserve' ? 'Reserve Funds' : 'Release Funds', `<p>${action === 'reserve' ? `${money(availableBalance(state))} available; ${money(goal.targetCents - goal.reservedCents)} left to fund.` : `${money(goal.reservedCents)} reserved.`}</p><label for="goal-amount">Amount ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="goal-amount" name="amount" inputmode="decimal"></div>`, action === 'reserve' ? 'Reserve' : 'Release', data => {
        const amount = parseMoney(data.get('amount'));
        if (!amount) throw Error('Enter an amount greater than zero with up to two decimal places.');
        return commitGoal(goalNext({...goal, reservedCents: goal.reservedCents + (action === 'reserve' ? amount : -amount)}), action === 'reserve' ? 'Funds reserved.' : 'Funds released.');
      });
    });
  }
  sheetRoot().querySelector('#goal-buy')?.addEventListener('click', () => {
    goalForm('Record Goal Purchase', `<p>Record one expense, archive this goal, and release any unused reservation. You can use up to ${money(availableBalance(state) + goal.reservedCents)} without using other goals’ funds.</p><label for="goal-amount">Purchase amount ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="goal-amount" name="amount" inputmode="decimal" value="${(goal.targetCents / 100).toFixed(2)}"></div><label for="goal-category">Category</label><select id="goal-category" name="label">${TRANSACTION_LABELS.expense.map(label => `<option ${label === 'Shopping' ? 'selected' : ''}>${label}</option>`).join('')}</select>`, 'Save Purchase', data => {
      const amountCents = parseMoney(data.get('amount'));
      if (!amountCents) throw Error('Enter a purchase amount greater than zero with up to two decimal places.');
      return commitGoal(purchaseNext(id, {id: newId(), type:'expense', amountCents, label:data.get('label'), description:goal.name, createdAt:new Date().toISOString()}), 'Purchase saved. Goal archived and unused funds released.');
    });
  });
  for (const action of ['archive','delete']) sheetRoot().querySelector(`#goal-${action}`)?.addEventListener('click', () => {
    openSheet(`${sheetHeading(action === 'archive' ? 'Archive Goal?' : 'Delete Goal?')}<div class="sheet-body"><p>${action === 'archive' ? 'Archive' : 'Permanently delete'} ${escape(goal.name)} and release ${money(goal.reservedCents)}? Your total balance and existing expenses stay the same.</p></div><div class="sheet-actions"><button id="cancel-goal">Cancel</button><button class="primary danger" id="confirm-goal">${action === 'archive' ? 'Archive' : 'Delete'}</button></div>`, '#sheet-title', 'confirm', 'goal');
    bindSheetClose(); sheetRoot().querySelector('#cancel-goal').onclick = () => showGoal(id);
    let submitted = false;
    sheetRoot().querySelector('#confirm-goal').onclick = () => {
      if (submitted) return; submitted = true;
      const next = action === 'delete' ? {...state, goals:state.goals.filter(g => g.id !== id)} : goalNext({...goal, archived:true, reservedCents:0});
      if (!commitGoal(next, action === 'delete' ? 'Goal deleted. Funds released.' : 'Goal archived. Funds released.')) submitted = false;
    };
  });
}

function renderActivity() {
  content.innerHTML = `${launcherBack}<section class="activity"><h1>Activity</h1><label for="activity-search">Search activity</label><div class="activity-search">${icon('search')}<input id="activity-search" type="search" placeholder="Search descriptions or categories" value="${escape(activitySearch)}"></div><div class="activity-filters" role="group" aria-label="Activity filters">${[['all', 'All'], ['income', 'Money In'], ['expense', 'Expenses']].map(([value, label]) => `<button type="button" data-filter="${value}" aria-pressed="${activityFilter === value}">${label}</button>`).join('')}</div><div id="activity-list"></div></section>`;
  content.querySelector('#activity-search').oninput = event => { activitySearch = event.target.value; renderActivityRows(); };
  content.querySelectorAll('[data-filter]').forEach(button => button.onclick = () => {
    activityFilter = button.dataset.filter;
    content.querySelectorAll('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    renderActivityRows();
  });
  renderActivityRows();
}
function renderActivityRows() {
  const transactions = state.transactions || [];
  const groups = activityGroups(transactions, { search: activitySearch, filter: activityFilter });
  const list = content.querySelector('#activity-list');
  if (!groups.length) {
    list.innerHTML = `<div class="activity-empty"><div class="empty-icon">${icon('activity')}</div><h2>${transactions.length ? 'No matching activity yet.' : 'Your money activity starts here.'}</h2><p>${transactions.length ? 'Try another search or filter.' : 'Money you add and expenses you record will appear here.'}</p></div>`; return;
  }
  list.innerHTML = groups.map(group => `<section class="activity-group"><h2>${escape(group.label)}</h2><ul>${group.transactions.map(t => `<li><button class="transaction-row" type="button" data-transaction-id="${escape(t.id)}" aria-label="${escape(`View transaction details: ${t.description || t.label}, ${t.type === 'income' ? 'Money In +' : 'Expense −'}${money(t.amountCents)}, ${t.label}${isAutomaticAllowance(t) ? ', Automatic' : ''}`)}"><span class="transaction-icon ${t.type}">${icon(t.type === 'income' ? 'plus' : 'expense')}</span><span class="transaction-text"><strong>${escape(t.description || t.label)}</strong><small>${t.type === 'income' ? 'Money In' : 'Expense'} · ${escape(t.label)}${isAutomaticAllowance(t) ? ' · Automatic' : ''}</small></span><strong class="transaction-amount ${t.type}">${t.type === 'income' ? '+' : '−'}${money(t.amountCents)}</strong><span class="transaction-chevron navigation-chevron" aria-hidden="true">${icon('chevron')}</span></button></li>`).join('')}</ul></section>`).join('');
  list.querySelectorAll('[data-transaction-id]').forEach(button => button.onclick = () => { button.focus({preventScroll:true}); showTransaction(button.dataset.transactionId); });
}
function closeAffordability() {
  affordabilityInput = ''; tab = 'Home';
  if (sheetPage?.afford) sheetPage = null;
  render();
  window.scrollTo({left:0, top:0, behavior:'instant'});
  quickToggle.focus({preventScroll:true});
}
function renderSheetPage() {
  root.dataset.screen = 'sheet';
  gear.hidden = true; nav.hidden = true; quickActions.hidden = true;
  // A mounted page whose stamp matches the active sheet is already the
  // live page: re-rendering would replace its DOM with the pristine
  // sheetPage.html, erasing typed draft values and the form handlers
  // wired against the live nodes. That is exactly what a back/forward
  // cache restore must survive — the browser restores the DOM intact,
  // and this render (via pageshow) used to destroy it. A missing or
  // mismatched stamp means the page genuinely needs reconstruction.
  const mounted = content.querySelector('.sheet-page-frame');
  if (mounted && mounted.dataset.sheetMount === String(sheetPage.mountId)) return;
  content.innerHTML = `<div class="transaction-frame sheet-page-frame" data-sheet-mount="${sheetPage.mountId}"><section class="transaction-panel">${sheetPage.html}</section></div>`;
  window.scrollTo({left:0, top:0, behavior:'instant'});
  if (!focusFirstField(content)) content.querySelector(sheetPage.focusSelector)?.focus({preventScroll:true});
}
function openSheet(html, focusSelector = '#sheet-title', view = 'form', presentation = 'screen') {
  dismissNotice();
  if (view !== 'confirm') {
    // Long forms and details are pages: they replace the tab content
    // instead of opening the sheet dialog. Only the small confirmations
    // below still use the dialog.
    if (transactionSheet.open) transactionSheet.close();
    if (!sheetPage) {
      pageOpener = document.activeElement;
      pageScroll = { overflow: document.body.style.overflow, x: window.scrollX, y: window.scrollY };
    }
    sheetPage = { html, focusSelector, view, mountId: ++sheetMountId };
    render();
    return;
  }
  const dialog = document.querySelector('#transaction-sheet');
  if (!dialog.open) {
    sheetExitDismissal = false;
    sheetOpener = document.activeElement;
    sheetScroll = { overflow: document.body.style.overflow, x: window.scrollX, y: window.scrollY };
    document.body.style.overflow = 'hidden';
  }
  // Long views use document flow, like LLT's standalone Carb Calc.
  const compact = view === 'confirm';
  if (dialog.open && (dialog.dataset.view === 'confirm') !== compact) dialog.close();
  document.body.style.overflow = compact ? 'hidden' : sheetScroll.overflow;
  root.inert = true;
  dialog.setAttribute('aria-modal', 'true');
  dialog.dataset.view = view;
  dialog.dataset.presentation = presentation;
  dialog.innerHTML = `<div class="transaction-frame"><section class="transaction-panel">${html}</section></div>`;
  if (!dialog.open) dialog.showModal();
  fitSheetViewport();
  if (!focusFirstField(dialog)) dialog.querySelector(focusSelector).focus({preventScroll:true});
}
const sheetHeading = title => `<div class="sheet-heading"><h2 id="sheet-title" tabindex="-1">${title}</h2><button type="button" data-sheet-close aria-label="Close">${icon('close')}</button></div>`;
const sheetRoot = () => transactionSheet.open ? transactionSheet : (sheetPage ? content : transactionSheet);
function bindSheetClose() { sheetRoot().querySelector('[data-sheet-close]').onclick = closeSheet; }
function closeSheet() {
  dismissNotice();
  // A posting check deferred while this editor/sheet was open runs once
  // it has closed (requestAllowanceCheck re-defers if another is open).
  if (allowanceCheckPending) requestAllowanceCheck();
  if (sheetPage) {
    sheetPage = null;
    applyPendingSync();
    if (transactionSheet.open) { sheetScroll = null; sheetOpener = null; transactionSheet.close(); }
    root.inert = false;
    render();
    if (sheetPage) {
      const target = sheetReturnFocus ? content.querySelector(sheetReturnFocus) : null;
      sheetReturnFocus = null;
      (target || content.querySelector(sheetPage.focusSelector))?.focus({ preventScroll: true });
      pageOpener = null; pageScroll = null;
      return;
    }
    if (pageScroll) {
      document.body.style.overflow = pageScroll.overflow;
      window.scrollTo({left: pageScroll.x, top: pageScroll.y, behavior:'instant'});
      pageScroll = null;
    }
    const target = pageOpener?.isConnected ? pageOpener : content.querySelector('h1');
    if (target?.matches('h1')) target.tabIndex = -1;
    target?.focus({preventScroll:true});
    pageOpener = null;
    return;
  }
  document.querySelector('#transaction-sheet').close(); restoreSheet();
}
function moneyProgressSection() {
  const p = moneyProgress(state), level = progressLevel(p.xp);
  return `<section class="money-progress card" aria-label="Money Progress"><h2>Money Progress</h2><p><strong>Level ${level.level} · ${level.title}</strong></p><p>${p.xp} XP total · ${level.next - p.xp} XP to Level ${level.level + 1}</p><progress max="100" value="${level.earned}" aria-label="Progress toward next level"></progress><h3>This week’s challenge</h3><p>Record 3 expenses this week <strong>+25 XP</strong></p><p>${p.count} of 3 completed${p.rewarded ? ' · Complete! Reward earned.' : ''}</p><progress max="3" value="${p.count}" aria-label="Weekly expense challenge"></progress><p class="progress-help">Earn XP for tracking expenses and saving toward your goals. Small steps add up! ✨</p></section>`;
}
function commitTransactions(transactions, message, onSaved) {
  if (!save({ ...state, transactions })) return false;
  onSaved?.();
  render(); closeSheet(); announce(message); return true;
}
function openTransactionForm(type, id = null, affordabilityPrice = null) {
  const original = id ? (state.transactions || []).find(t => t.id === id) : null;
  if (id && !original) return;
  if (original) type = original.type;
  const previewRaw = lastRaw;
  const isIncome = type === 'income', title = original ? `Edit ${isIncome ? 'Money In' : 'Expense'}` : isIncome ? 'Add Money' : 'Add Expense';
  openSheet(`${sheetHeading(title)}<form id="transaction-form" novalidate><div class="sheet-body sheet-fields"><label for="transaction-amount">How much?</label><div class="currency-input"><span aria-hidden="true">$</span><input id="transaction-amount" autofocus name="amount" inputmode="decimal" autocomplete="off" required value="${original ? (original.amountCents / 100).toFixed(2) : affordabilityPrice !== null ? String(Math.floor(affordabilityPrice / 100)) + '.' + String(affordabilityPrice % 100).padStart(2, '0') : ''}" placeholder="0.00" aria-describedby="transaction-error"></div><label for="transaction-label">${isIncome ? 'Where did it come from?' : 'Category'}</label><select id="transaction-label" name="label" required><option value="">Choose ${isIncome ? 'a source' : 'a category'}</option>${TRANSACTION_LABELS[type].map(label => `<option ${original?.label === label ? 'selected' : ''}>${label}</option>`).join('')}</select><label for="transaction-description">${isIncome ? 'Description' : 'What was it?'} (optional)</label><input id="transaction-description" name="description" maxlength="120" value="${escape(original?.description || '')}"><p class="error" id="transaction-error" role="alert"></p></div><div class="sheet-actions sheet-actions--stacked"><button class="primary" type="submit">${original ? 'Save Changes' : isIncome ? 'Add Money' : 'Save Expense'}</button><button type="button" id="transaction-cancel">Cancel</button></div></form>`, '#transaction-amount');
  bindSheetClose(); document.querySelector('#transaction-cancel').onclick = closeSheet;
  let submitted = false;
  document.querySelector('#transaction-form').onsubmit = event => {
    event.preventDefault(); if (submitted) return;
    const data = new FormData(event.target), amount = parseMoney(data.get('amount')), label = data.get('label'), description = data.get('description').trim();
    const error = document.querySelector('#transaction-error');
    if (amount === null || amount <= 0) { error.textContent = 'Enter an amount greater than zero with up to two decimal places.'; document.querySelector('#transaction-amount').focus(); return; }
    if (affordabilityPrice !== null && !affordabilityIsCurrent(previewRaw)) return;
    if (affordabilityPrice !== null && !affordability(state, data.get('amount')).affordable) { error.textContent = 'This price must fit your current available spending money. Check the amount or cancel to try again.'; return; }
    if (!TRANSACTION_LABELS[type].includes(label)) { error.textContent = `Choose ${isIncome ? 'where the money came from' : 'a category'}.`; document.querySelector('#transaction-label').focus(); return; }
    if (description.length > 120) { error.textContent = 'Keep the description to 120 characters or fewer.'; return; }
    const transaction = original ? { ...original, amountCents: amount, label, description } : {
      id: Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''),
      type, amountCents: amount, label, description, createdAt: new Date().toISOString(),
    };
    if (original && transaction.amountCents === original.amountCents && transaction.label === original.label && transaction.description === original.description) { closeSheet(); return; }
    const transactions = original ? state.transactions.map(t => t.id === id ? transaction : t) : [...(state.transactions || []), transaction];
    submitted = true;
    if (!commitTransactions(transactions, original ? 'Changes saved.' : isIncome ? 'Money added.' : 'Expense saved.', () => {
      if (affordabilityPrice !== null) {
        affordabilityInput = '';
        tab = 'Home';
        if (sheetScroll) sheetScroll = { ...sheetScroll, x: 0, y: 0 };
      }
    })) submitted = false;
  };
}
function showTransaction(id) {
  const transaction = (state.transactions || []).find(t => t.id === id); if (!transaction) return;
  const isIncome = transaction.type === 'income';
  const automatic = isAutomaticAllowance(transaction);
  // A kid phone cannot edit or delete an automatic allowance; a parent
  // phone keeps Edit/Delete (delete = skip that period for good, the
  // tombstone blocks re-posting). Local-only keeps Edit/Delete too.
  const kidLocked = automatic && isKidPhone();
  const payday = automaticAllowancePayday(transaction);
  openSheet(`${sheetHeading(isIncome ? 'Money In' : 'Expense')}<div class="sheet-body details-body"><div class="details-centered"><p class="detail-amount ${transaction.type}">${isIncome ? '+' : '−'}${money(transaction.amountCents)}</p><dl class="transaction-details"><dt>Type</dt><dd>${isIncome ? 'Money In' : 'Expense'}</dd><dt>${isIncome ? 'Source' : 'Category'}</dt><dd>${escape(transaction.label)}</dd>${transaction.description ? `<dt>Description</dt><dd>${escape(transaction.description)}</dd>` : ''}${automatic ? `<dt>Payday</dt><dd>${escape(formatPaydayFull(payday))}</dd>` : `<dt>Date</dt><dd class="numeric">${escape(new Intl.DateTimeFormat('en-US', {dateStyle:'medium', timeStyle:'short'}).format(new Date(transaction.createdAt)))}</dd>`}</dl>${automatic ? `<p class="hint automatic-note">Added automatically for payday ${escape(formatPaydayLong(payday))}.</p>` : ''}${kidLocked ? '<p class="hint automatic-note">Mom and Dad set your allowance.</p>' : `<div class="sheet-actions"><button type="button" class="danger" id="transaction-delete">Delete</button><button type="button" class="primary" id="transaction-edit">Edit</button></div>`}</div></div>`, '#sheet-title', 'details');
  bindSheetClose();
  if (kidLocked) return;
  document.querySelector('#transaction-edit').onclick = () => openTransactionForm(transaction.type, id);
  document.querySelector('#transaction-delete').onclick = () => {
    const warning = automatic && !usingFamily() && state.allowanceEnabled
      ? '<p>This allowance will be added again next time you open Violet Dineros, because automatic allowance is on.</p>'
      : automatic && usingFamily()
        ? '<p>This allowance will be skipped and will not be added again.</p>'
        : '';
    openSheet(`${sheetHeading('Delete activity?')}<div class="sheet-body"><p>Delete this ${isIncome ? 'money entry' : 'expense'}? Your balance will be updated.</p>${warning}</div><div class="sheet-actions"><button type="button" id="cancel-delete">Cancel</button><button class="primary danger" type="button" id="confirm-delete">Delete</button></div>`, '#sheet-title', 'confirm', 'goal');
    bindSheetClose(); document.querySelector('#cancel-delete').onclick = () => showTransaction(id);
    let deleted = false;
    document.querySelector('#confirm-delete').onclick = () => {
      if (deleted) return; deleted = true;
      if (!commitTransactions(state.transactions.filter(t => t.id !== id), 'Transaction deleted.')) deleted = false;
    };
  };
}
// Preserve the accepted short confirmation viewport treatment only.
function fitSheetViewport() {
  if (!appActive) return;
  const dialog = document.querySelector('#transaction-sheet'); if (!dialog.open) return;
  if (dialog.dataset.view !== 'confirm') return;
  const viewport = window.visualViewport;
  dialog.style.setProperty('--sheet-top', `${viewport?.offsetTop || 0}px`);
  dialog.style.setProperty('--sheet-left', `${viewport?.offsetLeft || 0}px`);
  dialog.style.setProperty('--sheet-width', `${viewport?.width || window.innerWidth}px`);
  dialog.style.setProperty('--sheet-height', `${viewport?.height || window.innerHeight}px`);
  dialog.querySelector('input:focus')?.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
}
window.visualViewport?.addEventListener('resize', fitSheetViewport);
window.visualViewport?.addEventListener('scroll', fitSheetViewport);
window.addEventListener('resize', fitSheetViewport);
document.documentElement.dataset.focusMode = 'pointer';
document.addEventListener('keydown', event => {
  if (!appActive) return;
  if (event.key === 'Tab' || event.key === 'Escape' || (['Enter', ' '].includes(event.key) && event.target.matches('button, a'))) document.documentElement.dataset.focusMode = 'keyboard';
}, true);
document.addEventListener('pointerdown', () => { if (!appActive) return; document.documentElement.dataset.focusMode = 'pointer'; }, true);
const transactionSheet = document.querySelector('#transaction-sheet');
transactionSheet.addEventListener('focusin', event => {
  if (transactionSheet.dataset.view === 'confirm' && event.target.matches('input')) event.target.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
});
function handleEntryKeys(event) {
  const dialog = event.currentTarget;
  if (dialog.dataset.view === 'confirm') return;
  if (event.key === 'Escape') { event.preventDefault(); closeSheet(); }
  if (event.key !== 'Tab') return;
  const controls = [...dialog.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(el => !el.disabled && el.tabIndex >= 0);
  const first = controls[0], last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
}
transactionSheet.addEventListener('keydown', handleEntryKeys);
transactionSheet.addEventListener('cancel', event => { event.preventDefault(); closeSheet(); });
document.addEventListener('keydown', event => {
  if (!appActive) return;
  if (event.key === 'Escape' && sheetPage && !transactionSheet.open) { event.preventDefault(); if (sheetPage.afford) closeAffordability(); else closeSheet(); }
});
transactionSheet.addEventListener('close', restoreSheet);
function restoreSheet() {
  // Consume the route-exit flag first: whichever close lands here, a
  // later normal close must restore scroll and focus as usual.
  const exitDismissal = sheetExitDismissal;
  sheetExitDismissal = false;
  // A queued close event can arrive after a rapid reopen or a second close.
  if (transactionSheet.open || !sheetScroll) return;
  applyPendingSync();
  root.inert = false;
  for (const property of ['--sheet-height', '--sheet-width', '--sheet-top', '--sheet-left']) transactionSheet.style.removeProperty(property);
  if (sheetScroll) {
    document.body.style.overflow = sheetScroll.overflow;
    if (!exitDismissal) window.scrollTo({left: sheetScroll.x, top: sheetScroll.y, behavior:'instant'});
    sheetScroll = null;
  }
  if (!exitDismissal) {
    const target = sheetOpener?.isConnected ? sheetOpener : content.querySelector('h1');
    if (target?.matches('h1')) target.tabIndex = -1;
    target?.focus({preventScroll:true});
  }
  sheetOpener = null;
}
// A cross-tab change that arrives while LWVD is inactive is deferred,
// not applied: advancing state/lastRaw would silently re-base any open
// draft, and its next save would pass the conflict guard in save() while
// overwriting the newer data with the draft's stale fields. Instead the
// validated raw value waits here; applyPendingSync applies it when LWVD
// is reactivated or when the open draft closes — never while a draft
// is open, so the draft's save keeps comparing storage against the
// revision the draft was opened from. Drafts are the sheet pages and
// transaction dialog, and also the Settings and Starting Balance tabs:
// those are regular forms holding unsaved input, and applying there (or
// rendering over them on reactivation) would silently discard typing.
function applyPendingSync() {
  if (sheetPage || transactionSheet.open || familyView
    || tab === 'Settings' || tab === 'Balance') return false;
  if (applyFamilyRefresh()) {
    if (pendingRaw === null) return true;
  }
  if (pendingRaw === null) return false;
  try {
    const next = JSON.parse(pendingRaw);
    if (!validState(next)) throw Error();
    state = next; lastRaw = pendingRaw;
  } catch { /* Keep the current state; the next save's guard surfaces it. */ }
  pendingRaw = null;
  return true;
}
window.addEventListener('storage', event => {
  if (event.key === FAMILY_STORAGE_KEY) {
    if (!familyStatus().role) return;
    pendingFamilyRefresh = true;
    familyDocStale = true;
    if (appActive && applyPendingSync()) { render(); requestAllowanceCheck(); }
    return;
  }
  if (usingFamily()) return;
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY), next = JSON.parse(raw);
    if (!validState(next)) throw Error();
    if (!appActive) { pendingRaw = raw; return; }
    state = next; lastRaw = raw; pendingRaw = null;
    if (transactionSheet.open || sheetPage) closeSheet();
    render(); announce('Your money information was updated in another tab.');
    requestAllowanceCheck();
  } catch { if (appActive) showSaveError('Your saved information changed in another tab. Reload before making changes.'); }
});
function openSettings() { tab = 'Settings'; settingsTab = 'profile'; render(); focusPageStart(); }
gear.onclick = () => {
  if (familyView) {
    // The gear always reaches Settings, even mid-setup. Leaving before
    // setup commits restores the prior role/enabled state; after it
    // commits, sharing simply stays on and Home shows where things stand.
    exitFamilyView('Settings');
    return;
  }
  if (tab === 'Settings') { tab = 'Home'; render(); focusPageStart(); requestAllowanceCheck(); } else openSettings();
};
window.addEventListener('pageshow', event => {
  if (!appActive) return;
  if (event.persisted) window.LandosTheme?.init();
  render();
  if (!(familyStatus().role && familyStatus().enabled)) requestAllowanceCheck();
});
document.addEventListener('visibilitychange', () => {
  if (!appActive || document.hidden) return;
  if (familyStatus().role && familyStatus().enabled) runFamilySync().catch(() => {});
  else requestAllowanceCheck();
  if (state && !familyView && !['Settings', 'Balance'].includes(tab) && !document.querySelector('#transaction-sheet')?.open && !sheetPage) render();
});
window.addEventListener('online', () => { if (appActive && familyStatus().role) runFamilySync().catch(() => {}); });
setInterval(() => { if (appActive && !document.hidden && familyStatus().enabled) runFamilySync().catch(() => {}); }, 300000);
// Midnight rollover, on every tab: refresh calendar-day guidance where it
// is shown (Home/Insights) and run the allowance check, so leaving
// Activity or Goals open across payday still posts. The check's editor
// guard defers posting while a sheet/editor is open; it runs on close.
setInterval(() => {
  if (!appActive || !state || document.hidden || localToday() === renderedDay) return;
  renderedDay = localToday();
  if (['Home', 'Insights'].includes(tab) && !document.querySelector('#transaction-sheet')?.open && !sheetPage) render();
  requestAllowanceCheck();
}, 30000);
let renderedDay = localToday();
render();
// First entry: with sharing on, the sync pull above posts after it lands
// (refreshAfterSync); local-only and sharing-off post from cache now.
if (!(familyStatus().role && familyStatus().enabled)) requestAllowanceCheck();

function renderInsights() {
  content.innerHTML = `${launcherBack}<section class="insights"><h1>Insights</h1><div class="activity-filters insight-filters" role="group" aria-label="Spending period">${[['budget','Budget Period'],['month','This Month'],['all','All Time']].map(([value,label]) => `<button type="button" data-period="${value}" aria-pressed="${insightFilter === value}">${label}</button>`).join('')}</div><div id="spending-report" aria-live="polite"></div><section class="insight-card small-purchases"><h2>Small Purchases, Big Impact</h2><p>A little purchase can add up. Try a what-if.</p><form id="small-purchase-form"><label for="small-amount">Purchase amount ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="small-amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${escape(smallAmount)}" aria-describedby="small-result small-hint"></div><label for="small-frequency">How often?</label><select id="small-frequency">${[['daily','Every day'],['weekly','Every week'],['monthly','Every month']].map(([value,label]) => `<option value="${value}" ${smallFrequency === value ? 'selected' : ''}>${label}</option>`).join('')}</select><div id="small-result" aria-live="polite"></div><p id="small-hint" class="hint">Just exploring. Nothing here is saved or changes your money. Yearly estimates use 365 days, 52 weeks, or 12 months.</p></form></section></section>`;
  content.querySelectorAll('[data-period]').forEach(button => button.onclick = () => {
    insightFilter = button.dataset.period;
    content.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    renderSpendingReport();
  });
  content.querySelector('#small-purchase-form').onsubmit = event => event.preventDefault();
  content.querySelector('#small-amount').oninput = event => { smallAmount = event.target.value; renderSmallResult(); };
  content.querySelector('#small-frequency').onchange = event => { smallFrequency = event.target.value; renderSmallResult(); };
  renderSpendingReport(); renderSmallResult();
}
function renderSpendingReport() {
  const {period, categories, total, count} = spendingSummary(state, insightFilter);
  const colors = ['#8950df','#198879','#d24487','#b37118','#6776cf'];
  const dateLabel = day => new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',year:'numeric'}).format(new Date(`${day}T12:00:00`));
  const range = !period ? 'Set a payday and pay frequency in Settings to see your budget period.' : period.start ? `${dateLabel(period.start)} – ${dateLabel(period.end)}` : 'All recorded expenses';
  let offset = 0;
  const segments = categories.map(category => {
    const share = Number(category.cents * 1000000n / total) / 1000000;
    const segment = `<circle cx="100" cy="100" r="76" pathLength="100" fill="none" stroke="${colors[TRANSACTION_LABELS.expense.indexOf(category.label)]}" stroke-width="27" stroke-dasharray="${share * 100} ${100 - share * 100}" stroke-dashoffset="${-offset}"/>`;
    offset += share * 100; return segment;
  }).join('');
  const largest = categories.reduce((best, c) => !best || c.cents > best.cents ? c : best, null);
  const tied = largest && categories.filter(c => c.cents === largest.cents).length > 1;
  const observation = !period ? 'Choose This Month or All Time to explore your recorded spending.' : !count ? 'No expenses recorded for this period yet. Your spending story will grow as you record purchases.' : count < 2 ? 'One purchase is a start! Record a few more expenses to see which categories stand out.' : tied ? `Your biggest categories are tied at ${money(largest.cents)} each. Every recorded purchase helps you see where your money goes.` : `${largest.label} is your biggest spending category: ${money(largest.cents)}, about ${Number(largest.cents * 100n / total)}% of your recorded expenses this period. A useful place to look when deciding what matters to you.`;
  content.querySelector('#spending-report').innerHTML = `<section class="insight-card"><h2>Spending Breakdown</h2><p class="hint">${range}</p>${total ? `<div class="spending-chart"><svg viewBox="0 0 200 200" role="img" aria-label="Spending by category. Total ${money(total)}. Category amounts listed below."><g transform="rotate(-90 100 100)">${segments}</g></svg><div class="chart-total"><span class="numeric">${money(total)}</span><small>Total spent</small></div></div><ul class="spending-legend">${categories.map(c => `<li><span class="category-label"><i style="background:${colors[TRANSACTION_LABELS.expense.indexOf(c.label)]}" aria-hidden="true"></i>${c.label}</span><span class="numeric">${money(c.cents)}</span></li>`).join('')}</ul>` : `<div class="spending-empty">${icon('insights')}<p>${period ? 'No spending to show yet.' : 'Budget period unavailable.'}</p></div>`}</section><section class="insight-card your-insight"><h2>Your Insight</h2><p>${observation}</p></section>`;
}
function renderSmallResult() {
  const yearly = smallPurchaseCost(smallAmount, smallFrequency);
  const result = content.querySelector('#small-result');
  content.querySelector('#small-amount').setAttribute('aria-invalid', String(!!smallAmount.trim() && yearly === null));
  result.classList.toggle('small-result-empty', !smallAmount.trim());
  result.innerHTML = yearly === null ? `<p>${smallAmount.trim() ? 'Enter a positive amount with up to two decimal places.' : `${icon('info')}<span>Enter an amount to see how it adds up.</span>`}</p>` : `<p>That’s <strong class="numeric">${money(yearly)}</strong> in a year.</p>`;
}

// --- Family Sharing screens -------------------------------------------------
// The simple flow (Chief-approved mockup, 2026-12-15): whose phone is
// this -> sign in -> done. Parent-first and kid-first both land somewhere
// sensible, a kid who is not set up yet is a normal Home state, and the
// two-versions choice appears only when two versions really exist.
// Every screen keeps ← Home, the gear, and the bottom nav: nobody is
// ever trapped, and turning sharing off returns to this phone's own
// money. Plain words only — it is "Levi's money", never database words.

function openFamilyView(view) {
  const status = familyStatus();
  familyView = {
    snapshot: { role: status.role, enabled: status.enabled },
    wasSetup: Boolean(status.role),
    committed: false,
    resolutions: {},
    ...view,
  };
  render();
  focusPageStart();
}
function closeFamilyView(destination = 'Home') {
  familyView = null;
  tab = destination;
  render();
  focusPageStart();
}
// Leaving before setup commits (role + sharing on) restores exactly how
// this phone was; leaving after commits just goes Home/Settings with
// sharing on and nothing moved that was not confirmed.
function cancelSetup(destination = 'Home') {
  const snapshot = familyView?.snapshot || { role: null, enabled: false };
  family.setEnabled(snapshot.enabled);
  family.setRole(snapshot.role);
  makeFamily();
  if (!snapshot.enabled) family.unsubscribeRealtime();
  refreshStateFromFamily();
  closeFamilyView(destination);
}
function exitFamilyView(destination = 'Home') {
  if (familyView && !familyView.committed) cancelSetup(destination);
  else closeFamilyView(destination);
}
function finishSetup(message = 'Sharing is on.', view = null) {
  if (view && familyView !== view) return;
  refreshStateFromFamily();
  familyView = null;
  tab = 'Home';
  render();
  announce(message);
  focusPageStart();
  requestAllowanceCheck();
}
// The ← Home link on every sharing screen.
content.addEventListener('click', event => {
  if (familyView && event.target.closest('#fam-home')) exitFamilyView('Home');
});
// Bottom nav, shared by normal screens and sharing screens so it never
// disappears. Tapping a tab mid-setup exits setup the same safe way
// ← Home does, then lands on that tab.
function renderNav(current) {
  nav.hidden = false;
  nav.innerHTML = ['Home', 'Activity', 'Goals', 'Insights'].map((label, i) =>
    `<button ${current === label ? 'aria-current="page"' : ''} data-tab="${label}"><span aria-hidden="true">${icon(['home', 'activity', 'goals', 'insights'][i])}</span>${label}</button>`).join('');
  nav.querySelectorAll('button').forEach(button => button.onclick = () => {
    if (familyView) exitFamilyView(button.dataset.tab);
    else { tab = button.dataset.tab; render(); focusPageStart(); }
  });
}
const entryLabel = count => `${count} ${count === 1 ? 'entry' : 'entries'}`;
const freshBlob = profileKey => ({
  onboarded: true,
  firstName: profileLabel(profileKey),
  balanceCents: 0,
  payday: '',
  frequency: '',
  allowanceAmountCents: null,
  allowanceEnabled: false,
  allowanceStartsOn: '',
  transactions: [],
  goals: [],
});

function familyStatusHtml() {
  const status = familyStatus();
  const line = familyStatusLine({
    ...status,
    sessionState,
    online: navigator.onLine !== false,
    formatTime: value => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(value)),
  });
  return `<p class="family-status family-status--${line.kind}" role="status">${escape(line.text)}</p>`;
}
function profileSwitcherHtml() {
  if (familyStatus().role !== 'parent') return '';
  return `<div class="family-switcher" role="group" aria-label="Choose child">${['levi', 'violet'].map(key =>
    `<button type="button" data-profile="${key}" aria-pressed="${familyUi.activeProfile === key}">${profileLabel(key)}</button>`).join('')}</div>`;
}
function bindProfileSwitcher() {
  content.querySelectorAll('[data-profile]').forEach(button => button.onclick = () => {
    if (familyUi.activeProfile === button.dataset.profile) return;
    familyUi.activeProfile = button.dataset.profile;
    saveFamilyUi();
    refreshStateFromFamily();
    tab = 'Home';
    render();
    focusPageStart();
  });
}
function familyHomeHeader() {
  if (!sharingSetup()) return '';
  return (familyStatus().enabled || workingCopy()) ? profileSwitcherHtml() : '';
}
function familyHomeBanners() {
  if (!sharingSetup()) return '';
  const status = familyStatus();
  const shortfall = shortfallCents(state);
  return `${familyStatusHtml()}
    ${status.conflictCount ? `<button type="button" class="family-banner" id="family-conflicts-banner">${status.conflictCount === 1 ? '1 change needs' : `${status.conflictCount} changes need`} your review. Tap to compare.</button>` : ''}
    ${status.needsAttentionCount ? '<p class="family-banner family-banner--static">A change could not be shared. Open Settings → Family Sharing for details.</p>' : ''}
    ${shortfall > 0 ? `<p class="family-banner family-banner--static">${escape(shortfallBannerText(shortfall, money))}</p>` : ''}`;
}
function bindFamilyHome() {
  bindProfileSwitcher();
  content.querySelector('#family-conflicts-banner')?.addEventListener('click', () =>
    openFamilyView({ step: 'conflicts', returnTo: 'home', committed: true }));
}

function familySettingsSection() {
  const status = familyStatus();
  if (!status.role) {
    return `<h2>Family Sharing</h2>
      <div class="family-card">
        <p>Share Levi’s and Violet’s money with family phones, so a parent can add allowance and it shows up here. Off unless you turn it on.</p>
        ${familyStatusHtml()}
        <button type="button" class="primary family-wide" id="fam-setup">Set Up Family Sharing</button>
      </div>`;
  }
  const phoneLabel = status.role === 'parent'
    ? `A parent’s phone · viewing ${profileLabel(familyUi.activeProfile)}`
    : `${profileLabel(status.role)}’s phone`;
  const savedHere = status.role === 'parent' ? unhandledLegacy(null) : unhandledLegacy(status.role);
  return `<h2>Family Sharing</h2>
    <div class="family-card">
      <p>This phone: <strong>${escape(phoneLabel)}</strong></p>
      ${familyStatusHtml()}
      ${status.conflictCount ? `<button type="button" class="family-wide" id="fam-conflicts">Review ${status.conflictCount === 1 ? '1 Change' : `${status.conflictCount} Changes`}</button>` : ''}
      ${sessionState === 'signed-out' ? '<button type="button" class="primary family-wide" id="fam-signin">Sign In to Sync</button>' : ''}
      <div class="family-actions">
        <button type="button" id="fam-sync" ${status.enabled ? '' : 'disabled'}>Sync Now</button>
        <button type="button" id="fam-export">Export Backup</button>
        <button type="button" id="fam-toggle">${status.enabled ? 'Turn Off Sharing' : 'Turn On Sharing'}</button>
        <button type="button" id="fam-role">Whose Phone Is This?</button>
        ${savedHere ? '<button type="button" id="fam-saved">Use Money Saved on This Phone</button>' : ''}
        ${family.getReplacementBackup() ? '<button type="button" id="fam-replaced-export">Export Backup of What Was Replaced</button>' : ''}
        ${sessionState === 'signed-in' ? '<button type="button" id="fam-signout">Sign Out</button>' : ''}
      </div>
      <p class="hint">Signing out here also signs out Lee Lee’s Tracker — both use the same family account. Turning sharing off keeps this phone’s money, including changes that have not synced yet.</p>
    </div>`;
}
function bindFamilySettings() {
  const on = (selector, handler) => content.querySelector(selector)?.addEventListener('click', handler);
  on('#fam-setup', () => openFamilyView({ step: 'role', returnTo: 'settings' }));
  on('#fam-conflicts', () => openFamilyView({ step: 'conflicts', returnTo: 'settings', committed: true }));
  on('#fam-signin', () => openFamilyView({ step: 'signin', after: 'settings', returnTo: 'settings', committed: true }));
  on('#fam-role', () => openFamilyView({ step: 'role', returnTo: 'settings' }));
  on('#fam-saved', () => {
    const role = familyStatus().role;
    if (role === 'parent') {
      openFamilyView({ step: 'target', role: 'parent', returnTo: 'settings', committed: true });
    } else {
      openFamilyView({ step: 'checking', role, target: role, returnTo: 'settings' });
      beginSetupCheck();
    }
  });
  on('#fam-signout', () => openFamilyView({ step: 'signout', returnTo: 'settings', committed: true }));
  on('#fam-export', () => exportBackup(workingCopy() || legacyBlob(), activeProfile() || 'violet'));
  on('#fam-replaced-export', () => {
    const replaced = family.getReplacementBackup();
    if (replaced) exportBackup(replaced.blob, replaced.profileKey);
  });
  on('#fam-sync', async event => {
    event.target.disabled = true;
    const result = await runFamilySync().catch(() => null);
    render();
    if (result?.status === 'ok') announce('Synced.');
    else if (result?.status === 'signed-out') showSaveError('Sign in again to sync.');
    else showSaveError('Sync did not finish. Changes stay safely on this phone and will retry.');
  });
  on('#fam-toggle', async () => {
    const status = familyStatus();
    if (status.enabled) {
      family.setEnabled(false);
      family.unsubscribeRealtime();
      render();
      announce('Sharing is off. This phone keeps its money.');
      return;
    }
    // Turning sharing back on reconciles before anything uploads. A kid
    // phone with no shared money yet goes through the same check as
    // setup, so money saved only here is offered, never silently moved.
    if (status.role !== 'parent' && !family.getWorkingCopy(status.role)) {
      openFamilyView({ step: 'checking', role: status.role, target: status.role, returnTo: 'settings' });
      beginSetupCheck();
      return;
    }
    family.setEnabled(true);
    render();
    const result = await runFamilySync().catch(() => null);
    if (status.role === 'parent' && !family.getWorkingCopy('levi') && !family.getWorkingCopy('violet')) {
      tab = 'Home';
      render();
      announce(result?.status === 'signed-out' ? 'Sharing is on. Sign in again to sync.' : 'Sharing is on.');
      focusPageStart();
      return;
    }
    render();
    if (result?.status === 'ok') announce('Sharing is on.');
    else if (result?.status === 'signed-out') showSaveError('Sharing is on. Sign in again to sync.');
  });
}

async function exportBackup(blob, profileKey) {
  if (!blob) { showSaveError('There is no money on this phone to export yet.'); return false; }
  const text = JSON.stringify({
    app: 'Violet Dineros',
    kind: 'family-sharing-backup',
    exportedAt: new Date().toISOString(),
    profile: profileKey,
    data: blob,
  }, null, 2);
  try {
    const result = await globalThis.LandosWorldExport.exportTextFile({
      filename: `violet-dineros-backup-${localToday()}.json`,
      text,
    });
    if (result.completed) announce('Backup exported.');
    return result.completed;
  } catch {
    showSaveError('The backup could not be exported. Your money is still on this phone.');
    return false;
  }
}

// A kid who is not set up yet, as a normal Home: brand, gear, switcher,
// status, bottom nav, and a way forward. This replaces the old dead-end
// screen. No + button here — there is nobody set up to add money to.
let emptyHomeNote = false;
function renderFamilyEmptyHome() {
  root.dataset.screen = 'home';
  gear.hidden = false;
  gear.innerHTML = icon('settings');
  gear.setAttribute('aria-label', 'Settings');
  gear.setAttribute('aria-expanded', 'false');
  renderNav(['Activity', 'Goals', 'Insights'].includes(tab) ? tab : 'Home');
  const status = familyStatus();
  const key = activeProfile();
  let card;
  if (status.role === 'parent') {
    const missing = ['levi', 'violet'].filter(profileKey => !family.getWorkingCopy(profileKey));
    const heading = missing.length === 2
      ? 'Levi and Violet aren’t set up yet'
      : `${profileLabel(key)} isn’t set up yet`;
    const startButtons = missing.map((profileKey, index) =>
      `<button type="button" class="${index === 0 ? 'primary ' : ''}family-wide" data-start-kid="${profileKey}">Start ${profileLabel(profileKey)}’s Money Here</button>`).join('');
    card = `<div class="family-card">
      <h1>${heading}</h1>
      ${status.enabled
        ? `<p>Set up sharing on their phones and their money appears here. Or start it right here:</p>
           ${startButtons}
           <button type="button" class="family-wide" id="fam-empty-their-phones">I’ll Set Up Their Phones</button>
           ${emptyHomeNote ? `<p>When sharing is set up on their phones, their money will appear here.</p>
           <button type="button" class="family-wide" id="fam-empty-sync">Sync Now</button>` : ''}
           <button type="button" class="family-wide" id="fam-empty-off">Turn Off Sharing</button>`
        : `<p>Sharing is off. Turn it on to start their money here, or set up sharing on their phones first.</p>
           <button type="button" class="primary family-wide" id="fam-empty-on">Turn On Sharing</button>`}
    </div>`;
  } else {
    card = `<div class="family-card">
      <h1>${profileLabel(key)}’s money isn’t set up yet</h1>
      ${status.enabled
        ? `<p>${legacyBlob()
            ? 'Finish setting up sharing to share the money saved on this phone.'
            : `Finish setting up sharing and ${profileLabel(key)}’s money will appear here.`}</p>
           <button type="button" class="primary family-wide" id="fam-empty-finish">Finish Setting Up</button>
           <button type="button" class="family-wide" id="fam-empty-sync">Sync Now</button>
           <button type="button" class="family-wide" id="fam-empty-off">Turn Off Sharing</button>`
        : `<p>Sharing is off. Turn it on to finish setting up ${profileLabel(key)}’s money.</p>
           <button type="button" class="primary family-wide" id="fam-empty-on">Turn On Sharing</button>`}
    </div>`;
  }
  content.innerHTML = `${profileSwitcherHtml()}${familyStatusHtml()}${card}`;
  bindProfileSwitcher();
  content.querySelectorAll('[data-start-kid]').forEach(button => button.onclick = () => {
    emptyHomeNote = false;
    openFamilyView({ step: 'checking', role: 'parent', target: button.dataset.startKid, startKid: true, returnTo: 'home' });
    beginSetupCheck();
  });
  content.querySelector('#fam-empty-their-phones')?.addEventListener('click', () => {
    emptyHomeNote = true;
    render();
    content.querySelector('#fam-empty-sync')?.focus();
  });
  content.querySelector('#fam-empty-sync')?.addEventListener('click', async event => {
    event.target.disabled = true;
    await runFamilySync().catch(() => null);
    if (workingCopy()) emptyHomeNote = false;
    render();
  });
  content.querySelector('#fam-empty-finish')?.addEventListener('click', () => {
    openFamilyView({ step: 'checking', role: status.role, target: status.role, returnTo: 'home' });
    beginSetupCheck();
  });
  content.querySelector('#fam-empty-off')?.addEventListener('click', () => {
    emptyHomeNote = false;
    family.setEnabled(false);
    family.unsubscribeRealtime();
    tab = 'Home';
    render();
    announce('Sharing is off. This phone keeps its money.');
    focusPageStart();
  });
  content.querySelector('#fam-empty-on')?.addEventListener('click', async event => {
    if (status.role !== 'parent') {
      openFamilyView({ step: 'checking', role: status.role, target: status.role, returnTo: 'home' });
      beginSetupCheck();
      return;
    }
    event.target.disabled = true;
    family.setEnabled(true);
    const result = await runFamilySync().catch(() => null);
    render();
    announce(result?.status === 'signed-out' ? 'Sharing is on. Sign in again to sync.' : 'Sharing is on.');
  });
}

function familyScreenShell(title, body) {
  return `<section class="family-screen">
    <button type="button" class="family-home-link" id="fam-home">← Home</button>
    <h1>${escape(title)}</h1>${body}</section>`;
}
function renderFamily() {
  root.dataset.screen = 'family';
  gear.hidden = false;
  gear.innerHTML = icon('settings');
  gear.setAttribute('aria-label', 'Settings');
  gear.setAttribute('aria-expanded', 'false');
  renderNav('Home');
  const view = familyView;
  const step = view.step;
  const exitDestination = view.returnTo === 'settings' ? 'Settings' : 'Home';

  if (step === 'role') {
    const configured = sharingConfigured();
    content.innerHTML = familyScreenShell(
      view.wasSetup ? 'Whose Phone Is This?' : 'Share Levi’s and Violet’s Money', `
      <p>${view.wasSetup
        ? 'Choose who uses this phone. You can change it again later in Settings.'
        : 'Allowance you add shows up on their phone. Whose phone is this?'}</p>
      ${configured ? '' : '<p class="family-banner family-banner--static">Sharing is not available in this build.</p>'}
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-choice" data-role="parent" ${configured ? '' : 'disabled'}><strong>A parent’s phone</strong><span>See and edit both Levi and Violet</span></button>
        <button type="button" class="family-choice" data-role="levi" ${configured ? '' : 'disabled'}><strong>Levi’s phone</strong><span>Only Levi’s money on this phone</span></button>
        <button type="button" class="family-choice" data-role="violet" ${configured ? '' : 'disabled'}><strong>Violet’s phone</strong><span>Only Violet’s money on this phone</span></button>
        <button type="button" class="family-wide" id="fam-role-not-now">Not Now</button>
      </div>
      <p class="hint">Not now? Nothing changes — this phone keeps working on its own. Money Progress stays on this phone and is never shared.</p>`);
    content.querySelectorAll('[data-role]').forEach(button => button.onclick = () => {
      view.role = button.dataset.role;
      if (view.role === 'parent') {
        let lltIdentity = '';
        try { lltIdentity = localStorage.getItem(LLT_IDENTITY_KEY) || ''; } catch { /* ignore */ }
        if (['Rolando', 'Emily'].includes(lltIdentity)) {
          familyUi.parentIdentity = lltIdentity;
          saveFamilyUi();
          beginSetupCheck();
        } else if (familyUi.parentIdentity) {
          beginSetupCheck();
        } else {
          view.step = 'identity';
          render();
          focusPageStart();
        }
      } else {
        beginSetupCheck();
      }
    });
    content.querySelector('#fam-role-not-now').onclick = () => exitFamilyView(exitDestination);
    return;
  }

  if (step === 'identity') {
    content.innerHTML = familyScreenShell('Who’s Adding Money on This Phone?', `
      <p>This name is stamped on money you add or edit, so the family can see who entered it.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-choice" data-identity="Rolando"><strong>Rolando</strong></button>
        <button type="button" class="family-choice" data-identity="Emily"><strong>Emily</strong></button>
        <button type="button" class="family-wide" id="fam-identity-back">Back</button>
      </div>`);
    content.querySelectorAll('[data-identity]').forEach(button => button.onclick = () => {
      familyUi.parentIdentity = button.dataset.identity;
      saveFamilyUi();
      beginSetupCheck();
    });
    content.querySelector('#fam-identity-back').onclick = () => { view.step = 'role'; render(); focusPageStart(); };
    return;
  }

  if (step === 'signin') {
    const afterSettings = view.after === 'settings';
    content.innerHTML = familyScreenShell('Sign in to share', `
      <p>Use the same family account as Lee Lee’s Tracker. No new account.</p>
      <form id="fam-signin-form">
        <label for="fam-email">Family account email</label>
        <input id="fam-email" name="email" type="email" autocomplete="username" required>
        <label for="fam-password">Password</label>
        <input id="fam-password" name="password" type="password" autocomplete="current-password" required>
        <p class="error" role="alert"></p>
        <div class="family-actions family-actions--stack">
          <button type="submit" class="primary family-wide">${afterSettings ? 'Sign In' : 'Sign In and Turn On Sharing'}</button>
          <button type="button" class="family-wide" id="fam-signin-not-now">Not Now</button>
        </div>
      </form>
      <p class="hint">Signing out of sharing also signs out Lee Lee’s Tracker, and the other way around.</p>`);
    content.querySelector('#fam-signin-not-now').onclick = () => exitFamilyView(exitDestination);
    content.querySelector('#fam-signin-form').onsubmit = async event => {
      event.preventDefault();
      const data = new FormData(event.target);
      const errorBox = content.querySelector('.error');
      const submit = event.target.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        const client = await globalThis.LandoSupabaseClient.ensureClient();
        if (!client) throw Error('Sharing is not available in this build.');
        const { error } = await client.auth.signInWithPassword({
          email: String(data.get('email')).trim(),
          password: String(data.get('password')),
        });
        if (error) {
          errorBox.textContent = /invalid/i.test(error.message || '')
            ? 'The email or password wasn’t accepted. Check your information and try again.'
            : 'Unable to sign in right now. Check your connection and try again.';
          submit.disabled = false;
          return;
        }
      } catch (error) {
        errorBox.textContent = error.message || 'Unable to sign in right now. Try again.';
        submit.disabled = false;
        return;
      }
      await refreshSessionState();
      if (familyView !== view) return;
      if (afterSettings) {
        queueFamilySync();
        closeFamilyView('Settings');
        announce('Signed in.');
      } else {
        beginSetupCheck();
      }
    };
    return;
  }

  if (step === 'checking') {
    content.innerHTML = familyScreenShell('Sharing', `
      <p role="status">One moment…</p>`);
    return;
  }

  if (step === 'error') {
    content.innerHTML = familyScreenShell('Sharing', `
      <p class="family-banner family-banner--static">${escape(view.message || 'Something did not finish. The money on this phone is unchanged.')}</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-error-retry">Try Again</button>
        <button type="button" class="family-wide" id="fam-error-not-now">Not Now</button>
      </div>`);
    content.querySelector('#fam-error-retry').onclick = () => beginSetupCheck();
    content.querySelector('#fam-error-not-now').onclick = () => exitFamilyView('Home');
    return;
  }

  if (step === 'target') {
    content.innerHTML = familyScreenShell('Whose Money Is Saved Here?', `
      <p>Which child does the money saved on this phone belong to? Nothing moves until you choose what to do with it.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-choice" data-target="levi"><strong>Levi’s money</strong></button>
        <button type="button" class="family-choice" data-target="violet"><strong>Violet’s money</strong></button>
        <button type="button" class="family-wide" id="fam-target-not-now">Not Now</button>
      </div>`);
    content.querySelectorAll('[data-target]').forEach(button => button.onclick = () => {
      view.target = button.dataset.target;
      beginSetupCheck();
    });
    content.querySelector('#fam-target-not-now').onclick = () => exitFamilyView(exitDestination);
    return;
  }

  if (step === 'seed') {
    const legacy = legacyBlob();
    const kid = profileLabel(view.target);
    content.innerHTML = familyScreenShell(`Share ${kid}’s Money`, `
      <p>This phone has ${kid}’s money saved on it. Share it so it shows up on family phones?</p>
      <div class="family-compare family-compare--single">
        <div><span>On this phone</span><strong>${money(currentBalance(legacy))}</strong><small>${entryLabel((legacy?.transactions || []).length)}</small></div>
      </div>
      <p>A backup is saved first, and the copy on this phone stays here too.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-seed-export">Export Backup</button>
        <button type="button" class="primary family-wide" id="fam-seed-confirm">Share This Money</button>
        ${view.allowFresh ? `<button type="button" class="family-wide" id="fam-seed-fresh">Start ${kid} Fresh Instead</button>` : ''}
        <button type="button" class="family-wide" id="fam-seed-not-now">Not Now</button>
      </div>`);
    content.querySelector('#fam-seed-export').onclick = () => exportBackup(legacyBlob(), view.target);
    const startWith = async (blob, message, markHandled) => {
      try {
        family.seedFromLocal(view.target, blob);
      } catch (error) {
        view.step = 'error'; view.message = error.message; render(); return;
      }
      if (markHandled) markLegacyHandled(view.target);
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      const result = await runFamilySync().catch(() => null);
      finishSetup(result?.status === 'ok' ? message : 'Sharing is on. It will finish syncing when you are back online.', view);
    };
    content.querySelector('#fam-seed-confirm').onclick = event => {
      event.target.disabled = true;
      startWith(legacyBlob(), 'Sharing is on.', true);
    };
    content.querySelector('#fam-seed-fresh')?.addEventListener('click', event => {
      event.target.disabled = true;
      startWith(freshBlob(view.target), `Sharing is on. ${kid}’s money is started here.`, false);
    });
    content.querySelector('#fam-seed-not-now').onclick = () => exitFamilyView('Home');
    return;
  }

  if (step === 'compare') {
    const legacy = legacyBlob();
    const copy = family.getWorkingCopy(view.target);
    const plan = view.plan;
    const kid = profileLabel(view.target);
    content.innerHTML = familyScreenShell(`${kid}’s Money Is in Two Places`, `
      <p>Pick what to do. Nothing is deleted either way — we’ll save a backup first.</p>
      <div class="family-compare">
        <div><span>On this phone</span><strong>${money(currentBalance(legacy))}</strong><small>${entryLabel(plan.counts.localTransactions)}</small></div>
        <div><span>Already shared</span><strong>${money(currentBalance(copy))}</strong><small>${entryLabel(plan.counts.familyTransactions)}</small></div>
      </div>
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-compare-both">Keep Both</button>
        <button type="button" class="family-wide" id="fam-compare-shared">Use the Shared One</button>
        <button type="button" class="family-wide" id="fam-compare-mine">Use This Phone’s</button>
        <button type="button" class="family-wide" id="fam-compare-later">Decide Later</button>
      </div>`);
    content.querySelector('#fam-compare-both').onclick = () => { view.step = 'review'; render(); focusPageStart(); };
    content.querySelector('#fam-compare-shared').onclick = () => {
      markLegacyHandled(view.target);
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      finishSetup('Sharing is on. The money saved only on this phone stays here as a backup.', view);
    };
    content.querySelector('#fam-compare-mine').onclick = () => { view.step = 'replace'; render(); focusPageStart(); };
    content.querySelector('#fam-compare-later').onclick = () => exitFamilyView('Home');
    return;
  }

  if (step === 'review') {
    const plan = view.plan;
    const kid = profileLabel(view.target);
    const conflictCards = plan.conflicts.map(item => {
      const conflict = { ...item, profileKey: view.target };
      const choice = view.resolutions[item.entityId] || 'family';
      return `<div class="family-conflict">
        <h2>${escape(conflictTitle(conflict, money))}</h2>
        ${conflictDifferences(conflict, money).map(line =>
          `<p><span>${escape(line.label)}:</span> Already shared ${escape(line.family)} · This phone ${escape(line.mine)}</p>`).join('')}
        <div class="family-switcher family-switcher--stack" role="group" aria-label="Choose version for ${escape(conflictTitle(conflict, money))}">
          <button type="button" data-resolve="${escape(item.entityId)}" data-choice="family" aria-pressed="${choice === 'family'}">Keep the Shared One</button>
          <button type="button" data-resolve="${escape(item.entityId)}" data-choice="mine" aria-pressed="${choice === 'mine'}">Use This Phone’s</button>
        </div>
      </div>`;
    }).join('');
    content.innerHTML = familyScreenShell('Keep Both Versions?', `
      <ul class="family-points">
        <li><strong>${plan.additionIds.length}</strong> ${plan.additionIds.length === 1 ? 'entry' : 'entries'} from this phone will be added to ${kid}’s shared money.</li>
        <li><strong>${plan.dedupedIds.length}</strong> already shared — no duplicates.</li>
        ${plan.tombstonedIds.length ? `<li><strong>${plan.tombstonedIds.length}</strong> deleted from the shared version stay deleted.</li>` : ''}
        <li>The shared Starting Balance and settings stay. Two starting balances are never counted.</li>
        <li>Resulting balance: <strong>${money(plan.resultingBalanceCents)}</strong></li>
      </ul>
      ${plan.conflicts.length ? `<p>These changed in both places. Choose which version to keep:</p>${conflictCards}` : ''}
      <p class="hint">The same purchase entered on both phones as two entries will appear twice. Duplicates can be deleted after.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-review-export">Export Backup First</button>
        <button type="button" class="primary family-wide" id="fam-review-confirm">Keep Both</button>
        <button type="button" class="family-wide" id="fam-review-back">Back</button>
      </div>`);
    content.querySelectorAll('[data-resolve]').forEach(button => button.onclick = () => {
      view.resolutions[button.dataset.resolve] = button.dataset.choice;
      render();
    });
    content.querySelector('#fam-review-export').onclick = () => exportBackup(legacyBlob(), view.target);
    content.querySelector('#fam-review-back').onclick = () => { view.step = 'compare'; render(); focusPageStart(); };
    content.querySelector('#fam-review-confirm').onclick = async event => {
      event.target.disabled = true;
      try {
        // Untouched choices default to Keep the Shared One, as shown.
        const resolutions = { ...view.resolutions };
        for (const item of view.plan.conflicts) resolutions[item.entityId] ??= 'family';
        family.combineFromLocal(view.target, legacyBlob(), { resolutions });
      } catch (error) {
        view.step = 'error'; view.message = error.message; render(); return;
      }
      markLegacyHandled(view.target);
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      const result = await runFamilySync().catch(() => null);
      finishSetup(result?.status === 'ok'
        ? 'Sharing is on. Both versions are kept.'
        : 'Sharing is on. It will finish syncing when you are back online.', view);
    };
    return;
  }

  if (step === 'replace') {
    const legacy = legacyBlob();
    const kid = profileLabel(view.target);
    const plan = family.planReplace(view.target, legacy);
    const removedEntries = plan.removed.transactions;
    const removedGoals = plan.removed.goals;
    content.innerHTML = familyScreenShell('Use This Phone’s Version?', `
      <p>${kid}’s shared money will become what is on this phone:</p>
      <ul class="family-points">
        <li>Balance becomes <strong>${money(plan.resultingBalanceCents)}</strong>, with this phone’s Starting Balance and settings.</li>
        ${removedEntries ? `<li><strong>${entryLabel(removedEntries)}</strong> only in the shared version will be removed from it.</li>` : ''}
        ${removedGoals ? `<li><strong>${removedGoals}</strong> ${removedGoals === 1 ? 'goal' : 'goals'} only in the shared version will be removed from it.</li>` : ''}
        <li>Nothing is erased for good — a backup is saved first, and removed entries are kept in the family account, just no longer shown.</li>
      </ul>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-replace-export">Export Backup of the Shared One</button>
        <button type="button" class="primary family-wide" id="fam-replace-confirm">Use This Phone’s</button>
        <button type="button" class="family-wide" id="fam-replace-back">Back</button>
      </div>`);
    content.querySelector('#fam-replace-export').onclick = () =>
      exportBackup(family.getWorkingCopy(view.target), view.target);
    content.querySelector('#fam-replace-back').onclick = () => { view.step = 'compare'; render(); focusPageStart(); };
    content.querySelector('#fam-replace-confirm').onclick = async event => {
      event.target.disabled = true;
      try {
        family.replaceFromLocal(view.target, legacyBlob());
      } catch (error) {
        view.step = 'error'; view.message = error.message; render(); return;
      }
      markLegacyHandled(view.target);
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      const result = await runFamilySync().catch(() => null);
      finishSetup(result?.status === 'ok'
        ? 'Sharing is on. This phone’s version is now the shared one.'
        : 'Sharing is on. It will finish syncing when you are back online.', view);
    };
    return;
  }

  if (step === 'conflicts') {
    const conflicts = family.getConflicts();
    if (!conflicts.length) {
      content.innerHTML = familyScreenShell('Review Changes', `
        <p>Nothing needs review. Everything is in sync.</p>
        <div class="family-actions family-actions--stack">
          <button type="button" class="primary family-wide" id="fam-conflicts-done">Done</button>
        </div>`);
      content.querySelector('#fam-conflicts-done').onclick = () => closeFamilyView(exitDestination);
      return;
    }
    content.innerHTML = familyScreenShell('Review Changes', `
      <p>These changed on two phones. Compare, then choose which version to keep. Nothing is replaced until you choose.</p>
      ${conflicts.map(conflict => `<div class="family-conflict">
        <h2>${escape(conflictTitle(conflict, money))}</h2>
        ${conflictDifferences(conflict, money).map(line =>
          `<p><span>${escape(line.label)}:</span> Already shared ${escape(line.family)} · This phone ${escape(line.mine)}</p>`).join('')}
        <div class="family-actions family-actions--stack">
          <button type="button" data-conflict="${escape(conflict.id)}" data-choice="family">Keep the Shared One</button>
          <button type="button" data-conflict="${escape(conflict.id)}" data-choice="mine">Use This Phone’s</button>
        </div>
      </div>`).join('')}
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-conflicts-later">Decide Later</button>
      </div>`);
    content.querySelectorAll('[data-conflict]').forEach(button => button.onclick = async () => {
      try {
        family.resolveConflict(button.dataset.conflict, button.dataset.choice);
      } catch (error) {
        showSaveError(error.message);
        return;
      }
      refreshStateFromFamily();
      await runFamilySync().catch(() => null);
      if (familyView !== view) return;
      if (!family.getConflicts().length) {
        closeFamilyView(exitDestination);
        announce('All changes reviewed.');
      } else {
        render();
      }
    });
    content.querySelector('#fam-conflicts-later').onclick = () => closeFamilyView(exitDestination);
    return;
  }

  if (step === 'signout') {
    content.innerHTML = familyScreenShell('Sign Out?', `
      <p>Signing out here also signs out Lee Lee’s Tracker. This phone keeps its money, including changes that have not synced yet. Sync resumes when you sign in again.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-signout-confirm">Sign Out</button>
        <button type="button" class="family-wide" id="fam-signout-not-now">Not Now</button>
      </div>`);
    content.querySelector('#fam-signout-not-now').onclick = () => closeFamilyView(exitDestination);
    content.querySelector('#fam-signout-confirm').onclick = async event => {
      event.target.disabled = true;
      try {
        const client = await globalThis.LandoSupabaseClient.ensureClient();
        await client?.auth?.signOut({ scope: 'local' });
      } catch { /* local session state below still reflects sign-out intent */ }
      sessionState = 'signed-out';
      sessionUserId = null;
      family.unsubscribeRealtime();
      closeFamilyView(exitDestination);
      announce('Signed out. This phone keeps its money.');
    };
  }
}

// Sign-in is the last setup step; after it, check what is already shared
// and land somewhere sensible. Nothing uploads until the user confirms
// sharing this phone's money, keeping both, or using this phone's.
async function beginSetupCheck() {
  const view = familyView;
  if (!view) return;
  view.step = 'checking';
  render();
  await refreshSessionState();
  if (familyView !== view) return;
  if (sessionState === 'unavailable') {
    view.step = 'error';
    view.message = 'Sharing is not available in this build.';
    render();
    return;
  }
  if (sessionState !== 'signed-in' || !sessionUserId) {
    view.step = 'signin';
    render();
    focusPageStart();
    return;
  }
  const role = view.role || familyStatus().role;
  view.role = role;
  family.setRole(role);
  makeFamily();
  family.setAccount(sessionUserId);
  family.setEnabled(true);
  view.committed = true;
  initAuthListener();
  const result = await family.syncNow().catch(() => null);
  if (familyView !== view) return;
  if (!result || result.status === 'error' || result.status === 'partial') {
    view.step = 'error';
    view.message = 'We could not check the shared money. Check your connection and try again. The money on this phone is unchanged.';
    render();
    return;
  }
  family.subscribeRealtime(refreshAfterSync).catch(() => {});

  // A parent phone is done: Home shows the switcher, and any kid who is
  // not set up yet gets the start-here card instead of a dead end.
  if (role === 'parent' && !view.target) {
    finishSetup('Sharing is on.', view);
    return;
  }
  const target = view.target || role;
  view.target = target;
  const copy = family.getWorkingCopy(target);
  const legacy = legacyBlob();
  const unhandled = unhandledLegacy(target);
  if (copy && unhandled) {
    const plan = family.planCombine(target, unhandled);
    view.plan = plan;
    if (plan.additionIds.length === 0 && plan.conflicts.length === 0 && !plan.profileDiffers) {
      markLegacyHandled(target);
      if (role === 'parent') { familyUi.activeProfile = target; saveFamilyUi(); }
      finishSetup('Sharing is on.', view);
      return;
    }
    view.step = 'compare';
  } else if (copy) {
    if (role === 'parent') { familyUi.activeProfile = target; saveFamilyUi(); }
    finishSetup('Sharing is on.', view);
    return;
  } else if (legacy) {
    view.allowFresh = Boolean(view.startKid || role === 'parent');
    view.step = 'seed';
  } else {
    // Nothing saved here and nothing shared yet: start the kid fresh so
    // a parent can add allowance right away.
    try {
      family.seedFromLocal(target, freshBlob(target));
    } catch (error) {
      view.step = 'error';
      view.message = error.message;
      render();
      return;
    }
    if (role === 'parent') { familyUi.activeProfile = target; saveFamilyUi(); }
    const syncResult = await runFamilySync().catch(() => null);
    finishSetup(syncResult?.status === 'ok'
      ? `Sharing is on. ${profileLabel(target)}’s money is started here.`
      : 'Sharing is on. It will finish syncing when you are back online.', view);
    return;
  }
  render();
  focusPageStart();
}
