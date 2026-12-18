import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(projectRoot, file), 'utf8');

function loadApp() {
  const sandbox = { console, URL, module: { exports: {} } };
  sandbox.window = undefined;
  vm.createContext(sandbox);
  vm.runInContext(read('js/levi-school-agenda.js'), sandbox, { filename: 'js/levi-school-agenda.js' });
  return sandbox.module.exports;
}
const app = loadApp();
// App objects come from a vm realm; normalize before deepStrictEqual.
const plain = (value) => JSON.parse(JSON.stringify(value));

test('settings parse/normalize: defaults, junk, and period bounds', () => {
  assert.deepEqual(plain(app.parseSettings(null)), { version: 1, sourceUrl: '', classes: {} });
  assert.deepEqual(plain(app.parseSettings('{nope')), { version: 1, sourceUrl: '', classes: {} });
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
    app.downloadUrlFor('https://school.example.sharepoint.com/:w:/g/personal/x/abc?e=1'),
    'https://school.example.sharepoint.com/:w:/g/personal/x/abc?e=1&download=1',
  );
  assert.equal(
    app.downloadUrlFor('https://school.example.sharepoint.com/doc?download=1'),
    'https://school.example.sharepoint.com/doc?download=1',
  );
  assert.equal(
    app.downloadUrlFor('https://example.com/agenda.docx'),
    'https://example.com/agenda.docx',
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
    ['text', 'bg'], ['text', 'surface'], ['text', 'surface-2'],
    ['dim', 'bg'], ['dim', 'surface'], ['dim', 'surface-2'],
    ['accent-ink', 'accent'],
    ['accent-soft-text', 'accent-soft-bg'], ['accent-soft-text', 'surface'],
    ['amber-text', 'amber-bg'],
    ['error', 'error-bg'], ['error', 'surface'],
  ];
  for (const [name, palette] of [['light', light], ['dark', dark]]) {
    for (const [fg, bg] of pairs) {
      assert.ok(palette[fg] && palette[bg], `${name} missing --lsa-${fg}/--lsa-${bg}`);
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= 4.5, `${name} ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
  }
});
