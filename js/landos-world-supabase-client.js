(() => {
  // The one shared Supabase client for Lando's World.
  //
  // Lee-Lee's Tracker (LLT) and Violet Dineros Family Sharing (LWVD) use the
  // same Supabase project and the same shared family account/session, so they
  // must share a single client instance: two createClient calls on the same
  // storage key risk refresh-token rotation races. Every app gets its client
  // from here; nobody instantiates a second one.
  //
  // Fail-closed rules:
  // - local-device development and unconfigured builds get no client (null).
  // - In the local-auth-preview environment this module refuses to create an
  //   unrestricted client: the caller must supply its restricted
  //   fetchTransport (LLT's authentication-preview transport), otherwise
  //   ensureClient throws and no client is created.

  const CONFIG_GLOBAL = 'LEE_LEE_TRACKER_SUPABASE_CONFIG';

  // The in-flight/resolved creation promise. Cached synchronously so
  // concurrent callers share one createClient; cleared on rejection so a
  // later call can retry.
  let clientPromise = null;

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

  async function createClientOnce(config, fetchTransport) {
    const createClient = globalThis.supabase?.createClient
      || globalThis.createClient
      || (await import('./vendor/supabase-js.esm.js')).createClient;
    return createClient(config.url, config.publishableKey, {
      ...(fetchTransport ? { global: { fetch: fetchTransport } } : {}),
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  async function ensureClient(options = {}) {
    if (globalThis.LandoWorldBuildMetadata?.environment === 'local-device') return null;
    const config = getConfig();
    if (!config.configured) return null;
    const fetchTransport = typeof options?.fetchTransport === 'function' ? options.fetchTransport : null;
    if (globalThis.LandoWorldBuildMetadata?.environment === 'local-auth-preview' && !fetchTransport) {
      throw new Error('Production data access disabled.');
    }
    if (!clientPromise) {
      clientPromise = createClientOnce(config, fetchTransport).catch((error) => {
        clientPromise = null;
        throw error;
      });
    }
    return clientPromise;
  }

  globalThis.LandoSupabaseClient = { getConfig, ensureClient };
})();
