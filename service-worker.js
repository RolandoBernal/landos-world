const SW_VERSION = '__LANDOS_BUILD_SHA__';
const BUILD_METADATA = Object.freeze({
  releaseVersion: '__LANDOS_RELEASE_VERSION__',
  commit: '__LANDOS_BUILD_SHORT_SHA__',
  commitFull: '__LANDOS_BUILD_SHA__',
  shortCommit: '__LANDOS_BUILD_SHORT_SHA__',
  builtAt: '__LANDOS_BUILT_AT__',
  deploymentRun: '__LANDOS_DEPLOYMENT_RUN__',
});
const APP_CACHE = `landos-world-app-${SW_VERSION}`;
const RUNTIME_CACHE = `landos-world-runtime-${SW_VERSION}`;
const WEATHER_CACHE = `landos-world-weather-${SW_VERSION}`;
const IMAGE_CACHE = `landos-world-images-${SW_VERSION}`;
const FONT_CACHE = `landos-world-fonts-${SW_VERSION}`;
const CACHE_PREFIX = 'landos-world-';
const CACHE_METADATA_URL = './__landos-world-cache-metadata.json';

const PRECACHE_URLS = [
  './',
  './index.html',
  './index-digital-clock.html',
  './manifest.webmanifest',
  './favicon-landos-world.svg',
  './favicon.svg',
  './clock-favicon.svg',
  './apple-touch-icon-landos-world-v2.png',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './css/app-themes.css',
  './css/status-scrim.css',
  './js/status-scrim.js',
  './css/digital-clock.css',
  './css/weather-app.css',
  './css/lee-lee-diabetes.css',
  './css/sprints.css',
  './css/violet-futbol-game-tracker.css',
  './css/road-bike-checklist.css',
  './css/maintenance-total.css',
  './css/workout-tracker.css',
  './css/tire-pressure-calculator.css',
  './css/levi-school-agenda.css',
  './violet-dineros/index.html',
  './violet-dineros/styles.css',
  './js/theme-manager.js',
  './js/launcher-preferences.js',
  './js/landos-world-export.js',
  './js/landos-world-build-metadata.js',
  './js/pwa-manager.js',
  './js/weather-service.js',
  './js/weather-app.js',
  './js/lee-lees-tracker-config.js',
  './js/landos-world-supabase-client.js',
  './js/lee-lees-tracker-sync.js',
  './js/vendor/supabase-js.esm.js',
  './js/lee-lee-pre-meal-timer.js',
  './js/lee-lee-dexcom-sensor.js',
  './js/lee-lee-deadline-alerts.js',
  './js/lee-lee-sensor-sync.js',
  './js/lee-lee-sensor-ui.js',

  './js/lee-lee-carb-calculator.js',
  './js/lee-lee-diabetes-tracker.js',
  './js/sprints-app.js',
  './js/violet-futbol-game-tracker.js',
  './js/road-bike-checklist.js',
  './js/maintenance-total-v2.js',
  './js/workout-tracker.js',
  './js/tire-pressure-calculator.js',
  './js/levi-school-agenda-engine.js',
  './js/levi-school-agenda-sync.js',
  './js/levi-school-agenda.js',
  './violet-dineros/app.js',
  './violet-dineros/model.js',
  './violet-dineros/sync.js',
  './violet-dineros/family-ui.js',
  './fonts/geist-mono-variable.woff2',
  './fonts/digital-7.ttf',
  './fonts/dm-sans-latin.woff2',
  './fonts/dm-sans-latin-ext.woff2',
  './fonts/roboto-mono-regular.ttf',
  './fonts/montserrat-latin.woff2',
  './fonts/montserrat-latin-ext.woff2',
  './icons/landos-world.svg',
  './icons/landos-world-192-v2.png',
  './icons/landos-world-512-v2.png',
  './icons/landos-world-maskable-512-v2.png',
  './icons/weather.svg',
  './icons/weather.png',
  './icons/digital-clock.svg',
  './icons/digital-clock.png',
  './icons/lee-lees-tracker.svg',
  './icons/lee-lees-tracker.png',
  './icons/violet-sprints.svg',
  './icons/violet-sprints.png',
  './icons/violet-dineros.svg',
  './icons/violet-dineros.png',
  './icons/violet-futbol-game-tracker.png',
  './icons/road-bike-checklist.svg',
  './icons/road-bike-checklist.png',
  './icons/imt-maintenance-icon-pearl-white.svg',
  './icons/imaintenancetotal-pearl-white.png',
  './icons/death-on-notecards.svg',
  './icons/death-on-notecards.png',
  './assets/workout-tracker/angled-dumbbell-press.webp',
  './assets/workout-tracker/band-pallof-press.webp',
  './assets/workout-tracker/band-pulldown.webp',
  './assets/workout-tracker/barbell-back-squat.webp',
  './assets/workout-tracker/barbell-bench-press.webp',
  './assets/workout-tracker/barbell-deadlift.webp',
  './assets/workout-tracker/barbell-overhead-press.webp',
  './assets/workout-tracker/barbell-romanian-deadlift.webp',
  './assets/workout-tracker/bent-over-dumbbell-row.webp',
  './assets/workout-tracker/bulgarian-split-squat.webp',
  './assets/workout-tracker/cable-pallof-press.webp',
  './assets/workout-tracker/chest-supported-row.webp',
  './assets/workout-tracker/core-circuit-dead-bug.webp',
  './assets/workout-tracker/curl-to-press.webp',
  './assets/workout-tracker/dead-stop-goblet-squat.webp',
  './assets/workout-tracker/double-kettlebell-deadlift.webp',
  './assets/workout-tracker/double-kettlebell-front-squat.webp',
  './assets/workout-tracker/double-kettlebell-romanian-deadlift.webp',
  './assets/workout-tracker/dumbbell-bench-press.webp',
  './assets/workout-tracker/dumbbell-floor-press.webp',
  './assets/workout-tracker/dumbbell-overhead-press.webp',
  './assets/workout-tracker/farmers-carry.webp',
  './assets/workout-tracker/figure-4-glute.webp',
  './assets/workout-tracker/gentle-chest-opener.webp',
  './assets/workout-tracker/goblet-squat.webp',
  './assets/workout-tracker/gorilla-row.webp',
  './assets/workout-tracker/half-kneeling-hip-flexor.webp',
  './assets/workout-tracker/incline-dumbbell-press.webp',
  './assets/workout-tracker/kettlebell-deadlift.webp',
  './assets/workout-tracker/kettlebell-romanian-deadlift.webp',
  './assets/workout-tracker/kettlebell-swing.webp',
  './assets/workout-tracker/lat-pulldown.webp',
  './assets/workout-tracker/nordic-curl.webp',
  './assets/workout-tracker/one-arm-dumbbell-row.webp',
  './assets/workout-tracker/rdl-row.webp',
  './assets/workout-tracker/reverse-lunges.webp',
  './assets/workout-tracker/single-leg-calf-raise.webp',
  './assets/workout-tracker/standing-calf-raise.webp',
  './assets/workout-tracker/standing-hamstring.webp',
  './assets/workout-tracker/standing-quad-stretch.webp',
  './assets/workout-tracker/suitcase-carry.webp',
  './assets/workout-tracker/walking-lunges.webp',
  './assets/workout-tracker/wall-calf.webp',
  './assets/workout-tracker/weighted-step-up.webp',
  './fonts/barlow-condensed-500-latin.woff2',
  './fonts/barlow-condensed-600-latin.woff2',
  './fonts/barlow-condensed-700-latin.woff2',
  './fonts/barlow-condensed-OFL.txt',
  './icons/workout-tracker.svg',
  './icons/workout-tracker.png',
  './icons/tire-pressure-calculator.svg',
  './icons/tire-pressure-calculator.png',
  './icons/levi-school-agenda.svg',
  './icons/levi-school-agenda.png',
];

