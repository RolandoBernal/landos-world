import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import zlib from 'node:zlib';

// Synthetic fixtures only, modeled on the verified document structure
// (spec §5/§10). Never the real agenda, real teachers, or the private link.
const projectRoot = path.resolve(new URL('..', import.meta.url).pathname);
const moduleSource = fs.readFileSync(
  path.join(projectRoot, 'js/levi-school-agenda-engine.js'),
  'utf8',
);

function loadEngine() {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Blob,
    Response,
    DecompressionStream,
    TextDecoder,
    TextEncoder,
    AbortController,
    window: {},
  };
  vm.createContext(sandbox);
  vm.runInContext(moduleSource, sandbox, { filename: 'js/levi-school-agenda-engine.js' });
  return sandbox.window.LandoLSA;
}
const LSA = loadEngine();
// Engine objects come from a vm realm; normalize before deepStrictEqual.
const plain = (value) => JSON.parse(JSON.stringify(value));
const REFERENCE = new Date(2026, 11, 13); // Sunday before Mon Dec 14, 2026

// ------------------------------------------------------------ XML helpers --
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function run(text, { bold = false, italic = false } = {}) {
  const props = (bold || italic)
    ? `<w:rPr>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}</w:rPr>`
    : '';
  return `<w:r>${props}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}
function para(content, { style = null, bold = false } = {}) {
  const inner = Array.isArray(content)
    ? content.join('')
    : run(content, { bold });
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${pPr}${inner}</w:p>`;
}
function cell(content, { gridSpan = 1 } = {}) {
  const paras = (Array.isArray(content) ? content : [content])
    .map((c) => (c.startsWith('<w:p>') ? c : para(c)))
    .join('');
  const tcPr = gridSpan > 1 ? `<w:tcPr><w:gridSpan w:val="${gridSpan}"/></w:tcPr>` : '';
  return `<w:tc>${tcPr}${paras}</w:tc>`;
}
function table(rows) {
  return `<w:tbl>${rows.map((row) => `<w:tr>${row.join('')}</w:tr>`).join('')}</w:tbl>`;
}
function documentXml(blocks) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" `
    + `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<w:body>${blocks.join('')}</w:body></w:document>`;
}

// A two-week synthetic agenda exercising the verified quirks: heading-table
// subject, plain-paragraph subject heading, Spanish weekday header, a
// five-cell HW row, merged + two-cell note rows, a row before the header,
// teacher emails in headings/notes/entries, and an unclassifiable table.
function syntheticAgendaXml() {
  return documentXml([
    para('Grade Weekly Agenda / Q2, Week 9: Dec. 14–18', { style: 'Heading1' }),
    para('Welcome back. Email questions to office@example.edu please.'),
    table([[cell('Science — Ms. Example – science.teacher@example.edu')]]),
    para('Quiz on Friday covers chapter 4. Contact science.teacher@example.edu with questions.'),
    table([
      [cell('Note: bring your lab notebook every day.', { gridSpan: 5 })],
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Read pp. 40–42'), cell('Lab: density'), cell(''), cell('Review sheet due'), cell('Quiz: chapter 4')],
      [cell('HW: worksheet 4.1'), cell('HW: none'), cell('HW: graph'), cell('HW: study'), cell('HW: none')],
      [cell('Materials', { gridSpan: 2 }), cell('Charged Chromebook needed Thursday.', { gridSpan: 3 })],
    ]),
    para('H. Math', { bold: true }),
    para([run('Test '), run('Thursday', { bold: true }), run(' on fractions.')]),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Fractions intro'), cell('Practice set'), cell('Word problems'), cell('Test: fractions'), cell('Corrections')],
      [cell('Bring'), cell('a charged calculator Thursday')],
    ]),
    para('Spanish — Sr. Ejemplo', { bold: true }),
    table([
      ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].map((d) => cell(d)),
      [cell('Vocabulario'), cell('Diálogo'), cell('Lectura'), cell('Prueba de vocabulario'), cell('Juego')],
    ]),
    para('Grade Weekly Agenda / Q2, Week 8: Dec. 7–11', { style: 'Heading1' }),
    table([[cell('Science — Ms. Example')]]),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Old Monday'), cell('Old Tuesday'), cell('Old Wednesday'), cell('Old Thursday'), cell('Old Friday')],
    ]),
  ]);
}

test('parses multiple weeks, newest first, with week identity from dates', () => {
  const result = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  assert.equal(result.status, 'structured');
  assert.equal(result.boundary, 'confident');
  assert.equal(result.weeks.length, 2);
  assert.equal(result.currentWeek.mondayIso, '2026-12-14');
  assert.equal(result.currentWeek.fridayIso, '2026-12-18');
  assert.equal(result.weeks[1].mondayIso, '2026-12-07');
  assert.match(result.currentWeek.label, /Week 9/);
  // Previous week content never leaks into the current week.
  assert.ok(!JSON.stringify(result.currentWeek.subjects).includes('Old Monday'));
});

