import { test, expect } from '@playwright/test';

// Chief, 2026-12-16: LWVD Settings labels sat ~2px above their field
// boxes and looked awful. Every Settings row label (First name,
// Starting Balance, Next payday, Pay frequency, Allowance amount)
// keeps a measured 8px
// of breathing room above its field, with the row icon still centered.
const key = 'lando-world:lwvd:v1';
const seed = { firstName: 'Violet', balanceCents: 10000, payday: '2026-12-27', frequency: 'biweekly', onboarded: true };

const rows = [
  ['First name', 'label[for="name"]', '#name'],
  ['Starting Balance', '.balance-setting .setting-label', '.balance-setting strong'],
  ['Next payday', 'label[for="payday"]', '#payday'],
  ['Pay frequency', '#frequency-label', '#frequency'],
  ['Allowance amount', 'label[for="allowance-amount"]', '#allowance-amount'],
];

for (const theme of ['light', 'dark']) {
  test(`${theme}: settings labels sit 8px above their fields, icons centered`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/violet-dineros');
    await page.evaluate(({ k, s, t }) => {
      localStorage.setItem(k, JSON.stringify(s));
      localStorage.setItem('landos_world_appearance_preference_v1', t);
    }, { k: key, s: seed, t: theme });
    await page.reload();
    await page.locator('#settings').click();
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

    for (const [name, labelSelector, fieldSelector] of rows) {
      const gap = await page.evaluate(({ l, f }) => {
        const label = document.querySelector(l).getBoundingClientRect();
        const field = document.querySelector(f).getBoundingClientRect();
        return field.top - label.bottom;
      }, { l: labelSelector, f: fieldSelector });
      expect(gap, `${name} label-to-field gap`).toBeGreaterThanOrEqual(7.5);
      expect(gap, `${name} label-to-field gap`).toBeLessThanOrEqual(8.5);
    }

    const iconOffsets = await page.locator('.settings-panel .setting-row').evaluateAll(
      els => els.map(row => {
        const r = row.getBoundingClientRect();
        const icon = row.querySelector('.setting-icon').getBoundingClientRect();
        return Math.abs((icon.top + icon.height / 2) - (r.top + r.height / 2));
      }),
    );
    expect(iconOffsets).toHaveLength(5);
    for (const offset of iconOffsets) expect(offset).toBeLessThanOrEqual(1);
  });
}
