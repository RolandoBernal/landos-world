import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const entryHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const legacyHtml = readFileSync(new URL('../index-digital-clock.html', import.meta.url), 'utf8');

test('PWA shell is branded as Lando World at the GitHub Pages landos-world path', () => {
  assert.equal(manifest.name, "Lando's World");
  assert.equal(manifest.short_name, 'Lando');
  assert.equal(manifest.id, '/landos-world/');
  assert.equal(manifest.start_url, '/landos-world/');
  assert.equal(manifest.scope, '/landos-world/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.orientation, 'portrait-primary');
  assert.equal(manifest.background_color, '#000000');
  assert.equal(manifest.theme_color, '#000000');
  assert.match(html, /https:\/\/rolandobernal\.github\.io\/landos-world\//);
  assert.doesNotMatch(html, /clock-favicon\.svg/);
});

test('PWA shell references dedicated Lando World install icons', () => {
  const iconSources = manifest.icons.map((icon) => icon.src);
  assert.deepEqual(iconSources, [
    '/landos-world/icons/landos-world-192-v2.png',
    '/landos-world/icons/landos-world-512-v2.png',
    '/landos-world/icons/landos-world-maskable-512-v2.png',
  ]);
  assert.match(html, /apple-touch-icon-landos-world-v2\.png/);
  [
    '../favicon-landos-world.svg',
    '../apple-touch-icon-landos-world-v2.png',
    '../icons/landos-world.svg',
    '../icons/landos-world-192-v2.png',
    '../icons/landos-world-512-v2.png',
    '../icons/landos-world-maskable-512-v2.png',
  ].forEach((path) => {
    assert.equal(existsSync(new URL(path, import.meta.url)), true, `${path} should exist`);
  });
});

test('PWA shell registers an offline-first service worker through the PWA manager', () => {
  assert.match(html, /js\/pwa-manager\.js/);
  assert.match(readFileSync(new URL('../js/pwa-manager.js', import.meta.url), 'utf8'), /serviceWorker\.register\(SW_PATH\)/);
  assert.equal(existsSync(new URL('../service-worker.js', import.meta.url)), true);
});

test('PWA shell loads the global theme manager before themed styles', () => {
  assert.match(html, /<script src="js\/theme-manager\.js\?v=20261218-1"><\/script>/);
  assert.ok(html.indexOf('js/theme-manager.js') < html.indexOf('css/digital-clock.css'));
  assert.match(readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8'), /\.\/js\/theme-manager\.js/);
});

test('GitHub Pages entrypoint is the Lando World app shell', () => {
  assert.match(entryHtml, /id="lando-launcher"/);
  assert.doesNotMatch(entryHtml, /index-digital-clock\.html/);
});

test('landing launcher has no briefing scaffolding and starts with Digital Clock', () => {
  const appCardsStart = entryHtml.indexOf('const APP_CARDS = [');
  const appCardsEnd = entryHtml.indexOf('const WEATHER_CONFIG = [');
  const appCardsSource = entryHtml.slice(appCardsStart, appCardsEnd);
  assert.doesNotMatch(appCardsSource, /id: 'daily-chief-briefing'/);
  assert.doesNotMatch(entryHtml, /daily-chief-briefing/);
  const weatherService = readFileSync(new URL('../js/weather-service.js', import.meta.url), 'utf8');
  assert.doesNotMatch(weatherService, /daily_chief_briefing/);
  assert.match(appCardsSource, /id: 'weather'/);
  assert.ok(appCardsSource.indexOf("id: 'digital-clock'") < appCardsSource.indexOf("id: 'weather'"));
});

test('legacy Digital Clock URL redirects to the root hash router', () => {
  assert.match(legacyHtml, /new URL\('\.\/', currentUrl\)/);
  assert.match(legacyHtml, /targetUrl\.search = currentUrl\.search/);
  assert.match(legacyHtml, /targetUrl\.hash = currentUrl\.hash \|\| '#\/digital-clock'/);
  assert.match(legacyHtml, /window\.location\.replace\(targetUrl\.href\)/);
});


test('active local apps expose the shared sticky ecosystem navigation', () => {
  [
    ["id=\"weather-view\"", 'Weather'],
    ["id=\"lee-lees-tracker-view\"", 'Lee-Lee’s Tracker'],
    ["id=\"clock-view\"", 'Digital Clock'],
    ["id=\"violet-futbol-game-tracker-view\"", 'Violet Futbol Game Tracker'],
    ["id=\"road-bike-checklist-view\"", 'Road Bike Trip Checklist'],
  ].forEach(([viewMarker, appName]) => {
    const viewStart = html.indexOf(viewMarker);
    assert.ok(viewStart > 0, `${appName} view should exist`);
    const viewSource = html.slice(viewStart, viewStart + 900);
    assert.match(viewSource, /<nav class="ecosystem_nav" aria-label="Lando's World app navigation" data-ecosystem-nav>/);
    assert.match(viewSource, /href="#\/" aria-label="Return to Lando's World home"/);
    assert.doesNotMatch(viewSource, /ecosystem_nav_current/);
  });
  assert.doesNotMatch(html, /class="app_back_link"/);
});

test('shared page container aligns ecosystem headers, navigation, and app shells', () => {
  const css = readFileSync(new URL('../css/digital-clock.css', import.meta.url), 'utf8');
  assert.match(css, /--landos-page-max-width: 920px/);
  assert.match(css, /\.landos-page-container,/);
  assert.match(css, /\.app_theme \.weather_app,/);
  assert.doesNotMatch(css, /daily_briefing_shell/);
  assert.match(css, /\.app_theme \.lee_lee_diabetes_shell,/);
  assert.match(css, /\.app_theme \.road_bike_shell,/);
  assert.match(css, /\.app_theme \.sprints-app,/);
  assert.match(css, /\.app_theme \.vfgt_app/);
});

test('shared app theme constrains iOS native date and time controls', () => {
  const themeCss = readFileSync(new URL('../css/app-themes.css', import.meta.url), 'utf8');
  assert.match(html, /css\/app-themes\.css\?v=20261218-1/);
  assert.match(html, /app_theme app_theme--lee-lees-tracker/);
  assert.match(html, /app_theme app_theme--violet-futbol-game-tracker/);
  assert.match(themeCss, /\.app_theme :where\(input\[type="date"\], input\[type="time"\], input\[type="datetime-local"\]\) \{[\s\S]*inline-size: 100%[\s\S]*max-inline-size: 100%[\s\S]*min-inline-size: 0[\s\S]*-webkit-appearance: none[\s\S]*appearance: none/);
  assert.match(themeCss, /\.app_theme :where\(input\[type="date"\], input\[type="time"\], input\[type="datetime-local"\]\)::-webkit-date-and-time-value \{[\s\S]*inline-size: 100%[\s\S]*min-inline-size: 0[\s\S]*text-align: left/);
});

test('ecosystem router exposes shared scroll reset behavior for app navigation', () => {
  assert.match(html, /const LANDO_ACTIVE_ROUTES = new Set/);
  assert.match(html, /window\.history\.scrollRestoration = 'manual'/);
  assert.match(html, /function resetEcosystemScrollPosition\(activeView\)/);
  assert.match(html, /behavior: 'instant'/);
  assert.match(html, /pendingEcosystemScrollReset = true/);
  assert.match(html, /function updateEcosystemAppState\(route\)/);
});