const WEATHER_HOSTS = new Set([
  'api.open-meteo.com',
  'geocoding-api.open-meteo.com',
]);

function stripVersionSearch(request) {
  const url = new URL(request.url);
  url.search = '';
  return url.href;
}

async function putIfOk(cacheName, request, response) {
  if (!response || (!response.ok && response.type !== 'opaque')) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response.clone());
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request)
    || await cache.match(request, { ignoreSearch: true })
    || await cache.match(stripVersionSearch(request));
  if (cached) return cached;
  const response = await fetch(request);
  await putIfOk(cacheName, request, response);
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: false });
  const refresh = fetch(request)
    .then(async (response) => {
      await putIfOk(cacheName, request, response);
      return response;
    })
    .catch(() => null);
  return cached || await refresh || Response.error();
}

async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    await putIfOk(cacheName, request, response);
    return response;
  } catch {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw new Error('No cached response available.');
  }
}

async function appShellFallback() {
  const cache = await caches.open(APP_CACHE);
  return await cache.match('./index.html')
    || Response.error();
}

function metadataRequest() {
  return new Request(CACHE_METADATA_URL);
}

async function writeCacheMetadata(eventType) {
  const cache = await caches.open(APP_CACHE);
  const metadata = {
    version: SW_VERSION,
    eventType,
    updatedAt: new Date().toISOString(),
  };
  await cache.put(metadataRequest(), new Response(JSON.stringify(metadata), {
    headers: { 'Content-Type': 'application/json' },
  }));
  return metadata;
}

