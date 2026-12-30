import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

const supabaseClientSource = readFileSync(new URL('../js/landos-world-supabase-client.js', import.meta.url), 'utf8');
const syncSource = readFileSync(new URL('../js/lee-lees-tracker-sync.js', import.meta.url), 'utf8');
const migrationSource = readFileSync(
  new URL('../supabase/migrations/202608030001_create_lee_lee_tracker_records.sql', import.meta.url),
  'utf8',
);
const sharedSettingsMigrationSource = readFileSync(
  new URL('../supabase/migrations/202608040001_create_lee_lee_shared_settings.sql', import.meta.url),
  'utf8',
);
const sharedSettingsEditorMigrationSource = readFileSync(
  new URL('../supabase/migrations/202608140001_allow_family_shared_settings_editors.sql', import.meta.url),
  'utf8',
);
const recordEditorMigrationSource = readFileSync(
  new URL('../supabase/migrations/202608150001_allow_family_record_editors.sql', import.meta.url),
  'utf8',
);
const rpcCoalesceRepairMigrationSource = readFileSync(
  new URL('../supabase/migrations/202608150002_fix_versioned_rpc_coalesce.sql', import.meta.url),
  'utf8',
);
const foodLibraryMigrationSource = readFileSync(
  new URL('../supabase/migrations/202608310001_create_lee_lee_food_library.sql', import.meta.url),
  'utf8',
);
const settingsAuditMigrationSource = readFileSync(
  new URL('../supabase/migrations/202609170001_create_lee_lee_settings_audit.sql', import.meta.url),
  'utf8',
);
const finalSettingsAuditMigrationSource = readFileSync(
  new URL('../supabase/migrations/202609170002_llt_settings_audit_final.sql', import.meta.url),
  'utf8',
);

function createLocalStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    dump: () => Object.fromEntries(store),
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

function createSyncContext({
  localStorage = createLocalStorage(),
  supabase = null,
  config = null,
  location = { hostname: 'localhost', protocol: 'http:' },
  buildMetadata = { environment: 'unknown' },
  capacitor = null,
  isSecureContext = true,
  fetchImplementation = async () => ({ ok: true }),
} = {}) {
  const context = {
    Date,
    JSON,
    Math,
    Number,
    Object,
    Promise,
    String,
    URL,
    console,
    crypto: {
      randomUUID,
    },
    document: {
      visibilityState: 'visible',
    },
    localStorage,
    navigator: {
      onLine: true,
    },
    location,
    window: null,
    globalThis: null,
    isSecureContext,
    fetch: fetchImplementation,
  };
  context.window = context;
  context.globalThis = context;
  context.LandoWorldBuildMetadata = buildMetadata;
  if (capacitor) context.Capacitor = capacitor;
  if (config) context.LEE_LEE_TRACKER_SUPABASE_CONFIG = config;
  if (supabase) context.supabase = supabase;
  vm.runInNewContext(supabaseClientSource, context);
  vm.runInNewContext(syncSource, context);
  return context;
}

test('auth preview transport allows only Auth and refuses REST, RPC, Storage, realtime, redirects and other origins', async () => {
  const calls = [];
  const context = createSyncContext();
  const transport = context.LeeLeeTrackerSync.createAuthenticationPreviewTransport('https://example.supabase.co', async (...args) => { calls.push(args); return { ok: true }; });
  for (const path of ['token?grant_type=password', 'token?grant_type=refresh_token', 'user', 'logout?scope=local']) {
    await transport(`https://example.supabase.co/auth/v1/${path}`, { method: 'POST' });
  }
  assert.equal(calls.length, 4);
  assert.ok(calls.every(([, options]) => options.redirect === 'error'));
  for (const path of ['/rest/v1/records', '/rest/v1/rpc/test', '/storage/v1/object/test', '/realtime/v1/websocket', '/functions/v1/test', '/auth/v1/admin/users']) {
    await assert.rejects(transport(`https://example.supabase.co${path}`), /Production data access disabled/);
  }
  await assert.rejects(transport('https://other.supabase.co/auth/v1/token'), /Production data access disabled/);
  assert.equal(calls.length, 4);
  assert.throws(() => context.LeeLeeTrackerSync.createAuthenticationPreviewTransport('https://example.supabase.co', null), /unavailable/);
  const raw = { auth: {}, from() { throw new Error('CANARY REACHED'); }, rpc() { throw new Error('CANARY REACHED'); }, channel() { throw new Error('CANARY REACHED'); } };
  const client = context.LeeLeeTrackerSync.restrictAuthenticationPreviewClient(raw);
  assert.equal(client.auth, raw.auth);
  for (const method of ['from', 'rpc', 'channel']) assert.throws(() => client[method]('canary'), /Production data access disabled/);
  for (const property of ['storage', 'realtime', 'functions']) assert.throws(() => client[property], /Production data access disabled/);
});

test('auth preview real auth lifecycle stays gated and leaves pending queues and documents untouched', async () => {
  const supabase = createMockSupabase();
  let listener;
  let sdkOptions;
  let signOutOptions;
  supabase.client.auth.onAuthStateChange = (callback) => { listener = callback; return {}; };
  supabase.client.auth.signOut = async (options) => { signOutOptions = options; return {}; };
  supabase.createClient = (_url, _key, options) => { sdkOptions = options; return supabase.client; };
  supabase.client.from = () => { throw new Error('PRODUCTION DATA CANARY'); };
  supabase.client.rpc = () => { throw new Error('PRODUCTION RPC CANARY'); };
  supabase.client.channel = () => { throw new Error('PRODUCTION REALTIME CANARY'); };
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' }, buildMetadata: { environment: 'local-auth-preview' } });
  const store = createDocumentStore({ records: [record()] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);
  for (const key of [repository.keys.queue, repository.keys.sharedSettingsQueue, repository.keys.foodLibraryQueue]) context.localStorage.setItem(key, JSON.stringify([{ id: 'pending-canary', state: 'pending', type: 'upsert', recordId: 'seed-canary', attempts: 3 }]));
  const before = context.localStorage.dump();
  const documentBefore = JSON.stringify(store.getDocument());
  const resolve = () => context.LeeLeeTrackerSync.resolveAccessState({ environment: 'local-auth-preview', ...repository.getSyncStatus() });
  assert.equal(resolve(), 'resolving');
  await repository.initialize();
  assert.equal(resolve(), 'production-authorized');
  assert.equal(repository.getSyncStatus().lastError, '');
  assert.equal(sdkOptions.auth.persistSession, true);
  assert.equal(sdkOptions.auth.autoRefreshToken, true);
  assert.equal(typeof sdkOptions.global.fetch, 'function');
  assert.equal(repository.getSyncStatus().productionDataDisabled, true);
  assert.equal(repository.getSharedSettingsStatus().hasRemote, false);
  for (const method of ['syncNow', 'syncSharedSettings', 'syncSettingsAudit', 'syncFoodLibrary', 'processQueue', 'processSharedSettingsQueue', 'processFoodLibraryQueue']) await repository[method]();
  assert.equal(repository.queueUpsert(record()), null);
  assert.equal(repository.queueFoodUpsert({ id: 'local-only' }), null);
  assert.equal(repository.queueSavedMealUpsert({ id: 'local-only' }), null);
  assert.equal(repository.saveSharedSettings({}), null);
  await repository.keepSharedVersion('pending-canary');
  await repository.useLocalVersion('pending-canary');
  assert.equal(repository.cleanupIdenticalConflicts(), 0);
  listener('SIGNED_OUT', null);
  assert.equal(resolve(), 'denied');
  assert.equal((await repository.signIn('synthetic@example.test', 'synthetic')).ok, true);
  assert.equal(resolve(), 'production-authorized');
  listener('TOKEN_REFRESHED', { user: { id: 'synthetic' }, expires_at: 1 });
  assert.equal(resolve(), 'denied');
  await repository.signOut();
  assert.equal(signOutOptions.scope, 'local');
  for (const [key, value] of Object.entries(before)) assert.equal(context.localStorage.getItem(key), value);
  assert.equal(JSON.stringify(store.getDocument()), documentBefore);
});

test('auth preview missing config, insecure context and unavailable transport fail closed without SDK or data calls', async () => {
  for (const scenario of [{ config: null }, { isSecureContext: false }, { fetchImplementation: null }]) {
    let calls = 0;
    const context = createSyncContext({ config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' }, ...scenario, supabase: { createClient() { calls += 1; throw new Error('must not create client'); } }, buildMetadata: { environment: 'local-auth-preview' } });
    const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
    await repository.initialize();
    assert.equal(repository.getSyncStatus().signedIn, false);
    assert.ok((await repository.signIn('synthetic@example.test', 'synthetic')).error);
    assert.equal(calls, 0);
  }
});

function record(overrides = {}) {
  return {
    id: 'record-1',
    type: 'Breakfast',
    bloodSugar: 198,
    insulinUnits: 5,
    administeredInsulinUnits: 5,
    notes: 'Eggs, "toast", and juice',
    recordTimestamp: '2026-08-01T12:42:00.000Z',
    createdAt: '2026-08-01T12:45:00.000Z',
    updatedAt: '2026-08-01T12:45:00.000Z',
    version: 1,
    enteredBy: 'Rolando',
    ...overrides,
  };
}

function createDocumentStore(initial = { records: [] }) {
  let document = {
    schemaVersion: 1,
    records: initial.records || [],
    settings: {},
    insulinPlans: [],
    metadata: {},
  };
  return {
    getDocument: () => document,
    saveDocument: (nextDocument) => {
      document = nextDocument;
      return { ok: true, data: document };
    },
    mergeDocuments: (base, incoming) => ({
      ...base,
      records: [...new Map([...base.records, ...incoming.records].map((item) => [item.id, item])).values()],
    }),
    normalizeRecord: (item) => ({ ...item }),
  };
}

function createMockSupabase(remoteRows = [], options = {}) {
  const rows = [...remoteRows];
  const sharedSettingsRows = [...(options.sharedSettingsRows || [])];
  const foodRows = [...(options.foodRows || [])];
  const savedMealRows = [...(options.savedMealRows || [])];
  const auditRows = [...(options.auditRows || [])];
  const rpcCalls = [];
  const orderCalls = [];
  const userId = options.userId || 'user-1';
  const client = {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id: userId }, expires_at: Math.floor(Date.now() / 1000) + 3600 } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signInWithPassword: () => Promise.resolve({ data: { session: { user: { id: userId }, expires_at: Math.floor(Date.now() / 1000) + 3600 } } }),
      signOut: () => Promise.resolve({}),
      resetPasswordForEmail: () => Promise.resolve({}),
    },
    from(tableName) {
      const tableRows = tableName === 'lee_lee_shared_settings'
        ? sharedSettingsRows
        : (tableName === 'lee_lee_foods' ? foodRows : (tableName === 'lee_lee_saved_meals' ? savedMealRows : (tableName === 'lee_lee_settings_audit' ? auditRows : rows)));
      const builder = {
        insert(payload) {
          if (tableName === 'lee_lee_records' && options.recordInsertError) {
            builder.error = options.recordInsertError;
            builder.current = null;
            return builder;
          }
          const index = tableName === 'lee_lee_shared_settings'
            ? tableRows.findIndex((row) => row.user_id === payload.user_id)
            : tableRows.findIndex((row) => row.id === payload.id);
          if (index >= 0) {
            builder.error = { code: '23505', message: 'duplicate key value violates unique constraint' };
            builder.current = null;
            return builder;
          }
          tableRows.push({
            ...payload,
            version: payload.version || 1,
            created_at: payload.client_created_at || '2026-08-01T12:45:00.000Z',
            updated_at: payload.client_created_at || '2026-08-01T12:45:00.000Z',
          });
          builder.current = tableName === 'lee_lee_shared_settings'
            ? tableRows.find((row) => row.user_id === payload.user_id)
            : tableRows.find((row) => row.id === payload.id);
          return builder;
        },
        upsert(payload) {
          if ((tableName === 'lee_lee_foods' && 'total_carbs' in payload)
            || (tableName === 'lee_lee_saved_meals' && 'carb_grams' in payload)) {
            builder.error = { code: 'PGRST204', message: 'Column does not exist in schema cache' };
            return builder;
          }
          if ((tableName === 'lee_lee_foods' || tableName === 'lee_lee_saved_meals') && options.foodLibraryUpsertError) {
            builder.error = options.foodLibraryUpsertError;
            builder.current = null;
            return builder;
          }
          const index = tableRows.findIndex((row) => row.id === payload.id && row.user_id === payload.user_id);
          if (index >= 0) {
            tableRows[index] = {
              ...tableRows[index],
              ...payload,
              version: Number(tableRows[index].version || 1) + 1,
              updated_at: '2026-08-01T13:15:00.000Z',
            };
            builder.current = tableRows[index];
            return builder;
          }
          tableRows.push({
            ...payload,
            version: payload.version || 1,
            created_at: payload.payload?.createdAt || '2026-08-01T12:45:00.000Z',
            updated_at: payload.payload?.updatedAt || '2026-08-01T12:45:00.000Z',
          });
          builder.current = tableRows.at(-1);
          return builder;
        },
        select() {
          return builder;
        },
        single() {
          if (builder.error) return Promise.resolve({ data: null, error: builder.error });
          return Promise.resolve({ data: builder.current, error: null });
        },
        maybeSingle() {
          if (tableName === 'lee_lee_shared_settings' && options.sharedSettingsSelectError) {
            return Promise.resolve({ data: null, error: options.sharedSettingsSelectError });
          }
          const row = tableName === 'lee_lee_shared_settings'
            ? tableRows.find((item) => item.user_id === builder.filters?.user_id)
            : tableName === 'lee_lee_settings_audit'
              ? tableRows.find((item) => item.authorized_user_id === builder.filters?.authorized_user_id && item.event_id === builder.filters?.event_id)
              : tableRows.find((item) => item.id === builder.filters?.id);
          if (!row) {
            return Promise.resolve({ data: null, error: null });
          }
          return Promise.resolve({ data: row, error: null });
        },
        eq(column, value) {
          builder.filters = { ...(builder.filters || {}), [column]: value };
          return builder;
        },
        order() {
          orderCalls.push({ tableName });
          if (tableName === 'lee_lee_records' && options.recordSelectError) {
            return Promise.resolve({ data: null, error: options.recordSelectError });
          }
          if ((tableName === 'lee_lee_foods' || tableName === 'lee_lee_saved_meals') && options.foodLibrarySelectError) {
            return Promise.resolve({ data: null, error: options.foodLibrarySelectError });
          }
          if (options.orderWait) {
            return options.orderWait.then(() => ({ data: tableRows, error: null }));
          }
          return Promise.resolve({ data: tableRows, error: null });
        },
      };
      return builder;
    },
    rpc(name, args) {
      rpcCalls.push({ name, args });
      if (['insert_lee_lee_shared_settings_with_audit', 'update_lee_lee_shared_settings_with_audit'].includes(name)) {
        if (!args.p_audit_event?.event_id) return Promise.resolve({ data: null, error: { code: '23502', message: 'null value in column "event_id" of relation "lee_lee_settings_audit" violates not-null constraint' } });
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args.p_audit_event.event_id)) return Promise.resolve({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });
      }
      if (name === 'insert_lee_lee_shared_settings_with_audit') {
        const payload = args.p_settings;
        const existing = sharedSettingsRows.find((item) => item.user_id === userId);
        if (existing) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } });
        const row = { ...payload, user_id: userId, version: 1, created_at: '2026-08-01T12:45:00.000Z', updated_at: '2026-08-01T12:45:00.000Z' };
        sharedSettingsRows.push(row);
        return Promise.resolve({ data: { status: 'accepted', settings: row, versionBefore: null, versionAfter: 1, eventId: args.p_audit_event?.event_id, changedFields: args.p_audit_event?.changed_fields || [], acceptedAt: '2026-08-01T12:45:00.000Z' }, error: null });
      }
      if (name === 'update_lee_lee_shared_settings_with_version' || name === 'update_lee_lee_shared_settings_with_audit') {
        if (options.updateSharedSettingsRpcError) return Promise.resolve({ data: null, error: options.updateSharedSettingsRpcError });
        const row = sharedSettingsRows.find((item) => item.user_id === userId);
        if (!row || Number(row.version) !== Number(args.p_expected_version)) {
          return Promise.resolve({ data: { status: 'conflict', versionBefore: Number(args.p_expected_version), versionAfter: Number(row?.version || 0), settings: row || null, eventId: args.p_audit_event?.event_id }, error: null });
        }
        Object.assign(row, {
          patient_name: args.p_patient_name,
          patient_date_of_birth: args.p_patient_date_of_birth,
          clinic_name: args.p_clinic_name,
          clinic_phone: args.p_clinic_phone,
          last_edited_by: args.p_last_edited_by,
          payload: args.p_payload,
          app_schema_version: args.p_app_schema_version,
          version: Number(row.version) + 1,
          updated_at: '2026-08-01T13:15:00.000Z',
        });
        if (args.p_audit_event?.event_id) {
          auditRows.push({
            ...args.p_audit_event,
            status: 'Accepted',
            version_before: Number(args.p_expected_version),
            version_after: Number(row.version),
          });
        }
        return Promise.resolve({ data: { status: 'accepted', settings: row, versionBefore: Number(args.p_expected_version), versionAfter: Number(row.version), eventId: args.p_audit_event?.event_id, changedFields: args.p_audit_event?.changed_fields || [], acceptedAt: '2026-08-01T13:15:00.000Z' }, error: null });
      }
      if (name !== 'update_lee_lee_record_with_version') {
        return Promise.resolve({ data: null, error: { message: 'unknown rpc' } });
      }
      if (options.updateRecordRpcError) {
        return Promise.resolve({ data: null, error: options.updateRecordRpcError });
      }
      const row = rows.find((item) => item.id === args.p_id && item.user_id === userId);
      if (!row || Number(row.version) !== Number(args.p_expected_version)) {
        return Promise.resolve({ data: null, error: null });
      }
      Object.assign(row, {
        record_type: args.p_record_type,
        blood_sugar: args.p_blood_sugar,
        insulin_units: args.p_insulin_units,
        administered_insulin_units: args.p_administered_insulin_units,
        suggested_base_units: args.p_suggested_base_units,
        suggested_correction_units: args.p_suggested_correction_units,
        suggested_total_units: args.p_suggested_total_units,
        insulin_plan_id: args.p_insulin_plan_id,
        insulin_plan_snapshot: args.p_insulin_plan_snapshot,
        dose_calculation_status: args.p_dose_calculation_status,
        notes: args.p_notes,
        recorded_at: args.p_recorded_at,
        entered_by: args.p_entered_by,
        last_edited_by: args.p_last_edited_by,
        deleted_at: args.p_deleted_at,
        deleted_by: args.p_deleted_by,
        source: args.p_source,
        client_created_at: args.p_client_created_at,
        migration_fingerprint: args.p_migration_fingerprint,
        import_fingerprint: args.p_import_fingerprint,
        app_schema_version: args.p_app_schema_version,
        payload: args.p_payload,
        version: Number(row.version) + 1,
        updated_at: '2026-08-01T13:15:00.000Z',
      });
      return Promise.resolve({ data: row, error: null });
    },
    channel() {
      return {
        on() {
          return this;
        },
        subscribe(callback) {
          callback?.('SUBSCRIBED');
          return this;
        },
      };
    },
    removeChannel() {},
    rows,
    sharedSettingsRows,
    foodRows,
    savedMealRows,
    auditRows,
    rpcCalls,
    orderCalls,
  };
  return { createClient: () => client, client };
}

test('LLT access authority distinguishes resolving, usable production, denied, and explicit Local Dev', () => {
  const { resolveAccessState, isUsableSession } = createSyncContext().LeeLeeTrackerSync;
  assert.equal(resolveAccessState({ configured: true, signedIn: true }), 'resolving');
  assert.equal(resolveAccessState({ authResolved: true, configured: true, signedIn: true }), 'production-authorized');
  assert.equal(resolveAccessState({ authResolved: true, configured: true, signedIn: false }), 'denied');
  for (const environment of ['production', 'local', 'unknown']) {
    assert.equal(resolveAccessState({ environment, authResolved: true, configured: false }), 'denied');
  }
  assert.equal(resolveAccessState({ environment: 'local-device' }), 'local-development-authorized');
  const session = { user: { id: 'synthetic-user' }, expires_at: 100 };
  assert.equal(isUsableSession(session, 99999), true);
  assert.equal(isUsableSession(session, 100000), false);
  assert.equal(isUsableSession({ user: { id: 'synthetic-user' } }), false);
  assert.equal(isUsableSession(null), false);
});

test('limited mode access state requires a stored session and stays out of auth preview', () => {
  const { resolveAccessState } = createSyncContext().LeeLeeTrackerSync;
  const base = { environment: 'production', authResolved: true, configured: true, signedIn: false };
  assert.equal(resolveAccessState({ ...base, hasStoredSession: true }), 'offline-calculator');
  assert.equal(resolveAccessState({ ...base, hasStoredSession: false }), 'denied');
  assert.equal(resolveAccessState({ ...base, hasStoredSession: true, productionDataDisabled: true }), 'denied');
  assert.equal(resolveAccessState({ ...base, signedIn: true, hasStoredSession: true }), 'production-authorized');
  assert.equal(resolveAccessState({ ...base, authResolved: false, hasStoredSession: true }), 'resolving');
  assert.equal(resolveAccessState({ ...base, configured: false, hasStoredSession: true }), 'denied');
});

