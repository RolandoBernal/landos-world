import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const trackerSource = readFileSync(new URL('../js/lee-lee-carb-calculator.js', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../js/lee-lee-diabetes-tracker.js', import.meta.url), 'utf8');
const syncSource = readFileSync(new URL('../js/lee-lees-tracker-sync.js', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('../css/lee-lee-diabetes.css', import.meta.url), 'utf8');
const starterFoods = JSON.parse(readFileSync(new URL('../data/llt-starter-foods.json', import.meta.url), 'utf8'));

function getCssRuleBody(selectorText) {
  const selectorIndex = cssSource.indexOf(selectorText);
  assert.notEqual(selectorIndex, -1, `Missing CSS rule: ${selectorText}`);
  const openBraceIndex = cssSource.indexOf('{', selectorIndex);
  const closeBraceIndex = cssSource.indexOf('}', openBraceIndex);
  assert.notEqual(openBraceIndex, -1, `Missing CSS rule body: ${selectorText}`);
  assert.notEqual(closeBraceIndex, -1, `Missing CSS rule close: ${selectorText}`);
  return cssSource.slice(openBraceIndex + 1, closeBraceIndex);
}

function createLocalStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

function createTrackerRuntime(seed = {}, options = {}) {
  const context = {
    console,
    Date,
    Intl,
    JSON,
    Map,
    Math,
    Number,
    Object,
    Promise,
    RegExp,
    String,
    crypto: {
      randomUUID: () => `test-${Math.random().toString(36).slice(2)}`,
    },
    document: {
      addEventListener() {},
      getElementById: () => null,
    },
    localStorage: createLocalStorage(seed),
    location: options.location || { hostname: 'test.invalid' },
    navigator: {
      language: 'en-US',
      storage: {
        persist: () => Promise.resolve(false),
      },
    },
    window: null,
    LandoWorldBuildMetadata: options.buildMetadata,
  };
  context.window = context;
  context.globalThis = context;
  const source = options.editorAccess ? trackerSource.replace('  window.LeeLeeTrackerVerification = {', `
    window.editorTestAccess = {
      setOriginal(record) {
        currentEditor = { id: record.id, originalRecord: record, mealComponents: [], carbCalculatorRows: [], userEditedInsulin: true };
      },
      renderSharedSyncMigrationPrompt,
      getEditorDoseResult,
      buildPlanFromSettingsForm,
      activatePendingPlan,
      setPendingPlan(plan) {
        currentEditor = { mode: 'plan-confirmation', pendingPlan: plan };
      },
      buildRecordFromForm,
      renderCarbCalculator,
      setCalculatorContext(context, state = {}) {
        currentEditor = { calculatorSession: { context }, ...state };
      },
    };
    window.LeeLeeTrackerVerification = {`) : trackerSource;
  vm.runInNewContext(source, context);
  return context;
}

function calculatorMarkup(context = 'entry', state = {}) {
  const runtime = createTrackerRuntime({}, { editorAccess: true });
  runtime.editorTestAccess.setCalculatorContext(context, state);
  return runtime.editorTestAccess.renderCarbCalculator();
}

function createSyncRuntime() {
  const context = {
    console,
    Date,
    JSON,
    Math,
    Number,
    Object,
    Promise,
    String,
    URL,
    crypto: { randomUUID: () => 'test-sync-id' },
    document: { visibilityState: 'visible' },
    localStorage: createLocalStorage(),
    navigator: { onLine: true },
    window: null,
  };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(syncSource, context);
  return context;
}

function createTrackerReports() {
  return createTrackerRuntime().LeeLeeTrackerReports;
}

function record(overrides = {}) {
  return {
    id: `record-${Math.random()}`,
    type: 'Breakfast',
    bloodSugar: 180,
    insulinUnits: 5,
    administeredInsulinUnits: 5,
    suggestedTotalUnits: 7,
    suggestedBaseUnits: 4,
    suggestedCorrectionUnits: 3,
    recordTimestamp: '2026-08-01T07:42:00.000Z',
    createdAt: '2026-08-01T12:00:00.000Z',
    updatedAt: '2026-08-01T12:00:00.000Z',
    notes: '',
    ...overrides,
  };
}

function completeVerificationPlan(overrides = {}) {
  return {
    id: 'verification-plan',
    name: 'Verification Plan',
    effectiveFrom: '2026-07-31',
    effectiveTo: null,
    mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6, Snack: 0 },
    mealBaseUnits: 5,
    bedtimeBaseUnits: 17,
    bedtimeBaseUnitsMigratedTo17: true,
    insulinCarbRatioGrams: 10,
    doseRoundingMode: 'down',
    doseIncrementUnits: 0.5,
    minimumAllowableDoseUnits: 0.5,
    temporaryEatingAdjustment: {
      enabled: false,
      units: 0.5,
      startsAt: '',
      endsAt: '',
      contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'],
    },
    targetGlucoseMin: 70,
    targetGlucoseMax: 180,
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner', 'Snack'],
    correctionRanges: [
      { minGlucose: null, maxGlucose: 179, correctionUnits: 0 },
      { minGlucose: 180, maxGlucose: 249, correctionUnits: 1 },
      { minGlucose: 250, maxGlucose: null, correctionUnits: 2 },
    ],
    ...overrides,
  };
}

function installPlans(runtime, plans, activeInsulinPlanId) {
  runtime.LeeLeeTrackerStorage.updateTrackerData((current) => ({
    ...current,
    insulinPlans: plans,
    activeInsulinPlanId,
  }));
}

function editorForm({ date, time = '12:00' }) {
  return { elements: { date: { value: date }, time: { value: time } } };
}

function planActivationPlan(overrides = {}) {
  return completeVerificationPlan({
    id: 'plan-current',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    correctionRanges: [
      { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
      { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
      { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
      { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
      { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
      { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
      { minGlucose: 550, maxGlucose: null, correctionUnits: 6 },
    ],
    notes: 'Plan note',
    createdAt: '2026-07-31T12:00:00.000Z',
    updatedAt: '2026-07-31T12:00:00.000Z',
    ...overrides,
  });
}

function planSettingsForm(plan, overrides = {}) {
  const elements = {
    planName: { value: plan.name },
    effectiveFrom: { value: plan.effectiveFrom },
    bedtimeBaseUnits: { value: String(plan.bedtimeBaseUnits) },
    insulinCarbRatioGrams: { value: String(plan.insulinCarbRatioGrams) },
    doseRoundingMode: { value: plan.doseRoundingMode },
    doseIncrementUnits: { value: String(plan.doseIncrementUnits) },
    minimumAllowableDoseUnits: { value: String(plan.minimumAllowableDoseUnits) },
    targetGlucoseMin: { value: String(plan.targetGlucoseMin) },
    targetGlucoseMax: { value: String(plan.targetGlucoseMax) },
    notes: { value: plan.notes || '' },
    temporaryEatingAdjustmentEnabled: { checked: plan.temporaryEatingAdjustment.enabled },
    temporaryEatingAdjustmentUnits: { value: String(plan.temporaryEatingAdjustment.units) },
    temporaryEatingAdjustmentStartsDate: { value: '' },
    temporaryEatingAdjustmentStartsTime: { value: '' },
    temporaryEatingAdjustmentEndsDate: { value: '' },
    temporaryEatingAdjustmentEndsTime: { value: '' },
    temporaryEatingAdjustmentDurationDays: { value: '' },
  };
  plan.correctionRanges.forEach((range, index) => {
    elements[`rangeMin${index}`] = { value: range.minGlucose == null ? '' : String(range.minGlucose) };
    elements[`rangeMax${index}`] = { value: range.maxGlucose == null ? '' : String(range.maxGlucose) };
    elements[`rangeUnits${index}`] = { value: String(range.correctionUnits) };
  });
  Object.entries(overrides).forEach(([key, value]) => {
    elements[key] = { ...(elements[key] || {}), value };
  });
  return { elements };
}

function evaluateVerification(runtime, localPlan, authoritativePlan) {
  return runtime.LeeLeeTrackerVerification.evaluateInsulinPlanVerification({
    localPlan,
    authoritative: {
      settings: { version: 37, insulinPlan: authoritativePlan },
      sourcePlan: authoritativePlan,
      fetchedAt: '2026-12-24T06:07:06.746Z',
    },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 },
  });
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

function compactHtml(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function stripHtml(text) {
  return compactHtml(text.replace(/<[^>]*>/g, ''));
}

test('starter food seed data is valid and matches runtime seed normalization', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const ids = new Set();

  assert.equal(starterFoods.length, 104);
  starterFoods.forEach((food) => {
    assert.equal(typeof food.id, 'string');
    assert.match(food.id, /^starter\d*-/);
    assert.ok(food.name);
    assert.ok(food.servingLabel);
    assert.equal(['reference', 'verified-label', 'manufacturer'].includes(food.sourceType), true);
    assert.ok(food.sourceName);
    assert.ok(food.sourceUrl);
    assert.equal(Number.isFinite(food.carbs), true);
    assert.ok(food.carbs >= 0);
    assert.equal(ids.has(food.id), false);
    ids.add(food.id);
  });

  const normalized = helper.getValidatedStarterFoods();
  assert.equal(normalized.length, starterFoods.length);
  assert.equal(normalized.every((food) => /^starter\d*-/.test(food.seedKey)), true);
  assert.equal(normalized.every((food) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(food.id)), true);
  assert.equal(normalized.every((food) => ['reference', 'verified-label', 'manufacturer'].includes(food.sourceType)), true);
  assert.equal(normalized.every((food) => typeof food.carbs === 'number'), true);
  assert.equal(normalized.some((food) => food.seedKey === 'starter2-bagel-quarter' && food.name === 'Bagel'), true);
  assert.equal(normalized.some((food) => food.seedKey === 'starter2-submarine-sandwich' && food.carbs === 45), true);
  assert.equal(normalized.some((food) => food.seedKey === 'starter3-pbj-sandwich' && food.carbs === 45), true);
  assert.equal(normalized.some((food) => food.seedKey === 'starter3-chocolate-milk-cup' && food.carbs === 26), true);
  assert.equal(normalized.some((food) => food.seedKey === 'starter3-natures-bakery-fig-bar-twin-pack' && food.sourceType === 'verified-label'), true);
  const expectedNewFoods = {
    'starter-mini-powdered-donuts': ['Mini-Powdered Donuts', '3 donuts (53 g)', 30],
    'starter-strawberries-1lb': ['Strawberries', '1 lb (454 g)', 35],
    'starter-st-louis-bbq-ribs': ['St. Louis-style BBQ ribs', '4 pieces (with sauce)', 24],
    'starter-hot-dog-bun': ['Hot Dog (w/bun)', '1 standard beef hot dog + white bun', 24],
    'starter-honey-nut-cheerios': ['Honey Nut Cheerios', '1 cup (36 g)', 30],
    'starter-fairlife-milk': ['Fairlife Milk', '1 cup (240 ml)', 6],
    'starter-chobani-vanilla-greek-yogurt': ['Chobani Vanilla Greek Yogurt', '1 container (5.3 oz / 150 g)', 15],
    'starter-white-steamed-rice': ['White Steamed Rice', '1 cup cooked (loosely packed)', 45],
  };
  Object.entries(expectedNewFoods).forEach(([seedKey, [name, servingLabel, carbs]]) => {
    const food = normalized.find((item) => item.seedKey === seedKey);
    const source = starterFoods.find((item) => item.id === seedKey);
    assert.deepEqual([food?.name, food?.servingLabel, food?.carbs], [name, servingLabel, carbs]);
    assert.deepEqual(
      [food?.emoji, food?.category, food?.sourceType, food?.sourceName, food?.sourceUrl, food?.verificationNote],
      [source.emoji, source.category, source.sourceType, source.sourceName, source.sourceUrl, source.verificationNote],
    );
    assert.equal(helper.searchFoodItems(normalized, name).some((item) => item.seedKey === seedKey), true);
  });
});

test('new starter foods preserve stable metadata and quantity carb totals', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const foods = helper.seedStarterFoodsInDocument({ foodLibrary: [], metadata: {} }).data.foodLibrary;
  const cheerios = foods.find((food) => food.seedKey === 'starter-honey-nut-cheerios');
  assert.equal(cheerios.sourceType, 'manufacturer');
  assert.equal(cheerios.sourceName, 'General Mills');
  assert.equal(cheerios.sourceUrl, 'https://www.cheerios.com/products/honey-nut-cheerios');
  assert.equal(helper.calculateCarbCalculatorMealTotal([{ sourceType: 'food', foodId: cheerios.id, qty: '0.5', carbs: String(cheerios.carbs) }]), 15);
  assert.equal(helper.calculateCarbCalculatorMealTotal([{ sourceType: 'food', foodId: cheerios.id, qty: '2', carbs: String(cheerios.carbs) }]), 60);
});

test('starter food seeding is idempotent and preserves same-name user foods', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const userBanana = helper.normalizeFoodLibraryItem({
    id: 'family-banana',
    name: 'Banana',
    emoji: '🍌',
    carbs: 31,
    servingLabel: 'our usual banana',
    sourceType: 'verified-label',
    sourceName: 'Family label',
    createdAt: '2026-08-31T12:00:00.000Z',
    updatedAt: '2026-08-31T12:00:00.000Z',
  });
  const first = helper.seedStarterFoodsInDocument({ foodLibrary: [userBanana], metadata: {} });
  const second = helper.seedStarterFoodsInDocument(first.data);
  const bananas = second.data.foodLibrary.filter((food) => food.name === 'Banana');

  assert.equal(first.seededFoods.length, starterFoods.length);
  assert.equal(second.seededFoods.length, 0);
  assert.equal(second.data.foodLibrary.length, starterFoods.length + 1);
  assert.equal(bananas.length, 2);
  assert.equal(bananas.some((food) => food.id === 'family-banana' && food.carbs === 31), true);
  assert.equal(bananas.some((food) => food.seedKey === 'starter-banana-medium' && food.carbs === 27), true);
});

test('starter foods participate in search, recents, favorites, saved meals, and carb totals', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const foods = helper.seedStarterFoodsInDocument({ foodLibrary: [], metadata: {} }).data.foodLibrary;
  const pizza = helper.searchFoodItems(foods, 'pizza')[0];
  const favoritePizza = helper.normalizeFoodLibraryItem({ ...pizza, favorite: true });
  const recentPizza = helper.normalizeFoodLibraryItem({ ...pizza, lastUsedAt: '2026-08-31T12:00:00.000Z' });
  const rows = helper.mergeCarbCalculatorRows([], [{
    sourceType: 'food',
    foodId: pizza.id,
    name: pizza.name,
    emoji: pizza.emoji,
    servingLabel: pizza.servingLabel,
    sourceTypeSnapshot: pizza.sourceType,
    sourceNameSnapshot: pizza.sourceName,
    qty: '2',
    carbs: String(pizza.carbs),
  }]);
  const components = helper.buildMealComponentsFromCarbCalculatorRows(rows);

  assert.equal(pizza.seedKey, 'starter-thin-crust-pizza');
  assert.equal(helper.searchFoodItems([favoritePizza], 'CDC').length, 1);
  assert.equal(helper.getRecentFoodItems([recentPizza])[0].id, pizza.id);
  assert.equal(helper.calculateCarbCalculatorMealTotal(rows), 60);
  assert.equal(components[0].emojiSnapshot, '🍕');
  assert.equal(components[0].sourceTypeSnapshot, 'reference');
  assert.equal(components[0].sourceNameSnapshot, 'CDC Carb Choices');
  assert.equal(helper.calculateMealComponentTotal(components), 60);
});

test('food library keeps emoji optional and source labels backward-compatible', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const legacyFood = helper.normalizeFoodLibraryItem({
    id: 'legacy-food',
    name: 'Ketchup',
    carbs: 4,
    servingLabel: 'packet',
    createdAt: '2026-08-31T12:00:00.000Z',
    updatedAt: '2026-08-31T12:00:00.000Z',
  });
  const referenceFood = helper.normalizeFoodLibraryItem({
    id: 'starter-milk-cup',
    name: 'Milk',
    emoji: '🥛',
    carbs: 12,
    servingLabel: '1 cup',
    sourceType: 'reference',
    sourceName: 'CDC Carb Choices',
  });

  assert.equal(legacyFood.emoji, '');
  assert.equal(legacyFood.sourceType, '');
  assert.equal(helper.formatFoodSourceLabel(legacyFood), '');
  assert.equal(helper.formatFoodSourceLabel(referenceFood), 'Reference · CDC Carb Choices');
});

test('history grouping uses recordTimestamp rather than createdAt and sorts days newest first', () => {
  const reports = createTrackerReports();
  const groups = reports.groupRecordsByLocalDate([
    record({ id: 'entered-later', recordTimestamp: '2026-08-01T07:42:00.000Z', createdAt: '2026-08-03T12:00:00.000Z' }),
    record({ id: 'newer-day', recordTimestamp: '2026-08-02T10:00:00.000Z', createdAt: '2026-08-02T10:00:00.000Z' }),
  ]);

  assert.deepEqual(Array.from(groups, (group) => group.dateKey), ['2026-08-02', '2026-08-01']);
  assert.equal(groups[1].records[0].id, 'entered-later');
});

test('records inside a history day are ordered chronologically by event time', () => {
  const reports = createTrackerReports();
  const groups = reports.groupRecordsByLocalDate([
    record({ id: 'lunch', type: 'Lunch', recordTimestamp: '2026-08-01T12:00:00.000Z' }),
    record({ id: 'breakfast', type: 'Breakfast', recordTimestamp: '2026-08-01T07:42:00.000Z' }),
    record({ id: 'bedtime', type: 'Bedtime', recordTimestamp: '2026-08-01T21:00:00.000Z' }),
  ]);

  assert.deepEqual(Array.from(groups[0].records, (item) => item.id), ['breakfast', 'lunch', 'bedtime']);
});

test('daily summary uses valid glucose and actual administered insulin only', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateDailySummary([
    record({ id: 'a', bloodSugar: 198, administeredInsulinUnits: 5, suggestedTotalUnits: 7 }),
    record({ id: 'b', bloodSugar: 102, administeredInsulinUnits: null, insulinUnits: null, suggestedTotalUnits: 4 }),
    record({ id: 'c', bloodSugar: null, administeredInsulinUnits: 2, suggestedTotalUnits: 8 }),
  ]);

  assert.equal(summary.entryCount, 3);
  assert.equal(summary.averageBloodSugar, 150);
  assert.equal(summary.highestBloodSugar, 198);
  assert.equal(summary.lowestBloodSugar, 102);
  assert.equal(summary.totalInsulin, 7);
});

test('legacy insulinUnits displays as actual insulin and missing insulin does not crash', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateDailySummary([
    { id: 'legacy', type: 'Correction', bloodSugar: 210, insulinUnits: 3, date: '2026-08-01', time: '13:30' },
    { id: 'missing', type: 'Snack', bloodSugar: 120, date: '2026-08-01', time: '15:30' },
  ]);

  assert.equal(reports.getRecordActualInsulin({ insulinUnits: 3 }), 3);
  assert.equal(summary.totalInsulin, 3);
});

test('date and entry-type filters return the correct records across month boundaries', () => {
  const reports = createTrackerReports();
  const source = [
    record({ id: 'jul31-breakfast', type: 'Breakfast', recordTimestamp: '2026-07-31T07:42:00.000Z' }),
    record({ id: 'aug01-lunch', type: 'Lunch', recordTimestamp: '2026-08-01T12:00:00.000Z' }),
    record({ id: 'aug02-breakfast', type: 'Breakfast', recordTimestamp: '2026-08-02T08:00:00.000Z' }),
  ];
  const ranged = reports.filterRecordsByDateRange(source, {
    range: 'custom',
    startDate: '2026-07-31',
    endDate: '2026-08-01',
  });
  const typed = reports.filterRecordsByEntryType(ranged, 'Breakfast');

  assert.deepEqual(ranged.map((item) => item.id).sort(), ['aug01-lunch', 'jul31-breakfast']);
  assert.deepEqual(typed.map((item) => item.id), ['jul31-breakfast']);
});

test('clinical log keeps earliest primary record and includes additional checks', () => {
  const reports = createTrackerReports();
  const log = reports.buildClinicalLog([
    record({ id: 'breakfast-1', type: 'Breakfast', recordTimestamp: '2026-08-01T07:42:00.000Z' }),
    record({ id: 'breakfast-2', type: 'Breakfast', recordTimestamp: '2026-08-01T08:15:00.000Z' }),
    record({ id: 'snack', type: 'Snack', recordTimestamp: '2026-08-01T10:30:00.000Z' }),
  ]);

  assert.equal(log[0].primary.Breakfast.id, 'breakfast-1');
  assert.deepEqual(Array.from(log[0].additionalRecords, (item) => item.id), ['breakfast-2', 'snack']);
});

test('detailed report includes every selected record', () => {
  const reports = createTrackerReports();
  const detailed = reports.buildDetailedReport([
    record({ id: 'a', recordTimestamp: '2026-08-01T07:42:00.000Z' }),
    record({ id: 'b', type: 'Snack', recordTimestamp: '2026-08-01T10:30:00.000Z' }),
    record({ id: 'c', type: 'Dinner', recordTimestamp: '2026-08-02T18:30:00.000Z' }),
  ]);

  assert.equal(detailed.reduce((count, group) => count + group.records.length, 0), 3);
});

test('older records reconstruct event time from date and time fields', () => {
  const reports = createTrackerReports();
  const legacy = { id: 'legacy', type: 'Breakfast', date: '2026-08-01', time: '07:42', bloodSugar: 198, insulinUnits: 5 };
  assert.equal(reports.getRecordEventDateKey(legacy), '2026-08-01');
  assert.match(reports.formatTime(reports.getRecordTimestamp(legacy)), /7:42/);
});

test('print styles hide controls and use a white printable report', () => {
  assert.match(cssSource, /@media print/);
  assert.match(cssSource, /\.lee_lee_diabetes_nav,[\s\S]*display: none !important/);
  assert.match(cssSource, /\.lee_lee_diabetes_top,[\s\S]*display: none !important/);
  assert.match(cssSource, /\.pwa_network_status,[\s\S]*display: none !important/);
  assert.match(cssSource, /\.pwa_toast,[\s\S]*display: none !important/);
  assert.match(cssSource, /background: #ffffff !important/);
});

test('export print action uses the browser print dialog', () => {
  assert.match(trackerSource, /window\.print\(\)/);
});

test('printable clinical report uses report title and leaves missing values blank', () => {
  const reports = createTrackerReports();
  const html = reports.renderReportDocument('clinical', [
    record({ id: 'breakfast', type: 'Breakfast', bloodSugar: 124, administeredInsulinUnits: 4, notes: '' }),
    record({
      id: 'dinner-zero',
      type: 'Dinner',
      bloodSugar: 100,
      administeredInsulinUnits: 0,
      insulinUnits: null,
      notes: '',
      recordTimestamp: '2026-08-01T18:00:00.000Z',
    }),
    record({
      id: 'lunch',
      type: 'Lunch',
      bloodSugar: null,
      administeredInsulinUnits: null,
      insulinUnits: null,
      notes: '',
      recordTimestamp: '2026-08-01T12:00:00.000Z',
    }),
  ], 'Aug 1, 2026');
  const compact = compactHtml(html);

  assert.match(html, /Glucose &amp; Insulin Log/);
  assert.doesNotMatch(html, /<h2>Lee-Lee’s Tracker<\/h2>/);
  assert.doesNotMatch(html, /—/);
  assert.match(compact, /<td><span class="lee_lee_diabetes_numeric">124<\/span> mg\/dL<\/td> <td><span class="lee_lee_diabetes_numeric">4<\/span> units<\/td>/);
  assert.match(compact, /<th scope="col">Lunch BG<\/th> <th scope="col">Lunch Insulin<\/th>/);
  assert.match(compact, /<td><\/td> <td><\/td>/);
  assert.match(compact, /<td><span class="lee_lee_diabetes_numeric">100<\/span> mg\/dL<\/td> <td><span class="lee_lee_diabetes_numeric">0<\/span> units<\/td>/);
});

test('printable report header includes patient metadata from tracker settings', () => {
  const runtime = createTrackerRuntime();
  runtime.LeeLeeTrackerStorage.updateTrackerData((current) => ({
    ...current,
    settings: {
      ...(current.settings || {}),
      patientName: 'Levi Bernal',
      patientBirthDate: '2014-06-13',
      clinicName: "Vandy's Children's Hospital",
    },
  }));
  const html = runtime.LeeLeeTrackerReports.renderReportDocument('clinical', [
    record({ id: 'breakfast', type: 'Breakfast', bloodSugar: 124, administeredInsulinUnits: 4, notes: '' }),
  ], 'Aug 7, 2026 through Aug 13, 2026');
  const compact = compactHtml(html);

  assert.match(html, /Glucose &amp; Insulin Log/);
  assert.match(compact, /<dt>Patient<\/dt> <dd>Levi Bernal<\/dd>/);
  assert.match(compact, /<dt>Date of birth<\/dt> <dd>Jun 13, 2014<\/dd>/);
  assert.match(compact, /<dt>Clinic<\/dt> <dd>Vandy&#39;s Children&#39;s Hospital<\/dd>/);
  assert.match(compact, /<dt>Report range<\/dt> <dd>Aug 7, 2026 through Aug 13, 2026<\/dd>/);
  assert.match(compact, /<dt>Generated<\/dt> <dd>.+<\/dd>/);
  const orderedLabels = [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => match[1]);
  assert.deepEqual(orderedLabels, ['Patient', 'Date of birth', 'Clinic', 'Report range', 'Generated']);
  assert.doesNotMatch(html, /Clinic phone/);
  assert.doesNotMatch(html, /<h2>Lee-Lee’s Tracker<\/h2>/);
  assert.doesNotMatch(html, /Lando.s World/);
  assert.doesNotMatch(html, /Online|Offline/);
});

test('printable report header keeps all metadata labels when patient settings are blank', () => {
  const reports = createTrackerReports();
  const html = reports.renderReportDocument('clinical', [
    record({ id: 'breakfast', type: 'Breakfast', bloodSugar: 124, administeredInsulinUnits: 4, notes: '' }),
  ], 'Aug 7, 2026 through Aug 13, 2026');
  const orderedLabels = [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => match[1]);
  const compact = compactHtml(html);

  assert.deepEqual(orderedLabels, ['Patient', 'Date of birth', 'Clinic', 'Report range', 'Generated']);
  assert.match(compact, /<dt>Patient<\/dt> <dd><\/dd>/);
  assert.match(compact, /<dt>Date of birth<\/dt> <dd><\/dd>/);
  assert.match(compact, /<dt>Clinic<\/dt> <dd><\/dd>/);
  assert.match(compact, /<dt>Report range<\/dt> <dd>Aug 7, 2026 through Aug 13, 2026<\/dd>/);
  assert.match(compact, /<dt>Generated<\/dt> <dd>.+<\/dd>/);
});

test('print styles remove app shell navigation and status chrome', () => {
  assert.match(cssSource, /\.ecosystem_nav,[\s\S]*display: none !important/);
  assert.match(cssSource, /\.ecosystem_nav_back,[\s\S]*display: none !important/);
  assert.match(cssSource, /\.lando_settings_link,[\s\S]*display: none !important/);
  assert.match(cssSource, /\.pwa_network_status,[\s\S]*display: none !important/);
});

test('history visible window returns the newest day groups first', () => {
  const reports = createTrackerReports();
  const groups = reports.groupRecordsByLocalDate(Array.from({ length: 45 }, (_, index) => record({
    id: `day-${index}`,
    recordTimestamp: new Date(Date.UTC(2026, 7, 1 + index, 12)).toISOString(),
  })));
  const visible = reports.getVisibleHistoryGroups(groups, 30);

  assert.equal(visible.length, 30);
  assert.equal(visible[0].dateKey, '2026-09-14');
  assert.equal(visible[29].dateKey, '2026-08-16');
});

test('history visible summary and badge count reflect the displayed history', () => {
  const reports = createTrackerReports();
  const groups = [
    { dateKey: '2026-08-03', records: [record({ id: 'a' }), record({ id: 'b' })] },
    { dateKey: '2026-08-02', records: [record({ id: 'c' })] },
  ];

  assert.equal(reports.getHistoryVisibleSummary(groups), '2 Days • 3 Entries');
  assert.equal(reports.getHistoryVisibleSummary([{ dateKey: '2026-08-03', records: [record({ id: 'single' })] }]), '1 Day • 1 Entry');
  assert.equal(reports.getHistoryVisibleSummary([]), '0 Days • 0 Entries');
  assert.equal(reports.getHistoryFilterCount({ range: 'all', type: 'All' }), 0);
  assert.equal(reports.getHistoryFilterCount({ range: 'last30', type: 'Breakfast' }), 2);
});

test('daily summaries are memoized for identical record groups', () => {
  const reports = createTrackerReports();
  const source = [
    record({ id: 'memo-a', bloodSugar: 100, updatedAt: '2026-08-01T12:00:00.000Z' }),
    record({ id: 'memo-b', bloodSugar: 200, updatedAt: '2026-08-01T12:05:00.000Z' }),
  ];
  const first = reports.calculateDailySummary(source);
  const cacheAfterFirst = reports.getDailySummaryCacheSize();
  const second = reports.calculateDailySummary([...source].reverse());

  assert.equal(first, second);
  assert.equal(reports.getDailySummaryCacheSize(), cacheAfterFirst);
});

test('report registry describes current reports independently from export rendering', () => {
  const reports = createTrackerReports();
  const ids = Array.from(reports.reportRegistry, (report) => report.id);

  assert.deepEqual(ids, ['clinical', 'detailed']);
  assert.equal(reports.reportRegistry[0].printLayout, 'landscape');
  assert.equal(reports.buildClinicalReport([record({ id: 'clinical-source' })]).id, 'clinical');
  assert.equal(reports.buildDetailedReportData([record({ id: 'detailed-source' })]).id, 'detailed');
});

test('reports summary uses actual recorded insulin and missing values do not become zero', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateReportSummary([
    record({
      id: 'breakfast',
      type: 'Breakfast',
      bloodSugar: 160,
      mealCarbs: 42,
      administeredInsulinUnits: 6,
      suggestedTotalUnits: 5.5,
      recordTimestamp: '2026-08-01T07:30:00.000Z',
    }),
    record({
      id: 'lunch-missing-carbs',
      type: 'Lunch',
      bloodSugar: 120,
      mealCarbs: null,
      administeredInsulinUnits: null,
      insulinUnits: null,
      suggestedTotalUnits: 4,
      recordTimestamp: '2026-08-01T12:00:00.000Z',
    }),
    record({
      id: 'bedtime',
      type: 'Bedtime',
      bloodSugar: null,
      administeredInsulinUnits: 17,
      suggestedTotalUnits: 13,
      recordTimestamp: '2026-08-02T21:00:00.000Z',
    }),
  ], { range: 'custom', startDate: '2026-08-01', endDate: '2026-08-02' });

  assert.equal(summary.dayCount, 2);
  assert.equal(summary.entryCount, 3);
  assert.equal(summary.glucose.count, 2);
  assert.equal(summary.glucose.average, 140);
  assert.equal(summary.insulin.total, 23);
  assert.equal(summary.insulin.fastActing.total, 6);
  assert.equal(summary.insulin.longActing.total, 17);
  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(summary.carbs.total, 42);
  assert.equal(summary.carbs.count, 1);
  assert.equal(summary.carbs.averagePerEntry, 42);
});

test('report day count uses inclusive calendar dates without elapsed-time math', () => {
  const reports = createTrackerReports();

  assert.equal(reports.getInclusiveCalendarDayCount('2026-08-28', '2026-09-02'), 6);
  assert.equal(reports.getInclusiveCalendarDayCount('2026-09-02', '2026-09-02'), 1);
  assert.equal(reports.getInclusiveCalendarDayCount('2026-08-27', '2026-09-02'), 7);
  assert.equal(reports.getInclusiveCalendarDayCount('2026-09-02', '2026-08-28'), null);
});

test('standard report presets resolve to completed local calendar days', () => {
  const reports = createTrackerReports();
  const now = new Date('2026-09-03T08:00:00');
  const last7 = reports.resolveReportRange({ range: 'last7' }, now);
  const last14 = reports.resolveReportRange({ range: 'last14' }, now);
  const last30 = reports.resolveReportRange({ range: 'last30' }, now);

  assert.deepEqual(
    [last7.startDate, last7.endDate, last7.dayCount, last7.descriptor, last7.includesToday],
    ['2026-08-27', '2026-09-02', 7, '7 completed days', false],
  );
  assert.deepEqual(
    [last14.startDate, last14.endDate, last14.dayCount, last14.descriptor, last14.includesToday],
    ['2026-08-20', '2026-09-02', 14, '14 completed days', false],
  );
  assert.deepEqual(
    [last30.startDate, last30.endDate, last30.dayCount, last30.descriptor, last30.includesToday],
    ['2026-08-04', '2026-09-02', 30, '30 completed days', false],
  );
});

test('standard reports stay stable throughout the current day and roll at midnight', () => {
  const reports = createTrackerReports();
  const times = ['08:00:00', '13:00:00', '18:00:00', '23:00:00'];
  times.forEach((time) => {
    const range = reports.resolveReportRange({ range: 'last7' }, new Date(`2026-09-03T${time}`));
    assert.equal(range.startDate, '2026-08-27');
    assert.equal(range.endDate, '2026-09-02');
    assert.equal(range.dayCount, 7);
  });

  const afterRollover = reports.resolveReportRange({ range: 'last7' }, new Date('2026-09-04T00:01:00'));
  assert.equal(afterRollover.startDate, '2026-08-28');
  assert.equal(afterRollover.endDate, '2026-09-03');
  assert.equal(afterRollover.dayCount, 7);
});

test('today records do not affect a standard completed-days report', () => {
  const reports = createTrackerReports();
  const source = [
    record({ id: 'completed-breakfast', type: 'Breakfast', mealCarbs: 40, administeredInsulinUnits: 5, recordTimestamp: '2026-09-02T08:00:00.000Z' }),
    record({ id: 'today-breakfast', type: 'Breakfast', mealCarbs: 90, administeredInsulinUnits: 12, recordTimestamp: '2026-09-03T08:00:00.000Z' }),
  ];
  const range = reports.resolveReportRange({ range: 'last7' }, new Date('2026-09-03T18:00:00'));
  const filtered = reports.filterRecordsByResolvedReportRange(source, range);
  const summary = reports.calculateReportSummary(filtered, range);

  assert.deepEqual(filtered.map((item) => item.id), ['completed-breakfast']);
  assert.equal(summary.carbs.total, 40);
  assert.equal(summary.carbs.averagePerDay, 40 / 7);
  assert.equal(summary.insulin.fastActing.total, 5);
  assert.equal(summary.insulin.fastActingAveragePerDay, 5 / 7);
  assert.equal(summary.insulin.averagePerDay, 5 / 7);
});

test('standard report ranges remain exact calendar days across DST transitions', () => {
  const reports = createTrackerReports();
  const spring = reports.resolveReportRange({ range: 'last7' }, new Date('2026-03-09T09:00:00'));
  const fall = reports.resolveReportRange({ range: 'last7' }, new Date('2026-11-02T09:00:00'));

  assert.equal(spring.dayCount, 7);
  assert.equal(spring.dateKeys.length, 7);
  assert.deepEqual([spring.startDate, spring.endDate], ['2026-03-02', '2026-03-08']);
  assert.equal(fall.dayCount, 7);
  assert.equal(fall.dateKeys.length, 7);
  assert.deepEqual([fall.startDate, fall.endDate], ['2026-10-26', '2026-11-01']);
});

test('reports per-day metrics use the selected inclusive report period', () => {
  const reports = createTrackerReports();
  const bedtimeRecords = ['2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02']
    .map((dateKey) => record({
      id: `bedtime-${dateKey}`,
      type: 'Bedtime',
      bloodSugar: null,
      mealCarbs: null,
      administeredInsulinUnits: 17,
      insulinType: 'long-acting',
      recordTimestamp: `${dateKey}T22:00:00.000Z`,
    }));
  const summary = reports.calculateReportSummary(bedtimeRecords, {
    range: 'custom',
    startDate: '2026-08-28',
    endDate: '2026-09-02',
  });

  assert.equal(summary.dayCount, 6);
  assert.equal(summary.entryCount, 6);
  assert.equal(summary.rates.entriesPerDay, 1);
  assert.equal(summary.rates.glucoseReadingsPerDay, 0);
  assert.equal(summary.rates.insulinAdministrationsPerDay, 1);
  assert.equal(summary.insulin.count, 6);
  assert.equal(summary.insulin.total, 102);
  assert.equal(summary.insulin.averagePerDay, 17);
  assert.equal(summary.insulin.longActing.total, 102);
  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(summary.insulin.bedtimeLongActing.count, 6);
  assert.equal(summary.insulin.fastActing.total, null);
  assert.equal(summary.carbs.averagePerDay, null);
  assert.equal(summary.glucose.count / summary.dayCount, 0);
});

test('single-day report per-day metrics use a one-day denominator', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateReportSummary([
    record({
      id: 'single-day-bedtime',
      type: 'Bedtime',
      bloodSugar: null,
      mealCarbs: null,
      administeredInsulinUnits: 17,
      insulinType: 'long-acting',
      recordTimestamp: '2026-09-02T22:00:00.000Z',
    }),
  ], {
    range: 'custom',
    startDate: '2026-09-02',
    endDate: '2026-09-02',
  });

  assert.equal(summary.dayCount, 1);
  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(summary.insulin.averagePerDay, 17);
  assert.ok(Number.isFinite(summary.insulin.bedtimeLongActing.average));
});

test('bedtime long-acting average uses recorded bedtime administrations, not calendar days', () => {
  const reports = createTrackerReports();
  const longActingDays = ['2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02'];
  const summary = reports.calculateReportSummary(longActingDays.map((dateKey) => record({
    id: `long-acting-${dateKey}`,
    type: 'Bedtime',
    bloodSugar: null,
    mealCarbs: null,
    administeredInsulinUnits: 17,
    insulinType: 'long-acting',
    recordTimestamp: `${dateKey}T22:00:00.000Z`,
  })), {
    range: 'custom',
    startDate: '2026-08-27',
    endDate: '2026-09-02',
  });

  assert.equal(summary.dayCount, 7);
  assert.equal(summary.insulin.longActing.total, 102);
  assert.equal(summary.insulin.bedtimeLongActing.count, 6);
  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(reports.formatInsulin(Number(summary.insulin.bedtimeLongActing.average.toFixed(1))), '17 units');
});

test('bedtime expected-dose completeness excludes today in custom ranges', () => {
  const reports = createTrackerReports();
  const records = ['2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02']
    .map((dateKey) => record({
      id: `bedtime-${dateKey}`,
      type: 'Bedtime',
      bloodSugar: null,
      mealCarbs: null,
      administeredInsulinUnits: 17,
      recordTimestamp: `${dateKey}T22:00:00.000Z`,
    }));
  const filters = {
    range: 'custom',
    startDate: '2026-08-28',
    endDate: '2026-09-03',
  };
  const beforeBedtime = reports.calculateReportSummary(records, filters, {}, { now: new Date('2026-09-03T15:00:00') });
  const afterBedtime = reports.calculateReportSummary(records, filters, {}, { now: new Date('2026-09-03T22:00:00') });

  assert.equal(beforeBedtime.insulin.bedtimeLongActing.recordedExpectedCount, 6);
  assert.equal(beforeBedtime.insulin.bedtimeLongActing.expectedCount, 6);
  assert.equal(afterBedtime.insulin.bedtimeLongActing.recordedExpectedCount, 6);
  assert.equal(afterBedtime.insulin.bedtimeLongActing.expectedCount, 6);
});

test('standard completed-days report counts every completed bedtime opportunity', () => {
  const reports = createTrackerReports();
  const records = ['2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02']
    .map((dateKey) => record({
      id: `bedtime-${dateKey}`,
      type: 'Bedtime',
      bloodSugar: null,
      mealCarbs: null,
      administeredInsulinUnits: 17,
      recordTimestamp: `${dateKey}T22:00:00.000Z`,
    }));
  const range = reports.resolveReportRange({ range: 'last7' }, new Date('2026-09-03T08:00:00'));
  const summary = reports.calculateReportSummary(records, range);

  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(summary.insulin.bedtimeLongActing.recordedExpectedCount, 7);
  assert.equal(summary.insulin.bedtimeLongActing.expectedCount, 7);
});

test('missing completed-day bedtime dose affects completeness but not bedtime dose average', () => {
  const reports = createTrackerReports();
  const records = ['2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02']
    .map((dateKey) => record({
      id: `bedtime-${dateKey}`,
      type: 'Bedtime',
      bloodSugar: null,
      mealCarbs: null,
      administeredInsulinUnits: 17,
      recordTimestamp: `${dateKey}T22:00:00.000Z`,
    }));
  const range = reports.resolveReportRange({ range: 'last7' }, new Date('2026-09-03T08:00:00'));
  const summary = reports.calculateReportSummary(records, range);

  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(summary.insulin.bedtimeLongActing.recordedExpectedCount, 6);
  assert.equal(summary.insulin.bedtimeLongActing.expectedCount, 7);
});

test('average bedtime long-acting uses actual historical dose values', () => {
  const reports = createTrackerReports();
  const doses = [15, 15, 15, 17, 17, 17, 17];
  const records = doses.map((dose, index) => record({
    id: `bedtime-dose-${index}`,
    type: 'Bedtime',
    bloodSugar: null,
    mealCarbs: null,
    administeredInsulinUnits: dose,
    recordTimestamp: `2026-08-${String(27 + index).padStart(2, '0')}T22:00:00.000Z`,
  }));
  const range = reports.resolveReportRange({ range: 'last7' }, new Date('2026-09-03T08:00:00'));
  const summary = reports.calculateReportSummary(records, range);

  assert.equal(summary.insulin.bedtimeLongActing.total, 113);
  assert.equal(summary.insulin.bedtimeLongActing.average, 113 / 7);
  assert.equal(reports.formatInsulin(Number(summary.insulin.bedtimeLongActing.average.toFixed(1))), '16.1 units');
});

test('custom report ranges honor today and mark partial current-day ranges', () => {
  const reports = createTrackerReports();
  const range = reports.resolveReportRange({
    range: 'custom',
    startDate: '2026-08-28',
    endDate: '2026-09-03',
  }, new Date('2026-09-03T08:00:00'));
  const completed = reports.resolveReportRange({
    range: 'custom',
    startDate: '2026-08-27',
    endDate: '2026-09-02',
  }, new Date('2026-09-03T08:00:00'));

  assert.deepEqual([range.startDate, range.endDate, range.dayCount], ['2026-08-28', '2026-09-03', 7]);
  assert.equal(range.includesToday, true);
  assert.equal(range.descriptor, '7 calendar days - includes partial current day');
  assert.deepEqual([completed.startDate, completed.endDate, completed.dayCount], ['2026-08-27', '2026-09-02', 7]);
  assert.equal(completed.includesToday, false);
  assert.equal(completed.descriptor, '7 completed days');
});

test('older bedtime records without insulin type metadata report as bedtime long-acting', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateReportSummary([
    record({ id: 'legacy-bedtime', type: 'Bedtime', insulinType: undefined, administeredInsulinUnits: 17, recordTimestamp: '2026-09-02T22:00:00.000Z' }),
    record({ id: 'legacy-correction', type: 'Correction', insulinType: undefined, administeredInsulinUnits: 3, recordTimestamp: '2026-09-02T13:00:00.000Z' }),
  ], {
    range: 'custom',
    startDate: '2026-09-02',
    endDate: '2026-09-02',
  }, {}, { now: new Date('2026-09-03T08:00:00') });

  assert.equal(summary.insulin.bedtimeLongActing.average, 17);
  assert.equal(summary.insulin.longActing.total, 17);
  assert.equal(summary.insulin.fastActing.total, 3);
});

test('daily summary exposes fast and long acting insulin total cards from actual given doses', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateDailySummary([
    record({ id: 'breakfast-fast', type: 'Breakfast', administeredInsulinUnits: 4.5, suggestedTotalUnits: 5 }),
    record({ id: 'bedtime-long', type: 'Bedtime', administeredInsulinUnits: 17, suggestedTotalUnits: 18 }),
    record({ id: 'correction-fast', type: 'Correction', administeredInsulinUnits: 1.5, suggestedTotalUnits: 2 }),
  ]);

  assert.equal(summary.totalInsulin, 23);
  assert.equal(summary.fastActingInsulin, 6);
  assert.equal(summary.longActingInsulin, 17);
  assert.match(trackerSource, /\['Fast-acting', hasInsulin \? formatInsulin\(summary\.fastActingInsulin \|\| 0\) : 'No data'\]/);
  assert.match(trackerSource, /\['Long-acting', hasInsulin \? formatInsulin\(summary\.longActingInsulin \|\| 0\) : 'No data'\]/);
  assert.match(trackerSource, /\['Total insulin', formatSummaryValue\(summary\.totalInsulin, formatInsulin\)\]/);
});

