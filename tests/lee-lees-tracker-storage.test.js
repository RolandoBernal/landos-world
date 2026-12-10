import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const trackerSource = readFileSync(new URL('../js/lee-lee-carb-calculator.js', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../js/lee-lee-diabetes-tracker.js', import.meta.url), 'utf8');
const storageKey = 'lando-world:lee-lees-tracker:v1';
const preRebrandKeyPrefix = ['le', 'vi'].join('');
const legacyRecordsKey = `${preRebrandKeyPrefix}_diabetes_records_v1`;
const legacyPlansKey = `${preRebrandKeyPrefix}_diabetes_insulin_plans_v1`;

function createLocalStorage(seed = {}, options = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => {
      if (options.failWritesFor?.includes(key)) throw new Error('quota');
      store.set(key, String(value));
    },
    removeItem: (key) => store.delete(key),
    dump: () => Object.fromEntries(store),
  };
}

function createTracker({ localStorage = createLocalStorage() } = {}) {
  const root = {
    addEventListener() {},
    querySelector() {
      return null;
    },
    innerHTML: '',
  };
  const context = {
    Blob,
    console,
    Date,
    FileReader: class {},
    Intl,
    JSON,
    Map,
    Math,
    Number,
    Object,
    Promise,
    RegExp,
    String,
    URL: {
      createObjectURL: () => 'blob:test',
      revokeObjectURL() {},
    },
    crypto: {
      randomUUID: () => `test-${Math.random().toString(36).slice(2)}`,
    },
    document: {
      addEventListener() {},
      body: { append() {} },
      createElement: () => ({ click() {}, remove() {} }),
      getElementById: () => root,
    },
    localStorage,
    navigator: {
      language: 'en-US',
      storage: {
        persist: () => Promise.resolve(false),
      },
    },
    window: null,
  };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(trackerSource, context);
  return { storage: context.LeeLeeTrackerStorage, reports: context.LeeLeeTrackerReports, localStorage };
}

function sampleRecord(overrides = {}) {
  return {
    id: 'record-1',
    timestamp: 1785501720000,
    type: 'Breakfast',
    bloodSugar: 198,
    insulinUnits: 5,
    notes: 'Entered later',
    unknownFutureField: 'preserve me',
    ...overrides,
  };
}

test('migrates legacy record and plan keys into the stable tracker document without deleting legacy data', () => {
  const localStorage = createLocalStorage({
    [legacyRecordsKey]: JSON.stringify([sampleRecord()]),
    [legacyPlansKey]: JSON.stringify([{
      id: 'plan-1',
      name: 'Plan',
      effectiveFrom: '2026-07-31',
      mealBaseUnits: 4,
      supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
      correctionRanges: [{ minGlucose: null, maxGlucose: 174, correctionUnits: 0 }],
    }]),
  });
  createTracker({ localStorage });

  const stored = JSON.parse(localStorage.getItem(storageKey));
  assert.equal(stored.schemaVersion, 1);
  assert.equal(stored.records.length, 1);
  assert.equal(stored.records[0].id, 'record-1');
  assert.equal(stored.records[0].recordTimestamp, '2026-07-31T12:42:00.000Z');
  assert.equal(stored.records[0].unknownFutureField, 'preserve me');
  assert.equal(stored.insulinPlans.some((plan) => plan.id === 'plan-1'), true);
  const migratedPlan = stored.insulinPlans.find((plan) => plan.id === 'plan-1');
  assert.deepEqual(migratedPlan.mealBaseUnitsByType, { Breakfast: 4, Lunch: 4, Dinner: 4 });
  assert.equal(migratedPlan.mealBaseUnits, 4);
  assert.equal(migratedPlan.bedtimeBaseUnits, 16);
  assert.equal(migratedPlan.insulinCarbRatioGrams, 12);
  assert.equal(Object.hasOwn(migratedPlan, 'savedFoods'), false);
  assert.ok(localStorage.getItem(legacyRecordsKey));
  assert.ok(localStorage.getItem(legacyPlansKey));
});

test('legacy explicit meal base dose is preserved during normalization', () => {
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({
      schemaVersion: 1,
      records: [],
      settings: { targetRange: 'custom' },
      insulinPlans: [{
        id: 'legacy-shared-dose-plan',
        name: 'Legacy Shared Dose Plan',
        effectiveFrom: '2026-07-31',
        mealBaseUnits: 4,
        supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
        correctionRanges: [{ minGlucose: 175, maxGlucose: 249, correctionUnits: 1 }],
        notes: 'keep this',
      }],
      activeInsulinPlanId: 'legacy-shared-dose-plan',
      metadata: {
        createdAt: '2026-07-31T12:15:00.000Z',
        updatedAt: '2026-07-31T12:15:00.000Z',
      },
    }),
  });

  createTracker({ localStorage });

  const stored = JSON.parse(localStorage.getItem(storageKey));
  const plan = stored.insulinPlans[0];
  assert.deepEqual(plan.mealBaseUnitsByType, { Breakfast: 4, Lunch: 4, Dinner: 4 });
  assert.equal(plan.mealBaseUnits, 4);
  assert.equal(plan.bedtimeBaseUnits, 16);
  assert.equal(plan.insulinCarbRatioGrams, 12);
  assert.equal(plan.notes, 'keep this');
  assert.equal(stored.settings.targetRange, 'custom');
});