test('heading-table and paragraph-heading subjects both parse', () => {
  const { currentWeek } = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  assert.deepEqual(
    plain(currentWeek.subjects.map((s) => s.name)),
    ['Science — Ms. Example', 'H. Math', 'Spanish — Sr. Ejemplo'],
  );
  const science = currentWeek.subjects[0];
  assert.equal(science.days.monday[0].text, 'Read pp. 40–42');
  assert.equal(science.days.friday[0].text, 'Quiz: chapter 4');
  assert.equal(science.days.wednesday.length, 1); // HW row only; empty day cell adds nothing
  assert.equal(science.days.wednesday[0].text, 'HW: graph');
});

test('five-cell extra rows keep weekday association', () => {
  const { currentWeek } = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const science = currentWeek.subjects[0];
  assert.deepEqual(
    plain(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']
      .map((day) => science.days[day].map((e) => e.text))),
    [
      ['Read pp. 40–42', 'HW: worksheet 4.1'],
      ['Lab: density', 'HW: none'],
      ['HW: graph'],
      ['Review sheet due', 'HW: study'],
      ['Quiz: chapter 4', 'HW: none'],
    ],
  );
});

test('merged, two-cell, and pre-header rows retain structure without guessed days', () => {
  const { currentWeek } = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const science = currentWeek.subjects[0];
  assert.equal(science.unassignedRows.length, 2);
  assert.equal(science.unassignedRows[0].position, 'before-weekday-header');
  assert.equal(science.unassignedRows[0].cells[0].text, 'Note: bring your lab notebook every day.');
  assert.equal(science.unassignedRows[0].cells[0].gridSpan, 5);
  assert.equal(science.unassignedRows[1].cells.length, 2);
  assert.equal(science.unassignedRows[1].cells[1].text, 'Charged Chromebook needed Thursday.');
  const math = currentWeek.subjects[1];
  assert.equal(math.unassignedRows.length, 1);
  assert.deepEqual(plain(math.unassignedRows[0].cells.map((c) => c.text)), ['Bring', 'a charged calculator Thursday']);
  // None of that text was assigned to a weekday.
  const allDayText = JSON.stringify(currentWeek.subjects.map((s) => s.days));
  assert.ok(!allDayText.includes('lab notebook'));
  assert.ok(!allDayText.includes('charged calculator'));
});

test('Spanish weekday headings map to Monday-Friday', () => {
  const { currentWeek } = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const spanish = currentWeek.subjects[2];
  assert.equal(spanish.days.monday[0].text, 'Vocabulario');
  assert.equal(spanish.days.wednesday[0].text, 'Lectura');
  assert.equal(spanish.days.friday[0].text, 'Juego');
});

test('emails and mailto links are stripped everywhere', () => {
  const result = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const everything = JSON.stringify(result);
  assert.ok(!everything.includes('@example.edu'), 'no email survives anywhere');
  assert.ok(!/mailto:/i.test(everything));
  assert.equal(result.currentWeek.intro[0].text, 'Welcome back. Email questions to please.');
  assert.equal(
    result.currentWeek.subjects[0].teacherNotes[0].text,
    'Quiz on Friday covers chapter 4. Contact with questions.',
  );
  assert.equal(LSA.stripEmails('Ms. X – x@y.edu'), 'Ms. X');
  assert.equal(LSA.stripEmails('Write mailto:x@y.edu today'), 'Write today');
});

test('teacher notes and meaningful formatting are preserved', () => {
  const { currentWeek } = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const mathNote = currentWeek.subjects[1].teacherNotes[0];
  assert.equal(mathNote.text, 'Test Thursday on fractions.');
  assert.equal(mathNote.position, 'before-table');
  const boldRun = mathNote.paragraphs[0].runs.find((r) => r.text === 'Thursday');
  assert.equal(boldRun.bold, true);
});

test('period label column is kept as a label, not a guessed day', () => {
  const xml = documentXml([
    para('Weekly Agenda: Dec. 14–18'),
    para('History', { bold: true }),
    table([
      [cell('Period'), ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d))],
      [cell('Period 2'), cell('Map work'), cell(''), cell('Essay due'), cell(''), cell('')],
      [cell('Period 5'), cell(''), cell('Debate'), cell(''), cell('Quiz'), cell('')],
    ]),
  ]);
  const { currentWeek } = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  const history = currentWeek.subjects[0];
  assert.equal(history.days.monday[0].text, 'Map work');
  assert.equal(history.days.monday[0].label, 'Period 2');
  assert.equal(history.days.tuesday[0].label, 'Period 5');
  assert.equal(history.days.thursday[0].text, 'Quiz');
});

