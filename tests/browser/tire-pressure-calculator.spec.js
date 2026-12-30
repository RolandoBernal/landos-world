import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE_KEY = 'lando-world:tire-pressure-calculator:v1';
const fixturePath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'tire-pressure-calculator-export.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
// The stored value is the export payload minus its header (spec §3.5).
const storedFixture = {
  version: fixture.version,
  bikes: fixture.bikes,
  riderWeightLb: fixture.riderWeightLb,
  location: fixture.location,
  prefs: fixture.prefs,
};
const view = (page) => page.locator('#tire-pressure-calculator-view');
const root = (page) => page.locator('#tire-pressure-calculator-root');

// The weather service talks to Open-Meteo directly; answer both endpoints
// with a fixed Nashville forecast so specs never touch the network.
async function mockWeather(page, { precipChance = 10, code = 0 } = {}) {
  await page.route('https://geocoding-api.open-meteo.com/**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      results: [{
        name: 'Nashville', admin1: 'Tennessee', country_code: 'US',
        latitude: 36.16589, longitude: -86.78444, timezone: 'America/Chicago',
      }],
    }),
  }));
  const hours = Array.from({ length: 24 }, (_, h) => `2026-12-08T${String(h).padStart(2, '0')}:00`);
  await page.route('https://api.open-meteo.com/**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      timezone: 'America/Chicago',
      current: {
        temperature_2m: 62, apparent_temperature: 62, relative_humidity_2m: 40,
        weather_code: code, wind_speed_10m: 7, wind_direction_10m: 180,
      },
      hourly: {
        time: hours,
        temperature_2m: hours.map(() => 62),
        apparent_temperature: hours.map(() => 62),
        weather_code: hours.map(() => code),
        precipitation_probability: hours.map(() => precipChance),
        wind_speed_10m: hours.map(() => 7),
      },
      daily: {
        time: ['2026-12-08'],
        weather_code: [code],
        temperature_2m_max: [68],
        temperature_2m_min: [50],
        precipitation_probability_max: [precipChance],
        wind_speed_10m_max: [9],
      },
    }),
  }));
}

async function openSeeded(page) {
  await page.goto('/#/');
  await page.evaluate(({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)), { key: STORAGE_KEY, value: storedFixture });
  await page.goto('/#/tire-pressure-calculator');
  // Hash-only navigation does not re-run the app init, so reload to make
  // TPC read the seeded store at startup.
  await page.reload();
  await expect(view(page)).toBeVisible();
}

async function openFresh(page) {
  await page.goto('/#/');
  await page.evaluate((key) => window.localStorage.removeItem(key), STORAGE_KEY);
  await page.goto('/#/tire-pressure-calculator');
  await expect(view(page)).toBeVisible();
}

