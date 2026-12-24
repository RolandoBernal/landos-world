import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(projectRoot, file), 'utf8');

function loadApp() {
  const sandbox = {
    console, URL, atob, Blob, setTimeout, clearTimeout, module: { exports: {} },
  };
  sandbox.window = undefined;
  vm.createContext(sandbox);
  vm.runInContext(read('js/levi-school-agenda.js'), sandbox, { filename: 'js/levi-school-agenda.js' });
  return sandbox.module.exports;
}
const app = loadApp();

function loadEngine() {
  const sandbox = { console, URL, module: { exports: {} } };
  sandbox.window = undefined;
  vm.createContext(sandbox);
  vm.runInContext(read('js/levi-school-agenda-engine.js'), sandbox,
    { filename: 'js/levi-school-agenda-engine.js' });
  return sandbox.module.exports;
}
const engine = loadEngine();
// App objects come from a vm realm; normalize before deepStrictEqual.
const plain = (value) => JSON.parse(JSON.stringify(value));

test('settings parse/normalize: defaults, junk, and period bounds', () => {
  assert.deepEqual(plain(app.parseSettings(null)),
    { version: 1, sourceUrl: '', classes: {}, role: null });
  assert.deepEqual(plain(app.parseSettings('{nope')),
    { version: 1, sourceUrl: '', classes: {}, role: null });
  const parsed = app.parseSettings(JSON.stringify({
    version: 1,
    sourceUrl: '  https://example.com/agenda  ',
    classes: {
      science: { selected: false, teacher: 'Ms. Example', period: 3 },
      art: { selected: true, teacher: 42, period: 99 },
      broken: 'nope',
    },
  }));
  assert.equal(parsed.sourceUrl, 'https://example.com/agenda');
  assert.deepEqual(plain(parsed.classes.science), { selected: false, teacher: 'Ms. Example', period: 3 });
  assert.deepEqual(plain(parsed.classes.art), { selected: true, teacher: '', period: null });
  assert.equal('broken' in parsed.classes, false);
});

test('source URL validation refuses junk and embedded credentials', () => {
  assert.equal(app.validateSourceUrl('').ok, false);
  assert.equal(app.validateSourceUrl('not a link').ok, false);
  assert.equal(app.validateSourceUrl('javascript:alert(1)').ok, false);
  assert.equal(app.validateSourceUrl('https://user:pass@example.com/a').ok, false);
  assert.deepEqual(
    plain(app.validateSourceUrl(' https://example.com/agenda ')),
    { ok: true, url: 'https://example.com/agenda' },
  );
});

test('download URL: SharePoint view links fetch the file, others untouched', () => {
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/:w:/g/personal/x/abc'),
    'https://school.example.sharepoint.com/:w:/g/personal/x/abc?download=1',
  );
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/:w:/g/personal/x/abc?e=1'),
    'https://school.example.sharepoint.com/:w:/g/personal/x/abc?e=1&download=1',
  );
  assert.equal(app.isSharePointDownloadLink('https://school.example.sharepoint.com/doc'), true);
  assert.equal(app.isSharePointDownloadLink('https://example.com/agenda.docx'), false);
  assert.equal(app.isSharePointDownloadLink('not a link'), false);
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/doc?download=1'),
    'https://school.example.sharepoint.com/doc?download=1',
  );
  // A saved viewer link may explicitly carry download=0. The derived
  // download/fetch URL must force the file form without rewriting the
  // stored link (Open school agenda keeps the pasted URL as-is).
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/doc?e=1&download=0'),
    'https://school.example.sharepoint.com/doc?e=1&download=1',
  );
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/doc?download=0&download=0'),
    'https://school.example.sharepoint.com/doc?download=1',
  );
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/doc?Download=0'),
    'https://school.example.sharepoint.com/doc?download=1',
  );
  assert.equal(
    app.downloadUrlFor('https://example.com/agenda.docx'),
    'https://example.com/agenda.docx',
  );
  assert.equal(
    app.downloadUrlFor('https://example.com/agenda.docx?download=0'),
    'https://example.com/agenda.docx?download=0',
  );
});

test('subject headings split class/teacher/period only when it looks like a teacher', () => {
  assert.deepEqual(plain(app.splitSubjectHeading('Science – Ms. Example')),
    { className: 'Science', teacher: 'Ms. Example', period: null });
  assert.deepEqual(plain(app.splitSubjectHeading('Art (Coach Example)')),
    { className: 'Art', teacher: 'Coach Example', period: null });
  assert.deepEqual(plain(app.splitSubjectHeading('H. Math')),
    { className: 'H. Math', teacher: '', period: null });
  // A dash without a teacher stays part of the class name.
  assert.deepEqual(plain(app.splitSubjectHeading('English - Honors')),
    { className: 'English - Honors', teacher: '', period: null });
  assert.deepEqual(plain(app.splitSubjectHeading('History Period 2 – Mr. Example')),
    { className: 'History', teacher: 'Mr. Example', period: 2 });
});

test('class options default chosen; saved choices win; renamed headings start chosen', () => {
  const subjects = [
    { name: 'Science – Ms. Example' },
    { name: 'Art' },
    { name: 'Science – Ms. Example' },
    { name: '' },
  ];
  const fresh = app.classOptions(subjects, app.defaultSettings());
  assert.equal(fresh.length, 2);
  assert.ok(fresh.every((option) => option.selected));
  assert.equal(fresh[0].teacher, 'Ms. Example');

  const saved = app.withClassChoice(app.defaultSettings(), fresh[1].key,
    { selected: false, teacher: 'Coach Example', period: 5 });
  const options = app.classOptions(subjects, saved);
  assert.deepEqual(
    plain(options.map(({ selected, teacher, period }) => ({ selected, teacher, period }))),
    [
      { selected: true, teacher: 'Ms. Example', period: null },
      { selected: false, teacher: 'Coach Example', period: 5 },
    ],
  );

  // Teacher change = new heading = new key = chosen by default (never hidden).
  const renamed = app.classOptions([{ name: 'Art – Ms. New' }], saved);
  assert.equal(renamed[0].selected, true);
});