test('bedtime base dose migration preserves unrelated settings and custom values', () => {
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({
      schemaVersion: 1,
      records: [sampleRecord({
        id: 'bedtime-history',
        type: 'Bedtime',
        administeredInsulinUnits: 14,
        insulinUnits: 14,
        suggestedTotalUnits: 15,
        suggestedBaseUnits: 15,
        suggestedCorrectionUnits: null,
        doseCalculationStatus: 'calculated',
      })],
      settings: { targetRange: 'custom', historyInitialWindowDays: '14' },
      insulinPlans: [{
        id: 'custom-bedtime-plan',
        name: 'Custom Bedtime Plan',
        effectiveFrom: '2026-07-31',
        mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6 },
        bedtimeBaseUnits: 13,
        supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
        correctionRanges: [{ minGlucose: 175, maxGlucose: 249, correctionUnits: 1 }],
      }],
      activeInsulinPlanId: 'custom-bedtime-plan',
      metadata: {
        createdAt: '2026-07-31T12:15:00.000Z',
        updatedAt: '2026-07-31T12:15:00.000Z',
      },
    }),
  });

  createTracker({ localStorage });

  const stored = JSON.parse(localStorage.getItem(storageKey));
  assert.equal(stored.insulinPlans[0].bedtimeBaseUnits, 13);
  assert.equal(stored.settings.targetRange, 'custom');
  assert.equal(stored.settings.historyInitialWindowDays, '14');
  assert.equal(stored.records[0].administeredInsulinUnits, 14);
  assert.equal(stored.records[0].suggestedTotalUnits, 15);
});

