import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

function createTimerService() {
  const values = new Map();
  const context = {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    window: {},
    Date,
    Number,
    JSON,
    Math,
  };
  vm.runInNewContext(fs.readFileSync('js/lee-lee-pre-meal-timer.js', 'utf8'), context);
  return context.window.LeeLeePreMealTimer;
}

test('pre-meal timer persists timestamp authority and clamps settings', () => {
  const service = createTimerService();
  assert.deepEqual({ ...service.getSettings() }, { enabled: true, durationMinutes: 15 });
  assert.deepEqual({ ...service.saveSettings({ enabled: true, durationMinutes: 999 }) }, { enabled: true, durationMinutes: 60 });
  assert.deepEqual({ ...service.saveSettings({ enabled: false, durationMinutes: 0 }) }, { enabled: false, durationMinutes: 1 });
  assert.equal(service.getTimer(), null);
});

test('timer source data is local and remaining time never goes negative', () => {
  const service = createTimerService();
  const timer = service.start({ durationMinutes: 1, sourceEntryId: 'entry-1', sourceEntry: { type: 'Breakfast', mealCarbs: 42 } });
  assert.equal(timer.status, 'active');
  assert.equal(timer.endsAt - timer.startedAt, 60 * 1000);
  assert.equal(timer.sourceEntryId, 'entry-1');
  assert.equal(service.remainingMs(timer, timer.endsAt + 5000), 0);
  assert.equal(service.normalize(timer.endsAt + 5000).status, 'completed');
  service.dismiss();
  assert.equal(service.getTimer(), null);
});

test('minute adjustments change endsAt without changing the original source', () => {
  const service = createTimerService();
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'entry-2', sourceEntry: { type: 'Snack', mealCarbs: 10 } });
  const adjusted = service.adjustMinutes(1);
  assert.equal(adjusted.endsAt, timer.endsAt + 60 * 1000);
  assert.equal(adjusted.sourceEntryId, 'entry-2');
});

// --- Native mirror (Capacitor local notifications) ---

function createNativeTimerService({ native = true, initialDisplay = 'granted', requestedDisplay = 'granted' } = {}) {
  const values = new Map();
  const calls = { schedule: [], cancel: [], checkPermissions: 0, requestPermissions: 0 };
  const plugin = {
    checkPermissions: async () => { calls.checkPermissions += 1; return { display: initialDisplay }; },
    requestPermissions: async () => { calls.requestPermissions += 1; return { display: requestedDisplay }; },
    schedule: async (arg) => { calls.schedule.push(arg); },
    cancel: async (arg) => { calls.cancel.push(arg); },
  };
  const context = {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    window: {
      Capacitor: {
        isNativePlatform: () => native,
        Plugins: { LocalNotifications: plugin },
      },
    },
    Date,
    Number,
    JSON,
    Math,
  };
  vm.runInNewContext(fs.readFileSync('js/lee-lee-pre-meal-timer.js', 'utf8'), context);
  return { service: context.window.LeeLeePreMealTimer, calls };
}

async function flushNative() {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

test('native: starting a pre-meal timer schedules one notification at endsAt', async () => {
  const { service, calls } = createNativeTimerService();
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'entry-3', sourceEntry: { type: 'Lunch', mealCarbs: 30 } });
  await flushNative();
  assert.equal(calls.checkPermissions, 1);
  assert.equal(calls.requestPermissions, 0);
  assert.equal(calls.schedule.length, 1);
  const [notification] = calls.schedule[0].notifications;
  assert.equal(notification.id, 7331);
  assert.equal(notification.title, 'Pre-Meal Timer');
  assert.equal(notification.body, 'Ready to eat.');
  assert.equal(notification.sound, 'llt-timer-alert.wav');
  assert.equal(notification.schedule.at.getTime(), timer.endsAt);
  assert.equal(notification.schedule.allowWhileIdle, true);
  assert.equal(calls.cancel.length, 0);
});

