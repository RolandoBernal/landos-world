import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE_KEY = 'lando-world:workout-tracker:v1';
const fixturePath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'workout-tracker-export.json');
const view = (page) => page.locator('#workout-tracker-view');
const root = (page) => page.locator('#workout-tracker-root');

async function openFresh(page) {
  await page.goto('/#/');
  await page.evaluate((key) => window.localStorage.removeItem(key), STORAGE_KEY);
  await page.goto('/#/workout-tracker');
  await expect(view(page)).toBeVisible();
}

test.describe('Workout Tracker (LWWT)', () => {
  test('logs a strength session that lands in History and Progress', async ({ page }) => {
    await openFresh(page);
    await expect(root(page).getByText('First session · Week 1')).toBeVisible();
    await expect(root(page).getByRole('heading', { name: /Day A/ }).first()).toBeVisible();

    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await expect(root(page).getByRole('heading', { name: /Squat \+ Push/ })).toBeVisible();
    const load = root(page).getByLabel('Load in pounds, set 1 of Barbell back squat');
    await load.fill('100');
    await root(page).getByLabel('Reps, set 1 of Barbell back squat').fill('8');
    await root(page).getByRole('button', { name: 'Mark set 1 of Barbell back squat done' }).click();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();

    // Saving returns to History with the new session listed.
    await expect(root(page).getByRole('button', { name: /Day A/ }).first()).toBeVisible();
    await expect(root(page)).toContainText('800 lb moved');

    await root(page).getByRole('button', { name: 'Progress' }).click();
    const select = root(page).getByLabel('Exercise');
    await expect(select).toBeVisible();
    await select.selectOption('Barbell back squat');
    await expect(root(page)).toContainText('100');
    await expect(root(page)).toContainText('800 lb total');
  });

  test('imports the synthetic export fixture and persists across reload', async ({ page }) => {
    await openFresh(page);
    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('heading', { name: 'Settings' })).toBeVisible();
    await root(page).locator('[data-wt-import-file]').setInputFiles(fixturePath);
    await expect(root(page)).toContainText('Imported 4 sessions.');

    await page.locator('#lwwt_settings_toggle').click();
    await root(page).getByRole('button', { name: 'History' }).click();
    await expect(root(page)).toContainText('Free Ride');
    await expect(root(page)).toContainText('FTP Progression 1');

    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'History' }).click();
    await expect(root(page)).toContainText('Free Ride');
    const stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    expect(JSON.parse(stored).sessions).toHaveLength(4);
  });

  test('direct route works while the app is hidden in saved launcher preferences', async ({ page }) => {
    // Hide Workout Tracker through Settings -> My Apps, like a saved preference.
    await page.goto('/#/settings');
    const toggle = page.locator('[data-my-app-id="workout-tracker"]');
    await expect(toggle).toBeVisible();
    await toggle.uncheck();
    await page.goto('/#/');
    await expect(page.locator('#open-workout-tracker')).toHaveCount(0);
    // The route itself still opens the app.
    await page.goto('/#/workout-tracker');
    await expect(view(page)).toBeVisible();
    await expect(root(page).getByText('First session · Week 1')).toBeVisible();
  });

  test('two open tabs keep both saved sessions (no stale overwrite)', async ({ context }) => {
    const page1 = await context.newPage();
    await openFresh(page1);
    const page2 = await context.newPage();
    await page2.goto('/#/workout-tracker');
    await expect(view(page2)).toBeVisible();

    // Tab 1 logs a strength session.
    await root(page1).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await root(page1).getByRole('button', { name: 'Finish & save session' }).click();
    await expect(root(page1).getByRole('button', { name: /Day A/ }).first()).toBeVisible();

    // Tab 2 was loaded before tab 1 saved; its save must merge, not overwrite.
    await root(page2).getByRole('button', { name: 'Start Free Ride', exact: true }).click();
    await root(page2).getByRole('button', { name: 'Finish & save session' }).click();
    await expect(root(page2)).toContainText('Free Ride');
    const stored = await page2.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    expect(JSON.parse(stored).sessions).toHaveLength(2);
  });

  test('the post-save confirmation does not scroll the launcher', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    // Leave for the launcher before the 900 ms confirmation settles.
    await page.locator('#workout-tracker-view .ecosystem_nav_back').click();
    await expect(page.locator('#lando-home-view')).toBeVisible();
    // The shell queues its own navigation scroll reset for the next
    // animation frame (resetEcosystemScrollPosition). Wait two frames for
    // that reset to land, so the scroll position set below can only be
    // moved by the LWWT delayed callback this test is about.
    await page.waitForFunction(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.scrollY === 0)));
    }));
    await page.evaluate(() => window.scrollTo(0, 300));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await page.waitForTimeout(1400);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('the view keeps the shell page top space so the header clears the status bar', async ({ page }) => {
    await openFresh(page);
    // Desktop Chromium reports a zero safe-area inset, so the top space
    // resolves to its 1rem floor; on a notched iPhone it resolves to the
    // inset instead. Either way the container must carry the padding the
    // ecosystem nav's negative margin assumes.
    const paddingTop = await view(page).evaluate((el) => window.getComputedStyle(el).paddingTop);
    expect(paddingTop).toBe('16px');
    const backTop = await page.locator('#workout-tracker-view .ecosystem_nav_back').evaluate((el) => el.getBoundingClientRect().top);
    expect(backTop).toBeGreaterThanOrEqual(0);
  });

  test('exercise guide sheet shows the local illustration', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'View guide: Barbell back squat' }).first().click();
    const sheet = root(page).locator('.wt_sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: 'Barbell back squat' })).toBeVisible();
    const img = sheet.locator('img').first();
    await expect(img).toHaveAttribute('src', /assets\/workout-tracker\/barbell-back-squat\.webp/);
    await expect.poll(() => img.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
    await sheet.getByRole('button', { name: /Close demo/ }).click();
    await expect(sheet).toHaveCount(0);
  });
});
