import { test, expect } from '@playwright/test';

// Synthetic conflict mirroring the real shape that prompted this fix: every
// field identical except the episode outcome (Shared closed with recovery
// confirmed, This Device still open). All values invented.
async function openTrackerWithConflict(page, theme) {
  await page.addInitScript((theme) => {
    window.LEE_LEE_TRACKER_SUPABASE_CONFIG = {
      url: 'https://example.supabase.co',
      publishableKey: 'publishable-key-for-browser-smoke-tests',
    };
    localStorage.setItem('lando-world:theme', theme);
    localStorage.setItem('lando-world:lee-lees-tracker:device-identity:v1', 'Rolando');
    const session = { user: { id: 'browser-smoke-user' }, expires_at: Math.floor(Date.now() / 1000) + 3600 };
    let listener;
    window.supabase = {
      createClient: () => ({
        auth: {
          getSession: async () => ({ data: { session } }),
          onAuthStateChange: (callback) => { listener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
          signInWithPassword: async () => ({ data: { session } }),
          signOut: async () => { listener?.('SIGNED_OUT', null); return {}; },
        },
        channel: () => ({
          on() { return this; },
          subscribe: () => 'SUBSCRIBED',
        }),
        removeChannel: () => {},
        from: () => ({
          select() { return this; },
          eq() { return this; },
          order: async () => ({ data: [], error: null }),
          maybeSingle: async () => ({ data: null, error: null }),
          insert() { return { select: () => ({ single: async () => ({ data: null, error: { message: 'offline test client' } }) }) }; },
          upsert() { return { select: () => ({ single: async () => ({ data: null, error: { code: '42501', message: 'permission denied for table lee_lee_foods' } }) }) }; },
        }),
        rpc: async () => ({ data: null, error: { message: 'offline test client' } }),
      }),
    };
    const recheck = { id: 'synthetic-round-1', recordTimestamp: '2026-12-28T22:07:00.000Z', bloodSugar: 80, carbs: 0 };
    const base = {
      id: 'synthetic-conflict',
      type: 'Low Glucose',
      eventType: 'check',
      recordTimestamp: '2026-12-28T21:52:00.000Z',
      bloodSugar: 62,
      mealCarbs: 15,
      enteredBy: 'Synthetic',
      notes: '',
    };
    const sharedRecord = {
      ...base,
      lowGlucoseEpisode: {
        version: 1,
        thresholdSnapshot: { lowMgDl: 70 },
        rechecks: [recheck],
        closure: { kind: 'recovery-confirmed', recheckId: 'synthetic-round-1', confirmedAt: '2026-12-28T22:08:00.000Z' },
        pendingRecheck: null,
      },
    };
    const localRecord = {
      ...base,
      lowGlucoseEpisode: {
        version: 1,
        thresholdSnapshot: { lowMgDl: 70 },
        rechecks: [{ carbs: 0, bloodSugar: 80, recordTimestamp: recheck.recordTimestamp, id: 'synthetic-round-1' }],
        closure: null,
        pendingRecheck: null,
      },
    };
    localStorage.setItem('lando-world:lee-lees-tracker:sync-conflicts:v1', JSON.stringify([{
      recordId: base.id,
      localRecord,
      sharedRecord,
      operation: { id: 'synthetic-operation', type: 'upsert', payload: localRecord },
    }]));
  }, theme);
  await page.goto('/#/lee-lees-tracker');
  await expect(page.getByRole('heading', { name: /Lee-Lee.s Tracker/ })).toBeVisible();
}

for (const theme of ['dark', 'light']) {
  test(`conflict status link opens a readable conflict card (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    await openTrackerWithConflict(page, theme);
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);

    await page.locator('#lee_lee_settings_toggle').click();
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

    const syncStatus = page.locator('[data-settings-key="sync-status"]');
    const statusLinks = syncStatus.locator('.lee_lee_diabetes_conflict_review_link');
    // Friendly status message plus Overall status value, both tappable.
    await expect(statusLinks).toHaveCount(2);
    await expect(statusLinks.first()).toContainText('Conflict needs review');
    const linkBox = await statusLinks.first().boundingBox();
    expect(linkBox.height).toBeGreaterThanOrEqual(44);

    await statusLinks.first().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, 600));
    await statusLinks.first().click();

    await expect(page.getByRole('heading', { name: 'Records Needing Review' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    const episodeRow = page.locator('.lee_lee_diabetes_conflict_grid > div')
      .filter({ has: page.locator('dt', { hasText: 'Low Glucose episode' }) });
    await expect(episodeRow).toHaveClass(/is-different/);
    await expect(episodeRow).toContainText('Closed — recovery confirmed');
    await expect(episodeRow).toContainText('Still open');
    await expect(episodeRow).toContainText('80 mg/dL');
    await expect(episodeRow).toContainText('0 g carbs');

    const raw = episodeRow.locator('details.lee_lee_diabetes_conflict_raw');
    await expect(raw).toHaveCount(1);
    expect(await raw.evaluate(node => node.open)).toBe(false);
    await expect(raw.locator('pre').first()).toBeHidden();
    await raw.locator('summary').click();
    expect(await raw.evaluate(node => node.open)).toBe(true);
    await expect(raw.locator('pre').first()).toBeVisible();
    await expect(raw.locator('pre').first()).toContainText('"kind": "recovery-confirmed"');
    await expect(raw.locator('pre').nth(1)).toContainText('"closure": null');
  });
}