test('native: low-glucose recheck timer uses the recheck copy and 15 minutes', async () => {
  const { service, calls } = createNativeTimerService();
  const startedAt = Date.now();
  service.start({ purpose: 'low-glucose-recheck', episodeId: 'ep-1', scheduleId: 'sch-1', startedAt, durationMinutes: 45, sourceEntryId: 'ep-1' });
  await flushNative();
  assert.equal(calls.schedule.length, 1);
  const [notification] = calls.schedule[0].notifications;
  assert.equal(notification.title, 'Recheck Glucose');
  assert.equal(notification.body, 'The 15-minute reminder has finished.');
  assert.equal(notification.sound, 'llt-timer-alert.wav');
  assert.equal(notification.schedule.at.getTime(), startedAt + 15 * 60 * 1000);
});

test('native: stopping or dismissing the timer cancels the notification', async () => {
  const { service, calls } = createNativeTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'entry-4' });
  await flushNative();
  service.stop();
  await flushNative();
  assert.equal(calls.cancel.length, 1);
  assert.equal(calls.cancel[0].notifications.length, 1);
  assert.equal(calls.cancel[0].notifications[0].id, 7331);
  service.start({ durationMinutes: 15, sourceEntryId: 'entry-5' });
  await flushNative();
  assert.equal(calls.schedule.length, 2);
  service.dismiss();
  await flushNative();
  assert.equal(calls.cancel.length, 2);
});

test('native: adjusting the timer reschedules the notification', async () => {
  const { service, calls } = createNativeTimerService();
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'entry-6' });
  await flushNative();
  const adjusted = service.adjustMinutes(5);
  await flushNative();
  assert.equal(calls.schedule.length, 2);
  assert.equal(calls.schedule[1].notifications[0].schedule.at.getTime(), adjusted.endsAt);
  assert.equal(adjusted.endsAt, timer.endsAt + 5 * 60 * 1000);
});

test('native: permission is requested when prompted, and denial skips scheduling', async () => {
  const prompted = createNativeTimerService({ initialDisplay: 'prompt', requestedDisplay: 'granted' });
  prompted.service.start({ durationMinutes: 15, sourceEntryId: 'entry-7' });
  await flushNative();
  assert.equal(prompted.calls.requestPermissions, 1);
  assert.equal(prompted.calls.schedule.length, 1);

  const denied = createNativeTimerService({ initialDisplay: 'denied' });
  denied.service.start({ durationMinutes: 15, sourceEntryId: 'entry-8' });
  await flushNative();
  assert.equal(denied.calls.requestPermissions, 0);
  assert.equal(denied.calls.schedule.length, 0);

  const deniedAfterPrompt = createNativeTimerService({ initialDisplay: 'prompt', requestedDisplay: 'denied' });
  deniedAfterPrompt.service.start({ durationMinutes: 15, sourceEntryId: 'entry-9' });
  await flushNative();
  assert.equal(deniedAfterPrompt.calls.requestPermissions, 1);
  assert.equal(deniedAfterPrompt.calls.schedule.length, 0);
});

// --- Native mirror: cancellation races (deferred permission promises) ---

function createGatedNativeTimerService() {
  const values = new Map();
  const calls = { schedule: [], cancel: [], checkPermissions: 0, requestPermissions: 0 };
  const gates = [];
  const plugin = {
    checkPermissions: () => {
      calls.checkPermissions += 1;
      let release;
      const pending = new Promise((resolve) => { release = resolve; });
      gates.push(release);
      return pending;
    },
    requestPermissions: async () => { calls.requestPermissions += 1; return { display: 'granted' }; },
    schedule: async (arg) => { calls.schedule.push(arg); },
    cancel: async (arg) => { calls.cancel.push(arg); },
  };
  const context = {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    window: {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: { LocalNotifications: plugin },
      },
    },
    Date,
    Number,
    JSON,
    Math,
  };
  vm.runInNewContext(fs.readFileSync('js/lee-lee-pre-meal-timer.js', 'utf8'), context);
  return { service: context.window.LeeLeePreMealTimer, calls, gates };
}

async function releaseAllGates(gates) {
  for (let i = 0; i < 10; i += 1) {
    await flushNative();
    if (!gates.length) return;
    while (gates.length) gates.shift()({ display: 'granted' });
  }
}

