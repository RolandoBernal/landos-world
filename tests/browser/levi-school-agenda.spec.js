import { test, expect } from '@playwright/test';

// Synthetic data only — never the real agenda link or teachers.
const SETTINGS_KEY = 'lando-world:levi-school-agenda:settings:v1';
const CACHE_KEY = 'lando-world:levi-school-agenda:cache:v1';
const SOURCE_URL = 'https://school.example.sharepoint.com/:w:/g/personal/example/agenda?e=synthetic';

const week = {
  label: 'Grade Weekly Agenda',
  mondayIso: null,
  fridayIso: null,
  intro: [],
  subjects: [
    { name: 'Science – Ms. Example', teacherNotes: [], days: {}, unassignedRows: [], order: 1 },
    { name: 'H. Math', teacherNotes: [], days: {}, unassignedRows: [], order: 2 },
    { name: 'Art (Coach Example)', teacherNotes: [], days: {}, unassignedRows: [], order: 3 },
  ],
  everythingElse: [],
  warnings: [],
};

async function mockWeather(page) {
  await page.route('https://geocoding-api.open-meteo.com/**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      results: [{
        name: 'Nashville', admin1: 'Tennessee', country_code: 'US',
        latitude: 36.16589, longitude: -86.78444, timezone: 'America/Chicago',
      }],
    }),
  }));
  await page.route('https://api.open-meteo.com/**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      timezone: 'America/Chicago',
      current: { temperature_2m: 62, apparent_temperature: 62, relative_humidity_2m: 40, weather_code: 0, wind_speed_10m: 7, wind_direction_10m: 180 },
      hourly: { time: [], temperature_2m: [], apparent_temperature: [], weather_code: [], precipitation_probability: [], wind_speed_10m: [] },
      daily: { time: ['2026-12-18'], weather_code: [0], temperature_2m_max: [68], temperature_2m_min: [50], precipitation_probability_max: [10], wind_speed_10m_max: [9] },
    }),
  }));
}

// The agenda download fails, so the engine serves the seeded cache — the
// same path a phone takes offline. The request URL also proves the stored
// view link is fetched in its download form.
async function seedConfigured(page, cachedWeek = week) {
  const requested = [];
  await page.route('https://school.example.sharepoint.com/**', (route) => {
    requested.push(route.request().url());
    return route.fulfill({ status: 500, body: 'synthetic failure' });
  });
  await page.goto('/#/');
  await page.evaluate(({ settingsKey, cacheKey, sourceUrl, cachedWeek }) => {
    window.localStorage.setItem(settingsKey, JSON.stringify({
      version: 1, sourceUrl, classes: {},
    }));
    window.localStorage.setItem(cacheKey, JSON.stringify({
      version: 1,
      fetchedAt: new Date().toISOString(),
      sourceFingerprint: window.LandoLSA.sourceFingerprint(
        window.LandoLSAApp.downloadUrlFor(sourceUrl),
      ),
      result: {
        status: 'structured', boundary: 'confident', warnings: [],
        weeks: [cachedWeek], currentWeek: cachedWeek, sourceOrder: [], error: null,
      },
    }));
  }, { settingsKey: SETTINGS_KEY, cacheKey: CACHE_KEY, sourceUrl: SOURCE_URL, cachedWeek });
  await page.goto('/#/levi-school-agenda');
  await page.reload();
  return requested;
}

