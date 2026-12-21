import { expect, test } from '@playwright/test';
import { createIPhoneDevServer } from '../../scripts/dev-iphone.mjs';

let server;
let baseURL;
const key = 'lando-world:lee-lees-tracker:v1';
const foodId = '11111111-1111-4111-8111-111111111111';

test.beforeAll(async () => {
  server = createIPhoneDevServer({ bindAddress: { address: '127.0.0.1', netmask: '255.0.0.0' }, getMetadata: async () => ({ environment: 'local-device', appVersion: '1.0.0', branch: 'fix/llt-carb-calc-scroll-delete', commit: 'test', commitFull: 'test', dirty: true, sourceId: 'calc-scroll-delete-test' }) });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server?.listening) await new Promise(resolve => server.close(resolve)); });

const root = page => page.locator('#lee-lee-diabetes-root');

// Entry-context calculator with one favorite food already added to Selected Items.
async function openCalculatorWithBanana(page) {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(({ key }) => {
    localStorage.setItem(key, JSON.stringify({ schemaVersion: 1, records: [], settings: { glucoseTargetMin: 70, glucoseTargetMax: 180 }, insulinPlans: [], foodLibrary: [], savedMeals: [], metadata: {} }));
  }, { key });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');
  await page.evaluate(({ foodId }) => window.LeeLeeTrackerStorage.updateTrackerData(current => ({ ...current,
    foodLibrary: [...current.foodLibrary,
      { id: foodId, name: 'Banana', carbs: 27, servingLabel: '1 medium', sourceType: 'user', favorite: true, lastUsedAt: '2026-12-20T12:00:00Z' },
    ],
  })), { foodId });
  await root(page).getByRole('button', { name: 'Log Entry', exact: true }).click();
  if (await root(page).locator('[data-action="toggle-context-panel"][aria-expanded="false"]').count()) await root(page).locator('[data-action="toggle-context-panel"]').click();
  await root(page).getByRole('button', { name: 'Snacks', exact: true }).click();
  await root(page).locator('[data-action="open-carb-calculator"]').click();
  await expect(root(page).locator('[data-carb-calculator]')).toBeVisible();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(0);
  await root(page).getByRole('button', { name: 'Favorites', exact: true }).click();
  await root(page).locator(`[data-action="add-food-to-carb-calculator"][data-id="${foodId}"]`).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(root(page).locator('[data-carb-calculator-total]')).toHaveText('27 g');
}

test('scroll drag starting on the trash button keeps the selected row and total', async ({ page }) => {
  await openCalculatorWithBanana(page);
  const trash = root(page).getByRole('button', { name: 'Remove Banana', exact: true });
  await trash.scrollIntoViewIfNeeded();
  const box = await trash.boundingBox();
  expect(box).not.toBeNull();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // Right-thumb scroll toward the below-fold Use button, starting on the trash.
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(x, y - 26 * step);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(1);
  await expect(root(page).locator('[data-carb-calculator-total]')).toHaveText('27 g');
});

test('tapping the trash button still removes the selected row and total', async ({ page }) => {
  await openCalculatorWithBanana(page);
  await root(page).getByRole('button', { name: 'Remove Banana', exact: true }).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(0);
  await expect(root(page).locator('[data-carb-calculator-total]')).toHaveText('0 g');
});

test('tapping the trash button with the Favorites picker open removes the row', async ({ page }) => {
  await openCalculatorWithBanana(page);
  await root(page).getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(root(page).locator('[data-carb-library-list]')).toBeVisible();
  await root(page).getByRole('button', { name: 'Remove Banana', exact: true }).click();
  await expect(root(page).locator('[data-carb-calculator-row]')).toHaveCount(0);
  await expect(root(page).locator('[data-carb-calculator-total]')).toHaveText('0 g');
});