test.describe('Tire Pressure Calculator (TPC)', () => {
  test('selecting bike/surface updates pressures and the sticky bar stays visible', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    // Fixture prefs: Top Ganna selected. Pick the Mandalorian (bike id 3).
    await root(page).locator('[data-tpc-action="pick-bike"][data-id="3"]').click();
    const sticky = root(page).locator('.tpc_sticky');
    // Rider 215 lb + 20 lb bike = 235 lb system: 47 front / 51 rear (§3.4 fixture math).
    await expect(sticky).toContainText('F 47');
    await expect(sticky).toContainText('R 51');
    await expect(sticky).toContainText('psi');
    // Smooth road (factor 1.05) raises both pressures.
    await root(page).locator('[data-tpc-action="pick-surface"][data-id="smooth"]').click();
    await expect(sticky).toContainText('F 49');
    await expect(sticky).toContainText('R 53');
    // The sticky bar remains visible after scrolling to the bottom.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(sticky).toBeVisible();
    await expect(root(page).locator('.tpc_panel')).toContainText('system weight');
  });

  test('reload restores the last ride selection', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    await root(page).locator('[data-tpc-action="pick-bike"][data-id="3"]').click();
    await root(page).locator('[data-tpc-action="pick-surface"][data-id="gravel"]').click();
    await root(page).locator('[data-tpc-action="pick-duration"][data-min="60"]').click();
    await expect(root(page).locator('.tpc_sticky')).toContainText('F 41');
    await page.reload();
    await expect(view(page)).toBeVisible();
    await expect(root(page).locator('.tpc_sticky')).toContainText('F 41');
    await expect(root(page).locator('[data-tpc-action="pick-bike"][data-id="3"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(root(page).locator('[data-tpc-action="pick-surface"][data-id="gravel"]')).toHaveAttribute('aria-pressed', 'true');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.prefs.bikeId).toBe(3);
    expect(stored.prefs.surface).toBe('gravel');
    expect(stored.prefs.durationMin).toBe(60);
  });

  test('wet adjustment applies and is labeled when the forecast is wet and the toggle is on', async ({ page }) => {
    await mockWeather(page, { precipChance: 80, code: 63 });
    await openSeeded(page);
    // Fixture prefs have wetAdjust on.
    await root(page).locator('[data-tpc-action="pick-bike"][data-id="3"]').click();
    await expect(root(page).locator('.tpc_sticky')).toContainText('wet −5%');
    await expect(root(page).locator('.tpc_panel')).toContainText('Wet adjustment applied: −5%');
    await expect(root(page).locator('.tpc_panel')).toContainText('rain chance 80%');
    // Toggling it off removes the adjustment and the label.
    await root(page).locator('[data-tpc-action="wet-toggle"]').click();
    await expect(root(page).locator('.tpc_sticky')).not.toContainText('wet −5%');
    await expect(root(page).locator('.tpc_sticky')).toContainText('F 47');
  });

  test('Garage add / edit / delete', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await expect(root(page).locator('[data-tpc-action="edit-bike"]')).toHaveCount(5);

    // Add a bike.
    await root(page).locator('[data-tpc-action="show-add-bike"]').click();
    const addForm = root(page).locator('.tpc_card--accent');
    await addForm.locator('[data-tpc-draft="name"]').fill('Test Bike');
    await addForm.locator('[data-tpc-draft="frontMm"]').fill('32');
    await addForm.locator('[data-tpc-draft="rearMm"]').fill('32');
    await addForm.locator('[data-tpc-draft="weight"]').fill('19');
    await addForm.locator('[data-tpc-action="draft-toggle"][data-field="setup"][data-value="tubes"]').click();
    await root(page).locator('[data-tpc-action="save-add-bike"]').click();
    await expect(root(page)).toContainText('Test Bike');
    await expect(root(page).locator('[data-tpc-action="edit-bike"]')).toHaveCount(6);

    // Edit it: rename and save.
    await root(page).locator('[data-tpc-action="edit-bike"]').last().click();
    await root(page).locator('[data-tpc-draft="name"]').fill('Test Bike II');
    await root(page).locator('[data-tpc-action="save-edit-bike"]').click();
    await expect(root(page)).toContainText('Test Bike II');

    // Delete it (two taps, like the prototype).
    await root(page).locator('[data-tpc-action="edit-bike"]').last().click();
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await expect(root(page).locator('[data-tpc-action="delete-bike"]')).toContainText('Tap again to remove');
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await expect(root(page)).not.toContainText('Test Bike II');
    await expect(root(page).locator('[data-tpc-action="edit-bike"]')).toHaveCount(5);
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes).toHaveLength(5);
  });

  test('Garage retire / un-retire: retired bikes leave the Home picker and sit in a Retired section', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    // Fixture prefs select bike 1. Retire that selected bike from its
    // Garage edit form (Retire sits next to Remove).
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await root(page).locator('[data-tpc-action="edit-bike"][data-id="1"]').click();
    await expect(root(page).locator('[data-tpc-action="retire-bike"]')).toHaveCount(1);
    await root(page).locator('[data-tpc-action="retire-bike"]').click();
    // It moves under a Retired heading, greyed, specs intact.
    await expect(root(page).locator('.tpc_retired_title')).toHaveText('Retired');
    const retiredCard = root(page).locator('.tpc_card--retired');
    await expect(retiredCard).toHaveCount(1);
    await expect(retiredCard).toContainText('25/25 mm');
    let stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes.find((b) => b.id === 1).retired).toBe(true);
    // Home landed on the first active bike; the retired bike is not pickable.
    expect(stored.prefs.bikeId).toBe(2);
    await root(page).getByRole('button', { name: 'Home' }).click();
    await expect(root(page).locator('[data-tpc-action="pick-bike"]')).toHaveCount(4);
    await expect(root(page).locator('[data-tpc-action="pick-bike"][data-id="1"]')).toHaveCount(0);
    await expect(root(page).locator('[data-tpc-action="pick-bike"][data-id="2"]')).toHaveAttribute('aria-pressed', 'true');

    // Un-retire from the retired bike's edit form restores the picker.
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await root(page).locator('.tpc_card--retired [data-tpc-action="edit-bike"]').click();
    await root(page).locator('[data-tpc-action="unretire-bike"]').click();
    await expect(root(page).locator('.tpc_card--retired')).toHaveCount(0);
    await expect(root(page).locator('.tpc_retired_title')).toHaveCount(0);
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect('retired' in stored.bikes.find((b) => b.id === 1)).toBe(false);
    await root(page).getByRole('button', { name: 'Home' }).click();
    await expect(root(page).locator('[data-tpc-action="pick-bike"]')).toHaveCount(5);

    // Remove still works on a retired bike (two taps, as ever).
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await root(page).locator('[data-tpc-action="edit-bike"][data-id="1"]').click();
    await root(page).locator('[data-tpc-action="retire-bike"]').click();
    await root(page).locator('.tpc_card--retired [data-tpc-action="edit-bike"]').click();
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await expect(root(page).locator('[data-tpc-action="delete-bike"]')).toContainText('Tap again to remove');
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await expect(root(page).locator('.tpc_card--retired')).toHaveCount(0);
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes).toHaveLength(4);
    expect(stored.prefs.bikeId).toBe(2);
  });

  test('all bikes retired: Home shows a clean empty state and un-retiring one brings it back', async ({ page }) => {
    await mockWeather(page);
    const allRetired = {
      ...storedFixture,
      bikes: storedFixture.bikes.map((b) => ({ ...b, retired: true })),
    };
    await page.goto('/#/');
    await page.evaluate(({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)), { key: STORAGE_KEY, value: allRetired });
    await page.goto('/#/tire-pressure-calculator');
    await page.reload();
    await expect(view(page)).toBeVisible();
    await expect(root(page)).toContainText('All your bikes are retired.');
    await expect(root(page).locator('[data-tpc-action="pick-bike"]')).toHaveCount(0);
    await root(page).getByRole('button', { name: 'Garage', exact: true }).click();
    await expect(root(page)).toContainText('No active bikes');
    await expect(root(page).locator('.tpc_card--retired')).toHaveCount(5);
    await root(page).locator('[data-tpc-action="edit-bike"][data-id="3"]').click();
    await root(page).locator('[data-tpc-action="unretire-bike"]').click();
    await root(page).getByRole('button', { name: 'Home' }).click();
    await expect(root(page).locator('[data-tpc-action="pick-bike"]')).toHaveCount(1);
    await expect(root(page).locator('[data-tpc-action="pick-bike"][data-id="3"]')).toHaveAttribute('aria-pressed', 'true');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.prefs.bikeId).toBe(3);
  });

  test('Garage bike cards are separated, and the fineprint clears the floating pill', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockWeather(page);
    await openSeeded(page);
    await root(page).getByRole('button', { name: 'Garage' }).click();
    const cards = root(page).locator('section[aria-label="Garage"] > .tpc_card');
    await expect(cards).toHaveCount(5);
    const boxes = [];
    for (let i = 0; i < 5; i += 1) boxes.push(await cards.nth(i).boundingBox());
    for (let i = 1; i < boxes.length; i += 1) {
      expect(boxes[i].y - (boxes[i - 1].y + boxes[i - 1].height)).toBeGreaterThanOrEqual(12);
    }
    const addBox = await root(page).locator('[data-tpc-action="show-add-bike"]').boundingBox();
    const last = boxes[boxes.length - 1];
    expect(addBox.y - (last.y + last.height)).toBeGreaterThanOrEqual(12);
    // Scrolled to the end, the fineprint sits fully above the floating pill.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const fineprint = await root(page).locator('section[aria-label="Garage"] > .tpc_fineprint').boundingBox();
    const pill = await root(page).locator('.tpc_pill_nav').boundingBox();
    expect(fineprint.y + fineprint.height).toBeLessThanOrEqual(pill.y);
  });

  test('after a successful bike save the editor form is gone immediately, so Save cannot be clicked again', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    await root(page).getByRole('button', { name: 'Garage' }).click();

    // Edit save: the form (and its Save button) must not survive the save.
    // Pre-fix, commit() rendered before the edit state was cleared, so the
    // form stayed visible until the 2.5s toast expired — with editDraft
    // already null, a second Save click threw. The 1s timeout keeps this
    // test from passing via that toast expiry.
    await root(page).locator('[data-tpc-action="edit-bike"]').first().click();
    await root(page).locator('[data-tpc-draft="name"]').fill('Renamed Bike');
    await root(page).locator('[data-tpc-action="save-edit-bike"]').click();
    await expect(root(page).locator('[data-tpc-action="save-edit-bike"]')).toHaveCount(0, { timeout: 1000 });
    await expect(root(page).locator('[data-tpc-draft="name"]')).toHaveCount(0);
    await expect(root(page)).toContainText('Renamed Bike');

    // Add save: same ordering — the add form clears before the render.
    await root(page).locator('[data-tpc-action="show-add-bike"]').click();
    const addForm = root(page).locator('.tpc_card--accent');
    await addForm.locator('[data-tpc-draft="name"]').fill('Fresh Bike');
    await root(page).locator('[data-tpc-action="save-add-bike"]').click();
    await expect(root(page).locator('[data-tpc-action="save-add-bike"]')).toHaveCount(0, { timeout: 1000 });
    await expect(root(page)).toContainText('Fresh Bike');
  });

  test('a stale second tab changing the ride surface does not erase a bike added in the first tab', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    // A second tab on the same origin shares localStorage but holds its
    // own in-memory store, loaded before the first tab changes anything.
    const page2 = await page.context().newPage();
    await mockWeather(page2);
    await openSeeded(page2);

    // First tab adds a bike in the Garage.
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await root(page).locator('[data-tpc-action="show-add-bike"]').click();
    const addForm = root(page).locator('.tpc_card--accent');
    await addForm.locator('[data-tpc-draft="name"]').fill('Second Tab Bike');
    await root(page).locator('[data-tpc-action="save-add-bike"]').click();
    await expect(root(page)).toContainText('Second Tab Bike');

    // The stale second tab changes the ride surface. Its write must be
    // planned against the fresh store, so the new bike survives.
    await root(page2).locator('[data-tpc-action="pick-surface"][data-id="gravel"]').click();
    await expect(root(page2).locator('[data-tpc-action="pick-surface"][data-id="gravel"]')).toHaveAttribute('aria-pressed', 'true');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes).toHaveLength(6);
    expect(stored.bikes.map((b) => b.name)).toContain('Second Tab Bike');
    expect(stored.prefs.surface).toBe('gravel');
    await page2.close();
  });

  test('a stale tab selecting a bike deleted in another tab is refreshed, not locked out on reload', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    // Second tab (tab B) loads the same garage, including bike id 3.
    const page2 = await page.context().newPage();
    await mockWeather(page2);
    await openSeeded(page2);
    await expect(root(page2).locator('[data-tpc-action="pick-bike"][data-id="3"]')).toHaveCount(1);

    // Tab A deletes bike id 3 in the Garage (edit, then two delete taps).
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await root(page).locator('[data-tpc-action="edit-bike"]').nth(2).click();
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await expect(root(page).locator('[data-tpc-action="edit-bike"]')).toHaveCount(4);
    let stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes.map((b) => b.id)).not.toContain(3);

    // Tab B is stale: bike 3's button is still visible there. Clicking it
    // must be rejected with the refreshed notice, never written.
    await root(page2).locator('[data-tpc-action="pick-bike"][data-id="3"]').click();
    await expect(root(page2)).toContainText('removed in another tab');
    await expect(root(page2)).toContainText('refreshed');
    // Tab B re-rendered from the fresh garage: the deleted button is gone
    // and the fresh selection (bike 1) is current.
    await expect(root(page2).locator('[data-tpc-action="pick-bike"][data-id="3"]')).toHaveCount(0);
    await expect(root(page2).locator('[data-tpc-action="pick-bike"]')).toHaveCount(4);
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.prefs.bikeId).not.toBe(3);
    expect(stored.prefs.bikeId).toBe(1);
    expect(stored.bikes).toHaveLength(4);

    // Reloading tab B must NOT land in the protected state: editing stays
    // enabled and the deleted bike stays gone.
    await page2.reload();
    await expect(view(page2)).toBeVisible();
    await expect(root(page2)).not.toContainText("couldn't be read");
    await expect(root(page2)).not.toContainText('Editing is paused');
    await expect(root(page2).locator('[data-tpc-action="pick-bike"][data-id="3"]')).toHaveCount(0);
    await expect(root(page2).locator('[data-tpc-action="pick-bike"][data-id="1"]')).toHaveAttribute('aria-pressed', 'true');
    await root(page2).locator('[data-tpc-action="pick-bike"][data-id="2"]').click();
    await expect(root(page2).locator('[data-tpc-action="pick-bike"][data-id="2"]')).toHaveAttribute('aria-pressed', 'true');
    await page2.close();
  });

  test('Settings: rider weight, units, city panel pick, and current-location fallback', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    await root(page).getByRole('button', { name: 'Settings' }).click();
    await expect(root(page).getByRole('heading', { name: 'Settings' })).toBeVisible();
    // The pill nav is hidden while Settings is open.
    await expect(root(page).locator('.tpc_pill_nav')).toHaveCount(0);

    // Rider weight.
    await root(page).locator('[data-tpc-rider]').fill('180');
    await root(page).locator('[data-tpc-action="save-rider"]').click();
    await expect(root(page)).toContainText('Rider weight saved');
    let stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.riderWeightLb).toBe(180);

    // City panel: closed header shows the current place; a pick applies + collapses.
    await expect(root(page).locator('#tpc-city-panel')).toHaveCount(0);
    await root(page).locator('.tpc_city_header').click();
    await expect(root(page).locator('#tpc-city-panel')).toBeVisible();
    await root(page).locator('[data-tpc-action="pick-city"][data-id="chicago"]').click();
    await expect(root(page).locator('#tpc-city-panel')).toHaveCount(0);
    await expect(root(page).locator('.tpc_city_header_label')).toHaveText('Chicago, Illinois');
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.location).toMatchObject({ mode: 'city', cityId: 'chicago', label: 'Chicago, Illinois' });

    // Current location without permission falls back to the saved city, with a message.
    await root(page).locator('[data-tpc-action="current-location"]').click();
    await expect(root(page).getByRole('alert')).toContainText('still using Chicago, Illinois');
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.location.cityId).toBe('chicago');

    // Units: switch to metric and see bar on Home.
    await root(page).locator('[data-tpc-action="units"][data-id="metric"]').click();
    await root(page).locator('[data-tpc-action="settings-back"]').click();
    await expect(root(page).locator('.tpc_sticky')).toContainText('bar');
    await expect(root(page).locator('.tpc_panel')).toContainText('kg');
  });

  test('export → reset → import round trip restores identical state', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    await root(page).getByRole('button', { name: 'Settings' }).click();

    const downloadPromise = page.waitForEvent('download');
    await root(page).locator('[data-tpc-action="export"]').click();
    const download = await downloadPromise;
    const exportFile = test.info().outputPath('tpc-export.json');
    await download.saveAs(exportFile);
    const exported = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
    expect(exported.bikeCount).toBe(5);
    expect(exported.bikes.map((b) => b.name)).toEqual(fixture.bikes.map((b) => b.name));

    // Wipe via Reset.
    await root(page).locator('[data-tpc-action="reset"]').click();
    await root(page).locator('[data-tpc-action="reset-confirm"]').click();
    await expect(root(page)).toContainText('Calculator data has been reset.');
    let stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes).toHaveLength(0);

    // Import the export back into the empty store — no replace prompt needed.
    await root(page).locator('[data-tpc-import-file]').setInputFiles(exportFile);
    await expect(root(page)).toContainText('Imported 5 bikes.');
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes.map((b) => b.name)).toEqual(fixture.bikes.map((b) => b.name));
    expect(stored.riderWeightLb).toBe(215);
    expect(stored.prefs).toEqual(fixture.prefs);

    // A second import over the now non-empty garage asks for replace first.
    await root(page).locator('[data-tpc-import-file]').setInputFiles(fixturePath);
    await expect(root(page)).toContainText('Replace everything?');
    await root(page).locator('[data-tpc-action="import-cancel"]').click();
    await expect(root(page)).toContainText('Import cancelled — nothing was changed.');
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes).toHaveLength(5);
  });

  test('weather failure shows the honest unavailable state', async ({ page }) => {
    await page.route('https://geocoding-api.open-meteo.com/**', (route) => route.abort());
    await page.route('https://api.open-meteo.com/**', (route) => route.abort());
    await openSeeded(page);
    await expect(root(page)).toContainText('Weather unavailable right now.');
    await expect(root(page)).toContainText('no guessing here');
  });

  test('polish: back link, sticky bar, headings, scrim and launcher card follow the theme', async ({ page }) => {
    await mockWeather(page);
    // Light theme (default): back link is TPC ink, not the shell's near-white
    // fallback; the sticky bar sits on the light surface with ink text.
    await openSeeded(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const back = view(page).locator('.ecosystem_nav_back');
    await expect(back).toHaveCSS('color', 'rgb(28, 31, 24)');
    const sticky = root(page).locator('.tpc_sticky');
    await expect(sticky).toHaveCSS('background-color', 'rgb(246, 244, 236)');
    await expect(root(page).locator('.tpc_sticky_pressures')).toHaveCSS('color', 'rgb(28, 31, 24)');
    // Headings render Montserrat (LLT's stack), not the browser default.
    await expect(root(page).locator('.tpc_title')).toHaveCSS('font-family', /Montserrat/);
    // The pill nav shell carries the bottom scrim veil (house pattern).
    const scrim = await root(page).locator('.tpc_pill_nav_shell').evaluate((el) => {
      const p = getComputedStyle(el, '::before');
      return { content: p.content, backdrop: p.backdropFilter, mask: p.maskImage, pointer: p.pointerEvents };
    });
    expect(scrim.content).not.toBe('none');
    expect(scrim.backdrop).toContain('blur(14px)');
    expect(scrim.mask).toContain('linear-gradient');
    // LWVD-style smooth top edge: the mask fades in from transparent,
    // so there is no sharp horizontal line at the veil's top.
    expect(scrim.mask).toContain('rgba(0, 0, 0, 0)'); // transparent, serialized
    expect(scrim.pointer).toBe('none');
    // The big pressure panel stays dark in light mode (prototype by design).
    await expect(root(page).locator('.tpc_panel')).toHaveCSS('background-color', 'rgb(23, 26, 20)');

    // Dark theme: back link flips to the cream text token and the sticky
    // bar returns to the dark ink panel with cream text.
    await page.addInitScript(() => localStorage.setItem('landos_world_appearance_preference_v1', 'dark'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(back).toHaveCSS('color', 'rgb(237, 234, 226)');
    await expect(sticky).toHaveCSS('background-color', 'rgb(11, 13, 10)');
    await expect(root(page).locator('.tpc_sticky_pressures')).toHaveCSS('color', 'rgb(237, 234, 226)');

    // Launcher card: TPC's accent tokens are ink/amber, not purple.
    await page.goto('/#/');
    const cardAccent = await page.locator('#open-tire-pressure-calculator').evaluate((btn) => {
      const card = btn.closest('section');
      const cs = getComputedStyle(card);
      return { accent: cs.getPropertyValue('--app-accent').trim(), bg: cs.getPropertyValue('--app-accent-bg').trim() };
    });
    expect(cardAccent).toEqual({ accent: '#f2a007', bg: '#171a14' });
  });

  test('body text uses the Montserrat UI stack and the pill veil spans the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockWeather(page);
    await openSeeded(page);
    // Wait for the weather card (Dress For It list + Open-Meteo meta line).
    await expect(root(page)).toContainText('Open-Meteo');
    // Representative body text — none of these carry their own font-family,
    // so they must resolve to the root UI stack (Montserrat), not the
    // shell's serif default. Covers a list item, the meta line, a button
    // sublabel (inside a <button>, so form controls must inherit too) and
    // hydration/fueling card copy.
    await expect(root(page).locator('.tpc_clothing_item').first()).toHaveCSS('font-family', /Montserrat/);
    await expect(root(page).locator('.tpc_fineprint', { hasText: 'Open-Meteo' })).toHaveCSS('font-family', /Montserrat/);
    await expect(root(page).locator('.tpc_choice_hint').first()).toHaveCSS('font-family', /Montserrat/);
    await expect(root(page).locator('.tpc_card_main').first()).toHaveCSS('font-family', /Montserrat/);
    // The gauge numbers keep their deliberate monospace (prototype design).
    await expect(root(page).locator('.tpc_gauge_num').first()).toHaveCSS('font-family', /monospace/);
    // The scrim veil extends 16px past each side of the near-full-width
    // pill (LWVD geometry), reaching the screen edges at phone width,
    // and starts at the pill's top border.
    const veil = await root(page).locator('.tpc_pill_nav_shell').evaluate((el) => {
      const p = getComputedStyle(el, '::before');
      return { width: parseFloat(p.width), top: p.top, viewportWidth: window.innerWidth, backdrop: p.backdropFilter, mask: p.maskImage, pointer: p.pointerEvents };
    });
    expect(veil.width).toBe(veil.viewportWidth);
    expect(veil.top).toBe('0px');
    expect(veil.mask).toContain('rgba(0, 0, 0, 0)'); // transparent, serialized
    expect(veil.backdrop).toContain('blur(14px)');
    expect(veil.pointer).toBe('none');
    // The veil sits on an unfiltered shell and the frosted blur on the
    // inner pill: a backdrop-filter on the veil's parent would create
    // a backdrop root and the veil could not blur the page behind it.
    const filters = await root(page).locator('.tpc_pill_nav_shell').evaluate((shell) => ({
      shell: getComputedStyle(shell).backdropFilter,
      pill: getComputedStyle(shell.querySelector('.tpc_pill_nav')).backdropFilter,
    }));
    expect(filters.shell).toBe('none');
    expect(filters.pill).toContain('blur(18px)');
    // The pill spans near viewport width like LWVD's navbar:
    // min(calc(100vw - 32px), 398px) = 358px at 390px, with the two
    // buttons sharing the width equally.
    const pillGeo = await root(page).locator('.tpc_pill_nav').evaluate((el) => ({
      pill: el.getBoundingClientRect().width,
      items: [...el.querySelectorAll('.tpc_pill_item')].map((b) => b.getBoundingClientRect().width),
    }));
    expect(pillGeo.pill).toBe(358);
    expect(pillGeo.items[0]).toBeCloseTo(pillGeo.items[1], 0);
    expect(pillGeo.items[0]).toBeGreaterThan(150);

    // Dark theme: same root font and full-width veil.
    await page.addInitScript(() => localStorage.setItem('landos_world_appearance_preference_v1', 'dark'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(root(page)).toContainText('Open-Meteo');
    await expect(root(page).locator('.tpc_clothing_item').first()).toHaveCSS('font-family', /Montserrat/);
    const darkVeil = await root(page).locator('.tpc_pill_nav_shell').evaluate((el) => parseFloat(getComputedStyle(el, '::before').width));
    expect(darkVeil).toBe(390);
  });

  test('pill and veil cap at LWVD widths above phone size', async ({ page }) => {
    // Desktop width: LWVD's navbar caps at 398px (veil 398+32=430px),
    // so at 834px the pill must NOT stretch across the viewport.
    await page.setViewportSize({ width: 834, height: 1000 });
    await mockWeather(page);
    await openSeeded(page);
    await expect(root(page)).toContainText('Open-Meteo');
    const veil = await root(page).locator('.tpc_pill_nav_shell').evaluate((el) => {
      const p = getComputedStyle(el, '::before');
      return { width: parseFloat(p.width), top: p.top, viewportWidth: window.innerWidth, mask: p.maskImage, pointer: p.pointerEvents, pillWidth: el.querySelector('.tpc_pill_nav').getBoundingClientRect().width };
    });
    expect(veil.viewportWidth).toBe(834);
    expect(veil.width).toBe(430);
    expect(veil.pillWidth).toBe(398);
    expect(veil.top).toBe('0px');
    expect(veil.mask).toContain('rgba(0, 0, 0, 0)'); // transparent, serialized
    expect(veil.pointer).toBe('none');
  });

  test('numeric form controls keep their deliberate monospace', async ({ page }) => {
    await mockWeather(page);
    await openSeeded(page);
    // Duration presets are <button>s carrying their own monospace rule —
    // the form-control inherit rule must not override it.
    await expect(root(page).locator('.tpc_duration_preset').first()).toHaveCSS('font-family', /monospace/);
    // Garage edit form: the numeric draft inputs carry .tpc_num and must
    // compute to monospace, while the (non-numeric) name input keeps the
    // Montserrat UI stack via the form-control inherit rule.
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await root(page).locator('[data-tpc-action="edit-bike"]').first().click();
    await expect(root(page).locator('[data-tpc-draft="frontMm"]')).toHaveCSS('font-family', /monospace/);
    await expect(root(page).locator('[data-tpc-draft="weight"]')).toHaveCSS('font-family', /monospace/);
    await expect(root(page).locator('[data-tpc-draft="name"]')).toHaveCSS('font-family', /Montserrat/);
    // Settings: the rider-weight input is also a .tpc_num input.
    await root(page).getByRole('button', { name: 'Settings' }).click();
    await expect(root(page).locator('[data-tpc-rider]')).toHaveCSS('font-family', /monospace/);
  });

  test('direct route works while the app is hidden in saved launcher preferences', async ({ page }) => {
    await mockWeather(page);
    await page.goto('/#/settings');
    const toggle = page.locator('[data-my-app-id="tire-pressure-calculator"]');
    await expect(toggle).toBeVisible();
    await toggle.uncheck();
    await page.goto('/#/');
    await expect(page.locator('#open-tire-pressure-calculator')).toHaveCount(0);
    // The route itself still opens the app (empty first-run state).
    await openFresh(page);
    await expect(root(page)).toContainText('No bikes in the garage yet.');
    await expect(page).toHaveTitle(/Tire Pressure Calculator/);
  });
  test('Garage miles: starting baseline + tagged LWWT rides, retired total kept', async ({ page }) => {
    await mockWeather(page);
    await page.goto('/#/');
    await page.evaluate(() => {
      const bike = (id, name, extra = {}) => ({ id, name, frontMm: 42, rearMm: 42, setup: 'tubeless', brake: 'disc', weightLb: 15, ...extra });
      window.localStorage.setItem('lando-world:tire-pressure-calculator:v1', JSON.stringify({
        version: 1,
        bikes: [
          bike(2, 'Quick Silver', { startingMiles: 60 }),
          bike(3, 'Madone', { retired: true, startingMiles: 5000 }),
          bike(4, 'El Toro Rojo'),
        ],
        riderWeightLb: 215,
        location: { mode: 'city', cityId: 'nashville', label: 'Nashville, Tennessee', lat: 36.16589, lon: -86.78444 },
        prefs: { bikeId: 2, surface: 'greenway', rideType: 'endurance', durationMin: 120, unitSystem: 'imperial', wetAdjust: false },
      }));
      const ride = (id, template, place, bikeId, distanceKm) => ({
        id, date: '2026-12-24', template, place, week: 1, phase: 'Foundation', notes: '', feeling: '',
        durationMin: 60, bikeTag: null, bikeId, distanceKm, createdAt: '2026-12-24T00:00:00.000Z',
        exercises: [{ name: 'Free ride', order: 0, sets: [{ setNumber: 1, loadLb: null, reps: null, minutes: 60, watts: null, rpe: null, done: true }] }],
      });
      window.localStorage.setItem('lando-world:workout-tracker:v1', JSON.stringify({
        version: 2,
        sessions: [
          ride(1, 'FreeRide', 'outdoors', 2, 77.505), // 48.2 mi
          ride(2, 'Bike2', 'trainer', 2, 32.187), // indoor 20.0 mi — counts
          ride(3, 'FreeRide', 'outdoors', 3, 16.0935), // retired bike: +10 mi
        ],
      }));
    });
    await page.goto('/#/tire-pressure-calculator');
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await expect(root(page)).toContainText('42/42 mm · tubeless · disc brakes · 15 lb · 128 mi');
    await expect(root(page).locator('.tpc_card--retired')).toContainText('5,010 mi');
    await expect(root(page)).toContainText('El Toro Rojo');
    await expect(root(page)).toContainText('· 0 mi');

    // Starting miles edits through the form; negative is refused.
    await root(page).locator('[data-tpc-action="edit-bike"][data-id="4"]').click();
    await root(page).getByLabel('Starting miles').fill('-5');
    await root(page).locator('[data-tpc-action="save-edit-bike"]').click();
    await expect(root(page)).toContainText('Starting miles needs to be 0 or more');
    await root(page).getByLabel('Starting miles').fill('250');
    await root(page).locator('[data-tpc-action="save-edit-bike"]').click();
    await expect(root(page)).toContainText('· 250 mi');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes.find((b) => b.id === 4).startingMiles).toBe(250);
  });

  test('deleted bike ids are never reused: a new bike does not inherit ride miles', async ({ page }) => {
    await mockWeather(page);
    await page.goto('/#/');
    await page.evaluate(() => {
      window.localStorage.setItem('lando-world:tire-pressure-calculator:v1', JSON.stringify({
        version: 1,
        bikes: [{ id: 1, name: 'Old Bike', frontMm: 42, rearMm: 42, setup: 'tubeless', brake: 'disc', weightLb: 15 }],
        riderWeightLb: 215,
        location: { mode: 'city', cityId: 'nashville', label: 'Nashville, Tennessee', lat: 36.16589, lon: -86.78444 },
        prefs: { bikeId: 1, surface: 'greenway', rideType: 'endurance', durationMin: 120, unitSystem: 'imperial', wetAdjust: false },
      }));
      window.localStorage.setItem('lando-world:workout-tracker:v1', JSON.stringify({
        version: 2,
        sessions: [{
          id: 1, date: '2026-12-24', template: 'FreeRide', place: 'outdoors', week: 1, phase: 'Foundation',
          notes: '', feeling: '', durationMin: 180, bikeTag: null, bikeId: 1, distanceKm: 100,
          createdAt: '2026-12-24T00:00:00.000Z',
          exercises: [{ name: 'Free ride', order: 0, sets: [{ setNumber: 1, loadLb: null, reps: null, minutes: 180, watts: null, rpe: null, done: true }] }],
        }],
      }));
    });
    await page.goto('/#/tire-pressure-calculator');
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'Garage' }).click();
    await expect(root(page)).toContainText('Old Bike');
    await expect(root(page)).toContainText('· 62 mi');

    // Delete bike #1 (two taps), then add a new bike.
    await root(page).locator('[data-tpc-action="edit-bike"][data-id="1"]').click();
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await root(page).locator('[data-tpc-action="delete-bike"]').click();
    await expect(root(page)).not.toContainText('Old Bike');
    await root(page).locator('[data-tpc-action="show-add-bike"]').click();
    const addForm = root(page).locator('.tpc_card--accent');
    await addForm.locator('[data-tpc-draft="name"]').fill('New Bike');
    await root(page).locator('[data-tpc-action="save-add-bike"]').click();

    // The new bike starts at zero — the deleted bike's 62 mi stay orphaned.
    await expect(root(page)).toContainText('New Bike');
    await expect(root(page)).toContainText('· 0 mi');
    await expect(root(page)).not.toContainText('62 mi');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.bikes).toHaveLength(1);
    expect(stored.bikes[0].id).not.toBe(1);
    expect(stored.nextBikeId).toBe(stored.bikes[0].id + 1);
  });

});