test('stored-session signal is shape-only and derives the Supabase storage key from the configured URL', () => {
  const config = { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) };
  const check = (seed) => createSyncContext({ config, localStorage: createLocalStorage(seed) })
    .LeeLeeTrackerSync.hasStoredSession();
  assert.equal(check({}), false);
  assert.equal(check({ 'sb-example-auth-token': JSON.stringify({ refresh_token: 'synthetic', user: { id: 'user-1' } }) }), true);
  assert.equal(check({ 'sb-example-auth-token': JSON.stringify({ user: { id: 'user-1' } }) }), false);
  assert.equal(check({ 'sb-example-auth-token': JSON.stringify({ refresh_token: '', user: { id: 'user-1' } }) }), false);
  assert.equal(check({ 'sb-example-auth-token': JSON.stringify({ refresh_token: 'synthetic', user: {} }) }), false);
  assert.equal(check({ 'sb-example-auth-token': 'not-json' }), false);
  assert.equal(check({ 'sb-other-auth-token': JSON.stringify({ refresh_token: 'synthetic', user: { id: 'user-1' } }) }), false);
});

test('expired session with a stored session resolves to limited mode and initiates no authenticated sync', async () => {
  const supabase = createMockSupabase([], { userId: 'user-1' });
  let dataCalls = 0;
  const originalFrom = supabase.client.from.bind(supabase.client);
  supabase.client.from = (...args) => { dataCalls += 1; return originalFrom(...args); };
  supabase.client.rpc = () => { dataCalls += 1; return Promise.resolve({ data: null, error: null }); };
  supabase.client.channel = () => { dataCalls += 1; throw new Error('realtime must not start'); };
  let usable = false;
  supabase.client.auth.getSession = () => Promise.resolve({
    data: { session: { user: { id: 'user-1' }, expires_at: Math.floor(Date.now() / 1000) + (usable ? 3600 : -60) } },
    error: null,
  });
  const localStorage = createLocalStorage({
    'sb-example-auth-token': JSON.stringify({ refresh_token: 'synthetic', user: { id: 'user-1' } }),
  });
  const context = createSyncContext({
    supabase,
    localStorage,
    config: { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) },
    buildMetadata: { environment: 'production' },
  });
  const store = createDocumentStore({ records: [] });
  store.getDocument = () => ({ schemaVersion: 1, records: [], foodLibrary: [], savedMeals: [], settings: {}, insulinPlans: [], metadata: {} });
  const repo = context.LeeLeeTrackerSync.createRepository({
    ...store,
    normalizeFood: (item) => (item?.name ? { ...item } : null),
    normalizeSavedMeal: (item) => (item?.name ? { ...item } : null),
  });
  await repo.initialize();
  const status = repo.getSyncStatus();
  assert.equal(status.authResolved, true);
  assert.equal(status.signedIn, false);
  assert.equal(status.hasStoredSession, true);
  assert.equal(context.LeeLeeTrackerSync.resolveAccessState({ environment: 'production', ...status }), 'offline-calculator');

  // Queueing locally is allowed in limited mode; processing is not.
  repo.queueFoodUpsert({ id: 'food-1', name: 'Synthetic Snack', carbs: 12, createdAt: '2026-12-14T12:00:00.000Z', updatedAt: '2026-12-14T12:00:00.000Z', version: 1 });
  repo.queueUpsert(record());
  await new Promise((resolve) => setTimeout(resolve, 10));
  await repo.syncNow();
  await repo.processQueue();
  await repo.processFoodLibraryQueue();
  await repo.processSharedSettingsQueue();
  assert.equal(dataCalls, 0, 'expired session must not initiate authenticated requests');
  assert.equal(repo.getSyncStatus().foodLibraryPendingCount, 1);
  assert.equal(repo.getSyncStatus().recordPendingCount, 1);

  // Once usable authentication is restored, pending work processes.
  usable = true;
  await repo.refreshAuthSession();
  assert.equal(repo.getSyncStatus().signedIn, true);
  await repo.processFoodLibraryQueue();
  assert.equal(repo.getSyncStatus().foodLibraryPendingCount, 0);
  assert.equal(supabase.client.foodRows.length, 1);
});

test('LLT sign-in failures use safe credential, network, rate-limit, and generic messages', () => {
  const { describeSignInError } = createSyncContext().LeeLeeTrackerSync;
  assert.match(describeSignInError({ code: 'invalid_credentials', status: 400 }), /wasn't accepted/);
  assert.match(describeSignInError({ name: 'AuthRetryableFetchError' }), /Unable to connect/);
  assert.match(describeSignInError({ status: 503 }), /Unable to connect/);
  assert.match(describeSignInError({ status: 429 }), /Please wait/);
  assert.equal(describeSignInError({ message: 'PRIVATE BACKEND DETAIL' }), 'Unable to sign in right now. Please try again.');
});

test('LLT session listener revokes access while retaining local data and rejects expired sessions', async () => {
  const supabase = createMockSupabase();
  let authListener;
  supabase.client.auth.onAuthStateChange = (listener) => { authListener = listener; return {}; };
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  assert.equal(repository.getSyncStatus().authResolved, false);
  await repository.initialize();
  assert.equal(repository.getSyncStatus().signedIn, true);
  const retained = { 'synthetic-tracker-data': 'records/foods/meals', 'synthetic-timer': 'absolute timestamps', 'synthetic-queue': 'pending operations' };
  for (const [key, value] of Object.entries(retained)) context.localStorage.setItem(key, value);
  authListener('SIGNED_OUT', null);
  assert.equal(repository.getSyncStatus().signedIn, false);
  for (const [key, value] of Object.entries(retained)) assert.equal(context.localStorage.getItem(key), value);
  authListener('TOKEN_REFRESHED', { user: { id: 'user-1' }, expires_at: 1 });
  assert.equal(repository.getSyncStatus().signedIn, false);
});

test('LLT auth loss wins over a delayed initialization session response', async () => {
  const supabase = createMockSupabase();
  const deferred = createDeferred();
  let authListener;
  supabase.client.auth.getSession = () => deferred.promise;
  supabase.client.auth.onAuthStateChange = (listener) => { authListener = listener; return {}; };
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const initializing = repository.initialize();
  for (let index = 0; index < 10 && !authListener; index += 1) await Promise.resolve();
  assert.equal(typeof authListener, 'function');
  authListener('SIGNED_OUT', null);
  deferred.resolve({ data: { session: { user: { id: 'user-1' }, expires_at: Math.floor(Date.now() / 1000) + 3600 } } });
  await initializing;
  assert.equal(repository.getSyncStatus().signedIn, false);
});

function sharedInsulinPlan(overrides = {}) {
  return {
    id: 'plan-shared',
    name: 'Shared School Plan',
    effectiveFrom: '2026-08-14',
    effectiveTo: null,
    mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6 },
    mealBaseUnits: 5,
    bedtimeBaseUnits: 15,
    insulinCarbRatioGrams: 20,
    doseRoundingMode: 'nearest',
    doseIncrementUnits: 0.5,
    minimumAllowableDoseUnits: 0,
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    correctionRanges: [
      { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
      { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
      { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
      { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
      { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
      { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
      { minGlucose: 550, maxGlucose: null, correctionUnits: 6 },
    ],
    notes: 'Shared plan note',
    createdAt: '2026-08-14T12:00:00.000Z',
    updatedAt: '2026-08-14T12:30:00.000Z',
    ...overrides,
  };
}

function sharedSettings(overrides = {}) {
  return {
    patientName: 'Lee Bernal',
    patientBirthDate: '2014-06-13',
    clinicName: 'Vanderbilt Children',
    clinicPhone: '615-555-0100',
    insulinPlan: sharedInsulinPlan(),
    ...overrides,
  };
}

function remoteSharedSettingsRow(overrides = {}) {
  const settings = sharedSettings(overrides.settings || {});
  return {
    user_id: 'user-1',
    patient_name: settings.patientName,
    patient_date_of_birth: settings.patientBirthDate,
    clinic_name: settings.clinicName,
    clinic_phone: settings.clinicPhone,
    version: overrides.version || 3,
    last_edited_by: overrides.last_edited_by || 'Rolando',
    updated_at: overrides.updated_at || '2026-08-14T13:00:00.000Z',
    payload: overrides.payload || {
      schemaVersion: 2,
      patientClinic: {
        patientName: settings.patientName,
        patientBirthDate: settings.patientBirthDate,
        clinicName: settings.clinicName,
        clinicPhone: settings.clinicPhone,
      },
      insulinConfiguration: {
        activeInsulinPlan: settings.insulinPlan,
      },
    },
    app_schema_version: overrides.app_schema_version || 2,
  };
}


test('reports missing Supabase config without throwing', () => {
  const context = createSyncContext();
  assert.equal(context.LeeLeeTrackerSync.getConfig().configured, false);
});

test('family device identities are valid and persisted locally', () => {
  const context = createSyncContext();
  assert.deepEqual(Array.from(context.LeeLeeTrackerSync.DEVICE_USERS), ['Rolando', 'Emily', 'Levi', 'Violet', 'Unknown']);

  for (const name of ['Rolando', 'Emily', 'Levi', 'Violet', 'Unknown']) {
    context.LeeLeeTrackerSync.setDeviceIdentity(name);
    assert.equal(context.LeeLeeTrackerSync.getDeviceIdentity(), name);
  }
});

test('invalid device identity falls back to Unknown', () => {
  const context = createSyncContext();
  assert.equal(context.LeeLeeTrackerSync.setDeviceIdentity('Other'), 'Unknown');
  assert.equal(context.LeeLeeTrackerSync.getDeviceIdentity(), 'Unknown');
});

test('new records queued by Levi and Violet carry selected identity metadata', async () => {
  for (const name of ['Levi', 'Violet']) {
    const supabase = createMockSupabase();
    const context = createSyncContext({
      supabase,
      config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
    });
    context.navigator.onLine = false;
    const store = createDocumentStore();
    const repository = context.LeeLeeTrackerSync.createRepository(store);

    await repository.initialize();
    repository.setDeviceIdentity(name);
    const operation = repository.queueUpsert(record({ id: `local-${name}`, enteredBy: '' }), null);
    assert.equal(operation.payload.enteredBy, name);

    context.navigator.onLine = true;
    await repository.processQueue();
    assert.equal(supabase.client.rows[0].entered_by, name);
    assert.equal(supabase.client.rows[0].payload.enteredBy, name);
  }
});

test('editing existing records does not rewrite original enteredBy identity', async () => {
  const supabase = createMockSupabase();
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ id: 'existing-record', enteredBy: 'Rolando' })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.setDeviceIdentity('Levi');
  const operation = repository.queueUpsert(
    record({ id: 'existing-record', bloodSugar: 210, enteredBy: 'Rolando' }),
    record({ id: 'existing-record', bloodSugar: 198, enteredBy: 'Rolando' }),
  );

  assert.equal(operation.payload.enteredBy, 'Rolando');
  assert.equal(operation.payload.lastEditedBy, 'Levi');
});

test('sync serialization accepts Levi, Violet, and Unknown identities', () => {
  const context = createSyncContext();
  for (const name of ['Levi', 'Violet', 'Unknown']) {
    const remote = context.LeeLeeTrackerSync.sanitizeRecordForRemote(record({
      id: `record-${name}`,
      enteredBy: name,
      lastEditedBy: name === 'Unknown' ? null : name,
    }), 'user-1');

    assert.equal(remote.entered_by, name);
    assert.equal(remote.payload.enteredBy, name);
    assert.equal(remote.last_edited_by, name === 'Unknown' ? null : name);
  }
});

test('recalculation audit survives record remote serialization unchanged', () => {
  const context = createSyncContext();
  const audit = {
    kind: 'recalculated',
    recalculatedAt: '2026-09-24T12:00:00.000Z',
    source: 'current-authoritative-plan',
    authoritativeRevision: 27,
    before: { doseCalculationStatus: 'manual', administeredInsulinUnits: 3, mealCarbs: 30, insulinPlanSnapshot: { id: 'plan-a' } },
    after: { doseCalculationStatus: 'calculated', administeredInsulinUnits: 3, mealCarbs: 50, suggestedTotalUnits: 4, insulinPlanSnapshot: { id: 'plan-b' } },
  };
  const original = record({
    id: 'audit-round-trip',
    insulinPlanId: 'plan-a',
    insulinPlanSnapshot: { id: 'plan-a', temporaryEatingAdjustment: { enabled: false, units: 0, startsAt: null, endsAt: null, contexts: [] } },
    calculationAudit: audit,
  });
  const remote = context.LeeLeeTrackerSync.sanitizeRecordForRemote(original, 'user-1');
  const restored = { ...remote.payload, id: remote.id, calculationAudit: remote.payload.calculationAudit };

  assert.deepEqual(restored.calculationAudit, audit);
  assert.equal(restored.insulinPlanSnapshot.id, 'plan-a');
  assert.equal(restored.calculationAudit.before.doseCalculationStatus, 'manual');
  assert.equal(restored.calculationAudit.after.insulinPlanSnapshot.id, 'plan-b');
});

test('new record queues locally and uploads through Supabase once initialized', async () => {
  const supabase = createMockSupabase();
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record()] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  assert.equal(repository.getSyncStatus().signedIn, true);
  repository.setDeviceIdentity('Rolando');
  repository.queueUpsert(record({ id: 'local-first' }), null);
  context.navigator.onLine = true;
  await repository.processQueue();

  assert.equal(supabase.client.rows.some((row) => row.id === 'local-first'), true);
  assert.equal(repository.getSyncStatus().pendingCount, 0);
});

test('manual full sync is serialized while a sync is already in progress', async () => {
  const gate = createDeferred();
  const mockOptions = {};
  const supabase = createMockSupabase([], mockOptions);
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const store = createDocumentStore({ records: [] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  const recordOrderCallsBefore = supabase.client.orderCalls.filter((call) => call.tableName === 'lee_lee_records').length;
  mockOptions.orderWait = gate.promise;
  const first = repository.syncNow({ includeNeedsAttention: true });
  const second = repository.syncNow({ includeNeedsAttention: true });

  assert.equal(first, second);
  assert.equal(repository.getSyncStatus().state, 'syncing');
  await Promise.resolve();
  assert.equal(
    supabase.client.orderCalls.filter((call) => call.tableName === 'lee_lee_records').length,
    recordOrderCallsBefore + 1,
  );

  gate.resolve();
  const status = await first;

  assert.equal(status.pendingCount, 0);
  assert.equal(repository.getSyncStatus().state, 'synced');
});

test('record insert check constraint failures keep entries preserved with safe diagnostics', async () => {
  const supabase = createMockSupabase([], {
    recordInsertError: {
      code: '23514',
      message: 'new row for relation "lee_lee_records" violates check constraint "lee_lee_records_entered_by_check"',
      details: 'Failing row contains sensitive data omitted by Supabase.',
      hint: '',
    },
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ id: 'constraint-record', enteredBy: 'Levi' })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.queueUpsert(record({ id: 'constraint-record', enteredBy: 'Levi' }), null);
  context.navigator.onLine = true;
  await repository.processQueue();

  const status = repository.getSyncStatus();
  const diagnostics = repository.getSyncDiagnostics();
  assert.equal(status.pendingCount, 1);
  assert.equal(status.lastSyncAttempt.attempted, 1);
  assert.equal(status.lastSyncAttempt.failed, 1);
  assert.equal(status.lastSyncAttempt.failuresByReason.validation, 1);
  assert.equal(diagnostics.queue[0].state, 'needs-attention');
  assert.equal(diagnostics.queue[0].recordType, 'Breakfast');
  assert.equal(diagnostics.queue[0].lastErrorCode, '23514');
  assert.match(diagnostics.queue[0].lastErrorMessage, /entered_by_check/);
  assert.equal('bloodSugar' in diagnostics.queue[0], false);
  assert.equal('insulinUnits' in diagnostics.queue[0], false);
});

test('automatic queue processing skips deterministic needs-attention items until explicit retry', async () => {
  const supabase = createMockSupabase([], {
    recordInsertError: {
      code: '23514',
      message: 'violates check constraint "lee_lee_records_entered_by_check"',
    },
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ id: 'needs-attention', enteredBy: 'Violet' })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.queueUpsert(record({ id: 'needs-attention', enteredBy: 'Violet' }), null);
  context.navigator.onLine = true;
  await repository.processQueue();
  assert.equal(repository.getSyncDiagnostics().queue[0].retryCount, 1);

  await repository.processQueue();
  assert.equal(repository.getSyncDiagnostics().queue[0].retryCount, 1);

  await repository.processQueue({ includeNeedsAttention: true });
  assert.equal(repository.getSyncDiagnostics().queue[0].retryCount, 2);
});

test('soft-delete for a confirmed-missing remote record is idempotently satisfied', async () => {
  const supabase = createMockSupabase([], {
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const local = record({ id: 'missing-delete', deletedAt: '2026-08-18T00:30:32.726Z' });
  const store = createDocumentStore({ records: [local] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  context.navigator.onLine = false;
  repository.queueSoftDelete(local);
  context.navigator.onLine = true;
  await repository.processQueue();

  assert.equal(repository.getSyncStatus().recordPendingCount, 0);
  assert.equal(repository.getConflicts().length, 0);
  assert.equal(store.getDocument().records[0].syncStatus, 'synced');
  assert.equal(repository.getSyncDiagnostics().lastSyncAttempt.items[0].idempotent, true);
});

test('online remote record RPC failure is not reported as a connectivity failure', async () => {
  const supabase = createMockSupabase([], {
    updateRecordRpcError: { code: 'PGRST204', message: 'Remote RPC failed' },
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const local = record({ id: 'remote-failure', version: 1 });
  const store = createDocumentStore({ records: [local] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  context.navigator.onLine = false;
  repository.queueUpsert(local, local);
  context.navigator.onLine = true;
  await repository.processQueue();

  const status = repository.getSyncStatus();
  const diagnostics = repository.getSyncDiagnostics();
  assert.equal(status.lastErrorCategory, 'remote');
  assert.match(status.lastError, /remote operation failed/i);
  assert.equal(diagnostics.queue[0].online, true);
  assert.equal(diagnostics.queue[0].transient, true);
  assert.equal(diagnostics.queue[0].remoteResultClassification, 'remote');
});

test('same-record stale update creates a conflict instead of overwriting', async () => {
  const supabase = createMockSupabase([{
    id: 'record-1',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 205,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: 'Eggs, "toast", and juice',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T13:00:00.000Z',
    version: 2,
    entered_by: 'Emily',
    payload: record({ bloodSugar: 205, version: 2, enteredBy: 'Emily' }),
  }]);
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ version: 1 })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.queueUpsert(record({ version: 1, bloodSugar: 198 }), record({ version: 1 }));
  context.navigator.onLine = true;
  await repository.processQueue();
  assert.equal(repository.getConflicts().length, 1);
  const conflictDiagnostics = repository.getSyncDiagnostics().conflicts;
  assert.equal(conflictDiagnostics.length, 1);
  assert.equal(conflictDiagnostics[0].entityType, 'record');
  assert.equal(conflictDiagnostics[0].recordId, 'record-1');
  assert.equal(conflictDiagnostics[0].recordType, 'Breakfast');
  assert.equal(conflictDiagnostics[0].recordTimestamp, '2026-08-01T12:42:00.000Z');
  assert.equal(typeof conflictDiagnostics[0].createdAt, 'string');
  assert.equal(conflictDiagnostics[0].createdAt.length > 0, true);
  assert.equal('bloodSugar' in conflictDiagnostics[0], false);
  assert.equal('notes' in conflictDiagnostics[0], false);
  assert.equal('localRecord' in conflictDiagnostics[0], false);
  assert.equal('sharedRecord' in conflictDiagnostics[0], false);
  assert.equal(supabase.client.rows[0].blood_sugar, 205);
  assert.equal(supabase.client.rpcCalls[0].name, 'update_lee_lee_record_with_version');
  assert.equal(supabase.client.rpcCalls[0].args.p_expected_version, 1);
});

test('two clients updating the same base version produce one update and one conflict', async () => {
  const supabase = createMockSupabase([{
    id: 'record-1',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 180,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: 'Eggs, "toast", and juice',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T12:45:00.000Z',
    version: 1,
    entered_by: 'Rolando',
    payload: record({ bloodSugar: 180, version: 1 }),
  }]);
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ version: 1, bloodSugar: 180 })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.queueUpsert(record({ version: 1, bloodSugar: 190 }), record({ version: 1, bloodSugar: 180 }));
  repository.queueUpsert(record({ version: 1, bloodSugar: 210 }), record({ version: 1, bloodSugar: 180 }));
  context.navigator.onLine = true;
  await repository.processQueue();

  assert.equal(supabase.client.rows[0].blood_sugar, 190);
  assert.equal(supabase.client.rows[0].version, 2);
  assert.equal(repository.getConflicts().length, 1);
  assert.equal(repository.getConflicts()[0].localRecord.bloodSugar, 210);
  assert.deepEqual(supabase.client.rpcCalls.map((call) => call.args.p_expected_version), [1, 1]);
});

test('soft delete and restore use version-matched RPC updates that increment once', async () => {
  const supabase = createMockSupabase([{
    id: 'record-1',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 180,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: 'Eggs, "toast", and juice',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T12:45:00.000Z',
    version: 1,
    entered_by: 'Rolando',
    payload: record({ bloodSugar: 180, version: 1 }),
  }]);
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ version: 1, bloodSugar: 180 })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.setDeviceIdentity('Emily');
  repository.queueSoftDelete(record({ version: 1, bloodSugar: 180 }));
  context.navigator.onLine = true;
  await repository.processQueue();

  assert.equal(Boolean(supabase.client.rows[0].deleted_at), true);
  assert.equal(supabase.client.rows[0].deleted_by, 'Emily');
  assert.equal(supabase.client.rows[0].version, 2);

  context.navigator.onLine = false;
  repository.queueRestore(record({
    version: 2,
    bloodSugar: 180,
    deletedAt: supabase.client.rows[0].deleted_at,
    deletedBy: 'Emily',
  }));
  context.navigator.onLine = true;
  await repository.processQueue();

  assert.equal(supabase.client.rows[0].deleted_at, null);
  assert.equal(supabase.client.rows[0].deleted_by, null);
  assert.equal(supabase.client.rows[0].version, 3);
  assert.deepEqual(supabase.client.rpcCalls.map((call) => call.args.p_expected_version), [1, 2]);
});

test('conflict resolution using local version applies against the latest shared version', async () => {
  const supabase = createMockSupabase([{
    id: 'record-1',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 205,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: '',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T13:00:00.000Z',
    version: 2,
    entered_by: 'Emily',
    payload: record({ bloodSugar: 205, version: 2, enteredBy: 'Emily' }),
  }]);
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [record({ version: 1 })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);

  await repository.initialize();
  repository.queueUpsert(record({ version: 1, bloodSugar: 198 }), record({ version: 1 }));
  context.navigator.onLine = true;
  await repository.processQueue();
  assert.equal(repository.getConflicts().length, 1);

  await repository.useLocalVersion('record-1');

  assert.equal(repository.getConflicts().length, 0);
  assert.equal(supabase.client.rows[0].blood_sugar, 198);
  assert.equal(supabase.client.rows[0].version, 3);
  assert.deepEqual(supabase.client.rpcCalls.map((call) => call.args.p_expected_version), [1, 2]);
});

test('shared settings insert for authenticated user and sync to a second client', async () => {
  const supabase = createMockSupabase();
  const config = { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' };
  const firstContext = createSyncContext({ supabase, config });
  const secondContext = createSyncContext({ supabase, config });
  const first = firstContext.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const second = secondContext.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await first.initialize();
  first.setDeviceIdentity('Rolando');
  first.saveSharedSettings({
    patientName: 'Lee',
    patientBirthDate: '2026-07-31',
    clinicName: 'Care Team',
    clinicPhone: '555-0100',
  });
  await first.processSharedSettingsQueue();
  await second.initialize();

  assert.equal(supabase.client.sharedSettingsRows.length, 1);
  assert.equal(second.getSharedSettings().patientName, 'Lee');
  assert.equal(second.getSharedSettingsStatus().hasRemote, true);
});

test('shared settings serialize and deserialize the complete shared care contract', () => {
  const context = createSyncContext();
  const normalized = context.LeeLeeTrackerSync.normalizeSharedSettings(sharedSettings());
  const remote = context.LeeLeeTrackerSync.sharedSettingsToRemote({
    ...normalized,
    historyInitialWindowDays: '14',
    deviceIdentity: 'Levi',
    migration: { completed: true },
  }, 'user-1');
  const restored = context.LeeLeeTrackerSync.sharedSettingsFromRemote({
    ...remote,
    version: 4,
    updated_at: '2026-08-14T13:00:00.000Z',
  });

  assert.deepEqual(restored.insulinPlan.mealBaseUnitsByType, { Breakfast: 5, Lunch: 6, Dinner: 6 });
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).minGlucose, 550);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).maxGlucose, null);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).correctionUnits, 6);
  assert.equal(restored.patientName, 'Lee Bernal');
  assert.equal(restored.clinicPhone, '615-555-0100');
  assert.deepEqual(restored.insulinPlan, normalized.insulinPlan);
  assert.equal(remote.payload.schemaVersion, 2);
  assert.equal(remote.app_schema_version, 2);
  assert.equal(Object.hasOwn(remote.payload, 'historyInitialWindowDays'), false);
  assert.equal(Object.hasOwn(remote.payload, 'deviceIdentity'), false);
  assert.equal(Object.hasOwn(remote.payload, 'migration'), false);
});

test('shared settings preserve the temporary eating adjustment window', () => {
  const context = createSyncContext();
  const settings = sharedSettings({ insulinPlan: sharedInsulinPlan({
    temporaryEatingAdjustment: {
      enabled: true,
      units: 0.5,
      startsAt: '2026-08-01T00:00:00.000Z',
      endsAt: '2026-08-13T00:00:00.000Z',
      contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'],
    },
  }) });
  const restored = context.LeeLeeTrackerSync.sharedSettingsFromRemote(remoteSharedSettingsRow({ settings }));
  assert.equal(restored.insulinPlan.temporaryEatingAdjustment.enabled, true);
  assert.equal(restored.insulinPlan.temporaryEatingAdjustment.units, 0.5);
  assert.equal(restored.insulinPlan.temporaryEatingAdjustment.startsAt, '2026-08-01T00:00:00.000Z');
  assert.equal(restored.insulinPlan.temporaryEatingAdjustment.endsAt, '2026-08-13T00:00:00.000Z');
  assert.deepEqual(Array.from(restored.insulinPlan.temporaryEatingAdjustment.contexts), ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks']);
});

test('shared settings write payload includes dose settings and excludes local-only preferences', async () => {
  const supabase = createMockSupabase();
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();
  repository.setDeviceIdentity('Levi');
  repository.saveSharedSettings({
    ...sharedSettings(),
    historyInitialWindowDays: '60',
    syncDiagnosticsOpen: true,
  });
  await repository.processSharedSettingsQueue();

  const row = supabase.client.sharedSettingsRows[0];
  assert.equal(row.last_edited_by, 'Levi');
  assert.equal(row.payload.patientClinic.patientName, 'Lee Bernal');
  assert.deepEqual(row.payload.insulinConfiguration.activeInsulinPlan.mealBaseUnitsByType, { Breakfast: 5, Lunch: 6, Dinner: 6 });
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.insulinCarbRatioGrams, 20);
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.doseRoundingMode, 'nearest');
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.doseIncrementUnits, 0.5);
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.minimumAllowableDoseUnits, 0);
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.correctionRanges.at(-1).minGlucose, 550);
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.correctionRanges.at(-1).maxGlucose, null);
  assert.equal(row.payload.insulinConfiguration.activeInsulinPlan.correctionRanges.at(-1).correctionUnits, 6);
  assert.equal(Object.hasOwn(row.payload, 'historyInitialWindowDays'), false);
  assert.equal(Object.hasOwn(row.payload, 'syncDiagnosticsOpen'), false);
});