test('stored correction table remains unchanged during normalization', () => {
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({
      schemaVersion: 1,
      records: [],
      settings: {},
      insulinPlans: [{
        id: 'current-plan-before-550-plus',
        name: 'Current Plan Before 550 Plus',
        effectiveFrom: '2026-07-31',
        mealBaseUnitsByType: { Breakfast: 5, Lunch: 6, Dinner: 6 },
        supportedMealTypes: ['Breakfast', 'Lunch', 'Dinner'],
        correctionRanges: [
          { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
          { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
          { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
          { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
          { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
          { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
        ],
      }],
      metadata: {
        createdAt: '2026-07-31T12:15:00.000Z',
        updatedAt: '2026-07-31T12:15:00.000Z',
      },
    }),
  });

  createTracker({ localStorage });

  const stored = JSON.parse(localStorage.getItem(storageKey));
  const plan = stored.insulinPlans[0];
  assert.equal(plan.correctionRanges.length, 6);
  assert.deepEqual(plan.correctionRanges.at(-1), { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 });
});

test('separate glucose and insulin event records normalize into the combined check workflow', () => {
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({
      schemaVersion: 1,
      records: [
        sampleRecord({ id: 'glucose-only', eventType: 'blood-glucose', type: 'Bedtime', bloodSugar: 145, insulinUnits: null }),
        sampleRecord({ id: 'insulin-entry', eventType: 'insulin', type: 'Lunch', bloodSugar: 198, insulinUnits: 7 }),
      ],
      settings: {},
      insulinPlans: [],
      metadata: {
        createdAt: '2026-07-31T12:15:00.000Z',
        updatedAt: '2026-07-31T12:15:00.000Z',
      },
    }),
  });

  createTracker({ localStorage });

  const stored = JSON.parse(localStorage.getItem(storageKey));
  const glucose = stored.records.find((record) => record.id === 'glucose-only');
  const insulin = stored.records.find((record) => record.id === 'insulin-entry');
  assert.equal(glucose.eventType, 'check-insulin');
  assert.equal(glucose.type, 'Bedtime');
  assert.equal(glucose.bloodSugar, 145);
  assert.equal(glucose.administeredInsulinUnits, null);
  assert.equal(insulin.eventType, 'check-insulin');
  assert.equal(insulin.type, 'Lunch');
  assert.equal(insulin.bloodSugar, 198);
  assert.equal(insulin.administeredInsulinUnits, 7);
});

test('hydration preserves an existing stable document instead of overwriting with empty defaults', () => {
  const documentPayload = {
    schemaVersion: 1,
    records: [sampleRecord({ recordTimestamp: '2026-07-31T12:15:00.000Z' })],
    settings: { targetRange: 'custom' },
    insulinPlans: [],
    activeInsulinPlanId: null,
    metadata: {
      createdAt: '2026-07-31T12:15:00.000Z',
      updatedAt: '2026-07-31T12:15:00.000Z',
    },
  };
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify(documentPayload),
  });

  createTracker({ localStorage });
  createTracker({ localStorage });

  const stored = JSON.parse(localStorage.getItem(storageKey));
  assert.equal(stored.records.length, 1);
  assert.equal(stored.records[0].bloodSugar, 198);
  assert.equal(stored.settings.targetRange, 'custom');
});

test('transactional updates begin from the latest stored document and keep rapid records', () => {
  const { storage, localStorage } = createTracker();
  const first = sampleRecord({ id: 'rapid-1', recordTimestamp: '2026-07-31T13:00:00.000Z' });
  const second = sampleRecord({ id: 'rapid-2', recordTimestamp: '2026-07-31T13:05:00.000Z' });

  storage.updateTrackerData((current) => ({ ...current, records: [...current.records, first] }));
  storage.updateTrackerData((current) => ({ ...current, records: [...current.records, second] }));

  const stored = JSON.parse(localStorage.getItem(storageKey));
  assert.equal(stored.records.length, 2);
  assert.deepEqual(stored.records.map((record) => record.id).sort(), ['rapid-1', 'rapid-2']);
});

test('backup validation normalizes records and deduplicates by record ID', () => {
  const { storage } = createTracker();
  const backup = {
    appIdentifier: 'lando-world:lee-lees-tracker',
    schemaVersion: 1,
    records: [
      sampleRecord({ id: 'dupe', bloodSugar: 180 }),
      sampleRecord({ id: 'dupe', bloodSugar: 181, updatedAt: '2026-07-31T13:30:00.000Z' }),
    ],
    settings: {},
    insulinPlans: [],
    metadata: {
      createdAt: '2026-07-31T12:15:00.000Z',
      updatedAt: '2026-07-31T12:15:00.000Z',
    },
  };

  const result = storage.validateBackupPayload(backup);
  assert.equal(result.error, undefined);
  assert.equal(result.data.records.length, 1);
  assert.equal(result.data.records[0].id, 'dupe');
  assert.equal(result.data.records[0].unknownFutureField, 'preserve me');
});

