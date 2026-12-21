import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/theme-manager.js', import.meta.url), 'utf8');

function createThemeRuntime(options = {}) {
  const store = new Map();
  if (options.storedPreference) {
    store.set('landos_world_appearance_preference_v1', options.storedPreference);
  }
  if (options.storedOverrides !== undefined) {
    store.set('landos_world_app_appearance_overrides_v1', options.storedOverrides);
  }
  const dispatched = [];
  const listeners = new Set();
  const meta = {
    content: '',
    setAttribute(name, value) {
      if (name === 'content') this.content = value;
    },
  };
  const mediaQuery = {
    matches: Boolean(options.systemPrefersDark),
    addEventListener(type, callback) {
      if (type === 'change') listeners.add(callback);
    },
  };
  let overrideWritesFailing = Boolean(options.overrideWritesFailing);
  const failIfQuotaExhausted = (key) => {
    if (overrideWritesFailing && key === 'landos_world_app_appearance_overrides_v1') {
      const error = new Error('quota exceeded');
      error.name = 'QuotaExceededError';
      throw error;
    }
  };
  const context = vm.createContext({
    // Browsers expose window.CustomEvent as a global; mirror that here.
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { failIfQuotaExhausted(key); store.set(key, String(value)); },
      removeItem: (key) => { failIfQuotaExhausted(key); store.delete(key); },
    },
    document: {
      documentElement: {
        dataset: {},
        style: {},
      },
      querySelectorAll: (selector) => (selector === 'meta[name="theme-color"]' ? [meta] : []),
    },
    window: {
      matchMedia: () => mediaQuery,
      location: { hash: options.hash || '' },
      dispatchEvent: (event) => { dispatched.push(event); },
      CustomEvent: class CustomEvent {
        constructor(type, init) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
    },
  });
  vm.runInContext(source, context);
  return {
    api: context.window.LandosTheme,
    root: context.document.documentElement,
    meta,
    store,
    dispatched,
    setSystemPrefersDark(value) {
      mediaQuery.matches = Boolean(value);
      listeners.forEach((callback) => callback({ matches: mediaQuery.matches }));
    },
    setOverrideWritesFailing(value) {
      overrideWritesFailing = Boolean(value);
    },
  };
}

test('theme preference defaults to system for new users', () => {
  const runtime = createThemeRuntime();
  assert.equal(runtime.api.getState().preference, 'system');
  assert.equal(runtime.store.get(runtime.api.STORAGE_KEY), undefined);
});

test('system preference resolves from the current OS color scheme', () => {
  assert.equal(createThemeRuntime({ systemPrefersDark: false }).api.getState().effectiveTheme, 'light');
  assert.equal(createThemeRuntime({ systemPrefersDark: true }).api.getState().effectiveTheme, 'dark');
});

test('explicit light and dark preferences override the OS color scheme', () => {
  assert.equal(createThemeRuntime({ storedPreference: 'light', systemPrefersDark: true }).api.getState().effectiveTheme, 'light');
  assert.equal(createThemeRuntime({ storedPreference: 'dark', systemPrefersDark: false }).api.getState().effectiveTheme, 'dark');
});

test('system preference updates live when the OS color scheme changes', () => {
  const runtime = createThemeRuntime({ systemPrefersDark: false });
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  runtime.setSystemPrefersDark(true);
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  assert.equal(runtime.root.dataset.theme, 'dark');
  assert.equal(runtime.meta.content, '#000000');
});

test('explicit preferences ignore live OS color scheme changes', () => {
  const runtime = createThemeRuntime({ storedPreference: 'light', systemPrefersDark: false });
  runtime.setSystemPrefersDark(true);
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  assert.equal(runtime.root.dataset.theme, 'light');
});

test('setPreference persists locally and reapplies the root theme attributes', () => {
  const runtime = createThemeRuntime({ systemPrefersDark: false });
  runtime.api.setPreference('dark');
  assert.equal(runtime.store.get(runtime.api.STORAGE_KEY), 'dark');
  assert.equal(runtime.root.dataset.appearancePreference, 'dark');
  assert.equal(runtime.root.dataset.theme, 'dark');
  assert.equal(runtime.root.style.colorScheme, 'dark');
});

const OVERRIDES_KEY = 'landos_world_app_appearance_overrides_v1';

