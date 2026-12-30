import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE_KEY = 'lando-world:workout-tracker:v1';
const fixturePath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'workout-tracker-export.json');
// A real Wahoo ELEMNT FIT file (the Dec 1 indoor SYSTM ride: ~35 min timer
// time, trainer GPS spread) — used to exercise the FIT import end to end.
const fitPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'sample-ride.fit');
const view = (page) => page.locator('#workout-tracker-view');
const root = (page) => page.locator('#workout-tracker-root');

async function openFresh(page) {
  await page.goto('/#/');
  await page.evaluate((key) => {
    window.localStorage.removeItem(key);
    window.localStorage.removeItem('lando-world:workout-tracker:rest-seconds:v1');
  }, STORAGE_KEY);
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
    const load = root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat');
    await load.fill('50');
    await root(page).getByLabel('Reps, set 1 of Double kettlebell front squat').fill('8');
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();

    // Saving returns to History with the new session listed.
    await expect(root(page).getByRole('button', { name: /Day A/ }).first()).toBeVisible();
    await expect(root(page).locator('.wt_tile_value', { hasText: '800 lb' })).toBeVisible();

    await root(page).getByRole('button', { name: 'Progress' }).click();
    const chip = root(page).getByRole('button', { name: 'Double kettlebell front squat', exact: true });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(root(page)).toContainText('This Week');
    await expect(root(page)).toContainText('Best set 50 lb each × 8');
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

  test('Free Ride FIT import fills the logger and lands in History Ride Metrics', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Free Ride', exact: true }).click();
    await expect(root(page).getByText('Rode it on the Wahoo?')).toBeVisible();
    await root(page).locator('[data-wt-fit-file]').setInputFiles(fitPath);
    // The indoor file: 35 min, trainer place from its tiny GPS spread.
    await expect(root(page)).toContainText('From the file: 35 min · 19.9 km');
    await expect(root(page)).toContainText('NP 180 W');
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();

    await expect(root(page).getByRole('button', { name: /Free Ride session/ })).toBeVisible();
    const stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    const [session] = JSON.parse(stored).sessions;
    expect(session.template).toBe('FreeRide');
    expect(session.normalizedPower).toBe(180);
    expect(session.avgPower).toBe(154);
    expect(session.distanceKm).toBeCloseTo(19.92, 1);

    await root(page).getByRole('button', { name: /Free Ride session/ }).click();
    await expect(root(page).getByText('Ride Metrics', { exact: true })).toBeVisible();
    await expect(root(page)).toContainText('19.9 km · 12.4 mi · NP 180 W · Avg 154 W');
  });

  test('Bike 1 FIT import of a short file asks for manual ticking (partial)', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Bike 1 workout', exact: true }).click();
    await expect(root(page).getByText('Rode it on the Wahoo?')).toBeVisible();
    await root(page).locator('[data-wt-fit-file]').setInputFiles(fitPath);
    // 35 min against the 66-minute FTP1 plan: partial, nothing pre-ticked.
    await expect(root(page)).toContainText('Partial workout — tick the sets you completed.');
    const doneButtons = root(page).locator('.wt_done_btn[aria-pressed="true"]');
    await expect(doneButtons).toHaveCount(0);
  });

  test('Bike 1 Half Monty FIT import auto-ticks a full workout', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Bike 1 workout', exact: true }).click();
    await root(page).getByRole('button', { name: /Half Monty — fitness test/ }).click();
    await root(page).locator('[data-wt-fit-file]').setInputFiles(fitPath);
    // The file's 2104 s timer covers ≥95% of the 2100 s Half Monty plan.
    await expect(root(page)).toContainText('Full workout in file — all sets ticked.');
    const total = await root(page).locator('.wt_done_btn').count();
    const ticked = await root(page).locator('.wt_done_btn[aria-pressed="true"]').count();
    expect(total).toBeGreaterThan(0);
    expect(ticked).toBe(total);
  });

  test('a FIT read that finishes after leaving the workout cannot touch the next one', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Bike 1 workout', exact: true }).click();
    await expect(root(page).getByText('Rode it on the Wahoo?')).toBeVisible();
    // Hold the file read until the test releases it, so the import is
    // still in flight while the user moves on.
    await page.evaluate(() => {
      const original = File.prototype.arrayBuffer;
      window.__releaseFitRead = null;
      File.prototype.arrayBuffer = function () {
        const file = this;
        return new Promise((resolve) => { window.__releaseFitRead = () => resolve(original.call(file)); });
      };
    });
    await root(page).locator('[data-wt-fit-file]').setInputFiles(fitPath);
    // Cancel Bike 1 and open Day A before the read completes.
    await root(page).getByRole('button', { name: 'Cancel session' }).click();
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    const dateInput = root(page).locator('input[type="date"]');
    const before = await dateInput.inputValue();
    expect(before).not.toBe('2026-12-01');
    await page.evaluate(() => window.__releaseFitRead());
    await page.waitForTimeout(300);
    // The Dec 1 file must not rewrite Day A: same date, no import summary.
    await expect(dateInput).toHaveValue(before);
    await expect(root(page)).not.toContainText('From the file:');
  });

  test('history items open a session page like LLT, with a way back to the list', async ({ page }) => {
    await openFresh(page);
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).locator('[data-wt-import-file]').setInputFiles(fixturePath);
    await expect(root(page)).toContainText('Imported 4 sessions.');
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).getByRole('button', { name: 'History' }).click();

    const row = root(page).getByRole('button', { name: /Free Ride session/ });
    await expect(row.locator('.wt_history_chev')).toHaveText('›');
    await row.click();

    // The list is replaced by the session page: back button, title, detail.
    await expect(root(page).getByRole('button', { name: '← All Sessions' })).toBeVisible();
    await expect(root(page).getByRole('heading', { name: /Free Ride/ })).toBeVisible();
    await expect(root(page)).toContainText('Synthetic fixture ride.');
    await expect(root(page).getByRole('button', { name: 'Edit session' })).toBeVisible();
    await expect(root(page).getByRole('button', { name: /Bike 2 session/ })).toHaveCount(0);

    await root(page).getByRole('button', { name: '← All Sessions' }).click();
    await expect(root(page).getByRole('button', { name: /Bike 2 session/ })).toBeVisible();
    await expect(root(page).getByRole('button', { name: '← All Sessions' })).toHaveCount(0);
  });

  test('history cards show stat tiles, Time first, feeling in full', async ({ page }) => {
    await openFresh(page);
    const set = (setNumber, fields) => ({ setNumber, loadLb: null, reps: null, minutes: null, watts: null, rpe: null, done: true, ...fields });
    const sessions = [
      {
        id: 2, date: '2026-12-21', template: 'FreeRide', place: 'outdoors', week: 1, phase: 'Foundation',
        notes: '', feeling: 'Solid', durationMin: null, bikeTag: null, createdAt: '2026-12-21T00:00:00.000Z',
        distanceKm: 32.8, normalizedPower: 213, avgHr: 138,
        exercises: [{ name: 'Free ride', order: 0, sets: [set(1, { minutes: 87, rpe: 6 })] }],
      },
      {
        id: 1, date: '2026-12-17', template: 'C', place: 'gym', week: 1, phase: 'Foundation',
        notes: '', feeling: 'Steady, Tired legs', durationMin: 52, bikeTag: null, createdAt: '2026-12-17T00:00:00.000Z',
        exercises: [
          { name: 'Kettlebell deadlift', order: 0, sets: [set(1, { loadLb: 70, reps: 10, rpe: 7 }), set(2, { loadLb: 70, reps: 10, rpe: 7 })] },
          { name: 'Goblet squat', order: 1, sets: [set(1, { loadLb: 35, reps: 8, rpe: 6 })] },
        ],
      },
    ];
    const payload = { version: 1, exportedAt: '2026-12-22T00:00:00.000Z', sessionCount: 2, setCount: 4, sessions };
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).locator('[data-wt-import-file]').setInputFiles({ name: 'seed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
    await expect(root(page)).toContainText('Imported 2 sessions.');
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).getByRole('button', { name: 'History' }).click();

    const ride = root(page).getByRole('button', { name: /Free Ride session/ });
    await expect(ride.locator('.wt_tile_label')).toHaveText(['Time', 'Distance', 'NP']);
    await expect(ride.locator('.wt_tile_value')).toHaveText(['1 h 27 min', '32.8 km', '213 W']);
    await expect(ride.locator('.wt_feeling_pill')).toHaveText('Solid');
    await expect(ride).toContainText('RPE 6');
    await expect(ride).not.toContainText('1/1 sets');

    // Strength: logged duration is the Time tile, first, same as rides.
    const strength = root(page).getByRole('button', { name: /Day C session/ });
    await expect(strength.locator('.wt_tile_label')).toHaveText(['Time', 'Sets', 'Volume']);
    await expect(strength.locator('.wt_tile_value')).toHaveText(['52 min', '3/3', '1,680 lb']);
    await expect(strength.locator('.wt_feeling_pill')).toHaveText('Steady, Tired legs');
    await expect(strength).toContainText('Kettlebell deadlift, Goblet squat');
  });

  test('history card fits mobile width with all seven feelings; logged duration wins over summed sets', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openFresh(page);
    const set = (setNumber, fields) => ({ setNumber, loadLb: null, reps: null, minutes: null, watts: null, rpe: null, done: true, ...fields });
    // FTP shape: 10 + 5x6 + 10 = 50 summed set minutes; the Wahoo clock
    // (with recoveries) is the logged 66.
    const ftpExercises = [
      { name: 'Warm-up', order: 0, sets: [set(1, { minutes: 10, watts: 150 })] },
      { name: 'Intervals', order: 1, sets: [1, 2, 3, 4, 5].map((i) => set(i, { minutes: 6, watts: 250, rpe: 8 })) },
      { name: 'Cool-down', order: 2, sets: [set(1, { minutes: 10 })] },
    ];
    const sessions = [
      {
        id: 2, date: '2026-12-22', template: 'Bike1', place: 'trainer', week: 1, phase: 'Foundation',
        notes: '', feeling: 'Strong, Solid, Steady, Flat, Tired legs, Sore, Cooked', durationMin: 66,
        bikeTag: 'FTP1', createdAt: '2026-12-22T00:00:00.000Z', exercises: ftpExercises,
      },
      {
        id: 1, date: '2026-12-15', template: 'Bike1', place: 'trainer', week: 1, phase: 'Foundation',
        notes: '', feeling: '', durationMin: null,
        bikeTag: 'FTP1', createdAt: '2026-12-15T00:00:00.000Z', exercises: ftpExercises,
      },
    ];
    const payload = { version: 1, exportedAt: '2026-12-23T00:00:00.000Z', sessionCount: 2, setCount: 14, sessions };
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).locator('[data-wt-import-file]').setInputFiles({ name: 'seed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
    await expect(root(page)).toContainText('Imported 2 sessions.');
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).getByRole('button', { name: 'History' }).click();

    const cards = root(page).getByRole('button', { name: /Bike 1 session/ });
    // Logged duration (66) beats summed set minutes (50).
    await expect(cards.nth(0).locator('.wt_tile_value').first()).toHaveText('1 h 6 min');
    // No logged duration: summed set minutes are the fallback.
    await expect(cards.nth(1).locator('.wt_tile_value').first()).toHaveText('50 min');
    await expect(cards.nth(0).locator('.wt_feeling_pill')).toHaveText('Strong, Solid, Steady, Flat, Tired legs, Sore, Cooked');

    // Nothing escapes the 320px viewport: not the card, not the pill,
    // not a stat value, and the page itself does not scroll sideways.
    const geom = await page.evaluate(() => {
      const card = document.querySelector('.wt_row--card');
      const pill = card.querySelector('.wt_feeling_pill');
      const values = [...card.querySelectorAll('.wt_tile_value')];
      const r = (el) => el.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        docScrollWidth: document.documentElement.scrollWidth,
        cardRight: r(card).right,
        pillRight: r(pill).right,
        pillHeight: r(pill).height,
        valuesInside: values.every((v) => r(v).right <= r(card).right && v.scrollWidth <= v.clientWidth + 1),
      };
    });
    expect(geom.docScrollWidth).toBeLessThanOrEqual(geom.innerWidth);
    expect(geom.cardRight).toBeLessThanOrEqual(geom.innerWidth);
    expect(geom.pillRight).toBeLessThanOrEqual(geom.cardRight);
    expect(geom.pillHeight).toBeGreaterThan(30); // wrapped to multiple lines
    expect(geom.valuesInside).toBe(true);
  });

  test('opening and closing a guide keeps the page scroll position', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await openFresh(page);
    // Scroll deep into Start, to a guide button near the bottom, and open
    // it without Playwright's click auto-scrolling first.
    const before = await page.evaluate(() => {
      const btns = document.querySelectorAll('#workout-tracker-root [data-wt-action="open-guide"]');
      const btn = btns[btns.length - 1];
      btn.scrollIntoView({ block: 'center' });
      const y = window.scrollY;
      btn.click();
      return y;
    });
    expect(before).toBeGreaterThan(400);
    await expect(root(page).locator('.wt_sheet')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);

    await root(page).getByRole('button', { name: /Close demo for/ }).click();
    await expect(root(page).locator('.wt_sheet')).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);

    // Same via Esc.
    await page.evaluate(() => {
      const btns = document.querySelectorAll('#workout-tracker-root [data-wt-action="open-guide"]');
      btns[btns.length - 1].click();
    });
    await expect(root(page).locator('.wt_sheet')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(root(page).locator('.wt_sheet')).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('opening a session deep in History starts its page at the top', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await openFresh(page);
    // Seed a long list (20 sessions) whose oldest entry — the deepest row —
    // is a long session (12 exercises x 8 sets, the validation maximum),
    // via a generated export.
    const mkSets = (n, load) => Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, loadLb: load, reps: 8, minutes: null, watts: null, rpe: 7, done: true }));
    const sessions = [];
    for (let d = 2; d <= 20; d += 1) {
      sessions.push({
        id: d, date: `2026-11-${String(d).padStart(2, '0')}`, template: 'A', place: 'gym', week: 1, phase: 'Foundation',
        notes: '', feeling: '', durationMin: null, bikeTag: null, createdAt: '2026-11-20T00:00:00.000Z',
        exercises: [{ name: 'Barbell back squat', order: 0, sets: mkSets(3, 100) }],
      });
    }
    sessions.push({
      id: 1, date: '2026-11-01', template: 'A', place: 'gym', week: 1, phase: 'Foundation',
      notes: 'A very long session.', feeling: '', durationMin: null, bikeTag: null, createdAt: '2026-11-01T00:00:00.000Z',
      exercises: Array.from({ length: 12 }, (_, i) => ({ name: `Exercise ${i + 1}`, order: i, sets: mkSets(8, 50) })),
    });
    const payload = { version: 1, exportedAt: '2026-11-20T00:00:00.000Z', sessionCount: sessions.length, setCount: 153, sessions };
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).locator('[data-wt-import-file]').setInputFiles({ name: 'seed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
    await expect(root(page)).toContainText('Imported 20 sessions.');
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).getByRole('button', { name: 'History' }).click();

    // Scroll deep into the list and open the last row.
    const lastRow = root(page).getByRole('button', { name: /Day A session/ }).last();
    await lastRow.scrollIntoViewIfNeeded();
    const listScroll = await page.evaluate(() => window.scrollY);
    expect(listScroll).toBeGreaterThan(400);
    await lastRow.click();

    // The session page must start at its own top, not at the list's offset.
    await expect(root(page).getByRole('button', { name: '← All Sessions' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const titleTop = await root(page).getByRole('heading', { name: /Day A/ }).evaluate((el) => el.getBoundingClientRect().top);
    expect(titleTop).toBeGreaterThanOrEqual(0);

    // A delete confirmation re-renders the same page: no scroll reset.
    // (Clicks are dispatched directly so Playwright does not scroll the
    // button into view first and mask the behaviour under test.)
    await page.evaluate(() => window.scrollTo(0, 500));
    expect(await page.evaluate(() => window.scrollY)).toBe(500);
    await root(page).getByRole('button', { name: 'Delete', exact: true }).evaluate((el) => el.click());
    await expect(root(page).getByRole('button', { name: 'Yes, delete' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(500);
    await root(page).getByRole('button', { name: 'Keep it' }).evaluate((el) => el.click());
    expect(await page.evaluate(() => window.scrollY)).toBe(500);

    // Returning to All Sessions is a page entry: back to the top.
    await root(page).getByRole('button', { name: '← All Sessions' }).evaluate((el) => el.click());
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(root(page).getByRole('button', { name: /Day A session/ }).first()).toBeVisible();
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

  test('hero start button reads as a button and the launcher card stays a dark island', async ({ page }) => {
    await openFresh(page);
    const heroStart = root(page).locator('.wt_hero_start');
    const hero = root(page).locator('.wt_hero');
    const colors = async () => ({
      btn: await heroStart.evaluate((el) => getComputedStyle(el).backgroundColor),
      hero: await hero.evaluate((el) => getComputedStyle(el).backgroundColor),
    });
    // Dark: amber hero, ink-filled button (the two ambers must not merge).
    await page.evaluate(() => window.LandosTheme.setPreference('dark'));
    let c = await colors();
    expect(c.hero).toBe('rgb(233, 162, 59)');
    expect(c.btn).toBe('rgb(20, 33, 30)');
    // Light: dark hero, amber button.
    await page.evaluate(() => window.LandosTheme.setPreference('light'));
    c = await colors();
    expect(c.hero).toBe('rgb(20, 33, 30)');
    expect(c.btn).toBe('rgb(233, 162, 59)');

    // The launcher card is a branded dark island even in the light theme:
    // pale-amber description over the dark-green gradient end.
    await page.goto('/#/');
    const card = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button, a')].find((e) => e.textContent.includes('Open Workout Tracker'));
      let el = btn;
      for (let i = 0; i < 6 && el.parentElement; i += 1) { el = el.parentElement; if (el.classList.contains('clock_utility_card')) break; }
      const desc = [...el.querySelectorAll('p')].find((p) => p.textContent.includes('offseason'));
      return { bg: getComputedStyle(el).backgroundImage, desc: desc ? getComputedStyle(desc).color : null };
    });
    expect(card.desc).toBe('rgb(245, 200, 119)');
    expect(card.bg).toContain('rgb(46, 58, 48)');
    expect(card.bg).not.toContain('rgb(240, 217, 172)');
  });

  test('guide sheet title clears the status area', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    // Seed sessions so the Start tab has guides to open.
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).locator('[data-wt-import-file]').setInputFiles(fixturePath);
    await expect(root(page)).toContainText('Imported 4 sessions.');
    await page.locator('#lwwt_settings_toggle').click();
    await root(page).getByRole('button', { name: 'View guide: Double kettlebell front squat' }).first().click();
    const sheet = root(page).locator('.wt_sheet');
    await expect(sheet).toBeVisible();
    // The sheet wrap must start at the shell's page top space — the zone
    // the status scrim covers — and the title must sit below it. The old
    // CSS anchored the wrap at inset 0 and capped the sheet by vh alone.
    const geometry = await sheet.evaluate((el) => {
      const token = parseFloat(getComputedStyle(document.querySelector('.workout_tracker_view')).paddingTop);
      const wrap = el.closest('.wt_sheet_wrap').getBoundingClientRect();
      const title = el.querySelector('.wt_sheet_title').getBoundingClientRect();
      return { token, wrapTop: wrap.top, titleTop: title.top };
    });
    expect(Math.abs(geometry.wrapTop - geometry.token)).toBeLessThanOrEqual(1);
    expect(geometry.titleTop).toBeGreaterThanOrEqual(geometry.token);
    await sheet.getByRole('button', { name: /Close demo/ }).click();
  });

  test('guide sheet stays below a simulated 59px status clearance on a short viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await openFresh(page);
    // Simulate a notched phone's clearance (Dynamic Island inset + the
    // scrim's margin): Chromium's own inset is 0, so drive the token.
    await page.evaluate(() => document.documentElement.style.setProperty('--landos-page-top-space', '59px'));
    await root(page).getByRole('button', { name: 'View guide: Double kettlebell front squat' }).first().click();
    const sheet = root(page).locator('.wt_sheet');
    await expect(sheet).toBeVisible();
    const geometry = await sheet.evaluate((el) => ({
      sheetTop: el.getBoundingClientRect().top,
      titleTop: el.querySelector('.wt_sheet_title').getBoundingClientRect().top,
    }));
    // With content-box sizing the cap excluded padding and borders and
    // the sheet overflowed to ~41px, title ~58px — inside the 59px zone.
    expect(geometry.sheetTop).toBeGreaterThanOrEqual(59);
    expect(geometry.titleTop).toBeGreaterThanOrEqual(59);
  });

  test('Progress shows this week, best-load chips and bars, and every ride', async ({ page }) => {
    // Fixed Wednesday so This Week (Mon Dec 21) and the last four
    // Mon-start bike weeks are deterministic.
    await page.clock.install({ time: new Date('2026-12-23T10:00:00') });
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    const set = (extra) => ({ setNumber: 1, loadLb: null, reps: null, minutes: null, watts: null, rpe: null, done: true, ...extra });
    const squatDay = (id, date, load, extra = {}) => ({
      id, date, template: 'A', place: 'home', week: 3, phase: 'Foundation', notes: '', feeling: '',
      durationMin: null, bikeTag: null, createdAt: `${date}T00:00:00.000Z`,
      exercises: [
        { name: 'Double kettlebell front squat', order: 0, sets: [set({ loadLb: load, reps: 8 })] },
        { name: 'Cool-down', order: 1, sets: [set({ minutes: 10 })] },
      ],
      ...extra,
    });
    const ride = (id, date, template, minutes, extra = {}) => ({
      id, date, template, place: 'trainer', week: 3, phase: 'Foundation', notes: '', feeling: '',
      durationMin: null, bikeTag: null, createdAt: `${date}T00:00:00.000Z`,
      exercises: [{ name: 'Ride', order: 0, sets: [set({ minutes })] }],
      ...extra,
    });
    await page.evaluate(({ key, sessions }) => {
      window.localStorage.setItem(key, JSON.stringify({ version: 1, sessions }));
    }, {
      key: STORAGE_KEY,
      sessions: [
        squatDay(1, '2026-12-08', 55),
        squatDay(2, '2026-12-15', 60),
        squatDay(3, '2026-12-22', 70, {
          durationMin: 55,
          exercises: [
            { name: 'Double kettlebell front squat', order: 0, sets: [set({ loadLb: 70, reps: 8 })] },
            { name: 'Gorilla row', order: 1, sets: [set({ loadLb: 35, reps: 9 })] },
            // Five more weighted exercises (reps unlogged, so no
            // volume) to push the chip list past its six-chip cap.
            { name: 'Curl to press', order: 2, sets: [set({ loadLb: 20 })] },
            { name: 'Dumbbell bench press', order: 3, sets: [set({ loadLb: 60 })] },
            { name: 'Kettlebell swing', order: 4, sets: [set({ loadLb: 35 })] },
            { name: 'RDL row', order: 5, sets: [set({ loadLb: 70 })] },
            { name: 'Weighted step-up', order: 6, sets: [set({ loadLb: 50 })] },
            { name: 'Cool-down', order: 7, sets: [set({ minutes: 10 })] },
          ],
        }),
        // Logged clock time (87) wins over summed set minutes (80).
        ride(4, '2026-12-22', 'FreeRide', 80, { durationMin: 87, normalizedPower: 213 }),
        ride(5, '2026-12-23', 'Bike2', 66, { durationMin: 66, normalizedPower: 180 }),
        ride(6, '2026-12-16', 'FreeRide', 50),
        ride(7, '2026-12-01', 'Bike1', 50, { bikeTag: 'FTP1' }),
      ],
    });
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'Progress' }).click();

    // This Week: 3 sessions, 55 + 87 + 66 clock minutes, squat +
    // both-sides gorilla volume.
    await expect(root(page)).toContainText('This Week');
    await expect(root(page).locator('.wt_tile_value', { hasText: '3 h 28 min' })).toBeVisible();
    await expect(root(page).locator('.wt_tile_value', { hasText: '1,190 lb' })).toBeVisible();

    // Chips, not a dropdown; bodyweight/minutes-only work never gets
    // one, and the main lift is the default.
    await expect(root(page).locator('select')).toHaveCount(0);
    const squatChip = root(page).getByRole('button', { name: 'Double kettlebell front squat', exact: true });
    await expect(squatChip).toHaveAttribute('aria-pressed', 'true');
    await expect(root(page).getByRole('button', { name: 'Cool-down', exact: true })).toHaveCount(0);
    // Seven weighted exercises: six chips plus a Show all toggle;
    // the seventh appears only after expanding.
    await expect(root(page).locator('.wt_chip')).toHaveCount(7);
    await expect(root(page).getByRole('button', { name: 'Weighted step-up', exact: true })).toHaveCount(0);
    await root(page).getByRole('button', { name: 'Show all 7', exact: true }).click();
    await expect(root(page).getByRole('button', { name: 'Weighted step-up', exact: true })).toBeVisible();
    await root(page).getByRole('button', { name: 'Show fewer', exact: true }).click();
    await expect(root(page).getByRole('button', { name: 'Weighted step-up', exact: true })).toHaveCount(0);
    // The seed is stored as version 1 combined totals (55/60/70);
    // migration halves them to per-implement loads and the volume
    // tile above stayed 1,190 lb.
    await expect(root(page)).toContainText('35 lb each');
    await expect(root(page)).toContainText('▲ +7.5 since Dec 8');
    await expect(root(page)).toContainText('Best set 35 lb each × 8 · Tue, Dec 22');
    const strengthBars = root(page).locator('.wt_bar_fill--strength');
    await expect(strengthBars).toHaveCount(3);

    // Tapping a chip swaps the card, conventions included.
    await root(page).getByRole('button', { name: 'Gorilla row', exact: true }).click();
    await expect(root(page)).toContainText('35 lb / side');
    await expect(root(page)).toContainText('Best set 35 lb / side × 9/side · Tue, Dec 22');
    await expect(strengthBars).toHaveCount(1);

    // On the bike: Free Ride counts, clock time, best NP, four
    // weekly bars including the empty week.
    await expect(root(page)).toContainText('On the Bike — Last 4 Weeks');
    await expect(root(page).locator('.wt_tile_value', { hasText: '4 h 13 min' })).toBeVisible();
    await expect(root(page).locator('.wt_tile_value', { hasText: '213 W' })).toBeVisible();
    await expect(root(page).locator('.wt_bar_fill--bike')).toHaveCount(4);
    await expect(root(page)).toContainText('All rides count — Bike 1, Bike 2 and Free Ride, using the Wahoo clock time.');
    await expect(root(page)).not.toContainText('the line appears after the second');

    // Phone width: chips are real tap targets and nothing overflows.
    const geometry = await page.evaluate(() => ({
      chipHeight: document.querySelector('.wt_chip').getBoundingClientRect().height,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(geometry.chipHeight).toBeGreaterThanOrEqual(44);
    expect(geometry.pageOverflow).toBeLessThanOrEqual(0);

    // The active chip follows the theme tokens in both themes.
    const activeChip = root(page).locator('.wt_chip--active');
    await page.evaluate(() => window.LandosTheme.setPreference('light'));
    expect(await activeChip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(46, 125, 79)');
    await page.evaluate(() => window.LandosTheme.setPreference('dark'));
    expect(await activeChip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(92, 184, 126)');
  });

  test('Progress survives duplicate exercise names and an empty strength series', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-23T10:00:00') });
    await openFresh(page);
    // Imported shape: the same exercise twice in one session, the
    // weighted sets in the second entry. Progress must aggregate
    // them, not read the first entry, empty the series, and throw.
    await page.evaluate((key) => {
      window.localStorage.setItem(key, JSON.stringify({
        version: 1,
        sessions: [{
          id: 1, date: '2026-12-22', template: 'A', place: 'home', week: 3, phase: 'Foundation',
          notes: '', feeling: '', durationMin: 55, bikeTag: null, createdAt: '2026-12-22T00:00:00.000Z',
          exercises: [
            { name: 'Double kettlebell front squat', order: 0, sets: [{ setNumber: 1, loadLb: null, reps: 8, minutes: null, watts: null, rpe: null, done: true }] },
            { name: 'Double kettlebell front squat', order: 1, sets: [{ setNumber: 1, loadLb: 70, reps: 8, minutes: null, watts: null, rpe: null, done: true }] },
          ],
        }],
      }));
    }, STORAGE_KEY);
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'Progress' }).click();
    await expect(root(page)).toContainText('Best set 35 lb each × 8 · Tue, Dec 22');

    // Empty strength series: bodyweight-only work gets no card and
    // opening Progress still renders the rest of the page.
    await page.evaluate((key) => {
      window.localStorage.setItem(key, JSON.stringify({
        version: 1,
        sessions: [{
          id: 1, date: '2026-12-22', template: 'B', place: 'home', week: 3, phase: 'Foundation',
          notes: '', feeling: '', durationMin: 40, bikeTag: null, createdAt: '2026-12-22T00:00:00.000Z',
          exercises: [
            { name: 'Nordic curl (eccentric)', order: 0, sets: [{ setNumber: 1, loadLb: null, reps: 5, minutes: null, watts: null, rpe: null, done: true }] },
          ],
        }],
      }));
    }, STORAGE_KEY);
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'Progress' }).click();
    await expect(root(page)).toContainText('This Week');
    await expect(root(page)).not.toContainText('Strength — Best Load');
  });

  test('RPE set input is 16px like Weight so iOS does not auto-zoom on focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await expect(root(page).getByRole('heading', { name: /Squat \+ Push/ })).toBeVisible();

    const load = root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat');
    const rpe = root(page).getByLabel('RPE, set 1 of Double kettlebell front squat');
    await expect(load).toBeVisible();
    await expect(rpe).toBeVisible();

    const sizes = await page.evaluate(([loadEl, rpeEl]) => ({
      load: parseFloat(getComputedStyle(loadEl).fontSize),
      rpe: parseFloat(getComputedStyle(rpeEl).fontSize),
    }), [await load.elementHandle(), await rpe.elementHandle()]);
    // iOS Safari/WebKit auto-zooms when a focused input is under 16px.
    expect(sizes.rpe).toBeGreaterThanOrEqual(16);
    expect(sizes.rpe).toBe(sizes.load);

    // The whole set row (checkmark through RPE) fits inside its exercise card
    // at phone width, with no horizontal page overflow.
    const fit = await rpe.evaluate((el) => {
      const row = el.closest('.wt_set_row');
      const card = el.closest('.wt_exercise');
      const rowRect = row.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      return {
        rowLeft: rowRect.left,
        rowRight: rowRect.right,
        cardLeft: cardRect.left,
        cardRight: cardRect.right,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(fit.rowLeft).toBeGreaterThanOrEqual(fit.cardLeft - 1);
    expect(fit.rowRight).toBeLessThanOrEqual(fit.cardRight + 1);
    expect(fit.pageOverflow).toBeLessThanOrEqual(0);
  });

  test('at 360px the Weight input itself is wide enough to show its value', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await expect(root(page).getByRole('heading', { name: /Squat \+ Push/ })).toBeVisible();

    const load = root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat');
    const reps = root(page).getByLabel('Reps, set 1 of Double kettlebell front squat');
    const rpe = root(page).getByLabel('RPE, set 1 of Double kettlebell front squat');
    await load.fill('100');
    await reps.fill('12');
    await rpe.fill('8.5');

    const geo = await page.evaluate(([loadEl, repsEl, rpeEl]) => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          borderBox: r.width,
          contentBox: r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
            - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth),
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          fontSize: parseFloat(cs.fontSize),
        };
      };
      const row = loadEl.closest('.wt_set_row');
      const card = loadEl.closest('.wt_exercise');
      const rowRect = row.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      return {
        load: box(loadEl), reps: box(repsEl), rpe: box(rpeEl),
        rowLeft: rowRect.left, rowRight: rowRect.right,
        cardLeft: cardRect.left, cardRight: cardRect.right,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    }, [await load.elementHandle(), await reps.elementHandle(), await rpe.elementHandle()]);

    // The Weight input itself — not just the row — must have room for "100":
    // the row can fit inside the card while the flexible Weight field is
    // squeezed to a sliver (16px border-box / 6px content on the P2 report).
    expect(geo.load.borderBox).toBeGreaterThanOrEqual(44);
    expect(geo.load.contentBox).toBeGreaterThanOrEqual(34);
    expect(geo.load.scrollWidth).toBeLessThanOrEqual(geo.load.clientWidth);
    // Neighbours still fit their values, and RPE stays at 16px.
    expect(geo.reps.scrollWidth).toBeLessThanOrEqual(geo.reps.clientWidth);
    expect(geo.rpe.scrollWidth).toBeLessThanOrEqual(geo.rpe.clientWidth);
    expect(geo.rpe.fontSize).toBe(16);
    // Whole row still inside the card, no horizontal page overflow.
    expect(geo.rowLeft).toBeGreaterThanOrEqual(geo.cardLeft - 1);
    expect(geo.rowRight).toBeLessThanOrEqual(geo.cardRight + 1);
    expect(geo.pageOverflow).toBeLessThanOrEqual(0);
  });

  test('rest timer auto-starts on marking a set done (one 1:30 duration for every set)', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-10T10:00:00') });
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await expect(root(page).getByRole('heading', { name: /Squat \+ Push/ })).toBeVisible();
    const bar = root(page).locator('[data-wt-rest]');
    await expect(bar).toHaveCount(0);

    // Freeze the simulated clock before starting the timer: an installed
    // clock keeps advancing with real time, so on a slow run the bar could
    // correctly read 1:29 by the time the exact 1:30 assertion runs. The
    // fastForward calls below advance it explicitly from here.
    await page.clock.pauseAt(new Date('2026-12-10T10:05:00'));

    // Main lift set done -> the one rest duration (1:30 default), counting down.
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('Rest 1:30');
    // No Ready frame while counting.
    const frame = page.locator('[data-wt-rest-frame]');
    await expect(frame).not.toHaveClass(/wt_rest_frame--on/);
    // The resting pill is solid amber (Chief's choice 2026-12-10 after
    // rejecting a blur-veil look) with no veil pseudo-element, so it
    // reads at a glance over the dark cards. Pin the computed styles.
    const chrome = await bar.evaluate((el) => {
      const pill = getComputedStyle(el);
      const veil = getComputedStyle(el, '::before');
      return {
        background: pill.backgroundColor,
        color: pill.color,
        backdropFilter: pill.backdropFilter,
        veilContent: veil.content,
        animationName: pill.animationName,
      };
    });
    expect(chrome.background).toBe('rgb(233, 162, 59)');
    expect(chrome.color).toBe('rgb(20, 33, 30)');
    expect(chrome.backdropFilter).toBe('none');
    expect(chrome.veilContent).toBe('none');
    // No animation while resting — the pulse is Ready-only.
    expect(chrome.animationName).toBe('none');
    // Screen readers get the remaining time from the bar's accessible name,
    // not just a fixed "Dismiss rest timer".
    await expect(root(page).getByRole('button', { name: /Rest 1:30.*dismiss/i })).toBeVisible();

    // Logging stays fully usable while it runs: typing in the next set and
    // bumping a stepper (which re-renders) neither dismiss nor reset it.
    const load2 = root(page).getByLabel('Load in pounds each, set 2 of Double kettlebell front squat');
    await load2.fill('105');
    await expect(load2).toHaveValue('105');
    await root(page).getByRole('button', { name: 'Increase reps for set 2 of Double kettlebell front squat' }).click();
    await expect(bar).toContainText('Rest 1:30');

    await page.clock.fastForward(60_000);
    await expect(bar).toContainText('Rest 0:30');

    // Marking an accessory set done restarts it at the same 1:30 —
    // one duration for main and accessory alike.
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell Romanian deadlift done' }).click();
    await expect(bar).toContainText('Rest 1:30');
    await page.clock.fastForward(10_000);
    await expect(bar).toContainText('Rest 1:20');

    // Un-marking neither restarts nor cancels a running timer.
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell Romanian deadlift not done' }).click();
    await expect(bar).toContainText('Rest 1:20');

    // Tapping the bar dismisses it; un-marking a set does not start one.
    await bar.click();
    await expect(bar).toHaveCount(0);
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat not done' }).click();
    await expect(bar).toHaveCount(0);

    // Next set done restarts it, and at zero it flips to the Ready state
    // and stays there until dismissed.
    await root(page).getByRole('button', { name: 'Mark set 2 of Double kettlebell front squat done' }).click();
    await expect(bar).toContainText('Rest 1:30');
    await page.clock.fastForward(90_000);
    await expect(bar).toContainText('Ready');
    await expect(bar).toHaveClass(/wt_rest_bar--ready/);
    // Timer end also lights the full-screen green frame, pulsing
    // with the pill (Chief, 2026-12-18), never blocking taps.
    const frameStyle = await frame.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { className: el.className, pointerEvents: cs.pointerEvents, position: cs.position, animationName: cs.animationName, animationCount: cs.animationIterationCount };
    });
    expect(frameStyle.className).toContain('wt_rest_frame--on');
    expect(frameStyle.className).toContain('wt_rest_frame--pulse');
    expect(frameStyle.pointerEvents).toBe('none');
    expect(frameStyle.position).toBe('fixed');
    expect(frameStyle.animationName).toBe('wt_rest_frame_pulse');
    expect(frameStyle.animationCount).toBe('3');
    // Ready grabs attention with a finite pulse (no sound/buzz at zero):
    // three pulses, then static — never an infinite animation.
    const pulse = await bar.evaluate((el) => {
      const pill = getComputedStyle(el);
      return { name: pill.animationName, count: pill.animationIterationCount };
    });
    expect(pulse.name).toBe('wt_rest_ready_pulse');
    expect(pulse.count).toBe('3');
    // The Ready transition is announced once via a polite live region, and
    // the bar's accessible name carries the Ready state too.
    const live = page.locator('[data-wt-rest-live]');
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await expect(live).toContainText(/Ready/);
    await expect(root(page).getByRole('button', { name: /Ready.*next set.*dismiss/i })).toBeVisible();
    await page.clock.fastForward(30_000);
    await expect(bar).toContainText('Ready');

    // Editing the next set while Ready must NOT replay the pulse
    // (Chief P2, PR #291): the edit rebuilds the pill, but the pulse
    // is triggered separately on Ready entry / return only — the
    // rebuilt pill keeps Ready styling with no animation.
    await root(page).getByRole('button', { name: 'Increase reps for set 3 of Double kettlebell front squat' }).click();
    await expect(bar).toContainText('Ready');
    await expect(bar).toHaveClass(/wt_rest_bar--ready/);
    await expect(bar).not.toHaveClass(/wt_rest_bar--pulse/);
    // The frame stays up steady after the edit — no pulse replay.
    await expect(frame).toHaveClass(/wt_rest_frame--on/);
    await expect(frame).not.toHaveClass(/wt_rest_frame--pulse/);
    const afterEdit = await bar.evaluate((el) => {
      const pill = getComputedStyle(el);
      return { name: pill.animationName, background: pill.backgroundColor };
    });
    expect(afterEdit.name).toBe('none');
    expect(afterEdit.background).toBe('rgb(46, 125, 79)');

    // Leaving Workout Tracker does NOT clear the timer (Chief,
    // 2026-12-10, superseding the clear-on-exit P2): a Ready bar is
    // still there on return, logger intact, until dismissed.
    await page.goto('/#/');
    await page.goto('/#/workout-tracker');
    await expect(root(page).getByRole('heading', { name: /Squat \+ Push/ })).toBeVisible();
    await expect(bar).toContainText('Ready');
    // Returning to an already-Ready timer pulses once more to grab
    // attention — that, and Ready entry, are the only triggers.
    await expect(bar).toHaveClass(/wt_rest_bar--pulse/);
    expect(await bar.evaluate((el) => getComputedStyle(el).animationName)).toBe('wt_rest_ready_pulse');
    await expect(frame).toHaveClass(/wt_rest_frame--on/);
    // Tapping the pill away clears the frame too.
    await bar.click();
    await expect(bar).toHaveCount(0);
    await expect(frame).not.toHaveClass(/wt_rest_frame--on/);

    // Leaving the logger clears it — no bar on the next screen.
    await root(page).getByRole('button', { name: 'Cancel session' }).click();
    await expect(bar).toHaveCount(0);
  });

  test('rest timer keeps counting while in another LsW app', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-10T10:00:00') });
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await page.clock.pauseAt(new Date('2026-12-10T10:05:00'));
    const bar = root(page).locator('[data-wt-rest]');
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    await expect(bar).toContainText('Rest 1:30');
    await page.clock.fastForward(25_000);
    await expect(bar).toContainText('Rest 1:05');

    // Switch to another LsW app for 30s: on return the remaining time
    // reflects the time away (endsAt-derived, like VFGT's startedAt).
    await page.goto('/#/maintenance-total');
    await page.clock.fastForward(30_000);
    await page.goto('/#/workout-tracker');
    await expect(bar).toContainText('Rest 0:35');

    // Expire while away: Ready on return, announced once then. Under
    // reduced-motion the Ready pulse is disabled — static green only.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/maintenance-total');
    await page.clock.fastForward(40_000);
    await page.goto('/#/workout-tracker');
    await expect(bar).toContainText('Ready');
    await expect(bar).toHaveClass(/wt_rest_bar--ready/);
    await expect(page.locator('[data-wt-rest-live]')).toContainText(/Ready/);
    expect(await bar.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    // The frame is up but static under reduced motion.
    const frame = page.locator('[data-wt-rest-frame]');
    await expect(frame).toHaveClass(/wt_rest_frame--on/);
    expect(await frame.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');

    // Dismiss still clears it for good.
    await bar.click();
    await expect(bar).toHaveCount(0);
    await page.goto('/#/');
    await page.goto('/#/workout-tracker');
    await expect(bar).toHaveCount(0);
  });

  test('rest timer does not start for bike sets or when editing a saved session', async ({ page }) => {
    await openFresh(page);
    const bar = root(page).locator('[data-wt-rest]');

    // Bike logger: marking a block done starts nothing.
    await root(page).getByRole('button', { name: 'Start Bike 1 workout', exact: true }).click();
    await expect(root(page).getByText('Rode it on the Wahoo?')).toBeVisible();
    await root(page).locator('.wt_done_btn').first().click();
    await expect(root(page).locator('.wt_done_btn').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(bar).toHaveCount(0);
    await root(page).getByRole('button', { name: 'Cancel session' }).click();

    // Save a strength session, reopen it for editing, and mark a set done:
    // editing history is not a live workout, so no timer.
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat').fill('100');
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    await expect(bar).toBeVisible();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    await expect(bar).toHaveCount(0);
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    await expect(root(page).getByRole('button', { name: 'Save changes' })).toBeVisible();
    await root(page).getByRole('button', { name: 'Mark set 2 of Double kettlebell front squat done' }).click();
    await expect(bar).toHaveCount(0);
  });

  test('in-progress workout and rest timer survive a Settings round-trip', async ({ page }) => {
    // Chief's Day C data loss (2026-12-17): accidental gear tap
    // mid-workout, Settings opened correctly, but returning showed no
    // workout in progress. The draft, logged sets and timer must all
    // survive; a rest-duration change made in Settings applies from
    // the next rest, never moving a running timer.
    await page.clock.install({ time: new Date('2026-12-18T10:00:00') });
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day C workout', exact: true }).click();
    await expect(root(page).getByRole('heading', { name: /Kettlebell Circuit/ })).toBeVisible();
    await page.clock.pauseAt(new Date('2026-12-18T10:05:00'));

    const load = root(page).getByLabel('Load in pounds each, set 1 of Curl to press');
    await load.fill('30');
    await root(page).getByLabel('Reps, set 1 of Curl to press').fill('10');
    await root(page).getByRole('button', { name: 'Mark set 1 of Curl to press done' }).click();
    const bar = root(page).locator('[data-wt-rest]');
    await expect(bar).toContainText('Rest 1:30');

    // The accidental gear tap.
    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('heading', { name: 'Settings' })).toBeVisible();
    // Shorten the rest while here: tappable options, 1:30 preselected.
    await expect(root(page).getByRole('button', { name: /1:30/ })).toHaveAttribute('aria-pressed', 'true');
    await root(page).getByRole('button', { name: '1:00', exact: true }).click();
    await expect(root(page).getByRole('button', { name: /1:00/ })).toHaveAttribute('aria-pressed', 'true');

    // Back to the workout: everything intact, timer unmoved.
    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('heading', { name: /Kettlebell Circuit/ })).toBeVisible();
    await expect(load).toHaveValue('30');
    await expect(root(page).getByLabel('Reps, set 1 of Curl to press')).toHaveValue('10');
    await expect(root(page).getByRole('button', { name: 'Mark set 1 of Curl to press not done' })).toHaveAttribute('aria-pressed', 'true');
    await expect(bar).toContainText('Rest 1:30');

    // The next rest uses the new duration, and it persisted.
    await root(page).getByRole('button', { name: 'Mark set 2 of Curl to press done' }).click();
    await expect(bar).toContainText('Rest 1:00');
    await page.reload();
    await expect(view(page)).toBeVisible();
    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('button', { name: /1:00/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('tapping a pre-filled numeric field selects its value for replacement', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    // Reps come pre-filled from the prescription; one tap + typing
    // replaces the value instead of appending to it.
    const reps = root(page).getByLabel('Reps, set 1 of Double kettlebell front squat');
    await expect(reps).not.toHaveValue('');
    await reps.click();
    await page.keyboard.type('10');
    await expect(reps).toHaveValue('10');
    // Same for load and RPE (decimal entry included).
    const load = root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat');
    await load.fill('100');
    await reps.click();
    await load.click();
    await page.keyboard.type('95');
    await expect(load).toHaveValue('95');
    const rpe = root(page).getByLabel('RPE, set 1 of Double kettlebell front squat');
    await rpe.fill('8');
    await reps.click();
    await rpe.click();
    await page.keyboard.type('7.5');
    await expect(rpe).toHaveValue('7.5');
    // A second tap in the already-focused field just places the
    // cursor: typing inserts instead of replacing the whole value.
    await load.click();
    await load.click({ position: { x: 4, y: 10 } });
    await page.keyboard.type('1');
    await expect(load).toHaveValue('195');
  });

  test('per-implement and per-side conventions label the logger; volume counts both implements', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await root(page).getByRole('button', { name: /Home/ }).click();
    await expect(root(page).getByText('Log lb each — 35 means two 35s.').first()).toBeVisible();
    await expect(root(page).getByText('Reps per side — one set = both sides done.').first()).toBeVisible();

    await root(page).getByLabel('Load in pounds each, set 1 of Dumbbell bench press').fill('30');
    await root(page).getByLabel('Reps, set 1 of Dumbbell bench press').fill('10');
    await root(page).getByRole('button', { name: 'Mark set 1 of Dumbbell bench press done' }).click();
    await root(page).getByLabel('Load in pounds, set 1 of One-arm dumbbell row').fill('40');
    await root(page).getByLabel('Reps per side, set 1 of One-arm dumbbell row').fill('10');
    await root(page).getByRole('button', { name: 'Mark set 1 of One-arm dumbbell row done' }).click();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();

    // Volume: bench 30 lb each x10 x2 implements, row both sides 40x10x2.
    await expect(root(page).locator('.wt_tile_value', { hasText: '1,400 lb' })).toBeVisible();
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await expect(root(page)).toContainText('30 lb each × 10');
    await expect(root(page)).toContainText('40 lb × 10/side');
    await root(page).getByRole('button', { name: '← All Sessions' }).click();
    await root(page).getByRole('button', { name: 'Progress' }).click();
    await root(page).getByRole('button', { name: 'Dumbbell bench press', exact: true }).click();
    await expect(root(page)).toContainText('Best set 30 lb each × 10');
    await expect(root(page).locator('.wt_tile_value', { hasText: '1,400 lb' })).toBeVisible();
  });

  test('version 1 total loads migrate to per-implement once, volume unchanged', async ({ page }) => {
    await openFresh(page);
    // Dec 23-like Day A as version 1 stored it: two-implement loads
    // are combined totals (squat to 170, bench 50), single-implement
    // loads already per-implement (row 120, carry 140, calf 170).
    await page.evaluate((key) => {
      const st = (setNumber, loadLb, reps, rpe = null) => ({ setNumber, loadLb, reps, minutes: null, watts: null, rpe, done: true });
      window.localStorage.setItem(key, JSON.stringify({
        version: 1,
        sessions: [{
          id: 9, date: '2026-12-23', template: 'A', place: 'gym', week: 1, phase: 'Foundation',
          notes: '', feeling: 'Solid, Steady', durationMin: 60, bikeTag: null,
          createdAt: '2026-12-23T00:00:00.000Z',
          exercises: [
            { name: 'Double kettlebell front squat', order: 0, sets: [st(1, 100, 12), st(2, 120, 12), st(3, 140, 12, 10), st(4, 150, 12, 10), st(5, 170, 12, 10)] },
            { name: 'Double kettlebell Romanian deadlift', order: 1, sets: [st(1, 90, 12), st(2, 95, 12), st(3, 100, 12)] },
            { name: 'Dumbbell bench press', order: 2, sets: [st(1, 40, 11), st(2, 45, 12), st(3, 50, 12)] },
            { name: 'One-arm dumbbell row', order: 3, sets: [st(1, 110, 10, 9), st(2, 120, 10, 9), st(3, 120, 10, 9)] },
            { name: 'Suitcase carry', order: 4, sets: [st(1, 120, 2, 10), st(2, 140, 2, 10), st(3, 140, 2, 10)] },
            { name: 'Single-leg calf raise', order: 5, sets: [st(1, 170, 12, 9), st(2, 170, 12, 9)] },
          ],
        }],
      }));
    }, STORAGE_KEY);
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'History', exact: true }).click();
    // Same session, same volume as the total-load era.
    await expect(root(page).locator('.wt_tile_value', { hasText: '29,920 lb' })).toBeVisible();
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await expect(root(page)).toContainText('85 lb each × 12');
    await expect(root(page)).toContainText('50 lb each × 12');
    await expect(root(page)).toContainText('25 lb each × 12');
    await expect(root(page)).toContainText('120 lb × 10/side');
    await expect(root(page)).toContainText('170 lb × 12/side');
    // Stored value is version 2 now, so a reload cannot halve again.
    const stored = JSON.parse(await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY));
    expect(stored.version).toBe(2);
    expect(stored.sessions[0].exercises[0].sets[4].loadLb).toBe(85);
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'History', exact: true }).click();
    await expect(root(page).locator('.wt_tile_value', { hasText: '29,920 lb' })).toBeVisible();
    // Editing the migrated session shows per-implement loads.
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    await expect(root(page).getByLabel('Load in pounds each, set 5 of Double kettlebell front squat')).toHaveValue('85');
    await expect(root(page).getByLabel('Load in pounds, set 1 of One-arm dumbbell row')).toHaveValue('110');
    await root(page).getByRole('button', { name: 'Cancel session' }).click();
    // Straight-set prefill: the next Day A starts at Dec 23's first-set
    // loads repeated (50/50/50), reps from the prescription — the ramp
    // survives only in the Last hint.
    await root(page).getByRole('button', { name: 'Start', exact: true }).click();
    await root(page).getByRole('button', { name: 'Start Day A workout', exact: true }).click();
    for (const n of [1, 2, 3]) {
      await expect(root(page).getByLabel(`Load in pounds each, set ${n} of Double kettlebell front squat`)).toHaveValue('50');
      await expect(root(page).getByLabel(`Reps, set ${n} of Double kettlebell front squat`)).toHaveValue('8');
      await expect(root(page).getByLabel(`Load in pounds each, set ${n} of Dumbbell bench press`)).toHaveValue('20');
      await expect(root(page).getByLabel(`Load in pounds, set ${n} of One-arm dumbbell row`)).toHaveValue('110');
      await expect(root(page).getByLabel(`Load in pounds, set ${n} of Suitcase carry`)).toHaveValue('120');
      await expect(root(page).getByLabel(`Reps per side, set ${n} of Suitcase carry`)).toHaveValue('2');
    }
    await expect(root(page)).toContainText('Last: 50 lb each × 12, 60 lb each × 12, 70 lb each × 12, 75 lb each × 12, 85 lb each × 12');
  });

  test('replacement import invalidates a preserved edit draft for the same session', async ({ page }) => {
    // P1 (review, 2026-12-18): editing a saved session, opening
    // Settings over the edit draft, and confirming a replacement
    // import containing the same session ID must not leave the stale
    // draft alive — saving it would silently overwrite the imported
    // version. The draft is discarded and the message says so.
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat').fill('100');
    await root(page).getByLabel('Reps, set 1 of Double kettlebell front squat').fill('8');
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    await expect(root(page).getByRole('button', { name: 'Save changes' })).toBeVisible();
    // Unsaved edit sitting in the preserved draft.
    await root(page).getByLabel('Load in pounds each, set 1 of Double kettlebell front squat').fill('110');

    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('heading', { name: 'Settings' })).toBeVisible();
    const payload = {
      version: 1, exportedAt: '2026-12-18T00:00:00.000Z', sessionCount: 1, setCount: 1,
      sessions: [{
        id: 1, date: '2026-12-18', template: 'A', place: 'gym', week: 1, phase: 'Foundation',
        notes: 'Imported version.', feeling: '', durationMin: null, bikeTag: null,
        createdAt: '2026-12-18T00:00:00.000Z',
        exercises: [{ name: 'Barbell back squat', order: 0, sets: [{ setNumber: 1, loadLb: 90, reps: 8, minutes: null, watts: null, rpe: null, done: true }] }],
      }],
    };
    await root(page).locator('[data-wt-import-file]').setInputFiles({ name: 'replace.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
    await root(page).getByRole('button', { name: /Replace everything/ }).click();
    await expect(root(page)).toContainText('previous sessions were replaced');
    await expect(root(page)).toContainText('that edit draft was discarded');

    // Closing Settings lands on the imported session page, not the
    // stale editor — there is no Save left to overwrite it with.
    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await expect(root(page)).toContainText('Imported version.');
    await expect(root(page)).toContainText('90 lb');
    const stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    expect(JSON.parse(stored).sessions[0].exercises[0].sets[0].loadLb).toBe(90);
  });

  test('returning from Settings replays the Ready pulse on an expired timer', async ({ page }) => {
    // P3 (review, 2026-12-18): the timer expired before Settings
    // opened, so no pulse was pending — returning must still replay
    // the pill + frame pulse, like returning from another LsW app.
    await page.clock.install({ time: new Date('2026-12-18T10:00:00') });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await page.clock.pauseAt(new Date('2026-12-18T10:05:00'));
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    const bar = root(page).locator('[data-wt-rest]');
    const frame = page.locator('[data-wt-rest-frame]');
    await page.clock.fastForward(90_000);
    await expect(bar).toContainText('Ready');
    await expect(bar).toHaveClass(/wt_rest_bar--pulse/);
    // An ordinary re-render settles both to steady, no pulse pending.
    await root(page).getByRole('button', { name: 'Add set' }).first().click();
    await expect(bar).not.toHaveClass(/wt_rest_bar--pulse/);
    await expect(frame).toHaveClass(/wt_rest_frame--on/);
    await expect(frame).not.toHaveClass(/wt_rest_frame--pulse/);

    await page.locator('#lwwt_settings_toggle').click();
    await expect(root(page).getByRole('heading', { name: 'Settings' })).toBeVisible();
    await page.locator('#lwwt_settings_toggle').click();
    await expect(bar).toContainText('Ready');
    // One atomic read: the pulse is finite (1.65s) and can finish
    // between separate assertions on a loaded run.
    const pulseClasses = await page.evaluate(() => ({
      bar: document.querySelector('[data-wt-rest]')?.className || '',
      frame: document.querySelector('[data-wt-rest-frame]')?.className || '',
    }));
    expect(pulseClasses.bar).toContain('wt_rest_bar--pulse');
    expect(pulseClasses.frame).toContain('wt_rest_frame--pulse');
  });

  test('feeling is multi-select: edit shows every active option, save keeps spectrum order', async ({ page }) => {
    await openFresh(page);
    // Seed a session whose stored feeling is out of spectrum order and
    // carries an unknown legacy token.
    await page.evaluate((key) => {
      window.localStorage.setItem(key, JSON.stringify({
        version: 1,
        sessions: [{
          id: 1, date: '2026-12-17', template: 'A', place: 'gym', week: 1, phase: 'Foundation',
          notes: '', feeling: 'Steady, Solid, Custom note', durationMin: null, bikeTag: null,
          createdAt: '2026-12-17T00:00:00.000Z',
          exercises: [{ name: 'Barbell back squat', order: 0, sets: [{ setNumber: 1, loadLb: 100, reps: 8, minutes: null, watts: null, rpe: 7, done: true }] }],
        }],
      }));
    }, STORAGE_KEY);
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'History', exact: true }).click();
    await expect(root(page)).toContainText('Steady, Solid, Custom note');
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await expect(root(page)).toContainText('Steady, Solid, Custom note');
    await root(page).getByRole('button', { name: 'Edit session' }).click();

    const feelings = root(page).locator('.wt_feeling');
    await expect(feelings).toHaveCount(7);
    expect(await feelings.allTextContents()).toEqual(
      ['Strong', 'Solid', 'Steady', 'Flat', 'Tired legs', 'Sore', 'Cooked'],
    );

    // Alignment regression: at a narrow phone width the buttons form a
    // 4-over-3 grid — both rows span the container's full width with
    // aligned edges, equal heights, and one-line labels.
    await page.setViewportSize({ width: 320, height: 700 });
    const geometry = await page.evaluate(() => {
      const group = document.querySelector('.wt_feelings').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('.wt_feeling')].map((btn) => {
        const rect = btn.getBoundingClientRect();
        return {
          left: rect.left, right: rect.right, top: rect.top,
          width: rect.width, height: rect.height,
          fits: btn.scrollWidth <= btn.clientWidth + 1,
        };
      });
      return { group: { left: group.left, right: group.right }, buttons };
    });
    const [topRow, bottomRow] = [geometry.buttons.slice(0, 4), geometry.buttons.slice(4)];
    for (const row of [topRow, bottomRow]) {
      expect(Math.abs(row[0].left - geometry.group.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(row[row.length - 1].right - geometry.group.right)).toBeLessThanOrEqual(1);
      for (const btn of row) {
        expect(Math.abs(btn.top - row[0].top)).toBeLessThanOrEqual(1);
        expect(Math.abs(btn.width - row[0].width)).toBeLessThanOrEqual(1);
      }
    }
    expect(bottomRow[0].top).toBeGreaterThan(topRow[0].top);
    for (const btn of geometry.buttons) {
      expect(btn.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(btn.height - geometry.buttons[0].height)).toBeLessThanOrEqual(1);
      expect(btn.fits).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });

    for (const name of ['Solid', 'Steady']) {
      const btn = root(page).getByRole('button', { name, exact: true });
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect(btn).toHaveClass(/wt_feeling--active/);
    }
    for (const name of ['Strong', 'Flat', 'Tired legs', 'Sore', 'Cooked']) {
      await expect(root(page).getByRole('button', { name, exact: true }))
        .toHaveAttribute('aria-pressed', 'false');
    }

    // Add one, remove one: the unknown token survives, order canonicalizes.
    await root(page).getByRole('button', { name: 'Tired legs', exact: true }).click();
    await root(page).getByRole('button', { name: 'Steady', exact: true }).click();
    await expect(root(page).getByRole('button', { name: 'Solid', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
    await root(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(root(page)).toContainText('Solid, Tired legs, Custom note');
    let stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    expect(JSON.parse(stored).sessions[0].feeling).toBe('Solid, Tired legs, Custom note');

    // A new session tapped out of order stores spectrum order too, and
    // re-tapping deselects.
    await root(page).getByRole('button', { name: 'Start', exact: true }).click();
    await root(page).locator('[data-wt-action="start"][data-template="A"]').first().click();
    for (const name of ['Cooked', 'Strong', 'Flat', 'Cooked']) {
      await root(page).getByRole('button', { name, exact: true }).click();
    }
    await expect(root(page).getByRole('button', { name: 'Cooked', exact: true }))
      .toHaveAttribute('aria-pressed', 'false');
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    await expect(root(page)).toContainText('Strong, Flat');
    stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    const feelingsStored = JSON.parse(stored).sessions.map((x) => x.feeling);
    expect(feelingsStored).toContain('Strong, Flat');
  });

  test('editing notes on a 60-char legacy feeling saves without expanding it', async ({ page }) => {
    // Regression (review P2): canonicalizing this valid 60-char legacy
    // value expands it to 66 chars (commas gain spaces), which used to
    // fail validation and block an unrelated notes edit.
    const legacy = 'Solid,Steady,Flat,Tired legs,Sore,Cooked,LegacyCustomNote123';
    expect(legacy).toHaveLength(60);
    await openFresh(page);
    await page.evaluate(({ key, feeling }) => {
      window.localStorage.setItem(key, JSON.stringify({
        version: 1,
        sessions: [{
          id: 1, date: '2026-12-17', template: 'A', place: 'gym', week: 1, phase: 'Foundation',
          notes: 'Original note.', feeling, durationMin: null, bikeTag: null,
          createdAt: '2026-12-17T00:00:00.000Z',
          exercises: [{ name: 'Barbell back squat', order: 0, sets: [{ setNumber: 1, loadLb: 100, reps: 8, minutes: null, watts: null, rpe: 7, done: true }] }],
        }],
      }));
    }, { key: STORAGE_KEY, feeling: legacy });
    await page.reload();
    await expect(view(page)).toBeVisible();
    await root(page).getByRole('button', { name: 'History', exact: true }).click();
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    for (const name of ['Solid', 'Steady', 'Flat', 'Tired legs', 'Sore', 'Cooked']) {
      await expect(root(page).getByRole('button', { name, exact: true }))
        .toHaveAttribute('aria-pressed', 'true');
    }
    // Toggle Strong on and back off: selection unchanged, so the
    // original string must survive byte-for-byte.
    await root(page).getByRole('button', { name: 'Strong', exact: true }).click();
    await root(page).getByRole('button', { name: 'Strong', exact: true }).click();
    await root(page).getByLabel('Session notes').fill('Updated note.');
    await root(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(root(page)).toContainText('Updated note.');
    await expect(root(page)).not.toContainText("Couldn't save");
    const stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    const session = JSON.parse(stored).sessions[0];
    expect(session.notes).toBe('Updated note.');
    expect(session.feeling).toBe(legacy);
  });

  test('exercise guide sheet shows the local illustration', async ({ page }) => {
    await openFresh(page);
    await root(page).getByRole('button', { name: 'View guide: Double kettlebell front squat' }).first().click();
    const sheet = root(page).locator('.wt_sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: 'Double kettlebell front squat' })).toBeVisible();
    const img = sheet.locator('img').first();
    await expect(img).toHaveAttribute('src', /assets\/workout-tracker\/double-kettlebell-front-squat\.webp/);
    await expect.poll(() => img.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
    await sheet.getByRole('button', { name: /Close demo/ }).click();
    await expect(sheet).toHaveCount(0);
  });
  test('cool-down block: fixed 30s timer, switch sides, check-off, History detail', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-23T10:00:00') });
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    // A 3:00 rest setting must not move the fixed 30-second stretch timer.
    await page.evaluate(() => window.localStorage.setItem('lando-world:workout-tracker:rest-seconds:v1', '180'));
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await page.clock.pauseAt(new Date('2026-12-23T10:05:00'));

    const cooldown = root(page).locator('.wt_cooldown');
    await expect(cooldown).toBeVisible();
    await expect(cooldown).toContainText('Cool-down');
    await expect(cooldown).toContainText('0/6');
    for (const name of ['Standing quad stretch', 'Half-kneeling hip flexor', 'Standing hamstring', 'Figure-4 glute', 'Wall calf', 'Gentle chest opener']) {
      await expect(cooldown).toContainText(name);
    }
    await expect(cooldown).toContainText('30 s / side');
    await expect(cooldown).toContainText('no forcing the shoulders');

    // Marking a set done starts the user's 3:00 rest, untouched by cool-down.
    await root(page).getByRole('button', { name: 'Mark set 1 of Double kettlebell front squat done' }).click();
    const bar = root(page).locator('[data-wt-rest]');
    await expect(bar).toContainText('Rest 3:00');

    // Per-side stretch: side 1 counts down from a fixed 0:30.
    const quadTimer = cooldown.locator('[data-wt-cooldown-timer="0"]');
    const quadCheck = cooldown.locator('[data-wt-cooldown-check="0"]');
    await quadTimer.click();
    await expect(quadTimer).toContainText('0:30');
    await expect(quadTimer).toHaveClass(/wt_cooldown_timer--running/);
    await expect(cooldown).toContainText('side 1 of 2');
    await page.clock.fastForward(10_000);
    await expect(quadTimer).toContainText('0:20');
    await expect(bar).toContainText('Rest 2:50');

    // Side 1 ends green in Switch sides, not checked off yet; the
    // second tap starts side 2 (no seconds lost repositioning).
    await page.clock.fastForward(20_000);
    await expect(quadTimer).toContainText('Switch sides');
    await expect(quadTimer).toHaveClass(/wt_cooldown_timer--ready/);
    await expect(quadCheck).toHaveAttribute('aria-pressed', 'false');
    await quadTimer.click();
    await expect(quadTimer).toContainText('0:30');
    await expect(cooldown).toContainText('side 2 of 2');
    await page.clock.fastForward(30_000);
    await expect(quadTimer).toContainText('✓ Done');
    await expect(quadCheck).toHaveAttribute('aria-pressed', 'true');
    await expect(cooldown).toContainText('1/6');

    // Manual check-off works without the timer.
    await cooldown.getByRole('button', { name: 'Mark Standing hamstring done' }).click();
    await expect(cooldown).toContainText('2/6');

    // The single-side chest opener finishes in one 30-second hold.
    const chestTimer = cooldown.locator('[data-wt-cooldown-timer="5"]');
    await chestTimer.click();
    await expect(chestTimer).toContainText('0:30');
    await page.clock.fastForward(30_000);
    await expect(chestTimer).toContainText('✓ Done');
    await expect(cooldown).toContainText('3/6');

    // Saving with stretches unchecked works exactly as before; the
    // History card tiles/meta carry no cool-down and sets are 1/17.
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    await page.clock.fastForward(1_000);
    await expect(root(page).locator('.wt_tile_value', { hasText: '1/17' })).toBeVisible();
    await expect(root(page)).not.toContainText('Cool-down 3/6');

    // The detail page shows the compact cool-down result.
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await expect(root(page)).toContainText('Cool-down 3/6');
    await expect(root(page)).toContainText('Standing quad stretch');
    await expect(root(page)).toContainText('Gentle chest opener');

    const stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    const session = JSON.parse(stored).sessions[0];
    expect(session.cooldown).toHaveLength(6);
    expect(session.cooldown.filter((c) => c.done)).toHaveLength(3);
    expect(session.cooldown[0]).toEqual({ name: 'Standing quad stretch', seconds: 30, sides: 2, done: true });
    expect(session.cooldown[5]).toEqual({ name: 'Gentle chest opener', seconds: 30, sides: 1, done: true });
  });

  test('saving without cool-down and editing a pre-cool-down session invent nothing', async ({ page }) => {
    await openFresh(page);
    // Bike and Free Ride loggers have no cool-down section.
    await root(page).getByRole('button', { name: 'Start Bike 1 workout', exact: true }).click();
    await expect(root(page).locator('.wt_cooldown')).toHaveCount(0);
    await root(page).getByRole('button', { name: 'Cancel session' }).click();
    await root(page).getByRole('button', { name: 'Start Free Ride', exact: true }).click();
    await expect(root(page).locator('.wt_cooldown')).toHaveCount(0);
    await root(page).getByRole('button', { name: 'Cancel session' }).click();

    // Save a strength session with every stretch unchecked: no
    // cooldown field is stored and History detail shows no line.
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    await expect(root(page).locator('.wt_cooldown')).toBeVisible();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    await expect(root(page).getByRole('button', { name: /Day A session/ }).first()).toBeVisible();
    let stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    expect('cooldown' in JSON.parse(stored).sessions[0]).toBe(false);
    await root(page).getByRole('button', { name: /Day A session/ }).first().click();
    await expect(root(page)).not.toContainText('Cool-down');

    // Editing that pre-cool-down session shows all six unchecked;
    // saving an unrelated edit still stores no cooldown field.
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    const cooldown = root(page).locator('.wt_cooldown');
    await expect(cooldown).toContainText('0/6');
    await root(page).getByLabel('Session notes').fill('Edited later.');
    await root(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(root(page)).toContainText('Edited later.');
    stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    expect('cooldown' in JSON.parse(stored).sessions[0]).toBe(false);

    // Checking one stretch during an edit records exactly that.
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    await cooldown.getByRole('button', { name: 'Mark Wall calf done' }).click();
    await root(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(root(page)).toContainText('Cool-down 1/6');
    stored = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
    const session = JSON.parse(stored).sessions[0];
    expect(session.cooldown.filter((c) => c.done).map((c) => c.name)).toEqual(['Wall calf']);
  });

  test('cool-down stretch guides open the motion sheet and keep scroll position', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await openFresh(page);
    await root(page).getByRole('button', { name: 'Start Day A', exact: true }).click();
    const cooldown = root(page).locator('.wt_cooldown');
    await expect(cooldown).toBeVisible();
    // Every stretch row carries a Guide button.
    await expect(cooldown.locator('[data-wt-action="open-guide"]')).toHaveCount(6);

    // Open the last stretch's guide from deep in the logger without
    // Playwright's click auto-scrolling first; scroll must not move.
    const before = await page.evaluate(() => {
      const btn = document.querySelector('#workout-tracker-root .wt_cooldown [data-name="Gentle chest opener"]');
      btn.scrollIntoView({ block: 'center' });
      const y = window.scrollY;
      btn.click();
      return y;
    });
    expect(before).toBeGreaterThan(400);
    const sheet = root(page).locator('.wt_sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: 'Gentle chest opener' })).toBeVisible();
    // Stretch subtitle is plain — no "Home version" place label.
    await expect(sheet.locator('.wt_sheet_sub')).toHaveText('Illustrated guide');
    await expect(sheet.locator('[data-wt-motion-stage]')).toBeVisible();
    const img = sheet.locator('.wt_guide_static img');
    await expect(img).toHaveAttribute('src', /assets\/workout-tracker\/gentle-chest-opener\.webp/);
    await expect.poll(() => img.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
    await expect(sheet).toContainText('no forcing the shoulders');
    expect(await page.evaluate(() => window.scrollY)).toBe(before);

    await sheet.getByRole('button', { name: /Close demo/ }).click();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('bike picker: last-used default, retired hidden, re-tag and clear on edit', async ({ page }) => {
    await page.goto('/#/');
    await page.evaluate(() => {
      const bike = (id, name, extra = {}) => ({ id, name, frontMm: 42, rearMm: 42, setup: 'tubeless', brake: 'disc', weightLb: 15, ...extra });
      window.localStorage.setItem('lando-world:tire-pressure-calculator:v1', JSON.stringify({
        version: 1,
        bikes: [bike(1, 'Top Ganna'), bike(2, 'Quick Silver'), bike(3, 'Madone', { retired: true })],
        riderWeightLb: 215,
        location: { mode: 'city', cityId: 'nashville', label: 'Nashville, Tennessee', lat: 36.16589, lon: -86.78444 },
        prefs: { bikeId: 2, surface: 'greenway', rideType: 'endurance', durationMin: 120, unitSystem: 'imperial', wetAdjust: false },
      }));
      window.localStorage.setItem('lando-world:workout-tracker:v1', JSON.stringify({
        version: 2,
        sessions: [{
          id: 1, date: '2026-12-24', template: 'FreeRide', place: 'outdoors', week: 1, phase: 'Foundation',
          notes: '', feeling: '', durationMin: 60, bikeTag: null, bikeId: 2, distanceKm: 32.187,
          createdAt: '2026-12-24T00:00:00.000Z',
          exercises: [{ name: 'Free ride', order: 0, sets: [{ setNumber: 1, loadLb: null, reps: null, minutes: 60, watts: null, rpe: null, done: true }] }],
        }],
      }));
    });
    await page.goto('/#/workout-tracker');
    await expect(view(page)).toBeVisible();
    await page.reload();
    await root(page).getByRole('button', { name: 'Start Free Ride', exact: true }).click();

    // Active bikes only; last-used (Quick Silver) pre-picked.
    const picker = root(page).locator('.wt_bike_group');
    await expect(picker.getByRole('button', { name: /Top Ganna/ })).toBeVisible();
    await expect(picker.getByRole('button', { name: /Madone/ })).toHaveCount(0);
    await expect(picker.locator('[data-id="2"]')).toHaveAttribute('aria-pressed', 'true');

    // Pick the other bike and save: the stored session carries it.
    await picker.locator('[data-id="1"]').click();
    await root(page).getByRole('button', { name: 'Finish & save session' }).click();
    await expect(root(page).getByRole('button', { name: /Free Ride session/ }).first()).toBeVisible();
    let stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect(stored.sessions[0].bikeId).toBe(1);

    // Edit re-tags, then clears to untagged.
    await root(page).getByRole('button', { name: /Free Ride session/ }).first().click();
    await root(page).getByRole('button', { name: 'Edit session' }).click();
    await expect(root(page).locator('.wt_bike_group [data-id="1"]')).toHaveAttribute('aria-pressed', 'true');
    await root(page).locator('.wt_bike_group [data-id=""]').click();
    await root(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(root(page).getByRole('button', { name: 'Edit session' })).toBeVisible();
    stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), STORAGE_KEY);
    expect('bikeId' in stored.sessions[0]).toBe(false);
  });

});
