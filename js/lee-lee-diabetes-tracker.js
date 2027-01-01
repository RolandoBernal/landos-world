(() => {
  const TRACKER_STORAGE_KEY = 'lando-world:lee-lees-tracker:v1';
  const FOOD_LIBRARY_DRAFT_STORAGE_KEY = `${TRACKER_STORAGE_KEY}:food-library-draft:v1`;
  const TRACKER_SCHEMA_VERSION = 1;
  const PRE_IMPORT_BACKUP_PREFIX = `${TRACKER_STORAGE_KEY}:pre-import-backup:`;
  const SHARED_SYNC_MIGRATION_KEY = `${TRACKER_STORAGE_KEY}:shared-sync-migration:v1`;
  const SHARED_SYNC_MIGRATION_VERSION = 1;
  const MIN_MIGRATION_PROGRESS_MS = 450;
  const MIGRATION_MAX_RETRIES = 3;
  const MIGRATION_RETRY_BASE_MS = 600;
  const PRE_REBRAND_KEY_PREFIX = ['le', 'vi'].join('');
  const LEGACY_RECORD_STORAGE_KEYS = [
    `${PRE_REBRAND_KEY_PREFIX}_diabetes_records_v1`,
    'lee-lees-tracker',
    'leeLeesTracker',
    `${PRE_REBRAND_KEY_PREFIX}-diabetes-tracker`,
    'diabetes-tracker',
    'tracker-records',
    'glucose-records',
  ];
  const LEGACY_PLAN_STORAGE_KEYS = [
    `${PRE_REBRAND_KEY_PREFIX}_diabetes_insulin_plans_v1`,
  ];
  const EVENT_TYPE_DEFINITIONS = Object.freeze([
    { type: 'check-insulin', label: 'Check / Insulin', fields: ['bloodSugar', 'insulinUnits', 'notes'], defaultContext: 'Breakfast' },
    { type: 'meal', label: 'Meal / Carbs', fields: ['carbs', 'mealDescription', 'notes'], defaultContext: 'Breakfast' },
    { type: 'activity', label: 'Activity / Exercise', fields: ['activityDescription', 'activityDurationMinutes', 'activityIntensity', 'notes'], defaultContext: 'Exercise' },
    { type: 'note', label: 'Note', fields: ['notes'], defaultContext: 'Other' },
  ]);
  const EVENT_TYPE_CONFIG = Object.freeze(Object.fromEntries(
    EVENT_TYPE_DEFINITIONS.map((definition) => [definition.type, Object.freeze({ ...definition, fields: Object.freeze([...definition.fields]) })]),
  ));
  const MEAL_CONTEXT_TYPES = Object.freeze(['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Other']);
  const ACTIVE_CHECK_CONTEXT_TYPES = Object.freeze(['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Bedtime', 'Correction', 'Low Glucose']);
  const CHECK_CONTEXT_TYPES = Object.freeze(['Breakfast', 'Lunch', 'Dinner', 'Bedtime', '2 AM', 'Correction', 'Snacks', 'Snack', 'Other', 'Low Glucose']);
  const SINGLE_USE_CHECK_CONTEXT_TYPES = Object.freeze(['Breakfast', 'Lunch', 'Dinner', 'Bedtime']);
  const ACTIVITY_CONTEXT_TYPES = Object.freeze(['Exercise', 'Other']);
  const NOTE_CONTEXT_TYPES = Object.freeze(['Other', 'Breakfast', 'Lunch', 'Dinner', 'Bedtime', '2 AM', 'Correction', 'Snack', 'Exercise']);
  const ACTIVITY_INTENSITY_OPTIONS = Object.freeze(['Easy', 'Moderate', 'Hard']);
  const ENTRY_TYPE_DEFINITIONS = Object.freeze([
    { type: 'Breakfast', label: 'Breakfast', clinicalLogPrimary: true, mealGuidance: true, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Lunch', label: 'Lunch', clinicalLogPrimary: true, mealGuidance: true, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Dinner', label: 'Dinner', clinicalLogPrimary: true, mealGuidance: true, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Bedtime', label: 'Bedtime', clinicalLogPrimary: true, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: '2 AM', label: '2 AM', clinicalLogPrimary: true, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Correction', label: 'Correction', clinicalLogPrimary: false, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Snacks', label: 'Snacks', clinicalLogPrimary: false, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Snack', label: 'Snack', clinicalLogPrimary: false, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Exercise', label: 'Exercise', clinicalLogPrimary: false, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Other', label: 'Other', clinicalLogPrimary: false, mealGuidance: false, fields: ['bloodSugar', 'insulinUnits', 'notes'] },
    { type: 'Low Glucose', label: 'Low Glucose', insulinApplicable: false, clinicalLogPrimary: false, mealGuidance: false, fields: ['bloodSugar', 'carbs', 'notes'] },
  ]);
  const ENTRY_TYPE_CONFIG = Object.freeze(Object.fromEntries(
    ENTRY_TYPE_DEFINITIONS.map((definition) => [definition.type, Object.freeze({ ...definition, fields: Object.freeze([...definition.fields]) })]),
  ));
  const PRIMARY_TYPES = ENTRY_TYPE_DEFINITIONS.filter((definition) => definition.clinicalLogPrimary).map((definition) => definition.type);
  const EXTRA_TYPES = ENTRY_TYPE_DEFINITIONS.map((definition) => definition.type);
  const MEAL_TYPES = ENTRY_TYPE_DEFINITIONS.filter((definition) => definition.mealGuidance).map((definition) => definition.type);
  const DEFAULT_ENTRY_TYPE = EXTRA_TYPES[0];
  const DEFAULT_EVENT_TYPE = EVENT_TYPE_DEFINITIONS[0].type;
  const LOW_GLUCOSE_INSULIN_FIELDS = Object.freeze([
    'insulinUnits', 'administeredInsulinUnits', 'suggestedBaseUnits', 'suggestedCorrectionUnits',
    'suggestedTotalUnits', 'suggestedCarbDoseUnits', 'carbDoseUnits', 'roundedCarbDose',
    'rawCarbDose', 'rawAggregateDose', 'roundedBaseDose', 'temporaryEatingAdjustmentUnits',
    'insulinPlanId', 'insulinPlanSnapshot', 'insulinCarbRatioGrams', 'doseIncrementUnits',
    'minimumAllowableDoseUnits', 'doseRoundingMode', 'calculationAudit',
  ]);

  const TRACKER_NAV_ITEMS = Object.freeze([
    ['today', 'Today'],
    ['history', 'History'],
    ['open-standalone-carb-calculator', 'Carb Calc'],
    ['reports', 'Reports'],
    ['foods', 'Foods'],
  ]);
  // Limited mode (offline-calculator): Carb Calculator + Foods only.
  const LIMITED_NAV_ITEMS = Object.freeze([
    ['open-standalone-carb-calculator', 'Carb Calc'],
    ['foods', 'Foods'],
    ['limited-sign-in', 'Sign in'],
  ]);
  // The complete set of click actions reachable without a usable session.
  // Everything else — records, history, reports, settings, plans, sensor,
  // entry editor, plan-based dose math, Log Entry, Use-total — stays locked.
  // The only Limited Mode calculation is manual carb-coverage division from
  // a ratio typed during that episode; it needs no click action.
  const LIMITED_ACTIONS = new Set([
    'toggle-add-menu',
    'open-standalone-carb-calculator', 'clear-standalone-carb-calculator', 'close-carb-calculator',
    'increase-carb-calculator-quantity', 'decrease-carb-calculator-quantity', 'remove-carb-calculator-row',
    'open-carb-calculator-item-editor', 'edit-carb-calculator-row',
    'cancel-carb-calculator-item-editor', 'save-carb-calculator-item-editor',
    'carb-search-shortcut', 'add-food-to-carb-calculator', 'add-saved-meal-to-carb-calculator',
    'open-carb-food-editor', 'cancel-carb-food-editor', 'save-carb-food-editor',
    'open-carb-meal-editor', 'cancel-carb-meal-editor', 'save-carb-meal-editor',
    'foods', 'food-library-collection', 'food-library-show-more', 'food-library-top',
    'open-food-library-editor', 'cancel-food-library-editor', 'edit-food-library-item',
    'save-food-library-item', 'delete-food-library-item', 'toggle-food-favorite',
    'open-saved-meal-builder', 'edit-saved-meal', 'cancel-saved-meal-builder', 'save-saved-meal-builder',
    'open-meal-builder-food-picker', 'return-to-saved-meal-builder', 'select-meal-builder-food',
    'remove-meal-builder-component', 'toggle-saved-meal-favorite', 'delete-saved-meal',
    'retry-save',
  ]);
  const FOOD_LIBRARY_TABS = Object.freeze([
    ['favorites', 'Favorites'],
    ['recent', 'Recent'],
    ['foods', 'My Foods'],
    ['meals', 'My Meals'],
  ]);
  const LLT_STARTER_FOODS_VERSION = 4;
  const LLT_STARTER_FOOD_SOURCE = 'reference';
  const LLT_STARTER_FOOD_SOURCE_TYPES = Object.freeze(['reference', 'verified-label', 'manufacturer']);
  const LLT_STARTER_FOODS_CREATED_AT = '2026-09-16T00:00:00.000Z';
  const LLT_STARTER_FOODS = Object.freeze([
    {"id":"starter-banana-medium","name":"Banana","emoji":"🍌","servingLabel":"1 medium (118 g)","carbs":27,"category":"fruit","sourceType":"reference","sourceName":"USDA SNAP-Ed","sourceUrl":"https://snaped.fns.usda.gov/seasonal-produce-guide/bananas","verificationNote":"Generic USDA reference; actual size varies."},
    {"id":"starter-apple-medium","name":"Apple","emoji":"🍎","servingLabel":"1 medium (182 g)","carbs":25,"category":"fruit","sourceType":"reference","sourceName":"USDA SNAP-Ed","sourceUrl":"https://snaped.fns.usda.gov/resources/nutrition-education-materials/seasonal-produce-guide/apples","verificationNote":"Generic USDA reference; actual size varies."},
    {"id":"starter-milk-cup","name":"Milk","emoji":"🥛","servingLabel":"1 cup","carbs":12,"category":"dairy","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"CDC reference for nonfat, 1%, 2%, or whole milk; flavored milk can differ."},
    {"id":"starter-oatmeal-half-cup","name":"Oatmeal","emoji":"🥣","servingLabel":"1/2 cup cooked","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Plain cooked oatmeal reference; flavored packets vary."},
    {"id":"starter-white-rice-third-cup","name":"White Rice","emoji":"🍚","servingLabel":"1/3 cup cooked","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic cooked rice reference."},
    {"id":"starter-pasta-third-cup","name":"Pasta","emoji":"🍝","servingLabel":"1/3 cup cooked","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic cooked pasta reference; sauce not included."},
    {"id":"starter-corn-half-cup","name":"Corn","emoji":"🌽","servingLabel":"1/2 cup cooked","carbs":15,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference."},
    {"id":"starter-mashed-potato-half-cup","name":"Mashed Potatoes","emoji":"🥔","servingLabel":"1/2 cup","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference."},
    {"id":"starter-popcorn-three-cups","name":"Popcorn","emoji":"🍿","servingLabel":"3 cups popped","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; coatings and flavors may change carbs."},
    {"id":"starter-pretzels","name":"Pretzels","emoji":"🥨","servingLabel":"3/4 oz","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package serving."},
    {"id":"starter-potato-tortilla-chips","name":"Potato / Tortilla Chips","emoji":"🥔","servingLabel":"about 13 chips (1 oz)","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; brand and chip size vary."},
    {"id":"starter-graham-crackers","name":"Graham Crackers","emoji":"🍪","servingLabel":"3 squares (2.5-inch)","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference."},
    {"id":"starter-chicken-nuggets-six","name":"Chicken Nuggets / Tenders","emoji":"🍗","servingLabel":"6 pieces (about 3.5 oz)","carbs":15,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; restaurant and frozen brands vary significantly."},
    {"id":"starter-hamburger","name":"Hamburger with Bun","emoji":"🍔","servingLabel":"1 regular burger (about 3.5 oz total)","carbs":30,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; condiments and restaurant sizes vary."},
    {"id":"starter-grilled-chicken-sandwich","name":"Grilled Chicken Sandwich","emoji":"🥪","servingLabel":"1 sandwich (about 7.5 oz)","carbs":45,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; restaurant products vary."},
    {"id":"starter-french-fries-medium","name":"French Fries","emoji":"🍟","servingLabel":"1 medium order (about 5 oz)","carbs":45,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; restaurant portions vary."},
    {"id":"starter-thin-crust-pizza","name":"Thin-Crust Pizza","emoji":"🍕","servingLabel":"1/4 of a 12-inch pizza (5 oz)","carbs":30,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; crust, restaurant, and toppings vary."},
    {"id":"starter-beef-bean-burrito","name":"Beef & Bean Burrito","emoji":"🌯","servingLabel":"1 burrito (5 oz)","carbs":45,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; restaurant and frozen products vary."},
    {"id":"starter-ice-cream-half-cup","name":"Ice Cream","emoji":"🍨","servingLabel":"1/2 cup","carbs":15,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic regular ice cream reference; verify brand label."},
    {"id":"starter-sandwich-cookies-two","name":"Sandwich Cookies","emoji":"🍪","servingLabel":"2 small cookies (about 3/4 oz)","carbs":15,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; branded cookies vary."},
    {"id":"starter-cupcake-small","name":"Frosted Cupcake","emoji":"🧁","servingLabel":"1 small (about 1.75 oz)","carbs":30,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference."},
    {"id":"starter-glazed-donut","name":"Glazed Doughnut","emoji":"🍩","servingLabel":"1 doughnut (3.75-inch)","carbs":30,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic yeast-type glazed doughnut reference."},
    {"id":"starter-yellow-mustard-tbsp","name":"Yellow Mustard","emoji":"🟡","servingLabel":"1 tablespoon","carbs":1,"category":"condiment","sourceType":"reference","sourceName":"CDC Carb Counting sample menu","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carb-counting-manage-blood-sugar.html","verificationNote":"CDC sample-menu reference; exact brand values can differ."},
    {"id":"starter2-bagel-quarter","name":"Bagel","emoji":"🥯","servingLabel":"1/4 large bagel (1 oz)","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-biscuit","name":"Biscuit","emoji":"🫓","servingLabel":"1 biscuit (2.5 inches across)","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-cornbread","name":"Cornbread","emoji":"🌽","servingLabel":"1.75-inch cube (1.5 oz)","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-english-muffin-half","name":"English Muffin","emoji":"🍞","servingLabel":"1/2 muffin","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-bun-half","name":"Hot Dog / Hamburger Bun","emoji":"🌭","servingLabel":"1/2 bun (0.75 oz)","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-naan-roti","name":"Naan / Chapati / Roti","emoji":"🫓","servingLabel":"1 oz","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-pancake","name":"Pancake","emoji":"🥞","servingLabel":"1 pancake (4 inches across)","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-pita-half","name":"Pita Bread","emoji":"🫓","servingLabel":"1/2 pita (6 inches across)","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-corn-tortilla","name":"Corn Tortilla","emoji":"🌮","servingLabel":"1 small tortilla (6 inches across)","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-flour-tortilla","name":"Flour Tortilla","emoji":"🌯","servingLabel":"1 small tortilla (6 inches across)","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-waffle","name":"Waffle","emoji":"🧇","servingLabel":"1 waffle (4-inch square or round)","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-granola-cereal","name":"Granola Cereal","emoji":"🥣","servingLabel":"1/4 cup","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-bran-cereal","name":"Bran Cereal","emoji":"🥣","servingLabel":"1/2 cup","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-shredded-wheat","name":"Shredded Wheat","emoji":"🥣","servingLabel":"1/2 cup","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-unsweetened-cereal","name":"Unsweetened Cereal","emoji":"🥣","servingLabel":"3/4 cup","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-grits","name":"Grits","emoji":"🥣","servingLabel":"1/2 cup cooked","carbs":15,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-brown-rice-third-cup","name":"Brown Rice","emoji":"🍚","servingLabel":"1/3 cup cooked","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-quinoa-third-cup","name":"Quinoa","emoji":"🍚","servingLabel":"1/3 cup cooked","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-couscous-third-cup","name":"Couscous","emoji":"🍚","servingLabel":"1/3 cup cooked","carbs":15,"category":"grain","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-green-peas-half-cup","name":"Green Peas","emoji":"🫛","servingLabel":"1/2 cup cooked","carbs":15,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-marinara-half-cup","name":"Marinara / Pasta Sauce","emoji":"🍅","servingLabel":"1/2 cup","carbs":15,"category":"condiment","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic sauce reference; added sugar and brand recipes can change carbs."},
    {"id":"starter2-baked-potato","name":"Baked Potato","emoji":"🥔","servingLabel":"1/4 large potato (3 oz)","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-sweet-potato-half-cup","name":"Sweet Potato / Yam","emoji":"🍠","servingLabel":"1/2 cup cooked (3.5 oz)","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-winter-squash-cup","name":"Butternut / Winter Squash","emoji":"🎃","servingLabel":"1 cup cooked","carbs":15,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-broccoli-half-cup","name":"Broccoli","emoji":"🥦","servingLabel":"1/2 cup cooked","carbs":5,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"CDC non-starchy vegetable serving reference."},
    {"id":"starter2-carrots-half-cup","name":"Carrots","emoji":"🥕","servingLabel":"1/2 cup cooked","carbs":5,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"CDC non-starchy vegetable serving reference."},
    {"id":"starter2-zucchini-half-cup","name":"Zucchini","emoji":"🥒","servingLabel":"1/2 cup cooked","carbs":5,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"CDC non-starchy vegetable serving reference."},
    {"id":"starter2-peppers-half-cup","name":"Bell Peppers","emoji":"🫑","servingLabel":"1/2 cup cooked","carbs":5,"category":"vegetable","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"CDC non-starchy vegetable serving reference."},
    {"id":"starter2-animal-crackers","name":"Animal Crackers","emoji":"🍪","servingLabel":"8 crackers","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-saltines","name":"Saltine Crackers","emoji":"🧂","servingLabel":"6 crackers","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-rice-cakes","name":"Rice Cakes","emoji":"🍘","servingLabel":"2 cakes (4 inches across)","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-granola-bar","name":"Granola / Snack Bar","emoji":"🍫","servingLabel":"1 bar (0.75 oz)","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; packaged bars vary widely, so use the label when available."},
    {"id":"starter2-baked-chips","name":"Baked Chips","emoji":"🥔","servingLabel":"about 8 chips (0.75 oz)","carbs":15,"category":"snack","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-baked-beans-third-cup","name":"Baked Beans","emoji":"🫘","servingLabel":"1/3 cup","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-black-beans-half-cup","name":"Black Beans","emoji":"🫘","servingLabel":"1/2 cup cooked or canned, drained","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-chickpeas-half-cup","name":"Chickpeas / Garbanzo Beans","emoji":"🫘","servingLabel":"1/2 cup cooked or canned, drained","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-pinto-beans-half-cup","name":"Pinto Beans","emoji":"🫘","servingLabel":"1/2 cup cooked or canned, drained","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-lentils-half-cup","name":"Lentils","emoji":"🫘","servingLabel":"1/2 cup cooked","carbs":15,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-applesauce-half-cup","name":"Unsweetened Applesauce","emoji":"🍎","servingLabel":"1/2 cup","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-blueberries-three-quarter-cup","name":"Blueberries","emoji":"🫐","servingLabel":"3/4 cup","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-dried-fruit-two-tbsp","name":"Dried Fruit / Raisins","emoji":"🍇","servingLabel":"2 tablespoons","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-canned-fruit-half-cup","name":"Canned Fruit","emoji":"🍑","servingLabel":"1/2 cup","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; syrup/juice packing can affect exact carbs."},
    {"id":"starter2-orange-medium","name":"Orange","emoji":"🍊","servingLabel":"1 medium fruit (about 6 oz)","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-pear-medium","name":"Pear","emoji":"🍐","servingLabel":"1 medium fruit (about 6 oz)","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-tangerine-medium","name":"Tangerine","emoji":"🍊","servingLabel":"1 medium fruit (about 6 oz)","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-fruit-juice-half-cup","name":"100% Fruit Juice","emoji":"🧃","servingLabel":"1/2 cup","carbs":15,"category":"drink","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"CDC reference for unsweetened fruit juice; check the label for specific juice products."},
    {"id":"starter2-grapes-seventeen","name":"Grapes","emoji":"🍇","servingLabel":"17 small grapes (3 oz)","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-melon-cup","name":"Melon","emoji":"🍈","servingLabel":"1 cup diced","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-strawberries-one-quarter-cup","name":"Strawberries","emoji":"🍓","servingLabel":"1.25 cups whole","carbs":15,"category":"fruit","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-yogurt-two-thirds-cup","name":"Yogurt","emoji":"🥣","servingLabel":"2/3 cup (6 oz)","carbs":12,"category":"dairy","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Yogurt carb content varies significantly; check the Nutrition Facts label when available."},
    {"id":"starter2-greek-yogurt-six-oz","name":"Plain Fat-Free Greek Yogurt","emoji":"🥣","servingLabel":"6 oz","carbs":7,"category":"dairy","sourceType":"reference","sourceName":"CDC Carb Counting sample menu","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carb-counting-manage-blood-sugar.html","verificationNote":"CDC sample-menu reference; brands can vary."},
    {"id":"starter2-string-cheese-stick","name":"String Cheese","emoji":"🧀","servingLabel":"1 stick","carbs":1,"category":"dairy","sourceType":"reference","sourceName":"CDC Carb Counting sample menu","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carb-counting-manage-blood-sugar.html","verificationNote":"CDC sample-menu reference; check brand label."},
    {"id":"starter2-swiss-cheese-slice","name":"Swiss Cheese","emoji":"🧀","servingLabel":"1 slice","carbs":1,"category":"dairy","sourceType":"reference","sourceName":"CDC Carb Counting sample menu","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carb-counting-manage-blood-sugar.html","verificationNote":"CDC sample-menu reference; check brand label."},
    {"id":"starter2-brownie-small","name":"Brownie","emoji":"🍫","servingLabel":"1 small unfrosted piece (about 1 oz)","carbs":15,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-cake-unfrosted","name":"Unfrosted Cake","emoji":"🍰","servingLabel":"1 piece (2-inch square, about 1 oz)","carbs":15,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-sugar-free-pudding-half-cup","name":"Sugar-Free Pudding","emoji":"🍮","servingLabel":"1/2 cup","carbs":15,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-chocolate-candy","name":"Chocolate Candy","emoji":"🍫","servingLabel":"1.75 oz","carbs":30,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-fruit-pie-slice","name":"Fruit Pie","emoji":"🥧","servingLabel":"1/6 of an 8-inch pie","carbs":45,"category":"dessert","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-soup-cup","name":"Soup","emoji":"🍲","servingLabel":"1 cup (8 oz)","carbs":15,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic tomato/cream/broth-type soup reference; recipes and brands vary."},
    {"id":"starter2-stew-cup","name":"Stew","emoji":"🍲","servingLabel":"1 cup (8 oz)","carbs":15,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic meat-and-vegetable stew reference; recipes vary."},
    {"id":"starter2-mac-cheese-cup","name":"Macaroni & Cheese","emoji":"🧀","servingLabel":"1 cup (8 oz)","carbs":30,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-lasagna-cup","name":"Lasagna","emoji":"🍝","servingLabel":"1 cup (8 oz)","carbs":30,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-chili-beans-cup","name":"Chili with Beans","emoji":"🌶️","servingLabel":"1 cup (8 oz)","carbs":30,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-potato-salad-half-cup","name":"Potato Salad","emoji":"🥔","servingLabel":"1/2 cup","carbs":30,"category":"side","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-fried-chicken-breast","name":"Breaded Fried Chicken Breast","emoji":"🍗","servingLabel":"1 breast (about 7 oz with bone/skin)","carbs":15,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-egg-roll","name":"Meat Egg Roll","emoji":"🥟","servingLabel":"1 egg roll (about 3 oz)","carbs":15,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-crispy-taco","name":"Crispy Taco with Meat & Cheese","emoji":"🌮","servingLabel":"1 small taco (about 3 oz)","carbs":15,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-breakfast-sandwich","name":"Breakfast Sandwich","emoji":"🥪","servingLabel":"1 biscuit or English-muffin sandwich","carbs":30,"category":"breakfast","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-lo-mein-cup","name":"Lo Mein / Chow Mein","emoji":"🍜","servingLabel":"1 cup","carbs":30,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter2-submarine-sandwich","name":"6-Inch Sub Sandwich","emoji":"🥪","servingLabel":"1 6-inch sub","carbs":45,"category":"meal","sourceType":"reference","sourceName":"CDC Carb Choices","sourceUrl":"https://www.cdc.gov/diabetes/healthy-eating/carbohydrate-lists-starchy-foods.html","verificationNote":"Generic reference; verify package/restaurant label when available."},
    {"id":"starter3-pbj-sandwich","name":"PB&J Sandwich","emoji":"🥪","servingLabel":"1 sandwich","carbs":45,"category":"meal","sourceType":"reference","sourceName":"USDA","sourceUrl":"https://fdc.nal.usda.gov/fdc-app.html#/food-details/2707555/nutrients","verificationNote":"Generic estimate for a typical peanut butter and jelly sandwich; bread, peanut butter, jelly, brands, and amounts can significantly change total carbs. Verify ingredient labels when available."},
    {"id":"starter3-chocolate-milk-cup","name":"Chocolate Milk","emoji":"🥛","servingLabel":"1 cup (8 fl oz)","carbs":26,"category":"dairy","sourceType":"reference","sourceName":"USDA","sourceUrl":"https://fdc.nal.usda.gov/fdc-app.html#/food-details/170879/nutrients","verificationNote":"Generic commercial chocolate-milk reference; formulations vary by brand. Verify the Nutrition Facts label when available."},
    {"id":"starter3-natures-bakery-fig-bar-twin-pack","name":"Nature's Bakery Fig Bar","emoji":"🧁","servingLabel":"1 package / twin pack (57 g)","carbs":38,"category":"snack","sourceType":"verified-label","sourceName":"Nature's Bakery","sourceUrl":"https://naturesbakery.com/collections/whole-wheat-fig-bars/products/strawberry","verificationNote":"38 g Total Carbohydrate per 57 g twin-pack package (2 bars). Verify the package label if the product formulation changes."},
    {"id":"starter-mini-powdered-donuts","name":"Mini-Powdered Donuts","emoji":"🍩","servingLabel":"3 donuts (53 g)","carbs":30,"category":"sweet snacks","sourceType":"manufacturer","sourceName":"Hostess Brands","sourceUrl":"https://www.hostesscakes.com/everyday-snacks/donettes-powdered","verificationNote":"Based on Hostess Donettes Powdered retail nutrition facts."},
    {"id":"starter-strawberries-1lb","name":"Strawberries","emoji":"🍓","servingLabel":"1 lb (454 g)","carbs":35,"category":"fruit","sourceType":"reference","sourceName":"USDA SNAP-Ed","sourceUrl":"https://snaped.fns.usda.gov/resources/nutrition-education-materials/seasonal-produce-guide/strawberries","verificationNote":"Total carbohydrate value for a full pound raw."},
    {"id":"starter-st-louis-bbq-ribs","name":"St. Louis-style BBQ ribs","emoji":"🍖","servingLabel":"4 pieces (with sauce)","carbs":24,"category":"meat","sourceType":"reference","sourceName":"Carb Manager / Famous Dave's","sourceUrl":"https://www.carbmanager.com/food-detail/md:95fd6f98b2494dfc4f2ea56b0b11e648/award-winning-st-louis-style-ribs-regular-4-bones","verificationNote":"Midpoint estimate (24g) used; actual carbs depend entirely on BBQ sauce brand and coating density."},
    {"id":"starter-hot-dog-bun","name":"Hot Dog (w/bun)","emoji":"🌭","servingLabel":"1 standard beef hot dog + white bun","carbs":24,"category":"mixed meals","sourceType":"reference","sourceName":"USDA Data via Verywell Fit","sourceUrl":"https://www.verywellfit.com/hot-dog-nutrition-facts-4135155","verificationNote":"Combines a standard retail beef frank and a white commercial hot dog bun."},
    {"id":"starter-honey-nut-cheerios","name":"Honey Nut Cheerios","emoji":"🥣","servingLabel":"1 cup (36 g)","carbs":30,"category":"cereal","sourceType":"manufacturer","sourceName":"General Mills","sourceUrl":"https://www.cheerios.com/products/honey-nut-cheerios","verificationNote":"Official product labeling for a standard 1-cup dry serving."},
    {"id":"starter-fairlife-milk","name":"Fairlife Milk","emoji":"🥛","servingLabel":"1 cup (240 ml)","carbs":6,"category":"dairy","sourceType":"manufacturer","sourceName":"Fairlife Official","sourceUrl":"https://fairlife.com/ultra-filtered-milk/whole-milk/","verificationNote":"Applies across whole, 2%, and skim ultra-filtered varieties due to filtration."},
    {"id":"starter-chobani-vanilla-greek-yogurt","name":"Chobani Vanilla Greek Yogurt","emoji":"🍦","servingLabel":"1 container (5.3 oz / 150 g)","carbs":15,"category":"dairy","sourceType":"manufacturer","sourceName":"Chobani","sourceUrl":"https://origin-ncm.chobani.com/products/yogurt/greek/vanilla-large-size-tub","verificationNote":"Standard single-serve cup retail data."},
    {"id":"starter-white-steamed-rice","name":"White Steamed Rice","emoji":"🍚","servingLabel":"1 cup cooked (loosely packed)","carbs":45,"category":"grains","sourceType":"reference","sourceName":"Carb Manager","sourceUrl":"https://www.carbmanager.com/food-detail/nl:47cefd78f73b267c9c9deed1a23b1d82/steamed-white-rice","verificationNote":"Average for generic long/short grain white rice cooked with water. Rounded to nearest whole gram."}
  ]);
  const DATE_RANGE_OPTIONS = [
    { value: 'today', label: 'Today', days: 1 },
    { value: 'last7', label: 'Last 7 days', days: 7 },
    { value: 'last14', label: 'Last 14 days', days: 14 },
    { value: 'last30', label: 'Last 30 days', days: 30 },
    { value: 'all', label: 'All records', days: null },
    { value: 'custom', label: 'Custom range', days: null },
  ];
  const REPORT_RANGE_OPTIONS = DATE_RANGE_OPTIONS.filter((option) => !['today', 'all'].includes(option.value));
  const REPORT_VIEW_ITEMS = Object.freeze([
    ['summary', 'Summary'],
    ['trends', 'Trends'],
    ['averages', 'Averages'],
    ['detailed-log', 'Detailed Log'],
  ]);
  const HISTORY_WINDOW_OPTIONS = [
    { value: '7', label: '7 Days', days: 7 },
    { value: '14', label: '14 Days', days: 14 },
    { value: '30', label: '30 Days', days: 30 },
    { value: '60', label: '60 Days', days: 60 },
    { value: 'all', label: 'All Records', days: null },
  ];
  const DEFAULT_HISTORY_WINDOW_DAYS = 30;
  const FALLBACK_DEVICE_USERS = Object.freeze(['Rolando', 'Emily', 'Levi', 'Violet', 'Unknown']);
  const SHARED_SETTINGS_SCHEMA_VERSION = 2;
  const LLT_SETTINGS_INVENTORY = Object.freeze([
    { label: 'Patient Name', key: 'settings.patientName', classification: 'SHARED' },
    { label: 'Date of Birth', key: 'settings.patientBirthDate', classification: 'SHARED' },
    { label: 'Clinic Name', key: 'settings.clinicName', classification: 'SHARED' },
    { label: 'Clinic Phone', key: 'settings.clinicPhone', classification: 'SHARED' },
    { label: 'Plan Name', key: 'insulinPlans[].name', classification: 'SHARED' },
    { label: 'Effective Date', key: 'insulinPlans[].effectiveFrom', classification: 'SHARED' },
    { label: 'Breakfast Base Dose', key: 'insulinPlans[].mealBaseUnitsByType.Breakfast', classification: 'SHARED' },
    { label: 'Lunch Base Dose', key: 'insulinPlans[].mealBaseUnitsByType.Lunch', classification: 'SHARED' },
    { label: 'Dinner Base Dose', key: 'insulinPlans[].mealBaseUnitsByType.Dinner', classification: 'SHARED' },
    { label: 'Insulin-to-Carb Ratio', key: 'insulinPlans[].insulinCarbRatioGrams', classification: 'SHARED' },
    { label: 'Dose Rounding', key: 'insulinPlans[].doseRoundingMode', classification: 'SHARED' },
    { label: 'Dose Increment', key: 'insulinPlans[].doseIncrementUnits', classification: 'SHARED' },
    { label: 'Minimum Allowable Dose', key: 'insulinPlans[].minimumAllowableDoseUnits', classification: 'SHARED' },
    { label: 'Target Range', key: 'insulinPlans[].targetGlucoseMin/targetGlucoseMax', classification: 'SHARED' },
    { label: 'Bedtime Base Dose', key: 'insulinPlans[].bedtimeBaseUnits', classification: 'SHARED' },
    { label: 'Temporary Eating Adjustment', key: 'insulinPlans[].temporaryEatingAdjustment', classification: 'SHARED' },
    { label: 'Correction Table', key: 'insulinPlans[].correctionRanges', classification: 'SHARED' },
    { label: 'Plan Notes', key: 'insulinPlans[].notes', classification: 'SHARED' },
    { label: 'History Initial Window', key: 'settings.historyInitialWindowDays', classification: 'LOCAL' },
    { label: 'This device is used by', key: 'deviceIdentity', classification: 'LOCAL' },
    { label: 'Shared Sync status/diagnostics', key: 'syncStatus/sharedSyncMigrationMetadata', classification: 'LOCAL' },
    { label: 'Local Backup import/export controls', key: 'backup/import/export actions', classification: 'LOCAL' },
    { label: 'Recently Deleted controls', key: 'records[].deletedAt/deletedBy', classification: 'LOCAL' },
  ]);
  const DEFAULT_PLAN_EFFECTIVE_FROM = '2026-07-31';
  const DEFAULT_MEAL_BASE_UNITS_BY_TYPE = Object.freeze({
    Breakfast: 5,
    Lunch: 6,
    Dinner: 6,
  });
  const BEDTIME_CONTEXT_TYPE = 'Bedtime';
  const DEFAULT_BEDTIME_BASE_UNITS = 16;
  const DEFAULT_INSULIN_CARB_RATIO_GRAMS = 12;
  const DEFAULT_TARGET_GLUCOSE_MIN = 70;
  const DEFAULT_TARGET_GLUCOSE_MAX = 180;
  const DOSE_ROUNDING_MODES = Object.freeze(['down', 'nearest', 'up']);
  const DEFAULT_DOSE_ROUNDING_MODE = 'down';
  const DEFAULT_DOSE_INCREMENT_UNITS = 0.5;
  const DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS = 0.5;
  const DEFAULT_TEMPORARY_EATING_ADJUSTMENT_UNITS = 0.5;
  const DEFAULT_TEMPORARY_EATING_ADJUSTMENT_DURATION_DAYS = 12;
  const TEMPORARY_EATING_ADJUSTMENT_CONTEXTS = Object.freeze(['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks']);
  const LEGACY_DEFAULT_INSULIN_GUIDANCE = Object.freeze({
    bedtimeBaseUnits: 17,
    insulinCarbRatioGrams: 20,
    doseRoundingMode: 'nearest',
    minimumAllowableDoseUnits: 0,
  });
  const DOSE_PRECISION_STEP_UNITS = 0.05;
  const CARB_CALCULATOR_MIN_QTY = 0.01;
  const CARB_CALCULATOR_MAX_QTY = 99;
  const CARB_CALCULATOR_QTY_PATTERN = /^(?:0|[1-9]\d{0,1})(?:\.\d{0,2})?$/;
  const CARB_SEARCH_MIN_QUERY_LENGTH = 2;
  const CARB_SEARCH_RESULT_LIMIT = 40;
  const HIGH_GLUCOSE_CORRECTION_RANGE = Object.freeze({ minGlucose: 550, maxGlucose: null, correctionUnits: 6 });
  const DEFAULT_INSULIN_PLAN = {
    id: 'meal_plan_2026_07_31',
    name: 'Current Meal Insulin Plan',
    effectiveFrom: DEFAULT_PLAN_EFFECTIVE_FROM,
    effectiveTo: null,
    mealBaseUnitsByType: { ...DEFAULT_MEAL_BASE_UNITS_BY_TYPE },
    mealBaseUnits: DEFAULT_MEAL_BASE_UNITS_BY_TYPE.Breakfast,
    bedtimeBaseUnits: DEFAULT_BEDTIME_BASE_UNITS,
    insulinCarbRatioGrams: DEFAULT_INSULIN_CARB_RATIO_GRAMS,
    doseRoundingMode: DEFAULT_DOSE_ROUNDING_MODE,
    doseIncrementUnits: DEFAULT_DOSE_INCREMENT_UNITS,
    minimumAllowableDoseUnits: DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
    temporaryEatingAdjustment: {
      enabled: false,
      units: DEFAULT_TEMPORARY_EATING_ADJUSTMENT_UNITS,
      startsAt: '',
      endsAt: '',
      contexts: [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS],
    },
    targetGlucoseMin: DEFAULT_TARGET_GLUCOSE_MIN,
    targetGlucoseMax: DEFAULT_TARGET_GLUCOSE_MAX,
    supportedMealTypes: [...MEAL_TYPES],
    correctionRanges: [
      { minGlucose: null, maxGlucose: 174, correctionUnits: 0 },
      { minGlucose: 175, maxGlucose: 249, correctionUnits: 1 },
      { minGlucose: 250, maxGlucose: 324, correctionUnits: 2 },
      { minGlucose: 325, maxGlucose: 399, correctionUnits: 3 },
      { minGlucose: 400, maxGlucose: 474, correctionUnits: 4 },
      { minGlucose: 475, maxGlucose: 549, correctionUnits: 5 },
      { ...HIGH_GLUCOSE_CORRECTION_RANGE },
    ],
    notes: '',
    createdAt: new Date(`${DEFAULT_PLAN_EFFECTIVE_FROM}T00:00`).toISOString(),
    updatedAt: new Date(`${DEFAULT_PLAN_EFFECTIVE_FROM}T00:00`).toISOString(),
  };

  const storageAvailability = checkStorageAvailability();
  const insulinPlanCompleteness = new WeakMap();
  let persistenceStatus = storageAvailability.available ? 'saved' : 'unavailable';
  let persistenceMessage = storageAvailability.available
    ? 'Saved on this device'
    : 'Records are visible, but this browser is not allowing this device to save tracker data.';
  let trackerData = loadTrackerData();
  let records = trackerData.records;
  let insulinPlans = trackerData.insulinPlans;
  let foodLibrary = trackerData.foodLibrary;
  let savedMeals = trackerData.savedMeals;
  let historyFilters = {
    range: 'all',
    type: 'All',
    startDate: '',
    endDate: '',
  };
  let historyDraftFilters = { ...historyFilters };
  let historyVisibleDayCount = null;
  let historyFilterSheetOpen = false;
  let lastFocusedElement = null;
  let reportOptions = {
    range: 'last7',
    view: 'summary',
    layout: 'detailed',
    startDate: '',
    endDate: '',
  };
  let selectedTrendPointId = '';
  let foodLibrarySearch = '';
  let lastRenderedTrackerScreen = '';
  let lastRenderedTrackerMarkup = '';
  let lastRenderedTrackerRootChild = null;
  let standaloneCalculatorReturnTo = { mode: 'today' };
  let foodLibraryCollection = 'home';
  let foodLibraryVisibleCount = 20;
  let foodLibraryMessage = '';
  let foodLibraryMessageTimer = 0;
  let successConfirmationTimer = 0;
  let foodLibraryError = '';
  let renderedFoodLibraryDiscovery = '';
  let mealBuilderState = null;
  let preMealTimerRefresh = null;
  const carbCalculatorEngine = window.LeeLeeCarbCalculator.createEngine({
    isValidQuantity: isValidCarbCalculatorQuantity,
    normalizeNumber,
    isStarted: isCarbCalculatorRowStarted,
  });
  let currentEditor = null;
  let standaloneCarbCalculatorSession = null;
  // Page-memory only for one Limited Mode episode. Deliberately separate
  // from standaloneCarbCalculatorSession so sign-in cannot carry it into
  // the full app, an entry, Settings, or the insulin plan.
  let limitedManualRatioDraft = '';
  let carbDiscoveryPointer = null;
  let pendingCarbCalculatorFocusRowId = '';
  let pendingCarbCalculatorFocusFieldName = '';
  let pendingCarbCalculatorUsePointerId = null;
  let lastCarbCalculatorSelection = { id: '', at: 0 };
  let carbCalculatorScrollLock = null;
  let carbCalculatorViewportListenerCleanup = null;
  let syncRepository = null;
  let accessState = 'resolving';
  let insulinPlanDiagnosticsMessage = '';
  let settingsDiagnosticsMessage = '';
  let lastVerifiedPlanSignature = '';
  let lastSuccessfulInsulinPlanVerificationAt = null;
  let syncStatus = {
    authResolved: false,
    configured: false,
    signedIn: false,
    deviceIdentity: '',
    pendingCount: 0,
    conflictCount: 0,
    realtimeStatus: 'idle',
    state: 'saved',
    message: 'Saved on this device',
  };
  let manualSyncState = { state: 'idle', message: '' };
  let manualSyncPromise = null;
  let authMessage = '';
  let authError = '';
  let limitedSignInReturn = false;
  let patientSettingsMessage = '';
  let patientSettingsError = '';
  let conflictSelection = new Set();
  let conflictAutoResolvedCount = 0;
  let conflictBulkState = null;
  let migrationFlow = {
    state: 'idle',
    total: 0,
    uploaded: 0,
    duplicates: 0,
    conflicts: 0,
    remaining: 0,
    startedFrom: 'home',
    error: '',
  };
  let migrationRetryTimer = null;

  const INSULIN_PLAN_VERIFICATION_STATUSES = Object.freeze({
    VERIFIED: 'VERIFIED',
    MISMATCH: 'MISMATCH',
    NOT_VERIFIED: 'NOT_VERIFIED',
  });
  const SETTINGS_UI_STATE_KEY = 'lando-world:lee-lees-tracker:settings-ui:v1';

  function getSettingsUiState() {
    try {
      const stored = JSON.parse(sessionStorage.getItem(SETTINGS_UI_STATE_KEY) || '{}');
      return {
        open: stored && typeof stored.open === 'object' ? stored.open : {},
        scrollTop: Number.isFinite(Number(stored?.scrollTop)) ? Math.max(0, Number(stored.scrollTop)) : 0,
      };
    } catch (error) {
      return { open: {}, scrollTop: 0 };
    }
  }

  function saveSettingsUiState() {
    if (currentEditor?.mode !== 'settings') return;
    try {
      const open = {};
      getRoot()?.querySelectorAll('details[data-settings-accordion][data-settings-key]').forEach((section) => {
        open[section.dataset.settingsKey] = section.open;
      });
      sessionStorage.setItem(SETTINGS_UI_STATE_KEY, JSON.stringify({
        open,
        scrollTop: Math.max(0, Number(window.scrollY || document.documentElement?.scrollTop || 0)),
      }));
    } catch (error) {
      // Transient UI state is best effort and must never affect tracker behavior.
    }
  }

  function isSettingsAccordionOpen(key, defaultOpen = false) {
    const stored = getSettingsUiState().open;
    return typeof stored[key] === 'boolean' ? stored[key] : defaultOpen;
  }

  function restoreSettingsUiState() {
    if (currentEditor?.mode !== 'settings') return;
    const scrollTop = getSettingsUiState().scrollTop;
    const restore = () => {
      if (currentEditor?.mode !== 'settings') return;
      window.scrollTo?.(0, scrollTop);
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(restore);
    else window.setTimeout(restore, 0);
  }

  function createId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function getTrackerScreenKey() {
    return JSON.stringify([
      currentEditor?.mode || 'today', currentEditor?.id || '',
      currentEditor?.dateKey || '', currentEditor?.pendingDeleteId || '',
      currentEditor?.carbCalculatorOpen === true,
      currentEditor?.carbCalculatorOpen ? currentEditor.carbCalculatorItemEditorMode || '' : '',
      currentEditor?.carbCalculatorOpen ? currentEditor.carbCalculatorItemEditId || '' : '',
      currentEditor?.carbCalculatorOpen ? currentEditor.carbCalculatorFoodEditorOpen === true : false,
      currentEditor?.carbCalculatorOpen ? currentEditor.carbCalculatorMealEditorOpen === true : false,
    ]);
  }

  function resetTrackerScreenScroll(root) {
    // Render first, then reset before each renderer applies its existing focus.
    root.getBoundingClientRect();
    root.scrollTop = 0;
    root.scrollLeft = 0;
    root.querySelectorAll('[data-modal-scroll-container], [data-carb-calculator-body], [data-food-library-fields], [data-history-filter-draft]').forEach(node => { node.scrollTop = 0; node.scrollLeft = 0; });
    // Only scroll the document when the tracker is the shell's active
    // view. The first render lands after async initialization (Supabase
    // session + reconciliation), by which time the reader may already
    // have scrolled the home grid; resetting then yanks the launcher
    // back to the first card. Entering the tracker still starts at the
    // top via the shell's route reset and resetTodayEntryScroll.
    const trackerView = document.getElementById('lee-lees-tracker-view');
    if (!trackerView || !trackerView.hidden) window.scrollTo?.(0, 0);
    const nav = root.querySelector('.lee_lee_diabetes_nav_shell');
    nav?.classList.remove('is-scroll-hidden');
    if (nav) nav.dataset.scrollAnchor = '0';
  }

  function resetTodayEntryScroll() {
    const reset = () => {
      if (currentEditor || window.location.hash.replace(/^#\/?/, '') !== 'lee-lees-tracker'
        || document.getElementById('lee-lees-tracker-view')?.hidden) return;
      const root = getRoot();
      if (root) resetTrackerScreenScroll(root);
    };
    reset();
    // Reassert once after Safari has had a chance to restore the prior scroll.
    requestAnimationFrame(reset);
  }

  function renderTrackerScreen(root, markup) {
    const screen = getTrackerScreenKey();
    const changed = screen !== lastRenderedTrackerScreen;
    const mode = currentEditor?.mode || 'today';
    // Tap-reliability hardening: sync reconciles re-render read-only screens
    // even when nothing changed, and replacing the whole screen DOM under a
    // tap can lose the click in WebKit (the Today + needing 2-3 taps).
    // Identical markup on the same read-only screen needs no swap. The root
    // child identity check keeps this from skipping after the access gate
    // or clearPrivatePresentation replaced the screen behind our back.
    // Editor, Settings, and Foods always re-render (Foods has its own guard).
    if (!changed && markup === lastRenderedTrackerMarkup
      && ['today', 'history', 'reports'].includes(mode)
      && root.firstElementChild !== null
      && root.firstElementChild === lastRenderedTrackerRootChild) {
      return false;
    }
    root.innerHTML = markup;
    lastRenderedTrackerScreen = screen;
    lastRenderedTrackerMarkup = markup;
    lastRenderedTrackerRootChild = root.firstElementChild;
    if (changed) resetTrackerScreenScroll(root);
    return changed;
  }

  function getRoot() {
    // All private renderers acquire their presentation root here, including
    // storage/timer/reconciliation callbacks. Public gates use a separate root.
    return shouldShowProtectedApp() ? getGateRoot() : null;
  }

  function getGateRoot() {
    return document.getElementById('lee-lee-diabetes-root');
  }

  function isLimitedMode() {
    return resolveAccess() === 'offline-calculator';
  }

  // The ONLY root the standalone calculator, Foods, and their helpers may
  // use. getRoot() above stays protected-only and untouched: every other
  // renderer still gets null without a usable session.
  function getLibraryRoot() {
    return getRoot() || (isLimitedMode() ? getGateRoot() : null);
  }

  function clearLimitedManualRatio() {
    limitedManualRatioDraft = '';
  }

  function captureLimitedManualRatio(form) {
    if (!isLimitedMode() || currentEditor?.calculatorSession?.context !== 'standalone') return;
    const input = form?.querySelector?.('[data-limited-manual-ratio]');
    if (input) limitedManualRatioDraft = input.value;
  }

  function getLimitedManualRatioState(totalCarbs) {
    const draft = String(limitedManualRatioDraft || '').trim();
    const total = normalizeNumber(totalCarbs);
    if (!draft) return { status: 'blank', totalCarbs: total, ratioGrams: null, units: null };
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(draft)) {
      return { status: 'invalid', totalCarbs: total, ratioGrams: null, units: null };
    }
    const ratioGrams = Number(draft);
    if (!Number.isFinite(ratioGrams) || ratioGrams <= 0) {
      return { status: 'invalid', totalCarbs: total, ratioGrams: null, units: null };
    }
    if (total == null || total <= 0) {
      return { status: 'empty-total', totalCarbs: total, ratioGrams, units: null };
    }
    return { status: 'calculated', totalCarbs: total, ratioGrams, units: total / ratioGrams };
  }

  function renderLimitedManualRatioResult(totalCarbs) {
    const state = getLimitedManualRatioState(totalCarbs);
    if (state.status === 'invalid') {
      return '<p class="lee_lee_diabetes_error lee_lee_diabetes_limited_ratio_message">Ratio must be greater than zero.</p>';
    }
    if (state.status === 'blank') {
      return state.totalCarbs > 0
        ? '<p class="lee_lee_diabetes_help lee_lee_diabetes_limited_ratio_message">Enter a ratio to calculate carb coverage.</p>'
        : '<p class="lee_lee_diabetes_help lee_lee_diabetes_limited_ratio_message">Add foods and enter a ratio to calculate carb coverage.</p>';
    }
    if (state.status === 'empty-total') {
      return '<p class="lee_lee_diabetes_help lee_lee_diabetes_limited_ratio_message">Add foods and enter a ratio to calculate carb coverage.</p>';
    }
    const formattedUnits = formatDoseNumber(state.units);
    return `<p class="lee_lee_diabetes_limited_ratio_result"><strong>Carb coverage:</strong> ${renderNumeric(formatCarbAmount(state.totalCarbs))} g ÷ ${renderNumeric(String(state.ratioGrams))} = <strong>${renderNumeric(formattedUnits)} ${formattedUnits === '1' ? 'unit' : 'units'}</strong></p>
      <p class="lee_lee_diabetes_help lee_lee_diabetes_limited_ratio_message">Carb coverage only. Correction insulin and other plan adjustments are not included. Sign in for the full suggested dose.</p>`;
  }

  function renderLimitedManualRatio(totalCarbs) {
    const state = getLimitedManualRatioState(totalCarbs);
    return `<section class="lee_lee_diabetes_limited_ratio" data-limited-manual-ratio-block aria-labelledby="lee-lee-limited-ratio-label">
                  <label class="lee_lee_diabetes_limited_ratio_label" id="lee-lee-limited-ratio-label" for="lee-lee-limited-manual-ratio">Insulin-to-carb ratio <span>(optional)</span></label>
                  <div class="lee_lee_diabetes_limited_ratio_control">
                    <span>1 unit per</span>
                    <input class="lee_lee_diabetes_input lee_lee_diabetes_limited_ratio_input" id="lee-lee-limited-manual-ratio" name="limitedManualRatioGrams" data-limited-manual-ratio type="text" inputmode="decimal" autocomplete="off" aria-describedby="lee-lee-limited-ratio-help lee-lee-limited-ratio-result" ${state.status === 'invalid' ? 'aria-invalid="true"' : ''} value="${escapeHtml(limitedManualRatioDraft)}">
                    <span>g carbs</span>
                  </div>
                  <p class="lee_lee_diabetes_help lee_lee_diabetes_limited_ratio_message" id="lee-lee-limited-ratio-help">Entered only for this Limited Mode session. It is not read from or saved to the insulin plan.</p>
                  <div id="lee-lee-limited-ratio-result" data-limited-manual-ratio-result aria-live="polite">${renderLimitedManualRatioResult(totalCarbs)}</div>
                </section>`;
  }

  function refreshLimitedManualRatioResult(form, totalCarbs = calculateCarbCalculatorMealTotal(getCarbCalculatorRowsFromState())) {
    const result = form?.querySelector?.('[data-limited-manual-ratio-result]');
    if (!result) return;
    result.innerHTML = renderLimitedManualRatioResult(totalCarbs);
    const input = form.querySelector('[data-limited-manual-ratio]');
    if (input) {
      if (getLimitedManualRatioState(totalCarbs).status === 'invalid') input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  function isLimitedScreenRendered() {
    return Boolean(getGateRoot()?.querySelector('[data-limited-mode]'));
  }

  function renderLimitedBanner() {
    if (!isLimitedMode()) return '';
    const pending = syncStatus.foodLibraryPendingCount || 0;
    return `<div class="lee_lee_diabetes_limited_banner" data-limited-mode role="status"><strong>Limited Mode</strong><span>Carb Calculator and Foods are available. Sign in for full access.</span>${pending ? `<span data-limited-pending>${pending} food change${pending === 1 ? '' : 's'} saved on this device. Waiting to sync.</span>` : ''}</div>`;
  }

  function updateLimitedBanner() {
    const banner = getGateRoot()?.querySelector('[data-limited-mode]');
    if (banner) banner.outerHTML = renderLimitedBanner();
  }

  function refreshLimitedAuth() {
    if (isLimitedMode()) syncRepository?.refreshAuthSession?.().catch(() => {});
  }

  function resolveAccess() {
    const status = syncRepository?.getSyncStatus?.() || syncStatus;
    return window.LeeLeeTrackerSync?.resolveAccessState?.({
      environment: window.LandoWorldBuildMetadata?.environment,
      ...status,
    }) || (isLocalDeviceDevelopment() ? 'local-development-authorized' : 'denied');
  }

  function clearPrivatePresentation() {
    const root = getGateRoot();
    if (root?.contains(document.activeElement)) document.activeElement?.blur?.();
    window.clearInterval(preMealTimerRefresh);
    window.clearTimeout(migrationRetryTimer);
    window.clearTimeout(foodLibraryMessageTimer);
    dismissSuccessConfirmation();
    disableCarbCalculatorModalViewport();
    closeSavedMealBuilder();
    historyFilterSheetOpen = false;
    lastFocusedElement = null;
    currentEditor = null;
    standaloneCarbCalculatorSession = null;
    carbDiscoveryPointer = null;
    pendingCarbCalculatorFocusRowId = '';
    pendingCarbCalculatorFocusFieldName = '';
    if (root) root.replaceChildren();
  }

  function updateAccessBoundary(nextStatus = syncStatus) {
    const previousState = accessState;
    const wasAuthorized = ['production-authorized', 'local-development-authorized'].includes(accessState);
    syncStatus = nextStatus;
    accessState = resolveAccess();
    const authorized = ['production-authorized', 'local-development-authorized'].includes(accessState);
    // A typed Limited Mode ratio belongs to one offline-calculator episode
    // only. Clear it before any authorized/denied rendering, and also when
    // entering Limited Mode from the full app so the field starts blank.
    if ((previousState === 'offline-calculator' && accessState !== 'offline-calculator')
      || (wasAuthorized && accessState === 'offline-calculator')
      || authorized
      || accessState === 'denied') {
      clearLimitedManualRatio();
    }
    const headerToggle = document.getElementById('lee_lee_settings_toggle');
    if (headerToggle) headerToggle.hidden = !authorized || !shouldShowProtectedApp();
    if (wasAuthorized && !authorized) {
      // Adjustment 2: collect standalone rows/amounts from the form BEFORE
      // clearing private presentation, then restore them in limited mode.
      // Entry-editor rows never carry over.
      const wasStandalone = currentEditor?.calculatorSession?.context === 'standalone';
      if (wasStandalone) rememberStandaloneCarbCalculatorState();
      const preservedSession = wasStandalone ? standaloneCarbCalculatorSession : null;
      clearPrivatePresentation();
      limitedSignInReturn = false;
      if (accessState === 'offline-calculator') {
        standaloneCarbCalculatorSession = preservedSession;
        renderStandaloneCarbCalculator({ resumeSession: true });
        return;
      }
      renderInitialRoute();
      if (window.location.hash.replace(/^#\/?/, '') === 'lee-lees-tracker') {
        window.LandosWorld?.navigateHome?.({ replace: true });
      }
      return;
    }
    if (previousState === 'offline-calculator' && authorized) {
      const fromSignIn = limitedSignInReturn;
      limitedSignInReturn = false;
      if (fromSignIn || (accessState === 'production-authorized' && !syncStatus.deviceIdentity)) {
        renderInitialRoute();
        return;
      }
      // Stay on the current screen; full nav returns in place.
      if (currentEditor?.mode === 'standalone-calculator') {
        rememberStandaloneCarbCalculatorState();
        renderStandaloneCarbCalculator({ resumeSession: true });
      } else if (currentEditor?.mode === 'foods') {
        const panel = getGateRoot()?.querySelector('[data-food-library-editor]');
        renderFoodLibrary({
          foodLibraryEditorOpen: currentEditor.foodLibraryEditorOpen === true,
          foodLibraryEditorId: currentEditor.foodLibraryEditorId || '',
          foodLibraryEditorDraft: panel ? collectFoodLibraryEditorDraft(panel) : (currentEditor.foodLibraryEditorDraft || null),
        });
      } else {
        renderInitialRoute();
      }
      return;
    }
    if (previousState === 'offline-calculator' && accessState === 'denied') {
      clearPrivatePresentation();
      limitedSignInReturn = false;
      renderSignIn();
      return;
    }
    if (previousState === 'resolving' && accessState !== 'resolving') {
      // First known session: render the authorized, Limited, or sign-in
      // screen now, even if startup reconciliation is still running.
      renderInitialRoute();
    }
  }

  function renderAccessLoading() {
    const root = getGateRoot();
    if (root) root.innerHTML = '<section class="lee_lee_diabetes_editor" data-access-gate aria-live="polite"><h1 class="lee_lee_diabetes_editor_title">Checking access…</h1><a href="#/">Back to Lando’s World</a></section>';
  }

  function getLocalDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getLocalTimeKey(date = new Date()) {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  function formatDate(date = new Date()) {
    return new Intl.DateTimeFormat(navigator.language || undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }).format(date);
  }

  function formatTime(timestamp) {
    return new Intl.DateTimeFormat(navigator.language || undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  }

  function createLocalTimestamp(dateKey, timeKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return null;
    if (!/^\d{2}:\d{2}$/.test(String(timeKey || ''))) return null;
    const date = new Date(`${dateKey}T${timeKey}`);
    const timestamp = date.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  function createDateStartTimestamp(dateKey) {
    return createLocalTimestamp(dateKey, '00:00');
  }

  function getRecordTimestamp(record) {
    const timestamp = parseTimestamp(record?.recordTimestamp);
    if (Number.isFinite(timestamp)) return timestamp;
    const combinedTimestamp = createLocalTimestamp(record?.date, record?.time);
    if (Number.isFinite(combinedTimestamp)) return combinedTimestamp;
    const legacyTimestamp = parseTimestamp(record?.timestamp);
    return Number.isFinite(legacyTimestamp) ? legacyTimestamp : Date.now();
  }

  function clonePlanSnapshot(plan) {
    if (!plan) return null;
    return {
      id: plan.id,
      name: plan.name,
      effectiveFrom: plan.effectiveFrom,
      effectiveTo: plan.effectiveTo || null,
      mealBaseUnitsByType: getMealBaseUnitsByType(plan),
      mealBaseUnits: getMealBaseUnitsForType(plan, 'Breakfast'),
      bedtimeBaseUnits: getBedtimeBaseUnits(plan),
      bedtimeBaseUnitsMigratedTo17: plan.bedtimeBaseUnitsMigratedTo17 === true,
      insulinCarbRatioGrams: getInsulinCarbRatioGrams(plan),
      doseRoundingMode: getDoseRoundingMode(plan),
      doseIncrementUnits: getDoseIncrementUnits(plan),
      minimumAllowableDoseUnits: getMinimumAllowableDoseUnits(plan),
      temporaryEatingAdjustment: normalizeTemporaryEatingAdjustment(plan.temporaryEatingAdjustment),
      targetGlucoseMin: normalizeBloodSugar(plan.targetGlucoseMin ?? plan.glucoseTargetMin ?? plan.targetGlucoseLow) ?? DEFAULT_TARGET_GLUCOSE_MIN,
      targetGlucoseMax: normalizeBloodSugar(plan.targetGlucoseMax ?? plan.glucoseTargetMax ?? plan.targetGlucoseHigh) ?? DEFAULT_TARGET_GLUCOSE_MAX,
      supportedMealTypes: [...plan.supportedMealTypes],
      correctionRanges: plan.correctionRanges.map((range) => ({ ...range })),
      notes: plan.notes || '',
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    };
  }

  function isWholePositiveGlucose(value) {
    return /^\d+$/.test(String(value || '').trim()) && Number(value) > 0;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function sanitizeNotes(value) {
    return String(value || '').replace(/\r/g, '').trim().slice(0, 500);
  }

  function normalizeNumber(value) {
    if (value === '' || value == null) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  function roundToPrecision(value, decimals = 6) {
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    const factor = 10 ** decimals;
    return Math.round((number + Number.EPSILON) * factor) / factor;
  }

  function alignsWithDosePrecision(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return false;
    const quotient = number / DOSE_PRECISION_STEP_UNITS;
    return Math.abs(quotient - Math.round(quotient)) < 0.000001;
  }

  function normalizeWholeNumber(value) {
    const number = normalizeNumber(value);
    return number == null ? null : Math.round(number);
  }

  function roundToNearestHalf(value) {
    return applyConfiguredDoseRounding(value, 'nearest', DEFAULT_DOSE_INCREMENT_UNITS);
  }

  function normalizeDoseRoundingMode(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return DOSE_ROUNDING_MODES.includes(normalized) ? normalized : DEFAULT_DOSE_ROUNDING_MODE;
  }

  function normalizeDoseIncrement(value) {
    const number = normalizeNumber(value);
    return number != null && number > 0 ? roundToPrecision(number) : DEFAULT_DOSE_INCREMENT_UNITS;
  }

  function normalizeMinimumAllowableDose(value) {
    const number = normalizeNumber(value);
    return number == null ? DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS : roundToPrecision(number);
  }

  function getDoseRoundingMode(plan = {}) {
    return normalizeDoseRoundingMode(plan.doseRoundingMode);
  }

  function getDoseIncrementUnits(plan = {}) {
    return normalizeDoseIncrement(plan.doseIncrementUnits);
  }

  function getMinimumAllowableDoseUnits(plan = {}) {
    return normalizeMinimumAllowableDose(plan.minimumAllowableDoseUnits);
  }

  function normalizeTemporaryEatingAdjustment(value = {}) {
    const source = value && typeof value === 'object' ? value : {};
    const units = normalizeNumber(source.units);
    const contexts = Array.isArray(source.contexts)
      ? source.contexts.filter((context) => TEMPORARY_EATING_ADJUSTMENT_CONTEXTS.includes(context))
      : [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS];
    return {
      enabled: source.enabled === true,
      units: units != null && units >= 0 ? roundToPrecision(units) : DEFAULT_TEMPORARY_EATING_ADJUSTMENT_UNITS,
      startsAt: typeof source.startsAt === 'string' ? source.startsAt : '',
      endsAt: typeof source.endsAt === 'string' ? source.endsAt : '',
      contexts: contexts.length ? [...new Set(contexts)] : [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS],
    };
  }

  function isTemporaryEatingAdjustmentActive(plan, entryType, timestamp = Date.now()) {
    const adjustment = normalizeTemporaryEatingAdjustment(plan?.temporaryEatingAdjustment);
    if (!adjustment.enabled || adjustment.units <= 0 || !adjustment.contexts.includes(entryType)) return false;
    const startsAt = adjustment.startsAt ? Date.parse(adjustment.startsAt) : NaN;
    const endsAt = adjustment.endsAt ? Date.parse(adjustment.endsAt) : NaN;
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) return false;
    return timestamp >= startsAt && timestamp < endsAt;
  }

  function applyConfiguredDoseRounding(rawDose, roundingMode = DEFAULT_DOSE_ROUNDING_MODE, doseIncrement = DEFAULT_DOSE_INCREMENT_UNITS) {
    const raw = normalizeNumber(rawDose);
    const increment = normalizeDoseIncrement(doseIncrement);
    if (raw == null || !increment) return null;
    const mode = normalizeDoseRoundingMode(roundingMode);
    const quotient = raw / increment;
    let roundedQuotient;
    if (mode === 'down') roundedQuotient = Math.floor(quotient + Number.EPSILON);
    else if (mode === 'up') roundedQuotient = Math.ceil(quotient - Number.EPSILON);
    else roundedQuotient = Math.floor(quotient + 0.5 + Number.EPSILON);
    return roundToPrecision(roundedQuotient * increment);
  }

  function getDoseRoundingLabel(mode) {
    const normalized = normalizeDoseRoundingMode(mode);
    if (normalized === 'down') return 'down';
    if (normalized === 'up') return 'up';
    return 'to nearest';
  }

  function getMinimumDoseWarning(suggestedDose, minimumDose) {
    const dose = normalizeNumber(suggestedDose);
    const minimum = normalizeMinimumAllowableDose(minimumDose);
    if (dose != null && dose > 0 && minimum > 0 && dose < minimum) {
      return 'Calculated dose is below the configured minimum. Confirm the dose manually.';
    }
    return '';
  }

  function sanitizeShortText(value, maxLength = 160) {
    return String(value || '').replace(/\r/g, '').trim().slice(0, maxLength);
  }

  function parseTimestamp(value) {
    if (value == null || value === '') return null;
    if (value instanceof Date) {
      const timestamp = value.getTime();
      return Number.isFinite(timestamp) ? timestamp : null;
    }
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function toIsoTimestamp(value, fallback = Date.now()) {
    const timestamp = parseTimestamp(value) ?? parseTimestamp(fallback) ?? Date.now();
    return new Date(timestamp).toISOString();
  }

  function normalizeBloodSugar(value) {
    return isWholePositiveGlucose(value) ? Number(value) : null;
  }

  function getEntryTypeConfig(type) {
    return ENTRY_TYPE_CONFIG[type] || ENTRY_TYPE_CONFIG.Other;
  }

  function getEventTypeConfig(eventType) {
    return EVENT_TYPE_CONFIG[eventType] || EVENT_TYPE_CONFIG[DEFAULT_EVENT_TYPE];
  }

  function normalizeEventType(value, record = {}) {
    if (EVENT_TYPE_CONFIG[value]) return value;
    if (value === 'blood-glucose' || value === 'insulin') return 'check-insulin';
    if (record.mealCarbs != null || record.carbs != null || record.mealDescription) return 'meal';
    if (record.activityDescription || record.activityDurationMinutes != null || record.activityIntensity) return 'activity';
    if (record.administeredInsulinUnits != null || record.insulinUnits != null || record.bloodSugar != null) return 'check-insulin';
    if (record.notes) return 'note';
    return DEFAULT_EVENT_TYPE;
  }

  function getContextOptionsForEventType(eventType) {
    if (eventType === 'meal') return [...MEAL_CONTEXT_TYPES];
    if (eventType === 'check-insulin') return [...ACTIVE_CHECK_CONTEXT_TYPES];
    if (eventType === 'activity') return [...ACTIVITY_CONTEXT_TYPES];
    if (eventType === 'note') return [...NOTE_CONTEXT_TYPES];
    return [...ACTIVE_CHECK_CONTEXT_TYPES];
  }

  function normalizeRecordContext(type, eventType) {
    const options = eventType === 'check-insulin' ? CHECK_CONTEXT_TYPES : getContextOptionsForEventType(eventType);
    if (options.includes(type)) return type;
    return getEventTypeConfig(eventType).defaultContext;
  }

  function entryTypeHasField(type, fieldName) {
    return getEntryTypeConfig(type).fields.includes(fieldName);
  }

  function entryTypeUsesMealGuidance(type) {
    return Boolean(type) && getEntryTypeConfig(type).mealGuidance === true;
  }

  function entryTypeUsesDoseGuidance(type) {
    return entryTypeUsesMealGuidance(type) || ['Snacks', 'Snack', 'Correction', BEDTIME_CONTEXT_TYPE].includes(type);
  }

  function entryTypeUsesFoodCalculator(type, eventType = 'check-insulin') {
    return eventType === 'check-insulin' && ['Low Glucose', 'Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Snack'].includes(type);
  }

  function normalizeCorrectionRange(range) {
    if (!range || typeof range !== 'object') return null;
    const minGlucose = range.minGlucose == null || range.minGlucose === ''
      ? null
      : Number(range.minGlucose);
    const maxGlucose = range.maxGlucose == null || range.maxGlucose === ''
      ? null
      : Number(range.maxGlucose);
    const correctionUnits = Number(range.correctionUnits);
    if (
      (minGlucose != null && (!Number.isInteger(minGlucose) || minGlucose < 0))
      || (maxGlucose != null && (!Number.isInteger(maxGlucose) || maxGlucose < 0))
      || !Number.isFinite(correctionUnits)
      || correctionUnits < 0
    ) {
      return null;
    }
    return { minGlucose, maxGlucose, correctionUnits };
  }


  function getMealBaseUnitsByType(plan = {}) {
    const source = plan.mealBaseUnitsByType && typeof plan.mealBaseUnitsByType === 'object'
      ? plan.mealBaseUnitsByType
      : {};
    return Object.fromEntries(MEAL_TYPES.map((type) => [
      type,
      normalizeNumber(source[type]) ?? normalizeNumber(plan.mealBaseUnits) ?? DEFAULT_MEAL_BASE_UNITS_BY_TYPE[type],
    ]));
  }

  function getMealBaseUnitsForType(plan, type) {
    if (!MEAL_TYPES.includes(type)) return null;
    return getMealBaseUnitsByType(plan)[type];
  }

  function getBedtimeBaseUnits(plan = {}) {
    const value = normalizeNumber(plan.bedtimeBaseUnits);
    if (value == null) return DEFAULT_BEDTIME_BASE_UNITS;
    return value;
  }

  function getInsulinCarbRatioGrams(plan = {}) {
    return normalizeNumber(plan.insulinCarbRatioGrams) ?? DEFAULT_INSULIN_CARB_RATIO_GRAMS;
  }

  function normalizeFoodItem(food = {}) {
    const source = food && typeof food === 'object' ? food : {};
    const inputMode = source.inputMode === 'servings' ? 'servings' : 'direct';
    const servings = normalizeNumber(source.servings);
    const carbsPerServing = normalizeNumber(source.carbsPerServing);
    const directCarbs = normalizeNumber(source.directCarbs ?? source.calculatedCarbs);
    const calculatedCarbs = calculateFoodCarbs({ inputMode, servings, carbsPerServing, directCarbs });
    return {
      id: typeof source.id === 'string' && source.id ? source.id : createId(),
      name: sanitizeShortText(source.name, 80),
      emoji: normalizeFoodEmoji(source.emoji || source.emojiSnapshot),
      inputMode,
      servingDescription: sanitizeShortText(source.servingDescription, 80),
      servings,
      carbsPerServing,
      directCarbs,
      calculatedCarbs,
      savedFoodId: typeof source.savedFoodId === 'string' ? source.savedFoodId : '',
    };
  }

  function calculateFoodCarbs(food = {}) {
    const inputMode = food.inputMode === 'servings' ? 'servings' : 'direct';
    if (inputMode === 'servings') {
      const servings = normalizeNumber(food.servings);
      const carbsPerServing = normalizeNumber(food.carbsPerServing);
      if (servings == null || carbsPerServing == null) return null;
      return Math.round((servings * carbsPerServing) * 10) / 10;
    }
    return normalizeNumber(food.directCarbs);
  }

  function calculateTotalCarbs(foods = []) {
    return Math.round((foods || []).reduce((sum, food) => sum + (normalizeNumber(food.calculatedCarbs) ?? calculateFoodCarbs(food) ?? 0), 0) * 10) / 10;
  }

  function formatCarbAmount(value) {
    const number = normalizeNumber(value);
    if (number == null) return '';
    return String(Math.round((number + Number.EPSILON) * 100) / 100).replace(/\.0$/, '');
  }

  function normalizeQuantity(value, fallback = 1) {
    const number = normalizeNumber(value);
    if (number == null) return fallback;
    return Math.round((number + Number.EPSILON) * 100) / 100;
  }

  function normalizeCarbCalculatorQuantity(value, fallback = CARB_CALCULATOR_MIN_QTY) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.max(CARB_CALCULATOR_MIN_QTY, Math.min(CARB_CALCULATOR_MAX_QTY, Math.round((number + Number.EPSILON) * 100) / 100));
  }

  function isValidCarbCalculatorQuantity(value) {
    const text = String(value ?? '').trim();
    if (!CARB_CALCULATOR_QTY_PATTERN.test(text)) return false;
    const number = Number(text);
    return number >= CARB_CALCULATOR_MIN_QTY && number <= CARB_CALCULATOR_MAX_QTY;
  }

  function preserveCarbCalculatorQuantity(value, fallback = '1') {
    const text = String(value ?? '').trim();
    if (text === '' || CARB_CALCULATOR_QTY_PATTERN.test(text)) return text;
    const number = Number(text);
    return Number.isFinite(number) ? String(normalizeCarbCalculatorQuantity(number)) : fallback;
  }

  function normalizeFoodEmoji(value) {
    return sanitizeShortText(value, 16);
  }

  function normalizeFoodSourceType(value) {
    const normalized = String(value || '').trim().toLowerCase();
    if (['reference', 'user', 'verified-label', 'manufacturer'].includes(normalized)) return normalized;
    return '';
  }

  function formatFoodSourceLabel(food = {}) {
    const sourceType = normalizeFoodSourceType(food.sourceType ?? food.sourceTypeSnapshot);
    const sourceName = sanitizeShortText(food.sourceName ?? food.sourceNameSnapshot ?? food.sourceProvider, 80);
    if (sourceType === 'reference') return ['Reference', sourceName].filter(Boolean).join(' · ');
    if (sourceType === 'verified-label') return ['Verified Label', sourceName].filter(Boolean).join(' · ');
    if (sourceType === 'user') return sourceName ? `User · ${sourceName}` : '';
    return sourceName || '';
  }

  function getFoodSeedKey(food = {}) {
    return sanitizeShortText(food.seedKey ?? food.seed_key ?? food.referenceKey ?? food.reference_key, 120);
  }

  function createStableStarterFoodId(seedKey) {
    const input = `llt-starter-food:${seedKey}`;
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    let h3 = 0x9e3779b9;
    let h4 = 0x85ebca6b;
    for (let index = 0; index < input.length; index += 1) {
      const code = input.charCodeAt(index);
      h1 = Math.imul(h1 ^ code, 16777619);
      h2 = Math.imul(h2 ^ code, 2246822507);
      h3 = Math.imul(h3 ^ code, 3266489909);
      h4 = Math.imul(h4 ^ code, 668265263);
    }
    const hex = [h1, h2, h3, h4].map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0')}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
  }

  function normalizeFoodLibraryItem(food = {}) {
    const source = food && typeof food === 'object' ? food : {};
    const now = new Date().toISOString();
    const createdAt = toIsoTimestamp(source.createdAt || source.created_at, now);
    const updatedAt = toIsoTimestamp(source.updatedAt || source.updated_at, createdAt);
    const name = sanitizeShortText(source.name, 80);
    const carbs = normalizeNumber(source.carbs ?? source.carbGrams ?? source.carbsPerServing);
    if (!name || carbs == null) return null;
    const seedKey = getFoodSeedKey(source);
    const sourceType = normalizeFoodSourceType(source.sourceType ?? source.source_type)
      || (seedKey ? LLT_STARTER_FOOD_SOURCE : '');
    const sourceName = sanitizeShortText(source.sourceName ?? source.source_name ?? source.sourceProvider ?? source.source_provider, 80);
    return {
      id: typeof source.id === 'string' && source.id ? source.id : createId(),
      name,
      emoji: normalizeFoodEmoji(source.emoji),
      carbs,
      servingLabel: sanitizeShortText(source.servingLabel ?? source.serving_label ?? source.servingDescription, 80),
      brand: sanitizeShortText(source.brand, 80),
      notes: sanitizeNotes(source.notes),
      favorite: source.favorite === true || source.is_favorite === true,
      lastUsedAt: source.lastUsedAt || source.last_used_at || null,
      useCount: Math.max(0, Number(source.useCount ?? source.use_count ?? 0) || 0),
      category: sanitizeShortText(source.category, 40),
      sourceType,
      sourceName,
      sourceUrl: sanitizeShortText(source.sourceUrl ?? source.source_url, 240),
      verificationNote: sanitizeNotes(source.verificationNote ?? source.verification_note),
      seedKey,
      starterFoodVersion: Number(source.starterFoodVersion ?? source.starter_food_version ?? 0) || null,
      sourceProvider: sourceName || sanitizeShortText(source.sourceProvider ?? source.source_provider, 80),
      externalId: sanitizeShortText(source.externalId ?? source.external_id, 120),
      barcodeId: sanitizeShortText(source.barcodeId ?? source.barcode_id, 120),
      createdAt,
      updatedAt,
      version: Number(source.version || 1),
      enteredBy: typeof source.enteredBy === 'string' ? source.enteredBy : (typeof source.entered_by === 'string' ? source.entered_by : 'Unknown'),
      lastEditedBy: typeof source.lastEditedBy === 'string' ? source.lastEditedBy : (typeof source.last_edited_by === 'string' ? source.last_edited_by : null),
      deletedAt: source.deletedAt || source.deleted_at || null,
      deletedBy: source.deletedBy || source.deleted_by || null,
      syncStatus: source.syncStatus || 'local',
      syncError: source.syncError || '',
    };
  }

  function getFoodSnapshot(food, quantity = 1) {
    const normalized = normalizeFoodLibraryItem(food);
    if (!normalized) return null;
    const qty = normalizeQuantity(quantity);
    const carbTotal = Math.round((qty * normalized.carbs + Number.EPSILON) * 100) / 100;
    return {
      id: createId(),
      componentType: 'food',
      foodId: normalized.id,
      nameSnapshot: normalized.name,
      emojiSnapshot: normalized.emoji,
      servingLabelSnapshot: normalized.servingLabel,
      brandSnapshot: normalized.brand,
      sourceTypeSnapshot: normalized.sourceType,
      sourceNameSnapshot: normalized.sourceName,
      quantity: qty,
      carbsPerServing: normalized.carbs,
      carbTotal,
    };
  }

  function normalizeMealComponent(component = {}) {
    const source = component && typeof component === 'object' ? component : {};
    const componentType = source.componentType === 'manual' || source.type === 'manual' ? 'manual' : 'food';
    const quantity = normalizeQuantity(source.quantity ?? source.qty);
    const carbsPerServing = normalizeNumber(source.carbsPerServing ?? source.carbs ?? source.carbGrams);
    const explicitTotal = normalizeNumber(source.carbTotal ?? source.calculatedCarbs);
    if (componentType === 'manual') {
      const carbTotal = explicitTotal ?? carbsPerServing;
      if (carbTotal == null) return null;
      return {
        id: typeof source.id === 'string' && source.id ? source.id : createId(),
        componentType: 'manual',
        foodId: '',
        nameSnapshot: sanitizeShortText(source.nameSnapshot || source.name || 'Manual amount', 80) || 'Manual amount',
        emojiSnapshot: '',
        servingLabelSnapshot: '',
        brandSnapshot: '',
        sourceTypeSnapshot: '',
        sourceNameSnapshot: '',
        quantity: 1,
        carbsPerServing: carbTotal,
        carbTotal,
      };
    }
    if (carbsPerServing == null) return null;
    const carbTotal = explicitTotal ?? Math.round((quantity * carbsPerServing + Number.EPSILON) * 100) / 100;
    const nameSnapshot = sanitizeShortText(source.nameSnapshot || source.name, 80);
    if (!nameSnapshot) return null;
    return {
      id: typeof source.id === 'string' && source.id ? source.id : createId(),
      componentType: 'food',
      foodId: typeof source.foodId === 'string' ? source.foodId : (typeof source.food_id === 'string' ? source.food_id : ''),
      nameSnapshot,
      emojiSnapshot: normalizeFoodEmoji(source.emojiSnapshot || source.emoji),
      servingLabelSnapshot: sanitizeShortText(source.servingLabelSnapshot || source.servingLabel || source.serving_label, 80),
      brandSnapshot: sanitizeShortText(source.brandSnapshot || source.brand, 80),
      sourceTypeSnapshot: normalizeFoodSourceType(source.sourceTypeSnapshot || source.sourceType),
      sourceNameSnapshot: sanitizeShortText(source.sourceNameSnapshot || source.sourceName || source.sourceProvider, 80),
      quantity,
      carbsPerServing,
      carbTotal,
    };
  }

  function calculateMealComponentTotal(components = []) {
    return Math.round((components || []).reduce((sum, component) => {
      const normalized = normalizeMealComponent(component);
      return sum + (normalized?.carbTotal ?? 0);
    }, 0) * 100) / 100;
  }

  function normalizeSavedMeal(meal = {}) {
    const source = meal && typeof meal === 'object' ? meal : {};
    const now = new Date().toISOString();
    const name = sanitizeShortText(source.name, 80);
    if (!name) return null;
    const components = (Array.isArray(source.components) ? source.components : [])
      .map(normalizeMealComponent)
      .filter(Boolean);
    const standaloneTotal = normalizeNumber(source.totalCarbs ?? source.total_carbs);
    return {
      id: typeof source.id === 'string' && source.id ? source.id : createId(),
      name,
      emoji: normalizeFoodEmoji(source.emoji),
      components,
      favorite: source.favorite === true || source.is_favorite === true,
      totalCarbs: components.length ? calculateMealComponentTotal(components) : Math.max(0, standaloneTotal ?? 0),
      createdAt: toIsoTimestamp(source.createdAt || source.created_at, now),
      updatedAt: toIsoTimestamp(source.updatedAt || source.updated_at, now),
      version: Number(source.version || 1),
      enteredBy: typeof source.enteredBy === 'string' ? source.enteredBy : (typeof source.entered_by === 'string' ? source.entered_by : 'Unknown'),
      lastEditedBy: typeof source.lastEditedBy === 'string' ? source.lastEditedBy : (typeof source.last_edited_by === 'string' ? source.last_edited_by : null),
      deletedAt: source.deletedAt || source.deleted_at || null,
      deletedBy: source.deletedBy || source.deleted_by || null,
      syncStatus: source.syncStatus || 'local',
      syncError: source.syncError || '',
    };
  }

  function isLibraryItemDeleted(item) {
    return Boolean(item?.deletedAt || item?.deleted_at);
  }

  function activeFoodItems(source = trackerData.foodLibrary || []) {
    return source.map(normalizeFoodLibraryItem).filter((item) => item && !isLibraryItemDeleted(item));
  }

  function activeSavedMeals(source = trackerData.savedMeals || []) {
    return source.map(normalizeSavedMeal).filter((item) => item && !isLibraryItemDeleted(item));
  }

  function getSearchTokens(value) {
    return String(value || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .map((token) => token.trim())
      .filter(Boolean);
  }

  function addSearchTokenVariants(tokens) {
    const variants = new Set();
    tokens.forEach((token) => {
      variants.add(token);
      if (token.length > 3 && token.endsWith('s')) {
        variants.add(token.slice(0, -1));
      }
    });
    return variants;
  }

  function searchTextMatches(value, query) {
    const normalizedQuery = String(query || '').trim().toLowerCase();
    if (!normalizedQuery) return true;
    const normalizedValue = String(value || '').toLowerCase();
    if (normalizedValue.includes(normalizedQuery)) return true;
    const queryTokens = getSearchTokens(query);
    if (!queryTokens.length) return true;
    const valueTokens = addSearchTokenVariants(getSearchTokens(value));
    return queryTokens.every((token) => valueTokens.has(token) || (token.length > 3 && token.endsWith('s') && valueTokens.has(token.slice(0, -1))));
  }

  function searchFoodItems(foods = [], query = '') {
    return activeFoodItems(foods)
      .filter((food) => searchTextMatches([food.name, food.brand, food.servingLabel, food.sourceName, food.category].filter(Boolean).join(' '), query))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  }

  function searchCalculatorItems(foods = [], meals = [], query = '', collection = '') {
    let foodResults = searchFoodItems(foods, query);
    let mealResults = searchSavedMealItems(meals, query);
    if (collection === 'favorites') {
      foodResults = foodResults.filter(food => food.favorite);
      mealResults = mealResults.filter(meal => meal.favorite);
    }
    if (collection === 'meals') foodResults = [];
    if (collection === 'recent') {
      foodResults = getRecentFoodItems(foods).filter(food => searchTextMatches(food.name, query));
      mealResults = []; // Saved Meals have no persisted recent-use field.
    }
    const seen = new Set();
    return [...foodResults.map(item => ({ type: 'food', item })), ...mealResults.map(item => ({ type: 'meal', item }))]
      .filter(result => { const key = `${result.type}:${result.item.id}`; if (seen.has(key)) return false; seen.add(key); return true; });
  }

  function getRecentFoodItems(foods = []) {
    return activeFoodItems(foods)
      .filter((food) => food.lastUsedAt)
      .sort((a, b) => (parseTimestamp(b.lastUsedAt) || 0) - (parseTimestamp(a.lastUsedAt) || 0));
  }

  function createBlankCarbCalculatorRow() {
    return { id: createId(), sourceType: 'manual', qty: '1', carbs: '' };
  }

  function getCarbCalculatorRowsFromState() {
    return normalizeCarbCalculatorRows(currentEditor?.carbCalculatorRows || []);
  }

  function normalizeCarbCalculatorRow(row = {}) {
    const sourceType = ['food', 'meal'].includes(row.sourceType) ? row.sourceType : 'manual';
    const qtyText = preserveCarbCalculatorQuantity(row.qty, '1');
    const carbsText = row.carbs == null ? '' : String(row.carbs);
    return {
      id: typeof row.id === 'string' && row.id ? row.id : createId(),
      sourceType,
      foodId: sourceType === 'food' && typeof row.foodId === 'string' ? row.foodId : '',
      ...(sourceType === 'meal' ? { mealId: typeof row.mealId === 'string' ? row.mealId : '' } : {}),
      name: sanitizeShortText(row.name || row.nameSnapshot || row.label, 80),
      emoji: sourceType !== 'manual' ? normalizeFoodEmoji(row.emoji || row.emojiSnapshot) : '',
      servingLabel: sourceType !== 'manual' ? sanitizeShortText(row.servingLabel || row.servingLabelSnapshot, 80) : '',
      brand: sourceType === 'food' ? sanitizeShortText(row.brand || row.brandSnapshot, 80) : '',
      sourceTypeSnapshot: sourceType === 'food' ? normalizeFoodSourceType(row.sourceTypeSnapshot || row.sourceType) : '',
      sourceNameSnapshot: sourceType === 'food' ? sanitizeShortText(row.sourceNameSnapshot || row.sourceName || row.sourceProvider, 80) : '',
      qty: qtyText,
      carbs: carbsText,
    };
  }

  function getCarbRowDataSelector(rowId) {
    return String(rowId ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function getCarbRowSelector(rowId) {
    return `[data-carb-row-id="${getCarbRowDataSelector(rowId)}"]`;
  }

  function isCarbCalculatorRowStarted(row = {}) {
    return String(row.carbs ?? '').trim() !== '' || !isCarbCalculatorRowPristine(row);
  }

  function isCarbCalculatorRowPristine(row = {}) {
    return (
      (row.sourceType || 'manual') === 'manual'
      && String(row.carbs ?? '').trim() === ''
      && String(row.qty ?? '1').trim() === '1'
      && !row.foodId
      && !row.name
      && !row.brand
      && !row.servingLabel
    );
  }

  function calculateCarbCalculatorRowTotal(row = {}) {
    return carbCalculatorEngine.rowTotal(row);
  }

  function normalizeCarbCalculatorRows(rows = []) {
    const normalized = (Array.isArray(rows) ? rows : []).map(normalizeCarbCalculatorRow);
    return normalized.filter(isCarbCalculatorRowStarted);
  }

  function normalizeCarbCalculatorRowsForEditing(rows = [], preserveRowId = '') {
    const normalized = (Array.isArray(rows) ? rows : []).map(normalizeCarbCalculatorRow);
    return normalized.filter((row) => isCarbCalculatorRowStarted(row) || row.id === preserveRowId);
  }

  function calculateCarbCalculatorMealTotal(rows = []) {
    return carbCalculatorEngine.mealTotal(rows);
  }

  function hasValidCarbCalculatorTotal(rows = []) {
    return carbCalculatorEngine.canComplete(rows);
  }

  // Calculation sessions own only temporary calculator state. Library saves and
  // clinical entry saves continue to use their existing, separate authorities.
  function createCarbCalculatorSession(context, state = {}) {
    return window.LeeLeeCarbCalculator.createSession(context, state, createId());
  }

  function bindCarbCalculatorSession(editor, session) {
    window.LeeLeeCarbCalculator.bindSession(editor, session);
  }

  function rememberStandaloneCarbCalculatorState() {
    if (currentEditor?.calculatorSession?.context !== 'standalone') return;
    const form = getLibraryRoot()?.querySelector('[data-standalone-calculator]');
    captureLimitedManualRatio(form);
    currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
    if (currentEditor.carbCalculatorItemEditorMode && form) {
      currentEditor.carbCalculatorItemDraft = normalizeCarbCalculatorRow({
        ...currentEditor.carbCalculatorItemDraft,
        qty: form.querySelector('[name="carbItemQty"]')?.value ?? '',
        carbs: form.querySelector('[name="carbItemCarbs"]')?.value ?? '',
        name: form.querySelector('[name="carbItemLabel"]')?.value ?? '',
      });
    }
    const mealName = form?.querySelector('[name="savedMealName"]');
    if (mealName) currentEditor.carbCalculatorMealNameDraft = mealName.value;
    Object.entries(currentEditor).filter(([key]) => key.startsWith('carbCalculator')).forEach(([key, value]) => {
      standaloneCarbCalculatorSession.state[key] = value;
    });
  }

  function renderCarbCalculatorPageTop(entry = false) {
    if (currentEditor?.carbCalculatorItemEditorMode === 'add') {
      return renderTrackerTop({ active: 'open-standalone-carb-calculator', kicker: '', title: 'Add Manual Amount', supportingText: '' });
    }
    return renderTrackerTop({
      active: 'open-standalone-carb-calculator', kicker: '', title: 'Carb Calculator',
      supportingText: 'Find foods or saved meals and calculate their total carbohydrates. Or choose Favorites, Recent, or My Meals.',
      calculatorCancel: entry,
    });
  }

  function renderStandaloneCarbCalculator(options = {}) {
    const root = getLibraryRoot();
    if (!root) return;
    if (!isLimitedMode()) clearLimitedManualRatio();
    standaloneCarbCalculatorSession ||= createCarbCalculatorSession('standalone');
    const state = standaloneCarbCalculatorSession.state;
    currentEditor = { mode: 'standalone-calculator', ...state, ...Object.fromEntries(
      Object.entries(options).filter(([key]) => key.startsWith('carbCalculator')),
    ), carbCalculatorOpen: true };
    currentEditor.carbCalculatorRows = normalizeCarbCalculatorRows(currentEditor.carbCalculatorRows || []);
    currentEditor.carbCalculatorItemEditorMode = options.carbCalculatorItemEditorMode || (options.resumeSession ? state.carbCalculatorItemEditorMode : '') || '';
    currentEditor.carbCalculatorItemDraft = options.carbCalculatorItemDraft || (options.resumeSession ? state.carbCalculatorItemDraft : null) || null;
    currentEditor.carbCalculatorItemEditId = options.carbCalculatorItemEditId || (options.resumeSession ? state.carbCalculatorItemEditId : '') || '';
    bindCarbCalculatorSession(currentEditor, standaloneCarbCalculatorSession);
    renderTrackerScreen(root, `${renderCarbCalculatorPageTop()}
      <section id="lee-lee-carb-calc-panel" aria-label="Carb Calculator">
        <form data-lee-lee-editor data-standalone-calculator data-preserve-document-scroll-on-viewport-pan>
          ${renderCarbCalculator(currentEditor.carbCalculatorRows)}
        </form>
      </section>
      ${renderTrackerNav('open-standalone-carb-calculator')}`);
    if (currentEditor.carbCalculatorMealEditorOpen) {
      applySavedMealPanelFocus(root);
      return;
    }
    if (options.focusAction === 'open-carb-meal-editor') {
      root.querySelector('[data-action="open-carb-meal-editor"]')?.focus({ preventScroll: true });
      return;
    }
    const focus = options.focusFoodsView ? '#lee-lee-diabetes-title' : options.carbCalculatorPickerFocus || (currentEditor.carbCalculatorItemEditorMode
      ? (options.carbCalculatorItemEditorMode ? '' : '[name="carbItemCarbs"]') : '[name="carbFoodSearch"]');
    const target = focus ? root.querySelector(focus) : null;
    target?.focus({ preventScroll: true });
    if (!options.focusFoodsView && target) window.LandosWorldModalUtils?.ensureFocusedElementVisible?.(target, 112);
  }

  function buildMealComponentsFromCarbCalculatorRows(rows = []) {
    return normalizeCarbCalculatorRows(rows)
      .filter(isCarbCalculatorRowStarted)
      .map((row) => {
        const total = calculateCarbCalculatorRowTotal(row);
        if (total == null) return null;
        if (row.sourceType === 'food') {
          return normalizeMealComponent({
            componentType: 'food',
            foodId: row.foodId,
            nameSnapshot: row.name,
            emojiSnapshot: row.emoji,
            servingLabelSnapshot: row.servingLabel,
            brandSnapshot: row.brand,
            sourceTypeSnapshot: row.sourceTypeSnapshot,
            sourceNameSnapshot: row.sourceNameSnapshot,
            quantity: row.qty,
            carbsPerServing: row.carbs,
            carbTotal: total,
          });
        }
        return normalizeMealComponent({
          componentType: 'manual',
          nameSnapshot: row.name || 'Manual Amount',
          quantity: row.qty,
          carbsPerServing: row.carbs,
          carbTotal: total,
        });
      })
      .filter(Boolean);
  }

  function mergeCarbCalculatorRows(rows = [], incomingRows = []) {
    const merged = normalizeCarbCalculatorRows(rows).filter(isCarbCalculatorRowStarted);
    normalizeCarbCalculatorRows(incomingRows).filter(isCarbCalculatorRowStarted).forEach((incoming) => {
      const existing = incoming.sourceType === 'food' && incoming.foodId
        ? merged.find((row) => row.sourceType === 'food' && row.foodId === incoming.foodId)
        : incoming.sourceType === 'meal' && incoming.mealId
          ? merged.find((row) => row.sourceType === 'meal' && row.mealId === incoming.mealId && row.carbs === incoming.carbs)
          : null;
      if (existing) {
        existing.qty = String(Math.min(CARB_CALCULATOR_MAX_QTY, Number(existing.qty) + Number(incoming.qty)));
      } else if (merged.length === 0 && incoming.sourceType === 'food') {
        merged.push({ ...incoming, id: incoming.id || createId() });
      } else {
        merged.push({ ...incoming, id: incoming.id || createId() });
      }
    });
    return normalizeCarbCalculatorRows(merged);
  }

  function carbRowsFromMealComponents(components = []) {
    const rows = (Array.isArray(components) ? components : [])
      .map(normalizeMealComponent)
      .filter(Boolean)
      .map((component) => ({
        id: createId(),
        sourceType: component.componentType === 'food' ? 'food' : 'manual',
        foodId: component.foodId || '',
        name: component.nameSnapshot || '',
        emoji: component.emojiSnapshot || '',
        servingLabel: component.servingLabelSnapshot || '',
        brand: component.brandSnapshot || '',
        sourceTypeSnapshot: component.sourceTypeSnapshot || '',
        sourceNameSnapshot: component.sourceNameSnapshot || '',
        qty: isValidCarbCalculatorQuantity(component.quantity) ? String(component.quantity) : '1',
        carbs: isValidCarbCalculatorQuantity(component.quantity) && normalizeNumber(component.carbsPerServing) != null
          ? formatCarbAmount(component.carbsPerServing)
          : formatCarbAmount(component.carbTotal),
      }));
    return normalizeCarbCalculatorRows(rows);
  }

  function carbRowFromFood(food) {
    const normalized = normalizeFoodLibraryItem(food);
    if (!normalized) return null;
    return normalizeCarbCalculatorRow({
      id: createId(),
      sourceType: 'food',
      foodId: normalized.id,
      name: normalized.name,
      emoji: normalized.emoji,
      servingLabel: normalized.servingLabel,
      brand: normalized.brand,
      sourceTypeSnapshot: normalized.sourceType,
      sourceNameSnapshot: normalized.sourceName,
      qty: '1',
      carbs: formatCarbAmount(normalized.carbs),
    });
  }

  function carbRowFromSavedMeal(meal) {
    const normalized = normalizeSavedMeal(meal);
    if (!normalized) return null;
    // A meal has one saved amount, not a recipe serving-count contract.
    // Freeze its authoritative total; persistence uses the existing labeled
    // manual-component snapshot, never a live meal reference or ingredients twice.
    return normalizeCarbCalculatorRow({
      id: createId(), sourceType: 'meal', mealId: normalized.id,
      name: normalized.name, emoji: normalized.emoji, servingLabel: 'saved amount',
      qty: '1', carbs: formatCarbAmount(normalized.totalCarbs),
    });
  }

  function getCorrectionDose({ bloodSugar, insulinPlan }) {
    const glucoseText = String(bloodSugar ?? '').trim();
    if (!isWholePositiveGlucose(glucoseText)) {
      return {
        status: 'unavailable',
        correctionUnits: null,
        matchedRange: null,
        message: 'Enter a positive whole-number blood sugar to see correction guidance.',
      };
    }
    const glucose = Number(glucoseText);
    const matches = (insulinPlan?.correctionRanges || []).filter((range) => {
      const aboveMinimum = range.minGlucose == null || glucose >= range.minGlucose;
      const belowMaximum = range.maxGlucose == null || glucose <= range.maxGlucose;
      return aboveMinimum && belowMaximum;
    });
    if (matches.length !== 1) {
      return {
        status: 'outside-configured-range',
        correctionUnits: null,
        matchedRange: null,
        message: 'Reading is outside the configured correction table.',
      };
    }
    return {
      status: 'calculated',
      correctionUnits: Number(matches[0].correctionUnits),
      matchedRange: { ...matches[0] },
      message: '',
    };
  }

  function calculateCarbDose(totalCarbs, ratioGrams = DEFAULT_INSULIN_CARB_RATIO_GRAMS, options = {}) {
    const carbs = normalizeNumber(totalCarbs) ?? 0;
    const ratio = normalizeNumber(ratioGrams);
    const roundingMode = normalizeDoseRoundingMode(options.roundingMode);
    const doseIncrementUnits = normalizeDoseIncrement(options.doseIncrementUnits);
    if (!ratio || ratio <= 0) {
      return {
        status: 'unavailable',
        totalCarbs: carbs,
        insulinCarbRatioGrams: ratio,
        rawCarbDose: null,
        roundedCarbDose: null,
        doseRoundingMode: roundingMode,
        doseIncrementUnits,
        message: 'Insulin-to-carb ratio must be greater than zero.',
      };
    }
    const rawCarbDose = carbs / ratio;
    return {
      status: 'calculated',
      totalCarbs: carbs,
      insulinCarbRatioGrams: ratio,
      rawCarbDose,
      roundedCarbDose: applyConfiguredDoseRounding(rawCarbDose, roundingMode, doseIncrementUnits),
      doseRoundingMode: roundingMode,
      doseIncrementUnits,
      message: '',
    };
  }

  function calculateMealSuggestedDose({ bloodSugar, totalCarbs, insulinPlan, entryType = 'Breakfast', recordTimestamp = Date.now() }) {
    const roundingMode = getDoseRoundingMode(insulinPlan);
    const doseIncrementUnits = getDoseIncrementUnits(insulinPlan);
    const minimumAllowableDoseUnits = getMinimumAllowableDoseUnits(insulinPlan);
    const carbDose = calculateCarbDose(totalCarbs, getInsulinCarbRatioGrams(insulinPlan), { roundingMode, doseIncrementUnits });
    const correction = getCorrectionDose({ bloodSugar, insulinPlan });
    if (carbDose.status !== 'calculated' || correction.status !== 'calculated') {
      return {
        status: correction.status === 'outside-configured-range' ? correction.status : 'unavailable',
        ...carbDose,
        correctionUnits: correction.correctionUnits,
        suggestedTotalUnits: null,
        rawAggregateDose: null,
        doseRoundingMode: roundingMode,
        doseIncrementUnits,
        minimumAllowableDoseUnits,
        minimumDoseWarning: '',
        matchedRange: correction.matchedRange,
        message: correction.message || carbDose.message,
      };
    }
    const hasPositiveCarbs = (normalizeNumber(totalCarbs) ?? 0) > 0;
    const temporaryEatingAdjustmentApplied = hasPositiveCarbs && isTemporaryEatingAdjustmentActive(insulinPlan, entryType, recordTimestamp);
    const temporaryEatingAdjustmentUnits = temporaryEatingAdjustmentApplied
      ? normalizeTemporaryEatingAdjustment(insulinPlan.temporaryEatingAdjustment).units
      : 0;
    const rawAggregateDose = carbDose.rawCarbDose + correction.correctionUnits;
    const roundedBaseDose = applyConfiguredDoseRounding(rawAggregateDose, roundingMode, doseIncrementUnits);
    const suggestedTotalUnits = roundedBaseDose + temporaryEatingAdjustmentUnits;
    const minimumDoseWarning = getMinimumDoseWarning(suggestedTotalUnits, minimumAllowableDoseUnits);
    return {
      status: 'calculated',
      ...carbDose,
      correctionUnits: correction.correctionUnits,
      temporaryEatingAdjustmentApplied,
      temporaryEatingAdjustmentUnits,
      temporaryEatingAdjustmentMessage: hasPositiveCarbs ? '' : 'Temp adjustment: Not applied — no carbs entered',
      rawAggregateDose,
      roundedBaseDose,
      suggestedTotalUnits,
      doseRoundingMode: roundingMode,
      doseIncrementUnits,
      minimumAllowableDoseUnits,
      minimumDoseWarning,
      matchedRange: correction.matchedRange,
      message: minimumDoseWarning || 'Based on the current clinician-provided insulin plan. Confirm the dose before giving insulin.',
    };
  }

  function calculateSnackSuggestedDose({ totalCarbs, insulinPlan, entryType = 'Snack', recordTimestamp = Date.now() }) {
    const carbs = normalizeNumber(totalCarbs) ?? 0;
    const roundingMode = getDoseRoundingMode(insulinPlan);
    const doseIncrementUnits = getDoseIncrementUnits(insulinPlan);
    const minimumAllowableDoseUnits = getMinimumAllowableDoseUnits(insulinPlan);
    const carbDose = calculateCarbDose(carbs, getInsulinCarbRatioGrams(insulinPlan), { roundingMode, doseIncrementUnits });
    const hasPositiveCarbs = carbs > 0;
    const temporaryEatingAdjustmentApplied = hasPositiveCarbs && isTemporaryEatingAdjustmentActive(insulinPlan, entryType, recordTimestamp);
    const temporaryEatingAdjustmentUnits = temporaryEatingAdjustmentApplied
      ? normalizeTemporaryEatingAdjustment(insulinPlan.temporaryEatingAdjustment).units
      : 0;
    const rawAggregateDose = carbDose.rawCarbDose;
    const roundedBaseDose = rawAggregateDose == null ? null : applyConfiguredDoseRounding(rawAggregateDose, roundingMode, doseIncrementUnits);
    const suggestedTotalUnits = roundedBaseDose == null ? null : roundedBaseDose + temporaryEatingAdjustmentUnits;
    const minimumDoseWarning = getMinimumDoseWarning(suggestedTotalUnits, minimumAllowableDoseUnits);
    return {
      status: carbDose.status,
      ...carbDose,
      correctionUnits: null,
      temporaryEatingAdjustmentApplied,
      temporaryEatingAdjustmentUnits,
      temporaryEatingAdjustmentMessage: hasPositiveCarbs ? '' : 'Temp adjustment: Not applied — no carbs entered',
      rawAggregateDose,
      roundedBaseDose,
      suggestedTotalUnits,
      doseRoundingMode: roundingMode,
      doseIncrementUnits,
      minimumAllowableDoseUnits,
      minimumDoseWarning,
      matchedRange: null,
      message: minimumDoseWarning || carbDose.message || 'Snack carb coverage only. Snacks do not receive correction insulin.',
    };
  }

  function getMissingInsulinPlanFields(plan) {
    const source = plan && typeof plan === 'object' ? plan : {};
    const missing = [];
    const required = [
      ['id', 'Plan ID'],
      ['name', 'Plan name'],
      ['effectiveFrom', 'Effective from'],
      ['effectiveTo', 'Effective to'],
      ['bedtimeBaseUnits', 'Bedtime long-acting'],
      ['bedtimeBaseUnitsMigratedTo17', 'Migrated-to-17 flag'],
      ['insulinCarbRatioGrams', 'I:C ratio'],
      ['doseRoundingMode', 'Rounding'],
      ['doseIncrementUnits', 'Dose increment'],
      ['minimumAllowableDoseUnits', 'Minimum allowable dose'],
      ['targetGlucoseMin', 'Target minimum'],
      ['targetGlucoseMax', 'Target maximum'],
      ['supportedMealTypes', 'Supported meal types'],
      ['correctionRanges', 'Correction table'],
      ['temporaryEatingAdjustment', 'Temporary adjustment'],
    ];
    required.forEach(([key, label]) => {
      if (!Object.hasOwn(source, key)) missing.push(label);
    });
    // A present-but-empty/non-string ID is not an identity: treat it as
    // missing so verification fails closed (NOT_VERIFIED) instead of
    // comparing a substituted ID. The sync module likewise substitutes the
    // default plan ID for a missing ID, which must never silently verify.
    if (typeof source.id !== 'string' || !source.id) missing.push('Plan ID');
    if (!source.mealBaseUnitsByType || typeof source.mealBaseUnitsByType !== 'object') {
      missing.push('Meal base doses');
    } else {
      MEAL_TYPES.forEach((type) => {
        if (!Object.hasOwn(source.mealBaseUnitsByType, type)) missing.push(`${type} base dose`);
      });
    }
    const adjustment = source.temporaryEatingAdjustment;
    if (!adjustment || typeof adjustment !== 'object') {
      missing.push('Temporary adjustment');
    } else {
      ['enabled', 'units', 'startsAt', 'endsAt', 'contexts'].forEach((key) => {
        if (!Object.hasOwn(adjustment, key)) missing.push(`Temporary adjustment ${key}`);
      });
    }
    return [...new Set(missing)];
  }

  function getInsulinPlanCompleteness(plan) {
    const known = plan && typeof plan === 'object' ? insulinPlanCompleteness.get(plan) : null;
    if (known) return known;
    const missing = getMissingInsulinPlanFields(plan);
    return { complete: missing.length === 0, missing };
  }

  function normalizeInsulinPlan(plan) {
    if (!plan || typeof plan !== 'object') return null;
    const inheritedCompleteness = insulinPlanCompleteness.get(plan);
    const missingFields = inheritedCompleteness?.missing || getMissingInsulinPlanFields(plan);
    const isLegacySeededPlan = plan.id === DEFAULT_INSULIN_PLAN.id
      && normalizeNumber(plan.bedtimeBaseUnits) === LEGACY_DEFAULT_INSULIN_GUIDANCE.bedtimeBaseUnits
      && normalizeNumber(plan.insulinCarbRatioGrams) === LEGACY_DEFAULT_INSULIN_GUIDANCE.insulinCarbRatioGrams
      && normalizeDoseRoundingMode(plan.doseRoundingMode) === LEGACY_DEFAULT_INSULIN_GUIDANCE.doseRoundingMode
      && normalizeNumber(plan.minimumAllowableDoseUnits) === LEGACY_DEFAULT_INSULIN_GUIDANCE.minimumAllowableDoseUnits;
    const sourcePlan = isLegacySeededPlan
      ? { ...plan, bedtimeBaseUnits: DEFAULT_BEDTIME_BASE_UNITS, insulinCarbRatioGrams: DEFAULT_INSULIN_CARB_RATIO_GRAMS, doseRoundingMode: DEFAULT_DOSE_ROUNDING_MODE, minimumAllowableDoseUnits: DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS }
      : plan;
    const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(sourcePlan.effectiveFrom || ''))
      ? sourcePlan.effectiveFrom
      : DEFAULT_PLAN_EFFECTIVE_FROM;
    const effectiveTo = /^\d{4}-\d{2}-\d{2}$/.test(String(sourcePlan.effectiveTo || ''))
      ? sourcePlan.effectiveTo
      : null;
    const correctionRanges = Array.isArray(sourcePlan.correctionRanges)
      ? sourcePlan.correctionRanges.map(normalizeCorrectionRange).filter(Boolean)
      : [];
    const normalizedCorrectionRanges = correctionRanges;
    const supportedMealTypes = Array.isArray(sourcePlan.supportedMealTypes)
      ? sourcePlan.supportedMealTypes.filter((type) => MEAL_TYPES.includes(type))
      : [...MEAL_TYPES];
    const mealBaseUnitsByType = getMealBaseUnitsByType(sourcePlan);
    const nowTimestamp = new Date().toISOString();
    const normalized = {
      ...sourcePlan,
      id: typeof sourcePlan.id === 'string' && sourcePlan.id ? sourcePlan.id : createId(),
      name: String(sourcePlan.name || DEFAULT_INSULIN_PLAN.name).trim().slice(0, 80),
      effectiveFrom,
      effectiveTo,
      mealBaseUnitsByType,
      mealBaseUnits: mealBaseUnitsByType.Breakfast,
      bedtimeBaseUnits: getBedtimeBaseUnits(sourcePlan),
      bedtimeBaseUnitsMigratedTo17: sourcePlan.bedtimeBaseUnitsMigratedTo17 === true,
      insulinCarbRatioGrams: getInsulinCarbRatioGrams(sourcePlan),
      doseRoundingMode: getDoseRoundingMode(sourcePlan),
      doseIncrementUnits: getDoseIncrementUnits(sourcePlan),
      minimumAllowableDoseUnits: getMinimumAllowableDoseUnits(sourcePlan),
      temporaryEatingAdjustment: normalizeTemporaryEatingAdjustment(sourcePlan.temporaryEatingAdjustment),
      supportedMealTypes: supportedMealTypes.length ? supportedMealTypes : [...MEAL_TYPES],
      correctionRanges: normalizedCorrectionRanges.length ? normalizedCorrectionRanges : DEFAULT_INSULIN_PLAN.correctionRanges.map((range) => ({ ...range })),
      notes: sanitizeNotes(sourcePlan.notes),
      createdAt: toIsoTimestamp(sourcePlan.createdAt, nowTimestamp),
      updatedAt: toIsoTimestamp(sourcePlan.updatedAt, nowTimestamp),
    };
    insulinPlanCompleteness.set(normalized, {
      complete: missingFields.length === 0,
      missing: [...missingFields],
    });
    return normalized;
  }

  function createSharedInsulinPlanSnapshot(plan = getCurrentPlan()) {
    return clonePlanSnapshot(normalizeInsulinPlan(plan || DEFAULT_INSULIN_PLAN));
  }

  function createSharedSettingsSnapshot({ plan = getCurrentPlan(), settings = trackerData.settings || {}, version = syncRepository?.getSharedSettings?.()?.version || null } = {}) {
    return {
      schemaVersion: SHARED_SETTINGS_SCHEMA_VERSION,
      patientName: String(settings.patientName || '').trim().slice(0, 80),
      patientBirthDate: /^\d{4}-\d{2}-\d{2}$/.test(String(settings.patientBirthDate || '')) ? settings.patientBirthDate : '',
      clinicName: String(settings.clinicName || '').trim().slice(0, 120),
      clinicPhone: String(settings.clinicPhone || '').trim().slice(0, 40),
      insulinPlan: createSharedInsulinPlanSnapshot(plan),
      version,
    };
  }

  function getDoseAffectingInsulinPlanSnapshot(plan) {
    const snapshot = createSharedInsulinPlanSnapshot(plan);
    if (!snapshot) return null;
    return {
      id: snapshot.id,
      effectiveFrom: snapshot.effectiveFrom,
      effectiveTo: snapshot.effectiveTo,
      mealBaseUnitsByType: snapshot.mealBaseUnitsByType,
      mealBaseUnits: snapshot.mealBaseUnits,
      bedtimeBaseUnits: snapshot.bedtimeBaseUnits,
      bedtimeBaseUnitsMigratedTo17: snapshot.bedtimeBaseUnitsMigratedTo17,
      insulinCarbRatioGrams: snapshot.insulinCarbRatioGrams,
      doseRoundingMode: snapshot.doseRoundingMode,
      doseIncrementUnits: snapshot.doseIncrementUnits,
      minimumAllowableDoseUnits: snapshot.minimumAllowableDoseUnits,
      targetGlucoseMin: snapshot.targetGlucoseMin,
      targetGlucoseMax: snapshot.targetGlucoseMax,
      supportedMealTypes: snapshot.supportedMealTypes,
      correctionRanges: snapshot.correctionRanges,
      temporaryEatingAdjustment: snapshot.temporaryEatingAdjustment,
    };
  }

  function stableJson(value) {
    if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }

  // Mirrors sharedInsulinPlanMeaning in js/lee-lees-tracker-sync.js: the field
  // set the shared-settings sync fingerprint compares. It deliberately
  // excludes the plan ID (and createdAt/updatedAt), so a plan whose meaning
  // is unchanged is a sync no-op and must keep its existing ID — minting a
  // new one would diverge from the authoritative ID with no upload to heal
  // it, and insulin-plan verification (which does compare ID) would block
  // suggested doses. Keep this field list in step with the sync module.
  function getInsulinPlanMeaningSnapshot(plan) {
    const snapshot = clonePlanSnapshot(normalizeInsulinPlan(plan));
    if (!snapshot) return null;
    return {
      name: snapshot.name,
      effectiveFrom: snapshot.effectiveFrom,
      effectiveTo: snapshot.effectiveTo,
      mealBaseUnitsByType: snapshot.mealBaseUnitsByType,
      mealBaseUnits: snapshot.mealBaseUnits,
      bedtimeBaseUnits: snapshot.bedtimeBaseUnits,
      insulinCarbRatioGrams: snapshot.insulinCarbRatioGrams,
      doseRoundingMode: snapshot.doseRoundingMode,
      doseIncrementUnits: snapshot.doseIncrementUnits,
      minimumAllowableDoseUnits: snapshot.minimumAllowableDoseUnits,
      temporaryEatingAdjustment: snapshot.temporaryEatingAdjustment,
      targetGlucoseMin: snapshot.targetGlucoseMin,
      targetGlucoseMax: snapshot.targetGlucoseMax,
      supportedMealTypes: snapshot.supportedMealTypes,
      correctionRanges: snapshot.correctionRanges,
      notes: sanitizeNotes(snapshot.notes),
    };
  }

  function insulinPlansHaveSameMeaning(left, right) {
    return stableJson(getInsulinPlanMeaningSnapshot(left))
      === stableJson(getInsulinPlanMeaningSnapshot(right));
  }

  const INSULIN_PLAN_COMPARISON_FIELDS = [
    ['id', 'Plan ID'],
    ['effectiveFrom', 'Effective from'],
    ['effectiveTo', 'Effective to'],
    ['mealBaseUnitsByType', 'Meal base doses'],
    ['mealBaseUnits', 'Breakfast base dose'],
    ['bedtimeBaseUnits', 'Bedtime long-acting'],
    ['bedtimeBaseUnitsMigratedTo17', 'Migrated-to-17'],
    ['insulinCarbRatioGrams', 'I:C ratio'],
    ['doseRoundingMode', 'Rounding'],
    ['doseIncrementUnits', 'Increment'],
    ['minimumAllowableDoseUnits', 'Minimum allowable dose'],
    ['targetGlucoseMin', 'Target minimum'],
    ['targetGlucoseMax', 'Target maximum'],
    ['supportedMealTypes', 'Supported meal types'],
    ['correctionRanges', 'Correction table'],
    ['temporaryEatingAdjustment.enabled', 'Temporary adjustment'],
    ['temporaryEatingAdjustment.units', 'Adjustment amount'],
    ['temporaryEatingAdjustment.startsAt', 'Adjustment start'],
    ['temporaryEatingAdjustment.endsAt', 'Adjustment end'],
    ['temporaryEatingAdjustment.contexts', 'Adjustment contexts'],
  ];

  function getNestedValue(source, path) {
    return path.split('.').reduce((value, key) => value?.[key], source);
  }

  function compareInsulinPlansForVerification(localPlan, serverPlan) {
    const localCompleteness = getInsulinPlanCompleteness(localPlan);
    const serverCompleteness = getInsulinPlanCompleteness(serverPlan);
    const localSnapshot = getDoseAffectingInsulinPlanSnapshot(localPlan);
    const serverSnapshot = getDoseAffectingInsulinPlanSnapshot(serverPlan);
    const mismatchedEntries = INSULIN_PLAN_COMPARISON_FIELDS
      .filter(([path]) => stableJson(getNestedValue(localSnapshot, path)) !== stableJson(getNestedValue(serverSnapshot, path)));
    const mismatchedPaths = mismatchedEntries.map(([path]) => path);
    const mismatchedFields = mismatchedEntries.map(([, label]) => label);
    if (!localCompleteness.complete || !serverCompleteness.complete) {
      return {
        complete: false,
        mismatchedPaths,
        mismatchedFields,
        missingLocalFields: localCompleteness.missing,
        missingServerFields: serverCompleteness.missing,
        localPlan: localSnapshot,
        serverPlan: serverSnapshot,
      };
    }
    return {
      complete: true,
      matched: mismatchedFields.length === 0,
      mismatchedPaths,
      mismatchedFields,
      missingLocalFields: [],
      missingServerFields: [],
      localPlan: localSnapshot,
      serverPlan: serverSnapshot,
    };
  }

  function evaluateInsulinPlanVerification({ localPlan, authoritative, syncState = {}, sharedSettingsStatus = {} } = {}) {
    const checkedAt = new Date().toISOString();
    const base = {
      status: INSULIN_PLAN_VERIFICATION_STATUSES.NOT_VERIFIED,
      checkedAt,
      serverVersion: authoritative?.settings?.version || null,
      serverUpdatedAt: authoritative?.settings?.updatedAt || null,
      fetchedAt: authoritative?.fetchedAt || null,
      localPlan: getDoseAffectingInsulinPlanSnapshot(localPlan),
      serverPlan: authoritative?.settings?.insulinPlan ? getDoseAffectingInsulinPlanSnapshot(authoritative.settings.insulinPlan) : null,
      mismatchedPaths: [],
      mismatchedFields: [],
      reasons: [],
    };
    if (!syncState.configured || !syncState.signedIn) {
      base.reasons.push('An authenticated shared-settings session is required.');
      return base;
    }
    if (sharedSettingsStatus.pendingCount || syncState.sharedSettingsPendingCount) {
      base.reasons.push('A shared-settings write is still pending.');
      return base;
    }
    // Only shared-settings conflicts gate verification. syncState.conflictCount
    // totals every conflict, including local record conflicts, which must not
    // block the suggested dose or be mislabeled as a shared-settings conflict.
    if (sharedSettingsStatus.conflictCount || syncState.sharedSettingsStatus?.conflictCount) {
      base.reasons.push('A shared-settings conflict needs review.');
      return base;
    }
    if (sharedSettingsStatus.lastFetchError) {
      base.reasons.push(sharedSettingsStatus.lastFetchError);
      return base;
    }
    if (!authoritative?.settings || !authoritative.settings.version) {
      base.reasons.push('No authoritative shared-settings revision has been successfully fetched.');
      return base;
    }
    const comparison = compareInsulinPlansForVerification(localPlan, authoritative.sourcePlan || authoritative.settings.insulinPlan);
    base.localPlan = comparison.localPlan;
    base.serverPlan = comparison.serverPlan;
    base.mismatchedPaths = comparison.mismatchedPaths;
    base.mismatchedFields = comparison.mismatchedFields;
    if (!comparison.complete) {
      base.reasons.push('Required dose-affecting insulin-plan data is incomplete.');
      if (comparison.missingLocalFields.length) base.reasons.push(`Missing on this device: ${comparison.missingLocalFields.join(', ')}.`);
      if (comparison.missingServerFields.length) base.reasons.push(`Missing from Supabase: ${comparison.missingServerFields.join(', ')}.`);
      return base;
    }
    if (!comparison.matched) {
      base.status = INSULIN_PLAN_VERIFICATION_STATUSES.MISMATCH;
      base.reasons.push(`Dose-affecting fields differ: ${comparison.mismatchedFields.join(', ')}.`);
      return base;
    }
    base.status = INSULIN_PLAN_VERIFICATION_STATUSES.VERIFIED;
    base.reasons.push('The active dose-affecting plan matches the fetched authoritative revision.');
    return base;
  }

  function getInsulinPlanVerification({ localPlan = getActiveInsulinPlan(), refresh = true } = {}) {
    const authoritative = syncRepository?.getLatestFetchedSharedSettings?.() || null;
    const sharedSettingsStatus = getSharedSettingsStatus();
    const result = evaluateInsulinPlanVerification({
      localPlan,
      authoritative,
      syncState: syncStatus,
      sharedSettingsStatus,
    });
    const signature = stableJson({
      status: result.status,
      serverVersion: result.serverVersion,
      localPlan: result.localPlan,
      serverPlan: result.serverPlan,
      reasons: result.reasons,
    });
    if (refresh && result.status === INSULIN_PLAN_VERIFICATION_STATUSES.VERIFIED && signature !== lastVerifiedPlanSignature) {
      lastSuccessfulInsulinPlanVerificationAt = result.checkedAt;
      lastVerifiedPlanSignature = signature;
    }
    return {
      ...result,
      lastSuccessfulVerificationAt: lastSuccessfulInsulinPlanVerificationAt,
      sharedSettingsStatus,
      syncStatus: { ...syncStatus },
      deviceIdentity: syncRepository?.getDeviceIdentity?.() || syncStatus.deviceIdentity || '',
      installationId: syncRepository?.getDeviceInstallationId?.() || '',
      platform: syncRepository?.getDevicePlatform?.() || '',
      deviceLabel: syncRepository?.getDeviceLabel?.() || '',
      environment: syncRepository?.getAppEnvironment?.() || window.location?.hostname || 'Unknown',
      appVersion: syncRepository?.getAppVersion?.() || '1.0.0',
      refresh,
    };
  }

  function mergeSharedInsulinPlan(current, sharedPlan) {
    const normalizedPlan = normalizeInsulinPlan(sharedPlan || DEFAULT_INSULIN_PLAN);
    if (!normalizedPlan) return current;
    const nextPlans = (current.insulinPlans || []).map((plan) => (
      plan.id === normalizedPlan.id ? normalizedPlan : plan
    ));
    if (!nextPlans.some((plan) => plan.id === normalizedPlan.id)) {
      nextPlans.push(normalizedPlan);
    }
    return {
      ...current,
      insulinPlans: dedupePlans(nextPlans),
      activeInsulinPlanId: normalizedPlan.id,
    };
  }

  function applySharedSettingsToDocument(current, settings) {
    const source = settings && typeof settings === 'object' ? settings : {};
    const sharedPlan = source.insulinPlan || DEFAULT_INSULIN_PLAN;
    return mergeSharedInsulinPlan({
      ...current,
      settings: {
        ...(current.settings || {}),
        patientName: source.patientName || '',
        patientBirthDate: source.patientBirthDate || '',
        clinicName: source.clinicName || '',
        clinicPhone: source.clinicPhone || '',
        glucoseTargetMin: sharedPlan.targetGlucoseMin ?? DEFAULT_TARGET_GLUCOSE_MIN,
        glucoseTargetMax: sharedPlan.targetGlucoseMax ?? DEFAULT_TARGET_GLUCOSE_MAX,
      },
    }, sharedPlan);
  }

  function isLowGlucoseRecord(record) {
    return record?.type === 'Low Glucose' || Object.hasOwn(record || {}, 'lowGlucoseEpisode');
  }

  function clearLowGlucoseInsulin(record) {
    return { ...record, ...Object.fromEntries(LOW_GLUCOSE_INSULIN_FIELDS.map(key => [key, null])),
      temporaryEatingAdjustmentApplied: false, temporaryEatingAdjustmentMessage: '',
      minimumDoseWarning: '', insulinType: '', doseCalculationStatus: 'not-applicable' };
  }

  function lowGlucoseDoseResult() {
    return { status: 'not-applicable', baseUnits: null, correctionUnits: null, carbDoseUnits: null,
      suggestedTotalUnits: null, rawCarbDose: null, rawAggregateDose: null, roundedBaseDose: null,
      temporaryEatingAdjustmentApplied: false, temporaryEatingAdjustmentUnits: null,
      insulinPlanId: null, insulinPlanSnapshot: null, message: '' };
  }

  function isSupportedLowGlucoseEpisode(episode) {
    const objectOrNull = value => value === null || (value && typeof value === 'object' && !Array.isArray(value));
    if (!episode || episode.version !== 1 || !Array.isArray(episode.rechecks)
      || !['thresholdSnapshot', 'closure', 'pendingRecheck'].every(key => Object.hasOwn(episode, key) && objectOrNull(episode[key]))) return false;
    if (episode.closure && !['recovery-confirmed', 'ended-without-confirmed-recovery'].includes(episode.closure.kind)) return false;
    if (episode.pendingRecheck && (!episode.pendingRecheck.id || !episode.pendingRecheck.sourceRoundId
      || !Number.isFinite(Date.parse(episode.pendingRecheck.startedAt)) || !Number.isFinite(Date.parse(episode.pendingRecheck.dueAt)))) return false;
    const ids = new Set();
    return episode.rechecks.every(round => {
      if (!round || typeof round.id !== 'string' || !round.id || ids.has(round.id)
        || !Number.isFinite(Date.parse(round.recordTimestamp)) || !Number.isFinite(Number(round.bloodSugar)) || !(Number(round.bloodSugar) > 0)
        || (round.carbs != null && (!Number.isFinite(Number(round.carbs)) || Number(round.carbs) < 0))) return false;
      ids.add(round.id);
      return true;
    });
  }

  function resolveLowGlucoseThreshold(settings = trackerData.settings || {}, plan = null, timestamp = Date.now()) {
    const status = getSharedSettingsStatus();
    if (status.conflictCount) return null;
    // Historical entry creation cannot claim today's configuration applied then.
    if (getLocalDateKey(new Date(timestamp)) !== getLocalDateKey(new Date())) return null;
    const value = settings.glucoseTargetMin ?? settings.targetGlucoseMin ?? settings.targetRangeMin;
    const low = normalizeBloodSugar(value ?? plan?.targetGlucoseMin);
    return low > 0 ? { lowMgDl: low, source: value != null ? 'configured-target-range' : 'plan',
      ...(value == null && plan?.id ? { planId: plan.id } : {}) } : null;
  }

  function createLowGlucoseEpisode(thresholdSnapshot = null) {
    return { version: 1, thresholdSnapshot, rechecks: [], closure: null, pendingRecheck: null };
  }

  function deriveLowGlucoseEpisode(record) {
    const episode = record.lowGlucoseEpisode;
    if (!isSupportedLowGlucoseEpisode(episode)) return null;
    const rounds = episode.rechecks.slice().sort((a, b) => Date.parse(a.recordTimestamp) - Date.parse(b.recordTimestamp));
    const threshold = normalizeBloodSugar(episode.thresholdSnapshot?.lowMgDl);
    const initialTime = Date.parse(record.recordTimestamp);
    const eligible = threshold > 0 ? rounds.filter(round => round.bloodSugar >= threshold && Date.parse(round.recordTimestamp) >= initialTime) : [];
    const reference = rounds.find(round => round.id === episode.closure?.recheckId);
    const confirmed = episode.closure?.kind === 'recovery-confirmed' && eligible.includes(reference);
    const manual = episode.closure?.kind === 'ended-without-confirmed-recovery';
    const firstRecovery = confirmed ? eligible[0] : null;
    const recordedCarbs = [record.mealCarbs, ...rounds.map(round => round.carbs)].map(normalizeNumber).filter(value => value != null);
    const readings = [Number(record.bloodSugar), ...rounds.map(round => Number(round.bloodSugar))].filter(value => Number.isFinite(value) && value > 0);
    return { rounds, threshold: threshold > 0 ? threshold : null, eligible,
      status: confirmed ? 'Recovery Confirmed' : manual ? 'Ended Without Confirmed Recovery' : 'Open',
      latest: rounds.length ? rounds.at(-1).bloodSugar : record.bloodSugar,
      lowest: readings.length ? Math.min(...readings) : null,
      totalCarbs: recordedCarbs.length ? recordedCarbs.reduce((sum, value) => sum + value, 0) : null,
      durationMinutes: firstRecovery ? (Date.parse(firstRecovery.recordTimestamp) - initialTime) / 60000 : null,
      suspiciousChronology: rounds.some(round => Date.parse(round.recordTimestamp) < initialTime),
      invalidClosure: Boolean(episode.closure && !confirmed && !manual) };
  }

  function updateLowGlucoseRound(record, round) {
    const episode = record.lowGlucoseEpisode;
    if (!isSupportedLowGlucoseEpisode(episode)) throw new Error('This episode requires a newer compatible LLT version.');
    const rechecks = [...episode.rechecks];
    const index = rechecks.findIndex(item => item.id === round.id);
    if (index < 0) rechecks.push(round); else rechecks[index] = round;
    let next = { ...record, lowGlucoseEpisode: { ...episode, rechecks, pendingRecheck: null } };
    if (!isSupportedLowGlucoseEpisode(next.lowGlucoseEpisode)) throw new Error('Enter a valid recheck observation, timestamp and nonnegative treatment carbs.');
    if (deriveLowGlucoseEpisode(next)?.invalidClosure) next.lowGlucoseEpisode.closure = null;
    return next;
  }

  function closeLowGlucoseEpisode(record, kind) {
    if (!['recovery-confirmed', 'ended-without-confirmed-recovery'].includes(kind)) throw new Error('Unsupported episode outcome.');
    const derived = deriveLowGlucoseEpisode(record);
    if (!derived) throw new Error('This episode requires a newer compatible LLT version.');
    const reference = derived.eligible[0];
    if (kind === 'recovery-confirmed' && !reference) throw new Error('A documented recheck at or above the episode threshold is required.');
    return { ...record, lowGlucoseEpisode: { ...record.lowGlucoseEpisode, pendingRecheck: null,
      closure: { kind, ...(kind === 'recovery-confirmed' ? { recheckId: reference.id } : {}), confirmedAt: new Date().toISOString() } } };
  }

  window.LeeLeeTrackerLowGlucose = Object.freeze({ isLowGlucoseRecord, isSupportedLowGlucoseEpisode,
    clearLowGlucoseInsulin, lowGlucoseDoseResult, resolveLowGlucoseThreshold, createLowGlucoseEpisode,
    deriveLowGlucoseEpisode, updateLowGlucoseRound, closeLowGlucoseEpisode });

  function normalizeDoseStatus(value) {
    return [
      'calculated',
      'local-development-calculated',
      'unsupported-entry-type',
      'outside-configured-range',
      'manual',
      'not-applicable',
      'unavailable',
    ].includes(value) ? value : 'manual';
  }

  function normalizeRecord(record) {
    if (!record || typeof record !== 'object') return null;
    if (record.type === 'Low Glucose' && isSupportedLowGlucoseEpisode(record.lowGlucoseEpisode)) record = clearLowGlucoseInsulin(record);
    const legacyTimestamp = parseTimestamp(record.timestamp);
    const combinedTimestamp = createLocalTimestamp(record.date, record.time);
    const fallbackTimestamp = Number.isFinite(legacyTimestamp)
      ? legacyTimestamp
      : (combinedTimestamp || Date.now());
    const rawRecordTimestamp = parseTimestamp(record.recordTimestamp);
    const recordTimestamp = Number.isFinite(rawRecordTimestamp) ? rawRecordTimestamp : fallbackTimestamp;
    const rawCreatedAt = parseTimestamp(record.createdAt);
    const rawUpdatedAt = parseTimestamp(record.updatedAt);
    const eventType = normalizeEventType(record.eventType, record);
    const type = normalizeRecordContext(EXTRA_TYPES.includes(record.type) ? record.type : 'Other', eventType);
    const recordDate = new Date(recordTimestamp);
    const date = getLocalDateKey(recordDate);
    const time = getLocalTimeKey(recordDate);
    const administeredInsulinUnits = normalizeNumber(record.administeredInsulinUnits ?? record.insulinUnits);
    const mealComponentsSource = Array.isArray(record.mealComponents)
      ? record.mealComponents
      : (Array.isArray(record.carbComponents) ? record.carbComponents : []);
    const mealComponents = mealComponentsSource.map(normalizeMealComponent).filter(Boolean);
    const foods = Array.isArray(record.foods) ? record.foods.map(normalizeFoodItem).filter(Boolean) : [];
    const mealCarbs = normalizeNumber(record.mealCarbs ?? record.totalCarbs ?? record.carbs)
      ?? (mealComponents.length ? calculateMealComponentTotal(mealComponents) : null)
      ?? (foods.length ? calculateTotalCarbs(foods) : null);
    const activityDurationMinutes = normalizeWholeNumber(record.activityDurationMinutes);
    const activityIntensity = ACTIVITY_INTENSITY_OPTIONS.includes(record.activityIntensity) ? record.activityIntensity : '';
    return {
      ...record,
      id: typeof record.id === 'string' ? record.id : createId(),
      date,
      time,
      eventType,
      type,
      bloodSugar: normalizeBloodSugar(record.bloodSugar),
      insulinUnits: administeredInsulinUnits,
      administeredInsulinUnits,
      mealCarbs,
      foods,
      mealComponents,
      carbComponents: mealComponents,
      totalCarbs: mealCarbs,
      mealDescription: sanitizeShortText(record.mealDescription, 180),
      activityDescription: sanitizeShortText(record.activityDescription, 120),
      activityDurationMinutes,
      activityIntensity,
      suggestedBaseUnits: normalizeNumber(record.suggestedBaseUnits),
      suggestedCarbDoseUnits: normalizeNumber(record.suggestedCarbDoseUnits ?? record.carbDoseUnits ?? record.roundedCarbDose),
      rawCarbDose: normalizeNumber(record.rawCarbDose),
      rawAggregateDose: normalizeNumber(record.rawAggregateDose),
      roundedBaseDose: normalizeNumber(record.roundedBaseDose),
      temporaryEatingAdjustmentApplied: record.temporaryEatingAdjustmentApplied === true,
      temporaryEatingAdjustmentUnits: normalizeNumber(record.temporaryEatingAdjustmentUnits),
      temporaryEatingAdjustmentMessage: sanitizeShortText(record.temporaryEatingAdjustmentMessage, 100),
      doseRoundingMode: record.doseRoundingMode ? normalizeDoseRoundingMode(record.doseRoundingMode) : '',
      doseIncrementUnits: record.doseIncrementUnits == null ? null : normalizeDoseIncrement(record.doseIncrementUnits),
      minimumAllowableDoseUnits: record.minimumAllowableDoseUnits == null ? null : normalizeMinimumAllowableDose(record.minimumAllowableDoseUnits),
      minimumDoseWarning: sanitizeShortText(record.minimumDoseWarning, 160),
      insulinType: normalizeInsulinType(record.insulinType ?? record.insulin_type),
      insulinCarbRatioGrams: normalizeNumber(record.insulinCarbRatioGrams),
      suggestedCorrectionUnits: normalizeNumber(record.suggestedCorrectionUnits),
      suggestedTotalUnits: normalizeNumber(record.suggestedTotalUnits),
      insulinPlanId: typeof record.insulinPlanId === 'string' ? record.insulinPlanId : null,
      insulinPlanSnapshot: record.insulinPlanSnapshot && typeof record.insulinPlanSnapshot === 'object'
        ? clonePlanSnapshot(normalizeInsulinPlan(record.insulinPlanSnapshot))
        : null,
      doseCalculationStatus: normalizeDoseStatus(record.doseCalculationStatus),
      notes: sanitizeNotes(record.notes),
      recordTimestamp: toIsoTimestamp(recordTimestamp, fallbackTimestamp),
      createdAt: toIsoTimestamp(rawCreatedAt, fallbackTimestamp),
      updatedAt: toIsoTimestamp(rawUpdatedAt, fallbackTimestamp),
      version: Number(record.version || 1),
      enteredBy: typeof record.enteredBy === 'string' ? record.enteredBy : (typeof record.entered_by === 'string' ? record.entered_by : 'Unknown'),
      lastEditedBy: typeof record.lastEditedBy === 'string' ? record.lastEditedBy : (typeof record.last_edited_by === 'string' ? record.last_edited_by : null),
      deletedAt: record.deletedAt || record.deleted_at || null,
      deletedBy: record.deletedBy || record.deleted_by || null,
      source: typeof record.source === 'string' ? record.source : 'app',
      clientCreatedAt: toIsoTimestamp(record.clientCreatedAt || record.client_created_at || rawCreatedAt, fallbackTimestamp),
      migrationFingerprint: record.migrationFingerprint || record.migration_fingerprint || null,
      importFingerprint: record.importFingerprint || record.import_fingerprint || null,
      appSchemaVersion: Number(record.appSchemaVersion || record.app_schema_version || TRACKER_SCHEMA_VERSION),
      syncStatus: record.syncStatus || 'local',
      syncError: record.syncError || '',
    };
  }

  function checkStorageAvailability() {
    const testKey = `${TRACKER_STORAGE_KEY}:storage-test`;
    try {
      localStorage.setItem(testKey, 'ok');
      const available = localStorage.getItem(testKey) === 'ok';
      localStorage.removeItem(testKey);
      return { available };
    } catch (error) {
      return { available: false };
    }
  }

  function readStoredJson(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return { exists: false, data: null };
      return { exists: true, data: JSON.parse(raw), raw };
    } catch (error) {
      console.warn(`Lee-Lee’s Tracker could not parse stored data for key ${key}.`);
      return { exists: true, data: null, raw: localStorage.getItem(key), error };
    }
  }

  function readFoodLibraryDraft() {
    const stored = readStoredJson(FOOD_LIBRARY_DRAFT_STORAGE_KEY);
    const source = stored.data && typeof stored.data === 'object' ? stored.data : null;
    return source?.version === 1 && source.draft && typeof source.draft === 'object'
      ? { draft: source.draft, scrollTop: Number(source.scrollTop) || 0 }
      : null;
  }

  function writeFoodLibraryDraft(draft, scrollTop = 0) {
    try {
      localStorage.setItem(FOOD_LIBRARY_DRAFT_STORAGE_KEY, JSON.stringify({ version: 1, draft, scrollTop: Number(scrollTop) || 0, updatedAt: new Date().toISOString() }));
    } catch (error) {
      // Draft recovery is best effort and never blocks normal food entry.
    }
  }

  function clearFoodLibraryDraft() {
    try { localStorage.removeItem(FOOD_LIBRARY_DRAFT_STORAGE_KEY); } catch (error) { /* best effort */ }
  }

  function foodLibraryDraftHasMeaningfulData(draft) {
    return Boolean(draft && (String(draft.name || '').trim() || String(draft.emoji || '').trim() || String(draft.carbs || '').trim() || String(draft.servingLabel || '').trim() || String(draft.brand || '').trim() || draft.favorite));
  }

  function getSharedSyncMigrationMetadata() {
    const stored = readStoredJson(SHARED_SYNC_MIGRATION_KEY);
    const source = stored.data && typeof stored.data === 'object' ? stored.data : {};
    return {
      migrationCompleted: source.migrationCompleted === true,
      migrationCompletedAt: typeof source.migrationCompletedAt === 'string' ? source.migrationCompletedAt : null,
      migrationVersion: Number(source.migrationVersion || 0) || null,
      recordsMigrated: Number(source.recordsMigrated || 0) || 0,
      promptDismissed: source.promptDismissed === true,
      promptDismissedAt: typeof source.promptDismissedAt === 'string' ? source.promptDismissedAt : null,
      welcomeShown: source.welcomeShown === true,
      welcomeShownAt: typeof source.welcomeShownAt === 'string' ? source.welcomeShownAt : null,
      session: source.session && typeof source.session === 'object' ? source.session : null,
    };
  }

  function saveSharedSyncMigrationMetadata(patch) {
    if (!storageAvailability.available) return false;
    const nextMetadata = {
      ...getSharedSyncMigrationMetadata(),
      ...patch,
    };
    try {
      localStorage.setItem(SHARED_SYNC_MIGRATION_KEY, JSON.stringify(nextMetadata));
      return true;
    } catch (error) {
      console.warn('Lee-Lee’s Tracker migration metadata could not be saved on this device.');
      return false;
    }
  }

  function createMigrationFingerprint(record) {
    return record.migrationFingerprint || [
      record.recordTimestamp,
      record.eventType || '',
      record.type,
      record.bloodSugar ?? '',
      record.insulinUnits ?? '',
      record.mealCarbs ?? '',
      record.mealDescription || '',
      record.activityDescription || '',
      record.activityDurationMinutes ?? '',
      record.activityIntensity || '',
      record.notes || '',
    ].join('|');
  }

  function createMigrationSessionKey(record) {
    return `${record.id || 'record'}::${createMigrationFingerprint(record)}`;
  }

  function createMigrationSession(recordsToMigrate) {
    const now = new Date().toISOString();
    const sourceRecordIds = recordsToMigrate.map((record) => record.id);
    const sourceFingerprints = recordsToMigrate.map(createMigrationSessionKey);
    return {
      migrationId: createId(),
      migrationVersion: SHARED_SYNC_MIGRATION_VERSION,
      status: 'running',
      originalTotal: sourceFingerprints.length,
      sourceRecordIds,
      sourceFingerprints,
      completedFingerprints: [],
      uploadedFingerprints: [],
      alreadyExistingFingerprints: [],
      duplicateFingerprints: [],
      conflictFingerprints: [],
      failedFingerprints: [],
      pendingFingerprints: [...sourceFingerprints],
      startedAt: now,
      lastProgressAt: now,
      lastAttemptAt: now,
      completedAt: null,
      retryCount: 0,
      lastErrorCategory: '',
      lastErrorMessage: '',
    };
  }

  function getMigrationSession() {
    return getSharedSyncMigrationMetadata().session;
  }

  function saveMigrationSession(session) {
    saveSharedSyncMigrationMetadata({ session });
    return session;
  }

  function uniquePush(list, value) {
    return list.includes(value) ? list : [...list, value];
  }

  function removeValue(list, value) {
    return list.filter((item) => item !== value);
  }

  function markMigrationOutcome(session, fingerprint, outcome, patch = {}) {
    const now = new Date().toISOString();
    const nextSession = {
      ...session,
      lastProgressAt: now,
      pendingFingerprints: removeValue(session.pendingFingerprints || [], fingerprint),
      failedFingerprints: removeValue(session.failedFingerprints || [], fingerprint),
      lastErrorCategory: '',
      lastErrorMessage: '',
      ...patch,
    };
    if (['uploaded', 'already-existing', 'duplicate', 'conflict'].includes(outcome)) {
      nextSession.completedFingerprints = uniquePush(session.completedFingerprints || [], fingerprint);
    }
    if (outcome === 'uploaded') nextSession.uploadedFingerprints = uniquePush(session.uploadedFingerprints || [], fingerprint);
    if (outcome === 'already-existing') nextSession.alreadyExistingFingerprints = uniquePush(session.alreadyExistingFingerprints || [], fingerprint);
    if (outcome === 'duplicate') nextSession.duplicateFingerprints = uniquePush(session.duplicateFingerprints || [], fingerprint);
    if (outcome === 'conflict') nextSession.conflictFingerprints = uniquePush(session.conflictFingerprints || [], fingerprint);
    if (outcome === 'failed') {
      nextSession.failedFingerprints = uniquePush(session.failedFingerprints || [], fingerprint);
      nextSession.pendingFingerprints = removeValue(session.pendingFingerprints || [], fingerprint);
    }
    return saveMigrationSession(nextSession);
  }

  function getMigrationSessionSummary(session = getMigrationSession()) {
    const uploaded = session?.uploadedFingerprints?.length || 0;
    const alreadyExisting = session?.alreadyExistingFingerprints?.length || 0;
    const duplicates = session?.duplicateFingerprints?.length || 0;
    const conflicts = session?.conflictFingerprints?.length || 0;
    const failed = session?.failedFingerprints?.length || 0;
    const processed = uploaded + alreadyExisting + duplicates + conflicts;
    const total = session?.originalTotal || 0;
    return {
      uploaded,
      alreadyExisting,
      duplicates,
      conflicts,
      failed,
      processed,
      total,
      remaining: Math.max(0, total - processed - failed),
      percent: total ? Math.round((processed / total) * 100) : 0,
    };
  }

  function classifyMigrationError(error) {
    const message = String(error?.message || error || '').toLowerCase();
    if (navigator.onLine === false) return { category: 'offline', userMessage: 'Migration paused — you’re offline.' };
    if (message.includes('jwt') || message.includes('auth') || message.includes('sign')) return { category: 'authentication', userMessage: 'Please sign in again to continue migration.' };
    if (message.includes('rls') || message.includes('permission') || message.includes('authorization')) return { category: 'authorization', userMessage: 'Migration needs attention.' };
    if (message.includes('validation') || message.includes('invalid') || message.includes('constraint')) return { category: 'validation', userMessage: 'Migration needs attention.' };
    if (message.includes('timeout')) return { category: 'timeout', userMessage: 'Connection is slow. Retrying automatically…' };
    if (message.includes('rate')) return { category: 'rate-limited', userMessage: 'Shared Sync is temporarily unavailable. We’ll retry automatically.' };
    return { category: 'retryable-network', userMessage: 'Connection is slow. Retrying automatically…' };
  }

  function getMigrationRecordsForSession(session, allRecords) {
    const byFingerprint = new Map(allRecords.map((record) => [createMigrationSessionKey(record), record]));
    return (session?.sourceFingerprints || [])
      .filter((fingerprint) => (session.pendingFingerprints || []).includes(fingerprint))
      .map((fingerprint) => byFingerprint.get(fingerprint))
      .filter(Boolean);
  }

  function getLocalSharedSettings() {
    return createSharedSettingsSnapshot();
  }

  function sharedSettingsHaveValues(settings = getLocalSharedSettings()) {
    return syncRepository?.sharedSettingsHaveValues?.(settings)
      || Boolean(settings.patientName || settings.patientBirthDate || settings.clinicName || settings.clinicPhone);
  }

  function applySharedSettingsToLocal(settings) {
    if (!settings) return;
    updateTrackerData((current) => applySharedSettingsToDocument(current, settings));
  }

  function getSharedSettingsStatus() {
    return syncRepository?.getSharedSettingsStatus?.() || {
      state: 'local',
      message: 'Patient and clinic information is saved on this device.',
      hasRemote: false,
      conflictCount: 0,
      pendingCount: 0,
      migration: {},
    };
  }

  function shouldShowSharedSettingsMigrationPrompt() {
    const status = getSharedSettingsStatus();
    const migration = status.migration || {};
    return shouldShowProtectedApp()
      && sharedSettingsHaveValues()
      && !status.hasRemote
      && !migration.completed
      && !migration.dismissedAt;
  }

  function createEmptyTrackerData(createdAt = new Date().toISOString()) {
    return {
      schemaVersion: TRACKER_SCHEMA_VERSION,
      records: [],
      foodLibrary: [],
      savedMeals: [],
      settings: {},
      insulinPlans: [clonePlanSnapshot(DEFAULT_INSULIN_PLAN)],
      activeInsulinPlanId: DEFAULT_INSULIN_PLAN.id,
      recovery: {
        malformedRecords: [],
        malformedPlans: [],
      },
      metadata: {
        createdAt,
        updatedAt: createdAt,
      },
    };
  }

  function normalizeTrackerDataDocument(data) {
    const now = new Date().toISOString();
    const source = data && typeof data === 'object' ? data : {};
    const recovery = source.recovery && typeof source.recovery === 'object'
      ? {
        malformedRecords: Array.isArray(source.recovery.malformedRecords) ? [...source.recovery.malformedRecords] : [],
        malformedPlans: Array.isArray(source.recovery.malformedPlans) ? [...source.recovery.malformedPlans] : [],
      }
      : { malformedRecords: [], malformedPlans: [] };
    const recordsSource = Array.isArray(source.records) ? source.records : [];
    const foodsSource = Array.isArray(source.foodLibrary) ? source.foodLibrary : [];
    const savedMealsSource = Array.isArray(source.savedMeals) ? source.savedMeals : [];
    const plansSource = Array.isArray(source.insulinPlans) ? source.insulinPlans : [];
    const normalizedRecords = [];
    const normalizedFoodLibrary = [];
    const normalizedSavedMeals = [];
    const normalizedPlans = [];
    recordsSource.forEach((record, index) => {
      const normalized = normalizeRecord(record);
      if (normalized) {
        normalizedRecords.push(normalized);
      } else {
        recovery.malformedRecords.push({ index, value: record, recoveredAt: now });
      }
    });
    plansSource.forEach((plan, index) => {
      const normalized = normalizeInsulinPlan(plan);
      if (normalized) {
        normalizedPlans.push(normalized);
      } else {
        recovery.malformedPlans.push({ index, value: plan, recoveredAt: now });
      }
    });
    foodsSource.forEach((food) => {
      const normalized = normalizeFoodLibraryItem(food);
      if (normalized) normalizedFoodLibrary.push(normalized);
    });
    savedMealsSource.forEach((meal) => {
      const normalized = normalizeSavedMeal(meal);
      if (normalized) normalizedSavedMeals.push(normalized);
    });
    const plans = normalizedPlans.length ? normalizedPlans : [clonePlanSnapshot(DEFAULT_INSULIN_PLAN)];
    const normalizedData = {
      ...source,
      schemaVersion: TRACKER_SCHEMA_VERSION,
      records: dedupeRecords(normalizedRecords),
      foodLibrary: dedupeLibraryItems(normalizedFoodLibrary),
      savedMeals: dedupeLibraryItems(normalizedSavedMeals),
      settings: source.settings && typeof source.settings === 'object' ? { ...source.settings } : {},
      insulinPlans: dedupePlans(plans),
      activeInsulinPlanId: typeof source.activeInsulinPlanId === 'string'
        ? source.activeInsulinPlanId
        : plans[0]?.id || null,
      recovery,
      metadata: {
        ...(source.metadata && typeof source.metadata === 'object' ? source.metadata : {}),
        createdAt: toIsoTimestamp(source.metadata?.createdAt, now),
        updatedAt: toIsoTimestamp(source.metadata?.updatedAt, now),
      },
    };
    return seedStarterFoodsInDocument(normalizedData).data;
  }

  function getRecordIdentity(record) {
    if (record.id) return `id:${record.id}`;
    return [
      'composite',
      record.recordTimestamp,
      record.type,
      record.bloodSugar ?? '',
      record.insulinUnits ?? '',
      record.createdAt ?? '',
    ].join('|');
  }

  function dedupeRecords(sourceRecords) {
    const byIdentity = new Map();
    sourceRecords.forEach((record) => {
      const key = getRecordIdentity(record);
      const existing = byIdentity.get(key);
      const revision = (item) => parseTimestamp(item?.updatedAt) || parseTimestamp(item?.createdAt) || 0;
      if (!existing || revision(record) > revision(existing)
        || (revision(record) === revision(existing) && (Number(record.version || 0) > Number(existing.version || 0)
          || (Number(record.version || 0) === Number(existing.version || 0) && (!existing.deletedAt || record.deletedAt))))) {
        byIdentity.set(key, record);
      }
    });
    return [...byIdentity.values()];
  }

  function dedupePlans(sourcePlans) {
    const byId = new Map();
    sourcePlans.forEach((plan) => {
      const existing = byId.get(plan.id);
      const existingUpdatedAt = parseTimestamp(existing?.updatedAt) || 0;
      const planUpdatedAt = parseTimestamp(plan.updatedAt) || 0;
      if (!existing || planUpdatedAt >= existingUpdatedAt) byId.set(plan.id, plan);
    });
    return [...byId.values()];
  }

  function dedupeLibraryItems(sourceItems) {
    const byId = new Map();
    sourceItems.forEach((item) => {
      if (!item?.id) return;
      const existing = byId.get(item.id);
      const existingUpdatedAt = parseTimestamp(existing?.updatedAt) || 0;
      const itemUpdatedAt = parseTimestamp(item.updatedAt) || 0;
      if (!existing || itemUpdatedAt >= existingUpdatedAt) byId.set(item.id, item);
    });
    return [...byId.values()];
  }

  function validateStarterFood(food) {
    if (!food || typeof food !== 'object') return null;
    const id = sanitizeShortText(food.id, 120);
    const name = sanitizeShortText(food.name, 80);
    const servingLabel = sanitizeShortText(food.servingLabel, 80);
    const carbs = normalizeNumber(food.carbs);
    if (!id || !name || !servingLabel || carbs == null || carbs < 0) return null;
    const sourceType = normalizeFoodSourceType(food.sourceType);
    if (!LLT_STARTER_FOOD_SOURCE_TYPES.includes(sourceType)) return null;
    return normalizeFoodLibraryItem({
      ...food,
      id: createStableStarterFoodId(id),
      carbs,
      favorite: false,
      sourceType,
      sourceProvider: food.sourceName,
      seedKey: id,
      starterFoodVersion: LLT_STARTER_FOODS_VERSION,
      createdAt: LLT_STARTER_FOODS_CREATED_AT,
      updatedAt: LLT_STARTER_FOODS_CREATED_AT,
      enteredBy: 'Unknown',
      syncStatus: 'local',
    });
  }

  function getValidatedStarterFoods() {
    return LLT_STARTER_FOODS.map(validateStarterFood).filter(Boolean);
  }

  function foodMatchesStarterSeed(food, seed) {
    return food?.id === seed.id || getFoodSeedKey(food) === seed.seedKey;
  }

  function seedStarterFoodsInDocument(data) {
    const documentData = data && typeof data === 'object' ? data : createEmptyTrackerData();
    const currentFoods = Array.isArray(documentData.foodLibrary) ? documentData.foodLibrary : [];
    const starterFoods = getValidatedStarterFoods();
    const missingSeeds = starterFoods.filter((seed) => !currentFoods.some((food) => foodMatchesStarterSeed(food, seed)));
    if (!missingSeeds.length) {
      return { data: documentData, seededFoods: [] };
    }
    return {
      data: {
        ...documentData,
        foodLibrary: dedupeLibraryItems([...currentFoods, ...missingSeeds]),
        metadata: {
          ...(documentData.metadata && typeof documentData.metadata === 'object' ? documentData.metadata : {}),
          starterFoodsVersion: LLT_STARTER_FOODS_VERSION,
          starterFoodsSeededAt: documentData.metadata?.starterFoodsSeededAt || new Date().toISOString(),
        },
      },
      seededFoods: missingSeeds,
    };
  }

  function mergeTrackerDocuments(baseData, incomingData) {
    const base = normalizeTrackerDataDocument(baseData);
    const incoming = normalizeTrackerDataDocument(incomingData);
    return normalizeTrackerDataDocument({
      ...base,
      records: dedupeRecords([...base.records, ...incoming.records]),
      foodLibrary: dedupeLibraryItems([...(base.foodLibrary || []), ...(incoming.foodLibrary || [])]),
      savedMeals: dedupeLibraryItems([...(base.savedMeals || []), ...(incoming.savedMeals || [])]),
      settings: {
        ...base.settings,
        ...incoming.settings,
      },
      insulinPlans: dedupePlans([...base.insulinPlans, ...incoming.insulinPlans]),
      activeInsulinPlanId: incoming.activeInsulinPlanId || base.activeInsulinPlanId,
      recovery: {
        malformedRecords: [
          ...(base.recovery?.malformedRecords || []),
          ...(incoming.recovery?.malformedRecords || []),
        ],
        malformedPlans: [
          ...(base.recovery?.malformedPlans || []),
          ...(incoming.recovery?.malformedPlans || []),
        ],
      },
      metadata: {
        createdAt: base.metadata?.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  function migrateLegacyPayload(key, payload) {
    if (!payload) return null;
    if (Array.isArray(payload)) {
      if (LEGACY_PLAN_STORAGE_KEYS.includes(key)) {
        return { insulinPlans: payload };
      }
      return { records: payload };
    }
    if (payload && typeof payload === 'object') {
      return payload;
    }
    return null;
  }

  function loadTrackerData() {
    const stored = readStoredJson(TRACKER_STORAGE_KEY);
    let data = stored.exists && stored.data
      ? normalizeTrackerDataDocument(stored.data)
      : createEmptyTrackerData();
    let shouldWrite = !stored.exists || (stored.exists && stored.raw && JSON.stringify(data) !== stored.raw);
    [...LEGACY_RECORD_STORAGE_KEYS, ...LEGACY_PLAN_STORAGE_KEYS].forEach((key) => {
      if (key === TRACKER_STORAGE_KEY) return;
      const legacy = readStoredJson(key);
      const legacyPayload = legacy.exists ? migrateLegacyPayload(key, legacy.data) : null;
      if (legacyPayload && !(stored.exists && stored.data)) {
        data = mergeTrackerDocuments(data, legacyPayload);
        shouldWrite = true;
      }
    });
    if (shouldWrite && storageAvailability.available) {
      writeTrackerDataDocument(data);
    }
    return data;
  }

  function writeTrackerDataDocument(data) {
    const nextData = normalizeTrackerDataDocument(data);
    try {
      localStorage.setItem(TRACKER_STORAGE_KEY, JSON.stringify(nextData));
      return { ok: true, data: nextData };
    } catch (error) {
      console.warn('Lee-Lee’s Tracker data could not be saved on this device.');
      return { ok: false, error };
    }
  }

  function saveTrackerData(data, options = {}) {
    if (!storageAvailability.available) {
      if (!options.keepStatus) setPersistenceStatus('unavailable');
      return { ok: false };
    }
    const nextData = normalizeTrackerDataDocument({
      ...data,
      metadata: {
        ...(data.metadata || {}),
        updatedAt: new Date().toISOString(),
      },
    });
    const written = writeTrackerDataDocument(nextData);
    if (written.ok) {
      trackerData = written.data;
      records = trackerData.records;
      insulinPlans = trackerData.insulinPlans;
      foodLibrary = trackerData.foodLibrary;
      savedMeals = trackerData.savedMeals;
      if (!options.keepStatus) setPersistenceStatus('saved');
      return { ok: true, data: trackerData };
    }
    if (!options.keepStatus) setPersistenceStatus('failed');
    return written;
  }

  function updateTrackerData(updater) {
    const latestStored = readStoredJson(TRACKER_STORAGE_KEY);
    const latest = latestStored.exists && latestStored.data
      ? mergeTrackerDocuments(trackerData, latestStored.data)
      : trackerData;
    const nextData = normalizeTrackerDataDocument(updater(latest));
    const saved = saveTrackerData(nextData);
    if (!saved.ok) {
      trackerData = nextData;
      records = trackerData.records;
      insulinPlans = trackerData.insulinPlans;
      foodLibrary = trackerData.foodLibrary;
      savedMeals = trackerData.savedMeals;
    }
    return saved;
  }

  // Returns false only when the queue write itself failed (e.g. storage
  // full). No repository (local-device dev) is not a failure.
  function queueLibrarySync(entityType, item, existingItem = null) {
    const queueMethod = entityType === 'saved-meal' ? 'queueSavedMealUpsert' : 'queueFoodUpsert';
    try {
      syncRepository?.[queueMethod]?.(item, existingItem);
      return true;
    } catch (error) {
      return false;
    }
  }

  const LIBRARY_SAVE_ERROR = 'Could not save on this device. Your changes are still here — free up space or try again.';
  const LIBRARY_QUEUE_ERROR = 'Saved on this device, but could not queue for sync. Save again to retry.';

  function saveFoodLibraryItem(food, { addToCalculator = false } = {}) {
    const existing = food.id ? foodLibrary.find((item) => item.id === food.id) : null;
    const now = new Date().toISOString();
    const identity = syncRepository?.getDeviceIdentity?.() || 'Unknown';
    const normalized = normalizeFoodLibraryItem({
      ...existing,
      ...food,
      id: existing?.id || food.id || createId(),
      sourceType: food.sourceType ?? existing?.sourceType,
      sourceName: food.sourceName ?? existing?.sourceName,
      sourceUrl: food.sourceUrl ?? existing?.sourceUrl,
      verificationNote: food.verificationNote ?? existing?.verificationNote,
      seedKey: food.seedKey ?? existing?.seedKey,
      starterFoodVersion: food.starterFoodVersion ?? existing?.starterFoodVersion,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      enteredBy: existing?.enteredBy || identity,
      lastEditedBy: existing ? identity : null,
    });
    if (!normalized) return { error: 'Food name and carb grams are required.' };
    const saved = updateTrackerData((current) => ({
      ...current,
      foodLibrary: dedupeLibraryItems([...(current.foodLibrary || []).filter((item) => item.id !== normalized.id), normalized]),
    }));
    if (!saved.ok) return { error: LIBRARY_SAVE_ERROR };
    // Carry the saved item on queue failure: a retry must reuse its ID,
    // or it creates a duplicate and leaves the original unqueued.
    if (!queueLibrarySync('food', normalized, existing)) return { error: LIBRARY_QUEUE_ERROR, food: normalized, queueFailed: true };
    if (addToCalculator && currentEditor?.carbCalculatorOpen) {
      const row = carbRowFromFood(normalized);
      currentEditor.carbCalculatorRows = mergeCarbCalculatorRows(currentEditor.carbCalculatorRows || [], row ? [row] : []);
    }
    return { food: normalized };
  }

  function saveSavedMeal(meal) {
    const existing = meal.id ? savedMeals.find((item) => item.id === meal.id) : null;
    const now = new Date().toISOString();
    const identity = syncRepository?.getDeviceIdentity?.() || 'Unknown';
    const normalized = normalizeSavedMeal({
      ...existing,
      ...meal,
      id: existing?.id || meal.id || createId(),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      enteredBy: existing?.enteredBy || identity,
      lastEditedBy: existing ? identity : null,
    });
    if (!normalized || (!normalized.components.length && normalizeNumber(meal.totalCarbs) == null)) return { error: 'Enter meal carbs or add at least one food item.' };
    const saved = updateTrackerData((current) => ({
      ...current,
      savedMeals: dedupeLibraryItems([...(current.savedMeals || []).filter((item) => item.id !== normalized.id), normalized]),
    }));
    if (!saved.ok) return { error: LIBRARY_SAVE_ERROR };
    if (!queueLibrarySync('saved-meal', normalized, existing)) return { error: LIBRARY_QUEUE_ERROR, meal: normalized, queueFailed: true };
    return { meal: normalized };
  }

  function softDeleteLibraryItem(entityType, id) {
    const source = entityType === 'saved-meal' ? savedMeals : foodLibrary;
    const existing = source.find((item) => item.id === id);
    if (!existing) return false;
    const now = new Date().toISOString();
    const identity = syncRepository?.getDeviceIdentity?.() || 'Unknown';
    const deleted = {
      ...existing,
      deletedAt: now,
      deletedBy: identity,
      lastEditedBy: identity,
      updatedAt: now,
    };
    const saved = updateTrackerData((current) => ({
      ...current,
      [entityType === 'saved-meal' ? 'savedMeals' : 'foodLibrary']: (current[entityType === 'saved-meal' ? 'savedMeals' : 'foodLibrary'] || [])
        .map((item) => (item.id === id ? deleted : item)),
    }));
    if (!saved.ok) return false;
    return queueLibrarySync(entityType, deleted, existing);
  }

  function updateRecentFoodsFromComponents(components = []) {
    const usedIds = [...new Set((components || []).map((component) => component.foodId).filter(Boolean))];
    if (!usedIds.length) return;
    const now = new Date().toISOString();
    updateTrackerData((current) => ({
      ...current,
      foodLibrary: (current.foodLibrary || []).map((food) => {
        if (!usedIds.includes(food.id)) return food;
        const updated = normalizeFoodLibraryItem({
          ...food,
          lastUsedAt: now,
          useCount: Number(food.useCount || 0) + 1,
          updatedAt: now,
        });
        queueLibrarySync('food', updated, food);
        return updated;
      }).filter(Boolean),
    }));
  }

  function setPersistenceStatus(status) {
    persistenceStatus = status;
    persistenceMessage = {
      saved: 'Saved on this device',
      saving: 'Saving...',
      failed: 'Your record is visible, but it could not be saved on this device. Please keep this page open and try again.',
      unavailable: 'Records are visible, but this browser is not allowing this device to save tracker data.',
      imported: 'Backup imported and saved on this device',
      reloaded: 'Newer tracker data was loaded from this device.',
    }[status] || 'Saved on this device';
  }

  function formatRelativeSyncTime(timestamp, nowMs = Date.now()) {
    const syncMs = parseTimestamp(timestamp);
    if (!Number.isFinite(syncMs)) return 'Not yet';
    const elapsedMs = Math.max(0, nowMs - syncMs);
    const elapsedMinutes = Math.floor(elapsedMs / 60000);
    if (elapsedMinutes < 1) return 'just now';
    if (elapsedMinutes < 60) return `${elapsedMinutes} ${elapsedMinutes === 1 ? 'minute' : 'minutes'} ago`;
    const syncDate = new Date(syncMs);
    const nowDate = new Date(nowMs);
    if (getLocalDateKey(syncDate) === getLocalDateKey(nowDate)) return `Today ${formatTime(syncMs)}`;
    return `${formatDate(syncDate)} ${formatTime(syncMs)}`;
  }

  function getFriendlySyncStatus(status = syncStatus, nowMs = Date.now()) {
    if (!status.configured) return { state: 'config-needed', message: 'Supabase setup needed' };
    if (!status.signedIn) return { state: 'signed-out', message: 'Sign in to sync' };
    if (status.lastErrorCategory === 'low-glucose-compatibility') return { state: 'needs-attention', message: 'A Low Glucose write could not be saved safely. The attempted edit is retained. Use the latest compatible LLT version and review the pending item.' };
    if (status.conflictCount) return { state: 'conflict', message: 'Conflict needs review' };
    if (status.state === 'syncing') return { state: 'syncing', message: status.message || 'Syncing...' };
    if (status.state === 'offline') return { state: 'offline', message: status.message || 'Offline / Waiting to reconnect' };
    if (status.pendingCount) return { state: 'waiting', message: status.message || `${status.pendingCount} waiting to sync` };
    if (status.realtimeStatus && !['idle', 'connected'].includes(status.realtimeStatus)) {
      return { state: 'waiting', message: 'Realtime disconnected / Using periodic sync' };
    }
    if (status.lastSuccessfulSyncAt) {
      return { state: 'synced', message: `✓ Synced ${formatRelativeSyncTime(status.lastSuccessfulSyncAt, nowMs)}` };
    }
    return { state: 'synced', message: '✓ Shared Sync Active' };
  }

  function getTopSyncStatusForSurface(status, surface) {
    const friendlyStatus = getFriendlySyncStatus(status);
    if (surface === 'today' && ['offline', 'synced', 'syncing', 'waiting'].includes(friendlyStatus.state)) return null;
    return friendlyStatus;
  }

  // The conflict status text is itself the way to the conflicts: one tap
  // opens Records Needing Review instead of leaving the reader to hunt for
  // the Review Conflicts button far below the Sync Status grid.
  function renderConflictReviewLink(label) {
    return `<button type="button" class="lee_lee_diabetes_conflict_review_link" data-action="review-conflicts">${escapeHtml(label)} <span aria-hidden="true">›</span></button>`;
  }

  function renderPersistenceStatus({ surface = '' } = {}) {
    const isSyncEnabled = syncRepository && syncStatus.configured && syncStatus.signedIn;
    const friendlyStatus = getTopSyncStatusForSurface(syncStatus, surface);
    if (isSyncEnabled && !friendlyStatus) return '';
    const statusClass = isSyncEnabled ? friendlyStatus.state : persistenceStatus;
    const statusMessage = isSyncEnabled ? friendlyStatus.message : persistenceMessage;
    const retry = persistenceStatus === 'failed'
      ? '<button type="button" class="lee_lee_diabetes_status_retry" data-action="retry-save">Retry</button>'
      : '';
    return `
      <p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--${escapeHtml(statusClass)}" aria-live="polite">
        ${isSyncEnabled && friendlyStatus.state === 'conflict' ? renderConflictReviewLink(statusMessage) : escapeHtml(statusMessage)}
        ${retry}
      </p>
    `;
  }

  function renderConfigurationNeeded() {
    const root = getGateRoot();
    if (!root) return;
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Sync Setup Needed</h1>
        <p class="lee_lee_diabetes_help">Lee-Lee’s Tracker needs the Supabase project URL and publishable key before shared family records can open on this device.</p>
        <p class="lee_lee_diabetes_help">Add the browser-safe values described in <code>docs/SUPABASE_SETUP.md</code>. Do not use a service-role key or database password.</p>
      </section>
    `;
  }

  function renderSignIn() {
    const root = getGateRoot();
    if (!root) return;
    if (window.LandoWorldBuildMetadata?.environment === 'local-auth-preview' && window.isSecureContext !== true) {
      root.innerHTML = '<section class="lee_lee_diabetes_editor"><h1>Authentication Preview</h1><p>Production data access disabled.</p><p>HTTPS required before credential testing. Do not enter real credentials over this HTTP connection.</p><a class="lee_lee_diabetes_button" href="#/">Back to Lando’s World</a></section>';
      return;
    }
    root.innerHTML = `
      <form class="lee_lee_diabetes_editor" data-auth-form aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Sign In</h1>
        <p class="lee_lee_diabetes_help">Use the shared Lee-Lee’s Tracker account to sync records on family devices.</p>
        ${authError ? `<p class="lee_lee_diabetes_error">${escapeHtml(authError)}</p>` : ''}
        ${authMessage ? `<p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--synced">${escapeHtml(authMessage)}</p>` : ''}
        <label class="lee_lee_diabetes_field">
          Email
          <input class="lee_lee_diabetes_input" name="email" type="email" autocomplete="email" required>
        </label>
        <label class="lee_lee_diabetes_field">
          Password
          <input class="lee_lee_diabetes_input" name="password" type="password" autocomplete="current-password" required>
        </label>
        <div class="lee_lee_diabetes_actions">
          ${limitedSignInReturn && isLimitedMode()
            ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="back-to-limited-calculator">Back to Carb Calculator</button>'
            : '<a class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" href="#/">Back to Lando’s World</a>'}
          <button type="submit" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary">Sign In</button>
        </div>
      </form>
    `;
    if (!document.getElementById('lee-lees-tracker-view')?.hidden) root.querySelector('[name="email"]')?.focus();
  }

  function renderDeviceIdentitySetup(errorMessage = '') {
    const root = resolveAccess() === 'production-authorized' ? getGateRoot() : null;
    if (!root) return;
    root.innerHTML = `
      <form class="lee_lee_diabetes_editor" data-device-identity-form aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Who Uses This Device?</h1>
        <p class="lee_lee_diabetes_help">This labels who entered or edited records from this phone. It is separate from the shared sign-in account.</p>
        ${errorMessage ? `<p class="lee_lee_diabetes_error">${escapeHtml(errorMessage)}</p>` : ''}
        <label class="lee_lee_diabetes_field">
          This device is used by
          <select class="lee_lee_diabetes_select" name="deviceIdentity" required>
            <option value="">Choose one</option>
            ${renderDeviceIdentityOptions()}
          </select>
        </label>
        <div class="lee_lee_diabetes_actions">
          <button type="submit" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary">Continue</button>
        </div>
      </form>
    `;
  }

  function getDeviceIdentityOptions() {
    const syncOptions = window.LeeLeeTrackerSync?.DEVICE_USERS;
    return Array.isArray(syncOptions) && syncOptions.length ? syncOptions : FALLBACK_DEVICE_USERS;
  }

  function renderDeviceIdentityOptions(selectedIdentity = '') {
    return getDeviceIdentityOptions()
      .map((name) => `<option value="${escapeHtml(name)}" ${selectedIdentity === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
      .join('');
  }

  function renderConflicts() {
    const root = getRoot();
    if (!root || !syncRepository) return;
    currentEditor = { mode: 'conflicts' };
    conflictAutoResolvedCount += syncRepository.cleanupIdenticalConflicts?.() || 0;
    const conflicts = syncRepository.getConflicts();
    conflictSelection = new Set([...conflictSelection].filter((id) => conflicts.some((conflict) => conflict.recordId === id)));
    const selectedCount = conflictSelection.size;
    root.innerHTML = `
      ${renderTrackerTop({ active: 'settings', kicker: 'Sync', title: 'Records Needing Review' })}
      ${renderTrackerNav('settings')}
      <section class="lee_lee_diabetes_settings_section" aria-labelledby="lee-lee-conflict-summary-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-conflict-summary-title">${escapeHtml(conflicts.length)} ${conflicts.length === 1 ? 'conflict needs' : 'conflicts need'} review</h2>
        <p class="lee_lee_diabetes_help" aria-live="polite">${escapeHtml(selectedCount)} selected</p>
        ${conflictAutoResolvedCount ? `<p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--synced">${escapeHtml(conflictAutoResolvedCount)} identical ${conflictAutoResolvedCount === 1 ? 'conflict' : 'conflicts'} resolved automatically.</p>` : ''}
        ${conflictBulkState ? `<p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--${escapeHtml(conflictBulkState.state)}">${escapeHtml(conflictBulkState.message)}</p>` : ''}
        <div class="lee_lee_diabetes_backup_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="select-all-conflicts" ${conflicts.length ? '' : 'disabled'}>Select All</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="select-no-conflicts" ${selectedCount ? '' : 'disabled'}>Select None</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="bulk-keep-shared" ${selectedCount ? '' : 'disabled'}>Keep Shared (${escapeHtml(selectedCount)})</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="bulk-use-local" ${selectedCount ? '' : 'disabled'}>Use This Device (${escapeHtml(selectedCount)})</button>
        </div>
      </section>
      <section class="lee_lee_diabetes_timeline" aria-label="Sync conflicts">
        ${conflicts.length ? conflicts.map(renderConflictCard).join('') : '<p class="lee_lee_diabetes_empty" role="status">No conflicts need review.</p>'}
      </section>
    `;
  }

  function formatConflictValue(value, formatter = null) {
    if (formatter) return formatter(value) || 'None';
    return value == null || value === '' ? 'None' : String(value);
  }

  // Plain-language summary of one side's Low Glucose episode for the conflict
  // card: what a person reads to decide which side to keep. The raw JSON is
  // not displayed; the card's copy button puts it on the clipboard instead.
  // Unknown shapes degrade to words, never a crash and never a hidden
  // difference.
  function formatLowGlucoseEpisodeSummary(episode, record = {}) {
    if (!episode || typeof episode !== 'object' || Array.isArray(episode)) return 'No episode data';
    const lines = [];
    const rechecks = Array.isArray(episode.rechecks) ? episode.rechecks : [];
    const closure = episode.closure && typeof episode.closure === 'object' ? episode.closure : null;
    if (!closure) {
      lines.push('Still open');
    } else if (closure.kind === 'recovery-confirmed'
      && deriveLowGlucoseEpisode({ ...record, lowGlucoseEpisode: episode })?.status !== 'Recovery Confirmed') {
      // The stored closure claims recovery but the referenced recheck does
      // not validate (missing, below threshold, before the record, or an
      // unsupported episode shape): the episode logic treats it as open
      // with an invalid closure, so the card must not say Closed.
      lines.push('Still open — recovery needs reconfirmation');
    } else {
      const outcome = closure.kind === 'recovery-confirmed'
        ? 'Closed — recovery confirmed'
        : closure.kind === 'ended-without-confirmed-recovery'
          ? 'Ended without confirmed recovery'
          : closure.kind
            ? `Closure not recognized — ${closure.kind}`
            : 'Closure outcome not recorded';
      const reference = rechecks.find((round) => round && round.id === closure.recheckId);
      const closedAt = parseTimestamp(closure.confirmedAt) ?? parseTimestamp(reference?.recordTimestamp);
      lines.push(closedAt == null ? outcome : `${outcome} · ${formatRecordDateTime(closedAt)}`);
    }
    lines.push(rechecks.length === 0 ? 'No rechecks' : `${rechecks.length} ${rechecks.length === 1 ? 'recheck' : 'rechecks'}`);
    const orderedRechecks = rechecks.slice().sort((a, b) => (
      (parseTimestamp(a?.recordTimestamp) ?? Number.MAX_SAFE_INTEGER)
      - (parseTimestamp(b?.recordTimestamp) ?? Number.MAX_SAFE_INTEGER)
    ));
    for (const round of orderedRechecks) {
      if (!round || typeof round !== 'object') {
        lines.push('Recheck · details unavailable');
        continue;
      }
      const parts = ['Recheck'];
      const recheckAt = parseTimestamp(round.recordTimestamp);
      if (recheckAt != null) parts.push(formatRecordDateTime(recheckAt));
      if (round.bloodSugar != null && round.bloodSugar !== '') parts.push(formatBloodSugar(round.bloodSugar));
      if (round.carbs != null && round.carbs !== '') parts.push(formatCarbs(round.carbs));
      const foods = [
        ...(Array.isArray(round.carbComponents) ? round.carbComponents : [])
          .map((component) => component?.nameSnapshot || component?.name || component?.label),
        ...(Array.isArray(round.foods) ? round.foods : [])
          .map((food) => food?.nameSnapshot || food?.name || food?.label),
      ].filter(Boolean);
      if (foods.length) parts.push(foods.join(', '));
      if (round.notes) parts.push(`Notes: ${round.notes}`);
      lines.push(parts.join(' · '));
    }
    const pending = episode.pendingRecheck && typeof episode.pendingRecheck === 'object'
      ? episode.pendingRecheck
      : null;
    if (pending) {
      const dueAt = parseTimestamp(pending.dueAt);
      lines.push(dueAt == null ? 'Pending recheck' : `Pending recheck due ${formatRecordDateTime(dueAt)}`);
    } else {
      lines.push('No pending recheck');
    }
    const threshold = episode.thresholdSnapshot?.lowMgDl;
    if (threshold != null && threshold !== '') lines.push(`Low threshold ${formatBloodSugar(threshold)}`);
    if (episode.version != null && episode.version !== 1) lines.push(`Episode format version ${episode.version}`);
    return lines.join('\n');
  }

  // Key order alone is not a difference (the two sides of a real conflict
  // serialized the same recheck with different key order), but any real
  // value difference must still highlight the row even when the plain-words
  // summaries happen to read the same.
  function canonicalEpisodeValue(value) {
    if (Array.isArray(value)) return value.map(canonicalEpisodeValue);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonicalEpisodeValue(value[key])]));
    }
    return value ?? null;
  }

  function lowGlucoseEpisodesDiffer(sharedEpisode, localEpisode) {
    return JSON.stringify(canonicalEpisodeValue(sharedEpisode ?? null))
      !== JSON.stringify(canonicalEpisodeValue(localEpisode ?? null));
  }

  // What the Copy episode JSON button puts on the clipboard: both sides'
  // raw episode JSON, labeled, with just enough header to stand alone when
  // pasted elsewhere. No other record fields.
  function buildLowGlucoseEpisodeCopyText(conflict) {
    const local = conflict?.localRecord || {};
    const shared = conflict?.sharedRecord || {};
    const recordType = local.type || shared.type || 'Low Glucose';
    const recordAt = parseTimestamp(local.recordTimestamp) ?? parseTimestamp(shared.recordTimestamp);
    const pretty = (episode) => {
      try {
        return JSON.stringify(episode ?? null, null, 2);
      } catch (error) {
        return String(episode);
      }
    };
    return [
      'Low Glucose episode conflict',
      `Record: ${recordType}${recordAt == null ? '' : ` · ${formatRecordDateTime(recordAt)}`}`,
      '',
      'Shared:',
      pretty(shared.lowGlucoseEpisode),
      '',
      'This device:',
      pretty(local.lowGlucoseEpisode),
    ].join('\n');
  }

  function getConflictRows(conflict) {
    const local = conflict.localRecord || {};
    const shared = conflict.sharedRecord || {};
    if (conflict.entityType === 'shared-settings') {
      const sharedPlan = shared.insulinPlan || {};
      const localPlan = local.insulinPlan || {};
      return [
        ['Remote version', shared.version, local.version],
        ['Remote updated', shared.updatedAt, local.updatedAt],
        ['Patient Name', shared.patientName, local.patientName],
        ['Date of Birth', shared.patientBirthDate, local.patientBirthDate],
        ['Clinic Name', shared.clinicName, local.clinicName],
        ['Clinic Phone', shared.clinicPhone, local.clinicPhone],
        ['Insulin-to-carb ratio', sharedPlan.insulinCarbRatioGrams, localPlan.insulinCarbRatioGrams],
        ['Temporary eating adjustment', sharedPlan.temporaryEatingAdjustment?.enabled ? `+${sharedPlan.temporaryEatingAdjustment.units} units` : 'Off', localPlan.temporaryEatingAdjustment?.enabled ? `+${localPlan.temporaryEatingAdjustment.units} units` : 'Off'],
      ];
    }
    const episodeRow = isLowGlucoseRecord(local) || isLowGlucoseRecord(shared)
      ? [['Low Glucose episode',
        formatLowGlucoseEpisodeSummary(shared.lowGlucoseEpisode, shared),
        formatLowGlucoseEpisodeSummary(local.lowGlucoseEpisode, local),
        { differs: lowGlucoseEpisodesDiffer(shared.lowGlucoseEpisode, local.lowGlucoseEpisode) }]]
      : [];
    return [
      ['Time', formatRecordDateTime(shared.recordTimestamp), formatRecordDateTime(local.recordTimestamp)],
      ['Event', getEventTypeLabel(shared.eventType), getEventTypeLabel(local.eventType)],
      ['Entry Type', shared.type, local.type],
      ['Carbs', formatConflictValue(shared.mealCarbs, formatCarbs), formatConflictValue(local.mealCarbs, formatCarbs)],
      ['Meal Description', shared.mealDescription || '', local.mealDescription || ''],
      ['Activity', [shared.activityDescription, formatActivityDuration(shared.activityDurationMinutes), shared.activityIntensity].filter(Boolean).join(' · '), [local.activityDescription, formatActivityDuration(local.activityDurationMinutes), local.activityIntensity].filter(Boolean).join(' · ')],
      ['Blood Sugar', formatConflictValue(shared.bloodSugar, formatBloodSugar), formatConflictValue(local.bloodSugar, formatBloodSugar)],
      ['Insulin', formatConflictValue(getRecordActualInsulin(shared), formatInsulin), formatConflictValue(getRecordActualInsulin(local), formatInsulin)],
      ...episodeRow,
      ['Notes', shared.notes || '', local.notes || ''],
      ['Deleted', shared.deletedAt ? 'Deleted' : 'Active', local.deletedAt ? 'Deleted' : 'Active'],
    ];
  }

  function renderConflictCard(conflict) {
    const local = conflict.localRecord || {};
    const shared = conflict.sharedRecord || {};
    const isSelected = conflictSelection.has(conflict.recordId);
    const rows = getConflictRows(conflict);
    const title = conflict.entityType === 'shared-settings'
      ? 'Patient & Clinic Settings'
      : (local.type || shared.type || 'Entry');
    return `
      <article class="lee_lee_diabetes_timeline_item lee_lee_diabetes_history_record">
        <div>
          <label class="lee_lee_diabetes_checkline">
            <span class="lee_lee_diabetes_timeline_type">${escapeHtml(title)}</span>
            <input type="checkbox" data-conflict-select="${escapeHtml(conflict.recordId)}" aria-label="Select ${escapeHtml(title)} conflict" ${isSelected ? 'checked' : ''}>
          </label>
          <div class="lee_lee_diabetes_record_details">
            ${conflict.entityType === 'shared-settings' ? '' : `<p>${renderRecordDateTime(local.recordTimestamp || shared.recordTimestamp)}</p>`}
            <p><strong>Shared:</strong> edited by ${escapeHtml(shared.lastEditedBy || shared.enteredBy || 'Unknown')}</p>
            <p><strong>This device:</strong> edited by ${escapeHtml(local.lastEditedBy || local.enteredBy || 'Unknown')}</p>
            <dl class="lee_lee_diabetes_conflict_grid">
              ${rows.map(([label, sharedValue, localValue, detail]) => {
                const differs = detail ? detail.differs : String(sharedValue || '') !== String(localValue || '');
                return `
                  <div class="${differs ? 'is-different' : ''}">
                    <dt>${escapeHtml(label)}</dt>
                    <dd><strong>Shared</strong><span>${renderFormattedValue(formatConflictValue(sharedValue))}</span></dd>
                    <dd><strong>This device</strong><span>${renderFormattedValue(formatConflictValue(localValue))}</span></dd>
                    ${detail ? `
                    <div class="lee_lee_diabetes_conflict_copy">
                      <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="copy-episode-json" data-id="${escapeHtml(conflict.recordId)}">Copy episode JSON</button>
                      <span role="status" aria-live="polite" data-episode-copy-status></span>
                    </div>` : ''}
                  </div>
                `;
              }).join('')}
            </dl>
          </div>
        </div>
        <div class="lee_lee_diabetes_record_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="keep-shared-version" data-id="${escapeHtml(conflict.recordId)}">Keep Shared</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="use-local-version" data-id="${escapeHtml(conflict.recordId)}">Use This Device</button>
        </div>
      </article>
    `;
  }

  async function resolveSelectedConflicts(mode) {
    if (!syncRepository || !conflictSelection.size) return;
    const selectedIds = [...conflictSelection];
    const actionLabel = mode === 'keep-shared' ? 'Keep Shared' : 'Use This Device';
    if (selectedIds.length > 1) {
      const message = mode === 'keep-shared'
        ? `Keep the shared version for ${selectedIds.length} selected entries?`
        : `Replace the shared history with this device’s version for ${selectedIds.length} selected entries?`;
      if (!window.confirm(message)) return;
    }
    conflictBulkState = { state: 'syncing', message: `Resolving 0 of ${selectedIds.length}…` };
    renderConflicts();
    let resolved = 0;
    for (const id of selectedIds) {
      conflictBulkState = { state: 'syncing', message: `Resolving ${resolved + 1} of ${selectedIds.length}…` };
      renderConflicts();
      if (mode === 'keep-shared') await syncRepository.keepSharedVersion(id);
      else await syncRepository.useLocalVersion(id);
      resolved += 1;
    }
    const remainingSelected = syncRepository.getConflicts().filter((conflict) => selectedIds.includes(conflict.recordId)).length;
    const resolvedCount = selectedIds.length - remainingSelected;
    conflictSelection = new Set(selectedIds.filter((id) => syncRepository.getConflicts().some((conflict) => conflict.recordId === id)));
    conflictBulkState = {
      state: remainingSelected ? 'waiting' : 'synced',
      message: `${resolvedCount} resolved. ${remainingSelected} ${remainingSelected === 1 ? 'still needs' : 'still need'} review.`,
    };
    syncStatus = syncRepository.getSyncStatus();
    renderConflicts();
  }

  function createBackupDocument() {
    return {
      appIdentifier: 'lee-lee-tracker-full-backup',
      backupFormat: 'lee-lee-tracker-full-backup',
      backupFormatVersion: 1,
      appVersion: '1.0.0',
      exportedAt: new Date().toISOString(),
      recordCount: trackerData.records.length,
      ...normalizeTrackerDataDocument(trackerData),
    };
  }

  async function exportDataBackup() {
    const backup = createBackupDocument();
    const now = new Date();
    const stamp = `${getLocalDateKey(now)}-${getLocalTimeKey(now).replace(':', '')}`;
    let result;
    try {
      result = await window.LandosWorldExport.exportTextFile({
        filename: `lee-lee-tracker-backup-${stamp}.json`,
        text: JSON.stringify(backup, null, 2),
      });
    } catch (error) {
      // The backup was not delivered; leave the reminder state untouched
      // so it keeps prompting instead of claiming a backup happened.
      return;
    }
    if (!result.completed) return;
    try {
      localStorage.setItem(`${TRACKER_STORAGE_KEY}:last-full-backup-at`, new Date().toISOString());
    } catch (error) {
      // Backup reminder state is best effort.
    }
  }

  function validateBackupPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      return { error: 'Choose a valid Lee-Lee’s Tracker backup file.' };
    }
    const candidate = payload.appIdentifier === 'lando-world:lee-lees-tracker'
      ? payload
      : migrateLegacyPayload('backup', payload);
    if (!candidate || typeof candidate !== 'object') {
      return { error: 'Choose a valid Lee-Lee’s Tracker backup file.' };
    }
    const normalized = normalizeTrackerDataDocument(candidate);
    const hasData = normalized.records.length || normalized.insulinPlans.length;
    if (!hasData) return { error: 'That backup did not contain tracker records or insulin plans.' };
    return { data: normalized };
  }

  function renderImportConfirmation(importData) {
    const root = getRoot();
    if (!root) return;
    currentEditor = {
      mode: 'import-confirmation',
      pendingImport: importData,
    };
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Import Data Backup</h1>
        <p class="lee_lee_diabetes_help">The backup will be merged with data already on this device. Matching records will not be duplicated.</p>
        <dl class="lee_lee_diabetes_confirm_list">
          <div>
            <dt>Records found</dt>
            <dd>${escapeHtml(importData.records.length)}</dd>
          </div>
          <div>
            <dt>Insulin plans found</dt>
            <dd>${escapeHtml(importData.insulinPlans.length)}</dd>
          </div>
        </dl>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--stacked">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="confirm-import">Import Backup</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="settings">Cancel</button>
        </div>
      </section>
    `;
  }

  function handleBackupImport(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      try {
        const payload = JSON.parse(String(reader.result || ''));
        const validation = validateBackupPayload(payload);
        if (validation.error) {
          renderSettings(validation.error);
          return;
        }
        renderImportConfirmation(validation.data);
      } catch (error) {
        renderSettings('Choose a valid Lee-Lee’s Tracker backup file.');
      }
    });
    reader.readAsText(file);
  }

  function preservePreImportBackup() {
    if (!storageAvailability.available) return false;
    try {
      localStorage.setItem(`${PRE_IMPORT_BACKUP_PREFIX}${Date.now()}`, JSON.stringify(createBackupDocument()));
      return true;
    } catch (error) {
      console.warn('Lee-Lee’s Tracker pre-import backup could not be saved.');
      return false;
    }
  }

  function confirmImportBackup() {
    const importData = currentEditor?.pendingImport;
    if (!importData) return;
    if (!preservePreImportBackup()) {
      setPersistenceStatus('failed');
      renderSettings('Import stopped because a pre-import backup could not be saved on this device.');
      return;
    }
    setPersistenceStatus('saving');
    const result = updateTrackerData((current) => mergeTrackerDocuments(current, importData));
    if (result.ok) setPersistenceStatus('imported');
    renderSettings();
  }

  function retrySave() {
    setPersistenceStatus('saving');
    saveTrackerData(trackerData);
    refreshCurrentViewForSync();
  }

  function requestPersistentStorage() {
    if (!navigator.storage?.persist) return;
    const dismissedKey = `${TRACKER_STORAGE_KEY}:persistent-storage-requested`;
    try {
      if (localStorage.getItem(dismissedKey) === 'true') return;
      navigator.storage.persist().finally(() => {
        try {
          localStorage.setItem(dismissedKey, 'true');
        } catch (error) {
          // Persistence is best effort; localStorage remains the required source of truth.
        }
      });
    } catch (error) {
      // Some browsers restrict this API. The tracker still works with ordinary localStorage.
    }
  }

  function handleExternalStorageUpdate(event) {
    if (event.key !== TRACKER_STORAGE_KEY || !event.newValue) return;
    try {
      const incoming = JSON.parse(event.newValue);
      trackerData = mergeTrackerDocuments(trackerData, incoming);
      records = trackerData.records;
      insulinPlans = trackerData.insulinPlans;
      foodLibrary = trackerData.foodLibrary;
      savedMeals = trackerData.savedMeals;
      setPersistenceStatus('reloaded');
      if (isLimitedMode()) {
        if (currentEditor?.mode === 'foods') refreshFoodLibraryDiscovery();
        if (currentEditor?.carbCalculatorOpen) {
          refreshCarbCalculatorLibrarySearch(getLibraryRoot()?.querySelector('[data-lee-lee-editor]'));
        }
        return;
      }
      if (!currentEditor || ['history', 'history-day', 'reports', 'settings'].includes(currentEditor.mode)) {
        if (currentEditor?.mode === 'settings') {
          renderSettings();
        } else if (currentEditor?.mode === 'history') {
          renderHistory();
        } else if (currentEditor?.mode === 'history-day') {
          renderHistoryDay(currentEditor.dateKey);
        } else if (currentEditor?.mode === 'reports') {
          renderReports();
        } else {
          renderHome();
        }
      }
    } catch (error) {
      console.warn('Lee-Lee’s Tracker received an unreadable storage update.');
    }
  }

  function getPlanTimestampRange(plan) {
    return {
      start: createDateStartTimestamp(plan.effectiveFrom) ?? Number.NEGATIVE_INFINITY,
      end: plan.effectiveTo ? createDateStartTimestamp(plan.effectiveTo) : Number.POSITIVE_INFINITY,
    };
  }

  function getActiveInsulinPlan(recordTimestamp = null) {
    if (recordTimestamp === null) {
      const pointedPlan = insulinPlans.find((plan) => plan.id === trackerData.activeInsulinPlanId);
      if (pointedPlan) return pointedPlan;
      recordTimestamp = Date.now();
    }
    return insulinPlans
      .map((plan) => ({ plan, range: getPlanTimestampRange(plan) }))
      .filter(({ range }) => recordTimestamp >= range.start && recordTimestamp < range.end)
      .sort((a, b) => b.range.start - a.range.start)[0]?.plan || null;
  }

  function calculateMealInsulinDose({ bloodSugar, entryType, insulinPlan, recordTimestamp, totalCarbs = 0 }) {
    if (entryType === 'Low Glucose') return lowGlucoseDoseResult();
    const glucoseText = String(bloodSugar ?? '').trim();
    if (entryType === BEDTIME_CONTEXT_TYPE) {
      if (!insulinPlan || !Number.isFinite(Number(recordTimestamp))) {
        return {
          status: 'unavailable',
          baseUnits: null,
          correctionUnits: null,
          suggestedTotalUnits: null,
          matchedRange: null,
          insulinPlanId: insulinPlan?.id || null,
          message: 'No insulin plan is configured for this date.',
        };
      }
      const baseUnits = getBedtimeBaseUnits(insulinPlan);
      return {
        status: 'calculated',
        baseUnits,
        correctionUnits: null,
        carbDoseUnits: null,
        rawCarbDose: null,
        rawAggregateDose: baseUnits,
        doseRoundingMode: getDoseRoundingMode(insulinPlan),
        doseIncrementUnits: getDoseIncrementUnits(insulinPlan),
        minimumAllowableDoseUnits: getMinimumAllowableDoseUnits(insulinPlan),
        minimumDoseWarning: '',
        suggestedTotalUnits: baseUnits,
        matchedRange: null,
        insulinPlanId: insulinPlan.id,
        message: 'Based on the current clinician-provided insulin plan. Confirm the dose before giving insulin.',
      };
    }
    if (!MEAL_TYPES.includes(entryType) || !insulinPlan?.supportedMealTypes?.includes(entryType)) {
      if (entryType === 'Snacks' || entryType === 'Snack') {
        if (!insulinPlan || !Number.isFinite(Number(recordTimestamp))) {
          return {
            status: 'unavailable',
            baseUnits: null,
            carbDoseUnits: null,
            rawCarbDose: null,
            insulinCarbRatioGrams: null,
            totalCarbs: normalizeNumber(totalCarbs) ?? 0,
            correctionUnits: null,
            rawAggregateDose: null,
            suggestedTotalUnits: null,
            doseRoundingMode: insulinPlan ? getDoseRoundingMode(insulinPlan) : DEFAULT_DOSE_ROUNDING_MODE,
            doseIncrementUnits: insulinPlan ? getDoseIncrementUnits(insulinPlan) : DEFAULT_DOSE_INCREMENT_UNITS,
            minimumAllowableDoseUnits: insulinPlan ? getMinimumAllowableDoseUnits(insulinPlan) : DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
            minimumDoseWarning: '',
            matchedRange: null,
            insulinPlanId: insulinPlan?.id || null,
            message: 'No insulin plan is configured for this date.',
          };
        }
        const snack = calculateSnackSuggestedDose({ totalCarbs, insulinPlan, entryType, recordTimestamp });
        return {
          ...snack,
          baseUnits: null,
          carbDoseUnits: snack.rawCarbDose,
          insulinPlanId: insulinPlan.id,
        };
      }
      if (entryType === 'Correction') {
        if (!insulinPlan || !Number.isFinite(Number(recordTimestamp))) {
          return {
            status: 'unavailable',
            baseUnits: null,
            carbDoseUnits: null,
            rawCarbDose: null,
            insulinCarbRatioGrams: null,
            totalCarbs: null,
            correctionUnits: null,
            rawAggregateDose: null,
            suggestedTotalUnits: null,
            doseRoundingMode: insulinPlan ? getDoseRoundingMode(insulinPlan) : DEFAULT_DOSE_ROUNDING_MODE,
            doseIncrementUnits: insulinPlan ? getDoseIncrementUnits(insulinPlan) : DEFAULT_DOSE_INCREMENT_UNITS,
            minimumAllowableDoseUnits: insulinPlan ? getMinimumAllowableDoseUnits(insulinPlan) : DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
            minimumDoseWarning: '',
            matchedRange: null,
            insulinPlanId: insulinPlan?.id || null,
            message: 'No insulin plan is configured for this date.',
          };
        }
        const correction = getCorrectionDose({ bloodSugar, insulinPlan });
        return {
          status: correction.status,
          baseUnits: null,
          carbDoseUnits: null,
          rawCarbDose: null,
          roundedCarbDose: null,
          insulinCarbRatioGrams: getInsulinCarbRatioGrams(insulinPlan),
          totalCarbs: null,
          correctionUnits: correction.correctionUnits,
          rawAggregateDose: correction.status === 'calculated' ? correction.correctionUnits : null,
          suggestedTotalUnits: correction.status === 'calculated' ? correction.correctionUnits : null,
          doseRoundingMode: getDoseRoundingMode(insulinPlan),
          doseIncrementUnits: getDoseIncrementUnits(insulinPlan),
          minimumAllowableDoseUnits: getMinimumAllowableDoseUnits(insulinPlan),
          minimumDoseWarning: getMinimumDoseWarning(correction.status === 'calculated' ? correction.correctionUnits : null, getMinimumAllowableDoseUnits(insulinPlan)),
          matchedRange: correction.matchedRange,
          insulinPlanId: insulinPlan.id,
          message: getMinimumDoseWarning(correction.status === 'calculated' ? correction.correctionUnits : null, getMinimumAllowableDoseUnits(insulinPlan)) || correction.message || 'Based on the current correction table. Confirm the dose before giving insulin.',
        };
      }
      if (MEAL_TYPES.includes(entryType) && !insulinPlan) {
        return {
          status: 'unavailable',
          baseUnits: null,
          carbDoseUnits: null,
          rawCarbDose: null,
          rawAggregateDose: null,
          correctionUnits: null,
          suggestedTotalUnits: null,
          doseRoundingMode: DEFAULT_DOSE_ROUNDING_MODE,
          doseIncrementUnits: DEFAULT_DOSE_INCREMENT_UNITS,
          minimumAllowableDoseUnits: DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
          minimumDoseWarning: '',
          matchedRange: null,
          insulinPlanId: null,
          message: 'No insulin plan is configured for this date.',
        };
      }
      return {
        status: 'unsupported-entry-type',
        baseUnits: null,
        carbDoseUnits: null,
        rawCarbDose: null,
        rawAggregateDose: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        doseRoundingMode: insulinPlan ? getDoseRoundingMode(insulinPlan) : DEFAULT_DOSE_ROUNDING_MODE,
        doseIncrementUnits: insulinPlan ? getDoseIncrementUnits(insulinPlan) : DEFAULT_DOSE_INCREMENT_UNITS,
        minimumAllowableDoseUnits: insulinPlan ? getMinimumAllowableDoseUnits(insulinPlan) : DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
        minimumDoseWarning: '',
        matchedRange: null,
        insulinPlanId: insulinPlan?.id || null,
        message: 'Automatic dose guidance is available for Breakfast, Lunch, Dinner, Snacks, Correction, and Bedtime under the current plan.',
      };
    }
    if (!insulinPlan || !Number.isFinite(Number(recordTimestamp))) {
      return {
        status: 'unavailable',
        baseUnits: null,
        carbDoseUnits: null,
        rawCarbDose: null,
        rawAggregateDose: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        doseRoundingMode: insulinPlan ? getDoseRoundingMode(insulinPlan) : DEFAULT_DOSE_ROUNDING_MODE,
        doseIncrementUnits: insulinPlan ? getDoseIncrementUnits(insulinPlan) : DEFAULT_DOSE_INCREMENT_UNITS,
        minimumAllowableDoseUnits: insulinPlan ? getMinimumAllowableDoseUnits(insulinPlan) : DEFAULT_MINIMUM_ALLOWABLE_DOSE_UNITS,
        minimumDoseWarning: '',
        matchedRange: null,
        insulinPlanId: insulinPlan?.id || null,
        message: 'No insulin plan is configured for this date.',
      };
    }
    if (!isWholePositiveGlucose(glucoseText)) {
      return {
        status: 'unavailable',
        baseUnits: null,
        carbDoseUnits: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        matchedRange: null,
        insulinPlanId: insulinPlan.id,
        message: 'Enter a positive whole-number blood sugar to see a suggested dose.',
      };
    }
    const calculated = calculateMealSuggestedDose({ bloodSugar, totalCarbs, insulinPlan, entryType, recordTimestamp });
    return {
      ...calculated,
      baseUnits: null,
      carbDoseUnits: calculated.rawCarbDose,
      insulinPlanId: insulinPlan.id,
    };
  }

  window.LeeLeeTrackerDoseHelper = {
    calculateFoodCarbs,
    calculateTotalCarbs,
    isValidCarbCalculatorQuantity,
    normalizeCarbCalculatorRows,
    calculateCarbCalculatorRowTotal,
    calculateCarbCalculatorMealTotal,
    hasValidCarbCalculatorTotal,
    normalizeFoodLibraryItem,
    normalizeSavedMeal,
    normalizeMealComponent,
    searchFoodItems,
    searchCalculatorItems,
    carbRowFromSavedMeal,
    getRecentFoodItems,
    getValidatedStarterFoods,
    seedStarterFoodsInDocument,
    formatFoodSourceLabel,
    calculateMealComponentTotal,
    buildMealComponentsFromCarbCalculatorRows,
    mergeCarbCalculatorRows,
    calculateCarbDose,
    calculateMealSuggestedDose,
    calculateSnackSuggestedDose,
    normalizeTemporaryEatingAdjustment,
    isTemporaryEatingAdjustmentActive,
    getCorrectionDose,
    roundToNearestHalf,
    applyConfiguredDoseRounding,
    normalizeDoseRoundingMode,
    normalizeDoseIncrement,
    normalizeMinimumAllowableDose,
    getMinimumDoseWarning,
    calculateMealInsulinDose,
    getEditorInsulinPlan,
  };

  window.LeeLeeTrackerEntryTypes = {
    eventTypes: EVENT_TYPE_DEFINITIONS.map((definition) => ({ ...definition, fields: [...definition.fields] })),
    all: ENTRY_TYPE_DEFINITIONS.map((definition) => ({ ...definition, fields: [...definition.fields] })),
    primaryTypes: [...PRIMARY_TYPES],
    mealTypes: [...MEAL_TYPES],
    mealContextTypes: [...MEAL_CONTEXT_TYPES],
    getEventTypeConfig: (eventType) => {
      const config = getEventTypeConfig(eventType);
      return { ...config, fields: [...config.fields] };
    },
    getContextOptionsForEventType,
    getEntryTypeConfig: (type) => {
      const config = getEntryTypeConfig(type);
      return { ...config, fields: [...config.fields] };
    },
    entryTypeUsesMealGuidance,
    entryTypeUsesFoodCalculator,
    entryTypeHasField,
    isPreMealTimerEntryEligible,
  };

  function getRecordEventDateKey(record) {
    return getLocalDateKey(new Date(getRecordTimestamp(record)));
  }

  function getRecordActualInsulin(record) {
    if (isLowGlucoseRecord(record)) return null;
    return normalizeNumber(record?.administeredInsulinUnits ?? record?.insulinUnits);
  }

  function sortRecordsChronologically(sourceRecords) {
    return sourceRecords
      .slice()
      .sort((a, b) => getRecordTimestamp(a) - getRecordTimestamp(b));
  }

  function sortRecordsNewestFirst(sourceRecords) {
    return sourceRecords
      .slice()
      .sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a));
  }

  function addDays(dateKey, delta) {
    const day = parseDateKeyToUtcDay(dateKey);
    if (day == null) return '';
    return formatUtcDayAsDateKey(day + delta);
  }

  function parseDateKeyToUtcDay(dateKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const timestamp = Date.UTC(year, month - 1, day);
    const date = new Date(timestamp);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return Math.floor(timestamp / (24 * 60 * 60 * 1000));
  }

  function formatUtcDayAsDateKey(utcDay) {
    if (!Number.isFinite(utcDay)) return '';
    const date = new Date(utcDay * 24 * 60 * 60 * 1000);
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getDateRangeBounds(rangeValue, startDate = '', endDate = '') {
    const today = getLocalDateKey();
    const option = DATE_RANGE_OPTIONS.find((item) => item.value === rangeValue);
    if (rangeValue === 'custom') {
      return {
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : '',
        endDate: /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : '',
      };
    }
    if (!option || option.days == null) {
      return { startDate: '', endDate: '' };
    }
    return {
      startDate: addDays(today, -(option.days - 1)),
      endDate: today,
    };
  }

  function filterRecordsByDateRange(sourceRecords, filters) {
    const bounds = getDateRangeBounds(filters.range, filters.startDate, filters.endDate);
    return sourceRecords.filter((record) => {
      const dateKey = getRecordEventDateKey(record);
      const afterStart = !bounds.startDate || dateKey >= bounds.startDate;
      const beforeEnd = !bounds.endDate || dateKey <= bounds.endDate;
      return afterStart && beforeEnd;
    });
  }

  function filterRecordsByEntryType(sourceRecords, type) {
    if (!type || type === 'All') return sourceRecords;
    return sourceRecords.filter((record) => record.type === type);
  }

  function getFilteredRecords(sourceRecords, filters) {
    return filterRecordsByEntryType(filterRecordsByDateRange(sourceRecords, filters), filters.type);
  }

  function groupRecordsByLocalDate(sourceRecords) {
    const groups = new Map();
    sortRecordsChronologically(sourceRecords).forEach((record) => {
      const dateKey = getRecordEventDateKey(record);
      if (!groups.has(dateKey)) groups.set(dateKey, []);
      groups.get(dateKey).push(record);
    });
    return [...groups.entries()]
      .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
      .map(([dateKey, dateRecords]) => ({
        dateKey,
        records: sortRecordsChronologically(dateRecords),
      }));
  }

  const dailySummaryCache = new Map();

  function getDailySummaryCacheKey(sourceRecords) {
    return sourceRecords
      .slice()
      .sort((a, b) => getRecordTimestamp(a) - getRecordTimestamp(b) || String(a.id || '').localeCompare(String(b.id || '')))
      .map((record) => [
        record.id,
        record.eventType ?? '',
        record.bloodSugar ?? '',
        getRecordActualInsulin(record) ?? '',
        record.insulinType ?? record.insulin_type ?? record.insulinCategory ?? record.insulin_category ?? '',
        record.mealCarbs ?? '',
        record.activityDurationMinutes ?? '',
        record.updatedAt ?? '',
      ].join(':'))
      .join('|');
  }

  function calculateDailySummary(sourceRecords) {
    const cacheKey = getDailySummaryCacheKey(sourceRecords);
    if (dailySummaryCache.has(cacheKey)) return dailySummaryCache.get(cacheKey);
    const glucoseValues = sourceRecords
      .map((record) => normalizeBloodSugar(record.bloodSugar))
      .filter((value) => value != null);
    const insulinClassifications = sourceRecords
      .map(classifyActualInsulin)
      .filter((value) => value != null);
    const insulinValues = insulinClassifications.map((classification) => classification.actual);
    const fastActingInsulinValues = insulinClassifications
      .filter((classification) => classification.isFastActing)
      .map((classification) => classification.actual);
    const longActingInsulinValues = insulinClassifications
      .filter((classification) => classification.isLongActing)
      .map((classification) => classification.actual);
    const totalGlucose = glucoseValues.reduce((sum, value) => sum + value, 0);
    const totalInsulin = insulinValues.reduce((sum, value) => sum + value, 0);
    const fastActingInsulin = fastActingInsulinValues.reduce((sum, value) => sum + value, 0);
    const longActingInsulin = longActingInsulinValues.reduce((sum, value) => sum + value, 0);
    const summary = {
      entryCount: sourceRecords.length,
      averageBloodSugar: glucoseValues.length ? Math.round(totalGlucose / glucoseValues.length) : null,
      highestBloodSugar: glucoseValues.length ? Math.max(...glucoseValues) : null,
      lowestBloodSugar: glucoseValues.length ? Math.min(...glucoseValues) : null,
      totalInsulin: insulinValues.length ? totalInsulin : null,
      fastActingInsulin: insulinValues.length ? fastActingInsulin : null,
      longActingInsulin: insulinValues.length ? longActingInsulin : null,
    };
    dailySummaryCache.set(cacheKey, summary);
    return summary;
  }

  function getRecordCarbs(record) {
    if (isLowGlucoseRecord(record)) return null;
    return normalizeNumber(record?.mealCarbs ?? record?.totalCarbs ?? record?.carbs);
  }

  function average(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  }

  function sumValues(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
  }

  function uniqueRecordDateKeys(sourceRecords) {
    return [...new Set(sourceRecords.map(getRecordEventDateKey).filter(Boolean))].sort();
  }

  function getInclusiveCalendarDayCount(startDate, endDate) {
    const start = parseDateKeyToUtcDay(startDate);
    const end = parseDateKeyToUtcDay(endDate);
    if (start == null || end == null || end < start) return null;
    return end - start + 1;
  }

  function getReportDayCount(sourceRecords, filters = {}) {
    const resolvedRange = filters?.resolved === true ? filters : resolveReportRange(filters);
    const boundedCount = resolvedRange.dayCount;
    if (boundedCount != null) return boundedCount;
    return uniqueRecordDateKeys(sourceRecords).length;
  }

  function resolveReportRange(filters = {}, now = new Date()) {
    const todayKey = getLocalDateKey(now);
    const range = filters.range || 'last7';
    if (range === 'custom') {
      const startDate = /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate || '') ? filters.startDate : '';
      const endDate = /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate || '') ? filters.endDate : '';
      const dayCount = getInclusiveCalendarDayCount(startDate, endDate);
      const dateKeys = dayCount ? getCalendarDateKeys(startDate, endDate) : [];
      const includesToday = Boolean(startDate && endDate && startDate <= todayKey && todayKey <= endDate);
      return {
        resolved: true,
        range,
        startDate,
        endDate,
        dayCount,
        dateKeys,
        includesToday,
        isPartial: includesToday,
        descriptor: formatReportRangeDescriptor(dayCount, includesToday),
      };
    }
    const option = REPORT_RANGE_OPTIONS.find((item) => item.value === range);
    if (!option || option.days == null) {
      return {
        resolved: true,
        range,
        startDate: '',
        endDate: '',
        dayCount: null,
        dateKeys: [],
        includesToday: false,
        isPartial: false,
        descriptor: '',
      };
    }
    const endDate = addDays(todayKey, -1);
    const startDate = addDays(endDate, -(option.days - 1));
    const dayCount = getInclusiveCalendarDayCount(startDate, endDate);
    return {
      resolved: true,
      range,
      startDate,
      endDate,
      dayCount,
      dateKeys: dayCount ? getCalendarDateKeys(startDate, endDate) : [],
      includesToday: false,
      isPartial: false,
      descriptor: dayCount ? `${dayCount} completed days` : '',
    };
  }

  function getGlucoseTargetRange(settings = trackerData.settings || {}) {
    const plan = getCurrentPlan() || {};
    const min = normalizeBloodSugar(settings.glucoseTargetMin ?? settings.targetGlucoseMin ?? settings.targetRangeMin ?? plan.targetGlucoseMin ?? plan.targetGlucoseLow);
    const max = normalizeBloodSugar(settings.glucoseTargetMax ?? settings.targetGlucoseMax ?? settings.targetRangeMax ?? plan.targetGlucoseMax ?? plan.targetGlucoseHigh);
    return min != null && max != null && min <= max ? { min, max } : null;
  }

  function normalizeInsulinType(value) {
    const normalized = String(value || '').trim().toLowerCase().replace(/[_\s]+/g, '-');
    if (['long-acting', 'longacting', 'long', 'basal'].includes(normalized)) return 'long-acting';
    if (['fast-acting', 'fastacting', 'rapid-acting', 'rapid', 'bolus', 'short-acting', 'short'].includes(normalized)) return 'fast-acting';
    return '';
  }

  function getTreatmentInsulinTypeForContext(type) {
    return type === BEDTIME_CONTEXT_TYPE ? 'long-acting' : 'fast-acting';
  }

  function classifyActualInsulin(record) {
    const actual = getRecordActualInsulin(record);
    if (actual == null) return null;
    const type = normalizeRecordContext(record?.type, normalizeEventType(record?.eventType, record));
    const explicitInsulinType = normalizeInsulinType(record?.insulinType ?? record?.insulin_type ?? record?.insulinCategory ?? record?.insulin_category);
    const insulinType = explicitInsulinType || getTreatmentInsulinTypeForContext(type);
    const isLongActing = insulinType === 'long-acting';
    const isMealRelated = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Snack'].includes(type);
    const isCorrection = type === 'Correction';
    return {
      actual,
      isFastActing: !isLongActing,
      isLongActing,
      insulinType,
      recordedInsulinType: explicitInsulinType,
      isMealRelated,
      isCorrection,
      type,
    };
  }

  function createValueSummary(values) {
    const validValues = values.filter((value) => value != null);
    return {
      count: validValues.length,
      total: sumValues(validValues),
      average: average(validValues),
      min: validValues.length ? Math.min(...validValues) : null,
      max: validValues.length ? Math.max(...validValues) : null,
    };
  }

  function calculatePerDay(value, dayCount) {
    return value != null && dayCount ? value / dayCount : null;
  }

  function getCalendarDateKeys(startDate, endDate) {
    const startDay = parseDateKeyToUtcDay(startDate);
    const endDay = parseDateKeyToUtcDay(endDate);
    if (startDay == null || endDay == null || endDay < startDay) return [];
    const keys = [];
    for (let day = startDay; day <= endDay; day += 1) {
      keys.push(formatUtcDayAsDateKey(day));
    }
    return keys;
  }

  function formatReportRangeDescriptor(dayCount, includesToday = false) {
    if (!dayCount) return '';
    return includesToday
      ? `${dayCount} calendar days - includes partial current day`
      : `${dayCount} completed days`;
  }

  function getReportDateKeys(filters = {}) {
    const resolvedRange = filters?.resolved === true ? filters : resolveReportRange(filters);
    return [...resolvedRange.dateKeys];
  }

  function getExpectedBedtimeDoseDateKeys(filters = {}, now = new Date()) {
    const resolvedRange = filters?.resolved === true ? filters : resolveReportRange(filters, now);
    const todayKey = getLocalDateKey(now);
    return resolvedRange.dateKeys.filter((dateKey) => dateKey < todayKey);
  }

  function calculateReportSummary(sourceRecords, filters = {}, settings = trackerData.settings || {}, options = {}) {
    const visibleRecords = sourceRecords.filter((record) => !isRecordDeleted(record));
    const resolvedRange = filters?.resolved === true ? filters : resolveReportRange(filters, options.now instanceof Date ? options.now : new Date());
    const dayCount = getReportDayCount(visibleRecords, resolvedRange);
    const glucoseValues = visibleRecords.map((record) => normalizeBloodSugar(record.bloodSugar)).filter((value) => value != null);
    const insulinEvents = visibleRecords.map(classifyActualInsulin).filter(Boolean);
    const carbValues = visibleRecords.map(getRecordCarbs).filter((value) => value != null);
    const targetRange = getGlucoseTargetRange(settings);
    const targetCounts = targetRange && glucoseValues.length
      ? glucoseValues.reduce((counts, value) => {
        if (value < targetRange.min) counts.below += 1;
        else if (value > targetRange.max) counts.above += 1;
        else counts.inRange += 1;
        return counts;
      }, { inRange: 0, below: 0, above: 0 })
      : null;
    const insulinValues = insulinEvents.map((event) => event.actual);
    const fastActingValues = insulinEvents.filter((event) => event.isFastActing).map((event) => event.actual);
    const longActingValues = insulinEvents.filter((event) => event.isLongActing).map((event) => event.actual);
    const bedtimeLongActingValues = insulinEvents.filter((event) => event.isLongActing && event.type === BEDTIME_CONTEXT_TYPE).map((event) => event.actual);
    const bedtimeLongActingDateKeys = uniqueRecordDateKeys(visibleRecords.filter((record) => {
      const insulin = classifyActualInsulin(record);
      return insulin?.isLongActing && insulin.type === BEDTIME_CONTEXT_TYPE;
    }));
    const expectedBedtimeDoseDateKeys = getExpectedBedtimeDoseDateKeys(resolvedRange, options.now instanceof Date ? options.now : new Date());
    const mealValues = insulinEvents.filter((event) => event.isMealRelated).map((event) => event.actual);
    const correctionValues = insulinEvents.filter((event) => event.isCorrection).map((event) => event.actual);
    return {
      range: resolvedRange,
      dayCount,
      entryCount: visibleRecords.length,
      calendarDateCount: uniqueRecordDateKeys(visibleRecords).length,
      rates: {
        entriesPerDay: calculatePerDay(visibleRecords.length, dayCount),
        glucoseReadingsPerDay: calculatePerDay(glucoseValues.length, dayCount),
        insulinAdministrationsPerDay: calculatePerDay(insulinEvents.length, dayCount),
      },
      glucose: {
        ...createValueSummary(glucoseValues),
        targetRange,
        targetCounts,
        inRangePercent: targetCounts ? (targetCounts.inRange / glucoseValues.length) * 100 : null,
        belowRangePercent: targetCounts ? (targetCounts.below / glucoseValues.length) * 100 : null,
        aboveRangePercent: targetCounts ? (targetCounts.above / glucoseValues.length) * 100 : null,
      },
      insulin: {
        ...createValueSummary(insulinValues),
        averagePerDay: calculatePerDay(sumValues(insulinValues), dayCount),
        fastActing: createValueSummary(fastActingValues),
        fastActingAveragePerDay: calculatePerDay(sumValues(fastActingValues), dayCount),
        longActing: createValueSummary(longActingValues),
        bedtimeLongActing: {
          ...createValueSummary(bedtimeLongActingValues),
          average: average(bedtimeLongActingValues),
          expectedCount: expectedBedtimeDoseDateKeys.length,
          recordedExpectedCount: bedtimeLongActingDateKeys.filter((dateKey) => expectedBedtimeDoseDateKeys.includes(dateKey)).length,
        },
        mealRelated: createValueSummary(mealValues),
        mealRelatedAverage: average(mealValues),
        correction: createValueSummary(correctionValues),
        correctionAverage: average(correctionValues),
      },
      carbs: {
        ...createValueSummary(carbValues),
        averagePerDay: calculatePerDay(sumValues(carbValues), dayCount),
        averagePerEntry: average(carbValues),
      },
    };
  }

  function calculateContextAverages(sourceRecords) {
    return EXTRA_TYPES.map((type) => {
      const contextRecords = sourceRecords.filter((record) => record.type === type);
      if (!contextRecords.length) return null;
      const glucose = createValueSummary(contextRecords.map((record) => normalizeBloodSugar(record.bloodSugar)));
      const carbs = createValueSummary(contextRecords.map(getRecordCarbs));
      const insulin = createValueSummary(contextRecords.map(getRecordActualInsulin));
      return {
        type,
        recordCount: contextRecords.length,
        glucose,
        carbs,
        insulin,
      };
    }).filter(Boolean);
  }

  function buildAveragesReport(sourceRecords, filters = {}) {
    const summary = calculateReportSummary(sourceRecords, filters);
    return {
      summary,
      contexts: calculateContextAverages(sourceRecords),
      typicalDay: calculateContextAverages(sourceRecords)
        .filter((context) => ['Breakfast', 'Lunch', 'Dinner', BEDTIME_CONTEXT_TYPE].includes(context.type)),
    };
  }

  function buildTrendSeries(sourceRecords) {
    const sorted = sortRecordsChronologically(sourceRecords);
    return {
      glucose: sorted
        .map((record) => ({ record, value: normalizeBloodSugar(record.bloodSugar), timestamp: getRecordTimestamp(record) }))
        .filter((point) => point.value != null),
      insulin: sorted
        .map((record) => {
          const insulin = classifyActualInsulin(record);
          return insulin ? { record, value: insulin.actual, timestamp: getRecordTimestamp(record), category: insulin.isLongActing ? 'Long-acting' : 'Fast-acting' } : null;
        })
        .filter(Boolean),
      carbs: sorted
        .map((record) => ({ record, value: getRecordCarbs(record), timestamp: getRecordTimestamp(record) }))
        .filter((point) => point.value != null),
    };
  }

  function getDailySummaryCacheSize() {
    return dailySummaryCache.size;
  }

  function buildClinicalLog(sourceRecords) {
    return groupRecordsByLocalDate(sourceRecords).map((group) => {
      const usedIds = new Set();
      const primary = {};
      PRIMARY_TYPES.forEach((type) => {
        const record = group.records.find((item) => item.type === type && !usedIds.has(item.id));
        if (record) {
          primary[type] = record;
          usedIds.add(record.id);
        }
      });
      return {
        ...group,
        primary,
        additionalRecords: group.records.filter((record) => !usedIds.has(record.id)),
        summary: calculateDailySummary(group.records),
      };
    });
  }

  function buildDetailedReport(sourceRecords) {
    return groupRecordsByLocalDate(sourceRecords).map((group) => ({
      ...group,
      summary: calculateDailySummary(group.records),
    }));
  }

  function buildClinicalReport(sourceRecords) {
    return {
      id: 'clinical',
      title: 'Clinical Log',
      groups: buildClinicalLog(sourceRecords),
    };
  }

  function buildDetailedReportData(sourceRecords) {
    return {
      id: 'detailed',
      title: 'Detailed Report',
      groups: buildDetailedReport(sourceRecords),
    };
  }

  const REPORT_REGISTRY = [
    {
      id: 'clinical',
      title: 'Clinical Log',
      description: 'A compact table modeled after a paper blood-sugar log.',
      builder: buildClinicalReport,
      printLayout: 'landscape',
    },
    {
      id: 'detailed',
      title: 'Detailed Report',
      description: 'Every selected record with dose details and notes.',
      builder: buildDetailedReportData,
      printLayout: 'portrait',
    },
  ];

  function getReportDefinition(reportId) {
    return REPORT_REGISTRY.find((report) => report.id === reportId) || REPORT_REGISTRY[0];
  }

  function isRecordDeleted(record) {
    return Boolean(record?.deletedAt || record?.deleted_at);
  }

  function activeRecords() {
    return records.filter((record) => !isRecordDeleted(record));
  }

  function deletedRecords() {
    return sortRecordsNewestFirst(records.filter(isRecordDeleted));
  }

  function getHistoryInitialWindowDays() {
    const value = trackerData.settings?.historyInitialWindowDays;
    if (value === 'all') return null;
    const numeric = Number(value);
    return HISTORY_WINDOW_OPTIONS.some((option) => option.days === numeric)
      ? numeric
      : DEFAULT_HISTORY_WINDOW_DAYS;
  }

  function resetHistoryVisibleWindow() {
    historyVisibleDayCount = getHistoryInitialWindowDays();
  }

  function getVisibleHistoryGroups(groups, visibleDayCount) {
    if (visibleDayCount == null) return groups;
    return groups.slice(0, visibleDayCount);
  }

  function getHistoryFilterCount(filters) {
    return [
      filters.range !== 'all',
      filters.type !== 'All',
    ].filter(Boolean).length;
  }

  function getHistoryVisibleSummary(groups) {
    const dayCount = groups.length;
    const entryCount = groups.reduce((count, group) => count + group.records.length, 0);
    return `${dayCount} ${dayCount === 1 ? 'Day' : 'Days'} • ${entryCount} ${entryCount === 1 ? 'Entry' : 'Entries'}`;
  }

  function getTodaysActivityRecords(sourceRecords, todayDateKey = getLocalDateKey()) {
    return sourceRecords
      .filter((record) => !isRecordDeleted(record))
      .filter((record) => getRecordEventDateKey(record) === todayDateKey)
      .sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a));
  }

  function formatDateKey(dateKey) {
    const timestamp = createDateStartTimestamp(dateKey);
    return timestamp == null ? dateKey : formatDate(new Date(timestamp));
  }

  function formatShortDateKey(dateKey) {
    const timestamp = createDateStartTimestamp(dateKey);
    if (timestamp == null) return dateKey;
    return new Intl.DateTimeFormat(navigator.language || undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(timestamp));
  }

  function formatDateRangeText(rangeOrFilters) {
    const resolvedRange = rangeOrFilters?.resolved === true ? rangeOrFilters : resolveReportRange(rangeOrFilters);
    if (resolvedRange.startDate && resolvedRange.endDate) {
      return `${formatShortDateKey(resolvedRange.startDate)} through ${formatShortDateKey(resolvedRange.endDate)}`;
    }
    return 'the selected range';
  }

  function formatReportRangeSummary(rangeOrFilters) {
    const resolvedRange = rangeOrFilters?.resolved === true ? rangeOrFilters : resolveReportRange(rangeOrFilters);
    const rangeText = formatDateRangeText(resolvedRange);
    return [rangeText, resolvedRange.descriptor].filter(Boolean).join(' - ');
  }

  function formatSummaryValue(value, formatter, fallback = 'No data') {
    return value == null ? fallback : formatter(value);
  }

  function todaysRecords() {
    return getTodaysActivityRecords(records);
  }

  function latestRecordForType(type) {
    return todaysRecords().find((record) => record.type === type) || null;
  }

  function formatBloodSugar(value) {
    return value == null ? '' : `${value} mg/dL`;
  }

  function formatInsulin(value) {
    if (value == null) return '';
    const formattedValue = formatDoseNumber(value);
    return formattedValue ? `${formattedValue} ${Number(formattedValue) === 1 ? 'unit' : 'units'}` : '';
  }

  function formatDoseNumber(value) {
    if (value == null) return '';
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(2).replace(/\.?0+$/, '') : '';
  }

  function formatCarbs(value) {
    return value == null ? '' : `${value} g carbs`;
  }

  function renderNumeric(value) {
    return `<span class="lee_lee_diabetes_numeric">${escapeHtml(value)}</span>`;
  }

  function renderBloodSugar(value) {
    return value == null ? '' : `${renderNumeric(value)} mg/dL`;
  }

  function renderInsulin(value) {
    if (value == null) return '';
    const formattedValue = formatDoseNumber(value);
    return formattedValue ? `${renderNumeric(formattedValue)} ${Number(formattedValue) === 1 ? 'unit' : 'units'}` : '';
  }

  function renderCarbs(value) {
    return value == null ? '' : `${renderNumeric(value)} g carbs`;
  }

  function renderCarbGrams(value) {
    return value == null ? '' : `${renderNumeric(value)} g`;
  }

  function renderDoseNumber(value) {
    const formattedValue = formatDoseNumber(value);
    return formattedValue ? renderNumeric(formattedValue) : '';
  }

  function renderSummaryValue(value, formatter, fallback = 'No data') {
    return value == null ? escapeHtml(fallback) : formatter(value);
  }

  function renderFormattedValue(value) {
    const text = String(value ?? '');
    if (!text) return '';
    const escaped = escapeHtml(text);
    const leadingMeasurementMatch = text.match(/^(-?\d+(?:\.\d+)?)(\+?)(?:\s+)(mg\/dL|g carbs?|units?|entries?|entry|records?|readings?|administrations?|days?)(.*)$/);
    if (leadingMeasurementMatch) {
      return `${renderNumeric(`${leadingMeasurementMatch[1]}${leadingMeasurementMatch[2]}`)} ${escapeHtml(leadingMeasurementMatch[3])}${escapeHtml(leadingMeasurementMatch[4])}`;
    }
    const measurementMatch = text.match(/^(-?\d+(?:\.\d+)?)(\+?)(?:\s+)(mg\/dL|g carbs?|units?|entries?|entry|records?|readings?|administrations?|days?)$/);
    if (measurementMatch) {
      return `${renderNumeric(`${measurementMatch[1]}${measurementMatch[2]}`)} ${escapeHtml(measurementMatch[3])}`;
    }
    const percentMatch = text.match(/^(-?\d+(?:\.\d+)?)%$/);
    if (percentMatch) return `${renderNumeric(percentMatch[1])}%`;
    const countRatioMatch = text.match(/^(\d+) of (\d+)$/);
    if (countRatioMatch) return `${renderNumeric(countRatioMatch[1])} of ${renderNumeric(countRatioMatch[2])}`;
    if (/^-?\d+(?:\.\d+)?$/.test(text)) return renderNumeric(text);
    if (/^\d{1,2}:\d{2}(?:\s?[AP]M)?$/i.test(text)) return renderNumeric(text);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return renderNumeric(text);
    return escaped;
  }

  function renderCount(count, singular, plural = `${singular}s`) {
    return `${renderNumeric(count)} ${count === 1 ? escapeHtml(singular) : escapeHtml(plural)}`;
  }

  function formatMealComponentLabel(component) {
    const item = normalizeMealComponent(component);
    if (!item) return '';
    const name = [item.emojiSnapshot, item.nameSnapshot || 'Manual amount'].filter(Boolean).join(' ');
    return item.quantity && item.quantity !== 1 && item.componentType !== 'manual'
      ? `${formatCarbAmount(item.quantity)}× ${name}`
      : name;
  }

  function renderMealComponentLabel(component) {
    const item = normalizeMealComponent(component);
    if (!item) return '';
    const name = [item.emojiSnapshot, item.nameSnapshot || 'Manual amount'].filter(Boolean).join(' ');
    return item.quantity && item.quantity !== 1 && item.componentType !== 'manual'
      ? `${renderNumeric(formatCarbAmount(item.quantity))}× ${escapeHtml(name)}`
      : escapeHtml(name);
  }

  function getMealComponentSummary(record) {
    const components = Array.isArray(record?.mealComponents)
      ? record.mealComponents.map(normalizeMealComponent).filter(Boolean)
      : [];
    if (components.length) {
      return components.map(formatMealComponentLabel).filter(Boolean).join(' · ');
    }
    return '';
  }

  function formatActivityDuration(value) {
    return value == null ? '' : `${value} min`;
  }

  function renderActivityDuration(value) {
    return value == null ? '' : `${renderNumeric(value)} min`;
  }

  function formatRange(range) {
    if (!range) return '';
    if (range.minGlucose == null) return `Below ${Number(range.maxGlucose) + 1} mg/dL`;
    if (range.maxGlucose == null) return `${range.minGlucose}+ mg/dL`;
    return `${range.minGlucose}-${range.maxGlucose} mg/dL`;
  }

  function renderRange(range) {
    if (!range) return '';
    if (range.minGlucose == null) return `Below ${renderBloodSugar(Number(range.maxGlucose) + 1)}`;
    if (range.maxGlucose == null) return `${renderNumeric(`${range.minGlucose}+`)} mg/dL`;
    return `${renderNumeric(`${range.minGlucose}-${range.maxGlucose}`)} mg/dL`;
  }

  function formatRecordDateTime(timestamp) {
    const date = new Date(timestamp);
    return `${formatDate(date)} at ${formatTime(timestamp)}`;
  }

  function renderRecordDateTime(timestamp) {
    const date = new Date(timestamp);
    return `${renderNumeric(formatDate(date))} at ${renderNumeric(formatTime(timestamp))}`;
  }

  function renderPreMealTimerSourceTimestamp(timestamp) {
    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) return '';
    const shortDate = new Intl.DateTimeFormat(navigator.language || undefined, {
      month: 'short',
      day: 'numeric',
    }).format(date);
    return `${renderNumeric(shortDate)} <span aria-hidden="true">·</span> ${renderNumeric(formatTime(timestamp))}`;
  }

  function getMealDoseSummary(record) {
    if (!record || record.doseCalculationStatus !== 'calculated' || record.suggestedTotalUnits == null) return '';
    const given = formatInsulin(record.administeredInsulinUnits ?? record.insulinUnits) || 'No insulin';
    const suggested = formatInsulin(record.suggestedTotalUnits);
    if (record.type === BEDTIME_CONTEXT_TYPE) {
      return `Given: ${given} · Suggested: ${suggested}`;
    }
    if (record.suggestedCarbDoseUnits != null || record.rawCarbDose != null) {
      const parts = [];
      if (record.suggestedCarbDoseUnits != null) parts.push(`${formatInsulin(record.suggestedCarbDoseUnits)} carbs`);
      if (record.suggestedCorrectionUnits != null) parts.push(`${formatInsulin(record.suggestedCorrectionUnits)} correction`);
      const breakdown = parts.length ? parts.join(' + ') : 'Carb coverage';
      return `Given: ${given} · Suggested: ${suggested} · ${breakdown}`;
    }
    const breakdown = `${formatInsulin(record.suggestedBaseUnits)} base + ${formatInsulin(record.suggestedCorrectionUnits)} correction`;
    return `Given: ${given} · Suggested: ${suggested} · ${breakdown}`;
  }

  function renderMealDoseSummary(record) {
    if (!record || record.doseCalculationStatus !== 'calculated' || record.suggestedTotalUnits == null) return '';
    const given = renderInsulin(record.administeredInsulinUnits ?? record.insulinUnits) || 'No insulin';
    const suggested = renderInsulin(record.suggestedTotalUnits);
    if (record.type === BEDTIME_CONTEXT_TYPE) {
      return `Given: ${given} · Suggested: ${suggested}`;
    }
    if (record.suggestedCarbDoseUnits != null || record.rawCarbDose != null) {
      const parts = [];
      if (record.suggestedCarbDoseUnits != null) parts.push(`${renderInsulin(record.suggestedCarbDoseUnits)} carbs`);
      if (record.suggestedCorrectionUnits != null) parts.push(`${renderInsulin(record.suggestedCorrectionUnits)} correction`);
      const breakdown = parts.length ? parts.join(' + ') : 'Carb coverage';
      return `Given: ${given} · Suggested: ${suggested} · ${breakdown}`;
    }
    const breakdown = `${renderInsulin(record.suggestedBaseUnits)} base + ${renderInsulin(record.suggestedCorrectionUnits)} correction`;
    return `Given: ${given} · Suggested: ${suggested} · ${breakdown}`;
  }

  function getRenderedRecordPrimaryValue(record) {
    if (!record) return '';
    if (record.eventType === 'meal') return renderCarbs(record.mealCarbs);
    if (record.eventType === 'activity') return escapeHtml(record.activityDescription || 'Activity');
    if (record.eventType === 'check-insulin' && ['Snacks', 'Snack'].includes(record.type)) {
      return renderCarbs(record.mealCarbs) || renderBloodSugar(record.bloodSugar) || renderInsulin(getRecordActualInsulin(record));
    }
    if (record.eventType === 'check-insulin') {
      return renderBloodSugar(record.bloodSugar) || renderCarbs(record.mealCarbs) || renderInsulin(getRecordActualInsulin(record));
    }
    if (record.eventType === 'note') return record.notes ? 'Note' : '';
    return renderBloodSugar(record.bloodSugar);
  }

  function getRenderedRecordSecondaryLines(record, { today = false } = {}) {
    if (!record) return [];
    if (record.eventType === 'meal') {
      return [
        escapeHtml(record.type),
        escapeHtml(record.mealDescription || ''),
        today ? renderTodayFoodContributions(record) : '',
        escapeHtml(record.notes || ''),
      ].filter(Boolean);
    }
    if (record.eventType === 'activity') {
      return [
        [renderActivityDuration(record.activityDurationMinutes), escapeHtml(record.activityIntensity || '')].filter(Boolean).join(' · '),
        escapeHtml(record.notes || ''),
      ].filter(Boolean);
    }
    if (record.eventType === 'check-insulin') {
      const primary = getRecordPrimaryValue(record);
      const actualInsulin = formatInsulin(getRecordActualInsulin(record));
      const carbs = formatCarbs(record.mealCarbs);
      const foodSummary = today ? renderTodayFoodContributions(record)
        : (Array.isArray(record?.mealComponents)
          ? record.mealComponents.map(renderMealComponentLabel).filter(Boolean).join(' · ')
          : '');
      return [
        carbs && carbs !== primary ? renderCarbs(record.mealCarbs) : '',
        actualInsulin && actualInsulin !== primary ? `<span class="lee_lee_diabetes_insulin_given">${renderInsulin(getRecordActualInsulin(record))}${today ? ' given' : ''}</span>` : '',
        renderEntryDoseBreakdown(record),
        foodSummary,
        renderMealDoseSummary(record),
        escapeHtml(record.notes || ''),
      ].filter(Boolean);
    }
    if (record.eventType === 'note') {
      return [escapeHtml(record.notes || 'No note text')].filter(Boolean);
    }
    return [
      escapeHtml(record.type),
      escapeHtml(record.notes || ''),
    ].filter(Boolean);
  }


  function getEventTypeLabel(eventType) {
    return getEventTypeConfig(eventType).label;
  }

  function getRecordPrimaryValue(record) {
    if (!record) return '';
    if (record.eventType === 'meal') return formatCarbs(record.mealCarbs);
    if (record.eventType === 'activity') return record.activityDescription || 'Activity';
    if (record.eventType === 'check-insulin' && ['Snacks', 'Snack'].includes(record.type)) return formatCarbs(record.mealCarbs) || formatBloodSugar(record.bloodSugar) || formatInsulin(getRecordActualInsulin(record));
    if (record.eventType === 'check-insulin') return formatBloodSugar(record.bloodSugar) || formatCarbs(record.mealCarbs) || formatInsulin(getRecordActualInsulin(record));
    if (record.eventType === 'note') return record.notes ? 'Note' : '';
    return formatBloodSugar(record.bloodSugar);
  }

  function getRecordSecondaryLines(record) {
    if (!record) return [];
    if (record.eventType === 'meal') {
      return [
        record.type,
        record.mealDescription || '',
        record.notes || '',
      ].filter(Boolean);
    }
    if (record.eventType === 'activity') {
      return [
        [formatActivityDuration(record.activityDurationMinutes), record.activityIntensity].filter(Boolean).join(' · '),
        record.notes || '',
      ].filter(Boolean);
    }
    if (record.eventType === 'check-insulin') {
      const primary = getRecordPrimaryValue(record);
      const actualInsulin = formatInsulin(getRecordActualInsulin(record));
      const carbs = formatCarbs(record.mealCarbs);
      const foodSummary = getMealComponentSummary(record);
      return [
        carbs && carbs !== primary ? carbs : '',
        actualInsulin && actualInsulin !== primary ? actualInsulin : '',
        foodSummary,
        getMealDoseSummary(record),
        record.notes || '',
      ].filter(Boolean);
    }
    if (record.eventType === 'note') {
      return [record.notes || 'No note text'].filter(Boolean);
    }
    return [
      record.type,
      getMealDoseSummary(record),
      record.notes || '',
    ].filter(Boolean);
  }

  function getRecordDisplayTitle(record) {
    if (record.eventType === 'meal') return record.type;
    if (record.eventType === 'activity') return 'Activity';
    if (record.eventType === 'check-insulin') return normalizeRecordContext(record.type, 'check-insulin');
    if (record.eventType === 'note') return 'Note';
    return 'Blood Glucose';
  }

  function renderValuePills(record) {
    if (!record) return '';
    const values = [
      renderBloodSugar(record.bloodSugar),
      renderInsulin(getRecordActualInsulin(record)),
    ].filter(Boolean);
    return values.length
      ? `<div class="lee_lee_diabetes_card_values">${values.map((value) => `<span class="lee_lee_diabetes_pill">${value}</span>`).join('')}</div>`
      : '';
  }

  function getEntryCardContent(record) {
    return {
      title: getRecordDisplayTitle(record),
      primary: getRecordPrimaryValue(record),
      secondary: getRecordSecondaryLines(record),
      timestamp: getRecordTimestamp(record),
    };
  }

  function renderTodayFoodContributions(record) {
    // Entry-local snapshots only: never resolve food/meal IDs against live libraries.
    const components = Array.isArray(record.mealComponents) && record.mealComponents.length
      ? record.mealComponents
      : (Array.isArray(record.carbComponents) && record.carbComponents.length ? record.carbComponents : null);
    const items = components || (Array.isArray(record.foods) ? record.foods : []);
    const rows = items.map((item) => {
      if (!item || typeof item !== 'object') return '';
      const name = item.nameSnapshot || item.name;
      if (!name) return '';
      let carbs = normalizeNumber(components ? item.carbTotal ?? item.calculatedCarbs : item.calculatedCarbs);
      if (carbs == null) {
        // Match existing entry-local normalization precision, without defaults
        // for missing food quantities or missing snapshot values.
        if (components) {
          const perServing = normalizeNumber(item.carbsPerServing ?? item.carbs ?? item.carbGrams);
          const quantity = normalizeNumber(item.quantity ?? item.qty);
          if (item.componentType === 'manual' || item.type === 'manual') carbs = perServing;
          else if (perServing != null && quantity != null && quantity > 0) {
            carbs = Math.round((quantity * perServing + Number.EPSILON) * 100) / 100;
          }
        } else carbs = calculateFoodCarbs(item);
      }
      const label = [normalizeFoodEmoji(item.emojiSnapshot || item.emoji), name].filter(Boolean).join(' ');
      const contribution = carbs != null && carbs >= 0
        ? `${renderNumeric(formatCarbAmount(carbs))} g`
        : 'Carbs unavailable';
      const quantity = components ? normalizeNumber(item.quantity ?? item.qty) : null;
      const quantityLabel = quantity != null && quantity !== 1 && item.componentType !== 'manual' && item.type !== 'manual'
        ? `${renderNumeric(formatCarbAmount(quantity))}× ` : '';
      return `<div class="lee_lee_diabetes_food_contribution">${quantityLabel}${escapeHtml(label)} · ${contribution}</div>`;
    }).filter(Boolean);
    return rows.length ? `<div class="lee_lee_diabetes_food_contributions">${rows.join('')}</div>` : '';
  }

  // Presentation uses only the saved, unrounded carb component. Legacy rounded
  // aliases cannot establish it, and current settings are never consulted.
  function renderTodayCarbCoverage(record) {
    if (record?.eventType !== 'check-insulin'
      || ![...MEAL_TYPES, 'Snack', 'Snacks'].includes(record.type)
      || !(Number(record.mealCarbs) > 0)) return '';
    const raw = record.rawCarbDose;
    if (raw == null || !Number.isFinite(Number(raw)) || Number(raw) < 0) {
      return 'Suggested carb coverage unavailable';
    }
    const approximate = Number(formatDoseNumber(raw)) !== Number(raw);
    return `Suggested carb coverage: ${approximate ? '≈ ' : ''}${renderInsulin(raw)}`;
  }

  function renderEntryDoseBreakdown(record) {
    // Display saved components only; never derive a suggestion from insulin given.
    if (record.type === BEDTIME_CONTEXT_TYPE) return '';
    const parts = [];
    const savedAmount = value => value != null && value !== '' && Number.isFinite(Number(value));
    if (savedAmount(record.suggestedCarbDoseUnits)) parts.push(`${renderInsulin(record.suggestedCarbDoseUnits)} carbs`);
    else if (savedAmount(record.rawCarbDose)) parts.push(`${renderInsulin(record.rawCarbDose)} carbs (before rounding)`);
    else if (savedAmount(record.suggestedBaseUnits)) parts.push(`${renderInsulin(record.suggestedBaseUnits)} base`);
    if (savedAmount(record.suggestedCorrectionUnits)) parts.push(`${renderInsulin(record.suggestedCorrectionUnits)} correction`);
    if (!parts.length) return '';
    const details = [];
    if (savedAmount(record.rawAggregateDose) && savedAmount(record.roundedBaseDose)) {
      details.push(`Before rounding: ${renderInsulin(record.rawAggregateDose)} → ${renderInsulin(record.roundedBaseDose)} rounded`);
    }
    if (record.temporaryEatingAdjustmentApplied === true && savedAmount(record.temporaryEatingAdjustmentUnits)) {
      details.push(`Temporary eating adjustment: +${renderInsulin(record.temporaryEatingAdjustmentUnits)}`);
    }
    return `Dose breakdown: ${parts.join(' + ')}${details.length ? ` · ${details.join(' · ')}` : ''}`;
  }

  // Today-only card layout: one left-aligned, labelled line per item, in a
  // fixed order. Display only — every value comes from the saved record;
  // nothing is recalculated and current settings are never consulted.
  // A saved numeric zero is a real value and renders; only a missing
  // (null/empty/non-finite) value omits its line.
  function savedEntryAmount(value) {
    return value != null && value !== '' && Number.isFinite(Number(value));
  }

  function isCarbBearingEntry(record) {
    return [...MEAL_TYPES, 'Snack', 'Snacks'].includes(record?.type);
  }

  function renderTodayDoseLines(record) {
    // The dose math sits directly below Insulin given in slightly
    // smaller text: one line per item, no heading, no grouping gaps.
    // Display only — every value comes from the saved record; nothing
    // is recalculated and current settings are never consulted.
    const math = (text) => `<span class="lee_lee_diabetes_entry_math">${text}</span>`;
    const lines = [];
    if (record.type === BEDTIME_CONTEXT_TYPE) {
      // Bedtime has no dose math; its saved base dose still lists.
      if (savedEntryAmount(record.suggestedBaseUnits)) {
        lines.push(math(`Base: ${renderInsulin(record.suggestedBaseUnits)}`));
      }
      return lines;
    }
    // Carb coverage uses only the saved, unrounded raw component (the
    // Issue 13 authority rule): legacy rounded aliases stored in other
    // fields cannot establish it, so a missing raw component reads as
    // unavailable — it is never rebuilt from another field.
    let coverageShown = false;
    if (isCarbBearingEntry(record) && savedEntryAmount(record.rawCarbDose) && Number(record.rawCarbDose) >= 0) {
      const rawCarbDose = Number(record.rawCarbDose);
      const approximate = Number(formatDoseNumber(rawCarbDose)) !== rawCarbDose;
      const result = `${approximate ? '≈' : ''}${renderInsulin(rawCarbDose)}`;
      // When the entry also saved the carbs and the ratio behind the
      // raw component, the coverage line shows that division — but
      // only when it agrees with the saved component at display
      // precision, so the card never prints an equation its own
      // saved values contradict.
      if (record.mealCarbs != null && Number(record.mealCarbs) > 0 && savedEntryAmount(record.insulinCarbRatioGrams)
        && formatDoseNumber(Number(record.mealCarbs) / Number(record.insulinCarbRatioGrams)) === formatDoseNumber(rawCarbDose)) {
        lines.push(math(`Carb coverage: ${renderNumeric(formatDoseNumber(record.mealCarbs))} ÷ ${renderNumeric(formatDoseNumber(record.insulinCarbRatioGrams))} = ${result}`));
      } else {
        lines.push(math(`Carb coverage: ${result}`));
      }
      coverageShown = true;
    } else if (isCarbBearingEntry(record) && record.mealCarbs != null && Number(record.mealCarbs) > 0) {
      lines.push(math('Carb coverage: unavailable'));
    }
    // A saved base dose lists only where carb coverage did not already
    // account for the suggestion (legacy fixed-dose entries).
    if (!coverageShown && savedEntryAmount(record.suggestedBaseUnits)) {
      lines.push(math(`Base: ${renderInsulin(record.suggestedBaseUnits)}`));
    }
    if (savedEntryAmount(record.suggestedCorrectionUnits)) {
      lines.push(math(`Correction: ${renderInsulin(record.suggestedCorrectionUnits)}`));
    }
    // Rounding lists only when it changed the result, from the two
    // saved values either side of the step.
    if (savedEntryAmount(record.rawAggregateDose) && savedEntryAmount(record.roundedBaseDose)) {
      const aggregate = Number(record.rawAggregateDose);
      const rounded = Number(record.roundedBaseDose);
      if (rounded !== aggregate) {
        const approximate = Number(formatDoseNumber(aggregate)) !== aggregate;
        lines.push(math(`Rounded ${rounded > aggregate ? 'up' : 'down'}: ${approximate ? '≈' : ''}${renderInsulin(aggregate)} → ${renderInsulin(rounded)}`));
      }
    }
    if (record.temporaryEatingAdjustmentApplied === true && savedEntryAmount(record.temporaryEatingAdjustmentUnits)) {
      lines.push(math(`Temporary eating adjustment: +${renderInsulin(record.temporaryEatingAdjustmentUnits)}`));
    }
    return lines;
  }

  function renderTodayEntryCardContent(record, content) {
    const lines = [];
    if (record.eventType === 'check-insulin') {
      if (record.bloodSugar != null) lines.push(`Glucose: ${renderBloodSugar(record.bloodSugar)}`);
      if (record.mealCarbs != null) lines.push(`Carbs: ${renderCarbGrams(record.mealCarbs)}`);
      // The ratio line uses only the ratio saved on this entry, and only
      // where a carb dose actually applied it. No saved ratio (older
      // entries, bedtime/correction/non-meal entries) means no line —
      // never a fallback to today's ratio.
      if (isCarbBearingEntry(record) && record.mealCarbs != null && savedEntryAmount(record.insulinCarbRatioGrams)) {
        lines.push(`Insulin-to-carb ratio: ${renderNumeric(1)} unit per ${renderNumeric(formatDoseNumber(record.insulinCarbRatioGrams))} g carbs`);
      }
      if (savedEntryAmount(record.suggestedTotalUnits)) {
        lines.push(`Suggested dose: ${renderInsulin(record.suggestedTotalUnits)}`);
      }
      const actualInsulin = getRecordActualInsulin(record);
      if (actualInsulin != null) {
        lines.push(`<span class="lee_lee_diabetes_entry_given">Insulin given: ${renderInsulin(actualInsulin)}</span>`);
      }
      lines.push(...renderTodayDoseLines(record));
      const foodSummary = renderTodayFoodContributions(record);
      if (foodSummary) lines.push(foodSummary);
      if (record.notes) lines.push(escapeHtml(record.notes));
    } else if (record.eventType === 'meal') {
      if (record.bloodSugar != null) lines.push(`Glucose: ${renderBloodSugar(record.bloodSugar)}`);
      if (record.mealCarbs != null) lines.push(`Carbs: ${renderCarbGrams(record.mealCarbs)}`);
      if (record.mealDescription) lines.push(escapeHtml(record.mealDescription));
      const foodSummary = renderTodayFoodContributions(record);
      if (foodSummary) lines.push(foodSummary);
      if (record.notes) lines.push(escapeHtml(record.notes));
    } else {
      // Activity, note, and other entry types keep their existing lines.
      const primary = getRenderedRecordPrimaryValue(record);
      if (primary) lines.push(primary);
      lines.push(...getRenderedRecordSecondaryLines(record, { today: true }));
    }
    return `
      <div>
        <div class="lee_lee_diabetes_timeline_type">${escapeHtml(content.title)}</div>
        ${lines.map((line) => `<div class="lee_lee_diabetes_timeline_notes">${line}</div>`).join('')}
      </div>
    `;
  }

  function renderEntryCardContent(record, { today = false } = {}) {
    if (isLowGlucoseRecord(record)) return renderLowGlucoseCard(record, { interactive: today || ['history', 'history-day'].includes(currentEditor?.mode) });
    if (today) return renderTodayEntryCardContent(record, getEntryCardContent(record));
    const content = getEntryCardContent(record);
    const renderedPrimary = getRenderedRecordPrimaryValue(record);
    const primary = record.eventType === 'check-insulin'
      && content.primary && content.primary === formatInsulin(getRecordActualInsulin(record))
      ? `<span class="lee_lee_diabetes_insulin_given">${renderedPrimary}${today ? ' given' : ''}</span>` : renderedPrimary;
    const secondary = getRenderedRecordSecondaryLines(record, { today });
    const coverage = renderTodayCarbCoverage(record);
    if (coverage) {
      const carbLineIndex = secondary.indexOf(renderCarbs(record.mealCarbs));
      if (carbLineIndex >= 0) secondary.splice(carbLineIndex + 1, 0, coverage);
      else secondary.unshift(coverage);
    }
    return `
      <div>
        <div class="lee_lee_diabetes_timeline_type">${escapeHtml(content.title)}</div>
        ${content.primary ? `<div class="lee_lee_diabetes_timeline_values">${primary}</div>` : ''}
        ${secondary.map((line) => `<div class="lee_lee_diabetes_timeline_notes">${line}</div>`).join('')}
      </div>
    `;
  }

  function renderTrackerEntryCard(record, { variant = '', actions = '' } = {}) {
    const timestamp = getRecordTimestamp(record);
    return `
      <article class="lee_lee_diabetes_timeline_item${variant ? ` lee_lee_diabetes_timeline_item--${escapeHtml(variant)}` : ''}">
        ${renderEntryCardContent(record, { today: variant === 'today' })}
        <div class="lee_lee_diabetes_timeline_footer">
          <time class="lee_lee_diabetes_timeline_time" datetime="${escapeHtml(new Date(timestamp).toISOString())}">${renderNumeric(formatTime(timestamp))}</time>
          ${actions}
        </div>
      </article>
    `;
  }

  function renderTrackerNavIcon(action) {
    const paths = {
      today: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"></path>',
      history: '<path d="M3 12a9 9 0 1 0 3-6.7"></path><path d="M3 4v5h5"></path><path d="M12 7v5l3 2"></path>',
      reports: '<path d="M4 19V5"></path><path d="M4 19h16"></path><path d="m7 15 3-4 3 2 5-6"></path>',
      foods: '<path d="M4 11h16v1a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7z"></path><path d="M8 8c0-2 1-3 2-4"></path><path d="M12 8c0-2 1-3 2-4"></path><path d="M16 8c0-2 1-3 2-4"></path>',
      'open-standalone-carb-calculator': '<rect x="5" y="2" width="14" height="20" rx="3"></rect><path d="M8 6h8M8 10h1m6 0h1M8 14h1m6 0h1M8 18h1m6 0h1"></path>',
      log: '<path d="M12 5v14"></path><path d="M5 12h14"></path>',
      'limited-sign-in': '<circle cx="12" cy="8" r="3.5"></circle><path d="M5 20c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8"></path>',
      apple: '<path d="M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-4 1.44-5 2-1-.56-2.78-2-5-2a4.9 4.9 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z"></path><path d="M10 2c1 .5 2 2 2 5"></path>',
      'utensils-crossed': '<path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8"></path><path d="M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0L15 15Zm0 0 7 7"></path><path d="m2.1 21.8 6.4-6.3"></path><path d="m19 5-7 7"></path>',
    };
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[action] || paths.today}</svg>`;
  }

  function getCurrentTopLevelSection() {
    if (currentEditor?.mode === 'history' || currentEditor?.mode === 'history-day') return 'history';
    if (currentEditor?.mode === 'export') return 'reports';
    if (currentEditor?.mode === 'standalone-calculator') return 'open-standalone-carb-calculator';
    if (['reports', 'foods', 'settings'].includes(currentEditor?.mode)) return currentEditor.mode;
    return 'today';
  }

  function renderCurrentTopLevelSection() {
    if (currentEditor?.mode === 'standalone-calculator') {
      rememberStandaloneCarbCalculatorState();
      renderStandaloneCarbCalculator({ resumeSession: true });
      return;
    }
    const active = getCurrentTopLevelSection();
    if (active === 'history' && currentEditor?.mode === 'history-day') renderHistoryDay(currentEditor.dateKey);
    else if (active === 'history') renderHistory();
    else if (active === 'reports') renderReports();
    else if (active === 'foods') renderFoodLibrary();
    else if (active === 'settings') renderSettings();
    else renderHome();
  }

  function updateFloatingNavOnScroll() {
    const nav = getLibraryRoot()?.querySelector('.lee_lee_diabetes_nav_shell');
    if (currentEditor && !['history', 'history-day', 'reports', 'foods'].includes(currentEditor.mode)) return;
    if (!nav || currentEditor?.carbCalculatorOpen || currentEditor?.foodLibraryEditorOpen || mealBuilderState) return;
    const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight));
    const anchor = Number(nav.dataset.scrollAnchor || 0);
    if (y <= 12) {
      nav.classList.remove('is-scroll-hidden');
      nav.dataset.scrollAnchor = String(y);
    } else if (Math.abs(y - anchor) >= 12) {
      const hidden = y > anchor;
      nav.classList.toggle('is-scroll-hidden', hidden);
      if (hidden) {
        const addToggle = nav.querySelector('.lee_lee_diabetes_floating_log[data-action="toggle-add-menu"][aria-expanded="true"]');
        if (addToggle) {
          addToggle.setAttribute('aria-expanded', 'false');
          const addMenu = nav.querySelector('.lee_lee_diabetes_floating_menu');
          if (addMenu) addMenu.inert = true;
        }
      }
      nav.dataset.scrollAnchor = String(y);
    }
  }

  function renderTrackerNav(active) {
    const standaloneCalculator = active === 'open-standalone-carb-calculator' && currentEditor?.mode === 'standalone-calculator'
      && !currentEditor?.carbCalculatorItemEditorMode && !currentEditor?.carbCalculatorFoodEditorOpen && !currentEditor?.carbCalculatorMealEditorOpen;
    if (active === 'settings' || (currentEditor?.carbCalculatorOpen && !standaloneCalculator) || currentEditor?.foodLibraryEditorOpen || mealBuilderState) return '';
    const limited = isLimitedMode();
    const showLogAction = active !== 'settings' && active !== 'reports' && !standaloneCalculator && !currentEditor?.carbCalculatorItemEditorMode
      && !currentEditor?.foodLibraryEditorOpen && !mealBuilderState && (!limited || active === 'foods');
    const logAction = !showLogAction ? '' : active === 'foods' ? `
        <button type="button" class="lee_lee_diabetes_floating_log" data-action="toggle-add-menu" aria-label="Add" title="Add" aria-expanded="false" aria-controls="lee-lee-add-menu"><span class="lee_lee_diabetes_bottom_nav_icon">${renderTrackerNavIcon('log')}</span></button>
        <div class="lee_lee_diabetes_floating_menu" id="lee-lee-add-menu" inert aria-label="Add">
          ${limited ? '' : `<button type="button" data-action="log-entry"><span class="lee_lee_diabetes_floating_menu_icon">${renderTrackerNavIcon('log')}</span>Log Entry</button>`}
          <button type="button" data-action="open-food-library-editor"><span class="lee_lee_diabetes_floating_menu_icon">${renderTrackerNavIcon('apple')}</span>Add New Food</button>
          <button type="button" data-action="open-saved-meal-builder"><span class="lee_lee_diabetes_floating_menu_icon">${renderTrackerNavIcon('utensils-crossed')}</span>Add New Meal</button>
        </div>`
      : `<button type="button" class="lee_lee_diabetes_floating_log" data-action="log-entry" aria-label="Log Entry" title="Log Entry"><span class="lee_lee_diabetes_bottom_nav_icon">${renderTrackerNavIcon('log')}</span></button>`;
    return `
      <div class="lee_lee_diabetes_nav_shell" data-scroll-anchor="${Math.max(0, window.scrollY)}">
        <nav class="lee_lee_diabetes_bottom_nav${limited ? ' lee_lee_diabetes_bottom_nav--limited' : ''}" aria-label="Lee-Lee’s Tracker mobile navigation">
          ${(limited ? LIMITED_NAV_ITEMS : TRACKER_NAV_ITEMS).map(([action, label]) => `
            <button
              type="button"
              class="lee_lee_diabetes_bottom_nav_button ${active === action ? 'is-active' : ''}"
              data-action="${escapeHtml(action)}"
              aria-label="${escapeHtml(label)}"
              title="${escapeHtml(label)}"
              aria-current="${active === action ? 'page' : 'false'}"
            ><span class="lee_lee_diabetes_bottom_nav_icon">${renderTrackerNavIcon(action)}</span><span class="lee_lee_diabetes_sr_only">${escapeHtml(label)}</span></button>
          `).join('')}
        </nav>
        ${logAction}
      </div>
    `;
  }

  function renderTrackerTop({ active = 'today', kicker = formatDate(), title = 'Lee-Lee’s Tracker', supportingText = null, calculatorCancel = false } = {}) {
    const settingsActive = active === 'settings';
    const headerToggle = document.getElementById('lee_lee_settings_toggle');
    if (headerToggle) {
      headerToggle.setAttribute('aria-expanded', String(settingsActive));
      headerToggle.setAttribute('aria-label', settingsActive ? 'Close Settings' : 'Settings');
      headerToggle.setAttribute('title', settingsActive ? 'Close Settings' : 'Settings');
    }
    return `
      <section class="lee_lee_diabetes_top">
        <div class="lee_lee_diabetes_top_row">
          <div class="lee_lee_diabetes_top_title_group">
            ${kicker ? `<p class="lee_lee_diabetes_date">${escapeHtml(kicker)}</p>` : ''}
            <h1 class="lee_lee_diabetes_title" id="lee-lee-diabetes-title">${escapeHtml(title)}</h1>
            ${calculatorCancel ? '' : supportingText == null ? renderPersistenceStatus({ surface: active }) : `<p class="lee_lee_diabetes_page_support">${escapeHtml(supportingText)}</p>`}
          </div>

          <button
            type="button"
            class="lando_settings_link digit_clock_menu_toggle lee_lee_diabetes_settings_shortcut ${settingsActive ? 'is-active' : ''}"
            hidden
            data-action="settings"
            aria-label="${settingsActive ? 'Close Settings' : 'Settings'}"
            aria-expanded="${settingsActive ? 'true' : 'false'}"
            aria-current="${settingsActive ? 'page' : 'false'}"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"></circle>
              <path
                d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z">
              </path>
            <path class="settings_close_icon" d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </div>
        ${calculatorCancel ? `<p class="lee_lee_diabetes_page_support">${escapeHtml(supportingText)}</p>` : ''}
        ${isLimitedMode() && ['foods', 'open-standalone-carb-calculator'].includes(active) ? renderLimitedBanner() : ''}
      </section>
    `;
  }

  function renderHome({ restoreScrollY } = {}) {
    currentEditor = null;
    const root = getRoot();
    if (!root) return;
    const initialTimer = getPurposeAwareTimer();
    window.clearInterval(preMealTimerRefresh);
    preMealTimerRefresh = window.setInterval(() => {
      const timer = getPurposeAwareTimer();
      const value = root.querySelector('[data-pre-meal-timer-value]');
      if (value && timer?.status === 'active') value.textContent = formatPreMealRemaining(timer);
      if (timer?.status === 'completed') {
        window.clearInterval(preMealTimerRefresh);
        renderHome();
        renderPreMealTimerModal(timer);
      }
    }, 1000);
    const timeline = todaysRecords();
    const changedScreen = renderTrackerScreen(root, `
      ${renderTrackerTop({ active: 'today' })}
      ${renderTrackerNav('today')}
      ${renderPreMealTimerCard()}
      ${renderOpenLowGlucoseEpisodes()}
      <div data-dexcom-card></div>
      <section aria-labelledby="lee-lee-diabetes-timeline-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-diabetes-timeline-title">Today’s Activity</h2>
        ${timeline.length ? `<div class="lee_lee_diabetes_timeline">${timeline.map(renderTimelineItem).join('')}</div>` : '<p class="lee_lee_diabetes_empty">No entries today.</p>'}
      </section>
    `);
    if (!changedScreen && Number.isFinite(restoreScrollY)) {
      // Measure the newly rendered Today content before restoring its saved document position.
      root.getBoundingClientRect();
      window.scrollTo?.(0, restoreScrollY);
    }
    window.LeeLeeSensorUI?.mount();
    if (initialTimer?.status === 'completed') renderPreMealTimerModal(initialTimer);
  }

  function renderPrimaryCard(type) {
    const record = latestRecordForType(type);
    const isComplete = Boolean(record);
    return `
      <button type="button" class="lee_lee_diabetes_card ${isComplete ? 'is-complete' : ''}" data-action="edit-primary" data-type="${escapeHtml(type)}">
        <span>
          <span class="lee_lee_diabetes_card_title">${escapeHtml(type)}</span>
          <span class="lee_lee_diabetes_card_status">${isComplete ? '✓ Completed' : '○ Not recorded'}</span>
          ${renderValuePills(record)}
        </span>
        <span class="lee_lee_diabetes_card_icon" aria-hidden="true">${isComplete ? '✓' : '+'}</span>
      </button>
    `;
  }

  function renderTimelineItem(record) {
    return renderTrackerEntryCard(record, {
      variant: 'today',
      actions: `<div class="lee_lee_diabetes_timeline_actions" aria-label="Today record actions"><button type="button" class="lee_lee_diabetes_timeline_edit" data-action="edit-today-record" data-id="${escapeHtml(record.id)}">Edit</button><button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_timeline_edit--danger" data-action="delete-record" data-return-to="today" data-id="${escapeHtml(record.id)}">Delete</button></div>`,
    });
  }

  function renderFilterControls(filters, scope) {
    const prefix = scope === 'reports' ? 'reports' : 'history';
    const dateOptions = (scope === 'reports' ? REPORT_RANGE_OPTIONS : DATE_RANGE_OPTIONS)
      .map((option) => `<option value="${escapeHtml(option.value)}" ${filters.range === option.value ? 'selected' : ''}>${escapeHtml(option.label)}</option>`)
      .join('');
    const typeControl = scope === 'history'
      ? `
        <label class="lee_lee_diabetes_field">
          Entry Type
          <select class="lee_lee_diabetes_select" name="type" data-filter-scope="${prefix}">
            ${['All', ...EXTRA_TYPES].map((type) => `<option value="${escapeHtml(type)}" ${filters.type === type ? 'selected' : ''}>${escapeHtml(type)}</option>`).join('')}
          </select>
        </label>
      `
      : '';
    return `
      <form class="lee_lee_diabetes_filters" data-${prefix}-filters>
        <label class="lee_lee_diabetes_field">
          Date Range
          <select class="lee_lee_diabetes_select" name="range" data-filter-scope="${prefix}">
            ${dateOptions}
          </select>
        </label>
        ${typeControl}
        <label class="lee_lee_diabetes_field ${filters.range === 'custom' ? '' : 'is-hidden'}" data-custom-range-field="${prefix}">
          Start Date
          <input class="lee_lee_diabetes_input" name="startDate" type="date" value="${escapeHtml(filters.startDate || '')}" data-filter-scope="${prefix}">
        </label>
        <label class="lee_lee_diabetes_field ${filters.range === 'custom' ? '' : 'is-hidden'}" data-custom-range-field="${prefix}">
          End Date
          <input class="lee_lee_diabetes_input" name="endDate" type="date" value="${escapeHtml(filters.endDate || '')}" data-filter-scope="${prefix}">
        </label>
      </form>
    `;
  }

  function renderHistoryFilterTrigger(visibleGroups) {
    const count = getHistoryFilterCount(historyFilters);
    return `
      <div class="lee_lee_diabetes_history_filter_bar">
        <p class="lee_lee_diabetes_filter_summary" aria-live="polite">${escapeHtml(getHistoryVisibleSummary(visibleGroups))}</p>
        <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost lee_lee_diabetes_filter_button" data-action="open-history-filters">
          Filters${count ? ` <span class="lee_lee_diabetes_filter_badge">${escapeHtml(count)}</span>` : ''}
        </button>
      </div>
    `;
  }

  function renderHistoryFilterSheet() {
    if (!historyFilterSheetOpen) return '';
    const filters = historyDraftFilters;
    return `
      <div class="lee_lee_diabetes_sheet_backdrop" data-action="cancel-history-filters"></div>
      <div class="lee_lee_diabetes_history_sheet_frame" data-history-sheet-frame>
      <section class="lee_lee_diabetes_sheet" role="dialog" aria-modal="true" aria-labelledby="lee-lee-history-filter-title" data-history-filter-sheet>
        <h2 class="lee_lee_diabetes_editor_title" id="lee-lee-history-filter-title">History Filters</h2>
        <form class="lee_lee_diabetes_filters" data-history-filter-draft>
          <label class="lee_lee_diabetes_field">
            Date Range
            <select class="lee_lee_diabetes_select" name="range">
              ${DATE_RANGE_OPTIONS.map((option) => `<option value="${escapeHtml(option.value)}" ${filters.range === option.value ? 'selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}
            </select>
          </label>
          <label class="lee_lee_diabetes_field">
            Entry Type
            <select class="lee_lee_diabetes_select" name="type">
              ${['All', ...EXTRA_TYPES].map((type) => `<option value="${escapeHtml(type)}" ${filters.type === type ? 'selected' : ''}>${escapeHtml(type === 'All' ? 'All Entry Types' : type)}</option>`).join('')}
            </select>
          </label>
          <label class="lee_lee_diabetes_field ${filters.range === 'custom' ? '' : 'is-hidden'}" data-custom-range-field="history-draft">
            Start Date
            <input class="lee_lee_diabetes_input" name="startDate" type="date" value="${escapeHtml(filters.startDate || '')}">
          </label>
          <label class="lee_lee_diabetes_field ${filters.range === 'custom' ? '' : 'is-hidden'}" data-custom-range-field="history-draft">
            End Date
            <input class="lee_lee_diabetes_input" name="endDate" type="date" value="${escapeHtml(filters.endDate || '')}">
          </label>
        </form>
        <div class="lee_lee_diabetes_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-history-filters">Cancel</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="clear-history-filters">Clear Filters</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="apply-history-filters">Apply</button>
        </div>
      </section>
      </div>
    `;
  }

  function renderSummaryGrid(summary) {
    const hasInsulin = summary.totalInsulin != null;
    const items = [
      ['Entries', summary.entryCount],
      ['Average', formatSummaryValue(summary.averageBloodSugar, formatBloodSugar)],
      ['High', formatSummaryValue(summary.highestBloodSugar, formatBloodSugar)],
      ['Low', formatSummaryValue(summary.lowestBloodSugar, formatBloodSugar)],
      ['Fast-acting', hasInsulin ? formatInsulin(summary.fastActingInsulin || 0) : 'No data'],
      ['Long-acting', hasInsulin ? formatInsulin(summary.longActingInsulin || 0) : 'No data'],
      ['Total insulin', formatSummaryValue(summary.totalInsulin, formatInsulin)],
    ];
    return `
      <dl class="lee_lee_diabetes_summary_grid">
        ${items.map(([label, value]) => `
          <div>
            <dt>${escapeHtml(label)}</dt>
            <dd>${renderFormattedValue(value)}</dd>
          </div>
        `).join('')}
      </dl>
    `;
  }

  function renderHistory() {
    currentEditor = { mode: 'history' };
    const root = getRoot();
    if (!root) return;
    if (historyVisibleDayCount === null && getHistoryInitialWindowDays() !== null) {
      resetHistoryVisibleWindow();
    }
    const visibleRecords = activeRecords();
    const filtered = getFilteredRecords(visibleRecords, historyFilters);
    const groups = groupRecordsByLocalDate(filtered);
    const visibleGroups = getVisibleHistoryGroups(groups, historyVisibleDayCount);
    const hasOlderGroups = visibleGroups.length < groups.length;
    const initialWindowDays = getHistoryInitialWindowDays();
    const showHistoryBackToTop = initialWindowDays !== null && visibleGroups.length > initialWindowDays && groups.length > initialWindowDays;
    const emptyMessage = visibleRecords.length
      ? `
        <p class="lee_lee_diabetes_empty" role="status">No records match these filters.</p>
        <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost lee_lee_diabetes_extra" data-action="reset-history-filters">Reset Filters</button>
      `
      : `
        <p class="lee_lee_diabetes_empty" role="status">No records yet.</p>
        <p class="lee_lee_diabetes_help">Saved blood-sugar and insulin entries will appear here.</p>
      `;
    renderTrackerScreen(root, `
      ${renderTrackerTop({ active: 'history', title: 'History' })}
      ${renderTrackerNav('history')}
      ${renderHistoryFilterTrigger(visibleGroups)}
      <section class="lee_lee_diabetes_history_list" aria-label="History dates">
        ${visibleGroups.length ? visibleGroups.map(renderHistoryDateCard).join('') : emptyMessage}
      </section>
      ${hasOlderGroups || showHistoryBackToTop ? `<div class="lee_lee_diabetes_actions">${hasOlderGroups ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="load-older-history">Load Older Records</button>' : ''}${showHistoryBackToTop ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="history-top">Back to Top ↑</button>' : ''}</div>` : ''}
      ${renderHistoryFilterSheet()}
    `);
    focusHistorySheet(root);
  }

  function renderHistoryDateCard(group) {
    const summary = calculateDailySummary(group.records);
    const types = [...new Set(group.records.map((record) => record.type))].join(' · ');
    return `
      <button type="button" class="lee_lee_diabetes_history_date" data-action="history-date" data-date="${escapeHtml(group.dateKey)}">
          <span>
            <span class="lee_lee_diabetes_card_title">${escapeHtml(formatDateKey(group.dateKey))}</span>
          <span class="lee_lee_diabetes_timeline_values">${renderCount(summary.entryCount, 'entry', 'entries')} · Average: ${renderSummaryValue(summary.averageBloodSugar, renderBloodSugar)} · Total insulin: ${renderSummaryValue(summary.totalInsulin, renderInsulin)}</span>
          <span class="lee_lee_diabetes_timeline_notes">${escapeHtml(types)}</span>
        </span>
        <span class="lee_lee_diabetes_card_icon" aria-hidden="true">›</span>
      </button>
    `;
  }

  function renderHistoryDay(dateKey) {
    const root = getRoot();
    if (!root) return;
    const dayRecords = sortRecordsChronologically(activeRecords().filter((record) => getRecordEventDateKey(record) === dateKey));
    const summary = calculateDailySummary(dayRecords);
    currentEditor = {
      mode: 'history-day',
      dateKey,
    };
    renderTrackerScreen(root, `
      ${renderTrackerTop({ active: 'history', kicker: 'History', title: formatDateKey(dateKey) })}
      ${renderTrackerNav('history')}
      <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost lee_lee_diabetes_extra" data-action="history">← All Dates</button>
      ${renderSummaryGrid(summary)}
      <section class="lee_lee_diabetes_timeline" aria-label="Records for ${escapeHtml(formatDateKey(dateKey))}">
        ${dayRecords.length ? dayRecords.map(renderHistoryRecord).join('') : '<p class="lee_lee_diabetes_empty" role="status">No records match these filters.</p>'}
      </section>
    `);
  }

  function renderHistoryRecord(record) {
    return renderTrackerEntryCard(record, {
      variant: 'history',
      actions: `
        <div class="lee_lee_diabetes_timeline_actions" aria-label="History record actions">
          <button type="button" class="lee_lee_diabetes_timeline_edit" data-action="edit-record" data-id="${escapeHtml(record.id)}">Edit</button>
          <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_timeline_edit--danger" data-action="delete-record" data-id="${escapeHtml(record.id)}">Delete</button>
        </div>
      `,
    });
  }

  function renderFoodLibrary(options = {}) {
    const root = getLibraryRoot();
    if (!root) return;
    if (!['foods', 'standalone-calculator'].includes(currentEditor?.mode) && !mealBuilderState) {
      foodLibraryCollection = searchCalculatorItems(foodLibrary, savedMeals, '', 'favorites').length ? 'favorites'
        : getRecentFoodItems(foodLibrary).length ? 'recent' : 'all';
      foodLibrarySearch = '';
      foodLibraryVisibleCount = 20;
    }
    if (foodLibraryCollection === 'home') foodLibraryCollection = searchCalculatorItems(foodLibrary, savedMeals, '', 'favorites').length ? 'favorites' : getRecentFoodItems(foodLibrary).length ? 'recent' : 'all';
    const savedDraft = !mealBuilderState && !options.foodLibraryEditorId && !options.foodLibraryEditorDraft ? readFoodLibraryDraft() : null;
    currentEditor = {
      mode: 'foods',
      foodLibraryEditorOpen: options.foodLibraryEditorOpen === true || Boolean(savedDraft),
      foodLibraryEditorId: options.foodLibraryEditorId || '',
      foodLibraryEditorDraft: options.foodLibraryEditorDraft || null,
      foodLibraryEditorScrollTop: currentEditor?.mode === 'foods' && currentEditor.foodLibraryEditorOpen ? savedDraft?.scrollTop || 0 : 0,
    };
    if (savedDraft && !currentEditor.foodLibraryEditorDraft) currentEditor.foodLibraryEditorDraft = savedDraft.draft;
    const editorFood = currentEditor.foodLibraryEditorDraft || (currentEditor.foodLibraryEditorId
      ? foodLibrary.find((food) => food.id === currentEditor.foodLibraryEditorId && !isLibraryItemDeleted(food))
      : null);
    const editorTitle = editorFood?.id ? 'Edit Food' : 'Add New Food';
    renderedFoodLibraryDiscovery = renderFoodLibraryDiscovery();
    renderTrackerScreen(root, `
      ${renderTrackerTop({ active: 'foods', kicker: 'Food Library', title: 'Foods' })}
      ${renderTrackerNav('foods')}
      <section id="lee-lee-foods-panel" data-preserve-document-scroll-on-viewport-pan aria-label="Food and meal library">
      ${currentEditor.foodLibraryEditorOpen || mealBuilderState ? '' : `<label class="lee_lee_diabetes_field lee_lee_diabetes_library_search">Search foods and meals<input class="lee_lee_diabetes_input" name="foodLibrarySearch" type="search" value="${escapeHtml(foodLibrarySearch)}" placeholder="Search your entire library" autocomplete="off"></label>`}
      ${foodLibraryError ? `<p class="lee_lee_diabetes_error">${escapeHtml(foodLibraryError)}</p>` : ''}
      ${currentEditor.foodLibraryEditorOpen || mealBuilderState ? '' : `<div data-food-library-discovery>${renderedFoodLibraryDiscovery}</div>`}
      ${currentEditor.foodLibraryEditorOpen ? renderFoodLibraryEditor(editorFood, editorTitle) : ''}
      ${mealBuilderState ? renderSavedMealBuilder(mealBuilderState) : ''}
      </section>
    `);
    if (currentEditor.foodLibraryEditorOpen) {
      requestAnimationFrame(() => {
        root.querySelector('[data-food-library-editor] [name="foodName"]')?.focus({ preventScroll: true });
      });
    }
  }

  // Discovery is presentation-only: search the complete existing library before slicing.
  function renderFoodLibraryDiscovery() {
    const query = foodLibrarySearch.trim();
    const renderItems = (items) => items.map(({ type, item }) => type === 'food'
      ? renderFoodLibraryRow(item) : renderSavedMealLibraryRow(item)).join('');
    const filters = [['all', 'Browse All'], ['favorites', 'Favorites'], ['recent', 'Recent'], ['meals', 'My Meals']];
    const controls = `<div class="lee_lee_diabetes_library_filters" aria-label="Library collections">${filters.map(([key, label]) => `<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="food-library-collection" data-collection="${key}" aria-pressed="${!query && foodLibraryCollection === key}">${label}</button>`).join('')}</div>`;
    const items = searchCalculatorItems(foodLibrary, savedMeals, query, query || foodLibraryCollection === 'all' ? '' : foodLibraryCollection);
    const sections = [[query ? 'Search Results' : filters.find(([key]) => key === foodLibraryCollection)?.[1] || 'Browse All', items]];
    let remaining = foodLibraryVisibleCount;
    const total = sections.reduce((count, [, items]) => count + items.length, 0);
    const content = sections.map(([title, items]) => {
      const visible = items.slice(0, remaining);
      remaining -= visible.length;
      return visible.length ? `<section class="lee_lee_diabetes_library_section" aria-label="${title}"><h2 class="lee_lee_diabetes_section_title">${title}</h2><div class="lee_lee_diabetes_food_list">${renderItems(visible)}</div></section>` : '';
    }).join('');
    return `${controls}<p class="lee_lee_diabetes_help" role="status">${total ? `${Math.min(total, foodLibraryVisibleCount)} of ${total} items` : query ? 'No foods or meals match your search.' : 'Your favorites and recently used foods will appear here. Browse All to explore your library.'}</p>${content}
      <div class="lee_lee_diabetes_actions">${total > foodLibraryVisibleCount ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="food-library-show-more">Show More</button>' : ''}${foodLibraryVisibleCount > 20 && total > 20 ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="food-library-top">Back to Top ↑</button>' : ''}</div>`;
  }

  function refreshFoodLibraryDiscovery() {
    const discovery = getLibraryRoot()?.querySelector('[data-food-library-discovery]');
    if (discovery) {
      renderedFoodLibraryDiscovery = renderFoodLibraryDiscovery();
      discovery.innerHTML = renderedFoodLibraryDiscovery;
    }
  }

  // Favorite toggles refresh only the discovery list and keep the reader
  // where they are in it: a full render rebuilds the whole screen, and
  // WebKit drops the scroll position back to the top of the list.
  function refreshFoodLibraryDiscoveryKeepingPlace(action, id, scrollY) {
    const root = getLibraryRoot();
    if (!root?.querySelector('[data-food-library-discovery]')) {
      renderFoodLibrary();
      return;
    }
    refreshFoodLibraryDiscovery();
    // Restore after the refreshed list has laid out, the same pattern
    // Settings uses: a scrollTo in the same task as the innerHTML swap
    // does not survive WebKit's layout pass. Skip both the scroll and
    // the focus if the shell has since routed away and hidden the
    // tracker: the restore would otherwise move whatever the shell is
    // showing instead (the launcher, in the route-exit probe) — the
    // same guard the History/Reports restore uses.
    const restore = () => {
      if (document.getElementById('lee-lees-tracker-view')?.hidden !== false) return;
      window.scrollTo(0, scrollY);
      getLibraryRoot()?.querySelector(`[data-action="${action}"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(restore);
    else window.setTimeout(restore, 0);
  }

  function searchSavedMealItems(meals = [], query = '') {
    return activeSavedMeals(meals)
      .filter((meal) => searchTextMatches(meal.name, query))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  }

  function renderFoodLibraryEditor(food = null, title = 'Add New Food') {
    return `
      <section class="lee_lee_diabetes_food_editor_page" data-food-library-editor-dialog aria-labelledby="lee-lee-food-library-editor-title">
          <div class="lee_lee_diabetes_carb_calculator_header">
            <h2 class="lee_lee_diabetes_section_title" id="lee-lee-food-library-editor-title">${escapeHtml(title)}</h2>
          </div>
          <div class="lee_lee_diabetes_food_form" data-food-library-editor>
            <div class="lee_lee_diabetes_food_editor_fields" data-food-library-fields>
            <input type="hidden" name="foodId" value="${escapeHtml(food?.id || '')}">
            <label class="lee_lee_diabetes_field">Food Name<input class="lee_lee_diabetes_input" name="foodName" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(food?.name || '')}" required></label>
            <label class="lee_lee_diabetes_field">Emoji<input class="lee_lee_diabetes_input" name="foodEmoji" type="text" maxlength="16" autocomplete="off" value="${escapeHtml(food?.emoji || '')}"></label>
            <label class="lee_lee_diabetes_field">Carbs<input class="lee_lee_diabetes_input" name="foodCarbs" type="number" inputmode="decimal" min="0" step="0.1" autocomplete="off" value="${escapeHtml(food ? formatCarbAmount(food.carbs) : '')}" required></label>
            <label class="lee_lee_diabetes_field">Serving Label<input class="lee_lee_diabetes_input" name="foodServingLabel" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(food?.servingLabel || '')}"></label>
            <label class="lee_lee_diabetes_field">Brand / Notes<input class="lee_lee_diabetes_input" name="foodBrand" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(food?.brand || '')}"></label>
            <label class="lee_lee_diabetes_checkline"><input type="checkbox" name="foodFavorite" ${food?.favorite ? 'checked' : ''}><span>Favorite</span></label>
            </div>
            <div class="lee_lee_diabetes_food_editor_actions lee_lee_diabetes_actions--stacked">
              <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="save-food-library-item">Save Food</button>
              <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-food-library-editor">Cancel</button>
            </div>
          </div>
      </section>
    `;
  }

  function collectFoodLibraryEditorDraft(panel) {
    return {
      id: panel?.querySelector('[name="foodId"]')?.value || '',
      name: panel?.querySelector('[name="foodName"]')?.value || '',
      emoji: panel?.querySelector('[name="foodEmoji"]')?.value || '',
      carbs: panel?.querySelector('[name="foodCarbs"]')?.value || '',
      servingLabel: panel?.querySelector('[name="foodServingLabel"]')?.value || '',
      brand: panel?.querySelector('[name="foodBrand"]')?.value || '',
      favorite: panel?.querySelector('[name="foodFavorite"]')?.checked === true,
    };
  }

  function renderFoodLibraryRow(food) {
    const sourceLabel = formatFoodSourceLabel(food);
    const metadata = [food.brand ? escapeHtml(food.brand) : '', food.servingLabel ? escapeHtml(food.servingLabel) : '', renderCarbs(food.carbs), sourceLabel ? escapeHtml(sourceLabel) : ''].filter(Boolean).join(' · ');
    return `
      <article class="lee_lee_diabetes_food_item lee_lee_diabetes_food_item--library">
        <div class="lee_lee_diabetes_food_item_content">
          <small class="lee_lee_diabetes_carb_result_type">FOOD</small>
          <strong>${food.emoji ? `<span class="lee_lee_diabetes_food_emoji" aria-hidden="true">${escapeHtml(food.emoji)}</span>` : ''}${escapeHtml(food.name)}</strong>
          <p>${metadata}</p>
          ${food.verificationNote ? `<p class="lee_lee_diabetes_food_note">${escapeHtml(food.verificationNote)}</p>` : ''}
        </div>
        <footer class="lee_lee_diabetes_food_item_footer">
          <div class="lee_lee_diabetes_food_item_actions">
            <button type="button" class="lee_lee_diabetes_icon_button" data-action="toggle-food-favorite" data-id="${escapeHtml(food.id)}" aria-label="${food.favorite ? 'Remove favorite' : 'Mark favorite'}">${food.favorite ? '★' : '☆'}</button>
            <span class="lee_lee_diabetes_food_item_actions_right">
              <button type="button" class="lee_lee_diabetes_timeline_edit" data-action="edit-food-library-item" data-id="${escapeHtml(food.id)}">Edit</button>
              <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_timeline_edit--danger" data-action="delete-food-library-item" data-id="${escapeHtml(food.id)}">Delete</button>
            </span>
          </div>
        </footer>
      </article>
    `;
  }

  function renderSavedMealLibraryRow(meal) {
    const componentSummary = meal.components.map(renderMealComponentLabel).filter(Boolean).join(' · ');
    return `
      <article class="lee_lee_diabetes_food_item lee_lee_diabetes_food_item--library">
        <div class="lee_lee_diabetes_food_item_content">
          <small class="lee_lee_diabetes_carb_result_type">MEAL · My Meals</small>
          <strong>${meal.emoji ? `<span class="lee_lee_diabetes_food_emoji" aria-hidden="true">${escapeHtml(meal.emoji)}</span>` : ''}${escapeHtml(meal.name)}</strong>
          <p>${renderCarbs(meal.totalCarbs)}</p>
          ${componentSummary ? `<p>${escapeHtml(componentSummary)}</p>` : ''}
        </div>
        <footer class="lee_lee_diabetes_food_item_footer"><div class="lee_lee_diabetes_food_item_actions">
          <button type="button" class="lee_lee_diabetes_icon_button" data-action="toggle-saved-meal-favorite" data-id="${escapeHtml(meal.id)}" aria-label="${meal.favorite ? 'Remove meal favorite' : 'Favorite meal'}" aria-pressed="${meal.favorite ? 'true' : 'false'}">${meal.favorite ? '★' : '☆'}</button>
          <span class="lee_lee_diabetes_food_item_actions_right">
            <button type="button" class="lee_lee_diabetes_timeline_edit" data-action="edit-saved-meal" data-id="${escapeHtml(meal.id)}">Edit</button>
            <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_timeline_edit--danger" data-action="delete-saved-meal" data-id="${escapeHtml(meal.id)}">Delete</button>
          </span>
        </div></footer>
      </article>
    `;
  }

  function renderSavedMealBuilder(state) {
    const isPicker = state.view === 'picker';
    const total = getMealBuilderTotal(state);
    return `
      <section class="lee_lee_diabetes_meal_builder lee_lee_diabetes_meal_builder_page" data-meal-builder data-preserve-document-scroll-on-viewport-pan aria-labelledby="lee-lee-meal-builder-title">
            ${isPicker ? `
            <header class="lee_lee_diabetes_meal_builder_header lee_lee_diabetes_meal_builder_header--picker">
              <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_back_link" data-action="return-to-saved-meal-builder"><span class="lee_lee_diabetes_back_icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="m15 18-6-6 6-6"/></svg></span><span>Back</span></button>
              <h2 class="lee_lee_diabetes_section_title" id="lee-lee-meal-builder-title">Add Food Item</h2>
            </header>` : `
            <header class="lee_lee_diabetes_carb_calculator_header lee_lee_diabetes_meal_builder_header">
              <h2 class="lee_lee_diabetes_section_title" id="lee-lee-meal-builder-title">${state.mode === 'edit' ? 'Edit Meal' : 'Add New Meal'}</h2>
            </header>`}
            ${isPicker ? `
              <div class="lee_lee_diabetes_meal_builder_body lee_lee_diabetes_meal_builder_picker_body" data-meal-builder-body>
                <label class="lee_lee_diabetes_field">Search Foods<input class="lee_lee_diabetes_input" name="mealBuilderFoodSearch" type="search" autocomplete="off" value="${escapeHtml(state.foodSearch)}" placeholder="Search foods..."></label>
                <div class="lee_lee_diabetes_food_list" data-meal-builder-food-results>${renderMealBuilderFoodResults(state.foodSearch)}</div>
              </div>
            ` : `
              <div class="lee_lee_diabetes_meal_builder_body" data-meal-builder-body>
                ${state.error ? `<p class="lee_lee_diabetes_error" data-meal-builder-error role="alert">${escapeHtml(state.error)}</p>` : '<p class="lee_lee_diabetes_error" data-meal-builder-error role="alert" hidden></p>'}
                <label class="lee_lee_diabetes_field">Meal Name<input class="lee_lee_diabetes_input" name="mealBuilderName" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(state.name)}" required></label>
                <label class="lee_lee_diabetes_field">Emoji<input class="lee_lee_diabetes_input" name="mealBuilderEmoji" type="text" maxlength="16" autocomplete="off" value="${escapeHtml(state.emoji)}" placeholder="Optional"></label>
                ${state.components.length ? `
                  <section class="lee_lee_diabetes_meal_builder_items" aria-labelledby="lee-lee-meal-builder-items-title">
                    <div class="lee_lee_diabetes_meal_builder_items_intro">
                      <h3 id="lee-lee-meal-builder-items-title">Items</h3>
                      <p class="lee_lee_diabetes_meal_builder_help">Total carbs are calculated from the food items below.</p>
                      <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_meal_builder_add_food" data-action="open-meal-builder-food-picker">+ Add Food Item</button>
                    </div>
                    <div class="lee_lee_diabetes_food_list" data-meal-builder-components>${state.components.map(renderSavedMealBuilderComponent).join('')}</div>
                  </section>
                ` : `
                  <div class="lee_lee_diabetes_meal_builder_carbs_group">
                    <label class="lee_lee_diabetes_field">Meal Carbs<input class="lee_lee_diabetes_input" name="mealBuilderCarbs" type="number" inputmode="decimal" min="0" step="0.01" autocomplete="off" value="${escapeHtml(state.mealCarbs)}" aria-describedby="meal-builder-carbs-help" required></label>
                    <p class="lee_lee_diabetes_meal_builder_help" id="meal-builder-carbs-help">Enter a total you already know, or add food items and LLT will calculate it.</p>
                  </div>
                  <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_meal_builder_add_food" data-action="open-meal-builder-food-picker">+ Add Food Item</button>
                `}
              </div>
              <footer class="lee_lee_diabetes_meal_builder_footer">
                <div class="lee_lee_diabetes_meal_builder_total"><span>Total Carbs</span><strong data-meal-builder-total>${renderCarbs(total)}</strong></div>
                <div class="lee_lee_diabetes_food_editor_actions lee_lee_diabetes_actions--stacked">
                  <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="save-saved-meal-builder">Save Meal</button>
                  <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-saved-meal-builder">Cancel</button>
                </div>
              </footer>
            `}
      </section>
    `;
  }

  function getMealBuilderTotal(state = mealBuilderState) {
    if (!state) return 0;
    return state.components.length
      ? calculateMealComponentTotal(state.components)
      : Math.max(0, normalizeNumber(state.mealCarbs) ?? 0);
  }

  function renderSavedMealBuilderComponent(component) {
    const normalized = normalizeMealComponent(component);
    if (!normalized) return '';
    const name = normalized.nameSnapshot || 'Manual amount';
    const carbs = component.carbTotalDraft ?? formatCarbAmount(normalized.carbTotal);
    const serving = normalized.servingLabelSnapshot || (normalized.componentType === 'manual' ? 'Manual amount' : 'Per serving');
    const servingSummary = normalized.componentType === 'food' && normalized.quantity !== 1
      ? `${formatCarbAmount(normalized.quantity)} × ${serving}`
      : serving;
    return `
      <article class="lee_lee_diabetes_food_item lee_lee_diabetes_meal_builder_component" data-meal-builder-component data-component-id="${escapeHtml(normalized.id)}">
        <div class="lee_lee_diabetes_meal_builder_component_info">
          <strong>${normalized.emojiSnapshot ? `<span class="lee_lee_diabetes_food_emoji" aria-hidden="true">${escapeHtml(normalized.emojiSnapshot)}</span>` : ''}${escapeHtml(name)}</strong>
          <p>${escapeHtml(servingSummary)}</p>
        </div>
        <label class="lee_lee_diabetes_field lee_lee_diabetes_meal_builder_component_carbs"><span>Carbs</span><span class="lee_lee_diabetes_meal_builder_component_amount"><input class="lee_lee_diabetes_input" data-meal-builder-component-carbs data-component-id="${escapeHtml(normalized.id)}" type="number" inputmode="decimal" min="0" step="0.01" value="${escapeHtml(carbs)}" aria-label="${escapeHtml(`${name} carbs`)}" ${component.carbTotalDraft != null && (normalizeNumber(component.carbTotalDraft) == null || normalizeNumber(component.carbTotalDraft) < 0) ? 'aria-invalid="true"' : ''}><small>g</small></span></label>
        <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_timeline_edit--danger" data-action="remove-meal-builder-component" data-component-id="${escapeHtml(normalized.id)}" aria-label="Remove ${escapeHtml(name)}">Remove</button>
      </article>
    `;
  }

  function renderMealBuilderFoodResults(query = '') {
    const foods = searchFoodItems(foodLibrary, query);
    return foods.length ? foods.map((food) => `
      <article class="lee_lee_diabetes_food_item lee_lee_diabetes_meal_builder_food_result">
        <div><strong>${food.emoji ? `<span class="lee_lee_diabetes_food_emoji" aria-hidden="true">${escapeHtml(food.emoji)}</span>` : ''}${escapeHtml(food.name)}</strong><p>${[food.servingLabel, `${formatCarbAmount(food.carbs)} g`, food.brand].filter(Boolean).map(escapeHtml).join(' · ')}</p></div>
        <button type="button" class="lee_lee_diabetes_timeline_edit" data-action="select-meal-builder-food" data-id="${escapeHtml(food.id)}" aria-label="Add ${escapeHtml(food.name)}">Add</button>
      </article>
    `).join('') : '<p class="lee_lee_diabetes_empty">No foods match.</p>';
  }

  function openSavedMealBuilder(meal = null) {
    const normalizedMeal = meal ? normalizeSavedMeal(meal) : null;
    mealBuilderState = {
      mode: normalizedMeal ? 'edit' : 'create',
      id: normalizedMeal?.id || createId(),
      name: normalizedMeal?.name || '',
      emoji: normalizedMeal?.emoji || '',
      favorite: normalizedMeal?.favorite === true,
      components: normalizedMeal?.components.map((component) => ({ ...component })) || [],
      mealCarbs: normalizedMeal?.components.length ? '' : (normalizedMeal ? formatCarbAmount(normalizedMeal.totalCarbs) : ''),
      foodSearch: '',
      view: 'builder',
      error: '',
    };
    renderFoodLibrary();
    requestAnimationFrame(() => {
      const input = getLibraryRoot()?.querySelector('[data-meal-builder] [name="mealBuilderName"]');
      input?.focus({ preventScroll: true });
      if (input) window.LandosWorldModalUtils?.ensureFocusedElementVisible?.(input, 16, getLibraryRoot()?.querySelector('[data-meal-builder-body]'));
    });
  }

  function closeSavedMealBuilder() {
    mealBuilderState = null;
  }

  function showMealBuilderError(message) {
    if (!mealBuilderState) return;
    mealBuilderState.error = message;
    const error = getLibraryRoot()?.querySelector('[data-meal-builder-error]');
    if (error) {
      error.textContent = message;
      error.hidden = !message;
    }
  }

  function refreshMealBuilderTotals() {
    if (!mealBuilderState) return;
    const root = getLibraryRoot();
    const total = getMealBuilderTotal(mealBuilderState);
    const totalNode = root?.querySelector('[data-meal-builder-total]');
    if (totalNode) totalNode.innerHTML = renderCarbs(total);
  }

  function addFoodToSavedMealBuilder(foodId) {
    const food = foodLibrary.find((item) => item.id === foodId && !isLibraryItemDeleted(item));
    const component = food ? getFoodSnapshot(food) : null;
    if (!component || !mealBuilderState) return;
    if (!mealBuilderState.components.length) mealBuilderState.mealCarbs = '';
    mealBuilderState.components.push(component);
    mealBuilderState.error = '';
    mealBuilderState.view = 'builder';
    renderFoodLibrary();
    requestAnimationFrame(() => {
      const addFoodButton = getLibraryRoot()?.querySelector('[data-action="open-meal-builder-food-picker"]');
      addFoodButton?.focus({ preventScroll: true });
    });
  }

  function openMealBuilderFoodPicker() {
    if (!mealBuilderState) return;
    mealBuilderState.view = 'picker';
    renderFoodLibrary();
    requestAnimationFrame(() => {
      const search = getLibraryRoot()?.querySelector('[data-meal-builder] [name="mealBuilderFoodSearch"]');
      search?.focus({ preventScroll: true });
      if (search) window.LandosWorldModalUtils?.ensureFocusedElementVisible?.(search, 16, getLibraryRoot()?.querySelector('[data-meal-builder-body]'));
    });
  }

  function saveSavedMealBuilder() {
    if (!mealBuilderState) return;
    const root = getLibraryRoot();
    const name = root?.querySelector('[name="mealBuilderName"]')?.value || '';
    const emoji = root?.querySelector('[name="mealBuilderEmoji"]')?.value || '';
    const invalidComponentCarbs = mealBuilderState.components.some((component) => component.carbTotalDraft != null
      && (normalizeNumber(component.carbTotalDraft) == null || normalizeNumber(component.carbTotalDraft) < 0));
    if (invalidComponentCarbs) {
      showMealBuilderError('Enter a valid non-negative carb amount for each food item.');
      root?.querySelector('[data-meal-builder-component-carbs][aria-invalid="true"]')?.focus({ preventScroll: true });
      return;
    }
    if (!sanitizeShortText(name, 80)) {
      showMealBuilderError('Enter a meal name.');
      root?.querySelector('[name="mealBuilderName"]')?.focus({ preventScroll: true });
      return;
    }
    const mealCarbs = mealBuilderState.components.length ? null : normalizeNumber(root?.querySelector('[name="mealBuilderCarbs"]')?.value);
    if (!mealBuilderState.components.length && (mealCarbs == null || mealCarbs < 0)) {
      showMealBuilderError('Enter meal carbs or add at least one food item.');
      root?.querySelector('[name="mealBuilderCarbs"]')?.focus({ preventScroll: true });
      return;
    }
    const result = saveSavedMeal({
      id: mealBuilderState.id,
      name,
      emoji,
      components: mealBuilderState.components,
      totalCarbs: mealBuilderState.components.length ? calculateMealComponentTotal(mealBuilderState.components) : mealCarbs,
      favorite: mealBuilderState.favorite,
    });
    if (result.error) {
      if (result.meal?.id) mealBuilderState.id = result.meal.id;
      showMealBuilderError(result.error);
      return;
    }
    const message = mealBuilderState.mode === 'edit' ? 'Meal updated.' : 'Meal saved.';
    closeSavedMealBuilder();
    foodLibraryError = '';
    showFoodLibraryMessage(message);
    renderFoodLibrary();
  }

  function showFoodLibraryMessage(message) {
    showSuccessConfirmation(message);
  }

  function dismissSuccessConfirmation() {
    window.clearTimeout(successConfirmationTimer);
    successConfirmationTimer = 0;
    document.querySelector('[data-success-confirmation]')?.remove();
  }

  // Success confirmations are a brief centered card over a dimmed screen —
  // the same pattern as Violet Dineros: a check badge, the message, no
  // buttons, and it dismisses itself. The card is appended to the tracker
  // view (outside the re-rendered root, so renders cannot wipe it, and
  // inside the view so the theme tokens resolve).
  function showSuccessConfirmation(message) {
    dismissSuccessConfirmation();
    const host = document.getElementById('lee-lees-tracker-view') || document.body;
    const card = document.createElement('div');
    card.className = 'lee_lee_diabetes_success_card';
    card.dataset.successConfirmation = '';
    card.setAttribute('role', 'status');
    const badge = document.createElement('span');
    badge.className = 'lee_lee_diabetes_success_badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
    const text = document.createElement('span');
    text.textContent = message;
    card.append(badge, text);
    host.append(card);
    successConfirmationTimer = window.setTimeout(dismissSuccessConfirmation, 2500);
  }

  function clearFoodLibraryMessage() {
    window.clearTimeout(foodLibraryMessageTimer);
    foodLibraryMessageTimer = 0;
    foodLibraryMessage = '';
    dismissSuccessConfirmation();
  }

  function renderDeleteConfirmation(record, returnTo = 'history-day') {
    const root = getRoot();
    if (!root) return;
    currentEditor = {
      mode: 'delete-confirmation',
      returnTo,
      pendingDeleteId: record.id,
      returnDateKey: getRecordEventDateKey(record),
    };
    const actual = getRecordActualInsulin(record);
    renderTrackerScreen(root, `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Delete this record?</h1>
        <dl class="lee_lee_diabetes_confirm_list">
          <div>
            <dt>Entry</dt>
            <dd>${escapeHtml(getRecordDisplayTitle(record))}</dd>
          </div>
          <div>
            <dt>Context</dt>
            <dd>${escapeHtml(record.type)}</dd>
          </div>
          <div>
            <dt>Date and time</dt>
            <dd>${renderRecordDateTime(record.recordTimestamp)}</dd>
          </div>
          <div>
            <dt>Value</dt>
            <dd>${getRenderedRecordPrimaryValue(record) || 'No value'}</dd>
          </div>
        </dl>
        <div class="lee_lee_diabetes_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-delete">Cancel</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--danger" data-action="confirm-delete-record">Delete Record</button>
        </div>
      </section>
    `);
    root.querySelector('[data-action="cancel-delete"]')?.focus();
  }

  function filterRecordsByResolvedReportRange(sourceRecords, resolvedRange) {
    return sourceRecords.filter((record) => {
      const dateKey = getRecordEventDateKey(record);
      const afterStart = !resolvedRange.startDate || dateKey >= resolvedRange.startDate;
      const beforeEnd = !resolvedRange.endDate || dateKey <= resolvedRange.endDate;
      return afterStart && beforeEnd;
    });
  }

  function getReportRecords(resolvedRange = resolveReportRange(reportOptions)) {
    return filterRecordsByResolvedReportRange(activeRecords(), resolvedRange);
  }

  function renderReportRangeControls(resolvedRange = resolveReportRange(reportOptions)) {
    return `
      <section class="lee_lee_diabetes_editor lee_lee_diabetes_report_controls" aria-label="Report options">
        ${renderFilterControls(reportOptions, 'reports')}
        <p class="lee_lee_diabetes_filter_summary" aria-live="polite">${escapeHtml(formatReportRangeSummary(resolvedRange))}</p>
        ${renderReportViewSelect()}
      </section>
    `;
  }

  function renderReportViewSelect() {
    return `
      <form class="lee_lee_diabetes_filters">
        <label class="lee_lee_diabetes_field">
          Report View
          <select class="lee_lee_diabetes_select" name="view" data-filter-scope="reports">
            ${REPORT_VIEW_ITEMS.map(([view, label]) => `<option value="${escapeHtml(view)}" ${reportOptions.view === view ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
          </select>
        </label>
      </form>
    `;
  }

  function renderMetricGrid(items) {
    const visibleItems = items.filter((item) => item && item.value !== '');
    if (!visibleItems.length) return '<p class="lee_lee_diabetes_empty" role="status">No data for this section.</p>';
    return `
      <dl class="lee_lee_diabetes_summary_grid lee_lee_diabetes_report_metric_grid">
        ${visibleItems.map(({ label, value, detail = '', detailHtml = '' }) => `
          <div>
            <dt>${escapeHtml(label)}</dt>
            <dd>${renderFormattedValue(value)}</dd>
            ${detailHtml || detail ? `<p>${detailHtml || renderFormattedValue(detail)}</p>` : ''}
          </div>
        `).join('')}
      </dl>
    `;
  }

  function pluralize(count, singular, plural = `${singular}s`) {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  function formatAverageGlucose(value) {
    return value == null ? 'No data' : formatBloodSugar(Math.round(value));
  }

  function formatAverageCarbs(value) {
    return value == null ? 'No data' : formatCarbs(Math.round(value));
  }

  function formatAverageInsulin(value) {
    return value == null ? 'No data' : formatInsulin(Number(value.toFixed(1)));
  }

  function formatPercent(value) {
    return value == null ? 'No data' : `${Math.round(value)}%`;
  }

  function formatNumberRate(value) {
    return value == null ? 'No data' : String(Math.round(value * 10) / 10);
  }

  function formatBedtimeLongActingDetail(summary) {
    const bedtime = summary.insulin.bedtimeLongActing;
    const details = [];
    if (bedtime.count) details.push(pluralize(bedtime.count, 'administration'));
    if (bedtime.expectedCount) {
      details.push(`${bedtime.recordedExpectedCount} of ${bedtime.expectedCount} expected bedtime doses recorded`);
    }
    return details.join(' · ');
  }

  function renderBedtimeLongActingDetail(summary) {
    const bedtime = summary.insulin.bedtimeLongActing;
    const details = [];
    if (bedtime.count) details.push(renderCount(bedtime.count, 'administration'));
    if (bedtime.expectedCount) {
      details.push(`${renderNumeric(bedtime.recordedExpectedCount)} of ${renderNumeric(bedtime.expectedCount)} expected bedtime doses recorded`);
    }
    return details.join(' · ');
  }

  function renderReportsSummary(reportRecords, resolvedRange = resolveReportRange(reportOptions)) {
    const summary = calculateReportSummary(reportRecords, resolvedRange);
    const targetItems = summary.glucose.targetRange ? [
      { label: 'IN TARGET RANGE', value: summary.glucose.targetCounts ? formatPercent(summary.glucose.inRangePercent) : 'No data', detail: summary.glucose.targetCounts ? `${summary.glucose.targetCounts.inRange} of ${summary.glucose.count} readings` : `${summary.glucose.targetRange.min}–${summary.glucose.targetRange.max} mg/dL` },
      { label: 'Below target', value: summary.glucose.targetCounts ? formatPercent(summary.glucose.belowRangePercent) : 'No data', detail: summary.glucose.targetCounts ? pluralize(summary.glucose.targetCounts.below, 'reading') : '' },
      { label: 'Above target', value: summary.glucose.targetCounts ? formatPercent(summary.glucose.aboveRangePercent) : 'No data', detail: summary.glucose.targetCounts ? pluralize(summary.glucose.targetCounts.above, 'reading') : '' },
    ] : [
      { label: 'Target range', value: 'Not configured', detail: 'Target percentages will appear when settings include a target range.' },
    ];
    return `
      <section aria-labelledby="lee-lee-reports-summary-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-reports-summary-title">Summary</h2>
        ${renderMetricGrid([
          { label: 'Calendar days', value: String(summary.dayCount || 0), detail: `${summary.calendarDateCount} with entries` },
          { label: 'Entries', value: String(summary.entryCount) },
          { label: 'Glucose readings', value: String(summary.glucose.count) },
          { label: 'Insulin administrations', value: String(summary.insulin.count) },
          { label: 'Carb entries', value: String(summary.carbs.count) },
        ])}
        <h3 class="lee_lee_diabetes_section_title">Glucose</h3>
        ${renderMetricGrid([
          { label: 'Average glucose', value: formatAverageGlucose(summary.glucose.average), detail: summary.glucose.count ? pluralize(summary.glucose.count, 'reading') : '' },
          { label: 'Lowest glucose', value: formatSummaryValue(summary.glucose.min, formatBloodSugar) },
          { label: 'Highest glucose', value: formatSummaryValue(summary.glucose.max, formatBloodSugar) },
          ...targetItems,
        ])}
        <h3 class="lee_lee_diabetes_section_title">Insulin</h3>
        ${renderMetricGrid([
          { label: 'Total insulin given', value: formatSummaryValue(summary.insulin.total, formatInsulin) },
          { label: 'Average per day', value: formatAverageInsulin(summary.insulin.averagePerDay) },
          { label: 'Fast-acting total', value: formatSummaryValue(summary.insulin.fastActing.total, formatInsulin), detail: summary.insulin.fastActing.count ? pluralize(summary.insulin.fastActing.count, 'administration') : '' },
          { label: 'Fast-acting avg per day', value: formatAverageInsulin(summary.insulin.fastActingAveragePerDay) },
          { label: 'Long-acting total', value: formatSummaryValue(summary.insulin.longActing.total, formatInsulin), detail: summary.insulin.longActing.count ? pluralize(summary.insulin.longActing.count, 'administration') : '' },
          { label: 'Long-lasting avg per day', value: formatAverageInsulin(summary.insulin.bedtimeLongActing.average), detailHtml: renderBedtimeLongActingDetail(summary) },
          { label: 'Meal-related total', value: formatSummaryValue(summary.insulin.mealRelated.total, formatInsulin), detail: summary.insulin.mealRelated.count ? pluralize(summary.insulin.mealRelated.count, 'administration') : '' },
          { label: 'Meal-related average', value: formatAverageInsulin(summary.insulin.mealRelatedAverage) },
          { label: 'Correction total', value: formatSummaryValue(summary.insulin.correction.total, formatInsulin), detail: summary.insulin.correction.count ? pluralize(summary.insulin.correction.count, 'administration') : '' },
          { label: 'Correction average', value: formatAverageInsulin(summary.insulin.correctionAverage) },
        ])}
        <h3 class="lee_lee_diabetes_section_title">Carbohydrates</h3>
        ${renderMetricGrid([
          { label: 'Total carbs', value: formatSummaryValue(summary.carbs.total, formatCarbs) },
          { label: 'Average per day', value: formatAverageCarbs(summary.carbs.averagePerDay) },
          { label: 'Average per carb entry', value: formatAverageCarbs(summary.carbs.averagePerEntry), detail: summary.carbs.count ? pluralize(summary.carbs.count, 'entry', 'entries') : '' },
          { label: 'Carb entries', value: String(summary.carbs.count) },
        ])}
      </section>
    `;
  }

  function getNiceChartStep(range, preferredTickCount = 4) {
    const rawStep = Math.max(Number(range) || 1, 1) / Math.max(preferredTickCount, 1);
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const normalized = rawStep / magnitude;
    const multiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    return multiplier * magnitude;
  }

  function getChartYAxis(series, { includeZero = true, targetRange = null } = {}) {
    const values = series.map((point) => point.value).filter((value) => Number.isFinite(value));
    if (targetRange && Number.isFinite(targetRange.min) && Number.isFinite(targetRange.max)) {
      values.push(targetRange.min, targetRange.max);
    }
    let minValue = values.length ? Math.min(...values) : 0;
    let maxValue = values.length ? Math.max(...values) : 1;
    if (includeZero) minValue = Math.min(0, minValue);
    if (maxValue === minValue) {
      maxValue += maxValue === 0 ? 1 : Math.abs(maxValue * 0.1);
      minValue = includeZero ? 0 : minValue - Math.abs(minValue * 0.1 || 1);
    }
    const step = getNiceChartStep(maxValue - minValue, 4);
    const minY = includeZero ? 0 : Math.floor(minValue / step) * step;
    const maxY = Math.ceil(maxValue / step) * step;
    const ticks = [];
    for (let tick = minY; tick <= maxY + step / 2; tick += step) {
      ticks.push(Number(tick.toFixed(8)));
      if (ticks.length > 8) break;
    }
    return {
      minY,
      maxY: maxY === minY ? minY + step : maxY,
      ticks,
    };
  }

  function getChartXBounds(series, resolvedRange) {
    const timestamps = series.map((point) => point.timestamp).filter((timestamp) => Number.isFinite(timestamp));
    const rangeStart = resolvedRange?.startDate ? createDateStartTimestamp(resolvedRange.startDate) : null;
    const nextEndDate = resolvedRange?.endDate ? addDays(resolvedRange.endDate, 1) : '';
    const rangeEnd = nextEndDate ? createDateStartTimestamp(nextEndDate) - 1 : null;
    const minX = Number.isFinite(rangeStart) ? rangeStart : Math.min(...timestamps);
    const maxX = Number.isFinite(rangeEnd) ? rangeEnd : Math.max(...timestamps);
    return {
      minX,
      maxX: maxX === minX ? minX + 1 : maxX,
    };
  }

  function buildChartDateTicks(resolvedRange, xBounds) {
    const dateKeys = Array.isArray(resolvedRange?.dateKeys) ? resolvedRange.dateKeys : [];
    if (!dateKeys.length) {
      const dateKey = getLocalDateKey(new Date(xBounds.minX));
      return [{ dateKey, timestamp: xBounds.minX }];
    }
    const preferredCount = dateKeys.length <= 1 ? 1 : Math.min(5, Math.max(2, Math.ceil(dateKeys.length / 2)));
    const indexes = new Set();
    for (let index = 0; index < preferredCount; index += 1) {
      indexes.add(Math.round((index * (dateKeys.length - 1)) / Math.max(preferredCount - 1, 1)));
    }
    return [...indexes].sort((a, b) => a - b).map((index) => ({
      dateKey: dateKeys[index],
      timestamp: createDateStartTimestamp(dateKeys[index]) ?? xBounds.minX,
    }));
  }

  function formatChartTick(value) {
    if (!Number.isFinite(value)) return '';
    return Math.abs(value % 1) < 0.01 ? String(Math.round(value)) : formatDoseNumber(value);
  }

  function getTrendChartMetric(title) {
    if (/glucose/i.test(title)) return { key: 'glucose', unit: 'mg/dL', includeZero: false };
    if (/insulin/i.test(title)) return { key: 'insulin', unit: 'units', includeZero: true };
    return { key: 'carbs', unit: 'g', includeZero: true };
  }

  function getTrendPointId(metricKey, point, index) {
    return `${metricKey}-${point.record?.id || 'point'}-${index}`;
  }

  function renderTrendChart(title, series, formatter, { targetRange = null, resolvedRange = null } = {}) {
    if (!series.length) return `<p class="lee_lee_diabetes_empty" role="status">No ${escapeHtml(title.toLowerCase())} data for this range.</p>`;
    const width = 640;
    const height = 260;
    const pad = { top: 30, right: 24, bottom: 46, left: 58 };
    const metric = getTrendChartMetric(title);
    const yAxis = getChartYAxis(series, { includeZero: metric.includeZero, targetRange });
    const xBounds = getChartXBounds(series, resolvedRange);
    const xTicks = buildChartDateTicks(resolvedRange, xBounds);
    const plotWidth = width - pad.left - pad.right;
    const plotHeight = height - pad.top - pad.bottom;
    const xFor = (timestamp) => pad.left + ((timestamp - xBounds.minX) / (xBounds.maxX - xBounds.minX)) * plotWidth;
    const yFor = (value) => pad.top + (1 - ((value - yAxis.minY) / (yAxis.maxY - yAxis.minY))) * plotHeight;
    const line = series.map((point) => `${xFor(point.timestamp).toFixed(1)},${yFor(point.value).toFixed(1)}`).join(' ');
    const selectedPoint = series
      .map((point, index) => ({ ...point, chartId: getTrendPointId(metric.key, point, index), index }))
      .find((point) => point.chartId === selectedTrendPointId);
    const targetBand = targetRange && Number.isFinite(targetRange.min) && Number.isFinite(targetRange.max)
      ? `<rect class="lee_lee_diabetes_chart_target" x="${pad.left}" y="${Math.min(yFor(targetRange.min), yFor(targetRange.max)).toFixed(1)}" width="${plotWidth}" height="${Math.abs(yFor(targetRange.min) - yFor(targetRange.max)).toFixed(1)}"></rect>`
      : '';
    const tooltip = selectedPoint ? (() => {
      const leftPercent = Math.min(82, Math.max(18, (xFor(selectedPoint.timestamp) / width) * 100));
      const topPercent = Math.min(78, Math.max(18, (yFor(selectedPoint.value) / height) * 100));
      return `
        <div class="lee_lee_diabetes_chart_tooltip" style="left:${leftPercent.toFixed(1)}%; top:${topPercent.toFixed(1)}%;" role="status">
          <strong>${renderFormattedValue(formatter(selectedPoint.value))}</strong>
          <span>${renderNumeric(formatShortDateKey(getRecordEventDateKey(selectedPoint.record)))} ${renderNumeric(formatTime(selectedPoint.timestamp))}</span>
          <span>${escapeHtml(selectedPoint.record.type)}${selectedPoint.category ? ` · ${escapeHtml(selectedPoint.category)}` : ''}</span>
        </div>
      `;
    })() : '';
    return `
      <figure class="lee_lee_diabetes_chart">
        <figcaption>${escapeHtml(title)}</figcaption>
        <div class="lee_lee_diabetes_chart_plot">
          <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(title)} chart with ${escapeHtml(series.length)} recorded values">
            ${targetBand}
            ${yAxis.ticks.map((tick) => `
              <line class="lee_lee_diabetes_chart_grid" x1="${pad.left}" y1="${yFor(tick).toFixed(1)}" x2="${width - pad.right}" y2="${yFor(tick).toFixed(1)}"></line>
              <text class="lee_lee_diabetes_chart_tick lee_lee_diabetes_chart_tick--number" x="${pad.left - 10}" y="${(yFor(tick) + 4).toFixed(1)}" text-anchor="end">${escapeHtml(formatChartTick(tick))}</text>
            `).join('')}
            ${xTicks.map((tick) => `
              <line class="lee_lee_diabetes_chart_grid lee_lee_diabetes_chart_grid--vertical" x1="${xFor(tick.timestamp).toFixed(1)}" y1="${pad.top}" x2="${xFor(tick.timestamp).toFixed(1)}" y2="${height - pad.bottom}"></line>
              <text class="lee_lee_diabetes_chart_tick lee_lee_diabetes_chart_tick--date" x="${xFor(tick.timestamp).toFixed(1)}" y="${height - 18}" text-anchor="middle">${escapeHtml(formatShortDateKey(tick.dateKey).replace(/,?\s+\d{4}$/, ''))}</text>
            `).join('')}
            <text class="lee_lee_diabetes_chart_unit" x="${pad.left}" y="18">${escapeHtml(metric.unit)}</text>
            <line class="lee_lee_diabetes_chart_axis" x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}"></line>
            <line class="lee_lee_diabetes_chart_axis" x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${height - pad.bottom}"></line>
            ${series.length > 1 ? `<polyline class="lee_lee_diabetes_chart_line" points="${line}"></polyline>` : ''}
            ${series.map((point, index) => {
              const pointId = getTrendPointId(metric.key, point, index);
              const selectedClass = pointId === selectedTrendPointId ? ' is-selected' : '';
              const longActingClass = point.category === 'Long-acting' ? ' is-long-acting' : '';
              const label = `${formatDateKey(getRecordEventDateKey(point.record))} ${formatTime(point.timestamp)} ${point.record.type} ${formatter(point.value)}`;
              return `
                <g class="lee_lee_diabetes_chart_point_group${selectedClass}" data-action="select-report-chart-point" data-chart-point-id="${escapeHtml(pointId)}" role="button" tabindex="0" aria-label="${escapeHtml(label)}">
                  <circle class="lee_lee_diabetes_chart_hit" cx="${xFor(point.timestamp).toFixed(1)}" cy="${yFor(point.value).toFixed(1)}" r="14"></circle>
                  <circle class="lee_lee_diabetes_chart_point${longActingClass}" cx="${xFor(point.timestamp).toFixed(1)}" cy="${yFor(point.value).toFixed(1)}" r="5"></circle>
                </g>
              `;
            }).join('')}
          </svg>
          ${tooltip}
        </div>
        <table class="lee_lee_diabetes_chart_table">
          <thead><tr><th scope="col">Time</th><th scope="col">Context</th><th scope="col">Value</th></tr></thead>
          <tbody>
            ${series.map((point) => `<tr><td>${renderNumeric(formatShortDateKey(getRecordEventDateKey(point.record)))} ${renderNumeric(formatTime(point.timestamp))}</td><td>${escapeHtml(point.record.type)}</td><td>${renderFormattedValue(formatter(point.value))}</td></tr>`).join('')}
          </tbody>
        </table>
      </figure>
    `;
  }

  function renderReportsTrends(reportRecords, resolvedRange = resolveReportRange(reportOptions)) {
    const series = buildTrendSeries(reportRecords);
    const targetRange = getGlucoseTargetRange();
    return `
      <section aria-labelledby="lee-lee-reports-trends-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-reports-trends-title">Trends</h2>
        ${renderTrendChart('Glucose Trend', series.glucose, formatBloodSugar, { targetRange, resolvedRange })}
        ${renderTrendChart('Insulin Trend', series.insulin, formatInsulin, { resolvedRange })}
        ${renderTrendChart('Carbohydrate Trend', series.carbs, formatCarbs, { resolvedRange })}
      </section>
    `;
  }

  function renderContextAverageCard(context) {
    const metrics = [
      context.glucose.count ? `${formatAverageGlucose(context.glucose.average)} avg glucose (${pluralize(context.glucose.count, 'reading')})` : '',
      context.carbs.count ? `${formatAverageCarbs(context.carbs.average)} avg carbs (${pluralize(context.carbs.count, 'entry', 'entries')})` : '',
      context.insulin.count ? `${formatAverageInsulin(context.insulin.average)} avg insulin (${pluralize(context.insulin.count, 'administration')})` : '',
    ].filter(Boolean);
    return `
      <article class="lee_lee_diabetes_timeline_item lee_lee_diabetes_timeline_item--history">
        <div>
          <div class="lee_lee_diabetes_timeline_type">${escapeHtml(context.type)}</div>
          <div class="lee_lee_diabetes_timeline_values">${escapeHtml(pluralize(context.recordCount, 'record'))}</div>
          ${metrics.map((metric) => `<div class="lee_lee_diabetes_timeline_notes">${escapeHtml(metric)}</div>`).join('')}
        </div>
      </article>
    `;
  }

  function renderReportsAverages(reportRecords, resolvedRange = resolveReportRange(reportOptions)) {
    const averages = buildAveragesReport(reportRecords, resolvedRange);
    const summary = averages.summary;
    return `
      <section aria-labelledby="lee-lee-reports-averages-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-reports-averages-title">Averages</h2>
        ${renderMetricGrid([
          { label: 'Average glucose', value: formatAverageGlucose(summary.glucose.average), detail: summary.glucose.count ? pluralize(summary.glucose.count, 'reading') : '' },
          { label: 'Insulin per administration', value: formatAverageInsulin(summary.insulin.average), detail: summary.insulin.count ? pluralize(summary.insulin.count, 'administration') : '' },
          { label: 'Insulin per day', value: formatAverageInsulin(summary.insulin.averagePerDay) },
          { label: 'Fast-acting avg per day', value: formatAverageInsulin(summary.insulin.fastActingAveragePerDay) },
          { label: 'Long-lasting avg per day', value: formatAverageInsulin(summary.insulin.bedtimeLongActing.average), detailHtml: renderBedtimeLongActingDetail(summary) },
          { label: 'Carbs per entry', value: formatAverageCarbs(summary.carbs.averagePerEntry), detail: summary.carbs.count ? pluralize(summary.carbs.count, 'entry', 'entries') : '' },
          { label: 'Carbs per day', value: formatAverageCarbs(summary.carbs.averagePerDay) },
          { label: 'Entries per day', value: formatNumberRate(summary.rates.entriesPerDay) },
          { label: 'Glucose readings per day', value: formatNumberRate(summary.rates.glucoseReadingsPerDay) },
          { label: 'Insulin administrations per day', value: formatNumberRate(summary.rates.insulinAdministrationsPerDay) },
        ])}
        <h3 class="lee_lee_diabetes_section_title">Typical Day Averages</h3>
        <div class="lee_lee_diabetes_typical_day" aria-label="Typical day averages">
          ${averages.typicalDay.length ? averages.typicalDay.map((context) => `
            <article>
              <h4>${escapeHtml(context.type)}</h4>
              <p>${[
                context.glucose.count ? `${formatAverageGlucose(context.glucose.average)} avg` : '',
                context.carbs.count ? `${formatAverageCarbs(context.carbs.average)} avg` : '',
                context.insulin.count ? `${formatAverageInsulin(context.insulin.average)} avg ${context.type === BEDTIME_CONTEXT_TYPE ? 'bedtime long-acting' : 'fast-acting'}` : '',
              ].filter(Boolean).map(renderFormattedValue).join(' · ')}</p>
            </article>
          `).join('') : '<p class="lee_lee_diabetes_empty">No Breakfast, Lunch, Dinner, or Bedtime averages for this range.</p>'}
        </div>
        <h3 class="lee_lee_diabetes_section_title">Context Averages</h3>
        <div class="lee_lee_diabetes_timeline">
          ${averages.contexts.length ? averages.contexts.map(renderContextAverageCard).join('') : '<p class="lee_lee_diabetes_empty">No context averages for this range.</p>'}
        </div>
      </section>
    `;
  }

  function renderReportsDetailedLog(reportRecords) {
    const groups = buildDetailedReport(reportRecords);
    return `
      <section aria-labelledby="lee-lee-reports-detail-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-reports-detail-title">Detailed Log</h2>
        <div class="lee_lee_diabetes_timeline">
          ${groups.length ? groups.map((group) => `
            <section>
              <h3 class="lee_lee_diabetes_section_title">${escapeHtml(formatDateKey(group.dateKey))}</h3>
              ${group.records.map((record) => renderTrackerEntryCard(record, { variant: 'history' })).join('')}
            </section>
          `).join('') : '<p class="lee_lee_diabetes_empty" role="status">No records are available for this date range.</p>'}
        </div>
      </section>
    `;
  }

  function renderReportsView(reportRecords, resolvedRange = resolveReportRange(reportOptions)) {
    if (reportOptions.view === 'trends') return renderReportsTrends(reportRecords, resolvedRange);
    if (reportOptions.view === 'averages') return renderReportsAverages(reportRecords, resolvedRange);
    if (reportOptions.view === 'detailed-log') return renderReportsDetailedLog(reportRecords);
    return renderReportsSummary(reportRecords, resolvedRange);
  }

  function renderReports() {
    currentEditor = { mode: 'reports' };
    const root = getRoot();
    if (!root) return;
    const resolvedRange = resolveReportRange(reportOptions);
    const reportRecords = getReportRecords(resolvedRange);
    const rangeText = formatDateRangeText(resolvedRange);
    const rangeSummary = formatReportRangeSummary(resolvedRange);
    renderTrackerScreen(root, `
      ${renderTrackerTop({ active: 'reports', title: 'Reports' })}
      ${renderTrackerNav('reports')}
      <div class="lee_lee_diabetes_report_control_stack">
        ${renderReportRangeControls(resolvedRange)}
      </div>
      <section class="lee_lee_diabetes_report_actions" aria-label="Report print controls">
        <label class="lee_lee_diabetes_field">
          Print Layout
          <select class="lee_lee_diabetes_select" name="layout" data-filter-scope="reports">
            ${REPORT_REGISTRY.map((layout) => `<option value="${escapeHtml(layout.id)}" ${reportOptions.layout === layout.id ? 'selected' : ''}>${escapeHtml(layout.title)}</option>`).join('')}
          </select>
        </label>
        <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="print-report" ${reportRecords.length ? '' : 'disabled'}>Print or Save as PDF</button>
      </section>
      <p class="lee_lee_diabetes_help">${renderCount(reportRecords.length, 'record')} from ${escapeHtml(rangeSummary)}.</p>
      <div class="lee_lee_diabetes_reports_body">
        ${renderReportsView(reportRecords, resolvedRange)}
      </div>
      <section class="lee_lee_diabetes_report_preview" aria-label="Printable report preview">
        ${renderReportDocument(reportOptions.layout, reportRecords, rangeSummary, { includeSummary: true, filters: resolvedRange })}
      </section>
    `);
  }

  function renderReportDocument(reportId, exportRecords, rangeText, options = {}) {
    const selectedReport = getReportDefinition(reportId);
    const reportData = selectedReport.builder(exportRecords);
    return `
      <article class="lee_lee_diabetes_report ${selectedReport.printLayout === 'landscape' ? 'lee_lee_diabetes_report--landscape' : ''}">
        ${renderReportHeader(rangeText)}
        ${options.includeSummary ? renderPrintableReportSummary(exportRecords, options.filters || reportOptions) : ''}
        ${selectedReport.id === 'clinical'
          ? renderClinicalLogReport(reportData)
          : renderDetailedReport(reportData)}
      </article>
    `;
  }

  function renderPrintableReportSummary(sourceRecords, filters = reportOptions) {
    const summary = calculateReportSummary(sourceRecords, filters);
    if (!sourceRecords.length) return '';
    return `
      <section class="lee_lee_diabetes_report_section lee_lee_diabetes_report_summary">
        <h3>Summary</h3>
        <dl class="lee_lee_diabetes_report_summary_grid">
          ${[
            ['Days', summary.dayCount || 0],
            ['Entries', summary.entryCount],
            ['Glucose readings', summary.glucose.count],
            ['Average glucose', formatAverageGlucose(summary.glucose.average)],
            ['Lowest glucose', formatSummaryValue(summary.glucose.min, formatBloodSugar)],
            ['Highest glucose', formatSummaryValue(summary.glucose.max, formatBloodSugar)],
            ['Insulin given', formatSummaryValue(summary.insulin.total, formatInsulin)],
            ['Fast-acting insulin', formatSummaryValue(summary.insulin.fastActing.total, formatInsulin)],
            ['Long-acting insulin', formatSummaryValue(summary.insulin.longActing.total, formatInsulin)],
            ['Long-lasting avg per day', formatAverageInsulin(summary.insulin.bedtimeLongActing.average)],
            ['Expected bedtime doses', summary.insulin.bedtimeLongActing.expectedCount ? `${summary.insulin.bedtimeLongActing.recordedExpectedCount} of ${summary.insulin.bedtimeLongActing.expectedCount}` : 'No data'],
            ['Total carbs', formatSummaryValue(summary.carbs.total, formatCarbs)],
          ].map(([label, value]) => `
            <div>
              <dt>${escapeHtml(label)}</dt>
              <dd>${renderFormattedValue(value)}</dd>
            </div>
          `).join('')}
        </dl>
      </section>
    `;
  }

  function getPatientSettings() {
    return trackerData.settings && typeof trackerData.settings === 'object'
      ? trackerData.settings
      : {};
  }

  function renderReportHeader(rangeText) {
    const settings = getPatientSettings();
    const details = [
      ['Patient', settings.patientName || ''],
      ['Date of birth', settings.patientBirthDate ? formatShortDateKey(settings.patientBirthDate) : ''],
      ['Clinic', settings.clinicName || ''],
      ['Report range', rangeText],
      ['Generated', `${formatDate(new Date())} at ${formatTime(Date.now())}`],
    ];
    return `
      <header class="lee_lee_diabetes_report_header">
        <h2>Glucose &amp; Insulin Log</h2>
        <dl>
          ${details.map(([label, value]) => `
            <div>
              <dt>${escapeHtml(label)}</dt>
              <dd>${label === 'Patient' || label === 'Clinic' ? escapeHtml(value) : renderFormattedValue(value)}</dd>
            </div>
          `).join('')}
        </dl>
      </header>
    `;
  }

  function renderClinicalLogReport(reportData) {
    const rows = reportData.groups;
    if (!rows.length) return '';
    return `
      <section class="lee_lee_diabetes_report_section">
        <h3>Clinical Log</h3>
        <table class="lee_lee_diabetes_clinical_table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              ${PRIMARY_TYPES.map((type) => `
                <th scope="col">${escapeHtml(type)} BG</th>
                <th scope="col">${escapeHtml(type)} Insulin</th>
              `).join('')}
              <th scope="col">Notes</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(renderClinicalLogRow).join('')}
          </tbody>
        </table>
      </section>
    `;
  }

  function renderClinicalLogRow(group) {
    const additional = group.additionalRecords.length
      ? `Additional events: ${group.additionalRecords.map((record) => `${getRecordDisplayTitle(record)} ${record.type} ${formatTime(getRecordTimestamp(record))} ${getRecordPrimaryValue(record) || 'No value'}${record.notes ? ` (${record.notes})` : ''}`).join('; ')}`
      : '';
    const notes = [
      ...PRIMARY_TYPES.map((type) => group.primary[type]?.notes || '').filter(Boolean),
      additional,
    ].filter(Boolean).join(' | ');
    return `
      <tr>
        <th scope="row">${renderNumeric(formatShortDateKey(group.dateKey))}</th>
        ${PRIMARY_TYPES.map((type) => {
          const record = group.primary[type];
          const bloodSugar = record ? formatClinicalLogCell(record.bloodSugar, formatBloodSugar) : '';
          const insulin = record ? formatClinicalLogCell(getRecordActualInsulin(record), formatInsulin) : '';
          return `
            <td>${renderFormattedValue(bloodSugar)}</td>
            <td>${renderFormattedValue(insulin)}</td>
          `;
        }).join('')}
        <td>${escapeHtml(notes)}</td>
      </tr>
    `;
  }

  function formatClinicalLogCell(value, formatter) {
    if (value == null || value === '') return '';
    const formatted = formatter(value);
    return formatted == null || formatted === '' ? '' : formatted;
  }

  function renderDetailedReport(reportData) {
    const groups = reportData.groups;
    if (!groups.length) return '';
    return `
      <section class="lee_lee_diabetes_report_section">
        <h3>Detailed Report</h3>
        ${groups.map((group) => `
          <section class="lee_lee_diabetes_report_day">
            <h4>${escapeHtml(formatDateKey(group.dateKey))}</h4>
            ${renderSummaryGrid(group.summary)}
            <table class="lee_lee_diabetes_detail_table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Event</th>
                  <th scope="col">Type</th>
                  <th scope="col">Carbs</th>
                  <th scope="col">Description</th>
                  <th scope="col">Activity</th>
                  <th scope="col">Blood Sugar</th>
                  <th scope="col">Insulin Given</th>
                  <th scope="col">Suggested</th>
                  <th scope="col">Plan</th>
                  <th scope="col">Notes</th>
                </tr>
              </thead>
              <tbody>
                ${group.records.map(renderDetailedReportRow).join('')}
              </tbody>
            </table>
          </section>
        `).join('')}
      </section>
    `;
  }

  function renderDetailedReportRow(record) {
    const suggestedParts = [
      record.suggestedTotalUnits == null ? '' : renderInsulin(record.suggestedTotalUnits),
      record.suggestedCarbDoseUnits == null
        ? ''
        : `${renderInsulin(record.suggestedCarbDoseUnits)} carb coverage`,
      record.suggestedBaseUnits == null && record.suggestedCorrectionUnits == null
        ? ''
        : (record.suggestedBaseUnits == null
          ? `${renderInsulin(record.suggestedCorrectionUnits)} correction`
          : `${renderInsulin(record.suggestedBaseUnits)} base + ${renderInsulin(record.suggestedCorrectionUnits)} correction`),
      record.doseCalculationStatus && record.doseCalculationStatus !== 'calculated' && record.doseCalculationStatus !== 'manual'
        ? escapeHtml(record.doseCalculationStatus)
        : '',
    ].filter(Boolean).join(' · ');
    const planName = record.insulinPlanSnapshot?.name || record.insulinPlanId || '';
    return `
      <tr>
        <td>${renderNumeric(formatTime(getRecordTimestamp(record)))}</td>
        <td>${escapeHtml(getEventTypeLabel(record.eventType))}</td>
        <td>${escapeHtml(record.type)}</td>
        <td>${record.mealCarbs == null ? '—' : renderCarbs(record.mealCarbs)}</td>
        <td>${escapeHtml(record.mealDescription || '—')}</td>
        <td>${[escapeHtml(record.activityDescription || ''), renderActivityDuration(record.activityDurationMinutes), escapeHtml(record.activityIntensity || '')].filter(Boolean).join(' · ') || '—'}</td>
        <td>${record.bloodSugar == null ? '—' : renderBloodSugar(record.bloodSugar)}</td>
        <td>${getRecordActualInsulin(record) == null ? '—' : renderInsulin(getRecordActualInsulin(record))}</td>
        <td>${suggestedParts || '—'}</td>
        <td>${escapeHtml(planName || '—')}</td>
        <td>${escapeHtml(record.notes || '—')}</td>
      </tr>
    `;
  }

  function getEditorTypeFromState() { return currentEditor?.type; }

  function renderMealCarbsSection(record = {}) {
    const value = record.mealCarbs ?? record.totalCarbs ?? '';
    return `
      <section class="lee_lee_diabetes_carb_entry" data-carb-entry aria-labelledby="lee-lee-carb-entry-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-carb-entry-title">${getEditorTypeFromState() === 'Low Glucose' ? 'Treatment Carbs' : 'Meal Carbs'}</h2>
        <div class="lee_lee_diabetes_carb_entry_controls">
          <label class="lee_lee_diabetes_field lee_lee_diabetes_carb_total_field">
            Total Carbs
            <span class="lee_lee_diabetes_unit_input">
              <input class="lee_lee_diabetes_input" name="mealCarbs" type="number" inputmode="decimal" min="0" step="0.1" autocomplete="off" ${getEditorTypeFromState() === 'Low Glucose' ? '' : 'required'} value="${escapeHtml(value)}">
              <span>g</span>
            </span>
          </label>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="open-carb-calculator" aria-label="Open Carb Calculator">Open Carb Calc</button>
        </div>
      </section>
    `;
  }

  function renderCarbCalculator(rows = []) {
    const normalizedRows = normalizeCarbCalculatorRows(rows);
    const standalone = currentEditor?.calculatorSession?.context === 'standalone';
    const activePicker = currentEditor?.carbCalculatorPicker || '';
    const search = currentEditor?.carbCalculatorSearch || '';
    const itemEditorMode = currentEditor?.carbCalculatorItemEditorMode || '';
    const manualAdd = itemEditorMode === 'add';
    const activeTitle = itemEditorMode ? (itemEditorMode === 'edit' ? (currentEditor.carbCalculatorItemDraft?.sourceType === 'meal' ? 'Edit Meal Amount' : currentEditor.carbCalculatorItemDraft?.sourceType === 'food' ? 'Edit Food Item' : 'Edit Manual Amount') : 'Add Manual Amount') : 'Carb Calculator';
    return `
      <div class="lee_lee_diabetes_carb_calc_layer lee_lee_diabetes_carb_calc_layer--embedded" data-carb-calculator-layer>
        <section class="lee_lee_diabetes_carb_calculator lee_lee_diabetes_carb_calculator--shared lee_lee_diabetes_carb_calculator--embedded${itemEditorMode ? ' lee_lee_diabetes_carb_calculator--item-editor' : ''}" data-carb-calculator role="region" aria-labelledby="${!itemEditorMode || manualAdd ? 'lee-lee-diabetes-title' : 'lee-lee-carb-calculator-title'}">
          ${itemEditorMode ? `<div class="lee_lee_diabetes_carb_calculator_header lee_lee_diabetes_carb_item_editor_header">
              <button type="button" class="lee_lee_diabetes_timeline_edit lee_lee_diabetes_back_link" data-action="cancel-carb-calculator-item-editor" aria-label="Back to Carb Calculator"><span class="lee_lee_diabetes_back_icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="m15 18-6-6 6-6"/></svg></span><span>Back</span></button>
              ${manualAdd ? '' : `<h2 class="lee_lee_diabetes_section_title" id="lee-lee-carb-calculator-title">${escapeHtml(activeTitle)}</h2>`}
          </div>` : ''}
          <div class="lee_lee_diabetes_carb_calculator_body${itemEditorMode ? ' lee_lee_diabetes_carb_item_editor_body' : ''}" data-carb-calculator-body${itemEditorMode ? ' data-carb-item-editor-body' : ''}>
            ${itemEditorMode ? renderCarbCalculatorItemEditor(itemEditorMode) : `
                ${renderCarbCalculatorLibrary(activePicker, search, normalizedRows)}
                <div data-carb-calculator-selection>${renderCarbCalculatorSelection(normalizedRows, standalone)}</div>
            `}
          </div>
          ${itemEditorMode ? `
            <div class="lee_lee_diabetes_actions lee_lee_diabetes_carb_item_editor_actions lee_lee_diabetes_actions--stacked">
              <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-carb-calculator-item-editor">Cancel</button>
              <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="save-carb-calculator-item-editor" ${getCarbItemPreviewTotal(currentEditor.carbCalculatorItemDraft || {}) == null ? 'disabled' : ''}>${itemEditorMode === 'edit' ? 'Save Item' : 'Add Item'}</button>
            </div>
          ` : ''}
        </section>
      </div>
    `;
  }

  function renderCarbCalculatorSelection(normalizedRows = [], standalone = false) {
    const mealTotal = calculateCarbCalculatorMealTotal(normalizedRows);
    const canUseTotal = hasValidCarbCalculatorTotal(normalizedRows);
    return `<h3 class="lee_lee_diabetes_section_title">Selected Items</h3>
                <div class="lee_lee_diabetes_carb_calc_grid" data-carb-calculator-rows aria-label="Carb Calculator meal items">
                  <div class="lee_lee_diabetes_carb_calc_heading">Qty</div>
                  <div class="lee_lee_diabetes_carb_calc_heading">Item</div>
                  <div class="lee_lee_diabetes_carb_calc_heading" aria-hidden="true">@</div>
                  <div class="lee_lee_diabetes_carb_calc_heading">Carbs</div>
                  <div class="lee_lee_diabetes_carb_calc_heading lee_lee_diabetes_carb_calc_total_heading">Total</div>
                  <div class="lee_lee_diabetes_carb_calc_heading" aria-hidden="true"></div>
                  ${normalizedRows.length ? normalizedRows.map((row) => renderCarbCalculatorRow(row)).join('') : `
                    <p class="lee_lee_diabetes_empty lee_lee_diabetes_carb_calc_table_empty">No items added yet.</p>
                  `}
                </div>
                <div class="lee_lee_diabetes_carb_calc_sum" aria-live="polite">
                  <span>Total Carbs</span>
                  <strong data-carb-calculator-total aria-label="Meal Total">${renderCarbGrams(formatCarbAmount(mealTotal))}</strong>
                </div>
                ${standalone && isLimitedMode() ? renderLimitedManualRatio(mealTotal) : ''}
                ${hasReusableFoodSelection(normalizedRows) ? `
                  <div class="lee_lee_diabetes_carb_secondary_action">
                    <button type="button" class="lee_lee_diabetes_timeline_edit" data-action="open-carb-meal-editor">Save as My Meal</button>
                  </div>
                ` : ''}
                ${currentEditor?.carbCalculatorMealEditorOpen ? renderSavedMealEditorPanel(normalizedRows) : ''}
                ${standalone ? `<div class="lee_lee_diabetes_actions"><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="clear-standalone-carb-calculator">Clear</button>${isLimitedMode() ? '' : '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="close-carb-calculator">Done</button>'}</div>` : `<div class="lee_lee_diabetes_actions">
                  <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="close-carb-calculator" aria-label="Cancel Carb Calculator">Cancel</button>
                  <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="use-carb-calculator-total" ${canUseTotal ? '' : 'disabled'} aria-label="Use ${escapeHtml(formatCarbAmount(mealTotal))} grams">Use ${escapeHtml(formatCarbAmount(mealTotal))} g</button>
                </div>`}
`;
  }

  function refreshCarbCalculatorSelection(form) {
    const selection = form?.querySelector('[data-carb-calculator-selection]');
    if (!selection) return;
    captureLimitedManualRatio(form);
    const name = selection.querySelector('[name="savedMealName"]');
    if (name) currentEditor.carbCalculatorMealNameDraft = name.value;
    selection.innerHTML = renderCarbCalculatorSelection(getCarbCalculatorRowsFromState(), currentEditor.calculatorSession?.context === 'standalone');
  }

  // Quantity taps must retain the live row and focused button. Rebuilding the
  // editor (or selection) removes iOS scroll/focus anchors during the tap.
  function refreshCarbCalculatorQuantity(form, rowId) {
    const rows = getCarbCalculatorRowsFromState();
    const item = rows.find(row => row.id === rowId);
    const row = form.querySelector(`[data-carb-calculator-row]${getCarbRowSelector(rowId)}`);
    if (!item || !row) return;
    row.querySelector('.lee_lee_diabetes_carb_calc_qty').textContent = item.qty;
    row.querySelector('[aria-label="Quantity"]').textContent = item.qty;
    row.querySelector('.lee_lee_diabetes_carb_calc_row_total').innerHTML = renderCarbGrams(formatCarbAmount(calculateCarbCalculatorRowTotal(item)));
    row.querySelector('[data-action="decrease-carb-calculator-quantity"]').disabled = Number(item.qty) <= 1;
    row.querySelector('[data-action="increase-carb-calculator-quantity"]').disabled = Number(item.qty) >= CARB_CALCULATOR_MAX_QTY;
    const mealTotal = calculateCarbCalculatorMealTotal(rows);
    const total = formatCarbAmount(mealTotal);
    form.querySelector('[data-carb-calculator-total]').innerHTML = renderCarbGrams(total);
    refreshLimitedManualRatioResult(form, mealTotal);
    const useButton = form.querySelector('[data-action="use-carb-calculator-total"]');
    if (useButton) {
      useButton.textContent = `Use ${total} g`;
      useButton.setAttribute('aria-label', `Use ${total} grams`);
      useButton.disabled = !hasValidCarbCalculatorTotal(rows);
    }
  }

  function renderCarbCalculatorLibrary(activePicker, search, rows = []) {
    const query = String(search || '');
    return `<div class="lee_lee_diabetes_carb_library">
      <label class="lee_lee_diabetes_field lee_lee_diabetes_carb_search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
        <input class="lee_lee_diabetes_input" name="carbFoodSearch" type="search" aria-label="Search foods &amp; meals" placeholder="Search foods &amp; meals..." autocomplete="off" value="${escapeHtml(query)}" aria-controls="lee-lee-carb-results">
      </label>
      <div class="lee_lee_diabetes_carb_shortcuts" data-carb-search-shortcuts${query.trim() ? ' hidden' : ''}>
        ${[['favorites', 'Favorites'], ['recent', 'Recent'], ['meals', 'My Meals']].map(([key, label]) => `<button type="button" class="lee_lee_diabetes_timeline_edit" data-action="carb-search-shortcut" data-picker="${key}" aria-pressed="${activePicker === key}" aria-expanded="${activePicker === key}" aria-controls="lee-lee-carb-results">${label}</button>`).join('')}
      </div>
      <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost lee_lee_diabetes_carb_add_item_button" data-action="open-carb-calculator-item-editor">+ Add Manual Amount</button>
      <div class="lee_lee_diabetes_carb_library_list" id="lee-lee-carb-results" data-carb-library-list data-results-bounded="${!query.trim() && ['favorites', 'recent', 'meals'].includes(activePicker)}" tabindex="0" role="region" aria-label="Food and meal results">
        ${currentEditor?.carbCalculatorFoodEditorOpen ? `${foodLibraryError ? `<p class="lee_lee_diabetes_error" role="alert">${escapeHtml(foodLibraryError)}</p>` : ''}${renderFoodEditorPanel()}` : renderCarbCalculatorLibraryList(activePicker, query, rows)}
      </div>
    </div>`;
  }

  function renderCarbCalculatorLibraryList(activePicker, search, rows = []) {
    const query = String(search || '').trim();
    const collection = query ? '' : ['favorites', 'recent', 'meals'].includes(activePicker) ? activePicker : '';
    if (!query && !collection) return '';
    const results = searchCalculatorItems(foodLibrary, savedMeals, query, collection);
    const visible = collection ? results : results.slice(0, CARB_SEARCH_RESULT_LIMIT);
    const status = collection === 'meals' ? renderCarbCalculatorMealStatus() : '';
    if (collection === 'meals' && !visible.length) return `${status}<div class="lee_lee_diabetes_empty"><p>No saved meals on this device yet.</p><p>Create or edit meals in Foods → My Meals.</p></div>`;
    return status + (visible.length ? visible.map(({ type, item }) => type === 'food'
      ? renderCarbCalculatorFoodSearchResult(item, rows)
      : renderCarbCalculatorMealSearchResult(item, rows)).join('') + (results.length > visible.length ? '<p class="lee_lee_diabetes_help">More matches available. Refine your search.</p>' : '') : `<div class="lee_lee_diabetes_empty"><p>No foods or meals found${query ? ` for “${escapeHtml(query)}”` : ''}.</p><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="open-carb-food-editor">+ Add New Food</button></div>`);
  }

  function renderCarbCalculatorMealStatus(status = syncStatus) {
    // The library is local-first: sync never hides usable local meals.
    if (status.state === 'syncing') return '<p class="lee_lee_diabetes_help" role="status">Sync in progress. Showing meals saved on this device.</p>';
    if (status.lastError) return '<p class="lee_lee_diabetes_error" role="status">Sync is unavailable. Meals saved on this device are still available.</p>';
    return '';
  }

  function renderCarbCalculatorMealSearchResult(meal, rows = []) {
    const selected = rows.some(row => row.sourceType === 'meal' && row.mealId === meal.id);
    return `<div class="lee_lee_diabetes_carb_food_row">
      <button type="button" class="lee_lee_diabetes_carb_food_option" data-action="add-saved-meal-to-carb-calculator" data-id="${escapeHtml(meal.id)}" aria-label="Add meal ${escapeHtml(meal.name)} ${escapeHtml(formatCarbs(meal.totalCarbs))}${selected ? ' again (+1 saved amount)' : ''}">
        <span><small class="lee_lee_diabetes_carb_result_type">MEAL · My Meals</small><strong>${escapeHtml(meal.name)}</strong><small>${renderCarbGrams(formatCarbAmount(meal.totalCarbs))} per saved amount</small></span>
        <span class="lee_lee_diabetes_carb_pick_state" aria-hidden="true">${selected ? '✓' : '+'}</span>
      </button>
    </div>`;
  }

  function hasReusableFoodSelection(rows = []) {
    return rows.some((row) => ['food', 'meal'].includes(row.sourceType) && isCarbCalculatorRowStarted(row));
  }

  function isFoodSelectedInCarbCalculator(foodId, rows = []) {
    return rows.some((row) => row.sourceType === 'food' && row.foodId === foodId && isCarbCalculatorRowStarted(row));
  }

  function renderCarbCalculatorFoodSearchResult(food, rows = [], options = {}) {
    const selected = isFoodSelectedInCarbCalculator(food.id, rows);
    const actionLabel = selected ? 'Selected' : 'Add';
    return `
      <div class="lee_lee_diabetes_carb_food_row${options.showFavoriteToggle === false ? ' lee_lee_diabetes_carb_food_row--picker' : ''}">
        <button type="button" class="lee_lee_diabetes_carb_food_option" data-action="add-food-to-carb-calculator" data-id="${escapeHtml(food.id)}" aria-label="${escapeHtml(`${actionLabel} ${food.name} ${formatCarbs(food.carbs)}`)}">
          <span><small class="lee_lee_diabetes_carb_result_type">FOOD · ${food.sourceType === 'user' ? 'My Foods' : 'Reference'}</small><strong>${food.emoji ? `<span class="lee_lee_diabetes_food_emoji" aria-hidden="true">${escapeHtml(food.emoji)}</span>` : ''}${escapeHtml(food.name)}</strong><small>${[food.brand ? escapeHtml(food.brand) : '', food.servingLabel ? escapeHtml(food.servingLabel) : '', renderCarbs(food.carbs)].filter(Boolean).join(' · ')}</small></span>
          <span class="lee_lee_diabetes_carb_pick_state" aria-hidden="true">${selected ? '✓' : '+'}</span>
        </button>
        ${options.showFavoriteToggle === false ? '' : `<button type="button" class="lee_lee_diabetes_icon_button" data-action="toggle-food-favorite" data-id="${escapeHtml(food.id)}" aria-label="${food.favorite ? 'Remove favorite' : 'Mark favorite'}">${food.favorite ? '★' : '☆'}</button>`}
      </div>
    `;
  }

  function renderFoodEditorPanel(food = {}) {
    const draft = food && Object.keys(food).length ? food : (currentEditor?.carbCalculatorFoodDraft || {});
    return `
      <section class="lee_lee_diabetes_carb_editor_panel" aria-labelledby="lee-lee-carb-food-editor-title">
        <h3 id="lee-lee-carb-food-editor-title">Add New Food</h3>
        <label class="lee_lee_diabetes_field">Food Name<input class="lee_lee_diabetes_input" name="foodName" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(draft.name || '')}" required></label>
        <label class="lee_lee_diabetes_field">Emoji<input class="lee_lee_diabetes_input" name="foodEmoji" type="text" maxlength="16" autocomplete="off" value="${escapeHtml(draft.emoji || '')}"></label>
        <label class="lee_lee_diabetes_field">Carbs<input class="lee_lee_diabetes_input" name="foodCarbs" type="number" inputmode="decimal" min="0" step="0.1" autocomplete="off" value="${escapeHtml(draft.carbs ?? '')}" required></label>
        <label class="lee_lee_diabetes_field">Serving Label<input class="lee_lee_diabetes_input" name="foodServingLabel" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(draft.servingLabel || '')}"></label>
        <label class="lee_lee_diabetes_field">Brand / Notes<input class="lee_lee_diabetes_input" name="foodBrand" type="text" maxlength="80" autocomplete="off" value="${escapeHtml(draft.brand || '')}"></label>
        <label class="lee_lee_diabetes_checkline"><input type="checkbox" name="foodFavorite" ${draft.favorite ? 'checked' : ''}><span>Favorite</span></label>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--stacked">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="save-carb-food-editor">Save Food</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-carb-food-editor">Cancel</button>
        </div>
      </section>
    `;
  }

  function focusSavedMealNameField(root) {
    root.querySelector('[name="savedMealName"]')?.focus({ preventScroll: true });
  }

  function applySavedMealPanelFocus(root) {
    const panel = root.querySelector('.lee_lee_diabetes_carb_meal_panel');
    if (!panel) { focusSavedMealNameField(root); return; }
    const calculator = panel.closest('[data-carb-calculator]');
    calculator?.classList.add('lee_lee_diabetes_carb_calculator--meal-editor-open');
    let region = panel;
    while (region && region !== calculator) {
      [...region.parentElement.children].forEach(element => { if (element !== region) element.inert = true; });
      region = region.parentElement;
    }
    focusSavedMealNameField(root);
  }

  function renderSavedMealEditorPanel(rows = []) {
    const total = calculateCarbCalculatorMealTotal(rows);
    return `
      <section class="lee_lee_diabetes_carb_editor_panel lee_lee_diabetes_carb_meal_panel" aria-labelledby="lee-lee-carb-meal-editor-title">
        <h3 id="lee-lee-carb-meal-editor-title">Save as My Meal</h3>
        ${foodLibraryError ? `<p class="lee_lee_diabetes_error" role="alert">${escapeHtml(foodLibraryError)}</p>` : ''}
        <label class="lee_lee_diabetes_field">Meal Name<input class="lee_lee_diabetes_input" name="savedMealName" type="text" autofocus maxlength="80" autocomplete="off" value="${escapeHtml(currentEditor?.carbCalculatorMealNameDraft || '')}" required></label>
        <p class="lee_lee_diabetes_help">${renderCarbs(total)}</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--stacked">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel-carb-meal-editor">Cancel</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="save-carb-meal-editor">Save My Meal</button>
        </div>
      </section>
    `;
  }

  function renderCarbCalculatorRow(row) {
    const item = normalizeCarbCalculatorRow(row);
    const rowTotal = calculateCarbCalculatorRowTotal(item);
    const itemName = item.name || (item.sourceType === 'food' ? 'Food item' : 'Manual Amount');
    const removeLabel = `Remove ${itemName}`;
    const editLabel = `Edit ${itemName}`;
    const sourceParts = [item.servingLabel, item.brand, item.sourceNameSnapshot, `${formatCarbAmount(item.carbs || 0)} g per ${item.sourceType === 'meal' ? 'saved amount' : 'serving'}`].filter(Boolean);
    return `
      <div class="lee_lee_diabetes_carb_calc_row" data-carb-calculator-row data-carb-row-id="${escapeHtml(item.id)}">
        <span class="lee_lee_diabetes_carb_calc_qty lee_lee_diabetes_numeric">${escapeHtml(item.qty)}</span>
        <div class="lee_lee_diabetes_carb_calc_item">
          <span class="lee_lee_diabetes_carb_calc_item_line">
            ${item.emoji ? `<span class="lee_lee_diabetes_food_emoji" aria-hidden="true">${escapeHtml(item.emoji)}</span>` : ''}
            <span class="lee_lee_diabetes_carb_calc_item_name">${escapeHtml(itemName)}</span>
          </span>
          ${sourceParts.length ? `<small>${sourceParts.map(escapeHtml).join(' · ')}</small>` : ''}
        </div>
        <span class="lee_lee_diabetes_carb_calc_operator" aria-hidden="true">@</span>
        <span class="lee_lee_diabetes_carb_calc_carbs">${renderCarbGrams(formatCarbAmount(item.carbs || 0))}</span>
        <output class="lee_lee_diabetes_carb_calc_row_total" aria-label="Calculated row total">${rowTotal == null ? '—' : renderCarbGrams(formatCarbAmount(rowTotal))}</output>
        <div class="lee_lee_diabetes_carb_calc_actions">
          <button type="button" class="lee_lee_diabetes_icon_button" data-action="edit-carb-calculator-row" data-carb-row-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(editLabel)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button type="button" class="lee_lee_diabetes_icon_button lee_lee_diabetes_icon_button--danger" data-action="remove-carb-calculator-row" data-carb-row-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(removeLabel)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>
          </button>
        </div>
        <div class="lee_lee_diabetes_carb_quantity_controls" role="group" aria-label="Quantity for ${escapeHtml(itemName)}">
          <button type="button" class="lee_lee_diabetes_icon_button" data-action="decrease-carb-calculator-quantity" data-carb-row-id="${escapeHtml(item.id)}" aria-label="Decrease quantity for ${escapeHtml(itemName)}" ${Number(item.qty) <= 1 ? 'disabled' : ''}>−</button>
          <output class="lee_lee_diabetes_numeric" aria-label="Quantity">${escapeHtml(item.qty)}</output>
          <button type="button" class="lee_lee_diabetes_icon_button" data-action="increase-carb-calculator-quantity" data-carb-row-id="${escapeHtml(item.id)}" aria-label="Increase quantity for ${escapeHtml(itemName)}" ${Number(item.qty) >= CARB_CALCULATOR_MAX_QTY ? 'disabled' : ''}>+</button>
        </div>
      </div>
    `;
  }

  function renderCarbCalculatorItemEditor(mode) {
    const draft = normalizeCarbCalculatorRow(currentEditor?.carbCalculatorItemDraft || createBlankCarbCalculatorRow());
    return `
      <div class="lee_lee_diabetes_carb_item_editor" data-carb-item-editor data-preserve-document-scroll-on-viewport-pan>
          <label class="lee_lee_diabetes_field">
            ${draft.sourceType === 'meal' ? 'Carbs per saved amount' : 'Carbs per serving'}
            <span class="lee_lee_diabetes_unit_input">
              <input class="lee_lee_diabetes_input lee_lee_diabetes_carb_calc_input lee_lee_diabetes_input--primed" name="carbItemCarbs" ${draft.sourceType === 'meal' ? 'readonly' : ''} type="number" inputmode="decimal" min="0" step="0.1" autocomplete="off" value="${escapeHtml(draft.carbs)}">
              <span>g</span>
            </span>
          </label>
          <div class="lee_lee_diabetes_carb_item_editor_secondary_fields">
            <label class="lee_lee_diabetes_field">
              Quantity
              <input class="lee_lee_diabetes_input lee_lee_diabetes_carb_calc_input" name="carbItemQty" type="text" inputmode="decimal" maxlength="5" autocomplete="off" value="${escapeHtml(draft.qty)}">
            </label>
            <label class="lee_lee_diabetes_field">
              Label (optional)
              <input class="lee_lee_diabetes_input" name="carbItemLabel" type="text" maxlength="80" autocomplete="off" placeholder="e.g. Orange" value="${escapeHtml(draft.name)}">
            </label>
          </div>
          <div class="lee_lee_diabetes_carb_calc_sum" aria-live="polite"><span>Total Carbs</span><strong data-carb-item-preview>${getCarbItemPreviewTotal(draft) == null ? '—' : `${formatCarbAmount(getCarbItemPreviewTotal(draft))} g`}</strong></div>
      </div>
    `;
  }

  function getCarbItemPreviewTotal({ qty, carbs }) {
    const amount = normalizeNumber(carbs);
    // Item saving normalizes per-unit carbs before multiplying quantity.
    return amount == null || amount < 0 || String(carbs ?? '').trim() === '' ? null
      : calculateCarbCalculatorRowTotal({ qty, carbs: formatCarbAmount(amount) });
  }

  function refreshCarbItemPreview(form) {
    const panel = form?.querySelector('[data-carb-item-editor]');
    if (!panel) return;
    const qty = panel.querySelector('[name="carbItemQty"]').value;
    const carbs = panel.querySelector('[name="carbItemCarbs"]').value;
    const total = getCarbItemPreviewTotal({ qty, carbs });
    panel.querySelector('[data-carb-item-preview]').textContent = total == null ? '—' : `${formatCarbAmount(total)} g`;
    const add = form.querySelector('[data-action="save-carb-calculator-item-editor"]');
    if (add) add.disabled = total == null;
  }

  function collectCarbCalculatorRowsFromForm(form) {
    if (!form?.querySelector('[name="carbCalcQty"]')) {
      return getCarbCalculatorRowsFromState();
    }
    const rows = [];
    form?.querySelectorAll('[name="carbCalcQty"]').forEach((qtyInput) => {
      const id = qtyInput.dataset.carbRowId || createId();
      const carbsInput = form.querySelector(`[name="carbCalcCarbs"]${getCarbRowSelector(id)}`);
      const sourceInput = form.querySelector(`[name="carbCalcSourceType"]${getCarbRowSelector(id)}`);
      const foodIdInput = form.querySelector(`[name="carbCalcFoodId"]${getCarbRowSelector(id)}`);
      const nameInput = form.querySelector(`[name="carbCalcName"]${getCarbRowSelector(id)}`);
      const emojiInput = form.querySelector(`[name="carbCalcEmoji"]${getCarbRowSelector(id)}`);
      const servingInput = form.querySelector(`[name="carbCalcServingLabel"]${getCarbRowSelector(id)}`);
      const brandInput = form.querySelector(`[name="carbCalcBrand"]${getCarbRowSelector(id)}`);
      const sourceTypeInput = form.querySelector(`[name="carbCalcSourceTypeSnapshot"]${getCarbRowSelector(id)}`);
      const sourceNameInput = form.querySelector(`[name="carbCalcSourceNameSnapshot"]${getCarbRowSelector(id)}`);
      rows.push(normalizeCarbCalculatorRow({
        id,
        sourceType: sourceInput?.value || 'manual',
        foodId: foodIdInput?.value || '',
        name: nameInput?.value || '',
        emoji: emojiInput?.value || '',
        servingLabel: servingInput?.value || '',
        brand: brandInput?.value || '',
        sourceTypeSnapshot: sourceTypeInput?.value || '',
        sourceNameSnapshot: sourceNameInput?.value || '',
        qty: qtyInput.value,
        carbs: carbsInput?.value ?? '',
      }));
    });
    return normalizeCarbCalculatorRows(rows);
  }

  function collectEditableCarbCalculatorRowsFromForm(form, preserveRowId = '') {
    if (!form?.querySelector('[name="carbCalcQty"]')) {
      return normalizeCarbCalculatorRowsForEditing(currentEditor?.carbCalculatorRows || [], preserveRowId);
    }
    const rows = [];
    form?.querySelectorAll('[name="carbCalcQty"]').forEach((qtyInput) => {
      const id = qtyInput.dataset.carbRowId || createId();
      const carbsInput = form.querySelector(`[name="carbCalcCarbs"]${getCarbRowSelector(id)}`);
      const sourceInput = form.querySelector(`[name="carbCalcSourceType"]${getCarbRowSelector(id)}`);
      const foodIdInput = form.querySelector(`[name="carbCalcFoodId"]${getCarbRowSelector(id)}`);
      const nameInput = form.querySelector(`[name="carbCalcName"]${getCarbRowSelector(id)}`);
      const emojiInput = form.querySelector(`[name="carbCalcEmoji"]${getCarbRowSelector(id)}`);
      const servingInput = form.querySelector(`[name="carbCalcServingLabel"]${getCarbRowSelector(id)}`);
      const brandInput = form.querySelector(`[name="carbCalcBrand"]${getCarbRowSelector(id)}`);
      const sourceTypeInput = form.querySelector(`[name="carbCalcSourceTypeSnapshot"]${getCarbRowSelector(id)}`);
      const sourceNameInput = form.querySelector(`[name="carbCalcSourceNameSnapshot"]${getCarbRowSelector(id)}`);
      rows.push(normalizeCarbCalculatorRow({
        id,
        sourceType: sourceInput?.value || 'manual',
        foodId: foodIdInput?.value || '',
        name: nameInput?.value || '',
        emoji: emojiInput?.value || '',
        servingLabel: servingInput?.value || '',
        brand: brandInput?.value || '',
        sourceTypeSnapshot: sourceTypeInput?.value || '',
        sourceNameSnapshot: sourceNameInput?.value || '',
        qty: qtyInput.value,
        carbs: carbsInput?.value ?? '',
      }));
    });
    return normalizeCarbCalculatorRowsForEditing(rows, preserveRowId);
  }

  function collectFoodItemsFromForm(form = null) {
    const components = currentEditor?.mealComponents || buildMealComponentsFromCarbCalculatorRows(currentEditor?.carbCalculatorRows || []);
    return components
      .filter((component) => component.componentType === 'food')
      .map((component) => normalizeFoodItem({
        id: component.id,
        name: component.nameSnapshot,
        emoji: component.emojiSnapshot,
        inputMode: 'direct',
        directCarbs: component.carbTotal,
        calculatedCarbs: component.carbTotal,
        savedFoodId: component.foodId,
      }))
      .filter(Boolean);
  }

  function captureCarbCalculatorFocus(root) {
    const activeElement = document.activeElement;
    const calculator = activeElement?.closest?.('[data-carb-calculator]');
    if (!calculator || activeElement.matches('[data-carb-library-view]')) return null;

    const identity = {};
    for (const key of ['action', 'id', 'carbRowId', 'name']) {
      const value = activeElement.dataset?.[key] || activeElement.getAttribute?.(key === 'name' ? 'name' : `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`);
      if (value) identity[key] = value;
    }
    if (!Object.keys(identity).length || !root.contains(activeElement)) return null;
    return identity;
  }

  function restoreCarbCalculatorFocus(root, identity) {
    if (!identity || currentEditor?.carbCalculatorOpen !== true) return false;
    const calculator = root.querySelector('[data-carb-calculator]');
    if (!calculator) return false;
    const candidates = calculator.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
    const target = [...candidates].find((candidate) => {
      if (candidate.matches('[data-carb-library-view]')) return false;
      return Object.entries(identity).every(([key, value]) => {
        const candidateValue = key === 'name' ? candidate.getAttribute('name') : candidate.dataset?.[key];
        return candidateValue === value;
      });
    });
    if (!target) return false;
    target.focus({ preventScroll: true });
    window.LandosWorldModalUtils?.ensureFocusedElementVisible?.(
      target,
      14,
      target.closest?.('[data-modal-scroll-container]'),
    );
    return true;
  }

  function renderEditor(options) {
    if (options.mode === 'standalone-calculator') return renderStandaloneCarbCalculator(options);
    const root = getRoot();
    if (!root) return;
    const previousEditor = currentEditor;
    const previousCarbCalculatorFocus = captureCarbCalculatorFocus(root);
    const record = options.record || {};
    if (isLowGlucoseRecord(record) && record.id && options.mode !== 'low-glucose-recheck' && !isSupportedLowGlucoseEpisode(record.lowGlucoseEpisode)) {
      renderTrackerScreen(root, '<section class="lee_lee_diabetes_editor"><h1>Low Glucose episode</h1><p role="status">This episode cannot be edited safely with this LLT version. Use the latest compatible version. Your saved episode is preserved.</p><button type="button" class="lee_lee_diabetes_button" data-action="today">Back to Today</button></section>');
      return;
    }
    const recordComponentRows = record.id && Array.isArray(record.mealComponents) && record.mealComponents.length
      ? carbRowsFromMealComponents(record.mealComponents)
      : [];
    const carbCalculatorRows = normalizeCarbCalculatorRows(options.carbCalculatorRows || (currentEditor?.mode === options.mode && currentEditor?.id === (record.id || null) ? currentEditor.carbCalculatorRows : null) || recordComponentRows || []);
    const sameEditorSession = previousEditor
      && previousEditor.mode === options.mode
      && previousEditor.id === (record.id || null);
    currentEditor = {
      mode: options.mode,
      lowGlucoseParent: options.lowGlucoseParent || (sameEditorSession ? previousEditor.lowGlucoseParent : null),
      lowGlucoseRoundId: options.lowGlucoseRoundId || (sameEditorSession ? previousEditor.lowGlucoseRoundId : null),
      id: record.id || null,
      eventType: normalizeEventType(record.eventType || options.eventType, record),
      type: record.type ?? options.type ?? '',
      // Form drafts describe the displayed values; rerenders must retain the saved
      // record that established this session's historical calculation authority.
      originalRecord: record.id
        ? (sameEditorSession ? previousEditor.originalRecord : JSON.parse(JSON.stringify(record)))
        : null,
      returnTo: options.returnTo || null,
      returnDateKey: options.returnDateKey || null,
      returnScrollY: Number.isFinite(options.returnScrollY)
        ? options.returnScrollY
        : (sameEditorSession && Number.isFinite(previousEditor.returnScrollY) ? previousEditor.returnScrollY : null),
      preserveDocumentScrollOnViewportPan: options.preserveDocumentScrollOnViewportPan === true
        || (sameEditorSession && previousEditor.preserveDocumentScrollOnViewportPan === true),
      carbCalculatorOpen: options.carbCalculatorOpen === true,
      carbCalculatorRows,
      mealComponents: Array.isArray(options.mealComponents)
        ? options.mealComponents
        : (Array.isArray(record.mealComponents) ? record.mealComponents.map(normalizeMealComponent).filter(Boolean) : []),
      carbCalculatorTab: options.carbCalculatorTab || (sameEditorSession ? previousEditor.carbCalculatorTab : null) || 'favorites',
      carbCalculatorPicker: options.carbCalculatorPicker ?? (sameEditorSession ? previousEditor.carbCalculatorPicker : null) ?? '',
      carbCalculatorPickerFocus: options.carbCalculatorPickerFocus || '',
      carbCalculatorSearch: options.carbCalculatorSearch ?? (sameEditorSession ? previousEditor.carbCalculatorSearch : null) ?? '',
      carbCalculatorItemEditorMode: options.carbCalculatorItemEditorMode || '',
      carbCalculatorItemEditId: options.carbCalculatorItemEditId || '',
      carbCalculatorItemDraft: options.carbCalculatorItemDraft || null,
      carbCalculatorFoodEditorOpen: options.carbCalculatorFoodEditorOpen === true,
      carbCalculatorFoodDraft: options.carbCalculatorFoodDraft !== undefined
        ? options.carbCalculatorFoodDraft
        : ((sameEditorSession ? previousEditor.carbCalculatorFoodDraft : null) || null),
      carbCalculatorMealEditorOpen: options.carbCalculatorMealEditorOpen === true,
      carbCalculatorMealId: options.carbCalculatorMealId !== undefined
        ? options.carbCalculatorMealId
        : ((sameEditorSession ? previousEditor.carbCalculatorMealId : '') || ''),
      carbCalculatorScrollSnapshot: options.carbCalculatorOpen === true
        ? (options.carbCalculatorScrollSnapshot || (sameEditorSession ? previousEditor.carbCalculatorScrollSnapshot : null) || null)
        : null,
      userEditedInsulin: options.userEditedInsulin === true || (sameEditorSession && previousEditor.userEditedInsulin === true),
      autofilledInsulinUnits: sameEditorSession ? previousEditor.autofilledInsulinUnits : null,
    };
    bindCarbCalculatorSession(currentEditor, sameEditorSession && previousEditor.calculatorSession?.context === 'entry'
      ? previousEditor.calculatorSession : createCarbCalculatorSession('entry'));
    const now = new Date();
    const recordTimestamp = record.recordTimestamp != null
      ? getRecordTimestamp(record)
      : now.getTime();
    const eventDate = record.date || getLocalDateKey(new Date(recordTimestamp));
    const eventTime = record.time || getLocalTimeKey(new Date(recordTimestamp));
    const eventConfig = getEventTypeConfig(currentEditor.eventType);
    const contextType = currentEditor.type;
    const lowGlucose = contextType === 'Low Glucose';
    const showCarbEntry = !contextType || eventConfig.fields.includes('carbs') || entryTypeUsesFoodCalculator(contextType, currentEditor.eventType);
    const showLegacyEventSelect = currentEditor.id && currentEditor.eventType !== 'check-insulin';
    const changedScreen = renderTrackerScreen(root, `
      ${currentEditor.carbCalculatorOpen ? renderCarbCalculatorPageTop(true) : ''}
      <form class="lee_lee_diabetes_editor${currentEditor.carbCalculatorOpen ? ' is-carb-calculator-open' : ''}" data-lee-lee-editor${currentEditor.preserveDocumentScrollOnViewportPan ? ' data-preserve-document-scroll-on-viewport-pan' : ''}>
        <div class="lee_lee_diabetes_editor_main" data-editor-main ${currentEditor.carbCalculatorOpen ? 'hidden inert aria-hidden="true"' : ''}>
          <h1 class="lee_lee_diabetes_editor_title" id="${currentEditor.carbCalculatorOpen ? 'lee-lee-entry-title' : 'lee-lee-diabetes-title'}">${escapeHtml(currentEditor.mode === 'low-glucose-recheck' ? 'Record Recheck' : currentEditor.id ? 'Edit Entry' : 'Log Entry')}</h1>
          ${showLegacyEventSelect ? renderEventTypeSelect(currentEditor.eventType) : `<input type="hidden" name="eventType" value="${escapeHtml(currentEditor.eventType)}">`}
          ${currentEditor.mode === 'low-glucose-recheck' ? '<input type="hidden" name="type" value="Low Glucose">' : renderTypeSelect(contextType)}
          <p class="lee_lee_diabetes_help lee_lee_diabetes_editor_error" data-editor-error role="alert" hidden>${escapeHtml(options.error || '')}</p>
          ${eventConfig.fields.includes('bloodSugar') ? `
            <label class="lee_lee_diabetes_field">
              Blood Sugar
              <input class="lee_lee_diabetes_input" name="bloodSugar" type="number" inputmode="numeric" min="0" step="1" autocomplete="off" value="${escapeHtml(record.bloodSugar ?? '')}">
            </label>
          ` : ''}
          ${showCarbEntry ? renderMealCarbsSection(record) : ''}
          ${eventConfig.fields.includes('activityDescription') ? `
            <label class="lee_lee_diabetes_field">
              Activity
              <input class="lee_lee_diabetes_input" name="activityDescription" type="text" maxlength="120" autocomplete="off" placeholder="Bike ride" value="${escapeHtml(record.activityDescription || '')}">
            </label>
            <label class="lee_lee_diabetes_field">
              Duration
              <input class="lee_lee_diabetes_input" name="activityDurationMinutes" type="number" inputmode="numeric" min="0" step="1" autocomplete="off" value="${escapeHtml(record.activityDurationMinutes ?? '')}">
            </label>
            <label class="lee_lee_diabetes_field">
              Intensity
              <select class="lee_lee_diabetes_select" name="activityIntensity">
                <option value="">Choose intensity</option>
                ${ACTIVITY_INTENSITY_OPTIONS.map((intensity) => `<option value="${escapeHtml(intensity)}" ${record.activityIntensity === intensity ? 'selected' : ''}>${escapeHtml(intensity)}</option>`).join('')}
              </select>
            </label>
          ` : ''}
          <label class="lee_lee_diabetes_field">
            Date
            <input class="lee_lee_diabetes_input" name="date" type="date" required value="${escapeHtml(eventDate)}">
          </label>
          <label class="lee_lee_diabetes_field">
            Time
            <input class="lee_lee_diabetes_input" name="time" type="time" required value="${escapeHtml(eventTime)}">
          </label>
          <div data-dose-helper aria-live="polite"></div>
              ${!lowGlucose && eventConfig.fields.includes('insulinUnits') ? `
            <label class="lee_lee_diabetes_field">
              <span data-insulin-label>${entryTypeUsesDoseGuidance(contextType) ? 'Insulin Actually Given' : 'Insulin'}</span>
              <input class="lee_lee_diabetes_input" name="insulinUnits" type="number" inputmode="decimal" min="0" step="${escapeHtml(getDoseIncrementUnits(getCurrentPlan()))}" autocomplete="off" value="${escapeHtml(record.administeredInsulinUnits ?? record.insulinUnits ?? '')}">
            </label>
          ` : ''}
          ${eventConfig.fields.includes('notes') ? `
            <label class="lee_lee_diabetes_field">
              Notes
              <textarea class="lee_lee_diabetes_textarea" name="notes" rows="4">${escapeHtml(record.notes || '')}</textarea>
            </label>
          ` : ''}
          <div class="lee_lee_diabetes_actions">
            <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel">Cancel</button>
            <button type="submit" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-save-record>Save</button>
          </div>
        </div>
        ${showCarbEntry && currentEditor.carbCalculatorOpen ? renderCarbCalculator(currentEditor.carbCalculatorRows) : ''}
      </form>
    `);
    updateEditorState(root.querySelector('[data-lee-lee-editor]'));
    if (options.error) {
      showEditorError(root.querySelector('[data-lee-lee-editor]'), options.error);
    }
    if (options.startAtTopBeforeFocus === true) {
      // The editor shares document scrolling with Today; establish its own starting position
      // before the initial focus can trigger native or shared focus-visibility scrolling.
      root.getBoundingClientRect();
      window.scrollTo?.(0, 0);
    }
    const focusTarget = (selector) => {
      const applyFocus = () => {
        const target = root.querySelector(selector);
        if (!target) return;
        if (target.matches('[data-carb-library-view]')) return;
        const activeElement = document.activeElement;
        if (currentEditor.carbCalculatorOpen && activeElement?.closest?.('[data-carb-calculator]') && activeElement !== target) {
          return;
        }
        target.focus({ preventScroll: options.preventFocusScroll === true });
        window.LandosWorldModalUtils?.ensureFocusedElementVisible?.(
          target,
          14,
          target.closest?.('[data-modal-scroll-container]'),
        );
        if (target.name === 'carbFoodSearch' && typeof target.setSelectionRange === 'function') {
          const end = String(target.value || '').length;
          target.setSelectionRange(end, end);
        }
      };
      applyFocus();
      requestAnimationFrame(applyFocus);
      window.setTimeout(applyFocus, 0);
    };
    if (currentEditor.carbCalculatorOpen && currentEditor.carbCalculatorMealEditorOpen) {
      applySavedMealPanelFocus(root);
    } else if (options.focusAction) {
      focusTarget(`[data-action="${options.focusAction}"]`);
    } else if (currentEditor.carbCalculatorOpen && currentEditor.carbCalculatorPickerFocus) {
      focusTarget(currentEditor.carbCalculatorPickerFocus);
      currentEditor.carbCalculatorPickerFocus = '';
    } else if (currentEditor.carbCalculatorOpen && currentEditor.carbCalculatorItemEditorMode && previousEditor?.carbCalculatorItemEditorMode) {
      // Not on the opening render: the item editor opens with the full page
      // visible (no keyboard) and its first field pre-highlighted instead.
      focusTarget('[name="carbItemCarbs"]');
    } else if (currentEditor.carbCalculatorOpen && currentEditor.carbCalculatorFoodEditorOpen) {
      focusTarget('[name="foodName"]');
    } else if (currentEditor.carbCalculatorOpen && (currentEditor.carbCalculatorPicker === 'search' || !previousEditor?.carbCalculatorOpen)) {
      focusTarget('[name="carbFoodSearch"]');
    } else if (currentEditor.carbCalculatorOpen && previousCarbCalculatorFocus) {
      restoreCarbCalculatorFocus(root, previousCarbCalculatorFocus);
    } else if (currentEditor.mode === 'low-glucose-recheck') {
      root.querySelector('[name="bloodSugar"]')?.focus({ preventScroll: options.startAtTopBeforeFocus === true });
    }
    if (!changedScreen && options.restoreScrollSnapshot) {
      restoreScrollSnapshot(options.restoreScrollSnapshot);
    }
  }

  function buildDraftFromEditor(form) {
    if (currentEditor?.calculatorSession?.context === 'standalone') return {};
    return {
      id: currentEditor?.id || '',
      ...(getEditorType(form) === 'Low Glucose' && currentEditor?.originalRecord?.lowGlucoseEpisode
        ? { lowGlucoseEpisode: currentEditor.originalRecord.lowGlucoseEpisode } : {}),
      eventType: normalizeEventType(form.elements.eventType?.value),
      type: form.elements.type?.value || '',
      bloodSugar: form.elements.bloodSugar?.value || '',
      foods: [],
      mealComponents: currentEditor?.mealComponents || [],
      mealCarbs: form.elements.mealCarbs?.value || '',
      mealDescription: '',
      activityDescription: form.elements.activityDescription?.value || '',
      activityDurationMinutes: form.elements.activityDurationMinutes?.value || '',
      activityIntensity: form.elements.activityIntensity?.value || '',
      administeredInsulinUnits: form.elements.insulinUnits?.value || '',
      insulinUnits: form.elements.insulinUnits?.value || '',
      notes: form.elements.notes?.value || '',
      date: form.elements.date?.value || '',
      time: form.elements.time?.value || '',
    };
  }

  function getEditorType(form) {
    const typeInput = form.elements.type;
    const eventType = getEditorEventType(form);
    const type = typeInput ? typeInput.value : currentEditor?.type;
    const options = eventType === 'check-insulin' ? CHECK_CONTEXT_TYPES : getContextOptionsForEventType(eventType);
    return options.includes(type) ? type : '';
  }

  function getEditorEventType(form) {
    return normalizeEventType(form.elements.eventType?.value || currentEditor?.eventType);
  }

  function getEditorRecordTimestamp(form) {
    return createLocalTimestamp(form.elements.date?.value, form.elements.time?.value);
  }

  function getEditorInsulinPlan(form, recordTimestamp) {
    const entryDateKey = String(form?.elements?.date?.value || '');
    const isCurrentCalendarDateEntry = entryDateKey === getLocalDateKey();
    if (isCurrentCalendarDateEntry) return getActiveInsulinPlan();
    return recordTimestamp ? getActiveInsulinPlan(recordTimestamp) : null;
  }

  function getDoseAffectingMealComponents(components = []) {
    return components.map(normalizeMealComponent).filter(Boolean).map(({ id, ...component }) => component);
  }

  function getEditorDoseAffectingSnapshot(form) {
    return {
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      bloodSugar: normalizeBloodSugar(form.elements.bloodSugar?.value),
      mealCarbs: normalizeNumber(form.elements.mealCarbs?.value),
      date: form.elements.date?.value || '',
      time: form.elements.time?.value || '',
      // Calculator rows are a separate draft until Use applies them to the entry.
      mealComponents: getDoseAffectingMealComponents(currentEditor?.mealComponents || []),
    };
  }

  function getRecordDoseAffectingSnapshot(record = {}) {
    return {
      eventType: normalizeEventType(record.eventType, record),
      type: normalizeRecordContext(record.type, record.eventType),
      bloodSugar: normalizeBloodSugar(record.bloodSugar),
      mealCarbs: normalizeNumber(record.mealCarbs ?? record.totalCarbs),
      date: record.date || getLocalDateKey(new Date(getRecordTimestamp(record))),
      time: record.time || getLocalTimeKey(new Date(getRecordTimestamp(record))),
      mealComponents: getDoseAffectingMealComponents(Array.isArray(record.mealComponents) ? record.mealComponents : []),
    };
  }

  function hasDoseAffectingEditorChanges(form, record = currentEditor?.originalRecord) {
    if (!form || !record) return false;
    const current = getEditorDoseAffectingSnapshot(form);
    const original = getRecordDoseAffectingSnapshot(record);
    return stableJson(current) !== stableJson(original);
  }

  function getHistoricalPlanForRecord(record) {
    const historicalPlan = record?.insulinPlanSnapshot;
    if (!historicalPlan || !getInsulinPlanCompleteness(historicalPlan).complete) return null;
    return historicalPlan;
  }

  function buildCalculationAuditState(record = {}) {
    return {
      doseCalculationStatus: record.doseCalculationStatus ?? null,
      administeredInsulinUnits: record.administeredInsulinUnits ?? null,
      insulinUnits: record.insulinUnits ?? null,
      suggestedBaseUnits: record.suggestedBaseUnits ?? null,
      suggestedCarbDoseUnits: record.suggestedCarbDoseUnits ?? null,
      rawCarbDose: record.rawCarbDose ?? null,
      rawAggregateDose: record.rawAggregateDose ?? null,
      roundedBaseDose: record.roundedBaseDose ?? null,
      suggestedCorrectionUnits: record.suggestedCorrectionUnits ?? null,
      suggestedTotalUnits: record.suggestedTotalUnits ?? null,
      bloodSugar: record.bloodSugar ?? null,
      mealCarbs: record.mealCarbs ?? null,
      totalCarbs: record.totalCarbs ?? null,
      type: record.type ?? null,
      eventType: record.eventType ?? null,
      temporaryEatingAdjustmentApplied: record.temporaryEatingAdjustmentApplied ?? null,
      temporaryEatingAdjustmentUnits: record.temporaryEatingAdjustmentUnits ?? null,
      insulinPlanId: record.insulinPlanId ?? null,
      insulinPlanSnapshot: record.insulinPlanSnapshot || null,
    };
  }

  function getEditorDoseResult(form) {
    const type = getEditorType(form);
    if (type === 'Low Glucose') return lowGlucoseDoseResult();
    const recordTimestamp = getEditorRecordTimestamp(form);
    const eventType = getEditorEventType(form);
    if (eventType !== 'check-insulin' || !entryTypeUsesDoseGuidance(type)) {
      return {
        status: 'manual',
        baseUnits: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        matchedRange: null,
        insulinPlanId: null,
        insulinPlanSnapshot: null,
        message: '',
      };
    }
    const existingRecord = currentEditor?.originalRecord;
    const doseAffectingEdit = Boolean(existingRecord && hasDoseAffectingEditorChanges(form, existingRecord));
    if (existingRecord && !doseAffectingEdit) {
      return {
        status: 'historical-preserved',
        baseUnits: existingRecord.suggestedBaseUnits ?? null,
        correctionUnits: existingRecord.suggestedCorrectionUnits ?? null,
        suggestedTotalUnits: existingRecord.suggestedTotalUnits ?? null,
        insulinPlanId: existingRecord.insulinPlanId || null,
        insulinPlanSnapshot: existingRecord.insulinPlanSnapshot || null,
        message: 'Original insulin calculation preserved. Change dose inputs to recalculate.',
      };
    }
    const historicalPlan = doseAffectingEdit ? getHistoricalPlanForRecord(existingRecord) : null;
    if (doseAffectingEdit && !historicalPlan) {
      return {
        status: 'historical-plan-unavailable',
        baseUnits: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        matchedRange: null,
        insulinPlanId: existingRecord?.insulinPlanId || null,
        insulinPlanSnapshot: existingRecord?.insulinPlanSnapshot || null,
        message: 'This historical entry cannot safely recalculate a suggested dose because the insulin plan used for the entry is unavailable.',
      };
    }
    const currentPlan = getActiveInsulinPlan();
    const currentVerification = getInsulinPlanVerification({ localPlan: currentPlan });
    const selectedPlan = historicalPlan || getEditorInsulinPlan(form, recordTimestamp);
    // Development authority is separate from remote verification and applies only
    // to the complete plan actually selected for a new, isolated local entry.
    const localDevelopmentAuthority = !existingRecord && isLocalDeviceDevelopment()
      && selectedPlan && getInsulinPlanCompleteness(selectedPlan).complete;
    if (!existingRecord && !localDevelopmentAuthority && currentVerification.status !== INSULIN_PLAN_VERIFICATION_STATUSES.VERIFIED) {
      return {
        status: 'insulin-plan-unverified',
        baseUnits: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        matchedRange: null,
        insulinPlanId: currentPlan?.id || null,
        insulinPlanSnapshot: null,
        verificationStatus: currentVerification.status,
        verificationReasons: currentVerification.reasons,
        message: 'Insulin plan needs to be verified before calculating a suggested dose.',
      };
    }
    // Historical corrections use the snapshot captured with the event. The edited
    // timestamp only determines when the corrected event occurred; it never makes
    // the current active plan authoritative for an older record.
    const insulinPlan = selectedPlan;
    if (!insulinPlan) {
      return {
        status: 'unavailable',
        baseUnits: null,
        correctionUnits: null,
        suggestedTotalUnits: null,
        matchedRange: null,
        insulinPlanId: null,
        insulinPlanSnapshot: null,
        message: 'No insulin plan is configured for this date.',
      };
    }
    const result = calculateMealInsulinDose({
      bloodSugar: form.elements.bloodSugar?.value,
      entryType: type,
      insulinPlan,
      recordTimestamp,
      totalCarbs: form.elements.mealCarbs?.value || '',
    });
    return {
      ...result,
      calculationAuthority: localDevelopmentAuthority ? 'local-development' : null,
      insulinPlanSnapshot: result.insulinPlanId ? clonePlanSnapshot(insulinPlan) : null,
    };
  }

  function renderDoseHelperResult(result) {
    if (result.status === 'calculated') {
      const carbBreakdown = result.carbDoseUnits == null
        ? ''
        : `<div class="lee_lee_diabetes_dose_breakdown">Carb coverage: ${renderCarbs(result.totalCarbs)} ÷ ${renderNumeric(result.insulinCarbRatioGrams)} = ${renderDoseNumber(result.rawCarbDose)} units</div>`;
      const correctionBreakdown = result.correctionUnits == null
        ? ''
        : `<div class="lee_lee_diabetes_dose_breakdown">Correction: +${renderInsulin(result.correctionUnits)}</div>`;
      const roundingBreakdown = result.carbDoseUnits == null || result.roundedBaseDose == null
        ? ''
        : `<div class="lee_lee_diabetes_dose_breakdown">Rounded ${escapeHtml(getDoseRoundingLabel(result.doseRoundingMode))} ${renderDoseNumber(result.doseIncrementUnits)}-unit increment: ${renderInsulin(result.roundedBaseDose)}</div>`;
      const adjustmentIncludedNotice = result.temporaryEatingAdjustmentApplied === true
        ? `<div class="lee_lee_diabetes_dose_adjustment_note">Includes ${renderInsulin(result.temporaryEatingAdjustmentUnits)} temporary adjustment units</div>`
        : '';
      const temporaryAdjustmentBreakdown = result.temporaryEatingAdjustmentApplied === true
        ? `<div class="lee_lee_diabetes_dose_breakdown lee_lee_diabetes_dose_breakdown--adjustment">Temporary eating adjustment: +${renderInsulin(result.temporaryEatingAdjustmentUnits)}</div>`
        : '';
      const temporaryAdjustmentNotApplied = result.temporaryEatingAdjustmentMessage
        ? `<div class="lee_lee_diabetes_dose_breakdown">${escapeHtml(result.temporaryEatingAdjustmentMessage)}</div>`
        : '';
      const finalDoseBreakdown = result.carbDoseUnits != null
        ? `<div class="lee_lee_diabetes_dose_breakdown">Final suggested dose: ${renderInsulin(result.suggestedTotalUnits)} total</div>`
        : '';
      const minimumWarning = result.minimumDoseWarning
        ? `<p class="lee_lee_diabetes_dose_warning">${escapeHtml(result.minimumDoseWarning)}</p>`
        : '';
      const helperMessage = result.message && result.message !== result.minimumDoseWarning
        ? `<p>${escapeHtml(result.message)}</p>`
        : '';
      const legacyBreakdown = result.baseUnits != null && result.correctionUnits != null
        ? `<div class="lee_lee_diabetes_dose_breakdown">${renderInsulin(result.baseUnits)} base + ${renderInsulin(result.correctionUnits)} correction</div>`
        : '';
      const range = result.matchedRange
        ? `<div class="lee_lee_diabetes_dose_range">${renderRange(result.matchedRange)}</div>`
        : '';
      return `
        <section class="lee_lee_diabetes_dose_card" aria-label="Suggested insulin">
          <div>
            <div class="lee_lee_diabetes_dose_label">Suggested dose</div>
            <div class="lee_lee_diabetes_dose_total">${renderInsulin(result.suggestedTotalUnits)} total</div>
            ${adjustmentIncludedNotice}
            ${carbBreakdown}
            ${correctionBreakdown}
            ${roundingBreakdown}
            ${temporaryAdjustmentBreakdown}
            ${temporaryAdjustmentNotApplied}
            ${finalDoseBreakdown}
            ${legacyBreakdown}
            ${range}
          </div>
          ${minimumWarning}
          ${helperMessage}
        </section>
      `;
    }
    if (result.status === 'outside-configured-range') {
      return `
        <section class="lee_lee_diabetes_dose_card lee_lee_diabetes_dose_card--notice" aria-label="Dose guidance unavailable">
          <div class="lee_lee_diabetes_dose_label">${escapeHtml(result.message)}</div>
          <p>Follow Lee-Lee’s clinician-provided high-glucose instructions or contact the diabetes care team.</p>
        </section>
      `;
    }
    if (result.status === 'unsupported-entry-type') {
      return `<p class="lee_lee_diabetes_help">${escapeHtml(result.message)}</p>`;
    }
    if (result.status === 'insulin-plan-unverified') {
      return `
        <section class="lee_lee_diabetes_dose_card lee_lee_diabetes_dose_card--notice lee_lee_diabetes_dose_card--verification-warning" aria-label="Suggested dose unavailable">
          <div class="lee_lee_diabetes_dose_label">⚠ Insulin plan needs to be verified before calculating a suggested dose.</div>
          <p>Open Settings → Sync Diagnostics → Insulin Plan Verification.</p>
          ${result.verificationReasons?.length ? `<p class="lee_lee_diabetes_help">${escapeHtml(result.verificationReasons[0])}</p>` : ''}
        </section>
      `;
    }
    return result.message ? `<p class="lee_lee_diabetes_help">${escapeHtml(result.message)}</p>` : '';
  }

  function updateDoseHelper(form) {
    if (!form) return null;
    const type = getEditorType(form);
    const label = form.querySelector('[data-insulin-label]');
    if (label) {
      label.textContent = entryTypeUsesDoseGuidance(type) ? 'Insulin Actually Given' : 'Insulin';
    }
    const helper = form.querySelector('[data-dose-helper]');
    const result = getEditorDoseResult(form);
    if (helper) {
      const episode = currentEditor?.lowGlucoseParent?.lowGlucoseEpisode || currentEditor?.originalRecord?.lowGlucoseEpisode;
      const snapshot = episode ? episode.thresholdSnapshot
        : (type === 'Low Glucose' ? resolveLowGlucoseThreshold(trackerData.settings, null, getEditorRecordTimestamp(form)) : null);
      const threshold = normalizeBloodSugar(snapshot?.lowMgDl);
      const glucose = normalizeBloodSugar(form.elements.bloodSugar?.value);
      const status = threshold > 0 ? `Episode threshold: ${threshold} mg/dL.${glucose > 0 ? ` This observation is ${glucose < threshold ? 'below' : 'at or above'} that threshold.` : ''}` : 'Episode threshold unavailable; recovery comparison is unavailable.';
      helper.innerHTML = type === 'Low Glucose' ? `<p class="lee_lee_diabetes_help">Insulin is not applicable. ${escapeHtml(status)}</p>` : renderDoseHelperResult(result);
    }
    const insulinInput = form.elements.insulinUnits;
    const userEditedInsulin = form.dataset.userEditedInsulin === 'true' || currentEditor?.userEditedInsulin === true;
    const currentInsulinValue = normalizeNumber(insulinInput?.value);
    const lastAutofilledInsulin = normalizeNumber(form.dataset.autofilledInsulinUnits ?? currentEditor?.autofilledInsulinUnits);
    const canAutofillInsulin = insulinInput
      && !currentEditor?.id
      && !userEditedInsulin
      && (
        insulinInput.value === ''
        || form.dataset.autofilledInsulin === 'true'
        || (lastAutofilledInsulin != null && currentInsulinValue === lastAutofilledInsulin)
      );
    if (
      result.status === 'calculated'
      && !result.minimumDoseWarning
      && canAutofillInsulin
    ) {
      insulinInput.value = String(result.suggestedTotalUnits);
      form.dataset.autofilledInsulin = 'true';
      form.dataset.autofilledInsulinUnits = String(result.suggestedTotalUnits);
      if (currentEditor) currentEditor.autofilledInsulinUnits = result.suggestedTotalUnits;
    }
    if (
      result.status !== 'calculated'
      && insulinInput
      && form.dataset.autofilledInsulin === 'true'
      && !userEditedInsulin
    ) {
      insulinInput.value = '';
      delete form.dataset.autofilledInsulin;
      delete form.dataset.autofilledInsulinUnits;
      if (currentEditor) currentEditor.autofilledInsulinUnits = null;
    }
    return result;
  }

  function invalidateOpenDoseGuidance() {
    if (currentEditor?.mode !== 'log-entry') return;
    const form = getRoot()?.querySelector('[data-lee-lee-editor]');
    if (!form) return;
    currentEditor.doseGuidanceInvalidatedAt = new Date().toISOString();
    updateDoseHelper(form);
  }

  function refreshCarbCalculator(form, preserveRowId = '') {
    const calculator = form?.querySelector('[data-carb-calculator]');
    if (!calculator) return;
    if (currentEditor?.carbCalculatorItemEditorMode) return;
    if (!calculator.querySelector('[name="carbCalcQty"]')) {
      currentEditor.carbCalculatorRows = getCarbCalculatorRowsFromState();
      return;
    }
    const activeElement = document.activeElement;
    const activeFieldName = activeElement?.name || pendingCarbCalculatorFocusFieldName || '';
    const activeRowId = activeElement?.dataset?.carbRowId || pendingCarbCalculatorFocusRowId || preserveRowId || '';
    const rows = collectEditableCarbCalculatorRowsFromForm(form, activeRowId);
    currentEditor.carbCalculatorRows = rows;
    const rowsContainer = calculator.querySelector('[data-carb-calculator-rows]');
    if (rowsContainer) {
      const rowIds = new Set(rows.map((row) => row.id));
      rowsContainer.querySelectorAll('[data-carb-calculator-row]').forEach((rowElement) => {
        if (!rowIds.has(rowElement.dataset.carbRowId)) rowElement.remove();
      });
      rows.forEach((row) => {
        let rowElement = rowsContainer.querySelector(`[data-carb-calculator-row]${getCarbRowSelector(row.id)}`);
        if (!rowElement) {
          rowsContainer.insertAdjacentHTML('beforeend', renderCarbCalculatorRow(row));
          rowElement = rowsContainer.querySelector(`[data-carb-calculator-row]${getCarbRowSelector(row.id)}`);
        }
        if (!rowElement) return;
        const rowTotal = calculateCarbCalculatorRowTotal(row);
        const qtyInput = rowElement.querySelector(`[name="carbCalcQty"]${getCarbRowSelector(row.id)}`);
        if (qtyInput && qtyInput.value !== row.qty) qtyInput.value = row.qty;
        const totalElement = rowElement.querySelector('.lee_lee_diabetes_carb_calc_row_total');
        if (totalElement) totalElement.innerHTML = rowTotal == null ? '—' : renderCarbGrams(formatCarbAmount(rowTotal));
        const removeSlot = rowElement.querySelector('.lee_lee_diabetes_carb_calc_remove_slot');
        if (removeSlot) {
          removeSlot.innerHTML = isCarbCalculatorRowStarted(row)
            ? `<button type="button" class="lee_lee_diabetes_icon_button lee_lee_diabetes_icon_button--danger" data-action="remove-carb-calculator-row" data-carb-row-id="${escapeHtml(row.id)}" aria-label="Remove row">×</button>`
            : '';
        }
      });
    }
    const mealTotal = calculateCarbCalculatorMealTotal(rows);
    const emptyElement = calculator.querySelector('[data-carb-calculator-empty]');
    if (emptyElement) {
      emptyElement.hidden = rows.some(isCarbCalculatorRowStarted);
    }
    const formattedTotal = formatCarbAmount(mealTotal);
    const totalElement = calculator.querySelector('[data-carb-calculator-total]');
    if (totalElement) totalElement.innerHTML = renderCarbGrams(formattedTotal);
    const useButton = calculator.querySelector('[data-action="use-carb-calculator-total"]');
    if (useButton) {
      useButton.textContent = `Use ${formattedTotal} g`;
      useButton.setAttribute('aria-label', `Use ${formattedTotal} grams`);
      useButton.disabled = !hasValidCarbCalculatorTotal(rows);
    }
    if (activeRowId && ['carbCalcQty', 'carbCalcCarbs'].includes(activeFieldName)) {
      const nextActiveInput = calculator.querySelector(`[name="${activeFieldName}"]${getCarbRowSelector(activeRowId)}`);
      if (nextActiveInput && document.activeElement !== nextActiveInput) {
        nextActiveInput.focus({ preventScroll: true });
      }
      if (document.activeElement === nextActiveInput) {
        pendingCarbCalculatorFocusRowId = '';
        pendingCarbCalculatorFocusFieldName = '';
      }
    }
  }

  function dismissCarbDiscoveryOutside(target) {
    if (!currentEditor?.carbCalculatorOpen || currentEditor.carbCalculatorFoodEditorOpen || currentEditor.carbCalculatorItemEditorMode
      || !['favorites', 'recent', 'meals'].includes(currentEditor.carbCalculatorPicker)
      || target?.closest?.('[data-carb-library-list], [data-carb-search-shortcuts]')) return;
    currentEditor.carbCalculatorPicker = '';
    refreshCarbCalculatorLibrarySearch(getLibraryRoot()?.querySelector('[data-lee-lee-editor]'));
  }

  function trackCarbDiscoveryMovement(event) {
    if (carbDiscoveryPointer?.id === event.pointerId && Math.hypot(event.clientX - carbDiscoveryPointer.x, event.clientY - carbDiscoveryPointer.y) > 8) {
      carbDiscoveryPointer.moved = true;
    }
  }

  function refreshCarbCalculatorLibrarySearch(form) {
    const calculator = form?.querySelector('[data-carb-calculator]');
    const input = calculator?.querySelector('[name="carbFoodSearch"]');
    const results = calculator?.querySelector('[data-carb-library-list]');
    if (!input || !results) return;
    currentEditor.carbCalculatorSearch = input.value;
    if (input.value.trim()) currentEditor.carbCalculatorPicker = 'search';
    else if (currentEditor.carbCalculatorPicker === 'search') currentEditor.carbCalculatorPicker = '';
    currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
    calculator.querySelector('[data-carb-search-shortcuts]').hidden = Boolean(input.value.trim());
    calculator.querySelectorAll('[data-carb-search-shortcuts] button').forEach(button => {
      const active = String(currentEditor.carbCalculatorPicker === button.dataset.picker);
      button.setAttribute('aria-pressed', active); button.setAttribute('aria-expanded', active);
    });
    results.dataset.resultsBounded = String(!input.value.trim() && ['favorites', 'recent', 'meals'].includes(currentEditor.carbCalculatorPicker));
    results.scrollTop = 0;
    results.innerHTML = renderCarbCalculatorLibraryList(currentEditor.carbCalculatorPicker, input.value, currentEditor.carbCalculatorRows);
  }

  function updateEditorState(form, options = {}) {
    if (currentEditor?.calculatorSession?.context === 'standalone') {
      refreshCarbCalculator(form, options.preserveCarbRowId || '');
      return;
    }
    showEditorError(form, '');
    refreshCarbCalculator(form, options.preserveCarbRowId || '');
    updateContextAvailability(form);
    if (!getEditorType(form)) form.querySelectorAll('input:not([type="hidden"]), textarea, select, [data-action="open-carb-calculator"]').forEach(control => {
      control.disabled = true;
    });
    updateDoseHelper(form);
    updateEditorSaveState(form);
  }

  function updateEditorSaveState(form) {
    if (!form) return;
    const saveButton = form.querySelector('[data-save-record]');
    if (!saveButton) return;
    const hasDate = Boolean(form.elements.date?.value);
    const hasTime = Boolean(form.elements.time?.value);
    const eventType = getEditorEventType(form);
    const type = getEditorType(form);
    const requiresCarbs = eventType === 'meal' || ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Snack'].includes(type);
    const hasMealCarbs = !requiresCarbs || normalizeNumber(form.elements.mealCarbs?.value) != null;
    saveButton.disabled = !(type && hasDate && hasTime && hasMealCarbs);
  }

  function removeCarbCalculatorRowFromTarget(target, root) {
    const form = target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]');
    const rowElement = target.closest('[data-carb-calculator-row]');
    const rowId = target.dataset.carbRowId || rowElement?.dataset.carbRowId || '';
    if (!form || !rowId) return false;
    currentEditor.carbCalculatorRows = getCarbCalculatorRowsFromState().filter((row) => row.id !== rowId);
    renderEditor({
      mode: currentEditor?.mode || 'log-entry',
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      record: buildDraftFromEditor(form),
      returnTo: currentEditor?.returnTo || null,
      returnDateKey: currentEditor?.returnDateKey || null,
      carbCalculatorOpen: true,
      carbCalculatorRows: currentEditor.carbCalculatorRows,
      mealComponents: currentEditor?.mealComponents || [],
      carbCalculatorPicker: currentEditor?.carbCalculatorPicker || '',
      carbCalculatorSearch: currentEditor?.carbCalculatorSearch || '',
      carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
      carbCalculatorPickerFocus: '[data-action="open-carb-calculator-item-editor"], [data-action="use-carb-calculator-total"]',
      preventFocusScroll: true,
    });
    return true;
  }

  function renderCarbCalculatorMainFromForm(form, options = {}) {
    renderEditor({
      mode: currentEditor?.mode || 'log-entry',
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      record: buildDraftFromEditor(form),
      returnTo: currentEditor?.returnTo || null,
      returnDateKey: currentEditor?.returnDateKey || null,
      carbCalculatorOpen: true,
      carbCalculatorRows: currentEditor?.carbCalculatorRows || [],
      mealComponents: currentEditor?.mealComponents || [],
      carbCalculatorTab: currentEditor?.carbCalculatorTab || 'favorites',
      carbCalculatorPicker: options.carbCalculatorPicker ?? currentEditor?.carbCalculatorPicker ?? '',
      carbCalculatorSearch: options.carbCalculatorSearch ?? currentEditor?.carbCalculatorSearch ?? '',
      carbCalculatorMealEditorOpen: options.carbCalculatorMealEditorOpen === true,
      carbCalculatorFoodEditorOpen: options.carbCalculatorFoodEditorOpen === true,
      carbCalculatorPickerFocus: options.focus || '',
      carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
      preventFocusScroll: true,
    });
  }

  function openCarbCalculatorItemEditor(form, rowId = '') {
    currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
    const existing = rowId ? currentEditor.carbCalculatorRows.find((row) => row.id === rowId) : null;
    currentEditor.carbCalculatorItemEditorMode = existing ? 'edit' : 'add';
    currentEditor.carbCalculatorItemEditId = existing?.id || '';
    currentEditor.carbCalculatorItemDraft = existing ? { ...existing } : createBlankCarbCalculatorRow();
    renderEditor({
      mode: currentEditor?.mode || 'log-entry',
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      record: buildDraftFromEditor(form),
      returnTo: currentEditor?.returnTo || null,
      returnDateKey: currentEditor?.returnDateKey || null,
      carbCalculatorOpen: true,
      carbCalculatorRows: currentEditor.carbCalculatorRows,
      carbCalculatorPicker: currentEditor.carbCalculatorPicker || '',
      carbCalculatorSearch: currentEditor.carbCalculatorSearch || '',
      mealComponents: currentEditor?.mealComponents || [],
      carbCalculatorItemEditorMode: currentEditor.carbCalculatorItemEditorMode,
      carbCalculatorItemEditId: currentEditor.carbCalculatorItemEditId,
      carbCalculatorItemDraft: currentEditor.carbCalculatorItemDraft,
      carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
      preventFocusScroll: true,
    });
  }

  function closeCarbCalculatorItemEditor(form) {
    currentEditor.carbCalculatorItemEditorMode = '';
    currentEditor.carbCalculatorItemEditId = '';
    currentEditor.carbCalculatorItemDraft = null;
    renderCarbCalculatorMainFromForm(form, { focus: '[data-action="open-carb-calculator-item-editor"]' });
  }

  function saveCarbCalculatorItemEditor(form) {
    const panel = form?.querySelector('[data-carb-item-editor]');
    if (!panel) return;
    const qtyInput = panel.querySelector('[name="carbItemQty"]');
    const qtyText = qtyInput?.value?.trim() || '';
    if (!isValidCarbCalculatorQuantity(qtyText)) {
      qtyInput?.setCustomValidity('Enter a quantity greater than 0 with up to two decimal places.');
      qtyInput?.reportValidity?.();
      return;
    }
    qtyInput?.setCustomValidity('');
    const carbsValue = normalizeNumber(panel.querySelector('[name="carbItemCarbs"]')?.value);
    if (carbsValue == null || carbsValue < 0) return;
    const label = sanitizeShortText(panel.querySelector('[name="carbItemLabel"]')?.value || '', 80);
    const editId = currentEditor?.carbCalculatorItemEditId || '';
    const existing = editId ? getCarbCalculatorRowsFromState().find((row) => row.id === editId) : null;
    const nextRow = normalizeCarbCalculatorRow({
      ...(existing || {}),
      id: existing?.id || createId(),
      sourceType: existing?.sourceType || 'manual',
      qty: qtyText,
      name: label || (existing?.sourceType === 'meal' ? existing.name : 'Manual Amount'),
      carbs: existing?.sourceType === 'meal' ? existing.carbs : formatCarbAmount(carbsValue),
    });
    currentEditor.carbCalculatorRows = existing
      ? getCarbCalculatorRowsFromState().map((row) => (row.id === existing.id ? nextRow : row))
      : [...getCarbCalculatorRowsFromState(), nextRow];
    currentEditor.carbCalculatorItemEditorMode = '';
    currentEditor.carbCalculatorItemEditId = '';
    currentEditor.carbCalculatorItemDraft = null;
    renderCarbCalculatorMainFromForm(form, { focus: `[data-action="edit-carb-calculator-row"]${getCarbRowSelector(nextRow.id)}` });
    showSuccessConfirmation(existing ? 'Item saved.' : 'Item added.');
  }

  function getScrollSnapshot() {
    const nextRecord = {
      x: window.scrollX || 0,
      y: window.scrollY || 0,
      viewportHeight: window.visualViewport?.height || window.innerHeight || 0,
    };
    return nextRecord;
  }

  function restoreScrollSnapshot(snapshot) {
    if (!snapshot) return;
    const sourceScreen = getTrackerScreenKey();
    const targetX = Number.isFinite(snapshot.x) ? snapshot.x : 0;
    const targetY = Number.isFinite(snapshot.y) ? snapshot.y : 0;
    const targetViewportHeight = Number.isFinite(snapshot.viewportHeight) ? snapshot.viewportHeight : 0;
    let attempts = 0;
    const apply = () => {
      if (getTrackerScreenKey() !== sourceScreen) return;
      window.scrollTo?.(targetX, targetY);
      attempts += 1;
      const currentViewportHeight = window.visualViewport?.height || window.innerHeight || 0;
      const viewportSettled = !targetViewportHeight || currentViewportHeight >= targetViewportHeight - 1;
      if (attempts < 2 || (!viewportSettled && attempts < 20)) {
        requestAnimationFrame(apply);
      }
    };
    apply();
  }

  function getCarbCalculatorViewportFrame() {
    const visualViewport = window.visualViewport;
    const viewportWidth = visualViewport?.width || window.innerWidth || document.documentElement.clientWidth || 0;
    const viewportHeight = visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 0;
    return {
      left: Math.max(0, visualViewport?.offsetLeft || 0),
      top: Math.max(0, visualViewport?.offsetTop || 0),
      width: Math.max(0, viewportWidth),
      height: Math.max(160, viewportHeight),
    };
  }

  function applyCarbCalculatorViewportFrame() {
    const layer = document.querySelector('[data-carb-calculator-layer]');
    if (!layer) return;
    const frame = getCarbCalculatorViewportFrame();
    const focusedField = layer.contains(document.activeElement) && document.activeElement?.matches?.('input, textarea');
    layer.dataset.keyboardOpen = String(Boolean(focusedField && (window.visualViewport?.scale || 1) === 1 && window.innerHeight - frame.height > 120));
    layer.style.setProperty('--lee-lee-carb-calc-viewport-left', `${frame.left}px`);
    layer.style.setProperty('--lee-lee-carb-calc-viewport-top', `${frame.top}px`);
    layer.style.setProperty('--lee-lee-carb-calc-viewport-width', `${frame.width}px`);
    layer.style.setProperty('--lee-lee-carb-calc-viewport-height', `${frame.height}px`);
  }

  function scheduleCarbCalculatorViewportFrame(event) {
    requestAnimationFrame(() => {
      applyCarbCalculatorViewportFrame();
      const input = document.activeElement;
      if (event?.type === 'resize' && input?.matches?.('input, textarea') && input.closest?.('[data-carb-calculator]')
        && !window.LandosWorldModalUtils?.hasUserScrollIntentFor?.(input)) {
        window.LandosWorldModalUtils?.ensureFocusedElementVisible?.(input, 14, input.closest('[data-modal-scroll-container]'));
      }
    });
  }

  function lockCarbCalculatorDocumentScroll(snapshot) {
    const lockedSnapshot = snapshot || getScrollSnapshot();
    if (!carbCalculatorScrollLock) {
      carbCalculatorScrollLock = {
        x: lockedSnapshot.x,
        y: lockedSnapshot.y,
        token: window.LandosWorldModalUtils?.lockBackgroundScroll?.('llt-carb-calculator') || null,
      };
    }
  }

  function unlockCarbCalculatorDocumentScroll() {
    const lock = carbCalculatorScrollLock;
    if (!lock) return null;
    if (lock.token) window.LandosWorldModalUtils?.unlockBackgroundScroll?.(lock.token);
    carbCalculatorScrollLock = null;
    const snapshot = { x: lock.x, y: lock.y, viewportHeight: window.visualViewport?.height || window.innerHeight || 0 };
    restoreScrollSnapshot(snapshot);
    return snapshot;
  }

  function attachCarbCalculatorViewportListeners() {
    if (carbCalculatorViewportListenerCleanup) return;
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener?.('resize', scheduleCarbCalculatorViewportFrame);
    visualViewport?.addEventListener?.('scroll', scheduleCarbCalculatorViewportFrame);
    window.addEventListener('resize', scheduleCarbCalculatorViewportFrame);
    carbCalculatorViewportListenerCleanup = () => {
      visualViewport?.removeEventListener?.('resize', scheduleCarbCalculatorViewportFrame);
      visualViewport?.removeEventListener?.('scroll', scheduleCarbCalculatorViewportFrame);
      window.removeEventListener('resize', scheduleCarbCalculatorViewportFrame);
      carbCalculatorViewportListenerCleanup = null;
    };
  }

  function enableCarbCalculatorModalViewport(snapshot) {
    lockCarbCalculatorDocumentScroll(snapshot);
    const layer = document.querySelector('[data-carb-calculator-layer]');
    if (layer instanceof HTMLDialogElement && !layer.open) {
      // The top layer uses viewport coordinates even inside a transformed/scrolled app.
      layer.addEventListener('cancel', event => {
        event.preventDefault();
        layer.querySelector('[data-action="close-carb-calculator"]')?.click();
      });
      layer.showModal();
    }
    attachCarbCalculatorViewportListeners();
    applyCarbCalculatorViewportFrame();
  }

  function disableCarbCalculatorModalViewport() {
    carbCalculatorViewportListenerCleanup?.();
    return unlockCarbCalculatorDocumentScroll();
  }

  function focusCarbCalculatorInputOnPointer(event) {
    if (currentEditor?.carbCalculatorOpen !== true) return;
    const eventTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
    const input = eventTarget?.closest?.('[data-carb-calculator] input, [data-carb-calculator] select, [data-carb-calculator] textarea');
    if (!input || document.activeElement === input) return;
    // Native selects receive focus from their own user activation. Retrying focus
    // after a native picker opens can make iOS reopen it after the selection.
    if (input.matches('select')) return;
    const shouldSelectValue = ['carbCalcQty', 'carbCalcCarbs', 'carbItemQty', 'carbItemCarbs'].includes(input.name || '');
    const focusInput = () => {
      input.focus({ preventScroll: true });
      if (shouldSelectValue && document.activeElement === input && typeof input.select === 'function') input.select();
      if (document.activeElement === input) {
        pendingCarbCalculatorFocusRowId = '';
        pendingCarbCalculatorFocusFieldName = '';
      }
    };
    pendingCarbCalculatorFocusRowId = input.dataset?.carbRowId || '';
    pendingCarbCalculatorFocusFieldName = input.name || '';
    focusInput();
    requestAnimationFrame(focusInput);
    window.setTimeout(focusInput, 0);
  }

  function closeCarbCalculator(root, target, { applyTotal = false } = {}) {
    const form = target?.closest?.('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]');
    const rows = collectCarbCalculatorRowsFromForm(form);
    if (currentEditor?.calculatorSession?.context === 'standalone') {
      if (applyTotal) return false;
      rememberStandaloneCarbCalculatorState();
      currentEditor.carbCalculatorRows = rows;
      disableCarbCalculatorModalViewport();
      if (isLimitedMode()) {
        renderFoodLibrary();
        return true;
      }
      currentEditor = { ...standaloneCalculatorReturnTo };
      renderCurrentTopLevelSection();
      getLibraryRoot()?.querySelector('[data-action="open-standalone-carb-calculator"]')?.focus({ preventScroll: true });
      return true;
    }
    if (currentEditor?.calculatorSession?.context !== 'entry') return false;
    if (applyTotal && !hasValidCarbCalculatorTotal(rows)) return false;
    const snapshot = currentEditor?.carbCalculatorScrollSnapshot || carbCalculatorScrollLock || getScrollSnapshot();
    const draft = buildDraftFromEditor(form);
    if (applyTotal) {
      const patch = window.LeeLeeCarbCalculator.entryPatch(carbCalculatorEngine, currentEditor.calculatorSession, rows, {
        formatAmount: formatCarbAmount,
        buildComponents: buildMealComponentsFromCarbCalculatorRows,
      });
      if (!patch) return false;
      Object.assign(draft, patch);
    }
    currentEditor.carbCalculatorRows = rows;
    if (applyTotal) currentEditor.mealComponents = draft.mealComponents;
    const unlockedSnapshot = disableCarbCalculatorModalViewport();
    renderEditor({
      mode: currentEditor?.mode || 'log-entry',
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      record: draft,
      returnTo: currentEditor?.returnTo || null,
      returnDateKey: currentEditor?.returnDateKey || null,
      carbCalculatorOpen: false,
      carbCalculatorRows: rows,
      mealComponents: draft.mealComponents,
      focusAction: 'open-carb-calculator',
      preventFocusScroll: true,
      restoreScrollSnapshot: unlockedSnapshot || snapshot,
    });
    return true;
  }

  function handleUseCarbCalculatorTotal(root, target) {
    return closeCarbCalculator(root, target, { applyTotal: true });
  }

  function finishCarbCalculatorAddition(form) {
    const input = form?.querySelector('[name="carbFoodSearch"]');
    currentEditor.carbCalculatorSearch = '';
    currentEditor.carbCalculatorPicker = '';
    if (input) { input.value = ''; input.blur(); }
    const active = document.activeElement;
    if (active && form?.contains(active)) active.blur();
    refreshCarbCalculatorSelection(form);
    refreshCarbCalculatorLibrarySearch(form);
  }

  function addFoodToCarbCalculator(form, foodId) {
    const now = Date.now();
    if (lastCarbCalculatorSelection.id === foodId && now - lastCarbCalculatorSelection.at < 350) return;
    lastCarbCalculatorSelection = { id: foodId, at: now };
    const food = foodLibrary.find((item) => item.id === foodId && !isLibraryItemDeleted(item));
    const row = carbRowFromFood(food);
    if (!row) return;
    currentEditor.carbCalculatorRows = mergeCarbCalculatorRows(collectCarbCalculatorRowsFromForm(form), [row]);
    finishCarbCalculatorAddition(form);
  }

  function addSavedMealToCarbCalculator(form, mealId) {
    const meal = activeSavedMeals(savedMeals).find(item => item.id === mealId);
    if (!meal) return;
    const key = `meal:${mealId}:${meal.totalCarbs}`;
    const now = Date.now();
    if (lastCarbCalculatorSelection.id === key && now - lastCarbCalculatorSelection.at < 350) return;
    lastCarbCalculatorSelection = { id: key, at: now };
    currentEditor.carbCalculatorRows = mergeCarbCalculatorRows(collectCarbCalculatorRowsFromForm(form), [carbRowFromSavedMeal(meal)]);
    finishCarbCalculatorAddition(form);
  }

  function saveFoodFromCarbCalculator(form) {
    const calculator = form?.querySelector('[data-carb-calculator]');
    const foodDraft = collectFoodLibraryEditorDraft(calculator?.querySelector('.lee_lee_diabetes_carb_editor_panel'));
    const result = saveFoodLibraryItem({
      ...foodDraft,
      sourceType: 'user',
    }, { addToCalculator: true });
    if (result.error) {
      foodLibraryError = result.error;
    } else {
      foodLibraryError = '';
      currentEditor.carbCalculatorFoodEditorOpen = false;
      currentEditor.carbCalculatorFoodDraft = null;
      showSuccessConfirmation('Food saved.');
    }
    renderEditor({
      mode: currentEditor?.mode || 'log-entry',
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      record: buildDraftFromEditor(form),
      returnTo: currentEditor?.returnTo || null,
      returnDateKey: currentEditor?.returnDateKey || null,
      carbCalculatorOpen: true,
      carbCalculatorRows: currentEditor.carbCalculatorRows,
      mealComponents: currentEditor?.mealComponents || [],
      carbCalculatorTab: currentEditor?.carbCalculatorTab || 'foods',
      carbCalculatorSearch: currentEditor?.carbCalculatorSearch || '',
      carbCalculatorPicker: currentEditor?.carbCalculatorPicker || 'foods',
      carbCalculatorFoodEditorOpen: currentEditor.carbCalculatorFoodEditorOpen,
      carbCalculatorFoodDraft: result.error ? { ...foodDraft, id: result.food?.id || foodDraft.id || '' } : null,
      carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
      preventFocusScroll: true,
    });
  }

  function saveMealFromCarbCalculator(form) {
    const rows = collectCarbCalculatorRowsFromForm(form);
    if (!hasValidCarbCalculatorTotal(rows)) return;
    const components = buildMealComponentsFromCarbCalculatorRows(rows);
    const calculator = form?.querySelector('[data-carb-calculator]');
    const result = saveSavedMeal({
      id: currentEditor.carbCalculatorMealId || undefined,
      name: calculator?.querySelector('[name="savedMealName"]')?.value || '',
      components,
    });
    if (result.error) {
      foodLibraryError = result.error;
      currentEditor.carbCalculatorMealId = result.meal?.id || '';
    }
    else {
      foodLibraryError = '';
      currentEditor.carbCalculatorMealEditorOpen = false;
      if (currentEditor.calculatorSession?.context === 'standalone') currentEditor.carbCalculatorMealNameDraft = '';
      currentEditor.carbCalculatorTab = 'meals';
      currentEditor.carbCalculatorSearch = result.meal.name;
      showSuccessConfirmation('Meal saved.');
    }
    renderEditor({
      mode: currentEditor?.mode || 'log-entry',
      eventType: getEditorEventType(form),
      type: getEditorType(form),
      record: buildDraftFromEditor(form),
      returnTo: currentEditor?.returnTo || null,
      returnDateKey: currentEditor?.returnDateKey || null,
      carbCalculatorOpen: true,
      carbCalculatorRows: rows,
      mealComponents: currentEditor?.mealComponents || [],
      carbCalculatorTab: currentEditor?.carbCalculatorTab || 'meals',
      carbCalculatorPicker: currentEditor?.carbCalculatorPicker || 'meals',
      carbCalculatorSearch: currentEditor?.carbCalculatorSearch || '',
      carbCalculatorMealEditorOpen: currentEditor.carbCalculatorMealEditorOpen,
      carbCalculatorMealId: result.error ? (currentEditor.carbCalculatorMealId || '') : '',
      carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
      preventFocusScroll: true,
      focusAction: result.error ? undefined : 'open-carb-meal-editor',
    });
  }

  // Context follows the TPC Location pattern: a collapsible panel whose
  // header shows the current choice, opening to a grid of tappable buttons.
  // The native iOS <select> picker took several taps to land a choice.
  // A hidden input named "type" carries the value so every existing
  // form.elements.type read keeps working, and tapping a button dispatches
  // the same bubbling change event the select used to fire. The panel starts
  // open while no context is chosen (picking one is the form's first job and
  // collapses it); editing starts closed on the saved context.
  function renderTypeSelect(selectedType) {
    const eventType = currentEditor?.eventType || DEFAULT_EVENT_TYPE;
    const optionStates = getContextOptionStates(eventType, selectedType).filter((option) => option.type);
    const selected = optionStates.find((option) => option.selected)?.type || '';
    const panelOpen = !selected;
    return `
      <div class="lee_lee_diabetes_field lee_lee_diabetes_context_field" data-context-field ${!currentEditor?.id && !selected ? 'data-context-pending' : ''}>
        <span id="lee-lee-context-label">${eventType === 'meal' ? 'Meal Context' : 'Context'}</span>
        <input type="hidden" name="type" value="${escapeHtml(selected)}">
        <div class="lee_lee_diabetes_context_box" data-context-box>
          <button type="button" class="lee_lee_diabetes_context_header" data-action="toggle-context-panel" aria-expanded="${panelOpen}" aria-controls="lee-lee-context-panel" aria-describedby="lee-lee-context-error">
            <span class="lee_lee_diabetes_context_header_text">
              <span class="lee_lee_diabetes_context_header_label" data-context-header-label>${escapeHtml(selected || 'Choose a context...')}</span>
              <span class="lee_lee_diabetes_context_hint" data-context-header-hint>${panelOpen ? 'Tap a context to use it' : 'Tap to choose a context'}</span>
            </span>
            <span class="lee_lee_diabetes_context_chevron${panelOpen ? ' is-open' : ''}" data-context-chevron aria-hidden="true">▾</span>
          </button>
          <div class="lee_lee_diabetes_context_panel" id="lee-lee-context-panel" data-context-panel ${panelOpen ? '' : 'hidden'}>
            <div class="lee_lee_diabetes_context_grid" data-context-grid role="group" aria-labelledby="lee-lee-context-label">
              ${optionStates.map((option) => renderContextButton(option)).join('')}
            </div>
          </div>
        </div>
        <span class="lee_lee_diabetes_help lee_lee_diabetes_editor_error" id="lee-lee-context-error" data-context-error role="alert" hidden></span>
      </div>
    `;
  }

  function renderContextButton(option) {
    return `<button type="button" class="lee_lee_diabetes_context_option${option.selected ? ' is-selected' : ''}" data-action="choose-context" data-context-type="${escapeHtml(option.type)}" aria-pressed="${option.selected}" ${option.disabled ? 'disabled' : ''}><span class="lee_lee_diabetes_context_option_label">${escapeHtml(option.type)}</span><span class="lee_lee_diabetes_context_hint" data-context-option-hint ${option.disabled ? '' : 'hidden'}>✔️</span></button>`;
  }

  function setContextPanelOpen(field, open) {
    const panel = field?.querySelector('[data-context-panel]');
    const header = field?.querySelector('[data-action="toggle-context-panel"]');
    if (!panel || !header) return;
    panel.hidden = !open;
    header.setAttribute('aria-expanded', String(open));
    field.querySelector('[data-context-chevron]')?.classList.toggle('is-open', open);
    const hint = field.querySelector('[data-context-header-hint]');
    if (hint) hint.textContent = open ? 'Tap a context to use it' : 'Tap to choose a context';
  }

  function getContextOptionStates(eventType, selectedType, form = null) {
    const normalizedEventType = normalizeEventType(eventType);
    const baseOptions = getContextOptionsForEventType(normalizedEventType);
    const options = currentEditor?.id && CHECK_CONTEXT_TYPES.includes(selectedType) && !baseOptions.includes(selectedType)
      ? [selectedType, ...baseOptions]
      : baseOptions;
    const dateKey = form?.elements.date?.value || '';
    const editingId = currentEditor?.id || null;
    // Availability can disable a choice, but must never choose a different context.
    const selected = options.includes(selectedType) ? selectedType : '';
    const loggedContexts = getLoggedSingleUseCheckContextsForDate(dateKey, editingId);
    return [...(editingId ? [] : [{ type: '', selected: !selected, disabled: true, label: 'Choose a context...' }]), ...options.map((type) => {
      const disabled = isContextUnavailableForCheckDate(type, normalizedEventType, loggedContexts);
      return {
        type,
        disabled,
        selected: type === selected,
        label: type,
      };
    })];
  }

  function isContextUnavailableForCheckDate(type, eventType, loggedContexts) {
    return eventType === 'check-insulin'
      && SINGLE_USE_CHECK_CONTEXT_TYPES.includes(type)
      && loggedContexts.has(type);
  }

  function getLoggedSingleUseCheckContextsForDate(dateKey, excludeRecordId = null) {
    const logged = new Set();
    if (!dateKey) return logged;
    activeRecords().forEach((record) => {
      if (excludeRecordId && record.id === excludeRecordId) return;
      if (normalizeEventType(record.eventType, record) !== 'check-insulin') return;
      const context = normalizeRecordContext(record.type, 'check-insulin');
      if (!SINGLE_USE_CHECK_CONTEXT_TYPES.includes(context)) return;
      if (getRecordEventDateKey(record) === dateKey) {
        logged.add(context);
      }
    });
    return logged;
  }

  function getDuplicateScheduledContextMessage(record) {
    if (normalizeEventType(record.eventType, record) !== 'check-insulin') return '';
    const context = normalizeRecordContext(record.type, 'check-insulin');
    if (!SINGLE_USE_CHECK_CONTEXT_TYPES.includes(context)) return '';
    const dateKey = getRecordEventDateKey(record);
    return getLoggedSingleUseCheckContextsForDate(dateKey, record.id).has(context)
      ? `${context} has already been logged for this date.`
      : '';
  }

  // Refresh the context buttons in place (disabled ✔️ states follow
  // the entry date). Never rebuilds the grid while its option set is unchanged,
  // so a tap in progress is never eaten by a DOM rewrite.
  function updateContextAvailability(form) {
    const typeInput = form?.elements.type;
    const grid = form?.querySelector('[data-context-grid]');
    if (!typeInput || !grid) return;
    const optionStates = getContextOptionStates(getEditorEventType(form), typeInput.value, form)
      .filter((option) => option.type);
    const buttons = [...grid.querySelectorAll('[data-action="choose-context"]')];
    if (buttons.length !== optionStates.length
      || buttons.some((button, index) => button.dataset.contextType !== optionStates[index].type)) {
      grid.innerHTML = optionStates.map((option) => renderContextButton(option)).join('');
    } else {
      optionStates.forEach((option, index) => {
        const button = buttons[index];
        button.disabled = option.disabled;
        button.setAttribute('aria-pressed', String(option.selected));
        button.classList.toggle('is-selected', option.selected);
        const hint = button.querySelector('[data-context-option-hint]');
        if (hint) hint.hidden = !option.disabled;
      });
    }
    const field = grid.closest('[data-context-field]');
    field?.toggleAttribute('data-context-pending', !currentEditor?.id && !typeInput.value);
    const headerLabel = field?.querySelector('[data-context-header-label]');
    if (headerLabel) headerLabel.textContent = typeInput.value || 'Choose a context...';
  }

  function showEditorError(form, message) {
    const error = form?.querySelector('[data-editor-error]');
    if (!error) return;
    error.textContent = message;
    error.hidden = !message;
  }

  function renderEventTypeSelect(selectedEventType) {
    return `
      <label class="lee_lee_diabetes_field">
        Event Type
        <select class="lee_lee_diabetes_select" name="eventType">
          ${EVENT_TYPE_DEFINITIONS.map(({ type, label }) => `<option value="${escapeHtml(type)}" ${type === selectedEventType ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
        </select>
      </label>
    `;
  }

  function renderEventTypePicker() {
    const root = getRoot();
    if (!root) return;
    currentEditor = { mode: 'event-picker' };
    renderTrackerScreen(root, `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Log Entry</h1>
        <div class="lee_lee_diabetes_event_grid">
          ${EVENT_TYPE_DEFINITIONS.map(({ type, label }) => `
            <button type="button" class="lee_lee_diabetes_event_option" data-action="choose-event-type" data-event-type="${escapeHtml(type)}">
              <span>${escapeHtml(label)}</span>
            </button>
          `).join('')}
        </div>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--single">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel">Cancel</button>
        </div>
      </section>
    `);
    root.querySelector('[data-action="choose-event-type"]')?.focus();
  }

  function openPrimaryEditor(type) {
    renderEditor({
      mode: 'primary',
      type,
      record: latestRecordForType(type) || { type: '' },
    });
  }

  function openExtraEditor() {
    openEventEditor('check-insulin');
  }

  function openNewLogEntryFromToday() {
    const eventType = 'check-insulin';
    openEventEditor(eventType, {}, {
      returnTo: 'today',
      returnScrollY: window.scrollY || 0,
      preserveDocumentScrollOnViewportPan: true,
      startAtTopBeforeFocus: true,
    });
  }

  function openLogEntryEditor() {
    openEventEditor('check-insulin');
  }

  function openEventEditor(eventType, draft = {}, navigationOptions = {}) {
    renderEditor({
      mode: 'log-entry',
      eventType,
      returnTo: navigationOptions.returnTo || null,
      returnScrollY: navigationOptions.returnScrollY,
      preserveDocumentScrollOnViewportPan: navigationOptions.preserveDocumentScrollOnViewportPan === true,
      startAtTopBeforeFocus: navigationOptions.startAtTopBeforeFocus === true,
      record: {
        eventType,
        type: '',
        ...draft,
      },
    });
  }

  function upsertRecord(record) {
    setPersistenceStatus('saving');
    const existingRecord = records.find((item) => item.id === record.id) || null;
    const saved = updateTrackerData((current) => {
      const nextRecords = [...current.records];
      const index = nextRecords.findIndex((item) => item.id === record.id);
      if (index >= 0) {
        nextRecords[index] = record;
      } else {
        nextRecords.push(record);
      }
      return {
        ...current,
        records: nextRecords,
      };
    });
    if (!isLowGlucoseRecord(record) || saved.ok === true) syncRepository?.queueUpsert(record, existingRecord);
    if (!isLowGlucoseRecord(record) || saved.ok === true) updateRecentFoodsFromComponents(record.mealComponents || []);
    return { ...saved, existingRecord };
  }

  function renderLowGlucoseCard(record, { interactive = true } = {}) {
    const derived = deriveLowGlucoseEpisode(record);
    const id = escapeHtml(record.id);
    if (!derived) return '<div><h3>Low Glucose</h3><p>Compatibility review required. Use the latest compatible LLT version. Episode data is preserved.</p></div>';
    const roundLine = (round, initial = false) => `<li><strong>${initial ? 'Initial observation' : 'Recheck'}</strong><div class="lee_lee_diabetes_low_timestamp">${renderRecordDateTime(round.recordTimestamp)}</div><p>${renderBloodSugar(round.bloodSugar)}${round.carbs == null ? '' : ` · Treatment ${renderCarbs(round.carbs)}`}</p>${round.notes ? `<p class="lee_lee_diabetes_timeline_notes">${escapeHtml(round.notes)}</p>` : ''}${(round.carbComponents || []).length ? `<p>${(round.carbComponents || []).map(component => escapeHtml(component.nameSnapshot || component.name || component.label || 'Recorded food')).join(', ')}</p>` : ''}${interactive && !initial ? `<button class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" type="button" data-action="low-edit-recheck" data-id="${id}" data-round-id="${escapeHtml(round.id)}">Edit Recheck</button>` : ''}</li>`;
    return `<div class="lee_lee_diabetes_low_episode" data-low-glucose-episode="${id}">
      <h3 class="lee_lee_diabetes_timeline_type">Low Glucose</h3><p class="lee_lee_diabetes_card_status">${escapeHtml(derived.status)}</p>
      <p class="lee_lee_diabetes_timeline_values">Initial ${renderBloodSugar(record.bloodSugar)} · Latest ${renderBloodSugar(derived.latest)}</p>
      <button type="button" class="lee_lee_diabetes_low_disclosure" data-action="low-toggle-details" aria-expanded="false" aria-controls="low-details-${id}"><span aria-hidden="true" data-low-chevron></span><span data-low-disclosure-label>More Details</span></button>
      <div id="low-details-${id}" class="lee_lee_diabetes_low_details" data-low-details hidden>
      <div class="lee_lee_diabetes_low_summary"><div>Lowest documented ${renderBloodSugar(derived.lowest)}</div><div>Total recorded treatment ${derived.totalCarbs == null ? 'not recorded' : renderCarbs(derived.totalCarbs)}</div><div>${derived.rounds.length} ${derived.rounds.length === 1 ? 'recheck' : 'rechecks'}</div></div>
      <p class="lee_lee_diabetes_help">${derived.threshold == null ? 'Episode threshold unavailable; recovery comparison is unavailable.' : `Episode threshold: ${derived.threshold} mg/dL.`}</p>
      ${derived.durationMinutes == null ? '' : `<p>Time to first documented recovery recheck: ${renderNumeric(String(Math.round(derived.durationMinutes)))} min. This does not measure the exact biological recovery time.</p>`}
      ${derived.suspiciousChronology ? '<p role="status">A recheck predates the initial observation. Review the recorded times.</p>' : ''}
      ${derived.invalidClosure ? '<p role="status">Recovery needs reconfirmation. Review the referenced recheck.</p>' : ''}
      ${record.lowGlucoseEpisode.pendingRecheck ? `<p>Pending recheck · ${renderRecordDateTime(record.lowGlucoseEpisode.pendingRecheck.dueAt)}</p>` : ''}
      <details><summary>Episode timeline</summary><ol>${roundLine({ ...record, carbs: record.mealCarbs, carbComponents: record.mealComponents }, true)}${derived.rounds.map(round => roundLine(round)).join('')}</ol></details>
      </div>
      ${interactive && derived.status === 'Open' ? `<div class="lee_lee_diabetes_actions lee_lee_diabetes_low_episode_actions"><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="low-record-recheck" data-id="${id}">Record Recheck</button>${derived.eligible.length ? `<button type="button" class="lee_lee_diabetes_button" data-action="low-confirm-recovery" data-id="${id}">Mark Episode Complete</button>` : `<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="low-offer-timer" data-id="${id}">Recheck Timer</button>`}<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="low-end-episode" data-id="${id}">End Without Confirmed Recovery</button></div>` : ''}
    </div>`;
  }

  function renderOpenLowGlucoseEpisodes() {
    const today = getLocalDateKey(new Date());
    const open = records.filter(record => !isRecordDeleted(record) && isLowGlucoseRecord(record)
      && getRecordEventDateKey(record) !== today && deriveLowGlucoseEpisode(record)?.status === 'Open');
    return open.length ? `<section aria-label="Open Low Glucose episodes"><h2 class="lee_lee_diabetes_section_title">Open Low Glucose Episodes</h2>${open.map(renderTimelineItem).join('')}</section>` : '';
  }

  function showLowGlucoseDialog(title, message, buttons, state = {}) {
    const root = getRoot();
    if (!root) return;
    root.querySelector('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
    currentEditor = { ...(currentEditor || {}), ...state };
    [...root.children].forEach(child => { child.inert = true; });
    root.insertAdjacentHTML('beforeend', `<div class="lee_lee_diabetes_pre_meal_timer_modal" data-low-dialog role="dialog" aria-modal="true" aria-labelledby="low-dialog-title"${message ? ' aria-describedby="low-dialog-message"' : ''}><div class="lee_lee_diabetes_pre_meal_timer_backdrop"></div><section class="lee_lee_diabetes_pre_meal_timer_panel lee_lee_diabetes_pre_meal_timer_panel--low"><h1 id="low-dialog-title">${escapeHtml(title)}</h1>${message ? `<p id="low-dialog-message" role="status">${escapeHtml(message)}</p>` : ''}<div class="lee_lee_diabetes_actions">${buttons}</div></section></div>`);
    root.querySelector('[data-low-dialog] button')?.focus();
  }

  function lowButton(action, label, id = '', variant = 'ghost') {
    return `<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--${variant}" data-action="${action}" data-id="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
  }

  function saveLowGlucoseEditor(form) {
    const existing = currentEditor?.originalRecord;
    if (currentEditor.mode !== 'low-glucose-recheck' && existing && !isSupportedLowGlucoseEpisode(existing.lowGlucoseEpisode)) {
      showEditorError(form, 'This episode requires a newer compatible LLT version.'); return;
    }
    const glucose = normalizeBloodSugar(form.elements.bloodSugar?.value);
    if (!(glucose > 0)) { showEditorError(form, 'Enter the observed Blood Sugar above zero.'); return; }
    const record = buildRecordFromForm(form);
    if (!record) return;
    if (currentEditor.mode === 'low-glucose-recheck') {
      const parent = currentEditor.lowGlucoseParent;
      const latest = records.find(item => item.id === parent?.id);
      if (!latest || isRecordDeleted(latest) || latest.version !== parent.version
        || JSON.stringify(latest.lowGlucoseEpisode) !== JSON.stringify(parent.lowGlucoseEpisode)) {
        showEditorError(form, 'This episode changed while you were editing. Your inputs are still here. Review the latest episode before saving this recheck.'); return;
      }
      const previous = parent.lowGlucoseEpisode.rechecks.find(round => round.id === currentEditor.lowGlucoseRoundId);
      const round = { ...(previous || {}), id: currentEditor.lowGlucoseRoundId, recordTimestamp: record.recordTimestamp,
        bloodSugar: glucose, carbs: record.mealCarbs, carbComponents: record.mealComponents, foods: record.foods,
        notes: record.notes, treatmentTimestamp: record.recordTimestamp,
        createdAt: previous?.createdAt || record.updatedAt, updatedAt: record.updatedAt,
        enteredBy: previous?.enteredBy || record.enteredBy, lastEditedBy: previous ? record.enteredBy : null };
      const next = updateLowGlucoseRound(parent, round);
      next.updatedAt = record.updatedAt;
      persistLowGlucoseRecord(next, form, true);
      return;
    }
    if (existing) {
      const latest = records.find(item => item.id === existing.id);
      if (latest && JSON.stringify(latest.lowGlucoseEpisode) !== JSON.stringify(existing.lowGlucoseEpisode)) {
        showEditorError(form, 'This episode changed while you were editing. Your inputs are still here. Review its latest rechecks before saving.'); return;
      }
      if (deriveLowGlucoseEpisode(record)?.invalidClosure) record.lowGlucoseEpisode = { ...record.lowGlucoseEpisode, closure: null };
      persistLowGlucoseRecord(record, form, false); return;
    }
    const threshold = record.lowGlucoseEpisode.thresholdSnapshot?.lowMgDl;
    if (threshold > 0 && glucose >= threshold) {
      showLowGlucoseDialog('Save Low Glucose episode?', `This glucose is at or above the current low threshold of ${threshold} mg/dL. Save this as a Low Glucose episode anyway?`, lowButton('low-confirm-initial', 'Save Episode') + lowButton('low-back-initial', 'Go Back'), { pendingLowGlucoseRecord: record });
      return;
    }
    persistLowGlucoseRecord(record, form, true);
  }

  function persistLowGlucoseRecord(record, form = null, offer = false) {
    const latest = records.find(item => item.id === record.id);
    if (latest && (latest.version !== record.version || latest.syncStatus === 'conflict')) {
      showEditorError(form, 'This episode changed. Review the latest version before saving.'); return false;
    }
    const previousData = trackerData;
    const saved = upsertRecord(record);
    if (saved.ok !== true) {
      trackerData = previousData; records = previousData.records; insulinPlans = previousData.insulinPlans;
      foodLibrary = previousData.foodLibrary; savedMeals = previousData.savedMeals;
      if (form) showEditorError(form, 'The episode could not be saved locally. Your inputs are still here; try again.');
      else showLowGlucoseDialog('Save needs attention', 'The episode could not be saved locally. The attempted change is retained; try again.', lowButton('low-retry-record', 'Try Again') + lowButton('low-done', 'Back to Today'), { pendingLowGlucoseRecord: record, offerLowGlucoseTimer: offer });
      return false;
    }
    renderAfterRecordChange(record);
    if (offer && deriveLowGlucoseEpisode(record)?.status === 'Open') {
      const derived = deriveLowGlucoseEpisode(record);
      if (derived.eligible.length) showLowGlucoseDialog('Recheck Saved', `This documented recheck is at or above the episode threshold of ${derived.threshold} mg/dL. The episode remains open until you explicitly confirm completion.`, lowButton('low-confirm-recovery', 'Mark Episode Complete', record.id) + lowButton('low-done', 'Continue Monitoring'));
      else renderLowGlucoseTimerOffer(record);
    }
    return true;
  }

  function openLowGlucoseRecheck(record, roundId = '') {
    if (!record || isRecordDeleted(record) || !deriveLowGlucoseEpisode(record)) return;
    const previous = record.lowGlucoseEpisode.rechecks.find(round => round.id === roundId);
    const id = previous?.id || createId();
    const timestamp = previous?.recordTimestamp || new Date().toISOString();
    renderEditor({ mode: 'low-glucose-recheck', lowGlucoseParent: JSON.parse(JSON.stringify(record)), lowGlucoseRoundId: id,
      returnTo: getCurrentTopLevelSection() === 'history' ? 'history' : 'today',
      record: { id, type: 'Low Glucose', eventType: 'check-insulin', recordTimestamp: timestamp,
        bloodSugar: previous?.bloodSugar ?? '', mealCarbs: previous?.carbs ?? '',
        mealComponents: previous?.carbComponents || [], notes: previous?.notes || '' } });
  }

  function renderLowGlucoseTimerOffer(record, error = '') {
    showLowGlucoseDialog('Episode Saved', error || 'Optional reminder to record another glucose observation.',
      lowButton('low-start-timer', 'Start 15-Min Recheck Timer', record.id) + lowButton('low-done', 'Done'),
      { mode: 'low-timer-offer', pendingTimerRecord: record });
  }

  function getPurposeAwareTimer() {
    const timer = window.LeeLeePreMealTimer?.normalize();
    if (timer?.purpose !== 'low-glucose-recheck') return timer;
    const record = records.find(item => item.id === timer.episodeId);
    if (!record || isRecordDeleted(record) || deriveLowGlucoseEpisode(record)?.status !== 'Open'
      || record.lowGlucoseEpisode.pendingRecheck?.id !== timer.scheduleId) {
      window.LeeLeePreMealTimer.dismiss(); return null;
    }
    return timer;
  }

  function startLowGlucoseTimer(record, replace = false) {
    window.LeeLeeDeadlineAlerts?.unlock?.();
    const service = window.LeeLeePreMealTimer;
    const latest = records.find(item => item.id === record?.id);
    if (!service || !latest || deriveLowGlucoseEpisode(latest)?.status !== 'Open') return;
    const current = getPurposeAwareTimer();
    if (current?.status === 'active' && !replace) {
      showLowGlucoseDialog('Timer Already Running', 'Keep the current timer or replace it with a 15-minute Low Glucose recheck timer?',
        lowButton('low-done', 'Keep Current Timer') + lowButton('low-replace-timer', 'Replace Timer', latest.id), { pendingTimerRecord: latest });
      return;
    }
    if (current?.purpose === 'low-glucose-recheck' && current.episodeId !== latest.id) {
      const oldRecord = records.find(item => item.id === current.episodeId);
      if (oldRecord && !persistLowGlucoseRecord({ ...oldRecord, lowGlucoseEpisode: { ...oldRecord.lowGlucoseEpisode, pendingRecheck: null } })) return;
    }
    const start = Date.now();
    const schedule = { id: createId(), sourceRoundId: deriveLowGlucoseEpisode(latest).rounds.at(-1)?.id || latest.id,
      startedAt: new Date(start).toISOString(), dueAt: new Date(start + 15 * 60000).toISOString() };
    const next = { ...latest, updatedAt: new Date().toISOString(), lowGlucoseEpisode: { ...latest.lowGlucoseEpisode, pendingRecheck: schedule } };
    if (!persistLowGlucoseRecord(next)) return;
    const timer = service.start({ purpose: 'low-glucose-recheck', episodeId: latest.id, scheduleId: schedule.id,
      startedAt: start, durationMinutes: 15, sourceEntryId: latest.id, sourceEntry: latest });
    if (timer) renderLowGlucoseTimerModal(timer);
    else renderLowGlucoseTimerOffer(next, 'The reminder schedule is saved, but the local timer could not start. You can record a recheck from the episode card.');
  }

  function renderLowGlucoseTimerModal(timer) {
    if (!timer || !getPurposeAwareTimer()) return;
    const completed = timer.status === 'completed';
    if (completed && !window.LeeLeePreMealTimer?.getTimer()?.completionPresented) {
      window.LeeLeeDeadlineAlerts?.chime?.();
      window.LeeLeePreMealTimer?.markCompletionPresented?.();
    }
    showLowGlucoseDialog(completed ? 'Recheck Glucose' : 'Low Glucose Recheck',
      completed ? 'The 15-minute reminder has finished. Record the actual glucose observation when available.' : '',
      (completed ? lowButton('low-timer-recheck', 'Record Recheck', timer.episodeId) : '') + lowButton('low-done', completed ? 'Later' : 'Back') + (!completed ? lowButton('low-stop-timer', 'Stop Timer', timer.episodeId, 'danger') : ''), { mode: 'low-timer', timer });
    const lowDialogRoot = getRoot();
    (lowDialogRoot?.querySelector('#low-dialog-message') || lowDialogRoot?.querySelector('[data-low-dialog] .lee_lee_diabetes_actions'))?.insertAdjacentHTML('beforebegin', `<p class="lee_lee_diabetes_pre_meal_timer_large" data-pre-meal-timer-value>${formatPreMealRemaining(timer)}</p>`);
    window.clearInterval(preMealTimerRefresh);
    if (!completed) preMealTimerRefresh = window.setInterval(() => {
      const current = getPurposeAwareTimer();
      if (!current) { renderHome(); return; }
      const remaining = formatPreMealRemaining(current);
      getRoot()?.querySelectorAll('[data-pre-meal-timer-value]').forEach(element => { element.textContent = remaining; });
      if (current.status === 'completed') { window.clearInterval(preMealTimerRefresh); renderLowGlucoseTimerModal(current); }
    }, 1000);
  }

  function handleLowGlucoseAction(action, target) {
    const id = target.dataset.id;
    const record = records.find(item => item.id === id);
    if (action === 'low-timer-recheck') {
      const timer = getPurposeAwareTimer();
      if (!timer || timer.scheduleId !== currentEditor?.timer?.scheduleId) { renderHome(); return; }
      openLowGlucoseRecheck(record); return;
    }
    if (action === 'low-record-recheck') { openLowGlucoseRecheck(record); return; }
    if (action === 'low-edit-recheck') { openLowGlucoseRecheck(record, target.dataset.roundId); return; }
    if (action === 'low-offer-timer') { renderLowGlucoseTimerOffer(record); return; }
    if (action === 'low-start-timer' || action === 'low-replace-timer') { startLowGlucoseTimer(record, action === 'low-replace-timer'); return; }
    if (action === 'low-confirm-initial' || action === 'low-retry-record') { persistLowGlucoseRecord(currentEditor.pendingLowGlucoseRecord, null, true); return; }
    if (action === 'low-back-initial') {
      const pending = currentEditor.pendingLowGlucoseRecord;
      renderEditor({ mode: 'log-entry', record: pending });
      // This was a new draft, not a persisted historical record.
      currentEditor.id = null; currentEditor.originalRecord = null;
      return;
    }
    if (action === 'low-confirm-recovery' || action === 'low-end-episode') {
      if (!record || !deriveLowGlucoseEpisode(record)) return;
      const recovery = action === 'low-confirm-recovery';
      showLowGlucoseDialog(recovery ? 'Confirm documented recovery?' : 'End Without Confirmed Recovery?',
        recovery ? 'Mark this episode complete using its first documented qualifying recheck? This does not measure the exact biological recovery time.' : 'End this episode without confirming recovery? This is a separate documented outcome.',
        lowButton(recovery ? 'low-close-recovery' : 'low-close-manual', recovery ? 'Mark Episode Complete' : 'End Without Confirmed Recovery', id) + lowButton('low-done', 'Cancel'),
        { lowGlucoseClosureRecord: JSON.parse(JSON.stringify(record)) }); return;
    }
    if (action === 'low-close-recovery' || action === 'low-close-manual') {
      const original = currentEditor.lowGlucoseClosureRecord;
      if (!record || JSON.stringify(record.lowGlucoseEpisode) !== JSON.stringify(original?.lowGlucoseEpisode)) {
        showLowGlucoseDialog('Episode changed', 'Review the latest episode before confirming its outcome.', lowButton('low-done', 'Back to Today')); return;
      }
      persistLowGlucoseRecord(closeLowGlucoseEpisode(record, action === 'low-close-recovery' ? 'recovery-confirmed' : 'ended-without-confirmed-recovery')); return;
    }
    if (action === 'low-stop-timer') {
      if (record) persistLowGlucoseRecord({ ...record, lowGlucoseEpisode: { ...record.lowGlucoseEpisode, pendingRecheck: null } });
      return;
    }
    if (action === 'low-done') {
      const episodeId = currentEditor?.pendingTimerRecord?.id || currentEditor?.timer?.episodeId || currentEditor?.lowGlucoseClosureRecord?.id;
      if (currentEditor?.timer?.status === 'completed') window.LeeLeePreMealTimer?.dismiss();
      // Dismiss the dialog and clear the background inert ourselves:
      // renderHome may skip rendering when Today's markup is unchanged,
      // so it can no longer be relied on to wipe the dialog away.
      const dialogRoot = getRoot();
      dialogRoot?.querySelector('[data-low-dialog]')?.remove();
      if (dialogRoot) [...dialogRoot.children].forEach(child => { child.inert = false; });
      renderHome();
      const focus = [...(getRoot()?.querySelectorAll('button[data-id]') || [])].find(button => button.dataset.id === episodeId);
      (focus || getRoot()?.querySelector('[data-action="log-entry"]'))?.focus();
    }
  }

  function isPreMealTimerEntryEligible(record, existingRecord) {
    return !isLowGlucoseRecord(record) && !existingRecord && record?.eventType !== 'activity' && normalizeNumber(record?.mealCarbs) > 0;
  }

  function formatPreMealRemaining(timer) {
    const seconds = Math.max(0, Math.ceil((window.LeeLeePreMealTimer?.remainingMs(timer) || 0) / 1000));
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function renderPreMealTimerCard() {
    const timer = getPurposeAwareTimer();
    if (!timer || timer.status !== 'active') return '';
    return `<button type="button" class="lee_lee_diabetes_pre_meal_timer_card" data-action="open-pre-meal-timer" aria-label="${timer.purpose === 'low-glucose-recheck' ? 'Open Low Glucose Recheck Timer' : 'Open active Pre-Meal Timer'}">
      <span class="lee_lee_diabetes_pre_meal_timer_icon" aria-hidden="true">⏱</span>
      <span><strong>${timer.purpose === 'low-glucose-recheck' ? 'Low Glucose Recheck' : 'Pre-meal timer'}</strong><small>${timer.purpose === 'low-glucose-recheck' ? 'Recheck glucose reminder' : `Ready to eat in about ${timer.durationMinutes} minutes`}</small></span>
      <strong class="lee_lee_diabetes_pre_meal_timer_value" data-pre-meal-timer-value>${formatPreMealRemaining(timer)}</strong><span aria-hidden="true">›</span>
    </button>`;
  }

  function renderPreMealTimerModal(timer = getPurposeAwareTimer(), options = {}) {
    const root = getRoot();
    if (!root || !timer) return;
    if (timer.purpose === 'low-glucose-recheck') { renderLowGlucoseTimerModal(timer); return; }
    const completed = timer.status === 'completed';
    const stopped = timer.status === 'stopped';
    const startedFromSave = options.startedFromSave === true && timer.status === 'active';
    const source = timer.sourceEntry;
    const remaining = formatPreMealRemaining(timer);
    const sourceSummaryMarkup = source && !stopped ? `<dl class="lee_lee_diabetes_pre_meal_timer_source"><p class="lee_lee_diabetes_pre_meal_timer_source_context">${escapeHtml(source.type || 'Entry')}</p><div><dt>Started</dt><dd class="lee_lee_diabetes_pre_meal_timer_source_time">${Number.isFinite(timer.startedAt) ? renderPreMealTimerSourceTimestamp(new Date(timer.startedAt).toISOString()) : '—'}</dd></div><div><dt>Carbs</dt><dd>${source.mealCarbs == null ? '—' : escapeHtml(formatCarbs(source.mealCarbs))}</dd></div><div><dt>Insulin given</dt><dd>${source.administeredInsulinUnits == null ? '—' : escapeHtml(formatInsulin(source.administeredInsulinUnits))}</dd></div></dl>` : '';
    const detailContent = `
      <div class="lee_lee_diabetes_pre_meal_timer_detail_inner">
        <div class="lee_lee_diabetes_pre_meal_timer_header"><button type="button" class="lee_lee_diabetes_pre_meal_timer_back" data-action="close-pre-meal-timer" aria-label="Back to Today">‹</button><span>Pre-Meal Timer</span><span aria-hidden="true"></span></div>
        <div class="lee_lee_diabetes_pre_meal_timer_ring" style="--timer-progress: ${completed ? 100 : 0}%"><div class="lee_lee_diabetes_pre_meal_timer_ring_inner"><div class="lee_lee_diabetes_pre_meal_timer_large" data-pre-meal-timer-value>${completed ? '00:00' : remaining}</div><span>remaining</span></div></div>
        <h1 id="pre-meal-timer-title">${completed ? 'Pre-meal timer complete!' : 'Pre-Meal Timer'}</h1>
        <p class="lee_lee_diabetes_pre_meal_timer_message">${completed ? 'Ready to eat.' : stopped ? 'Timer stopped.' : 'Ready to eat when the timer reaches 0.'}</p>
        ${sourceSummaryMarkup}
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_pre_meal_timer_actions">
          ${completed || stopped ? '' : '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="adjust-pre-meal-timer" data-delta="-1">-1 min</button>'}
          ${completed || stopped ? '' : '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--danger" data-action="stop-pre-meal-timer">Stop</button>'}
          ${completed || stopped ? '' : '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="adjust-pre-meal-timer" data-delta="1">+1 min</button>'}
          ${completed || stopped ? '' : '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="close-pre-meal-timer">Back</button>'}
        </div>
        <p class="lee_lee_diabetes_pre_meal_timer_background_note">ⓘ Timer continues while the app is backgrounded; completion will be shown when you return.</p>
        ${completed ? '<div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--single"><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="close-pre-meal-timer">OK</button></div>' : ''}
      </div>`;
    const successContent = `
        <div class="lee_lee_diabetes_pre_meal_timer_status_icon is-success" aria-hidden="true">✓</div>
        <h1 id="pre-meal-timer-title">Entry Saved</h1>
        <p class="lee_lee_diabetes_pre_meal_timer_message">Pre-meal timer started.</p>
        <div class="lee_lee_diabetes_pre_meal_timer_success_countdown"><span class="lee_lee_diabetes_pre_meal_timer_success_icon" aria-hidden="true">⏱</span><strong class="lee_lee_diabetes_pre_meal_timer_large" data-pre-meal-timer-value>${remaining}</strong></div>
        <p class="lee_lee_diabetes_pre_meal_timer_success_hint">Ready to eat when the timer reaches 0.</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_pre_meal_timer_success_actions"><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="close-pre-meal-timer">OK</button></div>`;
    currentEditor = { mode: completed ? 'pre-meal-complete' : 'pre-meal-timer', timer };
    root.insertAdjacentHTML('beforeend', `<div class="lee_lee_diabetes_pre_meal_timer_modal ${startedFromSave ? '' : 'lee_lee_diabetes_pre_meal_timer_modal--detail'}" role="dialog" aria-modal="true" aria-labelledby="pre-meal-timer-title">
      <div class="lee_lee_diabetes_pre_meal_timer_backdrop" data-action="close-pre-meal-timer"></div>
      <section class="lee_lee_diabetes_pre_meal_timer_panel ${startedFromSave ? 'lee_lee_diabetes_pre_meal_timer_panel--saved' : 'lee_lee_diabetes_pre_meal_timer_panel--detail'}">${startedFromSave ? successContent : detailContent}
      </section>
    </div>`);
    root.querySelector('.lee_lee_diabetes_pre_meal_timer_panel button:last-child')?.focus();
    window.clearInterval(preMealTimerRefresh);
    if (!completed && !stopped) {
      preMealTimerRefresh = window.setInterval(() => {
        const current = getPurposeAwareTimer();
        const values = root.querySelectorAll('.lee_lee_diabetes_pre_meal_timer_panel [data-pre-meal-timer-value]');
        if (current?.status === 'active') values.forEach((value) => { value.textContent = formatPreMealRemaining(current); });
        if (current?.status === 'completed') {
          window.clearInterval(preMealTimerRefresh);
          root.querySelector('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
          renderHome();
          renderPreMealTimerModal(current);
        }
      }, 1000);
    }
  }

  function renderPreMealTimerOffer(record, durationMinutes, errorMessage = '') {
    const root = getRoot();
    if (!root || !record) return;
    const duration = Math.max(1, Math.round(Number(durationMinutes) || 15));
    const actualInsulin = getRecordActualInsulin(record);
    const actualInsulinConfirmation = actualInsulin == null ? ''
      : `<p class="lee_lee_diabetes_pre_meal_timer_message">Insulin given: ${renderInsulin(actualInsulin)}</p>`;
    currentEditor = { mode: 'pre-meal-timer-offer', pendingTimerRecord: record, timerDurationMinutes: duration };
    root.insertAdjacentHTML('beforeend', `<div class="lee_lee_diabetes_pre_meal_timer_modal" role="dialog" aria-modal="true" aria-labelledby="pre-meal-timer-title">
      <div class="lee_lee_diabetes_pre_meal_timer_backdrop"></div>
      <section class="lee_lee_diabetes_pre_meal_timer_panel lee_lee_diabetes_pre_meal_timer_panel--saved">
        <div class="lee_lee_diabetes_pre_meal_timer_status_icon is-success" aria-hidden="true">✓</div>
        <h1 id="pre-meal-timer-title">Entry Saved</h1>
        ${actualInsulinConfirmation}
        ${errorMessage ? `<p class="lee_lee_diabetes_error" role="alert">${escapeHtml(errorMessage)}</p>` : ''}
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_pre_meal_timer_success_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="start-pre-meal-timer">Start ${duration}-Min Timer</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="not-now-pre-meal-timer">Done</button>
        </div>
      </section>
    </div>`);
    root.querySelector('[data-action="start-pre-meal-timer"]')?.focus();
  }

  function maybeOfferPreMealTimer(record, existingRecord, saved) {
    const service = window.LeeLeePreMealTimer;
    const settings = service?.getSettings() || null;
    if (saved?.ok !== true || !isPreMealTimerEntryEligible(record, existingRecord) || !service || !settings?.enabled) return;
    renderPreMealTimerOffer(record, settings.durationMinutes);
  }

  function startPreMealTimerFromOffer() {
    window.LeeLeeDeadlineAlerts?.unlock();
    const service = window.LeeLeePreMealTimer;
    const record = currentEditor?.mode === 'pre-meal-timer-offer' ? currentEditor.pendingTimerRecord : null;
    const settings = service?.getSettings() || null;
    if (!service || !record || !settings?.enabled) return;
    getRoot()?.querySelector('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
    const current = service.normalize();
    if (current?.status === 'active') {
      currentEditor = { mode: 'pre-meal-conflict', timer: current, pendingTimerRecord: record, timerDurationMinutes: settings.durationMinutes };
      renderPreMealTimerConflict(current);
      return;
    }
    const timer = service.start({ durationMinutes: settings.durationMinutes, sourceEntryId: record.id, sourceEntry: record });
    if (timer) renderPreMealTimerModal(timer, { startedFromSave: true });
    else renderPreMealTimerOffer(record, settings.durationMinutes, 'The timer could not be started. Your entry is saved; you can try again or choose Done.');
  }

  function renderPreMealTimerStopConfirmation(timer) {
    const root = getRoot();
    if (!root || !timer) return;
    currentEditor = { mode: 'pre-meal-stop-confirm', timer };
    root.insertAdjacentHTML('beforeend', `<div class="lee_lee_diabetes_pre_meal_timer_modal" role="alertdialog" aria-modal="true" aria-labelledby="pre-meal-stop-title" aria-describedby="pre-meal-stop-message">
      <div class="lee_lee_diabetes_pre_meal_timer_backdrop"></div>
      <section class="lee_lee_diabetes_pre_meal_timer_panel lee_lee_diabetes_pre_meal_timer_panel--stop-confirm">
        <div class="lee_lee_diabetes_pre_meal_timer_status_icon is-conflict" aria-hidden="true">⏱</div>
        <h1 id="pre-meal-stop-title">Stop Pre-Meal Timer?</h1>
        <p class="lee_lee_diabetes_pre_meal_timer_message" id="pre-meal-stop-message">Stopping ends the currently active timer.</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_pre_meal_timer_stop_actions lee_lee_diabetes_actions--single">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="cancel-stop-pre-meal-timer">Keep Timer Running</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--danger" data-action="confirm-stop-pre-meal-timer">Stop Timer</button>
        </div>
      </section>
    </div>`);
    root.querySelector('[data-action="cancel-stop-pre-meal-timer"]')?.focus();
  }

  function renderPreMealTimerConflict(timer) {
    const root = getRoot();
    if (!root) return;
    root.insertAdjacentHTML('beforeend', `<div class="lee_lee_diabetes_pre_meal_timer_modal" role="dialog" aria-modal="true" aria-labelledby="pre-meal-conflict-title">
      <div class="lee_lee_diabetes_pre_meal_timer_backdrop"></div>
      <section class="lee_lee_diabetes_pre_meal_timer_panel lee_lee_diabetes_pre_meal_timer_panel--conflict">
        <div class="lee_lee_diabetes_pre_meal_timer_status_icon is-conflict" aria-hidden="true">⏱</div>
        <h1 id="pre-meal-conflict-title">Timer Already Running</h1>
        <div class="lee_lee_diabetes_pre_meal_timer_conflict_time">${formatPreMealRemaining(timer)} <span>remaining</span></div>
        <p class="lee_lee_diabetes_pre_meal_timer_message">${timer.purpose === 'low-glucose-recheck' ? 'A Low Glucose recheck timer is active.' : 'A pre-meal timer is already active.'} Keep it or replace it with the configured pre-meal timer?</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_pre_meal_timer_conflict_actions"><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="keep-pre-meal-timer">Keep Current Timer</button><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="restart-pre-meal-timer">Restart Timer</button><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--text" data-action="dismiss-pre-meal-timer">Cancel</button></div>
      </section>
    </div>`);
    root.querySelector('[data-action="keep-pre-meal-timer"]')?.focus();
  }

  function buildRecordFromForm(form) {
    const now = new Date();
    const existing = currentEditor?.originalRecord || null;
    const observedContext = getObservedEntryContext(form);
    const recordTimestamp = observedContext.recordTimestamp;
    if (!recordTimestamp) {
      updateEditorSaveState(form);
      return null;
    }
    const nowTimestamp = now.toISOString();
    if (observedContext.type === 'Low Glucose') {
      return clearLowGlucoseInsulin({ ...(existing || {}), ...observedContext, id: existing?.id || createId(),
        date: getLocalDateKey(new Date(recordTimestamp)), time: getLocalTimeKey(new Date(recordTimestamp)),
        recordTimestamp: new Date(recordTimestamp).toISOString(), totalCarbs: observedContext.mealCarbs,
        carbComponents: observedContext.mealComponents, createdAt: existing?.createdAt || nowTimestamp,
        updatedAt: nowTimestamp, version: existing?.version || 1, enteredBy: existing?.enteredBy || syncRepository?.getDeviceIdentity?.() || 'Unknown',
        lastEditedBy: existing ? syncRepository?.getDeviceIdentity?.() || 'Unknown' : null, source: existing?.source || 'app',
        lowGlucoseEpisode: existing?.lowGlucoseEpisode || createLowGlucoseEpisode(resolveLowGlucoseThreshold(trackerData.settings, null, recordTimestamp)) });
    }
    const calculatedGuidance = getCalculatedGuidance(form);
    const actualAction = getActualRecordedAction(form, calculatedGuidance);
    const preserveOriginalCalculation = Boolean(existing && !hasDoseAffectingEditorChanges(form, existing));
    const calculationSource = preserveOriginalCalculation ? existing : calculatedGuidance;
    const nextRecord = {
      id: existing?.id || createId(),
      date: getLocalDateKey(new Date(recordTimestamp)),
      time: getLocalTimeKey(new Date(recordTimestamp)),
      type: observedContext.type,
      eventType: observedContext.eventType,
      bloodSugar: observedContext.bloodSugar,
      insulinUnits: actualAction.administeredInsulinUnits,
      administeredInsulinUnits: actualAction.administeredInsulinUnits,
      insulinType: actualAction.administeredInsulinUnits == null || observedContext.eventType !== 'check-insulin'
        ? ''
        : getTreatmentInsulinTypeForContext(observedContext.type),
      mealCarbs: observedContext.mealCarbs,
      totalCarbs: observedContext.mealCarbs,
      foods: observedContext.foods,
      mealComponents: observedContext.mealComponents,
      carbComponents: observedContext.mealComponents,
      mealDescription: observedContext.mealDescription,
      activityDescription: observedContext.activityDescription,
      activityDurationMinutes: observedContext.activityDurationMinutes,
      activityIntensity: observedContext.activityIntensity,
      suggestedBaseUnits: calculationSource.status === 'calculated' ? calculationSource.baseUnits : (preserveOriginalCalculation ? existing.suggestedBaseUnits : null),
      suggestedCarbDoseUnits: calculationSource.status === 'calculated' ? calculationSource.carbDoseUnits : (preserveOriginalCalculation ? existing.suggestedCarbDoseUnits : null),
      rawCarbDose: calculationSource.status === 'calculated' ? calculationSource.rawCarbDose : (preserveOriginalCalculation ? existing.rawCarbDose : null),
      rawAggregateDose: calculationSource.status === 'calculated' ? calculationSource.rawAggregateDose : (preserveOriginalCalculation ? existing.rawAggregateDose : null),
      roundedBaseDose: calculationSource.status === 'calculated' ? calculationSource.roundedBaseDose : (preserveOriginalCalculation ? existing.roundedBaseDose : null),
      temporaryEatingAdjustmentApplied: calculationSource.status === 'calculated' ? calculationSource.temporaryEatingAdjustmentApplied === true : (preserveOriginalCalculation ? existing.temporaryEatingAdjustmentApplied === true : false),
      temporaryEatingAdjustmentUnits: calculationSource.status === 'calculated' ? calculationSource.temporaryEatingAdjustmentUnits : (preserveOriginalCalculation ? existing.temporaryEatingAdjustmentUnits : null),
      temporaryEatingAdjustmentMessage: calculationSource.status === 'calculated' ? calculationSource.temporaryEatingAdjustmentMessage : (preserveOriginalCalculation ? existing.temporaryEatingAdjustmentMessage : ''),
      doseRoundingMode: calculationSource.status === 'calculated' ? calculationSource.doseRoundingMode : (preserveOriginalCalculation ? existing.doseRoundingMode : null),
      doseIncrementUnits: calculationSource.status === 'calculated' ? calculationSource.doseIncrementUnits : (preserveOriginalCalculation ? existing.doseIncrementUnits : null),
      minimumAllowableDoseUnits: calculationSource.status === 'calculated' ? calculationSource.minimumAllowableDoseUnits : (preserveOriginalCalculation ? existing.minimumAllowableDoseUnits : null),
      minimumDoseWarning: calculationSource.status === 'calculated' ? calculationSource.minimumDoseWarning : (preserveOriginalCalculation ? existing.minimumDoseWarning : ''),
      insulinCarbRatioGrams: calculationSource.status === 'calculated' ? calculationSource.insulinCarbRatioGrams : (preserveOriginalCalculation ? existing.insulinCarbRatioGrams : null),
      suggestedCorrectionUnits: calculationSource.status === 'calculated' ? calculationSource.correctionUnits : (preserveOriginalCalculation ? existing.suggestedCorrectionUnits : null),
      suggestedTotalUnits: calculationSource.status === 'calculated' ? calculationSource.suggestedTotalUnits : (preserveOriginalCalculation ? existing.suggestedTotalUnits : null),
      insulinPlanId: preserveOriginalCalculation ? existing.insulinPlanId || null : calculatedGuidance.insulinPlanId || null,
      insulinPlanSnapshot: preserveOriginalCalculation ? existing.insulinPlanSnapshot || null : calculatedGuidance.insulinPlanSnapshot || null,
      doseCalculationStatus: preserveOriginalCalculation ? existing.doseCalculationStatus
        : (calculatedGuidance.status === 'calculated'
          && (calculatedGuidance.calculationAuthority === 'local-development'
            || existing?.doseCalculationStatus === 'local-development-calculated')
          ? 'local-development-calculated' : calculatedGuidance.status),
      calculationAudit: preserveOriginalCalculation ? existing.calculationAudit || null : existing?.calculationAudit || null,
      notes: observedContext.notes,
      recordTimestamp: new Date(recordTimestamp).toISOString(),
      createdAt: existing?.createdAt ?? nowTimestamp,
      updatedAt: nowTimestamp,
      version: existing?.version || 1,
      enteredBy: existing?.enteredBy || syncRepository?.getDeviceIdentity?.() || 'Unknown',
      lastEditedBy: existing ? (syncRepository?.getDeviceIdentity?.() || 'Unknown') : null,
      deletedAt: existing?.deletedAt || null,
      deletedBy: existing?.deletedBy || null,
      source: existing?.source || 'app',
      clientCreatedAt: existing?.clientCreatedAt || existing?.createdAt || nowTimestamp,
    };
    const administeredDoseChanged = existing
      && normalizeNumber(existing.administeredInsulinUnits ?? existing.insulinUnits) !== actualAction.administeredInsulinUnits;
    if (existing && calculatedGuidance.status === 'calculated' && !preserveOriginalCalculation) {
      nextRecord.calculationAudit = {
        kind: 'recalculated',
        recalculatedAt: nowTimestamp,
        source: 'historical-record-plan',
        authoritativeRevision: null,
        before: buildCalculationAuditState(existing),
        after: buildCalculationAuditState(nextRecord),
      };
    } else if (existing && administeredDoseChanged) {
      nextRecord.calculationAudit = {
        kind: 'administered-dose-corrected',
        correctedAt: nowTimestamp,
        source: 'historical-record-fact',
        before: buildCalculationAuditState(existing),
        after: buildCalculationAuditState(nextRecord),
      };
    }
    return nextRecord;
  }

  function getObservedEntryContext(form) {
    const eventType = getEditorEventType(form);
    const type = getEditorType(form);
    const recordsFood = eventType === 'meal' || entryTypeUsesFoodCalculator(type, eventType);
    const mealComponents = recordsFood ? (currentEditor?.mealComponents || []) : [];
    const foods = recordsFood ? collectFoodItemsFromForm(form) : [];
    const mealCarbs = recordsFood ? normalizeNumber(form.elements.mealCarbs?.value) : null;
    return {
      eventType,
      type,
      recordTimestamp: getEditorRecordTimestamp(form),
      bloodSugar: normalizeBloodSugar(form.elements.bloodSugar?.value),
      foods,
      mealComponents,
      mealCarbs,
      mealDescription: recordsFood ? sanitizeShortText(form.elements.mealDescription?.value, 180) : '',
      activityDescription: sanitizeShortText(form.elements.activityDescription?.value, 120),
      activityDurationMinutes: normalizeWholeNumber(form.elements.activityDurationMinutes?.value),
      activityIntensity: ACTIVITY_INTENSITY_OPTIONS.includes(form.elements.activityIntensity?.value) ? form.elements.activityIntensity.value : '',
      notes: sanitizeNotes(form.elements.notes?.value),
    };
  }

  function getCalculatedGuidance(form) {
    return getEditorDoseResult(form);
  }

  function getActualRecordedAction(form, calculatedGuidance = null) {
    let administeredInsulinUnits = normalizeNumber(form.elements.insulinUnits?.value);
    const userEditedInsulin = form.dataset.userEditedInsulin === 'true' || currentEditor?.userEditedInsulin === true;
    if (
      administeredInsulinUnits == null
      && calculatedGuidance?.status === 'calculated'
      && calculatedGuidance.suggestedTotalUnits != null
      && !userEditedInsulin
      && !currentEditor?.id
    ) {
      administeredInsulinUnits = calculatedGuidance.suggestedTotalUnits;
    }
    return {
      administeredInsulinUnits,
    };
  }

  function renderRecordConfirmation(record) {
    const root = getRoot();
    if (!root) return;
    currentEditor = {
      ...(currentEditor || {}),
      pendingRecord: record,
    };
    const suggested = record.suggestedTotalUnits == null
      ? 'No suggested dose'
      : formatInsulin(record.suggestedTotalUnits);
    const given = formatInsulin(record.administeredInsulinUnits) || 'No insulin entered';
    const differs = record.suggestedTotalUnits != null
      && record.administeredInsulinUnits != null
      && Number(record.suggestedTotalUnits) !== Number(record.administeredInsulinUnits);
    renderTrackerScreen(root, `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Confirm insulin given</h1>
        <dl class="lee_lee_diabetes_confirm_list">
          <div>
            <dt>Blood sugar</dt>
            <dd>${renderBloodSugar(record.bloodSugar) || 'No blood sugar'}</dd>
          </div>
          <div>
            <dt>Suggested dose</dt>
            <dd>${record.suggestedTotalUnits == null ? escapeHtml(suggested) : renderInsulin(record.suggestedTotalUnits)}</dd>
          </div>
          <div>
            <dt>${differs ? 'Recorded as given' : 'Insulin entered as given'}</dt>
            <dd>${record.administeredInsulinUnits == null ? escapeHtml(given) : renderInsulin(record.administeredInsulinUnits)}</dd>
          </div>
          <div>
            <dt>Record time</dt>
            <dd>${renderRecordDateTime(record.recordTimestamp)}</dd>
          </div>
        </dl>
        <p class="lee_lee_diabetes_help">Based on the current clinician-provided insulin plan. Confirm the dose before giving insulin.</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--stacked">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="confirm-save">Confirm and Save</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="back-to-editor">Go Back</button>
        </div>
      </section>
    `);
  }

  function handleSave(form) {
    if (!getEditorType(form)) {
      const error = form.querySelector('[data-context-error]');
      if (error) {
        error.textContent = 'Select a context before saving.';
        error.hidden = false;
      }
      form.querySelector('[data-context-box]')?.setAttribute('aria-invalid', 'true');
      setContextPanelOpen(form.querySelector('[data-context-field]'), true);
      form.querySelector('[data-action="choose-context"]:not([disabled])')?.focus();
      form.querySelector('[data-context-field]')?.scrollIntoView({ block: 'center' });
      return;
    }
    if (getEditorType(form) === 'Low Glucose') { saveLowGlucoseEditor(form); return; }
    if (currentEditor?.id && hasDoseAffectingEditorChanges(form, currentEditor.originalRecord)) {
      if (!getHistoricalPlanForRecord(currentEditor.originalRecord)) {
        showEditorError(form, 'This historical entry cannot safely recalculate because the insulin plan used for it is unavailable. You can still correct notes or the insulin actually given.');
        return;
      }
    }
    const record = buildRecordFromForm(form);
    if (!record) return;
    const duplicateMessage = getDuplicateScheduledContextMessage(record);
    if (duplicateMessage) {
      showEditorError(form, duplicateMessage);
      updateContextAvailability(form);
      return;
    }
    if (record.eventType === 'check-insulin' && entryTypeUsesDoseGuidance(record.type) && record.administeredInsulinUnits != null) {
      renderRecordConfirmation(record);
      return;
    }
    const saved = upsertRecord(record);
    renderAfterRecordChange(record);
    maybeOfferPreMealTimer(record, saved.existingRecord, saved);
  }

  function renderAfterRecordChange(record) {
    if (currentEditor?.returnTo === 'history-day') {
      renderHistoryDay(getRecordEventDateKey(record));
      return;
    }
    renderHome();
  }

  function getCurrentPlan() {
    return getActiveInsulinPlan() || insulinPlans
      .slice()
      .sort((a, b) => (getPlanTimestampRange(b).start - getPlanTimestampRange(a).start))[0];
  }

  function getMigrationCandidateRecords() {
    return activeRecords();
  }

  function getLocalOnlyRecordCount() {
    return activeRecords().filter((record) => !['synced', 'waiting', 'offline'].includes(record.syncStatus)).length;
  }

  function shouldShowSharedSyncMigrationPrompt() {
    const metadata = getSharedSyncMigrationMetadata();
    return shouldShowProtectedApp()
      && !metadata.migrationCompleted
      && !metadata.promptDismissed
      && getMigrationCandidateRecords().length > 0;
  }

  function renderMigrationExplainer() {
    return `
      <ul class="lee_lee_diabetes_explainer_list">
        <li>Local records remain on this device.</li>
        <li>A safety backup can be downloaded before anything uploads.</li>
        <li>Duplicate detection prevents the same record from being added twice.</li>
        <li>Existing cloud data is preserved.</li>
        <li>Only missing records are uploaded.</li>
      </ul>
    `;
  }

  function focusPrimaryAction() {
    requestAnimationFrame(() => {
      const root = getRoot();
      root?.querySelector('[data-primary-focus]')?.focus();
    });
  }

  function renderSharedSyncMigrationPrompt() {
    const root = getRoot();
    if (!root) return;
    const count = getMigrationCandidateRecords().length;
    currentEditor = { mode: 'shared-sync-migration-prompt' };
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">We found existing records on this device.</h1>
        <p class="lee_lee_diabetes_help">${escapeHtml(count)} ${count === 1 ? 'record is' : 'records are'} stored locally.</p>
        <p class="lee_lee_diabetes_help">Your shared account is ready. Upload your existing history so it becomes available on all signed-in devices.</p>
        <p class="lee_lee_diabetes_help">Nothing will be removed from this device.</p>
        ${renderMigrationExplainer()}
        <div class="lee_lee_diabetes_backup_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="export-backup" ${storageAvailability.available ? '' : 'disabled'}>Download Safety Backup</button>
        </div>
        <div class="lee_lee_diabetes_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="dismiss-migration-prompt">Not Now</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="begin-local-migration" data-started-from="prompt" data-primary-focus>Begin Migration</button>
        </div>
      </section>
    `;
    focusPrimaryAction();
  }

  function renderSharedSettingsMigrationPrompt() {
    const root = getRoot();
    if (!root) return;
    currentEditor = { mode: 'shared-settings-migration-prompt' };
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Patient and clinic information was found on this device.</h1>
        <p class="lee_lee_diabetes_help">Upload it to the shared account so it appears the same on every signed-in device?</p>
        <p class="lee_lee_diabetes_help">Nothing will be removed from this device.</p>
        <div class="lee_lee_diabetes_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="dismiss-shared-settings-migration">Not Now</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="upload-shared-settings" data-primary-focus>Upload Shared Settings</button>
        </div>
      </section>
    `;
    focusPrimaryAction();
  }

  function renderMigrationProgress() {
    const root = getRoot();
    if (!root) return;
    const summary = getMigrationSessionSummary();
    const total = summary.total;
    const completed = summary.processed;
    const percent = summary.percent;
    currentEditor = { mode: 'shared-sync-migration-progress' };
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true" aria-busy="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Uploading existing history...</h1>
        <p class="lee_lee_diabetes_help" aria-live="polite">${escapeHtml(completed)} of ${escapeHtml(total)} complete</p>
        <p class="lee_lee_diabetes_help">${escapeHtml(summary.remaining)} ${summary.remaining === 1 ? 'record' : 'records'} remaining</p>
        <div class="lee_lee_diabetes_progress" role="progressbar" aria-label="Migration progress" aria-valuemin="0" aria-valuemax="${escapeHtml(total)}" aria-valuenow="${escapeHtml(completed)}">
          <span class="lee_lee_diabetes_progress_bar" style="width: ${escapeHtml(percent)}%"></span>
        </div>
        <p class="lee_lee_diabetes_help">Please keep Lee-Lee’s Tracker open. No local data will be removed.</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--single">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" disabled>Migration Running</button>
        </div>
      </section>
    `;
  }

  function renderMigrationComplete() {
    const root = getRoot();
    if (!root) return;
    currentEditor = { mode: 'shared-sync-migration-complete' };
    const summary = getMigrationSessionSummary();
    const hasConflicts = summary.conflicts > 0;
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">✓ Migration complete</h1>
        <dl class="lee_lee_diabetes_confirm_list">
          <div>
            <dt>Uploaded</dt>
            <dd>${escapeHtml(summary.uploaded)}</dd>
          </div>
          <div>
            <dt>Already existed</dt>
            <dd>${escapeHtml(summary.alreadyExisting)}</dd>
          </div>
          <div>
            <dt>Skipped duplicates</dt>
            <dd>${escapeHtml(summary.duplicates)}</dd>
          </div>
          <div>
            <dt>Needs review</dt>
            <dd>${escapeHtml(summary.conflicts)}</dd>
          </div>
          <div>
            <dt>Failed</dt>
            <dd>${escapeHtml(summary.failed)}</dd>
          </div>
        </dl>
        <p class="lee_lee_diabetes_help">${hasConflicts
          ? 'Some records require review before they can finish syncing.'
          : 'Your history is now available on every device signed into Lee-Lee’s Tracker.'}</p>
        <p class="lee_lee_diabetes_help">Realtime synchronization is active.</p>
        <div class="lee_lee_diabetes_actions ${hasConflicts ? '' : 'lee_lee_diabetes_actions--single'}">
          ${hasConflicts ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="review-conflicts">Review Conflicts</button>' : ''}
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="continue-migration-success" data-primary-focus>Continue</button>
        </div>
      </section>
    `;
    focusPrimaryAction();
  }

  function renderMigrationInterrupted() {
    const root = getRoot();
    if (!root) return;
    const session = getMigrationSession();
    const summary = getMigrationSessionSummary(session);
    const isOffline = session?.lastErrorCategory === 'offline';
    const isAuth = session?.lastErrorCategory === 'authentication';
    const isFailed = session?.status === 'needs-attention';
    const title = isAuth
      ? 'Please sign in again to continue migration.'
      : (isOffline ? 'Migration paused — you’re offline.' : (isFailed ? 'Migration needs attention.' : 'Connection is slow. Retrying automatically…'));
    const actionLabel = isAuth
      ? 'Sign In to Continue'
      : (isOffline ? 'Resume When Online' : (isFailed ? `Retry ${summary.failed || summary.remaining} Records` : 'Retry Now'));
    currentEditor = { mode: 'shared-sync-migration-interrupted' };
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">${escapeHtml(title)}</h1>
        <p class="lee_lee_diabetes_help">${escapeHtml(summary.processed)} of ${escapeHtml(summary.total)} records are safely processed.</p>
        <p class="lee_lee_diabetes_help">${escapeHtml(summary.remaining + summary.failed)} ${summary.remaining + summary.failed === 1 ? 'record remains' : 'records remain'}.</p>
        <p class="lee_lee_diabetes_help">No data was lost. The upload will continue automatically when it can.</p>
        ${session?.lastErrorMessage ? `<p class="lee_lee_diabetes_error">${escapeHtml(session.lastErrorMessage)}</p>` : ''}
        <div class="lee_lee_diabetes_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="settings">Settings</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="resume-migration" data-primary-focus>${escapeHtml(actionLabel)}</button>
        </div>
      </section>
    `;
    focusPrimaryAction();
  }

  function renderSharedSyncWelcome() {
    const root = getRoot();
    if (!root) return;
    currentEditor = { mode: 'shared-sync-welcome' };
    root.innerHTML = `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title" role="dialog" aria-modal="true">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Shared Sync is Ready</h1>
        <p class="lee_lee_diabetes_help">Lee-Lee’s Tracker is now synchronized.</p>
        <p class="lee_lee_diabetes_help">Any new glucose readings or insulin records entered on family devices will automatically appear everywhere.</p>
        <p class="lee_lee_diabetes_help">You're all set.</p>
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--single">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="continue-shared-sync-welcome" data-primary-focus>Continue</button>
        </div>
      </section>
    `;
    focusPrimaryAction();
  }

  function formatSyncStatusText(status = syncStatus) {
    if (!status.configured) return 'Sync error';
    if (!status.signedIn) return 'Sync error';
    if (status.conflictCount) return 'Conflict needs review';
    if (status.state === 'offline') return (status.pendingCount || 0) ? 'Offline with pending changes' : 'Offline';
    if (status.pendingCount) return status.state === 'syncing' ? 'Syncing' : 'Items waiting to sync';
    if (status.state === 'syncing') return 'Syncing';
    if (status.lastError) return 'Sync error';
    return 'All synced';
  }

  function summarizeSyncResult(status = syncStatus, error = null) {
    if (error) {
      const reason = status.lastError || error?.message || 'Check Sync Diagnostics.';
      return { state: 'failed', message: `Sync failed. ${reason}` };
    }
    if (!status.configured || !status.signedIn) return { state: 'failed', message: 'Sync failed. Sign in or check sync setup.' };
    if (status.state === 'offline' || navigator.onLine === false) return { state: 'offline', message: 'Cannot sync while offline.' };
    if (status.conflictCount) {
      return {
        state: 'conflict',
        message: `Sync complete — ${status.conflictCount} ${status.conflictCount === 1 ? 'conflict needs' : 'conflicts need'} review.`,
      };
    }
    if (status.pendingCount) {
      const parts = [
        status.recordPendingCount ? `${status.recordPendingCount} ${status.recordPendingCount === 1 ? 'record' : 'records'}` : '',
        status.sharedSettingsPendingCount ? `${status.sharedSettingsPendingCount} ${status.sharedSettingsPendingCount === 1 ? 'setting' : 'settings'}` : '',
        status.foodLibraryPendingCount ? `${status.foodLibraryPendingCount} ${status.foodLibraryPendingCount === 1 ? 'food item' : 'food items'}` : '',
      ].filter(Boolean).join(', ');
      return { state: 'waiting', message: `Sync completed with ${parts || `${status.pendingCount} items`} still pending. ${status.lastError ? `${status.lastError} ` : ''}See Sync Diagnostics for details.` };
    }
    if (status.lastError) return { state: 'failed', message: `Sync failed. ${status.lastError}` };
    return { state: 'synced', message: 'Sync complete. All data is up to date.' };
  }

  function formatRealtimeStatus(value) {
    if (value === 'connected') return 'Connected';
    if (value === 'idle') return 'Idle';
    if (value === 'connecting') return 'Connecting';
    return value ? String(value) : 'Disconnected';
  }

  function formatOnlineStatus() {
    return navigator.onLine ? 'Online' : 'Offline';
  }

  function formatDiagnosticTimestamp(timestamp) {
    return timestamp ? formatRelativeSyncTime(timestamp) : 'Not yet';
  }

  // Items are [label, value] plain text, escaped here. A third element of
  // true means value is already-safe markup built by this file (the conflict
  // review link) — never pass record or user text that way.
  function renderStatusGrid(items) {
    return `
      <dl class="lee_lee_diabetes_status_grid">
        ${items.map(([label, value, isHtml]) => `
          <div>
            <dt>${escapeHtml(label)}</dt>
            <dd>${isHtml ? value : renderFormattedValue(value)}</dd>
          </div>
        `).join('')}
      </dl>
    `;
  }

  function getCloudRecordCount() {
    // A local or historical migration count is not a verified current cloud count.
    return null;
  }

  function formatVerificationValue(value) {
    if (value == null || value === '') return 'Not available';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value) || typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function getVerificationStatusLabel(status) {
    if (status === INSULIN_PLAN_VERIFICATION_STATUSES.VERIFIED) return '✓ VERIFIED';
    if (status === INSULIN_PLAN_VERIFICATION_STATUSES.MISMATCH) return '⚠ DOES NOT MATCH';
    return '○ NOT VERIFIED';
  }

  // Sanitized conflict identification for diagnostics exports: which entity
  // conflicted, never record payload values (no glucose, carbs, or notes).
  function buildConflictDiagnosticsList(conflicts) {
    const source = Array.isArray(conflicts)
      ? conflicts
      : (syncRepository?.getSyncDiagnostics?.()?.conflicts || []);
    return source.map((conflict) => ({
      entityType: conflict.entityType || 'record',
      recordId: conflict.recordId || '',
      recordType: conflict.recordType || '',
      recordTimestamp: conflict.recordTimestamp || '',
      operationType: conflict.operationType || '',
      createdAt: conflict.createdAt || '',
      localVersion: conflict.localVersion ?? null,
      sharedVersion: conflict.sharedVersion ?? null,
    }));
  }

  function buildInsulinPlanDiagnosticsPackage() {
    const verification = getInsulinPlanVerification({ refresh: false });
    return {
      generatedAt: new Date().toISOString(),
      verificationStatus: verification.status,
      verificationReasons: verification.reasons,
      checkedAt: verification.checkedAt,
      lastSuccessfulVerificationAt: verification.lastSuccessfulVerificationAt,
      authoritativeRevision: verification.serverVersion,
      authoritativeUpdatedAt: verification.serverUpdatedAt,
      authoritativeFetchedAt: verification.fetchedAt,
      deviceIdentity: verification.deviceIdentity,
      deviceInstallationId: verification.installationId,
      deviceLabel: verification.deviceLabel,
      platform: verification.platform,
      environment: verification.environment,
      appVersion: verification.appVersion,
      source: getBuildMetadata(),
      localActiveInsulinPlan: verification.localPlan,
      fetchedAuthoritativeInsulinPlan: verification.serverPlan,
      mismatchedPaths: verification.mismatchedPaths,
      mismatchedFields: verification.mismatchedFields,
      sharedSettingsStatus: verification.sharedSettingsStatus,
      pendingSharedSettings: syncStatus.sharedSettingsPendingCount || 0,
      conflicts: syncStatus.conflictCount || 0,
      conflictDetails: buildConflictDiagnosticsList(),
      realtimeStatus: syncStatus.realtimeStatus || 'idle',
      lastErrorCategory: syncStatus.lastErrorCategory || verification.sharedSettingsStatus?.lastFetchErrorCategory || '',
      lastErrorCode: syncStatus.lastErrorCode || verification.sharedSettingsStatus?.lastFetchErrorCode || '',
      lastErrorMessage: syncStatus.lastErrorMessage || verification.sharedSettingsStatus?.lastFetchErrorMessage || verification.sharedSettingsStatus?.lastFetchError || '',
    };
  }

  function diagnosticDeviceSnapshot() {
    const verification = getInsulinPlanVerification({ refresh: false });
    return {
      identity: verification.deviceIdentity || '',
      label: verification.deviceLabel || '',
      installationId: verification.installationId || '',
      platform: verification.platform || '',
      environment: verification.environment || '',
      appVersion: verification.appVersion || '',
      source: getBuildMetadataSnapshot(),
    };
  }

  function getBuildMetadataSnapshot() {
    const metadata = getBuildMetadata();
    return {
      environment: metadata.environment || '',
      appVersion: metadata.appVersion || '',
      branch: metadata.branch || '',
      commit: metadata.commit || '',
      commitFull: metadata.commitFull || '',
      sourceState: metadata.dirty === true ? 'Modified' : metadata.dirty === false ? 'Clean' : 'Unknown',
      sourceId: metadata.sourceId || '',
      generatedAt: metadata.generatedAt || '',
    };
  }

  function sanitizeDiagnosticError(source = {}) {
    return {
      category: source.lastErrorCategory || source.errorCategory || '',
      code: source.lastErrorCode || source.errorCode || '',
      message: source.lastErrorMessage || source.lastError || source.errorMessage || '',
      hint: source.lastErrorHint || '',
    };
  }

  function buildSyncStatusDiagnostics() {
    const status = syncStatus || {};
    return {
      configured: Boolean(status.configured),
      signedIn: Boolean(status.signedIn),
      deviceIdentity: status.deviceIdentity || '',
      deviceInstallationId: syncRepository?.getDeviceInstallationId?.() || '',
      deviceLabel: syncRepository?.getDeviceLabel?.() || '',
      platform: syncRepository?.getDevicePlatform?.() || '',
      environment: syncRepository?.getAppEnvironment?.() || '',
      pending: {
        total: Number(status.pendingCount || 0),
        records: Number(status.recordPendingCount || 0),
        settings: Number(status.sharedSettingsPendingCount || 0),
        foods: Number(status.foodLibraryPendingCount || 0),
      },
      retrying: Number(status.retryingCount || 0),
      conflicts: Number(status.conflictCount || 0),
      conflictDetails: buildConflictDiagnosticsList(),
      realtime: status.realtimeStatus || 'idle',
      online: Boolean(navigator.onLine),
      lastSuccessfulSyncAt: status.lastSuccessfulSyncAt || '',
      lastFullSyncSucceededAt: status.lastFullSyncSucceededAt || status.lastSuccessfulSyncAt || '',
      lastRecordQueueSuccessAt: status.lastRecordQueueSuccessAt || '',
      lastSettingsFetchSucceededAt: status.lastSettingsFetchSucceededAt || '',
      lastRealtimeConnectedAt: status.lastRealtimeConnectedAt || '',
      lastFullSyncAttemptAt: status.lastFullSyncAttemptAt || '',
      error: sanitizeDiagnosticError(status),
      sharedSettings: getSharedSettingsStatus(),
    };
  }

  function buildSyncDiagnosticsPackage() {
    const diagnostics = syncRepository?.getSyncDiagnostics?.() || {};
    const summary = diagnostics.summary || {};
    const lastAttempt = diagnostics.lastSyncAttempt || null;
    const foodAttempt = diagnostics.lastFoodSyncAttempt || null;
    return {
      queue: {
        total: Number(summary.total || 0),
        oldestCreatedAt: summary.oldestCreatedAt || '',
        retryingCount: Number(summary.retryingCount || 0),
        byState: { ...(summary.byState || {}) },
        operations: (diagnostics.queue || []).map((operation) => ({ ...operation })),
      },
      lastRecordAttempt: lastAttempt ? {
        startedAt: lastAttempt.startedAt || '',
        finishedAt: lastAttempt.finishedAt || '',
        attempted: Number(lastAttempt.attempted || 0),
        succeeded: Number(lastAttempt.succeeded || 0),
        failed: Number(lastAttempt.failed || 0),
      } : null,
      lastFoodAttempt: foodAttempt ? {
        startedAt: foodAttempt.startedAt || '',
        finishedAt: foodAttempt.finishedAt || '',
        attempted: Number(foodAttempt.attempted || 0),
        succeeded: Number(foodAttempt.succeeded || 0),
        failed: Number(foodAttempt.failed || 0),
      } : null,
      error: sanitizeDiagnosticError(diagnostics),
      conflictCount: Array.isArray(diagnostics.conflicts) ? diagnostics.conflicts.length : 0,
      conflictDetails: buildConflictDiagnosticsList(diagnostics.conflicts),
      sharedSettings: getSharedSettingsStatus(),
      pendingSharedSettings: buildPendingSharedSettingsDiagnosticsPackage(),
    };
  }

  function buildSettingsChangeHistoryDiagnostics() {
    return (syncRepository?.getSettingsAuditHistory?.() || []).slice(0, 50).map((event) => ({
      status: event.status || '',
      timestamp: event.acceptedAt || event.clientCreatedAt || '',
      actor: event.displayName || '',
      deviceLabel: event.deviceLabel || '',
      deviceProfile: event.deviceProfile || '',
      platform: event.devicePlatform || '',
      environment: event.appEnvironment || '',
      appVersion: event.appVersion || '',
      versionBefore: event.versionBefore ?? null,
      versionAfter: event.versionAfter ?? null,
      changedFields: (event.changes || []).map((change) => change.label || change.key || 'Changed setting'),
    }));
  }

  function buildSettingsSectionDiagnostics({ includePatientValues = false } = {}) {
    const plan = getActiveInsulinPlan() || clonePlanSnapshot(DEFAULT_INSULIN_PLAN);
    const timerSettings = window.LeeLeePreMealTimer?.getSettings?.() || { enabled: true, durationMinutes: 15 };
    const patientSettings = trackerData.settings || {};
    const deleted = deletedRecords();
    let lastBackupAt = '';
    try {
      lastBackupAt = localStorage.getItem(`${TRACKER_STORAGE_KEY}:last-full-backup-at`) || '';
    } catch (error) {
      lastBackupAt = '';
    }
    return {
      syncStatus: buildSyncStatusDiagnostics(),
      syncDiagnostics: buildSyncDiagnosticsPackage(),
      insulinPlanVerification: buildInsulinPlanDiagnosticsPackage(),
      appInformation: getBuildMetadataSnapshot(),
      settingsChangeHistory: buildSettingsChangeHistoryDiagnostics(),
      patientAndClinicInfo: includePatientValues ? {
        patientName: patientSettings.patientName || '',
        patientBirthDate: patientSettings.patientBirthDate || '',
        clinicName: patientSettings.clinicName || '',
        clinicPhone: patientSettings.clinicPhone || '',
      } : {
        patientNameConfigured: Boolean(patientSettings.patientName),
        patientBirthDateConfigured: Boolean(patientSettings.patientBirthDate),
        clinicInfoConfigured: Boolean(patientSettings.clinicName || patientSettings.clinicPhone),
      },
      historyPreferences: {
        initialWindowDays: patientSettings.historyInitialWindowDays || String(DEFAULT_HISTORY_WINDOW_DAYS),
      },
      preMealTimer: {
        enabled: Boolean(timerSettings.enabled),
        durationMinutes: Number(timerSettings.durationMinutes || 15),
      },
      insulinDoseGuidance: {
        persistedActivePlan: clonePlanSnapshot(plan),
        unsavedFormValues: currentEditor?.mode === 'settings' && currentEditor.planDraft ? clonePlanSnapshot(currentEditor.planDraft) : null,
        unsavedFormValuesPresent: Boolean(currentEditor?.mode === 'settings' && currentEditor.planDraft),
      },
      correctionTable: { ranges: (plan.correctionRanges || []).map((range) => ({ ...range })) },
      localBackup: {
        storageAvailable: Boolean(storageAvailability.available),
        activeRecordCount: activeRecords().length,
        lastFullBackupAt: lastBackupAt,
        fullPayloadIncluded: false,
      },
      recentlyDeleted: {
        count: deleted.length,
        items: deleted.map((record) => ({
          id: record.id || '',
          type: record.type || '',
          recordTimestamp: record.recordTimestamp || '',
          deletedAt: record.deletedAt || '',
        })),
        fullRecordsIncluded: false,
      },
    };
  }

  function buildSettingsDiagnosticsPackage() {
    const sections = buildSettingsSectionDiagnostics();
    return {
      generatedAt: new Date().toISOString(),
      diagnosticType: 'LLT Settings Diagnostics',
      device: diagnosticDeviceSnapshot(),
      sections,
    };
  }

  function getSettingsSectionDiagnostic(section) {
    const sections = buildSettingsSectionDiagnostics({ includePatientValues: section === 'patientAndClinicInfo' });
    return {
      generatedAt: new Date().toISOString(),
      section,
      device: diagnosticDeviceSnapshot(),
      data: sections[section] || {},
    };
  }

  // The one clipboard path: async Clipboard API where available, with the
  // textarea fallback NiOSa WebKit needs. Throws when the copy did not
  // happen so callers can say so honestly.
  async function copyTextToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    if (!copied) throw new Error('Clipboard copy was not available.');
  }

  async function copyDiagnosticPayload(payload, successMessage, failureMessage, messageTarget = 'settings') {
    const text = JSON.stringify(payload, null, 2);
    try {
      await copyTextToClipboard(text);
      if (messageTarget === 'insulin') insulinPlanDiagnosticsMessage = successMessage;
      else settingsDiagnosticsMessage = successMessage;
    } catch (error) {
      if (messageTarget === 'insulin') insulinPlanDiagnosticsMessage = failureMessage;
      else settingsDiagnosticsMessage = failureMessage;
    }
    renderSettings();
  }

  async function copyInsulinPlanDiagnostics() {
    await copyDiagnosticPayload(
      buildInsulinPlanDiagnosticsPackage(),
      'Diagnostics copied. No credentials or tokens are included.',
      'Diagnostics could not be copied on this device.',
      'insulin',
    );
  }

  async function copyEpisodeJson(button) {
    const status = button?.parentElement?.querySelector('[data-episode-copy-status]');
    const conflict = syncRepository?.getConflicts?.()
      .find((item) => item.recordId === button?.dataset.id);
    try {
      if (!conflict) throw new Error('Conflict no longer available.');
      await copyTextToClipboard(buildLowGlucoseEpisodeCopyText(conflict));
      if (status) status.textContent = 'Episode JSON copied.';
    } catch (error) {
      if (status) status.textContent = 'Episode JSON could not be copied on this device.';
    }
    // No re-render: feedback lands in place, scroll and selection stay put.
  }

  async function copySettingsSectionInfo(section) {
    await copyDiagnosticPayload(
      getSettingsSectionDiagnostic(section),
      'Section info copied. No credentials or tokens are included.',
      'Section info could not be copied on this device.',
    );
  }

  function buildPendingSharedSettingsDiagnosticsPackage() {
    // This dedicated package intentionally excludes the broader Settings diagnostics.
    return syncRepository?.getPendingSharedSettingsDiagnostics?.() || {
      schemaVersion: 1,
      capturedAt: new Date().toISOString(),
      online: Boolean(navigator.onLine),
      authenticatedSessionPresent: false,
      processorActive: false,
      authoritativeVersion: null,
      authoritativeFetchedAt: null,
      operations: [],
    };
  }

  async function copyPendingSharedSettingsDiagnostics(button) {
    const text = JSON.stringify(buildPendingSharedSettingsDiagnosticsPackage(), null, 2);
    const status = button?.parentElement?.querySelector('[data-pending-settings-copy-status]');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      if (status) status.textContent = 'Pending settings metadata copied.';
    } catch (error) {
      if (status) status.textContent = 'Metadata could not be copied. Clipboard access is required.';
    }
    // Do not rerender Settings: rendering can persist UI state or start other work.
  }

  async function copyAllSettingsDiagnostics() {
    await copyDiagnosticPayload(
      buildSettingsDiagnosticsPackage(),
      'Settings diagnostics copied. No credentials or tokens are included.',
      'Settings diagnostics could not be copied on this device.',
    );
  }

  async function recoverPendingSettings(button) {
    if (!window.confirm('Recover the missing-audit settings operation? A private backup stays on this device. Recovery stops if server settings or version differ. No records are deleted.')) return;
    button.disabled = true;
    const status = button.parentElement.querySelector('[data-settings-recovery-status]');
    let message;
    try {
      const result = await syncRepository.recoverInvalidSharedSettingsOperation();
      message = result.reason;
      if (result.ok) {
        getInsulinPlanVerification();
        renderSettings();
      }
    } catch (error) {
      message = 'Recovery is unresolved. Keep this device data intact and inspect Sync Diagnostics before retrying.';
    } finally {
      button.disabled = false;
      const currentStatus = getRoot()?.querySelector('[data-settings-recovery-status]') || status;
      if (currentStatus) currentStatus.textContent = message;
    }
  }

  function renderInsulinPlanVerification() {
    const verification = getInsulinPlanVerification();
    const local = verification.localPlan || {};
    const server = verification.serverPlan || {};
    const mismatches = new Set(verification.mismatchedPaths || []);
    const rows = [
      ['Plan ID', 'id'],
      ['I:C', 'insulinCarbRatioGrams'],
      ['Bedtime long-acting', 'bedtimeBaseUnits'],
      ['Migrated-to-17', 'bedtimeBaseUnitsMigratedTo17'],
      ['Rounding', 'doseRoundingMode'],
      ['Increment', 'doseIncrementUnits'],
      ['Minimum', 'minimumAllowableDoseUnits'],
      ['Target', 'targetGlucoseMin', 'targetGlucoseMax'],
      ['Temporary adjustment', 'temporaryEatingAdjustment.enabled'],
      ['Adjustment amount', 'temporaryEatingAdjustment.units'],
      ['Adjustment start', 'temporaryEatingAdjustment.startsAt'],
      ['Adjustment end', 'temporaryEatingAdjustment.endsAt'],
      ['Adjustment contexts', 'temporaryEatingAdjustment.contexts'],
      ['Correction table', 'correctionRanges'],
    ];
    const rowHtml = rows.map(([label, path, secondPath]) => {
      const localValue = secondPath ? `${formatVerificationValue(getNestedValue(local, path))}–${formatVerificationValue(getNestedValue(local, secondPath))}` : formatVerificationValue(getNestedValue(local, path));
      const serverValue = secondPath ? `${formatVerificationValue(getNestedValue(server, path))}–${formatVerificationValue(getNestedValue(server, secondPath))}` : formatVerificationValue(getNestedValue(server, path));
      const mismatchLabel = [path, secondPath].some((fieldPath) => mismatches.has(fieldPath));
      return `<div class="lee_lee_diabetes_plan_verification_row${mismatchLabel ? ' is-mismatch' : ''}"><dt>${escapeHtml(label)}</dt><dd><span>This device</span><strong>${escapeHtml(localValue)}${mismatchLabel ? ' <em class="lee_lee_diabetes_plan_verification_difference">⚠ DIFFERENT</em>' : ''}</strong><span>Supabase</span><strong>${escapeHtml(serverValue)}</strong></dd></div>`;
    }).join('');
    const status = getVerificationStatusLabel(verification.status);
    return `<section class="lee_lee_diabetes_plan_verification" aria-labelledby="lee-lee-plan-verification-title">
      <div class="lee_lee_diabetes_plan_verification_header">
        <div><h3 id="lee-lee-plan-verification-title">INSULIN PLAN VERIFICATION</h3><p class="lee_lee_diabetes_plan_verification_status lee_lee_diabetes_plan_verification_status--${verification.status.toLowerCase()}">${escapeHtml(status)}</p></div>
        <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="copy-insulin-plan-diagnostics">Copy Diagnostics</button>
      </div>
      <p class="lee_lee_diabetes_help">${escapeHtml(verification.reasons?.join(' ') || 'Verification has not run yet.')}</p>
      ${insulinPlanDiagnosticsMessage ? `<p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--synced" role="status">${escapeHtml(insulinPlanDiagnosticsMessage)}</p>` : ''}
      ${renderStatusGrid([
        ['Checked', verification.checkedAt ? new Date(verification.checkedAt).toLocaleString() : 'Not yet'],
        ['Server revision', verification.serverVersion ? `v${verification.serverVersion}` : 'Not available'],
        ['Device', verification.deviceLabel || verification.deviceIdentity || 'Unknown'],
        ['Platform', verification.platform || 'Unknown'],
        ['Installation', verification.installationId ? `${verification.installationId.slice(0, 8)}…${verification.installationId.slice(-4)}` : 'Not available'],
        ['Environment', verification.environment || 'Unknown'],
        ['App', verification.appVersion || 'Unknown'],
        ['Last successful verification', verification.lastSuccessfulVerificationAt ? new Date(verification.lastSuccessfulVerificationAt).toLocaleString() : 'Not yet'],
        ['Shared settings status', verification.sharedSettingsStatus?.message || 'Not available'],
        ['Realtime', formatRealtimeStatus(syncStatus.realtimeStatus)],
        ['Pending settings', String(syncStatus.sharedSettingsPendingCount || 0)],
        ['Conflicts', String(syncStatus.conflictCount || 0)],
        ['Last settings/auth error', verification.sharedSettingsStatus?.lastFetchError || syncStatus.lastError || 'None'],
      ])}
      <dl class="lee_lee_diabetes_plan_verification_compare">${rowHtml}</dl>
    </section>`;
  }

  function renderSyncDiagnostics(diagnostics) {
    const summary = diagnostics?.summary || {};
    const states = summary.byState || {};
    const lastAttempt = diagnostics?.lastSyncAttempt || null;
    const foodAttempt = diagnostics?.lastFoodSyncAttempt || null;
    const conflict = diagnostics?.conflicts?.[0] || null;
    const failedItems = Number(states['needs-attention'] || 0) + Number(states.failed || 0);
    const queueBlocked = syncStatus.signedIn && syncStatus.configured
      ? (failedItems || syncStatus.conflictCount ? 'Needs review' : 'No')
      : 'Authentication/setup needed';
    const rows = [
      ['Local records', String(activeRecords().length)],
      ['Cloud records', getCloudRecordCount() == null ? 'Not available' : String(getCloudRecordCount())],
      ['Queued items', String(summary.total || 0)],
      ['Oldest queued item', formatDiagnosticTimestamp(summary.oldestCreatedAt)],
      ['Retrying items', String(summary.retryingCount || 0)],
      ['Failed / needs review', String(failedItems)],
      ['Queue blocked', queueBlocked],
      ['Sync in progress', syncStatus.state === 'syncing' ? 'Yes' : 'No'],
      ['Last record attempt', lastAttempt?.attempted ? formatDiagnosticTimestamp(lastAttempt.finishedAt || lastAttempt.startedAt || lastAttempt.createdAt) : 'No records attempted'],
      ['Last record attempt result', lastAttempt ? `${Number(lastAttempt.succeeded || 0)} succeeded / ${Number(lastAttempt.failed || 0)} failed` : 'Not yet'],
      ['Last food attempt', foodAttempt ? formatDiagnosticTimestamp(foodAttempt.finishedAt || foodAttempt.startedAt) : 'No food uploads attempted'],
      ['Last food attempt result', foodAttempt ? `${foodAttempt.succeeded} succeeded / ${foodAttempt.failed} failed` : 'Not yet'],
      ['Last full sync attempt', formatDiagnosticTimestamp(syncStatus.lastFullSyncAttemptAt)],
      ['Last error', syncStatus.lastError || diagnostics?.lastError || 'None'],
      ['Error category', diagnostics?.lastErrorCategory || 'None'],
      ['Error code', diagnostics?.lastErrorCode || 'None'],
      ['Error message', diagnostics?.lastErrorMessage || 'None'],
      ['Error details', diagnostics?.lastErrorDetails || 'None'],
      ['Error hint', diagnostics?.lastErrorHint || 'None'],
      ['Conflict domain', conflict ? `${conflict.entityType || 'record'} / ${conflict.recordId || 'unknown'}` : 'None'],
    ];
    return `
      <details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="sync-diagnostics"${isSettingsAccordionOpen('sync-diagnostics') ? ' open' : ''}>
        <summary role="heading" aria-level="2">Sync Diagnostics <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
        <div class="lee_lee_diabetes_settings_accordion_body">
        ${renderSettingsDiagnosticAction('syncDiagnostics')}
        <div class="lee_lee_diabetes_diagnostic_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="copy-pending-settings-metadata">Copy Pending Settings Metadata</button>
          <span role="status" aria-live="polite" data-pending-settings-copy-status></span>
        </div>
        <div class="lee_lee_diabetes_diagnostic_actions lee_lee_diabetes_diagnostic_actions--recovery">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="recover-pending-settings">Recover Missing-Audit Settings</button>
          <p class="lee_lee_diabetes_help">Keeps a private backup on this device. Proceeds only when pending settings match the current server version and values.</p>
          <span role="status" aria-live="polite" data-settings-recovery-status></span>
        </div>
        ${renderStatusGrid(rows)}
        ${renderInsulinPlanVerification()}
        ${(diagnostics?.foodLibraryQueue || []).map((item) => `<section><h3>Pending ${escapeHtml(item.entityType || 'food')}</h3>${renderStatusGrid([
          ['Item ID', item.recordId], ['Operation ID', item.id], ['Table', item.targetTable],
          ['Operation', item.operationType], ['State', item.state], ['Attempts', String(item.retryCount)],
          ['Last attempted', item.lastAttemptAt || 'Never'], ['Error code', item.lastErrorCode || 'None'],
          ['Error', item.lastErrorMessage || 'No response recorded'],
        ])}</section>`).join('')}
        </div>
      </details>
    `;
  }

  function renderSyncStatusSection() {
    if (isLocalDeviceDevelopment()) {
      const recent = [...records].sort((a, b) => (parseTimestamp(b.updatedAt) || 0) - (parseTimestamp(a.updatedAt) || 0))[0];
      const snapshot = recent?.insulinPlanSnapshot;
      return `
        <h2 class="lee_lee_diabetes_visually_hidden">Sync Status</h2>
        <details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="sync-status" aria-labelledby="lee-lee-sync-title">
          <summary id="lee-lee-sync-title">Sync Status <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
          <div class="lee_lee_diabetes_settings_accordion_body">
            <p class="lee_lee_diabetes_save_status" role="status">LOCAL DEV — Supabase authentication and production sync are disabled.</p>
            <h3>Recent Entry Plan Provenance — Local Dev Only</h3>
            ${renderStatusGrid([
              ['Plan ID', recent?.insulinPlanId ? 'PRESENT' : 'MISSING'],
              ['Plan snapshot', snapshot ? 'PRESENT' : 'MISSING'],
              ['Snapshot completeness', snapshot && getInsulinPlanCompleteness(snapshot).complete ? 'COMPLETE' : 'UNAVAILABLE / INCOMPLETE'],
              ['Calculation status', recent?.doseCalculationStatus || 'No saved entry'],
              ['Plan authority', recent?.doseCalculationStatus === 'local-development-calculated' ? 'LOCAL DEVELOPMENT — not Supabase verified' : 'No local-development calculation provenance'],
            ])}
          </div>
        </details>
      `;
    }
    const friendlySyncStatus = getFriendlySyncStatus(syncStatus);
    const syncIsRunning = manualSyncState.state === 'syncing' || syncStatus.state === 'syncing';
    const syncButtonLabel = syncIsRunning ? 'Syncing...' : 'Sync Now';
    const overallStatusText = formatSyncStatusText(syncStatus);
    const rows = [
      ['Overall status',
        overallStatusText === 'Conflict needs review'
          ? renderConflictReviewLink(overallStatusText)
          : overallStatusText,
        overallStatusText === 'Conflict needs review'],
      ['Pending total', String(syncStatus.pendingCount || 0)],
      ['Records pending', String(syncStatus.recordPendingCount || 0)],
      ['Settings pending', String(syncStatus.sharedSettingsPendingCount || 0)],
      ['Foods pending', String(syncStatus.foodLibraryPendingCount || 0)],
      ['Conflicts', String(syncStatus.conflictCount || 0)],
      ['Realtime', formatRealtimeStatus(syncStatus.realtimeStatus)],
      ['Last successful sync', formatRelativeSyncTime(syncStatus.lastSuccessfulSyncAt)],
      ['Device', syncStatus.deviceIdentity || 'Unknown'],
      ['Connection', formatOnlineStatus()],
      ['Records in cloud', getCloudRecordCount() == null ? 'Not available' : String(getCloudRecordCount())],
    ];
    return `
      <h2 class="lee_lee_diabetes_visually_hidden">Sync Status</h2>
      <details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="sync-status"${isSettingsAccordionOpen('sync-status', true) ? ' open' : ''} aria-labelledby="lee-lee-sync-title">
        <summary id="lee-lee-sync-title">Sync Status <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
        <div class="lee_lee_diabetes_settings_accordion_body">
        ${renderSettingsDiagnosticAction('syncStatus')}
        <p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--${escapeHtml(friendlySyncStatus.state)}" aria-live="polite">
          ${friendlySyncStatus.state === 'conflict' ? renderConflictReviewLink(friendlySyncStatus.message) : escapeHtml(friendlySyncStatus.message)}
        </p>
        ${renderStatusGrid(rows)}
        <label class="lee_lee_diabetes_field">
          This device is used by
          <select class="lee_lee_diabetes_select" name="deviceIdentity" data-current-device-identity="${escapeHtml(syncStatus.deviceIdentity || '')}">
            ${renderDeviceIdentityOptions(syncStatus.deviceIdentity)}
          </select>
        </label>
        ${manualSyncState.message ? `<p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--${escapeHtml(manualSyncState.state)}" aria-live="polite">${manualSyncState.state === 'conflict' ? renderConflictReviewLink(manualSyncState.message.replace(/\.$/, '')) : escapeHtml(manualSyncState.message)}</p>` : ''}
        <div class="lee_lee_diabetes_backup_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="save-device-identity" hidden>Save Device</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary lee_lee_diabetes_sync_button ${syncIsRunning ? 'is-syncing' : ''}" data-action="sync-now" ${syncIsRunning ? 'disabled aria-busy="true"' : ''}>
            <span class="lee_lee_diabetes_sync_spinner" aria-hidden="true"></span>
            <span>${escapeHtml(syncButtonLabel)}</span>
          </button>
          ${syncStatus.conflictCount ? '<button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="review-conflicts">Review Conflicts</button>' : ''}
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="sign-out">Sign Out This Device</button>
        </div>
        </div>
      </details>
    `;
  }

  function formatSettingsAuditValue(value) {
    if (value === undefined || value === null || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
    if (Array.isArray(value)) return value.join(', ') || '—';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function renderSettingsAuditChange(change) {
    const previous = formatSettingsAuditValue(change.previousValue);
    const next = formatSettingsAuditValue(change.newValue);
    const complex = [change.previousValue, change.newValue].some(value => value && typeof value === 'object') || previous.length + next.length > 160;
    const value = raw => escapeHtml(raw && typeof raw === 'object' ? JSON.stringify(raw, null, 2) : formatSettingsAuditValue(raw));
    return `<div><dt>${escapeHtml(change.label || change.key || 'Changed setting')}</dt><dd>${complex
      ? `<details><summary>View before and after values</summary><p>Before</p><pre>${value(change.previousValue)}</pre><p>After</p><pre>${value(change.newValue)}</pre></details>`
      : `${escapeHtml(previous)} → ${escapeHtml(next)}`}</dd></div>`;
  }

  function renderSettingsChangeHistory() {
    const events = syncRepository?.getSettingsAuditHistory?.() || [];
    const rows = events.slice(0, 50).map((event) => {
      const status = event.status === 'Conflict' ? 'Conflict — not applied' : event.status === 'Rejected' ? 'Rejected — settings remained unchanged' : event.status === 'Failed' ? 'Failed to sync' : event.status;
      const timestamp = event.acceptedAt || event.clientCreatedAt;
      return `<article class="lee_lee_diabetes_audit_event">
        <header><strong>${escapeHtml(status)}</strong><span>${escapeHtml(timestamp ? new Date(timestamp).toLocaleString() : 'Time unavailable')}</span></header>
        <p>${escapeHtml(`Changed by ${event.displayName || 'Unknown'} on ${event.deviceLabel || 'Unknown device'}`)}</p>
        <p class="lee_lee_diabetes_help">${escapeHtml(`${event.devicePlatform || 'Browser'} · ${event.appEnvironment || 'Unknown'} · app ${event.appVersion || 'Unknown'}`)}</p>
        ${event.versionAfter ? `<p class="lee_lee_diabetes_help">Plan version ${escapeHtml(String(event.versionAfter))}</p>` : ''}
        <dl>${(event.changes || []).map(renderSettingsAuditChange).join('')}</dl>
      </article>`;
    }).join('');
    return `<details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="settings-change-history"${isSettingsAccordionOpen('settings-change-history') ? ' open' : ''}>
      <summary role="heading" aria-level="2">Settings Change History <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
      <div class="lee_lee_diabetes_settings_accordion_body">
        ${renderSettingsDiagnosticAction('settingsChangeHistory')}
        <p class="lee_lee_diabetes_help">Immutable history of shared settings changes. Pending and conflict events remain visible until resolved.</p>
        ${rows || '<p class="lee_lee_diabetes_help">No shared settings changes recorded yet.</p>'}
      </div>
    </details>`;
  }

  const SETTINGS_DIAGNOSTIC_SECTION_BY_KEY = Object.freeze({
    'lee-lee-app-information': 'appInformation',
    'lee-lee-patient': 'patientAndClinicInfo',
    'lee-lee-history-preferences': 'historyPreferences',
    'lee-lee-pre-meal-timer': 'preMealTimer',
    'lee-lee-insulin-plan': 'insulinDoseGuidance',
    'lee-lee-correction-table': 'correctionTable',
    'lee-lee-backup': 'localBackup',
  });

  function renderSettingsDiagnosticAction(section) {
    return `<div class="lee_lee_diabetes_diagnostic_actions"><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="copy-settings-section-info" data-diagnostic-section="${escapeHtml(section)}">Copy Section Info</button></div>`;
  }

  function renderAllSettingsDiagnosticsAction() {
    return `<div class="lee_lee_diabetes_diagnostic_banner"><p class="lee_lee_diabetes_help">Copy a sanitized, read-only snapshot of the current Settings and runtime diagnostics for troubleshooting.</p><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="copy-all-settings-diagnostics">Copy All Settings Diagnostics</button>${settingsDiagnosticsMessage ? `<p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--synced" role="status">${escapeHtml(settingsDiagnosticsMessage)}</p>` : ''}</div>`;
  }

  function renderSettingsAccordion(title, id, content, open = false) {
    const settingsKey = id.replace(/-title$/, '');
    const diagnosticSection = SETTINGS_DIAGNOSTIC_SECTION_BY_KEY[settingsKey];
    return `
      <details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="${escapeHtml(settingsKey)}"${isSettingsAccordionOpen(settingsKey, open) ? ' open' : ''}>
        <summary id="${escapeHtml(id)}" role="heading" aria-level="2">${escapeHtml(title)} <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
        <div class="lee_lee_diabetes_settings_accordion_body">${diagnosticSection ? renderSettingsDiagnosticAction(diagnosticSection) : ''}${content}</div>
      </details>
    `;
  }

  function getBuildMetadata() {
    const metadata = window.LandoWorldBuildMetadata;
    return metadata && typeof metadata === 'object' ? metadata : {};
  }

  function formatBuildMetadataDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function renderAppInformation() {
    const metadata = getBuildMetadata();
    const isLocal = ['local', 'local-device', 'local-auth-preview'].includes(metadata.environment);
    const hasSourceIdentity = Boolean(metadata.commit || metadata.sourceId || metadata.branch);
    const environment = metadata.environment === 'local-auth-preview' ? (metadata.sensorPreview === true && metadata.previewHttps === true && window.isSecureContext === true ? 'Authentication Preview — Live sensor access enabled; clinical sync disabled' : 'Authentication Preview — Production data access disabled')
      : isLocal ? 'Local Development' : metadata.environment === 'production' ? 'Production' : 'Build information unavailable';
    const sourceState = metadata.dirty === true ? 'Modified' : metadata.dirty === false ? 'Clean' : '';
    return renderSettingsAccordion('App Information', 'lee-lee-app-information-title', `
      <p class="lee_lee_diabetes_help">Read-only source and runtime information. This section is not part of tracker settings, sync, or the Settings Change Log.</p>
      <dl class="lee_lee_diabetes_app_information">
        <div><dt>Environment</dt><dd>${escapeHtml(environment)}</dd></div>
        ${metadata.appVersion ? `<div><dt>Version</dt><dd><code>${escapeHtml(metadata.appVersion)}</code></dd></div>` : ''}
        ${metadata.branch ? `<div><dt>Branch</dt><dd><code>${escapeHtml(metadata.branch)}</code></dd></div>` : ''}
        ${metadata.commit ? `<div><dt>Commit</dt><dd><code>${escapeHtml(metadata.commit)}</code></dd></div>` : ''}
        ${metadata.commitFull ? `<div><dt>Full Commit</dt><dd><code>${escapeHtml(metadata.commitFull)}</code></dd></div>` : ''}
        ${sourceState ? `<div><dt>Source</dt><dd><code>${escapeHtml(sourceState)}</code></dd></div>` : ''}
        ${metadata.sourceId ? `<div><dt>Source ID</dt><dd><code>${escapeHtml(metadata.sourceId)}</code></dd></div>` : ''}
        ${metadata.generatedAt ? `<div><dt>Generated</dt><dd>${escapeHtml(formatBuildMetadataDate(metadata.generatedAt) || 'Unavailable')}</dd></div>` : ''}
      </dl>
      ${isLocal && hasSourceIdentity ? `<p class="lee_lee_diabetes_app_information_marker" aria-label="Local source identity">${metadata.environment === 'local-auth-preview' ? 'AUTH PREVIEW' : 'LOCAL'} · ${escapeHtml(metadata.commit || 'unknown')} · ${escapeHtml(sourceState.toUpperCase() || 'UNKNOWN')}</p>` : metadata.environment === 'production' ? '' : '<p class="lee_lee_diabetes_help">Build information is unavailable in this runtime.</p>'}
    `, false);
  }

  function renderSettings(errorMessage = '', draftPlan = null) {
    const root = getRoot();
    if (!root) return;
    rememberStandaloneCarbCalculatorState();
    if (currentEditor?.mode === 'settings') saveSettingsUiState();
    const retainedDraft = draftPlan
      || (currentEditor?.mode === 'settings' ? currentEditor.planDraft : null);
    const plan = retainedDraft
      ? normalizeInsulinPlan(retainedDraft)
      : (getCurrentPlan() || clonePlanSnapshot(DEFAULT_INSULIN_PLAN));
    currentEditor = {
      mode: 'settings',
      planDraft: retainedDraft ? clonePlanSnapshot(plan) : null,
    };
    const temporaryAdjustment = normalizeTemporaryEatingAdjustment(plan.temporaryEatingAdjustment);
    const temporaryStarts = splitDateTimeLocalValue(temporaryAdjustment.startsAt);
    const temporaryEnds = splitDateTimeLocalValue(temporaryAdjustment.endsAt);
    const sharedSettingsStatus = getSharedSettingsStatus();
    const changedScreen = renderTrackerScreen(root, `
      <form class="lee_lee_diabetes_editor" data-plan-editor data-preserve-document-scroll-on-viewport-pan novalidate>
        ${renderTrackerTop({ active: 'settings', kicker: 'Lee-Lee’s Tracker', title: 'Settings' })}
        ${renderTrackerNav('settings')}
        ${renderAllSettingsDiagnosticsAction()}
        ${renderSyncStatusSection()}
        ${renderSyncDiagnostics(syncRepository?.getSyncDiagnostics?.() || null)}
        ${renderAppInformation()}
        ${renderSettingsChangeHistory()}
        ${renderSettingsAccordion('Patient & Clinic Info', 'lee-lee-patient-title', `
          <p class="lee_lee_diabetes_help">Patient and clinic information syncs across signed-in devices.</p>
          <p class="lee_lee_diabetes_save_status lee_lee_diabetes_save_status--${escapeHtml(sharedSettingsStatus.state)}" aria-live="polite">
            ${escapeHtml(patientSettingsError || patientSettingsMessage || sharedSettingsStatus.message)}
          </p>
          <label class="lee_lee_diabetes_field">
            Patient Name
            <input class="lee_lee_diabetes_input" name="patientName" type="text" maxlength="80" value="${escapeHtml(trackerData.settings?.patientName || '')}">
          </label>
          <label class="lee_lee_diabetes_field">
            Date of Birth
            <input class="lee_lee_diabetes_input" name="patientBirthDate" type="date" value="${escapeHtml(trackerData.settings?.patientBirthDate || '')}">
          </label>
          <label class="lee_lee_diabetes_field">
            Clinic Name
            <input class="lee_lee_diabetes_input" name="clinicName" type="text" maxlength="120" value="${escapeHtml(trackerData.settings?.clinicName || '')}">
          </label>
          <label class="lee_lee_diabetes_field">
            Clinic Phone
            <input class="lee_lee_diabetes_input" name="clinicPhone" type="tel" maxlength="40" value="${escapeHtml(trackerData.settings?.clinicPhone || '')}">
          </label>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="save-patient-settings">Save Patient Info</button>
        `, false)}
        ${renderSettingsAccordion('History Preferences', 'lee-lee-history-preferences-title', `
          <label class="lee_lee_diabetes_field">
            History Initial Window
            <select class="lee_lee_diabetes_select" name="historyInitialWindow">
              ${HISTORY_WINDOW_OPTIONS.map((option) => {
                const currentValue = trackerData.settings?.historyInitialWindowDays || String(DEFAULT_HISTORY_WINDOW_DAYS);
                return `<option value="${escapeHtml(option.value)}" ${String(currentValue) === String(option.value) ? 'selected' : ''}>${escapeHtml(option.label)}</option>`;
              }).join('')}
            </select>
          </label>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="save-history-preference">Save History Preference</button>
        `, false)}
        ${renderSettingsAccordion('Pre-Meal Timer', 'lee-lee-pre-meal-timer-title', (() => {
          const timerSettings = window.LeeLeePreMealTimer?.getSettings() || { enabled: true, durationMinutes: 15 };
          return `<p class="lee_lee_diabetes_help">A device-local convenience timer starts after a new entry with more than 0 g of carbs is saved. It does not change insulin calculations or sync between devices.</p>
            <label class="lee_lee_diabetes_checkline"><span>Enable Pre-Meal Timer</span><input type="checkbox" name="preMealTimerEnabled" ${timerSettings.enabled ? 'checked' : ''}></label>
            <label class="lee_lee_diabetes_field">Timer Duration<span class="lee_lee_diabetes_inline_control"><button type="button" class="lee_lee_diabetes_icon_button" data-action="adjust-pre-meal-duration" data-delta="-1" aria-label="Decrease timer duration">−</button><input class="lee_lee_diabetes_input" name="preMealTimerDuration" type="number" min="1" max="60" step="1" value="${escapeHtml(timerSettings.durationMinutes)}" aria-describedby="pre-meal-timer-range"><button type="button" class="lee_lee_diabetes_icon_button" data-action="adjust-pre-meal-duration" data-delta="1" aria-label="Increase timer duration">+</button><span>minutes</span></span></label>
            <p class="lee_lee_diabetes_help" id="pre-meal-timer-range">Choose 1–60 minutes. This is a user preference, not medical guidance.</p>
            <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="save-pre-meal-settings">Save Pre-Meal Timer Settings</button>`;
        })(), false)}
        ${renderMigrationSettings()}
        ${renderMigrationDiagnostics()}
        ${renderSettingsAccordion('Insulin Dose Guidance', 'lee-lee-insulin-plan-title', `
          ${errorMessage ? `<p class="lee_lee_diabetes_error">${escapeHtml(errorMessage)}</p>` : ''}
          <label class="lee_lee_diabetes_field">
            Plan Name
            <input class="lee_lee_diabetes_input" name="planName" type="text" maxlength="80" value="${escapeHtml(plan.name)}">
          </label>
          <label class="lee_lee_diabetes_field">
            Effective Date
            <input class="lee_lee_diabetes_input" name="effectiveFrom" type="date" required value="${escapeHtml(plan.effectiveFrom)}">
          </label>
          <p class="lee_lee_diabetes_help">Meals use carb counting plus the correction table. Legacy fixed meal base doses are preserved for older records but no longer used for new meal calculations.</p>
          <label class="lee_lee_diabetes_field">
            Insulin-to-Carb Ratio
            <span class="lee_lee_diabetes_inline_control">${renderNumeric(1)} unit per <input class="lee_lee_diabetes_input" name="insulinCarbRatioGrams" type="number" inputmode="decimal" min="0.1" step="0.1" required value="${escapeHtml(getInsulinCarbRatioGrams(plan))}"> g carbs</span>
          </label>
          <label class="lee_lee_diabetes_field">
            Dose Rounding
            <select class="lee_lee_diabetes_select" name="doseRoundingMode" required>
              ${DOSE_ROUNDING_MODES.map((mode) => `<option value="${escapeHtml(mode)}" ${getDoseRoundingMode(plan) === mode ? 'selected' : ''}>${escapeHtml(mode === 'nearest' ? 'Nearest' : (mode === 'down' ? 'Down' : 'Up'))}</option>`).join('')}
            </select>
          </label>
          <label class="lee_lee_diabetes_field">
            Dose Increment
            <span class="lee_lee_diabetes_inline_control"><input class="lee_lee_diabetes_input" name="doseIncrementUnits" type="number" inputmode="decimal" min="0.05" step="0.05" required value="${escapeHtml(getDoseIncrementUnits(plan))}"> units</span>
          </label>
          <label class="lee_lee_diabetes_field">
            Minimum Allowable Dose
            <span class="lee_lee_diabetes_inline_control"><input class="lee_lee_diabetes_input" name="minimumAllowableDoseUnits" type="number" inputmode="decimal" min="0" step="0.05" required value="${escapeHtml(getMinimumAllowableDoseUnits(plan))}"> units</span>
          </label>
          <label class="lee_lee_diabetes_field">
            Bedtime Long-Acting Dose
            <input class="lee_lee_diabetes_input" name="bedtimeBaseUnits" type="number" inputmode="decimal" min="0" step="0.5" required value="${escapeHtml(getBedtimeBaseUnits(plan))}">
          </label>
          <fieldset class="lee_lee_diabetes_ranges">
            <legend>Temporary eating dose adjustment</legend>
            <p class="lee_lee_diabetes_help">Use only for a clinician-directed temporary adjustment. It applies after normal dose rounding for Breakfast, Lunch, Dinner, and Snack/Snacks. It never changes correction, bedtime, or manually entered doses.</p>
            <label class="lee_lee_diabetes_checkline lee_lee_diabetes_temporary_adjustment_checkline"><span>Enable temporary adjustment</span><input type="checkbox" name="temporaryEatingAdjustmentEnabled" ${temporaryAdjustment.enabled ? 'checked' : ''}></label>
            <label class="lee_lee_diabetes_field">Adjustment<span class="lee_lee_diabetes_inline_control"><input class="lee_lee_diabetes_input" name="temporaryEatingAdjustmentUnits" type="number" inputmode="decimal" min="0" step="0.05" value="${escapeHtml(temporaryAdjustment.units)}"><span>units</span></span></label>
            <div class="lee_lee_diabetes_temporary_adjustment_dates">
              <label class="lee_lee_diabetes_field">Start date<input class="lee_lee_diabetes_input" name="temporaryEatingAdjustmentStartsDate" type="date" value="${escapeHtml(temporaryStarts.date)}"></label>
              <label class="lee_lee_diabetes_field">Start time<input class="lee_lee_diabetes_input" name="temporaryEatingAdjustmentStartsTime" type="time" value="${escapeHtml(temporaryStarts.time)}"></label>
              <label class="lee_lee_diabetes_field">End date<input class="lee_lee_diabetes_input" name="temporaryEatingAdjustmentEndsDate" type="date" value="${escapeHtml(temporaryEnds.date)}"></label>
              <label class="lee_lee_diabetes_field">End time<input class="lee_lee_diabetes_input" name="temporaryEatingAdjustmentEndsTime" type="time" value="${escapeHtml(temporaryEnds.time)}"></label>
            </div>
            <label class="lee_lee_diabetes_field">Duration shortcut (days)<input class="lee_lee_diabetes_input" name="temporaryEatingAdjustmentDurationDays" type="number" min="1" step="1" value="${DEFAULT_TEMPORARY_EATING_ADJUSTMENT_DURATION_DAYS}"></label>
          </fieldset>
          <div class="lee_lee_diabetes_target_range" role="group" aria-labelledby="lee-lee-target-range-label">
            <span class="lee_lee_diabetes_field_label" id="lee-lee-target-range-label">Target Range</span>
            <div class="lee_lee_diabetes_inline_control">
              <input class="lee_lee_diabetes_input" name="targetGlucoseMin" type="number" inputmode="numeric" min="1" step="1" required aria-label="Target Range low" value="${escapeHtml(plan.targetGlucoseMin ?? DEFAULT_TARGET_GLUCOSE_MIN)}">
              <span>to</span>
              <input class="lee_lee_diabetes_input" name="targetGlucoseMax" type="number" inputmode="numeric" min="1" step="1" required aria-label="Target Range high" value="${escapeHtml(plan.targetGlucoseMax ?? DEFAULT_TARGET_GLUCOSE_MAX)}">
              <span>mg/dL</span>
            </div>
          </div>
          <div class="lee_lee_diabetes_plan_meta">
            <span>Active contexts: Breakfast, Lunch, Dinner, Snacks, Bedtime, Correction</span>
            <span>Last updated: ${escapeHtml(formatDate(new Date(plan.updatedAt)))}</span>
          </div>
          <label class="lee_lee_diabetes_field">
            Plan Notes
            <textarea class="lee_lee_diabetes_textarea" name="notes" rows="4">${escapeHtml(plan.notes || '')}</textarea>
          </label>
        `, false)}
        ${renderSettingsAccordion('Correction Table', 'lee-lee-correction-table-title', `
          <fieldset class="lee_lee_diabetes_ranges">
            <legend class="lee_lee_diabetes_visually_hidden">Correction Table</legend>
            ${plan.correctionRanges.map(renderRangeEditorRow).join('')}
          </fieldset>
        `, false)}
        ${renderSettingsAccordion('Local Backup', 'lee-lee-backup-title', `
          <p class="lee_lee_diabetes_help">JSON backups are for restore. CSV files are for human-readable review and cannot restore the tracker.</p>
          <div class="lee_lee_diabetes_backup_actions">
            <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="export-backup">Export Data Backup</button>
            <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="export-csv">Export CSV</button>
            <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="import-backup">Import Data Backup</button>
          </div>
          <input class="lee_lee_diabetes_backup_input" type="file" accept="application/json,.json" data-backup-import aria-label="Import Lee-Lee’s Tracker data backup">
        `, false)}
        ${renderRecentlyDeletedSettings()}
        <div class="lee_lee_diabetes_actions lee_lee_diabetes_actions--stacked">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="review-plan">Review Plan Change</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="cancel">Cancel</button>
        </div>
      </form>
    `);
    if (!changedScreen) restoreSettingsUiState();
  }

  function renderRecentlyDeletedSettings() {
    const deleted = deletedRecords();
    return `
      <details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="recently-deleted"${isSettingsAccordionOpen('recently-deleted') ? ' open' : ''}>
          <summary id="lee-lee-deleted-title" role="heading" aria-level="2">Recently Deleted${deleted.length ? ` (${deleted.length})` : ''} <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
          <div class="lee_lee_diabetes_settings_accordion_body">${renderSettingsDiagnosticAction('recentlyDeleted')}
          ${deleted.length
            ? `<div class="lee_lee_diabetes_timeline">${deleted.map((record) => `
            <article class="lee_lee_diabetes_timeline_item lee_lee_diabetes_history_record">
              <div>
                <div class="lee_lee_diabetes_timeline_type">${escapeHtml(record.type)}</div>
                <div class="lee_lee_diabetes_record_details">
                  <p>${renderRecordDateTime(record.recordTimestamp)}</p>
                  <p>${escapeHtml(getRecordDisplayTitle(record))} · ${getRenderedRecordPrimaryValue(record) || escapeHtml(record.type)}</p>
                  <p>Deleted by ${escapeHtml(record.deletedBy || 'Unknown')}</p>
                </div>
              </div>
              <div class="lee_lee_diabetes_record_actions">
                <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="restore-record" data-id="${escapeHtml(record.id)}">Restore</button>
              </div>
            </article>
            `).join('')}</div>`
            : '<p class="lee_lee_diabetes_empty">No deleted records.</p>'}
          </div>
      </details>
    `;
  }

  function renderMigrationDiagnostics() {
    const session = getMigrationSession();
    if (!session) return '';
    const summary = getMigrationSessionSummary(session);
    const lastProgress = session.lastProgressAt ? formatRelativeSyncTime(session.lastProgressAt) : 'Not yet';
    const retryState = session.status === 'retrying'
      ? `Retry ${Number(session.retryCount || 0)}`
      : (session.status || 'idle');
    return `
      <details class="lee_lee_diabetes_settings_section lee_lee_diabetes_settings_accordion" data-settings-accordion data-settings-key="migration-diagnostics"${isSettingsAccordionOpen('migration-diagnostics') ? ' open' : ''} aria-labelledby="lee-lee-migration-diagnostics-title">
          <summary id="lee-lee-migration-diagnostics-title">Migration Diagnostics <span class="lee_lee_diabetes_accordion_chevron" aria-hidden="true">⌄</span></summary>
          <div class="lee_lee_diabetes_settings_accordion_body">
        <dl class="lee_lee_diabetes_status_grid">
          <div>
            <dt>Status</dt>
            <dd>${escapeHtml(session.status || 'idle')}</dd>
          </div>
          <div>
            <dt>Migration ID</dt>
            <dd>${escapeHtml(session.migrationId || 'Not available')}</dd>
          </div>
          <div>
            <dt>Original total</dt>
            <dd>${escapeHtml(summary.total)}</dd>
          </div>
          <div>
            <dt>Processed</dt>
            <dd>${escapeHtml(summary.processed)}</dd>
          </div>
          <div>
            <dt>Uploaded</dt>
            <dd>${escapeHtml(summary.uploaded)}</dd>
          </div>
          <div>
            <dt>Already existing</dt>
            <dd>${escapeHtml(summary.alreadyExisting)}</dd>
          </div>
          <div>
            <dt>Skipped duplicates</dt>
            <dd>${escapeHtml(summary.duplicates)}</dd>
          </div>
          <div>
            <dt>Needs review</dt>
            <dd>${escapeHtml(summary.conflicts)}</dd>
          </div>
          <div>
            <dt>Failed</dt>
            <dd>${escapeHtml(summary.failed)}</dd>
          </div>
          <div>
            <dt>Remaining</dt>
            <dd>${escapeHtml(summary.remaining)}</dd>
          </div>
          <div>
            <dt>Last progress</dt>
            <dd>${escapeHtml(lastProgress)}</dd>
          </div>
          <div>
            <dt>Last error</dt>
            <dd>${escapeHtml(session.lastErrorCategory || 'None')}</dd>
          </div>
          <div>
            <dt>Retry state</dt>
            <dd>${escapeHtml(retryState)}</dd>
          </div>
        </dl>
        ${session.lastErrorMessage ? `<p class="lee_lee_diabetes_help">${escapeHtml(session.lastErrorMessage)}</p>` : ''}
          </div>
      </details>
    `;
  }

  function renderMigrationSettings() {
    const activeCount = activeRecords().length;
    const backupAvailable = storageAvailability.available;
    const metadata = getSharedSyncMigrationMetadata();
    const localOnlyCount = getLocalOnlyRecordCount();
    if (metadata.migrationCompleted && localOnlyCount === 0) return '';
    return `
      <section class="lee_lee_diabetes_settings_section" aria-labelledby="lee-lee-migration-title">
        <h2 class="lee_lee_diabetes_section_title" id="lee-lee-migration-title">Existing Records</h2>
        ${!metadata.migrationCompleted && metadata.promptDismissed
          ? '<div class="lee_lee_diabetes_banner"><span>Existing local records have not yet been uploaded.</span><button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="begin-local-migration" data-started-from="settings">Begin Migration</button></div>'
          : ''}
        <p class="lee_lee_diabetes_help">${escapeHtml(activeCount)} active ${activeCount === 1 ? 'record' : 'records'} are available on this device. Create a safety backup before uploading existing local records to the shared account.</p>
        ${renderMigrationExplainer()}
        <div class="lee_lee_diabetes_backup_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="export-backup" ${backupAvailable ? '' : 'disabled'}>Download Safety Backup</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="begin-local-migration" data-started-from="settings" ${activeCount ? '' : 'disabled'}>Begin Migration</button>
        </div>
      </section>
    `;
  }

  async function exportCsvData() {
    const csv = syncRepository?.exportCsv
      ? syncRepository.exportCsv(activeRecords())
      : '';
    const now = new Date();
    const stamp = `${getLocalDateKey(now)}-${getLocalTimeKey(now).replace(':', '')}`;
    try {
      await window.LandosWorldExport.exportTextFile({
        filename: `lee-lee-tracker-records-${stamp}.csv`,
        text: csv,
        mimeType: 'text/csv',
      });
    } catch (error) {
      // No status surface for CSV export; the share sheet or download
      // either happened or it did not, and nothing else depends on it.
    }
  }

  function wait(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  async function waitForMigrationQueueProgress(previousPending, previousConflicts) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      syncStatus = syncRepository?.getSyncStatus?.() || syncStatus;
      const nextConflicts = syncRepository?.getConflicts?.().length || 0;
      if (nextConflicts > previousConflicts) return syncStatus;
      if ((syncStatus.pendingCount || 0) <= previousPending) return syncStatus;
      if (syncStatus.state !== 'syncing' && syncStatus.state !== 'waiting') return syncStatus;
      await wait(100);
    }
    return syncStatus;
  }

  async function waitForMigrationOperation(operationId, previousConflicts) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      syncStatus = syncRepository?.getSyncStatus?.() || syncStatus;
      const queuedOperation = syncRepository?.getRecordQueueSnapshot?.().find((operation) => operation.id === operationId);
      const nextConflicts = syncRepository?.getConflicts?.().length || 0;
      if (!queuedOperation || nextConflicts > previousConflicts || syncStatus.state === 'offline') return syncStatus;
      await wait(120);
    }
    return syncStatus;
  }

  function getRetryDelay(retryCount) {
    const jitter = Math.round(Math.random() * 250);
    return Math.min(8000, MIGRATION_RETRY_BASE_MS * (2 ** Math.max(0, retryCount - 1)) + jitter);
  }

  function shouldAutomaticallyContinueMigration(session = getMigrationSession()) {
    if (!session || session.status === 'completed' || session.status === 'needs-attention') return false;
    if (['authentication', 'authorization', 'validation'].includes(session.lastErrorCategory)) return false;
    return getMigrationSessionSummary(session).remaining > 0;
  }

  function scheduleMigrationContinuation(delayMs = 0) {
    if (migrationRetryTimer) clearTimeout(migrationRetryTimer);
    migrationRetryTimer = setTimeout(() => {
      migrationRetryTimer = null;
      if (!shouldShowProtectedApp() || navigator.onLine === false || !shouldAutomaticallyContinueMigration()) return;
      beginLocalMigration(migrationFlow.startedFrom || 'settings');
    }, delayMs);
  }

  function setMigrationPaused(session, classification, status = 'paused') {
    return saveMigrationSession({
      ...session,
      status,
      lastAttemptAt: new Date().toISOString(),
      retryCount: Number(session.retryCount || 0) + 1,
      lastErrorCategory: classification.category,
      lastErrorMessage: classification.userMessage,
    });
  }

  function syncMigrationFlowFromSession(session, startedFrom) {
    const summary = getMigrationSessionSummary(session);
    migrationFlow = {
      state: session?.status || 'idle',
      total: summary.total,
      uploaded: summary.uploaded,
      duplicates: summary.alreadyExisting,
      conflicts: summary.conflicts,
      failed: summary.failed,
      remaining: summary.remaining,
      startedFrom,
      error: session?.lastErrorMessage || '',
    };
  }

  function markAlreadySyncedMigrationItems(session, migrationRecords) {
    let nextSession = session;
    migrationRecords.forEach((record) => {
      const sessionKey = createMigrationSessionKey(record);
      if (!(nextSession.pendingFingerprints || []).includes(sessionKey)) return;
      if (record.syncStatus === 'synced') {
        nextSession = markMigrationOutcome(nextSession, sessionKey, 'already-existing', { status: 'running' });
      }
    });
    return nextSession;
  }

  function finishMigrationSession(session) {
    const completedAt = new Date().toISOString();
    const completedSession = saveMigrationSession({
      ...session,
      status: 'completed',
      completedAt,
      lastAttemptAt: completedAt,
      lastErrorCategory: '',
      lastErrorMessage: '',
    });
    const summary = getMigrationSessionSummary(completedSession);
    saveSharedSyncMigrationMetadata({
      migrationCompleted: true,
      migrationCompletedAt: completedAt,
      migrationVersion: SHARED_SYNC_MIGRATION_VERSION,
      recordsMigrated: summary.processed,
      promptDismissed: true,
    });
    syncMigrationFlowFromSession(completedSession, migrationFlow.startedFrom);
    renderMigrationComplete();
  }

  async function beginLocalMigration(startedFrom = 'settings') {
    if (!syncRepository) return;
    if (!preservePreImportBackup()) {
      migrationFlow = {
        ...migrationFlow,
        state: 'interrupted',
        startedFrom,
        error: 'Migration stopped because a safety backup could not be saved on this device.',
      };
      renderMigrationInterrupted();
      return;
    }
    const identity = syncRepository.getDeviceIdentity?.() || 'Unknown';
    const now = new Date().toISOString();
    const migrationRecords = getMigrationCandidateRecords().map((record) => normalizeRecord({
      ...record,
      enteredBy: record.enteredBy && record.enteredBy !== 'Unknown' ? record.enteredBy : identity,
      source: record.source === 'app' ? 'localStorage_migration' : record.source,
      migrationFingerprint: record.migrationFingerprint || [
        record.recordTimestamp,
        record.eventType || '',
        record.type,
        record.bloodSugar ?? '',
        record.insulinUnits ?? '',
        record.mealCarbs ?? '',
        record.mealDescription || '',
        record.activityDescription || '',
        record.activityDurationMinutes ?? '',
        record.activityIntensity || '',
        record.notes || '',
      ].join('|'),
      updatedAt: record.updatedAt || now,
    })).filter(Boolean);
    updateTrackerData((current) => ({
      ...current,
      records: current.records.map((record) => migrationRecords.find((item) => item.id === record.id) || record),
    }));

    let session = getMigrationSession();
    const existingSourceKeys = new Set(migrationRecords.map(createMigrationSessionKey));
    const canResume = session
      && session.status !== 'completed'
      && session.migrationVersion === SHARED_SYNC_MIGRATION_VERSION
      && (session.sourceFingerprints || []).some((fingerprint) => existingSourceKeys.has(fingerprint));
    if (!canResume) session = saveMigrationSession(createMigrationSession(migrationRecords));
    session = saveMigrationSession({
      ...session,
      status: 'running',
      lastAttemptAt: now,
      lastErrorCategory: '',
      lastErrorMessage: '',
    });
    session = markAlreadySyncedMigrationItems(session, migrationRecords);
    syncMigrationFlowFromSession(session, startedFrom);

    const startedAt = Date.now();
    renderMigrationProgress();
    const recordsToProcess = getMigrationRecordsForSession(session, migrationRecords);
    for (const record of recordsToProcess) {
      const sessionKey = createMigrationSessionKey(record);
      let processed = false;
      for (let attempt = 1; attempt <= MIGRATION_MAX_RETRIES && !processed; attempt += 1) {
        try {
          syncStatus = syncRepository.getSyncStatus?.() || syncStatus;
          if (navigator.onLine === false || syncStatus.state === 'offline') {
            session = setMigrationPaused(session, classifyMigrationError(new Error('offline')), 'paused');
            syncMigrationFlowFromSession(session, startedFrom);
            renderMigrationInterrupted();
            return;
          }
          const conflictsBefore = syncRepository.getConflicts?.().length || 0;
          const existingOperation = syncRepository?.getRecordQueueSnapshot?.().find((item) => item.recordId === record.id);
          const operation = existingOperation || syncRepository.queueUpsert(record, null);
          await syncRepository.processQueue?.();
          syncStatus = await waitForMigrationOperation(operation.id, conflictsBefore);
          const conflictsAfter = syncRepository.getConflicts?.().length || 0;
          const stillQueued = syncRepository?.getRecordQueueSnapshot?.().some((item) => item.id === operation.id);
          if (conflictsAfter > conflictsBefore || syncRepository?.getConflicts?.().some((conflict) => conflict.recordId === record.id)) {
            session = markMigrationOutcome(session, sessionKey, 'conflict', { status: 'running' });
            processed = true;
          } else if (!stillQueued) {
            session = markMigrationOutcome(session, sessionKey, record.syncStatus === 'synced' ? 'already-existing' : 'uploaded', { status: 'running' });
            processed = true;
          } else if (attempt < MIGRATION_MAX_RETRIES) {
            session = setMigrationPaused(session, classifyMigrationError(new Error(syncStatus.lastError || 'timeout')), 'retrying');
            syncMigrationFlowFromSession(session, startedFrom);
            renderMigrationInterrupted();
            await wait(getRetryDelay(attempt));
          }
        } catch (error) {
          const classification = classifyMigrationError(error);
          if (['authorization', 'validation'].includes(classification.category)) {
            session = markMigrationOutcome(session, sessionKey, 'failed', {
              status: 'needs-attention',
              lastAttemptAt: new Date().toISOString(),
              retryCount: Number(session.retryCount || 0) + 1,
              lastErrorCategory: classification.category,
              lastErrorMessage: classification.userMessage,
            });
            processed = true;
          } else if (attempt < MIGRATION_MAX_RETRIES) {
            session = setMigrationPaused(session, classification, 'retrying');
            syncMigrationFlowFromSession(session, startedFrom);
            renderMigrationInterrupted();
            await wait(getRetryDelay(attempt));
          } else {
            session = setMigrationPaused(session, classification, 'paused');
            syncMigrationFlowFromSession(session, startedFrom);
            renderMigrationInterrupted();
            return;
          }
        }
      }
      if (!processed) {
        const queued = syncRepository?.getRecordQueueSnapshot?.().find((item) => item.recordId === record.id);
        const classification = classifyMigrationError(new Error(queued?.lastErrorCategory || syncStatus.lastError || 'timeout'));
        session = setMigrationPaused(session, classification, 'paused');
        syncMigrationFlowFromSession(session, startedFrom);
        renderMigrationInterrupted();
        return;
      }
      syncMigrationFlowFromSession(session, startedFrom);
      renderMigrationProgress();
    }

    const unresolved = getMigrationSessionSummary(session);
    if (unresolved.failed > 0) {
      session = saveMigrationSession({ ...session, status: 'needs-attention' });
      syncMigrationFlowFromSession(session, startedFrom);
      renderMigrationInterrupted();
      return;
    }
    if (unresolved.remaining > 0) {
      session = setMigrationPaused(session, classifyMigrationError(new Error(syncStatus.lastError || 'timeout')), 'paused');
      syncMigrationFlowFromSession(session, startedFrom);
      renderMigrationInterrupted();
      return;
    }

    syncStatus = syncRepository.getSyncStatus?.() || syncStatus;
    const elapsed = Date.now() - startedAt;
    if (elapsed < MIN_MIGRATION_PROGRESS_MS) await wait(MIN_MIGRATION_PROGRESS_MS - elapsed);
    finishMigrationSession(session);
  }

  function renderRangeEditorRow(range, index) {
    return `
      <div class="lee_lee_diabetes_range_row">
        <label>
          Minimum glucose
          <input class="lee_lee_diabetes_input" name="rangeMin${index}" type="number" inputmode="numeric" min="0" step="1" value="${escapeHtml(range.minGlucose ?? '')}" placeholder="Below">
        </label>
        <label>
          Maximum glucose
          <input class="lee_lee_diabetes_input" name="rangeMax${index}" type="number" inputmode="numeric" min="0" step="1" value="${escapeHtml(range.maxGlucose ?? '')}">
        </label>
        <label>
          Correction units
          <input class="lee_lee_diabetes_input" name="rangeUnits${index}" type="number" inputmode="decimal" min="0" step="0.5" value="${escapeHtml(range.correctionUnits)}">
        </label>
      </div>
    `;
  }

  function validateCorrectionRanges(ranges) {
    if (!ranges.length) return 'Add at least one correction range.';
    for (let index = 0; index < ranges.length; index += 1) {
      const range = ranges[index];
      if (range.minGlucose != null && range.maxGlucose != null && range.minGlucose > range.maxGlucose) {
        return 'Correction ranges need a minimum that is less than or equal to the maximum.';
      }
      if (index === 0 && range.minGlucose != null) {
        return 'The first correction range should omit the minimum glucose to represent below-threshold readings.';
      }
      if (index > 0) {
        const previous = ranges[index - 1];
        if (previous.maxGlucose == null) {
          return 'Only the final correction range may omit a maximum glucose.';
        }
        if (range.minGlucose == null) {
          return 'Only the first correction range may omit a minimum glucose.';
        }
        if (range.minGlucose <= previous.maxGlucose) {
          return 'Correction ranges cannot overlap.';
        }
        if (range.minGlucose !== previous.maxGlucose + 1) {
          return 'Correction ranges should be ordered without unintended gaps.';
        }
      }
    }
    return '';
  }

  function toDateTimeLocalValue(value) {
    const timestamp = Date.parse(String(value || ''));
    if (!Number.isFinite(timestamp)) return '';
    const date = new Date(timestamp);
    const pad = (number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function splitDateTimeLocalValue(value) {
    const localValue = toDateTimeLocalValue(value);
    return {
      date: localValue.slice(0, 10),
      time: localValue.slice(11, 16),
    };
  }

  function toIsoDateTimeParts(dateValue, timeValue) {
    const timestamp = createLocalTimestamp(dateValue, timeValue);
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';
  }

  function formatTemporaryAdjustmentDateTime(value, fallbackLabel) {
    const timestamp = Date.parse(String(value || ''));
    return Number.isFinite(timestamp)
      ? `${formatDate(new Date(timestamp))} at ${formatTime(timestamp)}`
      : fallbackLabel;
  }

  function buildPlanFromSettingsForm(form) {
    const ranges = DEFAULT_INSULIN_PLAN.correctionRanges.map((_, index) => normalizeCorrectionRange({
      minGlucose: form.elements[`rangeMin${index}`]?.value,
      maxGlucose: form.elements[`rangeMax${index}`]?.value,
      correctionUnits: form.elements[`rangeUnits${index}`]?.value,
    }));
    if (ranges.some((range) => !range)) {
      return { error: 'Correction ranges must use valid glucose numbers and nonnegative correction units.' };
    }
    const rangeError = validateCorrectionRanges(ranges);
    if (rangeError) return { error: rangeError };
    const currentPlan = getCurrentPlan() || DEFAULT_INSULIN_PLAN;
    const currentAdjustment = normalizeTemporaryEatingAdjustment(currentPlan.temporaryEatingAdjustment);
    const adjustmentEnabled = form.elements.temporaryEatingAdjustmentEnabled?.checked === true;
    const adjustmentUnits = normalizeNumber(form.elements.temporaryEatingAdjustmentUnits?.value);
    const adjustmentStartsAt = toIsoDateTimeParts(
      form.elements.temporaryEatingAdjustmentStartsDate?.value,
      form.elements.temporaryEatingAdjustmentStartsTime?.value,
    );
    let adjustmentEndsAt = toIsoDateTimeParts(
      form.elements.temporaryEatingAdjustmentEndsDate?.value,
      form.elements.temporaryEatingAdjustmentEndsTime?.value,
    );
    const durationDays = normalizeNumber(form.elements.temporaryEatingAdjustmentDurationDays?.value) || DEFAULT_TEMPORARY_EATING_ADJUSTMENT_DURATION_DAYS;
    const hasEndDateOrTime = Boolean(
      form.elements.temporaryEatingAdjustmentEndsDate?.value
      || form.elements.temporaryEatingAdjustmentEndsTime?.value,
    );
    if (adjustmentEnabled && adjustmentStartsAt && !adjustmentEndsAt && !hasEndDateOrTime) {
      adjustmentEndsAt = new Date(Date.parse(adjustmentStartsAt) + durationDays * 86400000).toISOString();
    }
    if (adjustmentEnabled && (!adjustmentUnits || adjustmentUnits < 0 || !adjustmentStartsAt || !adjustmentEndsAt)) {
      return { error: 'Temporary eating dose adjustment needs units, a start, and an end.' };
    }
    if (adjustmentEnabled && Date.parse(adjustmentEndsAt) <= Date.parse(adjustmentStartsAt)) {
      return { error: 'Temporary eating dose adjustment end must be after its start.' };
    }
    const mealBaseUnitsByType = getMealBaseUnitsByType(currentPlan);
    const insulinCarbRatioGrams = normalizeNumber(form.elements.insulinCarbRatioGrams?.value);
    if (!insulinCarbRatioGrams || insulinCarbRatioGrams <= 0) {
      return { error: 'Insulin-to-carb ratio must be greater than zero.' };
    }
    const bedtimeBaseUnits = normalizeNumber(form.elements.bedtimeBaseUnits?.value);
    if (bedtimeBaseUnits == null) {
      return { error: 'Bedtime long-acting dose must be a nonnegative number.' };
    }
    const doseRoundingMode = form.elements.doseRoundingMode?.value;
    if (!DOSE_ROUNDING_MODES.includes(doseRoundingMode)) {
      return { error: 'Dose rounding must be Down, Nearest, or Up.' };
    }
    const doseIncrementUnits = normalizeNumber(form.elements.doseIncrementUnits?.value);
    if (doseIncrementUnits == null || doseIncrementUnits <= 0) {
      return { error: 'Dose increment must be greater than zero.' };
    }
    if (!alignsWithDosePrecision(doseIncrementUnits)) {
      return { error: 'Dose increment must use 0.05-unit precision.' };
    }
    const minimumAllowableDoseUnits = normalizeNumber(form.elements.minimumAllowableDoseUnits?.value);
    if (minimumAllowableDoseUnits == null) {
      return { error: 'Minimum allowable dose must be a nonnegative number.' };
    }
    if (!alignsWithDosePrecision(minimumAllowableDoseUnits)) {
      return { error: 'Minimum allowable dose must use 0.05-unit precision.' };
    }
    const targetGlucoseMin = normalizeBloodSugar(form.elements.targetGlucoseMin?.value);
    const targetGlucoseMax = normalizeBloodSugar(form.elements.targetGlucoseMax?.value);
    if (targetGlucoseMin == null || targetGlucoseMin <= 0 || targetGlucoseMax == null || targetGlucoseMax <= 0) {
      return { error: 'Target Range values must be positive glucose numbers.' };
    }
    if (targetGlucoseMin >= targetGlucoseMax) {
      return { error: 'Target Range low must be less than Target Range high.' };
    }
    const effectiveFrom = form.elements.effectiveFrom.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) return { error: 'Effective date is required.' };
    const now = new Date().toISOString();
    const plan = {
      id: createId(),
      name: String(form.elements.planName.value || DEFAULT_INSULIN_PLAN.name).trim().slice(0, 80),
      effectiveFrom,
      effectiveTo: null,
      mealBaseUnitsByType,
      mealBaseUnits: mealBaseUnitsByType.Breakfast,
      bedtimeBaseUnits,
      bedtimeBaseUnitsMigratedTo17: true,
      insulinCarbRatioGrams,
      doseRoundingMode,
      doseIncrementUnits: roundToPrecision(doseIncrementUnits),
      minimumAllowableDoseUnits: roundToPrecision(minimumAllowableDoseUnits),
      temporaryEatingAdjustment: {
        enabled: adjustmentEnabled,
        units: adjustmentUnits == null ? currentAdjustment.units : roundToPrecision(adjustmentUnits),
        startsAt: adjustmentStartsAt || currentAdjustment.startsAt,
        endsAt: adjustmentEndsAt || currentAdjustment.endsAt,
        contexts: [...TEMPORARY_EATING_ADJUSTMENT_CONTEXTS],
      },
      targetGlucoseMin,
      targetGlucoseMax,
      supportedMealTypes: [...MEAL_TYPES],
      correctionRanges: ranges,
      notes: sanitizeNotes(form.elements.notes.value),
      createdAt: now,
      updatedAt: now,
    };
    // Re-activating the current plan with unchanged meaning is a sync no-op
    // (the shared-settings fingerprint excludes the plan ID and the
    // migrated-to-17 flag, the two fields verification compares that sync
    // ignores), so keep the existing identity and flag instead of diverging
    // from the authoritative plan and tripping insulin-plan verification with
    // no upload to heal it. A genuinely changed plan still gets a fresh ID
    // and the migrated flag, exactly as before.
    if (typeof currentPlan.id === 'string' && currentPlan.id
      && insulinPlansHaveSameMeaning(plan, currentPlan)) {
      plan.id = currentPlan.id;
      plan.createdAt = currentPlan.createdAt || now;
      plan.bedtimeBaseUnitsMigratedTo17 = currentPlan.bedtimeBaseUnitsMigratedTo17 === true;
    }
    return { plan };
  }

  function rememberPlanDraftFromSettingsForm(form) {
    if (!form || currentEditor?.mode !== 'settings') return;
    const result = buildPlanFromSettingsForm(form);
    if (!result.error) {
      currentEditor.planDraft = clonePlanSnapshot(result.plan);
      return;
    }
    const existingPlan = currentEditor.planDraft
      || getCurrentPlan()
      || DEFAULT_INSULIN_PLAN;
    const existingAdjustment = normalizeTemporaryEatingAdjustment(existingPlan.temporaryEatingAdjustment);
    const adjustmentUnits = normalizeNumber(form.elements.temporaryEatingAdjustmentUnits?.value);
    const startsAt = toIsoDateTimeParts(
      form.elements.temporaryEatingAdjustmentStartsDate?.value,
      form.elements.temporaryEatingAdjustmentStartsTime?.value,
    );
    const endsAt = toIsoDateTimeParts(
      form.elements.temporaryEatingAdjustmentEndsDate?.value,
      form.elements.temporaryEatingAdjustmentEndsTime?.value,
    );
    currentEditor.planDraft = clonePlanSnapshot({
      ...existingPlan,
      temporaryEatingAdjustment: {
        ...existingAdjustment,
        enabled: form.elements.temporaryEatingAdjustmentEnabled?.checked === true,
        units: adjustmentUnits == null ? existingAdjustment.units : roundToPrecision(adjustmentUnits),
        startsAt: startsAt || existingAdjustment.startsAt,
        endsAt: endsAt || existingAdjustment.endsAt,
      },
    });
  }

  function reviewPlanChange(form) {
    rememberPlanDraftFromSettingsForm(form);
    const result = buildPlanFromSettingsForm(form);
    if (result.error) {
      renderSettings(result.error, currentEditor?.planDraft || null);
      return;
    }
    currentEditor.planDraft = clonePlanSnapshot(result.plan);
    renderPlanConfirmation(result.plan);
  }

  function renderPlanConfirmation(plan) {
    const root = getRoot();
    if (!root) return;
    currentEditor = {
      mode: 'plan-confirmation',
      pendingPlan: plan,
      pendingTargetRange: { min: plan.targetGlucoseMin, max: plan.targetGlucoseMax },
    };
    renderTrackerScreen(root, `
      <section class="lee_lee_diabetes_editor" aria-labelledby="lee-lee-diabetes-title">
        <h1 class="lee_lee_diabetes_editor_title" id="lee-lee-diabetes-title">Confirm insulin plan change</h1>
        <p class="lee_lee_diabetes_help">You are changing the insulin plan used to calculate suggested doses.</p>
        <dl class="lee_lee_diabetes_confirm_list">
          <div>
            <dt>Plan</dt>
            <dd>${escapeHtml(plan.name)}</dd>
          </div>
          <div>
            <dt>Effective date</dt>
            <dd>${renderNumeric(plan.effectiveFrom)}</dd>
          </div>
          <div>
            <dt>Insulin-to-carb ratio</dt>
            <dd>${renderNumeric(1)} unit per ${renderNumeric(getInsulinCarbRatioGrams(plan))} g carbs</dd>
          </div>
          <div>
            <dt>Dose rounding</dt>
            <dd>${escapeHtml(getDoseRoundingMode(plan))} to ${renderDoseNumber(getDoseIncrementUnits(plan))}-unit increments</dd>
          </div>
          <div>
            <dt>Minimum allowable dose</dt>
            <dd>${renderInsulin(getMinimumAllowableDoseUnits(plan))}</dd>
          </div>
          <div>
            <dt>Bedtime long-acting dose</dt>
            <dd>${renderInsulin(getBedtimeBaseUnits(plan))}</dd>
          </div>
          <div>
            <dt>Temporary eating adjustment</dt>
            <dd>
              ${plan.temporaryEatingAdjustment?.enabled
                ? `Status: Enabled · +${renderInsulin(plan.temporaryEatingAdjustment.units)} · ${escapeHtml(formatTemporaryAdjustmentDateTime(plan.temporaryEatingAdjustment.startsAt, 'Start not set'))} through ${escapeHtml(formatTemporaryAdjustmentDateTime(plan.temporaryEatingAdjustment.endsAt, 'End not set'))} · Breakfast, Lunch, Dinner, and Snack/Snacks only`
                : 'Status: Disabled · This adjustment will no longer be added to eligible eating doses.'}
            </dd>
          </div>
        </dl>
        <label class="lee_lee_diabetes_checkline">
          <span>I have verified these instructions with Lee-Lee’s diabetes care team.</span>
          <input type="checkbox" data-plan-confirm-check>
        </label>
        <div class="lee_lee_diabetes_actions">
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--ghost" data-action="settings">Go Back</button>
          <button type="button" class="lee_lee_diabetes_button lee_lee_diabetes_button--primary" data-action="confirm-plan" disabled>Activate Plan</button>
        </div>
      </section>
    `);
  }

  function activatePendingPlan() {
    const pendingPlan = currentEditor?.pendingPlan;
    if (!pendingPlan) return;
    const pendingStart = createDateStartTimestamp(pendingPlan.effectiveFrom);
    setPersistenceStatus('saving');
    updateTrackerData((current) => {
      // An unchanged re-activation reuses the current plan ID (see
      // buildPlanFromSettingsForm): replace that plan in place rather than
      // closing it at its own effectiveFrom and appending a same-ID
      // duplicate, which the active-plan pointer lookup would resolve to
      // the closed copy. Extra same-ID copies, if any ever accumulated, are
      // dropped. A changed plan has a fresh ID and appends as before.
      let replacedPendingPlan = false;
      const nextPlans = [];
      current.insulinPlans.forEach((plan) => {
        if (plan.id === pendingPlan.id) {
          if (!replacedPendingPlan) {
            nextPlans.push(pendingPlan);
            replacedPendingPlan = true;
          }
          return;
        }
        const range = getPlanTimestampRange(plan);
        if (pendingStart != null && range.start <= pendingStart && range.end > pendingStart) {
          nextPlans.push({
            ...plan,
            effectiveTo: pendingPlan.effectiveFrom,
            updatedAt: new Date().toISOString(),
          });
          return;
        }
        nextPlans.push(plan);
      });
      if (!replacedPendingPlan) nextPlans.push(pendingPlan);
      return {
        ...current,
        insulinPlans: nextPlans,
        activeInsulinPlanId: pendingPlan.id,
        settings: {
          ...(current.settings || {}),
          glucoseTargetMin: pendingPlan.targetGlucoseMin,
          glucoseTargetMax: pendingPlan.targetGlucoseMax,
        },
      };
    });
    if (syncRepository?.saveSharedSettings) {
      syncRepository.saveSharedSettings(createSharedSettingsSnapshot({
        plan: pendingPlan,
        settings: {
          ...(trackerData.settings || {}),
          glucoseTargetMin: pendingPlan.targetGlucoseMin,
          glucoseTargetMax: pendingPlan.targetGlucoseMax,
        },
      }));
    }
    renderSettings();
  }

  function savePatientSettings(form) {
    if (!form) return;
    patientSettingsMessage = 'Saving…';
    patientSettingsError = '';
    const sharedSettings = createSharedSettingsSnapshot({
      settings: {
        ...(trackerData.settings || {}),
        patientName: String(form.elements.patientName?.value || '').trim().slice(0, 80),
        patientBirthDate: /^\d{4}-\d{2}-\d{2}$/.test(String(form.elements.patientBirthDate?.value || ''))
          ? form.elements.patientBirthDate.value
          : '',
        clinicName: String(form.elements.clinicName?.value || '').trim().slice(0, 120),
        clinicPhone: String(form.elements.clinicPhone?.value || '').trim().slice(0, 40),
      },
    });
    const localSettings = {
      patientName: sharedSettings.patientName,
      patientBirthDate: sharedSettings.patientBirthDate,
      clinicName: sharedSettings.clinicName,
      clinicPhone: sharedSettings.clinicPhone,
    };
    setPersistenceStatus('saving');
    updateTrackerData((current) => ({
      ...current,
      settings: {
        ...(current.settings || {}),
        ...localSettings,
      },
    }));
    if (syncRepository?.saveSharedSettings) {
      syncRepository.saveSharedSettings(sharedSettings);
      patientSettingsMessage = navigator.onLine
        ? 'Saved on this device — waiting for sync confirmation.'
        : 'Offline — waiting to sync.';
    } else {
      patientSettingsMessage = 'Patient and clinic information saved on this device.';
    }
    renderSettings();
  }

  function saveHistoryPreference(form) {
    if (!form) return;
    setPersistenceStatus('saving');
    updateTrackerData((current) => ({
      ...current,
      settings: {
        ...(current.settings || {}),
        historyInitialWindowDays: form.elements.historyInitialWindow?.value || String(DEFAULT_HISTORY_WINDOW_DAYS),
      },
    }));
    resetHistoryVisibleWindow();
    renderSettings();
  }

  function savePreMealTimerSettings(form) {
    const service = window.LeeLeePreMealTimer;
    if (!service || !form) return;
    const settings = service.saveSettings({
      enabled: form.elements.preMealTimerEnabled?.checked === true,
      durationMinutes: form.elements.preMealTimerDuration?.value,
    });
    if (settings) renderSettings();
  }

  function handleCancel() {
    if (currentEditor?.mode === 'settings') saveSettingsUiState();
    if (currentEditor?.returnTo === 'history-day' && currentEditor.returnDateKey) {
      renderHistoryDay(currentEditor.returnDateKey);
      return;
    }
    if (currentEditor?.mode === 'log-entry' && Number.isFinite(currentEditor.returnScrollY)) {
      renderHome({ restoreScrollY: currentEditor.returnScrollY });
      return;
    }
    renderHome();
  }

  function openRecordEditor(recordId, returnTo = 'history-day') {
    const record = records.find((item) => item.id === recordId);
    if (!record) return;
    const returnDateKey = getRecordEventDateKey(record);
    renderEditor({
      mode: 'edit-entry',
      type: record.type,
      record,
      returnTo,
      returnDateKey,
      preserveDocumentScrollOnViewportPan: true,
    });
  }

  function deleteRecord(recordId, returnTo) {
    const record = records.find((item) => item.id === recordId);
    if (!record) return;
    renderDeleteConfirmation(record, returnTo);
  }

  function confirmDeleteRecord() {
    const returnTo = currentEditor?.returnTo;
    const recordId = currentEditor?.pendingDeleteId;
    const returnDateKey = currentEditor?.returnDateKey;
    if (!recordId) return;
    const existingRecord = records.find((record) => record.id === recordId);
    if (!existingRecord) return;
    const now = new Date().toISOString();
    const identity = syncRepository?.getDeviceIdentity?.() || 'Unknown';
    const deletedRecord = normalizeRecord({
      ...existingRecord,
      deletedAt: now,
      deletedBy: identity,
      lastEditedBy: identity,
      updatedAt: now,
    });
    setPersistenceStatus('saving');
    updateTrackerData((current) => ({
      ...current,
      records: current.records.map((record) => (record.id === recordId ? deletedRecord : record)),
    }));
    syncRepository?.queueSoftDelete(deletedRecord);
    if (returnTo === 'today') {
      renderHome();
    } else if (returnDateKey) {
      renderHistoryDay(returnDateKey);
    } else {
      renderHistory();
    }
  }

  function restoreRecord(recordId) {
    const existingRecord = records.find((record) => record.id === recordId);
    if (!existingRecord) return;
    const now = new Date().toISOString();
    const identity = syncRepository?.getDeviceIdentity?.() || 'Unknown';
    const restoredRecord = normalizeRecord({
      ...existingRecord,
      deletedAt: null,
      deletedBy: null,
      lastEditedBy: identity,
      updatedAt: now,
    });
    setPersistenceStatus('saving');
    updateTrackerData((current) => ({
      ...current,
      records: current.records.map((record) => (record.id === recordId ? restoredRecord : record)),
    }));
    syncRepository?.queueRestore(restoredRecord);
    renderSettings();
  }

  function updateHistoryFilters(form) {
    if (!form) return;
    historyFilters = {
      range: form.elements.range?.value || 'last14',
      type: form.elements.type?.value || 'All',
      startDate: form.elements.startDate?.value || '',
      endDate: form.elements.endDate?.value || '',
    };
    renderHistory();
  }

  function openHistoryFilters() {
    lastFocusedElement = document.activeElement;
    historyDraftFilters = { ...historyFilters };
    historyFilterSheetOpen = true;
    renderHistory();
  }

  function closeHistoryFilters() {
    historyFilterSheetOpen = false;
    renderHistory();
    lastFocusedElement?.focus?.();
    lastFocusedElement = null;
  }

  function updateHistoryDraftFilters(form) {
    if (!form) return;
    historyDraftFilters = {
      range: form.elements.range?.value || 'all',
      type: form.elements.type?.value || 'All',
      startDate: form.elements.startDate?.value || '',
      endDate: form.elements.endDate?.value || '',
    };
    // Toggle the custom-range fields in place. Re-rendering here would
    // replace the select mid-interaction, and iOS drops the picker's
    // first selection when its element leaves the DOM.
    const showCustomRange = historyDraftFilters.range === 'custom';
    form.querySelectorAll('[data-custom-range-field="history-draft"]').forEach((field) => {
      field.classList.toggle('is-hidden', !showCustomRange);
    });
  }

  function applyHistoryFilters() {
    historyFilters = { ...historyDraftFilters };
    historyFilterSheetOpen = false;
    resetHistoryVisibleWindow();
    renderHistory();
  }

  function clearHistoryFilters() {
    historyFilters = { range: 'all', type: 'All', startDate: '', endDate: '' };
    historyDraftFilters = { ...historyFilters };
    historyFilterSheetOpen = false;
    resetHistoryVisibleWindow();
    renderHistory();
  }

  function loadOlderHistory() {
    const previousScrollY = window.scrollY;
    const increment = getHistoryInitialWindowDays() || DEFAULT_HISTORY_WINDOW_DAYS;
    historyVisibleDayCount = historyVisibleDayCount == null
      ? null
      : historyVisibleDayCount + increment;
    renderHistory();
    window.scrollTo?.(0, previousScrollY);
  }

  function fitHistorySheetViewport() {
    const frame = getRoot()?.querySelector('[data-history-sheet-frame]');
    if (!frame) return;
    const viewport = window.visualViewport;
    frame.style.setProperty('--history-sheet-top', `${viewport?.offsetTop || 0}px`);
    frame.style.setProperty('--history-sheet-left', `${viewport?.offsetLeft || 0}px`);
    frame.style.setProperty('--history-sheet-width', `${viewport?.width || window.innerWidth}px`);
    frame.style.setProperty('--history-sheet-height', `${viewport?.height || window.innerHeight}px`);
  }

  function focusHistorySheet(root) {
    if (!historyFilterSheetOpen) return;
    fitHistorySheetViewport();
    const sheet = root.querySelector('[data-history-filter-sheet]');
    const firstControl = sheet?.querySelector('select, input, button');
    firstControl?.focus({ preventScroll: true });
  }

  function trapHistorySheetFocus(event) {
    if (!historyFilterSheetOpen || event.key !== 'Tab') return;
    const root = getRoot();
    const sheet = root?.querySelector('[data-history-filter-sheet]');
    if (!sheet) return;
    const controls = [...sheet.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((element) => !element.disabled && element.offsetParent !== null);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleCarbCalculatorCarbsTab(event) {
    if (event.key !== 'Tab') return false;
    const calculator = event.target?.closest?.('[data-carb-calculator]');
    const activeInput = event.target?.name === 'carbCalcCarbs' && calculator
      ? event.target
      : null;
    if (!activeInput) return false;

    const carbInputs = [...calculator.querySelectorAll('[data-carb-calculator-rows] [name="carbCalcCarbs"]')]
      .filter((input) => !input.disabled);
    const activeIndex = carbInputs.indexOf(activeInput);
    if (activeIndex === -1) return false;

    const nextIndex = event.shiftKey ? activeIndex - 1 : activeIndex + 1;
    const nextInput = carbInputs[nextIndex];
    if (!nextInput) return false;

    const nextRowId = nextInput.dataset.carbRowId || '';
    const focusNextInput = () => {
      const targetInput = nextRowId
        ? calculator.querySelector(`[name="carbCalcCarbs"]${getCarbRowSelector(nextRowId)}`)
        : nextInput;
      targetInput?.focus({ preventScroll: true });
      if (typeof targetInput?.select === 'function') targetInput.select();
      if (document.activeElement === targetInput) {
        pendingCarbCalculatorFocusRowId = '';
        pendingCarbCalculatorFocusFieldName = '';
      }
    };
    pendingCarbCalculatorFocusRowId = nextRowId;
    pendingCarbCalculatorFocusFieldName = nextInput.name || '';
    event.preventDefault();
    event.stopPropagation();
    focusNextInput();
    requestAnimationFrame(focusNextInput);
    window.setTimeout(focusNextInput, 0);
    return true;
  }

  function updateReportOptions(root) {
    const filtersForm = root.querySelector('[data-reports-filters]');
    const viewInput = root.querySelector('[name="view"][data-filter-scope="reports"]');
    const layoutInput = root.querySelector('[name="layout"][data-filter-scope="reports"]');
    reportOptions = {
      range: filtersForm?.elements.range?.value || 'last7',
      view: REPORT_VIEW_ITEMS.some(([view]) => view === viewInput?.value) ? viewInput.value : (reportOptions.view || 'summary'),
      layout: layoutInput?.value || reportOptions.layout || 'detailed',
      startDate: filtersForm?.elements.startDate?.value || '',
      endDate: filtersForm?.elements.endDate?.value || '',
    };
    renderReports();
  }

  function createSyncRepository() {
    if (!window.LeeLeeTrackerSync?.createRepository) return null;
    return window.LeeLeeTrackerSync.createRepository({
      getDocument: () => trackerData,
      saveDocument: (data, options = {}) => saveTrackerData(data, { keepStatus: true, ...options }),
      normalizeRecord,
      normalizeFood: normalizeFoodLibraryItem,
      normalizeSavedMeal,
      mergeDocuments: mergeTrackerDocuments,
      legacyRecordKeys: LEGACY_RECORD_STORAGE_KEYS,
      getLocalSharedSettings,
      onRemoteChange: (nextData) => {
        // Sync acknowledgements also enter here. Only changed library
        // presentation needs a Foods render; replacing identical DOM loses
        // Safari's scroll/focus anchor after a favorite has already saved.
        trackerData = nextData;
        records = trackerData.records;
        insulinPlans = trackerData.insulinPlans;
        foodLibrary = trackerData.foodLibrary;
        savedMeals = trackerData.savedMeals;
        if (currentEditor?.carbCalculatorOpen && currentEditor.carbCalculatorPicker === 'meals') {
          refreshCarbCalculatorLibrarySearch(getLibraryRoot()?.querySelector('[data-lee-lee-editor]'));
        }
        if (isLimitedMode()) {
          if (currentEditor?.mode === 'foods' && renderedFoodLibraryDiscovery !== renderFoodLibraryDiscovery()) renderFoodLibrary();
          return;
        }
        if (!currentEditor || ['history', 'history-day', 'reports', 'export', 'foods', 'settings'].includes(currentEditor.mode)) {
          if (currentEditor?.mode === 'history') renderKeepingScroll(renderHistory);
          else if (currentEditor?.mode === 'history-day') renderKeepingScroll(() => renderHistoryDay(currentEditor.dateKey));
          else if (currentEditor?.mode === 'reports') renderKeepingScroll(renderReports);
          else if (currentEditor?.mode === 'export') renderKeepingScroll(renderReports);
          else if (currentEditor?.mode === 'foods') {
            if (renderedFoodLibraryDiscovery !== renderFoodLibraryDiscovery()) renderFoodLibrary();
          }
          else if (currentEditor?.mode === 'settings') refreshCurrentViewForSync();
          else renderHome();
        }
      },
      onSharedSettingsChange: (settings) => {
        applySharedSettingsToLocal(settings);
        invalidateOpenDoseGuidance();
        patientSettingsMessage = '';
        patientSettingsError = '';
        if (isLimitedMode()) return;
        if (!currentEditor || ['history', 'history-day', 'reports', 'export', 'settings'].includes(currentEditor.mode)) {
          if (currentEditor?.mode === 'history') renderKeepingScroll(renderHistory);
          else if (currentEditor?.mode === 'history-day') renderKeepingScroll(() => renderHistoryDay(currentEditor.dateKey));
          else if (currentEditor?.mode === 'reports') renderKeepingScroll(renderReports);
          else if (currentEditor?.mode === 'export') renderKeepingScroll(renderReports);
          else if (currentEditor?.mode === 'settings') renderSettings();
          else renderHome();
        }
      },
    });
  }

  function shouldShowProtectedApp() {
    const state = resolveAccess();
    return state === 'local-development-authorized'
      || (state === 'production-authorized' && Boolean(syncStatus.deviceIdentity));
  }

  function isLocalDeviceDevelopment() {
    return window.LandoWorldBuildMetadata?.environment === 'local-device';
  }

  function renderInitialRoute() {
    if (resolveAccess() === 'resolving') {
      renderAccessLoading();
      return;
    }
    if (isLocalDeviceDevelopment()) {
      renderHome();
      return;
    }
    if (!syncStatus.configured) {
      renderConfigurationNeeded();
      return;
    }
    if (resolveAccess() === 'offline-calculator') {
      // Idempotent: sync emits/rechecks must not reset the limited screen.
      if (isLimitedScreenRendered()) return;
      if (limitedSignInReturn && getGateRoot()?.querySelector('[data-auth-form]')) return;
      renderStandaloneCarbCalculator({ resumeSession: true });
      return;
    }
    if (resolveAccess() !== 'production-authorized') {
      renderSignIn();
      return;
    }
    if (!syncStatus.deviceIdentity) {
      renderDeviceIdentitySetup();
      return;
    }
    if (window.LandoWorldBuildMetadata?.environment === 'local-auth-preview') {
      renderHome();
      return;
    }
    if (shouldShowSharedSettingsMigrationPrompt()) {
      renderSharedSettingsMigrationPrompt();
      return;
    }
    const migrationSession = getMigrationSession();
    if (migrationSession?.status && migrationSession.status !== 'completed' && getMigrationSessionSummary(migrationSession).remaining > 0) {
      if (shouldAutomaticallyContinueMigration(migrationSession) && navigator.onLine !== false) {
        syncMigrationFlowFromSession(migrationSession, 'home');
        renderMigrationProgress();
        scheduleMigrationContinuation(250);
        return;
      }
      syncMigrationFlowFromSession(migrationSession, 'home');
      renderMigrationInterrupted();
      return;
    }
    if (shouldShowSharedSyncMigrationPrompt()) {
      renderSharedSyncMigrationPrompt();
      return;
    }
    renderHome();
  }

  // A sync-driven re-render rebuilds the whole screen; keep the reader
  // where they are in the long views, the same preservation Foods got
  // for its sync refresh in PR #233. Restore after the refreshed view
  // has laid out: a scrollTo in the same task as the innerHTML swap
  // does not survive WebKit's layout pass.
  // The first captured position for the current view wins until the
  // pending restore runs: reconciliation can call the remote handler
  // back-to-back (foods, then saved meals), and a second render before
  // the restore's frame would otherwise capture the position the first
  // render already reset and override the good restore.
  // The restore also requires the tracker view to still be the shell's
  // active view: the internal mode survives the shell hiding LLT, and
  // restoring then would scroll whatever the shell is showing instead
  // (the launcher, in the route-exit probe).
  let pendingScrollRestore = null;
  function renderKeepingScroll(render) {
    if (!pendingScrollRestore) {
      const view = currentEditor ? `${currentEditor.mode}:${currentEditor.dateKey || ''}` : '';
      pendingScrollRestore = { view, scrollY: window.scrollY };
      const restore = () => {
        const pending = pendingScrollRestore;
        pendingScrollRestore = null;
        if (!pending) return;
        const viewNow = currentEditor ? `${currentEditor.mode}:${currentEditor.dateKey || ''}` : '';
        const trackerViewActive = document.getElementById('lee-lees-tracker-view')?.hidden === false;
        if (viewNow === pending.view && trackerViewActive) window.scrollTo(0, pending.scrollY);
      };
      if (window.requestAnimationFrame) window.requestAnimationFrame(restore);
      else window.setTimeout(restore, 0);
    }
    render();
  }

  function refreshCurrentViewForSync() {
    if (isLimitedMode()) {
      updateLimitedBanner();
      if (currentEditor?.carbCalculatorOpen && currentEditor.carbCalculatorPicker === 'meals') {
        refreshCarbCalculatorLibrarySearch(getLibraryRoot()?.querySelector('[data-lee-lee-editor]'));
      }
      if (currentEditor?.mode === 'foods') {
        const status = getLibraryRoot()?.querySelector('.lee_lee_diabetes_top .lee_lee_diabetes_save_status');
        if (status) status.outerHTML = renderPersistenceStatus({ surface: 'foods' });
      }
      return;
    }
    if (!shouldShowProtectedApp()) {
      renderInitialRoute();
      return;
    }
    if (!currentEditor) return;
    if (currentEditor.carbCalculatorOpen && currentEditor.carbCalculatorPicker === 'meals') {
      refreshCarbCalculatorLibrarySearch(getRoot()?.querySelector('[data-lee-lee-editor]'));
    }
    if (currentEditor.mode === 'settings') {
      const section = getRoot()?.querySelector('[aria-labelledby="lee-lee-sync-title"]');
      if (section) section.outerHTML = renderSyncStatusSection();
      const sharedSettingsStatus = syncStatus.sharedSettingsStatus;
      const patientStatus = getRoot()?.querySelector('[aria-labelledby="lee-lee-patient-title"] .lee_lee_diabetes_save_status');
      if (patientStatus && sharedSettingsStatus && !patientSettingsError && !patientSettingsMessage) {
        patientStatus.className = `lee_lee_diabetes_save_status lee_lee_diabetes_save_status--${sharedSettingsStatus.state}`;
        patientStatus.textContent = sharedSettingsStatus.message;
      }
    }
    if (currentEditor.mode === 'foods') {
      // Status notifications change the status line, not the library data.
      const status = getRoot()?.querySelector('.lee_lee_diabetes_top .lee_lee_diabetes_save_status');
      if (status) status.outerHTML = renderPersistenceStatus({ surface: 'foods' });
    }
    if (currentEditor.mode === 'history' || currentEditor.mode === 'reports' || currentEditor.mode === 'export') {
      renderKeepingScroll(() => {
        if (currentEditor.mode === 'history') renderHistory();
        else renderReports();
      });
    }
  }

  function logSyncDiagnosticSnapshot(label, status = syncStatus) {
    const diagnostics = syncRepository?.getSyncDiagnostics?.() || {};
    const summary = diagnostics.summary || {};
    console.info(label, {
      pendingTotal: status.pendingCount || 0,
      pendingRecords: status.recordPendingCount || 0,
      pendingSettings: status.sharedSettingsPendingCount || 0,
      pendingFoods: status.foodLibraryPendingCount || 0,
      conflicts: status.conflictCount || 0,
      realtime: status.realtimeStatus || 'idle',
      online: navigator.onLine,
      queuedItems: summary.total || 0,
      retryingItems: summary.retryingCount || 0,
    });
  }

  function runManualSyncNow() {
    if (manualSyncPromise) return manualSyncPromise;
    if (!syncRepository?.syncNow) {
      manualSyncState = { state: 'failed', message: 'Sync failed. Sync is not available.' };
      refreshCurrentViewForSync();
      return Promise.resolve(syncStatus);
    }
    if (!navigator.onLine) {
      syncStatus = syncRepository.getSyncStatus?.() || syncStatus;
      manualSyncState = summarizeSyncResult({ ...syncStatus, state: 'offline' });
      refreshCurrentViewForSync();
      return Promise.resolve(syncStatus);
    }
    manualSyncState = { state: 'syncing', message: 'Syncing...' };
    syncStatus = { ...(syncRepository.getSyncStatus?.() || syncStatus), state: 'syncing', message: 'Syncing...' };
    refreshCurrentViewForSync();
    logSyncDiagnosticSnapshot('[Sync] Starting full sync');
    manualSyncPromise = syncRepository.syncNow({ includeNeedsAttention: true }).then((nextStatus) => {
      syncStatus = nextStatus || syncRepository.getSyncStatus?.() || syncStatus;
      manualSyncState = summarizeSyncResult(syncStatus);
      logSyncDiagnosticSnapshot('[Sync] Completed', syncStatus);
      refreshCurrentViewForSync();
      return syncStatus;
    }).catch((error) => {
      console.info('[Sync] Failed', {
        message: error?.message || 'Sync failed.',
      });
      syncStatus = syncRepository.getSyncStatus?.() || syncStatus;
      manualSyncState = summarizeSyncResult(syncStatus, error);
      refreshCurrentViewForSync();
      return syncStatus;
    }).finally(() => {
      manualSyncPromise = null;
    });
    return manualSyncPromise;
  }

  async function init() {
    const root = getGateRoot();
    if (!root) return;
    window.addEventListener?.('scroll', saveSettingsUiState, { passive: true });
    window.addEventListener('scroll', updateFloatingNavOnScroll, { passive: true });
    document.addEventListener?.('visibilitychange', saveSettingsUiState);
    window.visualViewport?.addEventListener('resize', fitHistorySheetViewport);
    window.visualViewport?.addEventListener('scroll', fitHistorySheetViewport);
    window.addEventListener('resize', fitHistorySheetViewport);
    const headerToggle = document.getElementById('lee_lee_settings_toggle');
    headerToggle?.addEventListener('click', () => {
      if (!shouldShowProtectedApp()) return;
      if (currentEditor?.mode === 'settings') handleCancel();
      else renderSettings();
    });
    syncRepository = createSyncRepository();
    window.LeeLeeSensorUI?.init(syncRepository);
    if (syncRepository) {
      syncRepository.subscribe((nextStatus) => {
        updateAccessBoundary(nextStatus);
        refreshCurrentViewForSync();
      });
      // Do not await startup reconciliation before wiring the root
      // listeners below: offline/slow reconciles can hang, and a rendered
      // screen with dead tabs is the failure this prevents. The session
      // emit renders the first screen; reconciliation finishes behind it.
      const settleInitialization = () => {
        syncStatus = syncRepository.getSyncStatus();
        updateAccessBoundary(syncStatus);
        // Only a still-gated screen needs the initial route. Never yank
        // the user off Settings, an editor, or the tab they already chose
        // while reconciliation was running.
        if (root.querySelector('[data-access-gate]')) renderInitialRoute();
      };
      syncRepository.initialize().then(settleInitialization, settleInitialization);
    }
    if (!syncRepository) syncStatus.authResolved = true;
    updateAccessBoundary(syncStatus);
    const recheckAccess = (event) => {
      updateAccessBoundary(syncRepository?.getSyncStatus?.() || syncStatus);
      if (event?.type !== 'hashchange'
        || window.location.hash.replace(/^#\/?/, '') === 'lee-lees-tracker') refreshLimitedAuth();
      if (!shouldShowProtectedApp()) renderInitialRoute();
      else if (event?.type === 'pageshow') resetTodayEntryScroll();
    };
    window.addEventListener('hashchange', recheckAccess);
    window.addEventListener('pageshow', recheckAccess);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') recheckAccess();
    });
    root.addEventListener('pointerdown', (event) => {
      const eventTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
      carbDiscoveryPointer = ['favorites', 'recent', 'meals'].includes(currentEditor?.carbCalculatorPicker)
        ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false } : null;
      focusCarbCalculatorInputOnPointer(event);
      const useTarget = eventTarget?.closest?.('[data-action="use-carb-calculator-total"]');
      if (useTarget && shouldShowProtectedApp() && currentEditor?.carbCalculatorOpen === true && !useTarget.disabled) {
        event.preventDefault();
        pendingCarbCalculatorUsePointerId = event.pointerId;
        return;
      }
    }, true);
    root.addEventListener('pointermove', trackCarbDiscoveryMovement, { passive: true });
    root.addEventListener('focusin', (event) => {
      if (event.target.closest?.('[data-carb-item-editor]')) event.target.closest('[data-carb-item-editor]').querySelector('.lee_lee_diabetes_input--primed')?.classList.remove('lee_lee_diabetes_input--primed');
      if (event.target.closest?.('.lee_lee_diabetes_nav_shell')) getLibraryRoot()?.querySelector('.lee_lee_diabetes_nav_shell')?.classList.remove('is-scroll-hidden');
      if (event.target.closest?.('[data-carb-calculator]')) applyCarbCalculatorViewportFrame();
      if (event.target.matches?.('[name="carbFoodSearch"]')) dismissCarbDiscoveryOutside(event.target);
    });
    root.addEventListener('pointerup', (event) => {
      trackCarbDiscoveryMovement(event);
      if (pendingCarbCalculatorUsePointerId !== event.pointerId) return;
      pendingCarbCalculatorUsePointerId = null;
      const eventTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
      const useTarget = eventTarget?.closest?.('[data-action="use-carb-calculator-total"]');
      if (!useTarget || !shouldShowProtectedApp() || currentEditor?.carbCalculatorOpen !== true || useTarget.disabled) return;
      event.preventDefault();
      handleUseCarbCalculatorTotal(root, useTarget);
    }, true);
    root.addEventListener('pointercancel', () => {
      if (carbDiscoveryPointer) carbDiscoveryPointer.moved = true;
      pendingCarbCalculatorUsePointerId = null;
    }, true);
    const closeAddMenu = (refocus = false) => {
      const toggle = root.querySelector('.lee_lee_diabetes_floating_log[data-action="toggle-add-menu"][aria-expanded="true"]');
      if (!toggle) return;
      toggle.setAttribute('aria-expanded', 'false');
      const menu = root.querySelector('.lee_lee_diabetes_floating_menu');
      if (menu) menu.inert = true;
      if (refocus) toggle.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', (event) => {
      const eventTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
      if (eventTarget?.closest?.('.lee_lee_diabetes_floating_menu, .lee_lee_diabetes_floating_log')) return;
      closeAddMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeAddMenu(true);
    });
    root.addEventListener('click', (event) => {
      if (event.target.closest?.('[data-action="start-pre-meal-timer"], [data-action="restart-pre-meal-timer"]')) window.LeeLeeDeadlineAlerts?.unlock();
      focusCarbCalculatorInputOnPointer(event);
    }, true);
    document.addEventListener('keydown', (event) => {
      handleCarbCalculatorCarbsTab(event);
      if ((event.key === 'Enter' || event.key === ' ') && document.activeElement?.matches?.('[data-action="select-report-chart-point"]')) {
        event.preventDefault();
        document.activeElement.click();
      }
    }, true);
    root.addEventListener('click', (event) => {
      const eventTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
      if (event.detail === 0 || !carbDiscoveryPointer?.moved) dismissCarbDiscoveryOutside(eventTarget);
      carbDiscoveryPointer = null;
      const isChartPointTap = Boolean(eventTarget?.closest?.('[data-action="select-report-chart-point"], .lee_lee_diabetes_chart_tooltip'));
      if (currentEditor?.mode === 'reports' && selectedTrendPointId && !isChartPointTap) {
        selectedTrendPointId = '';
        if (!eventTarget?.closest?.('[data-action]')) {
          renderReports();
          return;
        }
      }
      const target = eventTarget?.closest?.('[data-action]');
      if (!target) return;
      const clickedAction = target.dataset.action;
      if (clickedAction === 'limited-sign-in' && isLimitedMode()) {
        if (currentEditor?.calculatorSession?.context === 'standalone') {
          rememberStandaloneCarbCalculatorState();
          disableCarbCalculatorModalViewport();
        }
        limitedSignInReturn = true;
        authError = '';
        authMessage = '';
        renderSignIn();
        return;
      }
      if (clickedAction === 'back-to-limited-calculator' && isLimitedMode()) {
        limitedSignInReturn = false;
        authError = '';
        authMessage = '';
        renderStandaloneCarbCalculator({ resumeSession: true });
        return;
      }
      // Access gate: protected app gets everything; limited mode gets only
      // the enumerated calculator/Foods actions; otherwise reset-password
      // is the sole reachable action. This sits above the diagnostics and
      // low-glucose handlers so they stay protected-only.
      if (!shouldShowProtectedApp()
        && !(isLimitedMode() && LIMITED_ACTIONS.has(clickedAction))
        && clickedAction !== 'reset-password') return;
      // Diagnostic copying must bypass the normal persisted Settings UI bookkeeping.
      if (target.dataset.action === 'copy-pending-settings-metadata') {
        copyPendingSharedSettingsDiagnostics(target);
        return;
      }
      if (target.dataset.action === 'recover-pending-settings') {
        recoverPendingSettings(target);
        return;
      }
      if (currentEditor?.mode === 'settings') saveSettingsUiState();
      const action = target.dataset.action;
      if (currentEditor?.calculatorSession?.context === 'standalone'
        && ['today', 'history', 'reports', 'foods', 'settings', 'choose-event-type', 'log-entry'].includes(action)) {
        rememberStandaloneCarbCalculatorState();
        disableCarbCalculatorModalViewport();
      }
      if (action === 'low-toggle-details') {
        const panel = target.closest('[data-low-glucose-episode]').querySelector('[data-low-details]');
        const expanded = target.getAttribute('aria-expanded') !== 'true';
        panel.hidden = !expanded;
        target.setAttribute('aria-expanded', String(expanded));
        target.querySelector('[data-low-disclosure-label]').textContent = expanded ? 'Less Details' : 'More Details';
        if (!expanded) panel.querySelectorAll('details[open]').forEach(details => { details.open = false; });
        return;
      }
      if (action?.startsWith('low-')) { handleLowGlucoseAction(action, target); return; }
      if (action === 'reset-password') {
        const form = target.closest('[data-auth-form]');
        const email = form?.elements.email?.value || '';
        if (!email) {
          authError = 'Enter the account email first.';
          authMessage = '';
          renderSignIn();
          return;
        }
        authError = '';
        authMessage = 'Sending reset email…';
        renderSignIn();
        syncRepository?.sendPasswordReset?.(email).then((result) => {
          authError = result?.error || '';
          authMessage = result?.ok ? 'Password reset email sent.' : (result?.notice || '');
          renderSignIn();
        });
        return;
      }
      if (action === 'edit-primary') {
        openPrimaryEditor(target.dataset.type);
      }
      if (action === 'extra') {
        openExtraEditor();
      }
      if (action === 'toggle-add-menu') {
        const menu = root.querySelector('.lee_lee_diabetes_floating_menu');
        const open = target.getAttribute('aria-expanded') !== 'true';
        target.setAttribute('aria-expanded', String(open));
        if (menu) menu.inert = !open;
        return;
      }
      if (action === 'log-entry') openNewLogEntryFromToday();
      if (action === 'open-saved-meal-builder') {
        foodLibraryError = '';
        clearFoodLibraryMessage();
        openSavedMealBuilder();
        return;
      }
      if (action === 'edit-saved-meal') {
        const meal = savedMeals.find((item) => item.id === target.dataset.id && !isLibraryItemDeleted(item));
        if (meal) openSavedMealBuilder(meal);
        return;
      }
      if (action === 'cancel-saved-meal-builder') {
        closeSavedMealBuilder();
        renderFoodLibrary();
        return;
      }
      if (action === 'save-saved-meal-builder') {
        saveSavedMealBuilder();
        return;
      }
      if (action === 'open-meal-builder-food-picker') {
        openMealBuilderFoodPicker();
        return;
      }
      if (action === 'return-to-saved-meal-builder') {
        if (!mealBuilderState) return;
        mealBuilderState.view = 'builder';
        renderFoodLibrary();
        requestAnimationFrame(() => getRoot()?.querySelector('[data-action="open-meal-builder-food-picker"]')?.focus({ preventScroll: true }));
        return;
      }
      if (action === 'select-meal-builder-food') {
        addFoodToSavedMealBuilder(target.dataset.id || '');
        return;
      }
      if (action === 'remove-meal-builder-component') {
        if (!mealBuilderState) return;
        mealBuilderState.components = mealBuilderState.components.filter((component) => component.id !== target.dataset.componentId);
        if (!mealBuilderState.components.length) mealBuilderState.mealCarbs = '';
        mealBuilderState.error = '';
        renderFoodLibrary();
        return;
      }
      if (action === 'toggle-saved-meal-favorite') {
        const meal = savedMeals.find((item) => item.id === target.dataset.id && !isLibraryItemDeleted(item));
        if (meal) {
          const scrollY = window.scrollY;
          const result = saveSavedMeal({ ...meal, favorite: !meal.favorite });
          foodLibraryError = result.error || '';
          if (result.meal && !result.error) showFoodLibraryMessage(result.meal.favorite ? 'Meal favorited.' : 'Meal removed from favorites.');
          else clearFoodLibraryMessage();
          if (result.error) renderFoodLibrary();
          else refreshFoodLibraryDiscoveryKeepingPlace('toggle-saved-meal-favorite', meal.id, scrollY);
        }
        return;
      }
      if (action === 'food-library-collection') {
        foodLibraryCollection = target.dataset.collection;
        foodLibrarySearch = '';
        foodLibraryVisibleCount = 20;
        root.querySelector('[name="foodLibrarySearch"]').value = '';
        refreshFoodLibraryDiscovery();
        root.querySelector(`[data-collection="${foodLibraryCollection}"]`)?.focus({ preventScroll: true });
        return;
      }
      if (action === 'food-library-show-more') {
        foodLibraryVisibleCount += 20;
        refreshFoodLibraryDiscovery();
        root.querySelector('[data-action="food-library-show-more"], [data-action="food-library-top"]')?.focus({ preventScroll: true });
        return;
      }
      if (action === 'food-library-top' || action === 'history-top') {
        const heading = root.querySelector('#lee-lee-diabetes-title');
        heading?.setAttribute('tabindex', '-1');
        heading?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (action === 'open-standalone-carb-calculator') {
        if (currentEditor?.mode === 'standalone-calculator') return;
        standaloneCalculatorReturnTo = { mode: currentEditor?.mode || 'today', dateKey: currentEditor?.dateKey };
        renderStandaloneCarbCalculator({ resumeSession: true, focusFoodsView: true });
        return;
      }
      if (action === 'clear-standalone-carb-calculator') {
        if (currentEditor?.calculatorSession?.context !== 'standalone') return;
        standaloneCarbCalculatorSession = createCarbCalculatorSession('standalone');
        renderStandaloneCarbCalculator();
        return;
      }
      if (action === 'open-carb-calculator') {
        const form = target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]');
        const scrollSnapshot = getScrollSnapshot();
        const session = currentEditor.calculatorSession;
        if (!session.initialized) {
          const initialCarbs = form?.elements?.mealCarbs?.value || '';
          if (!currentEditor.carbCalculatorRows.length && String(initialCarbs).trim() !== '' && normalizeNumber(initialCarbs) != null) {
            currentEditor.carbCalculatorRows = [normalizeCarbCalculatorRow({
              id: createId(), sourceType: 'manual', name: 'Entry carbs', qty: '1', carbs: initialCarbs,
            })];
          }
          session.initialized = true;
        }
        renderEditor({
          mode: currentEditor?.mode || 'log-entry',
          eventType: getEditorEventType(form),
          type: getEditorType(form),
          record: buildDraftFromEditor(form),
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: true,
          carbCalculatorRows: currentEditor.carbCalculatorRows,
          carbCalculatorPicker: '',
          carbCalculatorSearch: '',
          carbCalculatorScrollSnapshot: scrollSnapshot,
          preventFocusScroll: true,
          restoreScrollSnapshot: scrollSnapshot,
        });
        return;
      }
      if (action === 'close-carb-calculator') {
        closeCarbCalculator(root, target);
        return;
      }
      if (action === 'increase-carb-calculator-quantity' || action === 'decrease-carb-calculator-quantity') {
        const form = target.closest('[data-lee-lee-editor]');
        if (!form || !currentEditor) return;
        currentEditor.carbCalculatorRows = getCarbCalculatorRowsFromState().map(row => row.id === target.dataset.carbRowId
          ? { ...row, qty: String(normalizeCarbCalculatorQuantity(Math.max(1, Number(row.qty) + (action === 'increase-carb-calculator-quantity' ? 1 : -1)))) }
          : row);
        refreshCarbCalculatorQuantity(form, target.dataset.carbRowId);
        return;
      }
      if (action === 'remove-carb-calculator-row') {
        removeCarbCalculatorRowFromTarget(target, root);
        return;
      }
      if (action === 'open-carb-calculator-item-editor') {
        openCarbCalculatorItemEditor(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'));
        return;
      }
      if (action === 'edit-carb-calculator-row') {
        openCarbCalculatorItemEditor(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'), target.dataset.carbRowId || '');
        return;
      }
      if (action === 'cancel-carb-calculator-item-editor') {
        closeCarbCalculatorItemEditor(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'));
        return;
      }
      if (action === 'save-carb-calculator-item-editor') {
        saveCarbCalculatorItemEditor(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'));
        return;
      }
      if (action === 'use-carb-calculator-total') {
        handleUseCarbCalculatorTotal(root, target);
        return;
      }
      if (action === 'carb-search-shortcut') {
        const form = target.closest('[data-lee-lee-editor]');
        currentEditor.carbCalculatorPicker = currentEditor.carbCalculatorPicker === target.dataset.picker ? '' : target.dataset.picker;
        const input = form.querySelector('[name="carbFoodSearch"]');
        input.value = '';
        refreshCarbCalculatorLibrarySearch(form);
        return;
      }
      if (action === 'add-food-to-carb-calculator') {
        addFoodToCarbCalculator(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'), target.dataset.id);
        return;
      }
      if (action === 'add-saved-meal-to-carb-calculator') {
        addSavedMealToCarbCalculator(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'), target.dataset.id);
        return;
      }
      if (action === 'open-carb-food-editor' || action === 'cancel-carb-food-editor') {
        const form = target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]');
        currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
        currentEditor.carbCalculatorFoodEditorOpen = action === 'open-carb-food-editor';
        currentEditor.carbCalculatorFoodDraft = action === 'open-carb-food-editor' ? {} : null;
        renderEditor({
          mode: currentEditor?.mode || 'log-entry',
          eventType: getEditorEventType(form),
          type: getEditorType(form),
          record: buildDraftFromEditor(form),
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: true,
          carbCalculatorRows: currentEditor.carbCalculatorRows,
          mealComponents: currentEditor?.mealComponents || [],
          carbCalculatorTab: currentEditor?.carbCalculatorTab || 'foods',
          carbCalculatorSearch: currentEditor?.carbCalculatorSearch || '',
          carbCalculatorPicker: currentEditor?.carbCalculatorPicker || 'foods',
          carbCalculatorFoodEditorOpen: currentEditor.carbCalculatorFoodEditorOpen,
          carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
          preventFocusScroll: true,
        });
        return;
      }
      if (action === 'save-carb-food-editor') {
        saveFoodFromCarbCalculator(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'));
        return;
      }
      if (action === 'open-carb-meal-editor' || action === 'cancel-carb-meal-editor') {
        const form = target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]');
        currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
        currentEditor.carbCalculatorMealEditorOpen = action === 'open-carb-meal-editor';
        currentEditor.carbCalculatorMealId = '';
        if (action === 'cancel-carb-meal-editor' && currentEditor.calculatorSession?.context === 'standalone') currentEditor.carbCalculatorMealNameDraft = '';
        renderEditor({
          mode: currentEditor?.mode || 'log-entry',
          eventType: getEditorEventType(form),
          type: getEditorType(form),
          record: buildDraftFromEditor(form),
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: true,
          carbCalculatorRows: currentEditor.carbCalculatorRows,
          mealComponents: currentEditor?.mealComponents || [],
          carbCalculatorTab: currentEditor?.carbCalculatorTab || 'meals',
          carbCalculatorPicker: currentEditor?.carbCalculatorPicker || '',
          carbCalculatorSearch: currentEditor?.carbCalculatorSearch || '',
          carbCalculatorMealEditorOpen: currentEditor.carbCalculatorMealEditorOpen,
          carbCalculatorMealId: '',
          carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
          preventFocusScroll: true,
          focusAction: action === 'cancel-carb-meal-editor' ? 'open-carb-meal-editor' : undefined,
        });
        return;
      }
      if (action === 'save-carb-meal-editor') {
        saveMealFromCarbCalculator(target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]'));
        return;
      }
      if (action === 'toggle-context-panel') {
        const field = target.closest('[data-context-field]');
        // While no context is chosen the panel starts open and picking one
        // is the form's first job; a header tap must not close it and cost
        // two extra taps to get back to the options.
        const typeInput = field?.querySelector('input[name="type"]');
        if (!typeInput?.value && target.getAttribute('aria-expanded') === 'true') return;
        setContextPanelOpen(field, target.getAttribute('aria-expanded') !== 'true');
        return;
      }
      if (action === 'choose-context') {
        const form = target.closest('[data-lee-lee-editor]');
        const typeInput = form?.elements.type;
        if (!form || !typeInput || target.disabled) return;
        if (typeInput.value === target.dataset.contextType) {
          setContextPanelOpen(target.closest('[data-context-field]'), false);
          return;
        }
        typeInput.value = target.dataset.contextType;
        typeInput.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      if (action === 'choose-event-type') {
        openEventEditor(target.dataset.eventType || DEFAULT_EVENT_TYPE);
      }
      if (action === 'today') {
        renderHome();
      }
      if (action === 'history') {
        resetHistoryVisibleWindow();
        renderHistory();
      }
      if (action === 'reports') {
        renderReports();
      }
      if (action === 'foods') {
        clearFoodLibraryMessage();
        foodLibraryError = '';
        renderFoodLibrary();
      }
      if (action === 'settings') {
        if (currentEditor?.mode === 'settings') {
          handleCancel();
          return;
        }
        renderSettings('', currentEditor?.mode === 'plan-confirmation' ? currentEditor.pendingPlan : null);
      }
      if (action === 'save-pre-meal-settings') {
        savePreMealTimerSettings(target.closest('[data-plan-editor]'));
      }
      if (action === 'adjust-pre-meal-duration') {
        const form = target.closest('[data-plan-editor]');
        const input = form?.elements.preMealTimerDuration;
        if (input) input.value = Math.min(60, Math.max(1, Number(input.value || 15) + Number(target.dataset.delta || 0)));
      }
      if (action === 'open-pre-meal-timer') {
        renderPreMealTimerModal(getPurposeAwareTimer());
      }
      if (action === 'close-pre-meal-timer' || action === 'dismiss-pre-meal-timer') {
        if (action === 'dismiss-pre-meal-timer' && currentEditor?.mode === 'pre-meal-conflict' && currentEditor.pendingTimerRecord) {
          const record = currentEditor.pendingTimerRecord;
          const duration = currentEditor.timerDurationMinutes;
          target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
          renderPreMealTimerOffer(record, duration);
          return;
        }
        if (window.LeeLeePreMealTimer?.getTimer()?.status === 'completed') window.LeeLeePreMealTimer.dismiss();
        if (target.closest('.lee_lee_diabetes_pre_meal_timer_modal')) target.closest('.lee_lee_diabetes_pre_meal_timer_modal').remove();
        renderHome();
      }
      if (action === 'start-pre-meal-timer') {
        startPreMealTimerFromOffer();
        return;
      }
      if (action === 'not-now-pre-meal-timer') {
        target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
        renderHome();
        return;
      }
      if (action === 'stop-pre-meal-timer') {
        const timer = getPurposeAwareTimer();
        if (timer?.status === 'active') renderPreMealTimerStopConfirmation(timer);
        return;
      }
      if (action === 'cancel-stop-pre-meal-timer') {
        target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
        renderPreMealTimerModal(getPurposeAwareTimer());
        return;
      }
      if (action === 'confirm-stop-pre-meal-timer') {
        window.LeeLeePreMealTimer?.stop();
        target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
        renderHome();
        return;
      }
      if (action === 'adjust-pre-meal-timer') {
        const timer = window.LeeLeePreMealTimer?.adjustMinutes(Number(target.dataset.delta || 0));
        if (timer) {
          target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
          renderPreMealTimerModal(timer);
        }
      }
      if (action === 'keep-pre-meal-timer') {
        target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
        renderPreMealTimerModal(getPurposeAwareTimer());
      }
      if (action === 'restart-pre-meal-timer') {
        const pendingTimerRecord = currentEditor?.pendingTimerRecord;
        const active = getPurposeAwareTimer();
        if (active?.purpose === 'low-glucose-recheck') {
          const episode = records.find(item => item.id === active.episodeId);
          if (episode && !persistLowGlucoseRecord({ ...episode, lowGlucoseEpisode: { ...episode.lowGlucoseEpisode, pendingRecheck: null } })) return;
        }
        const service = window.LeeLeePreMealTimer;
        const record = pendingTimerRecord;
        const settings = service?.getSettings();
        const timer = service?.start({ durationMinutes: settings?.durationMinutes, sourceEntryId: record?.id, sourceEntry: record });
        target.closest('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
        if (timer) renderPreMealTimerModal(timer);
      }
      if (action === 'cancel') {
        handleCancel();
      }
      if (action === 'review-plan') {
        reviewPlanChange(target.closest('[data-plan-editor]'));
        return;
      }
      if (action === 'back-to-editor') {
        renderEditor({
          mode: currentEditor?.mode || 'extra',
          eventType: currentEditor?.pendingRecord?.eventType || currentEditor?.eventType,
          type: currentEditor?.pendingRecord?.type || currentEditor?.type,
          record: currentEditor?.pendingRecord || currentEditor?.originalRecord || {},
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: false,
          carbCalculatorRows: currentEditor?.carbCalculatorRows || [],
        });
      }
      if (action === 'confirm-save' && currentEditor?.pendingRecord) {
        const pendingRecord = currentEditor.pendingRecord;
        const duplicateMessage = getDuplicateScheduledContextMessage(pendingRecord);
        if (duplicateMessage) {
          renderEditor({
            mode: currentEditor?.mode || 'log-entry',
            eventType: pendingRecord.eventType,
            type: pendingRecord.type,
            record: pendingRecord,
            returnTo: currentEditor?.returnTo || null,
            returnDateKey: currentEditor?.returnDateKey || null,
            error: duplicateMessage,
            carbCalculatorOpen: false,
            carbCalculatorRows: currentEditor?.carbCalculatorRows || [],
          });
          return;
        }
        const saved = upsertRecord(pendingRecord);
        renderAfterRecordChange(pendingRecord);
        showSuccessConfirmation('Record saved.');
        maybeOfferPreMealTimer(pendingRecord, saved.existingRecord, saved);
      }
      if (action === 'confirm-plan') {
        activatePendingPlan();
      }
      if (action === 'retry-save') {
        retrySave();
        if (!isLimitedMode()) runManualSyncNow();
      }
      if (action === 'export-backup') {
        exportDataBackup();
      }
      if (action === 'export-csv') {
        exportCsvData();
      }
      if (action === 'import-backup') {
        root.querySelector('[data-backup-import]')?.click();
      }
      if (action === 'confirm-import') {
        confirmImportBackup();
      }
      if (action === 'history-date') {
        renderHistoryDay(target.dataset.date);
      }
      if (action === 'reset-history-filters') {
        clearHistoryFilters();
      }
      if (action === 'edit-record') {
        openRecordEditor(target.dataset.id);
      }
      if (action === 'edit-today-record') {
        openRecordEditor(target.dataset.id, 'today');
      }
      if (action === 'delete-record') {
        deleteRecord(target.dataset.id, target.dataset.returnTo);
      }
      if (action === 'cancel-delete') {
        if (currentEditor?.returnTo === 'today') renderHome();
        else renderHistoryDay(currentEditor?.returnDateKey || getLocalDateKey());
      }
      if (action === 'confirm-delete-record') {
        confirmDeleteRecord();
      }
      if (action === 'save-patient-settings') {
        savePatientSettings(target.closest('[data-plan-editor]'));
      }
      if (action === 'save-history-preference') {
        saveHistoryPreference(target.closest('[data-plan-editor]'));
      }
      if (action === 'save-food-library-item') {
        const panel = target.closest('[data-food-library-editor]');
        const draft = collectFoodLibraryEditorDraft(panel);
        const id = panel?.querySelector('[name="foodId"]')?.value || '';
        const result = saveFoodLibraryItem({
          ...draft,
          sourceType: id ? undefined : 'user',
        });
        foodLibraryError = result.error || '';
        if (result.food && !result.error) showFoodLibraryMessage('Food saved.');
        else clearFoodLibraryMessage();
        if (result.food && !result.error) clearFoodLibraryDraft();
        renderFoodLibrary(result.error
          ? {
            foodLibraryEditorOpen: true,
            foodLibraryEditorId: result.food?.id || id,
            foodLibraryEditorDraft: { ...draft, id: result.food?.id || draft.id || '' },
          }
          : {});
      }
      if (action === 'open-food-library-editor') {
        foodLibraryError = '';
        clearFoodLibraryMessage();
        renderFoodLibrary({ foodLibraryEditorOpen: true, foodLibraryEditorDraft: readFoodLibraryDraft()?.draft || null });
      }
      if (action === 'cancel-food-library-editor') {
        foodLibraryError = '';
        const draft = currentEditor?.foodLibraryEditorDraft || readFoodLibraryDraft()?.draft;
        if (!currentEditor?.foodLibraryEditorId && foodLibraryDraftHasMeaningfulData(draft) && !window.confirm('Discard this food draft?')) return;
        clearFoodLibraryDraft();
        currentEditor.foodLibraryEditorDraft = null;
        renderFoodLibrary();
      }
      if (action === 'edit-food-library-item') {
        const food = foodLibrary.find((item) => item.id === target.dataset.id);
        if (food) {
          foodLibraryError = '';
          clearFoodLibraryMessage();
          renderFoodLibrary({ foodLibraryEditorOpen: true, foodLibraryEditorId: food.id, foodLibraryEditorDraft: null });
        }
      }
      if (action === 'select-report-chart-point') {
        selectedTrendPointId = target.dataset.chartPointId || '';
        renderReports();
      }
      if (action === 'toggle-food-favorite') {
        const food = foodLibrary.find((item) => item.id === target.dataset.id);
        const scrollY = window.scrollY;
        const result = food ? saveFoodLibraryItem({ ...food, favorite: !food.favorite }) : null;
        foodLibraryError = result?.error || '';
        if (currentEditor?.carbCalculatorOpen) {
          const form = target.closest('[data-lee-lee-editor]') || root.querySelector('[data-lee-lee-editor]');
          const results = form.querySelector('[data-carb-library-list]');
          const scrollTop = results?.scrollTop || 0;
          refreshCarbCalculatorLibrarySearch(form);
          if (result?.error) showEditorError(form, result.error);
          if (results) {
            results.scrollTop = scrollTop;
            const star = [...results.querySelectorAll('[data-action="toggle-food-favorite"]')].find(button => button.dataset.id === target.dataset.id);
            (star || results).focus({ preventScroll: true });
          }
        } else if (result?.error) {
          renderFoodLibrary();
        } else if (food) {
          refreshFoodLibraryDiscoveryKeepingPlace('toggle-food-favorite', food.id, scrollY);
        }
      }
      if (action === 'delete-food-library-item') {
        const food = foodLibrary.find((item) => item.id === target.dataset.id);
        if (food && window.confirm(`Delete ${food.name}? History entries will keep their saved food snapshot.`)) {
          if (softDeleteLibraryItem('food', food.id)) {
            foodLibraryError = '';
            showFoodLibraryMessage('Food deleted.');
          } else {
            foodLibraryError = LIBRARY_SAVE_ERROR;
            clearFoodLibraryMessage();
          }
          renderFoodLibrary();
        }
      }
      if (action === 'delete-saved-meal') {
        const meal = savedMeals.find((item) => item.id === target.dataset.id);
        if (meal && window.confirm(`Delete ${meal.name}?`)) {
          if (softDeleteLibraryItem('saved-meal', meal.id)) {
            foodLibraryError = '';
            showFoodLibraryMessage('Saved meal deleted.');
          } else {
            foodLibraryError = LIBRARY_SAVE_ERROR;
            clearFoodLibraryMessage();
          }
          renderFoodLibrary();
        }
      }
      if (action === 'save-device-identity') {
        const form = target.closest('[data-plan-editor]');
        const value = form?.elements.deviceIdentity?.value || '';
        syncRepository?.setDeviceIdentity?.(value);
        syncStatus = syncRepository?.getSyncStatus?.() || syncStatus;
        renderSettings();
      }
      if (action === 'sync-now') {
        runManualSyncNow();
      }
      if (action === 'copy-episode-json') {
        copyEpisodeJson(target);
      }
      if (action === 'copy-insulin-plan-diagnostics') {
        copyInsulinPlanDiagnostics();
      }
      if (action === 'copy-settings-section-info') {
        copySettingsSectionInfo(target.dataset.diagnosticSection || '');
      }
      if (action === 'copy-all-settings-diagnostics') {
        copyAllSettingsDiagnostics();
      }
      if (action === 'begin-local-migration') {
        beginLocalMigration(target.dataset.startedFrom || currentEditor?.mode || 'settings');
      }
      if (action === 'resume-migration') {
        beginLocalMigration(migrationFlow.startedFrom || 'settings');
      }
      if (action === 'dismiss-migration-prompt') {
        saveSharedSyncMigrationMetadata({
          promptDismissed: true,
          promptDismissedAt: new Date().toISOString(),
        });
        renderHome();
      }
      if (action === 'dismiss-shared-settings-migration') {
        syncRepository?.setSharedSettingsMigration?.({
          prompted: true,
          dismissedAt: new Date().toISOString(),
        });
        renderInitialRoute();
      }
      if (action === 'upload-shared-settings') {
        syncRepository?.saveSharedSettings?.({
          ...getLocalSharedSettings(),
          version: syncRepository?.getSharedSettings?.()?.version || null,
        });
        syncRepository?.setSharedSettingsMigration?.({
          prompted: true,
          completed: true,
          completedAt: new Date().toISOString(),
        });
        patientSettingsMessage = navigator.onLine
          ? 'Saved on this device — waiting for sync confirmation.'
          : 'Offline — waiting to sync.';
        renderInitialRoute();
      }
      if (action === 'continue-migration-success') {
        const metadata = getSharedSyncMigrationMetadata();
        if (!metadata.welcomeShown) {
          renderSharedSyncWelcome();
        } else if (migrationFlow.startedFrom === 'settings') {
          renderSettings();
        } else {
          renderHome();
        }
      }
      if (action === 'continue-shared-sync-welcome') {
        saveSharedSyncMigrationMetadata({
          welcomeShown: true,
          welcomeShownAt: new Date().toISOString(),
        });
        if (migrationFlow.startedFrom === 'settings') {
          renderSettings();
        } else {
          renderHome();
        }
      }
      if (action === 'review-conflicts') {
        saveSettingsUiState();
        renderConflicts();
        window.scrollTo?.(0, 0);
      }
      if (action === 'select-all-conflicts') {
        conflictSelection = new Set(syncRepository?.getConflicts?.().map((conflict) => conflict.recordId) || []);
        renderConflicts();
      }
      if (action === 'select-no-conflicts') {
        conflictSelection = new Set();
        renderConflicts();
      }
      if (action === 'bulk-keep-shared') {
        resolveSelectedConflicts('keep-shared');
      }
      if (action === 'bulk-use-local') {
        resolveSelectedConflicts('use-local');
      }
      if (action === 'keep-shared-version') {
        syncRepository?.keepSharedVersion?.(target.dataset.id).then(() => {
          syncStatus = syncRepository.getSyncStatus();
          conflictSelection.delete(target.dataset.id);
          renderConflicts();
        });
      }
      if (action === 'use-local-version') {
        syncRepository?.useLocalVersion?.(target.dataset.id).then(() => {
          syncStatus = syncRepository.getSyncStatus();
          conflictSelection.delete(target.dataset.id);
          renderConflicts();
        });
      }
      if (action === 'restore-record') {
        restoreRecord(target.dataset.id);
      }
      if (action === 'sign-out') {
        syncRepository?.signOut?.().then(() => {
          updateAccessBoundary(syncRepository.getSyncStatus());
          window.LandosWorld?.navigateHome?.({ replace: true });
        }).catch(() => {
          patientSettingsError = 'Unable to sign out right now. Please try again.';
          refreshCurrentViewForSync();
        });
      }
      if (action === 'print-report') {
        window.print();
      }
      if (action === 'open-history-filters') {
        openHistoryFilters();
      }
      if (action === 'cancel-history-filters') {
        closeHistoryFilters();
      }
      if (action === 'apply-history-filters') {
        applyHistoryFilters();
      }
      if (action === 'clear-history-filters') {
        clearHistoryFilters();
      }
      if (action === 'load-older-history') {
        loadOlderHistory();
      }
    });
    root.addEventListener('toggle', (event) => {
      if (!event.target.matches?.('details[data-settings-accordion][data-settings-key]')) return;
      saveSettingsUiState();
    }, true);
    root.addEventListener('submit', (event) => {
      if (!event.target.matches('[data-auth-form], [data-device-identity-form], [data-lee-lee-editor], [data-plan-editor]')) return;
      event.preventDefault();
      if (event.target.matches('[data-auth-form]')) {
        const email = event.target.elements.email.value;
        const password = event.target.elements.password.value;
        authError = '';
        authMessage = 'Signing in…';
        renderSignIn();
        Promise.resolve(syncRepository?.signIn?.(email, password))
          .then((result) => {
            authMessage = '';
            authError = result?.error || '';
            syncStatus = syncRepository.getSyncStatus();
            if (authError) renderSignIn();
            else renderInitialRoute();
          })
          .catch((error) => {
            authMessage = '';
            authError = window.LeeLeeTrackerSync.describeSignInError(error);
            syncStatus = syncRepository?.getSyncStatus?.() || syncStatus;
            renderSignIn();
          });
        return;
      }
      if (event.target.matches('[data-device-identity-form]')) {
        if (isLimitedMode()) return;
        const value = event.target.elements.deviceIdentity.value;
        if (!value) {
          renderDeviceIdentitySetup('Choose who normally uses this device.');
          return;
        }
        syncRepository?.setDeviceIdentity?.(value);
        syncStatus = syncRepository?.getSyncStatus?.() || syncStatus;
        renderInitialRoute();
        return;
      }
      if (isLimitedMode()) return;
      if (!shouldShowProtectedApp()) {
        renderInitialRoute();
        return;
      }
      if (event.target.matches('[data-plan-editor]')) {
        reviewPlanChange(event.target);
        return;
      }
      if (currentEditor?.calculatorSession?.context === 'standalone' || currentEditor?.carbCalculatorOpen) return;
      handleSave(event.target);
    });
    root.addEventListener('scroll', (event) => {
      if (carbDiscoveryPointer) carbDiscoveryPointer.moved = true;
      const dialog = event.target.closest?.('[data-food-library-fields]');
      if (dialog && currentEditor?.mode === 'foods' && currentEditor.foodLibraryEditorOpen && !currentEditor.foodLibraryEditorId) {
        currentEditor.foodLibraryEditorScrollTop = dialog.scrollTop;
        writeFoodLibraryDraft(currentEditor.foodLibraryEditorDraft || collectFoodLibraryEditorDraft(dialog.closest('[data-food-library-editor]')), dialog.scrollTop);
      }
    }, true);
    root.addEventListener('input', (event) => {
      const limited = isLimitedMode();
      if (!shouldShowProtectedApp() && !limited) return;
      if (event.target.matches?.('[data-limited-manual-ratio]')) {
        const form = event.target.closest('[data-standalone-calculator]');
        if (limited && form && currentEditor?.calculatorSession?.context === 'standalone') {
          limitedManualRatioDraft = event.target.value;
          refreshLimitedManualRatioResult(form);
        }
        return;
      }
      if (mealBuilderState && event.target.name === 'mealBuilderName') {
        mealBuilderState.name = event.target.value;
        mealBuilderState.error = '';
        showMealBuilderError('');
        return;
      }
      if (mealBuilderState && event.target.name === 'mealBuilderEmoji') {
        mealBuilderState.emoji = event.target.value;
        return;
      }
      if (mealBuilderState && event.target.name === 'mealBuilderCarbs') {
        mealBuilderState.mealCarbs = event.target.value;
        mealBuilderState.error = '';
        showMealBuilderError('');
        refreshMealBuilderTotals();
        return;
      }
      if (mealBuilderState && event.target.name === 'mealBuilderFoodSearch') {
        mealBuilderState.foodSearch = event.target.value;
        const results = root.querySelector('[data-meal-builder-food-results]');
        if (results) results.innerHTML = renderMealBuilderFoodResults(mealBuilderState.foodSearch);
        return;
      }
      if (mealBuilderState && event.target.matches('[data-meal-builder-component-carbs]')) {
        const component = mealBuilderState.components.find((item) => item.id === event.target.dataset.componentId);
        if (!component) return;
        component.carbTotalDraft = event.target.value;
        const amount = normalizeNumber(event.target.value);
        const valid = amount != null && amount >= 0;
        event.target.setAttribute('aria-invalid', String(!valid));
        if (valid) {
          Object.assign(component, normalizeMealComponent({ ...component, quantity: 1, carbsPerServing: amount, carbTotal: amount }));
          delete component.carbTotalDraft;
        }
        mealBuilderState.error = '';
        showMealBuilderError('');
        refreshMealBuilderTotals();
        return;
      }
      const foodLibraryPanel = event.target.closest('[data-food-library-editor]');
      if (foodLibraryPanel) {
        currentEditor.foodLibraryEditorDraft = collectFoodLibraryEditorDraft(foodLibraryPanel);
        if (!currentEditor.foodLibraryEditorId) writeFoodLibraryDraft(currentEditor.foodLibraryEditorDraft, currentEditor.foodLibraryEditorScrollTop || 0);
        return;
      }
      const carbFoodPanel = event.target.closest('[data-carb-calculator] .lee_lee_diabetes_carb_editor_panel');
      if (carbFoodPanel && currentEditor?.carbCalculatorFoodEditorOpen) {
        currentEditor.carbCalculatorFoodDraft = collectFoodLibraryEditorDraft(carbFoodPanel);
        return;
      }
      if (event.target.name === 'carbItemQty') {
        event.target.setCustomValidity('');
        refreshCarbItemPreview(event.target.closest('[data-lee-lee-editor]'));
        return;
      }
      if (event.target.name === 'foodLibrarySearch') {
        foodLibrarySearch = event.target.value;
        foodLibraryVisibleCount = 20;
        refreshFoodLibraryDiscovery();
        return;
      }
      const planForm = event.target.closest('[data-plan-editor]');
      if (planForm) {
        if (!limited) rememberPlanDraftFromSettingsForm(planForm);
        return;
      }
      const form = event.target.closest('[data-lee-lee-editor]');
      if (!form) return;
      if (limited && currentEditor?.calculatorSession?.context !== 'standalone') return;
      if (event.target.closest('[data-carb-item-editor]')) { refreshCarbItemPreview(form); return; }
      if (event.target.name === 'carbFoodSearch') {
        refreshCarbCalculatorLibrarySearch(form);
        return;
      }
      if (!limited && event.target.name === 'mealCarbs') {
        currentEditor.mealComponents = [];
        // A manually replaced total becomes the starting amount next time.
        currentEditor.carbCalculatorRows = [];
        currentEditor.calculatorSession.initialized = false;
      }
      if (!limited && event.target.name === 'insulinUnits') {
        form.dataset.userEditedInsulin = 'true';
        delete form.dataset.autofilledInsulin;
        delete form.dataset.autofilledInsulinUnits;
        if (currentEditor) {
          currentEditor.userEditedInsulin = true;
          currentEditor.autofilledInsulinUnits = null;
        }
      }
      updateEditorState(form);
    });
    root.addEventListener('change', (event) => {
      const limited = isLimitedMode();
      if (!shouldShowProtectedApp() && !limited) return;
      if (event.target.matches?.('[data-limited-manual-ratio]')) {
        const form = event.target.closest('[data-standalone-calculator]');
        if (limited && form && currentEditor?.calculatorSession?.context === 'standalone') {
          limitedManualRatioDraft = event.target.value;
          refreshLimitedManualRatioResult(form);
        }
        return;
      }
      const foodLibraryPanel = event.target.closest('[data-food-library-editor]');
      if (foodLibraryPanel) {
        currentEditor.foodLibraryEditorDraft = collectFoodLibraryEditorDraft(foodLibraryPanel);
        if (!currentEditor.foodLibraryEditorId) writeFoodLibraryDraft(currentEditor.foodLibraryEditorDraft, currentEditor.foodLibraryEditorScrollTop || 0);
        return;
      }
      const confirmCheck = event.target.closest('[data-plan-confirm-check]');
      if (confirmCheck && !limited) {
        const confirmButton = root.querySelector('[data-action="confirm-plan"]');
        if (confirmButton) confirmButton.disabled = !confirmCheck.checked;
        return;
      }
      const planForm = event.target.closest('[data-plan-editor]');
      if (planForm) {
        if (!limited) rememberPlanDraftFromSettingsForm(planForm);
        return;
      }
      const form = event.target.closest('[data-lee-lee-editor]');
      if (!form) return;
      if (limited && currentEditor?.calculatorSession?.context !== 'standalone') return;
      if (event.target.closest('[data-carb-item-editor]')) { refreshCarbItemPreview(form); return; }
      if (!limited && event.target.name === 'eventType') {
        currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
        renderEditor({
          mode: currentEditor?.mode || 'log-entry',
          eventType: event.target.value,
          record: buildDraftFromEditor(form),
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: currentEditor?.carbCalculatorOpen === true,
          carbCalculatorRows: currentEditor.carbCalculatorRows,
          carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || null,
        });
        return;
      }
      if (!limited && event.target.name === 'type') {
        const previousType = currentEditor.type;
        const nextType = event.target.value;
        if (currentEditor.id && ((previousType === 'Low Glucose') !== (nextType === 'Low Glucose'))) {
          event.target.value = previousType;
          updateEditorState(form);
          showEditorError(form, 'Keep this saved entry in its original context. Record a separate entry for a different event.');
          return;
        }
        currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
        let draft = buildDraftFromEditor(form);
        if ((previousType === 'Low Glucose') !== (nextType === 'Low Glucose')) {
          draft = clearLowGlucoseInsulin(draft);
          delete draft.lowGlucoseEpisode;
          currentEditor.userEditedInsulin = false;
          currentEditor.autofilledInsulinUnits = null;
        }
        draft.type = nextType;
        renderEditor({
          mode: currentEditor?.mode || 'log-entry',
          eventType: draft.eventType,
          record: draft,
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: currentEditor?.carbCalculatorOpen === true,
          carbCalculatorRows: currentEditor.carbCalculatorRows,
          carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || null,
        });
        const nextForm = root.querySelector('[data-lee-lee-editor]');
        if (!currentEditor.id && getEditorType(nextForm)) nextForm.elements.bloodSugar?.focus();
        return;
      }
      updateEditorState(form);
    });
    root.addEventListener('change', (event) => {
      if (!shouldShowProtectedApp()) return;
      if (event.target.matches('[data-backup-import]')) {
        handleBackupImport(event.target.files?.[0]);
        event.target.value = '';
      }
      if (event.target.matches('[name="deviceIdentity"][data-current-device-identity]')) {
        const saveButton = root.querySelector('[data-action="save-device-identity"]');
        if (saveButton) saveButton.hidden = event.target.value === event.target.dataset.currentDeviceIdentity;
        return;
      }
      const conflictCheckbox = event.target.closest('[data-conflict-select]');
      if (conflictCheckbox) {
        const id = conflictCheckbox.dataset.conflictSelect;
        if (conflictCheckbox.checked) conflictSelection.add(id);
        else conflictSelection.delete(id);
        renderConflicts();
        return;
      }
      const historyForm = event.target.closest('[data-history-filters]');
      if (historyForm) {
        updateHistoryFilters(historyForm);
      }
      const historyDraftForm = event.target.closest('[data-history-filter-draft]');
      if (historyDraftForm) {
        updateHistoryDraftFilters(historyDraftForm);
      }
      if (event.target.closest('[data-reports-filters]') || event.target.matches('[name="layout"][data-filter-scope="reports"], [name="view"][data-filter-scope="reports"]')) {
        if (event.target.matches('[name="view"][data-filter-scope="reports"]')) selectedTrendPointId = '';
        updateReportOptions(root);
      }
    });
    root.addEventListener('keydown', (event) => {
      if (currentEditor?.carbCalculatorMealEditorOpen) return;
      const lowDialog = shouldShowProtectedApp() ? root.querySelector('[data-low-dialog]') : null;
      if (lowDialog && event.key === 'Escape') {
        event.preventDefault();
        lowDialog.querySelector('[data-action="low-back-initial"], [data-action="low-done"]')?.click();
        return;
      }
      if (lowDialog && event.key === 'Tab') {
        const buttons = [...lowDialog.querySelectorAll('button:not([disabled])')];
        const index = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        return;
      }
      if (!shouldShowProtectedApp() && !isLimitedMode()) return;
      if (mealBuilderState && event.key === 'Escape') {
        event.preventDefault();
        if (mealBuilderState.view === 'picker') {
          mealBuilderState.view = 'builder';
          renderFoodLibrary();
          return;
        }
        closeSavedMealBuilder();
        renderFoodLibrary();
        return;
      }
      if (mealBuilderState && event.key === 'Tab') {
        const dialog = root.querySelector('[data-meal-builder]');
        const focusable = [...(dialog?.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])') || [])]
          .filter((element) => !element.closest('[hidden]'));
        if (focusable.length) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (shouldShowProtectedApp() && currentEditor?.mode === 'pre-meal-stop-confirm') {
        if (event.key === 'Escape') {
          event.preventDefault();
          root.querySelector('.lee_lee_diabetes_pre_meal_timer_modal')?.remove();
          renderPreMealTimerModal(getPurposeAwareTimer());
          return;
        }
        if (event.key === 'Tab') {
          const focusable = [...root.querySelectorAll('.lee_lee_diabetes_pre_meal_timer_panel--stop-confirm button:not([disabled])')];
          if (focusable.length) {
            const currentIndex = focusable.indexOf(document.activeElement);
            const nextIndex = event.shiftKey
              ? (currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1)
              : (currentIndex === focusable.length - 1 ? 0 : currentIndex + 1);
            event.preventDefault();
            focusable[nextIndex]?.focus();
          }
          return;
        }
      }
      if (shouldShowProtectedApp() && historyFilterSheetOpen && event.key === 'Escape') {
        event.preventDefault();
        closeHistoryFilters();
        return;
      }
      if (currentEditor?.carbCalculatorOpen === true && !currentEditor.carbCalculatorItemEditorMode && event.key === 'Escape' && (currentEditor?.carbCalculatorPicker || currentEditor?.carbCalculatorSearch)) {
        event.preventDefault();
        const form = root.querySelector('[data-lee-lee-editor]');
        currentEditor.carbCalculatorPicker = '';
        form.querySelector('[name="carbFoodSearch"]').value = '';
        refreshCarbCalculatorLibrarySearch(form);
        return;
      }
      if (currentEditor?.carbCalculatorOpen === true && currentEditor?.carbCalculatorFoodEditorOpen && event.key === 'Escape') {
        event.preventDefault();
        const form = root.querySelector('[data-lee-lee-editor]');
        currentEditor.carbCalculatorRows = collectCarbCalculatorRowsFromForm(form);
        currentEditor.carbCalculatorFoodEditorOpen = false;
        currentEditor.carbCalculatorFoodDraft = null;
        renderEditor({
          mode: currentEditor?.mode || 'log-entry',
          eventType: getEditorEventType(form),
          type: getEditorType(form),
          record: buildDraftFromEditor(form),
          returnTo: currentEditor?.returnTo || null,
          returnDateKey: currentEditor?.returnDateKey || null,
          carbCalculatorOpen: true,
          carbCalculatorRows: currentEditor.carbCalculatorRows,
          mealComponents: currentEditor?.mealComponents || [],
          carbCalculatorTab: currentEditor?.carbCalculatorTab || 'foods',
          carbCalculatorPicker: currentEditor?.carbCalculatorPicker || 'foods',
          carbCalculatorFoodEditorOpen: false,
          carbCalculatorFoodDraft: null,
          carbCalculatorScrollSnapshot: currentEditor?.carbCalculatorScrollSnapshot || getScrollSnapshot(),
          preventFocusScroll: true,
        });
        return;
      }
      if (currentEditor?.carbCalculatorOpen === true && event.key === 'Escape' && currentEditor?.carbCalculatorItemEditorMode) {
        event.preventDefault();
        closeCarbCalculatorItemEditor(root.querySelector('[data-lee-lee-editor]'));
        return;
      }
      if (currentEditor?.carbCalculatorOpen === true && event.key === 'Escape') {
        event.preventDefault();
        closeCarbCalculator(root, root.querySelector('[data-carb-calculator]'));
        return;
      }
      if (currentEditor?.carbCalculatorOpen === true && event.key === 'Enter' && event.target?.name === 'carbFoodSearch') {
        event.preventDefault();
        return;
      }
      if (event.defaultPrevented || handleCarbCalculatorCarbsTab(event)) return;
      if (shouldShowProtectedApp()) trapHistorySheetFocus(event);
    });
    window.addEventListener('storage', handleExternalStorageUpdate);
    window.addEventListener('online', () => {
      if (window.LandoWorldBuildMetadata?.environment === 'local-auth-preview') return;
      refreshLimitedAuth();
      if (shouldShowProtectedApp() && shouldAutomaticallyContinueMigration()) scheduleMigrationContinuation(250);
    });
    requestPersistentStorage();
    renderInitialRoute();
  }

  window.LeeLeeTrackerStorage = {
    storageKey: TRACKER_STORAGE_KEY,
    schemaVersion: TRACKER_SCHEMA_VERSION,
    loadTrackerData,
    saveTrackerData,
    updateTrackerData,
    getActiveInsulinPlan,
    mergeTrackerDocuments,
    validateBackupPayload,
    createBackupDocument,
    helpers: window.LeeLeeTrackerDoseHelper,
  };

  window.LeeLeeTrackerSharedSettings = {
    schemaVersion: SHARED_SETTINGS_SCHEMA_VERSION,
    settingsInventory: LLT_SETTINGS_INVENTORY.map((item) => ({ ...item })),
    createSharedSettingsSnapshot: ({ document, plan } = {}) => createSharedSettingsSnapshot({
      settings: document?.settings || trackerData.settings || {},
      plan: plan || (document ? ((document.insulinPlans || []).find((item) => item.id === document.activeInsulinPlanId) || document.insulinPlans?.[0]) : getCurrentPlan()),
      version: null,
    }),
    applySharedSettingsToDocument,
    createSharedInsulinPlanSnapshot,
  };

  window.LeeLeeTrackerVerification = {
    statuses: { ...INSULIN_PLAN_VERIFICATION_STATUSES },
    getDoseAffectingInsulinPlanSnapshot,
    compareInsulinPlansForVerification,
    getHistoricalPlanForRecord,
    buildCalculationAuditState,
    evaluateInsulinPlanVerification,
    getInsulinPlanVerification,
    buildInsulinPlanDiagnosticsPackage,
    buildSettingsDiagnosticsPackage,
    buildPendingSharedSettingsDiagnosticsPackage,
    getSettingsSectionDiagnostic,
  };

  window.LeeLeeTrackerDebug = {
    getSyncDiagnostics() {
      return syncRepository?.getSyncDiagnostics?.() || null;
    },
    getSyncStatus() {
      return syncRepository?.getSyncStatus?.() || syncStatus;
    },
  };

  window.LeeLeeTrackerReports = {
    getRecordEventDateKey,
    getRecordTimestamp,
    getRecordActualInsulin,
    sortRecordsChronologically,
    groupRecordsByLocalDate,
    filterRecordsByDateRange,
    filterRecordsByEntryType,
    resolveReportRange,
    filterRecordsByResolvedReportRange,
    getReportDateKeys,
    getInclusiveCalendarDayCount,
    getReportDayCount,
    calculateDailySummary,
    calculateReportSummary,
    calculateContextAverages,
    buildAveragesReport,
    buildTrendSeries,
    getRecordCarbs,
    getGlucoseTargetRange,
    buildClinicalLog,
    buildDetailedReport,
    formatTime,
    formatBloodSugar,
    formatInsulin,
    getEntryCardContent,
    renderEntryCardContent,
    renderTimelineItem,
    renderHistoryRecord,
    getTodaysActivityRecords,
    getVisibleHistoryGroups,
    getHistoryFilterCount,
    getHistoryVisibleSummary,
    getDailySummaryCacheSize,
    buildClinicalReport,
    buildDetailedReportData,
    renderReportDocument,
    formatRelativeSyncTime,
    getFriendlySyncStatus,
    getTopSyncStatusForSurface,
    summarizeSyncResult,
    formatLowGlucoseEpisodeSummary,
    lowGlucoseEpisodesDiffer,
    buildLowGlucoseEpisodeCopyText,
    getConflictRows,
    renderConflictCard,
    getMigrationSessionSummary,
    reportRegistry: REPORT_REGISTRY.map(({ id, title, description, printLayout }) => ({ id, title, description, printLayout })),
  };

  window.LeeLeeTrackerAccess = {
    getState: resolveAccess,
    resetTodayEntryScroll,
    enter() {
      updateAccessBoundary(syncRepository?.getSyncStatus?.() || syncStatus);
      refreshLimitedAuth();
      if (!shouldShowProtectedApp() || getGateRoot()?.querySelector('[data-auth-form], [data-access-gate]')) renderInitialRoute();
    },
  };
  document.addEventListener('DOMContentLoaded', init);
})();