test('native race: stopping during the permission check prevents scheduling', async () => {
  const { service, calls, gates } = createGatedNativeTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'race-1' });
  await flushNative();
  assert.equal(gates.length, 1);
  service.stop();
  await flushNative();
  // Serialized: the cancel waits behind the in-flight start operation.
  assert.equal(calls.cancel.length, 0);
  await releaseAllGates(gates);
  assert.equal(calls.schedule.length, 0);
  assert.equal(calls.cancel.length, 1);
});

test('native race: dismissing during the permission check prevents scheduling', async () => {
  const { service, calls, gates } = createGatedNativeTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'race-2' });
  await flushNative();
  assert.equal(gates.length, 1);
  service.dismiss();
  await flushNative();
  assert.equal(calls.cancel.length, 0);
  await releaseAllGates(gates);
  assert.equal(calls.schedule.length, 0);
  assert.equal(calls.cancel.length, 1);
});

test('native race: rapid adjustments leave only the latest schedule', async () => {
  const { service, calls, gates } = createGatedNativeTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'race-3' });
  const adjusted = service.adjustMinutes(5);
  await releaseAllGates(gates);
  assert.equal(calls.schedule.length, 1);
  assert.equal(calls.schedule[0].notifications[0].schedule.at.getTime(), adjusted.endsAt);
});

test('native race: replacing the timer while scheduling is pending schedules only the replacement', async () => {
  const { service, calls, gates } = createGatedNativeTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'race-4a' });
  const replacement = service.start({ durationMinutes: 30, sourceEntryId: 'race-4b' });
  await releaseAllGates(gates);
  assert.equal(calls.schedule.length, 1);
  assert.equal(calls.schedule[0].notifications[0].schedule.at.getTime(), replacement.endsAt);
});

// --- Native mirror: serialization (deferred schedule completion) ---
// The stub models the native side: a scheduled notification only becomes
// pending when its schedule call completes, and cancel removes pending
// entries at the moment it runs. On the pre-fix code a cancel issued
// while a schedule was in flight ran first and removed nothing, so the
// notification landed anyway once the schedule completed.

function createDeferredScheduleTimerService() {
  const values = new Map();
  const events = [];
  const pending = new Map();
  const scheduleGates = [];
  const plugin = {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    schedule: (arg) => {
      const [notification] = arg.notifications;
      events.push('schedule-invoked');
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      scheduleGates.push(() => {
        pending.set(notification.id, notification);
        events.push('schedule-completed');
        release();
      });
      return gate;
    },
    cancel: async (arg) => {
      events.push('cancel-invoked');
      for (const notification of arg.notifications) pending.delete(notification.id);
    },
  };
  const context = {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    window: {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: { LocalNotifications: plugin },
      },
    },
    Date,
    Number,
    JSON,
    Math,
  };
  vm.runInNewContext(fs.readFileSync('js/lee-lee-pre-meal-timer.js', 'utf8'), context);
  return { service: context.window.LeeLeePreMealTimer, events, pending, scheduleGates };
}

test('native serialization: stopping while a schedule is in flight still cancels it', async () => {
  const { service, events, pending, scheduleGates } = createDeferredScheduleTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'ser-1' });
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked']);
  service.stop();
  await flushNative();
  // The cancel is serialized behind the in-flight schedule, not run past it.
  assert.deepEqual(events, ['schedule-invoked']);
  scheduleGates[0]();
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked', 'schedule-completed', 'cancel-invoked']);
  assert.equal(pending.size, 0);
});

test('native serialization: dismissing while a schedule is in flight still cancels it', async () => {
  const { service, events, pending, scheduleGates } = createDeferredScheduleTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'ser-2' });
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked']);
  service.dismiss();
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked']);
  scheduleGates[0]();
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked', 'schedule-completed', 'cancel-invoked']);
  assert.equal(pending.size, 0);
});