test('backup validation preserves meal and activity payload fields', () => {
  const { storage } = createTracker();
  const backup = {
    appIdentifier: 'lando-world:lee-lees-tracker',
    schemaVersion: 1,
    records: [
      sampleRecord({
        id: 'meal-1',
        eventType: 'meal',
        type: 'Lunch',
        bloodSugar: null,
        insulinUnits: null,
        mealCarbs: '62',
        mealDescription: 'Turkey sandwich, chips, apple',
        notes: 'Practice carb counting',
      }),
      sampleRecord({
        id: 'activity-1',
        eventType: 'activity',
        type: 'Exercise',
        bloodSugar: null,
        insulinUnits: null,
        activityDescription: 'Bike ride',
        activityDurationMinutes: '45',
        activityIntensity: 'Moderate',
      }),
    ],
    settings: {},
    insulinPlans: [],
    metadata: {
      createdAt: '2026-07-31T12:15:00.000Z',
      updatedAt: '2026-07-31T12:15:00.000Z',
    },
  };

  const result = storage.validateBackupPayload(backup);

  assert.equal(result.error, undefined);
  assert.equal(result.data.records.find((item) => item.id === 'meal-1').mealCarbs, 62);
  assert.equal(result.data.records.find((item) => item.id === 'meal-1').mealDescription, 'Turkey sandwich, chips, apple');
  assert.equal(result.data.records.find((item) => item.id === 'activity-1').activityDurationMinutes, 45);
  assert.equal(result.data.records.find((item) => item.id === 'activity-1').activityIntensity, 'Moderate');
});

test('failed stable-key writes keep the in-memory document available without clearing stored records', () => {
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({
      schemaVersion: 1,
      records: [sampleRecord()],
      settings: {},
      insulinPlans: [],
      metadata: {
        createdAt: '2026-07-31T12:15:00.000Z',
        updatedAt: '2026-07-31T12:15:00.000Z',
      },
    }),
  }, { failWritesFor: [storageKey] });
  const { storage } = createTracker({ localStorage });
  const result = storage.updateTrackerData((current) => ({
    ...current,
    records: [...current.records, sampleRecord({ id: 'unsaved-visible' })],
  }));

  assert.equal(result.ok, false);
  assert.equal(storage.createBackupDocument().records.some((record) => record.id === 'unsaved-visible'), true);
  assert.equal(JSON.parse(localStorage.getItem(storageKey)).records.length, 1);
});

test('food library normalizes user-managed foods and rejects malformed carb values', () => {
  const { storage } = createTracker();
  const helpers = storage.helpers;
  const zeroCarb = helpers.normalizeFoodLibraryItem({
    id: 'food-1',
    name: 'Mustard',
    carbs: '0',
    servingLabel: 'packet',
    favorite: true,
    createdAt: '2026-08-31T12:00:00.000Z',
  });

  assert.equal(zeroCarb.name, 'Mustard');
  assert.equal(zeroCarb.carbs, 0);
  assert.equal(zeroCarb.favorite, true);
  assert.equal(helpers.normalizeFoodLibraryItem({ name: '', carbs: 2 }), null);
  assert.equal(helpers.normalizeFoodLibraryItem({ name: 'Bad', carbs: -1 }), null);
  assert.equal(helpers.normalizeFoodLibraryItem({ name: 'Bad', carbs: 'nope' }), null);
});

test('food library search, favorites, and recents use normalized user data', () => {
  const { storage } = createTracker();
  const helpers = storage.helpers;
  const foods = [
    helpers.normalizeFoodLibraryItem({ id: 'food-1', name: 'Ketchup', carbs: 4, favorite: true, lastUsedAt: '2026-08-31T14:00:00.000Z' }),
    helpers.normalizeFoodLibraryItem({ id: 'food-2', name: 'Footlong hot dog', carbs: 24, servingLabel: 'one', lastUsedAt: '2026-08-30T14:00:00.000Z' }),
    helpers.normalizeFoodLibraryItem({ id: 'food-3', name: 'Mustard', carbs: 0, deletedAt: '2026-08-31T15:00:00.000Z' }),
  ];

  assert.deepEqual(helpers.searchFoodItems(foods, ' hot ').map((food) => food.id), ['food-2']);
  assert.deepEqual(helpers.searchFoodItems(foods, 'HOT DOG').map((food) => food.id), ['food-2']);
  assert.deepEqual(helpers.searchFoodItems(foods, ' dog ').map((food) => food.id), ['food-2']);
  assert.deepEqual(helpers.searchFoodItems(foods, 'footlong dog').map((food) => food.id), ['food-2']);
  assert.deepEqual(helpers.searchFoodItems([
    helpers.normalizeFoodLibraryItem({ id: 'food-4', name: 'Chicken Nuggets/Tenders', carbs: 15 }),
  ], 'nug').map((food) => food.id), ['food-4']);
  assert.deepEqual(helpers.searchFoodItems([
    helpers.normalizeFoodLibraryItem({ id: 'food-4', name: 'Chicken Nuggets/Tenders', carbs: 15 }),
  ], 'chicken nugget').map((food) => food.id), ['food-4']);
  assert.deepEqual(helpers.searchFoodItems(foods, '').map((food) => food.id), ['food-1', 'food-2']);
  assert.deepEqual(helpers.getRecentFoodItems(foods).map((food) => food.id), ['food-1', 'food-2']);
});

