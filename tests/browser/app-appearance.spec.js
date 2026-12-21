import { test, expect } from '@playwright/test';

const PREFERENCE_KEY = 'landos_world_appearance_preference_v1';
const OVERRIDES_KEY = 'landos_world_app_appearance_overrides_v1';

async function seedAppearance(page, { preference = 'dark', overrides = null } = {}) {
  await page.addInitScript(({ preferenceKey, overridesKey, preferenceValue, overridesValue }) => {
    if (sessionStorage.getItem('app-appearance-seeded')) return;
    sessionStorage.setItem('app-appearance-seeded', '1');
    localStorage.setItem(preferenceKey, preferenceValue);
    if (overridesValue) localStorage.setItem(overridesKey, JSON.stringify(overridesValue));
    else localStorage.removeItem(overridesKey);
  }, {
    preferenceKey: PREFERENCE_KEY,
    overridesKey: OVERRIDES_KEY,
    preferenceValue: preference,
    overridesValue: overrides,
  });
}

const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);
const bodyBackground = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const row = (page, id) => page.locator(`[data-app-appearance-row="${id}"]`);
const option = (page, id, value) => page.locator(`[data-app-appearance-for="${id}"][data-app-appearance-option="${value}"]`);

test('App appearance is collapsed by default, lists 11 apps, and never Death on Notecards', async ({ page }) => {
  await seedAppearance(page);
  await page.goto('/#/settings');
  const toggle = page.locator('#app-appearance-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#app-appearance-body')).toBeHidden();
  await expect(page.locator('.lando_settings_help').first()).toContainText('default for Lando');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#app-appearance-body')).toBeVisible();
  await expect(page.locator('[data-app-appearance-row]')).toHaveCount(11);
  await expect(row(page, 'death-on-notecards')).toHaveCount(0);
  await expect(row(page, 'levi-school-agenda')).toContainText("Levi's School Agenda (LSA)");
  await expect(row(page, 'lee-lees-tracker')).toContainText('Lee-Lee');
  // Every row starts on Default, following the global Dark preference.
  await expect(option(page, 'levi-school-agenda', 'default')).toBeChecked();
  await expect(page.locator('label.appearance_option:has(> [data-app-appearance-for="levi-school-agenda"][data-app-appearance-option="default"])')).toHaveClass(/is-selected/);
  expect(await theme(page)).toBe('dark');
  await toggle.click();
  await expect(page.locator('#app-appearance-body')).toBeHidden();
});

test('LSA Light under a Dark global: app is light, launcher and Settings stay dark, choice persists', async ({ page }) => {
  await seedAppearance(page);
  await page.goto('/#/settings');
  await page.locator('#app-appearance-toggle').click();
  await option(page, 'levi-school-agenda', 'light').click();
  await expect(option(page, 'levi-school-agenda', 'light')).toBeChecked();
  // Settings itself always shows the global theme.
  expect(await theme(page)).toBe('dark');
  expect(await page.evaluate((key) => localStorage.getItem(key), OVERRIDES_KEY))
    .toBe(JSON.stringify({ 'levi-school-agenda': 'light' }));

  await page.goto('/#/levi-school-agenda');
  await expect(page.locator('#levi-school-agenda-view')).toBeVisible();
  expect(await theme(page)).toBe('light');
  expect(await bodyBackground(page)).toBe('rgb(246, 248, 251)');
  expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content)).toBe('#f6f8fb');
  expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('light');

  await page.goto('/#/');
  await expect(page.locator('#lando-launcher')).toBeVisible();
  expect(await theme(page)).toBe('dark');
  expect(await bodyBackground(page)).toBe('rgb(0, 0, 0)');

  // Persistence across a full reload straight into the app.
  await page.goto('/#/levi-school-agenda');
  await page.reload();
  await expect(page.locator('#levi-school-agenda-view')).toBeVisible();
  expect(await theme(page)).toBe('light');

  // Back to Default: LSA follows the Dark global again.
  await page.goto('/#/settings');
  await page.locator('#app-appearance-toggle').click();
  await option(page, 'levi-school-agenda', 'default').click();
  await expect(option(page, 'levi-school-agenda', 'default')).toBeChecked();
  expect(await page.evaluate((key) => localStorage.getItem(key), OVERRIDES_KEY)).toBeNull();
  await page.goto('/#/levi-school-agenda');
  expect(await theme(page)).toBe('dark');
});

test('deep-link into an overridden app never paints the global theme', async ({ page }) => {
  await seedAppearance(page, { overrides: { 'levi-school-agenda': 'light' } });
  await page.addInitScript(() => {
    window.__themePaints = [];
    new MutationObserver(() => {
      const value = document.documentElement?.dataset?.theme;
      if (value && window.__themePaints.at(-1) !== value) window.__themePaints.push(value);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] });
  });
  await page.goto('/#/levi-school-agenda');
  await expect(page.locator('#levi-school-agenda-view')).toBeVisible();
  expect(await theme(page)).toBe('light');
  const paints = await page.evaluate(() => window.__themePaints);
  expect(paints).not.toContain('dark');
});

test('stored overrides for shell, external, and unknown routes are ignored', async ({ page }) => {
  await seedAppearance(page, {
    overrides: { settings: 'light', 'death-on-notecards': 'light', 'no-such-app': 'light', 'daily-chief-briefing': 'light' },
  });
  await page.goto('/#/no-such-app');
  await expect(page.locator('#lando-launcher')).toBeVisible();
  expect(await theme(page)).toBe('dark');
  // The removed briefing scaffolding route is unknown now: home + global.
  await page.goto('/#/daily-chief-briefing');
  await expect(page.locator('#lando-launcher')).toBeVisible();
  await expect(page.locator('#daily-chief-briefing-view')).toHaveCount(0);
  expect(await theme(page)).toBe('dark');
  await page.goto('/#/settings');
  expect(await theme(page)).toBe('dark');
  await page.locator('#app-appearance-toggle').click();
  await expect(row(page, 'death-on-notecards')).toHaveCount(0);
  await expect(page.locator('[data-app-appearance-row]')).toHaveCount(11);
});