test.describe("Levi's School Agenda (LSA) Phase 2", () => {
  test('not set up: shell explains setup and Settings saves the link locally', async ({ page }) => {
    await mockWeather(page);
    await page.goto('/#/levi-school-agenda');
    const root = page.locator('#levi-school-agenda-root');
    await expect(root.getByRole('heading', { name: /Levi.s School Agenda/ })).toBeVisible();
    await expect(root).toContainText('Not set up yet');
    await root.getByRole('button', { name: 'Go to Settings' }).click();
    await expect(root.getByRole('heading', { name: 'Agenda link' })).toBeVisible();

    // Junk is refused plainly and nothing is stored.
    await root.getByLabel('School agenda link').fill('not a link');
    await root.getByRole('button', { name: 'Save and load agenda' }).click();
    await expect(root).toContainText('That does not look like a link');
    expect(await page.evaluate((key) => window.localStorage.getItem(key), SETTINGS_KEY)).toBeNull();
  });

  test('configured: cached agenda loads, classes default chosen, choices persist', async ({ page }) => {
    await mockWeather(page);
    const requested = await seedConfigured(page);
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');
    await expect(root).toContainText('last agenda saved on this device');
    expect(requested.some((url) => url.includes('download=1'))).toBe(true);
    await expect(root.getByRole('link', { name: 'Open the original' }))
      .toHaveAttribute('href', SOURCE_URL);

    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root).toContainText('3 of 3 classes chosen for Levi');
    await expect(root.getByRole('heading', { name: 'Science' })).toBeVisible();
    await expect(root.locator('[data-lsa-teacher]').first()).toHaveValue('Ms. Example');

    // Turn Art off, give Math a teacher and period 2.
    await root.getByRole('button', { name: 'Art is chosen for Levi' }).click();
    await expect(root).toContainText('2 of 3 classes chosen for Levi');
    await expect(root).toContainText('never silently gone');
    const mathCard = root.locator('.lsa_class', { hasText: 'H. Math' });
    await mathCard.locator('[data-lsa-teacher]').fill('Mr. Example');
    await mathCard.locator('[data-lsa-teacher]').blur();
    await mathCard.getByRole('button', { name: 'Period 2 for H. Math' }).click();

    const saved = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), SETTINGS_KEY);
    expect(saved.sourceUrl).toBe(SOURCE_URL);
    expect(Object.values(saved.classes)).toContainEqual(
      { selected: false, teacher: 'Coach Example', period: null },
    );
    expect(Object.values(saved.classes)).toContainEqual(
      { selected: true, teacher: 'Mr. Example', period: 2 },
    );

    // Choices survive a reload and the Agenda tab counts them visibly.
    await page.reload();
    await expect(root).toContainText('3 classes found · 2 chosen for Levi');
    await expect(root).toContainText('1 turned off in Settings');
  });

  test('cleared teacher and period stay cleared instead of reverting to the heading', async ({ page }) => {
    await mockWeather(page);
    const historyWeek = {
      ...week,
      subjects: [
        { name: 'History Period 2 – Mr. Example', teacherNotes: [], days: {}, unassignedRows: [], order: 1 },
      ],
    };
    await seedConfigured(page, historyWeek);
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    const card = root.locator('.lsa_class', { hasText: 'History' });
    await expect(card.locator('[data-lsa-teacher]')).toHaveValue('Mr. Example');
    await expect(card.getByRole('button', { name: 'Period 2 for History' }))
      .toHaveAttribute('aria-pressed', 'true');

    // Clear both fields; neither may snap back to the heading defaults.
    await card.locator('[data-lsa-teacher]').fill('');
    await card.locator('[data-lsa-teacher]').blur();
    await expect(card.locator('[data-lsa-teacher]')).toHaveValue('');
    await card.getByRole('button', { name: 'No period for History' }).click();
    await expect(card.getByRole('button', { name: 'No period for History' }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect(card.getByRole('button', { name: 'Period 2 for History' }))
      .toHaveAttribute('aria-pressed', 'false');
    await expect(card.locator('[data-lsa-teacher]')).toHaveValue('');

    const saved = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), SETTINGS_KEY);
    expect(Object.values(saved.classes)).toContainEqual(
      { selected: true, teacher: '', period: null },
    );

    // And they stay cleared after a reload.
    await page.reload();
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    const reloadedCard = root.locator('.lsa_class', { hasText: 'History' });
    await expect(reloadedCard.locator('[data-lsa-teacher]')).toHaveValue('');
    await expect(reloadedCard.getByRole('button', { name: 'No period for History' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  test('changing to a failing link never configures classes from the previous source cache', async ({ page }) => {
    await mockWeather(page);
    await seedConfigured(page);
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');

    // Point Settings at a different (also failing) link. The engine falls
    // back to the previous source's cache with sourceMatches=false; that
    // must not be reported as a successful load or offer its classes.
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await root.getByLabel('School agenda link')
      .fill('https://school.example.sharepoint.com/:w:/g/personal/example/other-agenda?e=synthetic');
    await root.getByRole('button', { name: 'Save and load agenda' }).click();

    await expect(root).toContainText('could not be loaded from it');
    await expect(root).toContainText('Classes from the previous link are not shown');
    await expect(root).not.toContainText('Agenda loaded. Choose');
    await expect(root).toContainText('came from a different link');
    await expect(root.locator('.lsa_class')).toHaveCount(0);
    await expect(root.getByRole('heading', { name: 'Science' })).toHaveCount(0);

    await root.getByRole('button', { name: 'Agenda', exact: true }).click();
    await expect(root).toContainText('The agenda could not be loaded');
    await expect(root).toContainText('came from a different link');
    await expect(root).not.toContainText('classes found');
    await expect(root).not.toContainText('Grade Weekly Agenda');
  });

  test('source changed during an active fetch discards the stale result and loads the new source', async ({ page }) => {
    await mockWeather(page);
    // Hold the first (old-source) download open so the configured source
    // can change while its fetch is still in flight.
    const requested = [];
    let releaseOldFetch;
    const oldFetchGate = new Promise((resolve) => { releaseOldFetch = resolve; });
    await page.route('https://school.example.sharepoint.com/**', async (route) => {
      const url = route.request().url();
      requested.push(url);
      if (!url.includes('other-agenda')) await oldFetchGate;
      return route.fulfill({ status: 500, body: 'synthetic failure' });
    });
    await page.goto('/#/');
    await page.evaluate(({ settingsKey, cacheKey, sourceUrl, cachedWeek }) => {
      window.localStorage.setItem(settingsKey, JSON.stringify({
        version: 1, sourceUrl, classes: {},
      }));
      window.localStorage.setItem(cacheKey, JSON.stringify({
        version: 1,
        fetchedAt: new Date().toISOString(),
        sourceFingerprint: window.LandoLSA.sourceFingerprint(
          window.LandoLSAApp.downloadUrlFor(sourceUrl),
        ),
        result: {
          status: 'structured', boundary: 'confident', warnings: [],
          weeks: [cachedWeek], currentWeek: cachedWeek, sourceOrder: [], error: null,
        },
      }));
    }, { settingsKey: SETTINGS_KEY, cacheKey: CACHE_KEY, sourceUrl: SOURCE_URL, cachedWeek: week });

    const root = page.locator('#levi-school-agenda-root');
    await page.goto('/#/levi-school-agenda');
    await page.reload();
    await expect(root).toContainText('Loading the agenda');

    // Another tab saves a different agenda link mid-fetch.
    const newSource = 'https://school.example.sharepoint.com/:w:/g/personal/example/other-agenda?e=synthetic';
    await page.evaluate(({ settingsKey, newSourceUrl }) => {
      const next = JSON.stringify({ version: 1, sourceUrl: newSourceUrl, classes: {} });
      window.localStorage.setItem(settingsKey, next);
      window.dispatchEvent(new StorageEvent('storage', { key: settingsKey, newValue: next }));
    }, { settingsKey: SETTINGS_KEY, newSourceUrl: newSource });

    // The old fetch now settles (failure -> old-source cache). Its result
    // must be discarded, and the newly configured source loaded instead:
    // that load also fails, so the old cache is a source mismatch and
    // none of its classes may be shown or configured.
    releaseOldFetch();
    await expect(root).toContainText('The agenda could not be loaded');
    await expect(root).toContainText('came from a different link');
    await expect(root).not.toContainText('classes found');
    expect(requested.some((url) => url.includes('other-agenda'))).toBe(true);

    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.locator('.lsa_class')).toHaveCount(0);
    await expect(root.getByLabel('School agenda link')).toHaveValue(newSource);
  });

  test('launcher card and My Apps include LSA; hiding it there hides the card', async ({ page }) => {
    await mockWeather(page);
    await page.goto('/#/');
    await expect(page.locator('#open-levi-school-agenda')).toBeVisible();
    await page.locator('#open-levi-school-agenda').click();
    await expect(page.locator('#levi-school-agenda-view')).toBeVisible();
    await expect(page).toHaveTitle(/Levi's School Agenda/);

    await page.goto('/#/settings');
    const toggle = page.locator('[data-my-app-id="levi-school-agenda"]');
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await page.goto('/#/');
    await expect(page.locator('#open-levi-school-agenda')).toHaveCount(0);
  });
});
