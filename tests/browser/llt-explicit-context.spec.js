import { expect, test } from '@playwright/test';
import { createIPhoneDevServer } from '../../scripts/dev-iphone.mjs';

let server;
let baseURL;
const key = 'lando-world:lee-lees-tracker:v1';
test.beforeAll(async () => {
  server = createIPhoneDevServer({ bindAddress: { address: '127.0.0.1', netmask: '255.0.0.0' }, getMetadata: async () => ({ environment: 'local-device', appVersion: '1.0.0', branch: 'fix/llt-explicit-context', commit: 'test', commitFull: 'test', dirty: true, sourceId: 'explicit-context-test' }) });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server?.listening) await new Promise(resolve => server.close(resolve)); });

async function open(page, seed = []) {
  const remote = [];
  page.on('request', request => { if (/supabase\.co|deployment-version\.json/.test(request.url())) remote.push(request.url()); });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(({ key, seed }) => { localStorage.setItem(key, JSON.stringify({ schemaVersion: 1, records: seed, settings: { glucoseTargetMin: 70, glucoseTargetMax: 180 }, insulinPlans: [], foodLibrary: [], savedMeals: [], metadata: {} })); }, { key, seed });
  await page.goto(`${baseURL}/#/lee-lees-tracker`);
  await expect(page.locator('#lws-local-dev-badge')).toHaveText('LOCAL DEV');
  return remote;
}

const root = page => page.locator('#lee-lee-diabetes-root');
const context = page => root(page).locator('[name=type]');
const contextField = page => root(page).locator('[data-context-field]');
const contextButton = (page, name) => root(page).getByRole('button', { name, exact: true });
const contextHeader = page => root(page).locator('[data-action=toggle-context-panel]');
async function chooseContext(page, name) {
  if (!(await contextButton(page, name).isVisible())) await contextHeader(page).click();
  await contextButton(page, name).click();
}
const save = page => root(page).locator('[data-save-record]');
const stored = page => page.evaluate(key => localStorage.getItem(key), key);
async function newEntry(page) {
  await root(page).getByRole('button', { name: 'Log Entry', exact: true }).last().click();
  await expect(context(page)).toHaveValue('');
  // Context is a TPC-style collapsible panel of tappable buttons, not a
  // native select; it starts open while pending, none selected.
  await expect(root(page).locator('select[name=type]')).toHaveCount(0);
  await expect(root(page).locator('[data-action=choose-context]')).toHaveCount(7);
  await expect(root(page).locator('[data-action=choose-context][aria-pressed=true]')).toHaveCount(0);
  await expect(contextField(page)).toHaveAttribute('data-context-pending');
  await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(root(page).locator('[data-context-header-label]')).toHaveText('Choose a context...');
}

test('new entry requires context before focus handoff and blocks missing or invalid writes', async ({ page }) => {
  const remote = await open(page);
  await newEntry(page);
  // While no context is chosen, a header tap must not close the panel:
  // picking a context is the form's first job, not a 3-tap detour.
  await contextHeader(page).click();
  await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(contextButton(page, 'Correction')).toBeVisible();
  const before = await stored(page);
  await expect(contextButton(page, 'Correction')).toBeEnabled();
  expect(await page.evaluate(() => document.activeElement.matches('input, textarea'))).toBe(false);
  for (const name of ['bloodSugar', 'mealCarbs', 'insulinUnits', 'notes', 'date', 'time']) {
    await expect(root(page).locator(`[name="${name}"]`)).toBeVisible();
    await expect(root(page).locator(`[name="${name}"]`)).toBeDisabled();
  }
  await expect(root(page).locator('[data-action=open-carb-calculator]')).toBeDisabled();
  await expect(save(page)).toBeDisabled();
  // Exercise the save guard even when native disabled-button protection is bypassed.
  for (const value of ['', 'invalid-context']) {
    await context(page).evaluate((input, value) => {
      input.value = value;
      input.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }, value);
    await expect(root(page).locator('[data-context-error]')).toHaveText('Select a context before saving.');
    expect(await stored(page)).toBe(before);
  }
  await chooseContext(page, 'Correction');
  await expect(root(page).locator('[name=bloodSugar]')).toBeEnabled();
  await expect(root(page).locator('[name=bloodSugar]')).toBeFocused();
  await expect(save(page)).toBeEnabled();
  await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(root(page).locator('[data-context-header-label]')).toHaveText('Correction');
  // Once a context is chosen, the header toggles the panel as before.
  await contextHeader(page).click();
  await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(contextButton(page, 'Correction')).toBeVisible();
  await contextHeader(page).click();
  await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'false');
  await root(page).locator('[data-action=cancel]').click();
  await root(page).locator('.lee_lee_diabetes_bottom_nav [data-action=history]').click();
  await root(page).locator('.lee_lee_diabetes_bottom_nav [data-action=today]').click();
  await newEntry(page);
  expect(await stored(page)).toBe(before);
  expect(remote).toEqual([]);
});