test('unclassifiable blocks land in everythingElse, in order', () => {
  const xml = documentXml([
    para('Announcements before the agenda heading.'),
    para('Weekly Agenda: Dec. 14–18'),
    table([
      [cell('Lost and found'), cell('Check the front office')],
      [cell('Spirit day'), cell('Friday')],
    ]),
    para('Art', { bold: true }),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Sketch'), cell(''), cell(''), cell(''), cell('Gallery walk')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  assert.ok(result.warnings.includes('content-before-first-week-heading'));
  const texts = result.currentWeek.everythingElse.map((b) => b.text);
  assert.ok(texts[0].includes('Announcements before the agenda heading.'));
  assert.ok(texts.some((t) => t.includes('Lost and found')));
  assert.equal(result.currentWeek.subjects[0].name, 'Art');
});

test('missing week heading falls back to source order with a warning', () => {
  const xml = documentXml([
    para('Some school document'),
    para('Monday is a holiday. Bring a charged Chromebook Tuesday.'),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  assert.equal(result.status, 'source-order');
  assert.equal(result.boundary, 'uncertain');
  assert.ok(result.warnings.includes('week-heading-not-found'));
  assert.equal(result.currentWeek, null);
  assert.equal(result.sourceOrder.length, 2);
  assert.match(result.sourceOrder[1].text, /charged Chromebook/);
});

test('heading without parseable dates is structured but boundary-uncertain', () => {
  const xml = documentXml([
    para('Weekly Agenda — this week'),
    para('Art', { bold: true }),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Sketch'), cell(''), cell(''), cell(''), cell('')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  assert.equal(result.status, 'structured');
  assert.equal(result.boundary, 'uncertain');
  assert.ok(result.warnings.includes('week-dates-not-found'));
  assert.equal(result.currentWeek.mondayIso, null);
  assert.ok(result.sourceOrder.length > 0);
});

test('empty document is unavailable, not a blank week', () => {
  const result = LSA.parseDocumentXml(documentXml([para('')]), { referenceDate: REFERENCE });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.error.code, 'empty-document');
});

test('date ranges parse in the forms teachers write', () => {
  const ref = new Date(2026, 11, 13);
  assert.deepEqual(plain(LSA.parseDateRange('Q2, Week 9: Dec. 14–18', ref)),
    { startIso: '2026-12-14', endIso: '2026-12-18' });
  assert.deepEqual(plain(LSA.parseDateRange('December 14 - 18, 2026', ref)),
    { startIso: '2026-12-14', endIso: '2026-12-18' });
  assert.deepEqual(plain(LSA.parseDateRange('Dec 29 – Jan 2', new Date(2025, 11, 28))),
    { startIso: '2025-12-29', endIso: '2026-01-02' });
  assert.deepEqual(plain(LSA.parseDateRange('12/14-12/18', ref)),
    { startIso: '2026-12-14', endIso: '2026-12-18' });
  assert.equal(LSA.parseDateRange('no dates here', ref), null);
});

test('target Monday: Sunday/Saturday look ahead, weekdays stay in-week', () => {
  assert.equal(LSA.targetMondayFor(new Date(2026, 11, 13)), '2026-12-14'); // Sunday
  assert.equal(LSA.targetMondayFor(new Date(2026, 11, 12)), '2026-12-14'); // Saturday
  assert.equal(LSA.targetMondayFor(new Date(2026, 11, 14)), '2026-12-14'); // Monday
  assert.equal(LSA.targetMondayFor(new Date(2026, 11, 18)), '2026-12-14'); // Friday
});

test('freshness: stale week is named stale, never presented as current', () => {
  const result = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  assert.equal(LSA.assessWeek(result.currentWeek, '2026-12-14').state, 'current');
  assert.equal(LSA.assessWeek(result.currentWeek, '2026-12-21').state, 'stale');
  assert.equal(LSA.assessWeek(result.weeks[1], '2026-12-14').coversTarget, false);
});

test('review eligibility: stale cache cannot support Done; target-week cache can', () => {
  const result = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const cached = { ...result, fromCache: true };
  assert.equal(LSA.reviewEligibility(cached, '2026-12-14').eligible, true);
  const stale = LSA.reviewEligibility(cached, '2026-12-21');
  assert.equal(stale.eligible, false);
  assert.equal(stale.reason, 'stale-week');
  assert.equal(LSA.reviewEligibility({ status: 'unavailable' }, '2026-12-14').eligible, false);
  const sourceOrder = LSA.parseDocumentXml(
    documentXml([para('Readable text. Quiz Friday.')]),
    { referenceDate: REFERENCE },
  );
  const readable = LSA.reviewEligibility(sourceOrder, '2026-12-14');
  assert.equal(readable.eligible, true);
  assert.equal(readable.contentState, 'source-order');
});

test('highlights are verbatim excerpts with day/subject source, never complete', () => {
  const { currentWeek } = LSA.parseDocumentXml(syntheticAgendaXml(), { referenceDate: REFERENCE });
  const { highlights, complete } = LSA.extractHighlights(currentWeek);
  assert.equal(complete, false);
  const fridayQuiz = highlights.find((h) => h.text === 'Quiz: chapter 4');
  assert.equal(fridayQuiz.day, 'friday');
  assert.equal(fridayQuiz.subject, 'Science — Ms. Example');
  const noteQuiz = highlights.find((h) => h.source === 'teacher-note' && /Quiz on Friday/.test(h.text));
  assert.equal(noteQuiz.day, null);
  const unassigned = highlights.find((h) => /charged calculator/.test(h.text));
  assert.equal(unassigned.day, null, 'uncertain-day rows never get a guessed day');
  assert.ok(highlights.every((h) => !h.text.includes('@')));
});

// --------------------------------------------------------------- DOCX zip --
function crc32(buffer) {
  let table = crc32.table;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    crc32.table = table;
  }
  let crc = 0xffffffff;
  for (const byte of buffer) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildDocx(entries, { deflate = true } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.from(text, 'utf8');
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    localParts.push(local, nameBytes, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  const count = Object.keys(entries).length;
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

const RELS_XML = `<?xml version="1.0"?>`
  + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + `<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="mailto:teacher@example.edu" TargetMode="External"/>`
  + `<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/resource" TargetMode="External"/>`
  + `</Relationships>`;

function docxWithHyperlinks() {
  const xml = documentXml([
    para('Weekly Agenda: Dec. 14–18'),
    para('Art', { bold: true }),
    para([
      run('Questions: '),
      `<w:hyperlink r:id="rId5">${run('teacher@example.edu')}</w:hyperlink>`,
      run(' · '),
      `<w:hyperlink r:id="rId6">${run('class resource')}</w:hyperlink>`,
    ]),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Sketch'), cell(''), cell(''), cell(''), cell('')],
    ]),
  ]);
  return buildDocx({ 'word/document.xml': xml, 'word/_rels/document.xml.rels': RELS_XML });
}

test('parseDocx reads deflated and stored documents', async () => {
  for (const deflate of [true, false]) {
    const buffer = buildDocx(
      { 'word/document.xml': syntheticAgendaXml() },
      { deflate },
    );
    const result = await LSA.parseDocx(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
      { referenceDate: REFERENCE },
    );
    assert.equal(result.status, 'structured');
    assert.equal(result.currentWeek.subjects.length, 3);
  }
});

test('mailto hyperlinks are stripped; real links keep text and href', async () => {
  const buffer = docxWithHyperlinks();
  const result = await LSA.parseDocx(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    { referenceDate: REFERENCE },
  );
  const note = result.currentWeek.subjects[0].teacherNotes[0];
  assert.ok(!JSON.stringify(result).includes('@example.edu'));
  assert.match(note.text, /class resource/);
  const linkRun = note.paragraphs[0].runs.find((r) => r.text === 'class resource');
  assert.equal(linkRun.href, 'https://example.org/resource');
});

test('malformed and non-docx downloads fail with typed errors', async () => {
  await assert.rejects(
    () => LSA.parseDocx(new TextEncoder().encode('<html>sign in</html>').buffer),
    (error) => error.code === 'not-docx',
  );
  const truncated = buildDocx({ 'word/document.xml': syntheticAgendaXml() }).subarray(0, 40);
  await assert.rejects(
    () => LSA.parseDocx(truncated.buffer.slice(truncated.byteOffset, truncated.byteOffset + truncated.byteLength)),
    (error) => error.code === 'malformed-docx',
  );
});

// ------------------------------------------------------------ fetch/cache --
function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    raw: (key) => values.get(key),
  };
}
function docxResponse() {
  const buffer = buildDocx({ 'word/document.xml': syntheticAgendaXml() });
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => buffer.buffer.slice(
      buffer.byteOffset, buffer.byteOffset + buffer.byteLength,
    ),
  };
}
const SOURCE = 'https://example.org/agenda-download?token=synthetic';

test('fetchAgenda fetches, parses, and caches only the current week', async () => {
  const storage = createStorage();
  const outcome = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async () => docxResponse(),
    storage,
    now: REFERENCE,
  });
  assert.equal(outcome.status, 'structured');
  assert.equal(outcome.fromCache, false);
  assert.equal(outcome.fetchedAt, REFERENCE.toISOString());
  assert.equal(outcome.weeks.length, 2);
  const cache = JSON.parse(storage.raw(LSA.CACHE_KEY));
  assert.equal(cache.result.weeks.length, 1, 'earlier weeks are not cached');
  assert.ok(!storage.raw(LSA.CACHE_KEY).includes('token=synthetic'),
    'the private source URL is never stored in the cache');
  assert.ok(!storage.raw(LSA.CACHE_KEY).includes('@example.edu'));
});