test('reports insulin per-day metrics prefer explicit insulin type before legacy context fallback', () => {
  const reports = createTrackerReports();
  const summary = reports.calculateReportSummary([
    record({
      id: 'lunch-long-acting',
      type: 'Lunch',
      bloodSugar: 120,
      mealCarbs: 30,
      administeredInsulinUnits: 17,
      insulinType: 'long-acting',
      recordTimestamp: '2026-09-01T12:00:00.000Z',
    }),
    record({
      id: 'bedtime-fast-acting',
      type: 'Bedtime',
      bloodSugar: 180,
      mealCarbs: null,
      administeredInsulinUnits: 3,
      insulinType: 'fast-acting',
      recordTimestamp: '2026-09-01T22:00:00.000Z',
    }),
    record({
      id: 'breakfast-snake-case-fast-acting',
      type: 'Breakfast',
      bloodSugar: 150,
      mealCarbs: 42,
      administeredInsulinUnits: 5,
      insulin_type: 'rapid_acting',
      recordTimestamp: '2026-09-02T08:00:00.000Z',
    }),
  ], {
    range: 'custom',
    startDate: '2026-09-01',
    endDate: '2026-09-02',
  });

  assert.equal(summary.dayCount, 2);
  assert.equal(summary.insulin.total, 25);
  assert.equal(summary.insulin.averagePerDay, 12.5);
  assert.equal(summary.insulin.longActing.total, 17);
  assert.equal(summary.insulin.bedtimeLongActing.average, null);
  assert.equal(summary.insulin.fastActing.total, 8);
  assert.equal(summary.insulin.fastActingAveragePerDay, 4);
  assert.equal(summary.carbs.averagePerDay, 36);
  assert.equal(summary.rates.entriesPerDay, 1.5);
  assert.equal(summary.rates.glucoseReadingsPerDay, 1.5);
  assert.equal(summary.rates.insulinAdministrationsPerDay, 1.5);
});

test('LLT entry cards semantically separate numeric values from labels and units', () => {
  const reports = createTrackerReports();
  const html = compactHtml(reports.renderTimelineItem(record({
    type: 'Dinner',
    eventType: 'check-insulin',
    bloodSugar: 108,
    mealCarbs: 70,
    administeredInsulinUnits: 4.5,
    suggestedTotalUnits: 4.5,
    suggestedCarbDoseUnits: 4.666666666666667,
    suggestedCorrectionUnits: 0,
    doseCalculationStatus: 'calculated',
    mealComponents: [{
      componentType: 'food',
      quantity: 2,
      nameSnapshot: 'Thin-Crust Pizza',
      emojiSnapshot: '🍕',
      carbs: 35,
    }],
    recordTimestamp: '2026-09-02T18:34:00.000Z',
  })));

  assert.match(html, /Glucose: <span class="lee_lee_diabetes_numeric">108<\/span> mg\/dL/);
  assert.match(html, /Carbs: <span class="lee_lee_diabetes_numeric">70<\/span> g/);
  assert.match(html, /Suggested dose: <span class="lee_lee_diabetes_numeric">4\.5<\/span> units/);
  assert.match(html, /Insulin given: <span class="lee_lee_diabetes_numeric">4\.5<\/span> units/);
  // No raw carb component was saved on this record, so Today shows the
  // coverage as unavailable rather than reusing a rounded alias.
  assert.match(html, /Carb coverage: unavailable/);
  assert.match(html, /Correction: <span class="lee_lee_diabetes_numeric">0<\/span> units/);
  assert.doesNotMatch(html, /Given: .* · Suggested:/);
  assert.match(html, /<span class="lee_lee_diabetes_numeric">2<\/span>× 🍕 Thin-Crust Pizza/);
  assert.match(html, /<time[^>]*><span class="lee_lee_diabetes_numeric">/);
});

test('reports target percentages use configured inclusive range and safe defaults', () => {
  const reports = createTrackerReports();
  const source = [
    record({ id: 'low', bloodSugar: 70 }),
    record({ id: 'in', bloodSugar: 110 }),
    record({ id: 'high', bloodSugar: 190 }),
  ];

  assert.equal(reports.calculateReportSummary(source).glucose.targetRange.min, 70);
  assert.equal(reports.calculateReportSummary(source).glucose.targetRange.max, 180);
  const summary = reports.calculateReportSummary(source, {}, { glucoseTargetMin: 80, glucoseTargetMax: 150 });
  assert.equal(summary.glucose.targetCounts.inRange, 1);
  assert.equal(summary.glucose.targetCounts.below, 1);
  assert.equal(summary.glucose.targetCounts.above, 1);
  assert.equal(Math.round(summary.glucose.inRangePercent), 33);
});

test('reports in-target range counts inclusive boundaries and no-data safely', () => {
  const reports = createTrackerReports();
  const settings = { glucoseTargetMin: 70, glucoseTargetMax: 180 };
  const summary = reports.calculateReportSummary([
    record({ id: 'below', bloodSugar: 65 }),
    record({ id: 'low-boundary', bloodSugar: 70 }),
    record({ id: 'middle', bloodSugar: 100 }),
    record({ id: 'high-boundary', bloodSugar: 180 }),
    record({ id: 'above', bloodSugar: 200 }),
  ], {}, settings);
  assert.equal(summary.glucose.targetCounts.inRange, 3);
  assert.equal(summary.glucose.inRangePercent, 60);
  const empty = reports.calculateReportSummary([], {}, settings);
  assert.equal(empty.glucose.inRangePercent, null);
  assert.equal(empty.glucose.targetCounts, null);
});

test('context averages use only present values for each metric', () => {
  const reports = createTrackerReports();
  const averages = reports.calculateContextAverages([
    record({ id: 'breakfast-a', type: 'Breakfast', bloodSugar: 100, mealCarbs: 30, administeredInsulinUnits: 4 }),
    record({ id: 'breakfast-b', type: 'Breakfast', bloodSugar: 200, mealCarbs: null, administeredInsulinUnits: 6 }),
    record({ id: 'correction', type: 'Correction', bloodSugar: 250, mealCarbs: null, administeredInsulinUnits: 2 }),
  ]);
  const breakfast = averages.find((item) => item.type === 'Breakfast');
  const correction = averages.find((item) => item.type === 'Correction');

  assert.equal(breakfast.recordCount, 2);
  assert.equal(breakfast.glucose.average, 150);
  assert.equal(breakfast.carbs.count, 1);
  assert.equal(breakfast.carbs.average, 30);
  assert.equal(breakfast.insulin.average, 5);
  assert.equal(correction.carbs.count, 0);
  assert.equal(correction.insulin.average, 2);
});

test('trend series include only recorded values and classify bedtime insulin as long acting', () => {
  const reports = createTrackerReports();
  const trends = reports.buildTrendSeries([
    record({ id: 'breakfast', type: 'Breakfast', bloodSugar: 140, mealCarbs: 35, administeredInsulinUnits: 5 }),
    record({ id: 'bedtime', type: 'Bedtime', bloodSugar: 130, mealCarbs: null, administeredInsulinUnits: 17 }),
    record({ id: 'note', type: 'Other', eventType: 'note', bloodSugar: null, mealCarbs: null, administeredInsulinUnits: null, insulinUnits: null }),
  ]);

  assert.deepEqual(trends.glucose.map((point) => point.record.id), ['breakfast', 'bedtime']);
  assert.deepEqual(trends.carbs.map((point) => point.record.id), ['breakfast']);
  assert.deepEqual(trends.insulin.map((point) => [point.record.id, point.category]), [
    ['breakfast', 'Fast-acting'],
    ['bedtime', 'Long-acting'],
  ]);
});