test('deep-link into an overridden app paints its theme at init, not the global', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ 'levi-school-agenda': 'light' }),
    hash: '#/levi-school-agenda',
  });
  const state = runtime.api.getState();
  assert.equal(state.preference, 'dark');
  assert.equal(state.effectiveTheme, 'light');
  assert.equal(state.activeRoute, 'levi-school-agenda');
  assert.deepEqual({ ...state.appOverrides }, { 'levi-school-agenda': 'light' });
  assert.equal(runtime.root.dataset.theme, 'light');
  assert.equal(runtime.root.dataset.appearancePreference, 'dark');
  assert.equal(runtime.root.style.colorScheme, 'light');
  assert.equal(runtime.meta.content, '#f6f8fb');
});

test('launcher, Settings and Death on Notecards always use the global preference', () => {
  const storedOverrides = JSON.stringify({
    home: 'light', settings: 'light',
    'death-on-notecards': 'light', 'levi-school-agenda': 'light',
  });
  for (const hash of ['', '#/', '#/settings']) {
    const runtime = createThemeRuntime({ storedPreference: 'dark', storedOverrides, hash });
    assert.equal(runtime.api.getState().effectiveTheme, 'dark', `hash ${hash || '(empty)'}`);
    // Non-override routes are pruned from the stored map on read.
    assert.deepEqual({ ...runtime.api.getState().appOverrides }, { 'levi-school-agenda': 'light' });
  }
  const runtime = createThemeRuntime({ storedPreference: 'dark', storedOverrides });
  runtime.api.setActiveRoute('death-on-notecards');
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  assert.equal(runtime.api.getAppOverride('death-on-notecards'), 'default');
});

test('navigating app to launcher to another app flips the effective theme each time', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ 'levi-school-agenda': 'light', weather: 'dark' }),
    systemPrefersDark: false,
  });
  assert.equal(runtime.api.getState().effectiveTheme, 'dark'); // launcher
  runtime.api.setActiveRoute('levi-school-agenda');
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  assert.equal(runtime.meta.content, '#f6f8fb');
  runtime.api.setActiveRoute('home');
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  assert.equal(runtime.meta.content, '#000000');
  runtime.api.setActiveRoute('weather');
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  runtime.api.setActiveRoute('settings');
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
});

test('setAppOverride persists per app, Default clears it, and the global is untouched', () => {
  const runtime = createThemeRuntime({ storedPreference: 'dark' });
  runtime.api.setAppOverride('levi-school-agenda', 'light');
  assert.equal(runtime.api.getAppOverride('levi-school-agenda'), 'light');
  assert.equal(runtime.store.get(OVERRIDES_KEY), JSON.stringify({ 'levi-school-agenda': 'light' }));
  assert.equal(runtime.store.get(runtime.api.STORAGE_KEY), 'dark');
  // Editing from Settings (global surface) does not flip the current theme.
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  runtime.api.setActiveRoute('levi-school-agenda');
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  runtime.api.setAppOverride('levi-school-agenda', 'default');
  assert.equal(runtime.api.getAppOverride('levi-school-agenda'), 'default');
  assert.equal(runtime.store.get(OVERRIDES_KEY), undefined);
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
});

test('changing the global preference does not stomp an app override', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ 'levi-school-agenda': 'light' }),
    hash: '#/levi-school-agenda',
  });
  runtime.api.setPreference('light');
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  runtime.api.setPreference('dark');
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  runtime.api.setActiveRoute('home');
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
});

test('OS appearance changes only affect surfaces following System', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'system',
    storedOverrides: JSON.stringify({ 'levi-school-agenda': 'light' }),
    systemPrefersDark: false,
    hash: '#/levi-school-agenda',
  });
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  runtime.setSystemPrefersDark(true);
  assert.equal(runtime.api.getState().effectiveTheme, 'light'); // override wins over OS
  runtime.api.setActiveRoute('weather'); // Default app follows System
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  runtime.setSystemPrefersDark(false);
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
  runtime.api.setActiveRoute('levi-school-agenda');
  assert.equal(runtime.api.getState().effectiveTheme, 'light');
});

test('corrupt or invalid stored overrides fall back to Default without throwing', () => {
  for (const storedOverrides of ['{', '[]', '"light"', '42', 'null']) {
    const runtime = createThemeRuntime({
      storedPreference: 'dark', storedOverrides, hash: '#/levi-school-agenda',
    });
    assert.equal(runtime.api.getState().effectiveTheme, 'dark', storedOverrides);
    assert.deepEqual({ ...runtime.api.getState().appOverrides }, {});
  }
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({
      'levi-school-agenda': 'purple', weather: 'system', '': 'light', 'violet-dineros': 'light',
    }),
    hash: '#/levi-school-agenda',
  });
  assert.equal(runtime.api.getState().effectiveTheme, 'dark');
  assert.deepEqual({ ...runtime.api.getState().appOverrides }, { 'violet-dineros': 'light' });
});

