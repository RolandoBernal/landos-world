import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const projectRoot = path.resolve(new URL('..', import.meta.url).pathname);
const moduleSource = fs.readFileSync(path.join(projectRoot, 'js/tire-pressure-calculator.js'), 'utf8');
const fixture = JSON.parse(fs.readFileSync(new URL('fixtures/tire-pressure-calculator-export.json', import.meta.url), 'utf8'));
const STORAGE_KEY = 'lando-world:tire-pressure-calculator:v1';

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    failSet: false,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (this.failSet) throw new Error('QuotaExceededError');
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); },
    raw(key) { return values.get(key); },
  };
}

function loadModuleSandbox(storage = createStorage()) {
  const documentStub = {
    readyState: 'complete',
    getElementById: () => null,
    querySelector: () => null,
    addEventListener: () => {},
  };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    document: documentStub,
    window: {
      localStorage: storage,
      addEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    },
  };
  sandbox.window.document = documentStub;
  vm.createContext(sandbox);
  vm.runInContext(moduleSource, sandbox, { filename: 'js/tire-pressure-calculator.js' });
  return { app: sandbox.window.LandoTPC, sandbox };
}

function loadModule(storage = createStorage()) {
  return loadModuleSandbox(storage).app;
}

const app = loadModule();
const MANDALORIAN = { frontMm: 35, rearMm: 35, setup: 'tubeless', weightLb: 20 };

/* ---------------- pressure model ---------------- */

test('anchor: Mandalorian 35/35 greenway at 220 lb system weight is 45 front / 49 rear', () => {
  // rideMath.ts calibration: K=1620 is set so this case lands at 45/49.
  // Conditions from the source comment: Mandalorian (35/35 tubeless, 20 lb
  // bike) at 220 lb total system weight => rider weight 200 lb, greenway
  // surface (factor 1.0), endurance ride type (factor 1.0), dry.
  const result = app.computePressures(MANDALORIAN, 200, 'greenway', 'endurance', false);
  assert.equal(result.systemWeightLb, 220);
  assert.equal(result.front.psi, 45);
  assert.equal(result.rear.psi, 49);
});

test('46/54 load split: front always reads lower than rear at equal widths', () => {
  const result = app.computePressures(MANDALORIAN, 200, 'greenway', 'endurance', false);
  assert.ok(result.front.psi < result.rear.psi);
  assert.equal(result.front.low, result.front.psi - 2);
  assert.equal(result.rear.high, result.rear.psi + 2);
});

test('surface and ride-type factors move pressures in the documented directions', () => {
  const base = app.computePressures(MANDALORIAN, 200, 'greenway', 'endurance', false);
  const smooth = app.computePressures(MANDALORIAN, 200, 'smooth', 'endurance', false);
  const gravel = app.computePressures(MANDALORIAN, 200, 'gravel', 'endurance', false);
  const recovery = app.computePressures(MANDALORIAN, 200, 'greenway', 'recovery', false);
  const tempo = app.computePressures(MANDALORIAN, 200, 'greenway', 'tempo', false);
  assert.ok(smooth.front.psi > base.front.psi, 'smooth 1.05 raises pressure');
  assert.ok(gravel.front.psi < base.front.psi, 'gravel 0.87 lowers pressure');
  assert.ok(recovery.front.psi < base.front.psi, 'recovery 0.97 lowers pressure');
  assert.ok(tempo.front.psi > base.front.psi, 'tempo 1.03 raises pressure');
  // Gravel widens the suggested range to ±3 psi.
  assert.equal(gravel.front.low, gravel.front.psi - 3);
  assert.equal(gravel.front.high, gravel.front.psi + 3);
});

test('tubes add exactly +2 psi over the same tubeless case (uncapped band)', () => {
  // Wide tires at a light system weight keep both setups far from caps/floor.
  const bike = { frontMm: 42, rearMm: 42, setup: 'tubeless', weightLb: 21 };
  const tubeless = app.computePressures(bike, 150, 'greenway', 'endurance', false);
  const tubed = app.computePressures({ ...bike, setup: 'tubes' }, 150, 'greenway', 'endurance', false);
  assert.equal(tubed.front.psi, tubeless.front.psi + 2);
  assert.equal(tubed.rear.psi, tubeless.rear.psi + 2);
});

test('18 psi floor: a very light rider on very wide tires never goes below 18', () => {
  const bike = { frontMm: 60, rearMm: 60, setup: 'tubeless', weightLb: 15 };
  const result = app.computePressures(bike, 50, 'gravel', 'recovery', false);
  assert.equal(result.front.psi, 18);
  assert.equal(result.rear.psi, 18);
});

test('caps: tubeless 65 psi below 32 mm and 60 psi at 32 mm and wider', () => {
  const narrow = app.computePressures({ frontMm: 25, rearMm: 25, setup: 'tubeless', weightLb: 20 }, 400, 'smooth', 'tempo', false);
  assert.equal(narrow.front.psi, 65);
  assert.equal(narrow.front.capped, true);
  const wide = app.computePressures({ frontMm: 35, rearMm: 35, setup: 'tubeless', weightLb: 20 }, 400, 'smooth', 'tempo', false);
  assert.equal(wide.rear.psi, 60);
  assert.equal(wide.rear.capped, true);
});

test('cap: tubed setups are held at 110 psi', () => {
  const result = app.computePressures({ frontMm: 25, rearMm: 25, setup: 'tubes', weightLb: 17.5 }, 400, 'smooth', 'tempo', false);
  assert.equal(result.front.psi, 110);
  assert.equal(result.rear.psi, 110);
  assert.equal(result.front.capped, true);
});

/* ---------------- unit conversion ---------------- */

test('psi <-> bar conversion and rounding', () => {
  assert.equal(app.fmtPressure(45, false), '45');
  assert.equal(app.fmtPressure(45, true), '3.10');
  assert.equal(app.fmtPressure(49, true), '3.38');
  assert.ok(Math.abs(app.barToPsi(app.psiToBar(45)) - 45) < 1e-9);
  assert.ok(Math.abs(app.psiToBar(14.5037738) - 1) < 1e-9);
});

test('lb <-> kg conversion and rounding', () => {
  assert.equal(app.fmtWeight(215, false), '215 lb');
  assert.equal(app.fmtWeight(215, true), '97.5 kg');
  assert.equal(app.fmtWeight(17.5, false), '17.5 lb');
  assert.ok(Math.abs(app.kgToLb(app.lbToKg(215)) - 215) < 1e-9);
  assert.equal(app.lbToKg(2.2046226218).toFixed(4), '1.0000');
});