test('shared settings changes create one grouped immutable audit event with stable device metadata', async () => {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow({ version: 7 })] });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  context.navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await repository.initialize();
  const before = repository.getSharedSettings();
  repository.setDeviceIdentity('Rolando');
  repository.saveSharedSettings({
    ...before,
    insulinPlan: { ...before.insulinPlan, insulinCarbRatioGrams: 12, temporaryEatingAdjustment: { ...before.insulinPlan.temporaryEatingAdjustment, enabled: true, units: 0.5 } },
  });
  await repository.processSharedSettingsQueue();
  const history = repository.getSettingsAuditHistory();
  assert.equal(history.length, 1);
  assert.equal(history[0].status, 'Accepted');
  assert.equal(history[0].displayName, 'Rolando');
  assert.match(history[0].deviceLabel, /Rolando’s iPhone/);
  assert.ok(history[0].deviceInstallationId);
  assert.ok(history[0].changes.some((change) => change.key === 'insulinPlan.insulinCarbRatioGrams'));
  assert.ok(history[0].changes.some((change) => change.key === 'insulinPlan.temporaryEatingAdjustment.enabled'));
  const firstId = history[0].deviceInstallationId;
  context.navigator.userAgent = 'Macintosh';
  assert.equal(repository.getDeviceInstallationId(), firstId);
  assert.equal(repository.getSettingsAuditHistory()[0].deviceInstallationId, firstId);
});

test('settings audit reader supports the current actor and device schema', async () => {
  const supabase = createMockSupabase([], {
    auditRows: [{
      event_id: 'current-audit-event',
      authorized_user_id: 'user-1',
      actor_name: 'Levi',
      device_profile: 'Levi’s MacBook Safari localhost',
      device_installation_id: 'installation-current',
      device_platform: 'Mac',
      app_environment: '127.0.0.1',
      app_version: '1.0.0',
      status: 'Accepted',
      changed_fields: [{ key: 'insulinPlan.bedtimeBaseUnits', label: 'Bedtime long-acting' }],
      previous_values: { 'insulinPlan.bedtimeBaseUnits': 16 },
      new_values: { 'insulinPlan.bedtimeBaseUnits': 17 },
    }],
  });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();

  const event = repository.getSettingsAuditHistory()[0];
  assert.equal(event.displayName, 'Levi');
  assert.equal(event.deviceLabel, 'Levi’s MacBook Safari localhost');
  assert.equal(event.deviceInstallationId, 'installation-current');
  assert.equal(event.devicePlatform, 'Mac');
  assert.equal(event.changes[0].previousValue, 16);
  assert.equal(event.changes[0].newValue, 17);
});

test('settings audit reader retains legacy display-name fallback', async () => {
  const supabase = createMockSupabase([], {
    auditRows: [{
      event_id: 'legacy-audit-event',
      authorized_user_id: 'user-1',
      display_name: 'Rolando',
      device_profile: 'Rolando’s MacBook Chrome',
      device_installation_id: 'installation-legacy',
      device_platform: 'Mac',
      status: 'Accepted',
      changed_fields: [],
    }],
  });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();

  const event = repository.getSettingsAuditHistory()[0];
  assert.equal(event.displayName, 'Rolando');
  assert.equal(event.deviceInstallationId, 'installation-legacy');
});

test('shared settings read restores patient clinic and dose configuration from remote payload', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow()],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();

  const restored = repository.getSharedSettings();
  assert.equal(restored.patientName, 'Lee Bernal');
  assert.equal(restored.clinicName, 'Vanderbilt Children');
  assert.deepEqual(restored.insulinPlan.mealBaseUnitsByType, { Breakfast: 5, Lunch: 6, Dinner: 6 });
  assert.equal(restored.insulinPlan.insulinCarbRatioGrams, 20);
  assert.equal(restored.insulinPlan.doseRoundingMode, 'nearest');
  assert.equal(restored.insulinPlan.doseIncrementUnits, 0.5);
  assert.equal(restored.insulinPlan.minimumAllowableDoseUnits, 0);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).minGlucose, 550);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).maxGlucose, null);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).correctionUnits, 6);
});

test('legacy shared settings payloads are upgraded with the current dose defaults', () => {
  const context = createSyncContext();
  const restored = context.LeeLeeTrackerSync.sharedSettingsFromRemote({
    user_id: 'user-1',
    patient_name: 'Legacy Lee',
    patient_date_of_birth: '2014-06-13',
    clinic_name: 'Legacy Clinic',
    clinic_phone: '555-0100',
    version: 1,
    last_edited_by: 'Emily',
    payload: { patientName: 'Legacy Lee' },
    app_schema_version: 1,
  });

  assert.equal(restored.patientName, 'Legacy Lee');
  assert.deepEqual(restored.insulinPlan.mealBaseUnitsByType, { Breakfast: 5, Lunch: 6, Dinner: 6 });
  assert.equal(restored.insulinPlan.insulinCarbRatioGrams, 12);
  assert.equal(restored.insulinPlan.doseRoundingMode, 'down');
  assert.equal(restored.insulinPlan.doseIncrementUnits, 0.5);
  assert.equal(restored.insulinPlan.minimumAllowableDoseUnits, 0.5);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).minGlucose, 550);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).maxGlucose, null);
  assert.equal(restored.insulinPlan.correctionRanges.at(-1).correctionUnits, 6);
});

test('legacy shared settings payloads restore active insulin plans from plan collections', () => {
  const context = createSyncContext();
  const restored = context.LeeLeeTrackerSync.sharedSettingsFromRemote({
    user_id: 'user-1',
    patient_name: 'Legacy Lee',
    patient_date_of_birth: '2014-06-13',
    clinic_name: 'Legacy Clinic',
    clinic_phone: '555-0100',
    version: 2,
    last_edited_by: 'Emily',
    payload: {
      activeInsulinPlanId: 'plan-15',
      insulinPlans: [
        sharedInsulinPlan({ id: 'plan-20', insulinCarbRatioGrams: 20 }),
        sharedInsulinPlan({
          id: 'plan-15',
          insulinCarbRatioGrams: 15,
          doseRoundingMode: 'down',
          doseIncrementUnits: 0.1,
          minimumAllowableDoseUnits: 0.5,
        }),
      ],
    },
    app_schema_version: 1,
  });

  assert.equal(restored.insulinPlan.id, 'plan-15');
  assert.equal(restored.insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(restored.insulinPlan.doseRoundingMode, 'down');
  assert.equal(restored.insulinPlan.doseIncrementUnits, 0.1);
  assert.equal(restored.insulinPlan.minimumAllowableDoseUnits, 0.5);
});

test('startup pulls established remote shared settings without pushing local defaults', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow()],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => ({
      patientName: '',
      patientBirthDate: '',
      clinicName: '',
      clinicPhone: '',
      insulinPlan: context.LeeLeeTrackerSync.normalizeSharedInsulinPlan(),
    }),
  });

  await repository.initialize();

  assert.equal(repository.getConflicts().length, 0);
  assert.equal(repository.getSharedSettings().patientName, 'Lee Bernal');
  assert.equal(supabase.client.sharedSettingsRows.length, 1);
  assert.equal(supabase.client.rpcCalls.some((call) => call.name === 'update_lee_lee_shared_settings_with_version'), false);
});

test('explicit remote clinical settings replace stale local cache without creating a false conflict', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({ settings: { insulinPlan: sharedInsulinPlan({ insulinCarbRatioGrams: 12 }) } })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => ({
      patientName: 'Stale local',
      insulinPlan: context.LeeLeeTrackerSync.normalizeSharedInsulinPlan(sharedInsulinPlan({ insulinCarbRatioGrams: 20 })),
    }),
  });
  await repository.initialize();
  assert.equal(repository.getConflicts().length, 0);
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 12);
  assert.equal(supabase.client.rpcCalls.length, 0);
  assert.equal(supabase.client.sharedSettingsRows.length, 1);
});

test('same-meaning plan with a divergent local ID adopts the authoritative ID on reconcile', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      settings: { insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative' }) },
    })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  // Local plan was re-activated with unchanged values: same meaning, new ID.
  let localSettings = sharedSettings({
    insulinPlan: sharedInsulinPlan({ id: 'plan-local-divergent' }),
  });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => localSettings,
    onSharedSettingsChange: (value) => {
      applied.push(value);
      localSettings = value;
    },
  });

  await repository.initialize();

  assert.equal(applied.length, 1);
  assert.equal(applied[0].insulinPlan.id, 'plan-authoritative');
  assert.equal(localSettings.insulinPlan.id, 'plan-authoritative');
  assert.equal(repository.getConflicts().length, 0);
  assert.equal(repository.getSyncStatus().sharedSettingsPendingCount, 0);
  assert.equal(supabase.client.rpcCalls.length, 0);

  // After adoption the ID matches, so later reconciles must not re-fire.
  await repository.syncSharedSettings();
  assert.equal(applied.length, 1);
});

test('same-meaning plan with a divergent migrated-to-17 flag adopts the authoritative flag on reconcile', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      settings: {
        insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative', bedtimeBaseUnitsMigratedTo17: false }),
      },
    })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  // Local plan matches on meaning and ID; only the flag verification compares
  // (and sync ignores) diverged, e.g. an unchanged activation flipped it.
  let localSettings = sharedSettings({
    insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative', bedtimeBaseUnitsMigratedTo17: true }),
  });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => localSettings,
    onSharedSettingsChange: (value) => {
      applied.push(value);
      localSettings = value;
    },
  });

  await repository.initialize();

  assert.equal(applied.length, 1);
  assert.equal(applied[0].insulinPlan.id, 'plan-authoritative');
  assert.equal(applied[0].insulinPlan.bedtimeBaseUnitsMigratedTo17, false);
  assert.equal(repository.getConflicts().length, 0);
  assert.equal(repository.getSyncStatus().sharedSettingsPendingCount, 0);
  assert.equal(supabase.client.rpcCalls.length, 0);

  // After adoption the flag matches, so later reconciles must not re-fire.
  await repository.syncSharedSettings();
  assert.equal(applied.length, 1);
});

test('identical meaning and plan ID does not re-apply shared settings', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      settings: { insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative' }) },
    })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => sharedSettings({
      insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative' }),
    }),
    onSharedSettingsChange: (value) => applied.push(value),
  });

  await repository.initialize();
  await repository.syncSharedSettings();

  assert.equal(applied.length, 0);
  assert.equal(repository.getConflicts().length, 0);
});

test('null local shared settings still adopts the authoritative plan ID', async () => {
  const context = createSyncContext({
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const defaultPlan = context.LeeLeeTrackerSync.normalizeSharedInsulinPlan();
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      settings: {
        patientName: '',
        patientBirthDate: '',
        clinicName: '',
        clinicPhone: '',
        insulinPlan: { ...defaultPlan, id: 'plan-authoritative' },
      },
    })],
  });
  const repositoryContext = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const applied = [];
  const repository = repositoryContext.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => null,
    onSharedSettingsChange: (value) => applied.push(value),
  });

  await repository.initialize();

  assert.equal(applied.length, 1);
  assert.equal(applied[0].insulinPlan.id, 'plan-authoritative');
});

test('meaning-different remote plan still applies over a divergent local ID', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      settings: { insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative', insulinCarbRatioGrams: 12 }) },
    })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => sharedSettings({
      insulinPlan: sharedInsulinPlan({ id: 'plan-local-divergent', insulinCarbRatioGrams: 20 }),
    }),
    onSharedSettingsChange: (value) => applied.push(value),
  });

  await repository.initialize();

  assert.equal(applied.length, 1);
  assert.equal(applied[0].insulinPlan.id, 'plan-authoritative');
  assert.equal(applied[0].insulinPlan.insulinCarbRatioGrams, 12);
});

test('remote row without an explicit insulin plan never replaces the local plan ID', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      payload: {
        schemaVersion: 2,
        patientClinic: {
          patientName: 'Lee Bernal',
          patientBirthDate: '2014-06-13',
          clinicName: 'Vanderbilt Children',
          clinicPhone: '615-555-0100',
        },
      },
    })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => sharedSettings({
      insulinPlan: {
        ...context.LeeLeeTrackerSync.normalizeSharedInsulinPlan(),
        id: 'plan-local-divergent',
      },
    }),
    onSharedSettingsChange: (value) => applied.push(value),
  });

  await repository.initialize();
  await repository.syncSharedSettings();

  assert.equal(applied.length, 0);
  assert.equal(repository.getConflicts().length, 0);
});

test('keeping the shared version heals a divergent local plan ID', async () => {
  const localStorage = createLocalStorage({
    'lando-world:lee-lees-tracker:sync-conflicts:v1': JSON.stringify([{
      id: 'conflict-shared-settings',
      recordId: 'shared-settings',
      entityType: 'shared-settings',
      operation: { recordId: 'shared-settings', baseVersion: 3 },
      localRecord: sharedSettings({
        insulinPlan: sharedInsulinPlan({ id: 'plan-local-divergent' }),
      }),
      sharedRecord: {
        ...sharedSettings({
          insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative' }),
        }),
        version: 4,
      },
      createdAt: '2026-08-14T13:00:00.000Z',
    }]),
  });
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({
      version: 4,
      settings: { insulinPlan: sharedInsulinPlan({ id: 'plan-authoritative' }) },
    })],
  });
  const context = createSyncContext({
    localStorage,
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  let localSettings = sharedSettings({
    insulinPlan: sharedInsulinPlan({ id: 'plan-local-divergent' }),
  });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({
    ...createDocumentStore(),
    getLocalSharedSettings: () => localSettings,
    onSharedSettingsChange: (value) => {
      applied.push(value);
      localSettings = value;
    },
  });

  await repository.initialize();
  // The unresolved conflict blocks the ordinary reconcile heal.
  assert.equal(applied.length, 0);
  assert.equal(repository.getConflicts().length, 1);

  await repository.keepSharedVersion('shared-settings');

  assert.equal(applied.length, 1);
  assert.equal(applied[0].insulinPlan.id, 'plan-authoritative');
  assert.equal(repository.getConflicts().length, 0);
});