test('setAppOverride ignores shell routes and bad ids; bad themes clear the override', () => {
  const runtime = createThemeRuntime({ storedPreference: 'dark' });
  for (const appId of ['home', 'settings', 'death-on-notecards', '', null, 42]) {
    runtime.api.setAppOverride(appId, 'light');
  }
  assert.deepEqual({ ...runtime.api.getState().appOverrides }, {});
  assert.equal(runtime.store.get(OVERRIDES_KEY), undefined);
  runtime.api.setAppOverride('weather', 'light');
  runtime.api.setAppOverride('weather', 'purple');
  assert.equal(runtime.api.getAppOverride('weather'), 'default');
});

test('subscribers and appearancechange events see the effective theme per route', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ 'levi-school-agenda': 'light' }),
  });
  const seen = [];
  runtime.api.subscribe((state) => seen.push(`${state.activeRoute}:${state.effectiveTheme}`));
  runtime.api.setActiveRoute('levi-school-agenda');
  runtime.api.setActiveRoute('home');
  assert.deepEqual(seen, ['home:dark', 'levi-school-agenda:light', 'home:dark']);
  const events = runtime.dispatched.filter((event) => event.type === 'landos:appearancechange');
  assert.equal(events.at(-1).detail.effectiveTheme, 'dark');
  assert.equal(events.at(-1).detail.preference, 'dark');
});

test('getState returns a copy of the overrides map', () => {
  const runtime = createThemeRuntime({
    storedOverrides: JSON.stringify({ weather: 'light' }),
  });
  runtime.api.getState().appOverrides.weather = 'dark';
  assert.equal(runtime.api.getAppOverride('weather'), 'light');
});

// Concurrent tabs share localStorage but each holds its own in-memory map.
// Writing directly to the backing store after init simulates the other tab.
test('setAppOverride preserves another tab\u2019s edit to a different app', () => {
  const runtime = createThemeRuntime({ storedPreference: 'dark' });
  runtime.store.set(OVERRIDES_KEY, JSON.stringify({ weather: 'light' }));
  runtime.api.setAppOverride('levi-school-agenda', 'light');
  assert.deepEqual(
    JSON.parse(runtime.store.get(OVERRIDES_KEY)),
    { weather: 'light', 'levi-school-agenda': 'light' },
  );
  assert.deepEqual(
    { ...runtime.api.getState().appOverrides },
    { weather: 'light', 'levi-school-agenda': 'light' },
  );
});

test('clearing one override preserves another tab\u2019s edit', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ 'levi-school-agenda': 'light' }),
  });
  runtime.store.set(
    OVERRIDES_KEY,
    JSON.stringify({ 'levi-school-agenda': 'light', weather: 'dark' }),
  );
  runtime.api.setAppOverride('levi-school-agenda', 'default');
  assert.deepEqual(JSON.parse(runtime.store.get(OVERRIDES_KEY)), { weather: 'dark' });
  assert.deepEqual({ ...runtime.api.getState().appOverrides }, { weather: 'dark' });
});

test('concurrent edits to the same app resolve to the latest writer for that app only', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ weather: 'light', 'violet-dineros': 'light' }),
  });
  runtime.store.set(
    OVERRIDES_KEY,
    JSON.stringify({ weather: 'dark', 'violet-dineros': 'light' }),
  );
  runtime.api.setAppOverride('weather', 'light');
  assert.deepEqual(
    JSON.parse(runtime.store.get(OVERRIDES_KEY)),
    { weather: 'light', 'violet-dineros': 'light' },
  );
});

test('setAppOverride still normalizes a corrupt stored map written by another tab', () => {
  const runtime = createThemeRuntime({ storedPreference: 'dark' });
  runtime.store.set(OVERRIDES_KEY, '{');
  runtime.api.setAppOverride('weather', 'light');
  assert.deepEqual(JSON.parse(runtime.store.get(OVERRIDES_KEY)), { weather: 'light' });
  runtime.store.set(OVERRIDES_KEY, JSON.stringify({ settings: 'light', weather: 'purple' }));
  runtime.api.setAppOverride('levi-school-agenda', 'dark');
  assert.deepEqual(JSON.parse(runtime.store.get(OVERRIDES_KEY)), { 'levi-school-agenda': 'dark' });
});

