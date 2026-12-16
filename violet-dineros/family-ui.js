// Pure presentation helpers for LWVD Family Sharing (PR B).
//
// Kept separate from app.js so the status wording and conflict
// differences are unit-testable without a DOM. No storage, no network,
// no sync decisions live here — sync.js owns those.

export const profileLabel = profileKey =>
  profileKey === 'levi' ? 'Levi' : profileKey === 'violet' ? 'Violet' : '';

export const roleLabel = role =>
  role === 'parent' ? 'Parent' : profileLabel(role);

// One plain status line for Home and Settings. `sessionState` is
// 'signed-in' | 'signed-out' | 'unavailable' | 'unknown'.
export function familyStatusLine({
  enabled,
  role,
  sessionState,
  pendingCount = 0,
  needsAttentionCount = 0,
  conflictCount = 0,
  lastSyncedAt = null,
  online = true,
  formatTime = value => value,
} = {}) {
  if (!role) return { kind: 'off', text: 'Off · This device only' };
  if (conflictCount > 0) {
    return {
      kind: 'attention',
      text: conflictCount === 1
        ? 'Needs attention · 1 change to review'
        : `Needs attention · ${conflictCount} changes to review`,
    };
  }
  if (needsAttentionCount > 0) {
    return { kind: 'attention', text: 'Needs attention · A change could not sync' };
  }
  if (!enabled) {
    return {
      kind: 'off',
      text: pendingCount > 0
        ? `Sharing off · ${pendingCount} ${pendingCount === 1 ? 'change' : 'changes'} waiting on this phone`
        : 'Sharing off · Changes stay on this phone',
    };
  }
  if (sessionState === 'signed-out') {
    return { kind: 'attention', text: 'Sign in again to sync' };
  }
  if (sessionState === 'unavailable') {
    return { kind: 'off', text: 'Family Sync is not available in this build' };
  }
  if (!online && pendingCount > 0) {
    return {
      kind: 'waiting',
      text: `Offline · ${pendingCount} ${pendingCount === 1 ? 'change' : 'changes'} waiting`,
    };
  }
  if (pendingCount > 0) {
    return {
      kind: 'waiting',
      text: `${pendingCount} ${pendingCount === 1 ? 'change' : 'changes'} waiting to sync`,
    };
  }
  if (lastSyncedAt) {
    return { kind: 'synced', text: `✓ Family Sync Active · Synced ${formatTime(lastSyncedAt)}` };
  }
  return { kind: 'synced', text: '✓ Family Sync Active' };
}

export function shortfallBannerText(shortfallCents, money) {
  return `Goal reservations are ${money(shortfallCents)} more than the available balance. ` +
    'Add income or release a reservation to fix it. Changes that would make the shortfall bigger are paused.';
}

const showValue = value => (value === '' || value == null ? '—' : String(value));

// Field-by-field differences for one conflict, family copy vs this phone.
// Only fields that actually differ are listed, so the card answers
// "what changed?" before asking which copy to keep.
export function conflictDifferences(conflict, money) {
  const { entity, local, remote } = conflict;
  const lines = [];
  const add = (label, family, mine) => {
    if (String(family) !== String(mine)) lines.push({ label, family: showValue(family), mine: showValue(mine) });
  };
  if (!remote) {
    lines.push({ label: 'Family copy', family: 'Not in the family copy', mine: 'On this phone' });
    return lines;
  }
  if (Boolean(remote.deletedAt) !== Boolean(local?.deletedAt)) {
    lines.push({
      label: 'Deleted',
      family: remote.deletedAt ? 'Deleted in the family copy' : 'Kept in the family copy',
      mine: local?.deletedAt ? 'Deleted on this phone' : 'Kept on this phone',
    });
  }
  if (entity === 'transaction') {
    add('Type', remote.type === 'income' ? 'Money In' : 'Expense', local?.type === 'income' ? 'Money In' : 'Expense');
    add('Amount', money(remote.amountCents), money(local?.amountCents ?? 0));
    add('Category', remote.label, local?.label);
    add('Description', remote.description, local?.description);
  } else if (entity === 'goal') {
    add('Goal', `${remote.emoji || ''} ${remote.name}`.trim(), `${local?.emoji || ''} ${local?.name || ''}`.trim());
    add('Target', money(remote.targetCents), money(local?.targetCents ?? 0));
    add('Reserved', money(remote.reservedCents), money(local?.reservedCents ?? 0));
    add('Archived', remote.archived ? 'Yes' : 'No', local?.archived ? 'Yes' : 'No');
  } else if (entity === 'profile') {
    add('First name', remote.firstName, local?.firstName);
    add('Starting Balance', money(remote.balanceCents), money(local?.balanceCents ?? 0));
    add('Next payday', remote.payday, local?.payday);
    add('Pay frequency', remote.frequency, local?.frequency);
  }
  if (!lines.length) {
    lines.push({ label: 'Details', family: 'Same amounts', mine: 'Same amounts' });
  }
  return lines;
}

export function conflictTitle(conflict, money) {
  const who = profileLabel(conflict.profileKey);
  if (conflict.entity === 'transaction') {
    const item = conflict.local || conflict.remote;
    const name = item?.description || item?.label || 'Money entry';
    return `${who} · ${name} · ${money(item?.amountCents ?? 0)}`;
  }
  if (conflict.entity === 'goal') {
    const item = conflict.local || conflict.remote;
    return `${who} · Goal: ${item?.name || ''}`.trim();
  }
  return `${who} · Settings and Starting Balance`;
}