test('cross-device shared settings sync carries patient and dose updates', async () => {
  const supabase = createMockSupabase();
  const config = { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' };
  const firstContext = createSyncContext({ supabase, config });
  const secondContext = createSyncContext({ supabase, config });
  const first = firstContext.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const second = secondContext.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await first.initialize();
  first.saveSharedSettings(sharedSettings({
    patientName: 'Updated Lee',
    insulinPlan: sharedInsulinPlan({
      mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6 },
      insulinCarbRatioGrams: 15,
      doseRoundingMode: 'down',
      doseIncrementUnits: 0.1,
      minimumAllowableDoseUnits: 0.5,
      correctionRanges: [
        { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
        { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
        { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
        { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
        { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
        { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
        { minGlucose: 550, maxGlucose: null, correctionUnits: 6 },
      ],
    }),
  }));
  await first.processSharedSettingsQueue();
  await second.initialize();

  assert.equal(second.getSharedSettings().patientName, 'Updated Lee');
  assert.equal(second.getSharedSettings().insulinPlan.mealBaseUnitsByType.Lunch, 6);
  assert.equal(second.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(second.getSharedSettings().insulinPlan.doseRoundingMode, 'down');
  assert.equal(second.getSharedSettings().insulinPlan.doseIncrementUnits, 0.1);
  assert.equal(second.getSharedSettings().insulinPlan.minimumAllowableDoseUnits, 0.5);
  assert.equal(second.getSharedSettings().insulinPlan.correctionRanges.at(-1).correctionUnits, 6);
});

test('shared settings saves use the cached remote version instead of inserting duplicates', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({ version: 7 })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();
  repository.saveSharedSettings({
    patientName: 'Lee Bernal',
    insulinPlan: sharedInsulinPlan({ insulinCarbRatioGrams: 15 }),
  });
  await repository.processSharedSettingsQueue();

  assert.equal(supabase.client.sharedSettingsRows.length, 1);
  assert.equal(supabase.client.rpcCalls.at(-1).name, 'update_lee_lee_shared_settings_with_audit');
  assert.equal(supabase.client.rpcCalls.at(-1).args.p_expected_version, 7);
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
});

test('shared settings stale version creates a conflict and preserves local version', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [{
      user_id: 'user-1',
      patient_name: 'Shared',
      patient_date_of_birth: '2026-07-31',
      clinic_name: 'Shared Clinic',
      clinic_phone: '555-0100',
      version: 2,
      last_edited_by: 'Emily',
      payload: {},
    }],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();
  repository.saveSharedSettings({
    patientName: 'Local',
    patientBirthDate: '2026-07-31',
    clinicName: 'Local Clinic',
    clinicPhone: '555-0199',
    version: 1,
  });
  context.navigator.onLine = true;
  await repository.processSharedSettingsQueue();

  const conflict = repository.getConflicts().find((item) => item.entityType === 'shared-settings');
  assert.equal(Boolean(conflict), true);
  assert.equal(conflict.localRecord.patientName, 'Local');
  assert.equal(conflict.sharedRecord.patientName, 'Shared');
});

test('structured settings RPC conflicts preserve the stable audit event and never accept it', async () => {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow({ version: 4 })] });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await repository.initialize();
  const base = repository.getSharedSettings();
  context.navigator.onLine = false;
  repository.saveSharedSettings({ ...base, insulinPlan: { ...base.insulinPlan, insulinCarbRatioGrams: 15 } });
  const eventId = repository.getSettingsAuditHistory()[0].eventId;
  context.navigator.onLine = true;
  supabase.client.sharedSettingsRows[0].version = 5;
  await repository.processSharedSettingsQueue();
  const event = repository.getSettingsAuditHistory().find((item) => item.eventId === eventId);
  assert.equal(event.status, 'Conflict');
  assert.equal(event.versionAfter, 5);
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(repository.getSyncStatus().conflictCount, 1);
});

test('offline shared settings queue survives reload and syncs exactly once', async () => {
  const localStorage = createLocalStorage();
  const supabase = createMockSupabase();
  const config = { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' };
  const firstContext = createSyncContext({ localStorage, supabase, config });
  firstContext.navigator.onLine = false;
  const first = firstContext.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await first.initialize();
  first.saveSharedSettings({ patientName: 'Lee' });
  assert.equal(first.getSharedSettingsStatus().pendingCount, 1);

  const secondContext = createSyncContext({ localStorage, supabase, config });
  const second = secondContext.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await second.initialize();
  await second.processSharedSettingsQueue();

  assert.equal(supabase.client.sharedSettingsRows.length, 1);
  assert.equal(second.getSharedSettingsStatus().pendingCount, 0);
});

test('offline shared settings saves coalesce to one canonical pending operation', async () => {
  const supabase = createMockSupabase([], {
    sharedSettingsRows: [remoteSharedSettingsRow({ version: 7 })],
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();
  repository.saveSharedSettings({ patientName: 'Lee', insulinPlan: sharedInsulinPlan({ doseIncrementUnits: 0.5 }) });
  repository.saveSharedSettings({ patientName: 'Lee', clinicName: 'Monroe Carell Jr.', insulinPlan: sharedInsulinPlan({ doseIncrementUnits: 0.1 }) });
  repository.saveSharedSettings({ patientName: 'Levi R. Bernal', clinicName: 'Monroe Carell Jr.', insulinPlan: sharedInsulinPlan({ doseIncrementUnits: 0.05 }) });

  let diagnostics = repository.getSyncDiagnostics();
  assert.equal(repository.getSyncStatus().sharedSettingsPendingCount, 1);
  assert.equal(diagnostics.sharedSettingsQueue.length, 1);
  assert.equal(diagnostics.sharedSettingsQueue[0].operationType, 'update-shared-settings');
  assert.equal(diagnostics.sharedSettingsQueue[0].baseVersion, 7);
  assert.equal(diagnostics.summary.byEntityType['shared-settings'], 1);
  assert.equal(diagnostics.summary.duplicateTargets.length, 0);

  context.navigator.onLine = true;
  await repository.processSharedSettingsQueue();
  diagnostics = repository.getSyncDiagnostics();

  assert.equal(supabase.client.rpcCalls.length, 1);
  assert.equal(supabase.client.rpcCalls[0].name, 'update_lee_lee_shared_settings_with_audit');
  assert.equal(supabase.client.rpcCalls[0].args.p_expected_version, 7);
  assert.equal(supabase.client.rpcCalls[0].args.p_payload.insulinConfiguration.activeInsulinPlan.doseIncrementUnits, 0.05);
  assert.equal(repository.getSharedSettings().patientName, 'Levi R. Bernal');
  assert.equal(repository.getSyncStatus().sharedSettingsPendingCount, 0);
  assert.equal(diagnostics.sharedSettingsQueue.length, 0);
});

test('shared settings migration metadata is separate from medical-record migration metadata', () => {
  const context = createSyncContext();
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  repository.setSharedSettingsMigration({ prompted: true, dismissedAt: '2026-08-04T12:00:00.000Z' });

  assert.equal(repository.getSharedSettingsMigration().prompted, true);
  assert.notEqual(repository.keys.sharedSettingsMigration, repository.keys.migration);
  assert.equal(repository.sharedSettingsHaveValues({ patientName: 'Lee' }), true);
});

test('default shared dose settings do not count as local values when only metadata differs', () => {
  const context = createSyncContext();
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const defaultPlan = context.LeeLeeTrackerSync.normalizeSharedInsulinPlan();

  assert.equal(repository.sharedSettingsHaveValues({
    patientName: '',
    patientBirthDate: '',
    clinicName: '',
    clinicPhone: '',
    insulinPlan: {
      ...defaultPlan,
      id: 'device-local-plan-id',
      createdAt: '2026-07-31T05:00:00.000Z',
      updatedAt: '2026-08-14T15:00:00.000Z',
    },
  }), false);
});

test('sync repository exposes a read-only record queue snapshot for migration resume checks', () => {
  assert.match(syncSource, /function getRecordQueueSnapshot\(\)/);
  assert.match(syncSource, /getRecordQueueSnapshot,/);
  assert.match(syncSource, /getQueue\(\)\.map\(sanitizeOperationMetadata\)/);
  assert.match(syncSource, /lastErrorCategory: operation\?\.lastErrorCategory/);
});

test('shared settings ignore the legacy bedtime migration marker when comparing conflicts', () => {
  const context = createSyncContext();
  const base = sharedInsulinPlan({ bedtimeBaseUnits: 16 });
  assert.equal(context.LeeLeeTrackerSync.sharedSettingsAreSame(
    { patientName: 'Lee', insulinPlan: { ...base, bedtimeBaseUnitsMigratedTo17: false } },
    { patientName: 'Lee', insulinPlan: { ...base, bedtimeBaseUnitsMigratedTo17: true } },
  ), true);
});

test('identical conflicts are auto-resolved while meaningful differences remain', async () => {
  const supabase = createMockSupabase([{
    id: 'same-content',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 180,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: 'Eggs, "toast", and juice',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T13:00:00.000Z',
    version: 2,
    entered_by: 'Emily',
    payload: record({ id: 'same-content', bloodSugar: 180, version: 2, enteredBy: 'Emily' }),
  }, {
    id: 'different-content',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 205,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: '',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T13:00:00.000Z',
    version: 2,
    entered_by: 'Emily',
    payload: record({ id: 'different-content', bloodSugar: 205, version: 2, enteredBy: 'Emily' }),
  }]);
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
  });
  context.navigator.onLine = false;
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();
  repository.queueUpsert(record({ id: 'same-content', version: 1, bloodSugar: 180 }), record({ id: 'same-content', version: 1 }));
  repository.queueUpsert(record({ id: 'different-content', version: 1, bloodSugar: 198 }), record({ id: 'different-content', version: 1 }));
  context.navigator.onLine = true;
  await repository.processQueue();

  assert.equal(repository.getConflicts().length, 2);
  assert.equal(repository.cleanupIdenticalConflicts(), 1);
  assert.equal(repository.getConflicts().length, 1);
  assert.equal(repository.getConflicts()[0].recordId, 'different-content');
});

test('JSON import preview flags same UUID with different content as a conflict', () => {
  const context = createSyncContext();
  const store = createDocumentStore();
  const repository = context.LeeLeeTrackerSync.createRepository(store);
  const preview = repository.previewJsonImport({
    appIdentifier: 'lee-lee-tracker-full-backup',
    records: [record({ id: 'same-id', bloodSugar: 220 })],
  }, [record({ id: 'same-id', bloodSugar: 180 })]);

  assert.equal(preview.summary.conflictingRecords.length, 1);
  assert.equal(preview.summary.newRecords.length, 0);
  assert.equal(preview.summary.identicalRecords.length, 0);
});

test('CSV export escapes quotes, commas, and line breaks', () => {
  const context = createSyncContext();
  const store = createDocumentStore();
  const repository = context.LeeLeeTrackerSync.createRepository(store);
  const csv = repository.exportCsv([{
    ...record({
      eventType: 'meal',
      type: 'Lunch',
      mealCarbs: 62,
      mealDescription: 'Turkey sandwich, chips, apple',
      notes: 'Line one,\nLine "two"',
    }),
  }]);

  assert.match(csv, /"Line one,\nLine ""two"""/);
  assert.match(csv, /"Entered By"/);
  assert.match(csv, /"Event Type","Record Type","Glucose","Insulin Units","Carbs","Meal Description"/);
  assert.match(csv, /"meal","Lunch","198","5","62","Turkey sandwich, chips, apple"/);
});

test('record content comparison includes meal and activity details', async () => {
  const context = createSyncContext();
  const store = createDocumentStore();
  const repository = context.LeeLeeTrackerSync.createRepository(store);
  const preview = repository.previewJsonImport({
    appIdentifier: 'lee-lee-tracker-full-backup',
    records: [record({
      id: 'meal-1',
      eventType: 'meal',
      type: 'Lunch',
      mealCarbs: 80,
      mealDescription: 'Pizza',
    })],
  }, [record({
    id: 'meal-1',
    eventType: 'meal',
    type: 'Lunch',
    mealCarbs: 20,
    mealDescription: 'Pizza',
  })]);

  assert.equal(preview.summary.conflictingRecords.length, 1);
});

test('SQL migration blocks direct updates and leaves writes to the versioned RPC', () => {
  const rpcMigrationBlock = migrationSource.match(
    /create or replace function public\.update_lee_lee_record_with_version[\s\S]*?grant execute on function public\.update_lee_lee_record_with_version/,
  )?.[0] || '';
  assert.match(migrationSource, /references auth\.users\(id\) on delete restrict/);
  assert.match(migrationSource, /security definer/);
  assert.match(migrationSource, /set search_path = ''/);
  assert.match(migrationSource, /current_user_id := auth\.uid\(\)/);
  assert.match(migrationSource, /if current_user_id is null then/);
  assert.match(migrationSource, /and user_id = current_user_id/);
  assert.match(migrationSource, /and version = p_expected_version/);
  assert.match(migrationSource, /version = public\.lee_lee_records\.version \+ 1/);
  assert.doesNotMatch(rpcMigrationBlock, /updated_at\s*=/);
  assert.match(migrationSource, /revoke update, delete on public\.lee_lee_records from authenticated, anon, public/);
  assert.match(migrationSource, /grant select, insert on public\.lee_lee_records to authenticated/);
  assert.doesNotMatch(migrationSource, /grant select, insert, update on public\.lee_lee_records to authenticated/);
  assert.match(migrationSource, /grant execute on function public\.update_lee_lee_record_with_version[\s\S]*to authenticated/);
  assert.match(migrationSource, /revoke all on function public\.update_lee_lee_record_with_version[\s\S]*from public, anon/);
  assert.match(migrationSource, /-- Intentionally no DELETE policy\./);
});

test('settings audit migration is append-only and authenticated', () => {
  assert.match(settingsAuditMigrationSource, /create table if not exists public\.lee_lee_settings_audit/);
  assert.match(settingsAuditMigrationSource, /status text not null check \(status in \('Requested', 'Accepted', 'Conflict', 'Rejected', 'Failed'\)\)/);
  assert.match(settingsAuditMigrationSource, /revoke all on public\.lee_lee_settings_audit from anon, public, authenticated/);
  assert.match(settingsAuditMigrationSource, /grant select on public\.lee_lee_settings_audit to authenticated/);
  assert.match(settingsAuditMigrationSource, /insert_lee_lee_shared_settings_with_audit/);
  assert.match(settingsAuditMigrationSource, /update_lee_lee_shared_settings_with_audit/);
  assert.match(settingsAuditMigrationSource, /on conflict \(event_id\) do nothing/);
  assert.doesNotMatch(settingsAuditMigrationSource, /delete from public\.lee_lee_settings_audit/);
  assert.doesNotMatch(settingsAuditMigrationSource, /update public\.lee_lee_settings_audit/);
});

test('final settings audit migration uses structured outcomes and server-derived diffs', () => {
  assert.match(finalSettingsAuditMigrationSource, /status in \('Accepted', 'Conflict', 'Rejected', 'Failed'\)/);
  assert.match(finalSettingsAuditMigrationSource, /returns jsonb/);
  assert.match(finalSettingsAuditMigrationSource, /'status','conflict'/);
  assert.match(finalSettingsAuditMigrationSource, /llt_settings_changes\(before_json,after_json\)/);
  assert.match(finalSettingsAuditMigrationSource, /on conflict\(event_id\) do nothing/);
  assert.match(finalSettingsAuditMigrationSource, /device_profile/);
  assert.doesNotMatch(finalSettingsAuditMigrationSource, /Requested/);
});

test('shared settings SQL migration uses RLS and version-aware RPC only', () => {
  const rpcMigrationBlock = sharedSettingsMigrationSource.match(
    /create or replace function public\.update_lee_lee_shared_settings_with_version[\s\S]*?grant execute on function public\.update_lee_lee_shared_settings_with_version/,
  )?.[0] || '';

  assert.match(sharedSettingsMigrationSource, /create table if not exists public\.lee_lee_shared_settings/);
  assert.match(sharedSettingsMigrationSource, /user_id uuid primary key references auth\.users\(id\) on delete restrict/);
  assert.match(sharedSettingsMigrationSource, /security definer/);
  assert.match(sharedSettingsMigrationSource, /set search_path = ''/);
  assert.match(sharedSettingsMigrationSource, /current_user_id := auth\.uid\(\)/);
  assert.match(sharedSettingsMigrationSource, /if current_user_id is null then/);
  assert.match(sharedSettingsMigrationSource, /user_id = current_user_id/);
  assert.match(sharedSettingsMigrationSource, /version = p_expected_version/);
  assert.match(sharedSettingsMigrationSource, /version = public\.lee_lee_shared_settings\.version \+ 1/);
  assert.doesNotMatch(rpcMigrationBlock, /updated_at\s*=/);
  assert.match(sharedSettingsMigrationSource, /revoke update, delete on public\.lee_lee_shared_settings from authenticated, anon, public/);
  assert.match(sharedSettingsMigrationSource, /grant select, insert on public\.lee_lee_shared_settings to authenticated/);
  assert.match(sharedSettingsMigrationSource, /grant execute on function public\.update_lee_lee_shared_settings_with_version[\s\S]*to authenticated/);
  assert.match(sharedSettingsMigrationSource, /revoke all on function public\.update_lee_lee_shared_settings_with_version[\s\S]*from public, anon/);
  assert.match(sharedSettingsEditorMigrationSource, /drop constraint if exists lee_lee_shared_settings_last_edited_by_check/);
  assert.match(sharedSettingsEditorMigrationSource, /last_edited_by in \('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown'\)/);
  assert.doesNotMatch(sharedSettingsEditorMigrationSource, /grant .*service_role|disable row level security/i);
});

test('record editor SQL migration allows every in-app family identity without weakening RLS', () => {
  const allowedIdentities = /\('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown'\)/;

  assert.match(migrationSource, allowedIdentities);
  assert.match(recordEditorMigrationSource, /drop constraint if exists lee_lee_records_entered_by_check/);
  assert.match(recordEditorMigrationSource, /drop constraint if exists lee_lee_records_last_edited_by_check/);
  assert.match(recordEditorMigrationSource, /drop constraint if exists lee_lee_records_deleted_by_check/);
  assert.match(recordEditorMigrationSource, /lee_lee_records_entered_by_check[\s\S]*entered_by in \('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown'\)/);
  assert.match(recordEditorMigrationSource, /lee_lee_records_last_edited_by_check[\s\S]*last_edited_by is null or last_edited_by in \('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown'\)/);
  assert.match(recordEditorMigrationSource, /lee_lee_records_deleted_by_check[\s\S]*deleted_by is null or deleted_by in \('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown'\)/);
  assert.doesNotMatch(recordEditorMigrationSource, /grant .*service_role|disable row level security/i);
});

test('versioned RPC SQL uses COALESCE syntax without pg_catalog function qualification', () => {
  assert.doesNotMatch(migrationSource, /pg_catalog\.coalesce/i);
  assert.doesNotMatch(sharedSettingsMigrationSource, /pg_catalog\.coalesce/i);
  assert.doesNotMatch(rpcCoalesceRepairMigrationSource, /pg_catalog\.coalesce/i);
  assert.match(rpcCoalesceRepairMigrationSource, /create or replace function public\.update_lee_lee_record_with_version/);
  assert.match(rpcCoalesceRepairMigrationSource, /notes = coalesce\(p_notes, ''\)/);
  assert.match(rpcCoalesceRepairMigrationSource, /payload = coalesce\(p_payload, '\{\}'::jsonb\)/);
  assert.match(rpcCoalesceRepairMigrationSource, /create or replace function public\.update_lee_lee_shared_settings_with_version/);
  assert.match(rpcCoalesceRepairMigrationSource, /grant execute on function public\.update_lee_lee_record_with_version[\s\S]*to authenticated/);
  assert.match(rpcCoalesceRepairMigrationSource, /grant execute on function public\.update_lee_lee_shared_settings_with_version[\s\S]*to authenticated/);
  assert.doesNotMatch(rpcCoalesceRepairMigrationSource, /grant .*service_role|disable row level security/i);
});

test('versioned RPC mock succeeds for owner and returns no row for another user', async () => {
  const sharedRow = {
    id: 'record-1',
    user_id: 'user-1',
    record_type: 'Breakfast',
    blood_sugar: 180,
    insulin_units: 5,
    administered_insulin_units: 5,
    notes: '',
    recorded_at: '2026-08-01T12:42:00.000Z',
    client_created_at: '2026-08-01T12:45:00.000Z',
    created_at: '2026-08-01T12:45:00.000Z',
    updated_at: '2026-08-01T12:45:00.000Z',
    version: 1,
    entered_by: 'Rolando',
    payload: record({ bloodSugar: 180, version: 1 }),
  };
  const ownerSupabase = createMockSupabase([sharedRow], { userId: 'user-1' });
  const otherSupabase = createMockSupabase([sharedRow], { userId: 'user-2' });

  const ownerResult = await ownerSupabase.client.rpc('update_lee_lee_record_with_version', {
    p_id: 'record-1',
    p_expected_version: 1,
    p_record_type: 'Breakfast',
    p_blood_sugar: 190,
    p_insulin_units: 5,
    p_administered_insulin_units: 5,
    p_suggested_base_units: null,
    p_suggested_correction_units: null,
    p_suggested_total_units: null,
    p_insulin_plan_id: null,
    p_insulin_plan_snapshot: null,
    p_dose_calculation_status: 'manual',
    p_notes: '',
    p_recorded_at: '2026-08-01T12:42:00.000Z',
    p_entered_by: 'Rolando',
    p_last_edited_by: 'Rolando',
    p_deleted_at: null,
    p_deleted_by: null,
    p_source: 'app',
    p_client_created_at: '2026-08-01T12:45:00.000Z',
    p_migration_fingerprint: null,
    p_import_fingerprint: null,
    p_app_schema_version: 1,
    p_payload: record({ bloodSugar: 190, version: 1 }),
  });
  const otherResult = await otherSupabase.client.rpc('update_lee_lee_record_with_version', {
    ...ownerSupabase.client.rpcCalls[0].args,
    p_expected_version: 1,
  });

  assert.equal(ownerResult.data.blood_sugar, 190);
  assert.equal(ownerResult.data.version, 2);
  assert.equal(otherResult.data, null);
});

test('food library migration creates owned shared tables without food-name uniqueness', () => {
  assert.match(foodLibraryMigrationSource, /create table if not exists public\.lee_lee_foods/);
  assert.match(foodLibraryMigrationSource, /create table if not exists public\.lee_lee_saved_meals/);
  assert.match(foodLibraryMigrationSource, /carb_grams numeric\(8,2\) not null check \(carb_grams >= 0\)/);
  assert.match(foodLibraryMigrationSource, /total_carbs numeric\(8,2\) not null default 0 check \(total_carbs >= 0\)/);
  assert.match(foodLibraryMigrationSource, /alter table public\.lee_lee_foods enable row level security/);
  assert.match(foodLibraryMigrationSource, /alter table public\.lee_lee_saved_meals enable row level security/);
  assert.doesNotMatch(foodLibraryMigrationSource, /unique .*name/i);
  assert.doesNotMatch(foodLibraryMigrationSource, /grant .*service_role|disable row level security/i);
});

test('food and saved meal sync serialization preserves carb payload snapshots', () => {
  const context = createSyncContext();
  const foodRemote = context.LeeLeeTrackerSync.sanitizeLibraryItemForRemote({
    id: 'food-1',
    name: 'Ketchup',
    emoji: '🍅',
    carbs: 4,
    servingLabel: 'packet',
    favorite: true,
    sourceType: 'verified-label',
    sourceName: 'Nutrition Facts label',
    sourceUrl: 'https://example.test/ketchup',
    verificationNote: 'Family verified packet label.',
    seedKey: '',
    createdAt: '2026-08-31T12:00:00.000Z',
    updatedAt: '2026-08-31T12:00:00.000Z',
    enteredBy: 'Levi',
    version: 1,
  }, 'user-1', 'food');
  const mealRemote = context.LeeLeeTrackerSync.sanitizeLibraryItemForRemote({
    id: 'meal-1',
    name: 'Hot Dog Meal',
    totalCarbs: 28,
    components: [{ componentType: 'food', foodId: 'food-1', nameSnapshot: 'Ketchup', emojiSnapshot: '🍅', sourceTypeSnapshot: 'verified-label', sourceNameSnapshot: 'Nutrition Facts label', quantity: 1, carbsPerServing: 4, carbTotal: 4 }],
    createdAt: '2026-08-31T12:00:00.000Z',
    updatedAt: '2026-08-31T12:00:00.000Z',
    enteredBy: 'Levi',
    version: 1,
  }, 'user-1', 'saved-meal');

  assert.equal(foodRemote.user_id, 'user-1');
  assert.equal(foodRemote.carb_grams, 4);
  assert.equal(foodRemote.payload.emoji, '🍅');
  assert.equal(foodRemote.payload.servingLabel, 'packet');
  assert.equal(foodRemote.payload.sourceType, 'verified-label');
  assert.equal(foodRemote.payload.sourceName, 'Nutrition Facts label');
  assert.equal(foodRemote.payload.sourceUrl, 'https://example.test/ketchup');
  assert.equal(foodRemote.payload.verificationNote, 'Family verified packet label.');
  assert.equal(mealRemote.total_carbs, 28);
  assert.equal(mealRemote.payload.components[0].nameSnapshot, 'Ketchup');
  assert.equal(mealRemote.payload.components[0].emojiSnapshot, '🍅');
  assert.equal(mealRemote.payload.components[0].sourceTypeSnapshot, 'verified-label');
});

test('food library queue syncs offline-created foods and saved meals without record queue coupling', async () => {
  const store = createDocumentStore({
    records: [],
    foodLibrary: [],
    savedMeals: [],
  });
  let document = {
    schemaVersion: 1,
    records: [],
    foodLibrary: [],
    savedMeals: [],
    settings: {},
    insulinPlans: [],
    metadata: {},
  };
  store.getDocument = () => document;
  store.saveDocument = (nextDocument) => {
    document = nextDocument;
    return { ok: true, data: document };
  };
  store.mergeDocuments = (base, incoming) => ({
    ...base,
    records: [...new Map([...(base.records || []), ...(incoming.records || [])].map((item) => [item.id, item])).values()],
    foodLibrary: [...new Map([...(base.foodLibrary || []), ...(incoming.foodLibrary || [])].map((item) => [item.id, item])).values()],
    savedMeals: [...new Map([...(base.savedMeals || []), ...(incoming.savedMeals || [])].map((item) => [item.id, item])).values()],
  });
  const supabase = createMockSupabase([], { userId: 'user-1' });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) },
  });
  const repo = context.LeeLeeTrackerSync.createRepository({
    ...store,
    normalizeRecord: (item) => ({ ...item }),
    normalizeFood: (item) => item && item.name ? { ...item } : null,
    normalizeSavedMeal: (item) => item && item.name ? { ...item } : null,
  });

  await repo.initialize();
  repo.queueFoodUpsert({ id: 'food-1', name: 'Mustard', carbs: 0, createdAt: '2026-08-31T12:00:00.000Z', updatedAt: '2026-08-31T12:00:00.000Z', version: 1 });
  repo.queueSavedMealUpsert({ id: 'meal-1', name: 'Hot Dog Meal', totalCarbs: 0, components: [], createdAt: '2026-08-31T12:00:00.000Z', updatedAt: '2026-08-31T12:00:00.000Z', version: 1 });
  await repo.processFoodLibraryQueue();

  assert.equal(repo.getSyncStatus().foodLibraryPendingCount, 0);
  assert.equal(supabase.client.foodRows[0].name, 'Mustard');
  assert.equal(supabase.client.foodRows[0].carb_grams, 0);
  assert.equal(supabase.client.savedMealRows[0].name, 'Hot Dog Meal');
  assert.equal(repo.getRecordQueueSnapshot().length, 0);
});