test('global preference change does not stomp an override', async ({ page }) => {
  await seedAppearance(page, { overrides: { 'levi-school-agenda': 'light' } });
  await page.goto('/#/settings');
  await page.locator('[data-appearance-option="light"]').click();
  expect(await theme(page)).toBe('light');
  await page.locator('[data-appearance-option="dark"]').click();
  expect(await theme(page)).toBe('dark');
  await page.goto('/#/levi-school-agenda');
  expect(await theme(page)).toBe('light');
});

test('expanded App appearance fits a 320px viewport without horizontal overflow', async ({ page }) => {
  await seedAppearance(page, { preference: 'light' });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/#/settings');
  await page.locator('#app-appearance-toggle').click();
  await expect(page.locator('[data-app-appearance-row]')).toHaveCount(11);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await theme(page)).toBe('light');
});

test('native radios: arrow keys move and select, one Tab stop per group', async ({ page }) => {
  await seedAppearance(page); // global Dark
  await page.goto('/#/settings');

  // Global Appearance group (App appearance still collapsed, so these
  // role queries are unambiguous).
  const globalDark = page.getByRole('radio', { name: 'Dark' });
  const globalLight = page.getByRole('radio', { name: 'Light' });
  const globalSystem = page.getByRole('radio', { name: 'System' });
  await expect(globalDark).toBeChecked();
  await globalDark.focus();
  await expect(globalDark).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await expect(globalLight).toBeChecked();
  await expect(globalLight).toBeFocused();
  expect(await theme(page)).toBe('light');

  await page.keyboard.press('ArrowRight');
  await expect(globalDark).toBeChecked();
  await expect(globalDark).toBeFocused();
  expect(await theme(page)).toBe('dark');

  // ArrowDown wraps from the last option back to the first.
  await page.keyboard.press('ArrowDown');
  await expect(globalSystem).toBeChecked();
  await expect(globalSystem).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(globalDark).toBeChecked();
  expect(await theme(page)).toBe('dark');

  // One Tab stop: Tab leaves the group entirely, Shift+Tab returns to the
  // checked option (not to System or Light).
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.dataset?.appearanceOption)).toBeUndefined();
  await page.keyboard.press('Shift+Tab');
  await expect(globalDark).toBeFocused();

  // Per-app row: Default -> Light -> Dark -> Light by arrow keys alone.
  await page.locator('#app-appearance-toggle').click();
  const lsaRow = row(page, 'levi-school-agenda');
  const lsaDefault = lsaRow.getByRole('radio', { name: 'Default' });
  const lsaLight = lsaRow.getByRole('radio', { name: 'Light' });
  const lsaDark = lsaRow.getByRole('radio', { name: 'Dark' });
  await expect(lsaDefault).toBeChecked();
  await lsaDefault.focus();

  await page.keyboard.press('ArrowRight');
  await expect(lsaLight).toBeChecked();
  await expect(lsaLight).toBeFocused();
  expect(await page.evaluate((key) => localStorage.getItem(key), OVERRIDES_KEY))
    .toBe(JSON.stringify({ 'levi-school-agenda': 'light' }));
  // Settings itself still shows the Dark global.
  expect(await theme(page)).toBe('dark');

  await page.keyboard.press('ArrowRight');
  await expect(lsaDark).toBeChecked();
  expect(await page.evaluate((key) => localStorage.getItem(key), OVERRIDES_KEY))
    .toBe(JSON.stringify({ 'levi-school-agenda': 'dark' }));

  await page.keyboard.press('ArrowLeft');
  await expect(lsaLight).toBeChecked();

  // Tab leaves this group in one stop too.
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.name)).not.toBe('app-appearance-levi-school-agenda');

  await page.goto('/#/levi-school-agenda');
  expect(await theme(page)).toBe('light');
});

test('quota-exhausted override writes stay applied in memory across later changes', async ({ page }) => {
  await seedAppearance(page); // global Dark
  // Simulate localStorage quota exhaustion for the overrides key only;
  // every other write (preference, seeding) behaves normally. Registered
  // after seedAppearance so its init script runs first.
  await page.addInitScript((overridesKey) => {
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key, value) {
      if (key === overridesKey) {
        const error = new Error('quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      }
      return originalSetItem.call(this, key, value);
    };
  }, OVERRIDES_KEY);
  await page.goto('/#/settings');
  await page.locator('#app-appearance-toggle').click();

  await option(page, 'levi-school-agenda', 'light').click();
  await expect(option(page, 'levi-school-agenda', 'light')).toBeChecked();
  expect(await page.evaluate((key) => localStorage.getItem(key), OVERRIDES_KEY)).toBeNull();

  // Changing another app must not discard the unsaved LSA override.
  await option(page, 'weather', 'light').click();
  await expect(option(page, 'weather', 'light')).toBeChecked();
  await expect(option(page, 'levi-school-agenda', 'light')).toBeChecked();
  expect(await page.evaluate(() => window.LandosTheme.getState().appOverrides))
    .toEqual({ 'levi-school-agenda': 'light', weather: 'light' });
  expect(await page.evaluate((key) => localStorage.getItem(key), OVERRIDES_KEY)).toBeNull();

  // The unsaved override is effective, not just checked in Settings.
  await page.goto('/#/levi-school-agenda');
  await expect(page.locator('#levi-school-agenda-view')).toBeVisible();
  expect(await theme(page)).toBe('light');
});
