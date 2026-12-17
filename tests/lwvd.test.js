import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, daysUntil, effectivePayday, firstPaydayAfter, allowanceDeposit, allowanceScheduleText, dueAllowancePaydays, isAutomaticAllowance, nextAllowancePayday, validState, localToday } from '../violet-dineros/model.js';
test('currency accepts nonnegative cents and rejects ambiguous or unsafe amounts', () => {
  for (const [value, expected] of [['0',0],['428.00',42800],['1.2',120],['-1',null],['1.234',null],['1e3',null],['',null],['9999999999999999',null]]) assert.equal(parseMoney(value),expected);
});
test('calendar dates handle missing, today, past, leap dates and DST', () => {
  assert.equal(daysUntil('', '2026-10-21'),null); assert.equal(daysUntil('2026-10-21','2026-10-21'),0); assert.equal(daysUntil('2026-10-20','2026-10-21'),-1);
  assert.equal(daysUntil('2026-03-09','2026-03-07'),2); assert.equal(daysUntil('2026-02-30'),null); assert.equal(daysUntil('2028-03-01','2028-02-28'),2);
  assert.equal(localToday(new Date(2026,9,21,23,59)),'2026-10-21');
});
test('recurrence: next payday is strictly after today when a frequency is set', () => {
  // On payday itself the following payday shows (spec D5), never today.
  assert.equal(effectivePayday('2026-10-21','weekly','2026-10-21'),'2026-10-28');
  assert.equal(effectivePayday('2026-10-21','biweekly','2026-10-21'),'2026-11-04');
  assert.equal(effectivePayday('2026-10-21','weekly','2026-10-20'),'2026-10-21');
  assert.equal(effectivePayday('2026-10-01','weekly','2026-10-21'),'2026-10-22');
  assert.equal(effectivePayday('2026-10-01','biweekly','2026-10-21'),'2026-10-29');
  assert.equal(effectivePayday('2026-10-01','','2026-10-21'),'2026-10-01');
});
test('monthly recurrence clamps shorter months without losing original day', () => {
  assert.equal(effectivePayday('2026-01-31','monthly','2026-02-01'),'2026-02-28');
  assert.equal(effectivePayday('2026-01-31','monthly','2026-03-01'),'2026-03-31');
  assert.equal(effectivePayday('2028-01-31','monthly','2028-02-01'),'2028-02-29');
  assert.equal(effectivePayday('2025-12-31','monthly','2026-01-01'),'2026-01-31');
});

