import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const projectRoot = path.resolve(new URL('..', import.meta.url).pathname);
const moduleSource = fs.readFileSync(path.join(projectRoot, 'js/workout-tracker.js'), 'utf8');
const fixture = JSON.parse(fs.readFileSync(new URL('fixtures/workout-tracker-export.json', import.meta.url), 'utf8'));
const STORAGE_KEY = 'lando-world:workout-tracker:v1';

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

function loadModule(storage = createStorage()) {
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
  vm.runInContext(moduleSource, sandbox, { filename: 'js/workout-tracker.js' });
  return sandbox.window.LandoLWWT;
}

function makeSession(overrides = {}) {
  return {
    id: 1,
    date: '2026-11-20',
    template: 'A',
    place: 'gym',
    week: 1,
    phase: 'Foundation',
    bikeTag: null,
    durationMin: null,
    feeling: null,
    notes: '',
    exercises: [
      {
        name: 'Barbell back squat',
        slot: 'Main lift',
        order: 1,
        sets: [{ setNumber: 1, done: true, loadLb: 100, reps: 8, minutes: null, watts: null, rpe: 7 }],
      },
    ],
    ...overrides,
  };
}

test('loadState returns empty state when nothing is stored', () => {
  const app = loadModule();
  const loaded = app.loadState(createStorage());
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.sessions.length, 0);
});

test('loadState protects unreadable or unsupported stored values', () => {
  const app = loadModule();
  for (const raw of ['not json', '{"version":3,"sessions":[]}', '{"version":1,"sessions":"nope"}', '{"version":2,"sessions":"nope"}', '[]']) {
    const loaded = app.loadState(createStorage({ [STORAGE_KEY]: raw }));
    assert.equal(loaded.status, 'blocked', raw);
  }
});

test('loadState sorts stored sessions newest first', () => {
  const app = loadModule();
  const storage = createStorage({
    [STORAGE_KEY]: JSON.stringify({ version: 1, sessions: [makeSession({ id: 1, date: '2026-11-01' }), makeSession({ id: 2, date: '2026-11-05' })] }),
  });
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual([...loaded.data.sessions.map((s) => s.id)], [2, 1]);
});

test('rotation follows A, Bike1, B, Bike2, C and ignores Free Ride', () => {
  const app = loadModule();
  assert.equal(app.getDashboard([]).nextTemplate, 'A');
  assert.equal(app.getDashboard([makeSession({ template: 'A' })]).nextTemplate, 'Bike1');
  assert.equal(app.getDashboard([makeSession({ template: 'Bike1', bikeTag: 'FTP1', place: 'trainer' })]).nextTemplate, 'B');
  assert.equal(app.getDashboard([makeSession({ template: 'B' })]).nextTemplate, 'Bike2');
  assert.equal(app.getDashboard([makeSession({ template: 'Bike2', place: 'trainer' })]).nextTemplate, 'C');
  assert.equal(app.getDashboard([makeSession({ template: 'C' })]).nextTemplate, 'A');
  const withFreeRide = app.getDashboard(fixture.sessions);
  assert.equal(withFreeRide.nextTemplate, 'B');
  assert.equal(withFreeRide.programSessions, 3);
});

test('nextBike1Tag alternates FTP/MAP, caps steps at 2, skips HM and untagged', () => {
  const app = loadModule();
  const bike = (tag, extra = {}) => makeSession({ template: 'Bike1', place: 'trainer', bikeTag: tag, ...extra });
  // nextBike1Tag takes Bike 1 sessions newest first, like the prototype action.
  const newestFirst = (...tags) => tags.map((tag) => bike(tag)).reverse();
  assert.equal(app.nextBike1Tag([]), 'FTP1');
  assert.equal(app.nextBike1Tag(newestFirst('FTP1')), 'MAP1');
  assert.equal(app.nextBike1Tag(newestFirst('FTP1', 'MAP1')), 'FTP2');
  assert.equal(app.nextBike1Tag(newestFirst('FTP1', 'MAP1', 'FTP2')), 'MAP2');
  assert.equal(app.nextBike1Tag(newestFirst('FTP1', 'MAP1', 'FTP2', 'MAP2')), 'FTP2');
  assert.equal(app.nextBike1Tag(newestFirst('HM')), 'FTP1');
  assert.equal(app.nextBike1Tag(newestFirst(null)), 'FTP1');
  assert.equal(app.nextBike1Tag(newestFirst('HM', 'FTP1')), 'MAP1');
  assert.equal(app.nextBike1Tag(fixture.sessions), 'MAP1');
});

test('suggested week advances every five program sessions and caps at 12', () => {
  const app = loadModule();
  const program = (n) => Array.from({ length: n }, (_, i) => makeSession({ id: i + 1 }));
  assert.equal(app.suggestedWeek([]), 1);
  assert.equal(app.suggestedWeek(program(4)), 1);
  assert.equal(app.suggestedWeek(program(5)), 2);
  assert.equal(app.suggestedWeek(program(59)), 12);
  assert.equal(app.suggestedWeek(program(60)), 12);
  assert.equal(app.suggestedWeek(program(500)), 12);
  // Free Ride sessions do not advance the program week.
  assert.equal(app.suggestedWeek([makeSession({ template: 'FreeRide', place: 'outdoors' })]), 1);
});

test('sessionSummary counts done sets, volume and minutes', () => {
  const app = loadModule();
  const dayA = fixture.sessions.find((s) => s.id === 3);
  const summary = app.summarizeSession(dayA);
  assert.equal(summary.doneSets, 6);
  assert.equal(summary.totalVolume, 135 * 23 + 95 * 26);
  const bike1 = fixture.sessions.find((s) => s.id === 1);
  assert.equal(app.summarizeSession(bike1).totalMinutes, 50);
  const pending = makeSession({ exercises: [{ name: 'X', slot: 'Main lift', order: 1, sets: [{ setNumber: 1, done: false, loadLb: 50, reps: 5, minutes: null, watts: null, rpe: null }] }] });
  assert.equal(app.summarizeSession(pending).totalVolume, 0);
});

test('getLastPerformance and progress points follow prototype ordering', () => {
  const app = loadModule();
  const [last] = app.getLastPerformance(fixture.sessions, ['Barbell back squat']);
  assert.equal(last.date, '2026-11-20');
  assert.equal(last.sets[0].loadLb, 135);
  assert.equal(app.getLastPerformance(fixture.sessions, ['Barbell back squat'], 3).length, 0);

  const older = makeSession({ id: 9, date: '2026-11-20' });
  const newer = makeSession({ id: 10, date: '2026-11-20', exercises: [{ name: 'Barbell back squat', slot: 'Main lift', order: 1, sets: [{ setNumber: 1, done: true, loadLb: 150, reps: 5, minutes: null, watts: null, rpe: 9 }] }] });
  const points = app.getProgressPoints([newer, older], 'Barbell back squat');
  assert.deepEqual([...points.map((p) => p.sessionId)], [9, 10]);
  assert.equal(points[1].bestLoad, 150);
  assert.equal(points[0].volume, 800);
});

test('bike progress excludes Half Monty from Bike 1 and Free Ride from both', () => {
  const app = loadModule();
  const hm = makeSession({
    id: 20, template: 'Bike1', place: 'trainer', bikeTag: 'HM',
    exercises: [{ name: 'Ramp', slot: 'Test', order: 1, sets: [{ setNumber: 1, done: true, loadLb: null, reps: null, minutes: 20, watts: 300, rpe: null }] }],
  });
  const series = app.getBikeProgress([...fixture.sessions, hm]);
  const bike1 = series.find((entry) => entry.template === 'Bike1');
  const bike2 = series.find((entry) => entry.template === 'Bike2');
  assert.equal(bike1.points.length, 1);
  assert.equal(bike1.points[0].totalMinutes, 50);
  assert.equal(bike2.points.length, 1);
  assert.equal(bike2.points[0].totalMinutes, 60);
});