test('native serialization: adjusting while a schedule is in flight ends with the adjusted time pending', async () => {
  const { service, events, pending, scheduleGates } = createDeferredScheduleTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'ser-3' });
  await flushNative();
  const adjusted = service.adjustMinutes(5);
  await flushNative();
  // The adjustment's schedule waits for the in-flight one to settle.
  assert.deepEqual(events, ['schedule-invoked']);
  scheduleGates[0]();
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked', 'schedule-completed', 'schedule-invoked']);
  scheduleGates[1]();
  await flushNative();
  assert.equal(pending.size, 1);
  assert.equal([...pending.values()][0].schedule.at.getTime(), adjusted.endsAt);
});

test('native serialization: replacing the timer while a schedule is in flight ends with the replacement pending', async () => {
  const { service, events, pending, scheduleGates } = createDeferredScheduleTimerService();
  service.start({ durationMinutes: 15, sourceEntryId: 'ser-4a' });
  await flushNative();
  const replacement = service.start({ durationMinutes: 30, sourceEntryId: 'ser-4b' });
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked']);
  scheduleGates[0]();
  await flushNative();
  assert.deepEqual(events, ['schedule-invoked', 'schedule-completed', 'schedule-invoked']);
  scheduleGates[1]();
  await flushNative();
  assert.equal(pending.size, 1);
  assert.equal([...pending.values()][0].schedule.at.getTime(), replacement.endsAt);
});

test('native: no plugin calls when the shell is not native', async () => {
  const { service, calls } = createNativeTimerService({ native: false });
  service.start({ durationMinutes: 15, sourceEntryId: 'entry-10' });
  service.adjustMinutes(1);
  service.stop();
  service.dismiss();
  await flushNative();
  assert.equal(calls.checkPermissions, 0);
  assert.equal(calls.schedule.length, 0);
  assert.equal(calls.cancel.length, 0);
});

// --- Live Activity mirror (Phase 3 Step 2, project-owned bridge) ---

const TIMER_STORAGE_KEY = 'lando-world:lee-lees-tracker:pre-meal-timer:v1';

function createLiveActivityService({ seedTimer = null, withBridge = true, startResult = { started: true }, startError = null, endError = null } = {}) {
  const values = new Map();
  if (seedTimer) values.set(TIMER_STORAGE_KEY, JSON.stringify(seedTimer));
  const lnCalls = { schedule: [], cancel: [] };
  const lnPlugin = {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    schedule: async (arg) => { lnCalls.schedule.push(arg); },
    cancel: async (arg) => { lnCalls.cancel.push(arg); },
  };
  const laCalls = { start: [], update: [], end: 0 };
  const laPlugin = {
    start: async (arg) => { laCalls.start.push(arg); if (startError) throw startError; return startResult; },
    update: async (arg) => { laCalls.update.push(arg); return { updated: true }; },
    end: async () => { laCalls.end += 1; if (endError) throw endError; return { ended: 1 }; },
  };
  const capacitor = {
    isNativePlatform: () => true,
    Plugins: { LocalNotifications: lnPlugin },
  };
  if (withBridge) {
    capacitor.Plugins.LLTTimerLiveActivity = laPlugin;
  }
  const context = {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    window: { Capacitor: capacitor },
    Date,
    Number,
    JSON,
    Math,
  };
  vm.runInNewContext(fs.readFileSync('js/lee-lee-pre-meal-timer.js', 'utf8'), context);
  return { service: context.window.LeeLeePreMealTimer, lnCalls, laCalls, laPlugin, context };
}

test('live activity: starting a timer starts the activity and still schedules the notification', async () => {
  const { service, lnCalls, laCalls } = createLiveActivityService();
  await flushNative();
  const endsBefore = laCalls.end;
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'la-1', sourceEntry: { type: 'Lunch', mealCarbs: 30 } });
  await flushNative();
  assert.equal(laCalls.start.length, 1);
  assert.deepEqual({ ...laCalls.start[0] }, {
    purpose: 'pre-meal',
    title: 'Pre-Meal Timer',
    startedAt: timer.startedAt,
    endsAt: timer.endsAt,
  });
  // Step 1 regression guard: the notification mirror is untouched.
  assert.equal(lnCalls.schedule.length, 1);
  assert.equal(lnCalls.schedule[0].notifications[0].sound, 'llt-timer-alert.wav');
  assert.equal(laCalls.end, endsBefore);
});

