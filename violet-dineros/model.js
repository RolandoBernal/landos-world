export const STORAGE_KEY = 'lando-world:lwvd:v1';
export const money = cents => {
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  if (typeof cents !== 'bigint') return formatter.format(cents / 100);
  const absolute = cents < 0n ? -cents : cents;
  const formatted = formatter.formatToParts(absolute / 100n).map(part => part.type === 'fraction' ? String(absolute % 100n).padStart(2, '0') : part.value).join('');
  return cents < 0n ? `-${formatted}` : formatted;
};
export function parseMoney(value) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [dollars, fraction = ''] = value.trim().split('.');
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}
export function dateParts(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(0); date.setUTCFullYear(y, m - 1, d); date.setUTCHours(0, 0, 0, 0);
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? { y, m, d, stamp: date.getTime() } : null;
}
export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export const daysUntil = (payday, today = localToday()) => dateParts(payday) ? Math.round((dateParts(payday).stamp - dateParts(today).stamp) / 86400000) : null;
// Payday occurrences run forward from the anchor date. Monthly keeps the
// anchor day, clamped to the last day of shorter months, then back to the
// chosen day (Jan 31 -> Feb 28 -> Mar 31).
function monthlyOccurrence(anchor, offset) {
  const start = dateParts(anchor);
  const date = new Date(start.stamp); date.setUTCDate(1); date.setUTCMonth(start.m - 1 + offset);
  const last = new Date(date.getTime()); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
  date.setUTCDate(Math.min(start.d, last.getUTCDate()));
  return date.toISOString().slice(0, 10);
}
function paydayOccurrence(anchor, frequency, target, strictlyAfter) {
  if (!dateParts(anchor) || !dateParts(target) || !['weekly', 'biweekly', 'monthly'].includes(frequency)) return null;
  if (anchor > target || (!strictlyAfter && anchor === target)) return anchor;
  if (frequency !== 'monthly') {
    const interval = frequency === 'weekly' ? 7 : 14;
    const elapsed = -daysUntil(anchor, target); // days from anchor to target, >= 0 here
    const steps = strictlyAfter ? Math.floor(elapsed / interval) + 1 : Math.ceil(elapsed / interval);
    return new Date(dateParts(anchor).stamp + steps * interval * 86400000).toISOString().slice(0, 10);
  }
  const start = dateParts(anchor), end = dateParts(target);
  let months = Math.max(0, (end.y - start.y) * 12 + end.m - start.m);
  let candidate = monthlyOccurrence(anchor, months);
  while (candidate < target || (strictlyAfter && candidate === target)) candidate = monthlyOccurrence(anchor, ++months);
  while (months > 0) {
    const previous = monthlyOccurrence(anchor, months - 1);
    if (previous < target || (strictlyAfter && previous === target)) break;
    candidate = previous; months--;
  }
  return candidate;
}
// With a frequency set, the next payday is the first occurrence strictly
// after today: on payday itself Home and Settings show the following
// payday, not "update your payday" (spec D5). Without a frequency the
// anchor is shown exactly as entered, as before.
export function effectivePayday(anchor, frequency, today = localToday()) {
  if (!dateParts(anchor) || !['weekly', 'biweekly', 'monthly'].includes(frequency)) return anchor;
  return paydayOccurrence(anchor, frequency, today, true);
}
// First payday strictly after `today` under the schedule: the first
// automatic allowance date when it is turned on or the schedule changes,
// so setup day itself never posts (spec D3).
export function firstPaydayAfter(anchor, frequency, today = localToday()) {
  return paydayOccurrence(anchor, frequency, today, true);
}

// --- Automatic Allowance ---------------------------------------------------
// The payday + frequency are the schedule. A deposit is an ordinary income
// row with a deterministic ID and timestamp, so two phones posting the
// same payday produce identical content and sync dedupes to one deposit.
export const allowanceDepositId = payday => `allowance-${payday}`;
export const isAutomaticAllowance = transaction =>
  typeof transaction?.id === 'string' && transaction.id.startsWith('allowance-') &&
  Boolean(dateParts(transaction.id.slice('allowance-'.length)));
export const automaticAllowancePayday = transaction =>
  isAutomaticAllowance(transaction) ? transaction.id.slice('allowance-'.length) : null;