test('progress bike weeks count every ride template at its clock time', () => {
  const app = loadModule();
  // Wed 2026-12-23; weeks start Mon Nov 30, Dec 7, Dec 14, Dec 21.
  const ride = (id, date, template, extra = {}) => makeSession({
    id, date, template, place: 'trainer',
    exercises: [{ name: 'Ride', slot: 'Ride', order: 1, sets: [{ setNumber: 1, done: true, loadLb: null, reps: null, minutes: 50, watts: null, rpe: null }] }],
    ...extra,
  });
  const bike = app.getBikeWeeks([
    ride(1, '2026-12-22', 'FreeRide', { durationMin: 87, normalizedPower: 213 }),
    ride(2, '2026-12-21', 'Bike1', { bikeTag: 'FTP2' }),
    ride(3, '2026-12-16', 'Bike2', { durationMin: 66, normalizedPower: 180 }),
    ride(4, '2026-12-01', 'FreeRide'),
    ride(5, '2026-11-29', 'FreeRide', { durationMin: 300, normalizedPower: 250 }),
    makeSession({ id: 6, date: '2026-12-22', template: 'A' }),
  ], '2026-12-23');
  // Free Ride counts; the logged duration (87) beats summed set
  // minutes (50); the Nov 29 ride is outside the four weeks.
  assert.equal(bike.rides, 4);
  assert.equal(bike.minutes, 87 + 50 + 66 + 50);
  assert.equal(bike.bestNp, 213);
  assert.deepEqual([...bike.weeks.map((w) => w.start)], ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
  assert.deepEqual([...bike.weeks.map((w) => w.minutes)], [50, 0, 66, 137]);
  assert.deepEqual([...bike.weeks.map((w) => w.rides)], [1, 0, 1, 2]);
  // No rides in the window: an honest zero, best NP absent.
  const none = app.getBikeWeeks([ride(7, '2026-11-01', 'FreeRide')], '2026-12-23');
  assert.equal(none.rides, 0);
  assert.equal(none.bestNp, null);
});

test('progress chips list only exercises with actual weighted sets', () => {
  const app = loadModule();
  const session = makeSession({
    exercises: [
      { name: 'Cool-down', slot: 'Cool-down', order: 1, sets: [{ setNumber: 1, done: true, loadLb: null, reps: null, minutes: 10, watts: null, rpe: null }] },
      { name: 'Nordic curl (eccentric)', slot: 'Hamstrings', order: 2, sets: [{ setNumber: 1, done: true, loadLb: null, reps: 5, minutes: null, watts: null, rpe: null }] },
      { name: 'Gorilla row', slot: 'Row', order: 3, sets: [{ setNumber: 1, done: true, loadLb: 35, reps: 9, minutes: null, watts: null, rpe: null }] },
      { name: 'Double kettlebell front squat', slot: 'Squat', order: 4, sets: [{ setNumber: 1, done: true, loadLb: 70, reps: 8, minutes: null, watts: null, rpe: null }] },
      { name: 'Kettlebell swing', slot: 'Circuit', order: 5, sets: [{ setNumber: 1, done: false, loadLb: 35, reps: 11, minutes: null, watts: null, rpe: null }] },
    ],
  });
  // Same-day ties alphabetical; Cool-down, bodyweight-only and
  // not-done work never appear.
  assert.deepEqual([...app.listWeightedExercises([session])], ['Double kettlebell front squat', 'Gorilla row']);
  assert.deepEqual([...app.listWeightedExercises([])], []);
  // Most recently trained first, so current-program chips lead.
  const older = makeSession({
    id: 2, date: '2026-11-01',
    exercises: [{ name: 'Barbell back squat', slot: 'Main lift', order: 1, sets: [{ setNumber: 1, done: true, loadLb: 135, reps: 8, minutes: null, watts: null, rpe: null }] }],
  });
  assert.deepEqual(
    [...app.listWeightedExercises([older, session])],
    ['Double kettlebell front squat', 'Gorilla row', 'Barbell back squat'],
  );
});

test('progress this-week totals sessions, clock time and volume Mon–Sun', () => {
  const app = loadModule();
  const strength = (id, date, extra = {}) => makeSession({
    id, date, template: 'A',
    exercises: [{ name: 'Double kettlebell front squat', slot: 'Squat', order: 1, sets: [{ setNumber: 1, done: true, loadLb: 35, reps: 8, minutes: null, watts: null, rpe: null }] }],
    ...extra,
  });
  const week = app.getThisWeek([
    strength(1, '2026-12-21', { durationMin: 55 }),
    makeSession({
      id: 2, date: '2026-12-23', template: 'FreeRide', place: 'outdoors', durationMin: 87,
      exercises: [{ name: 'Free ride', slot: 'Ride', order: 1, sets: [{ setNumber: 1, done: true, loadLb: null, reps: null, minutes: 80, watts: null, rpe: null }] }],
    }),
    strength(3, '2026-12-20', { durationMin: 55 }),
    strength(4, '2026-12-28', { durationMin: 55 }),
  ], '2026-12-23');
  assert.equal(week.weekStart, '2026-12-21');
  assert.equal(week.sessions, 2);
  // Logged durations win over summed set minutes (87, not 80).
  assert.equal(week.minutes, 55 + 87);
  assert.equal(week.volume, 35 * 8 * 2); // 35 lb each, both bells
  const empty = app.getThisWeek([], '2026-12-23');
  assert.deepEqual([empty.sessions, empty.minutes, empty.volume], [0, 0, 0]);
});

test('progress points aggregate duplicate exercise entries in one session', () => {
  const app = loadModule();
  // Imported data can carry the same exercise name twice in a
  // session. The first entry here has no load; the weighted work is
  // in the second. Reading only the first entry emptied the series
  // and Progress threw on the missing last point.
  const session = makeSession({
    exercises: [
      { name: 'Double kettlebell front squat', slot: 'Squat', order: 1, sets: [{ setNumber: 1, done: true, loadLb: null, reps: 8, minutes: null, watts: null, rpe: null }] },
      { name: 'Double kettlebell front squat', slot: 'Squat', order: 2, sets: [
        { setNumber: 1, done: true, loadLb: 30, reps: 8, minutes: null, watts: null, rpe: 7 },
        { setNumber: 2, done: true, loadLb: 35, reps: 6, minutes: null, watts: null, rpe: 8 },
      ] },
    ],
  });
  const points = app.getProgressPoints([session], 'Double kettlebell front squat');
  assert.equal(points.length, 1);
  assert.equal(points[0].bestLoad, 35);
  assert.equal(points[0].bestSetReps, 6);
  assert.equal(points[0].volume, (30 * 8 + 35 * 6) * 2); // per-implement load, both bells
  assert.equal(points[0].topRpe, 8);
  // An exercise with no weighted work is an empty series, not a throw.
  assert.deepEqual([...app.getProgressPoints([session], 'Nordic curl (eccentric)')], []);
  assert.deepEqual([...app.getProgressPoints([], 'Double kettlebell front squat')], []);
});

test('import validation accepts the representative fixture', () => {
  const app = loadModule();
  const result = app.validateImportValue(fixture);
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  // The fixture has setNumber 1..3 in two different exercises: legal.
  assert.equal(result.sessions.length, 4);
});

test('import validation rejects bad values', () => {
  const app = loadModule();
  const clone = () => JSON.parse(JSON.stringify(fixture));
  const cases = [];
  let v = clone(); v.sessions[0].template = 'Z'; cases.push(['bad template enum', v]);
  v = clone(); v.sessions[0].week = 13; cases.push(['week above 12', v]);
  v = clone(); v.sessions[0].date = '2026-02-30'; cases.push(['impossible date', v]);
  v = clone(); v.sessions[1].id = v.sessions[0].id; cases.push(['duplicate session id', v]);
  v = clone(); v.sessions[0].exercises[0].sets[1].setNumber = 1; cases.push(['duplicate setNumber within one exercise', v]);
  v = clone(); v.sessionCount = 99; cases.push(['session count mismatch', v]);
  v = clone(); v.setCount = 1; cases.push(['set count mismatch', v]);
  v = clone(); v.sessions[0].bikeTag = 'FTP1'; cases.push(['bikeTag on a strength session', v]);
  v = clone(); v.sessions[0].exercises[0].sets[0].reps = 1.5; cases.push(['non-integer reps', v]);
  v = clone(); v.sessions[0].exercises[1].order = 0; cases.push(['duplicate exercise order', v]);
  for (const [name, value] of cases) {
    const result = app.validateImportValue(value);
    assert.equal(result.ok, false, name);
  }
});

test('prepareImport guards replace and leaves current data untouched on rejection', () => {
  const app = loadModule();
  const current = { version: 1, sessions: [makeSession({ id: 7 })] };
  const snapshot = JSON.stringify(current);

  const intoEmpty = app.prepareImport({ version: 1, sessions: [] }, fixture);
  assert.equal(intoEmpty.ok, true);
  assert.equal(intoEmpty.data.sessions[0].template, 'FreeRide');

  const needsReplace = app.prepareImport(current, fixture);
  assert.equal(needsReplace.ok, false);
  assert.equal(needsReplace.needsReplace, true);

  const bad = JSON.parse(JSON.stringify(fixture));
  bad.sessionCount = 42;
  const rejected = app.prepareImport(current, bad, { replace: true });
  assert.equal(rejected.ok, false);
  assert.equal(JSON.stringify(current), snapshot);

  const replaced = app.prepareImport(current, fixture, { replace: true });
  assert.equal(replaced.ok, true);
  assert.equal(JSON.stringify(current), snapshot);
});

const NULL_METRICS = {
  distanceKm: null, avgPower: null, normalizedPower: null, avgHr: null, maxHr: null,
  calories: null, avgCadence: null, avgSpeedKmh: null, maxSpeedKmh: null,
};

test('export/import round trip preserves sessions', () => {
  const app = loadModule();
  const data = { version: 1, sessions: fixture.sessions };
  const exported = app.buildExport(data);
  assert.equal(exported.sessionCount, 4);
  assert.equal(exported.setCount, 15);
  const prepared = app.prepareImport({ version: 1, sessions: [] }, exported);
  assert.equal(prepared.ok, true);
  // The fixture predates FIT import (no metric fields anywhere): it still
  // imports, and every session normalizes to null metrics.
  const expected = app.sortSessionsDesc(fixture.sessions.map((session) => ({ createdAt: '', ...NULL_METRICS, ...session })));
  assert.deepEqual(JSON.parse(JSON.stringify(prepared.data.sessions)), JSON.parse(JSON.stringify(expected)));
});

test('planSessionChange merges a stale instance save into the fresh list', () => {
  const app = loadModule();
  const fresh = [makeSession({ id: 1 }), makeSession({ id: 2, date: '2026-11-22', template: 'B' })];
  // A new session planned against the fresh list takes the next fresh id and
  // keeps every session another instance saved in the meantime.
  const planned = app.planSessionChange(fresh, { type: 'upsert', session: makeSession({ id: 0, date: '2026-11-21' }), mustExist: false });
  assert.equal(planned.session.id, 3);
  assert.deepEqual([...planned.sessions.map((s) => s.id)].sort((x, y) => x - y), [1, 2, 3]);
  // An edit replaces its fresh target and preserves the stored createdAt.
  const edited = app.planSessionChange(fresh, { type: 'upsert', session: makeSession({ id: 2, notes: 'edited', createdAt: 'placeholder' }), mustExist: true });
  assert.equal(edited.session.notes, 'edited');
  assert.equal(edited.session.createdAt, fresh[1].createdAt);
  assert.equal(edited.sessions.length, 2);
  // An edit whose target was deleted elsewhere is a conflict, not a write.
  assert.equal(app.planSessionChange(fresh, { type: 'upsert', session: makeSession({ id: 99 }), mustExist: true }), null);
  // Delete applies to the fresh list; deleting an absent id is a no-op.
  assert.deepEqual([...app.planSessionChange(fresh, { type: 'delete', id: 1 }).sessions.map((s) => s.id)], [2]);
  assert.equal(app.planSessionChange(fresh, { type: 'delete', id: 99 }).sessions.length, 2);
});

test('replaceIsStale detects another instance writing since this one loaded', () => {
  const storage = createStorage();
  const a = loadModule(storage);
  const b = loadModule(storage);
  a.loadState(storage);
  b.loadState(storage);
  assert.equal(a.replaceIsStale(storage), false);
  // Instance B saves a workout while A sits open on its older snapshot.
  assert.equal(b.saveData({ version: 1, sessions: [makeSession({ id: 1 })] }, storage), true);
  assert.equal(a.replaceIsStale(storage), true);
  // Once A re-reads storage it is current again, and its own write keeps it so.
  a.loadState(storage);
  assert.equal(a.replaceIsStale(storage), false);
  assert.equal(a.saveData({ version: 1, sessions: [makeSession({ id: 1 }), makeSession({ id: 2 })] }, storage), true);
  assert.equal(a.replaceIsStale(storage), false);
});

test('saveData writes once and a failed write keeps the old value', () => {
  const app = loadModule();
  const storage = createStorage();
  const data = { version: 1, sessions: [makeSession({ id: 1 })] };
  assert.equal(app.saveData(data, storage), true);
  const storedBefore = storage.raw(STORAGE_KEY);
  storage.failSet = true;
  assert.equal(app.saveData({ version: 1, sessions: [] }, storage), false);
  assert.equal(storage.raw(STORAGE_KEY), storedBefore);
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.sessions.length, 1);
});