// Quota exhaustion: an override whose write failed lives only in memory.
// Changing another app re-reads storage (concurrent-tab fix) and must not
// discard the unsaved change.
test('unsaved overrides survive later changes while writes fail, then persist on recovery', () => {
  const runtime = createThemeRuntime({ storedPreference: 'dark', overrideWritesFailing: true });
  runtime.api.setAppOverride('levi-school-agenda', 'light');
  assert.equal(runtime.api.getAppOverride('levi-school-agenda'), 'light');
  assert.equal(runtime.store.get(OVERRIDES_KEY), undefined);

  runtime.api.setAppOverride('weather', 'dark');
  assert.deepEqual(
    { ...runtime.api.getState().appOverrides },
    { 'levi-school-agenda': 'light', weather: 'dark' },
  );
  assert.equal(runtime.api.getAppOverride('levi-school-agenda'), 'light');

  // Clearing while writes still fail is also preserved as unsaved.
  runtime.api.setAppOverride('levi-school-agenda', 'default');
  assert.deepEqual({ ...runtime.api.getState().appOverrides }, { weather: 'dark' });

  // Once writes recover, the next change persists the full merged map:
  // previously unsaved Weather included, cleared LSA absent.
  runtime.setOverrideWritesFailing(false);
  runtime.api.setAppOverride('violet-dineros', 'light');
  assert.deepEqual(
    JSON.parse(runtime.store.get(OVERRIDES_KEY)),
    { weather: 'dark', 'violet-dineros': 'light' },
  );
});

test('a failed clear (removeItem) does not resurrect the stored override', () => {
  const runtime = createThemeRuntime({
    storedPreference: 'dark',
    storedOverrides: JSON.stringify({ weather: 'light' }),
    overrideWritesFailing: true,
  });
  runtime.api.setAppOverride('weather', 'default');
  assert.equal(runtime.api.getAppOverride('weather'), 'default');
  runtime.api.setAppOverride('levi-school-agenda', 'dark');
  assert.deepEqual(
    { ...runtime.api.getState().appOverrides },
    { 'levi-school-agenda': 'dark' },
  );
  runtime.setOverrideWritesFailing(false);
  runtime.api.setAppOverride('violet-dineros', 'light');
  assert.deepEqual(
    JSON.parse(runtime.store.get(OVERRIDES_KEY)),
    { 'levi-school-agenda': 'dark', 'violet-dineros': 'light' },
  );
});

test('unsaved changes coexist with another tab\u2019s persisted edits, without later resurrection', () => {
  const runtime = createThemeRuntime({ storedPreference: 'dark', overrideWritesFailing: true });
  runtime.api.setAppOverride('levi-school-agenda', 'light'); // unsaved
  // Another tab persists an edit to a third app meanwhile.
  runtime.store.set(OVERRIDES_KEY, JSON.stringify({ weather: 'dark' }));
  runtime.api.setAppOverride('violet-dineros', 'light'); // still failing
  assert.deepEqual(
    { ...runtime.api.getState().appOverrides },
    { weather: 'dark', 'levi-school-agenda': 'light', 'violet-dineros': 'light' },
  );
  assert.deepEqual(JSON.parse(runtime.store.get(OVERRIDES_KEY)), { weather: 'dark' });

  // Recovery persists everything merged.
  runtime.setOverrideWritesFailing(false);
  runtime.api.setAppOverride('road-bike-checklist', 'dark');
  assert.deepEqual(
    JSON.parse(runtime.store.get(OVERRIDES_KEY)),
    {
      weather: 'dark', 'levi-school-agenda': 'light',
      'violet-dineros': 'light', 'road-bike-checklist': 'dark',
    },
  );

  // After a successful write, another tab's deletion must not be undone
  // by stale in-memory state on a later unrelated change.
  runtime.store.set(
    OVERRIDES_KEY,
    JSON.stringify({
      'levi-school-agenda': 'light', 'violet-dineros': 'light', 'road-bike-checklist': 'dark',
    }),
  );
  runtime.api.setAppOverride('violet-dineros', 'default');
  assert.deepEqual(
    JSON.parse(runtime.store.get(OVERRIDES_KEY)),
    { 'levi-school-agenda': 'light', 'road-bike-checklist': 'dark' },
  );
  assert.equal(runtime.api.getAppOverride('weather'), 'default');
});
