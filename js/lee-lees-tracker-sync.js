(() => {
  const CONFIG_GLOBAL = 'LEE_LEE_TRACKER_SUPABASE_CONFIG';

  function isUsableSession(session, now = Date.now()) {
    return Boolean(session?.user?.id) && Number.isFinite(session.expires_at)
      && session.expires_at * 1000 > now;
  }

  function resolveAccessState({ environment, authResolved, configured, signedIn, hasStoredSession, productionDataDisabled } = {}) {
    if (environment === 'local-device') return 'local-development-authorized';
    if (!authResolved) return 'resolving';
    if (configured && signedIn) return 'production-authorized';
    // Limited mode: this device signed in successfully before and Supabase's
    // persisted session is still here, but no usable token right now.
    if (configured && hasStoredSession && !productionDataDisabled) return 'offline-calculator';
    return 'denied';
  }

  // Shape-only check of the session Supabase itself persists
  // (sb-<project-ref>-auth-token). Returns a boolean; token values are
  // never logged, copied, or returned. Any format change fails closed.
  function hasStoredSession() {
    try {
      const config = getConfig();
      if (!config.configured) return false;
      const ref = new URL(config.url).hostname.split('.')[0];
      if (!ref) return false;
      const raw = localStorage.getItem(`sb-${ref}-auth-token`);
      if (!raw) return false;
      const stored = JSON.parse(raw);
      return typeof stored?.refresh_token === 'string' && stored.refresh_token.length > 0
        && Boolean(stored?.user?.id);
    } catch (error) {
      return false;
    }
  }

  function describeSignInError(error) {
    const code = String(error?.code || '');
    const status = Number(error?.status);
    if (status === 429 || code.includes('rate_limit')) return 'Too many sign-in attempts. Please wait and try again.';
    if (code === 'invalid_credentials' || status === 400 && /invalid.*(login|credential)/i.test(error?.message || '')) {
      return "The email or password wasn't accepted. Check your information and try again.";
    }
    if (status >= 500 || error?.name === 'AuthRetryableFetchError' || error instanceof TypeError
      || /network|failed to fetch|fetch failed|connection/i.test(error?.message || '')) {
      return 'Unable to connect. Check your connection and try again.';
    }
    return 'Unable to sign in right now. Please try again.';
  }
  const DEVICE_IDENTITY_KEY = 'lando-world:lee-lees-tracker:device-identity:v1';
  const DEVICE_INSTALLATION_ID_KEY = 'lando-world:lee-lees-tracker:device-installation-id:v1';
  const SETTINGS_AUDIT_CACHE_KEY = 'lando-world:lee-lees-tracker:settings-audit-cache:v1';
  const SYNC_METADATA_KEY = 'lando-world:lee-lees-tracker:sync-metadata:v1';
  const SYNC_QUEUE_KEY = 'lando-world:lee-lees-tracker:sync-queue:v1';
  const SYNC_CONFLICTS_KEY = 'lando-world:lee-lees-tracker:sync-conflicts:v1';
  const SHARED_SETTINGS_CACHE_KEY = 'lando-world:lee-lees-tracker:shared-settings-cache:v1';
  const SHARED_SETTINGS_QUEUE_KEY = 'lando-world:lee-lees-tracker:shared-settings-queue:v1';
  const SHARED_SETTINGS_MIGRATION_KEY = 'lando-world:lee-lees-tracker:shared-settings-migration:v1';
  const FOOD_LIBRARY_QUEUE_KEY = 'lando-world:lee-lees-tracker:food-library-queue:v1';
  const LEGACY_MIGRATION_KEY = 'lando-world:lee-lees-tracker:legacy-migration:v1';
  const LEGACY_SNAPSHOT_PREFIX = 'lando-world:lee-lees-tracker:legacy-snapshot:';
  const REMOTE_RECORDS_TABLE = 'lee_lee_records';
  const REMOTE_SHARED_SETTINGS_TABLE = 'lee_lee_shared_settings';
  const REMOTE_FOODS_TABLE = 'lee_lee_foods';
  const REMOTE_SAVED_MEALS_TABLE = 'lee_lee_saved_meals';
  const REMOTE_SETTINGS_AUDIT_TABLE = 'lee_lee_settings_audit';
  const DEVICE_USERS = ['Rolando', 'Emily', 'Levi', 'Violet', 'Unknown'];
  const DETERMINISTIC_ERROR_CATEGORIES = new Set(['low-glucose-compatibility', 'authentication', 'authorization', 'validation', 'conflict', 'missing-record', 'duplicate']);
  // Only these known deterministic settings-validation failures stop automatic retry.
  const PERMANENT_SETTINGS_ERROR_CODES = new Set(['23502', '23514', '22P02', '22023']);
  const SETTINGS_VERSION_REQUIRED_MESSAGE = 'Pending settings require a valid expected version before synchronization.';
  const SETTINGS_AUDIT_REQUIRED_MESSAGE = 'Pending settings require valid audit metadata before synchronization.';
  const SHARED_SETTINGS_SCHEMA_VERSION = 2;
  const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner'];
  const DEFAULT_PLAN_EFFECTIVE_FROM = '2026-07-31';
  const DEFAULT_MEAL_BASE_UNITS_BY_TYPE = Object.freeze({ Breakfast: 5, Lunch: 6, Dinner: 6 });
  const DEFAULT_BEDTIME_BASE_UNITS = 16;
  const DEFAULT_INSULIN_CARB_RATIO_GRAMS = 12;
  const DEFAULT_DOSE_ROUNDING_MODE = 'down';
  const DEFAULT_DOSE_INCREMENT_UNITS = 0.5;
  const DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS = 0.5;
  const DEFAULT_TEMPORARY_EATING_ADJUSTMENT_UNITS = 0.5;
  const TEMPORARY_EATING_ADJUSTMENT_CONTEXTS = ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'];
  const LEGACY_DEFAULT_INSULIN_GUIDANCE = Object.freeze({
    bedtimeBaseUnits: 17,
    insulinCarbRatioGrams: 20,
    doseRoundingMode: 'nearest',
    minimumAllowableDoseUnits: 0,
  });
  const DEFAULT_TARGET_GLUCOSE_MIN = 70;
  const DEFAULT_TARGET_GLUCOSE_MAX = 180;
  const DOSE_ROUNDING_MODES = Object.freeze(['down', 'nearest', 'up']);
  const HIGH_GLUCOSE_CORRECTION_RANGE = Object.freeze({ minGlucose: 550, maxGlucose: null, correctionUnits: 6 });
  const DEFAULT_SHARED_INSULIN_PLAN = Object.freeze({
    id: 'meal_plan_2026_07_31',
    name: 'Current Meal Insulin Plan',
    effectiveFrom: DEFAULT_PLAN_EFFECTIVE_FROM,
    effectiveTo: null,
    mealBaseUnitsByType: { ...DEFAULT_MEAL_BASE_UNITS_BY_TYPE },
    mealBaseUnits: DEFAULT_MEAL_BASE_UNITS_BY_TYPE.Breakfast,
    bedtimeBaseUnits: DEFAULT_BEDTIME_BASE_UNITS,
    insulinCarbRatioGrams: DEFAULT_INSULIN_CARB_RATIO_GRAMS,
    doseRoundingMode: DEFAULT_DOSE_ROUNDING_MODE,
    doseIncrementUnits: DEFAULT_DOSE_INCREMENT_UNITS,
    minimumAllowableDoseUnits: DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
    temporaryEatingAdjustment: {
      enabled: false,
      units: DEFAULT_TEMPORARY_EATING_ADJUSTMENT_UNITS,
      startsAt: '',
      endsAt: '',
      contexts: [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS],
    },
    supportedMealTypes: [...MEAL_TYPES],
    correctionRanges: [
      { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
      { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
      { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
      { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
      { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
      { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
      { ...HIGH_GLUCOSE_CORRECTION_RANGE },
    ],
    notes: '',
    createdAt: `${DEFAULT_PLAN_EFFECTIVE_FROM}T00:00:00.000Z`,
    updatedAt: `${DEFAULT_PLAN_EFFECTIVE_FROM}T00:00:00.000Z`,
  });

  function nowIso() {
    return new Date().toISOString();
  }

  function createId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function getConfig() {
    const config = globalThis[CONFIG_GLOBAL] || {};
    const url = String(config.url || config.supabaseUrl || '').trim();
    const publishableKey = String(config.publishableKey || config.anonKey || '').trim();
    return {
      url,
      publishableKey,
      configured: /^https:\/\/.+\.supabase\.co$/.test(url) && publishableKey.length > 20,
    };
  }

  function getDeviceIdentity() {
    const value = String(localStorage.getItem(DEVICE_IDENTITY_KEY) || '').trim();
    return DEVICE_USERS.includes(value) ? value : '';
  }

  function getDeviceInstallationId() {
    let value = String(localStorage.getItem(DEVICE_INSTALLATION_ID_KEY) || '').trim();
    if (!value) {
      value = createId();
      localStorage.setItem(DEVICE_INSTALLATION_ID_KEY, value);
    }
    return value;
  }

  function getDevicePlatform() {
    const ua = String(globalThis.navigator?.userAgent || '').toLowerCase();
    if (/iphone/.test(ua)) return 'iPhone';
    if (/ipad/.test(ua)) return 'iPad';
    if (/macintosh|mac os/.test(ua)) return 'Mac';
    if (/android/.test(ua)) return 'Android';
    if (/windows/.test(ua)) return 'Windows';
    return 'Browser';
  }

  function getDeviceBrowser() {
    const ua = String(globalThis.navigator?.userAgent || '').toLowerCase();
    if (/edg\//.test(ua)) return 'Edge';
    if (/chrome\//.test(ua) && !/edg\//.test(ua)) return 'Chrome';
    if (/firefox\//.test(ua)) return 'Firefox';
    if (/safari\//.test(ua) && !/chrome\//.test(ua)) return 'Safari';
    return 'Browser';
  }

  function getDeviceLabel() {
    const owner = getDeviceIdentity() || 'Unknown';
    const platform = getDevicePlatform();
    const browser = getDeviceBrowser();
    const hostname = String(globalThis.location?.hostname || '').toLowerCase();
    const localSuffix = ['localhost', '127.0.0.1', '::1'].includes(hostname) ? ' localhost' : '';
    if (platform === 'Mac') return `${owner}’s MacBook ${browser}${localSuffix}`;
    if (platform === 'iPhone') return `${owner}’s iPhone${localSuffix}`;
    if (platform === 'iPad') return `${owner}’s iPad${localSuffix}`;
    return `${owner}’s ${platform}${localSuffix}`;
  }

  function getAppEnvironment() {
    return String(globalThis.location?.hostname || 'localhost');
  }

  function isLocalDevelopmentEnvironment() {
    const hostname = String(globalThis.location?.hostname || '').toLowerCase();
    const protocol = String(globalThis.location?.protocol || '').toLowerCase();
    return protocol === 'http:' && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
  }

  function isLocalDeviceDevelopment() {
    return globalThis.LandoWorldBuildMetadata?.environment === 'local-device';
  }

  function isNativeApp() {
    return Boolean(globalThis.Capacitor?.isNativePlatform?.());
  }

  function isAuthenticationPreview() {
    return globalThis.LandoWorldBuildMetadata?.environment === 'local-auth-preview';
  }

  function isSensorAuthenticationPreview() {
    const metadata = globalThis.LandoWorldBuildMetadata;
    return isAuthenticationPreview() && metadata.sensorPreview === true
      && metadata.previewHttps === true && globalThis.isSecureContext === true;
  }

  // Preview policy is restrictive, never an authorization grant. Auth still owns access.
  function createAuthenticationPreviewTransport(url, fetchImplementation) {
    const origin = new URL(url).origin;
    if (!origin.startsWith('https:') || typeof fetchImplementation !== 'function') {
      throw new Error('Authentication preview transport unavailable.');
    }
    return async (input, options) => {
      const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      const auth = ['/auth/v1/token', '/auth/v1/user', '/auth/v1/logout', '/auth/v1/settings'].includes(target.pathname);
      const sensor = isSensorAuthenticationPreview() && !target.search
        && ['/rest/v1/rpc/llt_get_sensor_snapshot', '/rest/v1/rpc/llt_mutate_sensor_cycle'].includes(target.pathname)
        && String(options?.method || input?.method || 'GET').toUpperCase() === 'POST';
      if (target.origin !== origin || target.username || target.password || (!auth && !sensor)) {
        throw new Error('Production data access disabled.');
      }
      return fetchImplementation(input, { ...options, redirect: 'error' });
    };
  }

  function restrictAuthenticationPreviewClient(client, getSession = () => null) {
    const denied = () => { throw new Error('Production data access disabled.'); };
    const channels = new Map();
    const uid = () => isSensorAuthenticationPreview() && isUsableSession(getSession()) ? getSession().user.id : null;
    const facade = {
      auth: client.auth,
      rpc(name, parameters, options) {
        if (!uid() || !['llt_get_sensor_snapshot', 'llt_mutate_sensor_cycle'].includes(name) || options !== undefined) return denied();
        return client.rpc(name, parameters);
      },
      channel(name, options) {
        const owner = uid();
        if (!owner || name !== `llt-sensor-${owner}` || options !== undefined) return denied();
        const raw = client.channel(name);
        let registered = false;
        let closed = false;
        const current = () => { if (closed || uid() !== owner) denied(); };
        const channel = Object.freeze({
          on(type, filter, callback) {
            current();
            if (registered || type !== 'postgres_changes' || typeof callback !== 'function'
              || Object.keys(filter || {}).sort().join(',') !== 'event,filter,schema,table'
              || filter.event !== '*' || filter.schema !== 'public' || filter.table !== 'llt_sensor_contexts'
              || filter.filter !== `user_id=eq.${owner}`) return denied();
            registered = true;
            raw.on(type, { event: '*', schema: 'public', table: 'llt_sensor_contexts', filter: `user_id=eq.${owner}` }, (...args) => { if (!closed && uid() === owner) callback(...args); });
            return channel;
          },
          subscribe(callback) {
            current();
            if (!registered) return denied();
            raw.subscribe((...args) => { if (!closed && uid() === owner) callback?.(...args); });
            return channel;
          },
          unsubscribe() {
            if (closed) return denied();
            closed = true;
            channels.delete(channel);
            return raw.unsubscribe();
          },
        });
        channels.set(channel, () => { closed = true; return client.removeChannel(raw); });
        return channel;
      },
      removeChannel(channel) {
        const remove = channels.get(channel);
        if (!remove) return denied();
        channels.delete(channel);
        return remove();
      },
    };
    return new Proxy(Object.freeze(facade), {
      get(target, property) {
        if (property === 'then') return undefined;
        if (Object.hasOwn(target, property)) return target[property];
        if (['realtime', 'storage', 'functions'].includes(property)) return denied();
        return denied;
      },
    });
  }

  function getAppVersion() {
    return String(globalThis.LEE_LEE_TRACKER_APP_VERSION || '1.0.0');
  }

  function getSettingsAuditCache() {
    return readJson(SETTINGS_AUDIT_CACHE_KEY, []).filter((event) => event && event.eventId);
  }

  function setSettingsAuditCache(events) {
    writeJson(SETTINGS_AUDIT_CACHE_KEY, events.filter((event) => event && event.eventId).slice(0, 200));
  }

  function setDeviceIdentity(value) {
    const nextValue = DEVICE_USERS.includes(value) ? value : 'Unknown';
    localStorage.setItem(DEVICE_IDENTITY_KEY, nextValue);
    return nextValue;
  }

    function getMetadata() {
      return {
        lastSuccessfulSyncAt: null,
        lastFullSyncSucceededAt: null,
        lastRecordQueueSuccessAt: null,
        lastSettingsFetchSucceededAt: null,
        lastRealtimeConnectedAt: null,
        lastFullSyncAttemptAt: null,
        realtimeStatus: 'idle',
      lastError: '',
      lastSyncAttempt: null,
      ...readJson(SYNC_METADATA_KEY, {}),
    };
  }

  function setMetadata(patch) {
    const metadata = { ...getMetadata(), ...patch };
    writeJson(SYNC_METADATA_KEY, metadata);
    return metadata;
  }

  function setRefreshError(error, fallbackMessage) {
    const details = sanitizeSupabaseError(error);
    const category = categorizeError(error);
    const suffix = details.code ? ` (${details.code})` : '';
    setMetadata({
      lastError: `${fallbackMessage}${suffix}`,
      lastErrorCategory: category,
      lastErrorCode: details.code,
      lastErrorMessage: details.message,
      lastErrorDetails: details.details,
      lastErrorHint: details.hint,
    });
  }

  function getQueue() {
    return readJson(SYNC_QUEUE_KEY, []).filter((operation) => operation && operation.id);
  }

  function setQueue(queue) {
    writeJson(SYNC_QUEUE_KEY, queue);
  }

  function getConflicts() {
    return readJson(SYNC_CONFLICTS_KEY, []).filter((conflict) => conflict && conflict.recordId);
  }

  function setConflicts(conflicts) {
    writeJson(SYNC_CONFLICTS_KEY, conflicts);
  }

  function getSharedSettingsCache() {
    return normalizeSharedSettings(readJson(SHARED_SETTINGS_CACHE_KEY, null));
  }

  function setSharedSettingsCache(settings) {
    const normalized = normalizeSharedSettings(settings);
    writeJson(SHARED_SETTINGS_CACHE_KEY, normalized);
    return normalized;
  }

  function getSharedSettingsQueue() {
    return readJson(SHARED_SETTINGS_QUEUE_KEY, []).filter((operation) => operation && operation.id);
  }

  function setSharedSettingsQueue(queue) {
    writeJson(SHARED_SETTINGS_QUEUE_KEY, queue);
  }

  function getFoodLibraryQueue() {
    return readJson(FOOD_LIBRARY_QUEUE_KEY, []).filter((operation) => operation && operation.id);
  }

  function setFoodLibraryQueue(queue) {
    writeJson(FOOD_LIBRARY_QUEUE_KEY, queue);
  }

  function isDefaultSeedFoodPayload(payload = {}) {
    const sourceType = String(payload.sourceType || payload.source_type || '').trim();
    return Boolean(payload.seedKey || payload.seed_key || payload.starterFoodVersion || payload.starter_food_version)
      && ['reference', 'verified-label'].includes(sourceType)
      && !payload.favorite && !payload.deletedAt && !payload.lastUsedAt && !payload.lastEditedBy
      && (!payload.updatedAt || payload.updatedAt === payload.createdAt);
  }

  function isDefaultSeedFoodOperation(operation = {}) {
    if (operation.entityType !== 'food') return false;
    return isDefaultSeedFoodPayload(operation.payload || {});
  }

  function getSharedSettingsMigration() {
    return {
      prompted: false,
      completed: false,
      completedAt: null,
      dismissedAt: null,
      ...readJson(SHARED_SETTINGS_MIGRATION_KEY, {}),
    };
  }

  function setSharedSettingsMigration(patch) {
    const next = { ...getSharedSettingsMigration(), ...patch };
    writeJson(SHARED_SETTINGS_MIGRATION_KEY, next);
    return next;
  }

  function normalizeSharedNumber(value) {
    if (value == null || value === '') return null;
    const numberValue = Number(value);
    return Number.isFinite(numberValue) && numberValue >= 0 ? numberValue : null;
  }

  function normalizeSharedDoseRoundingMode(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return DOSE_ROUNDING_MODES.includes(normalized) ? normalized : DEFAULT_DOSE_ROUNDING_MODE;
  }

  function normalizeSharedDoseIncrement(value) {
    const number = normalizeSharedNumber(value);
    return number != null && number > 0 ? number : DEFAULT_DOSE_INCREMENT_UNITS;
  }

  function normalizeSharedMinimumAllowableDose(value) {
    const number = normalizeSharedNumber(value);
    return number == null ? DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS : number;
  }

  function normalizeSharedTargetGlucose(value, fallback) {
    const number = normalizeSharedNumber(value);
    return number != null && number > 0 ? number : fallback;
  }

  function normalizeSharedCorrectionRange(range) {
    const source = range && typeof range === 'object' ? range : {};
    const minGlucose = source.minGlucose == null || source.minGlucose === '' ? null : Number(source.minGlucose);
    const maxGlucose = source.maxGlucose == null || source.maxGlucose === '' ? null : Number(source.maxGlucose);
    const correctionUnits = normalizeSharedNumber(source.correctionUnits);
    if (
      (minGlucose != null && (!Number.isInteger(minGlucose) || minGlucose < 0))
      || (maxGlucose != null && (!Number.isInteger(maxGlucose) || maxGlucose < 0))
      || correctionUnits == null
    ) {
      return null;
    }
    return { minGlucose, maxGlucose, correctionUnits };
  }


  function normalizeSharedMealBaseUnitsByType(plan = {}) {
    const source = plan.mealBaseUnitsByType && typeof plan.mealBaseUnitsByType === 'object'
      ? plan.mealBaseUnitsByType
      : {};
    return Object.fromEntries(MEAL_TYPES.map((type) => [
      type,
      normalizeSharedNumber(source[type]) ?? normalizeSharedNumber(plan.mealBaseUnits) ?? DEFAULT_MEAL_BASE_UNITS_BY_TYPE[type],
    ]));
  }

  function normalizeSharedTemporaryEatingAdjustment(value = {}) {
    const source = value && typeof value === 'object' ? value : {};
    const units = normalizeSharedNumber(source.units);
    const contexts = Array.isArray(source.contexts)
      ? source.contexts.filter((context) => TEMPORARY_EATING_ADJUSTMENT_CONTEXTS.includes(context))
      : [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS];
    return {
      enabled: source.enabled === true,
      units: units != null && units >= 0 ? units : DEFAULT_TEMPORARY_EATING_ADJUSTMENT_UNITS,
      startsAt: typeof source.startsAt === 'string' ? source.startsAt : '',
      endsAt: typeof source.endsAt === 'string' ? source.endsAt : '',
      contexts: contexts.length ? [...new Set(contexts)] : [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS],
    };
  }

  function normalizeSharedInsulinPlan(plan) {
    const source = plan && typeof plan === 'object' ? plan : DEFAULT_SHARED_INSULIN_PLAN;
    const isLegacySeededPlan = source.id === DEFAULT_SHARED_INSULIN_PLAN.id
      && normalizeSharedNumber(source.bedtimeBaseUnits) === LEGACY_DEFAULT_INSULIN_GUIDANCE.bedtimeBaseUnits
      && normalizeSharedNumber(source.insulinCarbRatioGrams) === LEGACY_DEFAULT_INSULIN_GUIDANCE.insulinCarbRatioGrams
      && normalizeSharedDoseRoundingMode(source.doseRoundingMode) === LEGACY_DEFAULT_INSULIN_GUIDANCE.doseRoundingMode
      && normalizeSharedNumber(source.minimumAllowableDoseUnits) === LEGACY_DEFAULT_INSULIN_GUIDANCE.minimumAllowableDoseUnits;
    const normalizedSource = isLegacySeededPlan
      ? { ...source, bedtimeBaseUnits: DEFAULT_BEDTIME_BASE_UNITS, insulinCarbRatioGrams: DEFAULT_INSULIN_CARB_RATIO_GRAMS, doseRoundingMode: DEFAULT_DOSE_ROUNDING_MODE, minimumAllowableDoseUnits: DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS }
      : source;
    const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(source.effectiveFrom || ''))
      ? source.effectiveFrom
      : DEFAULT_PLAN_EFFECTIVE_FROM;
    const effectiveTo = /^\d{4}-\d{2}-\d{2}$/.test(String(source.effectiveTo || ''))
      ? source.effectiveTo
      : null;
    const correctionRanges = Array.isArray(source.correctionRanges)
      ? source.correctionRanges.map(normalizeSharedCorrectionRange).filter(Boolean)
      : [];
    const normalizedCorrectionRanges = correctionRanges;
    const supportedMealTypes = Array.isArray(source.supportedMealTypes)
      ? source.supportedMealTypes.filter((type) => MEAL_TYPES.includes(type))
      : [...MEAL_TYPES];
    const mealBaseUnitsByType = normalizeSharedMealBaseUnitsByType(source);
    const bedtimeValue = normalizeSharedNumber(normalizedSource.bedtimeBaseUnits);
    return {
      id: typeof normalizedSource.id === 'string' && normalizedSource.id ? normalizedSource.id : DEFAULT_SHARED_INSULIN_PLAN.id,
      name: String(normalizedSource.name || DEFAULT_SHARED_INSULIN_PLAN.name).trim().slice(0, 80),
      effectiveFrom,
      effectiveTo,
      mealBaseUnitsByType,
      mealBaseUnits: mealBaseUnitsByType.Breakfast,
      bedtimeBaseUnits: bedtimeValue ?? DEFAULT_BEDTIME_BASE_UNITS,
      bedtimeBaseUnitsMigratedTo17: normalizedSource.bedtimeBaseUnitsMigratedTo17 === true,
      insulinCarbRatioGrams: normalizeSharedNumber(normalizedSource.insulinCarbRatioGrams) ?? DEFAULT_INSULIN_CARB_RATIO_GRAMS,
      doseRoundingMode: normalizeSharedDoseRoundingMode(normalizedSource.doseRoundingMode),
      doseIncrementUnits: normalizeSharedDoseIncrement(normalizedSource.doseIncrementUnits),
      minimumAllowableDoseUnits: normalizeSharedMinimumAllowableDose(normalizedSource.minimumAllowableDoseUnits),
      temporaryEatingAdjustment: normalizeSharedTemporaryEatingAdjustment(normalizedSource.temporaryEatingAdjustment),
      targetGlucoseMin: normalizeSharedTargetGlucose(normalizedSource.targetGlucoseMin ?? normalizedSource.glucoseTargetMin ?? normalizedSource.targetGlucoseLow, DEFAULT_TARGET_GLUCOSE_MIN),
      targetGlucoseMax: normalizeSharedTargetGlucose(normalizedSource.targetGlucoseMax ?? normalizedSource.glucoseTargetMax ?? normalizedSource.targetGlucoseHigh, DEFAULT_TARGET_GLUCOSE_MAX),
      supportedMealTypes: supportedMealTypes.length ? supportedMealTypes : [...MEAL_TYPES],
      correctionRanges: normalizedCorrectionRanges.length
        ? normalizedCorrectionRanges
        : DEFAULT_SHARED_INSULIN_PLAN.correctionRanges.map((range) => ({ ...range })),
      notes: String(normalizedSource.notes || '').trim().slice(0, 500),
      createdAt: normalizedSource.createdAt || DEFAULT_SHARED_INSULIN_PLAN.createdAt,
      updatedAt: normalizedSource.updatedAt || DEFAULT_SHARED_INSULIN_PLAN.updatedAt,
    };
  }

  function sharedInsulinPlanMeaning(plan) {
    const normalized = normalizeSharedInsulinPlan(plan);
    return {
      name: normalized.name,
      effectiveFrom: normalized.effectiveFrom,
      effectiveTo: normalized.effectiveTo,
      mealBaseUnitsByType: normalized.mealBaseUnitsByType,
      mealBaseUnits: normalized.mealBaseUnits,
      bedtimeBaseUnits: normalized.bedtimeBaseUnits,
      insulinCarbRatioGrams: normalized.insulinCarbRatioGrams,
      doseRoundingMode: normalized.doseRoundingMode,
      doseIncrementUnits: normalized.doseIncrementUnits,
      minimumAllowableDoseUnits: normalized.minimumAllowableDoseUnits,
      temporaryEatingAdjustment: normalized.temporaryEatingAdjustment,
      targetGlucoseMin: normalized.targetGlucoseMin,
      targetGlucoseMax: normalized.targetGlucoseMax,
      supportedMealTypes: normalized.supportedMealTypes,
      correctionRanges: normalized.correctionRanges,
      notes: normalized.notes,
    };
  }

  function getSharedSettingsPayloadSource(source) {
    return source.payload && typeof source.payload === 'object' ? source.payload : {};
  }

  function getSharedPatientClinicSource(source) {
    const payload = getSharedSettingsPayloadSource(source);
    if (payload.patientClinic && typeof payload.patientClinic === 'object') return payload.patientClinic;
    if (payload.patientName || payload.patientBirthDate || payload.clinicName || payload.clinicPhone) return payload;
    return source;
  }

  function getSharedInsulinPlanSource(source) {
    const payload = getSharedSettingsPayloadSource(source);
    const insulinConfiguration = payload.insulinConfiguration && typeof payload.insulinConfiguration === 'object'
      ? payload.insulinConfiguration
      : {};
    const activePlan = source.insulinPlan
      || source.activeInsulinPlan
      || insulinConfiguration.activeInsulinPlan
      || insulinConfiguration.insulinPlan
      || payload.insulinPlan
      || payload.activeInsulinPlan;
    if (activePlan) return activePlan;
    const plans = [
      source.insulinPlans,
      payload.insulinPlans,
      insulinConfiguration.insulinPlans,
    ].find((items) => Array.isArray(items) && items.length);
    if (plans) {
      const activePlanId = source.activeInsulinPlanId
        || payload.activeInsulinPlanId
        || insulinConfiguration.activeInsulinPlanId
        || '';
      return plans.find((plan) => plan?.id === activePlanId) || plans[0];
    }
    return DEFAULT_SHARED_INSULIN_PLAN;
  }

  function normalizeSharedSettings(settings = {}) {
    const source = settings && typeof settings === 'object' ? settings : {};
    const patientClinic = getSharedPatientClinicSource(source);
    return {
      schemaVersion: SHARED_SETTINGS_SCHEMA_VERSION,
      hasExplicitInsulinPlan: source.hasExplicitInsulinPlan !== false,
      patientName: String(patientClinic.patientName || patientClinic.patient_name || source.patient_name || '').trim().slice(0, 80),
      patientBirthDate: /^\d{4}-\d{2}-\d{2}$/.test(String(patientClinic.patientBirthDate || patientClinic.patient_date_of_birth || source.patient_date_of_birth || ''))
        ? String(patientClinic.patientBirthDate || patientClinic.patient_date_of_birth || source.patient_date_of_birth)
        : '',
      clinicName: String(patientClinic.clinicName || patientClinic.clinic_name || source.clinic_name || '').trim().slice(0, 120),
      clinicPhone: String(patientClinic.clinicPhone || patientClinic.clinic_phone || source.clinic_phone || '').trim().slice(0, 40),
      insulinPlan: normalizeSharedInsulinPlan(getSharedInsulinPlanSource(source)),
      version: Number(source.version || 0) || null,
      lastEditedBy: DEVICE_USERS.includes(source.lastEditedBy || source.last_edited_by) ? (source.lastEditedBy || source.last_edited_by) : null,
      updatedAt: source.updatedAt || source.updated_at || null,
      syncStatus: source.syncStatus || 'local',
      syncError: source.syncError || '',
    };
  }

  function sharedSettingsHaveValues(settings) {
    const normalized = normalizeSharedSettings(settings);
    return Boolean(
      normalized.patientName
      || normalized.patientBirthDate
      || normalized.clinicName
      || normalized.clinicPhone
      || stableJson(sharedInsulinPlanMeaning(normalized.insulinPlan)) !== stableJson(sharedInsulinPlanMeaning(DEFAULT_SHARED_INSULIN_PLAN))
    );
  }

  function sharedSettingsFingerprint(settings) {
    const normalized = normalizeSharedSettings(settings);
    return [
      normalized.patientName,
      normalized.patientBirthDate,
      normalized.clinicName,
      normalized.clinicPhone,
      stableJson(sharedInsulinPlanMeaning(normalized.insulinPlan)),
    ].join('|');
  }

  function hasValidSettingsAudit(operation) {
    return typeof operation?.auditEvent?.eventId === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operation.auditEvent.eventId);
  }

  function sharedSettingsAreSame(left, right) {
    return sharedSettingsFingerprint(left) === sharedSettingsFingerprint(right);
  }

  const SETTINGS_AUDIT_FIELDS = [
    ['patientName', 'Patient name'],
    ['patientBirthDate', 'Patient date of birth'],
    ['clinicName', 'Clinic name'],
    ['clinicPhone', 'Clinic phone'],
    ['insulinPlan.name', 'Plan name'],
    ['insulinPlan.effectiveFrom', 'Plan effective date'],
    ['insulinPlan.mealBaseUnitsByType.Breakfast', 'Breakfast dose'],
    ['insulinPlan.mealBaseUnitsByType.Lunch', 'Lunch dose'],
    ['insulinPlan.mealBaseUnitsByType.Dinner', 'Dinner dose'],
    ['insulinPlan.bedtimeBaseUnits', 'Bedtime long-acting dose'],
    ['insulinPlan.insulinCarbRatioGrams', 'Insulin-to-carb ratio'],
    ['insulinPlan.doseRoundingMode', 'Rounding mode'],
    ['insulinPlan.doseIncrementUnits', 'Dose increment'],
    ['insulinPlan.minimumAllowableDoseUnits', 'Minimum allowable dose'],
    ['insulinPlan.targetGlucoseMin', 'Target range minimum'],
    ['insulinPlan.targetGlucoseMax', 'Target range maximum'],
    ['insulinPlan.temporaryEatingAdjustment.enabled', 'Temporary adjustment enabled'],
    ['insulinPlan.temporaryEatingAdjustment.units', 'Temporary adjustment amount'],
    ['insulinPlan.temporaryEatingAdjustment.startsAt', 'Temporary adjustment start date'],
    ['insulinPlan.temporaryEatingAdjustment.endsAt', 'Temporary adjustment end date'],
    ['insulinPlan.temporaryEatingAdjustment.contexts', 'Temporary adjustment contexts'],
    ['insulinPlan.correctionRanges', 'Correction table'],
  ];

  function valueAtPath(source, path) {
    return path.split('.').reduce((value, key) => value == null ? undefined : value[key], source);
  }

  function sharedSettingsChanges(previous, next) {
    const before = normalizeSharedSettings(previous || {});
    const after = normalizeSharedSettings(next || {});
    return SETTINGS_AUDIT_FIELDS
      .map(([key, label]) => ({ key, label, previousValue: valueAtPath(before, key), newValue: valueAtPath(after, key) }))
      .filter((change) => stableJson(change.previousValue) !== stableJson(change.newValue));
  }

  function createSettingsAuditEvent(previous, next, versionBefore) {
    return {
      eventId: createId(),
      settingsRecordId: 'shared-settings',
      versionBefore: Number(versionBefore || 0) || null,
      versionAfter: null,
      authorizedUserId: null,
      displayName: getDeviceIdentity() || 'Unknown',
      deviceProfile: getDeviceLabel(),
      deviceInstallationId: getDeviceInstallationId(),
      deviceLabel: getDeviceLabel(),
      devicePlatform: getDevicePlatform(),
      appEnvironment: getAppEnvironment(),
      appVersion: getAppVersion(),
      clientCreatedAt: nowIso(),
      acceptedAt: null,
      status: 'Requested',
      changes: sharedSettingsChanges(previous, next),
      previousSettings: normalizeSharedSettings(previous || {}),
      changeNote: '',
    };
  }

  function auditEventFromRemote(row) {
    return {
      eventId: row.event_id,
      settingsRecordId: row.settings_record_id || 'shared-settings',
      versionBefore: row.version_before,
      versionAfter: row.version_after,
      authorizedUserId: row.authorized_user_id || null,
      displayName: row.actor_name || row.display_name || 'Unknown',
      deviceProfile: row.device_profile || row.device_label || 'Unknown device',
      deviceInstallationId: row.device_installation_id || '',
      deviceLabel: row.device_label || row.device_profile || 'Unknown device',
      devicePlatform: row.device_platform || 'Browser',
      appEnvironment: row.app_environment || 'Unknown',
      appVersion: row.app_version || 'Unknown',
      clientCreatedAt: row.client_created_at || null,
      acceptedAt: row.accepted_at || null,
      status: row.status || 'Accepted',
      changes: Array.isArray(row.changed_fields) ? row.changed_fields.map((change, index) => ({
        ...(change || {}),
        previousValue: row.previous_values?.[change?.key] ?? change?.previousValue,
        newValue: row.new_values?.[change?.key] ?? change?.newValue,
        key: change?.key || `change-${index}`,
      })) : [],
      changeNote: row.change_note || '',
    };
  }

  function sharedSettingsFromRemote(row) {
    if (!row) return null;
    return normalizeSharedSettings({
      patientName: row.patient_name,
      patientBirthDate: row.patient_date_of_birth,
      clinicName: row.clinic_name,
      clinicPhone: row.clinic_phone,
      payload: row.payload,
      hasExplicitInsulinPlan: getSharedInsulinPlanSource(row) !== DEFAULT_SHARED_INSULIN_PLAN,
      version: row.version,
      lastEditedBy: row.last_edited_by,
      updatedAt: row.updated_at,
      syncStatus: 'synced',
    });
  }

  function sharedSettingsToRemote(settings, userId) {
    const normalized = normalizeSharedSettings(settings);
    return {
      user_id: userId,
      patient_name: normalized.patientName || null,
      patient_date_of_birth: normalized.patientBirthDate || null,
      clinic_name: normalized.clinicName || null,
      clinic_phone: normalized.clinicPhone || null,
      last_edited_by: normalized.lastEditedBy || getDeviceIdentity() || null,
      payload: {
        schemaVersion: SHARED_SETTINGS_SCHEMA_VERSION,
        patientClinic: {
          patientName: normalized.patientName,
          patientBirthDate: normalized.patientBirthDate,
          clinicName: normalized.clinicName,
          clinicPhone: normalized.clinicPhone,
        },
        insulinConfiguration: {
          activeInsulinPlan: normalized.insulinPlan,
        },
      },
      app_schema_version: SHARED_SETTINGS_SCHEMA_VERSION,
    };
  }

  function auditEventToRemote(event, userId, status = 'Accepted', versionAfter = null) {
    if (!event?.eventId) return null;
    const changes = Array.isArray(event?.changes) ? event.changes : [];
    return {
      event_id: event.eventId,
      settings_record_id: event.settingsRecordId || 'shared-settings',
      version_before: event.versionBefore,
      version_after: versionAfter ?? event.versionAfter,
      authorized_user_id: userId,
      actor_name: event.displayName || 'Unknown',
      device_profile: event.deviceProfile || event.deviceLabel || 'Unknown device',
      device_installation_id: event.deviceInstallationId,
      device_platform: event.devicePlatform || 'Browser',
      app_environment: event.appEnvironment || 'Unknown',
      app_version: event.appVersion || 'Unknown',
      client_created_at: event.clientCreatedAt || nowIso(),
      status,
      changed_fields: changes,
      previous_values: Object.fromEntries(changes.map((change) => [change.key, change.previousValue])),
      new_values: Object.fromEntries(changes.map((change) => [change.key, change.newValue])),
      change_note: event.changeNote || null,
    };
  }

  function publicRecord(record) {
    const {
      syncStatus,
      syncError,
      pendingOperationId,
      ...rest
    } = record || {};
    return rest;
  }

  function publicLibraryItem(item) {
    const {
      syncStatus,
      syncError,
      pendingOperationId,
      ...rest
    } = item || {};
    return rest;
  }

  function sanitizeLibraryItemForRemote(item, userId, entityType) {
    return {
      id: item.id,
      user_id: userId,
      name: item.name,
      is_favorite: item.favorite === true,
      last_used_at: item.lastUsedAt || null,
      deleted_at: item.deletedAt || null,
      deleted_by: item.deletedBy || null,
      entered_by: item.enteredBy || 'Unknown',
      last_edited_by: item.lastEditedBy || null,
      version: Number(item.version || 1),
      payload: publicLibraryItem(item),
      ...(entityType === 'saved-meal' ? { total_carbs: item.totalCarbs } : { carb_grams: item.carbs }),
    };
  }

  function libraryItemFromRemote(row, entityType) {
    const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
    return {
      ...payload,
      id: row.id,
      name: row.name || payload.name || '',
      favorite: row.is_favorite === true || payload.favorite === true,
      carbs: entityType === 'food' ? (row.carb_grams ?? payload.carbs) : payload.carbs,
      totalCarbs: entityType === 'saved-meal' ? (row.total_carbs ?? payload.totalCarbs) : payload.totalCarbs,
      lastUsedAt: row.last_used_at || payload.lastUsedAt || null,
      version: Number(row.version || payload.version || 1),
      enteredBy: row.entered_by || payload.enteredBy || 'Unknown',
      lastEditedBy: row.last_edited_by || payload.lastEditedBy || null,
      deletedAt: row.deleted_at || payload.deletedAt || null,
      deletedBy: row.deleted_by || payload.deletedBy || null,
      createdAt: row.created_at || payload.createdAt || null,
      updatedAt: row.updated_at || payload.updatedAt || null,
      syncStatus: 'synced',
      syncError: '',
    };
  }

  function sanitizeRecordForRemote(record, userId) {
    return {
      id: record.id,
      user_id: userId,
      record_type: record.type || 'Other',
      blood_sugar: record.bloodSugar,
      insulin_units: record.insulinUnits,
      administered_insulin_units: record.administeredInsulinUnits,
      suggested_base_units: record.suggestedBaseUnits,
      suggested_correction_units: record.suggestedCorrectionUnits,
      suggested_total_units: record.suggestedTotalUnits,
      insulin_plan_id: record.insulinPlanId,
      insulin_plan_snapshot: record.insulinPlanSnapshot || null,
      dose_calculation_status: record.doseCalculationStatus || 'manual',
      notes: record.notes || '',
      recorded_at: record.recordTimestamp,
      client_created_at: record.clientCreatedAt || record.createdAt,
      entered_by: record.enteredBy || record.entered_by || 'Unknown',
      last_edited_by: record.lastEditedBy || record.last_edited_by || null,
      deleted_at: record.deletedAt || record.deleted_at || null,
      deleted_by: record.deletedBy || record.deleted_by || null,
      source: record.source || 'app',
      migration_fingerprint: record.migrationFingerprint || record.migration_fingerprint || null,
      import_fingerprint: record.importFingerprint || record.import_fingerprint || null,
      app_schema_version: record.appSchemaVersion || 1,
      version: Number(record.version || 1),
      payload: publicRecord(record),
    };
  }

  function getOperationTarget(operation) {
    if (operation?.type === 'insert') return `${REMOTE_RECORDS_TABLE}.insert`;
    if (['update', 'soft-delete', 'restore'].includes(operation?.type)) return 'rpc.update_lee_lee_record_with_version';
    return REMOTE_RECORDS_TABLE;
  }

  function sanitizeOperationMetadata(operation) {
    const payload = operation?.payload && typeof operation.payload === 'object' ? operation.payload : {};
    return {
      id: operation?.id || '',
      recordId: operation?.recordId || payload.id || '',
      entityType: operation?.entityType || 'record',
      recordType: payload.type || 'Other',
      eventType: payload.eventType || '',
      operationType: operation?.type || '',
      operationCreatedAt: operation?.createdAt || '',
      recordCreatedAt: payload.createdAt || payload.clientCreatedAt || '',
      recordUpdatedAt: payload.updatedAt || '',
      recordTimestamp: payload.recordTimestamp || '',
      version: Number(payload.version || 1),
      baseVersion: operation?.baseVersion ?? null,
      syncState: operation?.state || 'pending',
      state: operation?.state || 'pending',
      retryCount: Number(operation?.retryCount || 0),
      remoteId: operation?.recordId || payload.id || '',
      deleted: Boolean(payload.deletedAt || payload.deleted_at),
      expectedTarget: getOperationTarget(operation),
      schemaVersion: Number(payload.appSchemaVersion || payload.app_schema_version || 1),
      lastErrorCategory: operation?.lastErrorCategory || '',
      lastErrorCode: operation?.lastErrorCode || '',
      lastErrorMessage: operation?.lastErrorMessage || '',
      lastAttemptAt: operation?.lastAttemptAt || '',
      online: Boolean(navigator.onLine),
      transient: !DETERMINISTIC_ERROR_CATEGORIES.has(operation?.lastErrorCategory || ''),
      remoteResultClassification: operation?.lastErrorCategory || '',
    };
  }

  function sanitizeSupabaseError(error) {
    if (isLowGlucoseGuardError(error)) return { code: '23514', status: null, message: 'This Low Glucose write could not be saved safely. Your attempted edit is retained for review. Use the latest compatible LLT version before retrying.', details: '', hint: '' };
    return {
      code: String(error?.code || error?.status || '').slice(0, 80),
      status: error?.status || error?.statusCode || null,
      message: String(error?.message || error || '').slice(0, 300),
      details: String(error?.details || '').slice(0, 300),
      hint: String(error?.hint || '').slice(0, 300),
    };
  }

  function isLowGlucoseGuardError(error) {
    return String(error?.message || '').includes('LLT_LOW_GLUCOSE_WRITE_INCOMPATIBLE')
      || String(error?.constraint || '').includes('lee_lee_records_low_glucose_write_guard');
  }

  function categorizeError(error) {
    if (isLowGlucoseGuardError(error)) return 'low-glucose-compatibility';
    const code = String(error?.code || '').toUpperCase();
    const message = String(error?.message || error || '').toLowerCase();
    if (code === '28000' || code === 'PGRST301' || message.includes('jwt') || message.includes('auth')) return 'authentication';
    if (code === '42501' || message.includes('permission') || message.includes('rls') || message.includes('row-level security')) return 'authorization';
    if (code === '23505' || message.includes('duplicate')) return 'duplicate';
    if (code === '23514' || code === '22P02' || message.includes('invalid') || message.includes('constraint')) return 'validation';
    if (!navigator.onLine || message.includes('failed to fetch') || message.includes('network') || message.includes('offline') || message.includes('timeout') || message.includes('timed out') || message.includes('connection')) return 'network';
    if (code === 'PGRST116' || message.includes('no rows') || message.includes('not found') || message.includes('does not exist')) return 'missing-record';
    return 'remote';
  }

  function createSyncAttempt(total) {
    return {
      createdAt: nowIso(),
      attempted: total,
      succeeded: 0,
      failed: 0,
      failuresByReason: {},
      auth: {
        checked: false,
        valid: false,
        userIdAvailable: false,
        expiresAt: null,
        error: '',
      },
      items: [],
    };
  }

  function recordAttemptItem(attempt, operation, result, extras = {}) {
    const item = {
      operationId: operation?.id || '',
      recordId: operation?.recordId || operation?.payload?.id || '',
      operationType: operation?.type || '',
      recordType: operation?.payload?.type || 'Other',
      eventType: operation?.payload?.eventType || '',
      expectedTarget: getOperationTarget(operation),
      result,
      ...extras,
    };
    attempt.items.push(item);
    if (result === 'succeeded') attempt.succeeded += 1;
    if (result === 'failed') {
      attempt.failed += 1;
      const reason = extras.category || 'unknown';
      attempt.failuresByReason[reason] = (attempt.failuresByReason[reason] || 0) + 1;
    }
  }

  function logSyncAttempt(attempt) {
    setMetadata({ lastSyncAttempt: attempt });
    if (attempt.failed && globalThis.console?.warn) {
      console.warn('Lee-Lee sync attempt', {
        attempted: attempt.attempted,
        succeeded: attempt.succeeded,
        failed: attempt.failed,
        failuresByReason: attempt.failuresByReason,
        auth: attempt.auth,
        items: attempt.items,
      });
    }
  }

  function createVersionedMutationArgs(remoteRecord, expectedVersion) {
    return {
      p_id: remoteRecord.id,
      p_expected_version: Number(expectedVersion),
      p_record_type: remoteRecord.record_type,
      p_blood_sugar: remoteRecord.blood_sugar,
      p_insulin_units: remoteRecord.insulin_units,
      p_administered_insulin_units: remoteRecord.administered_insulin_units,
      p_suggested_base_units: remoteRecord.suggested_base_units,
      p_suggested_correction_units: remoteRecord.suggested_correction_units,
      p_suggested_total_units: remoteRecord.suggested_total_units,
      p_insulin_plan_id: remoteRecord.insulin_plan_id,
      p_insulin_plan_snapshot: remoteRecord.insulin_plan_snapshot,
      p_dose_calculation_status: remoteRecord.dose_calculation_status,
      p_notes: remoteRecord.notes,
      p_recorded_at: remoteRecord.recorded_at,
      p_entered_by: remoteRecord.entered_by,
      p_last_edited_by: remoteRecord.last_edited_by,
      p_deleted_at: remoteRecord.deleted_at,
      p_deleted_by: remoteRecord.deleted_by,
      p_source: remoteRecord.source,
      p_client_created_at: remoteRecord.client_created_at,
      p_migration_fingerprint: remoteRecord.migration_fingerprint,
      p_import_fingerprint: remoteRecord.import_fingerprint,
      p_app_schema_version: remoteRecord.app_schema_version,
      p_payload: remoteRecord.payload,
    };
  }

  function recordFromRemote(row) {
    const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
    return {
      ...payload,
      id: row.id,
      type: row.record_type || payload.type || 'Other',
      bloodSugar: row.blood_sugar,
      insulinUnits: row.insulin_units,
      administeredInsulinUnits: row.administered_insulin_units,
      suggestedBaseUnits: row.suggested_base_units,
      suggestedCorrectionUnits: row.suggested_correction_units,
      suggestedTotalUnits: row.suggested_total_units,
      insulinPlanId: row.insulin_plan_id,
      insulinPlanSnapshot: row.insulin_plan_snapshot || null,
      doseCalculationStatus: row.dose_calculation_status || payload.doseCalculationStatus || 'manual',
      notes: row.notes || '',
      recordTimestamp: row.recorded_at,
      createdAt: row.created_at || payload.createdAt || row.client_created_at,
      updatedAt: row.updated_at || payload.updatedAt || row.client_created_at,
      clientCreatedAt: row.client_created_at || payload.clientCreatedAt,
      version: Number(row.version || payload.version || 1),
      enteredBy: row.entered_by || payload.enteredBy || 'Unknown',
      lastEditedBy: row.last_edited_by || payload.lastEditedBy || null,
      deletedAt: row.deleted_at || payload.deletedAt || null,
      deletedBy: row.deleted_by || payload.deletedBy || null,
      source: row.source || payload.source || 'app',
      migrationFingerprint: row.migration_fingerprint || payload.migrationFingerprint || null,
      importFingerprint: row.import_fingerprint || payload.importFingerprint || null,
      appSchemaVersion: row.app_schema_version || payload.appSchemaVersion || 1,
      syncStatus: 'synced',
    };
  }

  function createOperation(type, record, baseVersion = null) {
    return {
      id: createId(),
      recordId: record.id,
      type,
      payload: publicRecord(record),
      baseVersion,
      createdAt: nowIso(),
      retryCount: 0,
      lastErrorCategory: '',
      state: 'pending',
    };
  }

  function fingerprintRecord(record) {
    return [
      record.id,
      record.recordTimestamp,
      record.eventType || '',
      record.type,
      record.bloodSugar ?? '',
      record.insulinUnits ?? '',
      record.administeredInsulinUnits ?? '',
      record.mealCarbs ?? '',
      record.totalCarbs ?? '',
      stableJson(record.foods || []),
      ...(Object.hasOwn(record, 'lowGlucoseEpisode') ? [stableLowGlucoseJson(record.lowGlucoseEpisode)] : []),
      record.mealDescription || '',
      record.activityDescription || '',
      record.activityDurationMinutes ?? '',
      record.activityIntensity || '',
      record.notes || '',
    ].join('|');
  }

  function stableJson(value) {
    if (value == null) return '';
    if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
    if (typeof value === 'object') {
      return `{${Object.keys(value).sort().map((key) => `${key}:${stableJson(value[key])}`).join(',')}}`;
    }
    return String(value);
  }

  function stableLowGlucoseJson(value) {
    // JSONB may reorder object keys; preserve scalar types and round order.
    return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
  }

  function recordMeaningFingerprint(record = {}) {
    const source = record && typeof record === 'object' ? record : {};
    return [
      source.type || 'Other',
      source.eventType || '',
      source.bloodSugar ?? '',
      source.insulinUnits ?? '',
      source.administeredInsulinUnits ?? '',
      source.mealCarbs ?? '',
      source.totalCarbs ?? '',
      stableJson(source.foods || []),
      ...(Object.hasOwn(source, 'lowGlucoseEpisode') ? [stableLowGlucoseJson(source.lowGlucoseEpisode)] : []),
      source.mealDescription || '',
      source.activityDescription || '',
      source.activityDurationMinutes ?? '',
      source.activityIntensity || '',
      source.suggestedBaseUnits ?? '',
      source.suggestedCarbDoseUnits ?? '',
      source.rawCarbDose ?? '',
      source.rawAggregateDose ?? '',
      source.roundedBaseDose ?? '',
      source.temporaryEatingAdjustmentApplied ?? '',
      source.temporaryEatingAdjustmentUnits ?? '',
      source.temporaryEatingAdjustmentMessage ?? '',
      source.insulinCarbRatioGrams ?? '',
      source.suggestedCorrectionUnits ?? '',
      source.suggestedTotalUnits ?? '',
      source.insulinPlanId || '',
      stableJson(source.insulinPlanSnapshot || null),
      source.doseCalculationStatus || 'manual',
      source.notes || '',
      source.recordTimestamp || '',
      source.deletedAt || '',
      source.deletedBy || '',
    ].join('|');
  }

  function recordsHaveSameContent(left, right) {
    return recordMeaningFingerprint(left) === recordMeaningFingerprint(right);
  }

  function createRepository(options) {
    const {
      getDocument,
      saveDocument,
      normalizeRecord,
      normalizeFood,
      normalizeSavedMeal,
      mergeDocuments,
      onRemoteChange,
      onSharedSettingsChange,
      getLocalSharedSettings,
      legacyRecordKeys = [],
    } = options;
    const listeners = new Set();
    let supabaseClient = null;
    let session = null;
    let authResolved = false;
    let sessionExpiryTimer = null;
    let sessionRevision = 0;
    let initialized = false;
    let processing = false;
    let processingSharedSettings = false;
    const unsubmittedSettingsOperations = new Set();
    let processingFoodLibrary = false;
    let fullSyncPromise = null;
    let realtimeChannel = null;
    let sharedSettingsChannel = null;
    let latestFetchedSharedSettings = null;

    function emit() {
      listeners.forEach((listener) => listener(getSyncStatus()));
    }

    function acceptSession(nextSession) {
      session = nextSession || null;
      sessionRevision += 1;
      authResolved = true;
      globalThis.clearTimeout?.(sessionExpiryTimer);
      sessionExpiryTimer = null;
      if (isUsableSession(session)) {
        sessionExpiryTimer = globalThis.setTimeout?.(() => emit(), Math.min(2147483647, session.expires_at * 1000 - Date.now() + 1));
      }
    }

    function getSharedSettingsStatus() {
      const cache = getSharedSettingsCache();
      const queue = getSharedSettingsQueue();
      const conflicts = getConflicts().filter((conflict) => conflict.entityType === 'shared-settings');
      const migration = getSharedSettingsMigration();
      let state = cache.syncStatus || 'local';
      let message = 'Patient and clinic information is saved on this device.';
      if (conflicts.length) {
        state = 'conflict';
        message = 'Conflict needs review';
      } else if (queue.some((operation) => operation.state === 'needs-attention' || !hasValidSettingsAudit(operation)
        || hasPermanentSettingsWriteFailure(operation))) {
        state = 'needs-attention';
        message = 'Pending settings need review. Automatic upload is blocked; local changes are preserved.';
      } else if (queue.length && !navigator.onLine) {
        state = 'offline';
        message = 'Offline — waiting to sync';
      } else if (queue.length) {
        state = processingSharedSettings ? 'syncing' : 'waiting';
        message = processingSharedSettings ? 'Saving…' : 'Waiting to sync';
      } else if (cache.version) {
        state = 'synced';
        message = 'Shared settings synced';
      }
      return {
        state: isAuthenticationPreview() ? 'auth-preview' : state,
        message: isAuthenticationPreview() ? (isSensorAuthenticationPreview() ? 'Clinical sync disabled; shared settings are not verified.' : 'Production data access disabled; shared settings are not verified.') : message,
        hasRemote: !isAuthenticationPreview() && Boolean(cache.version),
        version: isAuthenticationPreview() ? null : cache.version,
        updatedAt: cache.updatedAt,
        conflictCount: conflicts.length,
        pendingCount: queue.length,
        lastFetchedAt: isAuthenticationPreview() ? null : getMetadata().sharedSettingsLastFetchedAt || null,
        lastFetchError: getMetadata().sharedSettingsLastFetchError || '',
        lastFetchErrorCategory: getMetadata().sharedSettingsLastFetchErrorCategory || '',
        lastFetchErrorCode: getMetadata().sharedSettingsLastFetchErrorCode || '',
        lastFetchErrorMessage: getMetadata().sharedSettingsLastFetchErrorMessage || '',
        migration,
      };
    }

    function getSyncStatus() {
      const config = getConfig();
      const queue = getQueue();
      const sharedSettingsQueue = getSharedSettingsQueue();
      const foodLibraryQueue = getFoodLibraryQueue();
      const conflicts = getConflicts();
      const metadata = getMetadata();
      const pendingCount = queue.filter((operation) => operation.state !== 'conflicted').length;
      const sharedPendingCount = sharedSettingsQueue.filter((operation) => operation.state !== 'conflicted').length;
      const foodLibraryPendingCount = foodLibraryQueue.filter((operation) => operation.state !== 'conflicted').length;
      const totalPendingCount = pendingCount + sharedPendingCount + foodLibraryPendingCount;
      let state = 'saved';
      let message = 'Saved on this device';
      const localOnly = isLocalDeviceDevelopment();
      if (localOnly) {
        state = 'local-only';
        message = 'Local-device development — Supabase authentication and sync are disabled.';
      } else if (isAuthenticationPreview()) {
        state = 'auth-preview';
        message = isSensorAuthenticationPreview() ? 'Sensor acceptance preview — Live sensor access enabled; clinical sync disabled.' : 'Authentication preview — Production data access disabled.';
      } else if (!config.configured) {
        state = 'config-needed';
        message = 'Supabase setup needed';
      } else if (!isUsableSession(session)) {
        state = 'signed-out';
        message = 'Sign in to sync';
      } else if (conflicts.length) {
        state = 'conflict';
        message = 'Conflict needs review';
      } else if (sharedSettingsQueue.some((operation) => operation.state === 'needs-attention' || !hasValidSettingsAudit(operation)
        || hasPermanentSettingsWriteFailure(operation))) {
        state = 'needs-attention';
        message = 'Pending settings need review. Automatic upload is blocked; local changes are preserved.';
      } else if (totalPendingCount && !navigator.onLine) {
        state = 'offline';
        message = formatPendingSyncMessage({
          recordPendingCount: pendingCount,
          sharedSettingsPendingCount: sharedPendingCount,
          foodLibraryPendingCount,
        }, 'Offline — ');
      } else if (fullSyncPromise) {
        state = 'syncing';
        message = 'Syncing...';
      } else if (totalPendingCount) {
        state = processing || processingSharedSettings || processingFoodLibrary ? 'syncing' : 'waiting';
        message = processing || processingSharedSettings || processingFoodLibrary
          ? `Syncing ${getPendingSyncParts({
            recordPendingCount: pendingCount,
            sharedSettingsPendingCount: sharedPendingCount,
            foodLibraryPendingCount,
          }).join(', ')}…`
          : formatPendingSyncMessage({
            recordPendingCount: pendingCount,
            sharedSettingsPendingCount: sharedPendingCount,
            foodLibraryPendingCount,
          });
      } else if (metadata.lastSuccessfulSyncAt) {
        state = 'synced';
        message = 'Synced';
      }
      return {
        configured: config.configured && !localOnly,
        localOnly,
        productionDataDisabled: isAuthenticationPreview(),
        sensorPreviewEnabled: isSensorAuthenticationPreview(),
        signedIn: isUsableSession(session),
        hasStoredSession: hasStoredSession(),
        authResolved,
        deviceIdentity: getDeviceIdentity(),
        pendingCount: totalPendingCount,
        recordPendingCount: pendingCount,
        sharedSettingsPendingCount: sharedPendingCount,
        foodLibraryPendingCount,
        conflictCount: conflicts.length,
        sharedSettingsStatus: getSharedSettingsStatus(),
        lastSuccessfulSyncAt: metadata.lastSuccessfulSyncAt,
        lastFullSyncSucceededAt: metadata.lastFullSyncSucceededAt || metadata.lastSuccessfulSyncAt || null,
        lastRecordQueueSuccessAt: metadata.lastRecordQueueSuccessAt || null,
        lastSettingsFetchSucceededAt: metadata.lastSettingsFetchSucceededAt || null,
        lastRealtimeConnectedAt: metadata.lastRealtimeConnectedAt || null,
        lastFullSyncAttemptAt: metadata.lastFullSyncAttemptAt || null,
        realtimeStatus: metadata.realtimeStatus || 'idle',
        lastError: metadata.lastError || '',
        lastErrorCategory: metadata.lastErrorCategory || '',
        lastErrorCode: metadata.lastErrorCode || '',
        lastErrorMessage: metadata.lastErrorMessage || '',
        lastSyncAttempt: metadata.lastSyncAttempt || null,
        lastFoodSyncAttempt: metadata.lastFoodSyncAttempt || null,
        state,
        message,
      };
    }

    function getRecordQueueSnapshot() {
      return getQueue().map(sanitizeOperationMetadata);
    }

    function formatCountLabel(count, singular, plural = `${singular}s`) {
      return `${count} ${count === 1 ? singular : plural}`;
    }

    function getPendingSyncParts({ recordPendingCount = 0, sharedSettingsPendingCount = 0, foodLibraryPendingCount = 0 } = {}) {
      return [
        recordPendingCount ? formatCountLabel(recordPendingCount, 'record') : '',
        sharedSettingsPendingCount ? formatCountLabel(sharedSettingsPendingCount, 'setting') : '',
        foodLibraryPendingCount ? formatCountLabel(foodLibraryPendingCount, 'food item') : '',
      ].filter(Boolean);
    }

    function formatPendingSyncMessage(statusCounts, prefix = '') {
      const parts = getPendingSyncParts(statusCounts);
      if (!parts.length) return prefix ? `${prefix}No pending sync items` : 'No pending sync items';
      const joined = parts.join(', ');
      return `${prefix}${joined} waiting to sync`;
    }

    function summarizeSanitizedOperations(operations) {
      const byEntityType = {};
      const byOperationType = {};
      const byState = {};
      const duplicateTargets = new Map();
      let retryingCount = 0;
      let oldestCreatedAt = '';
      let newestCreatedAt = '';
      operations.forEach((operation) => {
        const entityType = operation.entityType || operation.recordType || 'record';
        const operationType = operation.operationType || 'unknown';
        const state = operation.state || operation.syncState || 'pending';
        byEntityType[entityType] = Number(byEntityType[entityType] || 0) + 1;
        byOperationType[operationType] = Number(byOperationType[operationType] || 0) + 1;
        byState[state] = Number(byState[state] || 0) + 1;
        if (operation.retryCount) retryingCount += 1;
        const createdAt = operation.operationCreatedAt || operation.createdAt || '';
        if (createdAt && (!oldestCreatedAt || createdAt < oldestCreatedAt)) oldestCreatedAt = createdAt;
        if (createdAt && (!newestCreatedAt || createdAt > newestCreatedAt)) newestCreatedAt = createdAt;
        const targetKey = `${entityType}:${operation.operationType || ''}:${operation.recordId || operation.remoteId || ''}`;
        duplicateTargets.set(targetKey, Number(duplicateTargets.get(targetKey) || 0) + 1);
      });
      return {
        total: operations.length,
        byEntityType,
        byOperationType,
        byState,
        retryingCount,
        duplicateTargets: Array.from(duplicateTargets.entries())
          .filter(([, count]) => count > 1)
          .map(([target, count]) => ({ target, count })),
        oldestCreatedAt,
        newestCreatedAt,
      };
    }

    // Read-only diagnostic boundary: never return payloads or free-form error text.
    function getPendingSharedSettingsDiagnostics() {
      const safeInteger = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
      const safeTimestamp = (value) => typeof value === 'string'
        && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)
        && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
      const safeId = (value) => typeof value === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
        ? value.toLowerCase() : null;
      const categories = new Set(['authentication', 'authorization', 'duplicate', 'validation', 'network', 'missing-record', 'remote']);
      const sqlCodes = new Set(['23502', '23503', '23505', '23514', '22023', '22P02', '28000', '28P01', '42501',
        'P0001', 'P0002', '40001', '40P01', '57014', '08000', '08001', '08003', '08006', '53300', '53400',
        '55P03', '42P01', '42703', '42883', 'XX000']);
      const states = new Set(['pending', 'conflicted', 'failed', 'needs-attention']);
      const storedQueue = readJson(SHARED_SETTINGS_QUEUE_KEY, []);
      const queue = Array.isArray(storedQueue) ? storedQueue.filter((item) => item && typeof item === 'object') : [];
      return {
        schemaVersion: 1,
        capturedAt: nowIso(),
        online: Boolean(navigator.onLine),
        authenticatedSessionPresent: Boolean(session?.user?.id),
        processorActive: Boolean(processingSharedSettings),
        authoritativeVersion: safeInteger(latestFetchedSharedSettings?.settings?.version),
        authoritativeFetchedAt: safeTimestamp(latestFetchedSharedSettings?.fetchedAt),
        operations: queue.map((operation) => {
          const audit = operation?.auditEvent;
          const eventId = safeId(audit?.eventId);
          const rawCode = typeof operation?.lastErrorCode === 'string' ? operation.lastErrorCode : '';
          const code = sqlCodes.has(rawCode) || /^PGRST\d{3}$/.test(rawCode) || /^[45]\d{2}$/.test(rawCode) ? rawCode : null;
          const category = categories.has(operation?.lastErrorCategory) ? operation.lastErrorCategory : 'unavailable';
          // Inspect locally, then export only a fixed classification, never the message.
          const message = typeof operation?.lastErrorMessage === 'string' ? operation.lastErrorMessage : '';
          const stage = ['audit-lookup', 'write-rpc', 'acknowledgment', 'reconciliation'].includes(operation.lastFailureStage)
            ? operation.lastFailureStage : 'unavailable';
          let failure = 'unavailable';
          if (stage === 'audit-lookup') {
            failure = 'audit-lookup-failed';
          } else if (stage === 'reconciliation') {
            failure = 'reconciliation-failed';
          } else if (stage === 'write-rpc' && operation.lastWriteRejected !== true) {
            failure = 'write-outcome-unknown';
          } else if (stage === 'acknowledgment' && !/^Invalid Shared Settings (?:insert|update) response\.$/.test(message)) {
            failure = 'acknowledgment-uncertain';
          } else if (code === '23502' && /null value in column ["']event_id["']/i.test(message)
            && /relation ["']lee_lee_settings_audit["']/i.test(message) && /not-null constraint/i.test(message)) {
            failure = 'audit-event-id-required';
          } else if (code === '22023' && message === SETTINGS_AUDIT_REQUIRED_MESSAGE) {
            failure = 'audit-event-id-required';
          } else if (code === '22023' && message === SETTINGS_VERSION_REQUIRED_MESSAGE) {
            failure = 'invalid-settings-version';
          } else if (/^Invalid Shared Settings (?:insert|update) response\.$/.test(message)) {
            failure = 'invalid-rpc-response';
          } else if (['authentication', 'authorization', 'network', 'duplicate', 'missing-record'].includes(category)) {
            failure = category;
          } else if (code?.startsWith('23')) {
            failure = 'other-constraint';
          } else if (code || category !== 'unavailable') {
            failure = 'other-rejection';
          }
          return {
            operationId: safeId(operation?.id),
            operationType: ['insert-shared-settings', 'update-shared-settings'].includes(operation?.type) ? operation.type : 'unavailable',
            baseVersion: safeInteger(operation?.baseVersion),
            auditEventState: audit === null ? 'null' : audit === undefined ? 'missing' : typeof audit === 'object' && !Array.isArray(audit) ? 'present' : 'invalid',
            auditEventIdState: audit?.eventId === null ? 'null' : audit?.eventId === undefined ? 'missing' : eventId ? 'present' : 'invalid',
            auditEventId: eventId,
            lastErrorCategory: category,
            lastErrorCode: code,
            lastFailureStage: stage,
            lastFailureClassification: failure,
            retryCount: safeInteger(operation?.retryCount),
            coalescedCount: safeInteger(operation?.coalescedCount),
            state: states.has(operation?.state) ? operation.state : 'unavailable',
            createdAt: safeTimestamp(operation?.createdAt),
            lastAttemptAt: safeTimestamp(operation?.lastAttemptAt),
            nextRetryAt: null,
            retryEligibility: 'unavailable',
            acknowledgmentState: 'unavailable',
          };
        }),
      };
    }

    function getSyncDiagnostics() {
      const metadata = getMetadata();
      const recordQueue = getRecordQueueSnapshot();
      const sharedSettingsQueue = getSharedSettingsQueue().map(sanitizeOperationMetadata);
      const foodLibraryQueue = getFoodLibraryQueue().map((operation) => ({
        id: operation.id,
        recordId: operation.recordId,
        entityType: operation.entityType,
        targetTable: tableForLibraryEntity(operation.entityType),
        operationType: operation.type,
        state: operation.state || 'pending',
        retryCount: Number(operation.retryCount || 0),
        createdAt: operation.createdAt || '',
        updatedAt: operation.payload?.updatedAt || '',
        deleted: Boolean(operation.payload?.deletedAt),
        lastAttemptAt: operation.lastAttemptAt || '',
        lastErrorCategory: operation.lastErrorCategory || '',
        lastErrorCode: operation.lastErrorCode || '',
        lastErrorMessage: operation.lastErrorMessage || '',
      }));
      const allOperations = [...recordQueue, ...sharedSettingsQueue, ...foodLibraryQueue];
      return {
        summary: summarizeSanitizedOperations(allOperations),
        queue: recordQueue,
        sharedSettingsQueue,
        foodLibraryQueue,
        conflicts: getConflicts().map((conflict) => ({
          id: conflict.id,
          recordId: conflict.recordId,
          entityType: conflict.entityType || 'record',
          recordType: conflict.localRecord?.type || conflict.sharedRecord?.type || '',
          recordTimestamp: conflict.localRecord?.recordTimestamp || conflict.sharedRecord?.recordTimestamp || '',
          operationType: conflict.operation?.type || '',
          createdAt: conflict.createdAt || '',
          localVersion: Number(conflict.localRecord?.version || 1),
          sharedVersion: conflict.sharedRecord?.version ?? null,
        })),
        lastSyncAttempt: metadata.lastSyncAttempt || null,
        lastFoodSyncAttempt: metadata.lastFoodSyncAttempt || null,
        lastError: metadata.lastError || '',
        lastErrorCategory: metadata.lastErrorCategory || '',
        lastErrorCode: metadata.lastErrorCode || '',
        lastErrorMessage: metadata.lastErrorMessage || '',
        lastErrorDetails: metadata.lastErrorDetails || '',
        lastErrorHint: metadata.lastErrorHint || '',
        online: Boolean(navigator.onLine),
      };
    }

    function subscribe(listener) {
      listeners.add(listener);
      listener(getSyncStatus());
      return () => listeners.delete(listener);
    }

    async function ensureClient() {
      if (isLocalDeviceDevelopment()) return null;
      if (isAuthenticationPreview() && globalThis.isSecureContext !== true) {
        throw new Error('HTTPS required before credential testing.');
      }
      const config = getConfig();
      if (!config.configured) return null;
      if (!supabaseClient) {
        // Creation is delegated to the shared client module so LLT and LWVD
        // Family Sharing use one Supabase instance. Fail closed if it did
        // not load — never create a second client inline here.
        const sharedClient = globalThis.LandoSupabaseClient;
        if (!sharedClient || typeof sharedClient.ensureClient !== 'function') {
          throw new Error('Shared Supabase client unavailable: js/landos-world-supabase-client.js must load before js/lee-lees-tracker-sync.js.');
        }
        const preview = isAuthenticationPreview();
        const transport = preview ? createAuthenticationPreviewTransport(config.url, globalThis.fetch?.bind(globalThis)) : null;
        const client = await sharedClient.ensureClient(preview ? { fetchTransport: transport } : {});
        if (!client) return null;
        supabaseClient = preview ? restrictAuthenticationPreviewClient(client, () => session) : client;
      }
      return supabaseClient;
    }

    async function refreshSession(client) {
      const revision = sessionRevision;
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (revision === sessionRevision) acceptSession(data?.session);
      emit();
      return session;
    }

    // Authenticated sync may only start from a usable (unexpired) session.
    // An expired in-memory session still carries user.id, so user.id alone
    // is never proof. Refresh first; process pending work only after
    // usable authentication is restored.
    async function ensureUsableSession(client) {
      if (isUsableSession(session)) return true;
      if (!client) return false;
      try {
        await refreshSession(client);
      } catch (error) {
        return false;
      }
      return isUsableSession(session);
    }

    async function refreshAuthSession() {
      if (isLocalDeviceDevelopment() || isAuthenticationPreview()) return getSyncStatus();
      try {
        const client = await ensureClient();
        if (client) await ensureUsableSession(client);
      } catch (error) {
        // Still limited/denied; status emit below carries the truth.
      }
      emit();
      return getSyncStatus();
    }

    async function initialize() {
      if (initialized) return getSyncStatus();
      initialized = true;
      if (isLocalDeviceDevelopment()) {
        authResolved = true;
        emit();
        return getSyncStatus();
      }
      if (!isAuthenticationPreview()) pruneDefaultSeedFoodQueue();
      try {
        const client = await ensureClient();
        if (client) {
          client.auth.onAuthStateChange((_event, nextSession) => {
            acceptSession(nextSession);
            emit();
            if (isUsableSession(session) && !isAuthenticationPreview()) {
              reconcile().catch(() => {});
              reconcileSharedSettings().catch(() => {});
              reconcileFoodLibrary().catch(() => {});
              subscribeRealtime();
              subscribeSharedSettingsRealtime();
            } else {
              unsubscribeRealtime();
              unsubscribeSharedSettingsRealtime();
            }
          });
          const revision = sessionRevision;
          const { data, error } = await client.auth.getSession();
          if (error) throw error;
          if (revision === sessionRevision) acceptSession(data?.session);
          // The session is known now. Tell subscribers before the sequential
          // reconciles below, which can hang offline/slow: the tracker must
          // render and wire its controls while reconciliation continues.
          emit();
      if (isUsableSession(session) && !isAuthenticationPreview()) {
        subscribeRealtime();
        subscribeSharedSettingsRealtime();
        await reconcile();
        await reconcileSharedSettings();
        await reconcileSettingsAudit().catch(() => {});
        await reconcileFoodLibrary();
          }
        }
      } catch (error) {
        setMetadata({ lastError: 'Supabase could not be reached.' });
      }
      authResolved = true;
      emit();
      return getSyncStatus();
    }

    async function signIn(email, password) {
      if (isLocalDeviceDevelopment()) return { error: 'Authentication is disabled in local-device development.' };
      if (isAuthenticationPreview() && globalThis.isSecureContext !== true) return { error: 'HTTPS required before credential testing.' };
      let client;
      try { client = await ensureClient(); } catch (error) { return { error: describeSignInError(error) }; }
      if (!client) return { error: 'Supabase setup is missing.' };
      let result;
      try {
        result = await client.auth.signInWithPassword({ email, password });
      } catch (error) {
        return { error: describeSignInError(error) };
      }
      const { data, error } = result;
      if (error) {
        setMetadata({ lastError: error.message || 'Sign-in failed.' });
        emit();
        return { error: describeSignInError(error) };
      }
      acceptSession(data?.session);
      emit();
      if (isAuthenticationPreview()) return { ok: true };
      await reconcile();
      await reconcileSharedSettings();
      await reconcileFoodLibrary();
      subscribeRealtime();
      subscribeSharedSettingsRealtime();
      emit();
      return { ok: true };
    }

    async function signOut() {
      const client = await ensureClient();
      if (client) {
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) throw error;
      }
      acceptSession(null);
      latestFetchedSharedSettings = null;
      unsubscribeRealtime();
      unsubscribeSharedSettingsRealtime();
      emit();
    }

    function getLatestFetchedSharedSettings() {
      return latestFetchedSharedSettings
        ? {
          settings: normalizeSharedSettings(latestFetchedSharedSettings.settings),
          sourcePlan: latestFetchedSharedSettings.sourcePlan && { ...latestFetchedSharedSettings.sourcePlan },
          fetchedAt: latestFetchedSharedSettings.fetchedAt,
        }
        : null;
    }

    async function sendPasswordReset(email) {
      if (isAuthenticationPreview()) return { error: 'Password reset is not available in authentication preview.' };
      if (isLocalDeviceDevelopment()) return { error: 'Password reset is disabled in local-device development.' };
      if (isNativeApp()) return { notice: 'Password reset is not available in the app. Open Lando\'s World on the web and choose "Forgot password" to reset it there, then sign in here with your new password.' };
      const client = await ensureClient();
      if (!client) return { error: 'Supabase setup is missing.' };
      const redirectTo = `${location.origin}${location.pathname}`;
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) return { error: 'Password reset could not be started.' };
      return { ok: true };
    }

    function markLocalRecord(record, status, error = '') {
      const current = getDocument();
      const nextRecords = current.records.map((item) => item.id === record.id
        ? { ...item, syncStatus: status, syncError: error }
        : item);
      saveDocument({ ...current, records: nextRecords }, { keepStatus: true });
    }

    function acknowledgeRecord(operation, remote) {
      if (!remote?.id) throw new Error('Record upload returned no acknowledgement.');
      setQueue(getQueue().filter((item) => item.id !== operation.id).map((item) => {
        if (item.recordId !== remote.id) return item;
        if (item.type === 'soft-delete') return { ...item, baseVersion: remote.version };
        // Advance only a proven same-device successor of this acknowledged
        // Low Glucose write. Independent edits retain their stale base version
        // and therefore require the existing explicit conflict review.
        if (item.payload?.type === 'Low Glucose' && operation.payload?.type === 'Low Glucose'
          && item.dependsOnOperationId === operation.id && recordsHaveSameContent(operation.payload, remote)) {
          return { ...item, baseVersion: remote.version, payload: { ...item.payload, version: remote.version } };
        }
        return item;
      }));
      if (getQueue().some((item) => item.recordId === remote.id)) {
        const current = getDocument();
        saveDocument({ ...current, records: current.records.map((item) => item.id === remote.id ? { ...item, version: remote.version } : item) }, { keepStatus: true });
      } else {
        mergeRemoteRecords([remote]);
      }
      setMetadata({ lastRecordQueueSuccessAt: nowIso() });
    }

    function acknowledgeAbsentSoftDelete(operation) {
      setQueue(getQueue().filter((item) => item.id !== operation.id));
      markLocalRecord(operation.payload, 'synced', '');
      setMetadata({ lastRecordQueueSuccessAt: nowIso() });
    }

    function queueOperation(type, record, baseVersion = null, dependsOnOperationId = null) {
      if (isAuthenticationPreview()) return null;
      const operation = { ...createOperation(type, record, baseVersion), ...(dependsOnOperationId ? { dependsOnOperationId } : {}) };
      setQueue([...getQueue(), operation]);
      markLocalRecord(record, navigator.onLine ? 'waiting' : 'offline');
      emit();
      processQueue().catch(() => {});
      return operation;
    }

    function queueUpsert(record, existingRecord = null) {
      const identity = getDeviceIdentity() || 'Unknown';
      const now = nowIso();
      const nextRecord = normalizeRecord({
        ...record,
        version: existingRecord ? Number(existingRecord.version || 1) : 1,
        enteredBy: existingRecord?.enteredBy || record.enteredBy || identity,
        lastEditedBy: existingRecord ? identity : record.lastEditedBy || null,
        source: record.source || 'app',
        clientCreatedAt: record.clientCreatedAt || record.createdAt || now,
      });
      const previous = nextRecord.type === 'Low Glucose' && existingRecord
        ? getQueue().filter(item => item.recordId === record.id && ['insert', 'update'].includes(item.type)).at(-1) : null;
      const dependency = previous && recordsHaveSameContent(previous.payload, existingRecord) ? previous.id : null;
      return queueOperation(existingRecord ? 'update' : 'insert', nextRecord, existingRecord?.version || null, dependency);
    }

    function queueSoftDelete(record) {
      const identity = getDeviceIdentity() || 'Unknown';
      const now = nowIso();
      const nextRecord = normalizeRecord({
        ...record,
        deletedAt: now,
        deletedBy: identity,
        lastEditedBy: identity,
        updatedAt: now,
        version: Number(record.version || 1),
      });
      return queueOperation('soft-delete', nextRecord, record.version || null);
    }

    function queueRestore(record) {
      const identity = getDeviceIdentity() || 'Unknown';
      const now = nowIso();
      const nextRecord = normalizeRecord({
        ...record,
        deletedAt: null,
        deletedBy: null,
        lastEditedBy: identity,
        updatedAt: now,
        version: Number(record.version || 1),
      });
      return queueOperation('restore', nextRecord, record.version || null);
    }

    let processQueuePromise = null;
    function processQueue(...args) {
      if (processQueuePromise) return processQueuePromise;
      processQueuePromise = Promise.resolve().then(() => processQueueInternal(...args)).finally(() => { processQueuePromise = null; processing = false; });
      return processQueuePromise;
    }

    async function processQueueInternal(options = {}) {
      if (isAuthenticationPreview()) return getSyncStatus();
      if (processing || !navigator.onLine) return getSyncStatus();
      const client = await ensureClient();
      if (!client) return getSyncStatus();
      const queueSnapshot = getQueue();
      const skipped = queueSnapshot.filter((operation) => operation.state === 'needs-attention' && !options.includeNeedsAttention);
      const currentQueue = queueSnapshot.filter((operation) => operation.state !== 'needs-attention' || options.includeNeedsAttention);
      const attempt = createSyncAttempt(currentQueue.length);
      if (!currentQueue.length) {
        logSyncAttempt(attempt);
        return getSyncStatus();
      }
      try {
        const currentSession = await refreshSession(client);
        attempt.auth = {
          checked: true,
          valid: isUsableSession(currentSession),
          userIdAvailable: Boolean(currentSession?.user?.id),
          expiresAt: currentSession?.expires_at || currentSession?.expiresAt || null,
          error: '',
        };
      } catch (error) {
        const details = sanitizeSupabaseError(error);
        attempt.auth = {
          checked: true,
          valid: false,
          userIdAvailable: false,
          expiresAt: null,
          error: details.message || 'Session could not be refreshed.',
        };
        currentQueue.forEach((operation) => recordAttemptItem(attempt, operation, 'failed', {
          category: 'authentication',
          error: details,
        }));
        // No usable authentication: pending work stays exactly as queued
        // until a later refresh/sign-in restores it. Never mark it
        // needs-attention merely because the token could not refresh.
        setMetadata({ lastError: 'Sign in again to sync pending records.' });
        logSyncAttempt(attempt);
        emit();
        return getSyncStatus();
      }
      if (!isUsableSession(session)) {
        currentQueue.forEach((operation) => recordAttemptItem(attempt, operation, 'failed', {
          category: 'authentication',
          error: { code: '', status: null, message: 'No authenticated Supabase session.', details: '', hint: '' },
        }));
        setMetadata({ lastError: 'Sign in to sync pending records.' });
        logSyncAttempt(attempt);
        emit();
        return getSyncStatus();
      }
      processing = true;
      emit();
      const remaining = [];
      for (const operation of currentQueue) {
        const attemptedOperation = { ...(getQueue().find((item) => item.id === operation.id) || operation), lastAttemptAt: nowIso() };
        try {
          const remoteRecord = sanitizeRecordForRemote(attemptedOperation.payload, session.user.id);
          if (attemptedOperation.type === 'insert') {
            const { data, error } = await client
              .from(REMOTE_RECORDS_TABLE)
              .insert(remoteRecord)
              .select()
              .single();
            if (error) {
              if (isDuplicateKeyError(error)) {
                const existing = await fetchRemoteRecord(attemptedOperation.recordId);
                if (existing && recordsHaveSameContent(existing, attemptedOperation.payload)) {
                  acknowledgeRecord(attemptedOperation, existing);
                  recordAttemptItem(attempt, attemptedOperation, 'succeeded', { reconciledDuplicate: true });
                  continue;
                }
                await registerConflict(attemptedOperation, existing);
                recordAttemptItem(attempt, attemptedOperation, 'succeeded', { conflictCreated: true, category: 'conflict' });
                continue;
              }
              throw error;
            }
            acknowledgeRecord(attemptedOperation, recordFromRemote(data));
            recordAttemptItem(attempt, attemptedOperation, 'succeeded');
            continue;
          }
          const expectedVersion = Number(attemptedOperation.baseVersion || attemptedOperation.payload.version || 1);
          const { data, error } = await client
            .rpc('update_lee_lee_record_with_version', createVersionedMutationArgs(remoteRecord, expectedVersion));
          if (error) throw error;
          const updatedRow = Array.isArray(data) ? data[0] : data;
          if (!updatedRow?.id) {
            if (attemptedOperation.type === 'soft-delete') {
              const remoteState = await inspectRemoteRecord(attemptedOperation.recordId);
              if (remoteState.state === 'absent') {
                acknowledgeAbsentSoftDelete(attemptedOperation);
                recordAttemptItem(attempt, attemptedOperation, 'succeeded', {
                  category: 'missing-record',
                  idempotent: true,
                  remoteResultClassification: 'confirmed-absent',
                });
                continue;
              }
            }
            await registerConflict(attemptedOperation);
            recordAttemptItem(attempt, attemptedOperation, 'succeeded', { conflictCreated: true, category: 'conflict' });
            continue;
          }
          acknowledgeRecord(attemptedOperation, recordFromRemote(updatedRow));
          recordAttemptItem(attempt, attemptedOperation, 'succeeded');
        } catch (error) {
          const category = categorizeError(error);
          const details = sanitizeSupabaseError(error);
          if (attemptedOperation.type === 'soft-delete') {
            const remoteState = await inspectRemoteRecord(attemptedOperation.recordId);
            if (remoteState.state === 'absent') {
              acknowledgeAbsentSoftDelete(attemptedOperation);
              recordAttemptItem(attempt, attemptedOperation, 'succeeded', {
                category: 'missing-record',
                idempotent: true,
                remoteResultClassification: 'confirmed-absent',
              });
              continue;
            }
          }
          const failed = {
            ...attemptedOperation,
            retryCount: Number(attemptedOperation.retryCount || 0) + 1,
            lastErrorCategory: category,
            lastErrorCode: details.code,
            lastErrorMessage: details.message,
            lastErrorDetails: details.details,
            lastErrorHint: details.hint,
            state: DETERMINISTIC_ERROR_CATEGORIES.has(category) ? 'needs-attention' : 'pending',
          };
          remaining.push(failed);
          recordAttemptItem(attempt, operation, 'failed', {
            category,
            error: details,
          });
          if (failed.lastErrorCategory === 'low-glucose-compatibility') {
            setMetadata({ lastError: details.message, lastErrorCategory: category, lastErrorCode: details.code, lastErrorMessage: details.message });
            markLocalRecord(attemptedOperation.payload, 'needs-attention', details.message);
          } else if (['authentication', 'authorization', 'validation'].includes(failed.lastErrorCategory)) {
            setMetadata({
              lastError: 'A sync item needs review before it can be uploaded.',
              lastErrorCategory: failed.lastErrorCategory,
              lastErrorCode: details.code,
              lastErrorMessage: details.message,
            });
          } else if (failed.lastErrorCategory === 'conflict') {
            setMetadata({
              lastError: 'This record needs attention because the local and remote versions conflict.',
              lastErrorCategory: failed.lastErrorCategory,
              lastErrorCode: details.code,
              lastErrorMessage: details.message,
            });
          } else if (failed.lastErrorCategory === 'network') {
            setMetadata({
              lastError: 'Sync will retry when the connection is available.',
              lastErrorCategory: failed.lastErrorCategory,
              lastErrorCode: details.code,
              lastErrorMessage: details.message,
            });
          } else {
            setMetadata({
              lastError: 'Sync could not complete because the remote operation failed. It will be retried.',
              lastErrorCategory: failed.lastErrorCategory,
              lastErrorCode: details.code,
              lastErrorMessage: details.message,
            });
          }
        }
      }
      setQueue([...getQueue().filter((item) => !currentQueue.some((attempted) => attempted.id === item.id)), ...remaining]);
      processing = false;
      // Full-sync success is recorded only after every domain has completed.
      logSyncAttempt(attempt);
      emit();
      return getSyncStatus();
    }

    function isDuplicateKeyError(error) {
      return error?.code === '23505' || String(error?.message || '').toLowerCase().includes('duplicate');
    }

    async function fetchRemoteRecord(recordId) {
      const client = await ensureClient();
      if (client && isUsableSession(session)) {
        const { data } = await client
          .from(REMOTE_RECORDS_TABLE)
          .select('*')
            .eq('id', recordId)
          .eq('user_id', session.user.id)
          .maybeSingle();
        if (data) return recordFromRemote(data);
      }
      return null;
    }

    async function inspectRemoteRecord(recordId) {
      const client = await ensureClient();
      if (!client || !isUsableSession(session)) return { state: 'unknown', error: 'No authenticated client.' };
      const { data, error } = await client
        .from(REMOTE_RECORDS_TABLE)
        .select('*')
        .eq('id', recordId)
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (error) return { state: 'unknown', error: sanitizeSupabaseError(error) };
      return data ? { state: 'present', record: recordFromRemote(data) } : { state: 'absent' };
    }

    async function registerConflict(operation, knownSharedRecord = null) {
      const sharedRecord = knownSharedRecord || await fetchRemoteRecord(operation.recordId);
      setConflicts([
        ...getConflicts().filter((conflict) => conflict.recordId !== operation.recordId),
        {
          id: createId(),
          recordId: operation.recordId,
          operation,
          localRecord: operation.payload,
          sharedRecord,
          createdAt: nowIso(),
        },
      ]);
      markLocalRecord(operation.payload, 'conflict', 'This record changed on another device.');
    }

    async function reconcile(options = {}) {
      if (isAuthenticationPreview()) return getSyncStatus();
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return getSyncStatus();
      const { data, error } = await client
        .from(REMOTE_RECORDS_TABLE)
        .select('*')
        .eq('user_id', session.user.id)
        .order('recorded_at', { ascending: false });
      if (error) {
        setRefreshError(error, 'Shared records could not be refreshed.');
        emit();
        return getSyncStatus();
      }
      mergeRemoteRecords((data || []).map(recordFromRemote));
      await processQueue(options);
      emit();
      return getSyncStatus();
    }

    async function fetchSharedSettings() {
      if (isAuthenticationPreview()) return null;
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return null;
      const { data, error } = await client
        .from(REMOTE_SHARED_SETTINGS_TABLE)
        .select('*')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (error) throw error;
      const fetchedAt = nowIso();
      const settings = data ? sharedSettingsFromRemote(data) : null;
      latestFetchedSharedSettings = data && settings
        ? { settings, sourcePlan: getSharedInsulinPlanSource(data), fetchedAt }
        : null;
      setMetadata({
        sharedSettingsLastFetchedAt: fetchedAt,
        lastSettingsFetchSucceededAt: fetchedAt,
        sharedSettingsLastFetchError: '',
        sharedSettingsLastFetchErrorCategory: '',
        sharedSettingsLastFetchErrorCode: '',
        sharedSettingsLastFetchErrorMessage: '',
      });
      return settings;
    }


    function mergeSharedSettings(settings, { force = false } = {}) {
      if (!settings) return;
      const cached = getSharedSettingsCache();
      if (!force) {
        if (Number(settings.version || 0) < Number(cached.version || 0)) return;
        const local = normalizeSharedSettings(getLocalSharedSettings?.() || cached);
        if (settings.hasExplicitInsulinPlan === false && !sharedSettingsAreSame({ ...settings, insulinPlan: local.insulinPlan }, settings)) {
          registerSharedSettingsConflict(createSharedSettingsOperation(local, cached.version), settings).catch(() => {});
          return;
        }
        if (getConflicts().some((item) => item.recordId === 'shared-settings')) return;
        if (getSharedSettingsQueue().some((item) => !sharedSettingsAreSame(item.payload, settings))) return;
      }
      const normalized = setSharedSettingsCache({ ...settings, syncStatus: 'synced', syncError: '' });
      const localSettings = getLocalSharedSettings?.();
      // The settings fingerprint deliberately excludes the insulin plan ID and
      // the migrated-to-17 flag — the two fields insulin-plan verification
      // compares that sync ignores — so a device whose local plan diverged on
      // either (re-activated with unchanged values) would never apply the
      // authoritative settings and would stay stuck on a verification
      // mismatch. When the meaning matches but the ID or flag differs, still
      // apply locally so the device adopts the authoritative plan identity.
      // This is a local heal only: nothing uploads and the revision does not
      // move. A remote row without an explicit insulin plan must never
      // replace the local plan identity.
      const localPlan = localSettings
        ? normalizeSharedSettings(localSettings).insulinPlan
        : null;
      const planIdentityDiverged = normalized.hasExplicitInsulinPlan !== false
        && (localPlan?.id !== normalized.insulinPlan.id
          || localPlan?.bedtimeBaseUnitsMigratedTo17 !== normalized.insulinPlan.bedtimeBaseUnitsMigratedTo17);
      if (!getLocalSharedSettings || !sharedSettingsAreSame(localSettings, normalized) || planIdentityDiverged) {
        onSharedSettingsChange?.(normalized);
      }
    }

    async function reconcileSharedSettings() {
      if (isAuthenticationPreview()) return getSyncStatus();
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return getSyncStatus();
      try {
        const remoteSettings = await fetchSharedSettings();
        if (remoteSettings) {
          const pendingSettings = getSharedSettingsQueue()[0]?.payload;
          const migration = getSharedSettingsMigration();
          const localSettings = normalizeSharedSettings(getLocalSharedSettings?.() || null);
          if (!pendingSettings && remoteSettings.hasExplicitInsulinPlan === false && sharedSettingsHaveValues(localSettings) && !sharedSettingsAreSame({ ...remoteSettings, insulinPlan: localSettings.insulinPlan }, remoteSettings)) {
            await registerSharedSettingsConflict(createSharedSettingsOperation({
              ...localSettings,
              version: remoteSettings.version,
              lastEditedBy: getDeviceIdentity() || null,
            }, remoteSettings.version), remoteSettings);
            return getSyncStatus();
          }
          if (!migration.completed && sharedSettingsHaveValues(localSettings) && sharedSettingsAreSame(localSettings, remoteSettings)) {
            setSharedSettingsMigration({ completed: true, completedAt: nowIso() });
          }
          if (!pendingSettings || sharedSettingsAreSame(pendingSettings, remoteSettings)) {
            mergeSharedSettings(remoteSettings);
          }
        }
        await processSharedSettingsQueue();
      } catch (error) {
        const details = sanitizeSupabaseError(error);
        setMetadata({
          sharedSettingsLastFetchError: details.message || 'Shared settings could not be refreshed.',
          sharedSettingsLastFetchErrorCategory: categorizeError(error),
          sharedSettingsLastFetchErrorCode: details.code || '',
          sharedSettingsLastFetchErrorMessage: details.message || '',
        });
        setRefreshError(error, 'Patient and clinic information could not be refreshed.');
      }
      emit();
      return getSyncStatus();
    }

    function createSharedSettingsOperation(settings, baseVersion = null, auditEvent = undefined) {
      return {
        id: createId(),
        recordId: 'shared-settings',
        entityType: 'shared-settings',
        type: baseVersion ? 'update-shared-settings' : 'insert-shared-settings',
        payload: normalizeSharedSettings(settings),
        baseVersion,
        auditEvent: auditEvent === null ? null : (auditEvent || createSettingsAuditEvent(getSharedSettingsCache(), settings, baseVersion)),
        createdAt: nowIso(),
        retryCount: 0,
        lastErrorCategory: '',
        state: 'pending',
      };
    }

    function coalesceSharedSettingsOperation(operation, existingQueue) {
      const tail = existingQueue.at(-1);
      // An attempted (including response-unknown) operation is immutable. Legacy
      // null/invalid events also require explicit recovery, never silent replacement.
      if (!tail || !unsubmittedSettingsOperations.has(tail.id) || tail.state !== 'pending' || tail.lastAttemptAt || Number(tail.retryCount || 0)
        || hasPermanentSettingsWriteFailure(tail)
        || !hasValidSettingsAudit(tail) || !tail.auditEvent.previousSettings
        || ['displayName', 'deviceInstallationId', 'deviceProfile', 'devicePlatform', 'appEnvironment', 'appVersion']
          .some((field) => tail.auditEvent[field] !== operation.auditEvent[field])) return null;
      return {
        ...tail,
        payload: operation.payload,
        coalescedCount: Number(tail.coalescedCount || 1) + 1,
        auditEvent: {
          ...tail.auditEvent,
          changes: sharedSettingsChanges(tail.auditEvent.previousSettings, operation.payload),
        },
      };
    }

    function saveSharedSettings(settings) {
      if (isAuthenticationPreview()) return null;
      const previousSettings = getSharedSettingsCache();
      const existingQueue = getSharedSettingsQueue();
      const cachedVersion = previousSettings.version || null;
      const normalized = normalizeSharedSettings({
        ...settings,
        lastEditedBy: getDeviceIdentity() || null,
        syncStatus: navigator.onLine ? 'waiting' : 'offline',
      });
      // Use the established full settings meaning, not the narrower audit-field
      // list. A no-op must neither replace a pending intent nor stimulate retry.
      if (sharedSettingsAreSame(previousSettings, normalized)
        && (!existingQueue.length || sharedSettingsAreSame(existingQueue.at(-1).payload, normalized))) return existingQueue.at(-1) || null;
      const baseVersion = existingQueue.at(-1)?.baseVersion ?? normalized.version ?? cachedVersion;
      const operation = createSharedSettingsOperation(normalized, baseVersion);
      const coalesced = coalesceSharedSettingsOperation(operation, existingQueue);
      const queuedOperation = coalesced || operation;
      if (!coalesced) unsubmittedSettingsOperations.add(operation.id);
      setSharedSettingsQueue(coalesced ? [...existingQueue.slice(0, -1), coalesced] : [...existingQueue, operation]);
      setSharedSettingsCache({ ...normalized, version: normalized.version || cachedVersion });
      emit();
      processSharedSettingsQueue().catch(() => {});
      return queuedOperation;
    }

    function acknowledgeSharedSettings(operation, remote) {
      const acceptedEvent = {
        ...operation.auditEvent,
        versionBefore: remote?.versionBefore ?? operation.auditEvent?.versionBefore ?? null,
        versionAfter: remote?.versionAfter ?? remote?.version ?? null,
        status: 'Accepted',
        acceptedAt: remote?.acceptedAt || nowIso(),
        authorizedUserId: session?.user?.id || null,
        changes: remote?.changedFields || operation.auditEvent?.changes || [],
      };
      setSettingsAuditCache([acceptedEvent, ...getSettingsAuditCache().filter((event) => event.eventId !== acceptedEvent.eventId)]);
      const queue = getSharedSettingsQueue().filter((item) => item.id !== operation.id);
      setSharedSettingsQueue(queue.map((item, index) => {
        // Advance only the first proven, unsent same-device successor. Preserve
        // unrelated/legacy/attempted operations' expected versions verbatim.
        const successor = index === 0 && item.state === 'pending' && !item.lastAttemptAt && !Number(item.retryCount || 0)
          && hasValidSettingsAudit(item) && item.auditEvent.previousSettings
          && item.baseVersion === operation.baseVersion
          && sharedSettingsAreSame(item.auditEvent.previousSettings, operation.payload);
        return successor ? { ...item, baseVersion: remote.version, type: 'update-shared-settings' } : item;
      }));
      if (queue.length) {
        setSharedSettingsCache({ ...queue[queue.length - 1].payload, version: remote.version });
      } else {
        mergeSharedSettings(remote);
      }
      setMetadata({ lastError: '' });
    }

    async function appendSettingsAuditEvent(event, status) {
      if (isAuthenticationPreview()) return;
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client)) || !event?.eventId) return;
      await client.rpc('append_lee_lee_settings_audit_event', {
        p_audit_event: auditEventToRemote(event, session.user.id, status, null),
      });
      setSettingsAuditCache([{ ...event, status, authorizedUserId: session.user.id }, ...getSettingsAuditCache().filter((item) => item.eventId !== event.eventId)]);
    }

    async function reconcileSettingsAudit() {
      if (isAuthenticationPreview()) return getSyncStatus();
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return getSettingsAuditHistory();
      const { data, error } = await client
        .from(REMOTE_SETTINGS_AUDIT_TABLE)
        .select('*')
        .eq('authorized_user_id', session.user.id)
        .order('accepted_at', { ascending: false });
      if (error) throw error;
      const remoteEvents = (data || []).map(auditEventFromRemote);
      setSettingsAuditCache([...remoteEvents, ...getSettingsAuditCache().filter((event) => !remoteEvents.some((remote) => remote.eventId === event.eventId && remote.status === event.status))]);
      return getSettingsAuditHistory();
    }

    function getSettingsAuditHistory() {
      const pending = getSharedSettingsQueue().map((operation) => ({
        ...operation.auditEvent,
        status: operation.state === 'failed' ? 'Failed' : 'Requested',
      })).filter((event) => event?.eventId);
      const events = [...pending, ...getSettingsAuditCache()];
      return events.filter((event, index, list) => list.findIndex((item) => item.eventId === event.eventId) === index)
        .sort((left, right) => String(right.acceptedAt || right.clientCreatedAt || '').localeCompare(String(left.acceptedAt || left.clientCreatedAt || '')));
    }

    async function registerSharedSettingsConflict(operation, knownSharedSettings = null) {
      const sharedSettings = knownSharedSettings || await fetchSharedSettings();
      setConflicts([
        ...getConflicts().filter((conflict) => conflict.recordId !== 'shared-settings'),
        {
          id: createId(),
          recordId: 'shared-settings',
          entityType: 'shared-settings',
          operation,
          localRecord: operation.payload,
          sharedRecord: sharedSettings,
          createdAt: nowIso(),
        },
      ]);
      const latest = getSharedSettingsQueue().at(-1)?.payload || operation.payload;
      setSharedSettingsCache({ ...latest, syncStatus: 'conflict', syncError: 'Shared care settings changed on another device. Review before replacing local settings.' });
      if (operation.auditEvent) {
        setSettingsAuditCache([{
          ...operation.auditEvent,
          status: 'Conflict',
          versionAfter: sharedSettings?.version || null,
          acceptedAt: null,
        }, ...getSettingsAuditCache().filter((event) => event.eventId !== operation.auditEvent.eventId)]);
      }
    }

    let processSharedSettingsQueuePromise = null;
    function processSharedSettingsQueue(...args) {
      if (processSharedSettingsQueuePromise) return processSharedSettingsQueuePromise;
      processSharedSettingsQueuePromise = Promise.resolve().then(() => processSharedSettingsQueueInternal(...args)).finally(() => { processSharedSettingsQueuePromise = null; processingSharedSettings = false; });
      return processSharedSettingsQueuePromise;
    }

    function sharedSettingsResponseIsAccepted(result, operation) {
      const expectedVersion = operation.baseVersion == null ? 1 : operation.baseVersion + 1;
      return result?.status === 'accepted'
        && result.eventId === operation.auditEvent.eventId
        && result.settings?.user_id === session?.user?.id
        && result.settings?.version === expectedVersion
        && result.versionAfter === expectedVersion
        && (result.versionBefore ?? null) === (operation.baseVersion ?? null)
        && sharedSettingsAreSame(sharedSettingsFromRemote(result.settings), operation.payload);
    }

    function settingsRecoveryBackupMatches(operation) {
      if (!operation.recovery) return true;
      const expectedKey = `${SHARED_SETTINGS_QUEUE_KEY}:recovery:${operation.id}`;
      const backup = readJson(expectedKey, null);
      return operation.recovery.backupKey === expectedKey && backup?.ownerId === session?.user?.id
        && backup.operation?.id === operation.id && backup.candidate?.id === operation.id
        && backup.candidate?.auditEvent?.eventId === operation.auditEvent?.eventId
        && backup.candidate?.baseVersion === operation.baseVersion
        && JSON.stringify(backup.operation?.payload) === JSON.stringify(operation.payload)
        && JSON.stringify(backup.candidate?.payload) === JSON.stringify(operation.payload);
    }

    // Explicit device-local recovery. Never infer original save provenance or
    // overwrite differing authority. Sensitive backups stay on this device.
    async function recoverInvalidSharedSettingsOperation() {
      const stop = (reason) => ({ ok: false, reason });
      if (!navigator.onLine || processingSharedSettings || processSharedSettingsQueuePromise) return stop('Wait until online and synchronization is idle.');
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client)) || isAuthenticationPreview() || isLocalDeviceDevelopment()) return stop('Sign in to production before recovery.');
      if (!DEVICE_USERS.filter(name => name !== 'Unknown').includes(getDeviceIdentity())) return stop('Select your device profile before recovery.');
      if (getConflicts().some(item => item.recordId === 'shared-settings')) return stop('A settings conflict requires explicit review.');
      const recoveryUserId = session.user.id;
      const originalQueue = getSharedSettingsQueue();
      const operation = originalQueue[0];
      if (originalQueue.length !== 1 || operation?.type !== 'update-shared-settings'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operation.id)
        || !Number.isSafeInteger(operation.baseVersion) || operation.baseVersion < 1) return stop('Recovery requires one identifiable pending settings update.');
      const backupKey = `${SHARED_SETTINGS_QUEUE_KEY}:recovery:${operation.id}`;
      const storedBackup = localStorage.getItem(backupKey);
      let backup = storedBackup ? readJson(backupKey, null) : null;
      if (storedBackup && (!backup || backup.ownerId !== session.user.id || backup.operation?.id !== operation.id)) return stop('The recovery backup requires private review.');
      if (hasValidSettingsAudit(operation)) return stop('Audit identity is already prepared. Use Sync Now; unresolved conflicts require review.');
      if (operation.auditEvent != null || operation.lastErrorCode !== '23502') return stop('This operation does not match the missing-audit recovery condition.');
      const queueBeforeRead = JSON.stringify(originalQueue);
      let authoritative;
      try { authoritative = await fetchSharedSettings(); } catch (error) { return stop('Authoritative settings could not be read. Nothing was recovered.'); }
      if (session?.user?.id !== recoveryUserId || JSON.stringify(getSharedSettingsQueue()) !== queueBeforeRead || processingSharedSettings) return stop('The queue changed during review. Try again when synchronization is idle.');
      if (!authoritative || authoritative.hasExplicitInsulinPlan === false
        || authoritative.version !== operation.baseVersion
        || !sharedSettingsAreSame(authoritative, operation.payload)
        || !sharedSettingsAreSame(getSharedSettingsCache(), operation.payload)
        || (getLocalSharedSettings && !sharedSettingsAreSame(getLocalSharedSettings(), operation.payload))) {
        return stop('Recovery stopped: authoritative version or settings differ. Both versions are preserved; explicit conflict review is required.');
      }
      if (!backup) {
        const auditEvent = createSettingsAuditEvent(authoritative, operation.payload, authoritative.version);
        auditEvent.changeNote = 'Explicit recovery of missing audit identity; original save actor and time are unknown. No clinical values changed.';
        const candidate = { ...operation, auditEvent, state: 'pending', lastErrorCategory: '', lastErrorCode: '', lastErrorMessage: '',
          lastFailureStage: '', lastWriteRejected: false,
          recovery: { backupKey, preparedAt: nowIso(), authoritativeVersion: authoritative.version, approvedBy: getDeviceIdentity() } };
        backup = { schemaVersion: 1, ownerId: session.user.id, operation, queue: originalQueue,
          cachedSettings: getSharedSettingsCache(), authoritative, candidate, createdAt: nowIso() };
        const serialized = JSON.stringify(backup);
        try {
          localStorage.setItem(backupKey, serialized);
          if (localStorage.getItem(backupKey) !== serialized) return stop('Recovery backup could not be verified. The operation is unchanged.');
        } catch (error) { return stop('Recovery backup could not be saved. The operation is unchanged.'); }
      }
      if (JSON.stringify(backup.operation.payload) !== JSON.stringify(operation.payload)
        || backup.candidate?.id !== operation.id || !hasValidSettingsAudit(backup.candidate)
        || backup.candidate.baseVersion !== operation.baseVersion
        || JSON.stringify(backup.candidate.payload) !== JSON.stringify(operation.payload)
        || JSON.stringify(backup.queue) !== queueBeforeRead) return stop('Recovery backup does not match the preserved operation. Review is required.');
      // Persist the same candidate after interruption; never mint another event ID.
      try { setSharedSettingsQueue([backup.candidate]); } catch (error) { return stop('The backup is preserved; queue preparation failed. Retry only after storage is available.'); }
      await processSharedSettingsQueue();
      const fresh = await fetchSharedSettings();
      if (!getSharedSettingsQueue().length && fresh) mergeSharedSettings(fresh);
      emit();
      const status = getSharedSettingsStatus();
      return status.pendingCount || status.conflictCount
        ? stop('Recovery remains unresolved. The operation or conflict and its private backup are preserved. See Sync Diagnostics.')
        : { ok: true, reason: 'Settings recovery accepted and refreshed. Check insulin-plan verification and save a new entry.' };
    }

    function hasPermanentSettingsWriteFailure(operation) {
      return operation.lastFailureStage === 'write-rpc'
        && operation.lastWriteRejected === true
        && PERMANENT_SETTINGS_ERROR_CODES.has(operation.lastErrorCode);
    }

    function blockSharedSettingsOperation(operation, reason = SETTINGS_AUDIT_REQUIRED_MESSAGE) {
      // Preserve identity, payload and audit provenance. No automatic repair or replay.
      setSharedSettingsQueue(getSharedSettingsQueue().map((item) => item.id !== operation.id ? item : {
        ...item,
        state: 'needs-attention',
        lastErrorCategory: 'validation',
        lastErrorCode: item.lastErrorCode || '22023',
        lastErrorMessage: item.lastErrorMessage || reason,
      }));
    }

    async function processSharedSettingsQueueInternal() {
      if (isAuthenticationPreview()) return getSyncStatus();
      if (processingSharedSettings || !navigator.onLine) return getSyncStatus();
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return getSyncStatus();
      processingSharedSettings = true;
      emit();
      // Process the current head in order. A failed/blocked predecessor must never
      // be skipped or re-coalesced into a different event on later saves.
      while (!getConflicts().some((item) => item.recordId === 'shared-settings')) {
        const operation = getSharedSettingsQueue()[0];
        if (!operation) break;
        if ((operation.state && operation.state !== 'pending') || hasPermanentSettingsWriteFailure(operation)
          || !hasValidSettingsAudit(operation) || !settingsRecoveryBackupMatches(operation)
          || (operation.baseVersion != null && (!Number.isSafeInteger(operation.baseVersion) || operation.baseVersion < 1))) {
          blockSharedSettingsOperation(operation, hasValidSettingsAudit(operation) ? SETTINGS_VERSION_REQUIRED_MESSAGE : SETTINGS_AUDIT_REQUIRED_MESSAGE);
          break;
        }
        const attemptedOperation = { ...operation, lastAttemptAt: nowIso() };
        unsubmittedSettingsOperations.delete(operation.id);
        // Persist before sending: after interruption/restart this intent cannot be
        // mistaken for an unsent, freely coalescible operation.
        setSharedSettingsQueue(getSharedSettingsQueue().map((item) => item.id === operation.id ? attemptedOperation : item));
        let failureStage = 'audit-lookup';
        let writeRejected = false;
        try {
          // Event IDs identify immutable audit intents. The SQL RPC does not
          // deduplicate settings mutation by event ID; never replay an identity
          // already recorded remotely, even when current values happen to match.
          const { data: priorEvent, error: auditReadError } = await client.from(REMOTE_SETTINGS_AUDIT_TABLE)
            .select('*').eq('authorized_user_id', session.user.id)
            .eq('event_id', attemptedOperation.auditEvent.eventId).maybeSingle();
          if (auditReadError) throw auditReadError;
          if (priorEvent) {
            failureStage = 'reconciliation';
            if (attemptedOperation.recovery && priorEvent.status === 'Accepted'
              && priorEvent.event_id === attemptedOperation.auditEvent.eventId
              && priorEvent.authorized_user_id === session.user.id
              && priorEvent.version_before === attemptedOperation.baseVersion
              && priorEvent.version_after === attemptedOperation.baseVersion + 1) {
              const fresh = await fetchSharedSettings();
              if (fresh?.version === priorEvent.version_after && sharedSettingsAreSame(fresh, attemptedOperation.payload)
                && settingsRecoveryBackupMatches(attemptedOperation)) {
                acknowledgeSharedSettings(attemptedOperation, { ...fresh, versionBefore: priorEvent.version_before,
                  versionAfter: priorEvent.version_after, acceptedAt: priorEvent.accepted_at });
                continue;
              }
            }
            await registerSharedSettingsConflict(attemptedOperation);
            setSharedSettingsQueue(getSharedSettingsQueue().filter((item) => item.id !== operation.id));
            break;
          }
          const remotePayload = sharedSettingsToRemote(attemptedOperation.payload, session.user.id);
          const insert = attemptedOperation.baseVersion == null;
          const args = insert ? {
            p_settings: remotePayload,
            p_audit_event: auditEventToRemote(attemptedOperation.auditEvent, session.user.id, 'Accepted', 1),
          } : {
            p_expected_version: attemptedOperation.baseVersion,
            p_patient_name: remotePayload.patient_name,
            p_patient_date_of_birth: remotePayload.patient_date_of_birth,
            p_clinic_name: remotePayload.clinic_name,
            p_clinic_phone: remotePayload.clinic_phone,
            p_last_edited_by: remotePayload.last_edited_by,
            p_payload: remotePayload.payload,
            p_app_schema_version: remotePayload.app_schema_version,
            p_audit_event: auditEventToRemote(attemptedOperation.auditEvent, session.user.id, 'Accepted', attemptedOperation.baseVersion + 1),
          };
          if (attemptedOperation.recovery && !settingsRecoveryBackupMatches(attemptedOperation)) {
            throw new Error('Recovery ownership or backup changed before submission.');
          }
          failureStage = 'write-rpc';
          const { data, error } = await client.rpc(insert ? 'insert_lee_lee_shared_settings_with_audit' : 'update_lee_lee_shared_settings_with_audit', args);
          if (error) {
            writeRejected = true;
            if (insert && isDuplicateKeyError(error)) {
              failureStage = 'reconciliation';
              await registerSharedSettingsConflict(attemptedOperation);
              setSharedSettingsQueue(getSharedSettingsQueue().filter((item) => item.id !== operation.id));
              break;
            }
            throw error;
          }
          failureStage = 'acknowledgment';
          const result = data || {};
          if (result.status === 'conflict') {
            failureStage = 'reconciliation';
            await registerSharedSettingsConflict(attemptedOperation, result.settings ? sharedSettingsFromRemote(result.settings) : null);
            setSharedSettingsQueue(getSharedSettingsQueue().filter((item) => item.id !== operation.id));
            break;
          }
          if (!sharedSettingsResponseIsAccepted(result, attemptedOperation)) {
            throw new Error(`Invalid Shared Settings ${insert ? 'insert' : 'update'} response.`);
          }
          if (attemptedOperation.recovery) {
            failureStage = 'reconciliation';
            const fresh = await fetchSharedSettings();
            if (fresh?.version !== result.versionAfter || !sharedSettingsAreSame(fresh, attemptedOperation.payload)
              || !settingsRecoveryBackupMatches(attemptedOperation)) {
              throw new Error('Recovered settings require authoritative reconciliation.');
            }
          }
          acknowledgeSharedSettings(attemptedOperation, {
            ...sharedSettingsFromRemote(result.settings),
            versionBefore: result.versionBefore,
            versionAfter: result.versionAfter,
            acceptedAt: result.acceptedAt,
            changedFields: result.changedFields,
          });
        } catch (error) {
          const sanitizedError = sanitizeSupabaseError(error);
          const permanent = failureStage === 'write-rpc' && writeRejected
            && PERMANENT_SETTINGS_ERROR_CODES.has(sanitizedError.code);
          setSharedSettingsQueue(getSharedSettingsQueue().map((item) => item.id !== operation.id ? item : {
            ...item,
            retryCount: Number(attemptedOperation.retryCount || 0) + 1,
            lastFailureStage: failureStage,
            lastWriteRejected: failureStage === 'write-rpc' && writeRejected,
            lastErrorCategory: permanent ? 'validation' : categorizeError(error),
            lastErrorCode: sanitizedError.code,
            lastErrorMessage: permanent ? 'Settings validation failed. Pending settings are preserved for review.' : sanitizedError.message,
            state: permanent ? 'needs-attention' : 'pending',
          }));
          break;
        }
      }
      processingSharedSettings = false;
      emit();
      return getSyncStatus();
    }

    function mergeRemoteRecords(remoteRecords, { force = false } = {}) {
      if (!remoteRecords.length) return;
      const current = getDocument();
      const pendingIds = new Set([...getQueue(), ...getConflicts()].map((operation) => operation.recordId));
      const safeRemote = remoteRecords.filter((record) => force || !pendingIds.has(record.id));
      const merged = mergeDocuments(current, { ...current, records: safeRemote });
      saveDocument(merged, { keepStatus: true });
      onRemoteChange?.(merged);
    }

    function normalizeLibraryItem(entityType, item) {
      const normalizer = entityType === 'saved-meal' ? normalizeSavedMeal : normalizeFood;
      return normalizer ? normalizer(item) : item;
    }

    function tableForLibraryEntity(entityType) {
      return entityType === 'saved-meal' ? REMOTE_SAVED_MEALS_TABLE : REMOTE_FOODS_TABLE;
    }

    function mergeRemoteLibraryItems(entityType, remoteItems) {
      if (!remoteItems.length) return;
      const current = getDocument();
      const key = entityType === 'saved-meal' ? 'savedMeals' : 'foodLibrary';
      const pendingIds = new Set(getFoodLibraryQueue().filter((operation) => operation.entityType === entityType).map((operation) => operation.recordId));
      const safeRemote = remoteItems.filter((item) => !pendingIds.has(item.id));
      const merged = mergeDocuments(current, { ...current, [key]: safeRemote });
      saveDocument(merged, { keepStatus: true });
      onRemoteChange?.(merged);
    }

    function createLibraryOperation(entityType, item, baseVersion = null) {
      const normalized = normalizeLibraryItem(entityType, item);
      return {
        id: createId(),
        recordId: normalized.id,
        entityType,
        type: 'upsert-library-item',
        payload: publicLibraryItem(normalized),
        baseVersion,
        createdAt: nowIso(),
        retryCount: 0,
        lastErrorCategory: '',
        state: 'pending',
      };
    }

    function pruneDefaultSeedFoodQueue() {
      const queue = getFoodLibraryQueue();
      const filteredQueue = queue.filter((operation) => !isDefaultSeedFoodOperation(operation));
      if (filteredQueue.length !== queue.length) {
        setFoodLibraryQueue(filteredQueue);
      }
      return filteredQueue;
    }

    function queueLibraryUpsert(entityType, item, existingItem = null) {
      if (isAuthenticationPreview()) return null;
      const operation = createLibraryOperation(entityType, item, existingItem?.version || null);
      if (isDefaultSeedFoodOperation(operation)) {
        pruneDefaultSeedFoodQueue();
        emit();
        return null;
      }
      setFoodLibraryQueue([...pruneDefaultSeedFoodQueue().filter((queued) => queued.recordId !== operation.recordId || queued.entityType !== entityType), operation]);
      emit();
      processFoodLibraryQueue().catch(() => {});
      return operation;
    }

    function queueFoodUpsert(item, existingItem = null) {
      return queueLibraryUpsert('food', item, existingItem);
    }

    function queueSavedMealUpsert(item, existingItem = null) {
      return queueLibraryUpsert('saved-meal', item, existingItem);
    }

    async function reconcileFoodLibrary() {
      if (isAuthenticationPreview()) return getSyncStatus();
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return getSyncStatus();
      try {
        const [{ data: foodRows, error: foodError }, { data: mealRows, error: mealError }] = await Promise.all([
          client.from(REMOTE_FOODS_TABLE).select('*').eq('user_id', session.user.id).order('updated_at', { ascending: false }),
          client.from(REMOTE_SAVED_MEALS_TABLE).select('*').eq('user_id', session.user.id).order('updated_at', { ascending: false }),
        ]);
        if (foodError) throw foodError;
        if (mealError) throw mealError;
        mergeRemoteLibraryItems('food', (foodRows || []).map((row) => normalizeLibraryItem('food', libraryItemFromRemote(row, 'food'))).filter(Boolean));
        mergeRemoteLibraryItems('saved-meal', (mealRows || []).map((row) => normalizeLibraryItem('saved-meal', libraryItemFromRemote(row, 'saved-meal'))).filter(Boolean));
        await processFoodLibraryQueue();
      } catch (error) {
        setMetadata({ lastError: 'Food Library could not be refreshed.' });
        await processFoodLibraryQueue();
      }
      emit();
      return getSyncStatus();
    }

    let processFoodLibraryQueuePromise = null;
    function processFoodLibraryQueue(...args) {
      if (processFoodLibraryQueuePromise) return processFoodLibraryQueuePromise;
      processFoodLibraryQueuePromise = Promise.resolve().then(() => processFoodLibraryQueueInternal(...args)).finally(() => { processFoodLibraryQueuePromise = null; processingFoodLibrary = false; });
      return processFoodLibraryQueuePromise;
    }

    async function processFoodLibraryQueueInternal() {
      if (isAuthenticationPreview()) return getSyncStatus();
      if (processingFoodLibrary || !navigator.onLine) return getSyncStatus();
      const client = await ensureClient();
      if (!client || !(isUsableSession(session) || await ensureUsableSession(client))) return getSyncStatus();
      processingFoodLibrary = true;
      emit();
      const remaining = [];
      const snapshot = pruneDefaultSeedFoodQueue();
      const attempt = { startedAt: nowIso(), attempted: snapshot.length, succeeded: 0, failed: 0 };
      for (const operation of snapshot) {
        const attemptedOperation = { ...operation, lastAttemptAt: nowIso() };
        try {
          const normalized = normalizeLibraryItem(attemptedOperation.entityType, attemptedOperation.payload);
          const remote = sanitizeLibraryItemForRemote(normalized, session.user.id, attemptedOperation.entityType);
          const { data, error } = await client
            .from(tableForLibraryEntity(attemptedOperation.entityType))
            .upsert(remote, { onConflict: 'id' })
            .select()
            .single();
          if (error) throw error;
          if (!data?.id) throw new Error('Food upload returned no acknowledgement.');
          attempt.succeeded += 1;
          setFoodLibraryQueue(getFoodLibraryQueue().filter((item) => item.id !== operation.id));
          const mergedItem = normalizeLibraryItem(attemptedOperation.entityType, libraryItemFromRemote(data, attemptedOperation.entityType));
          if (mergedItem) mergeRemoteLibraryItems(attemptedOperation.entityType, [mergedItem]);
        } catch (error) {
          const sanitizedError = sanitizeSupabaseError(error);
          attempt.failed += 1;
          remaining.push({
            ...attemptedOperation,
            retryCount: Number(attemptedOperation.retryCount || 0) + 1,
            lastErrorCategory: categorizeError(error),
            lastErrorCode: sanitizedError.code,
            lastErrorMessage: sanitizedError.message,
            state: 'failed',
          });
          setMetadata({ lastError: `Food upload failed${sanitizedError.code ? ` (${sanitizedError.code})` : ''}: ${sanitizedError.message || 'No error details returned.'}` });
        }
      }
      setFoodLibraryQueue([...getFoodLibraryQueue().filter((item) => !snapshot.some((old) => old.id === item.id)), ...remaining.filter((item) => getFoodLibraryQueue().some((current) => current.id === item.id))]);
      if (snapshot.length) setMetadata({ lastFoodSyncAttempt: { ...attempt, finishedAt: nowIso() } });
      processingFoodLibrary = false;
      emit();
      return getSyncStatus();
    }

    function subscribeRealtime() {
      if (isAuthenticationPreview()) return;
      if (!supabaseClient || !isUsableSession(session) || realtimeChannel) return;
      setMetadata({ realtimeStatus: 'connecting' });
      realtimeChannel = supabaseClient
        .channel('lee-lee-records')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: REMOTE_RECORDS_TABLE,
            filter: `user_id=eq.${session.user.id}`,
          },
          (payload) => {
            const row = payload.new || payload.old;
            if (row?.id) mergeRemoteRecords([recordFromRemote(row)]);
          },
        )
        .subscribe((status) => {
          setMetadata({ realtimeStatus: status === 'SUBSCRIBED' ? 'connected' : 'connecting' });
          if (status === 'SUBSCRIBED') setMetadata({ lastRealtimeConnectedAt: nowIso() });
          emit();
        });
    }

    function subscribeSharedSettingsRealtime() {
      if (isAuthenticationPreview()) return;
      if (!supabaseClient || !isUsableSession(session) || sharedSettingsChannel) return;
      sharedSettingsChannel = supabaseClient
        .channel('lee-lee-shared-settings')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: REMOTE_SHARED_SETTINGS_TABLE,
            filter: `user_id=eq.${session.user.id}`,
          },
          (payload) => {
            const row = payload.new || payload.old;
            if (row?.user_id) {
              const pending = getSharedSettingsQueue()[0]?.payload;
              const remoteSettings = sharedSettingsFromRemote(row);
              latestFetchedSharedSettings = {
                settings: remoteSettings,
                sourcePlan: getSharedInsulinPlanSource(row),
                fetchedAt: nowIso(),
              };
              setMetadata({
                sharedSettingsLastFetchedAt: latestFetchedSharedSettings.fetchedAt,
                sharedSettingsLastFetchError: '',
                sharedSettingsLastFetchErrorCategory: '',
                sharedSettingsLastFetchErrorCode: '',
                sharedSettingsLastFetchErrorMessage: '',
              });
              if (!pending || sharedSettingsAreSame(pending, remoteSettings)) mergeSharedSettings(remoteSettings);
            }
          },
        )
        .subscribe(() => {});
    }

    function unsubscribeRealtime() {
      if (realtimeChannel && supabaseClient) supabaseClient.removeChannel(realtimeChannel);
      realtimeChannel = null;
      setMetadata({ realtimeStatus: 'idle' });
    }

    function unsubscribeSharedSettingsRealtime() {
      if (sharedSettingsChannel && supabaseClient) supabaseClient.removeChannel(sharedSettingsChannel);
      sharedSettingsChannel = null;
    }

    async function keepSharedVersion(recordId) {
      if (isAuthenticationPreview()) return;
      const conflicts = getConflicts();
      const conflict = conflicts.find((item) => item.recordId === recordId);
      if (!conflict) return;
      if (conflict.entityType === 'shared-settings') {
        setSharedSettingsQueue(getSharedSettingsQueue().filter((operation) => operation.recordId !== recordId));
        if (conflict.sharedRecord) mergeSharedSettings(conflict.sharedRecord, { force: true });
        setConflicts(conflicts.filter((item) => item.recordId !== recordId));
        emit();
        return;
      }
      setQueue(getQueue().filter((operation) => operation.recordId !== recordId));
      if (conflict.sharedRecord) mergeRemoteRecords([conflict.sharedRecord], { force: true });
      setConflicts(conflicts.filter((item) => item.recordId !== recordId));
      emit();
    }

    async function useLocalVersion(recordId) {
      if (isAuthenticationPreview()) return;
      const conflicts = getConflicts();
      const conflict = conflicts.find((item) => item.recordId === recordId);
      if (!conflict) return;
      if (conflict.entityType === 'shared-settings') {
        const sharedVersion = Number(conflict.sharedRecord?.version || conflict.operation.baseVersion || 1);
        setConflicts(conflicts.filter((item) => item.recordId !== recordId));
        setSharedSettingsQueue([
          ...getSharedSettingsQueue().filter((operation) => operation.recordId !== recordId),
          createSharedSettingsOperation({
            ...(getSharedSettingsQueue().at(-1)?.payload || conflict.localRecord),
            version: sharedVersion,
            lastEditedBy: getDeviceIdentity() || null,
          }, sharedVersion),
        ]);
        await processSharedSettingsQueue();
        return;
      }
      const sharedVersion = Number(conflict.sharedRecord?.version || conflict.operation.baseVersion || 1);
      setConflicts(conflicts.filter((item) => item.recordId !== recordId));
      setQueue([
        ...getQueue().filter((operation) => operation.recordId !== recordId),
        {
          ...createOperation('update', {
            ...conflict.localRecord,
            version: sharedVersion,
            lastEditedBy: getDeviceIdentity() || 'Unknown',
          }, sharedVersion),
        },
      ]);
      await processQueue();
    }

    function cleanupIdenticalConflicts() {
      if (isAuthenticationPreview()) return 0;
      const conflicts = getConflicts();
      const remaining = [];
      const resolvedIds = new Set();
      let resolvedCount = 0;
      conflicts.forEach((conflict) => {
        if (conflict.entityType === 'shared-settings') {
          remaining.push(conflict);
          return;
        }
        const identical = conflict.entityType === 'shared-settings'
          ? sharedSettingsAreSame(conflict.localRecord, conflict.sharedRecord)
          : recordsHaveSameContent(conflict.localRecord, conflict.sharedRecord);
        if (identical && conflict.sharedRecord) {
          resolvedCount += 1;
          resolvedIds.add(conflict.recordId);
          if (conflict.entityType === 'shared-settings') {
            mergeSharedSettings(conflict.sharedRecord, { force: true });
          } else {
            mergeRemoteRecords([conflict.sharedRecord], { force: true });
          }
          return;
        }
        remaining.push(conflict);
      });
      if (resolvedCount) {
        setConflicts(remaining);
        setQueue(getQueue().filter((operation) => !resolvedIds.has(operation.recordId)));
        setSharedSettingsQueue(getSharedSettingsQueue().filter((operation) => !resolvedIds.has(operation.recordId)));
        emit();
      }
      return resolvedCount;
    }

    async function keepSharedVersions(recordIds) {
      const summary = { resolved: 0, failed: 0 };
      for (const recordId of recordIds) {
        const before = getConflicts().length;
        await keepSharedVersion(recordId);
        if (getConflicts().length < before) summary.resolved += 1;
        else summary.failed += 1;
      }
      return summary;
    }

    async function useLocalVersions(recordIds) {
      const summary = { resolved: 0, failed: 0 };
      for (const recordId of recordIds) {
        const before = getConflicts().length;
        await useLocalVersion(recordId);
        if (getConflicts().length < before) summary.resolved += 1;
        else summary.failed += 1;
      }
      return summary;
    }

    function syncAll(options = {}) {
      if (isAuthenticationPreview()) return Promise.resolve(getSyncStatus());
      if (fullSyncPromise) return fullSyncPromise;
      fullSyncPromise = (async () => {
        setMetadata({ lastFullSyncAttemptAt: nowIso() });
        setMetadata({ lastError: '', lastErrorCategory: '', lastErrorCode: '', lastErrorMessage: '', lastErrorDetails: '', lastErrorHint: '' });
        cleanupIdenticalConflicts();
        emit();
        try {
          await reconcile(options);
          await reconcileSharedSettings();
          await reconcileSettingsAudit().catch(() => {});
          await reconcileFoodLibrary();
          cleanupIdenticalConflicts();
          const status = getSyncStatus();
          if (status.signedIn && navigator.onLine && !status.pendingCount && !status.conflictCount && !status.lastError) {
            const completedAt = nowIso();
            setMetadata({ lastSuccessfulSyncAt: completedAt, lastFullSyncSucceededAt: completedAt });
          }
        } finally {
          fullSyncPromise = null;
          emit();
        }
        return getSyncStatus();
      })();
      return fullSyncPromise;
    }

    function inspectLegacyMigration(keys = legacyRecordKeys) {
      const sourceRecords = [];
      const invalidRecords = [];
      keys.forEach((key) => {
        const payload = readJson(key, null);
        if (Array.isArray(payload)) {
          payload.forEach((record, index) => {
            const normalized = normalizeRecord(record);
            if (normalized) {
              sourceRecords.push({ key, index, record: normalized });
            } else {
              invalidRecords.push({ key, index });
            }
          });
        }
      });
      const timestamps = sourceRecords
        .map(({ record }) => Date.parse(record.recordTimestamp))
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      return {
        complete: readJson(LEGACY_MIGRATION_KEY, {}).complete === true,
        totalRecords: sourceRecords.length + invalidRecords.length,
        validRecords: sourceRecords.length,
        invalidRecords: invalidRecords.length,
        earliestRecordAt: timestamps.length ? new Date(timestamps[0]).toISOString() : null,
        latestRecordAt: timestamps.length ? new Date(timestamps[timestamps.length - 1]).toISOString() : null,
      };
    }

    function createLegacySafetySnapshot(keys = legacyRecordKeys) {
      const snapshot = {
        backupFormat: 'lee-lee-tracker-legacy-snapshot',
        version: 1,
        createdAt: nowIso(),
        sources: Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
      };
      writeJson(`${LEGACY_SNAPSHOT_PREFIX}${Date.now()}`, snapshot);
      return snapshot;
    }

    function previewJsonImport(payload, currentRecords) {
      if (!payload || typeof payload !== 'object') return { error: 'Choose a valid Lee-Lee’s Tracker backup file.' };
      if (!['lando-world:lee-lees-tracker', 'lee-lee-tracker-full-backup'].includes(payload.appIdentifier || payload.backupFormat)) {
        return { error: 'Choose a valid Lee-Lee’s Tracker backup file.' };
      }
      const importedRecords = Array.isArray(payload.records) ? payload.records.map(normalizeRecord).filter(Boolean) : [];
      const currentById = new Map(currentRecords.map((record) => [record.id, record]));
      const summary = {
        backupCreatedAt: payload.exportedAt || payload.createdAt || '',
        totalRecords: importedRecords.length,
        newRecords: [],
        identicalRecords: [],
        conflictingRecords: [],
        invalidRecords: Array.isArray(payload.records) ? payload.records.length - importedRecords.length : 0,
        softDeletedRecords: importedRecords.filter((record) => record.deletedAt).length,
      };
      importedRecords.forEach((record) => {
        const existing = currentById.get(record.id);
        if (!existing) {
          summary.newRecords.push(record);
        } else if (fingerprintRecord(existing) === fingerprintRecord(record)) {
          summary.identicalRecords.push(record);
        } else {
          summary.conflictingRecords.push({ current: existing, imported: record });
        }
      });
      return { summary };
    }

    function exportCsv(sourceRecords) {
      const headers = [
        'Date',
        'Time',
        'Event Type',
        'Record Type',
        'Glucose',
        'Insulin Units',
        'Carbs',
        'Meal Description',
        'Activity Description',
        'Activity Duration Minutes',
        'Activity Intensity',
        'Notes',
        'Entered By',
        'Last Edited By',
        'Created At',
        'Updated At',
      ];
      const rows = sourceRecords
        .filter((record) => !record.deletedAt)
        .map((record) => {
          const timestamp = new Date(record.recordTimestamp);
          return [
            timestamp.toLocaleDateString(),
            timestamp.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
            record.eventType || '',
            record.type,
            record.bloodSugar ?? '',
            record.insulinUnits ?? '',
            record.mealCarbs ?? '',
            record.mealDescription || '',
            record.activityDescription || '',
            record.activityDurationMinutes ?? '',
            record.activityIntensity || '',
            record.notes || '',
            record.enteredBy || '',
            record.lastEditedBy || '',
            record.createdAt || '',
            record.updatedAt || '',
          ];
        });
      return [headers, ...rows]
        .map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))
        .join('\n');
    }

    if (!isAuthenticationPreview()) {
      globalThis.addEventListener?.('online', () => {
        refreshAuthSession().then(() => {
          processQueue().catch(() => {});
          processSharedSettingsQueue().catch(() => {});
          processFoodLibraryQueue().catch(() => {});
        }).catch(() => {});
      });
      globalThis.addEventListener?.('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          refreshAuthSession().then(() => {
            reconcile().catch(() => {});
            reconcileSharedSettings().catch(() => {});
            reconcileSettingsAudit().catch(() => {});
            reconcileFoodLibrary().catch(() => {});
          }).catch(() => {});
        }
      });
      globalThis.setInterval?.(() => {
        if (session) {
          refreshAuthSession().then(() => {
            reconcile().catch(() => {});
            reconcileSharedSettings().catch(() => {});
            reconcileSettingsAudit().catch(() => {});
            reconcileFoodLibrary().catch(() => {});
          }).catch(() => {});
        }
      }, 5 * 60 * 1000);
    }

    return {
      getSensorConnection() {
        if (isLocalDeviceDevelopment() || (isAuthenticationPreview() && !isSensorAuthenticationPreview()) || !isUsableSession(session) || !supabaseClient) return null;
        return { uid: session.user.id, client: supabaseClient };
      },
      initialize,
      refreshAuthSession,
      signIn,
      signOut,
      sendPasswordReset,
      subscribe,
      getSyncStatus,
      getRecordQueueSnapshot,
      getSyncDiagnostics,
      getPendingSharedSettingsDiagnostics,
      recoverInvalidSharedSettingsOperation,
      getDeviceIdentity,
      setDeviceIdentity,
      getDeviceInstallationId,
      getDeviceLabel,
      getDevicePlatform,
      queueUpsert,
      queueSoftDelete,
      queueRestore,
      processQueue,
      processSharedSettingsQueue,
      processFoodLibraryQueue,
      syncNow: syncAll,
      syncSharedSettings: reconcileSharedSettings,
      syncSettingsAudit: reconcileSettingsAudit,
      getSettingsAuditHistory,
      syncFoodLibrary: reconcileFoodLibrary,
      getConflicts,
      keepSharedVersion,
      useLocalVersion,
      keepSharedVersions,
      useLocalVersions,
      cleanupIdenticalConflicts,
      getSharedSettings: getSharedSettingsCache,
      getLatestFetchedSharedSettings,
      saveSharedSettings,
      queueFoodUpsert,
      queueSavedMealUpsert,
      normalizeSharedSettings,
      getSharedSettingsStatus,
      getSharedSettingsMigration,
      setSharedSettingsMigration,
      sharedSettingsHaveValues,
      inspectLegacyMigration,
      createLegacySafetySnapshot,
      previewJsonImport,
      exportCsv,
      keys: {
        deviceIdentity: DEVICE_IDENTITY_KEY,
        queue: SYNC_QUEUE_KEY,
        conflicts: SYNC_CONFLICTS_KEY,
        sharedSettingsCache: SHARED_SETTINGS_CACHE_KEY,
        sharedSettingsQueue: SHARED_SETTINGS_QUEUE_KEY,
        foodLibraryQueue: FOOD_LIBRARY_QUEUE_KEY,
        sharedSettingsMigration: SHARED_SETTINGS_MIGRATION_KEY,
        migration: LEGACY_MIGRATION_KEY,
      },
    };
  }

  globalThis.LeeLeeTrackerSync = {
    createAuthenticationPreviewTransport,
    restrictAuthenticationPreviewClient,
    isUsableSession,
    hasStoredSession,
    resolveAccessState,
    describeSignInError,
    createRepository,
    getConfig,
    getDeviceIdentity,
    setDeviceIdentity,
    getDeviceInstallationId,
    getDeviceLabel,
    getDevicePlatform,
    DEVICE_USERS,
    REMOTE_RECORDS_TABLE,
    REMOTE_SHARED_SETTINGS_TABLE,
    REMOTE_SETTINGS_AUDIT_TABLE,
    REMOTE_FOODS_TABLE,
    REMOTE_SAVED_MEALS_TABLE,
    sanitizeRecordForRemote,
    recordFromRemote,
    sanitizeLibraryItemForRemote,
    libraryItemFromRemote,
    normalizeSharedSettings,
    normalizeSharedInsulinPlan,
    sharedSettingsToRemote,
    sharedSettingsFromRemote,
    sharedSettingsAreSame,
    sharedSettingsChanges,
    recordMeaningFingerprint,
  };
})();