/* ---------------- wet rule ---------------- */

const wetWeather = { ok: true, condition: null, precipChancePct: 55 };
const dryWeather = { ok: true, condition: 'Clear', precipChancePct: 10 };

test('wet rule: applies only when the toggle is on AND rain chance is at least 40%', () => {
  assert.equal(app.wetAdjustmentApplies(true, wetWeather), true);
  assert.equal(app.wetAdjustmentApplies(true, { ok: true, condition: null, precipChancePct: 40 }), true);
  assert.equal(app.wetAdjustmentApplies(false, wetWeather), false);
  assert.equal(app.wetAdjustmentApplies(true, dryWeather), false);
  assert.equal(app.wetAdjustmentApplies(true, { ok: false, condition: null, precipChancePct: 90 }), false);
  assert.equal(app.wetAdjustmentApplies(true, null), false);
});

test('wet rule: a rain-family condition counts as wet even without a rain chance', () => {
  assert.equal(app.isWetWeather('Rain', null), true);
  assert.equal(app.isWetWeather('Thunderstorm', 0), true);
  assert.equal(app.isWetWeather('Clear', null), false);
  assert.equal(app.isWetWeather(null, null), false);
});

test('wet adjustment drops pressures by 5%', () => {
  const dry = app.computePressures(MANDALORIAN, 200, 'greenway', 'endurance', false);
  const wet = app.computePressures(MANDALORIAN, 200, 'greenway', 'endurance', true);
  assert.ok(wet.front.psi < dry.front.psi);
  assert.ok(wet.rear.psi < dry.rear.psi);
  // 45 * 0.95 = 42.75 -> 43; 49 * 0.95 = 46.55 -> 47 (model rounds after scaling).
  assert.equal(wet.front.psi, 43);
  assert.equal(wet.rear.psi, 47);
});

/* ---------------- derivations spot checks ---------------- */

test('hydration, fueling, clothing and duration follow the prototype rules', () => {
  assert.equal(app.hydrationPlan(120, 'endurance', null).bottles, 2);
  assert.equal(app.hydrationPlan(60, 'recovery', null).bottles, 1);
  assert.equal(app.hydrationPlan(120, 'endurance', 90).bottles, 2);
  const fueling = app.fuelingPlan(180, 'endurance');
  assert.equal(fueling.carbsLow, 45);
  assert.equal(fueling.totalHigh, 180);
  assert.ok(app.clothingFor(40, null).includes('Thermal tights or bib tights'));
  assert.ok(app.clothingFor(70, 60).includes('Rain jacket — rain is likely'));
  assert.equal(app.formatDuration(45), '45 min');
  assert.equal(app.formatDuration(180), '3 hr');
  assert.equal(app.formatDuration(150), '2 hr 30 min');
});

/* ---------------- storage ---------------- */

test('loadState returns the neutral empty first-run state when nothing is stored', () => {
  const loaded = app.loadState(createStorage());
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.bikes.length, 0);
  assert.equal(loaded.data.riderWeightLb, 200);
  assert.equal(loaded.data.location.cityId, 'nashville');
  assert.equal(loaded.data.prefs.bikeId, null);
  assert.equal(loaded.data.prefs.wetAdjust, false);
});

test('loadState protects unreadable or invalid stored values', () => {
  for (const raw of ['not json', '{"version":2}', '{"version":1,"bikes":"nope"}', '[]', '{"version":1,"bikes":[],"riderWeightLb":900,"location":{"mode":"city","cityId":"nashville","label":"x","lat":null,"lon":null},"prefs":{"bikeId":null,"surface":"greenway","rideType":"endurance","durationMin":120,"unitSystem":"imperial","wetAdjust":false}}']) {
    const loaded = app.loadState(createStorage({ [STORAGE_KEY]: raw }));
    assert.equal(loaded.status, 'blocked', raw);
  }
});

test('saveData + loadState round-trips a populated garage', () => {
  const storage = createStorage();
  const prepared = app.prepareImport(app.emptyData(), fixture, { replace: false });
  assert.equal(prepared.ok, true);
  assert.equal(app.saveData(prepared.data, storage), true);
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  // deepEqual across vm realms compares prototypes loosely via JSON shape:
  assert.equal(JSON.stringify(loaded.data), JSON.stringify(prepared.data));
});

test('saveData returns false on a write failure and leaves the old value intact', () => {
  const storage = createStorage();
  const first = app.prepareImport(app.emptyData(), fixture, { replace: false });
  assert.equal(app.saveData(first.data, storage), true);
  const before = storage.raw(STORAGE_KEY);
  storage.failSet = true;
  const other = app.emptyData();
  assert.equal(app.saveData(other, storage), false);
  assert.equal(storage.raw(STORAGE_KEY), before);
});

/* ---------------- import validation (spec §3.2 + §3.4 fixture) ---------------- */

test('§3.4 fixture: the live garage import validates and round-trips field-for-field', () => {
  const check = app.validateImportValue(fixture);
  assert.equal(check.ok, true, check.error);
  assert.equal(check.data.bikes.length, 5);
  assert.equal(check.data.bikes[1].name, fixture.bikes[1].name);
  assert.equal(check.data.bikes[1].frontMm, 42); // El Viento is 42/42 live, not the 45/40 seed
  assert.equal(check.data.bikes[1].rearMm, 42);
  assert.equal(check.data.riderWeightLb, 215);
  assert.equal(check.data.location.label, 'Nashville, Tennessee');
  assert.equal(check.data.prefs.bikeId, 1);
  assert.equal(check.data.prefs.surface, 'greenway');
  assert.equal(check.data.prefs.durationMin, 180);
  assert.equal(check.data.prefs.wetAdjust, true);
  // Export of the imported data reproduces the fixture payload exactly,
  // plus the derived nextBikeId high-water mark (fixture ids run 1..5,
  // so the next id handed out is 6 — ids are never reused).
  // (Compared with sorted keys so file formatting cannot mask a field diff.)
  const canonical = (v) => (Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
      : JSON.stringify(v));
  const exported = app.buildExport(check.data, fixture.exportedAt);
  assert.equal(canonical(exported), canonical({ ...fixture, nextBikeId: 6 }));
});