export function allowanceDeposit(payday, amountCents) {
  return {
    id: allowanceDepositId(payday),
    type: 'income',
    amountCents,
    label: 'Allowance',
    description: '',
    // Deterministic noon UTC: sync content-equality compares createdAt, so
    // every phone must produce the identical instant for the same payday.
    createdAt: `${payday}T12:00:00.000Z`,
  };
}
export function allowanceIsOn(profile) {
  return Boolean(profile?.allowanceEnabled) &&
    Number.isSafeInteger(profile.allowanceAmountCents) && profile.allowanceAmountCents > 0 &&
    ['weekly', 'biweekly', 'monthly'].includes(profile.frequency) &&
    Boolean(dateParts(profile.payday)) && Boolean(dateParts(profile.allowanceStartsOn));
}
// Every payday from allowanceStartsOn through today with no existing
// transaction or tombstone of that ID, oldest first. `existingIds` must
// include deleted (tombstoned) IDs so a parent-skipped allowance stays
// skipped. Catch-up has no artificial cap.
export function dueAllowancePaydays(profile, existingIds = [], today = localToday()) {
  if (!allowanceIsOn(profile) || !dateParts(today)) return [];
  const existing = existingIds instanceof Set ? existingIds : new Set(existingIds);
  const due = [];
  let payday = paydayOccurrence(profile.payday, profile.frequency, profile.allowanceStartsOn, false);
  while (payday && payday <= today) {
    if (!existing.has(allowanceDepositId(payday))) due.push(payday);
    payday = paydayOccurrence(profile.payday, profile.frequency, payday, true);
  }
  return due;
}
// Plain-words schedule: "every Sunday", "every other Sunday", "every month".
export function allowanceScheduleText(profile) {
  if (!dateParts(profile?.payday)) return '';
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
    .format(new Date(`${profile.payday}T12:00:00.000Z`));
  if (profile.frequency === 'weekly') return `every ${weekday}`;
  if (profile.frequency === 'biweekly') return `every other ${weekday}`;
  if (profile.frequency === 'monthly') return 'every month';
  return '';
}
// The next deposit date to show in Settings/Home: an overdue unposted
// payday if one is waiting, otherwise the first occurrence after today
// (never before allowanceStartsOn).
export function nextAllowancePayday(profile, existingIds = [], today = localToday()) {
  if (!allowanceIsOn(profile)) return null;
  const due = dueAllowancePaydays(profile, existingIds, today);
  if (due.length) return due[0];
  const afterToday = firstPaydayAfter(profile.payday, profile.frequency, today);
  return afterToday && afterToday >= profile.allowanceStartsOn
    ? afterToday
    : paydayOccurrence(profile.payday, profile.frequency, profile.allowanceStartsOn, false);
}
// Automatic Allowance fields are optional: blobs saved before the feature
// (no allowance fields at all) stay valid with the feature off.
export function validAllowanceFields(data) {
  return (data.allowanceAmountCents === undefined || data.allowanceAmountCents === null ||
      (Number.isSafeInteger(data.allowanceAmountCents) && data.allowanceAmountCents > 0)) &&
    (data.allowanceEnabled === undefined || typeof data.allowanceEnabled === 'boolean') &&
    (!data.allowanceStartsOn || Boolean(dateParts(data.allowanceStartsOn)));
}
export function validState(data) {
  return data && data.onboarded === true && typeof data.firstName === 'string' && data.firstName.trim().length > 0 && data.firstName.length <= 40 && Number.isSafeInteger(data.balanceCents) && data.balanceCents >= 0 && (!data.payday || dateParts(data.payday)) && ['', 'weekly', 'biweekly', 'monthly'].includes(data.frequency) && validAllowanceFields(data) && (data.transactions === undefined || validTransactions(data.transactions)) && currentBalance(data) !== null && (data.goals === undefined || validGoals(data.goals)) && fundedReservations(data);
}

export const TRANSACTION_LABELS = Object.freeze({
  income: ['Allowance', 'Paycheck', 'Gift', 'Other'],
  expense: ['Food', 'Shopping', 'Fun', 'Gas', 'Other'],
});
export function validTransactions(transactions) {
  return Array.isArray(transactions) && new Set(transactions.map(t => t?.id)).size === transactions.length && transactions.every(t =>
    t && typeof t.id === 'string' && t.id.length > 0 && TRANSACTION_LABELS[t.type]?.includes(t.label) &&
    Number.isSafeInteger(t.amountCents) && t.amountCents > 0 && typeof t.description === 'string' && t.description.length <= 120 &&
    typeof t.createdAt === 'string' && Number.isFinite(Date.parse(t.createdAt)));
}
export function currentBalance(data) {
  const cents = (data.transactions || []).reduce((total, t) => total + BigInt(t.amountCents) * (t.type === 'income' ? 1n : -1n), BigInt(data.balanceCents));
  return cents <= BigInt(Number.MAX_SAFE_INTEGER) && cents >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(cents) : null;
}
export function dailyGuide(balance, days) {
  return days > 0 ? Math.round(Math.max(0, balance) / days) : null;
}
export function activityGroups(transactions, { search = '', filter = 'all', now = new Date() } = {}) {
  const query = search.trim().toLocaleLowerCase();
  const today = localToday(now), yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map();
  transactions.map((t, index) => ({t, index})).filter(({t}) => (filter === 'all' || t.type === filter) &&
    `${t.description} ${t.label}`.toLocaleLowerCase().includes(query))
    .sort((a, b) => Date.parse(b.t.createdAt) - Date.parse(a.t.createdAt) || b.index - a.index)
    .forEach(({t}) => {
      const date = new Date(t.createdAt), key = localToday(date);
      if (!groups.has(key)) groups.set(key, {date: key, label: key === today ? 'Today' : key === localToday(yesterday) ? 'Yesterday' : new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year: 'numeric'}).format(date), transactions: []});
      groups.get(key).transactions.push(t);
    });
  return [...groups.values()];
}