test('explicitly cleared teacher/period stay cleared; unset fields use heading defaults', () => {
  const subjects = [{ name: 'History Period 2 – Mr. Example' }];
  const key = app.classKey(subjects[0].name);

  // Clearing both fields in Settings persists '' / null; the heading's
  // teacher and period must not come back on the next render or reload.
  const cleared = app.withClassChoice(app.defaultSettings(), key,
    { selected: true, teacher: '', period: null });
  const [clearedOption] = app.classOptions(subjects, cleared);
  assert.equal(clearedOption.teacher, '');
  assert.equal(clearedOption.period, null);
  // Same after a storage round-trip.
  const reloaded = app.parseSettings(JSON.stringify(cleared));
  const [reloadedOption] = app.classOptions(subjects, reloaded);
  assert.equal(reloadedOption.teacher, '');
  assert.equal(reloadedOption.period, null);

  // Clearing only one field leaves the other saved value alone.
  const teacherOnly = app.withClassChoice(app.defaultSettings(), key,
    { selected: true, teacher: '', period: 4 });
  assert.equal(app.classOptions(subjects, teacherOnly)[0].teacher, '');
  assert.equal(app.classOptions(subjects, teacherOnly)[0].period, 4);
  const periodOnly = app.withClassChoice(app.defaultSettings(), key,
    { selected: true, teacher: 'Ms. Other', period: null });
  assert.equal(app.classOptions(subjects, periodOnly)[0].teacher, 'Ms. Other');
  assert.equal(app.classOptions(subjects, periodOnly)[0].period, null);

  // A choice that never set teacher/period still gets the heading defaults.
  const unset = app.withClassChoice(app.defaultSettings(), key, { selected: false });
  const [unsetOption] = app.classOptions(subjects, unset);
  assert.equal(unsetOption.selected, false);
  assert.equal(unsetOption.teacher, 'Mr. Example');
  assert.equal(unsetOption.period, 2);
});

test('cached agenda from a different source is never a successful load', () => {
  const cachedWeek = { subjects: [{ name: 'Science – Ms. Example' }] };
  const mismatched = {
    status: 'structured', fromCache: true, sourceMatches: false,
    currentWeek: cachedWeek, error: { code: 'fetch-failed', message: 'nope' },
  };
  assert.deepEqual(plain(app.usableSubjects(mismatched)), []);
  assert.equal(app.agendaLoaded(mismatched), false);

  const matchingCache = { ...mismatched, sourceMatches: true };
  assert.equal(app.usableSubjects(matchingCache).length, 1);
  assert.equal(app.agendaLoaded(matchingCache), true);

  const fresh = { ...mismatched, fromCache: false, sourceMatches: true, error: null };
  assert.equal(app.agendaLoaded(fresh), true);
  assert.equal(app.agendaLoaded({ ...fresh, status: 'unavailable' }), false);
  assert.equal(app.agendaLoaded(null), false);
  assert.deepEqual(plain(app.usableSubjects(null)), []);
});