test('§3.4 fixture: Mandalorian anchor pressures at the fixture rider weight', () => {
  const check = app.validateImportValue(fixture);
  const mandalorian = check.data.bikes.find((b) => b.frontMm === 35 && b.rearMm === 35);
  const result = app.computePressures(mandalorian, check.data.riderWeightLb, 'greenway', 'endurance', false);
  assert.equal(result.systemWeightLb, 235);
  assert.equal(result.front.psi, 47);
  assert.equal(result.rear.psi, 51);
  // Metric conversion of the anchor case (200 lb rider) is clean bar values.
  const anchor = app.computePressures(mandalorian, 200, 'greenway', 'endurance', false);
  assert.equal(app.fmtPressure(anchor.front.psi, true), '3.10');
  assert.equal(app.fmtPressure(anchor.rear.psi, true), '3.38');
});

test('import validation rejects bad files with reasons', () => {
  const bad = (mutate) => {
    const value = JSON.parse(JSON.stringify(fixture));
    mutate(value);
    return app.validateImportValue(value);
  };
  assert.equal(bad((v) => { v.version = 2; }).ok, false);
  assert.equal(bad((v) => { v.bikeCount = 4; }).ok, false);
  assert.equal(bad((v) => { v.bikes[0].frontMm = 12; }).ok, false);
  assert.equal(bad((v) => { v.bikes[0].frontMm = 33.5; }).ok, false);
  assert.equal(bad((v) => { v.bikes[0].setup = 'hookless'; }).ok, false);
  assert.equal(bad((v) => { v.bikes[0].brake = 'coaster'; }).ok, false);
  assert.equal(bad((v) => { v.bikes[0].weightLb = 75; }).ok, false);
  assert.equal(bad((v) => { v.bikes[0].name = '  '; }).ok, false);
  assert.equal(bad((v) => { v.bikes[1].id = v.bikes[0].id; }).ok, false);
  assert.equal(bad((v) => { v.riderWeightLb = 20; }).ok, false);
  assert.equal(bad((v) => { v.prefs.bikeId = 99; }).ok, false);
  assert.equal(bad((v) => { v.prefs.surface = 'tarmac'; }).ok, false);
  assert.equal(bad((v) => { v.prefs.durationMin = 601; }).ok, false);
  assert.equal(bad((v) => { v.prefs.unitSystem = 'si'; }).ok, false);
  assert.equal(bad((v) => { v.prefs.wetAdjust = 'yes'; }).ok, false);
  assert.equal(bad((v) => { v.location.mode = 'saved'; }).ok, false);
  assert.equal(bad((v) => { v.location.cityId = 'memphis'; }).ok, false);
  assert.equal(app.validateImportValue(null).ok, false);
  assert.equal(app.validateImportValue('nope').ok, false);
});

test('prepareImport requires replace confirmation over a non-empty garage', () => {
  const current = app.validateImportValue(fixture).data;
  const refused = app.prepareImport(current, fixture, { replace: false });
  assert.equal(refused.ok, false);
  assert.equal(refused.needsReplace, true);
  const allowed = app.prepareImport(current, fixture, { replace: true });
  assert.equal(allowed.ok, true);
});

test('a rejected import leaves existing data intact and editable', () => {
  const storage = createStorage();
  const current = app.validateImportValue(fixture).data;
  assert.equal(app.saveData(current, storage), true);
  const before = storage.raw(STORAGE_KEY);
  const prepared = app.prepareImport(current, { version: 1, bikeCount: 0, bikes: 'bad' }, { replace: true });
  assert.equal(prepared.ok, false);
  // The caller only writes on ok — stored data is untouched and still loads.
  assert.equal(storage.raw(STORAGE_KEY), before);
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.bikes.length, 5);
});

test('a simulated write failure during import leaves the old stored value in place', () => {
  const storage = createStorage();
  const current = app.validateImportValue(fixture).data;
  assert.equal(app.saveData(current, storage), true);
  const before = storage.raw(STORAGE_KEY);
  const prepared = app.prepareImport(current, { ...app.buildExport(app.emptyData()), bikeCount: 0 }, { replace: true });
  assert.equal(prepared.ok, true);
  storage.failSet = true;
  assert.equal(app.saveData(prepared.data, storage), false);
  assert.equal(storage.raw(STORAGE_KEY), before);
  assert.equal(app.loadState(storage).data.bikes.length, 5);
});

/* ---------------- cross-tab freshness (review fix 1) ---------------- */

const TAB_BIKE = { id: 1, name: 'Tab A Bike', frontMm: 32, rearMm: 32, setup: 'tubeless', brake: 'disc', weightLb: 18 };

test('stale tab: a ride-surface change planned against fresh storage does not erase a bike added by another tab', () => {
  const storage = createStorage();
  const tabA = loadModule(storage);
  const tabB = loadModule(storage);
  // Both tabs load the same (empty) store; tab B's in-memory copy is now
  // the stale snapshot its old whole-store write would have persisted.
  tabA.loadState(storage);
  tabB.loadState(storage);
  // Tab A adds a bike (the UI add-bike mutator pattern).
  const added = tabA.mutateData((fresh) => ({ ...fresh, bikes: [...fresh.bikes, TAB_BIKE], prefs: { ...fresh.prefs, bikeId: TAB_BIKE.id } }), storage);
  assert.equal(added.ok, true);
  // Tab B, still holding the stale empty store, changes the ride surface
  // (the updatePrefs mutator pattern). Pre-fix, commit() wrote tab B's
  // whole in-memory store and the bike disappeared.
  const changed = tabB.mutateData((fresh) => ({ ...fresh, prefs: { ...fresh.prefs, surface: 'gravel' } }), storage);
  assert.equal(changed.ok, true);
  const loaded = tabB.loadState(storage);
  assert.equal(loaded.data.bikes.length, 1);
  assert.equal(loaded.data.bikes[0].name, 'Tab A Bike');
  assert.equal(loaded.data.prefs.surface, 'gravel');
  assert.equal(loaded.data.prefs.bikeId, TAB_BIKE.id);
});