test('every LWWT runtime file is in the allowlist and the service worker precache', () => {
  const app = loadModule();
  const allowlist = fs.readFileSync(path.join(projectRoot, 'scripts/pages-runtime-allowlist.mjs'), 'utf8');
  const serviceWorker = fs.readFileSync(path.join(projectRoot, 'service-worker.js'), 'utf8');
  const runtimeFiles = new Set([
    'js/workout-tracker.js',
    'css/workout-tracker.css',
    'icons/workout-tracker.png',
    'icons/workout-tracker.svg',
    'fonts/barlow-condensed-500-latin.woff2',
    'fonts/barlow-condensed-600-latin.woff2',
    'fonts/barlow-condensed-700-latin.woff2',
    'fonts/barlow-condensed-OFL.txt',
  ]);
  for (const file of Object.values(app.ILLUSTRATIONS)) runtimeFiles.add(`assets/workout-tracker/${file}`);
  assert.equal(runtimeFiles.size, 52);
  for (const file of runtimeFiles) {
    assert.ok(fs.existsSync(path.join(projectRoot, file)), `missing file ${file}`);
    assert.ok(allowlist.includes(`'${file}'`), `allowlist missing ${file}`);
    assert.ok(serviceWorker.includes(`'./${file}'`), `precache missing ${file}`);
  }
});

test('shell wiring registers the workout tracker app, route, view and title', () => {
  const indexHtml = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('id="workout-tracker-view"'));
  assert.ok(indexHtml.includes('id="workout-tracker-root"'));
  assert.ok(indexHtml.includes("settingsTitle: 'Workout Tracker (LWWT)'"));
  assert.ok(indexHtml.indexOf("id: 'maintenance-total'") < indexHtml.indexOf("id: 'workout-tracker'"));
  assert.ok(indexHtml.includes("'workout-tracker',\n      'violet-dineros',"));
  assert.ok(indexHtml.includes("'workout-tracker': document.getElementById('workout-tracker-view')"));
  assert.ok(indexHtml.includes("if (viewName === 'workout-tracker') return 'Workout Tracker';"));
  assert.ok(indexHtml.includes('src="js/workout-tracker.js?v='));
  assert.ok(indexHtml.includes('href="css/workout-tracker.css?v='));
});

/* ---------------- FIT import ---------------- */

const FIT_DIR = '/home/hatch/workspace/user/files';
const OUTDOOR_FIT = path.join(FIT_DIR, '2026-12-05-131517-ELEMNT_ROAM_687D-203-0.fit');
const INDOOR_FIT = path.join(FIT_DIR, '2026-12-01-235917-ELEMNT_ROAM_687D-196-0.fit');
const hasFitFiles = fs.existsSync(OUTDOOR_FIT) && fs.existsSync(INDOOR_FIT);