test('live activity: low-glucose recheck uses the recheck title and 15 minutes', async () => {
  const { service, laCalls } = createLiveActivityService();
  await flushNative();
  const startedAt = Date.now();
  service.start({ purpose: 'low-glucose-recheck', episodeId: 'ep-9', startedAt, durationMinutes: 45 });
  await flushNative();
  assert.equal(laCalls.start.length, 1);
  assert.equal(laCalls.start[0].title, 'Recheck Glucose');
  assert.equal(laCalls.start[0].purpose, 'low-glucose-recheck');
  assert.equal(laCalls.start[0].endsAt, startedAt + 15 * 60 * 1000);
});

test('live activity: adjust updates endsAt; stop and dismiss end the activity', async () => {
  const { service, laCalls } = createLiveActivityService();
  await flushNative();
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'la-2' });
  await flushNative();
  const adjusted = service.adjustMinutes(2);
  await flushNative();
  assert.deepEqual(laCalls.update.map((arg) => arg.endsAt), [adjusted.endsAt]);
  assert.equal(adjusted.endsAt, timer.endsAt + 2 * 60 * 1000);
  const endsBeforeStop = laCalls.end;
  service.stop();
  await flushNative();
  assert.equal(laCalls.end, endsBeforeStop + 1);
  service.start({ durationMinutes: 15, sourceEntryId: 'la-3' });
  await flushNative();
  const endsBeforeDismiss = laCalls.end;
  service.dismiss();
  await flushNative();
  assert.equal(laCalls.end, endsBeforeDismiss + 1);
});

test('live activity: a stop issued while start is in flight ends only after the start settles', async () => {
  const { service, laPlugin } = createLiveActivityService();
  await flushNative();
  const order = [];
  let releaseStart;
  laPlugin.start = async () => {
    order.push('start-begin');
    await new Promise((resolve) => { releaseStart = resolve; });
    order.push('start-end');
    return { started: true };
  };
  laPlugin.end = async () => { order.push('end'); return { ended: 1 }; };
  service.start({ durationMinutes: 15, sourceEntryId: 'la-4' });
  await flushNative();
  assert.deepEqual(order, ['start-begin']);
  // The stop lands while the bridge start is still in flight; its end
  // operation must queue behind the start, not overtake it.
  service.stop();
  await flushNative();
  assert.deepEqual(order, ['start-begin']);
  releaseStart();
  await flushNative();
  assert.deepEqual(order, ['start-begin', 'start-end', 'end']);
});

test('live activity: reconcile on load adopts a running timer and ends an expired one', async () => {
  const now = Date.now();
  const running = {
    version: 1, purpose: 'pre-meal', status: 'active',
    startedAt: now - 60 * 1000, endsAt: now + 14 * 60 * 1000, durationMinutes: 15,
    sourceEntryId: 'la-5', sourceEntry: null, episodeId: null, scheduleId: null,
  };
  const adopted = createLiveActivityService({ seedTimer: running });
  await flushNative();
  assert.equal(adopted.laCalls.start.length, 1);
  assert.equal(adopted.laCalls.start[0].startedAt, running.startedAt);
  assert.equal(adopted.laCalls.start[0].endsAt, running.endsAt);
  assert.equal(adopted.laCalls.end, 0);

  const expired = { ...running, startedAt: now - 16 * 60 * 1000, endsAt: now - 60 * 1000, sourceEntryId: 'la-6' };
  const cleaned = createLiveActivityService({ seedTimer: expired });
  await flushNative();
  assert.equal(cleaned.laCalls.start.length, 0);
  assert.equal(cleaned.laCalls.end, 1);
  assert.equal(cleaned.service.getTimer().status, 'completed');
});