test('stale tab: weight, units, wet and location mutations from a stale tab preserve bikes saved by another tab', () => {
  const storage = createStorage();
  const tabA = loadModule(storage);
  const tabB = loadModule(storage);
  tabA.loadState(storage);
  tabB.loadState(storage);
  assert.equal(tabA.mutateData((fresh) => ({ ...fresh, bikes: [...fresh.bikes, TAB_BIKE] }), storage).ok, true);
  // Each of these is the mutator shape its UI write path uses.
  assert.equal(tabB.mutateData((fresh) => ({ ...fresh, riderWeightLb: 180 }), storage).ok, true);
  assert.equal(tabB.mutateData((fresh) => ({ ...fresh, prefs: { ...fresh.prefs, unitSystem: 'metric' } }), storage).ok, true);
  assert.equal(tabB.mutateData((fresh) => ({ ...fresh, prefs: { ...fresh.prefs, wetAdjust: true } }), storage).ok, true);
  assert.equal(tabB.mutateData((fresh) => ({ ...fresh, location: { mode: 'city', cityId: 'chicago', label: 'Chicago, Illinois', lat: 41.85003, lon: -87.65005 } }), storage).ok, true);
  assert.equal(tabB.mutateData((fresh) => ({ ...fresh, bikes: fresh.bikes.filter((b) => b.id !== 99) }), storage).ok, true);
  const loaded = tabB.loadState(storage);
  assert.equal(loaded.data.bikes.length, 1);
  assert.equal(loaded.data.riderWeightLb, 180);
  assert.equal(loaded.data.prefs.unitSystem, 'metric');
  assert.equal(loaded.data.prefs.wetAdjust, true);
  assert.equal(loaded.data.location.cityId, 'chicago');
});

test('stale tab: editing a bike deleted by another tab conflicts and writes nothing', () => {
  const storage = createStorage();
  const tabA = loadModule(storage);
  const tabB = loadModule(storage);
  tabA.loadState(storage);
  tabB.loadState(storage);
  assert.equal(tabA.mutateData((fresh) => ({ ...fresh, bikes: [...fresh.bikes, TAB_BIKE] }), storage).ok, true);
  // Tab A deletes the bike; tab B then tries to edit it (the saveEditBike
  // mutator returns null when its target is gone from the fresh store).
  assert.equal(tabA.mutateData((fresh) => ({ ...fresh, bikes: fresh.bikes.filter((b) => b.id !== TAB_BIKE.id) }), storage).ok, true);
  const before = storage.raw(STORAGE_KEY);
  const edit = tabB.mutateData((fresh) => (fresh.bikes.some((b) => b.id === TAB_BIKE.id)
    ? { ...fresh, bikes: fresh.bikes.map((b) => (b.id === TAB_BIKE.id ? { ...b, name: 'Renamed' } : b)) }
    : null), storage);
  assert.equal(edit.ok, false);
  assert.equal(edit.conflict, true);
  assert.equal(storage.raw(STORAGE_KEY), before);
});

test('stale tab: replace-style writes (import / reset) are refused after another tab saves, then allowed after a refresh', () => {
  const storage = createStorage();
  const tabA = loadModule(storage);
  const tabB = loadModule(storage);
  tabA.loadState(storage);
  tabB.loadState(storage);
  assert.equal(tabA.mutateData((fresh) => ({ ...fresh, bikes: [...fresh.bikes, TAB_BIKE] }), storage).ok, true);
  // Tab B has not re-read storage since tab A saved: its replace is stale.
  assert.equal(tabB.replaceIsStale(storage), true);
  const refused = tabB.replaceData(tabB.emptyData(), storage);
  assert.equal(refused.ok, false);
  assert.equal(refused.stale, true);
  // The other tab's bike survived the refused replace.
  assert.equal(tabB.loadState(storage).data.bikes.length, 1);
  // After the refresh, tab B's known state is current and replace works.
  const allowed = tabB.replaceData(tabB.emptyData(), storage);
  assert.equal(allowed.ok, true);
  assert.equal(tabB.loadState(storage).data.bikes.length, 0);
});

test('stale tab: selecting a bike deleted by another tab is rejected, refreshes to the fresh garage, and never locks editing on reload', () => {
  const storage = createStorage();
  const tabA = loadModule(storage);
  const tabB = loadModule(storage);
  tabA.loadState(storage);
  tabB.loadState(storage);
  const bikeX = { ...TAB_BIKE, id: 2, name: 'Bike X' };
  // Fresh garage: bikes 1 and 2, bike 1 selected.
  assert.equal(tabA.mutateData((fresh) => ({ ...fresh, bikes: [TAB_BIKE, bikeX], prefs: { ...fresh.prefs, bikeId: TAB_BIKE.id } }), storage).ok, true);
  // Tab A deletes bike X (the deleteBike mutator pattern).
  assert.equal(tabA.mutateData((fresh) => {
    const bikes = fresh.bikes.filter((b) => b.id !== bikeX.id);
    const prefs = fresh.prefs.bikeId === bikeX.id ? { ...fresh.prefs, bikeId: bikes[0] ? bikes[0].id : null } : fresh.prefs;
    return { ...fresh, bikes, prefs };
  }, storage).ok, true);
  const before = storage.raw(STORAGE_KEY);
  // Stale tab B still shows bike X's button and selects it. This is the
  // pre-fix updatePrefs mutator shape: merge the patch over the fresh
  // prefs with no existence check. The write path itself must refuse it.
  const attempt = tabB.mutateData((fresh) => {
    const bike = fresh.bikes.find((b) => b.id === fresh.prefs.bikeId) || fresh.bikes[0] || null;
    return { ...fresh, prefs: { ...fresh.prefs, bikeId: fresh.prefs.bikeId ?? (bike ? bike.id : null), bikeId: bikeX.id } };
  }, storage);
  // (a) The write is rejected; no stored value contains the dangling bikeId.
  assert.equal(attempt.ok, false);
  assert.equal(attempt.conflict, true);
  assert.equal(storage.raw(STORAGE_KEY), before);
  const stored = JSON.parse(storage.raw(STORAGE_KEY));
  assert.notEqual(stored.prefs.bikeId, bikeX.id);
  // (b) Tab B adopts / refreshes to the fresh garage.
  assert.equal(attempt.data.bikes.length, 1);
  assert.equal(attempt.data.bikes[0].id, TAB_BIKE.id);
  assert.equal(attempt.data.prefs.bikeId, TAB_BIKE.id);
  // (c) The stored value passes the app's own validation and a simulated
  // reload does not enter the protected state — editing stays enabled.
  assert.equal(tabB.validateDataValue(stored), null);
  const reloaded = tabB.loadState(storage);
  assert.equal(reloaded.status, 'ok');
  assert.equal(reloaded.data.bikes.length, 1);
  assert.equal(reloaded.data.prefs.bikeId, TAB_BIKE.id);
});