test('failed food library sync remains pending and surfaces diagnostics', async () => {
  const store = createDocumentStore({
    records: [],
    foodLibrary: [],
    savedMeals: [],
  });
  let document = {
    schemaVersion: 1,
    records: [],
    foodLibrary: [],
    savedMeals: [],
    settings: {},
    insulinPlans: [],
    metadata: {},
  };
  store.getDocument = () => document;
  store.saveDocument = (nextDocument) => {
    document = nextDocument;
    return { ok: true, data: document };
  };
  store.mergeDocuments = (base, incoming) => ({
    ...base,
    records: [...new Map([...(base.records || []), ...(incoming.records || [])].map((item) => [item.id, item])).values()],
    foodLibrary: [...new Map([...(base.foodLibrary || []), ...(incoming.foodLibrary || [])].map((item) => [item.id, item])).values()],
    savedMeals: [...new Map([...(base.savedMeals || []), ...(incoming.savedMeals || [])].map((item) => [item.id, item])).values()],
  });
  const supabase = createMockSupabase([], {
    userId: 'user-1',
    foodLibraryUpsertError: { code: '42501', message: 'permission denied for table lee_lee_foods' },
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) },
  });
  const repo = context.LeeLeeTrackerSync.createRepository({
    ...store,
    normalizeRecord: (item) => ({ ...item }),
    normalizeFood: (item) => item && item.name ? { ...item } : null,
    normalizeSavedMeal: (item) => item && item.name ? { ...item } : null,
  });

  await repo.initialize();
  repo.queueFoodUpsert({ id: 'food-1', name: 'Mustard', carbs: 0, createdAt: '2026-08-31T12:00:00.000Z', updatedAt: '2026-08-31T12:00:00.000Z', version: 1 });
  await repo.processFoodLibraryQueue();

  const status = repo.getSyncStatus();
  const diagnostics = repo.getSyncDiagnostics();
  assert.equal(status.foodLibraryPendingCount, 1);
  assert.equal(status.pendingCount, 1);
  assert.equal(status.lastError, 'Food upload failed (42501): permission denied for table lee_lee_foods');
  assert.equal(diagnostics.foodLibraryQueue.length, 1);
  assert.equal(diagnostics.foodLibraryQueue[0].recordId, 'food-1');
  assert.equal(diagnostics.foodLibraryQueue[0].retryCount, 1);
  assert.equal(diagnostics.foodLibraryQueue[0].lastErrorCode, '42501');
  assert.equal(supabase.client.foodRows.length, 0);
});

test('food library refresh failure still attempts pending local food upserts', async () => {
  const store = createDocumentStore({
    records: [],
    foodLibrary: [],
    savedMeals: [],
  });
  let document = {
    schemaVersion: 1,
    records: [],
    foodLibrary: [],
    savedMeals: [],
    settings: {},
    insulinPlans: [],
    metadata: {},
  };
  store.getDocument = () => document;
  store.saveDocument = (nextDocument) => {
    document = nextDocument;
    return { ok: true, data: document };
  };
  store.mergeDocuments = (base, incoming) => ({
    ...base,
    records: [...new Map([...(base.records || []), ...(incoming.records || [])].map((item) => [item.id, item])).values()],
    foodLibrary: [...new Map([...(base.foodLibrary || []), ...(incoming.foodLibrary || [])].map((item) => [item.id, item])).values()],
    savedMeals: [...new Map([...(base.savedMeals || []), ...(incoming.savedMeals || [])].map((item) => [item.id, item])).values()],
  });
  const supabase = createMockSupabase([], {
    foodLibrarySelectError: { code: '57014', message: 'canceling statement due to timeout' },
  });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) },
  });
  const repo = context.LeeLeeTrackerSync.createRepository({
    ...store,
    normalizeRecord: (item) => ({ ...item }),
    normalizeFood: (item) => item && item.name ? { ...item } : null,
    normalizeSavedMeal: (item) => item && item.name ? { ...item } : null,
  });

  await repo.initialize();
  context.navigator.onLine = false;
  repo.queueFoodUpsert({ id: 'food-1', name: 'Mustard', carbs: 0, createdAt: '2026-08-31T12:00:00.000Z', updatedAt: '2026-08-31T12:00:00.000Z', version: 1 });
  context.navigator.onLine = true;

  await repo.syncFoodLibrary();

  const status = repo.getSyncStatus();
  assert.equal(status.foodLibraryPendingCount, 0);
  assert.equal(status.pendingCount, 0);
  assert.equal(status.lastError, 'Food Library could not be refreshed.');
  assert.equal(supabase.client.foodRows[0].name, 'Mustard');
});

test('starter food defaults are excluded from food sync queue while user foods still sync', async () => {
  const supabase = createMockSupabase([], { userId: 'user-1' });
  const store = createDocumentStore({ records: [], foodLibrary: [], savedMeals: [] });
  const context = createSyncContext({
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) },
  });
  const repo = context.LeeLeeTrackerSync.createRepository({
    ...store,
    normalizeRecord: (item) => ({ ...item }),
    normalizeFood: (item) => item && item.name ? { ...item } : null,
    normalizeSavedMeal: (item) => item && item.name ? { ...item } : null,
  });
  const starterFood = {
    id: '0e95de71-a68c-5b46-8e7f-779d641794be',
    name: 'Banana',
    emoji: '🍌',
    carbs: 27,
    servingLabel: '1 medium (118 g)',
    sourceType: 'reference',
    sourceName: 'USDA SNAP-Ed',
    seedKey: 'starter-banana-medium',
    createdAt: '2026-08-31T00:00:00.000Z',
    updatedAt: '2026-08-31T00:00:00.000Z',
    version: 1,
  };
  const userFood = {
    id: 'food-user-1',
    name: 'House Waffle',
    carbs: 31,
    sourceType: 'user',
    createdAt: '2026-09-05T12:00:00.000Z',
    updatedAt: '2026-09-05T12:00:00.000Z',
    version: 1,
  };

  await repo.initialize();
  assert.equal(repo.queueFoodUpsert(starterFood), null);
  repo.queueFoodUpsert(userFood);
  await repo.processFoodLibraryQueue();

  assert.equal(repo.getSyncStatus().foodLibraryPendingCount, 0);
  assert.equal(supabase.client.foodRows.some((row) => row.payload.seedKey === 'starter-banana-medium'), false);
  assert.equal(supabase.client.foodRows[0].name, 'House Waffle');
  assert.equal(supabase.client.foodRows[0].payload.sourceType, 'user');
});

test('stale starter food queue entries are pruned during sync initialization', async () => {
  const queueKey = 'lando-world:lee-lees-tracker:food-library-queue:v1';
  const staleStarterOperation = {
    id: 'operation-seed',
    recordId: 'starter-banana',
    entityType: 'food',
    type: 'upsert-library-item',
    state: 'pending',
    payload: {
      id: 'starter-banana',
      name: 'Banana',
      carbs: 27,
      sourceType: 'reference',
      seedKey: 'starter-banana-medium',
      starterFoodVersion: 3,
    },
  };
  const pendingUserOperation = {
    id: 'operation-user-food',
    recordId: 'food-user-1',
    entityType: 'food',
    type: 'upsert-library-item',
    state: 'pending',
    payload: {
      id: 'food-user-1',
      name: 'House Waffle',
      carbs: 31,
      sourceType: 'user',
    },
  };
  const localStorage = createLocalStorage({
    [queueKey]: JSON.stringify([staleStarterOperation, pendingUserOperation]),
  });
  const supabase = createMockSupabase([], { userId: 'user-1' });
  const store = createDocumentStore({ records: [], foodLibrary: [], savedMeals: [] });
  const context = createSyncContext({
    localStorage,
    supabase,
    config: { url: 'https://example.supabase.co', publishableKey: 'a'.repeat(32) },
  });
  context.navigator.onLine = false;
  const repo = context.LeeLeeTrackerSync.createRepository({
    ...store,
    normalizeRecord: (item) => ({ ...item }),
    normalizeFood: (item) => item && item.name ? { ...item } : null,
    normalizeSavedMeal: (item) => item && item.name ? { ...item } : null,
  });

  await repo.initialize();

  const queue = JSON.parse(localStorage.dump()[queueKey]);
  assert.equal(queue.some((operation) => operation.recordId === 'starter-banana'), false);
  assert.equal(queue.some((operation) => operation.recordId === 'food-user-1'), true);
  assert.equal(repo.getSyncStatus().foodLibraryPendingCount, 1);
});


test('settings edited during an upload survive acknowledgement and sync at the new version', async () => {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow()] });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const applied = [];
  const repository = context.LeeLeeTrackerSync.createRepository({ ...createDocumentStore(), onSharedSettingsChange: value => applied.push(value) });
  await repository.initialize();
  const realRpc = supabase.client.rpc;
  const gate = createDeferred();
  const started = createDeferred();
  supabase.client.rpc = async (...args) => { started.resolve(); await gate.promise; return realRpc(...args); };
  const base = repository.getSharedSettings();
  repository.saveSharedSettings({ ...base, insulinPlan: { ...base.insulinPlan, insulinCarbRatioGrams: 22 } });
  const running = repository.processSharedSettingsQueue();
  await started.promise;
  repository.saveSharedSettings({ ...base, insulinPlan: { ...base.insulinPlan, insulinCarbRatioGrams: 15 } });
  gate.resolve();
  await running;
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(repository.getSyncStatus().sharedSettingsPendingCount, 0);
  assert.equal(supabase.client.auditRows.length, 2);
  assert.notEqual(supabase.client.auditRows[0].event_id, supabase.client.auditRows[1].event_id);
  await repository.processSharedSettingsQueue();
  assert.equal(repository.getSyncStatus().sharedSettingsPendingCount, 0);
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(applied.at(-1).insulinPlan.insulinCarbRatioGrams, 15);
});

test('unresolved settings conflict remains local across repeated pulls', async () => {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow({ version: 4 })] });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository({ ...createDocumentStore() });
  await repository.initialize();
  const base = repository.getSharedSettings();
  supabase.client.sharedSettingsRows[0].version = 5;
  repository.saveSharedSettings({ ...base, insulinPlan: { ...base.insulinPlan, insulinCarbRatioGrams: 15 } });
  await repository.processSharedSettingsQueue();
  assert.equal(repository.getConflicts().length, 1);
  await repository.syncSharedSettings();
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(repository.getConflicts().length, 1);
});

test('failed food pull never advances full sync success time even with an empty queue', async () => {
  const supabase = createMockSupabase([], { foodLibrarySelectError: { code: '42P01', message: 'missing table' } });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository({ ...createDocumentStore() });
  await repository.initialize();
  const before = repository.getSyncStatus().lastSuccessfulSyncAt;
  const result = await repository.syncNow();
  assert.ok(result.lastError);
  assert.equal(result.lastSuccessfulSyncAt, before);
  assert.notEqual(result.state, 'syncing');
});

test('refresh failures retain sanitized Supabase diagnostics without changing local settings', async () => {
  const supabase = createMockSupabase([], {
    recordSelectError: { code: 'PGRST205', message: 'Could not find the table in the schema cache', details: 'lee_lee_records' },
  });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const store = createDocumentStore();
  const repository = context.LeeLeeTrackerSync.createRepository({ ...store });
  await repository.initialize();
  const before = repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams;
  const result = await repository.syncNow();
  const diagnostics = repository.getSyncDiagnostics();
  assert.equal(result.lastError, 'Shared records could not be refreshed. (PGRST205)');
  assert.equal(diagnostics.lastErrorCategory, 'remote');
  assert.equal(diagnostics.lastErrorCode, 'PGRST205');
  assert.equal(diagnostics.lastErrorMessage, 'Could not find the table in the schema cache');
  assert.equal(diagnostics.lastErrorDetails, 'lee_lee_records');
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, before);
  assert.equal(result.lastSuccessfulSyncAt, null);
});


test('four failed food operations retain exact diagnostics and retry successfully against table schema', async () => {
  const options = { foodLibraryUpsertError: { code: 'PGRST204', message: 'Column does not exist in schema cache' } };
  const supabase = createMockSupabase([], options);
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository({ ...createDocumentStore(), normalizeFood: item => item });
  await repository.initialize();
  context.navigator.onLine = false;
  for (let i = 0; i < 4; i++) repository.queueFoodUpsert({ id: `food-${i}`, name: `Food ${i}`, carbs: i, version: 1 });
  context.navigator.onLine = true;
  await repository.syncNow();
  const diagnostics = repository.getSyncDiagnostics().foodLibraryQueue;
  assert.equal(diagnostics.length, 4);
  const failure = repository.getSyncDiagnostics();
  assert.equal(failure.summary.byState.failed, 4);
  assert.equal(failure.lastFoodSyncAttempt.attempted, 4);
  assert.equal(failure.lastFoodSyncAttempt.failed, 4);
  assert.equal(failure.lastFoodSyncAttempt.succeeded, 0);
  assert.ok(failure.lastFoodSyncAttempt.finishedAt);
  assert.match(failure.lastError, /PGRST204.*Column does not exist/);
  assert.equal(new Set(diagnostics.map(item => item.recordId)).size, 4);
  assert.ok(diagnostics.every(item => item.targetTable === 'lee_lee_foods' && item.lastErrorCode === 'PGRST204' && item.lastAttemptAt));
  options.foodLibraryUpsertError = null;
  const result = await repository.syncNow();
  assert.equal(result.pendingCount, 0);
  assert.equal(supabase.client.foodRows.length, 4);
  assert.equal(repository.getSyncDiagnostics().lastFoodSyncAttempt.succeeded, 4);
  assert.equal(repository.getSyncDiagnostics().lastFoodSyncAttempt.failed, 0);
  assert.ok(result.lastSuccessfulSyncAt);
});

test('deleting a not-yet-uploaded record keeps its tombstone and uses the insert acknowledgement version', async () => {
  const supabase = createMockSupabase();
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const store = createDocumentStore({ records: [record({ deletedAt: '2026-09-07T12:00:00Z' })] });
  const repository = context.LeeLeeTrackerSync.createRepository(store);
  await repository.initialize();
  context.navigator.onLine = false;
  repository.queueUpsert(record());
  repository.queueSoftDelete(record());
  context.navigator.onLine = true;
  await repository.processQueue();
  assert.equal(repository.getSyncStatus().recordPendingCount, 0);
  assert.ok(supabase.client.rows[0].deleted_at);
  assert.ok(store.getDocument().records[0].deletedAt);
  assert.equal(store.getDocument().records[0].version, 2);
});

test('legacy remote settings cannot replace a locally configured ratio with defaults', async () => {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow({ settings: { insulinPlan: sharedInsulinPlan({ insulinCarbRatioGrams: 15 }) } })] });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await repository.initialize();
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  supabase.client.sharedSettingsRows[0].payload = {};
  supabase.client.sharedSettingsRows[0].version++;
  await repository.syncSharedSettings();
  assert.equal(repository.getSharedSettings().insulinPlan.insulinCarbRatioGrams, 15);
  assert.equal(repository.getConflicts().length, 1);
});

