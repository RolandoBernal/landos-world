(() => {
  // LSA — Levi's School Agenda, Phase 3 views + Settings, Phase 3.1
  // retrieval: native HTTP in the iOS app, manual .docx import fallback.
  // Phase 4A adds the guided Sunday review, a local review record per
  // week, and per-device role gating. Phase 4B adds opt-in Family sync
  // of the link + review status (js/levi-school-agenda-sync.js), off by
  // default per device; agenda content and class choices never sync.
  // The Sunday reminder is Phase 5 (see the §10 interface in init).
  //
  // My week / Today / History / Settings on top of the Phase 1 engine
  // (window.LandoLSA) and the Phase 2 settings: the agenda source link
  // and which parsed classes are Levi's (with teacher label and optional
  // period), persisted locally on this device only. The link is
  // user-entered configuration — it is never hardcoded here or anywhere
  // in this repo (spec §4/§8). Class selection defaults to everything
  // chosen and anything turned off stays listed with a visible count, so
  // a subject never silently disappears (spec §6).
  //
  // Retrieval (Phase 3.1): a browser fetch to the school link can be
  // refused even though the same link opens fine as a page navigation,
  // so in the native app LSA — and only LSA — downloads
  // through CapacitorHttp instead of the web view's fetch. There is no
  // global fetch patching and no proxy: the document still goes straight
  // from the school link to this device. Everywhere (PWA included) a
  // parent can also import the downloaded .docx by hand; the file is
  // parsed on-device and its provenance is labeled honestly. In the PWA,
  // the saved link's download form is exposed as Step 1 before that
  // import, so the file can be saved without hunting through the viewer.

  const SETTINGS_KEY = 'lando-world:levi-school-agenda:settings:v1';
  const GUIDANCE_KEY = 'lando-world:levi-school-agenda:guidance-seen:v1';
  const FAMILY_SYNC_KEY = 'lando-world:levi-school-agenda:sync:v1';
  const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

  // ---------------------------------------------------------- settings --

  function defaultSettings() {
    // role: 'levi' | 'parent' | null (unset). Unset behaves as the
    // original full Settings, so no existing phone loses setup access
    // before a parent configures it (Phase 4 spec §4).
    return { version: 1, sourceUrl: '', classes: {}, role: null };
  }

  function normalizeClassChoice(value) {
    if (!value || typeof value !== 'object') return null;
    const choice = { selected: value.selected !== false };
    // Teacher/period keys are preserved only when present, so an explicit
    // clear ('' / null) stays distinguishable from "never set" — the latter
    // still falls back to the document heading in classOptions.
    if ('teacher' in value) {
      choice.teacher = typeof value.teacher === 'string' ? value.teacher.slice(0, 120) : '';
    }
    if ('period' in value) {
      choice.period = Number.isInteger(value.period) && PERIODS.includes(value.period)
        ? value.period : null;
    }
    return choice;
  }

  function normalizeSettings(value) {
    const settings = defaultSettings();
    if (!value || typeof value !== 'object') return settings;
    if (typeof value.sourceUrl === 'string') settings.sourceUrl = value.sourceUrl.trim();
    if (value.role === 'levi' || value.role === 'parent') settings.role = value.role;
    if (value.classes && typeof value.classes === 'object') {
      Object.entries(value.classes).forEach(([key, choice]) => {
        const normalized = normalizeClassChoice(choice);
        if (normalized && key) settings.classes[key] = normalized;
      });
    }
    return settings;
  }

  function parseSettings(raw) {
    if (!raw) return defaultSettings();
    try {
      return normalizeSettings(JSON.parse(raw));
    } catch {
      return defaultSettings();
    }
  }

  // The pasted link is stored as-is (it is what "Open school agenda" opens).
  // Credentials in a URL are refused so a password can never be persisted.
  function validateSourceUrl(value) {
    const text = String(value || '').trim();
    if (!text) return { ok: false, message: 'Paste the agenda link first.' };
    let url;
    try {
      url = new URL(text);
    } catch {
      return { ok: false, message: 'That does not look like a link. Paste the full agenda link.' };
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { ok: false, message: 'The agenda link must start with https://' };
    }
    if (url.username || url.password) {
      return { ok: false, message: 'That link contains a sign-in. Paste the plain agenda link instead.' };
    }
    return { ok: true, url: text };
  }

  // The bulletin link opens Word on the web; the engine needs the .docx
  // itself. SharePoint/OneDrive serve the file when download=1 is present
  // (verified against the real document in Phase 1), so derive the
  // fetch/download URL from the stored link and leave every other host
  // untouched (a direct .docx link already is the file). A pasted viewer
  // link may explicitly carry download=0, so force the value here; the
  // stored link itself is never rewritten.
  function isSharePointDownloadLink(sourceUrl) {
    let url;
    try {
      url = new URL(sourceUrl);
    } catch {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return host.endsWith('.sharepoint.com') || host === 'sharepoint.com'
      || host.endsWith('.onedrive.live.com') || host === 'onedrive.live.com'
      || host === '1drv.ms';
  }

  function downloadUrlFor(sourceUrl) {
    let url;
    try {
      url = new URL(sourceUrl);
    } catch {
      return sourceUrl;
    }
    if (isSharePointDownloadLink(sourceUrl)) {
      for (const key of [...url.searchParams.keys()]) {
        if (key.toLowerCase() === 'download') url.searchParams.delete(key);
      }
      url.searchParams.set('download', '1');
    }
    return url.toString();
  }

  // -------------------------------------------------- native HTTP (3.1) --
  // CapacitorHttp is bundled with @capacitor/core and reached the same
  // way as every other native plugin here (window.Capacitor.Plugins),
  // because the web code does not bundle @capacitor/core JS. Only LSA's
  // own download uses it; capacitor.config.json keeps fetch patching
  // off, so Supabase and every other fetch are untouched.
  //
  // With responseType 'arraybuffer' the bridge returns the body as a
  // base64 string. The other shapes are handled defensively so a bridge
  // change degrades to a clear load failure, never a corrupt parse.
  const NATIVE_HTTP_TIMEOUT_MS = 20000;

  function base64ToArrayBuffer(text) {
    const cleaned = String(text)
      .replace(/^data:[^,]*,/, '')
      .replace(/\s+/g, '');
    if (!cleaned || cleaned.length % 4 === 1
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
      throw new Error('The agenda download returned unreadable data.');
    }
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  async function nativeDataToArrayBuffer(data) {
    if (typeof data === 'string') return base64ToArrayBuffer(data);
    if (data instanceof ArrayBuffer
      || Object.prototype.toString.call(data) === '[object ArrayBuffer]') return data;
    if (ArrayBuffer.isView(data)) {
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    }
    if (Array.isArray(data)) {
      if (!data.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
        throw new Error('The agenda download returned unreadable data.');
      }
      return Uint8Array.from(data).buffer;
    }
    if (data && typeof data.arrayBuffer === 'function') return data.arrayBuffer();
    throw new Error('The agenda download returned unreadable data.');
  }

  // Adapt CapacitorHttp.request to the { ok, status, arrayBuffer() }
  // shape the engine already expects from fetch. The engine's overall
  // download budget is enforced here, not just per phase: connect/read
  // timeouts alone cannot bound a slow-drip body (each chunk resets the
  // read clock) or a hung bridge, so the request races an overall
  // deadline and the engine's AbortSignal. A native request cannot be
  // cancelled once started; when the deadline or signal wins, the late
  // native result is ignored here and the engine's superseded-download
  // guard keeps it out of the cache. loadAgenda's stale-source discard
  // remains the UI guard when the configured link changes mid-load.
  function createNativeFetch(plugin, { timeoutMs = NATIVE_HTTP_TIMEOUT_MS } = {}) {
    return async function nativeFetch(url, options = {}) {
      const signal = options?.signal || null;
      const abortError = () => {
        const error = new Error('Downloading the agenda timed out.');
        error.name = 'AbortError';
        return error;
      };
      if (signal?.aborted) throw abortError();
      let timer = null;
      let onAbort = null;
      try {
        const response = await Promise.race([
          plugin.request({
            url,
            method: 'GET',
            responseType: 'arraybuffer',
            connectTimeout: timeoutMs,
            readTimeout: timeoutMs,
          }),
          new Promise((resolve, reject) => {
            if (timeoutMs > 0) timer = setTimeout(() => reject(abortError()), timeoutMs);
            if (signal?.addEventListener) {
              onAbort = () => reject(abortError());
              signal.addEventListener('abort', onAbort, { once: true });
            }
          }),
        ]);
        const status = Number(response?.status) || 0;
        return {
          ok: status >= 200 && status < 300,
          status,
          arrayBuffer: () => nativeDataToArrayBuffer(response?.data),
        };
      } finally {
        if (timer) clearTimeout(timer);
        if (signal?.removeEventListener && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
      }
    };
  }

  // ------------------------------------------------------ class options --

  function classKey(heading) {
    return String(heading || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  const TEACHERISH = /\b(mr|ms|mrs|miss|dr|coach|prof|senor|senora|senorita)\b/i;

  // Subject headings arrive as one string ("Science – Ms. Example",
  // "H. Math", "Art (Coach Example)"). Split class from teacher only when
  // the teacher side actually looks like a teacher; otherwise keep the
  // whole heading as the class name and let Settings fill the teacher in.
  // Nothing is invented: the original heading is always kept for display.
  function splitSubjectHeading(heading) {
    const text = String(heading || '').replace(/\s+/g, ' ').trim();
    let className = text;
    let teacher = '';

    const paren = text.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (paren && TEACHERISH.test(paren[2])) {
      className = paren[1].trim();
      teacher = paren[2].trim();
    } else {
      const separated = text.match(/^(.+?)\s*(?:–|—|-|\|)\s*(.+)$/)
        || text.match(/^(.+?):\s*(.+)$/);
      if (separated && TEACHERISH.test(separated[2])) {
        className = separated[1].trim();
        teacher = separated[2].trim();
      }
    }

    const periodMatch = text.match(/\b(?:period|per\.?|pd\.?)\s*(\d{1,2})\b/i);
    const parsedPeriod = periodMatch && PERIODS.includes(Number(periodMatch[1]))
      ? Number(periodMatch[1]) : null;
    // A period marker is schedule, not part of the class name.
    if (parsedPeriod) {
      className = className
        .replace(/\b(?:period|per\.?|pd\.?)\s*\d{1,2}\b/i, '')
        .replace(/[\s–—\-|:()]+$/, '')
        .replace(/\s+/g, ' ')
        .trim() || text;
    }
    return { className: className || text, teacher, period: parsedPeriod };
  }

  // Parsed subjects + saved choices -> the Settings list. A class with no
  // saved choice starts chosen; a renamed heading is a new key and also
  // starts chosen, so a teacher change can never hide a subject. A saved
  // choice is authoritative field by field: an explicitly cleared teacher
  // ('') or period (null) stays cleared instead of reverting to whatever
  // the document heading suggested.
  function classOptions(subjects, settings) {
    const seen = new Set();
    const options = [];
    (subjects || []).forEach((subject) => {
      const heading = String(subject?.name || '').replace(/\s+/g, ' ').trim();
      const key = classKey(heading);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const split = splitSubjectHeading(heading);
      const saved = settings?.classes?.[key];
      options.push({
        key,
        heading,
        className: split.className,
        parsedTeacher: split.teacher,
        parsedPeriod: split.period,
        selected: saved ? saved.selected !== false : true,
        teacher: saved && 'teacher' in saved
          ? (typeof saved.teacher === 'string' ? saved.teacher : '')
          : split.teacher,
        period: saved && 'period' in saved
          ? (PERIODS.includes(saved.period) ? saved.period : null)
          : split.period,
      });
    });
    return options;
  }

  // The engine falls back to the last readable cache on any fetch failure
  // and labels it with sourceMatches. A cache from a different link must
  // never be presented as this link's agenda, and its classes must never
  // be configurable as Levi's — setup only ever uses a matching source.
  function usableSubjects(outcome) {
    if (!outcome || outcome.sourceMatches === false) return [];
    return outcome.currentWeek?.subjects || [];
  }

  function agendaLoaded(outcome) {
    return Boolean(outcome
      && outcome.status !== 'unavailable'
      && outcome.sourceMatches !== false
      && usableSubjects(outcome).length);
  }

  function withClassChoice(settings, key, patch) {
    const next = normalizeSettings(settings);
    const current = next.classes[key] || { selected: true };
    next.classes[key] = normalizeClassChoice({ ...current, ...patch }) || current;
    return next;
  }

  // ------------------------------------------------------- view model --
  // Pure helpers for the Phase 3 views (My week / Today / History), kept
  // DOM-free so unit tests can pin the date and state logic. Teacher
  // wording is always presented verbatim; nothing here invents a label,
  // date, or deadline the document did not state.

  const WEEKDAYS = [
    { id: 'monday', label: 'Monday', short: 'Mon' },
    { id: 'tuesday', label: 'Tuesday', short: 'Tue' },
    { id: 'wednesday', label: 'Wednesday', short: 'Wed' },
    { id: 'thursday', label: 'Thursday', short: 'Thu' },
    { id: 'friday', label: 'Friday', short: 'Fri' },
  ];

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function localIsoDate(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function addDaysIso(iso, days) {
    const [year, month, day] = String(iso).split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  }

  // Monday-Friday id for a local date, or null on the weekend.
  function weekdayIdForDate(date) {
    const day = (date instanceof Date ? date : new Date(date)).getDay();
    return day >= 1 && day <= 5 ? WEEKDAYS[day - 1].id : null;
  }

  function dateFromIso(iso) {
    const [year, month, day] = String(iso).split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function formatIsoDate(iso, options) {
    if (!iso) return '';
    return dateFromIso(iso).toLocaleDateString(undefined, options);
  }

  // "December 14–18, 2026" / "December 29, 2026 – January 2, 2027".
  function formatWeekRange(week) {
    const start = week?.mondayIso || week?.weekStartIso;
    const end = week?.fridayIso || week?.weekEndIso;
    if (!start) return '';
    if (!end || end === start) {
      return formatIsoDate(start, { month: 'long', day: 'numeric', year: 'numeric' });
    }
    const startDate = dateFromIso(start);
    const endDate = dateFromIso(end);
    if (startDate.getFullYear() === endDate.getFullYear()
      && startDate.getMonth() === endDate.getMonth()) {
      const month = startDate.toLocaleDateString(undefined, { month: 'long' });
      return `${month} ${startDate.getDate()}–${endDate.getDate()}, ${startDate.getFullYear()}`;
    }
    if (startDate.getFullYear() === endDate.getFullYear()) {
      const from = startDate.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
      const to = endDate.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
      return `${from} – ${to}, ${startDate.getFullYear()}`;
    }
    const from = formatIsoDate(start, { month: 'long', day: 'numeric', year: 'numeric' });
    const to = formatIsoDate(end, { month: 'long', day: 'numeric', year: 'numeric' });
    return `${from} – ${to}`;
  }

  // The five dated days of a week, or bare weekday names when the
  // document's dates could not be read (never guessed dates).
  function weekDays(week) {
    return WEEKDAYS.map((weekday, index) => ({
      ...weekday,
      iso: week?.mondayIso ? addDaysIso(week.mondayIso, index) : null,
    }));
  }

  // Subjects paired with their saved class choice. Chosen classes are the
  // personalized views; turned-off classes are counted, never vanished.
  // A subject heading repeated in the document is one class: its sections
  // merge into a single entry (day entries, teacher notes, and unassigned
  // rows concatenated in document order) under the one saved preference,
  // so no section's entries are dropped. Parsed subjects are not mutated.
  function weekClasses(week, settings) {
    const options = classOptions(week?.subjects || [], settings);
    const byKey = new Map(options.map((option) => [option.key, option]));
    const classes = [];
    const mergedByKey = new Map();
    (week?.subjects || []).forEach((subject) => {
      const key = classKey(subject?.name);
      if (!key || !byKey.has(key)) return;
      let entry = mergedByKey.get(key);
      if (!entry) {
        entry = {
          subject: {
            ...subject,
            days: Object.fromEntries(WEEKDAYS.map((day) => [day.id, []])),
            teacherNotes: [],
            unassignedRows: [],
          },
          option: byKey.get(key),
        };
        mergedByKey.set(key, entry);
        classes.push(entry);
      }
      WEEKDAYS.forEach((day) => {
        entry.subject.days[day.id].push(...(subject.days?.[day.id] || []));
      });
      entry.subject.teacherNotes.push(...(subject.teacherNotes || []));
      entry.subject.unassignedRows.push(...(subject.unassignedRows || []));
    });
    return {
      classes,
      chosen: classes.filter((entry) => entry.option.selected),
      turnedOff: classes.filter((entry) => !entry.option.selected),
    };
  }

  // Content the parser could not attach to a class heading (a day table
  // before any heading): subjects with no readable name, in document
  // order. Not classes — no Settings row, no chosen/turned-off — but
  // never dropped: the views keep them in a visible fallback section.
  function unnamedSubjects(week) {
    return (week?.subjects || []).filter((subject) => !classKey(subject?.name));
  }

  // Earlier weeks from the loaded document, newest first as published.
  // The saved on-device copy keeps only the current week, so a cached
  // outcome honestly has no past weeks to offer.
  function pastWeeks(outcome) {
    if (!outcome || outcome.sourceMatches === false) return [];
    return (outcome.weeks || []).slice(1);
  }

  // Where "today" sits relative to a week: the Today view must never
  // present another week's entries as today's.
  function todayState(week, now) {
    const iso = localIsoDate(now);
    const weekdayId = weekdayIdForDate(now);
    if (!weekdayId) return { kind: 'weekend', iso, weekdayId: null };
    if (!week?.mondayIso) return { kind: 'unknown-dates', iso, weekdayId };
    if (iso < week.mondayIso) return { kind: 'before-week', iso, weekdayId };
    if (iso > (week.fridayIso || addDaysIso(week.mondayIso, 4))) {
      return { kind: 'after-week', iso, weekdayId };
    }
    return { kind: 'in-week', iso, weekdayId };
  }

  // One honest state for the whole agenda, driving every view's banners.
  // `assessment` comes from the engine when available.
  function agendaState({ settings, outcome, loading, assessment }) {
    // An imported agenda stands on its own: with no link configured it
    // still shows (labeled as imported), instead of dead-ending at
    // setup. A link cache without its link is never shown this way.
    const importedOutcome = Boolean(outcome
      && outcome.origin === 'import'
      && outcome.status !== 'unavailable'
      && outcome.sourceMatches !== false);
    if (!settings?.sourceUrl && !importedOutcome) return { kind: 'no-source' };
    if (loading && !outcome) return { kind: 'loading' };
    if (!outcome) return { kind: 'not-loaded' };
    if (outcome.sourceMatches === false) return { kind: 'source-mismatch', outcome };
    if (outcome.status === 'unavailable') return { kind: 'unavailable', outcome };
    const week = outcome.currentWeek;
    if (!week || !(week.subjects || []).length) {
      return { kind: 'source-order', outcome };
    }
    return {
      kind: 'ready',
      outcome,
      week,
      fromCache: Boolean(outcome.fromCache),
      freshness: assessment?.state || 'unknown-dates',
    };
  }

  // Extractive highlights for the chosen classes only. The engine returns
  // verbatim excerpts; the class display name is the only substitution.
  function weekHighlights(engine, week, settings) {
    if (!engine?.extractHighlights || !week) return [];
    const { chosen } = weekClasses(week, settings);
    // Match by class key, not exact heading text, so a repeated section
    // whose heading differs only in case or spacing still highlights.
    const chosenByKey = new Map(
      chosen.map((entry) => [entry.option.key, entry.option.className]),
    );
    return engine.extractHighlights(week).highlights
      .filter((highlight) => chosenByKey.has(classKey(highlight.subject)))
      .map((highlight) => ({
        ...highlight,
        className: chosenByKey.get(classKey(highlight.subject)),
      }));
  }

  // ------------------------------------------------- review records --
  // Phase 4A: one local review record per week, keyed by the target
  // week's Monday date (the label is display text only, so a teacher
  // fixing the label resets nothing and a new Monday starts fresh).
  // Records live on this device; Phase 4B syncs this same shape
  // (minus the device-local content fingerprint) when Family sync is on.
  // Done is monotonic: once reviewedAt is set, no revisit moves it.
  const REVIEWS_KEY = 'lando-world:levi-school-agenda:reviews:v1';
  const REVIEW_CONTENT_STATES = ['structured', 'source-order', 'cached'];

  // Same rule as the engine's targetMondayFor, kept here so the review
  // record logic is testable without the engine loaded: on Sunday or
  // Saturday the review is about the coming Monday; Mon-Fri, that
  // week's Monday.
  function targetMondayFor(date) {
    const d = date instanceof Date ? date : new Date(date);
    const local = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = local.getDay();
    const delta = day === 0 ? 1 : day === 6 ? 2 : -(day - 1);
    local.setDate(local.getDate() + delta);
    return localIsoDate(local);
  }

  function normalizeReviewRecord(value, monday) {
    if (!value || typeof value !== 'object' || !monday) return null;
    const daysReviewed = WEEKDAYS.map((day) => day.id)
      .filter((id) => Array.isArray(value.daysReviewed) && value.daysReviewed.includes(id));
    return {
      monday,
      daysReviewed,
      reviewedAt: typeof value.reviewedAt === 'string' && value.reviewedAt
        ? value.reviewedAt : null,
      contentState: REVIEW_CONTENT_STATES.includes(value.contentState)
        ? value.contentState : null,
      weekLabel: typeof value.weekLabel === 'string' ? value.weekLabel.slice(0, 200) : '',
      recordedBy: ['levi', 'parent', 'unset'].includes(value.recordedBy)
        ? value.recordedBy : null,
      contentFingerprint: typeof value.contentFingerprint === 'string'
        ? value.contentFingerprint : null,
    };
  }

  function parseReviews(raw) {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return {};
      const reviews = {};
      Object.entries(parsed).forEach(([monday, value]) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) return;
        const record = normalizeReviewRecord(value, monday);
        if (record) reviews[monday] = record;
      });
      return reviews;
    } catch {
      return {};
    }
  }

  function emptyReviewRecord(monday, weekLabel = '') {
    return {
      monday,
      daysReviewed: [],
      reviewedAt: null,
      contentState: null,
      weekLabel: weekLabel || '',
      recordedBy: null,
      contentFingerprint: null,
    };
  }

  function withDayReviewed(record, dayId) {
    const next = normalizeReviewRecord(record, record?.monday)
      || emptyReviewRecord(record?.monday);
    if (WEEKDAYS.some((day) => day.id === dayId) && !next.daysReviewed.includes(dayId)) {
      next.daysReviewed = WEEKDAYS.map((day) => day.id)
        .filter((id) => id === dayId || next.daysReviewed.includes(id));
    }
    return next;
  }

  // Completing a review stamps Done exactly once. A revisit that
  // finishes again keeps the original reviewedAt, content state,
  // recordedBy, and fingerprint — the first Done is the record.
  function completeReviewRecord(record, {
    nowIso, contentState, recordedBy, weekLabel, contentFingerprint,
  } = {}) {
    const next = normalizeReviewRecord(record, record?.monday)
      || emptyReviewRecord(record?.monday);
    if (next.reviewedAt) return next;
    next.reviewedAt = nowIso || new Date().toISOString();
    next.contentState = REVIEW_CONTENT_STATES.includes(contentState)
      ? contentState : 'structured';
    next.recordedBy = ['levi', 'parent', 'unset'].includes(recordedBy)
      ? recordedBy : 'unset';
    if (weekLabel) next.weekLabel = String(weekLabel).slice(0, 200);
    next.contentFingerprint = contentFingerprint || null;
    return next;
  }

  function reviewProgress(record) {
    const count = record?.daysReviewed?.length || 0;
    return { count, total: WEEKDAYS.length, done: Boolean(record?.reviewedAt) };
  }

  // Whether the loaded agenda can support a review for the target
  // week, and in what shape (Phase 4 spec §3/§6):
  // - a structured week covering the target Monday: Mon-Fri day steps;
  //   a cached target week records content state 'cached';
  // - readable content with an uncertain boundary (no confident
  //   Monday, or no class structure): one collapsed reading step in
  //   document order, keyed on the target Monday, state 'source-order'
  //   with the parent-visible warning — never a guessed week;
  // - a stale/future week, unavailable content, or a wrong-source
  //   cache: no review entry and no Done against unseen content.
  function reviewPlan(outcome, targetMonday) {
    const ineligible = (reason) => ({
      eligible: false, reason, monday: targetMonday, contentState: null, collapsed: false,
    });
    if (!outcome || outcome.status === 'unavailable' || outcome.sourceMatches === false) {
      return ineligible('unavailable');
    }
    const week = outcome.currentWeek;
    if (week?.mondayIso) {
      if (week.mondayIso !== targetMonday) {
        return ineligible(week.mondayIso < targetMonday ? 'stale-week' : 'future-week');
      }
      const collapsed = !(week.subjects || []).length;
      if (collapsed && !(outcome.sourceOrder || []).some((block) => block.text)) {
        return ineligible('unavailable');
      }
      return {
        eligible: true,
        reason: collapsed ? 'source-order-readable'
          : outcome.fromCache ? 'cached-target-week' : 'current-week',
        monday: targetMonday,
        collapsed,
        contentState: collapsed ? 'source-order'
          : outcome.fromCache ? 'cached'
            : outcome.status === 'source-order' ? 'source-order' : 'structured',
      };
    }
    // A non-Monday start (short week, holiday Monday) leaves mondayIso
    // null but still carries the parsed range. Validate that range
    // against the target week before the collapsed fallback, so a
    // stale or future agenda can never be marked Done for the
    // upcoming week. A range overlapping the target Mon-Fri (a Tue-Fri
    // short week) stays eligible collapsed; a truly undated agenda
    // (no range at all) keeps the spec'd collapsed treatment. Dates
    // that are present but unusable cannot prove this is the target
    // week, so they offer no review rather than a guessed one.
    const rangeStart = week?.weekStartIso || null;
    const rangeEnd = week?.weekEndIso || null;
    if (rangeStart || rangeEnd) {
      const validIso = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '')
        && addDaysIso(iso, 0) === iso;
      if ((rangeStart && !validIso(rangeStart))
        || (rangeEnd && !validIso(rangeEnd))
        || (rangeStart && rangeEnd && rangeEnd < rangeStart)) {
        return ineligible('unavailable');
      }
      const effectiveStart = rangeStart || rangeEnd;
      const effectiveEnd = rangeEnd || rangeStart;
      if (effectiveEnd < targetMonday) return ineligible('stale-week');
      if (effectiveStart > addDaysIso(targetMonday, 4)) {
        return ineligible('future-week');
      }
    }
    const readable = (outcome.sourceOrder || []).some((block) => block.text)
      || (week?.subjects || []).length > 0;
    if (!readable) return ineligible('unavailable');
    return {
      eligible: true,
      reason: 'source-order-readable',
      monday: targetMonday,
      collapsed: true,
      contentState: 'source-order',
    };
  }

  // Announcements before the week heading: the engine parks them at
  // the front of everythingElse with negative order, outside
  // sourceOrder (which starts at the heading). The collapsed review
  // must show them first, or Levi misses them entirely — the notes
  // step is skipped in the collapsed flow. In-week everythingElse
  // (order >= 0) already rides in sourceOrder, so it is not repeated.
  function preambleBlocks(week) {
    return (week?.everythingElse || [])
      .filter((block) => block?.text
        && typeof block.order === 'number' && block.order < 0)
      .sort((a, b) => a.order - b.order);
  }

  // The guided steps in order: Mon-Fri days (or the one collapsed
  // reading step), then teacher notes in one place, then the
  // "Worth remembering" finale. Empty notes/finale steps are skipped,
  // never shown empty and never claimed complete. In the collapsed
  // flow the notes are already in the reading step, so they are not
  // duplicated as their own step.
  function reviewSteps(plan, { hasNotes = false, hasHighlights = false } = {}) {
    if (!plan?.eligible) return [];
    const steps = plan.collapsed
      ? [{ kind: 'source' }]
      : WEEKDAYS.map((day) => ({ kind: 'day', dayId: day.id, label: day.label }));
    if (!plan.collapsed && hasNotes) steps.push({ kind: 'notes' });
    if (hasHighlights) steps.push({ kind: 'finale' });
    return steps;
  }

  // Non-cryptographic fingerprint of the agenda content a review was
  // done against, so a mid-week teacher edit can be noticed honestly
  // ("refreshed after Sunday review") without un-doing the review.
  // The week label is excluded: fixing a label typo is not a content
  // change and resets/nags nothing.
  function contentFingerprintFor(outcome) {
    const week = outcome?.currentWeek;
    const source = week
      ? JSON.stringify({ ...week, label: '', sourceOrder: undefined })
      : JSON.stringify(outcome?.sourceOrder || []);
    let hash = 0x811c9dc5;
    for (let i = 0; i < source.length; i += 1) {
      hash ^= source.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  // Subject icon/color treatment from the approved reference, keyed by
  // plain subject-name words. Presentation only.
  function subjectVisual(className) {
    const name = String(className || '').toLowerCase();
    if (/\b(math|algebra|geometry|calculus|statistics)\b/.test(name)) return 'math';
    if (/\b(science|biology|chemistry|physics|earth|life science)\b/.test(name)) return 'science';
    if (/\b(english|ela|reading|writing|literature|language arts)\b/.test(name)) return 'ela';
    if (/\b(social|history|geography|civics|government|economics)\b/.test(name)) return 'social';
    if (/\b(spanish|french|german|latin|mandarin|español)\b/.test(name)) return 'spanish';
    if (/\b(art|drawing|painting|ceramics)\b/.test(name)) return 'art';
    if (/\b(music|band|choir|orchestra)\b/.test(name)) return 'music';
    if (/\b(pe|gym|physical|health|fitness)\b/.test(name)) return 'pe';
    if (/\b(tech|computer|coding|stem|robotics|engineering)\b/.test(name)) return 'tech';
    return 'default';
  }

  // ---------------------------------------------------------------- UI --

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Keyword emphasis is presentation only (spec §5): the teacher's words
  // are unchanged, matched words are simply marked.
  const KEYWORD_PATTERN = /\b(quiz|quizzes|test|tests|assessment|assessments|exam|exams|due|bring|pack|charge|charged|charging|deadline|project|presentation|field trip|permission slip|sign-up|signup)\b/gi;

  function richText(value) {
    return escapeHtml(value).replace(KEYWORD_PATTERN, '<mark>$1</mark>');
  }

  function paragraphsHtml(paragraphs, fallbackText) {
    const texts = (paragraphs || [])
      .map((paragraph) => (typeof paragraph === 'string' ? paragraph : paragraph?.text))
      .filter(Boolean);
    const list = texts.length ? texts : (fallbackText ? [fallbackText] : []);
    return list.map((text) => `<p class="lsa_entry_text">${richText(text)}</p>`).join('');
  }

  function formatFetchedAt(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const day = date.toLocaleDateString(undefined, { weekday: 'short' });
    const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${day} ${time}`;
  }

  // Full provenance stamp for an imported copy: "Thu, Dec 18, 9:00 AM".
  function formatSavedAt(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const day = date.toLocaleDateString(undefined, {
      weekday: 'short', month: 'short', day: 'numeric',
    });
    const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${day}, ${time}`;
  }

  const ICON_PATHS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path>',
    sun: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M12 7v5l4 2"></path>',
    gear: '<circle cx="12" cy="12" r="3"></circle><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path>',
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
    calculator: '<rect x="4" y="2" width="16" height="20" rx="2"></rect><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01"></path>',
    flask: '<path d="M10 2v6L4.5 18a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L14 8V2"></path><path d="M8.5 2h7M7 15h10"></path>',
    globe: '<circle cx="12" cy="12" r="10"></circle><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>',
    palette: '<circle cx="12" cy="12" r="10"></circle><circle cx="8.5" cy="10.5" r="1"></circle><circle cx="12" cy="7.5" r="1"></circle><circle cx="15.5" cy="10.5" r="1"></circle><path d="M12 22a2.5 2.5 0 0 1 0-5h2a4 4 0 0 0 4-4"></path>',
    music: '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>',
    cpu: '<rect x="4" y="4" width="16" height="16" rx="2"></rect><rect x="9" y="9" width="6" height="6"></rect><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"></path>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><path d="M4 22v-7"></path>',
    clock: '<circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path>',
    check: '<path d="M20 6 9 17l-5-5"></path>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><path d="M12 9v4M12 17h.01"></path>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6"></path>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="m17 8-5-5-5 5M12 3v12"></path>',
    chevron: '<path d="m9 18 6-6-6-6"></path>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><path d="M15 3h6v6"></path><path d="m10 14 11-11"></path>',
  };

  function icon(name, className = '') {
    return `<svg class="lsa_icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ICON_PATHS.book}</svg>`;
  }

  const SUBJECT_ICONS = {
    ela: 'book', math: 'calculator', science: 'flask', social: 'globe',
    spanish: 'message', art: 'palette', music: 'music', pe: 'activity',
    tech: 'cpu', default: 'book',
  };

  function init() {
    const root = document.getElementById('levi-school-agenda-root');
    if (!root || root.dataset.lsaReady) return;
    root.dataset.lsaReady = 'true';

    const engine = window.LandoLSA;
    let settings = defaultSettings();
    let storageOk = true;
    try {
      settings = parseSettings(window.localStorage.getItem(SETTINGS_KEY));
    } catch {
      storageOk = false;
    }
    let tab = 'week';
    // Where Back from Settings returns to (the pill nav hides there).
    let settingsReturn = 'week';
    let outcome = null;
    let loading = false;
    let importing = false;
    // Bumped by a successful import so a download already in flight
    // cannot overwrite the imported agenda in the UI when it settles
    // (a failed download's cache fallback predates the import).
    let loadGeneration = 0;
    let notice = '';
    let noticeKind = 'info';
    let guidanceSeen = false;
    try {
      guidanceSeen = window.localStorage.getItem(GUIDANCE_KEY) === '1';
    } catch {
      guidanceSeen = false;
    }
    let guidanceOpen = false;
    let guidanceReturnAction = '';
    let guidanceScrollLocked = false;
    let previousBodyOverflow = '';
    let selectedDay = weekdayIdForDate(new Date()) || 'monday';
    let historyIndex = null;
    const expandedNotes = new Set();
    // Phase 4A review state: local records keyed by target Monday.
    let reviews = {};
    try {
      reviews = parseReviews(window.localStorage.getItem(REVIEWS_KEY));
    } catch {
      storageOk = false;
    }
    let reviewStepIndex = 0;
    let showReviewSuccess = false;
    let reviewSuccessTimer = null;

    function persist() {
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        storageOk = true;
        return true;
      } catch {
        storageOk = false;
        return false;
      }
    }

    function persistReviews() {
      try {
        window.localStorage.setItem(REVIEWS_KEY, JSON.stringify(reviews));
        storageOk = true;
        return true;
      } catch {
        storageOk = false;
        return false;
      }
    }

    // ------------------------------------------- Family sync (4B) --
    // Opt-in per device, off by default. The sync module guarantees
    // no connection calls while disabled; local review marks still
    // queue (dirty flag only) so Done syncs when it is next on.
    // Sign-in is the shared family account session: there is no
    // reusable shared sign-in UI (LLT and LWVD each have their own
    // form), so a signed-out phone gets plain copy pointing there
    // instead of a third password form.
    async function familyConnection() {
      const shared = window.LandoSupabaseClient;
      if (!shared?.ensureClient) return null;
      let client;
      try {
        client = await shared.ensureClient();
      } catch {
        return null;
      }
      if (!client) return null;
      let session = null;
      try {
        const { data } = await client.auth.getSession();
        session = data?.session || null;
        if (session?.expires_at && session.expires_at * 1000 <= Date.now()) {
          const refreshed = await client.auth.refreshSession();
          session = refreshed.data?.session || null;
        }
      } catch {
        return null;
      }
      if (!session?.user?.id) return null;
      return { client, userId: session.user.id };
    }

    const familySync = window.LandoLSASync?.createLsaSync
      ? window.LandoLSASync.createLsaSync({
        storage: {
          getItem: (key) => window.localStorage.getItem(key),
          setItem: (key, value) => window.localStorage.setItem(key, value),
        },
        getConnection: familyConnection,
        getLocalLink: () => settings.sourceUrl,
        setLocalLink: (url) => {
          settings = { ...settings, sourceUrl: url };
          persist();
          // The loaded agenda belongs to the old link; an imported
          // agenda belongs to no link, so it stays.
          if (outcome?.origin !== 'import') outcome = null;
          historyIndex = null;
          if (url) loadAgenda();
          else loadCachedImport();
        },
        getLocalReviews: () => reviews,
        setLocalReviews: (next) => {
          reviews = next;
          persistReviews();
        },
        getRole: () => settings.role || 'unset',
      })
      : null;

    // A sync finishing must never clobber text a parent is typing
    // (link or teacher field); the status catches up on the next
    // render after they leave the field.
    function renderUnlessTyping() {
      const active = document.activeElement;
      if (active && root.contains(active) && active.tagName === 'INPUT') return;
      render();
    }

    async function runFamilySync({ announce = false } = {}) {
      if (!familySync?.getStatus().enabled) return null;
      let result = null;
      try {
        const pending = familySync.syncNow();
        renderUnlessTyping();
        result = await pending;
      } catch {
        result = null;
      }
      if (announce && result?.linkConflict) {
        setNotice('The agenda link was changed on another phone. '
          + 'Choose which link to keep under Family sync.', 'error');
      } else if (announce && result?.status === 'error') {
        setNotice('Family sync couldn’t finish. Nothing on this phone '
          + 'was changed, and anything waiting will sync later.', 'error');
      }
      renderUnlessTyping();
      return result;
    }

    function queueFamilySync(options) {
      runFamilySync(options).catch(() => {});
    }

    function targetMonday() {
      return engine?.targetMondayFor
        ? engine.targetMondayFor(new Date())
        : targetMondayFor(new Date());
    }

    function currentPlan() {
      return reviewPlan(outcome, targetMonday());
    }

    function currentRecord() {
      return reviews[targetMonday()] || null;
    }

    // Phase 5 interface (spec §10): the reminder, when built, reads
    // the target Monday, whether that week is Done, and the local
    // record — all on-device, no network. Phase 4A builds no
    // notification machinery.
    window.LandoLSAReview = {
      status: () => ({
        targetMonday: targetMonday(),
        done: Boolean(currentRecord()?.reviewedAt),
        record: currentRecord(),
      }),
    };

    function subjects() {
      return usableSubjects(outcome);
    }

    function sourceMismatch() {
      return Boolean(outcome && outcome.sourceMatches === false);
    }

    function options() {
      return classOptions(subjects(), settings);
    }

    function assessment() {
      if (!engine || !outcome?.currentWeek) return null;
      return engine.assessWeek(outcome.currentWeek, engine.targetMondayFor(new Date()));
    }

    function state() {
      return agendaState({ settings, outcome, loading, assessment: assessment() });
    }

    // Native app only: download through CapacitorHttp, isolated to LSA.
    // On the web/PWA this is undefined and the engine uses browser fetch,
    // with manual import as the fallback when that is refused.
    function isNativePlatform() {
      try {
        return Boolean(window.Capacitor?.isNativePlatform?.());
      } catch {
        return false;
      }
    }

    function nativeFetchImpl() {
      try {
        if (!isNativePlatform()) return undefined;
        const plugin = window.Capacitor.Plugins?.CapacitorHttp;
        return plugin?.request ? createNativeFetch(plugin) : undefined;
      } catch {
        return undefined;
      }
    }

    // The PWA cannot fetch the school document itself, so Settings leads
    // with the saved link in download form, then the existing import.
    // NiOSa keeps its automatic load and shows neither step.
    function showPwaDownloadSteps() {
      return !isNativePlatform() && Boolean(settings.sourceUrl);
    }

    // Only SharePoint/OneDrive links are known to refuse the PWA fetch
    // while still serving the file to a download tap. Other links keep
    // Refresh, because a direct file link may genuinely load in-browser.
    function useDownloadRecovery() {
      return showPwaDownloadSteps() && isSharePointDownloadLink(settings.sourceUrl);
    }

    async function loadAgenda() {
      if (!settings.sourceUrl || loading || !engine) return;
      loading = true;
      render();
      const generation = loadGeneration;
      try {
        // The configured source can change while a fetch is in flight
        // (another tab, link removed). A result is only ever kept for the
        // exact source it was requested from: if that no longer matches
        // the configured source when it settles, discard it and load the
        // newly configured source instead. Callers awaiting loadAgenda
        // therefore always see the outcome for the current source. The
        // same discard applies if an import landed mid-load: the import
        // is the newer explicit choice and stays on screen.
        while (settings.sourceUrl) {
          const requestedSource = settings.sourceUrl;
          const fetchImpl = nativeFetchImpl();
          let result = null;
          try {
            result = await engine.fetchAgenda({
              sourceUrl: downloadUrlFor(requestedSource),
              ...(fetchImpl ? { fetchImpl } : {}),
            });
          } catch {
            result = null;
          }
          if (loadGeneration !== generation) break;
          if (settings.sourceUrl !== requestedSource) {
            if (outcome?.origin !== 'import') outcome = null;
            continue;
          }
          outcome = result;
          break;
        }
        if (!settings.sourceUrl && outcome?.origin !== 'import') outcome = null;
      } finally {
        loading = false;
        render();
      }
    }

    // No link configured: an imported agenda saved on this device still
    // shows. Anything else (no cache, a link cache) stays "not set up".
    async function loadCachedImport() {
      if (settings.sourceUrl || loading || !engine) return;
      try {
        const result = await engine.fetchAgenda({});
        if (result?.origin === 'import' && result.status !== 'unavailable') {
          outcome = result;
          render();
        }
      } catch {
        // No readable import; the setup state already says what to do.
      }
    }

    // ------------------------------------------------------------ pieces --

    function schoolAgendaLink(className = 'lsa_btn lsa_btn--external') {
      if (!settings.sourceUrl) return '';
      return `<a class="${className}" href="${escapeHtml(settings.sourceUrl)}" target="_blank" rel="noopener noreferrer">${icon('external')}<span>Open school agenda</span></a>`;
    }

    function refreshButton(className = 'lsa_btn lsa_btn--primary') {
      return `<button type="button" class="${className}" data-lsa-action="refresh"${loading ? ' disabled' : ''}>${icon('refresh')}${loading ? 'Loading…' : 'Refresh agenda'}</button>`;
    }

    function stepNumber(number) {
      return number ? `<span class="lsa_step_number" aria-hidden="true">${number}</span>` : '';
    }

    function downloadButton(className = 'lsa_btn lsa_btn--primary') {
      // Downloading/importing is parent setup; Levi's phone never
      // offers it (§4).
      if (settings.role === 'levi' || !showPwaDownloadSteps()) return '';
      return `<a class="${className}" href="${escapeHtml(downloadUrlFor(settings.sourceUrl))}" target="_blank" rel="noopener noreferrer">${stepNumber(1)}<span>Download agenda file</span></a>`;
    }

    function importButton(className = 'lsa_btn', step = null) {
      if (settings.role === 'levi') return '';
      return `<button type="button" class="${className}" data-lsa-action="import-agenda"${loading || importing ? ' disabled' : ''}>${stepNumber(step)}${icon('upload')}${importing ? 'Importing…' : 'Import agenda file (.docx)'}</button>`;
    }

    function downloadThenImportActions() {
      return `${downloadButton()}${importButton('lsa_btn', 2)}${schoolAgendaLink()}`;
    }

    function recoveryActions() {
      return useDownloadRecovery() && settings.role !== 'levi'
        ? downloadThenImportActions()
        : `${refreshButton()}${importButton()}${schoolAgendaLink()}`;
    }

    // The one-line freshness/status chip under the header. Honest in
    // every state; a saved copy is never dressed up as fresh.
    function statusChipHtml() {
      const current = state();
      if (current.kind === 'no-source') {
        return `<p class="lsa_status">${icon('alert')}<span>Not set up yet — a parent adds the agenda link in Settings.</span></p>`;
      }
      if (current.kind === 'loading') {
        return `<p class="lsa_status" role="status">${icon('refresh')}<span>Loading the agenda…</span></p>`;
      }
      if (current.kind === 'source-mismatch' || current.kind === 'unavailable') {
        return `<p class="lsa_status lsa_status--warn">${icon('alert')}<span>The agenda couldn’t be downloaded into the app.</span></p>`;
      }
      if (current.kind === 'not-loaded') {
        return `<p class="lsa_status">${icon('clock')}<span>Agenda not loaded yet.</span></p>`;
      }
      if (outcome.origin === 'import') {
        const stamp = formatSavedAt(outcome.importedAt || outcome.fetchedAt);
        if (!settings.sourceUrl) {
          return `<p class="lsa_status">${icon('check')}<span>Showing the agenda imported on ${escapeHtml(stamp)}, saved on this device. Add the link in Settings to refresh it automatically.</span></p>`;
        }
        if (outcome.fromCache) {
          return `<p class="lsa_status lsa_status--warn">${icon('clock')}<span>Couldn’t refresh — showing the agenda imported on ${escapeHtml(stamp)}, saved on this device.</span></p>`;
        }
        return `<p class="lsa_status">${icon('check')}<span>Agenda imported on ${escapeHtml(stamp)} — saved on this device.</span></p>`;
      }
      if (outcome.fromCache) {
        return `<p class="lsa_status lsa_status--warn">${icon('clock')}<span>Couldn’t refresh — showing the last agenda saved on this device${outcome.fetchedAt ? `, fetched ${escapeHtml(formatFetchedAt(outcome.fetchedAt))}` : ''}.</span></p>`;
      }
      return `<p class="lsa_status">${icon('check')}<span>Agenda fetched ${escapeHtml(formatFetchedAt(outcome.fetchedAt))}.</span></p>`;
    }

    // Shared gate for views that need agenda content. Returns HTML for
    // every non-ready state, or null when the week can be shown.
    function stateCardHtml() {
      const current = state();
      if (current.kind === 'ready') return null;
      let title;
      let lines = [];
      let actions = '';
      if (current.kind === 'no-source') {
        title = 'Not set up yet';
        lines = ['A parent adds the school agenda link in Settings. '
          + 'Then LSA loads the current week and Levi’s classes can be chosen. '
          + 'Or import the agenda file (.docx) directly — it is read on this '
          + 'device only.'];
        actions = '<button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="open-settings">Go to Settings</button>'
          + importButton();
      } else if (current.kind === 'loading') {
        title = 'Loading the agenda…';
        lines = ['One moment — fetching the school document.'];
      } else if (current.kind === 'not-loaded') {
        title = 'Agenda not loaded yet';
        lines = useDownloadRecovery()
          ? []
          : ['Tap Refresh agenda to load it, or import the agenda file.'];
        actions = recoveryActions();
      } else if (current.kind === 'source-mismatch') {
        title = 'The agenda couldn’t be downloaded into the app';
        lines = useDownloadRecovery()
          ? ['The agenda saved on this device came from a different link, so it is not shown here.']
          : [
            'The agenda saved on this device came from a different link, so it is not '
              + 'shown here and its classes cannot be chosen.',
            'The link may still be correct — school links can open fine in a browser '
              + 'while refusing to download into an app. “Open school agenda” still works. '
              + 'You can also download the agenda file in your browser and import it here.',
          ];
        actions = recoveryActions();
      } else if (current.kind === 'unavailable') {
        title = 'The agenda couldn’t be downloaded into the app';
        lines = useDownloadRecovery()
          ? []
          : [
            'The link may still be correct — school links can open fine in a browser '
              + 'while refusing to download into an app. “Open school agenda” still works, '
              + 'and Refresh agenda tries the download again. You can also download '
              + 'the agenda file in your browser and import it here.',
          ];
        actions = recoveryActions();
      } else {
        // Readable but unstructured: show the document in source order
        // with the warning standing, never as a verified week (spec §5).
        title = 'The agenda loaded, but its classes could not be read';
        lines = ['The document format could not be split into days and classes, '
          + 'so here it is in the teachers’ own order. The school agenda '
          + 'is still one tap away.'];
        actions = recoveryActions();
        const blocks = (outcome.sourceOrder || [])
          .map((block) => `<div class="lsa_source_block">${paragraphsHtml(block.paragraphs, block.text)}</div>`)
          .join('');
        return `
          <section class="lsa_card" aria-labelledby="lsa-state-title">
            <h2 class="lsa_card_title" id="lsa-state-title">${escapeHtml(title)}</h2>
            ${lines.map((line) => `<p class="lsa_dim">${escapeHtml(line)}</p>`).join('')}
            <div class="lsa_actions">${actions}</div>
          </section>
          ${blocks ? `<section class="lsa_card"><h2 class="lsa_card_title">Everything from the teachers</h2>${blocks}</section>` : ''}`;
      }
      return `
        <section class="lsa_card" aria-labelledby="lsa-state-title">
          <h2 class="lsa_card_title" id="lsa-state-title">${escapeHtml(title)}</h2>
          ${lines.map((line) => `<p class="lsa_dim">${escapeHtml(line)}</p>`).join('')}
          ${actions ? `<div class="lsa_actions">${actions}</div>` : ''}
        </section>`;
    }

    function freshnessBannerHtml() {
      const current = state();
      if (current.kind !== 'ready') return '';
      const lines = [];
      if (current.freshness === 'stale') {
        lines.push('This agenda hasn’t been updated for next week yet. '
          + 'My week shows the newest week in the document, labeled with its dates.');
      } else if (current.freshness === 'future') {
        lines.push('This agenda is for a coming week — its dates are below.');
      } else if (current.freshness === 'unknown-dates') {
        lines.push('The week’s dates could not be read, so check the school agenda if this looks old.');
      }
      if (loading) lines.push('Refreshing the agenda…');
      if (!lines.length) return '';
      return `<p class="lsa_banner" role="status">${icon('alert')}<span>${lines.map(escapeHtml).join(' ')}</span></p>`;
    }

    function turnedOffHtml(week) {
      const { classes, chosen, turnedOff } = weekClasses(week, settings);
      if (!classes.length) return '';
      const summary = `${classes.length} ${classes.length === 1 ? 'class' : 'classes'} found · `
        + `${chosen.length} chosen for Levi.`;
      if (!turnedOff.length) return `<p class="lsa_dim lsa_class_summary">${escapeHtml(summary)}</p>`;
      return `<p class="lsa_dim lsa_class_summary">${escapeHtml(summary)} `
        + `${turnedOff.length} turned off in Settings — not shown here, and never silently gone. `
        + '<button type="button" class="lsa_textbtn" data-lsa-action="open-settings">Settings</button></p>';
    }

    function subjectCardHtml(entry, weekdayId, weekKey, includeNotes = true) {
      const { subject, option } = entry;
      const visual = subjectVisual(option.className);
      const entries = subject.days?.[weekdayId] || [];
      const meta = [option.teacher, option.period ? `Period ${option.period}` : '']
        .filter(Boolean).join(' · ');
      const entriesHtml = entries.length
        ? entries.map((item) => `
            ${item.label ? `<p class="lsa_entry_label">${escapeHtml(item.label)}</p>` : ''}
            ${paragraphsHtml(item.paragraphs, item.text)}`).join('')
        : '<p class="lsa_dim lsa_no_entry">Nothing listed for this day.</p>';
      const notes = subject.teacherNotes || [];
      const unassigned = subject.unassignedRows || [];
      let notesHtml = '';
      if (includeNotes && (notes.length || unassigned.length)) {
        const noteKey = `${weekKey}:${option.key}`;
        const expanded = expandedNotes.has(noteKey);
        const body = [
          ...notes.map((note) => paragraphsHtml(note.paragraphs, note.text)),
          ...unassigned.map((row) => row.cells
            .filter((cell) => cell.text)
            .map((cell) => paragraphsHtml(cell.paragraphs, cell.text))
            .join('')),
        ].join('');
        notesHtml = `
          <div class="lsa_notes">
            <button type="button" class="lsa_notes_toggle" data-lsa-action="toggle-notes"
              data-lsa-note-key="${escapeHtml(noteKey)}" aria-expanded="${expanded}">
              <span class="lsa_notes_caret" aria-hidden="true">${expanded ? '▾' : '▸'}</span>
              Weekly teacher notes
            </button>
            ${expanded ? `<div class="lsa_notes_body">${body}</div>` : ''}
          </div>`;
      }
      return `
        <article class="lsa_subject">
          <span class="lsa_subject_icon lsa_subject_icon--${visual}" aria-hidden="true">${icon(SUBJECT_ICONS[visual])}</span>
          <div class="lsa_subject_body">
            <h3 class="lsa_subject_name">${escapeHtml(option.className)}</h3>
            ${meta ? `<p class="lsa_subject_meta">${escapeHtml(meta)}</p>` : ''}
            ${entriesHtml}
            ${notesHtml}
          </div>
        </article>`;
    }

    function daySubjectsHtml(week, weekdayId, weekKey, includeNotes = true) {
      const { classes, chosen } = weekClasses(week, settings);
      if (!chosen.length) {
        if (!classes.length) {
          // No named classes at all (e.g. only heading-less content):
          // never claim classes were turned off.
          return '<p class="lsa_dim">No class headings could be read for this week, '
            + 'so there are no classes to show here. Everything from the agenda '
            + 'is kept below, exactly as written.</p>';
        }
        return '<p class="lsa_dim">Every class is turned off in Settings, so there is '
          + 'nothing to show here. Turn Levi’s classes back on in Settings.</p>';
      }
      return `<div class="lsa_subjects">${chosen
        .map((entry) => subjectCardHtml(entry, weekdayId, weekKey, includeNotes)).join('')}</div>`;
    }

    // Fallback for content with no readable class heading (the parser's
    // day-table-without-subject-heading warning): kept visible with the
    // warning in plain language, grouped by day, nothing dropped. It is
    // not a class — no Settings row and no chosen/turned-off state.
    function unnamedHtml(week) {
      const subjects = unnamedSubjects(week);
      if (!subjects.length) return '';
      const dayGroups = WEEKDAYS.map((day) => {
        const entries = subjects.flatMap((subject) => subject.days?.[day.id] || []);
        if (!entries.length) return '';
        const body = entries.map((item) => `
            ${item.label ? `<p class="lsa_entry_label">${escapeHtml(item.label)}</p>` : ''}
            ${paragraphsHtml(item.paragraphs, item.text)}`).join('');
        return `<div class="lsa_source_block"><h3 class="lsa_subject_name">${day.label}</h3>${body}</div>`;
      }).join('');
      const notes = subjects.flatMap((subject) => subject.teacherNotes || []);
      const unassigned = subjects.flatMap((subject) => subject.unassignedRows || []);
      const notesHtml = [
        ...notes.map((note) => paragraphsHtml(note.paragraphs, note.text)),
        ...unassigned.map((row) => row.cells
          .filter((cell) => cell.text)
          .map((cell) => paragraphsHtml(cell.paragraphs, cell.text))
          .join('')),
      ].join('');
      return `
        <section class="lsa_card" aria-labelledby="lsa-unnamed-title">
          <div class="lsa_section_head"><h2 class="lsa_card_title" id="lsa-unnamed-title">More from the agenda</h2>${icon('alert')}</div>
          <p class="lsa_dim">Part of this agenda had no class heading, so LSA couldn’t
            tell which class it belongs to. It’s kept here exactly as written —
            check the school agenda if needed.</p>
          ${dayGroups}
          ${notesHtml ? `<div class="lsa_source_block">${notesHtml}</div>` : ''}
        </section>`;
    }

    function daySelectorHtml(week, action) {
      const todayIso = localIsoDate(new Date());
      const days = weekDays(week);
      return `<div class="lsa_days" role="group" aria-label="Choose a day">${days.map((day) => {
        const selected = day.id === selectedDay;
        const isToday = day.iso === todayIso;
        const dateNumber = day.iso ? dateFromIso(day.iso).getDate() : '–';
        return `<button type="button" class="lsa_day${selected ? ' is-selected' : ''}"
          data-lsa-action="${action}" data-lsa-day="${day.id}" aria-pressed="${selected}"
          aria-label="${day.label}${day.iso ? `, ${escapeHtml(formatIsoDate(day.iso, { month: 'long', day: 'numeric' }))}` : ''}${isToday ? ' (today)' : ''}">
          <span class="lsa_day_name">${day.short}</span>
          <span class="lsa_day_number">${dateNumber}</span>
          <span class="lsa_day_today">${isToday ? 'Today' : ''}</span>
        </button>`;
      }).join('')}</div>`;
    }

    function schoolNewsHtml(week) {
      const intro = week.intro || [];
      const rest = week.everythingElse || [];
      let html = '';
      if (intro.length) {
        html += `
          <section class="lsa_card" aria-labelledby="lsa-news-title">
            <div class="lsa_section_head"><h2 class="lsa_card_title" id="lsa-news-title">School news</h2>${icon('calendar')}</div>
            ${intro.map((item) => paragraphsHtml(item.paragraphs, item.text)).join('')}
          </section>`;
      }
      if (rest.length) {
        html += `
          <section class="lsa_card" aria-labelledby="lsa-rest-title">
            <h2 class="lsa_card_title" id="lsa-rest-title">Everything from the teachers</h2>
            ${rest.map((block) => `<div class="lsa_source_block">${paragraphsHtml(block.paragraphs, block.text)}</div>`).join('')}
          </section>`;
      }
      return html;
    }

    function worthRememberingHtml(week, bare = false) {
      const highlights = weekHighlights(engine, week, settings);
      if (!highlights.length) return '';
      const items = highlights.map((highlight) => {
        const source = [highlight.dayLabel, highlight.className].filter(Boolean).join(' · ');
        return `
          <li class="lsa_highlight">
            <span class="lsa_highlight_icon" aria-hidden="true">${icon('flag')}</span>
            <span class="lsa_highlight_body">
              <span class="lsa_highlight_text">${richText(highlight.text)}</span>
              ${source ? `<span class="lsa_highlight_source">${escapeHtml(source)}</span>` : ''}
            </span>
          </li>`;
      }).join('');
      if (bare) {
        return `
          <p class="lsa_dim">Picked out by keyword from the teachers’ own words — not a complete list.</p>
          <ul class="lsa_highlights">${items}</ul>`;
      }
      return `
        <section class="lsa_card" aria-labelledby="lsa-worth-title">
          <div class="lsa_section_head"><h2 class="lsa_card_title" id="lsa-worth-title">Worth remembering</h2>${icon('flag')}</div>
          <p class="lsa_dim">Picked out by keyword from the teachers’ own words — not a complete list.</p>
          <ul class="lsa_highlights">${items}</ul>
        </section>`;
    }

    // One week's daily agenda + reminders, shared by My week and the
    // past-agenda view. `weekKey` scopes teacher-note disclosure state.
    function weekBodyHtml(week, weekKey) {
      const days = weekDays(week);
      const selected = days.find((day) => day.id === selectedDay) || days[0];
      const todayIso = localIsoDate(new Date());
      const heading = selected.iso
        ? formatIsoDate(selected.iso, { weekday: 'long', month: 'long', day: 'numeric' })
        : selected.label;
      return `
        <section class="lsa_card" aria-labelledby="lsa-daily-title">
          <div class="lsa_section_head">
            <h2 class="lsa_card_title" id="lsa-daily-title">Daily agenda</h2>
            <button type="button" class="lsa_textbtn" data-lsa-action="go-today" aria-label="Go to Today">${icon('sun')}Today</button>
          </div>
          ${daySelectorHtml(week, 'select-day')}
          <div class="lsa_day_label">
            <h3>${escapeHtml(heading)}</h3>
            ${selected.iso === todayIso ? '<span class="lsa_datepill">Today</span>' : ''}
          </div>
          ${daySubjectsHtml(week, selected.id, weekKey)}
          ${turnedOffHtml(week)}
        </section>
        ${unnamedHtml(week)}
        ${schoolNewsHtml(week)}
        ${worthRememberingHtml(week)}`;
    }

    // ------------------------------------------------------------- views --

    function weekTitleHtml(eyebrow, title, subtitle) {
      return `
        <div class="lsa_titleline">
          ${eyebrow ? `<p class="lsa_eyebrow">${escapeHtml(eyebrow)}</p>` : ''}
          <h2 class="lsa_page_title">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="lsa_page_subtitle">${escapeHtml(subtitle)}</p>` : ''}
        </div>`;
    }

    function weekSubtitle(week) {
      return [formatWeekRange(week), week.label].filter(Boolean).join(' · ');
    }

    // ---------------------------------------------------- review UI --
    // Phase 4A: the My week review card is the sole entry to the
    // guided flow; Today shows a quiet status that taps through to
    // My week. Parents read the same local record: reviewed/not, the
    // time, partial progress, and any content-state warning.

    function formatReviewedAt(iso) {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return '';
      const day = date.toLocaleDateString(undefined, { weekday: 'long' });
      const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      return `${day} ${time}`;
    }

    function reviewStatusText(record, forFlow = false) {
      const { count, done } = reviewProgress(record);
      if (done) {
        const parentPhone = record.recordedBy === 'parent' ? ' on a parent phone' : '';
        return `Reviewed ${formatReviewedAt(record.reviewedAt)}${parentPhone}.`;
      }
      if (count) return `${count} of 5 days reviewed.`;
      // Inside the flow the count is the progress; on the parent
      // status card the plain not-yet reads better.
      return !forFlow && settings.role === 'parent' ? 'Not reviewed yet.' : '0 of 5 reviewed.';
    }

    function reviewWarningText(record, plan) {
      const { done } = reviewProgress(record);
      if (done && record.contentState === 'source-order') {
        return 'Reviewed — the agenda format looked unusual this week.';
      }
      if (done && record.contentState === 'cached') {
        return 'Reviewed from a saved copy on this device.';
      }
      if (!done && plan.collapsed) {
        return 'This week’s agenda format looked unusual, so the review '
          + 'reads everything in the teachers’ own order.';
      }
      return '';
    }

    // Mid-week teacher edits after Done: the status stands, with a
    // quiet line and Revisit one tap away (spec §6). Content is
    // compared by fingerprint so a plain refetch of the same agenda
    // never claims a refresh happened.
    function refreshedAfterReviewText(record) {
      if (!record?.reviewedAt || !record.contentFingerprint) return '';
      if (record.contentFingerprint === contentFingerprintFor(outcome)) return '';
      const fetchedAt = outcome?.fetchedAt;
      if (fetchedAt && fetchedAt > record.reviewedAt) {
        return `Agenda refreshed ${formatFetchedAt(fetchedAt)}, after Sunday review.`;
      }
      return 'The agenda has changed since Sunday review.';
    }

    function reviewProgressBarHtml(record) {
      const { count, done } = reviewProgress(record);
      const percent = done ? 100 : Math.round((count / WEEKDAYS.length) * 100);
      return `<div class="lsa_review_track" role="progressbar" aria-valuemin="0"
        aria-valuemax="5" aria-valuenow="${done ? 5 : count}"
        aria-label="${done ? 5 : count} of 5 days reviewed">
        <span class="lsa_review_fill" style="width:${percent}%"></span></div>`;
    }

    function reviewCardHtml() {
      const plan = currentPlan();
      if (!plan.eligible) return '';
      const record = currentRecord();
      const { count, done } = reviewProgress(record);
      const label = done ? 'Revisit my week'
        : count ? `Continue review — ${count} of 5` : 'Review my week';
      const warning = reviewWarningText(record, plan);
      const refreshed = refreshedAfterReviewText(record);
      const syncStatus = familySync?.getStatus();
      const waitingToSync = Boolean(syncStatus?.enabled && syncStatus.pendingCount > 0);
      return `
        <section class="lsa_card lsa_review_card" aria-labelledby="lsa-review-title">
          <p class="lsa_eyebrow">${icon('check')}Sunday review</p>
          <h2 class="lsa_card_title" id="lsa-review-title">${done ? 'Sunday review done' : 'Review the week ahead'}</h2>
          <p class="lsa_dim">${escapeHtml(reviewStatusText(record))}</p>
          ${warning ? `<p class="lsa_dim">${escapeHtml(warning)}</p>` : ''}
          ${refreshed ? `<p class="lsa_dim">${escapeHtml(refreshed)}</p>` : ''}
          ${waitingToSync ? '<p class="lsa_dim">Waiting to sync to family phones.</p>' : ''}
          ${reviewProgressBarHtml(record)}
          <div class="lsa_actions">
            <button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="open-review">${escapeHtml(label)}</button>
          </div>
        </section>`;
    }

    function todayReviewStatusHtml() {
      const plan = currentPlan();
      const record = currentRecord();
      if (!plan.eligible && !record) return '';
      const { count, done } = reviewProgress(record);
      const text = done ? `Sunday review done · ${reviewStatusText(record)}`
        : count ? `Sunday review: ${count} of 5 days reviewed`
          : 'Sunday review not done yet';
      return `<button type="button" class="lsa_review_status" data-lsa-action="tab-week">
        ${icon(done ? 'check' : 'clock')}<span>${escapeHtml(text)}</span>${icon('chevron')}
      </button>`;
    }

    function reviewContentFlags(week) {
      if (!week) return { hasNotes: false, hasHighlights: false };
      const { chosen } = weekClasses(week, settings);
      const hasNotes = chosen.some((entry) => entry.subject.teacherNotes.length
        || entry.subject.unassignedRows.length)
        || unnamedSubjects(week).some((subject) => subject.teacherNotes.length
          || subject.unassignedRows.length)
        || (week.intro || []).length > 0
        || (week.everythingElse || []).length > 0;
      return { hasNotes, hasHighlights: weekHighlights(engine, week, settings).length > 0 };
    }

    function currentReviewSteps() {
      const plan = currentPlan();
      return { plan, steps: reviewSteps(plan, reviewContentFlags(outcome?.currentWeek)) };
    }

    function dayStripHtml(record, currentDayId) {
      const marked = new Set(record?.daysReviewed || []);
      return `<div class="lsa_review_strip" aria-hidden="true">${WEEKDAYS.map((day) => `
        <span class="lsa_review_day${marked.has(day.id) ? ' is-done' : ''}${day.id === currentDayId ? ' is-current' : ''}">
          ${marked.has(day.id) ? '✓' : day.short}
        </span>`).join('')}</div>`;
    }

    function unnamedDayHtml(week, weekdayId) {
      const entries = unnamedSubjects(week)
        .flatMap((subject) => subject.days?.[weekdayId] || []);
      if (!entries.length) return '';
      const body = entries.map((item) => `
          ${item.label ? `<p class="lsa_entry_label">${escapeHtml(item.label)}</p>` : ''}
          ${paragraphsHtml(item.paragraphs, item.text)}`).join('');
      return `<div class="lsa_source_block"><h3 class="lsa_subject_name">More from the agenda</h3>${body}</div>`;
    }

    function reviewNotesHtml(week) {
      const { chosen } = weekClasses(week, settings);
      const blocks = [];
      chosen.forEach((entry) => {
        const notes = entry.subject.teacherNotes || [];
        const unassigned = entry.subject.unassignedRows || [];
        if (!notes.length && !unassigned.length) return;
        const body = [
          ...notes.map((note) => paragraphsHtml(note.paragraphs, note.text)),
          ...unassigned.map((row) => row.cells
            .filter((cell) => cell.text)
            .map((cell) => paragraphsHtml(cell.paragraphs, cell.text))
            .join('')),
        ].join('');
        blocks.push(`<div class="lsa_source_block"><h3 class="lsa_subject_name">${escapeHtml(entry.option.className)}</h3>${body}</div>`);
      });
      const unnamedNotes = unnamedSubjects(week)
        .flatMap((subject) => subject.teacherNotes || []);
      const unnamedRows = unnamedSubjects(week)
        .flatMap((subject) => subject.unassignedRows || []);
      if (unnamedNotes.length || unnamedRows.length) {
        const body = [
          ...unnamedNotes.map((note) => paragraphsHtml(note.paragraphs, note.text)),
          ...unnamedRows.map((row) => row.cells
            .filter((cell) => cell.text)
            .map((cell) => paragraphsHtml(cell.paragraphs, cell.text))
            .join('')),
        ].join('');
        blocks.push(`<div class="lsa_source_block"><h3 class="lsa_subject_name">More from the agenda</h3>${body}</div>`);
      }
      // School news rides along here so nothing in the agenda is
      // skipped by the review.
      const intro = week.intro || [];
      if (intro.length) {
        blocks.push(`<div class="lsa_source_block"><h3 class="lsa_subject_name">School news</h3>${
          intro.map((item) => paragraphsHtml(item.paragraphs, item.text)).join('')}</div>`);
      }
      const rest = week.everythingElse || [];
      if (rest.length) {
        blocks.push(`<div class="lsa_source_block"><h3 class="lsa_subject_name">Everything from the teachers</h3>${
          rest.map((block) => paragraphsHtml(block.paragraphs, block.text)).join('')}</div>`);
      }
      return blocks.join('');
    }

    function reviewSourceHtml(week) {
      const blocks = (outcome.sourceOrder || []).filter((block) => block.text);
      if (blocks.length) {
        return [...preambleBlocks(week), ...blocks]
          .map((block) => `<div class="lsa_source_block">${paragraphsHtml(block.paragraphs, block.text)}</div>`)
          .join('');
      }
      if (!week) return '<p class="lsa_dim">Nothing readable was loaded.</p>';
      // Undated week with class structure: everything, in document
      // order as far as the parse recorded it, nothing dropped.
      const parts = [];
      (week.intro || []).forEach((item) => parts.push({ order: item.order, html: paragraphsHtml(item.paragraphs, item.text) }));
      (week.subjects || []).forEach((subject) => {
        const body = [
          ...(subject.teacherNotes || []).map((note) => paragraphsHtml(note.paragraphs, note.text)),
          ...WEEKDAYS.flatMap((day) => (subject.days?.[day.id] || []).map((item) => `
            <p class="lsa_entry_label">${day.label}</p>
            ${paragraphsHtml(item.paragraphs, item.text)}`)),
          ...(subject.unassignedRows || []).map((row) => row.cells
            .filter((cell) => cell.text)
            .map((cell) => paragraphsHtml(cell.paragraphs, cell.text))
            .join('')),
        ].join('');
        parts.push({
          order: subject.order,
          html: `<h3 class="lsa_subject_name">${escapeHtml(subject.name || 'More from the agenda')}</h3>${body}`,
        });
      });
      (week.everythingElse || []).forEach((block) => parts.push({
        order: block.order,
        html: paragraphsHtml(block.paragraphs, block.text),
      }));
      return parts.sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((part) => `<div class="lsa_source_block">${part.html}</div>`)
        .join('');
    }

    function reviewHtml() {
      const { plan, steps } = currentReviewSteps();
      const backRow = `<div class="lsa_review_nav">
          <button type="button" class="lsa_textbtn" data-lsa-action="review-back">← Back</button>
          <button type="button" class="lsa_textbtn" data-lsa-action="review-leave">Leave for now</button>
        </div>`;
      if (!plan.eligible || !steps.length) {
        return `${backRow}
          ${weekTitleHtml('Sunday review', 'No review to do', '')}
          <section class="lsa_card">
            <p class="lsa_dim">This agenda hasn’t been updated for next week yet,
              so there is no review to mark done. Check My week or the original.</p>
            <div class="lsa_actions">
              <button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="tab-week">See My week</button>
            </div>
          </section>`;
      }
      const week = outcome.currentWeek;
      const record = currentRecord();
      const { done } = reviewProgress(record);
      const index = Math.min(reviewStepIndex, steps.length - 1);
      const step = steps[index];
      const isLast = index === steps.length - 1;
      let title;
      let body = '';
      let actionLabel;
      if (step.kind === 'day') {
        const day = weekDays(week).find((item) => item.id === step.dayId);
        title = day?.iso
          ? formatIsoDate(day.iso, { weekday: 'long', month: 'long', day: 'numeric' })
          : step.label;
        body = `${daySubjectsHtml(week, step.dayId, week.mondayIso || 'review', false)}
          ${unnamedDayHtml(week, step.dayId)}
          ${turnedOffHtml(week)}`;
        actionLabel = done ? (isLast ? 'Finish revisit' : 'Next')
          : `Mark ${step.label} reviewed`;
      } else if (step.kind === 'source') {
        title = 'Everything from the teachers';
        body = `<p class="lsa_dim">This week’s agenda format looked unusual, so here it is
            in the teachers’ own order. Read through it, then mark it reviewed.</p>
          ${reviewSourceHtml(week)}
          ${week ? turnedOffHtml(week) : ''}`;
        actionLabel = done ? (isLast ? 'Finish revisit' : 'Next') : 'Mark as reviewed';
      } else if (step.kind === 'notes') {
        title = 'Teacher notes';
        body = reviewNotesHtml(week);
        actionLabel = isLast ? (done ? 'Finish revisit' : 'Finish review') : 'Next';
      } else {
        title = 'Worth remembering';
        body = worthRememberingHtml(week, true);
        actionLabel = done ? 'Finish revisit' : 'Finish review';
      }
      return `${backRow}
        ${weekTitleHtml('Sunday review', title, done ? 'Revisiting — the original review time stands.' : '')}
        <section class="lsa_card" aria-label="Sunday review step">
          ${dayStripHtml(record, step.kind === 'day' ? step.dayId : null)}
          ${reviewProgressBarHtml(record)}
          <p class="lsa_dim">${escapeHtml(reviewStatusText(record, true))}</p>
          ${body}
          <div class="lsa_actions">
            <button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="review-advance">${escapeHtml(actionLabel)}</button>
          </div>
        </section>`;
    }

    function myWeekHtml() {
      const gate = stateCardHtml();
      if (gate) {
        // A readable source-order agenda still gets its review entry
        // above the gate card; stale/unavailable plans render no card.
        return `${weekTitleHtml('', 'Your week ahead', '')}${reviewCardHtml()}${gate}`;
      }
      const current = state();
      const week = current.week;
      const { classes, chosen } = weekClasses(week, settings);
      const heroText = !classes.length
        ? 'No class headings could be read this week. Everything from the agenda '
          + 'is kept below, exactly as written.'
        : `${chosen.length} ${chosen.length === 1 ? 'class' : 'classes'} chosen for Levi, `
          + 'Monday to Friday. Pick a day below to see what’s coming.';
      const title = current.freshness === 'stale'
        ? 'The newest week in the document'
        : current.freshness === 'future' ? 'Coming week' : 'Your week ahead';
      // Plain week summary hero — no review mechanics in Phase 3.
      const hero = `
        <section class="lsa_hero" aria-labelledby="lsa-hero-title">
          <p class="lsa_hero_eyebrow">${icon('calendar')}This week</p>
          <h3 class="lsa_hero_title" id="lsa-hero-title">${escapeHtml(formatWeekRange(week) || week.label || 'This week’s agenda')}</h3>
          <p class="lsa_hero_text">${escapeHtml(heroText)}</p>
          <div class="lsa_hero_actions">
            ${refreshButton('lsa_btn lsa_btn--mint')}
            ${schoolAgendaLink('lsa_btn lsa_btn--hero')}
          </div>
        </section>`;
      return `
        ${weekTitleHtml('', title, weekSubtitle(week))}
        ${freshnessBannerHtml()}
        ${reviewCardHtml()}
        ${hero}
        ${weekBodyHtml(week, week.mondayIso || 'current')}`;
    }

    function todayHtml() {
      const now = new Date();
      const todayLabel = now.toLocaleDateString(undefined, {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
      });
      const gate = stateCardHtml();
      if (gate) {
        return `${weekTitleHtml('', 'Today', todayLabel)}${todayReviewStatusHtml()}${gate}`;
      }
      const week = state().week;
      const today = todayState(week, now);
      const backToWeek = '<div class="lsa_actions"><button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="tab-week">See My week</button>'
        + `${schoolAgendaLink()}</div>`;
      if (today.kind === 'weekend') {
        const weekendDay = now.toLocaleDateString(undefined, { weekday: 'long' });
        const range = formatWeekRange(week);
        return `
          ${weekTitleHtml('', 'Today', todayLabel)}
          ${freshnessBannerHtml()}
          ${todayReviewStatusHtml()}
          <section class="lsa_card">
            <h3 class="lsa_card_title">No school agenda for ${escapeHtml(weekendDay)}</h3>
            <p class="lsa_dim">The agenda covers Monday to Friday${range ? ` (${escapeHtml(range)})` : ''}. `
          + `Have a look at the week ahead when you’re ready.</p>
            ${backToWeek}
          </section>`;
      }
      if (today.kind !== 'in-week') {
        const range = formatWeekRange(week);
        const explanation = today.kind === 'unknown-dates'
          ? 'The agenda’s dates could not be read, so LSA can’t tell which day is today’s. '
            + 'Check My week or the school agenda.'
          : `The loaded agenda is for ${range || 'another week'}, so it has no classes for today. `
            + 'LSA never shows another week’s entries as today’s.';
        return `
          ${weekTitleHtml('', 'Today', todayLabel)}
          ${freshnessBannerHtml()}
          ${todayReviewStatusHtml()}
          <section class="lsa_card">
            <h3 class="lsa_card_title">No agenda for today</h3>
            <p class="lsa_dim">${escapeHtml(explanation)}</p>
            ${backToWeek}
          </section>`;
      }
      return `
        ${weekTitleHtml('', 'Today', [todayLabel, week.label].filter(Boolean).join(' · '))}
        ${freshnessBannerHtml()}
        ${todayReviewStatusHtml()}
        <section class="lsa_card" aria-labelledby="lsa-today-title">
          <div class="lsa_section_head">
            <h3 class="lsa_card_title" id="lsa-today-title">Today’s classes</h3>
            <span class="lsa_datepill">${escapeHtml(formatIsoDate(today.iso, { month: 'short', day: 'numeric' }))}</span>
          </div>
          ${daySubjectsHtml(week, today.weekdayId, week.mondayIso || 'current')}
          ${turnedOffHtml(week)}
          <div class="lsa_actions">
            <button type="button" class="lsa_btn" data-lsa-action="tab-week">See the whole week</button>
          </div>
        </section>
        ${unnamedHtml(week)}
        ${schoolNewsHtml(week)}`;
    }

    function historyHtml() {
      const gate = stateCardHtml();
      if (gate) {
        return `${weekTitleHtml('', 'Past weeks', 'Revisit a weekly agenda anytime.')}${gate}`;
      }
      const week = state().week;
      const past = pastWeeks(outcome);
      if (historyIndex !== null && past[historyIndex]) {
        const pastWeek = past[historyIndex];
        return `
          <button type="button" class="lsa_textbtn lsa_backlink" data-lsa-action="history-list">← Past weeks</button>
          ${weekTitleHtml('Past agenda', 'Past agenda', weekSubtitle(pastWeek))}
          <p class="lsa_banner" role="status">${icon('history')}<span>This is a past week from the document — not the current week.</span></p>
          ${weekBodyHtml(pastWeek, pastWeek.mondayIso || `past-${historyIndex}`)}`;
      }
      const currentItem = `
        <button type="button" class="lsa_history_item" data-lsa-action="tab-week">
          <span class="lsa_history_icon" aria-hidden="true">${icon('calendar')}</span>
          <span class="lsa_history_body">
            <span class="lsa_history_range">${escapeHtml(formatWeekRange(week) || week.label || 'Current week')}</span>
            <span class="lsa_history_label">${escapeHtml(week.label || '')}</span>
            <span class="lsa_history_pill lsa_history_pill--current">Current week</span>
          </span>
          ${icon('chevron')}
        </button>`;
      const pastItems = past.map((pastWeek, index) => `
        <button type="button" class="lsa_history_item" data-lsa-action="history-open" data-lsa-index="${index}">
          <span class="lsa_history_icon" aria-hidden="true">${icon('calendar')}</span>
          <span class="lsa_history_body">
            <span class="lsa_history_range">${escapeHtml(formatWeekRange(pastWeek) || pastWeek.label || 'Past week')}</span>
            <span class="lsa_history_label">${escapeHtml(pastWeek.label || '')}</span>
            <span class="lsa_history_pill">Past week</span>
          </span>
          ${icon('chevron')}
        </button>`).join('');
      const emptyNote = past.length ? '' : `
        <p class="lsa_dim">${outcome.fromCache
          ? 'Past weeks aren’t in the saved copy on this device — it keeps only the current week. Refresh when the agenda can load to see earlier weeks from the document.'
          : 'The loaded document has no earlier weeks yet.'}</p>`;
      return `
        ${weekTitleHtml('', 'Past weeks', 'Revisit a weekly agenda anytime.')}
        ${freshnessBannerHtml()}
        <div class="lsa_history_list">${currentItem}${pastItems}</div>
        ${emptyNote}`;
    }

    function classCardHtml(option) {
      const visual = subjectVisual(option.className);
      const periodButtons = [null, ...PERIODS].map((period) => {
        const selected = option.period === period;
        const label = period === null ? 'No period' : String(period);
        return `<button type="button" class="lsa_period${selected ? ' is-selected' : ''}" `
          + `data-lsa-period="${period === null ? '' : period}" data-lsa-key="${escapeHtml(option.key)}" `
          + `aria-pressed="${selected}" aria-label="${period === null ? 'No period' : `Period ${period}`} for ${escapeHtml(option.className)}">${label}</button>`;
      }).join('');
      const headingLine = option.heading !== option.className
        ? `<p class="lsa_class_heading">${escapeHtml(option.heading)}</p>` : '';
      return `
        <article class="lsa_class${option.selected ? '' : ' is-off'}">
          <div class="lsa_class_head">
            <span class="lsa_subject_icon lsa_subject_icon--${visual}" aria-hidden="true">${icon(SUBJECT_ICONS[visual])}</span>
            <div class="lsa_class_names">
              <h3 class="lsa_class_name">${escapeHtml(option.className)}</h3>
              ${headingLine}
            </div>
            <button type="button" class="lsa_toggle${option.selected ? ' is-on' : ''}"
              data-lsa-action="toggle-class" data-lsa-key="${escapeHtml(option.key)}"
              aria-pressed="${option.selected}"
              aria-label="${escapeHtml(option.className)} is ${option.selected ? 'chosen for Levi' : 'turned off'}">
              ${option.selected ? 'Chosen' : 'Turned off'}
            </button>
          </div>
          <label class="lsa_field">
            <span class="lsa_field_label">Teacher</span>
            <input type="text" class="lsa_input" data-lsa-teacher data-lsa-key="${escapeHtml(option.key)}"
              value="${escapeHtml(option.teacher)}" placeholder="Teacher name (optional)"
              autocomplete="off" autocapitalize="words">
          </label>
          <div class="lsa_field">
            <span class="lsa_field_label" id="lsa-period-${escapeHtml(option.key.replace(/\s+/g, '-'))}">Period (optional)</span>
            <div class="lsa_periods" role="group" aria-labelledby="lsa-period-${escapeHtml(option.key.replace(/\s+/g, '-'))}">${periodButtons}</div>
          </div>
        </article>`;
    }

    // Role is per device (spec §4): two tappable buttons, no dropdown,
    // no PIN. The buttons stay visible on Levi's phone so a parent can
    // always fix a wrongly-set phone — a guardrail, not security.
    function roleSectionHtml() {
      const button = (role, label) => `<button type="button"
          class="lsa_role_btn${settings.role === role ? ' is-selected' : ''}"
          data-lsa-action="set-role" data-lsa-role="${role}"
          aria-pressed="${settings.role === role}">${label}</button>`;
      return `
        <section class="lsa_card" aria-labelledby="lsa-role-title">
          <h2 class="lsa_card_title" id="lsa-role-title">This phone is</h2>
          <p class="lsa_dim">On Levi’s phone, Settings keeps only “How LSA works” and this choice —
            no agenda link or class setup to change by accident. A parent can
            switch it back here anytime.</p>
          <div class="lsa_role_options" role="group" aria-label="This phone is">
            ${button('levi', 'Levi’s')}
            ${button('parent', 'A parent’s')}
          </div>
          ${storageOk ? '' : '<p class="lsa_error">Settings could not be saved on this device. Changes apply until the app closes.</p>'}
        </section>`;
    }

    // Family sync toggle + status + link conflict (parent Settings
    // only; Levi's phone keeps the state a parent set up here, and
    // its Settings never exposes link editing — spec §4/§5).
    function familySyncSectionHtml() {
      if (!familySync) {
        return `
        <section class="lsa_card" aria-labelledby="lsa-sync-title">
          <h2 class="lsa_card_title" id="lsa-sync-title">Family sync</h2>
          <p class="lsa_dim">Family sync is not available in this build.
            The agenda link and review status stay on this phone.</p>
        </section>`;
      }
      const status = familySync.getStatus();
      const toggle = (value, label) => `<button type="button"
          class="lsa_role_btn${status.enabled === value ? ' is-selected' : ''}"
          data-lsa-action="set-family-sync" data-lsa-sync-value="${value ? 'on' : 'off'}"
          aria-pressed="${status.enabled === value}">${label}</button>`;
      let statusLine;
      if (!status.enabled) {
        statusLine = 'Off on this phone. The agenda link and review status '
          + 'are saved only here until you turn this on.';
      } else if (status.syncing) {
        statusLine = 'On · Syncing…';
      } else if (status.lastResult === 'signed-out') {
        statusLine = 'On, but this phone isn’t signed in to the family '
          + 'account. Sign in in Lee Lee’s Tracker or Violet Dineros, '
          + 'then come back here — nothing is lost, and anything waiting '
          + 'on this phone will sync then.';
      } else if (status.lastResult === 'error' || status.lastError) {
        statusLine = /lsa_family_settings|lsa_reviews|schema cache|does not exist/i
          .test(status.lastError || '')
          ? 'On · Family sync couldn’t finish — the family account setup '
            + 'may not be done yet. Nothing on this phone was changed, '
            + 'and anything waiting will sync once setup is finished.'
          : 'On · Family sync couldn’t finish. Check your connection '
            + 'and try again. Nothing on this phone was changed, and '
            + 'anything waiting will sync later.';
      } else if (status.pendingCount > 0) {
        statusLine = 'On · Waiting to sync.';
      } else if (status.lastSyncedAt) {
        statusLine = `On · Last synced ${formatSavedAt(status.lastSyncedAt)}.`;
      } else {
        statusLine = 'On.';
      }
      const conflict = status.linkConflict;
      const linkBox = (label, url) => `
          <div class="lsa_sync_linkbox">
            <span class="lsa_sync_linklabel">${label}</span>
            <span class="lsa_sync_link">${escapeHtml(url || 'No link')}</span>
          </div>`;
      const changedBy = conflict?.updatedBy === 'parent'
        ? ' It was last changed on a parent phone.'
        : conflict?.updatedBy === 'levi'
          ? ' It was last changed on Levi’s phone.' : '';
      const conflictHtml = conflict ? `
          <p class="lsa_dim"><strong>The agenda link was changed on another phone.</strong>
            This phone’s link was not saved to the family yet.${changedBy}
            Choose which link every family phone should use.</p>
          ${linkBox('Family link', conflict.familyUrl)}
          ${linkBox('This phone’s link', conflict.localUrl)}
          <div class="lsa_actions">
            <button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="resolve-link-family">Use the family link</button>
            <button type="button" class="lsa_btn" data-lsa-action="resolve-link-mine">Use this phone’s link</button>
          </div>` : '';
      const retryHtml = status.enabled && !status.syncing
        && (status.lastResult === 'error' || status.lastResult === 'signed-out')
        ? `<div class="lsa_actions">
            <button type="button" class="lsa_btn" data-lsa-action="family-sync-retry">Try again</button>
          </div>` : '';
      return `
        <section class="lsa_card" aria-labelledby="lsa-sync-title">
          <h2 class="lsa_card_title" id="lsa-sync-title">Family sync</h2>
          <p class="lsa_dim">Share the agenda link and Sunday review status
            with family phones, so a parent can see “3 of 5 days reviewed”
            or “Reviewed Sunday 7:03 PM”. The agenda itself is never
            uploaded — each phone fetches it from the link. Class choices
            stay on this phone.</p>
          <div class="lsa_role_options" role="group" aria-label="Family sync">
            ${toggle(false, 'Off')}
            ${toggle(true, 'On')}
          </div>
          <p class="lsa_dim">${escapeHtml(statusLine)}</p>
          ${conflictHtml}
          ${retryHtml}
          <p class="lsa_dim">Setting up Levi’s phone? Turn Family sync on
            here first, then choose “Levi’s” under “This phone is” below.
            Sync stays on, and Settings on his phone keeps only
            “How LSA works” and the role choice.</p>
        </section>`;
    }

    function settingsHtml() {
      if (settings.role === 'levi') {
        return `
          ${weekTitleHtml('', 'Settings', 'Levi’s agenda on this phone.')}
          <button type="button" class="lsa_btn lsa_how_btn" data-lsa-action="how-lsa-works">How LSA works</button>
          ${roleSectionHtml()}`;
      }
      const opts = options();
      const chosen = opts.filter((option) => option.selected).length;
      let classesBody;
      if (!settings.sourceUrl && !opts.length) {
        classesBody = '<p class="lsa_dim">Save the agenda link above and load the agenda, '
          + 'or import the agenda file, to choose Levi’s classes.</p>';
      } else if (loading && !outcome) {
        classesBody = '<p class="lsa_dim">Loading the agenda…</p>';
      } else if (sourceMismatch()) {
        classesBody = '<p class="lsa_dim">Classes are not shown because the agenda saved '
          + 'on this device came from a different link. Load the agenda from the link '
          + 'above first — classes from another agenda are never used for setup.</p>';
      } else if (!opts.length) {
        classesBody = unnamedSubjects(outcome?.currentWeek).length
          ? '<p class="lsa_dim">No class headings could be read, so there are no '
            + 'classes to choose. The agenda’s content is kept in My week under '
            + '“More from the agenda”, exactly as written.</p>'
          : '<p class="lsa_dim">No classes could be read yet. Refresh the agenda '
            + 'or import the agenda file. The school agenda is still one tap '
            + 'away from My week.</p>';
      } else {
        classesBody = `
          <p class="lsa_dim">${chosen} of ${opts.length} ${opts.length === 1 ? 'class' : 'classes'} chosen for Levi.`
          + `${chosen < opts.length ? ` ${opts.length - chosen} turned off — they stay listed here, never silently gone.` : ''}</p>
          <div class="lsa_classes">${opts.map(classCardHtml).join('')}</div>`;
      }
      return `
        ${weekTitleHtml('', 'Settings', 'Parent setup for Levi’s agenda.')}
        <section class="lsa_card" aria-labelledby="lsa-link-title">
          <h2 class="lsa_card_title" id="lsa-link-title">Agenda link</h2>
          <p class="lsa_dim">Parent setup. Paste the school agenda link from the bulletin.
            ${familySync?.getStatus().enabled
              ? 'With Family sync on, this link is shared with family phones — it is never in the app itself.'
              : 'It is saved only on this device — never in the app itself. Turn on Family sync below to share it with family phones.'}</p>
          <label class="lsa_field">
            <span class="lsa_field_label">School agenda link</span>
            <input type="url" class="lsa_input" id="lsa-source-url" value="${escapeHtml(settings.sourceUrl)}"
              placeholder="https://…" autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="url">
          </label>
          <div class="lsa_actions">
            <button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="save-link"${loading ? ' disabled' : ''}>${loading ? 'Loading…' : 'Save and load agenda'}</button>
            ${settings.sourceUrl ? '<button type="button" class="lsa_btn lsa_btn--quiet" data-lsa-action="remove-link">Remove link</button>' : ''}
          </div>
          ${storageOk ? '' : '<p class="lsa_error">Settings could not be saved on this device. Changes apply until the app closes.</p>'}
        </section>
        ${familySyncSectionHtml()}
        <section class="lsa_card" aria-labelledby="lsa-import-title">
          <h2 class="lsa_card_title" id="lsa-import-title">${showPwaDownloadSteps() ? 'Download, then import' : 'Import agenda file'}</h2>
          ${isNativePlatform() ? `<p class="lsa_dim">If the link won’t download into the app, download the
            agenda file (.docx) in your browser and import it here. The file is
            read on this device only — nothing is uploaded. A newer download
            from the link replaces an imported agenda, and a failed download
            never erases one.</p>` : ''}
          ${outcome?.origin === 'import'
            ? `<p class="lsa_dim">Current agenda: imported on ${escapeHtml(formatSavedAt(outcome.importedAt || outcome.fetchedAt))}.</p>`
            : ''}
          <div class="lsa_actions">${showPwaDownloadSteps() ? downloadThenImportActions() : importButton()}</div>
        </section>
        <button type="button" class="lsa_btn lsa_how_btn" data-lsa-action="how-lsa-works">How LSA works</button>
        <section class="lsa_card" aria-labelledby="lsa-classes-title">
          <h2 class="lsa_card_title" id="lsa-classes-title">Levi’s classes</h2>
          <p class="lsa_dim">Choose the classes that are Levi’s, with each teacher and period.
            Everything starts chosen, so nothing disappears by accident.</p>
          ${classesBody}
        </section>
        ${roleSectionHtml()}`;
    }

    // Settings is not a tab: it opens from the header gear (or a
    // "Go to Settings" button), the pill hides while it is open, and
    // the header Back button returns to the tab it was opened from.
    const TABS = [
      { id: 'week', label: 'My week', icon: 'calendar' },
      { id: 'today', label: 'Today', icon: 'sun' },
      { id: 'history', label: 'History', icon: 'history' },
    ];

    function guidanceHtml() {
      if (!guidanceOpen) return '';
      const rows = [
        ['calendar', 'My week', 'Monday to Friday, Levi’s classes only.'],
        ['sun', 'Today', 'Just today’s classes.'],
        ['history', 'History', 'Past weeks, when you need them.'],
        ['gear', 'Settings', 'A parent adds the agenda link and picks Levi’s classes. Once.'],
      ];
      return `
        <div class="lsa_guidance_overlay">
          <section class="lsa_guidance" role="dialog" aria-modal="true" aria-labelledby="lsa-guidance-title">
            <p class="lsa_eyebrow">Levi’s School Agenda</p>
            <h2 class="lsa_guidance_title" id="lsa-guidance-title">Levi’s week, without the giant document</h2>
            <p class="lsa_guidance_lede">LSA turns the teachers’ weekly agenda into Levi’s classes, day by day.</p>
            <div class="lsa_guidance_rows">
              ${rows.map(([rowIcon, title, line]) => `
                <div class="lsa_guidance_row">
                  <span class="lsa_guidance_icon" aria-hidden="true">${icon(rowIcon)}</span>
                  <div>
                    <h3>${title}</h3>
                    <p>${line}</p>
                  </div>
                </div>`).join('')}
            </div>
            <button type="button" class="lsa_btn lsa_btn--primary lsa_guidance_done" data-lsa-action="guidance-done">Got it</button>
          </section>
        </div>`;
    }

    function openGuidance(returnAction = '') {
      guidanceReturnAction = returnAction;
      guidanceOpen = true;
      render();
    }

    function dismissGuidance() {
      guidanceSeen = true;
      try {
        window.localStorage.setItem(GUIDANCE_KEY, '1');
      } catch {
        // Dismissal still holds for this session; Settings can reopen it.
      }
      guidanceOpen = false;
      const returnAction = guidanceReturnAction;
      guidanceReturnAction = '';
      render();
      if (returnAction) {
        root.querySelector(`[data-lsa-action="${returnAction}"]`)?.focus({ preventScroll: true });
      }
    }

    function render() {
      const active = document.activeElement;
      const focusedId = active?.id;
      const focusedKey = active?.dataset?.lsaKey;
      const focusedTeacher = active?.hasAttribute?.('data-lsa-teacher');
      const focusedAction = active?.dataset?.lsaAction;
      const focusedPeriod = active?.dataset?.lsaPeriod;
      const focusedDay = active?.dataset?.lsaDay;
      const focusedNoteKey = active?.dataset?.lsaNoteKey;
      const body = tab === 'today' ? todayHtml()
        : tab === 'history' ? historyHtml()
          : tab === 'settings' ? settingsHtml()
            : tab === 'review' ? reviewHtml()
              : myWeekHtml();
      const shouldLockScroll = guidanceOpen
        && window.location.hash === '#/levi-school-agenda';
      if (shouldLockScroll && !guidanceScrollLocked) {
        previousBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        guidanceScrollLocked = true;
      } else if (!shouldLockScroll && guidanceScrollLocked) {
        document.body.style.overflow = previousBodyOverflow;
        guidanceScrollLocked = false;
      }
      root.innerHTML = `
        <div class="lsa_shell"${guidanceOpen ? ' inert aria-hidden="true"' : ''}>
          <header class="lsa_topbar">
            <span class="lsa_brandmark"><img class="lsa_topbar_icon" src="icons/levi-school-agenda.png" alt="" aria-hidden="true"></span>
            <div class="lsa_brand">
              <h1 class="lsa_title">Levi’s School Agenda</h1>
              <p class="lsa_brand_sub">Levi’s week at school</p>
            </div>
            ${tab === 'settings'
              ? '<button type="button" class="lsa_textbtn lsa_settings_back" data-lsa-action="settings-back">← Back</button>'
              : `<button type="button" class="lsa_gear" data-lsa-action="open-settings" aria-label="Settings" title="Settings">${icon('gear')}</button>`}
          </header>
          ${statusChipHtml()}
          ${notice ? `<p class="lsa_notice lsa_notice--${noticeKind}" role="status">${escapeHtml(notice)}</p>` : ''}
          <main class="lsa_main">${body}</main>
          <input type="file" id="lsa-import-file" class="lsa_file_input"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            aria-label="Import agenda .docx file" tabindex="-1">
          ${showReviewSuccess ? `
          <div class="lsa_success" data-lsa-action="dismiss-success" role="status" aria-label="Sunday review done">
            <div class="lsa_success_card">
              <span class="lsa_success_check" aria-hidden="true">${icon('check')}</span>
              <p class="lsa_success_text">Sunday review done.</p>
            </div>
          </div>` : ''}
          ${tab === 'settings' || tab === 'review' ? '' : `
          <div class="lsa_tabbar_shell">
            <nav class="lsa_tabbar" aria-label="Levi’s School Agenda">
              ${TABS.map((item) => `
                <button type="button" class="lsa_tab${tab === item.id ? ' is-active' : ''}"
                  data-lsa-action="tab-${item.id}" aria-current="${tab === item.id ? 'page' : 'false'}">
                  ${icon(item.icon)}<span>${item.label}</span>
                </button>`).join('')}
            </nav>
          </div>`}
        </div>
        ${guidanceHtml()}`;
      if (guidanceOpen) {
        root.querySelector('[data-lsa-action="guidance-done"]')?.focus({ preventScroll: true });
      } else if (focusedId === 'lsa-source-url') {
        document.getElementById('lsa-source-url')?.focus({ preventScroll: true });
      } else if (focusedTeacher && focusedKey) {
        root.querySelector(`[data-lsa-teacher][data-lsa-key="${CSS.escape(focusedKey)}"]`)
          ?.focus({ preventScroll: true });
      } else if (focusedPeriod !== undefined && focusedKey) {
        root.querySelector(`[data-lsa-period="${focusedPeriod}"][data-lsa-key="${CSS.escape(focusedKey)}"]`)
          ?.focus({ preventScroll: true });
      } else if (focusedAction === 'toggle-class' && focusedKey) {
        root.querySelector(`[data-lsa-action="toggle-class"][data-lsa-key="${CSS.escape(focusedKey)}"]`)
          ?.focus({ preventScroll: true });
      } else if (focusedAction === 'select-day' && focusedDay) {
        root.querySelector(`[data-lsa-action="select-day"][data-lsa-day="${focusedDay}"]`)
          ?.focus({ preventScroll: true });
      } else if (focusedAction === 'toggle-notes' && focusedNoteKey) {
        root.querySelector(`[data-lsa-note-key="${CSS.escape(focusedNoteKey)}"]`)
          ?.focus({ preventScroll: true });
      }
    }

    function setNotice(message, kind = 'info') {
      notice = message;
      noticeKind = kind;
    }

    function currentOption(key) {
      return options().find((option) => option.key === key);
    }

    function saveChoice(key, patch) {
      const option = currentOption(key);
      if (!option) return;
      // Persist the full current choice so a parsed teacher/period is not
      // lost when only one field changes.
      settings = withClassChoice(settings, key, {
        selected: option.selected,
        teacher: option.teacher,
        period: option.period,
        ...patch,
      });
      if (!persist()) setNotice('That change could not be saved on this device.', 'error');
    }

    async function handleImport(file) {
      if (!file || !engine?.importDocx || importing) return;
      importing = true;
      setNotice('Importing the agenda file…');
      render();
      try {
        const buffer = await file.arrayBuffer();
        const result = await engine.importDocx({ buffer });
        if (!result || result.error || result.status === 'unavailable') {
          // The agenda already on screen (if any) is untouched.
          setNotice(result?.error?.message
            || 'That file could not be read as the school agenda. '
              + 'The agenda already saved on this device was kept.', 'error');
        } else {
          loadGeneration += 1;
          outcome = result;
          historyIndex = null;
          setNotice(tab === 'settings'
            ? 'Agenda imported and saved on this device. Choose Levi’s classes below.'
            : 'Agenda imported and saved on this device.');
        }
      } catch {
        setNotice('That file could not be read. Pick the agenda .docx file and try again.', 'error');
      } finally {
        importing = false;
        render();
      }
    }

    root.addEventListener('click', (event) => {
      const periodButton = event.target.closest('[data-lsa-period]');
      if (periodButton) {
        const raw = periodButton.dataset.lsaPeriod;
        saveChoice(periodButton.dataset.lsaKey, { period: raw ? Number(raw) : null });
        render();
        return;
      }
      const button = event.target.closest('[data-lsa-action]');
      if (!button) return;
      const action = button.dataset.lsaAction;
      if (action.startsWith('tab-') && TABS.some((item) => item.id === action.slice(4))) {
        tab = action.slice(4);
        if (tab !== 'history') historyIndex = null;
        setNotice('');
        render();
        root.scrollIntoView({ block: 'start' });
      }
      if (action === 'open-settings') {
        if (tab !== 'settings') settingsReturn = tab;
        tab = 'settings';
        render();
      }
      if (action === 'settings-back') {
        tab = settingsReturn;
        setNotice('');
        render();
        root.scrollIntoView({ block: 'start' });
      }
      if (action === 'how-lsa-works') openGuidance('how-lsa-works');
      if (action === 'guidance-done') dismissGuidance();
      if (action === 'go-today') { tab = 'today'; setNotice(''); render(); }
      if (action === 'set-role') {
        const role = button.dataset.lsaRole;
        if (role === 'levi' || role === 'parent') {
          settings = { ...settings, role };
          if (!persist()) setNotice('That change could not be saved on this device.', 'error');
          else setNotice(role === 'levi'
            ? 'This phone is set as Levi’s. Settings now keeps only the role choice.'
              + (familySync?.getStatus().enabled ? ' Family sync stays on.' : '')
            : 'This phone is set as a parent’s.');
          render();
        }
      }
      if (action === 'set-family-sync' && familySync) {
        if (button.dataset.lsaSyncValue === 'on') {
          familySync.setEnabled(true);
          setNotice('Family sync is on. Checking the family link and review status…');
          render();
          runFamilySync({ announce: true }).then((result) => {
            if (result?.status === 'ok' && !result.linkConflict) {
              setNotice('Family sync is on.');
              renderUnlessTyping();
            } else if (result?.status === 'signed-out') {
              setNotice('Family sync is on, but this phone isn’t signed in '
                + 'to the family account yet. See Family sync below.', 'error');
              renderUnlessTyping();
            }
          }).catch(() => {});
        } else {
          familySync.setEnabled(false);
          setNotice('Family sync is off on this phone. The link and review '
            + 'status saved here stay here.');
          render();
        }
      }
      if (action === 'family-sync-retry') {
        queueFamilySync({ announce: true });
      }
      if (action === 'resolve-link-family' && familySync) {
        familySync.resolveLinkConflict('family').then((result) => {
          if (result?.status === 'conflict') {
            setNotice('This phone’s link changed again. '
              + 'Choose which link to keep under Family sync.', 'error');
          } else {
            setNotice('Using the family link on this phone.');
          }
          render();
        }).catch(() => {});
      }
      if (action === 'resolve-link-mine' && familySync) {
        setNotice('Saving this phone’s link for the family…');
        render();
        familySync.resolveLinkConflict('mine').then((result) => {
          if (result?.linkConflict) {
            setNotice('The agenda link was changed on another phone again. '
              + 'Choose which link to keep under Family sync.', 'error');
          } else if (result?.status === 'ok') {
            setNotice('This phone’s link is now the family link.');
          } else if (result?.status === 'signed-out') {
            setNotice('This phone isn’t signed in to the family account, '
              + 'so the link will sync after sign-in.', 'error');
          } else {
            setNotice('Family sync couldn’t finish. This phone’s link '
              + 'will sync later.', 'error');
          }
          renderUnlessTyping();
        }).catch(() => {});
      }
      if (action === 'open-review') {
        const { plan, steps } = currentReviewSteps();
        if (!plan.eligible || !steps.length) return;
        const record = currentRecord();
        if (record?.reviewedAt) {
          reviewStepIndex = 0;
        } else {
          // Resume at the first unmarked day, or past the days when
          // they are all marked (left at notes/finale).
          const marked = new Set(record?.daysReviewed || []);
          const firstOpen = steps.findIndex((step) => step.kind === 'day'
            && !marked.has(step.dayId));
          reviewStepIndex = firstOpen === -1
            ? Math.min(steps.findIndex((step) => step.kind !== 'day'), steps.length - 1)
            : firstOpen;
          if (reviewStepIndex < 0) reviewStepIndex = 0;
        }
        tab = 'review';
        setNotice('');
        render();
        root.scrollIntoView({ block: 'start' });
      }
      if (action === 'review-back') {
        if (reviewStepIndex > 0) reviewStepIndex -= 1;
        else tab = 'week';
        render();
        root.scrollIntoView({ block: 'start' });
      }
      if (action === 'review-leave') {
        tab = 'week';
        render();
        root.scrollIntoView({ block: 'start' });
      }
      if (action === 'dismiss-success') {
        showReviewSuccess = false;
        if (reviewSuccessTimer) clearTimeout(reviewSuccessTimer);
        reviewSuccessTimer = null;
        render();
      }
      if (action === 'review-advance') {
        const { plan, steps } = currentReviewSteps();
        // No Done against stale/unavailable content, ever: the flow
        // only advances while the loaded agenda supports this review.
        if (!plan.eligible || !steps.length) return;
        const index = Math.min(reviewStepIndex, steps.length - 1);
        const step = steps[index];
        let record = reviews[plan.monday]
          || emptyReviewRecord(plan.monday, outcome?.currentWeek?.label || '');
        if (step.kind === 'day') record = withDayReviewed(record, step.dayId);
        if (step.kind === 'source') {
          WEEKDAYS.forEach((day) => { record = withDayReviewed(record, day.id); });
        }
        const isLast = index === steps.length - 1;
        if (isLast) {
          record = completeReviewRecord(record, {
            nowIso: new Date().toISOString(),
            contentState: plan.contentState,
            recordedBy: settings.role || 'unset',
            weekLabel: outcome?.currentWeek?.label || '',
            contentFingerprint: contentFingerprintFor(outcome),
          });
        }
        reviews = { ...reviews, [plan.monday]: record };
        const saved = persistReviews();
        // Partial marks and Done queue for Family sync (local flag
        // only while sync is off — no network call either way here).
        familySync?.noteReviewChanged(plan.monday);
        if (isLast) {
          tab = 'week';
          reviewStepIndex = 0;
          if (!saved) {
            setNotice('The review could not be saved on this device.', 'error');
          }
          showReviewSuccess = true;
          render();
          root.scrollIntoView({ block: 'start' });
          if (reviewSuccessTimer) clearTimeout(reviewSuccessTimer);
          reviewSuccessTimer = setTimeout(() => {
            showReviewSuccess = false;
            reviewSuccessTimer = null;
            render();
          }, 2600);
        } else {
          if (!saved) setNotice('That mark could not be saved on this device.', 'error');
          reviewStepIndex = index + 1;
          render();
          root.scrollIntoView({ block: 'start' });
        }
        // Push partial progress / Done when sync is on. The success
        // card never claims parents can see it yet — the review card
        // shows "Waiting to sync" until this lands.
        queueFamilySync();
      }
      if (action === 'select-day') {
        selectedDay = button.dataset.lsaDay;
        render();
      }
      if (action === 'toggle-notes') {
        const key = button.dataset.lsaNoteKey;
        if (expandedNotes.has(key)) expandedNotes.delete(key);
        else expandedNotes.add(key);
        render();
      }
      if (action === 'history-open') {
        historyIndex = Number(button.dataset.lsaIndex);
        selectedDay = 'monday';
        render();
        root.scrollIntoView({ block: 'start' });
      }
      if (action === 'history-list') { historyIndex = null; render(); }
      if (action === 'refresh') { setNotice(''); loadAgenda(); }
      if (action === 'import-agenda') {
        document.getElementById('lsa-import-file')?.click();
      }
      if (action === 'toggle-class') {
        const option = currentOption(button.dataset.lsaKey);
        if (option) saveChoice(option.key, { selected: !option.selected });
        render();
      }
      if (action === 'save-link') {
        const input = document.getElementById('lsa-source-url');
        const result = validateSourceUrl(input?.value);
        if (!result.ok) {
          setNotice(result.message, 'error');
          render();
          return;
        }
        settings = { ...settings, sourceUrl: result.url };
        const saved = persist();
        familySync?.noteLinkChanged(result.url);
        queueFamilySync({ announce: true });
        setNotice(saved ? 'Agenda link saved on this device. Loading the agenda…'
          : 'The link could not be saved on this device, but the agenda will load for now.',
        saved ? 'info' : 'error');
        loadAgenda().then(() => {
          if (agendaLoaded(outcome) && outcome.origin === 'import' && outcome.fromCache) {
            // Superseded: the download finished, but an import landed
            // while it ran and is the newer saved copy — kept, honestly.
            setNotice(outcome.superseded
              ? 'The link is saved. Showing the imported agenda saved on this '
                + 'device — it is newer than the download that just finished'
                + (options().length
                  ? '. Choose Levi’s classes below.'
                  : ', exactly as written in My week.')
              : 'The link is saved, but the agenda couldn’t be downloaded into '
                + 'the app. Showing the imported agenda saved on this device'
                + (options().length
                  ? ' — choose Levi’s classes below.'
                  : ', exactly as written in My week.')
                + (useDownloadRecovery() ? ' Download, then import below to update it.' : ''),
            outcome.superseded ? 'info' : 'error');
          } else if (agendaLoaded(outcome) && options().length) {
            setNotice('Agenda loaded. Choose Levi’s classes below.');
          } else if (agendaLoaded(outcome)) {
            setNotice('Agenda loaded, but no class headings could be read. '
              + 'Its content is kept in My week, exactly as written.');
          } else if (sourceMismatch()) {
            setNotice('The link is saved, but the agenda couldn’t be downloaded into the app. '
              + 'Classes from the previous link are not shown.'
              + (useDownloadRecovery()
                ? ' Download, then import below.'
                : ' “Open school agenda” still works.'), 'error');
          } else if (outcome?.status === 'unavailable' || !outcome) {
            setNotice('The link is saved, but the agenda couldn’t be downloaded into the app.'
              + (useDownloadRecovery()
                ? ' Download, then import below.'
                : ' “Open school agenda” still works.'), 'error');
          } else {
            setNotice('The link is saved and the agenda loaded, but its classes could not be read. '
              + '“Open school agenda” still works.', 'error');
          }
          render();
        });
        render();
      }
      if (action === 'remove-link') {
        settings = { ...settings, sourceUrl: '' };
        // An imported agenda is not the link's, so it stays.
        if (outcome?.origin !== 'import') outcome = null;
        historyIndex = null;
        persist();
        familySync?.noteLinkChanged('');
        setNotice(outcome?.origin === 'import'
          ? 'Agenda link removed from this device. The imported agenda and class choices are kept.'
          : 'Agenda link removed from this device. Class choices are kept.');
        render();
        queueFamilySync({ announce: true });
        loadCachedImport();
      }
    });

    root.addEventListener('change', (event) => {
      if (event.target.id === 'lsa-import-file') {
        const file = event.target.files?.[0];
        event.target.value = '';
        handleImport(file);
        return;
      }
      const input = event.target.closest('[data-lsa-teacher]');
      if (!input) return;
      saveChoice(input.dataset.lsaKey, { teacher: input.value.trim() });
      render();
    });

    document.addEventListener('keydown', (event) => {
      if (!guidanceOpen) return;
      if (event.key === 'Escape') dismissGuidance();
      if (event.key === 'Tab') {
        event.preventDefault();
        root.querySelector('[data-lsa-action="guidance-done"]')?.focus({ preventScroll: true });
      }
    });

    window.addEventListener('storage', (event) => {
      if (event.key === FAMILY_SYNC_KEY) {
        familySync?.reload();
        renderUnlessTyping();
        return;
      }
      if (event.key === REVIEWS_KEY) {
        reviews = parseReviews(event.newValue);
        render();
        queueFamilySync();
        return;
      }
      if (event.key === GUIDANCE_KEY) {
        guidanceSeen = event.newValue === '1';
        return;
      }
      if (event.key !== SETTINGS_KEY) return;
      const previousSource = settings.sourceUrl;
      settings = parseSettings(event.newValue);
      if (settings.sourceUrl !== previousSource) {
        // The loaded outcome belongs to the old link; never keep showing
        // or configuring its classes under the new one. If a fetch for the
        // old link is still in flight, loadAgenda discards its result and
        // loads this source instead (maybeLoad below is then a no-op).
        // An imported agenda belongs to no link, so it stays.
        if (outcome?.origin !== 'import') outcome = null;
        historyIndex = null;
        render();
        maybeLoad();
        return;
      }
      render();
      queueFamilySync();
    });

    function maybeLoad() {
      if (window.location.hash !== '#/levi-school-agenda') {
        if (guidanceOpen) {
          guidanceOpen = false;
          guidanceReturnAction = '';
          render();
        }
        return;
      }
      if (!guidanceSeen && !guidanceOpen) openGuidance();
      // Spec §4: fetch on open. The first entry and every return to the
      // route refresh; the engine falls back to cache if that fails.
      // With no link, a saved import is shown instead.
      if (settings.sourceUrl && !loading) {
        loadAgenda();
      } else if (!settings.sourceUrl) {
        loadCachedImport();
      }
      // Phase 4B: reconcile Family sync on LSA open (no-op, and no
      // network call, while sync is off). If it adopts a family link,
      // setLocalLink loads that agenda; the load above may fetch the
      // old link first and loadAgenda discards its stale result.
      queueFamilySync();
    }
    window.addEventListener('hashchange', maybeLoad);
    // Coming back online reconciles too, so an offline Done pushes
    // without waiting for the next LSA open.
    window.addEventListener('online', () => queueFamilySync());

    render();
    maybeLoad();
  }

  const api = {
    SETTINGS_KEY,
    GUIDANCE_KEY,
    FAMILY_SYNC_KEY,
    PERIODS,
    WEEKDAYS,
    defaultSettings,
    normalizeSettings,
    parseSettings,
    validateSourceUrl,
    isSharePointDownloadLink,
    downloadUrlFor,
    NATIVE_HTTP_TIMEOUT_MS,
    nativeDataToArrayBuffer,
    createNativeFetch,
    formatSavedAt,
    classKey,
    splitSubjectHeading,
    classOptions,
    usableSubjects,
    agendaLoaded,
    withClassChoice,
    localIsoDate,
    addDaysIso,
    weekdayIdForDate,
    formatWeekRange,
    weekDays,
    weekClasses,
    unnamedSubjects,
    pastWeeks,
    todayState,
    agendaState,
    weekHighlights,
    subjectVisual,
    REVIEWS_KEY,
    targetMondayFor,
    normalizeReviewRecord,
    parseReviews,
    emptyReviewRecord,
    withDayReviewed,
    completeReviewRecord,
    reviewProgress,
    reviewPlan,
    preambleBlocks,
    reviewSteps,
    contentFingerprintFor,
  };
  if (typeof window !== 'undefined') {
    window.LandoLSAApp = api;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