// Reservations are allocations, never transactions. Missing goals is legacy data.
export function validGoals(goals) {
  return Array.isArray(goals) && new Set(goals.map(g => g?.id)).size === goals.length && goals.every(g =>
    g && typeof g.id === 'string' && g.id.length > 0 && typeof g.name === 'string' && g.name.trim().length > 0 && g.name.length <= 80 &&
    typeof g.emoji === 'string' && [...g.emoji].length <= 16 && Number.isSafeInteger(g.targetCents) && g.targetCents > 0 &&
    Number.isSafeInteger(g.reservedCents) && g.reservedCents >= 0 && g.reservedCents <= g.targetCents &&
    typeof g.archived === 'boolean' && (!g.archived || g.reservedCents === 0));
}
export const reservedBalance = data => (data.goals || []).reduce((sum, g) => sum + BigInt(g.reservedCents), 0n);
export const availableBalance = data => currentBalance(data) - Number(reservedBalance(data));
export function fundedReservations(data) {
  return reservedBalance(data) <= BigInt(Math.max(0, currentBalance(data)));
}
export function updateGoal(data, goal) {
  const existing = (data.goals || []).find(g => g.id === goal.id);
  const next = { ...data, goals: existing ? data.goals.map(g => g.id === goal.id ? goal : g) : [...(data.goals || []), goal] };
  if (!validGoals(next.goals) || !fundedReservations(next)) throw Error('Keep reservations within the goal target and your available balance. Release funds before lowering a target.');
  return next;
}
export function purchaseGoal(data, id, transaction) {
  const goal = (data.goals || []).find(g => g.id === id && !g.archived);
  if (!goal || transaction.type !== 'expense' || !validTransactions([transaction]) ||
    (data.transactions || []).some(t => t.id === transaction.id) || transaction.amountCents > availableBalance(data) + goal.reservedCents) {
    throw Error('The purchase must fit this goal’s reserved funds plus your available balance.');
  }
  const next = { ...data, goals: data.goals.map(g => g.id === id ? { ...g, archived: true, reservedCents: 0 } : g), transactions: [...(data.transactions || []), transaction] };
  if (!validState(next)) throw Error('This purchase could not be saved. Check the amount.');
  return next;
}

// Preview only: goal reservations never contribute to purchasing power.
export function affordability(data, input) {
  const priceCents = parseMoney(input);
  if (!input.trim()) return {status: 'blank', affordable: false};
  if (priceCents === null || priceCents <= 0) return {status: 'invalid', affordable: false};
  const available = availableBalance(data);
  const affordable = priceCents <= available;
  // BigInt keeps shortages exact even for a legacy negative balance.
  const difference = BigInt(available) - BigInt(priceCents);
  return {status: affordable ? 'affordable' : 'unaffordable', affordable, priceCents,
    remainingCents: affordable ? Number(difference) : null,
    shortageCents: affordable ? null : -difference};
}

