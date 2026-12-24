import { test, expect } from '@playwright/test';

// Synthetic data only — never the real agenda link or teachers.
const SETTINGS_KEY = 'lando-world:levi-school-agenda:settings:v1';
const GUIDANCE_KEY = 'lando-world:levi-school-agenda:guidance-seen:v1';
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

test.describe("Levi's School Agenda (LSA) Phase 3", () => {
  // Most tests exercise the agenda itself, not the once-per-device
  // guidance sheet; its own test below starts with a clean device.
  test.beforeEach(async ({ page }, testInfo) => {
    if (!testInfo.title.includes('first-open guidance')) {
      await page.addInitScript((key) => {
        window.localStorage.setItem(key, '1');
      }, GUIDANCE_KEY);
    }
  });

  test('first-open guidance: shown once, Got it persists, Settings reopens it', async ({ page }) => {
    await mockWeather(page);
    await page.goto('/#/levi-school-agenda');
    const root = page.locator('#levi-school-agenda-root');
    const dialog = root.getByRole('dialog', { name: /Levi’s week, without the giant document/ });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('LSA turns the teachers’ weekly agenda into Levi’s classes, day by day.');
    await expect(dialog).toContainText('Monday to Friday, Levi’s classes only.');
    await expect(dialog).toContainText('Just today’s classes.');
    await expect(dialog).toContainText('Past weeks, when you need them.');
    await expect(dialog).toContainText('A parent adds the agenda link and picks Levi’s classes. Once.');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(root.locator('.lsa_shell')).toHaveAttribute('inert', '');

    await dialog.getByRole('button', { name: 'Got it' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), GUIDANCE_KEY)).toBe('1');

    await page.reload();
    await expect(root.getByRole('dialog')).toHaveCount(0);
    await root.getByRole('button', { name: 'Settings', exact: true }).click();
    await root.getByRole('button', { name: 'How LSA works' }).click();
    await expect(root.getByRole('dialog', { name: /without the giant document/ })).toBeVisible();
    await root.getByRole('button', { name: 'Got it' }).click();
    await expect(root.getByRole('dialog')).toHaveCount(0);
    await expect(root.getByRole('button', { name: 'How LSA works' })).toBeFocused();
  });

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
    await expect(root.getByRole('link', { name: 'Open school agenda' }))
      .toHaveAttribute('href', SOURCE_URL);

    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.getByRole('heading', { name: 'Download, then import' })).toBeVisible();
    const download = root.getByRole('link', { name: 'Download agenda file' });
    await expect(download).toHaveAttribute('href', `${SOURCE_URL}&download=1`);
    await expect(download).toHaveAttribute('target', '_blank');
    await expect(root.getByRole('button', { name: /Import agenda file/ })).toContainText('2');
    const schoolAgenda = root.getByRole('link', { name: 'Open school agenda' });
    await expect(schoolAgenda).toHaveAttribute('href', SOURCE_URL);
    await expect(schoolAgenda).toHaveClass(/lsa_btn--external/);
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

    await expect(root).toContainText('couldn’t be downloaded into the app');
    await expect(root).toContainText('Classes from the previous link are not shown');
    await expect(root).toContainText('Download, then import below');
    await expect(root.getByRole('heading', { name: 'Download, then import' })).toBeVisible();
    await expect(root.getByRole('link', { name: 'Download agenda file' }))
      .toHaveAttribute('href', 'https://school.example.sharepoint.com/:w:/g/personal/example/other-agenda?e=synthetic&download=1');
    await expect(root).not.toContainText('Agenda loaded. Choose');
    await expect(root).toContainText('came from a different link');
    await expect(root.locator('.lsa_class')).toHaveCount(0);
    await expect(root.getByRole('heading', { name: 'Science' })).toHaveCount(0);

    // The pill hides in Settings; Back returns to My week.
    await root.getByRole('button', { name: '← Back' }).click();
    await expect(root).toContainText('The agenda couldn’t be downloaded into the app');
    await expect(root).toContainText('came from a different link');
    await expect(root.getByRole('link', { name: 'Download agenda file' })).toBeVisible();
    await expect(root.getByRole('button', { name: /Import agenda file/ })).toBeVisible();
    await expect(root.getByRole('button', { name: 'Refresh agenda' })).toHaveCount(0);
    await expect(root.getByRole('link', { name: 'Open school agenda' })).toBeVisible();
    await expect(root).not.toContainText('Ask Mom or Dad');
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
    await expect(root).toContainText('The agenda couldn’t be downloaded into the app');
    await expect(root).toContainText('came from a different link');
    await expect(root).not.toContainText('classes found');
    expect(requested.some((url) => url.includes('other-agenda'))).toBe(true);

    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.locator('.lsa_class')).toHaveCount(0);
    await expect(root.getByLabel('School agenda link')).toHaveValue(newSource);
  });

  // A fresh (uncached) two-week document download, so My week / Today /
  // History render from the real parser exactly as on a phone.
  const escXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const paraXml = (text, bold = false) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}`
    + `<w:t xml:space="preserve">${escXml(text)}</w:t></w:r></w:p>`;
  const cellXml = (text) => `<w:tc>${paraXml(text)}</w:tc>`;
  const tableXml = (rows) => `<w:tbl>${rows.map((row) => `<w:tr>${row.join('')}</w:tr>`).join('')}</w:tbl>`;
  const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const subjectXml = (heading, note, entries) => [
    tableXml([[cellXml(heading)]]),
    ...(note ? [paraXml(note)] : []),
    tableXml([DAY_NAMES.map(cellXml), entries.map(cellXml)]),
  ].join('');
  function docxFromBody(bodyXml) {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>'
      + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
      + bodyXml
      + '</w:body></w:document>';
    // Stored (uncompressed) zip with the one part the engine reads.
    const name = Buffer.from('word/document.xml');
    const data = Buffer.from(xml);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(central.length + name.length, 12);
    eocd.writeUInt32LE(local.length + name.length + data.length, 16);
    return Buffer.concat([local, name, data, central, name, eocd]);
  }

  function syntheticDocx({ firstRange = 'Dec. 14–18', includePast = true } = {}) {
    return docxFromBody(
      paraXml(`Grade Weekly Agenda / Q2, Week 9: ${firstRange}`, true)
      + paraXml('Friday is a half day before the break.')
      + subjectXml('Science – Ms. Example', 'Bring a charged laptop all week.',
        ['Read pp. 40–42', 'Lab: density', 'Graph practice', 'Review sheet due', 'Quiz: chapter 4'])
      + subjectXml('English Language Arts – Ms. Example', '',
        ['Reading log', 'Essay draft due', 'Peer review', 'The Giver activity', 'Vocabulary check'])
      + subjectXml('Art (Coach Example)', '',
        ['Sketchbook check', 'Color study', 'Studio time', 'Studio time', 'Gallery walk'])
      + (includePast
        ? paraXml('Grade Weekly Agenda / Q2, Week 8: Dec. 7–11', true)
          + subjectXml('Science – Ms. Example', '',
            ['Old Monday', 'Old Tuesday', 'Old Wednesday', 'Old Thursday', 'Old Friday'])
        : ''),
    );
  }

  // Review-finding scenarios: a day table before any subject heading
  // (unnamed content) and the same subject heading twice (repeated
  // sections whose entries must all survive under one preference).
  function unnamedAndRepeatedDocx() {
    return docxFromBody(
      paraXml('Grade Weekly Agenda / Q2, Week 9: Dec. 14–18', true)
      + tableXml([
        DAY_NAMES.map(cellXml),
        ['Mystery Monday work', '', 'Mystery Wednesday work', '', ''].map(cellXml),
      ])
      + subjectXml('Science – Ms. Example', '',
        ['Cells reading', '', '', 'Review sheet due', ''])
      + subjectXml('Art (Coach Example)', '',
        ['Sketchbook check', '', '', 'Studio time', ''])
      + subjectXml('Science – Ms. Example', 'Second section note.',
        ['Lab safety sheet', 'Density lab', '', '', '']),
    );
  }

  async function seedFresh(page, fixedTime, docx = syntheticDocx()) {
    await page.clock.setFixedTime(fixedTime);
    await page.route('https://school.example.sharepoint.com/**', (route) => route.fulfill({
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      body: docx,
    }));
    await page.goto('/#/');
    await page.evaluate(({ settingsKey, sourceUrl }) => {
      window.localStorage.setItem(settingsKey, JSON.stringify({
        version: 1, sourceUrl, classes: {},
      }));
    }, { settingsKey: SETTINGS_KEY, sourceUrl: SOURCE_URL });
    await page.goto('/#/levi-school-agenda');
    await page.reload();
  }

  test('My week: day selector, teacher notes, school news, worth remembering', async ({ page }) => {
    await mockWeather(page);
    // Thursday of the synthetic week.
    await seedFresh(page, new Date(2026, 11, 17, 9, 0));
    const root = page.locator('#levi-school-agenda-root');
    await expect(root.getByRole('heading', { name: 'Your week ahead' })).toBeVisible();
    await expect(root).toContainText('December 14–18, 2026');
    await expect(root).toContainText('Agenda fetched');
    // Thursday is preselected as today. Phase 4A: the My week review
    // card is the guided-review entry for this (target) week.
    await expect(root.getByRole('button', { name: /Thursday, December 17 \(today\)/ }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect(root).toContainText('Review sheet due');
    await expect(root).toContainText('The Giver activity');
    await expect(root.getByRole('button', { name: 'Review my week' })).toBeVisible();
    await expect(root).toContainText('0 of 5 reviewed');

    // Pick Tuesday; entries follow the selected day.
    await root.getByRole('button', { name: /Tuesday, December 15/ }).click();
    await expect(root.getByRole('heading', { name: 'Tuesday, December 15' })).toBeVisible();
    await expect(root).toContainText('Lab: density');
    await expect(root.locator('.lsa_subjects')).not.toContainText('Review sheet due');

    // Teacher notes expand in place, verbatim.
    const notesToggle = root.getByRole('button', { name: 'Weekly teacher notes' }).first();
    await expect(notesToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(root.locator('.lsa_subjects')).not.toContainText('Bring a charged laptop all week.');
    await notesToggle.click();
    await expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(root.locator('.lsa_subjects')).toContainText('Bring a charged laptop all week.');

    // School news and extractive highlights with day/subject, no labels.
    await expect(root.getByRole('heading', { name: 'School news' })).toBeVisible();
    await expect(root).toContainText('Friday is a half day before the break.');
    await expect(root.getByRole('heading', { name: 'Worth remembering' })).toBeVisible();
    await expect(root).toContainText('not a complete list');
    await expect(root).toContainText('Quiz: chapter 4');
    await expect(root).toContainText('Friday · Science');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');
  });

  test('Today: weekday classes, weekend honesty, turned-off classes counted', async ({ page }) => {
    await mockWeather(page);
    await seedFresh(page, new Date(2026, 11, 17, 9, 0));
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(root.getByRole('heading', { name: 'Today’s classes' })).toBeVisible();
    await expect(root).toContainText('Thursday, December 17, 2026');
    await expect(root).toContainText('Review sheet due');
    await expect(root).not.toContainText('Lab: density');

    // Turn Art off in Settings; Today counts it instead of hiding it.
    // Back returns to Today, the tab Settings was opened from.
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await root.getByRole('button', { name: 'Art is chosen for Levi' }).click();
    await root.getByRole('button', { name: '← Back' }).click();
    await expect(root).toContainText('1 turned off in Settings');
    await expect(root).not.toContainText('Gallery walk');
  });

  test('Today on a weekend and History past weeks stay honest', async ({ page }) => {
    await mockWeather(page);
    // Saturday after the synthetic week.
    await seedFresh(page, new Date(2026, 11, 19, 9, 0));
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(root).toContainText('No school agenda for Saturday');
    await expect(root).not.toContainText('Review sheet due');
    await root.getByRole('button', { name: 'See My week' }).click();
    await expect(root.getByRole('heading', { name: 'Daily agenda' })).toBeVisible();

    await root.getByRole('button', { name: 'History', exact: true }).click();
    await expect(root.getByRole('heading', { name: 'Past weeks' })).toBeVisible();
    await expect(root).toContainText('Current week');
    await expect(root).toContainText('December 7–11, 2026');
    await expect(root).not.toContainText('reviewed');
    await root.getByRole('button', { name: /December 7–11, 2026/ }).click();
    await expect(root.getByRole('heading', { name: 'Past agenda' })).toBeVisible();
    await expect(root).toContainText('not the current week');
    await expect(root).toContainText('Old Monday');
    // Past view keeps History active, not My week.
    await expect(root.getByRole('button', { name: 'History', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await root.getByRole('button', { name: /Past weeks/ }).click();
    await expect(root.getByRole('heading', { name: 'Past weeks' })).toBeVisible();
  });

  test('cached copy: current week shows, History explains past weeks need a load', async ({ page }) => {
    await mockWeather(page);
    await page.clock.setFixedTime(new Date(2026, 11, 17, 9, 0));
    const cachedWeek = {
      ...week,
      label: 'Grade Weekly Agenda / Q2, Week 9: Dec. 14–18',
      mondayIso: '2026-12-14',
      fridayIso: '2026-12-18',
    };
    await seedConfigured(page, cachedWeek);
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('last agenda saved on this device');
    await root.getByRole('button', { name: 'History', exact: true }).click();
    await expect(root).toContainText('Past weeks aren’t in the saved copy');
    await expect(root).toContainText('Current week');
  });

  test('unnamed content kept with warning; repeated subject sections both show', async ({ page }) => {
    await mockWeather(page);
    await seedFresh(page, new Date(2026, 11, 17, 9, 0), unnamedAndRepeatedDocx());
    const root = page.locator('#levi-school-agenda-root');

    // Heading-less content is visible in its fallback section with the
    // parser warning in plain language — not dropped, not a class.
    await expect(root.getByRole('heading', { name: 'More from the agenda' })).toBeVisible();
    await expect(root).toContainText('had no class heading');
    await expect(root).toContainText('Mystery Monday work');
    await expect(root).toContainText('Mystery Wednesday work');
    // Thursday (today) still shows the named classes; counts ignore unnamed.
    await expect(root).toContainText('Review sheet due');
    await expect(root).toContainText('2 classes found · 2 chosen for Levi');

    // Both Science sections' Monday entries show in the one merged class.
    await root.getByRole('button', { name: /Monday, December 14/ }).click();
    await expect(root.locator('.lsa_subjects')).toContainText('Cells reading');
    await expect(root.locator('.lsa_subjects')).toContainText('Lab safety sheet');
    await root.getByRole('button', { name: /Tuesday, December 15/ }).click();
    await expect(root.locator('.lsa_subjects')).toContainText('Density lab');

    // Today keeps the fallback section too.
    await root.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(root.getByRole('heading', { name: 'More from the agenda' })).toBeVisible();
    await expect(root).toContainText('Mystery Wednesday work');

    // Settings: exactly one row for the repeated class, none for unnamed.
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.locator('.lsa_class')).toHaveCount(2);
    await expect(root.locator('.lsa_class', { hasText: 'Science' })).toHaveCount(1);
    await expect(root).toContainText('2 of 2 classes chosen for Levi');

    // Turning Science off hides both sections and counts it once; the
    // unnamed fallback is not a class and stays visible.
    await root.getByRole('button', { name: 'Science is chosen for Levi' }).click();
    // Back returns to Today; the pill then reaches My week.
    await root.getByRole('button', { name: '← Back' }).click();
    await root.getByRole('button', { name: 'My week', exact: true }).click();
    await root.getByRole('button', { name: /Monday, December 14/ }).click();
    await expect(root.locator('.lsa_subjects')).not.toContainText('Cells reading');
    await expect(root.locator('.lsa_subjects')).not.toContainText('Lab safety sheet');
    await expect(root).toContainText('2 classes found · 1 chosen for Levi');
    await expect(root).toContainText('1 turned off in Settings');
    await expect(root.getByRole('heading', { name: 'More from the agenda' })).toBeVisible();
    await expect(root).toContainText('Mystery Monday work');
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

  // ------------------------------------------------ Phase 3.1 retrieval --
  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  test('import fallback: load-failed card imports, provenance stays honest', async ({ page }) => {
    await mockWeather(page);
    await page.clock.setFixedTime(new Date(2026, 11, 17, 9, 0));
    // Configured link, download refused, nothing saved yet.
    await page.route('https://school.example.sharepoint.com/**', (route) => route.fulfill({
      status: 500, body: 'synthetic failure',
    }));
    await page.goto('/#/');
    await page.evaluate(({ settingsKey, sourceUrl }) => {
      window.localStorage.setItem(settingsKey, JSON.stringify({
        version: 1, sourceUrl, classes: {},
      }));
    }, { settingsKey: SETTINGS_KEY, sourceUrl: SOURCE_URL });
    await page.goto('/#/levi-school-agenda');
    await page.reload();
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('The agenda couldn’t be downloaded into the app');
    await expect(root.getByRole('link', { name: 'Download agenda file' }))
      .toHaveAttribute('href', `${SOURCE_URL}&download=1`);
    await expect(root.getByRole('button', { name: /Import agenda file/ })).toBeVisible();
    await expect(root.getByRole('button', { name: 'Refresh agenda' })).toHaveCount(0);
    await expect(root.getByRole('link', { name: 'Open school agenda' }))
      .toHaveAttribute('href', SOURCE_URL);

    await root.locator('#lsa-import-file').setInputFiles({
      name: 'agenda.docx', mimeType: DOCX_MIME, buffer: syntheticDocx(),
    });
    await expect(root).toContainText('Agenda imported on');
    await expect(root).toContainText('December 14–18, 2026');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');
    const cache = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), CACHE_KEY);
    expect(cache.origin).toBe('import');
    expect(cache.sourceFingerprint).toBeNull();

    // Reload: the download still fails, the import is the saved agenda
    // and is labeled as imported, never as fetched.
    await page.reload();
    await expect(root).toContainText('Couldn’t refresh — showing the agenda imported on');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');

    // An invalid file and an older-week file both keep the saved agenda.
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.getByRole('heading', { name: 'Download, then import' })).toBeVisible();
    await expect(root).toContainText('Current agenda: imported on');
    await root.locator('#lsa-import-file').setInputFiles({
      name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a docx'),
    });
    await expect(root).toContainText('could not be read as the school agenda');
    await expect(root).toContainText('3 of 3 classes chosen for Levi');
    await root.locator('#lsa-import-file').setInputFiles({
      name: 'old-agenda.docx',
      mimeType: DOCX_MIME,
      buffer: syntheticDocx({ firstRange: 'Dec. 7–11', includePast: false }),
    });
    await expect(root).toContainText('earlier week than the agenda already saved');
    await expect(root).toContainText('3 of 3 classes chosen for Levi');
  });

  test('import with no link configured still shows the agenda', async ({ page }) => {
    await mockWeather(page);
    await page.clock.setFixedTime(new Date(2026, 11, 17, 9, 0));
    await page.goto('/#/levi-school-agenda');
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('Not set up yet');
    await root.locator('#lsa-import-file').setInputFiles({
      name: 'agenda.docx', mimeType: DOCX_MIME, buffer: syntheticDocx(),
    });
    await expect(root).toContainText('Showing the agenda imported on');
    await expect(root).toContainText('Add the link in Settings to refresh it automatically');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');
    // Classes are configurable from the import alone.
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root).toContainText('3 of 3 classes chosen for Levi');
    // And it survives a reload with still no link.
    await page.reload();
    await expect(root).toContainText('Showing the agenda imported on');
  });

  test('PWA save failure points at download-then-import below and forces download=1', async ({ page }) => {
    await mockWeather(page);
    await page.route('https://school.example.sharepoint.com/**', (route) => route.fulfill({
      status: 500, body: 'synthetic failure',
    }));
    await page.goto('/#/levi-school-agenda');
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Go to Settings' }).click();
    // A pasted viewer link may explicitly say download=0. Step 1 must
    // still download the file, while the stored link stays exactly as
    // pasted so Open school agenda opens the viewer form.
    const viewerUrl = `${SOURCE_URL}&download=0`;
    await root.getByLabel('School agenda link').fill(viewerUrl);
    await root.getByRole('button', { name: 'Save and load agenda' }).click();
    await expect(root).toContainText('Download, then import below');
    await expect(root.getByRole('heading', { name: 'Download, then import' })).toBeVisible();
    await expect(root.getByRole('link', { name: 'Download agenda file' }))
      .toHaveAttribute('href', `${SOURCE_URL}&download=1`);
    await expect(root.getByRole('link', { name: 'Open school agenda' }))
      .toHaveAttribute('href', viewerUrl);
    const saved = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)), SETTINGS_KEY);
    expect(saved.sourceUrl).toBe(viewerUrl);
  });

  test('non-SharePoint PWA link keeps Refresh in the unavailable state', async ({ page }) => {
    await mockWeather(page);
    await page.route('https://example.com/**', (route) => route.fulfill({
      status: 500, body: 'synthetic failure',
    }));
    await page.goto('/#/');
    await page.evaluate((settingsKey) => {
      window.localStorage.setItem(settingsKey, JSON.stringify({
        version: 1, sourceUrl: 'https://example.com/agenda.docx', classes: {},
      }));
    }, SETTINGS_KEY);
    await page.goto('/#/levi-school-agenda');
    await page.reload();
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('The agenda couldn’t be downloaded into the app');
    await expect(root.getByRole('button', { name: 'Refresh agenda' })).toBeVisible();
    await expect(root.getByRole('link', { name: 'Download agenda file' })).toHaveCount(0);
    await expect(root.getByRole('button', { name: /Import agenda file/ })).toBeVisible();
    await expect(root.getByRole('link', { name: 'Open school agenda' })).toBeVisible();
  });

  test('native app downloads through CapacitorHttp, not browser fetch', async ({ page }) => {
    await mockWeather(page);
    await page.clock.setFixedTime(new Date(2026, 11, 17, 9, 0));
    const browserRequests = [];
    await page.route('https://school.example.sharepoint.com/**', (route) => {
      browserRequests.push(route.request().url());
      return route.fulfill({ status: 500, body: 'browser fetch must not be used' });
    });
    await page.addInitScript((base64) => {
      window.__lsaNativeCalls = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'ios',
        Plugins: {
          CapacitorHttp: {
            request: async (options) => {
              window.__lsaNativeCalls.push(options);
              return { status: 200, headers: {}, url: options.url, data: base64 };
            },
          },
        },
      };
    }, syntheticDocx().toString('base64'));
    await page.goto('/#/');
    await page.evaluate(({ settingsKey, sourceUrl }) => {
      window.localStorage.setItem(settingsKey, JSON.stringify({
        version: 1, sourceUrl, classes: {},
      }));
    }, { settingsKey: SETTINGS_KEY, sourceUrl: SOURCE_URL });
    await page.goto('/#/levi-school-agenda');
    await page.reload();
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('Agenda fetched');
    await expect(root).toContainText('December 14–18, 2026');
    await expect(root).toContainText('3 classes found · 3 chosen for Levi');
    expect(browserRequests).toEqual([]);
    const calls = await page.evaluate(() => window.__lsaNativeCalls);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0].method).toBe('GET');
    expect(calls[0].responseType).toBe('arraybuffer');
    expect(calls[0].url).toContain('download=1');
    expect(calls[0].connectTimeout).toBe(20000);
    expect(calls[0].readTimeout).toBe(20000);

    // NiOSa Settings is unchanged: import fallback only, no PWA steps.
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.getByRole('heading', { name: 'Import agenda file' })).toBeVisible();
    await expect(root.getByRole('link', { name: 'Download agenda file' })).toHaveCount(0);
    await expect(root.getByRole('button', { name: /Import agenda file/ })).toBeVisible();
  });

  test('native stale-source result is discarded when the link changes mid-load', async ({ page }) => {
    await mockWeather(page);
    await page.addInitScript(() => {
      window.__lsaNativeCalls = [];
      window.__lsaReleaseNative = null;
      window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'ios',
        Plugins: {
          CapacitorHttp: {
            request: async (options) => {
              window.__lsaNativeCalls.push(options.url);
              if (!options.url.includes('other-agenda')) {
                await new Promise((resolve) => { window.__lsaReleaseNative = resolve; });
              }
              return { status: 500, headers: {}, url: options.url, data: '' };
            },
          },
        },
      };
    });
    await page.goto('/#/');
    await page.evaluate(({ settingsKey, cacheKey, sourceUrl, cachedWeek }) => {
      window.localStorage.setItem(settingsKey, JSON.stringify({
        version: 1, sourceUrl, classes: {},
      }));
      window.localStorage.setItem(cacheKey, JSON.stringify({
        version: 1,
        fetchedAt: new Date().toISOString(),
        origin: 'link',
        sourceFingerprint: window.LandoLSA.sourceFingerprint(
          window.LandoLSAApp.downloadUrlFor(sourceUrl),
        ),
        result: {
          status: 'structured', boundary: 'confident', warnings: [],
          weeks: [cachedWeek], currentWeek: cachedWeek, sourceOrder: [], error: null,
        },
      }));
    }, {
      settingsKey: SETTINGS_KEY, cacheKey: CACHE_KEY, sourceUrl: SOURCE_URL, cachedWeek: week,
    });
    const root = page.locator('#levi-school-agenda-root');
    await page.goto('/#/levi-school-agenda');
    await page.reload();
    await expect(root).toContainText('Loading the agenda');

    const newSource = 'https://school.example.sharepoint.com/:w:/g/personal/example/other-agenda?e=synthetic';
    await page.evaluate(({ settingsKey, newSourceUrl }) => {
      const next = JSON.stringify({ version: 1, sourceUrl: newSourceUrl, classes: {} });
      window.localStorage.setItem(settingsKey, next);
      window.dispatchEvent(new StorageEvent('storage', { key: settingsKey, newValue: next }));
    }, { settingsKey: SETTINGS_KEY, newSourceUrl: newSource });
    await page.evaluate(() => window.__lsaReleaseNative());

    // The held native request settles as a failure for the old link; its
    // cache must not be shown under the new link, and the new link is
    // requested through the native plugin instead.
    await expect(root).toContainText('The agenda couldn’t be downloaded into the app');
    await expect(root).toContainText('came from a different link');
    await expect(root).not.toContainText('classes found');
    const calls = await page.evaluate(() => window.__lsaNativeCalls);
    expect(calls.some((url) => url.includes('other-agenda'))).toBe(true);
  });

  test('floating pill nav: three tabs, Settings via gear, pill hides there', async ({ page }) => {
    await mockWeather(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await seedConfigured(page);
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('3 classes found');

    // Exactly three tabs in the pill; Settings lives on the gear only.
    const pill = root.locator('.lsa_tabbar');
    await expect(pill.getByRole('button')).toHaveCount(3);
    await expect(pill.getByRole('button', { name: 'My week' })).toHaveAttribute('aria-current', 'page');
    await expect(pill.getByRole('button', { name: 'Settings' })).toHaveCount(0);
    await expect(root.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(1);

    // LLT/TPC geometry at phone width: 390 - 32 = 358 wide, 16px
    // insets, 12px above the bottom (no safe-area in this viewport).
    const box = await pill.boundingBox();
    expect(Math.round(box.width)).toBe(358);
    expect(Math.round(box.x)).toBe(16);
    expect(Math.round(844 - (box.y + box.height))).toBe(12);
    const styles = await pill.evaluate((el) => {
      const cs = getComputedStyle(el);
      const shell = getComputedStyle(el.parentElement);
      const veil = getComputedStyle(el.parentElement, '::before');
      return {
        radius: cs.borderTopLeftRadius,
        backdrop: cs.backdropFilter,
        shellBackdrop: shell.backdropFilter,
        veilBackdrop: veil.backdropFilter,
        veilMask: veil.maskImage,
      };
    });
    expect(styles.radius).toBe('36px');
    expect(styles.backdrop).toContain('blur(18px)');
    expect(styles.shellBackdrop).toBe('none');
    expect(styles.veilBackdrop).toContain('blur(14px)');
    expect(styles.veilMask).toContain('linear-gradient');

    // Last content clears the pill at full scroll.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const clearance = await root.evaluate((el) => {
      const main = el.querySelector('.lsa_main');
      const pillEl = el.querySelector('.lsa_tabbar');
      return pillEl.getBoundingClientRect().top - main.getBoundingClientRect().bottom;
    });
    expect(clearance).toBeGreaterThanOrEqual(0);

    // Gear opens Settings: pill and veil gone, Back is the exit, and
    // it returns to the tab Settings was opened from.
    await page.evaluate(() => window.scrollTo(0, 0));
    await root.getByRole('button', { name: 'Today', exact: true }).click();
    await root.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(root.getByRole('heading', { name: 'Agenda link' })).toBeVisible();
    await expect(root.locator('.lsa_tabbar_shell')).toHaveCount(0);
    await root.getByRole('button', { name: '← Back' }).click();
    await expect(root.locator('.lsa_tabbar')).toBeVisible();
    await expect(root.getByRole('button', { name: 'Today', exact: true }))
      .toHaveAttribute('aria-current', 'page');
  });
});

// ------------------------------------------------ Phase 4A review --
// Synthetic data only. The seeded cache is served after the download
// fails, exactly like a phone offline, so a completed review here
// records content state 'cached'.
const REVIEWS_KEY = 'lando-world:levi-school-agenda:reviews:v1';

function targetMondayIso() {
  const now = new Date();
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = local.getDay();
  const delta = day === 0 ? 1 : day === 6 ? 2 : -(day - 1);
  local.setDate(local.getDate() + delta);
  const pad = (v) => String(v).padStart(2, '0');
  return `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`;
}

function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function reviewWeek(mondayIso, { notes = true, keywords = true } = {}) {
  const entry = (text, order) => ({ text, paragraphs: [{ text }], order });
  return {
    label: 'Weekly Agenda — synthetic',
    mondayIso,
    fridayIso: addDays(mondayIso, 4),
    intro: [],
    subjects: [
      {
        name: 'Science – Ms. Example',
        teacherNotes: notes
          ? [{ text: 'Bring a charged laptop all week.', paragraphs: [{ text: 'Bring a charged laptop all week.' }], order: 2 }]
          : [],
        days: {
          monday: [entry(keywords ? 'Quiz on cells. Study the diagram.' : 'Cells reading.', 3)],
          tuesday: [entry('Density lab setup.', 4)],
          wednesday: [entry('Density lab.', 5)],
          thursday: [entry('Lab write-up.', 6)],
          friday: [entry('Chapter review.', 7)],
        },
        unassignedRows: [],
        order: 1,
      },
      {
        name: 'Art (Coach Example)',
        teacherNotes: [],
        days: {
          monday: [entry('Sketchbook check.', 9)],
          tuesday: [], wednesday: [], thursday: [], friday: [],
        },
        unassignedRows: [],
        order: 8,
      },
    ],
    everythingElse: [],
    warnings: [],
  };
}

async function seedReview(page, {
  role = null, result = null, reviews = null, mondayIso = targetMondayIso(),
} = {}) {
  await mockWeather(page);
  await page.route('https://school.example.sharepoint.com/**', (route) => route.fulfill({
    status: 500, body: 'synthetic failure',
  }));
  const cachedWeek = reviewWeek(mondayIso);
  const cacheResult = result || {
    status: 'structured', boundary: 'confident', warnings: [],
    weeks: [cachedWeek], currentWeek: cachedWeek, sourceOrder: [], error: null,
  };
  await page.goto('/#/');
  await page.evaluate(({
    settingsKey, cacheKey, reviewsKey, sourceUrl, role: seedRole,
    cacheResult: seedResult, reviews: seedReviews,
  }) => {
    window.localStorage.setItem(settingsKey, JSON.stringify({
      version: 1, sourceUrl, classes: {}, role: seedRole,
    }));
    window.localStorage.setItem(cacheKey, JSON.stringify({
      version: 1,
      fetchedAt: new Date().toISOString(),
      sourceFingerprint: window.LandoLSA.sourceFingerprint(
        window.LandoLSAApp.downloadUrlFor(sourceUrl),
      ),
      result: seedResult,
    }));
    if (seedReviews) window.localStorage.setItem(reviewsKey, JSON.stringify(seedReviews));
    else window.localStorage.removeItem(reviewsKey);
  }, {
    settingsKey: SETTINGS_KEY, cacheKey: CACHE_KEY, reviewsKey: REVIEWS_KEY,
    sourceUrl: SOURCE_URL, role, cacheResult, reviews,
  });
  await page.goto('/#/levi-school-agenda');
  await page.reload();
  return mondayIso;
}

async function savedReviews(page) {
  return page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || '{}'),
    REVIEWS_KEY);
}

test.describe("Levi's School Agenda (LSA) Phase 4A guided review", () => {
  // Review tests start past the once-per-device guidance sheet.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, '1');
    }, GUIDANCE_KEY);
  });

  test('full review: Mon-Fri, notes expanded, finale, Done, revisit keeps the time', async ({ page }) => {
    const monday = await seedReview(page);
    const root = page.locator('#levi-school-agenda-root');
    await expect(root.getByRole('button', { name: 'Review my week' })).toBeVisible();
    await expect(root).toContainText('0 of 5 reviewed');

    await root.getByRole('button', { name: 'Review my week' }).click();
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      await expect(root.getByRole('button', { name: `Mark ${day} reviewed` })).toBeVisible();
      await root.getByRole('button', { name: `Mark ${day} reviewed` }).click();
    }
    // Teacher notes in one place, expanded, after the days.
    await expect(root.getByRole('heading', { name: 'Teacher notes' })).toBeVisible();
    await expect(root).toContainText('Bring a charged laptop all week.');
    await root.getByRole('button', { name: 'Next' }).click();
    // Extractive finale, never claimed complete.
    await expect(root.getByRole('heading', { name: 'Worth remembering' })).toBeVisible();
    await expect(root).toContainText('not a complete list');
    await expect(root).toContainText('Quiz on cells.');
    await root.getByRole('button', { name: 'Finish review' }).click();
    await expect(root).toContainText('Sunday review done.');

    const record = (await savedReviews(page))[monday];
    expect(record.daysReviewed).toEqual(
      ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    );
    expect(record.reviewedAt).toBeTruthy();
    expect(record.contentState).toBe('cached');
    await expect(root.getByRole('button', { name: 'Revisit my week' })).toBeVisible();
    await expect(root).toContainText('Reviewed from a saved copy on this device.');

    // Today shows the quiet status, tapping through to My week.
    await root.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(root).toContainText('Sunday review done');
    await root.locator('.lsa_review_status').click();
    await expect(root.getByRole('button', { name: 'Revisit my week' })).toBeVisible();

    // Revisit re-runs the flow and never moves the original time.
    await root.getByRole('button', { name: 'Revisit my week' }).click();
    for (let i = 0; i < 6; i += 1) {
      await root.getByRole('button', { name: 'Next' }).click();
    }
    await root.getByRole('button', { name: 'Finish revisit' }).click();
    await expect(root).toContainText('Sunday review done.');
    expect((await savedReviews(page))[monday].reviewedAt).toBe(record.reviewedAt);
  });

  test('partial review persists across leaving and reload; Continue resumes', async ({ page }) => {
    const monday = await seedReview(page);
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Review my week' }).click();
    await root.getByRole('button', { name: 'Mark Monday reviewed' }).click();
    await root.getByRole('button', { name: 'Mark Tuesday reviewed' }).click();
    await root.getByRole('button', { name: 'Leave for now' }).click();
    await expect(root.getByRole('button', { name: 'Continue review — 2 of 5' }))
      .toBeVisible();
    await expect(root).toContainText('2 of 5 days reviewed.');

    await page.reload();
    await expect(root.getByRole('button', { name: 'Continue review — 2 of 5' }))
      .toBeVisible();
    expect((await savedReviews(page))[monday].daysReviewed)
      .toEqual(['monday', 'tuesday']);
    expect((await savedReviews(page))[monday].reviewedAt).toBeNull();

    // Continue resumes at Wednesday; Back returns to Tuesday.
    await root.getByRole('button', { name: 'Continue review — 2 of 5' }).click();
    await expect(root.getByRole('button', { name: 'Mark Wednesday reviewed' }))
      .toBeVisible();
    await root.getByRole('button', { name: '← Back' }).click();
    await expect(root.getByRole('button', { name: 'Mark Tuesday reviewed' }))
      .toBeVisible();
  });

  test('no notes and no keywords: notes/finale steps are skipped, Friday finishes', async ({ page }) => {
    const monday = targetMondayIso();
    const quietWeek = reviewWeek(monday, { notes: false, keywords: false });
    await seedReview(page, {
      mondayIso: monday,
      result: {
        status: 'structured', boundary: 'confident', warnings: [],
        weeks: [quietWeek], currentWeek: quietWeek, sourceOrder: [], error: null,
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Review my week' }).click();
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      await root.getByRole('button', { name: `Mark ${day} reviewed` }).click();
    }
    await expect(root).toContainText('Sunday review done.');
    expect((await savedReviews(page))[monday].reviewedAt).toBeTruthy();
  });

  test('source-order agenda: collapsed reading step records the warning state', async ({ page }) => {
    const monday = await seedReview(page, {
      result: {
        status: 'source-order', boundary: 'uncertain',
        warnings: ['week-heading-not-found'],
        weeks: [], currentWeek: null,
        sourceOrder: [
          { kind: 'paragraph', text: 'Science: read chapter 4.', paragraphs: [{ text: 'Science: read chapter 4.' }] },
          { kind: 'paragraph', text: 'Art: bring sketchbook.', paragraphs: [{ text: 'Art: bring sketchbook.' }] },
        ],
        error: null,
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('format looked unusual');
    await root.getByRole('button', { name: 'Review my week' }).click();
    await expect(root.getByRole('heading', { name: 'Everything from the teachers' }))
      .toBeVisible();
    await expect(root).toContainText('Science: read chapter 4.');
    await root.getByRole('button', { name: 'Mark as reviewed' }).click();
    await expect(root).toContainText('Sunday review done.');
    const record = (await savedReviews(page))[monday];
    expect(record.contentState).toBe('source-order');
    expect(record.daysReviewed).toHaveLength(5);
    await expect(root).toContainText(
      'Reviewed — the agenda format looked unusual this week.',
    );
  });

  test('stale week offers no review entry and no Done', async ({ page }) => {
    const staleMonday = addDays(targetMondayIso(), -7);
    await seedReview(page, { mondayIso: staleMonday });
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('hasn’t been updated for next week yet');
    await expect(root.getByRole('button', { name: /Review my week|Continue review/ }))
      .toHaveCount(0);
    await root.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(root.locator('.lsa_review_status')).toHaveCount(0);
    expect(await savedReviews(page)).toEqual({});
  });

  test('stale non-Monday agenda offers no review entry and no Done', async ({ page }) => {
    const monday = targetMondayIso();
    const staleWeek = {
      ...reviewWeek(addDays(monday, -7)),
      mondayIso: null, fridayIso: null,
      weekStartIso: addDays(monday, -6), weekEndIso: addDays(monday, -3),
      warnings: ['week-start-not-monday'],
    };
    await seedReview(page, {
      result: {
        status: 'source-order', boundary: 'uncertain',
        warnings: ['week-start-not-monday'],
        weeks: [staleWeek], currentWeek: staleWeek,
        sourceOrder: [
          { kind: 'paragraph', text: 'Weekly Agenda — synthetic', paragraphs: [{ text: 'Weekly Agenda — synthetic' }] },
          { kind: 'paragraph', text: 'Science: quiz Friday.', paragraphs: [{ text: 'Science: quiz Friday.' }] },
        ],
        error: null,
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await expect(root.getByRole('button', { name: /Review my week|Continue review/ }))
      .toHaveCount(0);
    expect(await savedReviews(page)).toEqual({});
  });

  test('collapsed review shows pre-heading announcements first, once', async ({ page }) => {
    const monday = targetMondayIso();
    const shortWeek = {
      ...reviewWeek(monday),
      mondayIso: null, fridayIso: null,
      weekStartIso: addDays(monday, 1), weekEndIso: addDays(monday, 4),
      warnings: ['week-start-not-monday', 'content-before-first-week-heading'],
      everythingElse: [
        { kind: 'paragraph', text: 'Picture day is Thursday.', paragraphs: [{ text: 'Picture day is Thursday.' }], order: -1 },
        { kind: 'paragraph', text: 'In-week note.', paragraphs: [{ text: 'In-week note.' }], order: 6 },
      ],
    };
    await seedReview(page, {
      result: {
        status: 'source-order', boundary: 'uncertain',
        warnings: shortWeek.warnings,
        weeks: [shortWeek], currentWeek: shortWeek,
        sourceOrder: [
          { kind: 'paragraph', text: 'Weekly Agenda — synthetic', paragraphs: [{ text: 'Weekly Agenda — synthetic' }] },
          { kind: 'paragraph', text: 'Science: read chapter 4.', paragraphs: [{ text: 'Science: read chapter 4.' }] },
          { kind: 'paragraph', text: 'In-week note.', paragraphs: [{ text: 'In-week note.' }] },
        ],
        error: null,
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Review my week' }).click();
    await expect(root.getByRole('heading', { name: 'Everything from the teachers' }))
      .toBeVisible();
    await expect(root).toContainText('Picture day is Thursday.');
    const text = await root.innerText();
    expect(text.indexOf('Picture day is Thursday.'))
      .toBeLessThan(text.indexOf('Science: read chapter 4.'));
    expect(text.split('Picture day is Thursday.')).toHaveLength(2);
    expect(text.split('In-week note.')).toHaveLength(2);
  });

  test('role gating: Levi phone hides link/classes, role buttons stay, switch back works', async ({ page }) => {
    await seedReview(page);
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.getByRole('heading', { name: 'Agenda link' })).toBeVisible();
    await expect(root.getByRole('heading', { name: 'This phone is' })).toBeVisible();
    await root.getByRole('button', { name: 'Levi’s', exact: true }).click();
    await expect(root.getByRole('heading', { name: 'Agenda link' })).toHaveCount(0);
    await expect(root.getByRole('heading', { name: 'Levi’s classes' })).toHaveCount(0);
    await expect(root.getByLabel('School agenda link')).toHaveCount(0);
    // "How LSA works" stays on Levi's phone (spec §4).
    await expect(root.getByRole('button', { name: 'How LSA works' })).toBeVisible();
    await expect(root.getByRole('button', { name: 'Levi’s', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect(root.getByRole('button', { name: 'A parent’s', exact: true }))
      .toBeVisible();

    // Persists across reload; a parent can switch it back, no PIN.
    await page.reload();
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.getByRole('heading', { name: 'Agenda link' })).toHaveCount(0);
    await root.getByRole('button', { name: 'A parent’s', exact: true }).click();
    await expect(root.getByRole('heading', { name: 'Agenda link' })).toBeVisible();
    await expect(root.getByRole('heading', { name: 'Levi’s classes' })).toBeVisible();
    const saved = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)),
      SETTINGS_KEY);
    expect(saved.role).toBe('parent');
  });

  test('parent status card: partial progress, then Done on a parent phone with warning', async ({ page }) => {
    const monday = targetMondayIso();
    await seedReview(page, {
      role: 'parent',
      reviews: {
        [monday]: {
          monday,
          daysReviewed: ['monday', 'tuesday', 'wednesday'],
          reviewedAt: null, contentState: null, weekLabel: '',
          recordedBy: null, contentFingerprint: null,
        },
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('3 of 5 days reviewed.');
    await expect(root.getByRole('button', { name: 'Continue review — 3 of 5' }))
      .toBeVisible();

    await seedReview(page, {
      role: 'parent',
      reviews: {
        [monday]: {
          monday,
          daysReviewed: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
          reviewedAt: new Date().toISOString(),
          contentState: 'source-order', weekLabel: 'Weekly Agenda — synthetic',
          recordedBy: 'parent', contentFingerprint: null,
        },
      },
    });
    await expect(root).toContainText('on a parent phone');
    await expect(root).toContainText(
      'Reviewed — the agenda format looked unusual this week.',
    );
    await expect(root.getByRole('button', { name: 'Revisit my week' })).toBeVisible();
  });
});

// ------------------------------------------------ Phase 4B family sync --
// Mocked Supabase (shared-client script route-stubbed, in-memory fake
// persisted to localStorage so reloads keep the "cloud"), synthetic
// data only — never the real agenda link or family account.
const SYNC_KEY = 'lando-world:levi-school-agenda:sync:v1';
const FAMILY_LINK = 'https://school.example.sharepoint.com/:w:/g/personal/example/family-agenda?e=synthetic';

const LSA_SYNC_STUB = `(() => {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const loadDb = () => JSON.parse(localStorage.getItem('fake-lsa-db')
    || '{"lsa_family_settings":[],"lsa_reviews":[]}');
  const saveDb = (db) => localStorage.setItem('fake-lsa-db', JSON.stringify(db));
  const offline = () => localStorage.getItem('fake-lsa-offline') === '1';
  window.__ensureCalls = 0;
  const client = {
    auth: {
      async getSession() {
        const id = localStorage.getItem('fake-lsa-session');
        return { data: { session: id
          ? { user: { id }, expires_at: Math.floor(Date.now() / 1000) + 3600 }
          : null }, error: null };
      },
      async refreshSession() { return this.getSession(); },
      async signOut() {
        localStorage.removeItem('fake-lsa-session');
        return { error: null };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
    from(table) {
      return {
        select() {
          const filters = [];
          let orderColumn = null;
          let range = null;
          const query = {
            eq(c, v) { filters.push([c, v]); return query; },
            order(c) { orderColumn = c; return query; },
            range(f, t) { range = [f, t]; return query; },
            then(resolve, reject) {
              if (offline()) {
                return Promise.resolve({
                  data: null, error: { code: '', message: 'Failed to fetch' },
                }).then(resolve, reject);
              }
              const db = loadDb();
              let rows = (db[table] || [])
                .filter((r) => filters.every(([c, v]) => r[c] === v)).map(clone);
              if (orderColumn) {
                rows.sort((a, b) => String(a[orderColumn]).localeCompare(String(b[orderColumn])));
              }
              if (range) rows = rows.slice(range[0], range[1] + 1);
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            },
          };
          return query;
        },
        async insert(row) {
          if (offline()) return { data: null, error: { code: '', message: 'Failed to fetch' } };
          const db = loadDb();
          db[table] = db[table] || [];
          const duplicate = db[table].some((r) => r.user_id === row.user_id
            && (table === 'lsa_family_settings' || r.monday_date === row.monday_date));
          if (duplicate) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          }
          db[table].push(clone(row));
          saveDb(db);
          return { data: null, error: null };
        },
      };
    },
    async rpc(name, params) {
      if (offline()) return { data: null, error: { code: '', message: 'Failed to fetch' } };
      const table = name.includes('family_settings')
        ? 'lsa_family_settings' : 'lsa_reviews';
      const db = loadDb();
      const row = (db[table] || []).find((r) => r.user_id === 'family-user'
        && (table === 'lsa_family_settings' || r.monday_date === params.p_monday_date));
      if (!row || row.version !== params.p_expected_version) {
        return { data: null, error: null };
      }
      for (const [k, v] of Object.entries(params)) {
        if (k.startsWith('p_') && !['p_expected_version', 'p_monday_date'].includes(k)) {
          row[k.slice(2)] = clone(v);
        }
      }
      row.version += 1;
      saveDb(db);
      return { data: clone(row), error: null };
    },
  };
  window.__fakeLsaDb = loadDb;
  globalThis.LandoSupabaseClient = {
    getConfig: () => ({
      url: 'https://fake.supabase.co', publishableKey: 'fake-key', configured: true,
    }),
    ensureClient: async () => { window.__ensureCalls += 1; return client; },
  };
})();`;

function syncDoc(enabled) {
  return {
    schemaVersion: 1,
    enabled,
    accountId: enabled ? 'family-user' : null,
    link: { version: 0, syncedUrl: null, pendingUrl: null, conflict: null },
    reviews: {},
    lastSyncedAt: null,
    lastError: null,
  };
}

async function seedSync(page, {
  role = 'parent', link = SOURCE_URL, reviews = null, enabled = false,
  db = null, signedIn = true, offline = false,
} = {}) {
  const monday = targetMondayIso();
  await mockWeather(page);
  await page.route('https://school.example.sharepoint.com/**', (route) => route.fulfill({
    status: 500, body: 'synthetic failure',
  }));
  await page.route('**/js/landos-world-supabase-client.js*', (route) => route.fulfill({
    contentType: 'text/javascript', body: LSA_SYNC_STUB,
  }));
  const cachedWeek = reviewWeek(monday);
  await page.goto('/#/');
  await page.evaluate((seed) => {
    window.localStorage.setItem(seed.settingsKey, JSON.stringify({
      version: 1, sourceUrl: seed.link, classes: {}, role: seed.role,
    }));
    window.localStorage.setItem(seed.cacheKey, JSON.stringify({
      version: 1,
      fetchedAt: new Date().toISOString(),
      sourceFingerprint: window.LandoLSA.sourceFingerprint(
        window.LandoLSAApp.downloadUrlFor(seed.sourceUrl),
      ),
      result: {
        status: 'structured', boundary: 'confident', warnings: [],
        weeks: [seed.cachedWeek], currentWeek: seed.cachedWeek,
        sourceOrder: [], error: null,
      },
    }));
    if (seed.reviews) {
      window.localStorage.setItem(seed.reviewsKey, JSON.stringify(seed.reviews));
    } else {
      window.localStorage.removeItem(seed.reviewsKey);
    }
    window.localStorage.setItem(seed.syncKey, JSON.stringify(seed.doc));
    window.localStorage.setItem('fake-lsa-db', JSON.stringify(
      seed.db || { lsa_family_settings: [], lsa_reviews: [] },
    ));
    if (seed.signedIn) window.localStorage.setItem('fake-lsa-session', 'family-user');
    else window.localStorage.removeItem('fake-lsa-session');
    if (seed.offline) window.localStorage.setItem('fake-lsa-offline', '1');
    else window.localStorage.removeItem('fake-lsa-offline');
  }, {
    settingsKey: SETTINGS_KEY, cacheKey: CACHE_KEY, reviewsKey: REVIEWS_KEY,
    syncKey: SYNC_KEY, sourceUrl: SOURCE_URL, link, role, reviews,
    doc: syncDoc(enabled), db, signedIn, offline, cachedWeek,
  });
  await page.goto('/#/levi-school-agenda');
  await page.reload();
  return monday;
}

const fakeDb = (page) => page.evaluate(() => window.__fakeLsaDb());
const reviewRow = (monday, overrides = {}) => ({
  user_id: 'family-user',
  monday_date: monday,
  days_reviewed: ['monday', 'tuesday', 'wednesday'],
  reviewed_at: null,
  content_state: null,
  week_label: 'Weekly Agenda — synthetic',
  recorded_by: null,
  version: 1,
  ...overrides,
});

test.describe("Levi's School Agenda (LSA) Phase 4B family sync", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, '1');
    }, GUIDANCE_KEY);
  });

  test('sync off: no Supabase calls from LSA, review queues locally', async ({ page }) => {
    await seedSync(page, { role: 'levi', enabled: false });
    const root = page.locator('#levi-school-agenda-root');
    await expect(root.getByRole('button', { name: 'Review my week' })).toBeVisible();
    const callsBefore = await page.evaluate(() => window.__ensureCalls);

    await root.getByRole('button', { name: 'Review my week' }).click();
    await root.getByRole('button', { name: 'Mark Monday reviewed' }).click();
    await root.getByRole('button', { name: 'Leave for now' }).click();
    await expect(root).toContainText('1 of 5 days reviewed.');
    await expect(root).not.toContainText('Waiting to sync');

    expect(await page.evaluate(() => window.__ensureCalls)).toBe(callsBefore);
    expect(await fakeDb(page)).toEqual({ lsa_family_settings: [], lsa_reviews: [] });
    const doc = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)),
      SYNC_KEY);
    expect(doc.enabled).toBe(false);
    expect(Object.values(doc.reviews)).toEqual([{ version: 0, dirty: true }]);
  });

  test('turning sync on seeds the link and pushes queued status; partial marks push', async ({ page }) => {
    const monday = targetMondayIso();
    await seedSync(page, {
      role: 'parent',
      enabled: false,
      reviews: {
        [monday]: {
          monday, daysReviewed: ['monday', 'tuesday', 'wednesday'],
          reviewedAt: null, contentState: null, weekLabel: '',
          recordedBy: null, contentFingerprint: null,
        },
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root.getByRole('heading', { name: 'Family sync' })).toBeVisible();
    await expect(root).toContainText('Off on this phone');
    await expect(root).toContainText('The agenda itself is never uploaded');
    const syncGroup = root.getByRole('group', { name: 'Family sync' });
    await expect(syncGroup.getByRole('button', { name: 'Off', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
    await syncGroup.getByRole('button', { name: 'On', exact: true }).click();
    await expect(root).toContainText('Family sync is on.');
    await expect(root).toContainText('On · Last synced');

    await expect.poll(async () => (await fakeDb(page)).lsa_family_settings.length).toBe(1);
    let db = await fakeDb(page);
    expect(db.lsa_family_settings[0].source_url).toBe(SOURCE_URL);
    expect(db.lsa_reviews[0].days_reviewed).toEqual(['monday', 'tuesday', 'wednesday']);
    expect(db.lsa_reviews[0].reviewed_at).toBeNull();

    // Another partial mark pushes without waiting for Done.
    await root.getByRole('button', { name: '← Back' }).click();
    await root.getByRole('button', { name: 'Continue review — 3 of 5' }).click();
    await root.getByRole('button', { name: 'Mark Thursday reviewed' }).click();
    await expect.poll(async () => (await fakeDb(page)).lsa_reviews[0].days_reviewed.length)
      .toBe(4);
    db = await fakeDb(page);
    expect(db.lsa_reviews[0].days_reviewed)
      .toEqual(['monday', 'tuesday', 'wednesday', 'thursday']);
  });

  test('parent phone pulls partial progress, then Done, on open', async ({ page }) => {
    const monday = targetMondayIso();
    await seedSync(page, {
      role: 'parent',
      enabled: true,
      db: {
        lsa_family_settings: [{
          user_id: 'family-user', source_url: SOURCE_URL, version: 1,
          updated_by: 'parent',
        }],
        lsa_reviews: [reviewRow(monday)],
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await expect(root).toContainText('3 of 5 days reviewed.');

    // Levi finishes on his phone (family copy moves); reopening pulls it.
    await page.evaluate((mondayIso) => {
      const db = JSON.parse(window.localStorage.getItem('fake-lsa-db'));
      const row = db.lsa_reviews.find((r) => r.monday_date === mondayIso);
      row.days_reviewed = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
      row.reviewed_at = new Date().toISOString();
      row.content_state = 'structured';
      row.recorded_by = 'parent';
      row.version += 1;
      window.localStorage.setItem('fake-lsa-db', JSON.stringify(db));
    }, monday);
    await page.reload();
    await expect(root).toContainText('Sunday review done');
    await expect(root).toContainText('on a parent phone');
  });

  test('toggle on with differing links shows both; choosing family replaces local', async ({ page }) => {
    await seedSync(page, {
      role: 'parent',
      enabled: false,
      db: {
        lsa_family_settings: [{
          user_id: 'family-user', source_url: FAMILY_LINK, version: 3,
          updated_by: 'parent',
        }],
        lsa_reviews: [],
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await root.getByRole('group', { name: 'Family sync' })
      .getByRole('button', { name: 'On', exact: true }).click();
    await expect(root).toContainText('The agenda link was changed on another phone.');
    await expect(root).toContainText(FAMILY_LINK);
    await expect(root).toContainText(SOURCE_URL);
    // Neither link was overwritten while the choice waits.
    expect((await fakeDb(page)).lsa_family_settings[0].source_url).toBe(FAMILY_LINK);
    await expect(root.getByLabel('School agenda link')).toHaveValue(SOURCE_URL);

    await root.getByRole('button', { name: 'Use the family link' }).click();
    await expect(root).toContainText('Using the family link on this phone.');
    await expect(root.getByLabel('School agenda link')).toHaveValue(FAMILY_LINK);
    await expect(root).not.toContainText('The agenda link was changed on another phone.');
  });

  test('signed out: honest copy, queue kept, Try again after sign-in pushes', async ({ page }) => {
    const monday = targetMondayIso();
    await seedSync(page, {
      role: 'parent',
      enabled: true,
      signedIn: false,
      reviews: {
        [monday]: {
          monday, daysReviewed: ['monday'],
          reviewedAt: null, contentState: null, weekLabel: '',
          recordedBy: null, contentFingerprint: null,
        },
      },
    });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(root).toContainText('isn’t signed in to the family account');
    await expect(root).toContainText('Sign in in Lee Lee’s Tracker or Violet Dineros');
    expect(await fakeDb(page)).toEqual({ lsa_family_settings: [], lsa_reviews: [] });

    await page.evaluate(() => window.localStorage.setItem('fake-lsa-session', 'family-user'));
    await root.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(async () => (await fakeDb(page)).lsa_reviews.length).toBe(1);
    await expect(root).toContainText('On · Last synced');
  });

  test('offline Done waits, then pushes when back online', async ({ page }) => {
    await seedSync(page, { role: 'levi', enabled: true, offline: true });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Review my week' }).click();
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      await root.getByRole('button', { name: `Mark ${day} reviewed` }).click();
    }
    await root.getByRole('button', { name: 'Next' }).click();
    await root.getByRole('button', { name: 'Finish review' }).click();
    await expect(root).toContainText('Sunday review done.');
    await expect(root).toContainText('Waiting to sync to family phones.');
    expect((await fakeDb(page)).lsa_reviews).toEqual([]);

    await page.evaluate(() => {
      window.localStorage.removeItem('fake-lsa-offline');
      window.dispatchEvent(new Event('online'));
    });
    await expect.poll(async () => (await fakeDb(page)).lsa_reviews.length).toBe(1);
    const db = await fakeDb(page);
    expect(db.lsa_reviews[0].reviewed_at).toBeTruthy();
    expect(db.lsa_reviews[0].recorded_by).toBe('levi');
    await expect(root).not.toContainText('Waiting to sync');
  });

  test('Levi setup sequence: sync on as parent, flip role, sync stays on', async ({ page }) => {
    await seedSync(page, { role: 'parent', enabled: false });
    const root = page.locator('#levi-school-agenda-root');
    await root.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await root.getByRole('group', { name: 'Family sync' })
      .getByRole('button', { name: 'On', exact: true }).click();
    await expect(root).toContainText('On · Last synced');
    await root.getByRole('button', { name: 'Levi’s', exact: true }).click();
    await expect(root).toContainText('Family sync stays on.');
    await expect(root.getByRole('heading', { name: 'Family sync' })).toHaveCount(0);
    await expect(root.getByLabel('School agenda link')).toHaveCount(0);

    await page.reload();
    await root.getByRole('button', { name: 'Review my week' }).click();
    await root.getByRole('button', { name: 'Mark Monday reviewed' }).click();
    await expect.poll(async () => (await fakeDb(page)).lsa_reviews.length).toBe(1);
    expect((await fakeDb(page)).lsa_reviews[0].days_reviewed).toEqual(['monday']);
  });
});