test('carb calculator merges duplicate foods and combines manual amounts', () => {
  const { storage } = createTracker();
  const helpers = storage.helpers;
  const merged = helpers.mergeCarbCalculatorRows([
    { id: 'manual-1', sourceType: 'manual', qty: '2', carbs: '5' },
    { id: 'food-row-1', sourceType: 'food', foodId: 'food-1', name: 'Ketchup', qty: '1', carbs: '4' },
  ], [
    { id: 'food-row-2', sourceType: 'food', foodId: 'food-1', name: 'Ketchup', qty: '2', carbs: '4' },
  ]);

  const foodRow = merged.find((row) => row.foodId === 'food-1');
  assert.equal(foodRow.qty, '3');
  assert.equal(helpers.calculateCarbCalculatorMealTotal(merged), 22);
});

test('saved meal totals and entry components are derived from snapshots', () => {
  const { storage } = createTracker();
  const helpers = storage.helpers;
  const rows = [
    { id: 'food-1-row', sourceType: 'food', foodId: 'food-1', name: 'Footlong hot dog', servingLabel: 'one', qty: '1', carbs: '24' },
    { id: 'food-2-row', sourceType: 'food', foodId: 'food-2', name: 'Ketchup', qty: '2', carbs: '4' },
    { id: 'manual-row', sourceType: 'manual', qty: '1', carbs: '3' },
  ];
  const components = helpers.buildMealComponentsFromCarbCalculatorRows(rows);
  const meal = helpers.normalizeSavedMeal({ id: 'meal-1', name: 'Hot Dog Meal', components });

  assert.equal(components.length, 3);
  assert.equal(components.find((item) => item.foodId === 'food-1').nameSnapshot, 'Footlong hot dog');
  assert.equal(components.find((item) => item.componentType === 'manual').carbTotal, 3);
  assert.equal(meal.totalCarbs, 35);
});

test('saved meal builder component snapshots preserve fractional quantities and manual labels', () => {
  const { storage } = createTracker();
  const helpers = storage.helpers;
  const food = helpers.normalizeFoodLibraryItem({
    id: 'builder-food',
    name: 'Builder Bread',
    carbs: 20,
    servingLabel: 'slice',
    brand: 'Kitchen',
    favorite: true,
  });
  const fractionalBread = helpers.normalizeMealComponent({
    componentType: 'food',
    foodId: food.id,
    nameSnapshot: food.name,
    emojiSnapshot: food.emoji,
    servingLabelSnapshot: food.servingLabel,
    brandSnapshot: food.brand,
    sourceTypeSnapshot: food.sourceType,
    sourceNameSnapshot: food.sourceName,
    quantity: 0.5,
    carbsPerServing: food.carbs,
  });
  const manual = helpers.normalizeMealComponent({
    componentType: 'manual',
    nameSnapshot: 'House sauce',
    carbsPerServing: 4.5,
  });
  const fallbackManual = helpers.normalizeMealComponent({ componentType: 'manual', carbsPerServing: 0 });
  const meal = helpers.normalizeSavedMeal({
    id: 'builder-meal',
    name: 'Builder Sandwich',
    components: [fractionalBread, manual],
  });

  assert.equal(fractionalBread.quantity, 0.5);
  assert.equal(fractionalBread.carbTotal, 10);
  assert.equal(fractionalBread.foodId, 'builder-food');
  assert.equal(fractionalBread.nameSnapshot, 'Builder Bread');
  assert.equal(manual.nameSnapshot, 'House sauce');
  assert.equal(manual.carbTotal, 4.5);
  assert.equal(fallbackManual.nameSnapshot, 'Manual amount');
  assert.equal(fallbackManual.carbTotal, 0);
  assert.equal(meal.totalCarbs, 14.5);
});