test('reports navigation and print summary are wired into the app', () => {
  const reports = createTrackerReports();
  const html = reports.renderReportDocument('detailed', [
    record({ id: 'breakfast', type: 'Breakfast', bloodSugar: 124, mealCarbs: 40, administeredInsulinUnits: 6, suggestedTotalUnits: 5 }),
  ], 'Aug 1, 2026', { includeSummary: true });

  assert.match(trackerSource, /\['reports', 'Reports'\]/);
  assert.doesNotMatch(trackerSource, /\['export', 'Export'\]/);
  assert.match(trackerSource, /REPORT_VIEW_ITEMS/);
  assert.match(trackerSource, /let reportOptions = \{\s*range: 'last7'/);
  assert.match(trackerSource, /range: filtersForm\?\.elements\.range\?\.value \|\| 'last7'/);
  assert.match(trackerSource, /lee_lee_diabetes_report_control_stack/);
  assert.match(trackerSource, /renderReports\(\)/);
  assert.doesNotMatch(trackerSource, /function renderExport\(\)/);
  assert.match(compactHtml(html), /<h3>Summary<\/h3>/);
  assert.match(stripHtml(html), /Insulin given 6 units/);
  assert.match(compactHtml(html), /<dt>Fast-acting insulin<\/dt> <dd><span class="lee_lee_diabetes_numeric">6<\/span> units<\/dd>/);
  assert.match(compactHtml(html), /<dt>Long-acting insulin<\/dt> <dd>No data<\/dd>/);
  assert.doesNotMatch(stripHtml(html), /Insulin given 5 units/);
});

test('entry type configuration exposes active carb-counting contexts while preserving legacy labels', () => {
  const runtime = createTrackerRuntime();
  const entryTypes = runtime.LeeLeeTrackerEntryTypes;
  const labels = Array.from(entryTypes.all, (definition) => definition.label);

  assert.deepEqual(labels, ['Breakfast', 'Lunch', 'Dinner', 'Bedtime', '2 AM', 'Correction', 'Snacks', 'Snack', 'Exercise', 'Other', 'Low Glucose']);
  assert.deepEqual(Array.from(entryTypes.mealTypes), ['Breakfast', 'Lunch', 'Dinner']);
  assert.equal(entryTypes.getEntryTypeConfig('Bedtime').label, 'Bedtime');
  assert.equal(entryTypes.entryTypeUsesMealGuidance('Breakfast'), true);
  assert.equal(entryTypes.entryTypeUsesMealGuidance('Lunch'), true);
  assert.equal(entryTypes.entryTypeUsesMealGuidance('Dinner'), true);
  assert.equal(entryTypes.entryTypeUsesMealGuidance('Correction'), false);
  assert.equal(entryTypes.entryTypeUsesFoodCalculator('Breakfast'), true);
  assert.equal(entryTypes.entryTypeUsesFoodCalculator('Snacks'), true);
  assert.equal(entryTypes.entryTypeUsesFoodCalculator('Bedtime'), false);
  assert.equal(entryTypes.entryTypeUsesFoodCalculator('Correction'), false);
  assert.equal(entryTypes.getEntryTypeConfig('Night').type, 'Other');
});

test('log entry configuration exposes one combined check workflow with active contexts', () => {
  const runtime = createTrackerRuntime();
  const entryTypes = runtime.LeeLeeTrackerEntryTypes;
  const eventLabels = Array.from(entryTypes.eventTypes, (definition) => definition.label);

  assert.deepEqual(eventLabels, ['Check / Insulin', 'Meal / Carbs', 'Activity / Exercise', 'Note']);
  assert.deepEqual(Array.from(entryTypes.getContextOptionsForEventType('check-insulin')), [
    'Breakfast',
    'Lunch',
    'Dinner',
    'Snacks',
    'Bedtime',
    'Correction',
    'Low Glucose',
  ]);
  assert.deepEqual(Array.from(entryTypes.getContextOptionsForEventType('meal')), ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Other']);
  assert.equal(entryTypes.getEventTypeConfig('check-insulin').fields.includes('bloodSugar'), true);
  assert.equal(entryTypes.getEventTypeConfig('check-insulin').fields.includes('insulinUnits'), true);
  assert.match(trackerSource, /openEventEditor\('check-insulin'\)/);
  assert.doesNotMatch(trackerSource, /label: 'Blood Glucose'/);
  assert.doesNotMatch(trackerSource, /label: 'Insulin'/);
});

test('carb ratio and configurable dose rounding are deterministic', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;

  assert.equal(helper.calculateCarbDose(0, 20).roundedCarbDose, 0);
  assert.equal(helper.calculateCarbDose(20, 20).roundedCarbDose, 1);
  assert.equal(helper.calculateCarbDose(40, 20).roundedCarbDose, 2);
  assert.equal(helper.calculateCarbDose(60, 20).roundedCarbDose, 3);
  [
    [3.0, 3.0],
    [3.1, 3.0],
    [3.24, 3.0],
    [3.25, 3.5],
    [3.3, 3.5],
    [3.49, 3.5],
    [3.5, 3.5],
    [3.74, 3.5],
    [3.75, 4.0],
    [3.9, 4.0],
  ].forEach(([input, expected]) => {
    assert.equal(helper.roundToNearestHalf(input), expected);
  });
  [
    [1.8, 'down', 0.5, 1.5],
    [1.6, 'down', 0.5, 1.5],
    [1.5, 'down', 0.5, 1.5],
    [1.4, 'down', 0.5, 1.0],
    [2.49, 'down', 0.5, 2.0],
    [1.8, 'nearest', 0.5, 2.0],
    [1.75, 'nearest', 0.5, 2.0],
    [1.74, 'nearest', 0.5, 1.5],
    [1.8, 'up', 0.5, 2.0],
    [2.5, 'up', 0.5, 2.5],
    [1.24, 'nearest', 1.0, 1.0],
    [1.5, 'nearest', 1.0, 2.0],
    [0.26, 'nearest', 0.1, 0.3],
    [0.26, 'down', 0.1, 0.2],
    [0.26, 'up', 0.1, 0.3],
    [0.275, 'nearest', 0.05, 0.3],
  ].forEach(([raw, mode, increment, expected]) => {
    assert.equal(helper.applyConfiguredDoseRounding(raw, mode, increment), expected);
  });
});

test('carb calculator rows preserve positive decimal quantities and derived row totals', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const rows = helper.normalizeCarbCalculatorRows([
    { qty: '1', carbs: '25' },
    { qty: '2', carbs: '15' },
    { qty: '1.5', carbs: '26' },
    { qty: '0.25', carbs: '26' },
    { qty: '0.75', carbs: '26' },
    { qty: '1.25', carbs: '38' },
    { qty: '2.25', carbs: '26' },
    { qty: '120', carbs: '1' },
    { qty: '0', carbs: '12' },
    { qty: '1', carbs: '46.5' },
  ]);

  assert.equal(rows.length, 10);
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[0]), 25);
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[1]), 30);
  assert.equal(rows[2].qty, '1.5');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[2]), 39);
  assert.equal(rows[3].qty, '0.25');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[3]), 6.5);
  assert.equal(rows[4].qty, '0.75');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[4]), 19.5);
  assert.equal(rows[5].qty, '1.25');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[5]), 47.5);
  assert.equal(rows[6].qty, '2.25');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[6]), 58.5);
  assert.equal(rows[7].qty, '99');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[7]), 99);
  assert.equal(rows[8].qty, '0');
  assert.equal(helper.calculateCarbCalculatorRowTotal(rows[8]), null);
  assert.equal(helper.calculateCarbCalculatorMealTotal(rows), 371.5);
  assert.equal(helper.normalizeCarbCalculatorRows([{ qty: '', carbs: '26' }])[0].qty, '');
  assert.equal(helper.normalizeCarbCalculatorRows([{ qty: '0.', carbs: '26' }])[0].qty, '0.');
  assert.equal(helper.hasValidCarbCalculatorTotal(rows), false);
  assert.equal(helper.hasValidCarbCalculatorTotal(helper.normalizeCarbCalculatorRows([])), false);
  ['0.5', '0.25', '0.75', '1', '1.5', '1.25', '2.25', '9.99'].forEach((value) => {
    assert.equal(helper.isValidCarbCalculatorQuantity(value), true, value);
  });
  ['', '0', '0.', '-0.5', '1.234', '99.99', '100', 'abc'].forEach((value) => {
    assert.equal(helper.isValidCarbCalculatorQuantity(value), false, value);
  });
});

test('meal dose helper uses carb coverage plus existing correction table', () => {
  const runtime = createTrackerRuntime();
  const insulinPlan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6 },
    insulinCarbRatioGrams: 20,
    correctionRanges: [
      { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
      { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
      { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
      { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
      { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
      { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
      { minGlucose: 550, maxGlucose: null, correctionUnits: 6 },
    ],
  };
  const timestamp = Date.parse('2026-08-01T12:00:00.000Z');
  const dinner = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 299,
    entryType: 'Dinner',
    recordTimestamp: timestamp,
    insulinPlan,
    totalCarbs: 143,
  });
  const breakfast550 = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 550,
    entryType: 'Breakfast',
    recordTimestamp: timestamp,
    insulinPlan,
    totalCarbs: 0,
  });

  assert.equal(dinner.status, 'calculated');
  assert.equal(dinner.baseUnits, null);
  assert.equal(dinner.rawCarbDose, 7.15);
  assert.equal(dinner.carbDoseUnits, 7.15);
  assert.equal(dinner.correctionUnits, 2);
  assert.equal(dinner.suggestedTotalUnits, 9);
  assert.equal(dinner.rawAggregateDose, 9.15);
  assert.equal(dinner.doseRoundingMode, 'down');
  assert.equal(dinner.doseIncrementUnits, 0.5);
  assert.equal(breakfast550.status, 'calculated');
  assert.equal(breakfast550.correctionUnits, 6);
  assert.equal(breakfast550.suggestedTotalUnits, 6);
  assert.equal(breakfast550.matchedRange.minGlucose, 550);
  assert.equal(breakfast550.matchedRange.maxGlucose, null);
});

test('snacks use configured carb coverage only with one final rounding pass', () => {
  const runtime = createTrackerRuntime();
  const plan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    insulinCarbRatioGrams: 12,
    doseRoundingMode: 'down',
    doseIncrementUnits: 0.5,
    correctionRanges: [{ minGlucose: 175, maxGlucose: 249, correctionUnits: 1 }],
  };
  const calc = (totalCarbs) => runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 220,
    entryType: 'Snacks',
    recordTimestamp: Date.parse('2026-08-01T15:00:00.000Z'),
    insulinPlan: plan,
    totalCarbs,
  });

  assert.equal(calc(0).suggestedTotalUnits, 0);
  assert.equal(calc(6).suggestedTotalUnits, 0.5);
  assert.equal(calc(12).suggestedTotalUnits, 1);
  assert.equal(calc(14).rawCarbDose, 14 / 12);
  assert.equal(calc(14).suggestedTotalUnits, 1);
  assert.equal(calc(18).suggestedTotalUnits, 1.5);
  assert.equal(calc(24).suggestedTotalUnits, 2);
  assert.equal(calc(28).correctionUnits, null);
  assert.equal(calc(28).suggestedTotalUnits, 2);
});

test('temporary eating adjustment applies after rounding only inside its active window', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const plan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    insulinCarbRatioGrams: 12,
    doseRoundingMode: 'down',
    doseIncrementUnits: 0.5,
    correctionRanges: [{ minGlucose: null, maxGlucose: 174, correctionUnits: 0 }],
    temporaryEatingAdjustment: {
      enabled: true,
      units: 0.5,
      startsAt: '2026-08-01T00:00:00.000Z',
      endsAt: '2026-08-13T00:00:00.000Z',
      contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'],
    },
  };
  const active = helper.calculateMealInsulinDose({ bloodSugar: 120, entryType: 'Dinner', recordTimestamp: Date.parse('2026-08-05T12:00:00.000Z'), insulinPlan: plan, totalCarbs: 12 });
  const expired = helper.calculateMealInsulinDose({ bloodSugar: 120, entryType: 'Dinner', recordTimestamp: Date.parse('2026-08-14T12:00:00.000Z'), insulinPlan: plan, totalCarbs: 12 });
  const correction = helper.calculateMealInsulinDose({ bloodSugar: 220, entryType: 'Correction', recordTimestamp: Date.parse('2026-08-05T12:00:00.000Z'), insulinPlan: plan });
  assert.equal(active.temporaryEatingAdjustmentUnits, 0.5);
  assert.equal(active.rawAggregateDose, 1);
  assert.equal(active.roundedBaseDose, 1);
  assert.equal(active.suggestedTotalUnits, 1.5);
  assert.equal(expired.temporaryEatingAdjustmentUnits, 0);
  assert.equal(expired.suggestedTotalUnits, 1);
  assert.equal(correction.temporaryEatingAdjustmentUnits, undefined);
});

test('temporary eating adjustment follows the rounded normal dose for all supported states', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const activeWindow = {
    enabled: true,
    units: 0.5,
    startsAt: '2026-08-01T00:00:00.000Z',
    endsAt: '2026-08-13T00:00:00.000Z',
    contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'],
  };
  const plan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    insulinCarbRatioGrams: 12,
    doseIncrementUnits: 0.5,
    doseRoundingMode: 'down',
    correctionRanges: [{ minGlucose: 175, maxGlucose: 249, correctionUnits: 2 }],
    temporaryEatingAdjustment: activeWindow,
  };
  const timestamp = Date.parse('2026-08-05T12:00:00.000Z');

  const example = helper.calculateMealInsulinDose({ bloodSugar: 120, entryType: 'Dinner', recordTimestamp: timestamp, insulinPlan: { ...plan, correctionRanges: [{ minGlucose: null, maxGlucose: 174, correctionUnits: 0 }] }, totalCarbs: 45 });
  assert.equal(example.rawCarbDose, 3.75);
  assert.equal(example.correctionUnits, 0);
  assert.equal(example.roundedBaseDose, 3.5);
  assert.equal(example.temporaryEatingAdjustmentUnits, 0.5);
  assert.equal(example.suggestedTotalUnits, 4);

  const zeroCarbs = helper.calculateMealInsulinDose({ bloodSugar: 120, entryType: 'Lunch', recordTimestamp: timestamp, insulinPlan: { ...plan, correctionRanges: [{ minGlucose: null, maxGlucose: 174, correctionUnits: 0 }] }, totalCarbs: 0 });
  assert.equal(zeroCarbs.suggestedTotalUnits, 0);
  assert.equal(zeroCarbs.temporaryEatingAdjustmentApplied, false);
  assert.equal(zeroCarbs.temporaryEatingAdjustmentUnits, 0);
  assert.equal(zeroCarbs.temporaryEatingAdjustmentMessage, 'Temp adjustment: Not applied — no carbs entered');

  const blankCarbs = helper.calculateMealInsulinDose({ bloodSugar: 120, entryType: 'Lunch', recordTimestamp: timestamp, insulinPlan: { ...plan, correctionRanges: [{ minGlucose: null, maxGlucose: 174, correctionUnits: 0 }] }, totalCarbs: '' });
  assert.equal(blankCarbs.suggestedTotalUnits, 0);
  assert.equal(blankCarbs.temporaryEatingAdjustmentApplied, false);
  assert.equal(blankCarbs.temporaryEatingAdjustmentMessage, 'Temp adjustment: Not applied — no carbs entered');

  const zeroWithCorrection = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Lunch', recordTimestamp: timestamp, insulinPlan: plan, totalCarbs: 0 });
  assert.equal(zeroWithCorrection.correctionUnits, 2);
  assert.equal(zeroWithCorrection.suggestedTotalUnits, 2);
  assert.equal(zeroWithCorrection.temporaryEatingAdjustmentApplied, false);

  const down = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Dinner', recordTimestamp: timestamp, insulinPlan: plan, totalCarbs: 28 });
  assert.equal(down.rawCarbDose, 28 / 12);
  assert.equal(down.correctionUnits, 2);
  assert.equal(down.rawAggregateDose, 28 / 12 + 2);
  assert.equal(down.roundedBaseDose, 4);
  assert.equal(down.temporaryEatingAdjustmentUnits, 0.5);
  assert.equal(down.temporaryEatingAdjustmentApplied, true);
  assert.equal(down.temporaryEatingAdjustmentMessage, '');
  assert.equal(down.suggestedTotalUnits, 4.5);

  const orderSensitive = helper.calculateSnackSuggestedDose({
    totalCarbs: 6,
    entryType: 'Snacks',
    recordTimestamp: timestamp,
    insulinPlan: { ...plan, insulinCarbRatioGrams: 10, doseIncrementUnits: 1 },
  });
  assert.equal(orderSensitive.roundedBaseDose, 0);
  assert.equal(orderSensitive.suggestedTotalUnits, 0.5);

  const nearest = helper.calculateMealInsulinDose({
    bloodSugar: 198,
    entryType: 'Lunch',
    recordTimestamp: timestamp,
    insulinPlan: { ...plan, doseRoundingMode: 'nearest' },
    totalCarbs: 28,
  });
  assert.equal(nearest.roundedBaseDose, 4.5);
  assert.equal(nearest.suggestedTotalUnits, 5);

  const disabled = helper.calculateMealInsulinDose({
    bloodSugar: 198,
    entryType: 'Breakfast',
    recordTimestamp: timestamp,
    insulinPlan: { ...plan, temporaryEatingAdjustment: { ...activeWindow, enabled: false } },
    totalCarbs: 28,
  });
  assert.equal(disabled.temporaryEatingAdjustmentUnits, 0);
  assert.equal(disabled.suggestedTotalUnits, 4);

  const expired = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Dinner', recordTimestamp: Date.parse('2026-08-14T12:00:00.000Z'), insulinPlan: plan, totalCarbs: 28 });
  assert.equal(expired.temporaryEatingAdjustmentUnits, 0);
  assert.equal(expired.suggestedTotalUnits, 4);

  const correction = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Correction', recordTimestamp: timestamp, insulinPlan: plan });
  assert.equal(correction.suggestedTotalUnits, 2);
  assert.equal(correction.temporaryEatingAdjustmentUnits, undefined);

  const bedtime = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Bedtime', recordTimestamp: timestamp, insulinPlan: { ...plan, bedtimeBaseUnits: 17 } });
  assert.equal(bedtime.suggestedTotalUnits, 17);
  assert.equal(bedtime.temporaryEatingAdjustmentUnits, undefined);

  const manual = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Other', recordTimestamp: timestamp, insulinPlan: plan });
  assert.notEqual(manual.status, 'calculated');
  assert.equal(manual.temporaryEatingAdjustmentUnits, undefined);

  const unconfigured = helper.calculateMealInsulinDose({ bloodSugar: 198, entryType: 'Dinner', recordTimestamp: timestamp, insulinPlan: { ...plan, temporaryEatingAdjustment: null }, totalCarbs: 28 });
  assert.equal(unconfigured.temporaryEatingAdjustmentUnits, 0);
  assert.equal(unconfigured.suggestedTotalUnits, 4);
  assert.equal(down.suggestedTotalUnits - down.roundedBaseDose, down.temporaryEatingAdjustmentUnits);
});

test('meal dose rounds once after aggregating raw components', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const insulinPlan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    insulinCarbRatioGrams: 15,
    doseRoundingMode: 'down',
    doseIncrementUnits: 0.5,
    correctionRanges: [{ minGlucose: 175, maxGlucose: 249, correctionUnits: 1 }],
  };

  const result = helper.calculateMealInsulinDose({
    bloodSugar: 198,
    entryType: 'Dinner',
    recordTimestamp: Date.parse('2026-08-01T12:00:00.000Z'),
    insulinPlan,
    totalCarbs: 27,
  });

  assert.equal(result.rawCarbDose, 1.8);
  assert.equal(result.correctionUnits, 1);
  assert.equal(result.rawAggregateDose, 2.8);
  assert.equal(result.suggestedTotalUnits, 2.5);
});

test('below-minimum dose warning does not promote the calculated dose', () => {
  const runtime = createTrackerRuntime();
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const plan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    insulinCarbRatioGrams: 20,
    doseRoundingMode: 'nearest',
    doseIncrementUnits: 0.1,
    minimumAllowableDoseUnits: 0.5,
    correctionRanges: [{ minGlucose: null, maxGlucose: 174, correctionUnits: 0 }],
  };
  const calc = (totalCarbs) => helper.calculateMealInsulinDose({
    bloodSugar: 120,
    entryType: 'Dinner',
    recordTimestamp: Date.parse('2026-08-01T12:00:00.000Z'),
    insulinPlan: plan,
    totalCarbs,
  });

  assert.equal(calc(0).minimumDoseWarning, '');
  assert.equal(calc(4).suggestedTotalUnits, 0.2);
  assert.match(calc(4).minimumDoseWarning, /below the configured minimum/);
  assert.equal(calc(10).suggestedTotalUnits, 0.5);
  assert.equal(calc(10).minimumDoseWarning, '');
  assert.equal(calc(12).suggestedTotalUnits, 0.6);
  assert.equal(calc(12).minimumDoseWarning, '');
});

test('correction and bedtime contexts use their dedicated dosing paths', () => {
  const runtime = createTrackerRuntime();
  const insulinPlan = {
    id: 'plan',
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
    bedtimeBaseUnits: 17,
    bedtimeBaseUnitsMigratedTo17: true,
    insulinCarbRatioGrams: 20,
    correctionRanges: [{ minGlucose: 175, maxGlucose: 249, correctionUnits: 1 }],
  };
  const correction = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 198,
    entryType: 'Correction',
    recordTimestamp: Date.parse('2026-08-01T14:00:00.000Z'),
    insulinPlan,
  });
  const bedtime = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 198,
    entryType: 'Bedtime',
    recordTimestamp: Date.parse('2026-08-01T21:00:00.000Z'),
    insulinPlan,
  });
  const overnight = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 198,
    entryType: '2 AM',
    recordTimestamp: Date.parse('2026-08-01T02:00:00.000Z'),
    insulinPlan,
  });

  assert.equal(correction.suggestedTotalUnits, 1);
  assert.equal(correction.baseUnits, null);
  assert.equal(bedtime.suggestedTotalUnits, 17);
  assert.equal(bedtime.correctionUnits, null);
  assert.equal(overnight.status, 'unsupported-entry-type');
});

test('settings UI exposes carb ratio and hides active fixed meal base dose controls', () => {
  assert.match(trackerSource, /Insulin-to-Carb Ratio/);
  assert.match(trackerSource, /name="insulinCarbRatioGrams"/);
  assert.doesNotMatch(trackerSource, /\$\{escapeHtml\(type\)\} Base Dose/);
  assert.doesNotMatch(trackerSource, /name="\$\{escapeHtml\(type\.toLowerCase\(\)\)\}BaseUnits"/);
  assert.doesNotMatch(trackerSource, /name="mealBaseUnits" type="number"/);
});

test('settings UI exposes bedtime long-acting dose control', () => {
  assert.match(trackerSource, /Bedtime Long-Acting Dose/);
  assert.match(trackerSource, /name="bedtimeBaseUnits" type="number" inputmode="decimal" min="0" step="0\.5" required/);
  assert.match(trackerSource, /bedtimeBaseUnits = normalizeNumber\(form\.elements\.bedtimeBaseUnits\?\.value\)/);
  assert.match(trackerSource, /Bedtime long-acting dose must be a nonnegative number\./);
});

test('settings UI exposes configurable dose rounding controls', () => {
  assert.match(trackerSource, /<form class="lee_lee_diabetes_editor" data-plan-editor data-preserve-document-scroll-on-viewport-pan novalidate>/);
  assert.match(trackerSource, /Dose Rounding/);
  assert.match(trackerSource, /name="doseRoundingMode"/);
  assert.match(trackerSource, /Dose Increment/);
  assert.match(trackerSource, /name="doseIncrementUnits" type="number" inputmode="decimal" min="0\.05" step="0\.05"/);
  assert.match(trackerSource, /Minimum Allowable Dose/);
  assert.match(trackerSource, /name="minimumAllowableDoseUnits" type="number" inputmode="decimal" min="0" step="0\.05"/);
  assert.match(trackerSource, /Dose increment must be greater than zero\./);
  assert.match(trackerSource, /Dose increment must use 0\.05-unit precision\./);
  assert.match(trackerSource, /Minimum allowable dose must be a nonnegative number\./);
  assert.match(trackerSource, /Minimum allowable dose must use 0\.05-unit precision\./);
});

test('settings UI exposes the clinician-directed temporary eating adjustment controls', () => {
  assert.match(trackerSource, /temporaryEatingAdjustmentEnabled/);
  assert.match(trackerSource, /temporaryEatingAdjustmentUnits/);
  assert.match(trackerSource, /temporaryEatingAdjustmentStartsDate/);
  assert.match(trackerSource, /temporaryEatingAdjustmentStartsTime/);
  assert.match(trackerSource, /temporaryEatingAdjustmentEndsDate/);
  assert.match(trackerSource, /temporaryEatingAdjustmentEndsTime/);
  assert.doesNotMatch(trackerSource, /name="temporaryEatingAdjustmentStartsAt"/);
  assert.doesNotMatch(trackerSource, /name="temporaryEatingAdjustmentEndsAt"/);
  assert.match(trackerSource, /DEFAULT_TEMPORARY_EATING_ADJUSTMENT_DURATION_DAYS/);
  assert.match(trackerSource, /applies after normal dose rounding/);
  assert.match(trackerSource, /Final suggested dose:/);
  assert.doesNotMatch(trackerSource, /applies after carb coverage and before final rounding/);
  assert.match(trackerSource, /Temporary eating adjustment:/);
});

