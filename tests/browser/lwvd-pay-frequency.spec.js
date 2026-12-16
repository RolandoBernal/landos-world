import { test, expect } from '@playwright/test';

// Settings Pay Frequency uses the TPC/LLT collapsible tappable-button
// panel (Chief, 2026-12-16: "drop downs are overrated"), not a native
// select. A hidden input carries the value, so Save/Cancel/anchor logic
// is unchanged.
const key = 'lando-world:lwvd:v1';
const seed = { firstName: 'Violet', balanceCents: 10000, payday: '2026-12-27', frequency: '', onboarded: true };
const saved = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);

async function openSettings(page, theme) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/violet-dineros');
  await page.evaluate(({ k, s, t }) => {
    localStorage.setItem(k, JSON.stringify(s));
    localStorage.setItem('landos_world_appearance_preference_v1', t);
  }, { k: key, s: seed, t: theme });
  await page.reload();
  await page.locator('#settings').click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
}

for (const theme of ['light', 'dark']) {
  test(`${theme}: pay frequency panel picks, saves, cancels and clears`, async ({ page }, testInfo) => {
    await openSettings(page, theme);
    // No native select for this control; the header shows the current value.
    await expect(page.locator('select#frequency')).toHaveCount(0);
    const toggle = page.locator('#frequency');
    await expect(toggle).toHaveText(/Not set/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const options = page.locator('.frequency-options button');
    await expect(page.locator('#frequency-options')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`${theme}-closed.png`), fullPage: true });

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(options).toHaveCount(4);
    await expect(options).toHaveText(['Not set', 'Weekly', 'Every Two Weeks', 'Monthly']);
    // Current choice is marked; every label stays on one line at 52px.
    await expect(options.nth(0)).toHaveAttribute('aria-pressed', 'true');
    for (const option of await options.all()) {
      const box = await option.boundingBox();
      expect(box.height).toBe(52);
      expect(await option.evaluate(e => getComputedStyle(e).borderRadius)).toBe('9999px');
    }
    await page.screenshot({ path: testInfo.outputPath(`${theme}-open.png`), fullPage: true });

    // Picking collapses the panel and updates the header; nothing is
    // written until Save.
    await options.filter({ hasText: 'Every Two Weeks' }).click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveText(/Every Two Weeks/);
    expect((await saved(page)).frequency).toBe('');
    await page.getByRole('button', { name: 'Save Settings', exact: true }).click();
    expect((await saved(page)).frequency).toBe('biweekly');

    // Reopening shows the saved choice marked; Cancel discards a change.
    await page.locator('#settings').click();
    await expect(toggle).toHaveText(/Every Two Weeks/);
    await toggle.click();
    await expect(options.filter({ hasText: 'Every Two Weeks' })).toHaveAttribute('aria-pressed', 'true');
    await options.filter({ hasText: 'Monthly' }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await saved(page)).frequency).toBe('biweekly');

    // "Not set" saves back to the empty value exactly as the select did.
    await page.locator('#settings').click();
    await toggle.click();
    await options.filter({ hasText: 'Not set' }).click();
    await page.getByRole('button', { name: 'Save Settings', exact: true }).click();
    expect((await saved(page)).frequency).toBe('');
  });
}