function readFitArrayBuffer(file) {
  const buf = fs.readFileSync(file);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function approx(actual, expected, tol, label) {
  assert.ok(typeof actual === 'number' && Math.abs(actual - expected) <= tol, `${label}: expected ~${expected} (±${tol}), got ${actual}`);
}

test('parseFitRide reads the outdoor Wahoo ride (Dec 5 group ride)', { skip: !hasFitFiles }, () => {
  const app = loadModule();
  const ride = app.parseFitRide(readFitArrayBuffer(OUTDOOR_FIT));
  approx(ride.distanceKm, 77.5, 0.1, 'distanceKm');
  assert.equal(ride.normalizedPower, 202);
  assert.equal(ride.avgPower, 157);
  assert.equal(ride.avgHr, 152);
  assert.equal(ride.maxHr, 176);
  assert.equal(ride.calories, 1813);
  assert.equal(ride.avgCadence, 81);
  approx(ride.avgSpeedKmh, 24.1, 0.15, 'avgSpeedKmh');
  approx(ride.maxSpeedKmh, 60.7, 0.15, 'maxSpeedKmh');
  assert.ok(ride.gpsSpreadM > 100, `gpsSpreadM should show real movement, got ${ride.gpsSpreadM}`);
  approx(ride.timerSeconds, 193 * 60, 300, 'timerSeconds (~3 h 13 min)');
  assert.equal(app.localDateISO(ride.startMs), '2026-12-05');
});

test('parseFitRide reads the indoor SYSTM ride (Dec 1)', { skip: !hasFitFiles }, () => {
  const app = loadModule();
  const ride = app.parseFitRide(readFitArrayBuffer(INDOOR_FIT));
  assert.ok(ride.timerSeconds >= 35 * 60 && ride.timerSeconds <= 36 * 60, `timerSeconds ~35–36 min, got ${ride.timerSeconds}`);
  assert.ok(ride.gpsSpreadM < 100, `gpsSpreadM should be trainer-small, got ${ride.gpsSpreadM}`);
  approx(ride.distanceKm, 19.9, 0.1, 'distanceKm');
});

test('parseFitRide rejects non-FIT bytes with the prototype errors', () => {
  const app = loadModule();
  assert.throws(() => app.parseFitRide(new ArrayBuffer(4)), /too small to be a FIT ride file/);
  const text = new TextEncoder().encode('this is definitely not a fit file at all');
  assert.throws(() => app.parseFitRide(text.buffer.slice(text.byteOffset, text.byteOffset + text.byteLength)), /doesn't look like a FIT file/);
});

test('bike1PlannedWahooSeconds matches the prototype table', () => {
  const app = loadModule();
  assert.equal(app.bike1PlannedWahooSeconds('FTP1'), 3960);
  assert.equal(app.bike1PlannedWahooSeconds('FTP2'), 4020);
  assert.equal(app.bike1PlannedWahooSeconds('MAP1'), 1800);
  assert.equal(app.bike1PlannedWahooSeconds('HM'), 2100);
  // MAP2 sets are 11 × 30/15 = 8 min 15 s each on the Wahoo clock:
  // 8 + 8.25 + 4 + 8.25 + 6 = 34.5 min.
  assert.equal(app.bike1PlannedWahooSeconds('MAP2'), 2070);
  assert.equal(app.bike1PlannedWahooSeconds(null), null);
});

test('ride formatting helpers match the prototype strings', () => {
  const app = loadModule();
  assert.equal(app.fmtDuration(45), '45 min');
  assert.equal(app.fmtDuration(193), '3 h 13 min');
  assert.equal(app.fmtDuration(120), '2 h');
  assert.equal(app.fmtDurationBoth(45), '45 min');
  assert.equal(app.fmtDurationBoth(192), '192 min · 3 h 12 min');
  assert.equal(app.fmtDurationBoth(120), '120 min · 2 h');
  assert.equal(app.fmtDistance(77.50505), '77.5 km · 48.2 mi');
  assert.equal(app.fmtMiles(73.7), '45.8 mi');
  assert.equal(app.fmtSpeed(24.1236), '24.1 km/h · 15.0 mph');
  const ride = {
    timerSeconds: 11566, distanceKm: 77.50505, avgPower: 157, normalizedPower: 202,
    avgHr: 152, maxHr: 176, calories: 1813, avgCadence: 81, avgSpeedKmh: 24.1236, maxSpeedKmh: 60.7464, gpsSpreadM: 21499,
  };
  assert.equal(
    app.fitSummaryText(ride, 'Outdoors'),
    '3 h 13 min · 77.5 km · 48.2 mi · NP 202 W · Avg 157 W · HR 152 avg · 1813 kcal · Avg cadence 81 rpm · Avg speed 24.1 km/h · 15.0 mph · Max speed 60.7 km/h · 37.7 mph · Outdoors',
  );
  assert.equal(
    app.rideMetricsLine(ride),
    '77.5 km · 48.2 mi · NP 202 W · Avg 157 W · HR 152 avg / 176 max · 1813 kcal · Avg cadence 81 rpm · Avg speed 24.1 km/h · 15.0 mph · Max speed 60.7 km/h · 37.7 mph',
  );
  assert.equal(app.rideMetricsLine({ ...NULL_METRICS }), null);
});

test('applyFitRideToDraft fills each bike template like the prototype', () => {
  const app = loadModule();
  const ride = (overrides = {}) => ({
    startMs: Date.UTC(2026, 0, 2, 15, 0, 0), timerSeconds: 3600, distanceKm: 30, avgPower: 150,
    normalizedPower: 170, avgHr: 140, maxHr: 165, calories: 600, avgCadence: 85,
    avgSpeedKmh: 30, maxSpeedKmh: 45, gpsSpreadM: 500, ...overrides,
  });
  const set = (minutes, done = false) => ({ load: '', reps: '', minutes, watts: '', rpe: '', done });

  // Free Ride outdoors: date, place and the first set's minutes fill in.
  const freeOut = { template: 'FreeRide', bikeTag: null, date: '2026-01-01', place: 'trainer', ride: null, exercises: [{ name: 'Free ride', slot: 'Free ride', sets: [set('60')] }] };
  assert.equal(app.applyFitRideToDraft(freeOut, ride()), null);
  assert.equal(freeOut.place, 'outdoors');
  assert.equal(freeOut.exercises[0].sets[0].minutes, '60');
  assert.equal(freeOut.date, app.localDateISO(ride().startMs));
  assert.equal(freeOut.ride.avgPower, 150);
  // Free Ride with barely any GPS movement stays on the trainer.
  const freeIn = { template: 'FreeRide', bikeTag: null, date: '2026-01-01', place: 'outdoors', ride: null, exercises: [{ name: 'Free ride', slot: 'Free ride', sets: [set('60')] }] };
  app.applyFitRideToDraft(freeIn, ride({ gpsSpreadM: 4 }));
  assert.equal(freeIn.place, 'trainer');

  // Bike 2: only the Endurance block's first set takes the file's minutes.
  const bike2 = {
    template: 'Bike2', bikeTag: null, date: '2026-01-01', place: 'trainer', ride: null,
    exercises: [
      { name: 'Steady endurance', slot: 'Endurance', sets: [set('75')] },
      { name: 'Flush spin', slot: 'Extra', sets: [set('10')] },
    ],
  };
  assert.equal(app.applyFitRideToDraft(bike2, ride()), null);
  assert.equal(bike2.exercises[0].sets[0].minutes, '60');
  assert.equal(bike2.exercises[1].sets[0].minutes, '10');
  assert.equal(bike2.place, 'trainer');

  // Bike 1 FTP1 with a 35-minute file against a 66-minute plan: partial,
  // nothing ticked, minutes untouched.
  const ftp1 = {
    template: 'Bike1', bikeTag: 'FTP1', date: '2026-01-01', place: 'trainer', ride: null,
    exercises: [{ name: 'Intervals', slot: 'Main set', sets: [set('6'), set('6')] }],
  };
  assert.equal(app.applyFitRideToDraft(ftp1, ride({ timerSeconds: 2104 })), 'partial');
  assert.deepEqual(ftp1.exercises[0].sets.map((s) => s.done), [false, false]);
  assert.deepEqual(ftp1.exercises[0].sets.map((s) => s.minutes), ['6', '6']);
  assert.equal(ftp1.ride.normalizedPower, 170);

  // The same file against the Half Monty plan (2100 s; 95% = 1995 s) covers
  // the whole workout: every set ticked, note 'full'.
  const hm = {
    template: 'Bike1', bikeTag: 'HM', date: '2026-01-01', place: 'trainer', ride: null,
    exercises: [{ name: 'Ramp', slot: 'Ramp test', sets: [set('15'), set('10')] }],
  };
  assert.equal(app.applyFitRideToDraft(hm, ride({ timerSeconds: 2104 })), 'full');
  assert.deepEqual(hm.exercises[0].sets.map((s) => s.done), [true, true]);

  // MAP2 planned total is 2070 s (34.5 min); 95% = 1966.5 s. A file at
  // the threshold auto-ticks 'full'; one second under stays 'partial'.
  const map2Draft = () => ({
    template: 'Bike1', bikeTag: 'MAP2', date: '2026-01-01', place: 'trainer', ride: null,
    exercises: [{ name: 'Set 1', slot: 'Main set', sets: [set('8')] }],
  });
  const map2Full = map2Draft();
  assert.equal(app.applyFitRideToDraft(map2Full, ride({ timerSeconds: 1967 })), 'full');
  assert.equal(map2Full.exercises[0].sets[0].done, true);
  const map2Partial = map2Draft();
  assert.equal(app.applyFitRideToDraft(map2Partial, ride({ timerSeconds: 1966 })), 'partial');
  assert.equal(map2Partial.exercises[0].sets[0].done, false);
});

test('metrics validation enforces the prototype limits', () => {
  const app = loadModule();
  const clone = () => JSON.parse(JSON.stringify(fixture));
  // fixture.sessions[1] is the Bike 1 session.
  let v = clone(); v.sessions[1].distanceKm = 77.505; v.sessions[1].avgSpeedKmh = 24.12;
  assert.equal(app.validateImportValue(v).ok, true, 'fractional distance/speed accepted');
  const bad = [
    ['distance above 5000', (s) => { s.distanceKm = 5001; }],
    ['avgPower above 3000', (s) => { s.avgPower = 3001; }],
    ['avgPower fractional', (s) => { s.avgPower = 150.5; }],
    ['avgHr above 300', (s) => { s.avgHr = 301; }],
    ['calories above 50000', (s) => { s.calories = 50001; }],
    ['avgCadence fractional', (s) => { s.avgCadence = 80.5; }],
    ['maxSpeed above 300', (s) => { s.maxSpeedKmh = 301; }],
  ];
  for (const [name, mutate] of bad) {
    v = clone(); mutate(v.sessions[1]);
    assert.equal(app.validateImportValue(v).ok, false, name);
  }
});

test('metrics on a strength session are stored as nulls; bike metrics survive import', () => {
  const app = loadModule();
  const v = JSON.parse(JSON.stringify(fixture));
  v.sessions[0].distanceKm = 50; // Day A — strength
  v.sessions[0].avgPower = 150;
  v.sessions[1].distanceKm = 19.92; // Bike 1
  v.sessions[1].normalizedPower = 180;
  const prepared = app.prepareImport({ version: 1, sessions: [] }, v);
  assert.equal(prepared.ok, true, prepared.ok ? '' : prepared.error);
  const dayA = prepared.data.sessions.find((s) => s.template === 'A');
  assert.equal(dayA.distanceKm, null);
  assert.equal(dayA.avgPower, null);
  const bike1 = prepared.data.sessions.find((s) => s.template === 'Bike1');
  assert.equal(bike1.distanceKm, 19.92);
  assert.equal(bike1.normalizedPower, 180);
});

test('rideMetricsOf restores a stored session metrics for editing; strength stores nulls', () => {
  const app = loadModule();
  assert.equal(app.rideMetricsOf({ ...NULL_METRICS }), null);
  assert.equal(app.rideMetricsOf(null), null);
  const restored = app.rideMetricsOf({ ...NULL_METRICS, avgPower: 154, distanceKm: 19.92 });
  assert.equal(restored.avgPower, 154);
  assert.equal(restored.distanceKm, 19.92);
  assert.equal(restored.avgHr, null);
  // rideMetricsToStore is the save-side mirror: bike templates keep the
  // values, strength templates get nulls whatever the draft carried.
  assert.equal(app.rideMetricsToStore('Bike1', { avgPower: 154 }).avgPower, 154);
  assert.deepEqual(JSON.parse(JSON.stringify(app.rideMetricsToStore('A', { avgPower: 154, distanceKm: 10 }))), { ...NULL_METRICS });
  assert.deepEqual(JSON.parse(JSON.stringify(app.rideMetricsToStore('FreeRide', null))), { ...NULL_METRICS });
});

test('export/import round trip preserves ride metrics deep-equal', () => {
  const app = loadModule();
  const metrics = {
    distanceKm: 77.50505, avgPower: 157, normalizedPower: 202, avgHr: 152, maxHr: 176,
    calories: 1813, avgCadence: 81, avgSpeedKmh: 24.1236, maxSpeedKmh: 60.7464,
  };
  const session = makeSession({
    id: 5, template: 'Bike1', place: 'trainer', bikeTag: 'FTP1', ...metrics,
    exercises: [{ name: 'Intervals', order: 0, sets: [{ setNumber: 1, done: true, loadLb: null, reps: null, minutes: 6, watts: 250, rpe: 9 }] }],
  });
  const exported = app.buildExport({ version: 1, sessions: [session] });
  const prepared = app.prepareImport({ version: 1, sessions: [] }, exported);
  assert.equal(prepared.ok, true, prepared.ok ? '' : prepared.error);
  const [stored] = prepared.data.sessions;
  for (const [field, value] of Object.entries(metrics)) assert.equal(stored[field], value, field);
  assert.equal(
    app.rideMetricsLine(stored),
    '77.5 km · 48.2 mi · NP 202 W · Avg 157 W · HR 152 avg / 176 max · 1813 kcal · Avg cadence 81 rpm · Avg speed 24.1 km/h · 15.0 mph · Max speed 60.7 km/h · 37.7 mph',
  );
});

test('workout tracker view supplies the shell page top space (safe-area contract)', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/workout-tracker.css'), 'utf8');
  const viewBlock = css.match(/\.workout_tracker_view\s*\{[^}]*\}/)?.[0] ?? '';
  // .ecosystem_nav pulls itself up by --landos-page-top-space; the view
  // container must supply that space as padding or the back button and
  // header slide under the iPhone status bar.
  assert.ok(viewBlock.includes('padding: var(--landos-page-top-space) 0 var(--landos-page-bottom-space)'), 'view must pad top/bottom with the shell page-space tokens');
  assert.ok(viewBlock.includes('min-height: 100vh'));
});