test('stale tab: applyPrefsPatch rejects a deleted bike, accepts a live bike, and validates the resulting prefs', () => {
  const tab = loadModule(createStorage());
  const fresh = {
    ...tab.emptyData(),
    bikes: [TAB_BIKE],
    prefs: { ...tab.emptyData().prefs, bikeId: TAB_BIKE.id },
  };
  assert.equal(typeof tab.applyPrefsPatch, 'function');
  // A bikeId that is not in the fresh garage is rejected outright.
  assert.equal(tab.applyPrefsPatch(fresh, { bikeId: 99 }), null);
  // A live bike and ordinary ride prefs still apply, and validate cleanly.
  const byBike = tab.applyPrefsPatch(fresh, { bikeId: TAB_BIKE.id });
  assert.equal(byBike.prefs.bikeId, TAB_BIKE.id);
  assert.equal(tab.validateDataValue(byBike), null);
  const bySurface = tab.applyPrefsPatch(fresh, { surface: 'gravel' });
  assert.equal(bySurface.prefs.surface, 'gravel');
  assert.equal(bySurface.prefs.bikeId, TAB_BIKE.id);
  // Defense in depth: a patch whose result would fail validation (an
  // unknown surface here) is refused rather than written.
  assert.equal(tab.applyPrefsPatch(fresh, { surface: 'tarmac' }), null);
});

test('mutateData adopts fresh data on a write failure and writes nothing', () => {
  const storage = createStorage();
  const tab = loadModule(storage);
  tab.loadState(storage);
  assert.equal(tab.mutateData((fresh) => ({ ...fresh, bikes: [...fresh.bikes, TAB_BIKE] }), storage).ok, true);
  const before = storage.raw(STORAGE_KEY);
  storage.failSet = true;
  const failed = tab.mutateData((fresh) => ({ ...fresh, prefs: { ...fresh.prefs, surface: 'gravel' } }), storage);
  assert.equal(failed.ok, false);
  assert.equal(failed.writeFailed, true);
  assert.equal(failed.data.bikes.length, 1);
  assert.equal(storage.raw(STORAGE_KEY), before);
});

/* ---------------- current-location weather by coordinates (review fix 3) ---------------- */

function weatherStub(calls) {
  return {
    getWeatherForLocation: async (location) => {
      calls.byLocation.push(location);
      return {
        status: 'ready',
        snapshot: {
          locationName: location.locationName, currentConditionLabel: 'Clear',
          currentTemperature: 62, apparentTemperature: 62, windSpeed: 7,
          todayHigh: 68, precipitationProbability: 10, fetchedAt: 0, timezone: 'America/Chicago',
        },
      };
    },
    getWeather: async (name) => { calls.byName.push(name); return { status: 'error', snapshot: null }; },
  };
}

test('weather: GPS success with a failed place-name lookup fetches by coordinates, never by the string "Current location"', async () => {
  const { app: tpc, sandbox } = loadModuleSandbox(createStorage());
  const calls = { byLocation: [], byName: [] };
  sandbox.window.LandosWeatherService = weatherStub(calls);
  // The stored current-location record a failed reverse-geocode produces.
  const location = { mode: 'current', cityId: 'nashville', label: 'Current location', lat: 36.163, lon: -86.782 };
  const weather = await tpc.fetchWeatherFor(location);
  assert.equal(weather.ok, true);
  assert.equal(calls.byLocation.length, 1);
  assert.equal(calls.byLocation[0].latitude, 36.163);
  assert.equal(calls.byLocation[0].longitude, -86.782);
  assert.deepEqual(calls.byName, []);
});

test('weather: GPS success with a resolved label still fetches by coordinates; the label is display-only', async () => {
  const { app: tpc, sandbox } = loadModuleSandbox(createStorage());
  const calls = { byLocation: [], byName: [] };
  sandbox.window.LandosWeatherService = weatherStub(calls);
  const location = { mode: 'current', cityId: 'nashville', label: 'Franklin, Tennessee', lat: 35.925, lon: -86.869 };
  const weather = await tpc.fetchWeatherFor(location);
  assert.equal(weather.ok, true);
  assert.equal(weather.placeLabel, 'Franklin, Tennessee');
  assert.equal(calls.byLocation.length, 1);
  assert.equal(calls.byLocation[0].latitude, 35.925);
  assert.equal(calls.byLocation[0].longitude, -86.869);
  assert.equal(calls.byLocation[0].locationName, 'Franklin, Tennessee');
  assert.deepEqual(calls.byName, []);
});

test('weather: "Current location" is never sent as a place query even without coordinates', async () => {
  const { app: tpc, sandbox } = loadModuleSandbox(createStorage());
  const calls = { byLocation: [], byName: [] };
  sandbox.window.LandosWeatherService = weatherStub(calls);
  const weather = await tpc.fetchWeatherFor({ mode: 'current', cityId: 'nashville', label: 'Current location', lat: null, lon: null });
  assert.equal(weather.ok, false);
  assert.deepEqual(calls.byName, []);
  assert.equal(tpc.weatherLocationFor({ mode: 'city', cityId: 'chicago', label: 'Chicago, Illinois', lat: 41.85003, lon: -87.65005 }).latitude, 41.85003);
});

/* ---------------- shipped-code hygiene ---------------- */

test('shipped TPC code contains no personal garage data and no dropdowns', () => {
  const js = moduleSource;
  const css = fs.readFileSync(path.join(projectRoot, 'css/tire-pressure-calculator.css'), 'utf8');
  const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  for (const name of fixture.bikes.map((b) => b.name)) {
    assert.ok(!js.includes(name), `shipped JS must not contain ${name}`);
  }
  assert.ok(!js.includes('riderWeightLb: 215') && !js.includes('riderWeightLb:215'), 'shipped JS must not hard-code the fixture rider weight');
  assert.ok(!/<select/i.test(js), 'TPC JS must not render a <select>');
  assert.ok(!/<select/i.test(css), 'TPC CSS must not style a <select>');
  const viewBlock = html.slice(html.indexOf('tire-pressure-calculator-view'), html.indexOf('violet-dineros-view'));
  assert.ok(!/<select/i.test(viewBlock), 'TPC view block must not contain a <select>');
  assert.equal(app.CITIES.length, 22);
});

/* ---------------- production polish (PR follow-up) ---------------- */