test('network failure falls back to labeled cache; no cache means unavailable', async () => {
  const storage = createStorage();
  await LSA.fetchAgenda({
    sourceUrl: SOURCE, fetchImpl: async () => docxResponse(), storage, now: REFERENCE,
  });
  const offline = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async () => { throw new Error('offline'); },
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(offline.fromCache, true);
  assert.equal(offline.fetchedAt, REFERENCE.toISOString());
  assert.equal(offline.currentWeek.mondayIso, '2026-12-14');
  assert.equal(offline.error.code, 'network-failure');
  assert.equal(offline.sourceMatches, true);

  const changedSource = await LSA.fetchAgenda({
    sourceUrl: 'https://example.org/new-quarter-agenda',
    fetchImpl: async () => { throw new Error('offline'); },
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(changedSource.sourceMatches, false);

  const noCache = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async () => { throw new Error('offline'); },
    storage: createStorage(),
    now: REFERENCE,
  });
  assert.equal(noCache.status, 'unavailable');
  assert.equal(noCache.fromCache, false);
});

test('HTTP errors and sign-in pages do not overwrite a good cache', async () => {
  const storage = createStorage();
  await LSA.fetchAgenda({
    sourceUrl: SOURCE, fetchImpl: async () => docxResponse(), storage, now: REFERENCE,
  });
  const httpError = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async () => ({ ok: false, status: 403, arrayBuffer: async () => new ArrayBuffer(0) }),
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(httpError.fromCache, true);
  assert.equal(httpError.error.code, 'fetch-failed');

  const signInPage = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new TextEncoder().encode('<html>Sign in</html>').buffer,
    }),
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(signInPage.fromCache, true);
  assert.equal(signInPage.error.code, 'not-docx');
  assert.equal(signInPage.currentWeek.mondayIso, '2026-12-14');
});

