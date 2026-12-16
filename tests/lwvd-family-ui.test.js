import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { money } from '../violet-dineros/model.js';
import {
  conflictDifferences,
  conflictTitle,
  familyStatusLine,
  profileLabel,
  roleLabel,
  shortfallBannerText,
} from '../violet-dineros/family-ui.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('labels: profiles and roles read plainly', () => {
  assert.equal(profileLabel('levi'), 'Levi');
  assert.equal(profileLabel('violet'), 'Violet');
  assert.equal(roleLabel('parent'), 'Parent');
  assert.equal(roleLabel('levi'), 'Levi');
});

test('status line: off, disabled, signed-out, offline, waiting, synced', () => {
  assert.equal(familyStatusLine({ role: null }).text, 'Off · This phone only');
  assert.match(
    familyStatusLine({ role: 'levi', enabled: false, pendingCount: 2 }).text,
    /Sharing off · 2 changes waiting/,
  );
  assert.match(
    familyStatusLine({ role: 'levi', enabled: false, pendingCount: 0 }).text,
    /Changes stay on this phone/,
  );
  assert.equal(
    familyStatusLine({ role: 'levi', enabled: true, sessionState: 'signed-out' }).text,
    'Sign in again to sync',
  );
  assert.match(
    familyStatusLine({ role: 'levi', enabled: true, sessionState: 'signed-in', online: false, pendingCount: 1 }).text,
    /Offline · 1 change waiting/,
  );
  assert.match(
    familyStatusLine({ role: 'parent', enabled: true, sessionState: 'signed-in', pendingCount: 3 }).text,
    /Sharing is on · 3 changes waiting to sync/,
  );
  assert.equal(
    familyStatusLine({
      role: 'violet', enabled: true, sessionState: 'signed-in',
      lastSyncedAt: '2026-12-15T20:41:00.000Z', formatTime: () => '2:41 PM',
    }).text,
    '✓ Sharing is on · Updated 2:41 PM',
  );
});

test('status line: conflicts and needs-attention outrank everything', () => {
  assert.match(
    familyStatusLine({ role: 'levi', enabled: true, sessionState: 'signed-in', conflictCount: 1, pendingCount: 5 }).text,
    /Needs attention · 1 change to review/,
  );
  assert.match(
    familyStatusLine({ role: 'levi', enabled: false, needsAttentionCount: 1 }).text,
    /could not sync/,
  );
});

test('conflict differences list only fields that differ, with amounts', () => {
  const conflict = {
    profileKey: 'levi',
    entity: 'transaction',
    entityId: 'tx-1',
    local: { id: 'tx-1', type: 'expense', amountCents: 700, label: 'Food', description: 'Snack', createdAt: '2026-12-01T12:00:00.000Z' },
    remote: { id: 'tx-1', type: 'expense', amountCents: 500, label: 'Food', description: 'Snack', createdAt: '2026-12-01T12:00:00.000Z', version: 2 },
  };
  assert.deepEqual(conflictDifferences(conflict, money), [
    { label: 'Amount', family: '$5.00', mine: '$7.00' },
  ]);
  assert.equal(conflictTitle(conflict, money), 'Levi · Snack · $7.00');
});