test('saved meals support standalone totals and optional emoji without changing legacy meal snapshots', () => {
  const { storage } = createTracker();
  const normalizeMeal = storage.helpers.normalizeSavedMeal;
  const totalOnly = normalizeMeal({ id: 'total-only', name: 'Soup and bread', emoji: '🍲', components: [], totalCarbs: 62 });
  const legacy = normalizeMeal({
    id: 'legacy-no-emoji',
    name: 'Legacy meal',
    components: [{ componentType: 'manual', nameSnapshot: 'Old manual amount', carbsPerServing: 14, carbTotal: 14 }],
  });

  assert.deepEqual(totalOnly.components, []);
  assert.equal(totalOnly.totalCarbs, 62);
  assert.equal(totalOnly.emoji, '🍲');
  assert.equal(legacy.totalCarbs, 14);
  assert.equal(legacy.emoji, '');
  assert.equal(legacy.components[0].nameSnapshot, 'Old manual amount');
});

test('tracker document preserves food library, saved meals, and historical meal components', () => {
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({
      schemaVersion: 1,
      records: [sampleRecord({
        id: 'meal-components',
        mealCarbs: 28,
        mealComponents: [
          { componentType: 'food', foodId: 'food-1', nameSnapshot: 'Original Name', quantity: 1, carbsPerServing: 24, carbTotal: 24 },
          { componentType: 'manual', nameSnapshot: 'Manual amount', carbTotal: 4 },
        ],
      })],
      foodLibrary: [{ id: 'food-1', name: 'Edited Name', carbs: 30 }],
      savedMeals: [{ id: 'meal-1', name: 'Saved', components: [{ componentType: 'food', foodId: 'food-1', nameSnapshot: 'Edited Name', quantity: 1, carbsPerServing: 30 }] }],
      settings: {},
      insulinPlans: [],
      metadata: {},
    }),
  });

  createTracker({ localStorage });
  const stored = JSON.parse(localStorage.getItem(storageKey));
  assert.equal(stored.foodLibrary[0].name, 'Edited Name');
  assert.equal(stored.savedMeals[0].totalCarbs, 30);
  assert.equal(stored.records[0].mealComponents[0].nameSnapshot, 'Original Name');
  assert.equal(stored.records[0].mealCarbs, 28);
});


test('canonical settings and tombstones survive reload with stale legacy data', () => {
  const original = createTracker().storage.loadTrackerData();
  const plan = { ...original.insulinPlans[0], insulinCarbRatioGrams: 15 };
  const deleted = sampleRecord({ deletedAt: '2026-09-07T12:00:00Z', updatedAt: '2026-09-07T12:00:00Z' });
  const localStorage = createLocalStorage({
    [storageKey]: JSON.stringify({ ...original, insulinPlans: [plan], activeInsulinPlanId: plan.id, records: [deleted] }),
    [legacyPlansKey]: JSON.stringify([{ ...plan, insulinCarbRatioGrams: 20 }]),
    [legacyRecordsKey]: JSON.stringify([{ ...deleted, deletedAt: null }]),
  });
  const data = createTracker({ localStorage }).storage.loadTrackerData();
  assert.equal(data.insulinPlans.find(item => item.id === plan.id).insulinCarbRatioGrams, 15);
  assert.ok(data.records[0].deletedAt);
});

test('record merge orders by edit revision and keeps a tombstone on equal revision', () => {
  const { storage } = createTracker();
  const deleted = sampleRecord({ deletedAt: '2026-09-07T12:00:00Z', updatedAt: '2026-09-07T12:00:00Z' });
  for (const updatedAt of ['2026-09-07T11:00:00Z', deleted.updatedAt]) {
    const merged = storage.mergeTrackerDocuments({ records: [deleted] }, { records: [{ ...deleted, deletedAt: null, updatedAt }] });
    assert.ok(merged.records[0].deletedAt);
  }
});


test('an explicitly saved bedtime value of 15 is never automatically rewritten', () => {
  const original = createTracker().storage.loadTrackerData();
  const plan = { ...original.insulinPlans[0], bedtimeBaseUnits: 15, bedtimeBaseUnitsMigratedTo17: false, insulinCarbRatioGrams: 15 };
  const localStorage = createLocalStorage({ [storageKey]: JSON.stringify({ ...original, insulinPlans: [plan], activeInsulinPlanId: plan.id }) });
  const loaded = createTracker({ localStorage }).storage.loadTrackerData();
  assert.equal(loaded.insulinPlans[0].bedtimeBaseUnits, 15);
  assert.equal(loaded.insulinPlans[0].insulinCarbRatioGrams, 15);
});