test('explicit local-device mode exposes local-only LLT state without constructing or authenticating a Supabase client', async () => {
  let clientCreations = 0;
  let remoteRequests = 0;
  const context = createSyncContext({
    location: { hostname: '192.168.1.24', protocol: 'http:' },
    buildMetadata: { environment: 'local-device' },
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
    supabase: {
      createClient() {
        clientCreations += 1;
        remoteRequests += 1;
        return createMockSupabase().client;
      },
    },
  });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  await repository.initialize();
  const status = repository.getSyncStatus();
  assert.equal(status.localOnly, true);
  assert.equal(status.configured, false);
  assert.equal(status.signedIn, false);
  assert.match(status.message, /Supabase authentication and sync are disabled/);
  const signInResult = await repository.signIn('test@example.com', 'not-a-real-password');
  assert.equal(signInResult.error, 'Authentication is disabled in local-device development.');
  const resetResult = await repository.sendPasswordReset('test@example.com');
  assert.equal(resetResult.error, 'Password reset is disabled in local-device development.');
  await repository.syncNow();

  assert.equal(clientCreations, 0);
  assert.equal(remoteRequests, 0);
});

test('native app password reset directs to the web flow without contacting Supabase', async () => {
  let clientCreations = 0;
  let resetRequests = 0;
  const context = createSyncContext({
    buildMetadata: { environment: 'production' },
    capacitor: { isNativePlatform: () => true },
    config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' },
    supabase: {
      createClient() {
        clientCreations += 1;
        const mock = createMockSupabase();
        mock.client.auth.resetPasswordForEmail = async () => { resetRequests += 1; return { error: null }; };
        return mock.client;
      },
    },
  });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());

  const resetResult = await repository.sendPasswordReset('test@example.com');
  assert.equal(resetResult.error, undefined);
  assert.equal(resetResult.ok, undefined);
  assert.match(resetResult.notice, /not available in the app/);
  assert.match(resetResult.notice, /on the web/);
  assert.equal(clientCreations, 0);
  assert.equal(resetRequests, 0);
});


test('sensor preview permits only POST sensor transport and exact authenticated channel capabilities', async () => {
  const context = createSyncContext({ buildMetadata: { environment: 'local-auth-preview', previewHttps: true, sensorPreview: true } });
  const api = context.LeeLeeTrackerSync;
  const calls = [];
  const transport = api.createAuthenticationPreviewTransport('https://example.supabase.co', async (...args) => { calls.push(args); return {}; });
  for (const name of ['llt_get_sensor_snapshot', 'llt_mutate_sensor_cycle']) await transport(`https://example.supabase.co/rest/v1/rpc/${name}`, { method: 'POST' });
  for (const [path, method] of [['/rest/v1/rpc/other', 'POST'], ['/rest/v1/records', 'POST'], ['/rest/v1/rpc/llt_get_sensor_snapshot', 'GET'], ['/rest/v1/rpc/llt_get_sensor_snapshot?override=1', 'POST']]) {
    await assert.rejects(transport(`https://example.supabase.co${path}`, { method }), /disabled/);
  }
  assert.equal(calls.length, 2);
  let session = null;
  const raw = { auth: {}, rpc: (name) => name, channel: () => ({ on() {}, subscribe() {}, unsubscribe() { return 'closed'; } }), removeChannel: () => 'removed' };
  const client = api.restrictAuthenticationPreviewClient(raw, () => session);
  assert.throws(() => client.rpc('llt_get_sensor_snapshot'), /disabled/);
  session = { user: { id: 'user-a' }, expires_at: Date.now() / 1000 + 3600 };
  assert.equal(client.rpc('llt_get_sensor_snapshot'), 'llt_get_sensor_snapshot');
  assert.equal(client.rpc('llt_mutate_sensor_cycle', {}), 'llt_mutate_sensor_cycle');
  for (const method of ['from', 'schema', 'removeAllChannels']) assert.throws(() => client[method]('anything'), /disabled/);
  for (const prop of ['storage', 'functions', 'realtime']) assert.throws(() => client[prop], /disabled/);
  assert.throws(() => client.rpc('other'), /disabled/);
  assert.throws(() => client.rpc('llt_get_sensor_snapshot', {}, { head: true }), /disabled/);
  for (const name of ['llt-sensor-user-b', 'other']) assert.throws(() => client.channel(name), /disabled/);
  const filter = { event: '*', schema: 'public', table: 'llt_sensor_contexts', filter: 'user_id=eq.user-a' };
  for (const invalid of [{ ...filter, schema: 'other' }, { ...filter, table: 'records' }, { ...filter, filter: 'user_id=eq.user-b' }, { ...filter, event: 'INSERT' }]) {
    const channel = client.channel('llt-sensor-user-a');
    assert.throws(() => channel.on('postgres_changes', invalid, () => {}), /disabled/);
    client.removeChannel(channel);
  }
  for (const type of ['broadcast', 'presence']) {
    const channel = client.channel('llt-sensor-user-a');
    assert.throws(() => channel.on(type, filter, () => {}), /disabled/);
    client.removeChannel(channel);
  }
  const channel = client.channel('llt-sensor-user-a').on('postgres_changes', filter, () => {}).subscribe(() => {});
  assert.equal(channel.send, undefined);
  assert.equal(channel.track, undefined);
  assert.throws(() => client.removeChannel({}), /disabled/);
  session = { user: { id: 'user-b' }, expires_at: Date.now() / 1000 + 3600 };
  assert.throws(() => channel.subscribe(), /disabled/);
  assert.equal(client.removeChannel(channel), 'removed');
  assert.throws(() => channel.unsubscribe(), /disabled/);
  client.channel('llt-sensor-user-b').on('postgres_changes', { ...filter, filter: 'user_id=eq.user-b' }, () => {}).subscribe();
  session = null;
  assert.throws(() => client.rpc('llt_get_sensor_snapshot'), /disabled/);
});

test('sensor connection requires usable authentication and preserves all clinical queue guards', async () => {
  const supabase = createMockSupabase();
  let listener;
  supabase.client.auth.onAuthStateChange = (callback) => { listener = callback; return {}; };
  supabase.client.from = () => { throw new Error('CLINICAL CANARY'); };
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' }, buildMetadata: { environment: 'local-auth-preview', sensorPreview: true, previewHttps: true } });
  const repo = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  assert.equal(repo.getSensorConnection(), null);
  await repo.initialize();
  assert.ok(repo.getSensorConnection());
  for (const method of ['syncNow', 'syncSharedSettings', 'syncFoodLibrary', 'syncSettingsAudit', 'processQueue', 'processSharedSettingsQueue', 'processFoodLibraryQueue']) await repo[method]();
  assert.equal(repo.queueUpsert(record()), null);
  listener('SIGNED_IN', { user: { id: 'changed' }, expires_at: Date.now() / 1000 + 3600 });
  assert.equal(repo.getSensorConnection().uid, 'changed');
  listener('TOKEN_REFRESHED', { user: { id: 'changed' }, expires_at: 1 });
  assert.equal(repo.getSensorConnection(), null);
  listener('SIGNED_OUT', null);
  assert.equal(repo.getSensorConnection(), null);
});


test('sensor opt-in requires every secure metadata condition and cannot broaden Realtime through mutable filters', async () => {
  for (const scenario of [
    { buildMetadata: { environment: 'local-auth-preview', previewHttps: true } },
    { buildMetadata: { environment: 'local-auth-preview', sensorPreview: true } },
    { buildMetadata: { environment: 'local-device', sensorPreview: true, previewHttps: true } },
    { buildMetadata: { environment: 'local-auth-preview', sensorPreview: true, previewHttps: true }, isSecureContext: false },
  ]) {
    const context = createSyncContext(scenario);
    const transport = context.LeeLeeTrackerSync.createAuthenticationPreviewTransport('https://example.supabase.co', () => { throw new Error('CANARY'); });
    await assert.rejects(transport('https://example.supabase.co/rest/v1/rpc/llt_get_sensor_snapshot', { method: 'POST' }), /disabled/);
  }
  const context = createSyncContext({ buildMetadata: { environment: 'local-auth-preview', sensorPreview: true, previewHttps: true } });
  let session = { user: { id: 'owner' }, expires_at: Date.now() / 1000 + 3600 };
  let registeredFilter, eventCallback, statusCallback, events = 0;
  const raw = { auth: {}, channel: () => ({ on(_type, filter, callback) { registeredFilter = filter; eventCallback = callback; }, subscribe(callback) { statusCallback = callback; }, unsubscribe() {} }), removeChannel() {} };
  const client = context.LeeLeeTrackerSync.restrictAuthenticationPreviewClient(raw, () => session);
  const otherClient = context.LeeLeeTrackerSync.restrictAuthenticationPreviewClient(raw, () => session);
  const filter = { event: '*', schema: 'public', table: 'llt_sensor_contexts', filter: 'user_id=eq.owner' };
  const channel = client.channel('llt-sensor-owner').on('postgres_changes', filter, () => { events++; }).subscribe(() => { events++; });
  filter.table = 'records';
  assert.equal(registeredFilter.table, 'llt_sensor_contexts');
  assert.throws(() => otherClient.removeChannel(channel), /disabled/);
  eventCallback(); statusCallback('SUBSCRIBED');
  assert.equal(events, 2);
  session = null;
  eventCallback(); statusCallback('SUBSCRIBED');
  assert.equal(events, 2);
  channel.unsubscribe();
  assert.throws(() => client.removeChannel(channel), /disabled/);
});

function lowGlucoseTestRecord(overrides = {}) {
  return record({ type: 'Low Glucose', eventType: 'check-insulin', bloodSugar: 53,
    insulinUnits: null, administeredInsulinUnits: null, suggestedBaseUnits: null,
    suggestedCorrectionUnits: null, suggestedTotalUnits: null, insulinPlanId: null,
    insulinPlanSnapshot: null, doseCalculationStatus: 'not-applicable', mealCarbs: 15,
    lowGlucoseEpisode: { version: 1, thresholdSnapshot: { lowMgDl: 70 }, rechecks: [], closure: null, pendingRecheck: null }, ...overrides });
}

for (const [key, next] of [
  ['rechecks', [{ id: 'round', bloodSugar: 61, recordTimestamp: '2026-08-01T13:15:00Z', carbs: 15 }]],
  ['closure', { kind: 'ended-without-confirmed-recovery' }],
  ['pendingRecheck', { id: 'schedule', sourceRoundId: 'initial', dueAt: '2026-08-01T13:15:00Z' }],
  ['thresholdSnapshot', { lowMgDl: 80 }], ['version', 2],
]) test(`Low Glucose meaning fingerprint detects ${key} changes and ignores UI state`, () => {
  const context = createSyncContext(); const record = lowGlucoseTestRecord();
  const nextRecord = structuredClone(record); nextRecord.lowGlucoseEpisode[key] = next;
  assert.notEqual(context.LeeLeeTrackerSync.recordMeaningFingerprint(record), context.LeeLeeTrackerSync.recordMeaningFingerprint(nextRecord));
  assert.equal(context.LeeLeeTrackerSync.recordMeaningFingerprint(record), context.LeeLeeTrackerSync.recordMeaningFingerprint({ ...record, expanded: true, syncStatus: 'waiting' }));
});

test('Low Glucose hydration and serialization round trip preserve episode and non-insulin columns', () => {
  const context = createSyncContext(); const record = lowGlucoseTestRecord();
  record.lowGlucoseEpisode.pendingRecheck = { id: 'schedule', sourceRoundId: record.id, dueAt: '2026-08-01T13:15:00Z' };
  const remote = context.LeeLeeTrackerSync.sanitizeRecordForRemote(record, 'user-1');
  const hydrated = context.LeeLeeTrackerSync.recordFromRemote(remote);
  assert.deepEqual(hydrated.lowGlucoseEpisode, record.lowGlucoseEpisode);
  for (const key of ['insulin_units', 'administered_insulin_units', 'suggested_base_units', 'suggested_correction_units', 'suggested_total_units', 'insulin_plan_id', 'insulin_plan_snapshot']) assert.equal(remote[key], null);
  assert.equal(remote.dose_calculation_status, 'not-applicable');
});

test('Low Glucose guard rejection retains attempted update, preserves remote episode and avoids automatic retry', async () => {
  const base = lowGlucoseTestRecord();
  const remote = createSyncContext().LeeLeeTrackerSync.sanitizeRecordForRemote(base, 'user-1');
  const supabase = createMockSupabase([remote], { updateRecordRpcError: { code: '23514', message: 'LLT_LOW_GLUCOSE_WRITE_INCOMPATIBLE', details: 'PRIVATE_SYNTHETIC_DETAIL', constraint: 'lee_lee_records_low_glucose_write_guard' } });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  context.navigator.onLine = false;
  const store = createDocumentStore({ records: [base] }); const repository = context.LeeLeeTrackerSync.createRepository(store);
  await repository.initialize(); const attempted = { ...base, notes: 'retained edit' }; repository.queueUpsert(attempted, base);
  context.navigator.onLine = true; await repository.processQueue();
  const queue = repository.getSyncDiagnostics().queue;
  assert.equal(queue[0].lastErrorCategory, 'low-glucose-compatibility'); assert.equal(queue[0].state, 'needs-attention');
  assert.match(queue[0].lastErrorMessage, /latest compatible LLT/); assert.doesNotMatch(JSON.stringify(queue), /PRIVATE_SYNTHETIC_DETAIL|LLT_LOW_GLUCOSE_WRITE_INCOMPATIBLE/);
  const before = queue[0].retryCount; await repository.processQueue(); assert.equal(repository.getSyncDiagnostics().queue[0].retryCount, before);
  assert.deepEqual(supabase.client.rows[0].payload.lowGlucoseEpisode, base.lowGlucoseEpisode);
  assert.equal(JSON.parse(context.localStorage.getItem(repository.keys.queue))[0].payload.notes, 'retained edit');
});

test('two devices exchange initial episode, pending schedule, recheck and explicit closure using existing queue', async () => {
  const supabase = createMockSupabase();
  const createDevice = async () => {
    const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
    const store = createDocumentStore(); const repository = context.LeeLeeTrackerSync.createRepository(store);
    await repository.initialize(); return { context, store, repository };
  };
  const a = await createDevice(); const b = await createDevice(); const initial = lowGlucoseTestRecord();
  initial.lowGlucoseEpisode.pendingRecheck = { id: 'schedule', sourceRoundId: initial.id, dueAt: '2026-08-01T13:15:00Z' };
  a.context.navigator.onLine = false; a.repository.queueUpsert(initial); a.context.navigator.onLine = true; await a.repository.processQueue();
  await b.repository.syncNow(); const received = b.store.getDocument().records[0];
  assert.equal(received.lowGlucoseEpisode.pendingRecheck.id, 'schedule');
  const rechecked = structuredClone(received); rechecked.lowGlucoseEpisode.rechecks.push({ id: 'round-b', bloodSugar: 84, carbs: 0, recordTimestamp: '2026-08-01T13:15:00Z' }); rechecked.lowGlucoseEpisode.pendingRecheck = null;
  b.context.navigator.onLine = false; b.repository.queueUpsert(rechecked, received); b.context.navigator.onLine = true; await b.repository.processQueue();
  await a.repository.syncNow(); const receivedBack = a.store.getDocument().records[0];
  assert.equal(receivedBack.lowGlucoseEpisode.rechecks[0].id, 'round-b'); assert.equal(receivedBack.lowGlucoseEpisode.pendingRecheck, null);
  const closed = structuredClone(receivedBack); closed.lowGlucoseEpisode.closure = { kind: 'recovery-confirmed', recheckId: 'round-b' };
  a.context.navigator.onLine = false; a.repository.queueUpsert(closed, receivedBack); a.context.navigator.onLine = true; await a.repository.processQueue();
  await b.repository.syncNow(); assert.equal(b.store.getDocument().records[0].lowGlucoseEpisode.closure.recheckId, 'round-b');
});

for (const nullIdResponse of [false, true]) {
  test(`concurrent Low Glucose rechecks preserve both versions for review with ${nullIdResponse ? 'an RPC object with id: null' : 'a null RPC response'}`, async () => {
    const context = createSyncContext(); const base = lowGlucoseTestRecord();
    const authoritative = structuredClone(base); authoritative.version = 2; authoritative.lowGlucoseEpisode.rechecks.push({ id: 'other-device-round', bloodSugar: 61, carbs: 15, recordTimestamp: '2026-08-01T13:15:00Z' });
    const supabase = createMockSupabase([context.LeeLeeTrackerSync.sanitizeRecordForRemote(authoritative, 'user-1')]);
    const rpc = supabase.client.rpc;
    supabase.client.rpc = async (...args) => {
      const result = await rpc(...args);
      return nullIdResponse && args[0] === 'update_lee_lee_record_with_version' && result.data === null && !result.error
        ? { data: { id: null, version: null, payload: null }, error: null }
        : result;
    };
    const remoteBefore = JSON.stringify(supabase.client.rows[0]);
    const device = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } }); device.navigator.onLine = false;
    const repository = device.LeeLeeTrackerSync.createRepository(createDocumentStore({ records: [base] })); await repository.initialize();
    const local = structuredClone(base); local.lowGlucoseEpisode.rechecks.push({ id: 'local-round', bloodSugar: 84, carbs: 0, recordTimestamp: '2026-08-01T13:15:00Z' });
    const operation = repository.queueUpsert(local, base);
    device.navigator.onLine = true; await repository.processQueue();
    assert.equal(supabase.client.rows[0].payload.lowGlucoseEpisode.rechecks[0].id, 'other-device-round');
    const conflict = repository.getConflicts()[0]; assert.equal(conflict.localRecord.lowGlucoseEpisode.rechecks[0].id, 'local-round');
    assert.equal(conflict.sharedRecord.lowGlucoseEpisode.rechecks[0].id, 'other-device-round');
    assert.equal(repository.getConflicts().length, 1);
    assert.equal(JSON.stringify(conflict.localRecord), JSON.stringify(operation.payload));
    assert.equal(JSON.stringify(conflict.operation.payload), JSON.stringify(operation.payload));
    assert.equal(conflict.localRecord.version, base.version);
    assert.equal(conflict.sharedRecord.version, authoritative.version);
    assert.equal(JSON.stringify(supabase.client.rows[0]), remoteBefore);
    assert.equal(repository.getRecordQueueSnapshot().length, 0);
  });
}

test('same-device queued episode → pending reminder → recheck advances only its acknowledged predecessor version', async () => {
  const supabase = createMockSupabase();
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } }); context.navigator.onLine = false;
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore()); await repository.initialize();
  const initial = lowGlucoseTestRecord(); repository.queueUpsert(initial);
  const scheduled = structuredClone(initial); scheduled.lowGlucoseEpisode.pendingRecheck = { id: 'schedule' }; repository.queueUpsert(scheduled, initial);
  const rechecked = structuredClone(scheduled); rechecked.lowGlucoseEpisode.pendingRecheck = null; rechecked.lowGlucoseEpisode.rechecks.push({ id: 'round', bloodSugar: 61 }); repository.queueUpsert(rechecked, scheduled);
  context.navigator.onLine = true; await repository.processQueue();
  assert.equal(repository.getSyncStatus().pendingCount, 0); assert.equal(repository.getConflicts().length, 0);
  assert.equal(supabase.client.rows[0].version, 3); assert.equal(supabase.client.rows[0].payload.lowGlucoseEpisode.rechecks[0].id, 'round');
});

test('Low Glucose fingerprint tolerates JSONB key order while preserving typed values and array order', () => {
  const context = createSyncContext(); const left = lowGlucoseTestRecord(); const right = structuredClone(left);
  right.lowGlucoseEpisode = Object.fromEntries(Object.entries(right.lowGlucoseEpisode).reverse());
  const fingerprint = context.LeeLeeTrackerSync.recordMeaningFingerprint;
  assert.equal(fingerprint(left), fingerprint(right));
  right.lowGlucoseEpisode.version = '1'; assert.notEqual(fingerprint(left), fingerprint(right));
  right.lowGlucoseEpisode = null; assert.notEqual(fingerprint(left), fingerprint(right));
  const missing = { ...right }; delete missing.lowGlucoseEpisode; assert.notEqual(fingerprint(right), fingerprint(missing));
});


