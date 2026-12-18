(() => {
  // LSA — Levi's School Agenda, Phase 1 data engine.
  //
  // Isolated and UI-free: fetch a configured .docx agenda, parse it into
  // weeks -> subjects -> Mon-Fri entries, cache the last readable week
  // locally, and report freshness honestly. No agenda URL, grade, quarter,
  // teacher, schedule, or class period is hardcoded here; the source URL is
  // injected configuration supplied by the caller (later phases keep it in
  // private family storage — it must never be committed to this repo).
  //
  // A .docx is a zip containing word/document.xml. The engine reads the zip
  // with the platform DecompressionStream and parses the XML with a small
  // purpose-built reader, so it needs no dependency and behaves identically
  // in the browser and under Node tests. Teacher wording is preserved
  // verbatim; email addresses and mailto: links are stripped from every
  // extracted string. Nothing the parser cannot classify is silently
  // dropped: it lands in the week's `everythingElse` in document order, and
  // an uncertain week boundary is reported as a warning with source-order
  // text alongside, never presented as a verified week.

  const VERSION = 1;
  const CACHE_KEY = 'lando-world:levi-school-agenda:cache:v1';
  const MAX_DOCUMENT_XML_BYTES = 24 * 1024 * 1024;
  const MAX_ZIP_ENTRIES = 512;

  const WEEKDAY_IDS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
  const WEEKDAY_NAMES = {
    monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
    thursday: 'Thursday', friday: 'Friday',
  };
  // English and Spanish weekday headings, full names and common short forms.
  // Accents are folded before lookup, so "miércoles" and "miercoles" match.
  const WEEKDAY_LOOKUP = {
    monday: 'monday', mon: 'monday', lunes: 'monday', lun: 'monday',
    tuesday: 'tuesday', tue: 'tuesday', tues: 'tuesday', martes: 'tuesday', mar: 'tuesday',
    wednesday: 'wednesday', wed: 'wednesday', miercoles: 'wednesday', mie: 'wednesday',
    thursday: 'thursday', thu: 'thursday', thur: 'thursday', thurs: 'thursday',
    jueves: 'thursday', jue: 'thursday',
    friday: 'friday', fri: 'friday', viernes: 'friday', vie: 'friday',
  };

  // Presentation/extraction keywords only (spec §5). A match never becomes a
  // claim of completeness, and absence of a match never becomes "no tests".
  const HIGHLIGHT_KEYWORDS = [
    'quiz', 'quizzes', 'test', 'tests', 'assessment', 'assessments', 'exam', 'exams',
    'due', 'bring', 'pack', 'charge', 'charged', 'charging', 'deadline',
    'project', 'presentation', 'field trip', 'permission slip', 'sign-up', 'signup',
  ];

  const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

  function foldAccents(text) {
    return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // Strip email addresses and mailto: references from extracted text, then
  // tidy the punctuation they leave behind ("Ms. Example – a@b.edu" becomes
  // "Ms. Example"). Applied to every string the engine returns.
  function stripEmails(text) {
    if (!text) return '';
    let out = String(text)
      .replace(/mailto:[^\s)<>"']+/gi, '')
      .replace(EMAIL_PATTERN, '');
    out = out
      .replace(/\(\s*\)/g, '')
      .replace(/\[\s*\]/g, '')
      .replace(/[ \t]+([,.;:!?])/g, '$1')
      .replace(/([–—\-:,])\s*(?=$|\n)/gm, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n');
    return out.trim();
  }

  // Run-level variant: a run's boundary spaces separate it from its
  // neighbours ("Test " + bold "Thursday"), so they must survive cleaning.
  function stripEmailsKeepSpacing(text) {
    const cleaned = stripEmails(text);
    if (!cleaned) return '';
    const lead = /^\s/.test(text) ? ' ' : '';
    const trail = /\s$/.test(text) ? ' ' : '';
    return lead + cleaned + trail;
  }

  function cleanText(text) {
    return stripEmails(String(text == null ? '' : text).replace(/\u00a0/g, ' '));
  }

  // ---------------------------------------------------------------- XML ---
  // Minimal XML reader: elements, attributes, text, CDATA, comments and
  // processing instructions. Enough for WordprocessingML, nothing more.
  const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function decodeEntities(text) {
    return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
      if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return Object.prototype.hasOwnProperty.call(XML_ENTITIES, body)
        ? XML_ENTITIES[body]
        : match;
    });
  }

  function parseXml(xml) {
    const root = { name: '#root', attrs: {}, children: [] };
    const stack = [root];
    let i = 0;
    const n = xml.length;
    while (i < n) {
      const lt = xml.indexOf('<', i);
      if (lt === -1) {
        stack[stack.length - 1].children.push({ name: '#text', text: decodeEntities(xml.slice(i)) });
        break;
      }
      if (lt > i) {
        stack[stack.length - 1].children.push({ name: '#text', text: decodeEntities(xml.slice(i, lt)) });
      }
      if (xml.startsWith('<!--', lt)) {
        const end = xml.indexOf('-->', lt + 4);
        i = end === -1 ? n : end + 3;
        continue;
      }
      if (xml.startsWith('<![CDATA[', lt)) {
        const end = xml.indexOf(']]>', lt + 9);
        const text = end === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
        stack[stack.length - 1].children.push({ name: '#text', text });
        i = end === -1 ? n : end + 3;
        continue;
      }
      if (xml.startsWith('<?', lt) || xml.startsWith('<!', lt)) {
        const end = xml.indexOf('>', lt + 2);
        i = end === -1 ? n : end + 1;
        continue;
      }
      const gt = xml.indexOf('>', lt + 1);
      if (gt === -1) break;
      let inside = xml.slice(lt + 1, gt);
      i = gt + 1;
      if (inside.startsWith('/')) {
        const name = inside.slice(1).trim();
        // Pop to the matching open element; tolerate mismatched closes.
        for (let s = stack.length - 1; s > 0; s -= 1) {
          if (stack[s].name === name) { stack.length = s; break; }
        }
        continue;
      }
      const selfClosing = inside.endsWith('/');
      if (selfClosing) inside = inside.slice(0, -1);
      const nameMatch = inside.match(/^([^\s/>]+)/);
      if (!nameMatch) continue;
      const node = { name: nameMatch[1], attrs: {}, children: [] };
      const attrSource = inside.slice(nameMatch[1].length);
      const attrPattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let attrMatch;
      while ((attrMatch = attrPattern.exec(attrSource)) !== null) {
        node.attrs[attrMatch[1]] = decodeEntities(attrMatch[2] != null ? attrMatch[2] : attrMatch[3]);
      }
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) stack.push(node);
    }
    return root;
  }

  function childElements(node, name) {
    return node.children.filter((c) => c.name === name);
  }
  function firstChild(node, name) {
    return node.children.find((c) => c.name === name) || null;
  }
  function descendants(node, name, out = []) {
    for (const child of node.children) {
      if (child.name === name) out.push(child);
      if (child.children) descendants(child, name, out);
    }
    return out;
  }
  function attr(node, name) {
    if (!node) return null;
    if (node.attrs[name] != null) return node.attrs[name];
    // WordprocessingML attributes are namespaced (w:val); accept the bare
    // local name too so hand-written fixtures stay readable.
    const local = name.split(':').pop();
    for (const key of Object.keys(node.attrs)) {
      if (key.split(':').pop() === local) return node.attrs[key];
    }
    return null;
  }

  // ------------------------------------------------------------- DOCX zip ---
  function readZipEntries(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw engineError('not-docx', 'The downloaded file is not a Word document.');
    }
    // Find the End Of Central Directory record (scan the trailing comment).
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65536); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) throw engineError('malformed-docx', 'The Word document is damaged (no zip directory).');
    const entryCount = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    if (entryCount > MAX_ZIP_ENTRIES) {
      throw engineError('malformed-docx', 'The Word document has too many parts to read safely.');
    }
    const entries = new Map();
    const decoder = new TextDecoder('utf-8');
    for (let e = 0; e < entryCount; e += 1) {
      if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) {
        throw engineError('malformed-docx', 'The Word document is damaged (bad zip directory).');
      }
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const uncompressedSize = view.getUint32(offset + 24, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
      entries.set(name, { method, compressedSize, uncompressedSize, localOffset });
      offset += 46 + nameLength + extraLength + commentLength;
    }
    return { bytes, view, entries };
  }

  async function readZipEntryText(zip, name) {
    const entry = zip.entries.get(name);
    if (!entry) return null;
    if (entry.uncompressedSize > MAX_DOCUMENT_XML_BYTES) {
      throw engineError('malformed-docx', 'The Word document is larger than LSA can read safely.');
    }
    const { bytes, view } = zip;
    const local = entry.localOffset;
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) {
      throw engineError('malformed-docx', 'The Word document is damaged (bad part header).');
    }
    const nameLength = view.getUint16(local + 26, true);
    const extraLength = view.getUint16(local + 28, true);
    const dataStart = local + 30 + nameLength + extraLength;
    const data = bytes.subarray(dataStart, dataStart + entry.compressedSize);
    let inflated;
    if (entry.method === 0) {
      inflated = data;
    } else if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw engineError('inflate-unavailable', 'This device cannot unpack Word documents.');
      }
      const stream = new Blob([data]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      inflated = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      throw engineError('malformed-docx', `Unsupported compression in the Word document (${entry.method}).`);
    }
    if (inflated.length > MAX_DOCUMENT_XML_BYTES) {
      throw engineError('malformed-docx', 'The Word document is larger than LSA can read safely.');
    }
    return new TextDecoder('utf-8').decode(inflated);
  }

  function engineError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  // ------------------------------------------------------- document model ---
  // Strip emails and mailto: references across run boundaries: Word freely
  // splits one address over several formatting runs ("teacher@" + bold
  // "example.edu"), so sanitizing run-by-run would leave fragments that
  // reconstruct the address. Matches are found in the joined paragraph
  // text and the matched character spans are removed from whichever runs
  // they touch, preserving the formatting of everything that remains.
  const EMAIL_OR_MAILTO = /mailto:[^\s)<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gi;
  function sanitizeRuns(runs) {
    const normalized = runs.map((run) => ({ ...run, text: run.text.replace(/\u00a0/g, ' ') }));
    const joined = normalized.map((r) => r.text).join('');
    const spans = [];
    let match;
    EMAIL_OR_MAILTO.lastIndex = 0;
    while ((match = EMAIL_OR_MAILTO.exec(joined)) !== null) {
      spans.push([match.index, match.index + match[0].length]);
    }
    let kept = normalized;
    if (spans.length) {
      kept = [];
      let offset = 0;
      for (const run of normalized) {
        const start = offset;
        const end = offset + run.text.length;
        offset = end;
        let text = '';
        let cursor = start;
        for (const [spanStart, spanEnd] of spans) {
          if (spanEnd <= cursor || spanStart >= end) continue;
          if (spanStart > cursor) text += joined.slice(cursor, Math.min(spanStart, end));
          cursor = Math.max(cursor, Math.min(spanEnd, end));
        }
        if (cursor < end) text += joined.slice(cursor, end);
        if (text) kept.push({ ...run, text });
      }
      // A separator that only existed to introduce a trailing address
      // ("Ms. Example – <email>") goes with it.
      const emailAtEnd = /^[\s).]*$/.test(joined.slice(spans[spans.length - 1][1]));
      while (emailAtEnd && kept.length && /[\s–—\-:,]+$/.test(kept[kept.length - 1].text)
        && kept.map((r) => r.text).join('').trim()) {
        const last = kept[kept.length - 1];
        const trimmed = last.text.replace(/[\s–—\-:,]+$/, '');
        if (trimmed) { kept[kept.length - 1] = { ...last, text: trimmed }; break; }
        kept.pop();
      }
    }
    // Per-run cleanup for anything the span pass cannot see (leftover
    // punctuation), keeping boundary spacing between runs intact.
    const cleanRuns = [];
    for (const run of kept) {
      const text = stripEmailsKeepSpacing(run.text);
      if (!text && run.text.trim()) {
        if (/^\s+$/.test(run.text)) cleanRuns.push({ ...run, text: ' ' });
        continue;
      }
      if (text) cleanRuns.push({ ...run, text });
    }
    return cleanRuns;
  }

  // A paragraph becomes { text, runs: [{ text, bold, italic, href? }], style }
  // with emails stripped. Runs keep only meaningful formatting.
  function paragraphFromXml(pNode, rels) {
    const pPr = firstChild(pNode, 'w:pPr');
    const styleNode = pPr ? firstChild(pPr, 'w:pStyle') : null;
    const style = styleNode ? attr(styleNode, 'w:val') : null;
    const runs = [];
    const walk = (node, href) => {
      for (const child of node.children) {
        if (child.name === 'w:hyperlink') {
          const relId = attr(child, 'r:id');
          const target = relId && rels ? rels.get(relId) : null;
          walk(child, target && !/^mailto:/i.test(target) ? target : null);
        } else if (child.name === 'w:r') {
          const rPr = firstChild(child, 'w:rPr');
          const bold = !!(rPr && firstChild(rPr, 'w:b')
            && attr(firstChild(rPr, 'w:b'), 'w:val') !== 'false'
            && attr(firstChild(rPr, 'w:b'), 'w:val') !== '0');
          const italic = !!(rPr && firstChild(rPr, 'w:i')
            && attr(firstChild(rPr, 'w:i'), 'w:val') !== 'false'
            && attr(firstChild(rPr, 'w:i'), 'w:val') !== '0');
          let text = '';
          for (const part of child.children) {
            if (part.name === 'w:t') {
              text += part.children.filter((c) => c.name === '#text').map((c) => c.text).join('');
            } else if (part.name === 'w:tab') text += '\t';
            else if (part.name === 'w:br' || part.name === 'w:cr') text += '\n';
          }
          if (text) {
            const run = { text, bold, italic };
            if (href) run.href = href;
            runs.push(run);
          }
        } else if (child.children && child.name !== 'w:pPr') {
          walk(child, href);
        }
      }
    };
    walk(pNode, null);
    const cleanRuns = sanitizeRuns(runs);
    const text = cleanText(cleanRuns.map((r) => r.text).join(''));
    return { text, runs: cleanRuns, style };
  }

  function cellFromXml(tcNode, rels) {
    const tcPr = firstChild(tcNode, 'w:tcPr');
    const gridSpanNode = tcPr ? firstChild(tcPr, 'w:gridSpan') : null;
    const gridSpan = gridSpanNode ? parseInt(attr(gridSpanNode, 'w:val'), 10) || 1 : 1;
    const vMergeNode = tcPr ? firstChild(tcPr, 'w:vMerge') : null;
    const paragraphs = [];
    for (const child of tcNode.children) {
      if (child.name === 'w:p') paragraphs.push(paragraphFromXml(child, rels));
      else if (child.name === 'w:tbl') {
        // Nested table inside a cell: keep its text, in order, as paragraphs.
        for (const row of childElements(child, 'w:tr')) {
          for (const cell of childElements(row, 'w:tc')) {
            paragraphs.push(...cellFromXml(cell, rels).paragraphs);
          }
        }
      }
    }
    const nonEmpty = paragraphs.filter((p) => p.text);
    return {
      text: nonEmpty.map((p) => p.text).join('\n'),
      paragraphs: nonEmpty,
      gridSpan,
      verticallyMerged: !!vMergeNode,
    };
  }

  function tableFromXml(tblNode, rels) {
    const rows = childElements(tblNode, 'w:tr').map((tr) => ({
      cells: childElements(tr, 'w:tc').map((tc) => cellFromXml(tc, rels)),
    }));
    return { kind: 'table', rows };
  }

  // Top-level body blocks in document order: paragraphs and tables.
  function blocksFromDocumentXml(documentXml, relsXml) {
    const rels = new Map();
    if (relsXml) {
      const relRoot = parseXml(relsXml);
      for (const rel of descendants(relRoot, 'Relationship')) {
        const id = rel.attrs.Id;
        const target = rel.attrs.Target;
        if (id && target) rels.set(id, target);
      }
    }
    const root = parseXml(documentXml);
    const body = descendants(root, 'w:body')[0] || root;
    const blocks = [];
    for (const child of body.children) {
      if (child.name === 'w:p') {
        const paragraph = paragraphFromXml(child, rels);
        blocks.push({ kind: 'paragraph', ...paragraph });
      } else if (child.name === 'w:tbl') {
        blocks.push(tableFromXml(child, rels));
      }
      // Section properties and bookmarks carry no agenda content.
    }
    return blocks;
  }

  function blockText(block) {
    if (block.kind === 'paragraph') return block.text;
    return block.rows
      .map((row) => row.cells.map((c) => c.text).filter(Boolean).join(' | '))
      .filter(Boolean)
      .join('\n');
  }

  function sourceOrderBlocks(blocks) {
    return blocks
      .map((block) => (block.kind === 'paragraph'
        ? { kind: 'paragraph', text: block.text, paragraphs: block.text ? [{ text: block.text, runs: block.runs }] : [] }
        : {
          kind: 'table',
          text: blockText(block),
          rows: block.rows.map((row) => row.cells.map((c) => c.text)),
        }))
      .filter((block) => block.text);
  }

  // ------------------------------------------------------------ week dates ---
  const MONTH_LOOKUP = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
    september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
  };

  function isDateLike(value) {
    return !!value && typeof value.getFullYear === 'function'
      && typeof value.getTime === 'function' && !Number.isNaN(value.getTime());
  }
  function isoDate(year, month, day) {
    const pad = (v) => String(v).padStart(2, '0');
    return `${year}-${pad(month + 1)}-${pad(day)}`;
  }
  function parseIsoDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  function addDaysIso(iso, days) {
    const date = parseIsoDate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return isoDate(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }
  function weekdayOfIso(iso) {
    return parseIsoDate(iso).getUTCDay(); // 0 Sunday .. 6 Saturday
  }

  // Find a date range like "Dec. 14–18", "December 14 - 18, 2026",
  // "Dec 29 – Jan 2" or "12/14-12/18" in a heading/label. The year is taken
  // from the text when present, otherwise chosen so the range lands closest
  // to the reference date (teachers rarely write the year).
  function parseDateRange(text, referenceDate) {
    if (!text) return null;
    const cleaned = foldAccents(text).replace(/\./g, ' ');
    const monthNames = Object.keys(MONTH_LOOKUP).join('|');
    const named = new RegExp(
      `(?<![A-Za-z])(${monthNames})\\s+(\\d{1,2})(?:\\s*,?\\s*(\\d{4}|\\d{2})(?!\\d))?\\s*[-–—]\\s*(?:(${monthNames})\\s+)?(\\d{1,2})(?:\\s*,?\\s*(\\d{4}|\\d{2})(?!\\d))?`,
      'i',
    );
    const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[-–—]\s*(?:(\d{1,2})\/)?(\d{1,2})(?:\/(\d{2,4}))?/;
    let startMonth; let startDay; let endMonth; let endDay;
    let explicitStartYear = null; let explicitEndYear = null;
    const toYear = (raw) => (raw
      ? (String(raw).length === 2 ? 2000 + Number(raw) : Number(raw))
      : null);
    const namedMatch = cleaned.match(named);
    if (namedMatch) {
      startMonth = MONTH_LOOKUP[namedMatch[1].toLowerCase()];
      startDay = Number(namedMatch[2]);
      explicitStartYear = toYear(namedMatch[3]);
      endMonth = namedMatch[4] ? MONTH_LOOKUP[namedMatch[4].toLowerCase()] : startMonth;
      endDay = Number(namedMatch[5]);
      explicitEndYear = toYear(namedMatch[6]);
    } else {
      const numericMatch = cleaned.match(numeric);
      if (!numericMatch) return null;
      startMonth = Number(numericMatch[1]) - 1;
      startDay = Number(numericMatch[2]);
      explicitStartYear = toYear(numericMatch[3]);
      endMonth = numericMatch[4] ? Number(numericMatch[4]) - 1 : startMonth;
      endDay = Number(numericMatch[5]);
      explicitEndYear = toYear(numericMatch[6]);
    }
    if (startMonth < 0 || startMonth > 11 || endMonth < 0 || endMonth > 11) return null;
    if (startDay < 1 || startDay > 31 || endDay < 1 || endDay > 31) return null;
    // Explicit years are preserved independently: a range spanning New Year
    // ("Dec. 29, 2025 – Jan. 2, 2026") keeps both. A single explicit year
    // anchors the other side across the year boundary when needed.
    const crossesYear = endMonth < startMonth;
    if (explicitStartYear && explicitEndYear) {
      return {
        startIso: isoDate(explicitStartYear, startMonth, startDay),
        endIso: isoDate(explicitEndYear, endMonth, endDay),
      };
    }
    if (explicitEndYear) {
      return {
        startIso: isoDate(crossesYear ? explicitEndYear - 1 : explicitEndYear, startMonth, startDay),
        endIso: isoDate(explicitEndYear, endMonth, endDay),
      };
    }
    if (explicitStartYear) {
      return {
        startIso: isoDate(explicitStartYear, startMonth, startDay),
        endIso: isoDate(crossesYear ? explicitStartYear + 1 : explicitStartYear, endMonth, endDay),
      };
    }
    const reference = isDateLike(referenceDate) ? referenceDate : new Date();
    const candidates = [reference.getFullYear() - 1, reference.getFullYear(), reference.getFullYear() + 1];
    let best = null;
    for (const candidateYear of candidates) {
      const startIso = isoDate(candidateYear, startMonth, startDay);
      const endIso = isoDate(crossesYear ? candidateYear + 1 : candidateYear, endMonth, endDay);
      const distance = Math.abs(parseIsoDate(startIso).getTime()
        - Date.UTC(reference.getFullYear(), reference.getMonth(), reference.getDate()));
      if (!best || distance < best.distance) best = { startIso, endIso, distance };
    }
    return { startIso: best.startIso, endIso: best.endIso };
  }

  // The Monday a review/open is about: on Sunday or Saturday it is the
  // coming Monday; Monday-Friday it is that week's Monday.
  function targetMondayFor(date) {
    const d = isDateLike(date) ? date : new Date(date);
    const local = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = local.getDay();
    const delta = day === 0 ? 1 : day === 6 ? 2 : -(day - 1);
    local.setDate(local.getDate() + delta);
    return isoDate(local.getFullYear(), local.getMonth(), local.getDate());
  }

  // ------------------------------------------------------------- parsing ---
  function isWeekHeading(block) {
    if (block.kind === 'paragraph') return /weekly\s+agenda/i.test(block.text);
    // A heading table whose text announces the week.
    const text = blockText(block);
    return block.rows.length <= 2 && /weekly\s+agenda/i.test(text);
  }

  function weekdayForCell(text) {
    const key = foldAccents(String(text || '').trim().toLowerCase())
      .replace(/[^a-z]/g, '');
    return WEEKDAY_LOOKUP[key] || null;
  }

  // A weekday header row maps column index -> weekday id. At least three
  // weekday cells are required so a stray "Friday" in prose cannot turn a
  // note table into a day table. Extra label columns (e.g. a period column)
  // are kept as label columns, never guessed into days.
  function weekdayHeader(row) {
    const columns = row.cells.map((cell) => weekdayForCell(cell.text));
    const found = columns.filter(Boolean);
    if (found.length < 3 || new Set(found).size !== found.length) return null;
    return columns;
  }

  function emptyDays() {
    return { monday: [], tuesday: [], wednesday: [], thursday: [], friday: [] };
  }

  function entryFromCell(cell, order, label) {
    if (!cell.text) return null;
    const entry = { text: cell.text, paragraphs: cell.paragraphs, order };
    if (label) entry.label = label;
    return entry;
  }

  // Fold one day table into a subject. Rows keep their weekday association
  // whenever it is identifiable; rows that cannot be assigned (merged,
  // two-cell note rows, rows before the header) retain their structure and
  // order under the subject. No day is ever guessed.
  function applyDayTable(subject, table, orderStart) {
    let order = orderStart;
    const headerIndex = table.rows.findIndex((row) => weekdayHeader(row));
    if (headerIndex === -1) return order;
    const columns = weekdayHeader(table.rows[headerIndex]);
    subject.dayTableSeen = true;
    table.rows.forEach((row, rowIndex) => {
      order += 1;
      if (rowIndex === headerIndex) return;
      const aligned = rowIndex > headerIndex
        && row.cells.length === columns.length
        && row.cells.every((cell) => cell.gridSpan === 1 && !cell.verticallyMerged);
      if (aligned) {
        const labelCells = row.cells.filter((cell, i) => !columns[i] && cell.text);
        const label = labelCells.map((c) => c.text).join(' · ') || null;
        row.cells.forEach((cell, i) => {
          const weekday = columns[i];
          if (!weekday) return;
          const entry = entryFromCell(cell, order, label);
          if (entry) subject.days[weekday].push(entry);
        });
      } else if (row.cells.some((cell) => cell.text)) {
        subject.unassignedRows.push({
          cells: row.cells.map((cell) => ({
            text: cell.text, paragraphs: cell.paragraphs, gridSpan: cell.gridSpan,
          })),
          order,
          position: rowIndex < headerIndex ? 'before-weekday-header' : 'after-weekday-header',
        });
      }
    });
    return order;
  }

  function newSubject(name, order) {
    return {
      name: name || '',
      teacherNotes: [],
      days: emptyDays(),
      unassignedRows: [],
      order,
      dayTableSeen: false,
    };
  }

  function looksLikeSubjectHeadingParagraph(block, blocks, index) {
    if (block.kind !== 'paragraph' || !block.text) return false;
    if (block.text.length > 90) return false;
    const headingStyle = block.style && /^heading/i.test(block.style);
    const allBold = block.runs.length > 0
      && block.runs.filter((r) => r.text.trim()).every((r) => r.bold);
    if (!headingStyle && !allBold) return false;
    // A bold sentence ("Quiz Friday!") is a teacher note, not a subject.
    if (!headingStyle && /[!?]$/.test(block.text)) return false;
    // A subject heading is followed by its day table before the next week
    // heading; a bold reminder with no table after it stays a note.
    for (let i = index + 1; i < blocks.length; i += 1) {
      if (isWeekHeading(blocks[i])) return false;
      if (blocks[i].kind === 'table' && blocks[i].rows.some((row) => weekdayHeader(row))) return true;
    }
    return false;
  }

  function parseWeek(blocks, headingBlock, referenceDate, warnings) {
    const label = headingBlock ? blockText(headingBlock).replace(/\s*\n\s*/g, ' ').trim() : '';
    const week = {
      label,
      mondayIso: null,
      fridayIso: null,
      weekStartIso: null,
      weekEndIso: null,
      intro: [],
      subjects: [],
      everythingElse: [],
      warnings: [],
    };
    // Dates may sit in the heading itself or in a short date line under
    // it ("Q2, Week 9 Dec. 14 - 18" as its own paragraph). That line is
    // part of the label, not intro prose.
    let range = parseDateRange(label, referenceDate);
    let labelLineIndex = -1;
    if (!range) {
      for (let i = 0; i < Math.min(blocks.length, 3); i += 1) {
        const block = blocks[i];
        if (block.kind !== 'paragraph' || !block.text) continue;
        const candidate = parseDateRange(block.text, referenceDate);
        if (!candidate) continue;
        range = candidate;
        if (block.text.length <= 48 && /week/i.test(block.text)) {
          labelLineIndex = i;
          week.label = label ? `${label} — ${block.text}` : block.text;
        }
        break;
      }
    }
    if (range) {
      week.weekStartIso = range.startIso;
      week.weekEndIso = range.endIso;
      if (weekdayOfIso(range.startIso) === 1) {
        week.mondayIso = range.startIso;
        week.fridayIso = addDaysIso(range.startIso, 4);
      } else {
        week.warnings.push('week-start-not-monday');
      }
    } else if (headingBlock) {
      week.warnings.push('week-dates-not-found');
    }

    let subject = null;
    let order = 0;
    blocks.forEach((block, index) => {
      order += 1;
      if (index === labelLineIndex) return;
      if (block.kind === 'table') {
        const hasWeekdayHeader = block.rows.some((row) => weekdayHeader(row));
        if (hasWeekdayHeader) {
          if (!subject) {
            subject = newSubject('', order);
            week.subjects.push(subject);
            week.warnings.push('day-table-without-subject-heading');
          }
          order = applyDayTable(subject, block, order);
          return;
        }
        const text = blockText(block);
        if (!text) return;
        const singleRow = block.rows.length === 1;
        // A one-row table before any day table is a subject heading table
        // (subject + teachers). The same shape after a day table is a note
        // row and keeps its structure under the subject.
        if (singleRow && (!subject || subject.dayTableSeen)) {
          subject = newSubject(text.replace(/\s*\n\s*/g, ' ').trim(), order);
          week.subjects.push(subject);
          return;
        }
        if (subject) {
          block.rows.forEach((row) => {
            order += 1;
            if (row.cells.some((cell) => cell.text)) {
              subject.unassignedRows.push({
                cells: row.cells.map((cell) => ({
                  text: cell.text, paragraphs: cell.paragraphs, gridSpan: cell.gridSpan,
                })),
                order,
                position: 'separate-table',
              });
            }
          });
          return;
        }
        week.everythingElse.push({ kind: 'table', text, rows: block.rows.map((r) => r.cells.map((c) => c.text)), order });
        return;
      }
      // Paragraphs.
      if (!block.text) return;
      if (looksLikeSubjectHeadingParagraph(block, blocks, index)
        && (!subject || subject.dayTableSeen || subject.name === '')) {
        if (subject && subject.name === '' && !subject.dayTableSeen
          && subject.teacherNotes.length === 0) {
          subject.name = block.text;
          subject.order = order;
        } else {
          subject = newSubject(block.text, order);
          week.subjects.push(subject);
        }
        return;
      }
      if (!subject) {
        week.intro.push({ text: block.text, paragraphs: [{ text: block.text, runs: block.runs }], order });
        return;
      }
      subject.teacherNotes.push({
        text: block.text,
        paragraphs: [{ text: block.text, runs: block.runs }],
        order,
        position: subject.dayTableSeen ? 'after-table' : 'before-table',
      });
    });

    for (const s of week.subjects) delete s.dayTableSeen;
    week.warnings.push(...warnings);
    return week;
  }

  // Parse document.xml (+ optional rels) into every weekly agenda in the
  // document, newest first as published. `currentWeek` is weeks[0]; earlier
  // weeks are returned for identification/testing, not presented by v1 UI.
  function parseDocumentXml(documentXml, options = {}) {
    const referenceDate = options.referenceDate || new Date();
    let blocks;
    try {
      blocks = blocksFromDocumentXml(documentXml, options.relsXml || null);
    } catch (error) {
      return unavailableResult('malformed-document', error.message);
    }
    const readable = blocks.some((block) => blockText(block));
    if (!readable) return unavailableResult('empty-document', 'The agenda document has no readable text.');

    const headingIndexes = [];
    blocks.forEach((block, index) => {
      if (isWeekHeading(block)) headingIndexes.push(index);
    });

    if (headingIndexes.length === 0) {
      // Readable but unstructured: never invent a week boundary.
      return {
        status: 'source-order',
        boundary: 'uncertain',
        warnings: ['week-heading-not-found'],
        weeks: [],
        currentWeek: null,
        sourceOrder: sourceOrderBlocks(blocks),
        error: null,
      };
    }

    const weeks = headingIndexes.map((headingIndex, i) => {
      const end = i + 1 < headingIndexes.length ? headingIndexes[i + 1] : blocks.length;
      const weekBlocks = blocks.slice(headingIndex + 1, end);
      const week = parseWeek(weekBlocks, blocks[headingIndex], referenceDate, []);
      week.sourceOrder = sourceOrderBlocks([blocks[headingIndex], ...weekBlocks]);
      return week;
    });

    const currentWeek = weeks[0];
    const warnings = [...currentWeek.warnings];
    // Content before the first week heading is not silently dropped.
    const preamble = blocks.slice(0, headingIndexes[0]).filter((b) => blockText(b));
    if (preamble.length) {
      warnings.push('content-before-first-week-heading');
      currentWeek.everythingElse.unshift(...sourceOrderBlocks(preamble)
        .map((block, i) => ({ ...block, order: -preamble.length + i })));
    }
    const structured = currentWeek.subjects.length > 0;
    const boundaryUncertain = warnings.includes('week-dates-not-found')
      || warnings.includes('week-start-not-monday');
    return {
      status: structured ? 'structured' : 'source-order',
      boundary: boundaryUncertain ? 'uncertain' : 'confident',
      warnings,
      weeks,
      currentWeek,
      sourceOrder: currentWeek.sourceOrder,
      error: null,
    };
  }

  function unavailableResult(code, message) {
    return {
      status: 'unavailable',
      boundary: 'uncertain',
      warnings: [code],
      weeks: [],
      currentWeek: null,
      sourceOrder: [],
      error: { code, message },
    };
  }

  async function parseDocx(arrayBuffer, options = {}) {
    const zip = readZipEntries(arrayBuffer);
    const documentXml = await readZipEntryText(zip, 'word/document.xml');
    if (!documentXml) {
      throw engineError('malformed-docx', 'The Word document has no main document part.');
    }
    const relsXml = await readZipEntryText(zip, 'word/_rels/document.xml.rels');
    return parseDocumentXml(documentXml, { ...options, relsXml });
  }

  // ---------------------------------------------------------- highlights ---
  const HIGHLIGHT_PATTERN = new RegExp(
    `\\b(${HIGHLIGHT_KEYWORDS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`,
    'i',
  );

  function excerptFor(text) {
    const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    const hit = sentences.find((sentence) => HIGHLIGHT_PATTERN.test(sentence));
    return hit || text.trim();
  }

  // Extractive "Worth remembering" highlights: verbatim excerpts with their
  // day/subject source. No generated labels, no merging, no completeness
  // claim (`complete` is always false). Uncertain-day rows keep day: null.
  function extractHighlights(week) {
    const highlights = [];
    if (!week) return { highlights, complete: false };
    const consider = (text, subject, day, source, order) => {
      if (!text || !HIGHLIGHT_PATTERN.test(text)) return;
      const keyword = text.match(HIGHLIGHT_PATTERN)[1].toLowerCase();
      highlights.push({
        text: excerptFor(text),
        subject: subject || '',
        day: day || null,
        dayLabel: day ? WEEKDAY_NAMES[day] : null,
        source,
        keyword,
        order,
      });
    };
    for (const subject of week.subjects || []) {
      for (const note of subject.teacherNotes || []) {
        consider(note.text, subject.name, null, 'teacher-note', note.order);
      }
      for (const day of WEEKDAY_IDS) {
        for (const entry of subject.days[day] || []) {
          consider(entry.text, subject.name, day, 'day-entry', entry.order);
        }
      }
      for (const row of subject.unassignedRows || []) {
        for (const cell of row.cells) {
          consider(cell.text, subject.name, null, 'unassigned-row', row.order);
        }
      }
    }
    highlights.sort((a, b) => (a.order || 0) - (b.order || 0));
    return { highlights, complete: false };
  }

  // ----------------------------------------------------- freshness/cache ---
  function assessWeek(week, targetMondayIso) {
    if (!week) return { state: 'missing', coversTarget: false, mondayIso: null, targetMondayIso };
    if (!week.mondayIso) {
      return { state: 'unknown-dates', coversTarget: false, mondayIso: null, targetMondayIso };
    }
    if (week.mondayIso === targetMondayIso) {
      return { state: 'current', coversTarget: true, mondayIso: week.mondayIso, targetMondayIso };
    }
    return {
      state: week.mondayIso < targetMondayIso ? 'stale' : 'future',
      coversTarget: false,
      mondayIso: week.mondayIso,
      targetMondayIso,
    };
  }

  // Whether readable content can support a review Done for the target week.
  // Structured or source-order content for the target week counts; a stale
  // cached week and unavailable content never do (spec §5/§9).
  function reviewEligibility(outcome, targetMondayIso) {
    if (!outcome || outcome.status === 'unavailable') {
      return { eligible: false, reason: 'unavailable', contentState: 'unavailable' };
    }
    const week = outcome.currentWeek;
    const assessment = assessWeek(week, targetMondayIso);
    if (week && !assessment.coversTarget) {
      return {
        eligible: false,
        reason: assessment.state === 'stale' ? 'stale-week' : 'week-does-not-cover-target',
        contentState: outcome.fromCache ? 'cached' : outcome.status,
        assessment,
      };
    }
    if (!week && outcome.status === 'source-order') {
      // Readable source-order text with an uncertain boundary may be
      // reviewed, with the warning attached (spec §5/§6).
      return { eligible: true, reason: 'source-order-readable', contentState: 'source-order', assessment };
    }
    return {
      eligible: true,
      reason: outcome.fromCache ? 'cached-target-week' : 'current-week',
      contentState: outcome.fromCache ? 'cached' : outcome.status,
      assessment,
    };
  }

  // Non-cryptographic fingerprint so the cache can tell whether the
  // configured source changed (quarter rollover) without storing the
  // private agenda URL itself.
  function sourceFingerprint(sourceUrl) {
    let hash = 0x811c9dc5;
    const text = String(sourceUrl || '');
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  function defaultStorage() {
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch (error) {
      return null;
    }
  }

  function readCacheRaw(storage) {
    const store = storage || defaultStorage();
    if (!store) return null;
    try {
      return store.getItem(CACHE_KEY) || null;
    } catch (error) {
      return null;
    }
  }

  function readCache(storage) {
    try {
      const raw = readCacheRaw(storage);
      if (!raw) return null;
      const cache = JSON.parse(raw);
      if (!cache || cache.version !== VERSION || !cache.result) return null;
      return cache;
    } catch (error) {
      return null;
    }
  }

  function writeCache(storage, cache) {
    const store = storage || defaultStorage();
    if (!store) return false;
    try {
      store.setItem(CACHE_KEY, JSON.stringify(cache));
      return true;
    } catch (error) {
      return false;
    }
  }

  // Cache only the current week (structured parse + its source-order text);
  // the quarter-long document's earlier weeks are not kept on the device.
  function cacheableResult(result) {
    return {
      status: result.status,
      boundary: result.boundary,
      warnings: result.warnings,
      weeks: result.currentWeek ? [result.currentWeek] : [],
      currentWeek: result.currentWeek,
      sourceOrder: result.sourceOrder,
      error: null,
    };
  }

  // Where the saved copy came from: downloaded from the configured link,
  // or imported by hand from a .docx file (Phase 3.1 fallback). Caches
  // written before imports existed have no origin and are link caches.
  function cacheOrigin(cache) {
    return cache && cache.origin === 'import' ? 'import' : 'link';
  }

  // Fetch + parse the configured agenda. On any failure, fall back to the
  // last readable cache (labeled with its fetch date and week) rather than
  // a blank screen; with no cache, report unavailable plainly. The result
  // always carries fetchedAt/fromCache/error so the UI can be honest about
  // freshness and never record a Done against unseen or stale content.
  // An imported cache is never a wrong-source cache: the file was chosen
  // by hand, so it stays usable whatever link is configured (or none).
  // A link cache keeps the exact fingerprint rule. A successful fetch
  // replaces an import that was already saved when the download started;
  // a failed fetch never erases one. If the saved agenda changes while a
  // download is in flight (a manual import landing mid-load, say), the
  // download is superseded: it must not overwrite the newer saved copy,
  // and the outcome reports the copy actually saved. The failure
  // fallback likewise re-reads the cache, so an import that landed
  // during a failed download is what shows.
  async function fetchAgenda(options = {}) {
    const {
      sourceUrl,
      fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
      storage = null,
      now = new Date(),
      timeoutMs = 20000,
    } = options;
    const startRaw = readCacheRaw(storage);
    const fingerprint = sourceUrl ? sourceFingerprint(sourceUrl) : null;
    const cachedOutcome = (error, cache = readCache(storage)) => {
      if (!cache) return null;
      const origin = cacheOrigin(cache);
      return {
        ...cache.result,
        fetchedAt: cache.fetchedAt,
        importedAt: origin === 'import' ? (cache.importedAt || cache.fetchedAt) : null,
        origin,
        fromCache: true,
        sourceMatches: origin === 'import'
          ? true
          : cache.sourceFingerprint === fingerprint,
        error,
      };
    };

    if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) {
      const error = { code: 'source-not-configured', message: 'The agenda link has not been set up yet.' };
      return cachedOutcome(error) || { ...unavailableResult(error.code, error.message), fetchedAt: null, fromCache: false };
    }
    if (!fetchImpl) {
      const error = { code: 'network-unavailable', message: 'This device cannot fetch the agenda right now.' };
      return cachedOutcome(error) || { ...unavailableResult(error.code, error.message), fetchedAt: null, fromCache: false };
    }

    // The timeout covers the whole download, headers and body: it stays
    // armed until arrayBuffer() settles, so a stalled body aborts and
    // falls back to cache instead of hanging the open.
    let timer = null;
    try {
      let signal;
      if (typeof AbortController !== 'undefined' && timeoutMs > 0) {
        const controller = new AbortController();
        signal = controller.signal;
        timer = setTimeout(() => controller.abort(), timeoutMs);
      }
      const response = await fetchImpl(sourceUrl, { signal, credentials: 'omit' });
      if (!response || !response.ok) {
        throw engineError('fetch-failed', `The agenda could not be downloaded (status ${response ? response.status : 'unknown'}).`);
      }
      const buffer = await response.arrayBuffer();
      if (timer) { clearTimeout(timer); timer = null; }
      const result = await parseDocx(buffer, { referenceDate: now });
      if (result.status === 'unavailable') {
        throw engineError(result.error.code, result.error.message);
      }
      // Superseded while downloading? The saved agenda changed under
      // us (manual import, another tab's fetch): keep the newer saved
      // copy and report it instead of overwriting it with this result.
      if (readCacheRaw(storage) !== startRaw) {
        const current = readCache(storage);
        if (current) return { ...cachedOutcome(null, current), superseded: true };
      }
      const fetchedAt = now.toISOString();
      writeCache(storage, {
        version: VERSION,
        fetchedAt,
        origin: 'link',
        sourceFingerprint: fingerprint,
        result: cacheableResult(result),
      });
      return {
        ...result, fetchedAt, importedAt: null, origin: 'link',
        fromCache: false, sourceMatches: true, error: null,
      };
    } catch (error) {
      if (timer) clearTimeout(timer);
      const failure = {
        code: error.code || 'network-failure',
        message: error.name === 'AbortError'
          ? 'Downloading the agenda timed out.'
          : (error.message || 'The agenda could not be loaded.'),
      };
      if (error.name === 'AbortError') failure.code = 'fetch-timeout';
      return cachedOutcome(failure)
        || { ...unavailableResult(failure.code, failure.message), fetchedAt: null, fromCache: false };
    }
  }

  // Manual fallback (Phase 3.1): parse a .docx the parent picked by hand
  // and save it as the on-device agenda, same cache and views as a
  // download. The file never leaves the device. Rules, plainly:
  // - a valid import replaces whatever agenda was saved (link or import);
  // - an invalid file changes nothing and reports a clear error;
  // - a file whose current week is strictly older than the saved week is
  //   refused, so an accidental old download cannot replace a newer
  //   agenda (same-week or newer imports replace; unknown dates on
  //   either side cannot prove older, so they are not refused);
  // - the import is not tied to the configured link (no fingerprint), so
  //   it is never later treated as coming from the wrong source.
  // fetchedAt stays "when this copy was saved on this device" for
  // compatibility; importedAt/origin carry the honest provenance.
  async function importDocx(options = {}) {
    const {
      buffer = options.arrayBuffer || null,
      storage = null,
      now = new Date(),
    } = options;
    const failure = (code, message) => ({
      ...unavailableResult(code, message),
      fetchedAt: null,
      importedAt: null,
      origin: 'import',
      fromCache: false,
      sourceMatches: true,
    });
    if (!buffer || typeof buffer.byteLength !== 'number' || buffer.byteLength === 0) {
      return failure('import-empty', 'That file could not be read. Pick the agenda .docx file and try again.');
    }
    let result;
    try {
      result = await parseDocx(buffer, { referenceDate: now });
    } catch (error) {
      return failure(
        error.code || 'import-failed',
        'That file could not be read as the school agenda. '
          + 'Pick the agenda .docx file — the agenda already saved on this device was kept.',
      );
    }
    if (result.status === 'unavailable') {
      return failure(result.error.code, result.error.message);
    }
    const cache = readCache(storage);
    const savedMonday = cache?.result?.currentWeek?.mondayIso || null;
    const importedMonday = result.currentWeek?.mondayIso || null;
    if (savedMonday && importedMonday && importedMonday < savedMonday) {
      return failure(
        'import-older-week',
        'That file is for an earlier week than the agenda already saved on '
          + 'this device, so the saved agenda was kept.',
      );
    }
    const importedAt = now.toISOString();
    writeCache(storage, {
      version: VERSION,
      fetchedAt: importedAt,
      importedAt,
      origin: 'import',
      sourceFingerprint: null,
      result: cacheableResult(result),
    });
    return {
      ...result,
      fetchedAt: importedAt,
      importedAt,
      origin: 'import',
      fromCache: false,
      sourceMatches: true,
      error: null,
    };
  }

  const api = {
    VERSION,
    CACHE_KEY,
    WEEKDAY_IDS,
    WEEKDAY_NAMES,
    stripEmails,
    parseDocumentXml,
    parseDocx,
    parseDateRange,
    targetMondayFor,
    assessWeek,
    reviewEligibility,
    extractHighlights,
    fetchAgenda,
    importDocx,
    readCache,
    sourceFingerprint,
  };

  if (typeof window !== 'undefined') window.LandoLSA = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