test('suggested dose presentation makes included temporary adjustment explicit', () => {
  assert.match(trackerSource, /Includes \$\{renderInsulin\(result\.temporaryEatingAdjustmentUnits\)\} temporary adjustment units/);
  assert.match(trackerSource, /Final suggested dose: \$\{renderInsulin\(result\.suggestedTotalUnits\)\} total/);
  assert.match(trackerSource, /Temp adjustment: Not applied — no carbs entered/);
  assert.match(trackerSource, /temporaryEatingAdjustmentApplied === true/);
  assert.match(trackerSource, /lee_lee_diabetes_dose_breakdown--adjustment/);
  assert.match(cssSource, /\.lee_lee_diabetes_dose_adjustment_note[\s\S]*background: color-mix\(in srgb, var\(--lee-lee-green\) 14%/);
  assert.match(cssSource, /\.lee_lee_diabetes_dose_breakdown--adjustment[\s\S]*border-left/);
});

test('temporary adjustment settings reuse contained numeric controls and responsive date layout', () => {
  const inlineInputRule = getCssRuleBody('.lee_lee_diabetes_inline_control .lee_lee_diabetes_input');
  assert.match(inlineInputRule, /width: 5\.5rem/);
  assert.match(inlineInputRule, /max-width: 5\.5rem/);
  const datesRule = getCssRuleBody('.lee_lee_diabetes_temporary_adjustment_dates');
  assert.match(datesRule, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(cssSource, /@container llt \(max-width: 640px\)[\s\S]*\.lee_lee_diabetes_temporary_adjustment_dates[\s\S]*grid-template-columns: 1fr/);
  assert.match(cssSource, /\.lee_lee_diabetes_temporary_adjustment_checkline[\s\S]*justify-content: flex-start/);
});

test('LLT typography uses bundled Montserrat without affecting sibling apps', () => {
  assert.match(cssSource, /@font-face \{[\s\S]*font-family: 'Montserrat'[\s\S]*font-weight: 100 900[\s\S]*url\('\.\.\/fonts\/montserrat-latin\.woff2'\)/);
  assert.match(cssSource, /@font-face \{[\s\S]*url\('\.\.\/fonts\/montserrat-latin-ext\.woff2'\)/);
  assert.match(cssSource, /--llt-ui-font: "Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif/);
  assert.match(cssSource, /\.lee_lee_diabetes_shell \{[\s\S]*font-family: var\(--llt-ui-font\)[\s\S]*font-weight: 400/);
  assert.match(cssSource, /--llt-numeric-font: SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace/);
  assert.match(cssSource, /\.lee_lee_diabetes_numeric,[\s\S]*\.lee_lee_diabetes_shell input\[type="date"\],[\s\S]*\.lee_lee_diabetes_shell input\[type="time"\],[\s\S]*\.lee_lee_diabetes_shell input\[inputmode="decimal"\],[\s\S]*\.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*font-family: var\(--llt-numeric-font\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_chart_tick,[\s\S]*\.lee_lee_diabetes_chart_unit \{[\s\S]*font-family: var\(--llt-numeric-font\)/);
  assert.doesNotMatch(getCssRuleBody('.lee_lee_diabetes_timeline_values,\n.lee_lee_diabetes_timeline_notes'), /font-family: var\(--llt-numeric-font\)/);
  assert.doesNotMatch(getCssRuleBody('.lee_lee_diabetes_dose_breakdown'), /font-family: var\(--llt-numeric-font\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_shell input,[\s\S]*\.lee_lee_diabetes_shell textarea \{[\s\S]*font-family: inherit/);
  assert.match(cssSource, /\.lee_lee_diabetes_shell input::placeholder,[\s\S]*\.lee_lee_diabetes_shell textarea::placeholder \{[\s\S]*font-family: inherit/);
  assert.doesNotMatch(cssSource, /body \{[\s\S]{0,180}font-family: 'Montserrat'/);
  assert.doesNotMatch(cssSource, /html \{[\s\S]{0,180}font-family: 'Montserrat'/);
});

test('LLT report and conflict data preserve numeric typography in generated cells', () => {
  assert.match(trackerSource, /<th scope="row">\$\{renderNumeric\(formatShortDateKey\(group\.dateKey\)\)\}<\/th>/);
  assert.match(trackerSource, /<td>\$\{renderFormattedValue\(bloodSugar\)\}<\/td>/);
  assert.match(trackerSource, /<td>\$\{renderFormattedValue\(insulin\)\}<\/td>/);
  assert.match(trackerSource, /renderFormattedValue\(formatConflictValue\(sharedValue\)\)/);
  assert.match(trackerSource, /renderFormattedValue\(formatConflictValue\(localValue\)\)/);
});

test('carb calculator uses display rows with a focused item editor', () => {
  assert.match(trackerSource, /data-action="open-carb-calculator-item-editor"/);
  assert.match(trackerSource, /\+ Add Manual Amount</);
  assert.match(calculatorMarkup('entry', { carbCalculatorItemEditorMode: 'edit' }), />Edit Manual Amount<\/h2>/);
  assert.match(trackerSource, /class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-carb-calculator-item-editor"/);
  assert.match(trackerSource, /class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="save-carb-calculator-item-editor"/);
  assert.match(trackerSource, /name="carbItemQty" type="text" inputmode="decimal" maxlength="5"/);
  assert.match(trackerSource, /isValidCarbCalculatorQuantity\(qtyText\)/);
  assert.match(trackerSource, /setCustomValidity\('Enter a quantity greater than 0 with up to two decimal places\.'/);
  assert.match(trackerSource, /name="carbItemLabel" type="text" maxlength="80" autocomplete="off" placeholder="e\.g\. Orange"/);
  assert.match(calculatorMarkup('entry', { carbCalculatorItemEditorMode: 'add' }), /name="carbItemCarbs"\s+type="number" inputmode="decimal" min="0" step="0\.1"/);
  assert.match(trackerSource, /focusTarget\('\[name="carbItemCarbs"\]'\)/);
  assert.match(trackerSource, /data-action="edit-carb-calculator-row"/);
  assert.match(trackerSource, /data-action="remove-carb-calculator-row"/);
  assert.match(trackerSource, /aria-label="\$\{escapeHtml\(editLabel\)\}"/);
  assert.match(trackerSource, /aria-label="\$\{escapeHtml\(removeLabel\)\}"/);
  assert.match(trackerSource, /if \(!form\?\.querySelector\('\[name="carbCalcQty"\]'\)\) \{/);
  assert.doesNotMatch(trackerSource, /data-action="increment-carb-row"/);
  assert.doesNotMatch(trackerSource, /data-action="decrement-carb-row"/);
  assert.doesNotMatch(trackerSource, /setCarbRowQuantity/);
  assert.doesNotMatch(trackerSource, /Add Carb Amount|manualCarbAmount|manual-amount/);
  assert.match(trackerSource, /shouldSelectValue = \['carbCalcQty', 'carbCalcCarbs', 'carbItemQty', 'carbItemCarbs'\]\.includes/);
  assert.match(trackerSource, /input\.select\(\)/);
});

test('shared calculator discovery uses one inline input and lightweight shortcuts', () => {
  const markup = calculatorMarkup();
  assert.match(markup, /name="carbFoodSearch" type="search"/);
  assert.match(markup, /Search foods &amp; meals/);
  assert.match(markup, /data-picker="favorites"/);
  assert.match(markup, /data-picker="recent"/);
  assert.doesNotMatch(markup, /<select|data-carb-picker|Food Library/);
});

test('inline search refresh preserves the search input and clinical form', () => {
  const start = trackerSource.indexOf('function refreshCarbCalculatorLibrarySearch(form)');
  const end = trackerSource.indexOf('function updateEditorState(', start);
  const body = trackerSource.slice(start, end);
  assert.match(body, /results.innerHTML = renderCarbCalculatorLibraryList/);
  assert.doesNotMatch(body, /renderEditor\(|form.innerHTML|input.outerHTML/);
});

test('carb calculator rerenders never restore focus to the Food Library select', () => {
  const renderStart = trackerSource.indexOf('function renderEditor(options)');
  const renderEnd = trackerSource.indexOf('\n  function buildDraftFromEditor(', renderStart);
  const renderBody = trackerSource.slice(renderStart, renderEnd);
  assert.match(renderBody, /carbCalculatorPickerFocus: options\.carbCalculatorPickerFocus \|\| ''/);
  assert.match(renderBody, /if \(target\.matches\('\[data-carb-library-view\]'\)\) return/);
  assert.match(renderBody, /currentEditor\.carbCalculatorPicker === 'search'/);
  assert.match(renderBody, /restoreCarbCalculatorFocus\(root, previousCarbCalculatorFocus\)/);
  assert.doesNotMatch(renderBody, /currentEditor\.carbCalculatorPicker === 'search' \? '\[name="carbFoodSearch"\]' : '\[data-carb-library-view\]'/);
  assert.doesNotMatch(trackerSource, /carbCalculatorPickerFocus: '\[data-carb-library-view\]'/);

  const pointerFocusStart = trackerSource.indexOf('function focusCarbCalculatorInputOnPointer(event)');
  const pointerFocusEnd = trackerSource.indexOf('\n  function closeCarbCalculator(', pointerFocusStart);
  const pointerFocusBody = trackerSource.slice(pointerFocusStart, pointerFocusEnd);
  assert.match(pointerFocusBody, /if \(input\.matches\('select'\)\) return/);
  assert.match(trackerSource, /function captureCarbCalculatorFocus\(root\)[\s\S]*activeElement\.matches\('\[data-carb-library-view\]'\)/);
  assert.match(trackerSource, /function restoreCarbCalculatorFocus\(root, identity\)[\s\S]*candidate\.matches\('\[data-carb-library-view\]'\)/);
});

test('carb calculator food search refreshes results without replacing the search input', () => {
  const refreshStart = trackerSource.indexOf('function refreshCarbCalculatorLibrarySearch(form)');
  const refreshEnd = trackerSource.indexOf('\n  function updateEditorState(', refreshStart);
  assert.notEqual(refreshStart, -1);
  assert.notEqual(refreshEnd, -1);
  const refreshBody = trackerSource.slice(refreshStart, refreshEnd);
  assert.match(refreshBody, /querySelector\('\[data-carb-library-list\]'\)/);
  assert.match(refreshBody, /results\.innerHTML = renderCarbCalculatorLibraryList\([\s\S]*currentEditor\.carbCalculatorRows/);
  assert.doesNotMatch(refreshBody, /renderEditor\(/);
});

test('carb item editor actions reuse LLT buttons and keep the footer compact', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calculator--item-editor > \.lee_lee_diabetes_carb_item_editor_actions \{[\s\S]*min-height: 0[\s\S]*margin-top: 0\.05rem[\s\S]*padding: 0\.5rem 10px 0\.25rem 0/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor_actions \.lee_lee_diabetes_button \{[\s\S]*flex: 1 1 0[\s\S]*min-height: 52px/);
});

test('carb item editor keeps the label input shrink-safe beside compact quantity', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor \.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*width: 5\.5ch[\s\S]*min-width: 5\.5ch[\s\S]*max-width: 5\.5ch/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor > \.lee_lee_diabetes_field \{[\s\S]*box-sizing: border-box[\s\S]*padding-inline: 0\.4rem/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor_secondary_fields \{[\s\S]*grid-template-columns: minmax\(5\.5rem, auto\) minmax\(0, 1fr\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor_secondary_fields > \.lee_lee_diabetes_field \{[\s\S]*box-sizing: border-box[\s\S]*min-width: 0[\s\S]*padding-inline: 0\.4rem/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor_secondary_fields > \.lee_lee_diabetes_field:last-child \.lee_lee_diabetes_input \{[\s\S]*width: 100%[\s\S]*min-width: 0[\s\S]*max-width: 100%[\s\S]*box-sizing: border-box/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_search_controls \.lee_lee_diabetes_input:focus,[\s\S]*outline: 2px solid var\(--lee-lee-soft\)[\s\S]*outline-offset: -3px/);
});

test('carb item editor keeps all three inputs at the compact 40px height', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor \.lee_lee_diabetes_input \{[\s\S]*height: 40px[\s\S]*min-height: 40px[\s\S]*box-sizing: border-box/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor \.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*box-sizing: border-box[\s\S]*height: 40px[\s\S]*min-height: 40px/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor \[name="carbItemCarbs"\]\.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*width: 5rem[\s\S]*min-width: 5rem[\s\S]*max-width: 5rem/);
  assert.doesNotMatch(cssSource, /\.lee_lee_diabetes_carb_item_editor \.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*box-sizing: content-box[\s\S]*min-height: 48px/);
});

test('manual amount uses the shared shell footer with balanced divider spacing', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calculator--item-editor \{\s*grid-template-rows: auto minmax\(0, 1fr\) auto/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_item_editor \{[\s\S]*gap: 0\.65rem/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calculator--item-editor > \.lee_lee_diabetes_carb_item_editor_actions \{[^}]*margin-top: 0\.05rem/);
});

test('entry calculator states use the shared full-page region and active heading', () => {
  assert.match(calculatorMarkup(), /<div class="lee_lee_diabetes_carb_calc_layer lee_lee_diabetes_carb_calc_layer--embedded" data-carb-calculator-layer>/);
  assert.match(calculatorMarkup(), /data-carb-calculator role="region" aria-labelledby="lee-lee-diabetes-title"/);
  assert.match(trackerSource, /carbCalculatorOpen \? renderCarbCalculatorPageTop\(true\)/);
  assert.doesNotMatch(trackerSource, /data-carb-picker="\$\{escapeHtml\(pickerKey\)\}"[^>]*role="dialog"|data-carb-picker="\$\{escapeHtml\(pickerKey\)\}"[^>]*aria-modal=/);
  assert.doesNotMatch(calculatorMarkup(), /data-modal-scroll-container|<dialog/);
  assert.doesNotMatch(trackerSource, /data-carb-picker="\$\{escapeHtml\(pickerKey\)\}"\$\{pickerKey === 'search' \? ' data-modal-scroll-container'/);
});

test('carb calculator compact rows keep narrow item controls and icon actions', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_grid \{[\s\S]*grid-template-columns: minmax\(2\.5ch, max-content\) minmax\(0, 1fr\) auto minmax\(3\.5ch, max-content\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_item_name \{[\s\S]*text-overflow: ellipsis[\s\S]*white-space: nowrap/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_actions \{[\s\S]*display: flex/);
  assert.match(cssSource, /\.lee_lee_diabetes_icon_button svg \{[\s\S]*stroke: currentColor/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*width: 2\.75ch[\s\S]*border: 0[\s\S]*border-bottom: 0[\s\S]*background: transparent/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_cell--qty \.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input \{[\s\S]*width: 2\.5ch[\s\S]*max-width: 2\.5ch/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input:focus,[\s\S]*\.lee_lee_diabetes_carb_calc_input\.lee_lee_diabetes_input:focus-visible \{[\s\S]*background: rgb\(var\(--lee-lee-accent-rgb\) \/ 14%\);[^}]*box-shadow: var\(--lee-lee-focus\)/);
  assert.doesNotMatch(cssSource, /decrement-carb-row|increment-carb-row|lee_lee_diabetes_quantity_control/);
});

test('carb calculator keeps compact content-sized geometry with bounded overflow', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_layer \{[\s\S]*position: fixed[\s\S]*inset: 0[\s\S]*inline-size: 100%[\s\S]*block-size: 100%[\s\S]*overflow: hidden/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_backdrop \{[\s\S]*position: absolute[\s\S]*inset: 0/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_visual_viewport \{[\s\S]*inset-block-start: var\(--lee-lee-carb-calc-viewport-top[\s\S]*inline-size: var\(--lee-lee-carb-calc-viewport-width[\s\S]*block-size: var\(--lee-lee-carb-calc-viewport-height/);
  assert.doesNotMatch(cssSource, /\.lee_lee_diabetes_carb_calc_layer--visual-viewport/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calc_layer \{[\s\S]*padding: max\(0\.75rem, env\(safe-area-inset-top\)\)[\s\S]*max\(0\.75rem, env\(safe-area-inset-bottom\)\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calculator \{[\s\S]*grid-template-rows: auto minmax\(0, 1fr\)[\s\S]*max-height: 100%[\s\S]*overflow: hidden/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calculator_body \{[\s\S]*overflow-y: auto[\s\S]*overscroll-behavior: contain/);
  assert.doesNotMatch(calculatorMarkup(), /data-modal-scroll-container|<dialog/);
  assert.doesNotMatch(trackerSource, /data-carb-calculator data-modal-scroll-container/);
});

test('carb calculator search shares the body scroll owner without changing modal sizing', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_carb_calculator_body \{[\s\S]*overflow-y: auto[\s\S]*overscroll-behavior: contain/);
  assert.doesNotMatch(cssSource, /\.lee_lee_diabetes_carb_calculator_body--search \{[^}]*overflow:\s*hidden/);
  assert.doesNotMatch(cssSource, /\.lee_lee_diabetes_carb_picker--search \{[^}]*overflow-y:\s*auto/);
  assert.match(cssSource, /\.lee_lee_diabetes_carb_picker \.lee_lee_diabetes_carb_library_list \{[\s\S]*display: grid[\s\S]*gap: 0\.55rem/);
  assert.doesNotMatch(cssSource, /\.lee_lee_diabetes_carb_picker \.lee_lee_diabetes_carb_library_list \{[^}]*overflow-y:\s*auto/);
  assert.doesNotMatch(calculatorMarkup(), /data-modal-scroll-container|<dialog/);
  assert.doesNotMatch(trackerSource, /data-carb-picker="\$\{escapeHtml\(pickerKey\)\}"\$\{pickerKey === 'search' \? ' data-modal-scroll-container'/);
  assert.doesNotMatch(cssSource, /\.lee_lee_diabetes_carb_calculator--picker-open/);
});

test('settings plan activation closes an existing plan with the same effective date', () => {
  assert.match(trackerSource, /range\.start <= pendingStart && range\.end > pendingStart/);
});

test('settings correction table includes the editable open-ended 550 plus row', () => {
  assert.match(trackerSource, /minGlucose: 550,\s*maxGlucose: null,\s*correctionUnits: 6/);
  assert.match(trackerSource, /plan\.correctionRanges\.map\(renderRangeEditorRow\)/);
  assert.match(trackerSource, /DEFAULT_INSULIN_PLAN\.correctionRanges\.map\(\(_, index\) => normalizeCorrectionRange/);
});

test('shared settings contract applies restored patient and dose settings to calculator state', () => {
  const runtime = createTrackerRuntime();
  const shared = runtime.LeeLeeTrackerSharedSettings;
  const sourceDocument = {
    schemaVersion: 1,
    records: [],
    settings: {
      patientName: '',
      historyInitialWindowDays: '14',
    },
    insulinPlans: [],
    activeInsulinPlanId: null,
    recovery: {},
    metadata: {},
  };
  const restored = shared.applySharedSettingsToDocument(sourceDocument, {
    patientName: 'Lee Bernal',
    patientBirthDate: '2014-06-13',
    clinicName: 'Vanderbilt Children',
    clinicPhone: '615-555-0100',
    insulinPlan: {
      id: 'shared-plan',
      name: 'Shared Plan',
      effectiveFrom: '2026-08-14',
      effectiveTo: null,
      mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6 },
      bedtimeBaseUnits: 17,
      bedtimeBaseUnitsMigratedTo17: true,
      insulinCarbRatioGrams: 15,
      doseRoundingMode: 'down',
      doseIncrementUnits: 0.1,
      minimumAllowableDoseUnits: 0.5,
      targetGlucoseMin: 80,
      targetGlucoseMax: 150,
      supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
      correctionRanges: [
        { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
        { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
        { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
        { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
        { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
        { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
        { minGlucose: 550, maxGlucose: null, correctionUnits: 6 },
      ],
      notes: '',
    },
  });
  const plan = restored.insulinPlans.find((item) => item.id === restored.activeInsulinPlanId);
  const lunch550 = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({
    bloodSugar: 550,
    entryType: 'Lunch',
    recordTimestamp: Date.parse('2026-08-14T12:00:00.000Z'),
    insulinPlan: plan,
  });

  assert.equal(restored.settings.patientName, 'Lee Bernal');
  assert.equal(restored.settings.historyInitialWindowDays, '14');
  assert.equal(plan.mealBaseUnitsByType.Breakfast, 5);
  assert.equal(plan.mealBaseUnitsByType.Lunch, 6);
  assert.equal(plan.mealBaseUnitsByType.Dinner, 6);
  assert.equal(plan.insulinCarbRatioGrams, 15);
  assert.equal(plan.doseRoundingMode, 'down');
  assert.equal(plan.doseIncrementUnits, 0.1);
  assert.equal(plan.minimumAllowableDoseUnits, 0.5);
  assert.equal(plan.targetGlucoseMin, 80);
  assert.equal(plan.targetGlucoseMax, 150);
  assert.equal(plan.bedtimeBaseUnits, 17);
  assert.equal(plan.correctionRanges.at(-1).minGlucose, 550);
  assert.equal(plan.correctionRanges.at(-1).maxGlucose, null);
  assert.equal(plan.correctionRanges.at(-1).correctionUnits, 6);
  assert.equal(lunch550.baseUnits, null);
  assert.equal(lunch550.carbDoseUnits, 0);
  assert.equal(lunch550.correctionUnits, 6);
  assert.equal(lunch550.suggestedTotalUnits, 6);
});

test('shared insulin-plan snapshot preserves the complete dose-affecting plan through normalization', () => {
  const tracker = createTrackerRuntime();
  const sync = createSyncRuntime();
  const plan = {
    id: 'round-trip-plan',
    name: 'Round Trip Plan',
    effectiveFrom: '2026-09-14',
    effectiveTo: null,
    mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 7 },
    bedtimeBaseUnits: 17,
    bedtimeBaseUnitsMigratedTo17: true,
    insulinCarbRatioGrams: 12,
    doseRoundingMode: 'nearest',
    doseIncrementUnits: 0.25,
    minimumAllowableDoseUnits: 0.75,
    temporaryEatingAdjustment: {
      enabled: true,
      units: 0.75,
      startsAt: '2026-09-14T05:00:00.000Z',
      endsAt: '2026-09-25T04:55:00.000Z',
      contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack'],
    },
    targetGlucoseMin: 70,
    targetGlucoseMax: 180,
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner', 'Snack'],
    correctionRanges: [
      { minGlucose: null, maxGlucose: 179, correctionUnits: 0 },
      { minGlucose: 180, maxGlucose: 249, correctionUnits: 1.5 },
      { minGlucose: 250, maxGlucose: null, correctionUnits: 3 },
    ],
    notes: 'Complete round-trip fixture',
    createdAt: '2026-09-14T00:00:00.000Z',
    updatedAt: '2026-09-14T00:00:00.000Z',
  };
  const original = JSON.parse(JSON.stringify(plan));
  const snapshot = tracker.LeeLeeTrackerSharedSettings.createSharedInsulinPlanSnapshot(plan);
  const normalized = sync.LeeLeeTrackerSync.normalizeSharedInsulinPlan(snapshot);

  assert.notEqual(snapshot, plan);
  assert.deepEqual(plan, original, 'serialization must not mutate the source plan');
  assert.equal(normalized.id, plan.id);
  assert.equal(normalized.bedtimeBaseUnits, 17);
  assert.equal(normalized.insulinCarbRatioGrams, 12);
  assert.equal(normalized.doseRoundingMode, 'nearest');
  assert.equal(normalized.doseIncrementUnits, 0.25);
  assert.equal(normalized.minimumAllowableDoseUnits, 0.75);
  assert.equal(normalized.targetGlucoseMin, 70);
  assert.equal(normalized.targetGlucoseMax, 180);
  assert.deepEqual(Array.from(normalized.correctionRanges, (range) => ({ ...range })), plan.correctionRanges);
  assert.equal(normalized.temporaryEatingAdjustment.enabled, true);
  assert.equal(normalized.temporaryEatingAdjustment.units, 0.75);
  assert.equal(normalized.temporaryEatingAdjustment.startsAt, plan.temporaryEatingAdjustment.startsAt);
  assert.equal(normalized.temporaryEatingAdjustment.endsAt, plan.temporaryEatingAdjustment.endsAt);
  assert.deepEqual(Array.from(normalized.temporaryEatingAdjustment.contexts), plan.temporaryEatingAdjustment.contexts);
});

test('temporary eating adjustment disabled state and legacy omission remain distinct and safe', () => {
  const tracker = createTrackerRuntime();
  const sync = createSyncRuntime();
  const disabledPlan = {
    id: 'disabled-adjustment-plan',
    name: 'Disabled Adjustment',
    effectiveFrom: '2026-09-14',
    mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 7 },
    bedtimeBaseUnits: 17,
    insulinCarbRatioGrams: 12,
    doseRoundingMode: 'down',
    doseIncrementUnits: 0.5,
    minimumAllowableDoseUnits: 0.5,
    temporaryEatingAdjustment: {
      enabled: false,
      units: 0.5,
      startsAt: '2026-09-21T17:30:00.000Z',
      endsAt: '2026-09-22T05:30:00.000Z',
      contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack'],
    },
    targetGlucoseMin: 70,
    targetGlucoseMax: 180,
    supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner', 'Snack'],
    correctionRanges: [{ minGlucose: null, maxGlucose: null, correctionUnits: 0 }],
  };
  const snapshot = tracker.LeeLeeTrackerSharedSettings.createSharedInsulinPlanSnapshot(disabledPlan);
  const normalizedDisabled = sync.LeeLeeTrackerSync.normalizeSharedInsulinPlan(snapshot);
  const normalizedLegacy = sync.LeeLeeTrackerSync.normalizeSharedInsulinPlan({
    ...snapshot,
    temporaryEatingAdjustment: undefined,
  });

  assert.equal(Object.hasOwn(snapshot, 'temporaryEatingAdjustment'), true);
  assert.equal(normalizedDisabled.temporaryEatingAdjustment.enabled, false);
  assert.equal(normalizedDisabled.temporaryEatingAdjustment.units, 0.5);
  assert.equal(normalizedDisabled.temporaryEatingAdjustment.startsAt, disabledPlan.temporaryEatingAdjustment.startsAt);
  assert.equal(normalizedDisabled.temporaryEatingAdjustment.endsAt, disabledPlan.temporaryEatingAdjustment.endsAt);
  assert.deepEqual(Array.from(normalizedDisabled.temporaryEatingAdjustment.contexts), disabledPlan.temporaryEatingAdjustment.contexts);
  assert.equal(normalizedLegacy.temporaryEatingAdjustment.enabled, false);
  assert.equal(normalizedLegacy.temporaryEatingAdjustment.units, 0.5);
  assert.deepEqual(Array.from(normalizedLegacy.temporaryEatingAdjustment.contexts), ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks']);
});

test('insulin-plan verification accepts only a complete identical fetched revision', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan();
  const result = verification.evaluateInsulinPlanVerification({
    localPlan: plan,
    authoritative: {
      settings: { version: 26, updatedAt: '2026-09-17T16:56:08.424643Z', insulinPlan: plan },
      sourcePlan: plan,
      fetchedAt: '2026-09-17T16:56:13.069Z',
    },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0, realtimeStatus: 'connected' },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 },
  });

  assert.equal(result.status, 'VERIFIED');
  assert.equal(result.serverVersion, 26);
  assert.equal(result.mismatchedFields.length, 0);
  assert.deepEqual(Array.from(result.mismatchedPaths), []);
});

test('historical edits select only a complete stored plan snapshot', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const historicalPlan = completeVerificationPlan({
    id: 'historical-plan',
  });
  assert.equal(verification.getHistoricalPlanForRecord({ insulinPlanSnapshot: historicalPlan }).id, 'historical-plan');
  assert.equal(verification.getHistoricalPlanForRecord({ insulinPlanSnapshot: { id: 'incomplete' } }), null);
  assert.equal(verification.getHistoricalPlanForRecord({}), null);
});

test('historical save construction uses the event baseline and records consistent recalculation metadata', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true });
  const plan = completeVerificationPlan({ id: 'plan-a', insulinCarbRatioGrams: 15 });
  installPlans(runtime, [completeVerificationPlan({ id: 'plan-b', insulinCarbRatioGrams: 2 })], 'plan-b');
  const original = {
    id: 'historical-edit', eventType: 'check-insulin', type: 'Lunch', bloodSugar: 120,
    mealCarbs: 30, date: '2026-08-25', time: '12:00', mealComponents: [],
    insulinPlanId: plan.id, insulinPlanSnapshot: plan, suggestedTotalUnits: 8,
    administeredInsulinUnits: 8, insulinUnits: 8, doseCalculationStatus: 'calculated',
    createdAt: '2026-08-25T12:00:00.000Z', version: 3,
  };
  runtime.editorTestAccess.setOriginal(original);
  const values = { eventType: 'check-insulin', type: 'Lunch', bloodSugar: '190', mealCarbs: '60', date: original.date, time: '12:15', insulinUnits: '8', notes: 'Correction' };
  const form = { elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])), dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
  const saved = runtime.editorTestAccess.buildRecordFromForm(form);
  const expected = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({ bloodSugar: 190, totalCarbs: 60, entryType: 'Lunch', recordTimestamp: Date.parse(saved.recordTimestamp), insulinPlan: plan });
  assert.equal(saved.insulinPlanId, 'plan-a');
  assert.equal(saved.suggestedTotalUnits, expected.suggestedTotalUnits);
  assert.equal(saved.insulinCarbRatioGrams, 15);
  assert.equal(saved.doseCalculationStatus, 'calculated');
  assert.equal(saved.version, 3);
  assert.equal(saved.calculationAudit.source, 'historical-record-plan');
  assert.equal(saved.calculationAudit.before.mealCarbs, 30);
  assert.equal(saved.calculationAudit.after.mealCarbs, 60);
  assert.equal(saved.calculationAudit.after.suggestedTotalUnits, saved.suggestedTotalUnits);
  assert.equal(original.mealCarbs, 30);
  assert.equal(original.insulinPlanSnapshot.insulinCarbRatioGrams, 15);
});

test('explicit local-device authority saves complete provenance and historical edits continue using Plan A', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true, buildMetadata: { environment: 'local-device' } });
  const plan = completeVerificationPlan({ id: 'local-plan-a' });
  installPlans(runtime, [plan], plan.id);
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const values = { eventType: 'check-insulin', type: 'Breakfast', bloodSugar: '112', mealCarbs: '57', date, time: '08:00', insulinUnits: '5', notes: '' };
  const form = { elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])), dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
  const saved = runtime.editorTestAccess.buildRecordFromForm(form);
  assert.equal(saved.insulinPlanId, plan.id);
  assert.equal(saved.doseCalculationStatus, 'local-development-calculated');
  assert.equal(runtime.LeeLeeTrackerVerification.getHistoricalPlanForRecord(saved).id, plan.id);
  runtime.LeeLeeTrackerStorage.updateTrackerData((current) => ({ ...current, records: [saved] }));
  const reloaded = runtime.LeeLeeTrackerStorage.loadTrackerData().records[0];
  assert.equal(reloaded.doseCalculationStatus, 'local-development-calculated');
  const immutableSnapshot = JSON.stringify(reloaded.insulinPlanSnapshot);
  runtime.editorTestAccess.setOriginal({ ...reloaded, insulinPlanSnapshot: null });
  form.elements.type.value = 'Dinner';
  assert.equal(runtime.editorTestAccess.getEditorDoseResult(form).status, 'historical-plan-unavailable');
  assert.equal(reloaded.insulinPlanSnapshot.id, plan.id);
  installPlans(runtime, [completeVerificationPlan({ id: 'plan-b', insulinCarbRatioGrams: 2 })], 'plan-b');
  runtime.editorTestAccess.setOriginal(reloaded);
  for (const type of ['Dinner', 'Lunch', 'Snacks']) {
    form.elements.type.value = type;
    form.elements.bloodSugar.value = '190';
    form.elements.mealCarbs.value = '60';
    const edited = runtime.editorTestAccess.buildRecordFromForm(form);
    const expected = runtime.LeeLeeTrackerDoseHelper.calculateMealInsulinDose({ entryType: type, bloodSugar: 190, totalCarbs: 60, insulinPlan: reloaded.insulinPlanSnapshot, recordTimestamp: Date.parse(edited.recordTimestamp) });
    assert.equal(edited.suggestedTotalUnits, expected.suggestedTotalUnits);
    assert.equal(edited.suggestedCorrectionUnits, expected.correctionUnits);
    assert.equal(edited.administeredInsulinUnits, 5);
    assert.equal(edited.doseCalculationStatus, 'local-development-calculated');
    assert.equal(JSON.stringify(edited.insulinPlanSnapshot), immutableSnapshot);
  }
});

test('local-development snapshot captures the date-selected plan rather than the active pointer', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true, buildMetadata: { environment: 'local-device' } });
  const older = completeVerificationPlan({ id: 'older-local-plan', effectiveFrom: '2026-07-31', effectiveTo: '2026-08-31', insulinCarbRatioGrams: 10 });
  const current = completeVerificationPlan({ id: 'current-local-plan', effectiveFrom: '2026-08-31', insulinCarbRatioGrams: 2 });
  installPlans(runtime, [older, current], current.id);
  const values = { eventType: 'check-insulin', type: 'Lunch', bloodSugar: '190', mealCarbs: '60', date: '2026-08-25', time: '12:00', insulinUnits: '5' };
  const form = { elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])), dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
  const saved = runtime.editorTestAccess.buildRecordFromForm(form);
  assert.equal(saved.insulinPlanId, older.id);
  assert.equal(saved.insulinPlanSnapshot.insulinCarbRatioGrams, 10);
  assert.equal(saved.suggestedTotalUnits, 7);
  assert.equal(saved.doseCalculationStatus, 'local-development-calculated');
});

test('local development authority fails closed for non-explicit environments and incomplete plans', () => {
  for (const environment of [undefined, 'production', 'local', 'local-device']) {
    const runtime = createTrackerRuntime({}, { editorAccess: true, location: { hostname: '127.0.0.1' }, buildMetadata: environment ? { environment } : undefined });
    const plan = environment === 'local-device' ? { id: 'incomplete', effectiveFrom: '2026-07-31' } : completeVerificationPlan();
    installPlans(runtime, [plan], plan.id);
    const values = { eventType: 'check-insulin', type: 'Breakfast', bloodSugar: '112', mealCarbs: '57', date: '2026-09-29', time: '08:00', insulinUnits: '5' };
    const form = { elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])), dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
    assert.equal(runtime.editorTestAccess.getEditorDoseResult(form).status, 'insulin-plan-unverified');
    const saved = runtime.editorTestAccess.buildRecordFromForm(form);
    assert.equal(saved.insulinPlanSnapshot, null);
    assert.notEqual(saved.doseCalculationStatus, 'local-development-calculated');
  }
});

test('incomplete historical snapshots permit factual corrections but never resolve through the current plan', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true });
  installPlans(runtime, [completeVerificationPlan({ id: 'plan-b' })], 'plan-b');
  for (const snapshot of [null, { id: 'incomplete-plan' }]) {
    const original = { id: 'legacy-edit', eventType: 'check-insulin', type: 'Lunch', bloodSugar: 120, mealCarbs: 30, date: '2026-08-25', time: '12:00', mealComponents: [], insulinPlanSnapshot: snapshot, suggestedTotalUnits: 8, administeredInsulinUnits: 8, insulinUnits: 8, doseCalculationStatus: 'manual' };
    runtime.editorTestAccess.setOriginal(original);
    const values = { eventType: 'check-insulin', type: 'Lunch', bloodSugar: '120', mealCarbs: '30', date: original.date, time: original.time, insulinUnits: '7', notes: 'Factual correction' };
    const form = { elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])), dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
    const saved = runtime.editorTestAccess.buildRecordFromForm(form);
    assert.equal(saved.suggestedTotalUnits, 8);
    assert.equal(saved.administeredInsulinUnits, 7);
    assert.equal(saved.notes, 'Factual correction');
    assert.equal(saved.calculationAudit.kind, 'administered-dose-corrected');
    form.elements.mealCarbs.value = '60';
    assert.equal(runtime.editorTestAccess.getEditorDoseResult(form).status, 'historical-plan-unavailable');
  }
});

test('recalculation audit state preserves manual provenance and null suggestions', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const historicalPlan = completeVerificationPlan({ id: 'historical-plan' });
  const before = verification.buildCalculationAuditState({
    doseCalculationStatus: 'manual',
    administeredInsulinUnits: 3,
    insulinUnits: 3,
    suggestedBaseUnits: null,
    suggestedCorrectionUnits: null,
    suggestedTotalUnits: null,
    bloodSugar: 140,
    mealCarbs: 30,
    totalCarbs: 30,
    type: 'Dinner',
    eventType: 'check-insulin',
    insulinPlanId: historicalPlan.id,
    insulinPlanSnapshot: historicalPlan,
  });
  const after = verification.buildCalculationAuditState({
    doseCalculationStatus: 'calculated',
    administeredInsulinUnits: 3,
    insulinUnits: 3,
    suggestedBaseUnits: 4,
    suggestedCorrectionUnits: 0,
    suggestedTotalUnits: 4,
    bloodSugar: 140,
    mealCarbs: 50,
    totalCarbs: 50,
    type: 'Dinner',
    eventType: 'check-insulin',
    insulinPlanId: 'current-plan',
    insulinPlanSnapshot: completeVerificationPlan({ id: 'current-plan' }),
  });

  assert.equal(before.doseCalculationStatus, 'manual');
  assert.equal(before.administeredInsulinUnits, 3);
  assert.equal(before.suggestedTotalUnits, null);
  assert.equal(before.mealCarbs, 30);
  assert.equal(before.insulinPlanSnapshot.id, 'historical-plan');
  assert.equal(after.doseCalculationStatus, 'calculated');
  assert.equal(after.administeredInsulinUnits, 3);
  assert.equal(after.suggestedTotalUnits, 4);
  assert.equal(after.mealCarbs, 50);
  assert.equal(after.insulinPlanSnapshot.id, 'current-plan');
});

test('older limited recalculation audit structures remain readable', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const legacyAudit = {
    kind: 'recalculated',
    recalculatedAt: '2026-09-24T12:00:00.000Z',
    source: 'current-authoritative-plan',
    originalInsulinPlanSnapshot: completeVerificationPlan({ id: 'historical-plan' }),
  };
  const state = verification.buildCalculationAuditState({ calculationAudit: legacyAudit, doseCalculationStatus: 'calculated' });
  assert.equal(state.doseCalculationStatus, 'calculated');
  assert.equal(Object.hasOwn(state, 'before'), false);
});

test('historical recalculation keeps the event plan and never uses current-plan terminology', () => {
  const historicalPlan = completeVerificationPlan({
    id: 'plan-a',
    insulinCarbRatioGrams: 15,
    temporaryEatingAdjustment: {
      enabled: true,
      units: 0.5,
      startsAt: '2026-08-15T00:00:00.000Z',
      endsAt: '2026-08-16T00:00:00.000Z',
      contexts: ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'],
    },
  });
  const currentPlan = completeVerificationPlan({
    id: 'plan-b',
    insulinCarbRatioGrams: 10,
    temporaryEatingAdjustment: null,
  });
  const helper = createTrackerRuntime().LeeLeeTrackerDoseHelper;
  const historical = helper.calculateMealInsulinDose({
    bloodSugar: 120,
    entryType: 'Snack',
    totalCarbs: 30,
    recordTimestamp: Date.parse('2026-08-15T18:00:00.000Z'),
    insulinPlan: historicalPlan,
  });
  const current = helper.calculateMealInsulinDose({
    bloodSugar: 120,
    entryType: 'Snack',
    totalCarbs: 30,
    recordTimestamp: Date.parse('2026-08-15T18:00:00.000Z'),
    insulinPlan: currentPlan,
  });

  assert.equal(historical.insulinPlanId, 'plan-a');
  assert.equal(historical.temporaryEatingAdjustmentApplied, true);
  assert.notEqual(historical.suggestedTotalUnits, current.suggestedTotalUnits);
  assert.match(trackerSource, /source: 'historical-record-plan'/);
  assert.doesNotMatch(trackerSource, /source: 'current-authoritative-plan'/);
});

test('historical administered-dose correction uses a separate audit kind', () => {
  assert.match(trackerSource, /kind: 'administered-dose-corrected'/);
  assert.match(trackerSource, /source: 'historical-record-fact'/);
  assert.match(trackerSource, /before: buildCalculationAuditState\(existing\)/);
  assert.match(trackerSource, /after: buildCalculationAuditState\(nextRecord\)/);
});

test('insulin-plan verification reports every dose-affecting mismatch field', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan();
  const changed = completeVerificationPlan({
    id: 'different-plan',
    bedtimeBaseUnits: 16,
    bedtimeBaseUnitsMigratedTo17: false,
    insulinCarbRatioGrams: 13,
    doseRoundingMode: 'nearest',
    doseIncrementUnits: 0.25,
    minimumAllowableDoseUnits: 1,
    targetGlucoseMin: 80,
    targetGlucoseMax: 160,
    correctionRanges: [{ minGlucose: null, maxGlucose: 179, correctionUnits: 1 }],
    temporaryEatingAdjustment: {
      enabled: true,
      units: 1,
      startsAt: '2026-09-21T17:30:00.000Z',
      endsAt: '2026-09-22T05:30:00.000Z',
      contexts: ['Breakfast'],
    },
  });
  const result = verification.evaluateInsulinPlanVerification({
    localPlan: plan,
    authoritative: { settings: { version: 26, insulinPlan: changed }, sourcePlan: changed, fetchedAt: '2026-09-17T16:56:13.069Z' },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 },
  });

  assert.equal(result.status, 'MISMATCH');
  [
    'Plan ID',
    'Bedtime long-acting',
    'Migrated-to-17',
    'I:C ratio',
    'Rounding',
    'Increment',
    'Minimum allowable dose',
    'Target minimum',
    'Target maximum',
    'Correction table',
    'Temporary adjustment',
    'Adjustment amount',
    'Adjustment start',
    'Adjustment end',
    'Adjustment contexts',
  ].forEach((field) => assert.equal(result.mismatchedFields.includes(field), true, field));
  assert.deepEqual(Array.from(result.mismatchedPaths), [
    'id',
    'bedtimeBaseUnits',
    'bedtimeBaseUnitsMigratedTo17',
    'insulinCarbRatioGrams',
    'doseRoundingMode',
    'doseIncrementUnits',
    'minimumAllowableDoseUnits',
    'targetGlucoseMin',
    'targetGlucoseMax',
    'correctionRanges',
    'temporaryEatingAdjustment.enabled',
    'temporaryEatingAdjustment.units',
    'temporaryEatingAdjustment.startsAt',
    'temporaryEatingAdjustment.endsAt',
    'temporaryEatingAdjustment.contexts',
  ]);
});

test('insulin-plan verification stays not verified without a fresh complete comparison', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan();
  const base = {
    localPlan: plan,
    authoritative: { settings: { version: 26, insulinPlan: plan }, sourcePlan: plan, fetchedAt: '2026-09-17T16:56:13.069Z' },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0, realtimeStatus: 'connected' },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 },
  };
  assert.equal(verification.evaluateInsulinPlanVerification({ ...base, authoritative: null }).status, 'NOT_VERIFIED');
  assert.equal(verification.evaluateInsulinPlanVerification({ ...base, sharedSettingsStatus: { pendingCount: 1, conflictCount: 0 } }).status, 'NOT_VERIFIED');
  assert.equal(verification.evaluateInsulinPlanVerification({ ...base, sharedSettingsStatus: { pendingCount: 0, conflictCount: 1 } }).status, 'NOT_VERIFIED');
  // A local record conflict alone (total conflictCount 1, no shared-settings
  // conflict) must not block verification of a matching plan.
  assert.equal(verification.evaluateInsulinPlanVerification({
    ...base,
    syncState: { ...base.syncState, conflictCount: 1 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 },
  }).status, 'VERIFIED');
  // The scoped shared-settings count nested on syncState still gates.
  assert.equal(verification.evaluateInsulinPlanVerification({
    ...base,
    syncState: { ...base.syncState, conflictCount: 1, sharedSettingsStatus: { conflictCount: 1 } },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 },
  }).status, 'NOT_VERIFIED');
  assert.equal(verification.evaluateInsulinPlanVerification({ ...base, sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: 'JWT issued at future' } }).status, 'NOT_VERIFIED');
  assert.equal(verification.evaluateInsulinPlanVerification({ ...base, syncState: { ...base.syncState, lastErrorCategory: 'authentication' } }).status, 'VERIFIED');
  assert.equal(verification.evaluateInsulinPlanVerification({ ...base, authoritative: { settings: { version: 26, insulinPlan: { ...plan, temporaryEatingAdjustment: undefined } }, sourcePlan: { ...plan, temporaryEatingAdjustment: undefined } } }).status, 'NOT_VERIFIED');
});

test('unrelated patient and clinic authentication errors do not invalidate an identical verified plan', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan();
  const result = verification.evaluateInsulinPlanVerification({
    localPlan: plan,
    authoritative: { settings: { version: 26, insulinPlan: plan }, sourcePlan: plan, fetchedAt: '2026-09-23T05:31:16.309Z' },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0, lastErrorCategory: 'authentication' },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: '' },
  });

  assert.equal(result.status, 'VERIFIED');
  assert.deepEqual(Array.from(result.mismatchedPaths), []);
  assert.deepEqual(Array.from(result.mismatchedFields), []);
});

test('unrelated patient and clinic errors do not hide dose-affecting mismatches', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const localPlan = completeVerificationPlan({
    id: 'meal_plan_2026_07_31',
    bedtimeBaseUnits: 16,
    bedtimeBaseUnitsMigratedTo17: false,
  });
  const authoritativePlan = completeVerificationPlan({
    id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c',
    bedtimeBaseUnits: 17,
    bedtimeBaseUnitsMigratedTo17: true,
  });
  const result = verification.evaluateInsulinPlanVerification({
    localPlan,
    authoritative: { settings: { version: 26, insulinPlan: authoritativePlan }, sourcePlan: authoritativePlan, fetchedAt: '2026-09-23T05:31:16.309Z' },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0, lastErrorCategory: 'authentication' },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: '' },
  });

  assert.equal(result.status, 'MISMATCH');
  assert.deepEqual(Array.from(result.mismatchedPaths), [
    'id',
    'bedtimeBaseUnits',
    'bedtimeBaseUnitsMigratedTo17',
  ]);
  assert.deepEqual(Array.from(result.mismatchedFields), [
    'Plan ID',
    'Bedtime long-acting',
    'Migrated-to-17',
  ]);
});