test('pending settings metadata exports independent allowlisted operations without state or network changes', async () => {
  const calls = [];
  const supabase = createMockSupabase();
  const originalRpc = supabase.client.rpc;
  supabase.client.rpc = (...args) => { calls.push(args); return originalRpc(...args); };
  const context = createSyncContext({ supabase });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const operation = {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'update-shared-settings', baseVersion: 31, state: 'pending', retryCount: 1, coalescedCount: 2,
    createdAt: '2026-10-19T17:03:49.130Z', lastAttemptAt: '2026-10-19T18:16:34Z', auditEvent: null,
    lastErrorCategory: 'validation', lastErrorCode: '23502',
    lastErrorMessage: 'null value in column "event_id" of relation "lee_lee_settings_audit" violates not-null constraint SENSITIVE_CANARY',
    payload: { patientName: 'SENSITIVE_CANARY', clinicalValue: 999, access_token: 'SENSITIVE_CANARY' },
    session: { user: 'SENSITIVE_CANARY' },
  };
  context.localStorage.setItem(repository.keys.sharedSettingsQueue, JSON.stringify([
    operation,
    { ...operation, id: '22222222-2222-4222-8222-222222222222', baseVersion: 32, retryCount: 3,
      auditEvent: { eventId: '33333333-3333-4333-8333-333333333333', previousSettings: { name: 'SENSITIVE_CANARY' } },
      lastErrorCategory: 'network', lastErrorCode: '', lastErrorMessage: 'SENSITIVE_CANARY' },
  ]));
  context.localStorage.setItem('unrelated-canary', 'SENSITIVE_CANARY');
  const before = context.localStorage.dump();
  context.localStorage.setItem = () => { throw new Error('Diagnostics attempted storage write'); };
  context.localStorage.removeItem = () => { throw new Error('Diagnostics attempted storage removal'); };
  context.fetch = () => { throw new Error('Diagnostics attempted fetch'); };
  const diagnostics = repository.getPendingSharedSettingsDiagnostics();
  assert.equal(diagnostics.schemaVersion, 1);
  assert.equal(diagnostics.processorActive, false);
  assert.equal(diagnostics.authenticatedSessionPresent, false);
  const [first, second] = diagnostics.operations;
  assert.equal(diagnostics.operations.length, 2);
  assert.equal(first.operationId, operation.id);
  assert.equal(second.operationId, '22222222-2222-4222-8222-222222222222');
  assert.equal(first.baseVersion, 31); assert.equal(second.baseVersion, 32);
  assert.equal(first.auditEventState, 'null'); assert.equal(first.auditEventId, null);
  assert.equal(second.auditEventState, 'present'); assert.equal(second.auditEventIdState, 'present');
  assert.equal(second.auditEventId, '33333333-3333-4333-8333-333333333333');
  assert.equal(first.lastFailureClassification, 'audit-event-id-required');
  assert.equal(first.lastErrorCode, '23502'); assert.equal(second.lastFailureClassification, 'network');
  assert.equal(first.createdAt, operation.createdAt);
  assert.equal(first.lastAttemptAt, '2026-10-19T18:16:34.000Z');
  assert.equal(first.state, 'pending'); assert.equal(second.retryCount, 3);
  assert.equal(first.coalescedCount, 2);
  assert.equal(first.nextRetryAt, null); assert.equal(first.retryEligibility, 'unavailable');
  assert.equal(first.acknowledgmentState, 'unavailable');
  assert.deepEqual(Object.keys(first), ['operationId', 'operationType', 'baseVersion', 'auditEventState',
    'auditEventIdState', 'auditEventId', 'lastErrorCategory', 'lastErrorCode', 'lastFailureStage', 'lastFailureClassification',
    'retryCount', 'coalescedCount', 'state', 'createdAt', 'lastAttemptAt', 'nextRetryAt', 'retryEligibility', 'acknowledgmentState']);
  assert.equal(JSON.stringify(diagnostics).includes('SENSITIVE_CANARY'), false);
  assert.deepEqual(context.localStorage.dump(), before);
  assert.equal(calls.length, 0);
  await Promise.resolve();
  assert.deepEqual(context.localStorage.dump(), before);
  assert.equal(calls.length, 0);
});

test('pending settings metadata sanitizes malformed fields and distinguishes missing/null/invalid audit IDs', () => {
  const context = createSyncContext();
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const base = { id: 'SENSITIVE_CANARY', type: 'SENSITIVE_CANARY', state: 'SENSITIVE_CANARY',
    baseVersion: 'SENSITIVE_CANARY', retryCount: -1, coalescedCount: Infinity,
    createdAt: 'SENSITIVE_CANARY', lastAttemptAt: 'SENSITIVE_CANARY',
    lastErrorCategory: 'SENSITIVE_CANARY', lastErrorCode: 'SENSITIVE_CANARY', lastErrorMessage: 'SENSITIVE_CANARY',
    lastFailureStage: 'SENSITIVE_CANARY', lastWriteRejected: 'SENSITIVE_CANARY' };
  context.localStorage.setItem(repository.keys.sharedSettingsQueue, JSON.stringify([
    base, { ...base, auditEvent: {} }, { ...base, auditEvent: { eventId: null } },
    { ...base, auditEvent: { eventId: 'SENSITIVE_CANARY' } }, { ...base, auditEvent: 'SENSITIVE_CANARY' },
    { ...base, lastErrorCode: '23502', lastErrorMessage: 'null value in column "different" of relation "other" violates not-null constraint' },
  ]));
  const result = repository.getPendingSharedSettingsDiagnostics();
  assert.equal(result.operations[0].auditEventState, 'missing');
  assert.equal(result.operations[1].auditEventIdState, 'missing');
  assert.equal(result.operations[2].auditEventIdState, 'null');
  assert.equal(result.operations[3].auditEventIdState, 'invalid');
  assert.equal(result.operations[4].auditEventState, 'invalid');
  assert.equal(result.operations[5].lastFailureClassification, 'other-constraint');
  for (const item of result.operations) {
    assert.equal(item.operationId, null); assert.equal(item.baseVersion, null); assert.equal(item.retryCount, null);
    assert.equal(item.createdAt, null); assert.equal(item.lastAttemptAt, null);
    assert.equal(item.lastFailureStage, 'unavailable');
    assert.equal(item.state, 'unavailable'); assert.equal(item.lastErrorCategory, 'unavailable');
  }
  assert.equal(JSON.stringify(result).includes('SENSITIVE_CANARY'), false);
});

test('pending settings metadata reads live processing state without starting a second RPC', async () => {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow({ version: 32 })] });
  const context = createSyncContext({ supabase, config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' } });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await repository.initialize();
  const deferred = createDeferred(); const started = createDeferred(); let calls = 0;
  supabase.client.rpc = () => { calls += 1; started.resolve(); return deferred.promise; };
  repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic clinic' });
  await started.promise;
  const before = context.localStorage.dump();
  const result = repository.getPendingSharedSettingsDiagnostics();
  assert.equal(result.processorActive, true);
  assert.equal(result.authenticatedSessionPresent, true);
  assert.equal(result.authoritativeVersion, 32);
  assert.ok(result.operations[0].lastAttemptAt);
  assert.equal(result.operations[0].acknowledgmentState, 'unavailable');
  assert.equal(calls, 1); assert.deepEqual(context.localStorage.dump(), before);
  deferred.resolve({ data: null, error: { code: '42501', message: 'synthetic rejection' } });
  await repository.processSharedSettingsQueue();
  assert.equal(repository.getPendingSharedSettingsDiagnostics().operations[0].lastErrorCode, '42501');
});


test('pending settings metadata classifies retained errors without exporting free-form messages', () => {
  const context = createSyncContext();
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  const cases = [
    ['authentication', 'PGRST301', 'SENSITIVE_CANARY', 'authentication'],
    ['authorization', '42501', 'SENSITIVE_CANARY', 'authorization'],
    ['remote', '', 'Invalid Shared Settings update response.', 'invalid-rpc-response'],
    ['remote', '23502', 'null value in column "event_id" of relation "unrelated_table" violates not-null constraint', 'other-constraint'],
    ['remote', '23502', 'column "event_id" of relation "lee_lee_settings_audit" SENSITIVE_CANARY', 'other-constraint'],
    ['remote', '400', 'SENSITIVE_CANARY', 'other-rejection'],
  ];
  context.localStorage.setItem(repository.keys.sharedSettingsQueue, JSON.stringify(cases.map(([category, code, message], index) => ({
    id: `synthetic-${index}`, lastErrorCategory: category, lastErrorCode: code, lastErrorMessage: message,
  }))));
  const result = repository.getPendingSharedSettingsDiagnostics();
  result.operations.forEach((operation, index) => {
    assert.equal(operation.lastFailureClassification, cases[index][3]);
    assert.equal(operation.lastErrorCode, cases[index][1] || null);
  });
  assert.equal(JSON.stringify(result).includes('SENSITIVE_CANARY'), false);
  context.localStorage.setItem(repository.keys.sharedSettingsQueue, JSON.stringify({ malformed: 'SENSITIVE_CANARY' }));
  assert.equal(repository.getPendingSharedSettingsDiagnostics().operations.length, 0);
});


const issue17Config = { url: 'https://example.supabase.co', publishableKey: 'publishable-key-for-browser-tests-123' };
async function issue17Fixture(options = {}, localStorage = createLocalStorage()) {
  const supabase = createMockSupabase([], { sharedSettingsRows: [remoteSharedSettingsRow({ version: 32 })], ...options });
  const context = createSyncContext({ supabase, config: issue17Config, localStorage });
  const repository = context.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await repository.initialize();
  return { supabase, context, repository, localStorage };
}
function issue17Queue(fixture) {
  return JSON.parse(fixture.localStorage.getItem(fixture.repository.keys.sharedSettingsQueue) || '[]');
}
function issue17SeedLegacy(fixture, overrides = {}) {
  const payload = { ...fixture.repository.getSharedSettings(), clinicName: 'Synthetic retained intent' };
  const operation = { id: randomUUID(), recordId: 'shared-settings', entityType: 'shared-settings', type: 'update-shared-settings',
    baseVersion: 32, payload, auditEvent: null, retryCount: 28, coalescedCount: 2, state: 'pending',
    createdAt: '2026-10-19T20:00:00.000Z', lastAttemptAt: '2026-10-19T20:30:00.000Z',
    lastErrorCategory: 'validation', lastErrorCode: '23502',
    lastErrorMessage: 'null value in column "event_id" of relation "lee_lee_settings_audit" violates not-null constraint', ...overrides };
  fixture.localStorage.setItem(fixture.repository.keys.sharedSettingsQueue, JSON.stringify([operation]));
  fixture.localStorage.setItem(fixture.repository.keys.sharedSettingsCache, JSON.stringify(payload));
  return operation;
}

test('Issue 17 unchanged save is a true no-op and cannot replace or retry a legacy intent', async () => {
  const fixture = await issue17Fixture(); const { repository, localStorage, supabase } = fixture;
  const before = localStorage.dump();
  assert.equal(repository.saveSharedSettings(repository.getSharedSettings()), null);
  await Promise.resolve();
  assert.deepEqual(localStorage.dump(), before); assert.equal(supabase.client.rpcCalls.length, 0);
  const legacy = issue17SeedLegacy(fixture);
  const pendingBefore = localStorage.dump();
  const result = repository.saveSharedSettings(repository.getSharedSettings());
  assert.equal(result.id, legacy.id); await Promise.resolve();
  assert.deepEqual(localStorage.dump(), pendingBefore); assert.equal(supabase.client.rpcCalls.length, 0);
});

test('Issue 17 meaningful fields outside the audited list still submit a valid stable event', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
  const base = repository.getSharedSettings();
  const operation = repository.saveSharedSettings({ ...base, insulinPlan: { ...base.insulinPlan, notes: 'Synthetic changed note' } });
  assert.match(operation.auditEvent.eventId, /^[0-9a-f-]{36}$/i);
  assert.equal(operation.auditEvent.changes.length, 0);
  await repository.processSharedSettingsQueue();
  assert.equal(supabase.client.rpcCalls[0].args.p_audit_event.event_id, operation.auditEvent.eventId);
  assert.equal(supabase.client.sharedSettingsRows[0].version, 33);
  assert.equal(repository.getSharedSettingsStatus().pendingCount, 0);
});

test('Issue 17 unsent coalescing retains one operation/event and original provenance with final intent', async () => {
  const fixture = await issue17Fixture(); const { repository, context, supabase } = fixture;
  context.navigator.onLine = false;
  const base = repository.getSharedSettings();
  const first = repository.saveSharedSettings({ ...base, clinicName: 'Synthetic first' });
  const second = repository.saveSharedSettings({ ...base, clinicName: 'Synthetic final', clinicPhone: '555-0101' });
  const queue = issue17Queue(fixture);
  assert.equal(queue.length, 1); assert.equal(second.id, first.id);
  assert.equal(second.auditEvent.eventId, first.auditEvent.eventId);
  assert.equal(second.auditEvent.clientCreatedAt, first.auditEvent.clientCreatedAt);
  assert.deepEqual(JSON.parse(JSON.stringify(second.auditEvent.previousSettings)), JSON.parse(JSON.stringify(first.auditEvent.previousSettings)));
  assert.equal(second.coalescedCount, 2); assert.equal(second.payload.clinicName, 'Synthetic final');
  assert.ok(second.auditEvent.changes.some(change => change.key === 'clinicName' && change.newValue === 'Synthetic final'));
  context.navigator.onLine = true; await repository.processSharedSettingsQueue();
  assert.equal(supabase.client.auditRows.length, 1); assert.equal(supabase.client.auditRows[0].event_id, first.auditEvent.eventId);
});

test('Issue 17 legacy null event is preserved independently of a later valid change and blocks successors', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase, localStorage } = fixture;
  const legacy = issue17SeedLegacy(fixture);
  const next = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic later intent' });
  await repository.processSharedSettingsQueue();
  const [retained, successor] = issue17Queue(fixture);
  assert.equal(retained.id, legacy.id); assert.equal(JSON.stringify(retained.payload), JSON.stringify(legacy.payload));
  assert.equal(retained.auditEvent, null); assert.equal(retained.retryCount, 28);
  assert.equal(retained.lastAttemptAt, legacy.lastAttemptAt); assert.equal(retained.state, 'needs-attention');
  assert.equal(successor.id, next.id); assert.match(successor.auditEvent.eventId, /^[0-9a-f-]{36}$/i);
  assert.equal(successor.payload.clinicName, 'Synthetic later intent'); assert.equal(supabase.client.rpcCalls.length, 0);
  const restart = createSyncContext({ localStorage, supabase, config: issue17Config });
  const afterRestart = restart.LeeLeeTrackerSync.createRepository(createDocumentStore());
  await afterRestart.initialize(); await afterRestart.processSharedSettingsQueue();
  assert.deepEqual(JSON.parse(localStorage.getItem(repository.keys.sharedSettingsQueue)), [retained, successor]);
  assert.equal(supabase.client.rpcCalls.length, 0); assert.equal(afterRestart.getSharedSettingsStatus().pendingCount, 2);
  assert.equal(afterRestart.getSharedSettingsStatus().state, 'needs-attention');
});

test('Issue 17 valid event with SQL 23502 becomes needs-attention and is not automatically retried', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase, localStorage } = fixture;
  const rpc = supabase.client.rpc;
  supabase.client.rpc = (...args) => { supabase.client.rpcCalls.push({ name: args[0], args: args[1] }); return Promise.resolve({ data: null, error: { code: '23502', message: 'SENSITIVE synthetic server error' } }); };
  const created = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic change' });
  await repository.processSharedSettingsQueue();
  const first = issue17Queue(fixture)[0];
  assert.equal(first.state, 'needs-attention'); assert.equal(first.retryCount, 1); assert.equal(first.lastErrorCode, '23502');
  assert.equal(first.auditEvent.eventId, created.auditEvent.eventId); assert.deepEqual(first.payload, JSON.parse(JSON.stringify(created.payload)));
  assert.equal(first.lastErrorMessage.includes('SENSITIVE'), false);
  await repository.processSharedSettingsQueue(); await repository.syncSharedSettings();
  assert.equal(supabase.client.rpcCalls.length, 1); assert.equal(issue17Queue(fixture)[0].retryCount, 1);
  supabase.client.rpc = rpc;
  const context = createSyncContext({ localStorage, supabase, config: issue17Config });
  const restarted = context.LeeLeeTrackerSync.createRepository(createDocumentStore()); await restarted.initialize();
  assert.equal(issue17Queue(fixture)[0].id, created.id); assert.equal(supabase.client.rpcCalls.length, 1);
});

test('Issue 17 transient network retries survive restart with the original event and expected version', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase, localStorage } = fixture;
  const rpc = supabase.client.rpc; let failed = false;
  supabase.client.rpc = (...args) => {
    if (!failed) { failed = true; supabase.client.rpcCalls.push({ name: args[0], args: args[1] }); return Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }); }
    return rpc(...args);
  };
  const created = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic network retry' });
  await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture)[0].state, 'pending'); assert.equal(issue17Queue(fixture)[0].lastErrorCategory, 'network');
  const context = createSyncContext({ localStorage, supabase, config: issue17Config });
  const restarted = context.LeeLeeTrackerSync.createRepository(createDocumentStore()); await restarted.initialize();
  assert.equal(restarted.getSharedSettingsStatus().pendingCount, 0);
  assert.deepEqual(supabase.client.rpcCalls.map(call => call.args.p_audit_event.event_id), [created.auditEvent.eventId, created.auditEvent.eventId]);
  assert.deepEqual(supabase.client.rpcCalls.map(call => call.args.p_expected_version), [32, 32]);
  assert.equal(supabase.client.auditRows.length, 1);
});

test('Issue 17 other SQL failures are not all made permanent', async () => {
  const fixture = await issue17Fixture({ updateSharedSettingsRpcError: { code: '40001', message: 'serialization retry' } });
  fixture.repository.saveSharedSettings({ ...fixture.repository.getSharedSettings(), clinicName: 'Synthetic serializable retry' });
  await fixture.repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture)[0].state, 'pending');
  await fixture.repository.processSharedSettingsQueue(); assert.equal(issue17Queue(fixture)[0].retryCount, 2);
});

test('Issue 17 invalid audit UUID and invalid expected version are blocked before RPC', async () => {
  for (const overrides of [{ auditEvent: { eventId: 'invalid synthetic ID' }, lastErrorCode: '' },
    { auditEvent: { eventId: randomUUID() }, baseVersion: -1, lastErrorCode: '' }]) {
    const fixture = await issue17Fixture(); const legacy = issue17SeedLegacy(fixture, overrides);
    await fixture.repository.processSharedSettingsQueue();
    assert.equal(issue17Queue(fixture)[0].state, 'needs-attention');
    assert.equal(JSON.stringify(issue17Queue(fixture)[0].payload), JSON.stringify(legacy.payload));
    assert.equal(fixture.supabase.client.rpcCalls.length, 0);
  }
});

test('Issue 17 response loss cannot silently acknowledge equal values or duplicate the accepted event', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
  const rpc = supabase.client.rpc; let lose = true;
  supabase.client.rpc = async (...args) => { const result = await rpc(...args); if (lose) { lose = false; throw new Error('Network connection interrupted after acceptance'); } return result; };
  const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic accepted intent' });
  await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture)[0].id, operation.id);
  assert.equal(supabase.client.auditRows.length, 1); assert.equal(supabase.client.sharedSettingsRows[0].version, 33);
  await repository.processSharedSettingsQueue();
  const conflict = repository.getConflicts()[0];
  assert.equal(conflict.operation.id, operation.id); assert.equal(conflict.operation.auditEvent.eventId, operation.auditEvent.eventId);
  assert.equal(repository.cleanupIdenticalConflicts(), 0); assert.equal(repository.getSharedSettingsStatus().conflictCount, 1);
  assert.equal(supabase.client.auditRows.length, 1); assert.equal(supabase.client.sharedSettingsRows[0].version, 33);
});

test('Issue 17 a mismatched acknowledgment never clears the pending operation', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
  const rpc = supabase.client.rpc;
  supabase.client.rpc = async (...args) => { const result = await rpc(...args); return { ...result, data: { ...result.data, eventId: randomUUID() } }; };
  const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic response mismatch' });
  await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture)[0].id, operation.id);
  assert.equal(repository.getPendingSharedSettingsDiagnostics().operations[0].lastFailureClassification, 'invalid-rpc-response');
  assert.equal(repository.getSettingsAuditHistory().some(event => event.status === 'Accepted'), false);
});

// Test-only rehearsal of the documented, separately approved operator procedure.
// No application recovery API or automatic repair is introduced by these fixtures.
function prepareIssue17SyntheticRecovery(fixture, legacy) {
  const remote = fixture.supabase.client.sharedSettingsRows[0];
  if (remote.version !== legacy.baseVersion) return null;
  const candidate = { ...legacy, state: 'pending', lastErrorCategory: '', lastErrorCode: '', lastErrorMessage: '',
    auditEvent: { eventId: randomUUID(), clientCreatedAt: '2026-10-19T21:00:00.000Z', versionBefore: remote.version,
      changes: [], previousSettings: fixture.context.LeeLeeTrackerSync.sharedSettingsFromRemote(remote),
      changeNote: 'Synthetic explicit recovery approval; original save provenance unknown' } };
  fixture.localStorage.setItem(fixture.repository.keys.sharedSettingsQueue, JSON.stringify([candidate]));
  return candidate;
}

test('Issue 17 explicit synthetic recovery is durable, preserves original intent and acknowledges exactly once', async () => {
  const fixture = await issue17Fixture(); const legacy = issue17SeedLegacy(fixture);
  await fixture.repository.processSharedSettingsQueue();
  const originalPayload = JSON.stringify(legacy.payload);
  const prepared = prepareIssue17SyntheticRecovery(fixture, legacy);
  assert.equal(prepared.id, legacy.id); assert.equal(JSON.stringify(prepared.payload), originalPayload);
  const stableId = prepared.auditEvent.eventId;
  const context = createSyncContext({ localStorage: fixture.localStorage, supabase: fixture.supabase, config: issue17Config });
  const restarted = context.LeeLeeTrackerSync.createRepository(createDocumentStore()); await restarted.initialize();
  assert.equal(restarted.getSharedSettingsStatus().pendingCount, 0); assert.equal(restarted.getSharedSettingsStatus().conflictCount, 0);
  assert.equal(fixture.supabase.client.auditRows.filter(event => event.event_id === stableId).length, 1);
  await restarted.processSharedSettingsQueue(); await restarted.syncSharedSettings();
  assert.equal(fixture.supabase.client.auditRows.length, 1); assert.equal(fixture.supabase.client.sharedSettingsRows[0].version, 33);
  assert.equal(restarted.getSharedSettings().clinicName, legacy.payload.clinicName);
  assert.equal(restarted.getLatestFetchedSharedSettings().settings.version, 33);
});