test('live activity: disabled activities and a missing bridge never affect the timer or notification', async () => {
  const disabled = createLiveActivityService({ startResult: { started: false, reason: 'disabled' } });
  await flushNative();
  const timer = disabled.service.start({ durationMinutes: 15, sourceEntryId: 'la-7' });
  await flushNative();
  assert.equal(timer.status, 'active');
  assert.equal(disabled.lnCalls.schedule.length, 1);
  disabled.service.stop();
  await flushNative();
  assert.equal(disabled.service.getTimer().status, 'stopped');

  const noBridge = createLiveActivityService({ withBridge: false });
  await flushNative();
  const timer2 = noBridge.service.start({ durationMinutes: 15, sourceEntryId: 'la-8' });
  await flushNative();
  assert.equal(timer2.status, 'active');
  assert.equal(noBridge.lnCalls.schedule.length, 1);
  assert.equal(noBridge.laCalls.start.length, 0);
});

test('live activity: a rejecting bridge never affects the timer or notification', async () => {
  // The Plugins entry is a bridge proxy even when the native plugin is
  // unregistered; calling it rejects with code UNIMPLEMENTED. The
  // rejection is a display-only failure: timer and Step 1 stay intact.
  const notImplemented = Object.assign(
    new Error('"LLTTimerLiveActivity" plugin is not implemented on ios'),
    { code: 'UNIMPLEMENTED' },
  );
  const { service, laCalls, lnCalls } = createLiveActivityService({ startError: notImplemented });
  await flushNative();
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'la-dbg-3' });
  await flushNative();
  assert.equal(laCalls.start.length, 1);
  assert.equal(timer.status, 'active');
  assert.equal(lnCalls.schedule.length, 1);
});

test('live activity: an end rejection is swallowed and the timer still stops', async () => {
  const endFailure = Object.assign(new Error('end blew up'), { code: 'UNIMPLEMENTED' });
  const { service, laCalls } = createLiveActivityService({ endError: endFailure });
  await flushNative();
  service.start({ durationMinutes: 15, sourceEntryId: 'la-dbg-4' });
  await flushNative();
  service.stop();
  await flushNative();
  assert.equal(laCalls.end >= 1, true);
  assert.equal(service.getTimer().status, 'stopped');
});

// --- AlarmKit mirror (Phase 3 Step 3, project-owned bridge) ---
// The alarm is tried first inside the same serialized operation as
// the notification mirror; the local notification is the fallback
// whenever the alarm cannot be scheduled. Exactly one expiry alert
// is ever pending.

function createAlarmService({ alarmResult = { scheduled: true }, alarmError = null } = {}) {
  const values = new Map();
  const lnCalls = { schedule: [], cancel: [] };
  const lnPlugin = {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    schedule: async (arg) => { lnCalls.schedule.push(arg); },
    cancel: async (arg) => { lnCalls.cancel.push(arg); },
  };
  const alarmCalls = { schedule: [], cancel: 0 };
  const alarmPlugin = {
    schedule: async (arg) => { alarmCalls.schedule.push(arg); if (alarmError) throw alarmError; return alarmResult; },
    cancel: async () => { alarmCalls.cancel += 1; return { cancelled: true }; },
  };
  const context = {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    window: {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: { LocalNotifications: lnPlugin, LLTTimerAlarm: alarmPlugin },
      },
    },
    Date,
    Number,
    JSON,
    Math,
  };
  vm.runInNewContext(fs.readFileSync('js/lee-lee-pre-meal-timer.js', 'utf8'), context);
  return { service: context.window.LeeLeePreMealTimer, lnCalls, alarmCalls, alarmPlugin };
}

test('alarm: a scheduled alarm replaces the notification as the expiry alert', async () => {
  const { service, lnCalls, alarmCalls } = createAlarmService();
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'ak-1' });
  await flushNative();
  assert.deepEqual(alarmCalls.schedule.map((arg) => ({ ...arg })), [
    { title: 'Pre-Meal Timer', endsAt: timer.endsAt },
  ]);
  // No fallback notification is scheduled, and any earlier one is cleared.
  assert.equal(lnCalls.schedule.length, 0);
  assert.equal(lnCalls.cancel.length, 1);
  assert.equal(lnCalls.cancel[0].notifications[0].id, 7331);
});