test('workout tracker pins native controls to the app theme and keeps the hero button visible', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/workout-tracker.css'), 'utf8');
  // Native controls must follow the app theme, not the OS appearance:
  // dark is the base palette, light gets its own scheme.
  const viewBlock = css.match(/\.workout_tracker_view \{([\s\S]*?)\n\}/)[1];
  assert.ok(viewBlock.includes('color-scheme: dark'), 'base (dark) view must pin color-scheme: dark');
  const lightBlock = css.match(/:root\[data-theme="light"\] \.workout_tracker_view \{([\s\S]*?)\n\}/)[1];
  assert.ok(lightBlock.includes('color-scheme: light'), 'light view must pin color-scheme: light');
  // Dark theme: --wt-primary and --wt-accent are the same amber, so an
  // accent-filled hero button would vanish into the amber hero. The base
  // rule uses the ink pairing; light keeps the amber button.
  const heroStart = css.match(/\.wt_hero_start \{([^}]*)\}/)[1];
  assert.ok(heroStart.includes('background: var(--wt-primary-text)'), 'dark hero button must be ink-filled');
  assert.ok(heroStart.includes('color: var(--wt-primary)'), 'dark hero button text must be the amber primary');
  assert.ok(css.includes(':root[data-theme="light"] .wt_hero_start { background: var(--wt-accent); color: var(--wt-accent-ink); }'),
    'light hero button keeps the amber fill');
});

test('native controls carry their own color-scheme and the guide sheet clears the status area', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/workout-tracker.css'), 'utf8');
  // iOS paints a native control from the control's OWN color-scheme; the
  // view-level pin from #275 did not reach the closed select on device
  // (PROD 159 check). The rule must name the controls themselves, the
  // shape LLT's sensor page uses.
  assert.ok(css.includes('.workout_tracker_view select,\n.workout_tracker_view input,\n.workout_tracker_view textarea { color-scheme: dark; }'),
    'controls must pin color-scheme: dark on the elements');
  assert.ok(css.includes(':root[data-theme="light"] .workout_tracker_view select,\n:root[data-theme="light"] .workout_tracker_view input,\n:root[data-theme="light"] .workout_tracker_view textarea { color-scheme: light; }'),
    'controls must pin color-scheme: light on the elements in the light theme');
  // The guide sheet is a fixed overlay: capped by vh it could still slide
  // under the status bar on iOS (vh inflates past the visible screen;
  // device check on PROD 159). The wrap must start at the shell page-top
  // space and the sheet height must be capped against the wrap.
  const wrap = css.match(/\.wt_sheet_wrap \{([^}]*)\}/)[1];
  assert.ok(wrap.includes('top: var(--landos-page-top-space)'), 'sheet wrap must start below the status area');
  const sheet = css.match(/\.wt_sheet \{([^}]*)\}/)[1];
  assert.ok(sheet.includes('max-height: min(88dvh, calc(100% - 1rem))'),
    'sheet height must be capped against the wrap, not the viewport');
  // border-box, or the cap excludes the sheet's padding and borders and
  // the sheet overflows the wrap upward into the status area anyway.
  assert.ok(sheet.includes('box-sizing: border-box'),
    'sheet must size its cap including padding and borders');
});

test('field selects carry the complete chevron rule, background-size included', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/workout-tracker.css'), 'utf8');
  // The shared .app_theme select rule is complete, background-size
  // included; what breaks LWWT's selects is the shared .wt_field
  // rule's `background:` shorthand, which resets background-size to
  // auto. In the light theme the shared override re-declares the
  // chevron image at higher specificity, and WebKit then paints it
  // unsized across the whole control (the device screenshots' dark
  // box with the pale notch). The local rule restores the sizing.
  const selectRule = css.match(/\.wt_field select \{([^}]*)\}/)[1];
  assert.ok(selectRule.includes('appearance: none'), 'select must drop native appearance');
  assert.ok(selectRule.includes('linear-gradient(45deg, transparent 50%, currentColor 50%)'), 'chevron must be drawn in currentColor');
  assert.ok(selectRule.includes('linear-gradient(135deg, currentColor 50%, transparent 50%)'), 'chevron must be drawn in currentColor');
  assert.ok(selectRule.includes('background-size: 0.42rem 0.42rem, 0.42rem 0.42rem'),
    'the chevron gradients must be sized, or WebKit paints them across the whole control');
  assert.ok(selectRule.includes('padding-inline-end: 3rem'), 'select needs room for the chevron');
});

test('settings primary buttons are full width like the other apps', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/workout-tracker.css'), 'utf8');
  // Settings action buttons (Download / Import / Reset) span the card,
  // matching the full-width settings buttons in the other Lando's World
  // apps; the base .wt_primary_btn stays content-width for inline use.
  const rule = css.match(/\.wt_settings \.wt_primary_btn \{([^}]*)\}/);
  assert.ok(rule, 'settings-scoped primary button rule must exist');
  assert.ok(rule[1].includes('width: 100%'), 'settings primary buttons must span the card width');
});

test('launcher keeps the workout tracker card a dark island in both themes', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/app-themes.css'), 'utf8');
  const block = css.match(/#lando-launcher \.app_theme--workout-tracker \{([^}]*)\}/);
  assert.ok(block, 'launcher override for workout-tracker must exist');
  assert.ok(block[1].includes('--app-accent-deep: #2e3a30'), 'card gradient must end at the dark green, not the light tan');
  assert.ok(block[1].includes('--app-accent-soft: #f5c877'), 'card description must use the pale amber, not the light-theme brown');
});

test('workout tracker styles use the vendored local font only', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'css/workout-tracker.css'), 'utf8');
  assert.ok(css.includes('url("../fonts/barlow-condensed-500-latin.woff2")'));
  assert.ok(!css.includes('fonts.googleapis.com'));
  assert.ok(!css.includes('fonts.gstatic.com'));
});

test('per-implement conventions cover template exercises; volume counts implements and sides', () => {
  const app = loadModule();
  const templateNames = new Set(app.TEMPLATES.flatMap((t) => t.exercises.flatMap((e) => [e.gym, e.home])));
  // Two-implement bilateral: log one implement (35 = two 35s), volume x2.
  const twoImplement = ['Double kettlebell front squat', 'Double kettlebell Romanian deadlift', 'Double kettlebell deadlift', 'Dumbbell bench press', 'RDL row', 'Curl to press', "Farmer's carry"];
  for (const name of twoImplement) {
    assert.ok(templateNames.has(name), `${name} must be a template exercise`);
    assert.equal(app.isTwoImplement(name), true, name);
    assert.equal(app.isPerSide(name), false, name);
    assert.equal(app.volumeMultiplier(name), 2, name);
  }
  // Single-implement per-side: unchanged, volume x2 for both sides.
  // Gorilla row stays here — one bell moves per rep.
  const perSide = ['One-arm dumbbell row', 'Suitcase carry', 'Single-leg calf raise', 'Angled dumbbell press', 'Gorilla row'];
  for (const name of perSide) {
    assert.ok(templateNames.has(name), `${name} must be a template exercise`);
    assert.equal(app.isTwoImplement(name), false, name);
    assert.equal(app.isPerSide(name), true, name);
    assert.equal(app.volumeMultiplier(name), 2, name);
  }
  // Legacy history names follow the same convention even though they
  // left the templates.
  for (const name of ['Dumbbell overhead press', 'Incline dumbbell press', 'Dumbbell floor press', 'Bent-over dumbbell row']) {
    assert.equal(app.isTwoImplement(name), true, name);
    assert.equal(app.volumeMultiplier(name), 2, name);
  }
  for (const name of ['Cable Pallof press', 'Band Pallof press']) {
    assert.equal(app.isTwoImplement(name), false, name);
    assert.equal(app.isPerSide(name), true, name);
    assert.equal(app.volumeMultiplier(name), 2, name);
  }
  // Barbell / single-implement bilateral work: plain, volume x1.
  for (const name of ['Barbell back squat', 'Goblet squat', 'Dead-stop goblet squat', 'Kettlebell swing', 'Nordic curl (eccentric)', 'Lat pulldown', 'Chest-supported row']) {
    assert.equal(app.isTwoImplement(name), false, name);
    assert.equal(app.isPerSide(name), false, name);
    assert.equal(app.volumeMultiplier(name), 1, name);
  }
  // Two-dumbbell per-side lifts: log one dumbbell, reps per side,
  // volume x4 (two implements, both sides).
  for (const name of ['Bulgarian split squat', 'Weighted step-up', 'Walking lunges', 'Reverse lunges']) {
    assert.equal(app.isTwoImplement(name), true, name);
    assert.equal(app.isPerSide(name), true, name);
    assert.equal(app.volumeMultiplier(name), 4, name);
    assert.equal(app.conventionHint(name), 'Log lb each, both dumbbells — reps per side.', name);
  }
  assert.equal(app.conventionHint('Double kettlebell front squat'), 'Log lb each — 35 means two 35s.');
  assert.equal(app.conventionHint('One-arm dumbbell row'), 'Reps per side — one set = both sides done.');
  assert.equal(app.conventionHint('Barbell back squat'), null);
  // Volume: per-implement load x reps x implements x sides.
  const session = makeSession({
    exercises: [
      { name: 'Incline dumbbell press', order: 0, sets: [{ setNumber: 1, done: true, loadLb: 15, reps: 10, minutes: null, watts: null, rpe: null }] },
      { name: 'One-arm dumbbell row', order: 1, sets: [{ setNumber: 1, done: true, loadLb: 40, reps: 10, minutes: null, watts: null, rpe: null }] },
      { name: 'Weighted step-up', order: 2, sets: [{ setNumber: 1, done: true, loadLb: 25, reps: 6, minutes: null, watts: null, rpe: null }] },
      { name: 'Barbell back squat', order: 3, sets: [{ setNumber: 1, done: true, loadLb: 100, reps: 5, minutes: null, watts: null, rpe: null }] },
    ],
  });
  assert.equal(app.summarizeSession(session).totalVolume, 15 * 10 * 2 + 40 * 10 * 2 + 25 * 6 * 4 + 100 * 5);
  assert.equal(app.getProgressPoints([session], 'Incline dumbbell press')[0].volume, 300);
  assert.equal(app.getProgressPoints([session], 'Incline dumbbell press')[0].bestLoad, 15);
});