test('Issue 17 synthetic recovery stops when authority changes, including a race after preparation', async () => {
  const fixture = await issue17Fixture(); const legacy = issue17SeedLegacy(fixture);
  const before = JSON.stringify(issue17Queue(fixture));
  fixture.supabase.client.sharedSettingsRows[0].version = 33;
  assert.equal(prepareIssue17SyntheticRecovery(fixture, legacy), null);
  assert.equal(JSON.stringify(issue17Queue(fixture)), before);
  fixture.supabase.client.sharedSettingsRows[0].version = 32;
  const prepared = prepareIssue17SyntheticRecovery(fixture, legacy);
  fixture.supabase.client.sharedSettingsRows[0].version = 33;
  fixture.supabase.client.sharedSettingsRows[0].clinic_name = 'Synthetic newer server setting';
  await fixture.repository.processSharedSettingsQueue();
  assert.equal(fixture.supabase.client.auditRows.length, 0);
  assert.equal(fixture.supabase.client.sharedSettingsRows[0].clinic_name, 'Synthetic newer server setting');
  assert.equal(fixture.repository.getConflicts()[0].operation.id, legacy.id);
  assert.equal(fixture.repository.getConflicts()[0].operation.auditEvent.eventId, prepared.auditEvent.eventId);
  assert.equal(JSON.stringify(fixture.repository.getConflicts()[0].operation.payload), JSON.stringify(legacy.payload));
});


test('Issue 17 a recorded audit identity cannot be reused for a changed legacy payload', async () => {
  const fixture = await issue17Fixture(); const eventId = randomUUID();
  fixture.supabase.client.auditRows.push({ event_id: eventId, authorized_user_id: 'user-1', status: 'Accepted', version_before: 31, version_after: 32 });
  const legacy = issue17SeedLegacy(fixture, { auditEvent: { eventId }, retryCount: 0, lastAttemptAt: '', lastErrorCode: '' });
  await fixture.repository.processSharedSettingsQueue();
  assert.equal(fixture.supabase.client.rpcCalls.length, 0);
  assert.equal(fixture.supabase.client.sharedSettingsRows[0].version, 32);
  assert.equal(fixture.repository.getConflicts()[0].operation.id, legacy.id);
  assert.equal(fixture.repository.getSharedSettingsStatus().conflictCount, 1);
});

test('Issue 17 acknowledgment cannot rebase an unrelated or invalid successor', async () => {
  const fixture = await issue17Fixture(); const { repository, context, localStorage, supabase } = fixture;
  context.navigator.onLine = false;
  const first = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic accepted predecessor' });
  const unrelated = { ...first, id: randomUUID(), auditEvent: null, payload: { ...first.payload, clinicName: 'Synthetic unrelated legacy' }, baseVersion: 7 };
  localStorage.setItem(repository.keys.sharedSettingsQueue, JSON.stringify([first, unrelated]));
  context.navigator.onLine = true; await repository.processSharedSettingsQueue();
  const retained = issue17Queue(fixture)[0];
  assert.equal(retained.id, unrelated.id); assert.equal(retained.baseVersion, 7);
  assert.equal(JSON.stringify(retained.payload), JSON.stringify(unrelated.payload));
  assert.equal(supabase.client.rpcCalls.length, 1); assert.equal(retained.state, 'needs-attention');
});


test('Issue 17 a divergent cache does not turn an explicit save into a false no-op', async () => {
  const fixture = await issue17Fixture(); const baseline = fixture.repository.getSharedSettings();
  const legacy = issue17SeedLegacy(fixture);
  fixture.localStorage.setItem(fixture.repository.keys.sharedSettingsCache, JSON.stringify(baseline));
  const explicit = fixture.repository.saveSharedSettings(baseline);
  await fixture.repository.processSharedSettingsQueue();
  const queue = issue17Queue(fixture);
  assert.equal(queue.length, 2); assert.equal(queue[0].id, legacy.id);
  assert.equal(JSON.stringify(queue[0].payload), JSON.stringify(legacy.payload));
  assert.equal(queue[1].id, explicit.id); assert.equal(queue[1].payload.clinicName, baseline.clinicName);
  assert.ok(queue[1].auditEvent.eventId); assert.equal(fixture.supabase.client.rpcCalls.length, 0);
});

test('Issue 17 a claimed acceptance with inconsistent version provenance remains pending', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
  const rpc = supabase.client.rpc;
  supabase.client.rpc = async (...args) => { const result = await rpc(...args); return { ...result, data: { ...result.data, versionBefore: 7 } }; };
  const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic provenance mismatch' });
  await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture)[0].id, operation.id);
  assert.equal(repository.getSettingsAuditHistory().some(event => event.status === 'Accepted'), false);
});


test('Issue 17 failed audit lookup preserves intent and cannot submit before event identity is checked', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
  const from = supabase.client.from;
  supabase.client.from = function(table) {
    const builder = from.call(this, table);
    if (table === 'lee_lee_settings_audit') builder.maybeSingle = async () => ({ data: null, error: { message: 'Failed to fetch audit identity' } });
    return builder;
  };
  const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic guarded lookup' });
  await repository.processSharedSettingsQueue();
  assert.equal(supabase.client.rpcCalls.length, 0); assert.equal(issue17Queue(fixture)[0].id, operation.id);
  assert.equal(issue17Queue(fixture)[0].state, 'pending'); assert.equal(issue17Queue(fixture)[0].lastErrorCategory, 'network');
  supabase.client.from = from; await repository.processSharedSettingsQueue();
  assert.equal(repository.getSharedSettingsStatus().pendingCount, 0); assert.equal(supabase.client.auditRows.length, 1);
});


test('Issue 17 coalescing does not misattribute edits made under a different audit actor', async () => {
  const fixture = await issue17Fixture(); const { repository, context, supabase } = fixture;
  context.navigator.onLine = false; repository.setDeviceIdentity('Rolando');
  const first = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic first actor' });
  repository.setDeviceIdentity('Emily');
  const second = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic second actor' });
  assert.notEqual(first.id, second.id); assert.notEqual(first.auditEvent.eventId, second.auditEvent.eventId);
  assert.equal(issue17Queue(fixture).length, 2);
  assert.equal(issue17Queue(fixture)[0].auditEvent.displayName, 'Rolando');
  assert.equal(issue17Queue(fixture)[1].auditEvent.displayName, 'Emily');
  context.navigator.onLine = true; await repository.processSharedSettingsQueue();
  assert.equal(supabase.client.auditRows.length, 2); assert.equal(repository.getSharedSettingsStatus().pendingCount, 0);
});

test('Issue 17 an old event without attempt metadata is not assumed safe to coalesce', async () => {
  const fixture = await issue17Fixture(); const { repository, context } = fixture;
  context.navigator.onLine = false;
  const original = issue17SeedLegacy(fixture, { auditEvent: { eventId: randomUUID(), previousSettings: repository.getSharedSettings() },
    lastAttemptAt: undefined, retryCount: 0, lastErrorCode: '' });
  const next = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic new independent intent' });
  const queue = issue17Queue(fixture);
  assert.equal(queue.length, 2); assert.equal(queue[0].id, original.id);
  assert.equal(JSON.stringify(queue[0].payload), JSON.stringify(original.payload));
  assert.notEqual(next.auditEvent.eventId, original.auditEvent.eventId);
});


for (const code of ['40001', '23502']) {
  test(`Issue 17 D.1 audit READ ${code} preserves retry eligibility and identity through recovery`, async () => {
    const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
    const from = supabase.client.from;
    supabase.client.from = function(table) {
      const builder = from.call(this, table);
      if (table === 'lee_lee_settings_audit') builder.maybeSingle = async () => ({ data: null, error: { code, message: 'Synthetic read failure' } });
      return builder;
    };
    const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic read recovery' });
    await repository.processSharedSettingsQueue();
    await repository.processSharedSettingsQueue();
    const pending = issue17Queue(fixture)[0];
    assert.equal(pending.state, 'pending'); assert.equal(pending.lastFailureStage, 'audit-lookup');
    assert.equal(pending.lastWriteRejected, false); assert.equal(supabase.client.rpcCalls.length, 0);
    assert.equal(pending.id, operation.id); assert.equal(pending.auditEvent.eventId, operation.auditEvent.eventId);
    assert.equal(JSON.stringify(pending.payload), JSON.stringify(operation.payload));
    assert.equal(repository.getPendingSharedSettingsDiagnostics().operations[0].lastFailureClassification, 'audit-lookup-failed');
    assert.notEqual(repository.getSharedSettingsStatus().state, 'needs-attention');
    supabase.client.from = from; await repository.processSharedSettingsQueue();
    await repository.processSharedSettingsQueue();
    assert.equal(issue17Queue(fixture).length, 0); assert.equal(supabase.client.auditRows.length, 1);
    assert.equal(supabase.client.rpcCalls[0].args.p_audit_event.event_id, operation.auditEvent.eventId);
  });
}

test('Issue 17 D.1 thrown WRITE 23502 has unknown outcome and cannot permanently block intent', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase } = fixture;
  const rpc = supabase.client.rpc;
  supabase.client.rpc = async () => { throw { code: '23502', message: 'Synthetic interrupted RPC' }; };
  const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic unknown outcome' });
  await repository.processSharedSettingsQueue();
  const pending = issue17Queue(fixture)[0];
  assert.equal(pending.state, 'pending'); assert.equal(pending.lastWriteRejected, false);
  assert.equal(pending.auditEvent.eventId, operation.auditEvent.eventId);
  assert.equal(repository.getPendingSharedSettingsDiagnostics().operations[0].lastFailureClassification, 'write-outcome-unknown');
  supabase.client.rpc = rpc; await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture).length, 0); assert.equal(supabase.client.auditRows.length, 1);
});

test('Issue 17 D.1 returned WRITE 23502 remains permanently blocked with confirmed rejection evidence', async () => {
  const fixture = await issue17Fixture({ updateSharedSettingsRpcError: { code: '23502', message: 'Synthetic write constraint' } });
  fixture.repository.saveSharedSettings({ ...fixture.repository.getSharedSettings(), clinicName: 'Synthetic rejected write' });
  await fixture.repository.processSharedSettingsQueue();
  const pending = issue17Queue(fixture)[0];
  assert.equal(pending.state, 'needs-attention'); assert.equal(pending.lastFailureStage, 'write-rpc');
  assert.equal(pending.lastWriteRejected, true);
  await fixture.repository.processSharedSettingsQueue();
  assert.equal(fixture.supabase.client.rpcCalls.length, 1); assert.equal(issue17Queue(fixture)[0].id, pending.id);
});


test('Issue 17 D.1 post-write acknowledgment failure is not a write rejection and cannot replay acceptance', async () => {
  const fixture = await issue17Fixture(); const { repository, supabase, localStorage } = fixture;
  const setItem = localStorage.setItem;
  let fail = true;
  localStorage.setItem = function(key, value) {
    if (fail && key === 'lando-world:lee-lees-tracker:settings-audit-cache:v1') {
      fail = false; throw { code: '23502', message: 'Synthetic local acknowledgment failure' };
    }
    return setItem.call(this, key, value);
  };
  const operation = repository.saveSharedSettings({ ...repository.getSharedSettings(), clinicName: 'Synthetic accepted uncertain receipt' });
  await repository.processSharedSettingsQueue();
  const pending = issue17Queue(fixture)[0];
  assert.equal(pending.id, operation.id); assert.equal(pending.auditEvent.eventId, operation.auditEvent.eventId);
  assert.equal(pending.state, 'pending'); assert.equal(pending.lastFailureStage, 'acknowledgment');
  assert.equal(pending.lastWriteRejected, false);
  assert.equal(repository.getPendingSharedSettingsDiagnostics().operations[0].lastFailureClassification, 'acknowledgment-uncertain');
  assert.equal(supabase.client.auditRows.length, 1);
  await repository.processSharedSettingsQueue();
  assert.equal(supabase.client.rpcCalls.length, 1); assert.equal(supabase.client.auditRows.length, 1);
  assert.equal(repository.getConflicts()[0].operation.id, operation.id);
  assert.equal(repository.getSharedSettingsStatus().conflictCount, 1);
});


async function issue17RecoverableFixture() {
  const fixture = await issue17Fixture();
  fixture.repository.setDeviceIdentity('Rolando');
  const legacy = issue17SeedLegacy(fixture, { payload: fixture.repository.getSharedSettings() });
  fixture.localStorage.setItem(fixture.repository.keys.sharedSettingsCache, JSON.stringify(legacy.payload));
  await fixture.repository.processSharedSettingsQueue();
  return { ...fixture, legacy: issue17Queue(fixture)[0] };
}

test('Issue 17 actual recovery API backs up exact intent before one accepted write, preserving other local data', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, supabase, localStorage, legacy } = fixture;
  localStorage.setItem('synthetic-records', JSON.stringify([{ id: 'existing', bloodSugar: 123, mealCarbs: 41, administeredInsulinUnits: 3 }]));
  const beforeRecords = localStorage.getItem('synthetic-records'); const rpc = supabase.client.rpc;
  let backup;
  supabase.client.rpc = async (...args) => {
    backup = JSON.parse(localStorage.getItem(`${repository.keys.sharedSettingsQueue}:recovery:${legacy.id}`));
    assert.equal(JSON.stringify(backup.operation), JSON.stringify(legacy));
    assert.equal(backup.candidate.auditEvent.eventId, args[1].p_audit_event.event_id);
    assert.equal(issue17Queue(fixture)[0].auditEvent.eventId, backup.candidate.auditEvent.eventId);
    return rpc(...args);
  };
  const result = await repository.recoverInvalidSharedSettingsOperation();
  assert.equal(result.ok, true, result.reason); assert.equal(issue17Queue(fixture).length, 0);
  assert.equal(backup.candidate.id, legacy.id); assert.equal(JSON.stringify(backup.candidate.payload), JSON.stringify(legacy.payload));
  assert.match(backup.candidate.auditEvent.changeNote, /original save actor and time are unknown/);
  assert.equal(localStorage.getItem('synthetic-records'), beforeRecords);
  assert.equal(supabase.client.auditRows.length, 1); assert.equal(repository.getLatestFetchedSharedSettings().settings.version, 33);
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
  assert.equal(supabase.client.auditRows.length, 1);
});

for (const condition of ['values', 'version', 'read', 'backup-write', 'backup-readback']) {
  test(`Issue 17 actual recovery refuses ${condition} failure without losing original intent`, async () => {
    const fixture = await issue17RecoverableFixture(); const { repository, supabase, localStorage } = fixture;
    const before = JSON.stringify(issue17Queue(fixture));
    if (condition === 'values') { supabase.client.sharedSettingsRows[0].clinic_name = 'Synthetic different authority';
      supabase.client.sharedSettingsRows[0].payload.patientClinic.clinicName = 'Synthetic different authority'; }
    if (condition === 'version') supabase.client.sharedSettingsRows[0].version = 33;
    if (condition === 'read') {
      const from = supabase.client.from;
      supabase.client.from = function(table) { const builder = from.call(this, table);
        if (table === 'lee_lee_shared_settings') builder.maybeSingle = async () => ({ data: null, error: { code: '40001', message: 'Synthetic authority read error' } });
        return builder;
      };
    }
    if (condition === 'backup-write' || condition === 'backup-readback') {
      const setItem = localStorage.setItem;
      localStorage.setItem = function(key, value) {
        if (key.includes(':recovery:')) { if (condition === 'backup-write') throw new Error('Synthetic full storage'); else return; }
        return setItem.call(this, key, value);
      };
    }
    assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
    assert.equal(JSON.stringify(issue17Queue(fixture)), before); assert.equal(supabase.client.rpcCalls.length, 0);
    assert.equal(supabase.client.auditRows.length, 0);
  });
}

test('Issue 17 actual recovery reuses saved identity when interrupted before queue preparation', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, localStorage, legacy, supabase } = fixture;
  const setItem = localStorage.setItem; let fail = true;
  localStorage.setItem = function(key, value) { if (key === repository.keys.sharedSettingsQueue && fail) { fail = false; throw new Error('Synthetic queue interruption'); } return setItem.call(this, key, value); };
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
  const backup = JSON.parse(localStorage.getItem(`${repository.keys.sharedSettingsQueue}:recovery:${legacy.id}`));
  assert.equal(issue17Queue(fixture)[0].auditEvent, null);
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, true);
  assert.equal(supabase.client.auditRows[0].event_id, backup.candidate.auditEvent.eventId);
});

test('Issue 17 actual recovery survives restart after transient failure with one stable event', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, supabase, localStorage } = fixture;
  const rpc = supabase.client.rpc; supabase.client.rpc = async () => ({ data: null, error: { message: 'Failed to fetch' } });
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
  const pending = issue17Queue(fixture)[0]; assert.ok(pending.recovery);
  supabase.client.rpc = rpc;
  const context = createSyncContext({ localStorage, supabase, config: issue17Config });
  const restarted = context.LeeLeeTrackerSync.createRepository(createDocumentStore()); await restarted.initialize();
  assert.equal(restarted.getSharedSettingsStatus().pendingCount, 0);
  assert.equal(supabase.client.auditRows.length, 1); assert.equal(supabase.client.auditRows[0].event_id, pending.auditEvent.eventId);
});

test('Issue 17 actual recovery reconciles interrupted acceptance without replay or duplicate audit', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, supabase } = fixture;
  const rpc = supabase.client.rpc;
  supabase.client.rpc = async (...args) => { await rpc(...args); throw new Error('Synthetic response lost after acceptance'); };
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
  const pending = issue17Queue(fixture)[0]; assert.equal(pending.state, 'pending');
  supabase.client.rpc = rpc; await repository.processSharedSettingsQueue(); await repository.syncSharedSettings();
  assert.equal(repository.getSharedSettingsStatus().pendingCount, 0); assert.equal(repository.getSharedSettingsStatus().conflictCount, 0);
  assert.equal(supabase.client.rpcCalls.length, 1); assert.equal(supabase.client.auditRows.length, 1);
  assert.equal(supabase.client.auditRows[0].event_id, pending.auditEvent.eventId);
});

test('Issue 17 actual recovery preserves conflict if authority changes after preparation', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, supabase, legacy } = fixture;
  const rpc = supabase.client.rpc;
  supabase.client.rpc = async (...args) => { supabase.client.sharedSettingsRows[0].version = 33;
    supabase.client.sharedSettingsRows[0].clinic_name = 'Synthetic concurrent authoritative change';
    supabase.client.sharedSettingsRows[0].payload.patientClinic.clinicName = 'Synthetic concurrent authoritative change'; return rpc(...args); };
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
  const conflict = repository.getConflicts()[0]; assert.equal(conflict.operation.id, legacy.id);
  assert.equal(JSON.stringify(conflict.operation.payload), JSON.stringify(legacy.payload));
  assert.equal(conflict.sharedRecord.clinicName, 'Synthetic concurrent authoritative change');
  assert.equal(supabase.client.auditRows.length, 0);
});

test('Issue 17 recovery cannot submit with a missing private backup', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, supabase, localStorage } = fixture;
  const rpc = supabase.client.rpc; supabase.client.rpc = async () => ({ data: null, error: { message: 'Failed to fetch' } });
  await repository.recoverInvalidSharedSettingsOperation();
  const pending = issue17Queue(fixture)[0]; localStorage.removeItem(pending.recovery.backupKey);
  supabase.client.rpc = rpc; await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture)[0].state, 'needs-attention'); assert.equal(supabase.client.auditRows.length, 0);
});

test('Issue 17 recovery refuses corrupted backup and preserves blocked original for private review', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, localStorage, legacy, supabase } = fixture;
  const before = JSON.stringify(issue17Queue(fixture));
  localStorage.setItem(`${repository.keys.sharedSettingsQueue}:recovery:${legacy.id}`, '{invalid');
  assert.equal((await repository.recoverInvalidSharedSettingsOperation()).ok, false);
  assert.equal(JSON.stringify(issue17Queue(fixture)), before); assert.equal(supabase.client.rpcCalls.length, 0);
});

test('Issue 17 recovery cannot acknowledge accepted write when fresh authority read fails', async () => {
  const fixture = await issue17RecoverableFixture(); const { repository, supabase } = fixture;
  const rpc = supabase.client.rpc; const from = supabase.client.from; let accepted = false;
  supabase.client.rpc = async (...args) => { const result = await rpc(...args); accepted = true; return result; };
  supabase.client.from = function(table) { const builder = from.call(this, table);
    if (table === 'lee_lee_shared_settings' && accepted) builder.maybeSingle = async () => ({ data: null, error: { code: '23502', message: 'Synthetic post-write read failure' } });
    return builder;
  };
  await assert.rejects(() => repository.recoverInvalidSharedSettingsOperation());
  const pending = issue17Queue(fixture)[0];
  assert.equal(pending.state, 'pending'); assert.equal(pending.lastFailureStage, 'reconciliation');
  assert.equal(pending.lastWriteRejected, false); assert.equal(supabase.client.auditRows.length, 1);
  supabase.client.from = from; await repository.processSharedSettingsQueue();
  assert.equal(issue17Queue(fixture).length, 0); assert.equal(supabase.client.rpcCalls.length, 1);
});