test('incomplete plans remain not verified while reporting available dose-affecting mismatches', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const localPlan = completeVerificationPlan({
    id: 'meal_plan_2026_07_31',
    bedtimeBaseUnits: 16,
    bedtimeBaseUnitsMigratedTo17: false,
  });
  delete localPlan.targetGlucoseMin;
  delete localPlan.targetGlucoseMax;
  const authoritativePlan = completeVerificationPlan({
    id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c',
    bedtimeBaseUnits: 17,
    bedtimeBaseUnitsMigratedTo17: true,
  });
  const result = verification.evaluateInsulinPlanVerification({
    localPlan,
    authoritative: { settings: { version: 26, insulinPlan: authoritativePlan }, sourcePlan: authoritativePlan, fetchedAt: '2026-09-23T05:31:16.309Z' },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: '' },
  });

  assert.equal(result.status, 'NOT_VERIFIED');
  assert.deepEqual(Array.from(result.mismatchedPaths), [
    'id',
    'bedtimeBaseUnits',
    'bedtimeBaseUnitsMigratedTo17',
  ]);
  assert.deepEqual(Array.from(result.mismatchedFields), [
    'Plan ID',
    'Bedtime long-acting',
    'Migrated-to-17',
  ]);
  assert.match(result.reasons.join(' '), /Target minimum/);
  assert.match(result.reasons.join(' '), /Target maximum/);
});

test('authoritative shared-settings fetch failure remains not verified', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan();
  const result = verification.evaluateInsulinPlanVerification({
    localPlan: plan,
    authoritative: { settings: { version: 26, insulinPlan: plan }, sourcePlan: plan, fetchedAt: '2026-09-23T05:31:16.309Z' },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: 'Shared settings could not be refreshed. (PGRST303)' },
  });

  assert.equal(result.status, 'NOT_VERIFIED');
  assert.deepEqual(Array.from(result.mismatchedPaths), []);
  assert.match(result.reasons.join(' '), /PGRST303/);
});

test('current plan lookup honors the authoritative active-plan pointer when effective dates tie', () => {
  const runtime = createTrackerRuntime();
  const localPlan = completeVerificationPlan({ id: 'meal_plan_2026_07_31', bedtimeBaseUnits: 16, bedtimeBaseUnitsMigratedTo17: false });
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c' });
  installPlans(runtime, [localPlan, authoritativePlan], authoritativePlan.id);

  const current = runtime.LeeLeeTrackerSharedSettings.createSharedSettingsSnapshot().insulinPlan;
  assert.equal(current.id, authoritativePlan.id);
  assert.equal(current.bedtimeBaseUnits, 17);
  assert.equal(runtime.LeeLeeTrackerStorage.getActiveInsulinPlan().id, authoritativePlan.id);
});

test('repeated unchanged plan activations keep the plan ID and a single open plan', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true });
  const plan = planActivationPlan();
  installPlans(runtime, [plan], plan.id);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = runtime.editorTestAccess.buildPlanFromSettingsForm(planSettingsForm(plan));
    assert.equal(result.error, undefined);
    assert.equal(result.plan.id, plan.id);
    assert.equal(result.plan.createdAt, plan.createdAt);
    runtime.editorTestAccess.setPendingPlan(result.plan);
    runtime.editorTestAccess.activatePendingPlan();
  }

  const document = runtime.LeeLeeTrackerStorage.loadTrackerData();
  const sameIdPlans = document.insulinPlans.filter((item) => item.id === plan.id);
  assert.equal(sameIdPlans.length, 1);
  assert.equal(sameIdPlans[0].effectiveTo, null);
  assert.equal(document.activeInsulinPlanId, plan.id);
  assert.equal(runtime.LeeLeeTrackerStorage.getActiveInsulinPlan().id, plan.id);
  assert.equal(
    runtime.LeeLeeTrackerSharedSettings.createSharedSettingsSnapshot().insulinPlan.id,
    plan.id,
  );
});

test('unchanged activation preserves the migrated-to-17 flag and stays verified', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true });
  // Legacy plan not yet migrated: the settings form would set the flag true,
  // but sync ignores the flag, so flipping it on an unchanged activation
  // would diverge from the authoritative plan with no upload to heal it and
  // verification would stay MISMATCH on Migrated-to-17.
  const plan = planActivationPlan({ bedtimeBaseUnitsMigratedTo17: false });
  installPlans(runtime, [plan], plan.id);

  const result = runtime.editorTestAccess.buildPlanFromSettingsForm(planSettingsForm(plan));
  assert.equal(result.error, undefined);
  assert.equal(result.plan.id, plan.id);
  assert.equal(result.plan.bedtimeBaseUnitsMigratedTo17, false);
  runtime.editorTestAccess.setPendingPlan(result.plan);
  runtime.editorTestAccess.activatePendingPlan();

  const active = runtime.LeeLeeTrackerStorage.getActiveInsulinPlan();
  assert.equal(active.id, plan.id);
  assert.equal(active.bedtimeBaseUnitsMigratedTo17, false);
  const verification = evaluateVerification(runtime, active, plan);
  assert.equal(verification.status, 'VERIFIED');
  assert.deepEqual(Array.from(verification.mismatchedPaths), []);
});

test('activating a genuinely changed plan still mints a new ID and closes the old plan', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true });
  const plan = planActivationPlan();
  installPlans(runtime, [plan], plan.id);

  const notesOnly = runtime.editorTestAccess.buildPlanFromSettingsForm(
    planSettingsForm(plan, { notes: 'Updated plan note' }),
  );
  assert.equal(notesOnly.error, undefined);
  assert.notEqual(notesOnly.plan.id, plan.id);

  const result = runtime.editorTestAccess.buildPlanFromSettingsForm(
    planSettingsForm(plan, { insulinCarbRatioGrams: '12' }),
  );
  assert.equal(result.error, undefined);
  assert.notEqual(result.plan.id, plan.id);
  runtime.editorTestAccess.setPendingPlan(result.plan);
  runtime.editorTestAccess.activatePendingPlan();

  const document = runtime.LeeLeeTrackerStorage.loadTrackerData();
  assert.equal(document.insulinPlans.length, 2);
  assert.equal(document.activeInsulinPlanId, result.plan.id);
  const previous = document.insulinPlans.find((item) => item.id === plan.id);
  assert.equal(previous.effectiveTo, plan.effectiveFrom);
  const active = runtime.LeeLeeTrackerStorage.getActiveInsulinPlan();
  assert.equal(active.id, result.plan.id);
  assert.equal(active.insulinCarbRatioGrams, 12);
});

test('divergent same-meaning local plan converges to VERIFIED after applying authoritative settings', () => {
  const runtime = createTrackerRuntime();
  const localPlan = planActivationPlan({ id: 'plan-local-divergent' });
  const authoritativePlan = planActivationPlan({ id: 'plan-authoritative' });
  installPlans(runtime, [localPlan], localPlan.id);

  const before = evaluateVerification(runtime, localPlan, authoritativePlan);
  assert.equal(before.status, 'MISMATCH');
  assert.deepEqual(Array.from(before.mismatchedPaths), ['id']);

  runtime.LeeLeeTrackerStorage.updateTrackerData((current) => (
    runtime.LeeLeeTrackerSharedSettings.applySharedSettingsToDocument(current, {
      patientName: 'Lee Bernal',
      patientBirthDate: '2014-06-13',
      clinicName: 'Vanderbilt Children',
      clinicPhone: '615-555-0100',
      insulinPlan: authoritativePlan,
    })
  ));

  const active = runtime.LeeLeeTrackerStorage.getActiveInsulinPlan();
  assert.equal(active.id, authoritativePlan.id);
  const after = evaluateVerification(runtime, active, authoritativePlan);
  assert.equal(after.status, 'VERIFIED');
  assert.deepEqual(Array.from(after.mismatchedPaths), []);
});

test('cross-device sequence: heal, then a real change on the other device is adopted', () => {
  const runtime = createTrackerRuntime();
  const localPlan = planActivationPlan({ id: 'plan-local-divergent' });
  const authoritativePlan = planActivationPlan({ id: 'plan-authoritative' });
  installPlans(runtime, [localPlan], localPlan.id);
  const applyAuthoritative = (insulinPlan) => {
    runtime.LeeLeeTrackerStorage.updateTrackerData((current) => (
      runtime.LeeLeeTrackerSharedSettings.applySharedSettingsToDocument(current, {
        patientName: 'Lee Bernal',
        insulinPlan,
      })
    ));
    return runtime.LeeLeeTrackerStorage.getActiveInsulinPlan();
  };

  // Device A heals onto the authoritative ID with no user action.
  let active = applyAuthoritative(authoritativePlan);
  assert.equal(active.id, authoritativePlan.id);
  assert.equal(evaluateVerification(runtime, active, authoritativePlan).status, 'VERIFIED');

  // Device B changes a real dose value; that mints a new authoritative ID.
  const changedPlan = planActivationPlan({ id: 'plan-device-b', insulinCarbRatioGrams: 12 });
  const stale = evaluateVerification(runtime, active, changedPlan);
  assert.equal(stale.status, 'MISMATCH');
  assert.deepEqual(Array.from(stale.mismatchedPaths), ['id', 'insulinCarbRatioGrams']);

  active = applyAuthoritative(changedPlan);
  assert.equal(active.id, changedPlan.id);
  assert.equal(active.insulinCarbRatioGrams, 12);
  assert.equal(evaluateVerification(runtime, active, changedPlan).status, 'VERIFIED');
});