test('Issue 13 Today and History carb coverage use saved raw component', () => {
  const { reports } = createTracker();
  const base = sampleRecord({ eventType: 'check-insulin', mealCarbs: 36, rawCarbDose: 3,
    suggestedCarbDoseUnits: 9, suggestedTotalUnits: 8, administeredInsulinUnits: 7,
    suggestedBaseUnits: 4, suggestedCorrectionUnits: 2, temporaryEatingAdjustmentUnits: 0.5,
    temporaryEatingAdjustmentApplied: true, insulinCarbRatioGrams: 15,
    insulinPlanSnapshot: { insulinCarbRatioGrams: 15 } });
  const original = JSON.stringify(base);
  const today = reports.renderTimelineItem(base);
  // Today shows the saved raw component once, as Carb coverage, plus the
  // ratio saved on the entry itself. History keeps the previous wording.
  assert.match(today, /Carb coverage: <span[^>]*>3<\/span> units/);
  assert.match(today, /Insulin-to-carb ratio: <span[^>]*>1<\/span> unit per <span[^>]*>15<\/span> g carbs/);
  assert.doesNotMatch(today, /Suggested carb coverage/);
  assert.match(reports.renderHistoryRecord(base), /Suggested carb coverage: <span[^>]*>3<\/span> units/);
  assert.equal(JSON.stringify(base), original);
  for (const type of ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks']) {
    assert.match(reports.renderTimelineItem({ ...base, type }), /Carb coverage:/);
  }
  for (const patch of [{ type: 'Correction' }, { type: 'Bedtime' }, { eventType: 'meal' }]) {
    assert.doesNotMatch(reports.renderTimelineItem({ ...base, ...patch }), /Carb coverage/);
  }
  // A recorded zero carb dose stays visible, distinct from a missing value.
  assert.match(reports.renderTimelineItem({ ...base, mealCarbs: 0, rawCarbDose: 0 }), /Carb coverage: <span[^>]*>0<\/span> units/);
  for (const rawCarbDose of [null, undefined, NaN, -1]) {
    assert.match(reports.renderTimelineItem({ ...base, rawCarbDose, suggestedCarbDoseUnits: null }), /Carb coverage: unavailable/);
  }
  assert.match(reports.renderTimelineItem({ ...base, mealCarbs: 20, rawCarbDose: 20 / 12 }), /Carb coverage: ≈ <span[^>]*>1.67<\/span> units/);
  assert.match(reports.renderTimelineItem({ ...base, rawCarbDose: 0 }), /Carb coverage: <span[^>]*>0<\/span> units/);
});

test('Issue 13 food rows preserve saved contributions, quantity, decimals, manual foods and meal snapshots', () => {
  const { reports, storage } = createTracker();
  const components = [
    { componentType: 'food', foodId: 'my-food', nameSnapshot: 'Saved My Food', emojiSnapshot: '🥪', quantity: 2, carbsPerServing: 23, carbTotal: 46, sourceTypeSnapshot: 'user' },
    { componentType: 'manual', nameSnapshot: 'Sports Drink', carbTotal: 18 },
    { componentType: 'food', nameSnapshot: 'Decimal food', quantity: 1, carbsPerServing: 7.25, carbTotal: 7.25 },
    { componentType: 'food', nameSnapshot: 'Lean Beef Jerky', quantity: 1, carbsPerServing: 0, carbTotal: 0 },
    { componentType: 'manual', nameSnapshot: 'Saved standalone meal', carbTotal: 12.4999999997 },
  ];
  const record = sampleRecord({ eventType: 'check-insulin', mealCarbs: 83.75, rawCarbDose: 83.75 / 12, mealComponents: components });
  storage.updateTrackerData(doc => ({ ...doc, foodLibrary: [{ id: 'my-food', name: 'Changed My Food', carbs: 1 }], savedMeals: [{ id: 'changed-meal', name: 'Changed Meal', totalCarbs: 1 }] }));
  const before = JSON.stringify(record);
  const html = reports.renderTimelineItem(record);
  assert.equal((html.match(/class="lee_lee_diabetes_food_contribution"/g) || []).length, 5);
  for (const [name, value] of [['Saved My Food', 46], ['Sports Drink', 18], ['Decimal food', 7.25], ['Lean Beef Jerky', 0], ['Saved standalone meal', 12.5]]) {
    assert.ok(html.includes(`${name} · <span class="lee_lee_diabetes_numeric">${value}</span> g`));
  }
  assert.doesNotMatch(html, /Changed My Food|Changed Meal|12\.499999/);
  assert.match(html, /Carb coverage:/);
  assert.equal(JSON.stringify(record), before);
  assert.doesNotMatch(reports.renderHistoryRecord(record), /food_contribution/);
  assert.equal(components.reduce((sum, c) => sum + c.carbTotal, 0).toFixed(2), record.mealCarbs.toFixed(2));
});