// Read-only calendar periods derived from the saved recurring payday anchor.
export function spendingPeriod(data, filter = 'budget', today = localToday()) {
  if (filter === 'all') return {start: null, end: null};
  if (filter === 'month') return {start: today.slice(0, 7) + '-01', end: today};
  if (!dateParts(data.payday) || !['weekly', 'biweekly', 'monthly'].includes(data.frequency)) return null;
  const anchor = dateParts(data.payday), current = dateParts(today);
  let start;
  if (data.frequency === 'monthly') {
    const offset = (current.y - anchor.y) * 12 + current.m - anchor.m;
    const occurrence = months => {
      const date = new Date(anchor.stamp); date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + months);
      const last = new Date(date); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
      date.setUTCDate(Math.min(anchor.d, last.getUTCDate())); return date.toISOString().slice(0, 10);
    };
    start = occurrence(offset);
    if (start > today) start = occurrence(offset - 1);
  } else {
    const interval = (data.frequency === 'weekly' ? 7 : 14) * 86400000;
    start = new Date(anchor.stamp + Math.floor((current.stamp - anchor.stamp) / interval) * interval).toISOString().slice(0, 10);
  }
  return {start, end: today};
}
export function spendingSummary(data, filter = 'budget', today = localToday()) {
  const period = spendingPeriod(data, filter, today);
  const expenses = period ? (data.transactions || []).filter(t => {
    const day = localToday(new Date(t.createdAt));
    return t.type === 'expense' && (!period.end || day <= period.end) && (!period.start || day >= period.start);
  }) : [];
  const categories = TRANSACTION_LABELS.expense.map(label => ({label, cents: expenses.filter(t => t.label === label).reduce((sum, t) => sum + BigInt(t.amountCents), 0n)})).filter(c => c.cents > 0n);
  const total = categories.reduce((sum, c) => sum + c.cents, 0n);
  return {period, categories, total, count: expenses.length};
}
export function smallPurchaseCost(input, frequency) {
  const cents = parseMoney(input), yearly = {daily:365, weekly:52, monthly:12}[frequency];
  if (cents === null || cents <= 0 || typeof yearly !== 'number') return null;
  return BigInt(cents) * BigInt(yearly);
}

// Motivation only. Financial calculations never read this optional local field.
const HABIT_XP = 10, WEEKLY_XP = 25, WEEKLY_TARGET = 3, LEVEL_XP = 100;
export function progressWeek(now = new Date()) {
  const monday = new Date(now); monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return localToday(monday);
}
const expenseSignature = t => JSON.stringify([t.amountCents, t.label, t.description.trim().toLocaleLowerCase()]);
export function moneyProgress(data, now = new Date()) {
  const week = progressWeek(now), saved = data.moneyProgress;
  const initial = {xp: 0, week, count: 0, rewarded: false, signatures: (data.transactions || []).filter(t => t.type === 'expense' && progressWeek(new Date(t.createdAt)) === week).map(expenseSignature), day: localToday(now), expenses: 0, savings: false, peaks: Object.fromEntries((data.goals || []).map(g => [g.id, g.reservedCents]))};
  if (!validMoneyProgress(saved)) return initial;
  // Never reopen an old week after a clock change; a completed bonus stays closed.
  const progress = structuredClone(saved);
  if (week > progress.week) Object.assign(progress, {week, count: 0, rewarded: false, signatures: []});
  if (localToday(now) > progress.day) Object.assign(progress, {day: localToday(now), expenses: 0, savings: false});
  return progress;
}
export function awardMoneyProgress(before, next, now = new Date()) {
  const p = moneyProgress(before || next, now), today = localToday(now);
  const current = today === p.day && progressWeek(now) === p.week;
  const ids = new Set((before?.transactions || []).map(t => t.id));
  for (const t of next.transactions || []) {
    if (t.type !== 'expense' || progressWeek(new Date(t.createdAt)) !== p.week) continue;
    const signature = expenseSignature(t), seen = p.signatures.includes(signature);
    if (!seen) p.signatures.push(signature);
    if (!before || ids.has(t.id) || !current || seen || p.expenses >= WEEKLY_TARGET || localToday(new Date(t.createdAt)) !== today) continue;
    p.xp += HABIT_XP; p.expenses++; p.count = Math.min(WEEKLY_TARGET, p.count + 1);
    if (p.count === WEEKLY_TARGET && !p.rewarded) { p.xp += WEEKLY_XP; p.rewarded = true; }
  }
  for (const g of next.goals || []) {
    const peak = p.peaks[g.id] || 0;
    if (before && current && g.reservedCents > peak && !p.savings) { p.xp += HABIT_XP; p.savings = true; }
    p.peaks[g.id] = Math.max(peak, g.reservedCents);
  }
  return {...next, moneyProgress: p};
}
export function progressLevel(xp) {
  const level = Math.floor(xp / LEVEL_XP) + 1;
  return {level, title: level === 1 ? 'Money Rookie' : level === 2 ? 'Budget Builder' : 'Savings Pro', earned: xp % LEVEL_XP, next: level * LEVEL_XP};
}

function validMoneyProgress(p) {
  return p && Number.isSafeInteger(p.xp) && p.xp >= 0 && dateParts(p.week) && dateParts(p.day) && Number.isInteger(p.count) && p.count >= 0 && p.count <= 3 && typeof p.rewarded === 'boolean' && Number.isInteger(p.expenses) && p.expenses >= 0 && p.expenses <= 3 && typeof p.savings === 'boolean' && Array.isArray(p.signatures) && p.signatures.every(s => typeof s === 'string') && p.peaks && typeof p.peaks === 'object' && !Array.isArray(p.peaks) && Object.values(p.peaks).every(n => Number.isSafeInteger(n) && n >= 0);
}