async function readCacheMetadata() {
  const cache = await caches.open(APP_CACHE);
  const response = await cache.match(metadataRequest());
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function precacheApplicationShell(eventType) {
  const cache = await caches.open(APP_CACHE);
  await Promise.all(PRECACHE_URLS.map(async (url) => {
    const request = new Request(url, { cache: 'reload' });
    let response;
    try {
      response = await fetch(request);
    } catch (error) {
      throw new Error(`Failed to cache ${request.url}: ${error?.message || 'Network error'}`);
    }
    if (!response || (!response.ok && response.type !== 'opaque')) {
      throw new Error(`Failed to cache ${request.url}: HTTP ${response?.status || 'unknown'}`);
    }
    await cache.put(request, response);
  }));
  return await writeCacheMetadata(eventType);
}

async function isApplicationShellCached() {
  const cache = await caches.open(APP_CACHE);
  const cachedUrls = new Set((await cache.keys()).map((request) => request.url));
  return PRECACHE_URLS.every((url) => cachedUrls.has(new URL(url, self.location.href).href));
}

async function getCacheStatus() {
  const keys = await caches.keys();
  const ownedKeys = keys.filter((key) => key.startsWith(CACHE_PREFIX));
  let cachedRequestCount = 0;
  await Promise.all(ownedKeys.map(async (key) => {
    cachedRequestCount += (await caches.open(key).then((cache) => cache.keys())).length;
  }));
  const metadata = await readCacheMetadata();
  return {
    version: SW_VERSION,
    cacheNames: ownedKeys,
    cachedRequestCount,
    appCacheName: APP_CACHE,
    appCacheReady: ownedKeys.includes(APP_CACHE) && await isApplicationShellCached(),
    updatedAt: metadata?.updatedAt || null,
  };
}

async function clearApplicationCaches() {
  const keys = await caches.keys();
  const deleted = await Promise.all(
    keys
      .filter((key) => key.startsWith(CACHE_PREFIX))
      .map((key) => caches.delete(key)),
  );
  return deleted.filter(Boolean).length;
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheApplicationShell('install'));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX))
          .filter((key) => ![APP_CACHE, RUNTIME_CACHE, WEATHER_CACHE, IMAGE_CACHE, FONT_CACHE].includes(key))
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin && url.pathname.endsWith('/deployment-version.json')) {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
    return;
  }

  if (WEATHER_HOSTS.has(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, WEATHER_CACHE));
    return;
  }

  if (request.mode === 'navigate') {
    if (url.pathname.includes('/death-on-notecards/')) {
      event.respondWith(networkFirst(request, RUNTIME_CACHE).catch(appShellFallback));
      return;
    }
    event.respondWith(cacheFirst(request, APP_CACHE).catch(appShellFallback));
    return;
  }

  if (request.destination === 'image') {
    event.respondWith(cacheFirst(request, IMAGE_CACHE));
    return;
  }

  if (request.destination === 'font') {
    // Geist Mono is precached with the shell for LWVD's first offline font load.
    const fontCache = url.origin === self.location.origin && url.pathname.endsWith('/fonts/geist-mono-variable.woff2') ? APP_CACHE : FONT_CACHE;
    event.respondWith(cacheFirst(request, fontCache));
    return;
  }

  if (['style', 'script', 'manifest'].includes(request.destination) || url.pathname.endsWith('.svg')) {
    event.respondWith(cacheFirst(request, APP_CACHE));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
  }
});

self.addEventListener('message', (event) => {
  const message = event.data || {};
  const respond = (payload) => {
    const response = { ...payload, requestId: message.requestId || null };
    if (event.ports?.[0]) {
      event.ports[0].postMessage(response);
      return;
    }
    event.source?.postMessage(response);
  };
  if (message.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (message.type === 'GET_BUILD_METADATA') {
    respond({ type: 'BUILD_METADATA', metadata: BUILD_METADATA });
    return;
  }
  if (message.type === 'GET_CACHE_STATUS') {
    event.waitUntil(
      getCacheStatus()
        .then((status) => {
          respond({ type: 'CACHE_STATUS', status });
        })
        .catch((error) => {
          respond({ type: 'CACHE_STATUS_ERROR', message: error?.message || 'Cache status unavailable.' });
        }),
    );
    return;
  }
  if (message.type === 'CLEAR_APPLICATION_CACHES') {
    event.waitUntil(
      clearApplicationCaches()
        .then(async (deletedCount) => {
          respond({ type: 'APPLICATION_CACHES_CLEARED', deletedCount });
          await precacheApplicationShell('rebuild');
          const status = await getCacheStatus();
          respond({ type: 'APPLICATION_CACHES_REBUILT', status });
        })
        .catch((error) => {
          respond({ type: 'APPLICATION_CACHES_REBUILD_FAILED', message: error?.message || 'Application cache rebuild failed.' });
        }),
    );
  }
});