test('shipped surface: launcher, route, allowlist, precache, privacy', () => {
  const html = read('index.html');
  assert.match(html, /id: 'levi-school-agenda'/);
  assert.match(html, /title: "Levi's School Agenda"/);
  assert.match(html, /route: 'levi-school-agenda'/);
  assert.match(html, /id="levi-school-agenda-view"/);
  assert.match(html, /'levi-school-agenda': document\.getElementById\('levi-school-agenda-view'\)/);
  assert.match(html, /js\/levi-school-agenda-engine\.js/);
  assert.match(html, /js\/levi-school-agenda\.js/);
  assert.match(html, /css\/levi-school-agenda\.css/);
  // LSA sits after TPC in the canonical launcher order.
  assert.ok(html.indexOf("id: 'tire-pressure-calculator'") < html.indexOf("id: 'levi-school-agenda'"));
  assert.ok(html.indexOf("id: 'levi-school-agenda'") < html.indexOf("id: 'road-bike-checklist'"));

  const allowlist = read('scripts/pages-runtime-allowlist.mjs');
  const worker = read('service-worker.js');
  for (const file of [
    'css/levi-school-agenda.css',
    'js/levi-school-agenda-engine.js',
    'js/levi-school-agenda.js',
    'icons/levi-school-agenda.png',
    'icons/levi-school-agenda.svg',
  ]) {
    assert.ok(allowlist.includes(`'${file}'`), `allowlist missing ${file}`);
    assert.ok(worker.includes(`'./${file}'`), `precache missing ${file}`);
  }
  assert.match(read('privacy-policy.html'), /Levi's School Agenda/);
  assert.match(read('js/status-scrim.js'), /'\/levi-school-agenda', 'lsa'/);
});

test('no agenda link or teacher data is hardcoded in shipped LSA code', () => {
  for (const file of ['js/levi-school-agenda.js', 'index.html']) {
    assert.doesNotMatch(read(file), /sharepoint\.com\/:w:/, file);
  }
});

const syntheticWeek = {
  label: 'Weekly Agenda Q2 Week 9',
  mondayIso: '2026-12-14',
  fridayIso: '2026-12-18',
  intro: [{ text: 'Friday is a half day.', paragraphs: [{ text: 'Friday is a half day.' }], order: 1 }],
  subjects: [
    {
      name: 'Science – Ms. Example',
      teacherNotes: [{ text: 'Bring a charged laptop all week.', paragraphs: [], order: 2 }],
      days: {
        monday: [{ text: 'Quiz on cells. Study the diagram.', paragraphs: [], order: 3 }],
        tuesday: [], wednesday: [], thursday: [], friday: [],
      },
      unassignedRows: [],
      order: 2,
    },
    {
      name: 'Art (Coach Example)',
      teacherNotes: [],
      days: {
        monday: [{ text: 'Project due Monday.', paragraphs: [], order: 4 }],
        tuesday: [], wednesday: [], thursday: [], friday: [],
      },
      unassignedRows: [],
      order: 5,
    },
  ],
  everythingElse: [],
  warnings: [],
};

test('week dates: range formatting and dated Mon-Fri days, never guessed', () => {
  assert.equal(app.formatWeekRange(syntheticWeek), 'December 14–18, 2026');
  assert.equal(
    app.formatWeekRange({ mondayIso: '2026-12-28', fridayIso: '2027-01-01' }),
    'December 28, 2026 – January 1, 2027',
  );
  assert.equal(app.formatWeekRange({ mondayIso: null }), '');
  assert.deepEqual(
    plain(app.weekDays(syntheticWeek).map((day) => day.iso)),
    ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'],
  );
  // Unknown dates stay unknown — no invented day numbers.
  assert.ok(app.weekDays({ mondayIso: null }).every((day) => day.iso === null));
  assert.equal(app.addDaysIso('2026-12-31', 1), '2027-01-01');
});

test('today state: in-week, weekend, and other weeks are never today', () => {
  assert.deepEqual(
    plain(app.todayState(syntheticWeek, new Date(2026, 11, 17))),
    { kind: 'in-week', iso: '2026-12-17', weekdayId: 'thursday' },
  );
  assert.equal(app.todayState(syntheticWeek, new Date(2026, 11, 19)).kind, 'weekend');
  assert.equal(app.todayState(syntheticWeek, new Date(2026, 11, 20)).kind, 'weekend');
  assert.equal(app.todayState(syntheticWeek, new Date(2026, 11, 11)).kind, 'before-week');
  assert.equal(app.todayState(syntheticWeek, new Date(2026, 11, 21)).kind, 'after-week');
  assert.equal(app.todayState({ mondayIso: null }, new Date(2026, 11, 17)).kind, 'unknown-dates');
  assert.equal(app.weekdayIdForDate(new Date(2026, 11, 14)), 'monday');
  assert.equal(app.weekdayIdForDate(new Date(2026, 11, 19)), null);
});

test('agenda state: every loading/missing/mismatch/outdated state is distinct', () => {
  const configured = { ...app.defaultSettings(), sourceUrl: 'https://example.com/a' };
  assert.equal(app.agendaState({ settings: app.defaultSettings(), outcome: null, loading: false }).kind,
    'no-source');
  assert.equal(app.agendaState({ settings: configured, outcome: null, loading: true }).kind, 'loading');
  assert.equal(app.agendaState({ settings: configured, outcome: null, loading: false }).kind, 'not-loaded');
  assert.equal(app.agendaState({
    settings: configured, loading: false,
    outcome: { status: 'structured', sourceMatches: false, currentWeek: syntheticWeek },
  }).kind, 'source-mismatch');
  assert.equal(app.agendaState({
    settings: configured, loading: false,
    outcome: { status: 'unavailable', sourceMatches: true, currentWeek: null },
  }).kind, 'unavailable');
  assert.equal(app.agendaState({
    settings: configured, loading: false,
    outcome: { status: 'source-order', sourceMatches: true, currentWeek: null, sourceOrder: [] },
  }).kind, 'source-order');
  const ready = app.agendaState({
    settings: configured, loading: false,
    outcome: { status: 'structured', sourceMatches: true, fromCache: true, currentWeek: syntheticWeek },
    assessment: { state: 'stale' },
  });
  assert.equal(ready.kind, 'ready');
  assert.equal(ready.fromCache, true);
  assert.equal(ready.freshness, 'stale');
});

test('personalized classes: turned-off counted; highlights chosen-only and verbatim', () => {
  const artKey = app.classKey('Art (Coach Example)');
  const settings = app.withClassChoice(
    { ...app.defaultSettings(), sourceUrl: 'https://example.com/a' },
    artKey, { selected: false, teacher: 'Coach Example', period: null },
  );
  const { chosen, turnedOff } = app.weekClasses(syntheticWeek, settings);
  assert.deepEqual(plain(chosen.map((entry) => entry.option.className)), ['Science']);
  assert.deepEqual(plain(turnedOff.map((entry) => entry.option.className)), ['Art']);

  const highlights = app.weekHighlights(engine, syntheticWeek, settings);
  // Art's "Project due Monday" is turned off, so it is not highlighted;
  // Science excerpts are the teachers' exact words with day/subject only.
  assert.ok(highlights.length >= 2);
  assert.ok(highlights.every((highlight) => highlight.className === 'Science'));
  assert.ok(highlights.some((highlight) => highlight.text === 'Quiz on cells.'
    && highlight.dayLabel === 'Monday'));
  assert.ok(highlights.some((highlight) => highlight.text === 'Bring a charged laptop all week.'
    && highlight.dayLabel === null));
});

test('repeated subject sections merge under one saved preference, nothing dropped', () => {
  const entry = (text, order) => ({ text, paragraphs: [], order });
  const week = {
    subjects: [
      {
        name: 'Science – Ms. Example',
        teacherNotes: [{ text: 'First section note.', paragraphs: [], order: 2 }],
        days: { monday: [entry('Cells reading', 3)], tuesday: [], wednesday: [], thursday: [], friday: [] },
        unassignedRows: [{ cells: [{ text: 'First loose row' }], order: 4 }],
        order: 1,
      },
      {
        name: 'Art (Coach Example)',
        teacherNotes: [],
        days: { monday: [entry('Sketchbook check', 6)], tuesday: [], wednesday: [], thursday: [], friday: [] },
        unassignedRows: [],
        order: 5,
      },
      {
        // Same class, heading differs only in case/spacing: still one class.
        name: 'science  –  ms. example',
        teacherNotes: [{ text: 'Second section note. Quiz Friday.', paragraphs: [], order: 8 }],
        days: { monday: [entry('Lab safety sheet', 9)], tuesday: [entry('Density lab', 10)], wednesday: [], thursday: [], friday: [] },
        unassignedRows: [{ cells: [{ text: 'Second loose row' }], order: 11 }],
        order: 7,
      },
    ],
  };

  const { classes, chosen } = app.weekClasses(week, app.defaultSettings());
  assert.equal(classes.length, 2);
  const science = chosen.find((item) => item.option.className === 'Science');
  assert.deepEqual(plain(science.subject.days.monday.map((item) => item.text)),
    ['Cells reading', 'Lab safety sheet']);
  assert.deepEqual(plain(science.subject.days.tuesday.map((item) => item.text)), ['Density lab']);
  assert.deepEqual(plain(science.subject.teacherNotes.map((note) => note.text)),
    ['First section note.', 'Second section note. Quiz Friday.']);
  assert.deepEqual(
    plain(science.subject.unassignedRows.map((row) => row.cells[0].text)),
    ['First loose row', 'Second loose row'],
  );
  // Parsed subjects are not mutated by the merge.
  assert.equal(week.subjects[0].days.monday.length, 1);
  assert.equal(week.subjects[2].teacherNotes.length, 1);
  // Settings still shows exactly one row for the repeated class.
  assert.equal(app.classOptions(week.subjects, app.defaultSettings()).length, 2);
  // Highlights from the second section match by class key, not exact heading.
  const highlights = app.weekHighlights(engine, week, app.defaultSettings());
  assert.ok(highlights.some((highlight) => highlight.text === 'Quiz Friday.'
    && highlight.className === 'Science'));

  // The one saved preference governs the merged class: turned off hides
  // both sections and counts once.
  const off = app.withClassChoice(app.defaultSettings(), science.option.key,
    { selected: false, teacher: 'Ms. Example', period: null });
  const offResult = app.weekClasses(week, off);
  assert.deepEqual(plain(offResult.chosen.map((item) => item.option.className)), ['Art']);
  assert.equal(offResult.turnedOff.length, 1);
  assert.deepEqual(plain(offResult.turnedOff[0].subject.days.monday.map((item) => item.text)),
    ['Cells reading', 'Lab safety sheet']);
});

test('unnamed subjects are kept for the fallback section, never classes', () => {
  const entry = (text, order) => ({ text, paragraphs: [], order });
  const week = {
    subjects: [
      {
        name: '',
        teacherNotes: [{ text: 'Heading-less note.', paragraphs: [], order: 2 }],
        days: { monday: [entry('Mystery Monday work', 3)], tuesday: [], wednesday: [], thursday: [], friday: [] },
        unassignedRows: [],
        order: 1,
      },
      {
        name: 'Science – Ms. Example',
        teacherNotes: [],
        days: { monday: [entry('Cells reading', 5)], tuesday: [], wednesday: [], thursday: [], friday: [] },
        unassignedRows: [],
        order: 4,
      },
      {
        name: '   ',
        teacherNotes: [],
        days: { monday: [], tuesday: [entry('Mystery Tuesday work', 7)], wednesday: [], thursday: [], friday: [] },
        unassignedRows: [],
        order: 6,
      },
    ],
  };
  const unnamed = app.unnamedSubjects(week);
  assert.equal(unnamed.length, 2);
  assert.equal(unnamed[0].days.monday[0].text, 'Mystery Monday work');
  assert.equal(unnamed[1].days.tuesday[0].text, 'Mystery Tuesday work');
  // Unnamed content gets no Settings row and no class counts.
  assert.equal(app.classOptions(week.subjects, app.defaultSettings()).length, 1);
  const { classes, chosen, turnedOff } = app.weekClasses(week, app.defaultSettings());
  assert.equal(classes.length, 1);
  assert.equal(chosen.length, 1);
  assert.equal(turnedOff.length, 0);
  assert.deepEqual(plain(app.unnamedSubjects(null)), []);
  assert.deepEqual(plain(app.unnamedSubjects({ subjects: [] })), []);
});

test('history: earlier weeks only; cached copy and wrong source offer none', () => {
  const pastWeek = { ...syntheticWeek, mondayIso: '2026-12-07', fridayIso: '2026-12-11' };
  const fresh = { sourceMatches: true, fromCache: false, weeks: [syntheticWeek, pastWeek] };
  assert.deepEqual(plain(app.pastWeeks(fresh).map((week) => week.mondayIso)), ['2026-12-07']);
  const cached = { sourceMatches: true, fromCache: true, weeks: [syntheticWeek] };
  assert.deepEqual(plain(app.pastWeeks(cached)), []);
  assert.deepEqual(plain(app.pastWeeks({ ...fresh, sourceMatches: false })), []);
  assert.deepEqual(plain(app.pastWeeks(null)), []);
});

test('subject visuals key off plain subject words', () => {
  assert.equal(app.subjectVisual('English Language Arts'), 'ela');
  assert.equal(app.subjectVisual('H. Math'), 'math');
  assert.equal(app.subjectVisual('Science'), 'science');
  assert.equal(app.subjectVisual('Social Studies'), 'social');
  assert.equal(app.subjectVisual('Spanish'), 'spanish');
  assert.equal(app.subjectVisual('Art'), 'art');
  assert.equal(app.subjectVisual('Band'), 'music');
  assert.equal(app.subjectVisual('Physical Education'), 'pe');
  assert.equal(app.subjectVisual('Robotics'), 'tech');
  assert.equal(app.subjectVisual('Homeroom'), 'default');
});

test('Phase 3/4A surface: three tabs, Settings via gear, guided review present', () => {
  const js = read('js/levi-school-agenda.js');
  for (const label of ['My week', 'Today', 'History']) {
    assert.ok(js.includes(`label: '${label}'`), `missing tab ${label}`);
  }
  // Settings is not a tab; the gear opens it and Back leaves it.
  assert.ok(!js.includes("label: 'Settings'"), 'Settings must not be a tab');
  assert.match(js, /data-lsa-action="open-settings" aria-label="Settings"/);
  assert.match(js, /data-lsa-action="settings-back">← Back</);
  for (const banned of [
    'Sample agenda', 'Dec 17 demo',
    'Sample Middle School', 'Reset review', 'Weekly review', 'Ask Mom or Dad to check',
  ]) {
    assert.ok(!js.includes(banned), `prototype text leaked: ${banned}`);
  }
  // Phase 4A guided review entry points and copy.
  for (const present of [
    'Review my week', 'Continue review', 'Revisit my week',
    'Sunday review done.', 'Mark ${step.label} reviewed',
    'Everything from the teachers', 'Teacher notes',
    'This phone is', 'on a parent phone', 'days reviewed',
  ]) {
    assert.ok(js.includes(present), `review copy missing: ${present}`);
  }
  assert.match(js, /Worth remembering/);
  assert.match(js, /not a complete list/);
  assert.match(js, /Past agenda/);
  assert.match(js, /No school agenda for/);
});

// Contrast: every text/background pair the LSA palette introduces, both themes.
function luminance(hex) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function tokens(block) {
  return Object.fromEntries([...block.matchAll(/--lsa-([\w-]+):\s*(#[0-9a-f]{6});/gi)]
    .map((m) => [m[1], m[2].toLowerCase()]));
}

test('LSA palette contrast passes WCAG AA in both themes', () => {
  const css = read('css/levi-school-agenda.css');
  const light = tokens(css.match(/\.levi_school_agenda_view \{([^}]*)\}/s)[1]);
  const dark = tokens(css.match(/:root\[data-theme="dark"\] \.levi_school_agenda_view \{([^}]*)\}/s)[1]);
  const pairs = [
    ['text', 'bg'], ['text', 'surface'], ['text', 'surface-2'], ['text', 'tab-bg'],
    ['dim', 'bg'], ['dim', 'surface'], ['dim', 'surface-2'], ['dim', 'tab-bg'],
    ['accent', 'bg'], ['accent', 'surface'],
    ['accent-ink', 'accent'],
    ['accent-soft-text', 'accent-soft-bg'], ['accent-soft-text', 'surface'],
    ['navy-text', 'navy'], ['navy-text', 'navy-2'],
    ['navy-dim', 'navy'], ['navy-dim', 'navy-2'],
    ['mint-text', 'mint'], ['mint', 'navy'],
    ['green', 'bg'], ['green', 'surface'], ['green', 'green-bg'],
    ['amber-text', 'amber-bg'], ['amber-text', 'surface'],
    ['mark-text', 'mark-bg'],
    ['error', 'error-bg'], ['error', 'surface'],
    ...['ela', 'math', 'science', 'social', 'spanish', 'art', 'music', 'pe', 'tech', 'default']
      .map((name) => [`chip-${name}-text`, `chip-${name}-bg`]),
  ];
  for (const [name, palette] of [['light', light], ['dark', dark]]) {
    for (const [fg, bg] of pairs) {
      assert.ok(palette[fg] && palette[bg], `${name} missing --lsa-${fg}/--lsa-${bg}`);
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= 4.5, `${name} ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
    // Floating pill: inactive tab text sits on the frosted surface —
    // tab-bg at 84% over whatever scrolls beneath. Check the composite
    // over the page bg and over the darkest content (the navy hero).
    for (const behind of ['bg', 'navy']) {
      const composite = blend(palette['tab-bg'], palette[behind], 0.84);
      const ratio = contrast(palette.dim, composite);
      assert.ok(ratio >= 4.5,
        `${name} dim on 84% tab-bg over ${behind} is ${ratio.toFixed(2)}:1`);
    }
  }
});

function blend(fgHex, bgHex, alpha) {
  const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  const mixed = [1, 3, 5].map((i) => Math.round(
    channel(fgHex, i) * alpha + channel(bgHex, i) * (1 - alpha),
  ));
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

test('LSA floating pill nav matches LLT/TPC geometry in LSA tokens', () => {
  const css = read('css/levi-school-agenda.css');
  const js = read('js/levi-school-agenda.js');
  // Unfiltered shell positions the pill and carries the veil; a
  // backdrop-filter on it would make it a backdrop root the veil
  // cannot sample the page through (content beside the pill sharp).
  const shell = css.match(/\.lsa_tabbar_shell \{([^}]*)\}/s);
  assert.ok(shell, 'pill nav must have an unfiltered shell wrapper');
  assert.ok(!/backdrop-filter|isolation|opacity|mask/.test(shell[1]),
    'shell must not carry a backdrop root');
  assert.match(shell[1], /position: fixed;/);
  assert.match(shell[1], /bottom: calc\(12px \+ env\(safe-area-inset-bottom, 0px\)\);/);
  assert.match(shell[1], /width: min\(calc\(100vw - 32px\), 398px\);/);
  assert.match(shell[1], /pointer-events: none;/);
  const pill = css.match(/\.lsa_tabbar \{([^}]*)\}/s);
  assert.ok(pill, 'pill nav missing');
  assert.match(pill[1], /grid-template-columns: repeat\(3, 1fr\);/);
  assert.match(pill[1], /gap: 4px;/);
  assert.match(pill[1], /padding: 6px;/);
  assert.match(pill[1], /border-radius: 36px;/);
  assert.match(pill[1], /background: color-mix\(in srgb, var\(--lsa-tab-bg\) 84%, transparent\);/);
  assert.match(pill[1], /backdrop-filter: blur\(18px\) saturate\(150%\);/);
  assert.match(pill[1], /pointer-events: auto;/);
  const veil = css.match(/\.lsa_tabbar_shell::before \{([^}]*)\}/s);
  assert.ok(veil, 'pill nav shell must have a ::before veil');
  assert.match(veil[1], /left: -16px;/);
  assert.match(veil[1], /top: 0;/);
  assert.match(veil[1], /bottom: calc\(-12px - env\(safe-area-inset-bottom, 0px\)\);/);
  assert.match(veil[1], /width: calc\(100% \+ 32px\);/);
  assert.match(veil[1], /background: linear-gradient\(to bottom, transparent, color-mix\(in srgb, var\(--lsa-bg\) 85%, transparent\) 100%\);/);
  assert.match(veil[1], /backdrop-filter: blur\(14px\) saturate\(140%\);/);
  assert.match(veil[1], /mask-image: linear-gradient\(to bottom, transparent, black 55%\);/);
  assert.match(veil[1], /pointer-events: none;/);
  assert.match(css, /:root\[data-theme="dark"\] \.lsa_tabbar_shell::before \{\s*background: linear-gradient\(to bottom, transparent, color-mix\(in srgb, var\(--lsa-bg\) 90%, transparent\) 100%\);/);
  const tab = css.match(/\.lsa_tab \{([^}]*)\}/s);
  assert.match(tab[1], /min-height: 54px;/);
  assert.match(tab[1], /border-radius: 28px;/);
  assert.match(tab[1], /color: var\(--lsa-dim\);/);
  // No scroll-hide: the pill never translates away on scroll.
  assert.ok(!/scroll-hidden|is-scroll/.test(css + js), 'no scroll-hide behavior');
  // The shell does not render in Settings or the guided review, so
  // pill and veil hide together; Back is the visible exit.
  assert.match(js, /tab === 'settings' \|\| tab === 'review' \? '' : `/);
  assert.ok(js.includes('lsa_tabbar_shell'), 'JS must render the pill inside the shell');
  // Bottom clearance clears pill (68px) + 12px offset + safe area.
  assert.match(css, /\.lsa_shell \{ padding-bottom: calc\(7rem \+ env\(safe-area-inset-bottom, 0px\)\); \}/);
});

test('LSA uses the spec font stack, not the ecosystem Montserrat', () => {
  const css = read('css/levi-school-agenda.css');
  assert.match(css, /--lsa-font:\s*Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;/);
  assert.doesNotMatch(css, /Montserrat/);
});

// ------------------------------------------------- Phase 3.1 retrieval --
test('native HTTP adapter: base64 and defensive data shapes decode', async () => {
  const bytes = [80, 75, 3, 4, 20, 0, 8, 0];
  const base64 = Buffer.from(bytes).toString('base64');
  const shapes = [
    base64,
    `data:application/octet-stream;base64,${base64}`,
    bytes,
    Uint8Array.from(bytes).buffer,
    Uint8Array.from([9, 9, ...bytes, 9]).subarray(2, 2 + bytes.length),
    new Blob([Uint8Array.from(bytes)]),
    { arrayBuffer: async () => Uint8Array.from(bytes).buffer },
  ];
  for (const shape of shapes) {
    const buffer = await app.nativeDataToArrayBuffer(shape);
    assert.deepEqual([...new Uint8Array(buffer)], bytes);
  }
  await assert.rejects(() => app.nativeDataToArrayBuffer('not!base64'));
  await assert.rejects(() => app.nativeDataToArrayBuffer([256]));
  await assert.rejects(() => app.nativeDataToArrayBuffer(null));
  await assert.rejects(() => app.nativeDataToArrayBuffer({ data: base64 }));
});

test('native HTTP adapter: request shape, status, and failure propagation', async () => {
  const calls = [];
  const plugin = {
    request: async (options) => {
      calls.push(options);
      return { status: 200, data: Buffer.from([80, 75]).toString('base64') };
    },
  };
  const fetchImpl = app.createNativeFetch(plugin);
  const response = await fetchImpl('https://example.org/agenda?download=1', { signal: null });
  assert.equal(response.ok, true);
  assert.equal(response.status, 200);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [80, 75]);
  assert.deepEqual(plain(calls), [{
    url: 'https://example.org/agenda?download=1',
    method: 'GET',
    responseType: 'arraybuffer',
    connectTimeout: app.NATIVE_HTTP_TIMEOUT_MS,
    readTimeout: app.NATIVE_HTTP_TIMEOUT_MS,
  }]);
  assert.equal(app.NATIVE_HTTP_TIMEOUT_MS, 20000, 'matches the engine budget');

  const httpError = app.createNativeFetch({
    request: async () => ({ status: 403, data: 'forbidden' }),
  });
  const refused = await httpError('https://example.org/agenda');
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 403);

  const offline = app.createNativeFetch({
    request: async () => { throw new Error('network down'); },
  });
  await assert.rejects(() => offline('https://example.org/agenda'), /network down/);
});

test('agenda state: an imported agenda shows with no link; a link cache does not', () => {
  const imported = {
    status: 'structured', origin: 'import', sourceMatches: true,
    fromCache: true, currentWeek: syntheticWeek,
  };
  const ready = app.agendaState({
    settings: app.defaultSettings(), outcome: imported, loading: false,
    assessment: { state: 'current' },
  });
  assert.equal(ready.kind, 'ready');

  const linkCache = { ...imported, origin: 'link' };
  assert.equal(app.agendaState({
    settings: app.defaultSettings(), outcome: linkCache, loading: false,
  }).kind, 'no-source');
});

test('Phase 3.1 surface: native HTTP isolated to LSA, import fallback present', () => {
  const js = read('js/levi-school-agenda.js');
  assert.match(js, /CapacitorHttp/);
  assert.match(js, /isNativePlatform/);
  assert.match(js, /Import agenda file \(\.docx\)/);
  assert.match(js, /imported on/);
  // No global fetch patching: the Capacitor config must not enable
  // CapacitorHttp (that would reroute every fetch, Supabase included).
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.plugins?.CapacitorHttp?.enabled, undefined);
  // Production copy never claims to detect CORS specifically.
  assert.doesNotMatch(js, /CORS|cross-origin/i);
});