test('genuine dose-field difference still mismatches even with the same plan ID', () => {
  const runtime = createTrackerRuntime();
  const localPlan = planActivationPlan({ id: 'plan-authoritative', insulinCarbRatioGrams: 10 });
  const authoritativePlan = planActivationPlan({ id: 'plan-authoritative', insulinCarbRatioGrams: 12 });

  const result = evaluateVerification(runtime, localPlan, authoritativePlan);
  assert.equal(result.status, 'MISMATCH');
  assert.deepEqual(Array.from(result.mismatchedPaths), ['insulinCarbRatioGrams']);
});

test('empty plan ID is treated as missing and fails verification closed', () => {
  const runtime = createTrackerRuntime();
  const localPlan = planActivationPlan({ id: '' });
  const authoritativePlan = planActivationPlan({ id: 'plan-authoritative' });

  const result = evaluateVerification(runtime, localPlan, authoritativePlan);
  assert.equal(result.status, 'NOT_VERIFIED');
  assert.match(result.reasons.join(' '), /Plan ID/);

  const snapshot = runtime.LeeLeeTrackerSharedSettings
    .createSharedInsulinPlanSnapshot(localPlan);
  assert.equal(typeof snapshot.id, 'string');
  assert.notEqual(snapshot.id, '');
});

test('new current Log Entry guidance uses the active pointer for same-date plans', () => {
  const runtime = createTrackerRuntime();
  const localPlan = completeVerificationPlan({ id: 'meal_plan_2026_07_31', bedtimeBaseUnits: 16, bedtimeBaseUnitsMigratedTo17: false });
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c' });
  installPlans(runtime, [localPlan, authoritativePlan], authoritativePlan.id);
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const timestamp = new Date(`${date}T12:00`).getTime();

  assert.equal(runtime.LeeLeeTrackerDoseHelper.getEditorInsulinPlan(editorForm({ date }), timestamp).id, authoritativePlan.id);
});

test('existing current-day Log Entry guidance keeps using the active pointer after save', () => {
  const runtime = createTrackerRuntime();
  const localPlan = completeVerificationPlan({ id: 'meal_plan_2026_07_31', bedtimeBaseUnits: 16, bedtimeBaseUnitsMigratedTo17: false });
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c' });
  installPlans(runtime, [localPlan, authoritativePlan], authoritativePlan.id);
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const timestamp = new Date(`${date}T12:00`).getTime();

  assert.equal(
    runtime.LeeLeeTrackerDoseHelper.getEditorInsulinPlan(editorForm({ date, existingId: 'saved-today-entry' }), timestamp).id,
    authoritativePlan.id,
  );
  assert.match(trackerSource, /const isCurrentCalendarDateEntry = entryDateKey === getLocalDateKey\(\);/);
  assert.doesNotMatch(trackerSource, /const isExistingRecord = Boolean\(currentEditor\?\.id\)/);
});

test('backdated new Log Entry guidance remains effective-date-based', () => {
  const runtime = createTrackerRuntime();
  const historicalPlan = completeVerificationPlan({ id: 'historical-plan', effectiveFrom: '2026-01-01', bedtimeBaseUnits: 15 });
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c', effectiveFrom: '2026-07-31' });
  installPlans(runtime, [historicalPlan, authoritativePlan], authoritativePlan.id);
  const date = '2026-03-01';
  const timestamp = new Date(`${date}T12:00`).getTime();

  assert.equal(runtime.LeeLeeTrackerDoseHelper.getEditorInsulinPlan(editorForm({ date }), timestamp).id, historicalPlan.id);
});

test('active-plan pointer survives persistence and current lookup after reload', () => {
  const first = createTrackerRuntime();
  const localPlan = completeVerificationPlan({ id: 'meal_plan_2026_07_31', bedtimeBaseUnits: 16, bedtimeBaseUnitsMigratedTo17: false });
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c' });
  installPlans(first, [localPlan, authoritativePlan], authoritativePlan.id);

  const second = createTrackerRuntime({
    [first.LeeLeeTrackerStorage.storageKey]: first.localStorage.getItem(first.LeeLeeTrackerStorage.storageKey),
  });
  assert.equal(second.LeeLeeTrackerStorage.loadTrackerData().activeInsulinPlanId, authoritativePlan.id);
  assert.equal(second.LeeLeeTrackerStorage.getActiveInsulinPlan().id, authoritativePlan.id);
});

test('current pointed plan produces verified status when it matches the fetched authoritative plan', () => {
  const runtime = createTrackerRuntime();
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c' });
  installPlans(runtime, [authoritativePlan], authoritativePlan.id);
  const localPlan = runtime.LeeLeeTrackerSharedSettings.createSharedSettingsSnapshot().insulinPlan;
  const result = runtime.LeeLeeTrackerVerification.evaluateInsulinPlanVerification({
    localPlan,
    authoritative: { settings: { version: 27, insulinPlan: authoritativePlan }, sourcePlan: authoritativePlan },
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: '' },
  });
  assert.equal(result.status, 'VERIFIED');
});

test('historical timestamp lookup remains effective-date-based instead of using current pointer', () => {
  const runtime = createTrackerRuntime();
  const historicalPlan = completeVerificationPlan({ id: 'historical-plan', effectiveFrom: '2026-01-01' });
  const authoritativePlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c', effectiveFrom: '2026-07-31' });
  installPlans(runtime, [historicalPlan, authoritativePlan], authoritativePlan.id);

  assert.equal(runtime.LeeLeeTrackerStorage.getActiveInsulinPlan(Date.parse('2026-03-01T12:00:00.000Z')).id, historicalPlan.id);
  assert.equal(runtime.LeeLeeTrackerStorage.getActiveInsulinPlan(Date.parse('2026-08-01T12:00:00.000Z')).id, authoritativePlan.id);
});

test('missing or invalid active-plan pointers fall back to date-based current selection', () => {
  const runtime = createTrackerRuntime();
  const earlierPlan = completeVerificationPlan({ id: 'earlier-plan', effectiveFrom: '2026-01-01' });
  const laterPlan = completeVerificationPlan({ id: 'later-plan', effectiveFrom: '2026-07-31' });
  installPlans(runtime, [earlierPlan, laterPlan], 'missing-plan');
  assert.equal(runtime.LeeLeeTrackerStorage.getActiveInsulinPlan().id, laterPlan.id);

  installPlans(runtime, [earlierPlan, laterPlan], '');
  assert.equal(runtime.LeeLeeTrackerStorage.getActiveInsulinPlan().id, laterPlan.id);
});

test('verification is recomputed for changed plans and authoritative revisions instead of reusing authorization', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c' });
  const changedPlan = completeVerificationPlan({ id: 'a22bd926-b6bf-41b0-9b8f-35a8ea5a979c', bedtimeBaseUnits: 18 });
  const base = {
    localPlan: plan,
    syncState: { configured: true, signedIn: true, sharedSettingsPendingCount: 0, conflictCount: 0 },
    sharedSettingsStatus: { pendingCount: 0, conflictCount: 0, lastFetchError: '' },
  };
  const verified = verification.evaluateInsulinPlanVerification({
    ...base,
    authoritative: { settings: { version: 27, insulinPlan: plan }, sourcePlan: plan },
  });
  const revisionChanged = verification.evaluateInsulinPlanVerification({
    ...base,
    authoritative: { settings: { version: 28, insulinPlan: changedPlan }, sourcePlan: changedPlan },
  });

  assert.equal(verified.status, 'VERIFIED');
  assert.equal(revisionChanged.status, 'MISMATCH');
  assert.deepEqual(Array.from(revisionChanged.mismatchedPaths), ['bedtimeBaseUnits']);
});

test('dose guidance keeps the fail-closed gate and refresh hook wired to shared-plan application', () => {
  assert.match(trackerSource, /const currentVerification = getInsulinPlanVerification\(\{ localPlan: currentPlan \}\)/);
  assert.match(trackerSource, /if \(!existingRecord && !localDevelopmentAuthority && currentVerification\.status !== INSULIN_PLAN_VERIFICATION_STATUSES\.VERIFIED\)/);
  assert.match(trackerSource, /function invalidateOpenDoseGuidance\(\)/);
  assert.match(trackerSource, /applySharedSettingsToLocal\(settings\);\s*invalidateOpenDoseGuidance\(\);/);
  assert.match(trackerSource, /const selectedPlan = historicalPlan \|\| getEditorInsulinPlan\(form, recordTimestamp\)/);
  assert.match(trackerSource, /const insulinPlan = selectedPlan/);
  assert.match(trackerSource, /status: 'historical-plan-unavailable'/);
  assert.match(trackerSource, /calculationAudit: preserveOriginalCalculation \? existing\.calculationAudit \|\| null/);
  assert.doesNotMatch(trackerSource, /Recalculate Using Current Plan/);
  assert.doesNotMatch(trackerSource, /data-action="recalculate-current-plan"/);
});

test('insulin-plan gate and diagnostic copy are explicit and read-only', () => {
  assert.match(trackerSource, /status: 'insulin-plan-unverified'/);
  assert.match(trackerSource, /Insulin plan needs to be verified before calculating a suggested dose/);
  assert.match(trackerSource, /lee_lee_diabetes_dose_card--verification-warning/);
  assert.match(trackerSource, /⚠ Insulin plan needs to be verified before calculating a suggested dose/);
  assert.match(trackerSource, /data-action="copy-insulin-plan-diagnostics"/);
  assert.match(trackerSource, /fetchedAuthoritativeInsulinPlan/);
  assert.doesNotMatch(trackerSource, /buildInsulinPlanDiagnosticsPackage[\s\S]{0,300}saveSharedSettings/);
  assert.match(trackerSource, /window\.LeeLeeTrackerVerification/);
});

test('Pre-Meal Timer presentation states use generic accessible LLT styling without changing behavior', () => {
  assert.match(trackerSource, /startedFromSave = options\.startedFromSave === true/);
  assert.match(trackerSource, /<h1 id="pre-meal-timer-title">Entry Saved<\/h1>/);
  assert.doesNotMatch(trackerSource, /Entry Saved!/);
  assert.match(trackerSource, /Pre-meal timer started/);
  assert.match(trackerSource, /data-pre-meal-timer-value/);
  assert.match(trackerSource, /lee_lee_diabetes_pre_meal_timer_ring/);
  assert.match(trackerSource, /remaining/);
  assert.match(trackerSource, /Timer continues while the app is backgrounded/);
  assert.match(trackerSource, /Number\.isFinite\(timer\.startedAt\) \? renderPreMealTimerSourceTimestamp\(new Date\(timer\.startedAt\)\.toISOString\(\)\)/);
  assert.match(trackerSource, /Timer Already Running/);
  assert.match(trackerSource, /Keep Current Timer/);
  assert.match(trackerSource, /Restart Timer/);
  assert.match(trackerSource, /Pre-meal timer complete!/);
  assert.match(trackerSource, /Ready to eat\./);
  assert.match(trackerSource, /\$\{completed \? '<div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--single"><button[^}]*>OK<\/button><\/div>' : ''\}/);
  assert.match(trackerSource, /lee_lee_diabetes_pre_meal_timer_modal--detail/);
  assert.match(trackerSource, /data-action="close-pre-meal-timer">Back<\/button>/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_modal--detail[\s\S]*padding: 0/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_modal--detail[\s\S]*width: 100vw[\s\S]*height: 100dvh/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_modal--detail[\s\S]*background: var\(--lee-lee-bg\)[\s\S]*isolation: isolate/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_panel--detail[\s\S]*width: 100vw[\s\S]*height: 100dvh/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_detail_inner[\s\S]*34rem/);
  assert.match(trackerSource, /renderPreMealTimerModal\(timer, \{ startedFromSave: true \}\)/);
  assert.doesNotMatch(trackerSource, /After insulin has been given, start the/);
  assert.match(trackerSource, /Start \$\{duration\}-Min Timer/);
  assert.match(trackerSource, /data-action="not-now-pre-meal-timer">Done/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_ring/);
  assert.match(cssSource, /env\(safe-area-inset-bottom\)/);
  assert.match(cssSource, /prefers-reduced-motion/);
  assert.match(cssSource, /--llt-numeric-font/);
});

test('pre-meal timer entry eligibility preserves the supported positive-carb new-entry matrix', () => {
  const eligible = createTrackerRuntime().LeeLeeTrackerEntryTypes.isPreMealTimerEntryEligible;
  for (const type of ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Other']) {
    assert.equal(eligible({ eventType: 'meal', type, mealCarbs: 24 }, null), true, `${type} meal`);
  }
  for (const type of ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Snack']) {
    assert.equal(eligible({ eventType: 'check-insulin', type, mealCarbs: 24 }, null), true, `${type} food-calculator entry`);
  }
  assert.equal(eligible({ eventType: 'meal', type: 'Dinner', mealCarbs: 0 }, null), false);
  assert.equal(eligible({ eventType: 'meal', type: 'Dinner', mealCarbs: null }, null), false);
  assert.equal(eligible({ eventType: 'activity', type: 'Exercise', mealCarbs: 24 }, null), false);
  assert.equal(eligible({ eventType: 'check-insulin', type: 'Correction', mealCarbs: null }, null), false);
  assert.equal(eligible({ eventType: 'check-insulin', type: 'Bedtime', mealCarbs: null }, null), false);
  assert.equal(eligible({ eventType: 'note', type: 'Other', mealCarbs: null }, null), false);
  assert.equal(eligible({ eventType: 'meal', type: 'Dinner', mealCarbs: 24 }, { id: 'existing' }), false);
});

test('Pre-Meal Timer stop uses an LLT confirmation instead of native browser confirmation', () => {
  assert.match(trackerSource, /function renderPreMealTimerStopConfirmation\(timer\)/);
  assert.match(trackerSource, /Stop Pre-Meal Timer\?/);
  assert.match(trackerSource, /Keep Timer Running/);
  assert.match(trackerSource, /data-action="confirm-stop-pre-meal-timer">Stop Timer/);
  assert.match(trackerSource, /if \(action === 'stop-pre-meal-timer'\)[\s\S]*renderPreMealTimerStopConfirmation\(timer\)/);
  assert.match(trackerSource, /if \(action === 'cancel-stop-pre-meal-timer'\)[\s\S]*renderPreMealTimerModal/);
  assert.match(trackerSource, /if \(action === 'confirm-stop-pre-meal-timer'\)[\s\S]*LeeLeePreMealTimer\?\.stop\(\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_panel--stop-confirm[\s\S]*background: var\(--lee-lee-bg\)/);
  assert.doesNotMatch(trackerSource, /if \(action === 'stop-pre-meal-timer'\)[\s\S]{0,400}window\.confirm/);
});

test('Pre-Meal Timer source summaries cannot expose escaped generated markup', () => {
  assert.match(trackerSource, /function renderPreMealTimerSourceTimestamp\(timestamp\)/);
  assert.match(trackerSource, /<dt>Started<\/dt><dd class="lee_lee_diabetes_pre_meal_timer_source_time">\$\{Number\.isFinite\(timer\.startedAt\)/);
  assert.match(trackerSource, /lee_lee_diabetes_pre_meal_timer_source_context/);
  assert.match(trackerSource, /<dt>Started<\/dt>/);
  assert.doesNotMatch(trackerSource, /Started from/);
  assert.doesNotMatch(trackerSource, /escapeHtml\(renderPreMealTimerSourceTimestamp\(source\.recordTimestamp\)\)/);
  assert.match(trackerSource, /<h1 id="pre-meal-timer-title">Entry Saved<\/h1>/);
  assert.doesNotMatch(trackerSource, /Entry Saved!/);
  assert.match(trackerSource, /data-action="close-pre-meal-timer">OK/);
  assert.match(trackerSource, /data-action="close-pre-meal-timer" aria-label="Back to Today"/);
  assert.match(trackerSource, /Timer continues while the app is backgrounded/);
});

test('Entry Saved confirmation uses an opaque compact theme surface and centered timer action', () => {
  assert.match(trackerSource, /lee_lee_diabetes_pre_meal_timer_panel--saved/);
  assert.match(trackerSource, /lee_lee_diabetes_pre_meal_timer_success_countdown/);
  assert.match(trackerSource, /lee_lee_diabetes_pre_meal_timer_success_actions/);
  const savedRule = cssSource.match(/\.lee_lee_diabetes_pre_meal_timer_panel--saved\s*\{[^}]*\}/)?.[0] || '';
  assert.match(savedRule, /background: var\(--lee-lee-bg\)/);
  assert.match(savedRule, /border-color: var\(--lee-lee-border-strong\)/);
  const stopRule = cssSource.match(/\.lee_lee_diabetes_pre_meal_timer_panel--stop-confirm\s*\{[^}]*\}/)?.[0] || '';
  assert.match(stopRule, /border-color: var\(--lee-lee-border-strong\)/);
  assert.equal(
    savedRule.match(/border-color: var\(--lee-lee-border-strong\)/)?.[0],
    stopRule.match(/border-color: var\(--lee-lee-border-strong\)/)?.[0],
  );
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_success_countdown[\s\S]*padding: 0/);
  assert.match(cssSource, /\.lee_lee_diabetes_actions\.lee_lee_diabetes_pre_meal_timer_success_actions[\s\S]*grid-template-columns: 1fr[\s\S]*width: 100%/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_modal \{[\s\S]*box-sizing: border-box/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_panel--saved[\s\S]*max-width: 100%/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_panel--stop-confirm[\s\S]*max-width: 100%/);
  assert.match(cssSource, /\.lee_lee_diabetes_pre_meal_timer_stop_actions \.lee_lee_diabetes_button[\s\S]*width: 100%/);
  assert.match(cssSource, /@container llt \(min-width: 768px\)[\s\S]*\.lee_lee_diabetes_pre_meal_timer_success_actions \.lee_lee_diabetes_button \{ width: min\(100%, 14rem\); margin-inline: auto; \}/);
  assert.doesNotMatch(savedRule, /background: var\(--lee-lee-panel-strong\)/);
});

test('settings diagnostics exporter is structured, bounded, sanitized, and read-only by contract', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const diagnostics = verification.buildSettingsDiagnosticsPackage();
  const sectionNames = [
    'syncStatus',
    'syncDiagnostics',
    'insulinPlanVerification',
    'appInformation',
    'settingsChangeHistory',
    'patientAndClinicInfo',
    'historyPreferences',
    'preMealTimer',
    'insulinDoseGuidance',
    'correctionTable',
    'localBackup',
    'recentlyDeleted',
  ];
  assert.equal(diagnostics.diagnosticType, 'LLT Settings Diagnostics');
  assert.deepEqual(Object.keys(diagnostics.sections), sectionNames);
  assert.equal(diagnostics.sections.localBackup.fullPayloadIncluded, false);
  assert.equal(diagnostics.sections.recentlyDeleted.fullRecordsIncluded, false);
  assert.equal(diagnostics.sections.insulinPlanVerification.mismatchedPaths !== undefined, true);
  assert.deepEqual(Array.from(diagnostics.sections.syncStatus.conflictDetails), []);
  assert.deepEqual(Array.from(diagnostics.sections.syncDiagnostics.conflictDetails), []);
  assert.deepEqual(Array.from(diagnostics.sections.insulinPlanVerification.conflictDetails), []);
  assert.equal(diagnostics.sections.insulinDoseGuidance.persistedActivePlan !== undefined, true);
  assert.equal(diagnostics.sections.patientAndClinicInfo.patientName, undefined);
  const text = JSON.stringify(diagnostics).toLowerCase();
  ['access token', 'refresh token', 'authorization', 'password', 'supabase_anon_key', 'service_role'].forEach((secretLabel) => {
    assert.equal(text.includes(secretLabel), false, secretLabel);
  });
});

test('individual patient and clinic diagnostic section may include only its visible values', () => {
  const verification = createTrackerRuntime().LeeLeeTrackerVerification;
  const section = verification.getSettingsSectionDiagnostic('patientAndClinicInfo');
  assert.equal(section.section, 'patientAndClinicInfo');
  assert.deepEqual(Object.keys(section.data).sort(), ['clinicName', 'clinicPhone', 'patientBirthDate', 'patientName'].sort());
});

test('settings diagnostic UI exposes reusable section actions and one all-settings action', () => {
  assert.match(trackerSource, /buildSettingsDiagnosticsPackage/);
  assert.match(trackerSource, /getSettingsSectionDiagnostic/);
  assert.match(trackerSource, /data-action="copy-settings-section-info"/);
  assert.match(trackerSource, /data-action="copy-all-settings-diagnostics"/);
  assert.match(trackerSource, /Copy All Settings Diagnostics/);
  assert.match(trackerSource, /copyDiagnosticPayload/);
  assert.match(trackerSource, /No credentials or tokens are included/);
  assert.match(trackerSource, /getSettingsAuditHistory\?\.\(\) \|\| \[\]\)\.slice\(0, 50\)/);
  assert.match(trackerSource, /fullPayloadIncluded: false/);
  assert.match(trackerSource, /fullRecordsIncluded: false/);
  assert.match(trackerSource, /copySettingsSectionInfo\(target\.dataset\.diagnosticSection \|\| ''\)/);
  assert.match(trackerSource, /copyAllSettingsDiagnostics\(\)/);
  assert.match(trackerSource, /navigator\.clipboard\?\.writeText/);
  assert.match(trackerSource, /if \(!copied\) throw new Error/);
  assert.match(trackerSource, /Section info could not be copied on this device/);
  assert.match(trackerSource, /Settings diagnostics could not be copied on this device/);
  assert.match(trackerSource, /renderSettings\(\);/);
  assert.doesNotMatch(trackerSource, /copy-all-settings-diagnostics[\s\S]{0,500}saveSharedSettings/);
  assert.doesNotMatch(trackerSource, /copy-settings-section-info[\s\S]{0,500}syncNow/);
  assert.doesNotMatch(trackerSource, /function copyDiagnosticPayload[\s\S]{0,3500}(saveSharedSettings|syncNow|saveTrackerData|updateTrackerData|saveSettings)/);
});

test('shared settings inventory classifies every current LLT settings control', () => {
  const inventory = createTrackerRuntime().LeeLeeTrackerSharedSettings.settingsInventory;
  const byLabel = new Map(inventory.map((item) => [item.label, item]));

  [
    'Patient Name',
    'Date of Birth',
    'Clinic Name',
    'Clinic Phone',
    'Plan Name',
    'Effective Date',
    'Breakfast Base Dose',
    'Lunch Base Dose',
    'Dinner Base Dose',
    'Insulin-to-Carb Ratio',
    'Dose Rounding',
    'Dose Increment',
    'Minimum Allowable Dose',
    'Target Range',
    'Bedtime Base Dose',
    'Correction Table',
    'Plan Notes',
  ].forEach((label) => {
    assert.equal(byLabel.get(label)?.classification, 'SHARED');
  });
  assert.equal(byLabel.has('Saved Foods'), false);
  ['History Initial Window', 'This device is used by', 'Shared Sync status/diagnostics', 'Local Backup import/export controls', 'Recently Deleted controls'].forEach((label) => {
    assert.equal(byLabel.get(label)?.classification, 'LOCAL');
  });
});

