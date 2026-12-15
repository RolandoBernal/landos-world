(function () {
  'use strict';

  const STORAGE_KEY = 'lando-world:lee-lees-tracker:pre-meal-timer:v1';
  const SETTINGS_KEY = 'lando-world:lee-lees-tracker:pre-meal-timer-settings:v1';
  const MINUTES_MIN = 1;
  const MINUTES_MAX = 60;
  const DEFAULT_SETTINGS = Object.freeze({ enabled: true, durationMinutes: 15 });

  function read(key, fallback) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_error) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_error) {
      return false;
    }
  }

  function normalizeDuration(value) {
    const minutes = Number(value);
    if (!Number.isFinite(minutes)) return DEFAULT_SETTINGS.durationMinutes;
    return Math.min(MINUTES_MAX, Math.max(MINUTES_MIN, Math.round(minutes)));
  }

  function getSettings() {
    const stored = read(SETTINGS_KEY, DEFAULT_SETTINGS);
    return { enabled: stored.enabled !== false, durationMinutes: normalizeDuration(stored.durationMinutes) };
  }

  function saveSettings(next) {
    const settings = {
      enabled: next?.enabled !== false,
      durationMinutes: normalizeDuration(next?.durationMinutes),
    };
    return write(SETTINGS_KEY, settings) ? settings : null;
  }

  function getTimer() {
    const timer = read(STORAGE_KEY, null);
    if (!timer || typeof timer !== 'object' || !Number.isFinite(Number(timer.endsAt))) return null;
    return {
      ...timer,
      status: ['active', 'completed', 'stopped'].includes(timer.status) ? timer.status : 'active',
      startedAt: Number(timer.startedAt),
      endsAt: Number(timer.endsAt),
      durationMinutes: normalizeDuration(timer.durationMinutes),
    };
  }

  function persist(timer) {
    return write(STORAGE_KEY, timer);
  }

  // Native mirror (Capacitor shell only): keep one local notification in
  // step with the timer so expiry still reaches the user when the phone is
  // locked or the app is backgrounded. In the PWA/browser there is no
  // Capacitor bridge, so every call below is a no-op. Convenience reminder
  // only — a notification failure must never break the timer.
  //
  // Plugin calls complete asynchronously and not necessarily in issue
  // order, so every schedule/cancel runs through one serialized operation
  // queue: an operation starts only after the previous one has fully
  // settled. Scheduling also re-validates against the stored timer after
  // its permission wait — a stop, dismiss, adjustment, or replacement
  // that landed in between invalidates the pending request. Together:
  // the latest timer state always wins.
  const NOTIFICATION_ID = 7331;

  let nativeOperationQueue = Promise.resolve();

  function enqueueNativeOperation(operation) {
    nativeOperationQueue = nativeOperationQueue.then(operation, operation);
  }

  function nativeNotifications() {
    try {
      if (!window.Capacitor?.isNativePlatform?.()) return null;
      return window.Capacitor.Plugins?.LocalNotifications || null;
    } catch (_error) {
      return null;
    }
  }

  async function cancelNativeNotification(plugin) {
    try {
      await plugin.cancel({ notifications: [{ id: NOTIFICATION_ID }] });
    } catch (_error) { /* ignore */ }
  }

  // AlarmKit mirror (Phase 3 Step 3, iOS 26+ native shell only): a
  // fixed-time system alarm at endsAt, served by a minimal
  // project-owned bridge (LLTTimerAlarmPlugin in the iOS app target).
  // Unlike the notification below, the alarm rings through Silent
  // mode and Focus until stopped. It is tried first inside the same
  // serialized operation as the notification mirror — one queue, so
  // the latest timer state always wins across both — and the local
  // notification remains the fallback whenever the alarm cannot be
  // scheduled: iOS < 26, authorization denied, an older native shell
  // without the bridge (the Plugins proxy rejects UNIMPLEMENTED), or
  // any AlarmKit error. Exactly one of the two is ever pending.
  function nativeAlarm() {
    try {
      if (!window.Capacitor?.isNativePlatform?.()) return null;
      return window.Capacitor.Plugins?.LLTTimerAlarm || null;
    } catch (_error) {
      return null;
    }
  }

  async function cancelNativeAlarm(plugin) {
    try {
      await plugin.cancel({});
    } catch (_error) { /* ignore */ }
  }

  function syncNativeNotification(timer) {
    const plugin = nativeNotifications();
    const alarmPlugin = nativeAlarm();
    if (!plugin && !alarmPlugin) return;
    enqueueNativeOperation(async () => {
      if (!timer || timer.status !== 'active') {
        if (alarmPlugin) await cancelNativeAlarm(alarmPlugin);
        if (plugin) await cancelNativeNotification(plugin);
        return;
      }
      const copy = timer.purpose === 'low-glucose-recheck'
        ? { title: 'Recheck Glucose', body: 'The 15-minute reminder has finished.' }
        : { title: 'Pre-Meal Timer', body: 'Ready to eat.' };
      if (alarmPlugin) {
        // A stop, dismiss, adjustment, or replacement that landed
        // while this operation waited in the queue supersedes it;
        // the newer operation queued behind handles the alarm. This
        // also keeps a superseded timer from triggering the
        // first-time AlarmKit authorization prompt.
        const stored = getTimer();
        if (!stored || stored.status !== 'active'
          || stored.startedAt !== timer.startedAt
          || stored.endsAt !== timer.endsAt) return;
        try {
          const result = await alarmPlugin.schedule({ title: copy.title, endsAt: timer.endsAt });
          if (result?.scheduled) {
            // The alarm is the expiry alert now; clear any fallback
            // notification an earlier sync may have left pending.
            if (plugin) await cancelNativeNotification(plugin);
            return;
          }
        } catch (_error) { /* fall through to the notification */ }
      }
      if (!plugin) return;
      try {
        let permission = await plugin.checkPermissions();
        if (permission.display !== 'granted') {
          if (permission.display === 'denied') return;
          permission = await plugin.requestPermissions();
          if (permission.display !== 'granted') return;
        }
        // The waits above are a race window: if the stored timer is no
        // longer this exact active timer, this request is superseded.
        const current = getTimer();
        if (!current || current.status !== 'active'
          || current.startedAt !== timer.startedAt
          || current.endsAt !== timer.endsAt) return;
        await plugin.schedule({
          notifications: [{
            id: NOTIFICATION_ID,
            title: copy.title,
            body: copy.body,
            // A real sound file, bundled at the app bundle ROOT by the
            // iOS project (ios/App/App/llt-timer-alert.wav, in the App
            // target's Resources). Neither earlier attempt worked on a
            // device: 'default' becomes a named lookup for a file that
            // does not exist, and the plugin's public/-folder-qualified
            // name did not play either (both delivered silently). With
            // the file at the bundle root, the plugin's fallback named
            // lookup resolves it — the location Apple's docs specify.
            sound: 'llt-timer-alert.wav',
            schedule: { at: new Date(timer.endsAt), allowWhileIdle: true },
          }],
        });
      } catch (_error) { /* convenience reminder only */ }
    });
  }

  // Live Activity mirror (Phase 3 Step 2, native shell only): mirror the
  // same timer to an iOS Live Activity so the countdown is visible on the
  // lock screen and in the Dynamic Island while it runs. Served by a
  // minimal project-owned bridge (LLTTimerLiveActivityPlugin in the iOS
  // app target) — no third-party plugin. Fully independent of the
  // notification mirror above: its own serialized queue, and every call
  // failure-swallowing, so neither integration can block or break the
  // other, and a Live Activity problem can never break the timer.
  //
  // LLT stays the single source of truth: the bridge is told what the
  // stored timer says; start is idempotent in the bridge (an activity for
  // the same startedAt is kept or corrected, anything else is replaced);
  // and reconcile runs on load and whenever the app returns to the
  // foreground, so an activity orphaned by a suspension or a relaunch is
  // ended or re-adopted to match the stored timer. A user dismissing the
  // activity on the lock screen only removes the display — the timer and
  // its notification are untouched, and update() then simply no-ops.
  let liveActivityPluginCache;

  function liveActivityPlugin() {
    if (liveActivityPluginCache !== undefined) return liveActivityPluginCache;
    try {
      if (!window.Capacitor?.isNativePlatform?.()) return null;
      // The app never bundles @capacitor/core, so Capacitor.registerPlugin
      // does not exist in this WebView (verified on device 2026-12-02:
      // typeof === 'undefined', with the debug surface recording
      // { plugin: 'missing' } on every call). Plugins registered by the
      // native shell are reached through the pre-registered Plugins
      // namespace instead — the same path the Step 1 mirror uses for
      // LocalNotifications.
      liveActivityPluginCache = window.Capacitor.Plugins?.LLTTimerLiveActivity || null;
      return liveActivityPluginCache;
    } catch (_error) {
      return null;
    }
  }

  let liveActivityQueue = Promise.resolve();

  function enqueueLiveActivityOperation(operation) {
    liveActivityQueue = liveActivityQueue.then(operation, operation);
  }

  function liveActivityTitle(timer) {
    return timer.purpose === 'low-glucose-recheck' ? 'Recheck Glucose' : 'Pre-Meal Timer';
  }

  async function endLiveActivity(plugin) {
    try { await plugin.end({}); } catch (_error) { /* display-only: swallow */ }
  }

  function syncLiveActivity(timer, action) {
    const plugin = liveActivityPlugin();
    if (!plugin) return;
    enqueueLiveActivityOperation(async () => {
      try {
        if (action === 'end') {
          await endLiveActivity(plugin);
          return;
        }
        // Re-validate against the stored timer, as the notification
        // mirror does: a stop, dismiss, adjustment, or replacement that
        // landed while an earlier operation was in flight wins.
        const current = getTimer();
        if (!current || current.status !== 'active' || current.startedAt !== timer.startedAt) {
          if (action === 'start') await endLiveActivity(plugin);
          return;
        }
        if (action === 'start') {
          await plugin.start({
            purpose: current.purpose,
            title: liveActivityTitle(current),
            startedAt: current.startedAt,
            endsAt: current.endsAt,
          });
        } else if (action === 'update') {
          // No live activity (e.g. dismissed by the user on the lock
          // screen) resolves as a no-op in the bridge — the dismissal is
          // respected and the timer itself is unaffected.
          await plugin.update({ endsAt: current.endsAt });
        }
      } catch (_error) { /* display-only: swallow */ }
    });
  }

  function reconcileLiveActivity() {
    const plugin = liveActivityPlugin();
    if (!plugin) return;
    enqueueLiveActivityOperation(async () => {
      try {
        const current = normalize();
        if (current && current.status === 'active') {
          await plugin.start({
            purpose: current.purpose,
            title: liveActivityTitle(current),
            startedAt: current.startedAt,
            endsAt: current.endsAt,
          });
        } else {
          await endLiveActivity(plugin);
        }
      } catch (_error) { /* display-only: swallow */ }
    });
  }

  function normalize(now = Date.now()) {
    const timer = getTimer();
    if (!timer || timer.status !== 'active' || timer.endsAt > now) return timer;
    const completed = { ...timer, status: 'completed', completedAt: new Date(now).toISOString() };
    persist(completed);
    return completed;
  }

  function remainingMs(timer = normalize(), now = Date.now()) {
    if (!timer || timer.status !== 'active') return 0;
    return Math.max(0, timer.endsAt - now);
  }

  function start({ durationMinutes, sourceEntryId, sourceEntry, purpose = 'pre-meal', episodeId = null, scheduleId = null, startedAt } = {}) {
    const now = Number.isFinite(startedAt) ? startedAt : Date.now();
    const minutes = purpose === 'low-glucose-recheck' ? 15 : normalizeDuration(durationMinutes);
    const timer = {
      version: 1,
      purpose, episodeId, scheduleId,
      status: 'active',
      startedAt: now,
      endsAt: now + minutes * 60 * 1000,
      durationMinutes: minutes,
      sourceEntryId: sourceEntryId || '',
      sourceEntry: sourceEntry ? {
        type: sourceEntry.type || '',
        recordTimestamp: sourceEntry.recordTimestamp || '',
        mealCarbs: sourceEntry.mealCarbs,
        administeredInsulinUnits: sourceEntry.administeredInsulinUnits,
      } : null,
    };
    if (!persist(timer)) return null;
    syncNativeNotification(timer);
    syncLiveActivity(timer, 'start');
    return timer;
  }

  function stop() {
    const timer = getTimer();
    if (!timer) return null;
    const stopped = { ...timer, status: 'stopped', stoppedAt: new Date().toISOString() };
    if (!persist(stopped)) return null;
    syncNativeNotification(stopped);
    syncLiveActivity(stopped, 'end');
    return stopped;
  }

  function dismiss() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      const plugin = nativeNotifications();
      const alarmPlugin = nativeAlarm();
      if (plugin || alarmPlugin) {
        enqueueNativeOperation(async () => {
          if (alarmPlugin) await cancelNativeAlarm(alarmPlugin);
          if (plugin) await cancelNativeNotification(plugin);
        });
      }
      const laPlugin = liveActivityPlugin();
      if (laPlugin) enqueueLiveActivityOperation(() => endLiveActivity(laPlugin));
      return true;
    } catch (_error) {
      return false;
    }
  }

  function adjustMinutes(delta) {
    const timer = normalize();
    if (!timer || timer.status !== 'active') return timer;
    const nextEndsAt = Math.max(Date.now() + 1000, timer.endsAt + Number(delta || 0) * 60 * 1000);
    const adjusted = { ...timer, endsAt: nextEndsAt };
    if (!persist(adjusted)) return timer;
    syncNativeNotification(adjusted);
    syncLiveActivity(adjusted, 'update');
    return adjusted;
  }

  window.LeeLeePreMealTimer = Object.freeze({
    STORAGE_KEY,
    SETTINGS_KEY,
    MINUTES_MIN,
    MINUTES_MAX,
    getSettings,
    saveSettings,
    getTimer,
    normalize,
    remainingMs,
    markCompletionPresented() { const timer = getTimer(); if (timer) persist({ ...timer, completionPresented: true }); },
    start,
    stop,
    dismiss,
    adjustMinutes,
    reconcileLiveActivity,
  });

  // Reconcile the Live Activity with the stored timer whenever the app
  // loads or returns to the foreground: an activity whose timer expired
  // while iOS had the app suspended is ended here (staleDate marks it
  // stale at endsAt but does not remove it), and a still-running timer
  // re-adopts or restarts its activity after a relaunch.
  reconcileLiveActivity();
  try {
    window.addEventListener?.('pageshow', reconcileLiveActivity);
    const doc = window.document;
    doc?.addEventListener?.('visibilitychange', () => {
      if (!doc.hidden) reconcileLiveActivity();
    });
  } catch (_error) { /* ignore */ }
})();