test('conflict differences cover goals, profile settings, and deletions', () => {
  const goal = {
    profileKey: 'violet', entity: 'goal', entityId: 'g1',
    local: { id: 'g1', name: 'Bike', emoji: '🚲', targetCents: 12000, reservedCents: 2000, archived: false },
    remote: { id: 'g1', name: 'Bike', emoji: '🚲', targetCents: 10000, reservedCents: 2000, archived: false, version: 3 },
  };
  assert.deepEqual(conflictDifferences(goal, money), [
    { label: 'Target', family: '$100.00', mine: '$120.00' },
  ]);
  const profile = {
    profileKey: 'violet', entity: 'profile', entityId: 'violet',
    local: { firstName: 'Violet', balanceCents: 9000, payday: '', frequency: '' },
    remote: { firstName: 'Violet', balanceCents: 5000, payday: '', frequency: '', version: 2 },
  };
  assert.deepEqual(conflictDifferences(profile, money), [
    { label: 'Starting Balance', family: '$50.00', mine: '$90.00' },
  ]);
  const deleted = {
    profileKey: 'levi', entity: 'transaction', entityId: 'tx-2',
    local: { id: 'tx-2', type: 'income', amountCents: 1000, label: 'Allowance', description: '', deletedAt: null },
    remote: { id: 'tx-2', type: 'income', amountCents: 1000, label: 'Allowance', description: '', deletedAt: '2026-12-15T12:00:00.000Z', version: 2 },
  };
  assert.deepEqual(conflictDifferences(deleted, money), [
    { label: 'Deleted', family: 'Deleted from the shared version', mine: 'Kept on this phone' },
  ]);
});

test('shortfall banner names the amount and the recovery path', () => {
  const text = shortfallBannerText(1234, money);
  assert.match(text, /\$12\.34 more than the available balance/);
  assert.match(text, /Add money or release a reservation/);
});

test('shipped surface: family-ui precached, allowlisted, privacy updated', () => {
  assert.match(read('service-worker.js'), /violet-dineros\/family-ui\.js/);
  assert.match(read('scripts/pages-runtime-allowlist.mjs'), /violet-dineros\/family-ui\.js/);
  const privacy = read('privacy-policy.html');
  assert.match(privacy, /Violet Dineros Family Sharing/);
  assert.match(privacy, /off unless it is turned on/);
  assert.match(privacy, /Money Progress \(points and levels\) stays on the device/);
  assert.match(privacy, /Effective date: December 15, 2026/);
});

test('app wiring: opt-in gates, no dropdown role choice, triggers present', () => {
  const app = read('violet-dineros/app.js');
  // Local-only: session/client work is gated behind an explicit role.
  assert.match(app, /if \(familyStatus\(\)\.role\) \{\s+refreshSessionState\(\)/);
  assert.match(app, /data-role="parent"/);
  assert.match(app, /data-role="levi"/);
  assert.match(app, /data-role="violet"/);
  // The simple flow: whose phone -> sign in -> done, plain words only.
  assert.match(app, /A parent’s phone/);
  assert.match(app, /Sign in to share/);
  assert.match(app, /Sign In and Turn On Sharing/);
  assert.match(app, /Money Is in Two Places/);
  assert.match(app, /Keep Both/);
  assert.match(app, /Use the Shared One/);
  assert.match(app, /Use This Phone’s/);
  assert.match(app, /Decide Later/);
  assert.match(app, /Money Here/);
  assert.match(app, /Export Backup/);
  assert.match(app, /addEventListener\('online'/);
  assert.match(app, /300000/); // 5-minute reconcile while active
  assert.match(app, /subscribeRealtime\(refreshAfterSync\)/);
  // No database words anywhere the family reads.
  assert.doesNotMatch(app, /family copy/i);
  assert.doesNotMatch(app, /Review Combining Data/);
  assert.doesNotMatch(app, /Import This Phone/);
});

test('conflict choices: rounded buttons stack full-width, never side by side', () => {
  const app = read('violet-dineros/app.js');
  // Keep Both conflict choices.
  assert.match(app, /family-switcher family-switcher--stack/);
  // Review Changes conflict choices.
  assert.match(app, /family-actions family-actions--stack">\s+<button type="button" data-conflict=/);
  // Two-versions choices stack full-width too.
  assert.match(app, /id="fam-compare-both"/);
  assert.match(app, /id="fam-compare-later"/);
  const css = read('violet-dineros/styles.css');
  assert.match(css, /\.family-switcher--stack\{flex-direction:column\}/);
  assert.match(css, /\.family-switcher--stack button\{flex:none;width:100%\}/);
});