test('scheduled contexts remain disabled without fallback; edit retains saved context and note-only safety', async ({ page }) => {
  const today = await page.evaluate(() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); });
  const timestamp = today + 'T12:00:00';
  await open(page, ['Breakfast', 'Lunch', 'Dinner', 'Bedtime'].map((type, i) => ({ id: `scheduled-${i}`, type, eventType: 'check-insulin', recordTimestamp: timestamp, createdAt: timestamp, updatedAt: timestamp, bloodSugar: 120, mealCarbs: 10, notes: 'original' })));
  await newEntry(page);
  for (const type of ['Breakfast', 'Lunch', 'Dinner', 'Bedtime']) {
    await expect(contextButton(page, `${type} ✔️`)).toBeDisabled();
  }
  for (const type of ['Snacks', 'Correction', 'Low Glucose']) await expect(contextButton(page, type)).toBeEnabled();
  await chooseContext(page, 'Correction');
  await root(page).locator('[name=date]').fill('2020-01-02');
  await expect(context(page)).toHaveValue('Correction');
  await chooseContext(page, 'Dinner');
  await root(page).locator('[name=date]').fill(today);
  await expect(context(page)).toHaveValue('Dinner');
  await contextHeader(page).click();
  await expect(contextButton(page, 'Dinner ✔️')).toBeDisabled();
  await expect(contextButton(page, 'Dinner ✔️')).toHaveAttribute('aria-pressed', 'true');
  await root(page).locator('[name=mealCarbs]').fill('10');
  const before = await stored(page);
  await save(page).click();
  await expect(root(page).locator('[data-editor-error]')).toContainText('Dinner has already been logged');
  expect(await stored(page)).toBe(before);
  await root(page).locator('[data-action=cancel]').click();
  await root(page).locator('[data-action=edit-today-record]').first().click();
  await expect(root(page).locator('[data-context-help], [data-context-calculator-placeholder]')).toHaveCount(0);
  await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(root(page).locator('[name=bloodSugar]')).toHaveValue('120');
  await expect(root(page).locator('[name=bloodSugar]')).toBeEnabled();
  await expect(contextField(page)).not.toHaveAttribute('data-context-pending');
  expect(await page.evaluate(() => document.activeElement.matches('input, textarea'))).toBe(false);
  const savedType = await context(page).inputValue();
  expect(['Breakfast','Lunch','Dinner','Bedtime']).toContain(savedType);
  await expect(root(page).locator('[data-context-header-label]')).toHaveText(savedType);
  await contextHeader(page).click();
  await expect(contextButton(page, savedType)).toBeEnabled();
  await expect(contextButton(page, savedType)).toHaveAttribute('aria-pressed', 'true');
  await contextHeader(page).click();
  await root(page).locator('[name=notes]').fill('note-only correction');
  await save(page).click();
  const after = JSON.parse(await stored(page)).records;
  expect(after).toHaveLength(4);
  expect(after.find(r => r.type === savedType).notes).toBe('note-only correction');
  await root(page).locator('[data-action=edit-today-record]').first().click();
  await chooseContext(page, 'Correction');
  expect(await page.evaluate(() => document.activeElement.matches('input, textarea'))).toBe(false);
  await root(page).locator('[data-action=cancel]').click();
});

test('context fields and tools follow valid selections in light and dark mode', async ({ page }, info) => {
  await open(page);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    await newEntry(page);
    await expect(root(page).locator('[name=bloodSugar]')).toBeDisabled();
    await page.screenshot({ path: info.outputPath(`pending-${theme}.png`), fullPage: true });
    await chooseContext(page, 'Breakfast');
    await root(page).locator('[name=notes]').fill('Keep my draft');
    for (const type of ['Lunch', 'Dinner', 'Snacks', 'Low Glucose', 'Correction', 'Bedtime']) {
      await chooseContext(page, type);
      await expect(root(page).locator('[name=bloodSugar]')).toBeFocused();
      await expect(root(page).locator('[name=bloodSugar]')).toBeEnabled();
      const usesCalculator = !['Correction', 'Bedtime'].includes(type);
      await expect(root(page).locator('[data-action=open-carb-calculator]')).toHaveCount(usesCalculator ? 1 : 0);
      if (usesCalculator) await expect(root(page).locator('[data-action=open-carb-calculator]')).toBeEnabled();
      await expect(root(page).locator('[name=notes]')).toHaveValue('Keep my draft');
    }
    await page.screenshot({ path: info.outputPath(`selected-${theme}.png`), fullPage: true });
    await root(page).locator('[data-action=cancel]').click();
  }
});

test('pending Context buttons invite a tap without taking focus; handoff never repeats', async ({ page }, info) => {
  await open(page);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    await newEntry(page);
    await expect(contextField(page)).toHaveAttribute('data-context-pending');
    expect(await page.evaluate(() => document.activeElement.matches('input, textarea'))).toBe(false);
    await expect(root(page).locator('[name=bloodSugar]')).toBeDisabled();
    await page.screenshot({ path: info.outputPath(`context-pending-${theme}.png`), fullPage: true });
    await chooseContext(page, 'Correction');
    const bloodSugar = root(page).locator('[name=bloodSugar]');
    await expect(bloodSugar).toBeEnabled();
    await expect(bloodSugar).toBeFocused();
    await expect(contextField(page)).not.toHaveAttribute('data-context-pending');
    await expect(contextHeader(page)).toHaveAttribute('aria-expanded', 'false');
    await contextHeader(page).click();
    const selected = contextButton(page, 'Correction');
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    // Selected button: accent green outline, TPC-style.
    await expect(selected).toHaveCSS('border-color', 'rgb(13, 176, 43)');
    await page.screenshot({ path: info.outputPath(`context-selected-${theme}.png`), fullPage: true });
    await bloodSugar.fill('120');
    const notes = root(page).locator('[name=notes]');
    await notes.fill('Keep focus here');
    await expect(notes).toBeFocused();
    await page.waitForTimeout(200);
    await expect(notes).toBeFocused();
    await expect(bloodSugar).toHaveValue('120');
    await root(page).locator('[data-action=cancel]').click();
  }
});
