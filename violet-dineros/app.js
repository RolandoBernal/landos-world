import { STORAGE_KEY, money, parseMoney, dateParts, localToday, daysUntil, effectivePayday, validState, validGoals, validTransactions, TRANSACTION_LABELS, currentBalance, dailyGuide, activityGroups, availableBalance, reservedBalance, fundedReservations, updateGoal, purchaseGoal, affordability, spendingSummary, smallPurchaseCost, moneyProgress, awardMoneyProgress, progressLevel } from './model.js';
import { createFamilySync, canApplyChange, shortfallCents, validSyncedState, FAMILY_STORAGE_KEY } from './sync.js';
import { profileLabel, roleLabel, familyStatusLine, shortfallBannerText, conflictDifferences, conflictTitle } from './family-ui.js';
const root = document.querySelector('.shell.lwvd-scope');
const content = root.querySelector('main'), nav = root.querySelector('nav'), gear = root.querySelector('#settings');
let appActive = true;
let pendingRaw = null;
let state = null, draft = { firstName: '', balanceCents: 0, payday: '', frequency: '', onboarded: true }, step = 1, tab = 'Home', storageBlocked = false, lastRaw = null;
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
let familyUi = { activeProfile: 'violet', parentIdentity: '' };
try {
  const parsedUi = JSON.parse(localStorage.getItem(FAMILY_UI_KEY) || 'null');
  if (parsedUi && ['levi', 'violet'].includes(parsedUi.activeProfile)) familyUi.activeProfile = parsedUi.activeProfile;
  if (parsedUi && ['Rolando', 'Emily'].includes(parsedUi.parentIdentity)) familyUi.parentIdentity = parsedUi.parentIdentity;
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
    return;
  }
  refreshStateFromFamily();
  if (appActive) render();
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
function focusFirstField(root) {
  const field = root.querySelector('form input:enabled:not([type=hidden]):not([readonly]), form select:enabled, form textarea:enabled:not([readonly])');
  if (!field) return false;
  field.focus({preventScroll:root !== content}); return true;
}
function focusPageStart() {
  if (tab !== 'Insights' && focusFirstField(content)) return;
  const h = content.querySelector('h1'); h.tabIndex = -1; h.focus();
}
function onboarding() {
  gear.hidden = nav.hidden = true;
  if (storageBlocked) { content.innerHTML = '<section class="card"><h1>Your saved information needs attention</h1><p>We couldn’t read your local data. Please check browser storage and reload. Your saved information has not been replaced.</p></section>'; return; }
  root.dataset.screen = 'onboarding';
  const fields = step === 1 ? `<div class="welcome-brand">${plant}<h2>Violet Dineros</h2><p>Your money. Your goals.</p></div><h1>Hey!</h1><p class="onboarding-question">Let’s make money<br>a little easier. 💜</p><label for="name">What’s your first name?</label><input id="name" name="firstName" autocomplete="given-name" maxlength="40" required value="${escape(draft.firstName)}">` : step === 2 ? `<h1>Your Money</h1><p class="onboarding-question">How much money<br>do you have right now?</p><p>This will be your starting balance.<br>It isn’t recorded as income.</p><label for="balance">Your money ($)</label><div class="currency-input"><span aria-hidden="true">$</span><input id="balance" name="balance" inputmode="decimal" required placeholder="0.00" value="${escape(draft.balanceInput || '')}"></div>` : `<h1>Next Payday</h1><p class="onboarding-question">When do you get<br>paid again?</p><p>This step is optional.<br>You can set or change it later<br>in Settings.</p><label for="payday">Next payday (optional)</label><input id="payday" name="payday" type="date" value="${draft.payday}">`;
  content.innerHTML = `<section class="welcome">${step > 1 ? `<div class="steps" aria-label="Step ${step} of 3">${[1, 2, 3].map(n => `<span class="${n === step ? 'active' : ''}">${n}</span>`).join('<i></i>')}</div>` : ''}<form>${fields}<p class="error" role="alert"></p>${step === 3 ? '<button class="text-button" type="button" id="skip">Skip for now</button>' : ''}<div class="form-actions">${step > 1 ? '<button class="text-button" type="button" id="back">Back</button>' : ''}<button class="primary">Continue</button></div>${step === 1 ? '<button class="text-button family-setup-link" type="button" id="family-setup">Set up Family Sharing instead</button>' : ''}</form></section>`;
  content.querySelector('#family-setup')?.addEventListener('click', () => openFamilyView({ step: 'intro', returnTo: 'onboarding' }));
  const finish = () => {
    content.innerHTML = `<section class="welcome complete">${plant}<h1>You’re all set!</h1><p>Your money journey<br>starts now.<br>Let’s do this! ✨</p><button class="primary" id="dashboard">Go to My Dashboard</button></section>`;
    content.querySelector('#dashboard').onclick = () => { if (save({ ...draft, balanceInput: undefined })) { render(); focusPageStart(); } };
    focusPageStart();
  };
  content.querySelector('form').onsubmit = event => {
    event.preventDefault(); const data = new FormData(event.target);
    if (step === 1) { draft.firstName = data.get('firstName').trim(); if (!draft.firstName) { content.querySelector('.error').textContent = 'Please enter your first name.'; return; } }
    if (step === 2) { const amount = parseMoney(data.get('balance')); if (amount === null) { content.querySelector('.error').textContent = 'Enter a nonnegative dollar amount with up to two decimal places.'; return; } draft.balanceCents = amount; draft.balanceInput = data.get('balance'); }
    if (step === 3) { draft.payday = data.get('payday'); if (draft.payday && !dateParts(draft.payday)) return; finish(); return; }
    step++; onboarding(); focusPageStart();
  };
  content.querySelector('#back')?.addEventListener('click', () => { step--; onboarding(); focusPageStart(); });
  content.querySelector('#skip')?.addEventListener('click', () => { draft.payday = ''; finish(); });
  focusPageStart();
}
function settings() {
  content.innerHTML = `<section class="settings-panel"><div class="settings-title"><h1>Settings</h1></div><form><h2>Personalization</h2><div class="setting-row"><div class="setting-icon">${icon('user')}</div><div><label for="name">First name</label><input id="name" name="firstName" required maxlength="40" autocomplete="given-name" value="${escape(state.firstName)}"></div></div><h2>Your Money</h2><button type="button" id="edit-starting-balance" class="setting-row balance-setting"><span class="setting-icon"><img src="icons/violet-dineros.svg" alt=""></span><div><span class="setting-label">Starting Balance</span><strong>${money(state.balanceCents)}</strong></div><span class="navigation-chevron" aria-hidden="true">${icon('chevron')}</span></button><div class="setting-row"><div class="setting-icon">${icon('calendar')}</div><div><label for="payday">Next payday</label><input id="payday" class="payday-control" name="payday" type="date" value="${effectivePayday(state.payday, state.frequency)}"></div></div><div class="setting-row"><div class="setting-icon">${icon('calendar')}</div><div><label for="frequency">Pay frequency (optional)</label><select id="frequency" name="frequency">${[['', 'Not set'], ['weekly', 'Weekly'], ['biweekly', 'Every Two Weeks'], ['monthly', 'Monthly']].map(([value, label]) => `<option value="${value}" ${state.frequency === value ? 'selected' : ''}>${label}</option>`).join('')}</select></div></div><p class="hint">Recurring dates move forward after payday. Monthly dates use the last day of shorter months, then return to your chosen day. Money is never added automatically.</p>${familySettingsSection()}<p class="error" role="alert"></p><div class="settings-actions"><button class="primary">Save Settings</button><button type="button" id="settings-cancel">Cancel</button></div></form></section>`;
  content.querySelector('form').onsubmit = event => { event.preventDefault(); const data = new FormData(event.target), firstName = data.get('firstName').trim(), payday = data.get('payday'), frequency = data.get('frequency'); if (!firstName) { content.querySelector('.error').textContent = 'Please enter your first name.'; return; }
    // Keep the original monthly anchor when the displayed recurring date is unchanged.
    const anchor = payday === effectivePayday(state.payday, state.frequency) && frequency === state.frequency ? state.payday : payday;
    if (save({ ...state, firstName, payday: anchor, frequency })) { tab = 'Home'; render(); announce('Settings saved.'); focusPageStart(); }
  };
  // Cancel leaves Settings exactly like the header Close control: edits
  // are discarded (nothing is written until Save) and Home is shown.
  content.querySelector('#settings-cancel').onclick = () => { tab = 'Home'; render(); focusPageStart(); };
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
    if (familyStatus().role) runFamilySync().catch(() => {});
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
  dismissNotice(); showFloatingNav();
  closeQuickActions();
  quickActions.hidden = Boolean(familyView) || !state || !['Home', 'Activity', 'Goals', 'Insights'].includes(tab);
  if (familyView) { renderFamily(); return; }
  if (sharingSetup() && !workingCopy()) { renderFamilyEmpty(); return; }
  if (!state) { onboarding(); return; }
  if (sheetPage) { renderSheetPage(); return; }
  root.dataset.screen = tab.toLowerCase();
  gear.hidden = !['Home', 'Settings'].includes(tab); nav.hidden = ['Afford', 'Settings'].includes(tab);
  gear.innerHTML = icon(tab === 'Settings' ? 'close' : 'settings');
  gear.setAttribute('aria-label', tab === 'Settings' ? 'Close Settings' : 'Settings');
  gear.setAttribute('aria-expanded', String(tab === 'Settings'));
  nav.innerHTML = ['Home', 'Activity', 'Goals', 'Insights'].map((label, i) => `<button ${tab === label ? 'aria-current="page"' : ''} data-tab="${label}"><span aria-hidden="true">${icon(['home', 'activity', 'goals', 'insights'][i])}</span>${label}</button>`).join('');
  nav.querySelectorAll('button').forEach(button => button.onclick = () => { tab = button.dataset.tab; render(); focusPageStart(); });
  if (tab === 'Afford') { renderAffordability(); return; }
  if (tab === 'Activity') { renderActivity(); return; }
  if (tab === 'Insights') { renderInsights(); return; }
  if (tab === 'Goals') { renderGoals(); return; }
  if (tab === 'Balance') { editStartingBalance(); return; }
  if (tab === 'Settings') { settings(); return; }
  const payday = effectivePayday(state.payday, state.frequency), days = daysUntil(payday), available = availableBalance(state);
  const paydayLabel = dateParts(payday) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${payday}T12:00:00`)) : '';
  content.innerHTML = `${familyHomeHeader()}<div class="greeting"><h1>Hey, ${escape(state.firstName)}!</h1><p>Your money. Your goals.</p></div>${familyHomeBanners()}<section class="money-story" aria-label="Available to spend"><div class="story"><p>You have</p><p class="balance">${money(available)}</p><p>available to spend right now.</p>${reservedBalance(state) > 0n ? `<p>Plus <span class="numeric">${money(Number(reservedBalance(state)))}</span> saved for your goals.</p>` : ''}</div>${days > 0 ? `<div class="payday-grid"><div class="payday-card"><span class="calendar-icon">${icon('calendar')}</span><div><p>Next paycheck in</p><strong><span class="numeric">${days}</span> ${days === 1 ? 'day' : 'days'}</strong><p class="numeric">${paydayLabel}</p></div></div><div class="daily-card"><p>Aim for about</p><p class="guide"><span class="numeric">${money(dailyGuide(available, days))}</span> a day</p><p>to make your money last.</p></div></div>` : `<div class="payday-prompt ${days !== null ? 'expired' : ''}"><div><span class="calendar-icon">${icon('calendar')}</span><p>${days === null ? 'Set your next payday<br>to see your daily guide.' : days === 0 ? 'Your payday is today.<br>Update your payday to see your daily guide.' : 'Your payday has passed.<br>Update your payday to see your daily guide.'}</p></div><button class="primary" id="set-payday">${days === null ? 'Set Payday' : 'Update Payday'}</button></div>`}</section>${featuredGoal()}${moneyProgressSection()}`;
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
  list.innerHTML = groups.map(group => `<section class="activity-group"><h2>${escape(group.label)}</h2><ul>${group.transactions.map(t => `<li><button class="transaction-row" type="button" data-transaction-id="${escape(t.id)}" aria-label="${escape(`View transaction details: ${t.description || t.label}, ${t.type === 'income' ? 'Money In +' : 'Expense −'}${money(t.amountCents)}, ${t.label}`)}"><span class="transaction-icon ${t.type}">${icon(t.type === 'income' ? 'plus' : 'expense')}</span><span class="transaction-text"><strong>${escape(t.description || t.label)}</strong><small>${t.type === 'income' ? 'Money In' : 'Expense'} · ${escape(t.label)}</small></span><strong class="transaction-amount ${t.type}">${t.type === 'income' ? '+' : '−'}${money(t.amountCents)}</strong><span class="transaction-chevron navigation-chevron" aria-hidden="true">${icon('chevron')}</span></button></li>`).join('')}</ul></section>`).join('');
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
  openSheet(`${sheetHeading(isIncome ? 'Money In' : 'Expense')}<div class="sheet-body details-body"><div class="details-centered"><p class="detail-amount ${transaction.type}">${isIncome ? '+' : '−'}${money(transaction.amountCents)}</p><dl class="transaction-details"><dt>Type</dt><dd>${isIncome ? 'Money In' : 'Expense'}</dd><dt>${isIncome ? 'Source' : 'Category'}</dt><dd>${escape(transaction.label)}</dd>${transaction.description ? `<dt>Description</dt><dd>${escape(transaction.description)}</dd>` : ''}<dt>Date</dt><dd class="numeric">${escape(new Intl.DateTimeFormat('en-US', {dateStyle:'medium', timeStyle:'short'}).format(new Date(transaction.createdAt)))}</dd></dl><div class="sheet-actions"><button type="button" class="danger" id="transaction-delete">Delete</button><button type="button" class="primary" id="transaction-edit">Edit</button></div></div></div>`, '#sheet-title', 'details');
  bindSheetClose(); document.querySelector('#transaction-edit').onclick = () => openTransactionForm(transaction.type, id);
  document.querySelector('#transaction-delete').onclick = () => {
    openSheet(`${sheetHeading('Delete activity?')}<div class="sheet-body"><p>Delete this ${isIncome ? 'money entry' : 'expense'}? Your balance will be updated.</p></div><div class="sheet-actions"><button type="button" id="cancel-delete">Cancel</button><button class="primary danger" type="button" id="confirm-delete">Delete</button></div>`, '#sheet-title', 'confirm', 'goal');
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
    if (appActive && applyPendingSync()) render();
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
  } catch { if (appActive) showSaveError('Your saved information changed in another tab. Reload before making changes.'); }
});
function openSettings() { tab = 'Settings'; render(); focusPageStart(); }
gear.onclick = () => {
  if (familyView) {
    // Closing mid-setup cancels setup (restoring the prior role/enabled
    // state); review/sign-out screens just close.
    if (['conflicts', 'signout'].includes(familyView.step)) closeFamilyView();
    else cancelSetup();
    return;
  }
  if (tab === 'Settings') { tab = 'Home'; render(); focusPageStart(); } else openSettings();
};
window.addEventListener('pageshow', event => {
  if (!appActive) return;
  if (event.persisted) window.LandosTheme?.init();
  render();
});
document.addEventListener('visibilitychange', () => {
  if (!appActive || document.hidden) return;
  if (familyStatus().role) runFamilySync().catch(() => {});
  if (state && !familyView && !['Settings', 'Balance'].includes(tab) && !document.querySelector('#transaction-sheet')?.open && !sheetPage) render();
});
window.addEventListener('online', () => { if (appActive && familyStatus().role) runFamilySync().catch(() => {}); });
setInterval(() => { if (appActive && !document.hidden && familyStatus().enabled) runFamilySync().catch(() => {}); }, 300000);
// Refresh calendar-day guidance while Home remains open across midnight.
setInterval(() => { if (appActive && state && ['Home', 'Insights'].includes(tab) && !document.hidden && !document.querySelector('#transaction-sheet')?.open && !sheetPage && localToday() !== renderedDay) { renderedDay = localToday(); render(); } }, 30000);
let renderedDay = localToday();
render();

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
// Setup is a short tappable flow: intro -> whose phone -> sign in (shared
// family account, same as Lee Lee's Tracker) -> check the family copy ->
// compare before anything moves. Backup export is offered before seed or
// combine, and nothing is ever overwritten silently.

function openFamilyView(view) {
  const status = familyStatus();
  familyView = {
    snapshot: { role: status.role, enabled: status.enabled },
    wasSetup: Boolean(status.role),
    resolutions: {},
    ...view,
  };
  render();
  focusPageStart();
}
function closeFamilyView() {
  const returnTo = familyView?.returnTo;
  familyView = null;
  tab = returnTo === 'settings' && state ? 'Settings' : 'Home';
  render();
  focusPageStart();
}
function cancelSetup() {
  const snapshot = familyView?.snapshot || { role: null, enabled: false };
  family.setEnabled(snapshot.enabled);
  family.setRole(snapshot.role);
  makeFamily();
  if (!snapshot.enabled) family.unsubscribeRealtime();
  refreshStateFromFamily();
  closeFamilyView();
}
function finishSetup(message = 'Family Sharing is on.') {
  refreshStateFromFamily();
  familyView = null;
  tab = 'Home';
  render();
  announce(message);
  focusPageStart();
}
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
    render();
    focusPageStart();
  });
}
function familyHomeHeader() {
  return sharingSetup() ? profileSwitcherHtml() : '';
}
function familyHomeBanners() {
  if (!sharingSetup()) return '';
  const status = familyStatus();
  const shortfall = shortfallCents(state);
  return `${familyStatusHtml()}
    ${status.conflictCount ? `<button type="button" class="family-banner" id="family-conflicts-banner">${status.conflictCount === 1 ? '1 change needs' : `${status.conflictCount} changes need`} your review. Tap to compare.</button>` : ''}
    ${status.needsAttentionCount ? '<p class="family-banner family-banner--static">A change could not sync. Open Settings → Family Sharing for details.</p>' : ''}
    ${shortfall > 0 ? `<p class="family-banner family-banner--static">${escape(shortfallBannerText(shortfall, money))}</p>` : ''}`;
}
function bindFamilyHome() {
  bindProfileSwitcher();
  content.querySelector('#family-conflicts-banner')?.addEventListener('click', () =>
    openFamilyView({ step: 'conflicts', returnTo: 'home' }));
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
  return `<h2>Family Sharing</h2>
    <div class="family-card">
      <p>This phone: <strong>${escape(roleLabel(status.role))}</strong>${status.role === 'parent' ? ` · viewing ${profileLabel(familyUi.activeProfile)}` : ''}</p>
      ${familyStatusHtml()}
      ${status.conflictCount ? `<button type="button" class="family-wide" id="fam-conflicts">Review ${status.conflictCount === 1 ? '1 Change' : `${status.conflictCount} Changes`}</button>` : ''}
      ${sessionState === 'signed-out' ? '<button type="button" class="primary family-wide" id="fam-signin">Sign In to Sync</button>' : ''}
      <div class="family-actions">
        <button type="button" id="fam-sync" ${status.enabled ? '' : 'disabled'}>Sync Now</button>
        <button type="button" id="fam-export">Export Backup</button>
        <button type="button" id="fam-toggle">${status.enabled ? 'Turn Off Sharing' : 'Turn On Sharing'}</button>
        <button type="button" id="fam-role">Change Role</button>
        ${legacyBlob() && status.role === 'parent' ? '<button type="button" id="fam-import">Import This Phone’s Data</button>' : ''}
        ${sessionState === 'signed-in' ? '<button type="button" id="fam-signout">Sign Out</button>' : ''}
      </div>
      <p class="hint">Signing out here also signs out Lee Lee’s Tracker — both use the same family account. Turning sharing off keeps this phone’s copy, including changes that have not synced yet.</p>
    </div>`;
}
function bindFamilySettings() {
  const on = (selector, handler) => content.querySelector(selector)?.addEventListener('click', handler);
  on('#fam-setup', () => openFamilyView({ step: 'intro', returnTo: 'settings' }));
  on('#fam-conflicts', () => openFamilyView({ step: 'conflicts', returnTo: 'settings' }));
  on('#fam-signin', () => openFamilyView({ step: 'signin', after: 'settings', returnTo: 'settings' }));
  on('#fam-role', () => openFamilyView({ step: 'role', returnTo: 'settings' }));
  on('#fam-import', () => openFamilyView({ step: 'import-target', role: 'parent', returnTo: 'settings' }));
  on('#fam-signout', () => openFamilyView({ step: 'signout', returnTo: 'settings' }));
  on('#fam-export', () => exportBackup(workingCopy() || legacyBlob(), activeProfile() || 'violet'));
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
      announce('Sharing is off. This phone keeps its copy.');
    } else {
      // Re-enabling reconciles against the family copy before uploading;
      // the sync core pulls first and conflicts surface for review.
      family.setEnabled(true);
      render();
      const result = await runFamilySync().catch(() => null);
      render();
      if (result?.status === 'ok') announce('Family Sharing is on.');
      else if (result?.status === 'signed-out') showSaveError('Sharing is on. Sign in again to sync.');
    }
  });
}

async function exportBackup(blob, profileKey) {
  if (!blob) { showSaveError('There is no data on this phone to export yet.'); return false; }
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
    showSaveError('The backup could not be exported. Your data is still on this phone.');
    return false;
  }
}

function renderFamilyEmpty() {
  root.dataset.screen = 'family';
  gear.hidden = true;
  nav.hidden = true;
  const key = activeProfile();
  content.innerHTML = `<section class="family-screen">
    <h1>${profileLabel(key)}’s Family Copy</h1>
    ${profileSwitcherHtml()}
    ${familyStatusHtml()}
    <p>There is no family copy for ${profileLabel(key)} yet, or it has not reached this phone.</p>
    <div class="family-actions family-actions--stack">
      <button type="button" class="primary family-wide" id="fam-empty-sync">Sync Now</button>
      ${legacyBlob() ? '<button type="button" class="family-wide" id="fam-empty-import">Import This Phone’s Data</button>' : ''}
      <button type="button" class="family-wide" id="fam-empty-role">Change Role</button>
      <button type="button" class="family-wide" id="fam-empty-off">Turn Off Sharing</button>
    </div>
    <p class="hint">Tip: set up Family Sharing on ${profileLabel(key)}’s phone first, and their money will appear here.</p>
  </section>`;
  bindProfileSwitcher();
  content.querySelector('#fam-empty-sync').onclick = async event => {
    event.target.disabled = true;
    await runFamilySync().catch(() => null);
    render();
  };
  content.querySelector('#fam-empty-import')?.addEventListener('click', () =>
    openFamilyView({ step: 'import-target', role: familyStatus().role, returnTo: 'home' }));
  content.querySelector('#fam-empty-role').onclick = () => openFamilyView({ step: 'role', returnTo: 'home' });
  content.querySelector('#fam-empty-off').onclick = () => {
    family.setEnabled(false);
    family.unsubscribeRealtime();
    render();
  };
}

function familyScreenShell(title, body) {
  return `<section class="family-screen"><h1>${escape(title)}</h1>${body}</section>`;
}
function renderFamily() {
  root.dataset.screen = 'family';
  gear.hidden = false;
  gear.innerHTML = icon('close');
  gear.setAttribute('aria-label', 'Close Family Sharing');
  gear.setAttribute('aria-expanded', 'true');
  nav.hidden = true;
  const view = familyView;
  const step = view.step;

  if (step === 'intro') {
    content.innerHTML = familyScreenShell('Family Sharing', `
      <p>Family Sharing keeps Levi’s and Violet’s money in sync across family phones. A parent can add allowance, and it appears on their phone.</p>
      <ul class="family-points">
        <li>It is <strong>off unless you turn it on</strong> on this phone.</li>
        <li>It uses the <strong>same family account as Lee Lee’s Tracker</strong>. No new account.</li>
        <li>Parents can see both kids. A kid’s phone shows only their own money.</li>
        <li>Money Progress stays on this phone and is never shared.</li>
        <li>Before anything moves, you can export a backup and compare copies. Nothing is overwritten silently.</li>
      </ul>
      ${sharingConfigured() ? '' : '<p class="family-banner family-banner--static">Family Sharing is not available in this build.</p>'}
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-intro-setup" ${sharingConfigured() ? '' : 'disabled'}>Set Up Family Sharing</button>
        <button type="button" class="family-wide" id="fam-intro-local">Keep Using on This Device Only</button>
      </div>`);
    content.querySelector('#fam-intro-setup').onclick = () => { view.step = 'role'; render(); focusPageStart(); };
    content.querySelector('#fam-intro-local').onclick = closeFamilyView;
    return;
  }

  if (step === 'role') {
    content.innerHTML = familyScreenShell('Whose Phone Is This?', `
      <p>Choose who uses this phone. You can change it later in Settings.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-choice" data-role="parent"><strong>Parent</strong><span>See and edit both Levi and Violet</span></button>
        <button type="button" class="family-choice" data-role="levi"><strong>Levi</strong><span>Only Levi’s money on this phone</span></button>
        <button type="button" class="family-choice" data-role="violet"><strong>Violet</strong><span>Only Violet’s money on this phone</span></button>
        <button type="button" class="family-wide" id="fam-role-cancel">Cancel</button>
      </div>`);
    content.querySelectorAll('[data-role]').forEach(button => button.onclick = () => {
      view.role = button.dataset.role;
      if (view.role === 'parent') {
        let lltIdentity = '';
        try { lltIdentity = localStorage.getItem(LLT_IDENTITY_KEY) || ''; } catch { /* ignore */ }
        if (['Rolando', 'Emily'].includes(lltIdentity)) {
          familyUi.parentIdentity = lltIdentity;
          saveFamilyUi();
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
    content.querySelector('#fam-role-cancel').onclick = cancelSetup;
    return;
  }

  if (step === 'identity') {
    content.innerHTML = familyScreenShell('Who Is This?', `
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
    content.innerHTML = familyScreenShell('Sign In', `
      <p>Use the same family account as Lee Lee’s Tracker. There is no new account to create.</p>
      <form id="fam-signin-form">
        <label for="fam-email">Email</label>
        <input id="fam-email" name="email" type="email" autocomplete="username" required>
        <label for="fam-password">Password</label>
        <input id="fam-password" name="password" type="password" autocomplete="current-password" required>
        <p class="error" role="alert"></p>
        <div class="family-actions family-actions--stack">
          <button type="submit" class="primary family-wide">Sign In</button>
          <button type="button" class="family-wide" id="fam-signin-cancel">Cancel</button>
        </div>
      </form>
      <p class="hint">Signing out of Family Sharing also signs out Lee Lee’s Tracker, and the other way around.</p>`);
    content.querySelector('#fam-signin-cancel').onclick = () => view.after === 'settings' ? closeFamilyView() : cancelSetup();
    content.querySelector('#fam-signin-form').onsubmit = async event => {
      event.preventDefault();
      const data = new FormData(event.target);
      const errorBox = content.querySelector('.error');
      const submit = event.target.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        const client = await globalThis.LandoSupabaseClient.ensureClient();
        if (!client) throw Error('Family Sharing is not available in this build.');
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
      if (view.after === 'settings') {
        queueFamilySync();
        closeFamilyView();
        announce('Signed in.');
      } else {
        beginSetupCheck();
      }
    };
    return;
  }

  if (step === 'checking') {
    content.innerHTML = familyScreenShell('Checking the Family Copy', `
      <p role="status">One moment…</p>`);
    return;
  }

  if (step === 'error') {
    content.innerHTML = familyScreenShell('Family Sharing', `
      <p class="family-banner family-banner--static">${escape(view.message || 'Something did not finish. Your data on this phone is unchanged.')}</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-error-retry">Try Again</button>
        <button type="button" class="family-wide" id="fam-error-cancel">Cancel Setup</button>
      </div>`);
    content.querySelector('#fam-error-retry').onclick = () => beginSetupCheck();
    content.querySelector('#fam-error-cancel').onclick = cancelSetup;
    return;
  }

  if (step === 'import-target') {
    content.innerHTML = familyScreenShell('Import This Phone’s Data', `
      <p>Which child should receive the money saved on this phone? You will compare copies before anything moves.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-choice" data-target="levi"><strong>Levi</strong></button>
        <button type="button" class="family-choice" data-target="violet"><strong>Violet</strong></button>
        <button type="button" class="family-wide" id="fam-import-cancel">Cancel</button>
      </div>`);
    content.querySelectorAll('[data-target]').forEach(button => button.onclick = () => {
      view.target = button.dataset.target;
      beginSetupCheck();
    });
    content.querySelector('#fam-import-cancel').onclick = () => view.wasSetup ? closeFamilyView() : cancelSetup();
    return;
  }

  if (step === 'seed') {
    const legacy = legacyBlob();
    content.innerHTML = familyScreenShell(`Move ${profileLabel(view.target)}’s Money`, `
      <p>There is no family copy for ${profileLabel(view.target)} yet. This phone’s copy becomes the family copy:</p>
      <div class="family-compare">
        <div><span>This phone</span><strong>${(legacy?.transactions || []).length} ${(legacy?.transactions || []).length === 1 ? 'entry' : 'entries'} · ${money(currentBalance(legacy))}</strong></div>
      </div>
      <p>Export a backup first if you like. The copy on this phone stays here too.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-seed-export">Export Backup</button>
        <button type="button" class="primary family-wide" id="fam-seed-confirm">Move to Family Copy</button>
        <button type="button" class="family-wide" id="fam-seed-cancel">Cancel</button>
      </div>`);
    content.querySelector('#fam-seed-export').onclick = () => exportBackup(legacyBlob(), view.target);
    content.querySelector('#fam-seed-confirm').onclick = async event => {
      event.target.disabled = true;
      try {
        family.seedFromLocal(view.target, legacyBlob());
      } catch (error) {
        view.step = 'error'; view.message = error.message; render(); return;
      }
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      const result = await runFamilySync().catch(() => null);
      finishSetup(result?.status === 'ok'
        ? 'Family Sharing is on.'
        : 'Family Sharing is on. It will finish syncing when you are back online.');
    };
    content.querySelector('#fam-seed-cancel').onclick = () => view.wasSetup ? closeFamilyView() : cancelSetup();
    return;
  }

  if (step === 'compare') {
    const legacy = legacyBlob();
    const copy = family.getWorkingCopy(view.target);
    const plan = view.plan;
    content.innerHTML = familyScreenShell('Compare Copies', `
      <p>${profileLabel(view.target)} already has a family copy, and this phone has its own. Nothing moves until you choose.</p>
      <div class="family-compare">
        <div><span>This phone</span><strong>${plan.counts.localTransactions} ${plan.counts.localTransactions === 1 ? 'entry' : 'entries'} · ${money(currentBalance(legacy))}</strong></div>
        <div><span>Family copy</span><strong>${plan.counts.familyTransactions} ${plan.counts.familyTransactions === 1 ? 'entry' : 'entries'} · ${money(currentBalance(copy))}</strong></div>
      </div>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-compare-export">Export Backup of This Phone</button>
        <button type="button" class="primary family-wide" id="fam-compare-family">Use Family Data</button>
        <button type="button" class="family-wide" id="fam-compare-review">Review Combining Data</button>
        <button type="button" class="family-wide" id="fam-compare-cancel">Cancel</button>
      </div>
      <p class="hint">“Use Family Data” keeps this phone’s copy here as a backup. “Review Combining Data” shows exactly what would be added before you confirm.</p>`);
    content.querySelector('#fam-compare-export').onclick = () => exportBackup(legacyBlob(), view.target);
    content.querySelector('#fam-compare-family').onclick = () => {
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      finishSetup('Family Sharing is on. This phone’s old copy stays here as a backup.');
    };
    content.querySelector('#fam-compare-review').onclick = () => { view.step = 'review'; render(); focusPageStart(); };
    content.querySelector('#fam-compare-cancel').onclick = () => view.wasSetup ? closeFamilyView() : cancelSetup();
    return;
  }

  if (step === 'review') {
    const plan = view.plan;
    const conflictCards = plan.conflicts.map(item => {
      const conflict = { ...item, profileKey: view.target };
      const choice = view.resolutions[item.entityId] || 'family';
      return `<div class="family-conflict">
        <h2>${escape(conflictTitle(conflict, money))}</h2>
        ${conflictDifferences(conflict, money).map(line =>
          `<p><span>${escape(line.label)}:</span> Family ${escape(line.family)} · This phone ${escape(line.mine)}</p>`).join('')}
        <div class="family-switcher family-switcher--stack" role="group" aria-label="Choose copy for ${escape(conflictTitle(conflict, money))}">
          <button type="button" data-resolve="${escape(item.entityId)}" data-choice="family" aria-pressed="${choice === 'family'}">Keep Family Copy</button>
          <button type="button" data-resolve="${escape(item.entityId)}" data-choice="mine" aria-pressed="${choice === 'mine'}">Use Mine</button>
        </div>
      </div>`;
    }).join('');
    content.innerHTML = familyScreenShell('Review Combining Data', `
      <ul class="family-points">
        <li><strong>${plan.additionIds.length}</strong> ${plan.additionIds.length === 1 ? 'entry' : 'entries'} from this phone will be added.</li>
        <li><strong>${plan.dedupedIds.length}</strong> already in the family copy — no duplicates.</li>
        ${plan.tombstonedIds.length ? `<li><strong>${plan.tombstonedIds.length}</strong> deleted in the family copy stay deleted.</li>` : ''}
        <li>The family Starting Balance and settings stay. Two starting balances are never counted.</li>
        <li>Resulting balance: <strong>${money(plan.resultingBalanceCents)}</strong></li>
      </ul>
      ${plan.conflicts.length ? `<p>These changed in both places. Choose which copy to keep:</p>${conflictCards}` : ''}
      <p class="hint">The same purchase entered on both phones under different entries will appear twice. Duplicates can be deleted after combining.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="family-wide" id="fam-review-export">Export Backup First</button>
        <button type="button" class="primary family-wide" id="fam-review-confirm">Combine Data</button>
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
        // Untouched conflict choices default to Keep Family Copy, as shown.
        const resolutions = { ...view.resolutions };
        for (const item of view.plan.conflicts) resolutions[item.entityId] ??= 'family';
        family.combineFromLocal(view.target, legacyBlob(), { resolutions });
      } catch (error) {
        view.step = 'error'; view.message = error.message; render(); return;
      }
      if (familyStatus().role === 'parent') { familyUi.activeProfile = view.target; saveFamilyUi(); }
      const result = await runFamilySync().catch(() => null);
      finishSetup(result?.status === 'ok'
        ? 'Family Sharing is on. Data combined.'
        : 'Family Sharing is on. Combining will finish syncing when you are back online.');
    };
    return;
  }

  if (step === 'parent-done') {
    const legacy = legacyBlob();
    content.innerHTML = familyScreenShell('Family Sharing Is On', `
      <p>Use the Levi | Violet switcher on Home to see each child’s money.</p>
      ${legacy ? '<p>This phone also has its own saved copy. It was <strong>not</strong> uploaded. You can import it into Levi or Violet, or leave it here as a backup.</p>' : ''}
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-parent-done">Go to Dashboard</button>
        ${legacy ? '<button type="button" class="family-wide" id="fam-parent-import">Import This Phone’s Data</button>' : ''}
      </div>`);
    content.querySelector('#fam-parent-done').onclick = () => finishSetup();
    content.querySelector('#fam-parent-import')?.addEventListener('click', () => { view.step = 'import-target'; render(); focusPageStart(); });
    return;
  }

  if (step === 'empty-family') {
    content.innerHTML = familyScreenShell('No Family Copy Yet', `
      <p>Neither Levi nor Violet has a family copy yet. Set up Family Sharing on their phone first — or import data saved on this phone.</p>
      <div class="family-actions family-actions--stack">
        ${legacyBlob() ? '<button type="button" class="primary family-wide" id="fam-empty-import">Import This Phone’s Data</button>' : ''}
        <button type="button" class="family-wide" id="fam-empty-done">Done for Now</button>
        <button type="button" class="family-wide" id="fam-empty-cancel">Cancel Setup</button>
      </div>`);
    content.querySelector('#fam-empty-import')?.addEventListener('click', () => { view.step = 'import-target'; render(); focusPageStart(); });
    content.querySelector('#fam-empty-done').onclick = () => { familyView = null; tab = 'Home'; render(); focusPageStart(); };
    content.querySelector('#fam-empty-cancel').onclick = cancelSetup;
    return;
  }

  if (step === 'need-onboarding') {
    content.innerHTML = familyScreenShell('One Step First', `
      <p>There is no money saved on this phone and no family copy for ${profileLabel(view.target)} yet. Set up the money on this phone first, then turn on Family Sharing in Settings.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-need-start">Start Setup</button>
        <button type="button" class="family-wide" id="fam-need-cancel">Cancel</button>
      </div>`);
    content.querySelector('#fam-need-start').onclick = cancelSetup;
    content.querySelector('#fam-need-cancel').onclick = cancelSetup;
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
      content.querySelector('#fam-conflicts-done').onclick = closeFamilyView;
      return;
    }
    content.innerHTML = familyScreenShell('Review Changes', `
      <p>These changed on two phones. Compare, then choose which copy to keep. Nothing is replaced until you choose.</p>
      ${conflicts.map(conflict => `<div class="family-conflict">
        <h2>${escape(conflictTitle(conflict, money))}</h2>
        ${conflictDifferences(conflict, money).map(line =>
          `<p><span>${escape(line.label)}:</span> Family ${escape(line.family)} · This phone ${escape(line.mine)}</p>`).join('')}
        <div class="family-actions family-actions--stack">
          <button type="button" data-conflict="${escape(conflict.id)}" data-choice="family">Keep Family Copy</button>
          <button type="button" data-conflict="${escape(conflict.id)}" data-choice="mine">Use Mine</button>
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
      if (!family.getConflicts().length) {
        closeFamilyView();
        announce('All changes reviewed.');
      } else {
        render();
      }
    });
    content.querySelector('#fam-conflicts-later').onclick = closeFamilyView;
    return;
  }

  if (step === 'signout') {
    content.innerHTML = familyScreenShell('Sign Out?', `
      <p>Signing out here also signs out Lee Lee’s Tracker. This phone keeps its copy of the money, including changes that have not synced yet. Sync resumes when you sign in again.</p>
      <div class="family-actions family-actions--stack">
        <button type="button" class="primary family-wide" id="fam-signout-confirm">Sign Out</button>
        <button type="button" class="family-wide" id="fam-signout-cancel">Cancel</button>
      </div>`);
    content.querySelector('#fam-signout-cancel').onclick = closeFamilyView;
    content.querySelector('#fam-signout-confirm').onclick = async event => {
      event.target.disabled = true;
      try {
        const client = await globalThis.LandoSupabaseClient.ensureClient();
        await client?.auth?.signOut({ scope: 'local' });
      } catch { /* local session state below still reflects sign-out intent */ }
      sessionState = 'signed-out';
      sessionUserId = null;
      family.unsubscribeRealtime();
      closeFamilyView();
      announce('Signed out. This phone keeps its copy.');
    };
  }
}

// Check the family copy, then route to seed / compare / done. Pulling
// first means the compare is against the real family copy, and nothing
// uploads during setup until the user confirms seed or combine.
async function beginSetupCheck() {
  const view = familyView;
  if (!view) return;
  view.step = 'checking';
  render();
  await refreshSessionState();
  if (sessionState === 'unavailable') {
    view.step = 'error';
    view.message = 'Family Sharing is not available in this build.';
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
  initAuthListener();
  const result = await family.syncNow().catch(() => null);
  if (!result || result.status === 'error' || result.status === 'partial') {
    view.step = 'error';
    view.message = 'The family copy could not be checked. Check your connection and try again. Your data on this phone is unchanged.';
    render();
    return;
  }
  family.subscribeRealtime(refreshAfterSync).catch(() => {});

  if (role === 'parent' && !view.target) {
    const hasCopy = ['levi', 'violet'].some(key => family.getWorkingCopy(key));
    view.step = hasCopy ? 'parent-done' : 'empty-family';
    render();
    focusPageStart();
    return;
  }
  const target = view.target || role;
  view.target = target;
  const copy = family.getWorkingCopy(target);
  const legacy = legacyBlob();
  if (copy && legacy) {
    const plan = family.planCombine(target, legacy);
    view.plan = plan;
    const nothingToMove = plan.additionIds.length === 0 && plan.conflicts.length === 0;
    if (nothingToMove) {
      if (role === 'parent') { familyUi.activeProfile = target; saveFamilyUi(); }
      finishSetup('Family Sharing is on.');
      return;
    }
    view.step = 'compare';
  } else if (copy) {
    if (role === 'parent') { familyUi.activeProfile = target; saveFamilyUi(); }
    finishSetup('Family Sharing is on.');
    return;
  } else if (legacy) {
    view.step = 'seed';
  } else {
    view.step = 'need-onboarding';
  }
  render();
  focusPageStart();
}
