(() => {
  // LSA — Levi's School Agenda, Phase 2 shell + Settings.
  //
  // Parent/setup-facing configuration on top of the Phase 1 engine
  // (window.LandoLSA): the agenda source link and which parsed classes are
  // Levi's (with teacher label and optional period), persisted locally on
  // this device only. The link is user-entered configuration — it is never
  // hardcoded here or anywhere in this repo (spec §4/§8). Class selection
  // defaults to everything chosen and anything turned off stays listed in
  // Settings with a visible count, so a subject never silently disappears
  // (spec §6); agenda views arrive in a later phase.

  const SETTINGS_KEY = 'lando-world:levi-school-agenda:settings:v1';
  const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

  // ---------------------------------------------------------- settings --

  function defaultSettings() {
    return { version: 1, sourceUrl: '', classes: {} };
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

  // The pasted link is stored as-is (it is what "Open the original" opens).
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
  // (verified against the real document in Phase 1), so derive the fetch
  // URL from the stored link and leave every other host untouched (a direct
  // .docx link already is the file).
  function downloadUrlFor(sourceUrl) {
    let url;
    try {
      url = new URL(sourceUrl);
    } catch {
      return sourceUrl;
    }
    const host = url.hostname.toLowerCase();
    const isSharePoint = host.endsWith('.sharepoint.com') || host === 'sharepoint.com'
      || host.endsWith('.onedrive.live.com') || host === 'onedrive.live.com'
      || host === '1drv.ms';
    if (isSharePoint && !url.searchParams.has('download')) {
      url.searchParams.set('download', '1');
    }
    return url.toString();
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

  // ---------------------------------------------------------------- UI --

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatFetchedAt(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const day = date.toLocaleDateString(undefined, { weekday: 'short' });
    const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${day} ${time}`;
  }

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
    let tab = 'agenda';
    let outcome = null;
    let loading = false;
    let notice = '';
    let noticeKind = 'info';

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

    function subjects() {
      return usableSubjects(outcome);
    }

    function sourceMismatch() {
      return Boolean(outcome && outcome.sourceMatches === false);
    }

    function options() {
      return classOptions(subjects(), settings);
    }

    async function loadAgenda() {
      if (!settings.sourceUrl || loading || !engine) return;
      loading = true;
      render();
      try {
        // The configured source can change while a fetch is in flight
        // (another tab, link removed). A result is only ever kept for the
        // exact source it was requested from: if that no longer matches
        // the configured source when it settles, discard it and load the
        // newly configured source instead. Callers awaiting loadAgenda
        // therefore always see the outcome for the current source.
        while (settings.sourceUrl) {
          const requestedSource = settings.sourceUrl;
          let result = null;
          try {
            result = await engine.fetchAgenda({ sourceUrl: downloadUrlFor(requestedSource) });
          } catch {
            result = null;
          }
          if (settings.sourceUrl !== requestedSource) {
            outcome = null;
            continue;
          }
          outcome = result;
          break;
        }
        if (!settings.sourceUrl) outcome = null;
      } finally {
        loading = false;
        render();
      }
    }

    function statusLines() {
      const lines = [];
      if (!settings.sourceUrl) {
        return {
          title: 'Not set up yet',
          lines: ['A parent adds the school agenda link in Settings. '
            + 'Then LSA loads the current week and Levi’s classes can be chosen.'],
        };
      }
      if (loading) return { title: 'Loading the agenda…', lines: [] };
      if (!outcome) {
        return { title: 'Agenda not loaded yet', lines: ['Tap Refresh agenda to load it.'] };
      }
      if (outcome.status === 'unavailable') {
        return {
          title: 'The agenda could not be loaded',
          lines: [
            outcome.error?.message || 'Check the agenda link in Settings, then try again.',
            'Ask Mom or Dad to check the agenda link if it keeps failing.',
          ],
        };
      }
      if (sourceMismatch()) {
        return {
          title: 'The agenda could not be loaded',
          lines: [
            outcome.error?.message || 'Check the agenda link in Settings, then try again.',
            'The agenda saved on this device came from a different link, so it is not '
              + 'shown here and its classes cannot be chosen. Ask Mom or Dad to check '
              + 'the agenda link if it keeps failing.',
          ],
        };
      }
      const week = outcome.currentWeek;
      const title = week?.label || 'Agenda loaded';
      if (outcome.fromCache) {
        lines.push(`Couldn’t refresh, so this is the last agenda saved on this device`
          + `${outcome.fetchedAt ? `, fetched ${formatFetchedAt(outcome.fetchedAt)}` : ''}.`);
      } else if (outcome.fetchedAt) {
        lines.push(`Agenda fetched ${formatFetchedAt(outcome.fetchedAt)}.`);
      }
      if (week && engine) {
        const assessment = engine.assessWeek(week, engine.targetMondayFor(new Date()));
        if (assessment.state === 'stale') {
          lines.push('This agenda hasn’t been updated for next week yet.');
        } else if (assessment.state === 'unknown-dates') {
          lines.push('The week’s dates could not be read, so check the original if this looks old.');
        }
      }
      if (outcome.status === 'source-order' || !subjects().length) {
        lines.push('The agenda loaded, but its classes could not be read from the document format. '
          + 'The original document is still one tap away.');
      } else {
        const opts = options();
        const chosen = opts.filter((option) => option.selected).length;
        lines.push(`${opts.length} ${opts.length === 1 ? 'class' : 'classes'} found · `
          + `${chosen} chosen for Levi.`);
        if (chosen < opts.length) {
          lines.push(`${opts.length - chosen} turned off in Settings — `
            + 'they stay listed there and can be turned back on.');
        }
      }
      return { title, lines };
    }

    function agendaHtml() {
      const status = statusLines();
      const buttons = [];
      if (!settings.sourceUrl) {
        buttons.push('<button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="open-settings">Go to Settings</button>');
      } else {
        buttons.push(`<button type="button" class="lsa_btn lsa_btn--primary" data-lsa-action="refresh"${loading ? ' disabled' : ''}>${loading ? 'Loading…' : 'Refresh agenda'}</button>`);
        buttons.push(`<a class="lsa_btn" href="${escapeHtml(settings.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open the original</a>`);
      }
      return `
        <section class="lsa_card lsa_hero" aria-labelledby="lsa-status-title">
          <p class="lsa_eyebrow">This week’s agenda</p>
          <h2 class="lsa_hero_title" id="lsa-status-title">${escapeHtml(status.title)}</h2>
          ${status.lines.map((line) => `<p class="lsa_dim">${escapeHtml(line)}</p>`).join('')}
          <div class="lsa_actions">${buttons.join('')}</div>
        </section>
        <section class="lsa_card">
          <h2 class="lsa_card_title">Coming next</h2>
          <p class="lsa_dim">My week, Today, and the guided Sunday review arrive in the next phase.
            This phase sets up the agenda link and Levi’s classes.</p>
        </section>`;
    }

    function classCardHtml(option) {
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

    function settingsHtml() {
      const opts = options();
      const chosen = opts.filter((option) => option.selected).length;
      let classesBody;
      if (!settings.sourceUrl) {
        classesBody = '<p class="lsa_dim">Save the agenda link above and load the agenda to choose Levi’s classes.</p>';
      } else if (loading) {
        classesBody = '<p class="lsa_dim">Loading the agenda…</p>';
      } else if (sourceMismatch()) {
        classesBody = '<p class="lsa_dim">Classes are not shown because the agenda saved '
          + 'on this device came from a different link. Load the agenda from the link '
          + 'above first — classes from another agenda are never used for setup.</p>';
      } else if (!opts.length) {
        classesBody = '<p class="lsa_dim">No classes could be read yet. Refresh the agenda, '
          + 'or check the link above. The original document is still one tap away from the Agenda tab.</p>';
      } else {
        classesBody = `
          <p class="lsa_dim">${chosen} of ${opts.length} ${opts.length === 1 ? 'class' : 'classes'} chosen for Levi.`
          + `${chosen < opts.length ? ` ${opts.length - chosen} turned off — they stay listed here, never silently gone.` : ''}</p>
          <div class="lsa_classes">${opts.map(classCardHtml).join('')}</div>`;
      }
      return `
        <section class="lsa_card" aria-labelledby="lsa-link-title">
          <h2 class="lsa_card_title" id="lsa-link-title">Agenda link</h2>
          <p class="lsa_dim">Parent setup. Paste the school agenda link from the bulletin.
            It is saved only on this device — never in the app itself.</p>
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
        <section class="lsa_card" aria-labelledby="lsa-classes-title">
          <h2 class="lsa_card_title" id="lsa-classes-title">Levi’s classes</h2>
          <p class="lsa_dim">Choose the classes that are Levi’s, with each teacher and period.
            Everything starts chosen, so nothing disappears by accident.</p>
          ${classesBody}
        </section>`;
    }

    function render() {
      const active = document.activeElement;
      const focusedId = active?.id;
      const focusedKey = active?.dataset?.lsaKey;
      const focusedTeacher = active?.hasAttribute?.('data-lsa-teacher');
      const focusedAction = active?.dataset?.lsaAction;
      const focusedPeriod = active?.dataset?.lsaPeriod;
      root.innerHTML = `
        <div class="lsa_shell">
          <header class="lsa_topbar">
            <img class="lsa_topbar_icon" src="icons/levi-school-agenda.png" alt="" aria-hidden="true">
            <h1 class="lsa_title">Levi’s School Agenda</h1>
            <button type="button" class="lsa_gear" data-lsa-action="open-settings" aria-label="Settings" title="Settings">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path></svg>
            </button>
          </header>
          ${notice ? `<p class="lsa_notice lsa_notice--${noticeKind}" role="status">${escapeHtml(notice)}</p>` : ''}
          <main class="lsa_main">${tab === 'settings' ? settingsHtml() : agendaHtml()}</main>
          <nav class="lsa_pillnav" aria-label="Levi’s School Agenda">
            <button type="button" class="lsa_pill${tab === 'agenda' ? ' is-active' : ''}" data-lsa-action="tab-agenda" aria-current="${tab === 'agenda' ? 'page' : 'false'}">Agenda</button>
            <button type="button" class="lsa_pill${tab === 'settings' ? ' is-active' : ''}" data-lsa-action="tab-settings" aria-current="${tab === 'settings' ? 'page' : 'false'}">Settings</button>
          </nav>
        </div>`;
      if (focusedId === 'lsa-source-url') {
        const input = document.getElementById('lsa-source-url');
        input?.focus({ preventScroll: true });
      } else if (focusedTeacher && focusedKey) {
        root.querySelector(`[data-lsa-teacher][data-lsa-key="${CSS.escape(focusedKey)}"]`)
          ?.focus({ preventScroll: true });
      } else if (focusedPeriod !== undefined && focusedKey) {
        root.querySelector(`[data-lsa-period="${focusedPeriod}"][data-lsa-key="${CSS.escape(focusedKey)}"]`)
          ?.focus({ preventScroll: true });
      } else if (focusedAction === 'toggle-class' && focusedKey) {
        root.querySelector(`[data-lsa-action="toggle-class"][data-lsa-key="${CSS.escape(focusedKey)}"]`)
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
      if (action === 'tab-agenda') { tab = 'agenda'; setNotice(''); render(); }
      if (action === 'tab-settings' || action === 'open-settings') { tab = 'settings'; render(); }
      if (action === 'refresh') { setNotice(''); loadAgenda(); }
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
        setNotice(saved ? 'Agenda link saved on this device. Loading the agenda…'
          : 'The link could not be saved on this device, but the agenda will load for now.',
        saved ? 'info' : 'error');
        loadAgenda().then(() => {
          if (agendaLoaded(outcome)) {
            setNotice('Agenda loaded. Choose Levi’s classes below.');
          } else if (sourceMismatch()) {
            setNotice('The link is saved, but the agenda could not be loaded from it. '
              + 'Classes from the previous link are not shown. Check the link and try again.', 'error');
          } else if (outcome?.status === 'unavailable' || !outcome) {
            setNotice('The link is saved, but the agenda could not be loaded. Check the link and try again.', 'error');
          } else {
            setNotice('The link is saved and the agenda loaded, but its classes could not be read. '
              + 'Check the link and try again.', 'error');
          }
          render();
        });
        render();
      }
      if (action === 'remove-link') {
        settings = { ...settings, sourceUrl: '' };
        outcome = null;
        persist();
        setNotice('Agenda link removed from this device. Class choices are kept.');
        render();
      }
    });

    root.addEventListener('change', (event) => {
      const input = event.target.closest('[data-lsa-teacher]');
      if (!input) return;
      saveChoice(input.dataset.lsaKey, { teacher: input.value.trim() });
      render();
    });

    window.addEventListener('storage', (event) => {
      if (event.key !== SETTINGS_KEY) return;
      const previousSource = settings.sourceUrl;
      settings = parseSettings(event.newValue);
      if (settings.sourceUrl !== previousSource) {
        // The loaded outcome belongs to the old link; never keep showing
        // or configuring its classes under the new one. If a fetch for the
        // old link is still in flight, loadAgenda discards its result and
        // loads this source instead (maybeLoad below is then a no-op).
        outcome = null;
        render();
        maybeLoad();
        return;
      }
      render();
    });

    function maybeLoad() {
      if (window.location.hash !== '#/levi-school-agenda') return;
      // Spec §4: fetch on open. The first entry and every return to the
      // route refresh; the engine falls back to cache if that fails.
      if (settings.sourceUrl && !loading) {
        loadAgenda();
      }
    }
    window.addEventListener('hashchange', maybeLoad);

    render();
    maybeLoad();
  }

  const api = {
    SETTINGS_KEY,
    PERIODS,
    defaultSettings,
    normalizeSettings,
    parseSettings,
    validateSourceUrl,
    downloadUrlFor,
    classKey,
    splitSubjectHeading,
    classOptions,
    usableSubjects,
    agendaLoaded,
    withClassChoice,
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