test('polish: back link, bottom scrim, sticky bar, headings and gear are TPC-scoped', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/tire-pressure-calculator.css'), 'utf8');
  const js = moduleSource;

  // Item 1: the shell back link must resolve to TPC's own text colour in
  // both themes (the shell fallback #f7f7f7 was white on the light cream bg).
  assert.match(css, /\.tire_pressure_view \.ecosystem_nav_back \{ color: var\(--tpc-text\); \}/);
  assert.match(css, /--tpc-text: #1c1f18;/);
  assert.match(css, /:root\[data-theme="dark"\] \.tire_pressure_view \{[^}]*--tpc-text: #edeae2;/s);

  // Item 2: bottom scrim on the pill nav shell, LWVD navbar style
  // (Chief, 2026-12-10): near-full-width pill
  // (min(calc(100vw - 32px), 398px), LWVD's width rule), veil gradient
  // fading in from transparent at the top (no sharp line), mask
  // transparent -> black 55% so the backdrop blur fades in too. The
  // veil extends 16px past each side of the shell (LWVD: -17px /
  // +34px against its bordered nav's padding box; TPC's shell is
  // borderless, so -16px / +32px is the same visual geometry).
  const scrim = css.match(/\.tpc_pill_nav_shell::before \{([^}]*)\}/s);
  assert.ok(scrim, 'pill nav shell must have a ::before scrim');
  assert.match(scrim[1], /top: 0;/);
  assert.match(scrim[1], /bottom: calc\(-12px - env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(scrim[1], /backdrop-filter: blur\(14px\) saturate\(140%\)/);
  assert.match(scrim[1], /mask-image: linear-gradient\(to bottom, transparent, black 55%\)/);
  assert.match(scrim[1], /background: linear-gradient\(to bottom, transparent, color-mix\(in srgb, var\(--tpc-bg\) 90%, transparent\) 100%\)/);
  assert.match(scrim[1], /left: -16px;/);
  assert.match(scrim[1], /width: calc\(100% \+ 32px\);/);
  assert.match(scrim[1], /pointer-events: none;/);
  // The veil hangs off an UNFILTERED shell, with the frosted blur on
  // the inner pill (LLT's structure): a backdrop-filter on the veil's
  // parent creates a backdrop root the veil cannot sample the page
  // through, leaving content beside the pill tinted but sharp.
  const shell = css.match(/\.tpc_pill_nav_shell \{([^}]*)\}/s);
  assert.ok(shell, 'pill nav must have an unfiltered shell wrapper');
  assert.ok(!/backdrop-filter/.test(shell[1]), 'shell must not carry a backdrop-filter');
  assert.match(shell[1], /width: min\(calc\(100vw - 32px\), 398px\);/);
  assert.match(shell[1], /bottom: calc\(12px \+ env\(safe-area-inset-bottom, 0px\)\);/);
  assert.match(shell[1], /pointer-events: none;/);
  const pill = css.match(/\.tpc_pill_nav \{([^}]*)\}/s);
  assert.match(pill[1], /backdrop-filter: blur\(18px\) saturate\(150%\)/);
  assert.match(pill[1], /pointer-events: auto;/);
  const item = css.match(/\.tpc_pill_item \{([^}]*)\}/s);
  assert.match(item[1], /flex: 1;/, 'pill buttons share the near-full width equally');
  assert.ok(js.includes('tpc_pill_nav_shell'), 'JS must render the pill inside the shell wrapper');

  // Item 3: the sticky bar follows the theme surface — light surface in
  // light mode, ink panel in dark mode — with matching text tokens.
  assert.match(css, /--tpc-sticky-bg: var\(--tpc-surface\);/);
  assert.match(css, /--tpc-sticky-text: var\(--tpc-text\);/);
  const darkBlock = css.match(/:root\[data-theme="dark"\] \.tire_pressure_view \{([^}]*)\}/s);
  assert.match(darkBlock[1], /--tpc-sticky-bg: var\(--tpc-ink-panel\);/);
  assert.match(darkBlock[1], /--tpc-sticky-text: var\(--tpc-ink-panel-text\);/);
  assert.match(css, /\.tpc_sticky \{[^}]*background: var\(--tpc-sticky-bg\);/s);
  assert.match(css, /\.tpc_sticky_pressures \{[^}]*color: var\(--tpc-sticky-text\);/s);

  // Item 5a: the big pressure panel stays dark in BOTH themes (prototype
  // theme.css keeps --ink-panel dark in its light root too).
  assert.match(css, /\.tpc_panel \{[^}]*background: var\(--tpc-ink-panel\);/s);
  assert.match(css, /--tpc-ink-panel: #171a14;/);

  // Item 5b: headings use LLT's font stack (Montserrat first).
  assert.match(css, /--tpc-heading-font: "Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;/);
  // The same stack is the view root's base font, so ALL body text (not
  // just headings) inherits it instead of the shell's serif default; form
  // controls opt into inheritance explicitly, as LLT's shell does.
  const viewRoot = css.match(/\.tire_pressure_view \{([^}]*)\}/s);
  assert.match(viewRoot[1], /font-family: var\(--tpc-heading-font\);/);
  assert.match(css, /\.tire_pressure_view button,\n\.tire_pressure_view select,\n\.tire_pressure_view textarea \{\n  font-family: inherit;\n\}/);
  // The inherit rule (0,1,1) would outrank the lone .tpc_num class (0,1,0)
  // on numeric inputs and the duration-preset <button>s, so their
  // deliberate monospace is re-stated scoped to those controls.
  assert.match(css, /\.tire_pressure_view input\.tpc_num,\n\.tire_pressure_view button\.tpc_duration_preset \{\n  font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;\n\}/);
  assert.match(css, /\.tpc_title \{ font-family: var\(--tpc-heading-font\);/);
  assert.match(css, /\.tpc_section_title \{\n  font-family: var\(--tpc-heading-font\);/);

  // Item 5c: the Settings gear is the ecosystem gear (same path as LLT/LWVD).
  assert.ok(js.includes('M12.22 2h-.44a2 2 0 0 0-2 2v.18'), 'TPC gear must use the ecosystem gear path');
  assert.ok(!js.includes('M18.2 12h3.4'), 'the old bespoke TPC gear must be gone');
});

test('polish: launcher card tokens for TPC are ink/amber, never purple', () => {
  const themes = fs.readFileSync(path.join(projectRoot, 'css/app-themes.css'), 'utf8');
  const dark = themes.match(/\.app_theme--tire-pressure-calculator \{([^}]*)\}/s);
  assert.ok(dark, 'app-themes.css must define .app_theme--tire-pressure-calculator');
  assert.match(dark[1], /--app-accent: #f2a007;/);
  assert.match(dark[1], /--app-accent-bg: #171a14;/);
  const light = themes.match(/:root\[data-theme="light"\] \.app_theme--tire-pressure-calculator \{([^}]*)\}/s);
  assert.ok(light, 'light launcher tokens for TPC must exist');
  assert.match(light[1], /--app-accent: #b97a04;/);
  assert.match(light[1], /--app-accent-bg: #efeadd;/);
  const launcher = themes.match(/#lando-launcher \.app_theme--tire-pressure-calculator \{([^}]*)\}/s);
  assert.ok(launcher, 'launcher pin for TPC must exist');
  assert.match(launcher[1], /--app-accent: #f2a007;/);
  for (const block of [dark[1], light[1], launcher[1]]) {
    assert.ok(!/#(7e35d8|b265ff|8b5cf6|a855f7)/i.test(block), 'TPC card tokens must not be purple');
  }
  // The icon stays at the ecosystem filenames/sizes.
  const svg = fs.readFileSync(path.join(projectRoot, 'icons/tire-pressure-calculator.svg'), 'utf8');
  assert.match(svg, /viewBox="0 0 512 512"/);
  assert.match(svg, /fill="#171A14"/);
  assert.match(svg, /#F2A007/);
});

/* ---------------- retire-a-bike ---------------- */

test('retire: old data without the flag reads as active and round-trips unchanged', () => {
  const check = app.validateImportValue(fixture);
  assert.equal(check.ok, true, check.error);
  assert.equal(app.activeBikes(check.data).length, 5);
  assert.ok(check.data.bikes.every((b) => !('retired' in b)), 'no retired key is invented for active bikes');
  // The §3.4 fixture export stays field-for-field (asserted above too).
  const exported = app.buildExport(check.data, fixture.exportedAt);
  assert.ok(exported.bikes.every((b) => !('retired' in b)));
});

test('retire: the flag validates, and export/import carries it', () => {
  const bad = JSON.parse(JSON.stringify(fixture));
  bad.bikes[0].retired = 'yes';
  assert.equal(app.validateImportValue(bad).ok, false);

  const withRetired = JSON.parse(JSON.stringify(fixture));
  withRetired.bikes[3].retired = true; // the Madone slot
  const check = app.validateImportValue(withRetired);
  assert.equal(check.ok, true, check.error);
  assert.equal(check.data.bikes[3].retired, true);
  assert.equal(app.activeBikes(check.data).length, 4);

  const exported = app.buildExport(check.data, fixture.exportedAt);
  assert.equal(exported.bikes[3].retired, true);
  assert.equal(exported.bikeCount, 5);
  const reimported = app.prepareImport(app.emptyData(), exported, { replace: false });
  assert.equal(reimported.ok, true, reimported.error);
  assert.equal(reimported.data.bikes[3].retired, true);
  // Stored form round-trips too.
  const storage = createStorage();
  assert.equal(app.saveData(check.data, storage), true);
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.bikes[3].retired, true);
});

test('retire: a preferred bike that is retired heals to the first active bike, or null when all are retired', () => {
  const preferredRetired = JSON.parse(JSON.stringify(fixture));
  preferredRetired.bikes[0].retired = true; // fixture prefs.bikeId is 1
  const healed = app.validateImportValue(preferredRetired);
  assert.equal(healed.ok, true, healed.error);
  assert.equal(healed.data.prefs.bikeId, 2);

  const allRetired = JSON.parse(JSON.stringify(fixture));
  for (const bike of allRetired.bikes) bike.retired = true;
  const none = app.validateImportValue(allRetired);
  assert.equal(none.ok, true, none.error);
  assert.equal(none.data.prefs.bikeId, null);
  assert.equal(app.activeBikes(none.data).length, 0);

  // A null preference stays null — healing never invents a selection.
  const noPreference = JSON.parse(JSON.stringify(fixture));
  noPreference.prefs.bikeId = null;
  assert.equal(app.validateImportValue(noPreference).data.prefs.bikeId, null);
});

test('retire: applyPrefsPatch rejects picking a retired bike and heals a stale preference', () => {
  const tab = loadModule(createStorage());
  const retiredBike = { ...TAB_BIKE, id: 2, name: 'Retired Bike', retired: true };
  const fresh = {
    ...tab.emptyData(),
    bikes: [TAB_BIKE, retiredBike],
    prefs: { ...tab.emptyData().prefs, bikeId: retiredBike.id },
  };
  assert.equal(tab.applyPrefsPatch(fresh, { bikeId: retiredBike.id }), null);
  const bySurface = tab.applyPrefsPatch(fresh, { surface: 'gravel' });
  assert.equal(bySurface.prefs.bikeId, TAB_BIKE.id);
  assert.equal(tab.validateDataValue(bySurface), null);
});

/* ---------------- bike miles ---------------- */

const LWWT_KEY = 'lando-world:workout-tracker:v1';

test('miles: baseline + tagged ride distance, km converted, indoor counts, no-distance adds zero', () => {
  const sessions = [
    { id: 1, template: 'FreeRide', place: 'outdoors', bikeId: 2, distanceKm: 77.505 }, // 48.16 mi
    { id: 2, template: 'Bike2', place: 'trainer', bikeId: 2, distanceKm: 32.187 }, // indoor: 20.0 mi, counts (Chief, 2026-12-26)
    { id: 3, template: 'Bike1', place: 'trainer', bikeId: 2, distanceKm: null }, // no distance: zero
    { id: 4, template: 'FreeRide', place: 'outdoors', bikeId: 1, distanceKm: 16.0935 }, // other bike: 10 mi
    { id: 5, template: 'FreeRide', place: 'outdoors', distanceKm: 100 }, // untagged: nobody's
    { id: 6, template: 'A', place: 'home', bikeId: 2, distanceKm: 100 }, // strength never counts
    { id: 7, template: 'FreeRide', place: 'outdoors', bikeId: 99, distanceKm: 100 }, // removed bike: orphan, no card
  ];
  const rideMiles = app.rideMilesByBikeId(sessions);
  assert.ok(Math.abs(rideMiles.get(2) - 68.16) < 0.05, String(rideMiles.get(2)));
  assert.ok(Math.abs(rideMiles.get(1) - 10) < 0.01);
  const quickSilver = { id: 2, startingMiles: 60 };
  assert.equal(app.fmtBikeMiles(app.bikeTotalMiles(quickSilver, rideMiles)), '128 mi');
  // No baseline, no rides: plainly zero, same format as every card.
  assert.equal(app.fmtBikeMiles(app.bikeTotalMiles({ id: 5 }, rideMiles)), '0 mi');
  // Thousands separators, whole miles.
  assert.equal(app.fmtBikeMiles(12345.6), '12,346 mi');
  // Re-tag/delete/re-import are just a different sessions list — the
  // computed total follows with nothing to double-count.
  const retagged = sessions.map((s) => (s.id === 1 ? { ...s, bikeId: 1 } : s));
  assert.ok(Math.abs(app.rideMilesByBikeId(retagged).get(2) - 20) < 0.01);
  assert.equal(app.rideMilesByBikeId([]).size, 0);
  assert.equal(app.rideMilesByBikeId(null).size, 0);
});

test('miles: LWWT sessions read defensively from their own key', () => {
  const good = createStorage({ [LWWT_KEY]: JSON.stringify({ version: 2, sessions: [{ id: 1 }] }) });
  assert.equal(app.loadWorkoutSessions(good).length, 1);
  for (const raw of [undefined, 'not json', '{"sessions":"nope"}', '[]']) {
    const s = createStorage(raw === undefined ? {} : { [LWWT_KEY]: raw });
    assert.equal(app.loadWorkoutSessions(s).length, 0, String(raw));
  }
});

test('miles: startingMiles validates and export/import carries it with retired', () => {
  const bad = JSON.parse(JSON.stringify(fixture));
  bad.bikes[0].startingMiles = -5;
  assert.equal(app.validateImportValue(bad).ok, false);
  bad.bikes[0].startingMiles = '5000';
  assert.equal(app.validateImportValue(bad).ok, false);

  const withMiles = JSON.parse(JSON.stringify(fixture));
  withMiles.bikes[3].retired = true; // Madone keeps her total
  withMiles.bikes[3].startingMiles = 5000;
  withMiles.bikes[1].startingMiles = 0; // zero baseline stores as absent
  const check = app.validateImportValue(withMiles);
  assert.equal(check.ok, true, check.error);
  assert.equal(check.data.bikes[3].startingMiles, 5000);
  assert.ok(!('startingMiles' in check.data.bikes[1]));
  assert.ok(!('startingMiles' in check.data.bikes[0]), 'no baseline invented for old data');

  const exported = app.buildExport(check.data, fixture.exportedAt);
  assert.equal(exported.bikes[3].startingMiles, 5000);
  assert.equal(exported.bikes[3].retired, true);
  const reimported = app.prepareImport(app.emptyData(), JSON.parse(JSON.stringify(exported)), { replace: false });
  assert.equal(reimported.ok, true, reimported.error);
  assert.equal(reimported.data.bikes[3].startingMiles, 5000);
  assert.equal(reimported.data.bikes[3].retired, true);
  // Stored form round-trips too.
  const storage = createStorage();
  assert.equal(app.saveData(check.data, storage), true);
  assert.equal(app.loadState(storage).data.bikes[3].startingMiles, 5000);
});

test('bike ids are never reused: high-water mark survives delete, export/import, reset shape', () => {
  // Old data with no mark derives max(id) + 1 (fixture ids run 1..5).
  assert.equal(app.nextBikeIdFor(fixture), 6);
  assert.equal(app.nextBikeIdFor(app.emptyData()), 1);
  // A stored mark past the garage wins — that is the deleted-bike case:
  // bike 5 removed, mark still says the next id is 6, never 5 again.
  const afterDelete = { ...JSON.parse(JSON.stringify(fixture)), nextBikeId: 6 };
  afterDelete.bikes = afterDelete.bikes.filter((b) => b.id !== 5);
  afterDelete.bikeCount = afterDelete.bikes.length;
  const check = app.validateImportValue(afterDelete);
  assert.equal(check.ok, true, check.error);
  assert.equal(check.data.nextBikeId, 6);
  // Stored form keeps the mark even with the highest bike gone.
  const storage = createStorage();
  assert.equal(app.saveData(check.data, storage), true);
  assert.equal(app.loadState(storage).data.nextBikeId, 6);
  // Export carries it; re-import keeps it.
  const exported = app.buildExport(check.data, fixture.exportedAt);
  assert.equal(exported.nextBikeId, 6);
  const reimported = app.prepareImport(app.emptyData(), JSON.parse(JSON.stringify(exported)), { replace: false });
  assert.equal(reimported.data.nextBikeId, 6);
  // Importing an older export never rewinds this garage's mark.
  const current = { ...app.emptyData(), nextBikeId: 9 };
  const restored = app.prepareImport(current, JSON.parse(JSON.stringify(fixture)), { replace: true });
  assert.equal(restored.ok, true, restored.error);
  assert.equal(restored.data.nextBikeId, 9);
  // A mark below the garage is raised past it; a malformed mark rejects.
  assert.equal(app.nextBikeIdFor({ ...fixture, nextBikeId: 2 }), 6);
  for (const bad of [0, -1, 2.5, '6', null]) {
    assert.equal(app.validateImportValue({ ...JSON.parse(JSON.stringify(fixture)), nextBikeId: bad }).ok, false, String(bad));
  }
  // Allocation also skips ids LWWT rides already tag (orphaned history
  // from a deleted bike or an import the counter never knew about):
  // Chief's repro — bike 1 deleted with a 100 km ride, new bike must
  // not get id 1 and display that ride's 62 mi.
  const sessions = [{ id: 1, template: 'FreeRide', bikeId: 1, distanceKm: 100 }];
  const freshId = app.allocateBikeId(app.emptyData(), sessions);
  assert.equal(freshId, 2);
  assert.equal(app.fmtBikeMiles(app.bikeTotalMiles({ id: freshId }, app.rideMilesByBikeId(sessions))), '0 mi');
  assert.equal(app.allocateBikeId({ ...app.emptyData(), nextBikeId: 7 }, sessions), 7);
  assert.equal(app.allocateBikeId(app.emptyData(), []), 1);
  assert.equal(app.allocateBikeId(app.emptyData(), null), 1);
});