test('missing source configuration is reported plainly', async () => {
  const outcome = await LSA.fetchAgenda({ storage: createStorage(), now: REFERENCE });
  assert.equal(outcome.status, 'unavailable');
  assert.equal(outcome.error.code, 'source-not-configured');
});

test('bold teacher-note sentences are not misread as subject headings', () => {
  const xml = documentXml([
    para('Weekly Agenda'),
    para('Dec. 14–18'),
    para('Art', { style: 'Heading2' }),
    para('Bring your sketchbook Friday!', { bold: true }),
    table([
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => cell(d)),
      [cell('Sketch'), cell(''), cell(''), cell(''), cell('Gallery walk')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  assert.equal(result.currentWeek.mondayIso, '2026-12-14', 'dates in the intro line count');
  assert.deepEqual(plain(result.currentWeek.subjects.map((s) => s.name)), ['Art']);
  assert.equal(
    result.currentWeek.subjects[0].teacherNotes[0].text,
    'Bring your sketchbook Friday!',
  );
  assert.equal(result.currentWeek.subjects[0].days.monday[0].text, 'Sketch');
});

test('cache write failure never blocks a fresh result', async () => {
  const storage = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  const outcome = await LSA.fetchAgenda({
    sourceUrl: SOURCE, fetchImpl: async () => docxResponse(), storage, now: REFERENCE,
  });
  assert.equal(outcome.status, 'structured');
  assert.equal(outcome.fromCache, false);
});

test('fetch timeout is reported as a timeout, with cache fallback', async () => {
  const storage = createStorage();
  await LSA.fetchAgenda({
    sourceUrl: SOURCE, fetchImpl: async () => docxResponse(), storage, now: REFERENCE,
  });
  const outcome = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }),
    storage,
    now: new Date(2026, 11, 14),
    timeoutMs: 10,
  });
  assert.equal(outcome.fromCache, true);
  assert.equal(outcome.error.code, 'fetch-timeout');
});