test('last-time hint names the convention', () => {
  const app = loadModule();
  const last = { date: '2026-12-15', sets: [{ loadLb: 30, reps: 10, rpe: null }, { loadLb: 30, reps: 9, rpe: null }] };
  assert.match(app.fmtLast(last, 'Incline dumbbell press'), /30 lb each × 10,9/);
  assert.match(app.fmtLast(last, 'One-arm dumbbell row'), /30 lb × 10,9\/side/);
  assert.match(app.fmtLast(last, 'Weighted step-up'), /30 lb each × 10,9\/side/);
  assert.match(app.fmtLast(last, 'Barbell back squat'), /30 lb × 10,9 ·/);
  // Ramp sets name each load with its unit.
  const ramp = { date: '2026-12-15', sets: [{ loadLb: 50, reps: 12, rpe: null }, { loadLb: 85, reps: 12, rpe: 10 }] };
  assert.match(app.fmtLast(ramp, 'Double kettlebell front squat'), /50 lb each × 12, 85 lb each × 12/);
});

// A Dec 23-like Day A as version 1 stored it: two-implement loads are
// combined totals (squat ramp 100/120/140/150/170, RDL to 100, bench
// 40/45/50), single-implement loads are already per-implement (row
// 110/120/120, carry 120/140/140, calf 170). Old-formula volume is
// exactly Chief's 29,920 lb.
function dec23DayAV1() {
  const set = (setNumber, loadLb, reps, rpe = null) => ({ setNumber, done: true, loadLb, reps, minutes: null, watts: null, rpe });
  return makeSession({
    id: 9, date: '2026-12-23', template: 'A', place: 'gym', week: 1, durationMin: 60, feeling: 'Solid, Steady',
    exercises: [
      { name: 'Double kettlebell front squat', order: 0, sets: [set(1, 100, 12), set(2, 120, 12), set(3, 140, 12, 10), set(4, 150, 12, 10), set(5, 170, 12, 10)] },
      { name: 'Double kettlebell Romanian deadlift', order: 1, sets: [set(1, 90, 12), set(2, 95, 12), set(3, 100, 12)] },
      { name: 'Dumbbell bench press', order: 2, sets: [set(1, 40, 11), set(2, 45, 12), set(3, 50, 12)] },
      { name: 'One-arm dumbbell row', order: 3, sets: [set(1, 110, 10, 9), set(2, 120, 10, 9), set(3, 120, 10, 9)] },
      { name: 'Suitcase carry', order: 4, sets: [set(1, 120, 2, 10), set(2, 140, 2, 10), set(3, 140, 2, 10)] },
      { name: 'Single-leg calf raise', order: 5, sets: [set(1, 170, 12, 9), set(2, 170, 12, 9)] },
    ],
  });
}

test('version 1 storage migrates to per-implement loads once, volume unchanged', () => {
  const app = loadModule();
  const storage = createStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, sessions: [dec23DayAV1()] }) });
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.version, 2);
  const [session] = loaded.data.sessions;
  const loadOf = (name) => [...session.exercises.find((e) => e.name === name).sets.map((st) => st.loadLb)];
  assert.deepEqual(loadOf('Double kettlebell front squat'), [50, 60, 70, 75, 85]);
  assert.deepEqual(loadOf('Double kettlebell Romanian deadlift'), [45, 47.5, 50]);
  assert.deepEqual(loadOf('Dumbbell bench press'), [20, 22.5, 25]);
  // Single-implement per-side loads pass through untouched.
  assert.deepEqual(loadOf('One-arm dumbbell row'), [110, 120, 120]);
  assert.deepEqual(loadOf('Suitcase carry'), [120, 140, 140]);
  assert.deepEqual(loadOf('Single-leg calf raise'), [170, 170]);
  // The invariant: same session, same volume as the total-load era.
  assert.equal(app.summarizeSession(session).totalVolume, 29920);
  // Best loads are per-implement now.
  assert.equal(app.getProgressPoints([session], 'Double kettlebell front squat')[0].bestLoad, 85);
  assert.equal(app.getProgressPoints([session], 'Dumbbell bench press')[0].bestLoad, 25);
  assert.equal(app.getProgressPoints([session], 'One-arm dumbbell row')[0].bestLoad, 120);
  // Last-time prefill reads the converted loads.
  const [last] = app.getLastPerformance([session], ['Double kettlebell front squat']);
  assert.deepEqual([...last.sets.map((st) => st.loadLb)], [50, 60, 70, 75, 85]);
  // The conversion persisted as version 2 in the same write...
  assert.equal(JSON.parse(storage.raw(STORAGE_KEY)).version, 2);
  // ...so a reload never halves again.
  const reloaded = app.loadState(storage);
  assert.equal(app.summarizeSession(reloaded.data.sessions[0]).totalVolume, 29920);
  assert.deepEqual(
    [...reloaded.data.sessions[0].exercises[0].sets.map((st) => st.loadLb)],
    [50, 60, 70, 75, 85],
  );
});

test('migration write failure leaves version 1 intact and converts afresh next load', () => {
  const app = loadModule();
  const rawV1 = JSON.stringify({ version: 1, sessions: [dec23DayAV1()] });
  const storage = createStorage({ [STORAGE_KEY]: rawV1 });
  storage.failSet = true;
  const loaded = app.loadState(storage);
  // Converted data is usable in memory; the stored value is untouched.
  assert.equal(loaded.status, 'ok');
  assert.equal(app.summarizeSession(loaded.data.sessions[0]).totalVolume, 29920);
  assert.equal(storage.raw(STORAGE_KEY), rawV1);
  // Next load converts from the same version 1 raw — identical
  // result, no double halving — and persists once writes work.
  storage.failSet = false;
  const retried = app.loadState(storage);
  assert.deepEqual([...retried.data.sessions[0].exercises[0].sets.map((st) => st.loadLb)], [50, 60, 70, 75, 85]);
  assert.equal(JSON.parse(storage.raw(STORAGE_KEY)).version, 2);
  assert.equal(app.replaceIsStale(storage), false);
});

test('version 1 export converts on import; version 2 export never halves again', () => {
  const app = loadModule();
  const session = dec23DayAV1();
  const v1Export = { version: 1, exportedAt: '2026-12-23T00:00:00.000Z', sessionCount: 1, setCount: 19, sessions: [session] };
  const imported = app.prepareImport({ version: 2, sessions: [] }, v1Export);
  assert.equal(imported.ok, true);
  assert.equal(imported.data.version, 2);
  assert.equal(app.summarizeSession(imported.data.sessions[0]).totalVolume, 29920);
  assert.deepEqual([...imported.data.sessions[0].exercises[0].sets.map((st) => st.loadLb)], [50, 60, 70, 75, 85]);
  // Re-export and re-import: version 2 in, version 2 out, loads stable.
  const exported = app.buildExport(imported.data);
  assert.equal(exported.version, 2);
  const reimported = app.prepareImport({ version: 2, sessions: [] }, exported);
  assert.equal(reimported.ok, true);
  assert.deepEqual([...reimported.data.sessions[0].exercises[0].sets.map((st) => st.loadLb)], [50, 60, 70, 75, 85]);
  assert.equal(app.summarizeSession(reimported.data.sessions[0]).totalVolume, 29920);
  // Unknown versions still reject plainly.
  assert.equal(app.validateImportValue({ ...v1Export, version: 3 }).ok, false);
});

test('two-implement per-side history halves and keeps volume', () => {
  const app = loadModule();
  // Version 1 step-up: 50 total (two 25s) x 6/side. Volume was
  // 50 x 6 x 2 sides; per-implement it is 25 x 6 x 4.
  const session = makeSession({
    exercises: [
      { name: 'Weighted step-up', order: 0, sets: [{ setNumber: 1, done: true, loadLb: 50, reps: 6, minutes: null, watts: null, rpe: null }] },
      { name: 'Gorilla row', order: 1, sets: [{ setNumber: 1, done: true, loadLb: 35, reps: 9, minutes: null, watts: null, rpe: null }] },
    ],
  });
  const storage = createStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, sessions: [session] }) });
  const [migrated] = app.loadState(storage).data.sessions;
  assert.equal(migrated.exercises[0].sets[0].loadLb, 25);
  assert.equal(migrated.exercises[1].sets[0].loadLb, 35); // gorilla row untouched
  assert.equal(app.summarizeSession(migrated).totalVolume, 50 * 6 * 2 + 35 * 9 * 2);
});

test('straight-set prefill repeats first-set load, reps from prescription', () => {
  const app = loadModule();
  const storage = createStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, sessions: [dec23DayAV1()] }) });
  const [migrated] = app.loadState(storage).data.sessions;
  const names = migrated.exercises.map((e) => e.name);
  const lastMap = new Map(app.getLastPerformance([migrated], names).map((l) => [l.exerciseName, l]));
  const draft = app.buildDraft('A', 'gym', 1, lastMap);
  const byName = Object.fromEntries(draft.exercises.map((e) => [e.name, e.sets]));
  const loads = (n) => [...byName[n].map((st) => st.load)];
  const reps = (n) => [...byName[n].map((st) => st.reps)];
  // First done set's per-implement load, straight across — not the ramp.
  assert.deepEqual(loads('Double kettlebell front squat'), ['50', '50', '50']);
  assert.deepEqual(loads('Double kettlebell Romanian deadlift'), ['45', '45', '45']);
  assert.deepEqual(loads('Dumbbell bench press'), ['20', '20', '20']);
  assert.deepEqual(loads('One-arm dumbbell row'), ['110', '110', '110']);
  assert.deepEqual(loads('Suitcase carry'), ['120', '120', '120']);
  assert.deepEqual(loads('Single-leg calf raise'), ['170', '170']);
  // Reps from the prescription (main 8, accessories 9, calves 11),
  // never Dec 23's x12; the carry prescribes no reps, so it keeps
  // last time's first-set reps.
  assert.deepEqual(reps('Double kettlebell front squat'), ['8', '8', '8']);
  assert.deepEqual(reps('Dumbbell bench press'), ['9', '9', '9']);
  assert.deepEqual(reps('Suitcase carry'), ['2', '2', '2']);
  assert.deepEqual(reps('Single-leg calf raise'), ['11', '11']);
  assert.ok(draft.exercises.every((e) => e.sets.every((st) => st.rpe === '' && st.done === false)));
});