test('alarm: low-glucose recheck alarm uses the recheck title and 15 minutes', async () => {
  const { service, alarmCalls } = createAlarmService();
  const startedAt = Date.now();
  service.start({ purpose: 'low-glucose-recheck', episodeId: 'ep-ak', startedAt, durationMinutes: 45 });
  await flushNative();
  assert.deepEqual(alarmCalls.schedule.map((arg) => ({ ...arg })), [
    { title: 'Recheck Glucose', endsAt: startedAt + 15 * 60 * 1000 },
  ]);
});

test('alarm: denied or unsupported authorization falls back to the notification', async () => {
  for (const reason of ['denied', 'unsupported', 'error']) {
    const { service, lnCalls, alarmCalls } = createAlarmService({
      alarmResult: { scheduled: false, reason },
    });
    const timer = service.start({ durationMinutes: 15, sourceEntryId: `ak-${reason}` });
    await flushNative();
    assert.equal(alarmCalls.schedule.length, 1);
    assert.equal(lnCalls.schedule.length, 1);
    assert.equal(lnCalls.schedule[0].notifications[0].schedule.at.getTime(), timer.endsAt);
    assert.equal(lnCalls.schedule[0].notifications[0].sound, 'llt-timer-alert.wav');
  }
});

test('alarm: a rejecting bridge (older native shell) falls back to the notification', async () => {
  const notImplemented = Object.assign(
    new Error('"LLTTimerAlarm" plugin is not implemented on ios'),
    { code: 'UNIMPLEMENTED' },
  );
  const { service, lnCalls } = createAlarmService({ alarmError: notImplemented });
  const timer = service.start({ durationMinutes: 15, sourceEntryId: 'ak-unimpl' });
  await flushNative();
  assert.equal(timer.status, 'active');
  assert.equal(lnCalls.schedule.length, 1);
});

test('alarm: adjust reschedules the alarm; stop and dismiss cancel it', async () => {
  const { service, lnCalls, alarmCalls } = createAlarmService();
  service.start({ durationMinutes: 15, sourceEntryId: 'ak-2' });
  await flushNative();
  const adjusted = service.adjustMinutes(2);
  await flushNative();
  assert.equal(alarmCalls.schedule.length, 2);
  assert.equal(alarmCalls.schedule[1].endsAt, adjusted.endsAt);
  assert.equal(lnCalls.schedule.length, 0);
  service.stop();
  await flushNative();
  assert.equal(alarmCalls.cancel, 1);
  service.start({ durationMinutes: 15, sourceEntryId: 'ak-3' });
  await flushNative();
  service.dismiss();
  await flushNative();
  assert.equal(alarmCalls.cancel, 2);
});

test('alarm: a superseded start never schedules (or prompts for) its alarm', async () => {
  const { service, alarmCalls } = createAlarmService();
  service.start({ durationMinutes: 15, sourceEntryId: 'ak-4a' });
  const adjusted = service.adjustMinutes(5);
  await flushNative();
  assert.equal(alarmCalls.schedule.length, 1);
  assert.equal(alarmCalls.schedule[0].endsAt, adjusted.endsAt);
});

test('alarm: stopping while an alarm schedule is in flight still cancels it', async () => {
  const { service, alarmCalls, alarmPlugin } = createAlarmService();
  const order = [];
  let releaseSchedule;
  alarmPlugin.schedule = async () => {
    order.push('schedule-begin');
    await new Promise((resolve) => { releaseSchedule = resolve; });
    order.push('schedule-end');
    return { scheduled: true };
  };
  alarmPlugin.cancel = async () => { order.push('cancel'); return { cancelled: true }; };
  service.start({ durationMinutes: 15, sourceEntryId: 'ak-5' });
  await flushNative();
  assert.deepEqual(order, ['schedule-begin']);
  service.stop();
  await flushNative();
  // The cancel is serialized behind the in-flight schedule.
  assert.deepEqual(order, ['schedule-begin']);
  releaseSchedule();
  await flushNative();
  assert.deepEqual(order, ['schedule-begin', 'schedule-end', 'cancel']);
  assert.equal(alarmCalls.schedule.length, 0);
});