test('meal and activity events render in today and reports with category fields', () => {
  const reports = createTrackerReports();
  const meal = record({
    id: 'meal',
    eventType: 'meal',
    type: 'Lunch',
    mealCarbs: 62,
    mealDescription: 'Turkey sandwich, chips, apple',
    bloodSugar: null,
    insulinUnits: null,
    administeredInsulinUnits: null,
    recordTimestamp: '2026-08-08T12:18:00.000Z',
  });
  const activity = record({
    id: 'activity',
    eventType: 'activity',
    type: 'Exercise',
    activityDescription: 'Bike ride',
    activityDurationMinutes: 45,
    activityIntensity: 'Moderate',
    bloodSugar: null,
    insulinUnits: null,
    administeredInsulinUnits: null,
    recordTimestamp: '2026-08-08T16:30:00.000Z',
  });

  assert.deepEqual(reports.getTodaysActivityRecords([meal, activity], '2026-08-08').map((item) => item.id), ['activity', 'meal']);
  assert.match(trackerSource, /Meal \/ Carbs/);
  assert.match(trackerSource, /name="mealCarbs"/);
  assert.match(trackerSource, /name="activityDurationMinutes"/);
  assert.match(trackerSource, /Open Carb Calc/);
  assert.match(calculatorMarkup(), /<div class="lee_lee_diabetes_carb_calc_layer lee_lee_diabetes_carb_calc_layer--embedded" data-carb-calculator-layer>/);
  assert.match(trackerSource, /data-carb-calculator-layer/);
  assert.match(trackerSource, /lee_lee_diabetes_carb_calc_operator" aria-hidden="true">@/);
  assert.match(trackerSource, /lee_lee_diabetes_carb_calc_input/);
  assert.match(trackerSource, /enableCarbCalculatorModalViewport/);
  assert.match(trackerSource, /lockCarbCalculatorDocumentScroll/);
  assert.match(trackerSource, /window\.visualViewport/);
  assert.match(cssSource, /--lee-lee-carb-calc-viewport-height/);
  assert.match(cssSource, /touch-action: pan-y/);
  assert.match(cssSource, /-webkit-appearance: none/);
  assert.match(cssSource, /appearance: textfield/);
  assert.match(trackerSource, /handleCarbCalculatorCarbsTab/);
  assert.doesNotMatch(trackerSource, /tabindex="[1-9]/);
  assert.match(trackerSource, /data-action="use-carb-calculator-total"/);
  assert.doesNotMatch(trackerSource, /Save for reuse/);
  assert.doesNotMatch(trackerSource, /data-action="add-food"/);
  assert.match(trackerSource, /<th scope="col">Carbs<\/th>/);
  assert.match(trackerSource, /<th scope="col">Activity<\/th>/);
});

test('canonical entry cards render check insulin dinner once in today and history', () => {
  const reports = createTrackerReports();
  const dinner = record({
    eventType: 'check-insulin',
    type: 'Dinner',
    bloodSugar: 269,
    administeredInsulinUnits: 8,
    insulinUnits: 8,
    suggestedTotalUnits: 8,
    suggestedBaseUnits: 6,
    suggestedCorrectionUnits: 2,
    doseCalculationStatus: 'calculated',
    recordTimestamp: '2026-08-08T17:13:00.000Z',
  });

  const content = reports.getEntryCardContent(dinner);
  assert.equal(content.title, 'Dinner');
  assert.equal(content.primary, '269 mg/dL');
  assert.deepEqual(Array.from(content.secondary), [
    '8 units',
    'Given: 8 units · Suggested: 8 units · 6 units base + 2 units correction',
  ]);
  assert.equal(content.timestamp, Date.parse('2026-08-08T17:13:00.000Z'));

  const todayHtml = reports.renderTimelineItem(dinner);
  const historyHtml = reports.renderHistoryRecord(dinner);
  const canonicalHtml = reports.renderEntryCardContent(dinner).trim();

  assert.match(todayHtml, /lee_lee_diabetes_timeline_item--today/);
  assert.match(historyHtml, /lee_lee_diabetes_timeline_item--history/);
  assert.match(historyHtml, /data-action="edit-record"/);
  assert.match(historyHtml, /data-action="delete-record"/);
  assert.match(historyHtml, /lee_lee_diabetes_timeline_footer[\s\S]*lee_lee_diabetes_timeline_actions[\s\S]*data-action="edit-record"[\s\S]*data-action="delete-record"/);
  assert.match(historyHtml, /lee_lee_diabetes_timeline_edit lee_lee_diabetes_timeline_edit--danger" data-action="delete-record"/);
  assert.doesNotMatch(historyHtml, /lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="edit-record"|lee_lee_diabetes_button lee_lee_diabetes_button--danger" data-action="delete-record"/);
  assert.ok(todayHtml.includes(reports.renderEntryCardContent(dinner, { today: true }).trim()));
  assert.ok(historyHtml.includes(canonicalHtml));

  for (const html of [todayHtml, historyHtml]) {
    assert.equal(countOccurrences(stripHtml(html), '269 mg/dL'), 1);
    assert.equal(countOccurrences(html, 'Dinner'), 1);
    assert.doesNotMatch(html, /<strong>Value:<\/strong>|<strong>Blood sugar:<\/strong>|<strong>Insulin given:<\/strong>|<strong>Suggested:<\/strong>/);
  }
  // History keeps the previous presentation, including its summary line.
  assert.match(historyHtml, /<div class="lee_lee_diabetes_timeline_notes"><span class="lee_lee_diabetes_insulin_given"><span class="lee_lee_diabetes_numeric">8<\/span> units<\/span><\/div>/);
  assert.equal(countOccurrences(stripHtml(historyHtml), 'Given: 8 units · Suggested: 8 units · 6 units base + 2 units correction'), 1);
  // Today uses one labelled line per item, in order, with the duplicate
  // summary removed and Insulin given carrying the strongest emphasis.
  const todayText = stripHtml(todayHtml);
  const order = ['Glucose: 269 mg/dL', 'Suggested dose: 8 units', 'Insulin given: 8 units', 'Base: 6 units', 'Correction: 2 units'];
  order.forEach((line, index) => {
    assert.ok(todayText.includes(line), `missing today line: ${line}`);
    if (index) assert.ok(todayText.indexOf(line) > todayText.indexOf(order[index - 1]), `today line out of order: ${line}`);
  });
  assert.match(todayHtml, /<span class="lee_lee_diabetes_entry_given">Insulin given: <span class="lee_lee_diabetes_numeric">8<\/span> units<\/span>/);
  assert.doesNotMatch(todayText, /Given: 8 units · Suggested:/);
  assert.equal(countOccurrences(todayText, 'Suggested dose:'), 1);
});

test('Today cards show the saved ratio only where it applied, and keep recorded zeroes', () => {
  const reports = createTrackerReports();
  const withRatio = record({
    eventType: 'check-insulin', type: 'Breakfast', bloodSugar: 131, mealCarbs: 15,
    insulinCarbRatioGrams: 12, rawCarbDose: 1.25, rawAggregateDose: 1.25, roundedBaseDose: 1,
    suggestedCorrectionUnits: 0, suggestedTotalUnits: 1, administeredInsulinUnits: 1,
    doseCalculationStatus: 'calculated', recordTimestamp: '2026-09-04T12:39:00.000Z',
  });
  const html = stripHtml(reports.renderTimelineItem(withRatio));
  const order = ['Glucose: 131 mg/dL', 'Carbs: 15 g', 'Insulin-to-carb ratio: 1 unit per 12 g carbs',
    'Suggested dose: 1 unit', 'Insulin given: 1 unit', 'Carb coverage: 15 ÷ 12 = 1.25 units',
    'Correction: 0 units', 'Rounded down: 1.25 units → 1 unit'];
  order.forEach((line, index) => {
    assert.ok(html.includes(line), `missing today line: ${line}`);
    if (index) assert.ok(html.indexOf(line) > html.indexOf(order[index - 1]), `today line out of order: ${line}`);
  });
  assert.equal(countOccurrences(html, 'Carb coverage:'), 1);

  // No saved ratio on the entry: the line is omitted entirely, with no
  // fallback to any current ratio.
  const withoutRatio = stripHtml(reports.renderTimelineItem({ ...withRatio, insulinCarbRatioGrams: null }));
  assert.doesNotMatch(withoutRatio, /Insulin-to-carb ratio/);
  assert.ok(withoutRatio.includes('Carb coverage: 1.25 units'));

  // A non-meal entry shows no carbs and no ratio, even if a ratio value
  // happens to be present on the record.
  const correction = stripHtml(reports.renderTimelineItem(record({
    eventType: 'check-insulin', type: 'Correction', bloodSugar: 220, mealCarbs: null,
    insulinCarbRatioGrams: 12, rawCarbDose: null, rawAggregateDose: 2, roundedBaseDose: 2,
    suggestedCorrectionUnits: 2, suggestedTotalUnits: 2, administeredInsulinUnits: 0,
    doseCalculationStatus: 'calculated', recordTimestamp: '2026-09-04T15:00:00.000Z',
  })));
  assert.doesNotMatch(correction, /Insulin-to-carb ratio|Carbs:/);
  assert.ok(correction.includes('Glucose: 220 mg/dL'));
  assert.ok(correction.includes('Suggested dose: 2 units'));
  // A recorded zero given is shown, distinct from a missing value.
  assert.ok(correction.includes('Insulin given: 0 units'));
  assert.ok(correction.includes('Correction: 2 units'));
});

test('Today cards preserve the saved base dose, the rounding step, and adjustment order', () => {
  const reports = createTrackerReports();
  // Legacy fixed-dose workflow: carbs were saved alongside a base dose and
  // a correction, with no raw carb dose. The base is a component of the
  // suggestion and must be listed; carb coverage stays tied to the saved
  // raw carb dose, so it still reads unavailable rather than borrowing
  // the base.
  const legacy = stripHtml(reports.renderTimelineItem(record({
    eventType: 'check-insulin', type: 'Dinner', bloodSugar: 269, mealCarbs: 40,
    rawCarbDose: null, suggestedCarbDoseUnits: null, insulinCarbRatioGrams: null,
    suggestedBaseUnits: 6, suggestedCorrectionUnits: 2, suggestedTotalUnits: 8,
    administeredInsulinUnits: 8, doseCalculationStatus: 'calculated',
    recordTimestamp: '2026-09-04T23:34:00.000Z',
  })));
  const legacyOrder = ['Carb coverage: unavailable', 'Base: 6 units', 'Correction: 2 units'];
  legacyOrder.forEach((line, index) => {
    assert.ok(legacy.includes(line), `missing today line: ${line}`);
    if (index) assert.ok(legacy.indexOf(line) > legacy.indexOf(legacyOrder[index - 1]), `today line out of order: ${line}`);
  });
  assert.doesNotMatch(legacy, /Carb coverage: 6/);

  // Rounding lists only when it changed the result, on one line with
  // both saved values. A saved total of 1.249 displays as ≈1.25 — the
  // approximation mark keeps the display from implying the total sat
  // on the other side of the rounding threshold.
  const threshold = stripHtml(reports.renderTimelineItem(record({
    eventType: 'check-insulin', type: 'Breakfast', bloodSugar: 131, mealCarbs: 15,
    rawCarbDose: 1.249, suggestedCorrectionUnits: 0, rawAggregateDose: 1.249,
    roundedBaseDose: 1, suggestedTotalUnits: 1, administeredInsulinUnits: 1,
    doseCalculationStatus: 'calculated', recordTimestamp: '2026-09-04T12:39:00.000Z',
  })));
  const thresholdOrder = ['Carb coverage: ≈1.25 units', 'Correction: 0 units', 'Rounded down: ≈1.25 units → 1 unit'];
  thresholdOrder.forEach((line, index) => {
    assert.ok(threshold.includes(line), `missing today line: ${line}`);
    if (index) assert.ok(threshold.indexOf(line) > threshold.indexOf(thresholdOrder[index - 1]), `today line out of order: ${line}`);
  });
  assert.doesNotMatch(threshold, /Total before rounding:|Dose breakdown:/);

  const repeating = stripHtml(reports.renderTimelineItem(record({
    eventType: 'check-insulin', type: 'Dinner', bloodSugar: 168, mealCarbs: 58,
    rawCarbDose: 4.833333333333333, suggestedCorrectionUnits: 1, rawAggregateDose: 5.833333333333333,
    roundedBaseDose: 6, suggestedTotalUnits: 6, administeredInsulinUnits: 6,
    doseCalculationStatus: 'calculated', recordTimestamp: '2026-09-04T23:44:00.000Z',
  })));
  assert.ok(repeating.includes('Rounded up: ≈5.83 units → 6 units'));

  // The same holds at the extreme: a saved total a hair below the 1.25
  // threshold displays as ≈1.25, with the saved outcome stated with it.
  const belowThreshold = stripHtml(reports.renderTimelineItem(record({
    eventType: 'check-insulin', type: 'Breakfast', bloodSugar: 131, mealCarbs: 15,
    rawCarbDose: 1.24995004995005, suggestedCorrectionUnits: 0, rawAggregateDose: 1.24995004995005,
    roundedBaseDose: 1, suggestedTotalUnits: 1, administeredInsulinUnits: 1,
    doseCalculationStatus: 'calculated', recordTimestamp: '2026-09-04T12:39:00.000Z',
  })));
  assert.ok(belowThreshold.includes('Rounded down: ≈1.25 units → 1 unit'));

  // The temporary eating adjustment is added after rounding in the saved
  // calculation, so it lists last in the math group: 1.5 + 0.5 = 2.
  // Here rounding changed nothing, so no Rounded line appears.
  const adjusted = stripHtml(reports.renderTimelineItem(record({
    eventType: 'check-insulin', type: 'Dinner', bloodSugar: 150, mealCarbs: 18,
    rawCarbDose: 1.5, suggestedCorrectionUnits: 0, rawAggregateDose: 1.5,
    roundedBaseDose: 1.5, temporaryEatingAdjustmentApplied: true,
    temporaryEatingAdjustmentUnits: 0.5, suggestedTotalUnits: 2,
    administeredInsulinUnits: 2, doseCalculationStatus: 'calculated',
    recordTimestamp: '2026-09-04T23:50:00.000Z',
  })));
  const adjustedOrder = ['Carb coverage: 1.5 units', 'Correction: 0 units', 'Temporary eating adjustment: +0.5 units'];
  adjustedOrder.forEach((line, index) => {
    assert.ok(adjusted.includes(line), `missing today line: ${line}`);
    if (index) assert.ok(adjusted.indexOf(line) > adjusted.indexOf(adjustedOrder[index - 1]), `today line out of order: ${line}`);
  });
});

test('entry card dose breakdowns trim repeating decimal noise', () => {
  const reports = createTrackerReports();
  const dinner = record({
    eventType: 'check-insulin',
    type: 'Dinner',
    bloodSugar: 108,
    mealCarbs: 70,
    administeredInsulinUnits: 4.5,
    insulinUnits: 4.5,
    suggestedTotalUnits: 4.5,
    suggestedCarbDoseUnits: 4.666666666666667,
    suggestedCorrectionUnits: 0,
    doseCalculationStatus: 'calculated',
    recordTimestamp: '2026-09-04T23:34:00.000Z',
  });

  const content = reports.getEntryCardContent(dinner);
  assert.deepEqual(Array.from(content.secondary), [
    '70 g carbs',
    '4.5 units',
    'Given: 4.5 units · Suggested: 4.5 units · 4.67 units carbs + 0 units correction',
  ]);
});

test('canonical entry cards show bedtime manual override against suggested dose', () => {
  const reports = createTrackerReports();
  const bedtime = record({
    eventType: 'check-insulin',
    type: 'Bedtime',
    bloodSugar: 439,
    administeredInsulinUnits: 14,
    insulinUnits: 14,
    suggestedTotalUnits: 15,
    suggestedBaseUnits: 15,
    suggestedCorrectionUnits: null,
    doseCalculationStatus: 'calculated',
    recordTimestamp: '2026-08-08T21:36:00.000Z',
  });

  const content = reports.getEntryCardContent(bedtime);
  assert.equal(content.title, 'Bedtime');
  assert.equal(content.primary, '439 mg/dL');
  assert.deepEqual(Array.from(content.secondary), [
    '14 units',
    'Given: 14 units · Suggested: 15 units',
  ]);
  assert.equal(content.timestamp, Date.parse('2026-08-08T21:36:00.000Z'));

  const historyHtml = reports.renderHistoryRecord(bedtime);
  assert.equal(countOccurrences(stripHtml(historyHtml), '439 mg/dL'), 1);
  assert.match(historyHtml, /Bedtime/);
  assert.match(stripHtml(historyHtml), /14 units/);
  assert.match(stripHtml(historyHtml), /Given: 14 units · Suggested: 15 units/);
  assert.doesNotMatch(historyHtml, /base|correction/);
});

test('canonical entry cards keep other check insulin records free of dose guidance', () => {
  const reports = createTrackerReports();
  const overnight = record({
    eventType: 'check-insulin',
    type: '2 AM',
    bloodSugar: 139,
    administeredInsulinUnits: 0,
    insulinUnits: 0,
    suggestedTotalUnits: null,
    suggestedBaseUnits: null,
    suggestedCorrectionUnits: null,
    doseCalculationStatus: 'manual',
    recordTimestamp: '2026-08-09T02:00:00.000Z',
  });

  const content = reports.getEntryCardContent(overnight);
  assert.equal(content.title, '2 AM');
  assert.equal(content.primary, '139 mg/dL');
  assert.deepEqual(Array.from(content.secondary), ['0 units']);

  const historyHtml = reports.renderHistoryRecord(overnight);
  assert.match(historyHtml, /2 AM/);
  assert.match(stripHtml(historyHtml), /0 units/);
  assert.doesNotMatch(historyHtml, /base|correction|Suggested/);
});

test('canonical entry cards keep meal activity note and legacy records clean', () => {
  const reports = createTrackerReports();
  const meal = record({
    eventType: 'meal',
    type: 'Lunch',
    mealCarbs: 62,
    mealDescription: 'Turkey sandwich, chips, apple',
    bloodSugar: null,
    insulinUnits: null,
    administeredInsulinUnits: null,
    recordTimestamp: '2026-08-08T12:18:00.000Z',
  });
  const activity = record({
    eventType: 'activity',
    type: 'Exercise',
    activityDescription: 'Bike ride',
    activityDurationMinutes: 45,
    activityIntensity: 'Moderate',
    bloodSugar: null,
    insulinUnits: null,
    administeredInsulinUnits: null,
    recordTimestamp: '2026-08-08T16:30:00.000Z',
  });
  const note = record({
    eventType: 'note',
    type: 'Other',
    notes: 'Felt steady before bed.',
    bloodSugar: null,
    insulinUnits: null,
    administeredInsulinUnits: null,
  });
  const legacy = record({
    eventType: 'check-insulin',
    type: 'Correction',
    bloodSugar: 210,
    administeredInsulinUnits: null,
    insulinUnits: 3,
    suggestedTotalUnits: null,
    suggestedBaseUnits: null,
    suggestedCorrectionUnits: null,
  });

  assert.deepEqual(Array.from(reports.getEntryCardContent(meal).secondary), ['Lunch', 'Turkey sandwich, chips, apple']);
  assert.deepEqual(Array.from(reports.getEntryCardContent(activity).secondary), ['45 min · Moderate']);
  assert.deepEqual(Array.from(reports.getEntryCardContent(note).secondary), ['Felt steady before bed.']);
  assert.equal(reports.getEntryCardContent(legacy).title, 'Correction');
  assert.deepEqual(Array.from(reports.getEntryCardContent(legacy).secondary), ['3 units']);

  for (const html of [meal, activity, note, legacy].map((item) => reports.renderHistoryRecord(item))) {
    assert.doesNotMatch(html, /<strong>Value:<\/strong>|<strong>Blood sugar:<\/strong>|<strong>Insulin given:<\/strong>/);
  }
});

test('today activity helper returns only current-day active records newest first', () => {
  const reports = createTrackerReports();
  const today = reports.getTodaysActivityRecords([
    record({ id: 'yesterday', recordTimestamp: '2026-08-07T23:50:00.000Z' }),
    record({ id: 'breakfast', type: 'Breakfast', recordTimestamp: '2026-08-08T07:42:00.000Z' }),
    record({ id: 'lunch', type: 'Lunch', recordTimestamp: '2026-08-08T12:18:00.000Z' }),
    record({ id: 'deleted', recordTimestamp: '2026-08-08T14:00:00.000Z', deletedAt: '2026-08-08T14:05:00.000Z' }),
  ], '2026-08-08');

  assert.deepEqual(today.map((item) => item.id), ['lunch', 'breakfast']);
});

test('today UI uses one log-entry CTA and responsive navigation contracts', () => {
  assert.match(trackerSource, /Today’s Activity/);
  assert.match(trackerSource, /class="lee_lee_diabetes_floating_log" data-action="log-entry"/);
  assert.match(trackerSource, /\['open-standalone-carb-calculator', 'Carb Calc'\]/);
  assert.doesNotMatch(trackerSource, /lee_lee_diabetes_today_actions/);
  assert.match(trackerSource, /id="lee-lee-diabetes-title">Log Entry<\/h1>/);
  assert.doesNotMatch(trackerSource, />\+ Add Event<\/button>/);
  assert.doesNotMatch(trackerSource, /id="lee-lee-diabetes-title">Add Event<\/h1>/);
  assert.doesNotMatch(trackerSource, /PRIMARY_TYPES\.map\(renderPrimaryCard\)/);
  assert.match(trackerSource, /lee_lee_diabetes_bottom_nav/);
  assert.match(trackerSource, /data-action="\$\{escapeHtml\(action\)\}"/);
  assert.match(trackerSource, /aria-label="\$\{escapeHtml\(label\)\}"/);
  assert.match(cssSource, /\.lee_lee_diabetes_bottom_nav \{/);
  assert.match(cssSource, /position: fixed/);
  assert.match(cssSource, /safe-area-inset-bottom/);
  assert.match(cssSource, /min-width: 680px[\s\S]*\.lee_lee_diabetes_cards/);
});

test('LLT sign-in returns failed auth and sync promises to the form', () => {
  assert.match(trackerSource, /authError = window\.LeeLeeTrackerSync\.describeSignInError\(error\)/);
  assert.match(trackerSource, /\.catch\(\(error\) => \{/);
  assert.match(trackerSource, /authMessage = '';/);
  assert.match(trackerSource, /renderSignIn\(\);/);
});

test('check insulin scheduled contexts are marked logged and rechecked before save', () => {
  assert.match(trackerSource, /SINGLE_USE_CHECK_CONTEXT_TYPES = Object\.freeze\(\['Breakfast', 'Lunch', 'Dinner', 'Bedtime'\]\)/);
  assert.match(trackerSource, /getLoggedSingleUseCheckContextsForDate\(dateKey, excludeRecordId = null\)/);
  assert.match(trackerSource, /activeRecords\(\)\.forEach\(\(record\) =>/);
  assert.match(trackerSource, /normalizeEventType\(record\.eventType, record\) !== 'check-insulin'/);
  assert.match(trackerSource, /getRecordEventDateKey\(record\) === dateKey/);
  assert.match(trackerSource, /data-context-option-hint[^>]*>✔️/);
  assert.match(trackerSource, /getDuplicateScheduledContextMessage\(record\)/);
  assert.match(trackerSource, /\$\{context\} has already been logged for this date\./);
  assert.match(trackerSource, /showEditorError\(form, duplicateMessage\)/);
  assert.match(trackerSource, /if \(action === 'confirm-save' && currentEditor\?\.pendingRecord\)[\s\S]*const pendingRecord = currentEditor\.pendingRecord[\s\S]*getDuplicateScheduledContextMessage\(pendingRecord\)/);
});

test('confirmation save captures the record and presents the timer offer only after successful save', () => {
  const confirmationPath = trackerSource.match(/if \(action === 'confirm-save' && currentEditor\?\.pendingRecord\) \{([\s\S]*?)\n      \}/)?.[1] || '';
  assert.match(confirmationPath, /const pendingRecord = currentEditor\.pendingRecord/);
  assert.match(confirmationPath, /const saved = upsertRecord\(pendingRecord\)/);
  assert.match(confirmationPath, /renderAfterRecordChange\(pendingRecord\)/);
  assert.match(confirmationPath, /maybeOfferPreMealTimer\(pendingRecord, saved\.existingRecord, saved\)/);
  assert.ok(confirmationPath.indexOf('const pendingRecord') < confirmationPath.indexOf('upsertRecord'));
  assert.ok(confirmationPath.indexOf('upsertRecord') < confirmationPath.indexOf('renderAfterRecordChange'));
  assert.ok(confirmationPath.indexOf('renderAfterRecordChange') < confirmationPath.indexOf('maybeOfferPreMealTimer'));
  assert.match(trackerSource, /function handleSave\(form\)[\s\S]*const saved = upsertRecord\(record\)[\s\S]*maybeOfferPreMealTimer\(record, saved\.existingRecord, saved\)/);
  assert.match(trackerSource, /function maybeOfferPreMealTimer\(record, existingRecord, saved\)[\s\S]*renderPreMealTimerOffer\(record, settings\.durationMinutes\)/);
  assert.match(trackerSource, /function startPreMealTimerFromOffer\(\)[\s\S]*const timer = service\.start\(\{ durationMinutes: settings\.durationMinutes/);
  assert.doesNotMatch(confirmationPath, /\.start\(/);
  assert.match(trackerSource, /saved\?\.ok !== true/);
  assert.match(trackerSource, /isPreMealTimerEntryEligible\(record, existingRecord\)/);
  assert.match(trackerSource, /if \(current\?\.status === 'active'\)[\s\S]*renderPreMealTimerConflict\(current\)/);
  assert.match(trackerSource, /action === 'dismiss-pre-meal-timer' && currentEditor\?\.mode === 'pre-meal-conflict'[\s\S]*renderPreMealTimerOffer\(record, duration\)/);
  assert.match(trackerSource, /action === 'not-now-pre-meal-timer'[\s\S]*renderHome\(\)/);
});

test('today activity edit action uses the shared edit pipeline', () => {
  assert.match(trackerSource, /function renderTrackerEntryCard\(record/);
  assert.match(trackerSource, /variant: 'today'/);
  assert.match(trackerSource, /variant: 'history'/);
  assert.match(trackerSource, /data-action="edit-today-record" data-id="\$\{escapeHtml\(record\.id\)\}">Edit/);
  assert.match(trackerSource, /openRecordEditor\(target\.dataset\.id, 'today'\)/);
  assert.match(trackerSource, /function openRecordEditor\(recordId, returnTo = 'history-day'\)/);
  assert.match(trackerSource, /returnTo,\s*returnDateKey,/);
  assert.match(trackerSource, /if \(currentEditor\?\.returnTo === 'history-day' && currentEditor\.returnDateKey\)/);
});

test('entry card footer actions stay compact and preserve delete confirmation', () => {
  assert.match(cssSource, /\.lee_lee_diabetes_timeline_footer[\s\S]*justify-content: space-between/);
  assert.match(cssSource, /\.lee_lee_diabetes_timeline_actions[\s\S]*inline-flex[\s\S]*flex-wrap: wrap/);
  assert.match(cssSource, /\.lee_lee_diabetes_timeline_edit[\s\S]*min-height: 36px/);
  assert.match(cssSource, /\.lee_lee_diabetes_timeline_edit--danger \{[^}]*color: var\(--lee-lee-danger-text\)/);
  assert.match(cssSource, /\.lee_lee_diabetes_timeline_edit:focus-visible/);
  assert.match(trackerSource, /if \(action === 'delete-record'\)[\s\S]*deleteRecord\(target\.dataset\.id, target\.dataset\.returnTo\)/);
  assert.match(trackerSource, /function deleteRecord\(recordId, returnTo\)[\s\S]*renderDeleteConfirmation\(record, returnTo\)/);
  assert.match(trackerSource, /data-action="confirm-delete-record"/);
});

test('shared sync status copy explains healthy, syncing, and offline states', () => {
  const reports = createTrackerReports();
  const now = Date.parse('2026-08-04T12:00:00.000Z');

  assert.equal(reports.getFriendlySyncStatus({
    configured: true,
    signedIn: true,
    pendingCount: 0,
    conflictCount: 0,
    realtimeStatus: 'connected',
    lastSuccessfulSyncAt: '2026-08-04T11:59:40.000Z',
    state: 'synced',
  }, now).message, '✓ Synced just now');

  assert.equal(reports.getFriendlySyncStatus({
    configured: true,
    signedIn: true,
    pendingCount: 1,
    conflictCount: 0,
    realtimeStatus: 'connected',
    state: 'syncing',
  }, now).message, 'Syncing...');

  assert.equal(reports.getFriendlySyncStatus({
    configured: true,
    signedIn: true,
    pendingCount: 1,
    recordPendingCount: 1,
    sharedSettingsPendingCount: 0,
    foodLibraryPendingCount: 0,
    conflictCount: 0,
    realtimeStatus: 'connected',
    state: 'offline',
    message: 'Offline — 1 record waiting to sync',
  }, now).message, 'Offline — 1 record waiting to sync');
});

test('today header suppresses routine pending sync copy but keeps conflicts visible', () => {
  const reports = createTrackerReports();

  assert.equal(reports.getTopSyncStatusForSurface({
    configured: true,
    signedIn: true,
    pendingCount: 4,
    foodLibraryPendingCount: 4,
    conflictCount: 0,
    realtimeStatus: 'connected',
    state: 'waiting',
    message: '4 food items waiting to sync',
  }, 'today'), null);

  assert.equal(reports.getTopSyncStatusForSurface({
    configured: true,
    signedIn: true,
    pendingCount: 1,
    conflictCount: 1,
    realtimeStatus: 'connected',
    state: 'conflict',
    message: 'Conflict needs review',
  }, 'today').message, 'Conflict needs review');
});

test('manual sync result messages do not report false success', () => {
  const reports = createTrackerReports();

  assert.equal(reports.summarizeSyncResult({
    configured: true,
    signedIn: true,
    pendingCount: 0,
    conflictCount: 0,
    realtimeStatus: 'connected',
    state: 'synced',
    lastError: '',
  }).message, 'Sync complete. All data is up to date.');

  assert.equal(reports.summarizeSyncResult({
    configured: true,
    signedIn: true,
    pendingCount: 4,
    recordPendingCount: 0,
    sharedSettingsPendingCount: 0,
    foodLibraryPendingCount: 4,
    conflictCount: 0,
    realtimeStatus: 'connected',
    state: 'waiting',
    lastError: '',
  }).message, 'Sync completed with 4 food items still pending. See Sync Diagnostics for details.');

  assert.equal(reports.summarizeSyncResult({
    configured: true,
    signedIn: true,
    pendingCount: 0,
    conflictCount: 1,
    realtimeStatus: 'connected',
    state: 'conflict',
    lastError: '',
  }).message, 'Sync complete — 1 conflict needs review.');

  assert.equal(reports.summarizeSyncResult({
    configured: true,
    signedIn: true,
    pendingCount: 0,
    conflictCount: 0,
    realtimeStatus: 'connected',
    state: 'waiting',
    lastError: 'Food Library could not be refreshed.',
  }, new Error('Food Library could not be refreshed.')).message, 'Sync failed. Food Library could not be refreshed.');

  assert.equal(reports.summarizeSyncResult({
    configured: true,
    signedIn: true,
    pendingCount: 4,
    conflictCount: 0,
    realtimeStatus: 'idle',
    state: 'offline',
    lastError: '',
  }).message, 'Cannot sync while offline.');
});

test('low glucose episode conflict summary reads in plain words', () => {
  const reports = createTrackerReports();
  const recheck = {
    id: 'synthetic-round-1',
    recordTimestamp: '2026-12-28T22:07:00.000Z',
    bloodSugar: 80,
    carbs: 0,
    carbComponents: [{ nameSnapshot: 'Synthetic juice' }],
  };
  const record = { recordTimestamp: '2026-12-28T21:52:00.000Z', bloodSugar: 62, mealCarbs: 15 };
  const closedEpisode = {
    version: 1,
    thresholdSnapshot: { lowMgDl: 70 },
    rechecks: [recheck],
    closure: { kind: 'recovery-confirmed', recheckId: 'synthetic-round-1', confirmedAt: '2026-12-28T22:08:00.000Z' },
    pendingRecheck: null,
  };
  const closed = reports.formatLowGlucoseEpisodeSummary(closedEpisode, record);
  assert.match(closed, /^Closed — recovery confirmed · /);
  assert.match(closed, /\n1 recheck\n/);
  assert.match(closed, /Recheck · .* · 80 mg\/dL · 0 g carbs · Synthetic juice/);
  assert.match(closed, /\nNo pending recheck\nLow threshold 70 mg\/dL$/);
  assert.doesNotMatch(closed, /[{}"]/);

  const open = reports.formatLowGlucoseEpisodeSummary({
    version: 1,
    thresholdSnapshot: { lowMgDl: 70 },
    rechecks: [recheck],
    closure: null,
    pendingRecheck: { id: 'synthetic-schedule', sourceRoundId: 'synthetic-round-1', dueAt: '2026-12-28T22:22:00.000Z' },
  });
  assert.match(open, /^Still open\n/);
  assert.match(open, /\nPending recheck due /);

  assert.match(reports.formatLowGlucoseEpisodeSummary({
    version: 1,
    rechecks: [],
    closure: { kind: 'ended-without-confirmed-recovery', confirmedAt: '2026-12-28T22:08:00.000Z' },
    pendingRecheck: null,
  }), /^Ended without confirmed recovery · .*\nNo rechecks\nNo pending recheck$/);

  assert.equal(reports.formatLowGlucoseEpisodeSummary(null), 'No episode data');
  assert.equal(reports.formatLowGlucoseEpisodeSummary(undefined), 'No episode data');

  const unknown = reports.formatLowGlucoseEpisodeSummary({
    version: 2,
    rechecks: [],
    closure: { kind: 'future-kind' },
    pendingRecheck: null,
  });
  assert.match(unknown, /^Closure not recognized — future-kind\n/);
  assert.match(unknown, /Episode format version 2/);

  // A recovery-confirmed closure whose referenced recheck does not validate
  // is an invalid closure in the episode logic (still Open): the card must
  // ask for reconfirmation, never label it Closed.
  const invalidClosures = [
    { ...closedEpisode, closure: { ...closedEpisode.closure, recheckId: 'missing-round' } },
    { ...closedEpisode, rechecks: [{ ...recheck, bloodSugar: 65 }] },
    { ...closedEpisode, rechecks: [{ ...recheck, recordTimestamp: '2026-12-28T21:40:00.000Z' }] },
    { ...closedEpisode, thresholdSnapshot: null },
  ];
  for (const episode of invalidClosures) {
    const summary = reports.formatLowGlucoseEpisodeSummary(episode, record);
    assert.match(summary, /^Still open — recovery needs reconfirmation\n/);
    assert.doesNotMatch(summary, /Closed — recovery confirmed/);
  }
});

test('episode conflict row highlights real differences, not key order, and copies JSON instead of showing it', () => {
  const reports = createTrackerReports();
  const base = {
    type: 'Low Glucose',
    recordTimestamp: '2026-12-28T21:52:00.000Z',
    bloodSugar: 62,
    mealCarbs: 15,
    enteredBy: 'Synthetic',
  };
  const sharedEpisode = {
    version: 1,
    thresholdSnapshot: { lowMgDl: 70 },
    rechecks: [{ id: 'synthetic-round-1', recordTimestamp: '2026-12-28T22:07:00.000Z', bloodSugar: 80, carbs: 0, notes: '<b>synthetic</b>' }],
    closure: { kind: 'recovery-confirmed', recheckId: 'synthetic-round-1', confirmedAt: '2026-12-28T22:08:00.000Z' },
    pendingRecheck: null,
  };
  const episodeRow = (shared, local) => reports.getConflictRows({
    recordId: 'synthetic-record',
    sharedRecord: { ...base, lowGlucoseEpisode: shared },
    localRecord: { ...base, lowGlucoseEpisode: local },
  }).find(([label]) => label === 'Low Glucose episode');

  // Same values, different key order on both the episode and the recheck.
  const reordered = {
    pendingRecheck: null,
    closure: { confirmedAt: '2026-12-28T22:08:00.000Z', recheckId: 'synthetic-round-1', kind: 'recovery-confirmed' },
    rechecks: [{ notes: '<b>synthetic</b>', carbs: 0, bloodSugar: 80, recordTimestamp: '2026-12-28T22:07:00.000Z', id: 'synthetic-round-1' }],
    thresholdSnapshot: { lowMgDl: 70 },
    version: 1,
  };
  assert.equal(reports.lowGlucoseEpisodesDiffer(sharedEpisode, reordered), false);
  assert.equal(episodeRow(sharedEpisode, reordered)[3].differs, false);

  // Summaries read the same but a recheck id genuinely differs: still flagged.
  const renamedRound = structuredClone(sharedEpisode);
  renamedRound.rechecks[0].id = 'synthetic-round-2';
  renamedRound.closure.recheckId = 'synthetic-round-2';
  assert.equal(
    reports.formatLowGlucoseEpisodeSummary(sharedEpisode, base),
    reports.formatLowGlucoseEpisodeSummary(renamedRound, base),
  );
  assert.equal(episodeRow(sharedEpisode, renamedRound)[3].differs, true);

  const card = reports.renderConflictCard({
    recordId: 'synthetic-record',
    sharedRecord: { ...base, lowGlucoseEpisode: sharedEpisode },
    localRecord: { ...base, lowGlucoseEpisode: { ...sharedEpisode, closure: null } },
  });
  assert.match(card, /Closed — recovery confirmed/);
  assert.match(card, /Still open/);
  // No raw JSON on the card at all; a copy button carries it instead.
  assert.match(card, /<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="copy-episode-json" data-id="synthetic-record">Copy episode JSON<\/button>/);
  assert.match(card, /data-episode-copy-status/);
  assert.doesNotMatch(card, /recovery-confirmed&quot;|&quot;kind&quot;|<pre>|<details/);
  assert.match(card, /&lt;b&gt;synthetic&lt;\/b&gt;/);
  assert.doesNotMatch(card, /<b>synthetic<\/b>/);

  const copyText = reports.buildLowGlucoseEpisodeCopyText({
    recordId: 'synthetic-record',
    sharedRecord: { ...base, lowGlucoseEpisode: sharedEpisode },
    localRecord: { ...base, lowGlucoseEpisode: { ...sharedEpisode, closure: null } },
  });
  assert.match(copyText, /^Low Glucose episode conflict\nRecord: Low Glucose · /);
  assert.match(copyText, /\nShared:\n\{[\s\S]*"kind": "recovery-confirmed"[\s\S]*\nThis device:\n\{[\s\S]*"closure": null/);
  assert.doesNotMatch(copyText, /mealCarbs|bloodSugar": 62|enteredBy/);
  // The copy path is the shared clipboard helper with its WebKit fallback,
  // and failure is reported in place, never claimed as copied.
  assert.match(trackerSource, /async function copyTextToClipboard\(text\) \{[\s\S]*navigator\.clipboard\?\.writeText[\s\S]*document\.execCommand\('copy'\)/);
  assert.match(trackerSource, /await copyTextToClipboard\(buildLowGlucoseEpisodeCopyText\(conflict\)\);\s*if \(status\) status\.textContent = 'Episode JSON copied\.';/);
  assert.match(trackerSource, /status\.textContent = 'Episode JSON could not be copied on this device\.';/);
});

test('conflict status text links straight to Records Needing Review', () => {
  assert.match(trackerSource, /function renderConflictReviewLink\(label\) \{\s*return `<button type="button" class="lee_lee_diabetes_conflict_review_link" data-action="review-conflicts">/);
  // Top status line, Sync Status friendly message, Overall status, and the
  // post-Sync-Now message all use the link; other statuses stay plain text.
  assert.match(trackerSource, /friendlyStatus\.state === 'conflict' \? renderConflictReviewLink\(statusMessage\)/);
  assert.match(trackerSource, /friendlySyncStatus\.state === 'conflict' \? renderConflictReviewLink\(friendlySyncStatus\.message\)/);
  assert.match(trackerSource, /overallStatusText === 'Conflict needs review'\s*\? renderConflictReviewLink\(overallStatusText\)/);
  assert.match(trackerSource, /manualSyncState\.state === 'conflict' \? renderConflictReviewLink\(manualSyncState\.message\.replace/);
  assert.match(trackerSource, /if \(action === 'review-conflicts'\) \{\s*saveSettingsUiState\(\);\s*renderConflicts\(\);\s*window\.scrollTo\?\.\(0, 0\);/);
  const linkRule = getCssRuleBody('\n.lee_lee_diabetes_conflict_review_link {');
  assert.match(linkRule, /min-height: 44px/);
  assert.match(linkRule, /text-decoration: underline/);
  assert.match(linkRule, /color: var\(--lee-lee-green\)/);
});

test('settings sync status is consolidated into one global sync action', () => {
  const syncButtonMatches = trackerSource.match(/data-action="sync-now"/g) || [];
  assert.equal(syncButtonMatches.length, 1);
  assert.match(trackerSource, /id="lee-lee-sync-title">Sync Status/);
  assert.match(trackerSource, /data-settings-accordion data-settings-key="sync-status"\$\{isSettingsAccordionOpen\('sync-status', true\) \? ' open' : ''\} aria-labelledby="lee-lee-sync-title"/);
  assert.match(trackerSource, /querySelector\('\[aria-labelledby="lee-lee-sync-title"\]'\)/);
  assert.match(trackerSource, /Overall status/);
  assert.match(trackerSource, /Records pending/);
  assert.match(trackerSource, /Settings pending/);
  assert.match(trackerSource, /Foods pending/);
  assert.match(trackerSource, /Records in cloud/);
  assert.match(trackerSource, /renderSyncDiagnostics\(syncRepository\?\.getSyncDiagnostics\?\.\(\) \|\| null\)/);
  assert.match(trackerSource, /syncRepository\.syncNow\(\{ includeNeedsAttention: true \}\)/);
  assert.match(trackerSource, /let manualSyncPromise = null/);
  assert.match(trackerSource, /if \(manualSyncPromise\) return manualSyncPromise/);
  assert.match(trackerSource, /manualSyncState = \{ state: 'syncing', message: 'Syncing\.\.\.' \}/);
  assert.match(trackerSource, /aria-busy="true"/);
  assert.doesNotMatch(trackerSource, /id="lee-lee-cloud-status-title">Cloud Status/);
});

test('settings review and migration diagnostics are shown only when useful', () => {
  assert.match(trackerSource, /\$\{syncStatus\.conflictCount \? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="review-conflicts">Review Conflicts<\/button>' : ''\}/);
  assert.match(trackerSource, /<details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="migration-diagnostics"[\s\S]*<summary id="lee-lee-migration-diagnostics-title">Migration Diagnostics <span class="lee_lee_diabetes_accordion_chevron"/);
  assert.match(trackerSource, /data-action="save-device-identity" hidden/);
  assert.match(trackerSource, /event\.target\.matches\('\[name="deviceIdentity"\]\[data-current-device-identity\]'\)/);
});

test('settings mismatch and accordion presentation are generic, transient, and multi-open', () => {
  assert.match(trackerSource, /const mismatches = new Set\(verification\.mismatchedPaths \|\| \[\]\)/);
  assert.match(trackerSource, /\[path, secondPath\]\.some\(\(fieldPath\) => mismatches\.has\(fieldPath\)\)/);
  assert.match(trackerSource, /lee_lee_diabetes_plan_verification_difference/);
  assert.match(trackerSource, /SETTINGS_UI_STATE_KEY = 'lando-world:lee-lees-tracker:settings-ui:v1'/);
  assert.match(trackerSource, /sessionStorage\.setItem\(SETTINGS_UI_STATE_KEY/);
  assert.match(trackerSource, /restoreSettingsUiState\(\);/);
  assert.match(trackerSource, /window\.requestAnimationFrame\(restore\)/);
  assert.match(trackerSource, /saveSettingsUiState\(\);/);
  assert.doesNotMatch(trackerSource, /section\.removeAttribute\('open'\)/);
});

test('food editors preserve drafts until explicit cancel or successful save', () => {
  assert.match(trackerSource, /collectFoodLibraryEditorDraft/);
  assert.match(trackerSource, /foodLibraryEditorDraft: options\.foodLibraryEditorDraft \|\| null/);
  assert.match(trackerSource, /carbCalculatorFoodDraft: options\.carbCalculatorFoodDraft !== undefined/);
  assert.match(trackerSource, /data-food-library-editor/);
  assert.match(trackerSource, /carb-calculator\] \.lee_lee_diabetes_carb_editor_panel/);
  assert.match(trackerSource, /result\.error \? \{ \.\.\.foodDraft, id: result\.food\?\.id \|\| foodDraft\.id \|\| '' \} : null/);
  assert.match(trackerSource, /queueFailed: true/);
  assert.match(trackerSource, /food-library-draft:v1/);
  assert.match(trackerSource, /Discard this food draft\?/);
  assert.match(trackerSource, /data-food-library-editor-dialog/);
  assert.match(trackerSource, /clearFoodLibraryDraft\(\)/);
});

test('today screen keeps routine sync queue counts out of primary activity', () => {
  assert.match(trackerSource, /function renderPersistenceStatus\(\{ surface = '' \} = \{\}\)[\s\S]*data-action="retry-save"/);
  assert.match(trackerSource, /surface === 'today' && \['offline', 'synced', 'syncing', 'waiting'\]\.includes\(friendlyStatus\.state\)/);
  assert.doesNotMatch(trackerSource, /renderHome\(\)[\s\S]{0,1400}food item[^`]*waiting to sync/);
});

test('migration UX stores explicit shared sync metadata outside tracker records', () => {
  assert.match(trackerSource, /shared-sync-migration:v1/);
  assert.match(trackerSource, /migrationCompleted/);
  assert.match(trackerSource, /migrationCompletedAt/);
  assert.match(trackerSource, /migrationVersion/);
  assert.match(trackerSource, /recordsMigrated/);
  assert.match(trackerSource, /migrationId/);
  assert.match(trackerSource, /originalTotal/);
  assert.match(trackerSource, /pendingFingerprints/);
  assert.match(trackerSource, /completedFingerprints/);
  assert.match(trackerSource, /alreadyExistingFingerprints/);
  assert.match(trackerSource, /duplicateFingerprints/);
  assert.match(trackerSource, /lastErrorCategory/);
  assert.match(trackerSource, /Migration Diagnostics/);
  assert.match(trackerSource, /scheduleMigrationContinuation/);
});

test('LLT exposes sanitized live sync diagnostics for device queue inspection', () => {
  assert.match(trackerSource, /window\.LeeLeeTrackerDebug = \{/);
  assert.match(trackerSource, /getSyncDiagnostics\(\) \{/);
  assert.match(trackerSource, /syncRepository\?\.getSyncDiagnostics\?\.\(\) \|\| null/);
  assert.match(trackerSource, /getSyncStatus\(\) \{/);
});

test('migration session summary preserves original total and counts conflicts as processed', () => {
  const reports = createTrackerReports();
  const summary = reports.getMigrationSessionSummary({
    originalTotal: 14,
    uploadedFingerprints: Array.from({ length: 8 }, (_, index) => `uploaded-${index}`),
    alreadyExistingFingerprints: ['already-1'],
    duplicateFingerprints: ['duplicate-1'],
    conflictFingerprints: ['conflict-1', 'conflict-2'],
    failedFingerprints: [],
    pendingFingerprints: ['pending-1', 'pending-2'],
  });

  assert.equal(summary.total, 14);
  assert.equal(summary.processed, 12);
  assert.equal(summary.remaining, 2);
  assert.equal(summary.percent, 86);
});


test('shared calculator sessions isolate working state and whitelist the entry return patch', () => {
  const runtime = createTrackerRuntime();
  const calculator = runtime.LeeLeeCarbCalculator;
  const helper = runtime.LeeLeeTrackerDoseHelper;
  const engine = calculator.createEngine({
    isValidQuantity: helper.isValidCarbCalculatorQuantity,
    normalizeNumber: value => value === '' || value == null || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value),
    isStarted: row => String(row.carbs ?? '').trim() !== '' || row.name,
  });
  const rows = [{ id: 'one', qty: '0.5', carbs: '13', name: 'Food' }];
  const entry = calculator.createSession('entry', { carbCalculatorRows: rows }, 'entry-session');
  const scratch = calculator.createSession('standalone', { carbCalculatorRows: rows }, 'scratch-session');
  scratch.state.carbCalculatorRows[0].carbs = '99';
  assert.equal(entry.state.carbCalculatorRows[0].carbs, '13');
  const callbacks = { formatAmount: String, buildComponents: helper.buildMealComponentsFromCarbCalculatorRows };
  assert.equal(calculator.entryPatch(engine, scratch, rows, callbacks), null);
  const patch = calculator.entryPatch(engine, entry, rows, callbacks);
  assert.deepEqual(Object.keys(patch), ['mealCarbs', 'mealComponents']);
  assert.equal(patch.mealCarbs, '6.5');
  for (const invalid of [{ qty: '', carbs: '8' }, { qty: '0', carbs: '8' }, { qty: '1', carbs: '' }, { qty: '1', carbs: '-3' }, { qty: '99', carbs: '1e308' }]) {
    assert.equal(calculator.entryPatch(engine, entry, [...rows, { ...invalid, name: 'Started' }], callbacks), null);
  }
});


test('standalone and entry calculator subviews share non-modal document layout', () => {
  for (const state of [{}, { carbCalculatorPicker: 'search' }, { carbCalculatorItemEditorMode: 'add' }]) {
    const standalone = calculatorMarkup('standalone', state);
    const entry = calculatorMarkup('entry', state);
    assert.match(standalone, /data-carb-calculator role="region"/);
    assert.doesNotMatch(standalone, /aria-modal="true"|data-modal-scroll-container|carb_calc_backdrop/);
    assert.match(entry, /<div class="lee_lee_diabetes_carb_calc_layer lee_lee_diabetes_carb_calc_layer--embedded" data-carb-calculator-layer>/);
    assert.doesNotMatch(entry, /data-modal-scroll-container|<dialog/);
  }
});


test('unified discovery searches foods and meals case-insensitively and deduplicates by type and identity', () => {
  const helper = createTrackerRuntime().LeeLeeTrackerDoseHelper;
  const food = { id: 'shared-id', name: 'Cub snack', carbs: 10, favorite: true, sourceType: 'user' };
  const meal = { id: 'shared-id', name: 'Cub Meal w/chow mein noodles + orange chicken', components: [], totalCarbs: 68, favorite: true };
  const results = helper.searchCalculatorItems([food, food], [meal, meal], 'cUb');
  assert.equal(results.length, 2);
  assert.deepEqual(Array.from(results, result => result.type), ['food', 'meal']);
  assert.equal(helper.searchCalculatorItems([food], [meal], 'Cub Me')[0].type, 'meal');
  assert.equal(helper.searchCalculatorItems([food], [meal], '', 'favorites').length, 2);
  assert.equal(helper.searchCalculatorItems([food], [meal], 'missing').length, 0);
});

test('saved meal quantity uses one frozen saved amount without ingredient double-counting or live references', () => {
  const helper = createTrackerRuntime().LeeLeeTrackerDoseHelper;
  const meal = { id: 'meal', name: 'Cub Meal', totalCarbs: 999, components: [
    { componentType: 'food', foodId: 'noodles', nameSnapshot: 'Noodles', quantity: 2, carbsPerServing: 20, carbTotal: 40 },
    { componentType: 'manual', nameSnapshot: 'Chicken', carbTotal: 28 },
  ] };
  const before = JSON.stringify(meal);
  const row = helper.carbRowFromSavedMeal(meal);
  assert.equal(row.sourceType, 'meal'); assert.equal(row.carbs, '68');
  row.qty = '2';
  assert.equal(helper.calculateCarbCalculatorMealTotal([row]), 136);
  const snapshots = helper.buildMealComponentsFromCarbCalculatorRows([row]);
  assert.equal(snapshots.length, 1); assert.equal(snapshots[0].componentType, 'manual');
  assert.equal(snapshots[0].nameSnapshot, 'Cub Meal'); assert.equal(snapshots[0].carbTotal, 136);
  assert.equal(JSON.stringify(meal), before);
  meal.components[0].carbTotal = 200;
  assert.equal(helper.calculateCarbCalculatorMealTotal([row]), 136);
  assert.equal(snapshots[0].carbTotal, 136);
  const totalOnly = helper.carbRowFromSavedMeal({ id: 'total-only', name: 'Known total', totalCarbs: 68 });
  totalOnly.qty = '0.5'; assert.equal(helper.calculateCarbCalculatorRowTotal(totalOnly), 34);
  const merged = helper.mergeCarbCalculatorRows([totalOnly], [helper.carbRowFromSavedMeal({ id: 'total-only', name: 'Known total', totalCarbs: 68 })]);
  assert.equal(merged.length, 1); assert.equal(merged[0].qty, '1.5');
});


test('pending settings diagnostic package adds metadata without changing existing export structure or verification', () => {
  const runtime = createTrackerRuntime();
  const api = runtime.LeeLeeTrackerVerification;
  const pending = { configured: true, signedIn: true, sharedSettingsPendingCount: 1 };
  const before = api.evaluateInsulinPlanVerification({ syncState: pending });
  const metadata = api.buildPendingSharedSettingsDiagnosticsPackage();
  assert.equal(metadata.schemaVersion, 1);
  assert.equal(metadata.operations.length, 0);
  const all = api.buildSettingsDiagnosticsPackage();
  assert.ok(all.sections.syncDiagnostics.queue.operations);
  assert.ok(all.sections.syncDiagnostics.pendingSharedSettings.operations);
  const section = api.getSettingsSectionDiagnostic('syncDiagnostics');
  assert.equal(section.data.pendingSharedSettings.schemaVersion, 1);
  const after = api.evaluateInsulinPlanVerification({ syncState: pending });
  assert.equal(before.status, 'NOT_VERIFIED'); assert.equal(after.status, before.status);
  assert.deepEqual(Array.from(after.reasons), ['A shared-settings write is still pending.']);
  assert.match(trackerSource, /data-action="copy-pending-settings-metadata"/);
  const copy = trackerSource.slice(trackerSource.indexOf('  async function copyPendingSharedSettingsDiagnostics('), trackerSource.indexOf('  async function copyAllSettingsDiagnostics('));
  assert.doesNotMatch(copy, /renderSettings\(|saveSharedSettings\(|syncNow\(|processSharedSettingsQueue\(|localStorage\./);
});


test('Issue 17 verification stays blocked for preserved invalid writes and requires authority after queue recovery', () => {
  const api = createTrackerRuntime().LeeLeeTrackerVerification;
  const plan = completeVerificationPlan();
  const input = { localPlan: plan, syncState: { configured: true, signedIn: true },
    authoritative: { settings: { version: 33, insulinPlan: plan }, sourcePlan: plan, fetchedAt: '2026-10-19T21:00:00.000Z' } };
  const blocked = api.evaluateInsulinPlanVerification({ ...input, sharedSettingsStatus: { pendingCount: 1, state: 'needs-attention' } });
  assert.equal(blocked.status, 'NOT_VERIFIED');
  assert.deepEqual(Array.from(blocked.reasons), ['A shared-settings write is still pending.']);
  const noAuthority = api.evaluateInsulinPlanVerification({ ...input, authoritative: null, sharedSettingsStatus: { pendingCount: 0 } });
  assert.equal(noAuthority.status, 'NOT_VERIFIED');
  const conflict = api.evaluateInsulinPlanVerification({ ...input, sharedSettingsStatus: { pendingCount: 0, conflictCount: 1 } });
  assert.equal(conflict.status, 'NOT_VERIFIED');
  const reconciled = api.evaluateInsulinPlanVerification({ ...input, sharedSettingsStatus: { pendingCount: 0, conflictCount: 0 } });
  assert.equal(reconciled.status, 'VERIFIED');
});


test('Issue 17 migration prompt renders without referencing interrupted-session variables', () => {
  const runtime = createTrackerRuntime({}, { editorAccess: true, buildMetadata: { environment: 'local-device' } });
  const root = { innerHTML: '', querySelector: () => null };
  runtime.document.getElementById = () => root;
  runtime.requestAnimationFrame = () => {};
  assert.doesNotThrow(() => runtime.editorTestAccess.renderSharedSyncMigrationPrompt());
  assert.match(root.innerHTML, /We found existing records/);
});
