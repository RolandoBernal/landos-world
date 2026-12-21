(() => {
  const STORAGE_KEY = 'landos_world_appearance_preference_v1';
  const OVERRIDES_STORAGE_KEY = 'landos_world_app_appearance_overrides_v1';
  const PREFERENCES = new Set(['system', 'light', 'dark']);
  const OVERRIDE_THEMES = new Set(['light', 'dark']);
  // Shell surfaces that always follow the global preference: the launcher,
  // LsW Settings (so there is always a way back), and Death on Notecards
  // (external app, excluded from App appearance by Chief). Unknown routes
  // render the launcher, and the router reports them as 'home'.
  const NON_OVERRIDE_ROUTES = new Set(['home', 'settings', 'death-on-notecards']);
  const DARK_QUERY = '(prefers-color-scheme: dark)';
  const THEME_COLORS = {
    light: '#f6f8fb',
    dark: '#000000',
  };

  let preference = 'system';
  let appOverrides = {};
  let activeRoute = 'home';
  let effectiveTheme = 'light';
  let mediaQuery = null;
  const subscribers = new Set();

  function normalizePreference(value) {
    return PREFERENCES.has(value) ? value : 'system';
  }

  function resolveTheme(nextPreference, systemPrefersDark) {
    const normalized = normalizePreference(nextPreference);
    if (normalized === 'light' || normalized === 'dark') return normalized;
    return systemPrefersDark ? 'dark' : 'light';
  }

  // Same hash semantics as the router's normalizeRouteFromHash in index.html:
  // strip a leading '#' and '/', empty means the launcher ('home').
  function normalizeRoute(value) {
    const route = String(value ?? '').replace(/^#\/?/, '').replace(/^\//, '');
    return route || 'home';
  }

  function routeFromHash() {
    try {
      return normalizeRoute(window.location?.hash);
    } catch {
      return 'home';
    }
  }

  function normalizeOverrides(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const normalized = {};
    Object.entries(value).forEach(([appId, theme]) => {
      if (typeof appId !== 'string' || !appId) return;
      if (NON_OVERRIDE_ROUTES.has(appId)) return;
      if (!OVERRIDE_THEMES.has(theme)) return;
      normalized[appId] = theme;
    });
    return normalized;
  }

  function getSystemPrefersDark() {
    try {
      if (!mediaQuery && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        mediaQuery = window.matchMedia(DARK_QUERY);
      }
      return Boolean(mediaQuery?.matches);
    } catch {
      return false;
    }
  }

  function readStoredPreference(storage = globalThis.localStorage) {
    try {
      return normalizePreference(storage?.getItem(STORAGE_KEY));
    } catch {
      return 'system';
    }
  }

  function writeStoredPreference(nextPreference, storage = globalThis.localStorage) {
    const normalized = normalizePreference(nextPreference);
    try {
      storage?.setItem(STORAGE_KEY, normalized);
    } catch {
      /* storage unavailable */
    }
    return normalized;
  }

  function readStoredOverrides(storage = globalThis.localStorage) {
    try {
      const raw = storage?.getItem(OVERRIDES_STORAGE_KEY);
      if (!raw) return {};
      return normalizeOverrides(JSON.parse(raw));
    } catch {
      return {};
    }
  }

  function writeStoredOverrides(nextOverrides, storage = globalThis.localStorage) {
    const normalized = normalizeOverrides(nextOverrides);
    try {
      if (Object.keys(normalized).length) {
        storage?.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(normalized));
      } else {
        storage?.removeItem(OVERRIDES_STORAGE_KEY);
      }
    } catch {
      /* storage unavailable */
    }
    return normalized;
  }

  function resolveEffectiveTheme() {
    if (!NON_OVERRIDE_ROUTES.has(activeRoute)) {
      const override = appOverrides[activeRoute];
      if (OVERRIDE_THEMES.has(override)) return override;
    }
    return resolveTheme(preference, getSystemPrefersDark());
  }

  function updateThemeColor(theme) {
    if (typeof document === 'undefined') return;
    const color = THEME_COLORS[theme] || THEME_COLORS.light;
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', color);
    });
  }

  function applyTheme(options = {}) {
    if (typeof document === 'undefined') return;
    const nextEffectiveTheme = resolveEffectiveTheme();
    const root = document.documentElement;
    root.dataset.appearancePreference = preference;
    root.dataset.theme = nextEffectiveTheme;
    root.style.colorScheme = nextEffectiveTheme;
    updateThemeColor(nextEffectiveTheme);
    const changed = effectiveTheme !== nextEffectiveTheme || options.force;
    effectiveTheme = nextEffectiveTheme;
    if (changed) notify();
  }

  function notify() {
    const detail = getState();
    subscribers.forEach((callback) => callback(detail));
    try {
      window.dispatchEvent(new CustomEvent('landos:appearancechange', { detail }));
    } catch {
      /* CustomEvent may be unavailable in stripped test environments. */
    }
  }

  function setPreference(nextPreference) {
    preference = writeStoredPreference(nextPreference);
    applyTheme({ force: true });
    return getState();
  }

  function getAppOverride(appId) {
    return OVERRIDE_THEMES.has(appOverrides[appId]) ? appOverrides[appId] : 'default';
  }

  function setAppOverride(appId, theme) {
    if (typeof appId !== 'string' || !appId || NON_OVERRIDE_ROUTES.has(appId)) {
      return getState();
    }
    // Re-read the stored map before applying this one change: another tab
    // may have edited a different app since this tab loaded, and merging
    // into the stale in-memory map would silently overwrite that edit.
    // (The global preference needs no such guard — it is a single scalar,
    // so last-writer-wins is already the correct outcome.)
    const nextOverrides = readStoredOverrides();
    if (OVERRIDE_THEMES.has(theme)) {
      nextOverrides[appId] = theme;
    } else {
      // 'default' (or anything unrecognized) clears the override so the app
      // follows the global preference again.
      delete nextOverrides[appId];
    }
    appOverrides = writeStoredOverrides(nextOverrides);
    // Force a notification even when the effective theme is unchanged (the
    // usual case: the override is edited from LsW Settings, which always
    // shows the global theme) so the Settings rows re-sync.
    applyTheme({ force: true });
    return getState();
  }

  function setActiveRoute(route) {
    activeRoute = normalizeRoute(route);
    applyTheme();
    return getState();
  }

  function getState() {
    return {
      preference,
      effectiveTheme,
      systemPrefersDark: getSystemPrefersDark(),
      activeRoute,
      appOverrides: { ...appOverrides },
    };
  }

  function subscribe(callback) {
    if (typeof callback !== 'function') return () => {};
    subscribers.add(callback);
    callback(getState());
    return () => subscribers.delete(callback);
  }

  function handleSystemThemeChange() {
    if (preference !== 'system') return;
    // applyTheme resolves through the active route's override, so an
    // overridden app does not flip when the OS appearance changes, while
    // Default surfaces (and the launcher/Settings) follow the OS.
    applyTheme();
  }

  function bindSystemThemeListener() {
    if (!mediaQuery) getSystemPrefersDark();
    if (!mediaQuery) return;
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleSystemThemeChange);
      return;
    }
    if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(handleSystemThemeChange);
    }
  }

  function init() {
    preference = readStoredPreference();
    appOverrides = readStoredOverrides();
    // This script loads in <head>, before first paint, so reading the hash
    // here means a refresh or deep-link straight into an overridden app
    // paints in that app's theme with no flash of the global theme. The
    // router re-affirms the route via setActiveRoute on every navigation.
    activeRoute = routeFromHash();
    effectiveTheme = resolveEffectiveTheme();
    applyTheme({ force: true });
    bindSystemThemeListener();
    return getState();
  }

  const api = {
    STORAGE_KEY,
    OVERRIDES_STORAGE_KEY,
    PREFERENCES: Array.from(PREFERENCES),
    normalizePreference,
    normalizeOverrides,
    resolveTheme,
    readStoredPreference,
    writeStoredPreference,
    readStoredOverrides,
    writeStoredOverrides,
    getState,
    setPreference,
    getAppOverride,
    setAppOverride,
    setActiveRoute,
    subscribe,
    init,
  };

  if (typeof window !== 'undefined') {
    window.LandosTheme = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  init();
})();