test('straight-set prefill edges: no prior, null-load prior, edit unchanged', () => {
  const app = loadModule();
  // No prior session: load blank, reps from the prescription, carry
  // reps blank (nothing to fall back to).
  const fresh = app.buildDraft('A', 'home', 1, new Map());
  const squat = fresh.exercises.find((e) => e.name === 'Double kettlebell front squat');
  assert.deepEqual([...squat.sets.map((st) => st.load)], ['', '', '']);
  assert.deepEqual([...squat.sets.map((st) => st.reps)], ['8', '8', '8']);
  const carry = fresh.exercises.find((e) => e.name === 'Suitcase carry');
  assert.deepEqual([...carry.sets.map((st) => st.reps)], ['', '', '']);
  // Bodyweight prior (Nordic, load null): load stays blank.
  const nordicLast = new Map([['Nordic curl (eccentric)', {
    exerciseName: 'Nordic curl (eccentric)', date: '2026-12-20',
    sets: [{ loadLb: null, reps: 6, minutes: null, watts: null, rpe: 8, done: true }],
  }]]);
  const dayB = app.buildDraft('B', 'home', 1, nordicLast);
  const nordic = dayB.exercises.find((e) => e.name === 'Nordic curl (eccentric)');
  assert.deepEqual([...nordic.sets.map((st) => st.load)], ['', '']);
  assert.deepEqual([...nordic.sets.map((st) => st.reps)], ['5', '5']); // prescription, not last time's 6
  // Editing an existing session keeps its sets exactly as stored.
  const existing = dec23DayAV1();
  const edit = app.buildDraft('A', 'gym', 1, new Map(), existing);
  assert.deepEqual([...edit.exercises[0].sets.map((st) => st.load)], ['100', '120', '140', '150', '170']);
  assert.deepEqual([...edit.exercises[0].sets.map((st) => st.reps)], ['12', '12', '12', '12', '12']);
});

test('rest duration defaults to 1:30, persists per device, rejects junk', () => {
  const storage = createStorage();
  const app = loadModule(storage);
  assert.equal(app.DEFAULT_REST_SECONDS, 90);
  assert.equal(app.loadRestSeconds(storage), 90);
  assert.equal(app.saveRestSeconds(60, storage), true);
  assert.equal(app.loadRestSeconds(storage), 60);
  // Only the offered tappable options are accepted.
  assert.equal(app.saveRestSeconds(61, storage), false);
  assert.equal(app.loadRestSeconds(storage), 60);
  const junk = createStorage({ 'lando-world:workout-tracker:rest-seconds:v1': 'banana' });
  assert.equal(app.loadRestSeconds(junk), 90);
  assert.equal(app.loadRestSeconds(null), 90);
});

test('feeling is multi-select: seven options, canonical order, unknown tokens kept', () => {
  const app = loadModule();
  assert.deepEqual([...app.FEELINGS], ['Strong', 'Solid', 'Steady', 'Flat', 'Tired legs', 'Sore', 'Cooked']);
  // Tap order never matters; the stored string is spectrum order.
  let feeling = '';
  for (const f of ['Cooked', 'Steady', 'Solid', 'Tired legs']) feeling = app.toggleFeeling(feeling, f);
  assert.equal(feeling, 'Solid, Steady, Tired legs, Cooked');
  // Tapping a selected option deselects only that one.
  assert.equal(app.toggleFeeling(feeling, 'Steady'), 'Solid, Tired legs, Cooked');
  assert.equal(app.toggleFeeling('Solid', 'Solid'), '');
  // Old single-value entries parse as a one-item selection.
  assert.deepEqual([...app.feelingTokens('Tired legs')], ['Tired legs']);
  assert.equal(app.canonicalFeeling('Steady, Solid'), 'Solid, Steady');
  assert.equal(app.canonicalFeeling(null), '');
  assert.equal(app.canonicalFeeling(''), '');
  // Duplicates and stray spacing collapse; unknown/legacy tokens are
  // preserved after the known ones, never silently dropped on edit.
  assert.equal(app.canonicalFeeling(' Solid ,Solid, Custom note '), 'Solid, Custom note');
  assert.equal(app.toggleFeeling('Custom note', 'Flat'), 'Flat, Custom note');
  assert.equal(app.toggleFeeling('Flat, Custom note', 'Flat'), 'Custom note');
  // All seven fit the existing 60-char validation; no schema change.
  const all = app.FEELINGS.join(', ');
  assert.equal(all.length, 53);
  assert.equal(app.validateSession(makeSession({ feeling: all })), null);
  assert.equal(app.validateSession(makeSession({ feeling: 'Solid, Steady' })), null);
});

test('unchanged feeling selection preserves the original legacy string at the 60-char boundary', () => {
  const app = loadModule();
  // Valid legacy value: exactly 60 chars with tight commas. Canonical
  // form gains a space after each comma and expands to 66 — over the
  // validation limit — so canonicalizing an untouched feeling would
  // block unrelated edits (e.g. notes) on this session.
  const legacy = 'Solid,Steady,Flat,Tired legs,Sore,Cooked,LegacyCustomNote123';
  assert.equal(legacy.length, 60);
  assert.equal(app.canonicalFeeling(legacy).length, 66);
  assert.equal(app.validateSession(makeSession({ feeling: legacy })), null);
  assert.match(app.validateSession(makeSession({ feeling: app.canonicalFeeling(legacy) })), /invalid feeling/);
  const edit = (feeling) => ({ sessionId: 1, feeling, originalFeeling: legacy });
  // Untouched, and toggled on-and-back-off (same selection, canonical
  // spacing): the original string is preserved byte-for-byte.
  assert.equal(app.feelingForSave(edit(legacy)), legacy);
  assert.equal(app.feelingForSave(edit(app.toggleFeeling(app.toggleFeeling(legacy, 'Strong'), 'Strong'))), legacy);
  // A changed selection canonicalizes as before.
  assert.equal(
    app.feelingForSave(edit(app.toggleFeeling(legacy, 'Cooked'))),
    'Solid, Steady, Flat, Tired legs, Sore, LegacyCustomNote123',
  );
  // New sessions have no original to preserve.
  assert.equal(
    app.feelingForSave({ sessionId: null, feeling: 'Steady,Solid', originalFeeling: null }),
    'Solid, Steady',
  );
});

test('templates are the kettlebell-forward home program, bikes untouched', () => {
  const app = loadModule();
  const names = (id) => [...app.TEMPLATES.find((t) => t.id === id).exercises.map((e) => e.home)];
  assert.deepEqual(names('A'), ['Double kettlebell front squat', 'Double kettlebell Romanian deadlift', 'Dumbbell bench press', 'One-arm dumbbell row', 'Suitcase carry', 'Single-leg calf raise']);
  assert.deepEqual(names('B'), ['Double kettlebell deadlift', 'Bulgarian split squat', 'Angled dumbbell press', 'Gorilla row', 'Nordic curl (eccentric)', "Farmer's carry"]);
  assert.deepEqual(names('C'), ['Kettlebell swing', 'Dead-stop goblet squat', 'RDL row', 'Curl to press', 'Weighted step-up']);
  // No banned work anywhere in the templates.
  const all = app.TEMPLATES.flatMap((t) => t.exercises.flatMap((e) => [e.gym, e.home])).join(' ');
  assert.doesNotMatch(all, /Pallof|incline|pulldown|dead bug|side plank|clean|uppercut/i);
  // Every template exercise has guide cues.
  for (const name of [...names('A'), ...names('B'), ...names('C')]) assert.ok(app.DEMOS[name], name);
  // Prescriptions: main lifts follow the phase scheme, slots carry the
  // program rx, deload halves sets / circuit rounds.
  const tplA = app.TEMPLATES.find((t) => t.id === 'A');
  assert.equal(app.prescriptionFor('main', 6, 'A', 'Double kettlebell front squat', tplA.exercises[0]).label, '4 × 4–6');
  assert.equal(app.prescriptionFor('accessory', 6, 'A', 'Suitcase carry', tplA.exercises[4]).label, '3 × 40 m / side');
  assert.equal(app.prescriptionFor('accessory', 4, 'A', 'Suitcase carry', tplA.exercises[4]).sets, 2);
  const tplC = app.TEMPLATES.find((t) => t.id === 'C');
  assert.equal(app.prescriptionFor('circuit', 1, 'C', 'Kettlebell swing', tplC.exercises[0]).sets, 3);
  assert.equal(app.prescriptionFor('circuit', 4, 'C', 'Kettlebell swing', tplC.exercises[0]).label, '2 easy rounds × 10–12');
});

test('cool-down is the six cuff-safe stretches at a fixed 30 seconds', () => {
  const app = loadModule();
  assert.equal(app.COOLDOWN_SECONDS, 30);
  assert.deepEqual(
    [...app.COOLDOWN_STRETCHES.map((s) => [s.name, s.sides])],
    [
      ['Standing quad stretch', 2],
      ['Half-kneeling hip flexor', 2],
      ['Standing hamstring', 2],
      ['Figure-4 glute', 2],
      ['Wall calf', 2],
      ['Gentle chest opener', 1],
    ],
  );
  for (const s of app.COOLDOWN_STRETCHES) assert.ok(s.cue.length > 10, s.name);
});

const cooldownRows = (doneCount) => [
  { name: 'Standing quad stretch', seconds: 30, sides: 2, done: doneCount > 0 },
  { name: 'Half-kneeling hip flexor', seconds: 30, sides: 2, done: doneCount > 1 },
  { name: 'Standing hamstring', seconds: 30, sides: 2, done: doneCount > 2 },
  { name: 'Figure-4 glute', seconds: 30, sides: 2, done: doneCount > 3 },
  { name: 'Wall calf', seconds: 30, sides: 2, done: doneCount > 4 },
  { name: 'Gentle chest opener', seconds: 30, sides: 1, done: doneCount > 5 },
];