test('PWA download-then-import and first-open guidance surface', () => {
  const js = read('js/levi-school-agenda.js');
  const css = read('css/levi-school-agenda.css');
  assert.equal(app.GUIDANCE_KEY, 'lando-world:levi-school-agenda:guidance-seen:v1');
  assert.match(js, /Download, then import/);
  assert.match(js, /Download agenda file/);
  assert.match(js, /downloadUrlFor\(settings\.sourceUrl\)/);
  assert.match(js, /showPwaDownloadSteps\(\)/);
  assert.match(js, /useDownloadRecovery\(\)/);
  assert.match(js, /Download, then import below/);
  assert.match(js, /Open school agenda/);
  assert.doesNotMatch(js, /Open the original/);
  assert.match(css, /\.lsa_btn--external \{/);
  assert.match(js, /How LSA works/);
  assert.match(js, /Levi’s week, without the giant document/);
  assert.match(js, /A parent adds the agenda link and picks Levi’s classes\. Once\./);
  assert.match(js, /data-lsa-action="guidance-done">Got it</);
  assert.doesNotMatch(js, /Don’t show this again|Don't show this again/);
  assert.match(css, /\.lsa_guidance_overlay \{/);
  assert.match(css, /\.lsa_step_number \{/);
});

test('native HTTP adapter: overall deadline bounds a hung native request', async () => {
  let settleNative;
  const hanging = {
    request: () => new Promise((resolve) => { settleNative = resolve; }),
  };
  const fetchImpl = app.createNativeFetch(hanging, { timeoutMs: 25 });
  const started = Date.now();
  await assert.rejects(
    () => fetchImpl('https://example.org/agenda', { signal: null }),
    (error) => error.name === 'AbortError',
  );
  assert.ok(Date.now() - started < 5000, 'deadline fired instead of hanging');
  // The late native result is ignored, never surfaced or thrown.
  settleNative({ status: 200, data: Buffer.from([80, 75]).toString('base64') });
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test('native HTTP adapter: engine AbortSignal settles the request', async () => {
  let calls = 0;
  const hanging = {
    request: () => { calls += 1; return new Promise(() => {}); },
  };
  const fetchImpl = app.createNativeFetch(hanging, { timeoutMs: 60000 });
  const controller = new AbortController();
  const pending = fetchImpl('https://example.org/agenda', { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error.name === 'AbortError');
  assert.equal(calls, 1);

  // Already-aborted signal: no native request is started at all.
  await assert.rejects(
    () => fetchImpl('https://example.org/agenda', { signal: controller.signal }),
    (error) => error.name === 'AbortError',
  );
  assert.equal(calls, 1, 'pre-aborted signal never reaches the plugin');
});

// ------------------------------------------------ Phase 4A review --
test('role: levi/parent persist in settings; junk and unset stay unset', () => {
  assert.equal(app.parseSettings(JSON.stringify({ role: 'levi' })).role, 'levi');
  assert.equal(app.parseSettings(JSON.stringify({ role: 'parent' })).role, 'parent');
  assert.equal(app.parseSettings(JSON.stringify({ role: 'admin' })).role, null);
  assert.equal(app.parseSettings(JSON.stringify({})).role, null);
  // Role survives the class-choice round-trip untouched.
  const withRole = { ...app.defaultSettings(), role: 'levi' };
  assert.equal(app.withClassChoice(withRole, 'art', { selected: false }).role, 'levi');
});

test('target Monday matches the engine rule all week', () => {
  // Sunday Dec 13 and Saturday Dec 19 are about Monday Dec 14 / 21;
  // Mon-Fri are about their own Monday.
  const cases = [
    [new Date(2026, 11, 13), '2026-12-14'],
    [new Date(2026, 11, 14), '2026-12-14'],
    [new Date(2026, 11, 18), '2026-12-14'],
    [new Date(2026, 11, 19), '2026-12-21'],
    [new Date(2026, 11, 20), '2026-12-21'],
  ];
  for (const [date, monday] of cases) {
    assert.equal(app.targetMondayFor(date), monday);
    assert.equal(app.targetMondayFor(date), engine.targetMondayFor(date));
  }
});

test('review record: partial marks persist, Done is monotonic, revisit never moves it', () => {
  let record = app.emptyReviewRecord('2026-12-14', 'Weekly Agenda');
  record = app.withDayReviewed(record, 'monday');
  record = app.withDayReviewed(record, 'wednesday');
  record = app.withDayReviewed(record, 'monday'); // duplicate mark is a no-op
  record = app.withDayReviewed(record, 'saturday'); // not a school day
  assert.deepEqual(plain(record.daysReviewed), ['monday', 'wednesday']);
  assert.deepEqual(plain(app.reviewProgress(record)), { count: 2, total: 5, done: false });

  // Storage round-trip keeps the partial record exactly.
  const stored = app.parseReviews(JSON.stringify({ '2026-12-14': record }));
  assert.deepEqual(plain(stored['2026-12-14'].daysReviewed), ['monday', 'wednesday']);
  assert.equal(stored['2026-12-14'].reviewedAt, null);

  const done = app.completeReviewRecord(record, {
    nowIso: '2026-12-13T19:03:00.000Z',
    contentState: 'cached',
    recordedBy: 'parent',
    weekLabel: 'Weekly Agenda',
    contentFingerprint: 'abc12345',
  });
  assert.equal(done.reviewedAt, '2026-12-13T19:03:00.000Z');
  assert.equal(done.contentState, 'cached');
  assert.equal(done.recordedBy, 'parent');
  assert.equal(app.reviewProgress(done).done, true);

  // Finishing a revisit later changes nothing about the first Done.
  const revisited = app.completeReviewRecord(done, {
    nowIso: '2026-12-16T08:00:00.000Z',
    contentState: 'structured',
    recordedBy: 'levi',
    weekLabel: 'Weekly Agenda (fixed label)',
    contentFingerprint: 'different',
  });
  assert.deepEqual(plain(revisited), plain(done));

  // Junk records and non-Monday keys are dropped, never crash.
  assert.deepEqual(plain(app.parseReviews('{nope')), {});
  assert.deepEqual(plain(app.parseReviews(JSON.stringify({ nope: record }))), {});
  assert.equal(app.normalizeReviewRecord(null, '2026-12-14'), null);
});

test('week identity is the Monday: label-only edits reset nothing, new Monday is fresh', () => {
  const done = app.completeReviewRecord(app.emptyReviewRecord('2026-12-14'), {
    nowIso: '2026-12-13T19:03:00.000Z', contentState: 'structured', recordedBy: 'levi',
  });
  const reviews = app.parseReviews(JSON.stringify({ '2026-12-14': done }));
  // Same Monday, whatever the label says now: the record stands.
  assert.equal(reviews['2026-12-14'].reviewedAt, '2026-12-13T19:03:00.000Z');
  // A new Monday has no record yet.
  assert.equal(reviews['2026-12-21'], undefined);
  // Fingerprint ignores the label but notices a content change.
  const outcome = { currentWeek: syntheticWeek, sourceOrder: [] };
  const relabeled = {
    currentWeek: { ...syntheticWeek, label: 'Weekly Agenda Q2 Week 10' }, sourceOrder: [],
  };
  assert.equal(app.contentFingerprintFor(outcome), app.contentFingerprintFor(relabeled));
  const edited = {
    currentWeek: {
      ...syntheticWeek,
      intro: [{ text: 'Friday is a full day now.', paragraphs: [], order: 1 }],
    },
    sourceOrder: [],
  };
  assert.notEqual(app.contentFingerprintFor(outcome), app.contentFingerprintFor(edited));
});

test('review plan: structured/cached/source-order eligible; stale and unavailable never', () => {
  const target = '2026-12-14';
  const fresh = {
    status: 'structured', sourceMatches: true, fromCache: false,
    currentWeek: syntheticWeek, sourceOrder: [],
  };
  assert.deepEqual(plain(app.reviewPlan(fresh, target)), {
    eligible: true, reason: 'current-week', monday: target,
    collapsed: false, contentState: 'structured',
  });
  const cached = { ...fresh, fromCache: true };
  assert.equal(app.reviewPlan(cached, target).contentState, 'cached');
  assert.equal(app.reviewPlan(cached, target).eligible, true);

  // Stale and future weeks offer no review and record no Done.
  assert.equal(app.reviewPlan(fresh, '2026-12-21').eligible, false);
  assert.equal(app.reviewPlan(fresh, '2026-12-21').reason, 'stale-week');
  assert.equal(app.reviewPlan(fresh, '2026-12-07').reason, 'future-week');
  assert.equal(app.reviewPlan({ status: 'unavailable' }, target).eligible, false);
  assert.equal(app.reviewPlan({ ...fresh, sourceMatches: false }, target).eligible, false);
  assert.equal(app.reviewPlan(null, target).eligible, false);

  // Readable source-order text with no week: collapsed, keyed on the
  // target Monday, warning state attached.
  const sourceOrder = {
    status: 'source-order', sourceMatches: true, fromCache: false,
    currentWeek: null, sourceOrder: [{ kind: 'paragraph', text: 'Quiz Friday.' }],
  };
  assert.deepEqual(plain(app.reviewPlan(sourceOrder, target)), {
    eligible: true, reason: 'source-order-readable', monday: target,
    collapsed: true, contentState: 'source-order',
  });
  // Undated week with subjects: same collapsed treatment, never a
  // guessed Monday presented as verified.
  const undated = {
    ...fresh, currentWeek: { ...syntheticWeek, mondayIso: null, fridayIso: null },
  };
  const undatedPlan = app.reviewPlan(undated, target);
  assert.equal(undatedPlan.eligible, true);
  assert.equal(undatedPlan.collapsed, true);
  assert.equal(undatedPlan.contentState, 'source-order');
  assert.equal(undatedPlan.monday, target);
  // Nothing readable at all: no review.
  assert.equal(app.reviewPlan(
    { status: 'source-order', sourceMatches: true, currentWeek: null, sourceOrder: [] },
    target,
  ).eligible, false);

  // Non-Monday start: mondayIso is null but the parsed range is known,
  // so it is validated against the target week (2026-12-14..18) before
  // the collapsed fallback. A stale Tue-Fri agenda (Dec 8-11) and a
  // future Tue-Fri agenda (Dec 22-25) offer no review and no Done for
  // the upcoming week.
  const nonMonday = (weekStartIso, weekEndIso) => ({
    ...fresh,
    currentWeek: {
      ...syntheticWeek, mondayIso: null, fridayIso: null,
      weekStartIso, weekEndIso, warnings: ['week-start-not-monday'],
    },
    sourceOrder: [{ kind: 'paragraph', text: 'Quiz Friday.' }],
  });
  const stale = app.reviewPlan(nonMonday('2026-12-08', '2026-12-11'), target);
  assert.equal(stale.eligible, false);
  assert.equal(stale.reason, 'stale-week');
  const future = app.reviewPlan(nonMonday('2026-12-22', '2026-12-25'), target);
  assert.equal(future.eligible, false);
  assert.equal(future.reason, 'future-week');
  // A Tue-Fri short week overlapping the target week stays eligible,
  // collapsed, with the warning state.
  const shortWeek = app.reviewPlan(nonMonday('2026-12-15', '2026-12-18'), target);
  assert.equal(shortWeek.eligible, true);
  assert.equal(shortWeek.collapsed, true);
  assert.equal(shortWeek.contentState, 'source-order');
  assert.equal(shortWeek.monday, target);
  // Dates present but unusable cannot prove this is the target week.
  assert.equal(app.reviewPlan(nonMonday('2026-12-18', '2026-12-15'), target).eligible, false);
  assert.equal(app.reviewPlan(nonMonday('not-a-date', '2026-12-18'), target).eligible, false);
});

test('preamble: announcements before the week heading lead the collapsed review', () => {
  const week = {
    ...syntheticWeek,
    everythingElse: [
      { kind: 'paragraph', text: 'In-week note.', paragraphs: [], order: 6 },
      { kind: 'paragraph', text: 'Picture day is Thursday.', paragraphs: [], order: -1 },
      { kind: 'paragraph', text: 'Book fair all week.', paragraphs: [], order: -2 },
      { kind: 'paragraph', text: '', paragraphs: [], order: -3 },
    ],
  };
  // Only the pre-heading blocks, in document order; in-week
  // everythingElse already rides in sourceOrder and is not repeated.
  assert.deepEqual(
    plain(app.preambleBlocks(week).map((block) => block.text)),
    ['Book fair all week.', 'Picture day is Thursday.'],
  );
  assert.deepEqual(plain(app.preambleBlocks(syntheticWeek)), []);
  assert.deepEqual(plain(app.preambleBlocks(null)), []);
});

test('review steps: Mon-Fri, then notes, then finale; empty steps skipped', () => {
  const plan = app.reviewPlan({
    status: 'structured', sourceMatches: true, fromCache: false,
    currentWeek: syntheticWeek, sourceOrder: [],
  }, '2026-12-14');
  assert.deepEqual(
    plain(app.reviewSteps(plan, { hasNotes: true, hasHighlights: true })
      .map((step) => step.kind)),
    ['day', 'day', 'day', 'day', 'day', 'notes', 'finale'],
  );
  assert.deepEqual(
    plain(app.reviewSteps(plan, { hasNotes: true, hasHighlights: true })
      .slice(0, 5).map((step) => step.dayId)),
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  );
  // No notes / no keyword match: steps skipped, never shown empty.
  assert.deepEqual(
    plain(app.reviewSteps(plan, { hasNotes: false, hasHighlights: false })
      .map((step) => step.kind)),
    ['day', 'day', 'day', 'day', 'day'],
  );
  assert.deepEqual(
    plain(app.reviewSteps(plan, { hasNotes: false, hasHighlights: true })
      .map((step) => step.kind)),
    ['day', 'day', 'day', 'day', 'day', 'finale'],
  );
  // Collapsed: one reading step; notes are not duplicated, finale
  // only where highlights are known.
  const collapsed = { ...plan, collapsed: true, contentState: 'source-order' };
  assert.deepEqual(
    plain(app.reviewSteps(collapsed, { hasNotes: true, hasHighlights: false })
      .map((step) => step.kind)),
    ['source'],
  );
  assert.deepEqual(
    plain(app.reviewSteps(collapsed, { hasNotes: true, hasHighlights: true })
      .map((step) => step.kind)),
    ['source', 'finale'],
  );
  assert.deepEqual(plain(app.reviewSteps({ eligible: false }, {})), []);
});

test('Phase 4B surface: opt-in Family sync, Phase 5 interface exposed', () => {
  const js = read('js/levi-school-agenda.js');
  const syncJs = read('js/levi-school-agenda-sync.js');
  assert.match(js, /lando-world:levi-school-agenda:reviews:v1/);
  assert.match(js, /window\.LandoLSAReview/);
  assert.equal(app.FAMILY_SYNC_KEY, 'lando-world:levi-school-agenda:sync:v1');
  assert.match(syncJs, /lando-world:levi-school-agenda:sync:v1/);
  // Shared family client only — never a second Supabase client — and
  // no Realtime, no reminder machinery (Phase 5), no server push.
  assert.doesNotMatch(js + syncJs, /createClient/);
  assert.match(js, /LandoSupabaseClient/);
  assert.doesNotMatch(syncJs, /\.channel\(|postgres_changes/);
  assert.doesNotMatch(js + syncJs, /LocalNotifications|scheduleNotification/);
  // Toggle in parent Settings, conflict choice, honest queue copy.
  for (const present of [
    'Family sync', 'data-lsa-action="set-family-sync"',
    'The agenda link was changed on another phone',
    'Use the family link', 'Use this phone’s link',
    'Waiting to sync to family phones',
    'The agenda itself is never',
  ]) {
    assert.ok(js.includes(present), `sync copy missing: ${present}`);
  }
  // Shipped wiring: script order, allowlist, precache.
  const html = read('index.html');
  assert.ok(html.indexOf('js/levi-school-agenda-sync.js')
    < html.indexOf('js/levi-school-agenda.js?v='));
  assert.ok(read('scripts/pages-runtime-allowlist.mjs')
    .includes("'js/levi-school-agenda-sync.js'"));
  assert.ok(read('service-worker.js').includes("'./js/levi-school-agenda-sync.js'"));
  // Privacy policy describes the shipped sync (spec §9).
  const privacy = read('privacy-policy.html');
  assert.match(privacy, /Family Sync is off unless it is turned on/);
  assert.match(privacy, /agenda link and the weekly review status/);
  assert.match(privacy, /same Supabase account used by Lee Lee's Tracker/);
  assert.match(privacy, /its content is never uploaded/);
  assert.match(privacy, /Turning Family Sync off, or signing out, stops syncing/);
  assert.doesNotMatch(privacy, /Nothing about the agenda is uploaded/);
  // Role gating hides link/class setup on Levi's phone; the role
  // buttons themselves stay visible (guardrail, no PIN).
  assert.match(js, /settings\.role === 'levi'/);
  assert.match(js, /data-lsa-action="set-role"/);
  assert.doesNotMatch(js, /<select/);
});