// ------------------------------------------------------- PR #314 findings --
test('regression: emails split across formatting runs are sanitized', () => {
  const xml = documentXml([
    para('Weekly Agenda: Dec. 14–18'),
    para('Art', { bold: true }),
    // Email split across three runs, one of them bold; mailto split too.
    para([
      run('Contact Ms. Example at '),
      run('art.teacher@', { bold: true }),
      run('example'),
      run('.edu', { italic: true }),
      run(' for questions.'),
    ]),
    para([run('Or write mail'), run('to:art.teacher@example.edu'), run(' anytime.')]),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell([para([run('Email art.teacher@'), run('example.edu', { bold: true }), run(' before Friday')])]),
        cell(''), cell(''), cell(''), cell('')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  const everything = JSON.stringify(result);
  assert.ok(!everything.includes('@'), 'no @ survives in text or runs');
  assert.ok(!/mailto/i.test(everything));
  assert.ok(!everything.includes('art.teacher'));
  const note = result.currentWeek.subjects[0].teacherNotes[0];
  assert.equal(note.text, 'Contact Ms. Example at for questions.');
  assert.equal(
    note.paragraphs[0].runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim(),
    'Contact Ms. Example at for questions.',
    'runs cannot reconstruct the email',
  );
  const entry = result.currentWeek.subjects[0].days.monday[0];
  assert.equal(entry.text, 'Email before Friday');
  assert.ok(!entry.paragraphs[0].runs.some((r) => r.text.includes('@')));
});

test('regression: explicit start and end years are preserved independently', () => {
  const ref = new Date(2025, 11, 28);
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29, 2025 – Jan. 2, 2026', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('December 29, 2025 - January 2, 2026', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('12/29/2025-1/2/2026', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('12/29/25-1/2/26', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  // Only one explicit year still anchors the other side correctly.
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29 – Jan. 2, 2026', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29, 2025 – Jan. 2', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
});

test('regression: timeout stays active through arrayBuffer(); stalled body falls back to cache', async () => {
  const storage = createStorage();
  await LSA.fetchAgenda({
    sourceUrl: SOURCE, fetchImpl: async () => docxResponse(), storage, now: REFERENCE,
  });
  const outcome = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async (url, init) => ({
      ok: true,
      status: 200,
      // Headers arrive instantly; the body stalls until the abort fires.
      arrayBuffer: () => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
    }),
    storage,
    now: new Date(2026, 11, 14),
    timeoutMs: 10,
  });
  assert.equal(outcome.fromCache, true);
  assert.equal(outcome.error.code, 'fetch-timeout');
  assert.equal(outcome.currentWeek.mondayIso, '2026-12-14');
});

test('regression: named-month ranges support two-digit years', () => {
  const ref = new Date(2025, 11, 28);
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29, 25 – Jan. 2, 26', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('December 29, 25 - January 2, 26', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  // Single explicit two-digit year anchors the other side across New Year.
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29 – Jan. 2, 26', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29, 25 – Jan. 2', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  // Mixed two- and four-digit years, and a same-month two-digit range.
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 29, 25 – Jan. 2, 2026', ref)),
    { startIso: '2025-12-29', endIso: '2026-01-02' },
  );
  assert.deepEqual(
    plain(LSA.parseDateRange('Dec. 14–18, 26', new Date(2026, 11, 13))),
    { startIso: '2026-12-14', endIso: '2026-12-18' },
  );
});

test('regression (real document): "Week 1Oct. 19 - 23" dates parse', () => {
  // The real agenda's oldest week runs the week number into the month
  // with no space; the month must still be found.
  assert.deepEqual(
    plain(LSA.parseDateRange('Q2, Week 1Oct. 19 - 23', new Date(2026, 9, 18))),
    { startIso: '2026-10-19', endIso: '2026-10-23' },
  );
});

test('regression (real document): week label includes its date line', () => {
  // Real heading form: title paragraph, then a separate
  // "Q2, Week 9 Dec. 14 - 18" line. The label carries both, and the
  // date line does not also sit in intro.
  const xml = documentXml([
    para('7th Grade Weekly Agenda', { style: 'Heading1' }),
    para('Q2, Week 9 Dec. 14 - 18'),
    para('Welcome to the week.'),
    para('Art', { bold: true }),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Sketch'), cell(''), cell(''), cell(''), cell('')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  assert.equal(result.currentWeek.label, '7th Grade Weekly Agenda — Q2, Week 9 Dec. 14 - 18');
  assert.equal(result.currentWeek.mondayIso, '2026-12-14');
  assert.deepEqual(plain(result.currentWeek.intro.map((b) => b.text)), ['Welcome to the week.']);
});

test('day table before any heading: unnamed subject kept with its warning', () => {
  const xml = documentXml([
    para('Grade Weekly Agenda / Q2, Week 9: Dec. 14–18', { style: 'Heading1' }),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Mystery Monday work'), cell(''), cell('Mystery Wednesday work'), cell(''), cell('')],
    ]),
    para('Science – Ms. Example', { bold: true }),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Cells reading'), cell(''), cell(''), cell(''), cell('')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  assert.ok(result.warnings.includes('day-table-without-subject-heading'));
  assert.ok(result.currentWeek.warnings.includes('day-table-without-subject-heading'));
  const [unnamed, science] = result.currentWeek.subjects;
  assert.equal(unnamed.name, '');
  assert.equal(unnamed.days.monday[0].text, 'Mystery Monday work');
  assert.equal(unnamed.days.wednesday[0].text, 'Mystery Wednesday work');
  assert.equal(science.name, 'Science – Ms. Example');
  assert.equal(science.days.monday[0].text, 'Cells reading');
});

test('repeated subject heading: both sections parse with their entries', () => {
  const xml = documentXml([
    para('Grade Weekly Agenda / Q2, Week 9: Dec. 14–18', { style: 'Heading1' }),
    table([[cell('Science – Ms. Example')]]),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Cells reading'), cell(''), cell(''), cell(''), cell('')],
    ]),
    table([[cell('Science – Ms. Example')]]),
    para('Second section note.'),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Lab safety sheet'), cell('Density lab'), cell(''), cell(''), cell('')],
    ]),
  ]);
  const result = LSA.parseDocumentXml(xml, { referenceDate: REFERENCE });
  const science = result.currentWeek.subjects.filter((s) => s.name.startsWith('Science'));
  assert.equal(science.length, 2);
  assert.equal(science[0].days.monday[0].text, 'Cells reading');
  assert.equal(science[1].days.monday[0].text, 'Lab safety sheet');
  assert.equal(science[1].days.tuesday[0].text, 'Density lab');
  assert.equal(science[1].teacherNotes[0].text, 'Second section note.');
});