test('cool-down validation: absent is fine, malformed or ride-carried rejects', () => {
  const app = loadModule();
  assert.equal(app.validateSession(makeSession()), null);
  assert.equal(app.validateSession(makeSession({ cooldown: cooldownRows(5) })), null);
  assert.equal(app.validateSession(makeSession({ cooldown: cooldownRows(0) })), null);
  assert.match(app.validateSession(makeSession({ template: 'Bike1', bikeTag: 'FTP1', cooldown: cooldownRows(6) })), /cool-down on a non-strength/);
  assert.match(app.validateSession(makeSession({ cooldown: [] })), /invalid cool-down/);
  assert.match(app.validateSession(makeSession({ cooldown: [{ name: 'X', seconds: 0, sides: 2, done: true }] })), /invalid seconds/);
  assert.match(app.validateSession(makeSession({ cooldown: [{ name: 'X', seconds: 30, sides: 3, done: true }] })), /invalid sides/);
  assert.match(app.validateSession(makeSession({ cooldown: [{ name: 'X', seconds: 30, sides: 2, done: 'yes' }] })), /done flag/);
  assert.match(app.validateSession(makeSession({ cooldown: [{ name: '', seconds: 30, sides: 2, done: true }] })), /invalid name/);
});

test('cool-down never counts toward sets, volume, Progress or This Week', () => {
  const app = loadModule();
  const plain = makeSession();
  const cooled = makeSession({ cooldown: cooldownRows(6) });
  assert.deepEqual(app.summarizeSession(cooled).doneSets, app.summarizeSession(plain).doneSets);
  assert.deepEqual(app.summarizeSession(cooled).totalSets, app.summarizeSession(plain).totalSets);
  assert.equal(app.summarizeSession(cooled).totalVolume, app.summarizeSession(plain).totalVolume);
  assert.deepEqual(
    JSON.parse(JSON.stringify(app.getProgressPoints([cooled], 'Barbell back squat'))),
    JSON.parse(JSON.stringify(app.getProgressPoints([plain], 'Barbell back squat'))),
  );
  assert.ok(!app.listExerciseNames([cooled]).some((n) => /quad|hamstring|calf|glute|chest opener|hip flexor/i.test(n)));
  assert.ok(!app.listWeightedExercises([cooled]).some((n) => /quad|hamstring|calf|glute|chest opener|hip flexor/i.test(n)));
  assert.deepEqual(
    JSON.parse(JSON.stringify(app.getThisWeek([cooled], '2026-11-20'))),
    JSON.parse(JSON.stringify(app.getThisWeek([plain], '2026-11-20'))),
  );
  assert.deepEqual({ ...app.cooldownSummary(cooled) }, { done: 6, total: 6 });
  assert.deepEqual({ ...app.cooldownSummary(makeSession({ cooldown: cooldownRows(5) })) }, { done: 5, total: 6 });
  assert.equal(app.cooldownSummary(plain), null);
});

test('old exports import unchanged; new cool-down exports round-trip', () => {
  const app = loadModule();
  // The pre-cool-down fixture still validates and imports, and no
  // session gains a cooldown field.
  const oldImport = app.prepareImport({ version: 1, sessions: [] }, fixture, { replace: true });
  assert.equal(oldImport.ok, true);
  for (const s of oldImport.data.sessions) assert.ok(!('cooldown' in s), `session ${s.id}`);

  // A session with a cool-down record exports and re-imports intact,
  // and the header set count still counts sets only.
  const cooled = makeSession({ cooldown: cooldownRows(5) });
  const exported = app.buildExport({ version: 1, sessions: [cooled] }, '2026-12-23T00:00:00.000Z');
  assert.equal(exported.setCount, 1);
  const reimported = app.prepareImport({ version: 1, sessions: [] }, JSON.parse(JSON.stringify(exported)), { replace: true });
  assert.equal(reimported.ok, true);
  assert.deepEqual(
    JSON.parse(JSON.stringify(reimported.data.sessions[0].cooldown)),
    cooldownRows(5),
  );

  // Stored pre-cool-down data loads as-is (no field invented).
  const storage = createStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, sessions: [makeSession()] }) });
  const loaded = app.loadState(storage);
  assert.equal(loaded.status, 'ok');
  assert.ok(!('cooldown' in loaded.data.sessions[0]));
});

/* ---------------- bike picker (garage bikeId) ---------------- */

const TPC_KEY = 'lando-world:tire-pressure-calculator:v1';
const GARAGE = {
  version: 1,
  bikes: [
    { id: 1, name: 'Top Ganna', frontMm: 25, rearMm: 25, setup: 'tubes', brake: 'rim', weightLb: 17.5 },
    { id: 2, name: 'Quick Silver', frontMm: 42, rearMm: 42, setup: 'tubeless', brake: 'disc', weightLb: 15 },
    { id: 3, name: 'Madone', frontMm: 30, rearMm: 30, setup: 'tubeless', brake: 'disc', weightLb: 17, retired: true },
  ],
};

function rideSession(overrides = {}) {
  return makeSession({
    template: 'FreeRide',
    place: 'outdoors',
    exercises: [{ name: 'Free ride', order: 0, sets: [{ setNumber: 1, done: true, loadLb: null, reps: null, minutes: 60, watts: null, rpe: null }] }],
    ...overrides,
  });
}

test('bike picker: garage read shows active bikes only and survives bad TPC data', () => {
  const app = loadModule();
  const storage = createStorage({ [TPC_KEY]: JSON.stringify(GARAGE) });
  assert.deepEqual(
    JSON.parse(JSON.stringify(app.garageActiveBikes(storage))),
    [{ id: 1, name: 'Top Ganna' }, { id: 2, name: 'Quick Silver' }],
  );
  assert.equal(app.garageBikeName(3, storage), 'Madone'); // retired still nameable for edits
  assert.equal(app.garageBikeName(99, storage), null);
  // Missing / corrupt / wrong-shape TPC data: no choices, never a throw.
  for (const raw of [undefined, 'not json', '{"bikes":"nope"}', '[]', '{"bikes":[{"id":"x","name":"Bad"},{"id":4,"name":"  "}]}']) {
    const s = createStorage(raw === undefined ? {} : { [TPC_KEY]: raw });
    assert.equal(app.garageActiveBikes(s).length, 0, String(raw));
  }
});

test('bike picker: default is the most recent tagged active bike, else untagged', () => {
  const app = loadModule();
  const active = [{ id: 1, name: 'Top Ganna' }, { id: 2, name: 'Quick Silver' }];
  const sessions = [
    rideSession({ id: 1, date: '2026-12-20', bikeId: 1 }),
    rideSession({ id: 2, date: '2026-12-24', bikeId: 2 }),
    rideSession({ id: 3, date: '2026-12-25' }), // untagged newest does not reset it
  ];
  assert.equal(app.defaultBikeId(sessions, active), 2);
  // Last-used retired/removed: fall back to the most recent tag still active.
  assert.equal(app.defaultBikeId(
    [rideSession({ id: 1, date: '2026-12-20', bikeId: 1 }), rideSession({ id: 2, date: '2026-12-24', bikeId: 3 })],
    active,
  ), 1);
  // No tagged ride / no active bikes: untagged, never a guess.
  assert.equal(app.defaultBikeId([rideSession({ id: 1 })], active), null);
  assert.equal(app.defaultBikeId(sessions, []), null);
  assert.equal(app.defaultBikeId([], active), null);
});

test('bike picker: bikeId validates on rides only and round-trips export/import', () => {
  const app = loadModule();
  assert.equal(app.validateSession(rideSession({ bikeId: 2 })), null);
  assert.equal(app.validateSession(rideSession()), null); // pre-picker export
  assert.match(app.validateSession(rideSession({ bikeId: 0 })), /invalid bike id/);
  assert.match(app.validateSession(rideSession({ bikeId: 1.5 })), /invalid bike id/);
  assert.match(app.validateSession(rideSession({ bikeId: '2' })), /invalid bike id/);
  assert.match(app.validateSession(makeSession({ bikeId: 2 })), /non-ride/);

  const tagged = rideSession({ id: 7, bikeId: 2, distanceKm: 77.505 });
  const untagged = rideSession({ id: 8, date: '2026-11-21' });
  const exported = app.buildExport({ version: 2, sessions: [tagged, untagged] }, '2026-12-26T00:00:00.000Z');
  const reimported = app.prepareImport({ version: 2, sessions: [] }, JSON.parse(JSON.stringify(exported)), { replace: true });
  assert.equal(reimported.ok, true, reimported.error);
  const byId = new Map(reimported.data.sessions.map((s) => [s.id, s]));
  assert.equal(byId.get(7).bikeId, 2);
  assert.ok(!('bikeId' in byId.get(8)), 'untagged stays field-free');
});

test('bike picker: drafts carry the tag through edit/re-tag/clear; strength never does', () => {
  const app = loadModule();
  const existing = rideSession({ id: 5, bikeId: 3, distanceKm: 50 });
  const draft = app.buildDraft('FreeRide', 'outdoors', 1, new Map(), existing);
  assert.equal(draft.bikeId, 3); // retired tag preserved on edit
  assert.equal(app.draftToSession(draft, 5, '').bikeId, 3);
  draft.bikeId = 2; // re-tag moves the miles
  assert.equal(app.draftToSession(draft, 5, '').bikeId, 2);
  draft.bikeId = null; // explicit clear
  assert.ok(!('bikeId' in app.draftToSession(draft, 5, '')));

  const strength = app.buildDraft('A', 'home', 1, new Map(), makeSession());
  assert.equal(strength.bikeId, null);
  strength.bikeId = 2; // even if handed one, it never stores
  assert.ok(!('bikeId' in app.draftToSession(strength, 1, '')));
});