test('Issue 13 food fallback uses only complete entry-local snapshots and never repairs totals', () => {
  const { reports } = createTracker();
  const record = sampleRecord({ eventType: 'check-insulin', mealCarbs: 999, rawCarbDose: null, mealComponents: [
    { nameSnapshot: 'Two servings', quantity: 2, carbsPerServing: 23 },
    { nameSnapshot: 'Missing amount', foodId: 'library-reference' },
    { nameSnapshot: '<unsafe>', carbTotal: 7.25 },
    { nameSnapshot: 'Missing quantity', carbsPerServing: 8 },
  ] });
  const html = reports.renderTimelineItem(record);
  assert.match(html, /Two servings · <span[^>]*>46<\/span> g/);
  assert.match(html, /Missing amount · Carbs unavailable/);
  assert.match(html, /Missing quantity · Carbs unavailable/);
  assert.match(html, /&lt;unsafe&gt; · <span[^>]*>7.25<\/span> g/);
  assert.match(html, /Carbs: <span[^>]*>999<\/span> g/);
  assert.doesNotMatch(reports.renderTimelineItem({ ...record, mealComponents: [] }), /food_contributions|Unknown food/);
  assert.match(reports.renderTimelineItem({ ...record, mealCarbs: 0, mealComponents: [{ nameSnapshot: 'Zero food', carbTotal: 0 }] }), /Zero food · <span[^>]*>0<\/span> g/);
});

test('Issue 13 legacy saved foods retain direct/serving semantics without library lookup', () => {
  const { reports } = createTracker();
  const html = reports.renderTimelineItem(sampleRecord({ eventType: 'check-insulin', mealCarbs: 33, foods: [
    { name: 'Legacy servings', inputMode: 'servings', servings: 2, carbsPerServing: 7.5 },
    { name: 'Legacy direct', directCarbs: 18 },
    { name: 'Legacy missing', savedFoodId: 'not-looked-up' },
  ] }));
  assert.match(html, /Legacy servings · <span[^>]*>15<\/span> g/);
  assert.match(html, /Legacy direct · <span[^>]*>18<\/span> g/);
  assert.match(html, /Legacy missing · Carbs unavailable/);
});

test('Issue 13 Today labels saved actual insulin as given, including zero and decimals', () => {
  const { reports } = createTracker();
  for (const value of [0, 0.5, 8.5, 11.5]) {
    const record = sampleRecord({ eventType: 'check-insulin', mealCarbs: 142, rawCarbDose: 142 / 12,
      administeredInsulinUnits: value, insulinUnits: 99, suggestedTotalUnits: 12 });
    const html = reports.renderTimelineItem(record);
    assert.match(html, new RegExp(`<span class="lee_lee_diabetes_entry_given">Insulin given: <span class="lee_lee_diabetes_numeric">${String(value).replace('.', '\\.')}<\\/span> units<\\/span>`));
    assert.match(html, /Carb coverage: ≈ <span[^>]*>11.83<\/span> units/);
    assert.doesNotMatch(reports.renderHistoryRecord(record), /Insulin given:/);
  }
  const fallback = reports.renderTimelineItem(sampleRecord({ eventType: 'check-insulin', bloodSugar: null, mealCarbs: null, administeredInsulinUnits: 1 }));
  assert.match(fallback, /Insulin given: <span[^>]*>1<\/span> unit/);
});