// ------------------------------------------------- Phase 3.1 import ----
function docxBuffer(xml) {
  const buffer = buildDocx({ 'word/document.xml': xml });
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}
function olderWeekXml() {
  return documentXml([
    para('Grade Weekly Agenda / Q2, Week 8: Dec. 7–11', { style: 'Heading1' }),
    table([[cell('Science — Ms. Example')]]),
    table([
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => cell(d)),
      [cell('Old Monday'), cell('Old Tuesday'), cell('Old Wednesday'), cell('Old Thursday'), cell('Old Friday')],
    ]),
  ]);
}

test('importDocx saves the agenda with honest import provenance', async () => {
  const storage = createStorage();
  const outcome = await LSA.importDocx({
    buffer: docxBuffer(syntheticAgendaXml()),
    storage,
    now: REFERENCE,
  });
  assert.equal(outcome.status, 'structured');
  assert.equal(outcome.origin, 'import');
  assert.equal(outcome.importedAt, REFERENCE.toISOString());
  assert.equal(outcome.fetchedAt, REFERENCE.toISOString());
  assert.equal(outcome.fromCache, false);
  assert.equal(outcome.sourceMatches, true);
  assert.equal(outcome.error, null);
  assert.equal(outcome.currentWeek.mondayIso, '2026-12-14');
  const cache = JSON.parse(storage.raw(LSA.CACHE_KEY));
  assert.equal(cache.origin, 'import');
  assert.equal(cache.importedAt, REFERENCE.toISOString());
  assert.equal(cache.sourceFingerprint, null, 'an import is tied to no link');
  assert.equal(cache.result.weeks.length, 1, 'only the current week is cached');
});

test('a failed fetch never erases an import, whatever link is configured', async () => {
  const storage = createStorage();
  await LSA.importDocx({ buffer: docxBuffer(syntheticAgendaXml()), storage, now: REFERENCE });
  const offline = { fetchImpl: async () => { throw new Error('offline'); }, storage, now: new Date(2026, 11, 14) };

  const sameLink = await LSA.fetchAgenda({ sourceUrl: SOURCE, ...offline });
  assert.equal(sameLink.fromCache, true);
  assert.equal(sameLink.origin, 'import');
  assert.equal(sameLink.importedAt, REFERENCE.toISOString());
  assert.equal(sameLink.sourceMatches, true);
  assert.equal(sameLink.currentWeek.mondayIso, '2026-12-14');

  // A different link (quarter rollover) must not make the hand-picked
  // file a "wrong source" agenda.
  const changedLink = await LSA.fetchAgenda({
    sourceUrl: 'https://example.org/new-quarter-agenda', ...offline,
  });
  assert.equal(changedLink.origin, 'import');
  assert.equal(changedLink.sourceMatches, true);

  // No link at all: the import still stands on its own.
  const noLink = await LSA.fetchAgenda({ storage, now: new Date(2026, 11, 14) });
  assert.equal(noLink.origin, 'import');
  assert.equal(noLink.sourceMatches, true);
  assert.equal(noLink.currentWeek.mondayIso, '2026-12-14');
});