const allowanceProfile = (overrides = {}) => ({
  payday: '2026-12-20', frequency: 'weekly',
  allowanceAmountCents: 1500, allowanceEnabled: true, allowanceStartsOn: '2026-12-20',
  ...overrides,
});
test('first automatic allowance is the first payday strictly after setup day', () => {
  assert.equal(firstPaydayAfter('2026-12-20', 'weekly', '2026-12-16'), '2026-12-20');
  assert.equal(firstPaydayAfter('2026-12-20', 'weekly', '2026-12-20'), '2026-12-27');
  assert.equal(firstPaydayAfter('2026-12-20', 'biweekly', '2026-12-20'), '2027-01-03');
  assert.equal(firstPaydayAfter('2026-01-31', 'monthly', '2026-01-31'), '2026-02-28');
  assert.equal(firstPaydayAfter('2026-01-31', 'monthly', '2026-02-28'), '2026-03-31');
  assert.equal(firstPaydayAfter('', 'weekly', '2026-12-16'), null);
  assert.equal(firstPaydayAfter('2026-12-20', '', '2026-12-16'), null);
});
test('due allowance paydays catch up every missed period exactly once', () => {
  assert.deepEqual(dueAllowancePaydays(allowanceProfile(), [], '2026-12-19'), []);
  assert.deepEqual(dueAllowancePaydays(allowanceProfile(), [], '2026-12-20'), ['2026-12-20']);
  assert.deepEqual(
    dueAllowancePaydays(allowanceProfile(), [], '2027-01-10'),
    ['2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10'],
  );
  // Already-posted and parent-skipped (tombstoned) IDs never re-post.
  assert.deepEqual(
    dueAllowancePaydays(allowanceProfile(), ['allowance-2026-12-20', 'allowance-2026-12-27'], '2027-01-10'),
    ['2027-01-03', '2027-01-10'],
  );
  assert.deepEqual(
    dueAllowancePaydays(allowanceProfile({ frequency: 'biweekly' }), [], '2027-01-20'),
    ['2026-12-20', '2027-01-03', '2027-01-17'],
  );
});
test('monthly allowance clamps shorter months and returns to the chosen day', () => {
  const monthly = allowanceProfile({ payday: '2026-01-31', frequency: 'monthly', allowanceStartsOn: '2026-01-31' });
  assert.deepEqual(
    dueAllowancePaydays(monthly, [], '2026-04-30'),
    ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'],
  );
  const leap = allowanceProfile({ payday: '2028-01-31', frequency: 'monthly', allowanceStartsOn: '2028-01-31' });
  assert.deepEqual(dueAllowancePaydays(leap, [], '2028-03-31'), ['2028-01-31', '2028-02-29', '2028-03-31']);
});
test('allowance stays off without amount, schedule, or start date', () => {
  for (const overrides of [
    { allowanceEnabled: false },
    { allowanceAmountCents: null },
    { allowanceAmountCents: 0 },
    { frequency: '' },
    { payday: '' },
    { allowanceStartsOn: '' },
  ]) {
    assert.deepEqual(dueAllowancePaydays(allowanceProfile(overrides), [], '2027-01-10'), [], JSON.stringify(overrides));
    assert.equal(nextAllowancePayday(allowanceProfile(overrides), [], '2026-12-16'), null);
  }
  // Old blobs have no allowance fields at all: feature off, nothing posts.
  assert.deepEqual(dueAllowancePaydays({ payday: '2026-12-20', frequency: 'weekly' }, [], '2027-01-10'), []);
});
test('next allowance payday shows an overdue waiting deposit, else the next occurrence', () => {
  assert.equal(nextAllowancePayday(allowanceProfile(), [], '2026-12-16'), '2026-12-20');
  assert.equal(nextAllowancePayday(allowanceProfile(), [], '2026-12-21'), '2026-12-20');
  assert.equal(nextAllowancePayday(allowanceProfile(), ['allowance-2026-12-20'], '2026-12-21'), '2026-12-27');
  assert.equal(allowanceScheduleText(allowanceProfile()), 'every Sunday');
  assert.equal(allowanceScheduleText(allowanceProfile({ frequency: 'biweekly' })), 'every other Sunday');
  assert.equal(allowanceScheduleText(allowanceProfile({ frequency: 'monthly' })), 'every month');
});
test('automatic deposit is an ordinary deterministic income row', () => {
  const deposit = allowanceDeposit('2026-12-20', 1500);
  assert.deepEqual(deposit, {
    id: 'allowance-2026-12-20', type: 'income', amountCents: 1500,
    label: 'Allowance', description: '', createdAt: '2026-12-20T12:00:00.000Z',
  });
  assert.equal(isAutomaticAllowance(deposit), true);
  assert.equal(isAutomaticAllowance({ id: 'allowance-grandma' }), false);
  assert.equal(isAutomaticAllowance({ id: 'abc123' }), false);
});
test('validState: old blobs stay valid, allowance fields are checked when present', () => {
  const base = { onboarded: true, firstName: 'Levi', balanceCents: 5000, payday: '', frequency: '', transactions: [], goals: [] };
  assert.equal(validState(base), true, 'no allowance fields: valid, feature off');
  assert.equal(validState({ ...base, allowanceAmountCents: null, allowanceEnabled: false, allowanceStartsOn: '' }), true);
  assert.equal(validState({ ...base, payday: '2026-12-20', frequency: 'weekly', allowanceAmountCents: 1500, allowanceEnabled: true, allowanceStartsOn: '2026-12-20' }), true);
  assert.equal(validState({ ...base, allowanceAmountCents: 0 }), false);
  assert.equal(validState({ ...base, allowanceAmountCents: -5 }), false);
  assert.equal(validState({ ...base, allowanceEnabled: 'yes' }), false);
  assert.equal(validState({ ...base, allowanceStartsOn: '2026-02-30' }), false);
  // A catch-up that would overflow the balance is not a valid save:
  // nothing posts partially (the app shows the plain error instead).
  const rich = { ...base, balanceCents: Number.MAX_SAFE_INTEGER - 1000 };
  assert.equal(validState({ ...rich, transactions: [allowanceDeposit('2026-12-20', 1500)] }), false);
});