test('a successful fetch replaces an import; link caches keep fingerprint rules', async () => {
  const storage = createStorage();
  await LSA.importDocx({ buffer: docxBuffer(syntheticAgendaXml()), storage, now: REFERENCE });
  const fetched = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    fetchImpl: async () => docxResponse(),
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(fetched.origin, 'link');
  assert.equal(fetched.importedAt, null);
  const cache = JSON.parse(storage.raw(LSA.CACHE_KEY));
  assert.equal(cache.origin, 'link');
  assert.ok(cache.sourceFingerprint);

  // Now that the saved copy is a link cache again, a different link's
  // failure is a source mismatch exactly as before Phase 3.1.
  const changed = await LSA.fetchAgenda({
    sourceUrl: 'https://example.org/other-agenda',
    fetchImpl: async () => { throw new Error('offline'); },
    storage,
    now: new Date(2026, 11, 15),
  });
  assert.equal(changed.origin, 'link');
  assert.equal(changed.sourceMatches, false);
});

test('invalid and older imports preserve the saved agenda', async () => {
  const storage = createStorage();
  await LSA.importDocx({ buffer: docxBuffer(syntheticAgendaXml()), storage, now: REFERENCE });
  const savedRaw = storage.raw(LSA.CACHE_KEY);

  const notDocx = await LSA.importDocx({
    buffer: new TextEncoder().encode('<html>sign in</html>').buffer,
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(notDocx.status, 'unavailable');
  assert.match(notDocx.error.message, /could not be read as the school agenda/);
  assert.equal(storage.raw(LSA.CACHE_KEY), savedRaw, 'invalid file changed nothing');

  const empty = await LSA.importDocx({ buffer: new ArrayBuffer(0), storage, now: REFERENCE });
  assert.equal(empty.error.code, 'import-empty');
  assert.equal(storage.raw(LSA.CACHE_KEY), savedRaw);

  const older = await LSA.importDocx({
    buffer: docxBuffer(olderWeekXml()),
    storage,
    now: new Date(2026, 11, 14),
  });
  assert.equal(older.status, 'unavailable');
  assert.equal(older.error.code, 'import-older-week');
  assert.match(older.error.message, /earlier week/);
  assert.equal(storage.raw(LSA.CACHE_KEY), savedRaw, 'older file kept the newer agenda');

  // Same-week import replaces (a corrected copy of the same week).
  const sameWeek = await LSA.importDocx({
    buffer: docxBuffer(syntheticAgendaXml()),
    storage,
    now: new Date(2026, 11, 15),
  });
  assert.equal(sameWeek.status, 'structured');
  assert.equal(sameWeek.importedAt, new Date(2026, 11, 15).toISOString());
});

test('a download superseded by a mid-load import never overwrites the import', async () => {
  const storage = createStorage();
  // The download starts; while it is in flight the parent imports the
  // agenda by hand; then the download lands. The import is the newer
  // saved copy and must survive in cache and in the outcome.
  let importedRaw = null;
  const outcome = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    storage,
    now: new Date(2026, 11, 14, 9, 0),
    fetchImpl: async () => {
      await LSA.importDocx({
        buffer: docxBuffer(syntheticAgendaXml()),
        storage,
        now: new Date(2026, 11, 14, 9, 1),
      });
      importedRaw = storage.raw(LSA.CACHE_KEY);
      return docxResponse();
    },
  });
  assert.equal(outcome.superseded, true);
  assert.equal(outcome.origin, 'import');
  assert.equal(outcome.fromCache, true);
  assert.equal(outcome.importedAt, new Date(2026, 11, 14, 9, 1).toISOString());
  assert.equal(outcome.error, null);
  assert.equal(storage.raw(LSA.CACHE_KEY), importedRaw,
    'the superseded download left the imported cache byte-identical');

  // A download that starts after the import still replaces it: only a
  // change during the download supersedes.
  const refresh = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    storage,
    now: new Date(2026, 11, 14, 10, 0),
    fetchImpl: async () => docxResponse(),
  });
  assert.equal(refresh.superseded, undefined);
  assert.equal(refresh.origin, 'link');
  assert.equal(refresh.fromCache, false);
  assert.equal(JSON.parse(storage.raw(LSA.CACHE_KEY)).origin, 'link');
});

test('a download failing after a mid-load import falls back to the import', async () => {
  const storage = createStorage();
  const outcome = await LSA.fetchAgenda({
    sourceUrl: SOURCE,
    storage,
    now: new Date(2026, 11, 14, 9, 0),
    fetchImpl: async () => {
      await LSA.importDocx({
        buffer: docxBuffer(syntheticAgendaXml()),
        storage,
        now: new Date(2026, 11, 14, 9, 1),
      });
      throw new Error('offline');
    },
  });
  assert.equal(outcome.fromCache, true);
  assert.equal(outcome.origin, 'import',
    'fallback re-reads the cache instead of the start-of-load snapshot');
  assert.equal(outcome.importedAt, new Date(2026, 11, 14, 9, 1).toISOString());
  assert.equal(outcome.error.code, 'network-failure');
  assert.equal(JSON.parse(storage.raw(LSA.CACHE_KEY)).origin, 'import');
});
