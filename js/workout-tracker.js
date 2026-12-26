(() => {
  // LWWT — Lando's World Workout Tracker. A vanilla-JS port of the validated
  // `space:workout-tracker` prototype: templates, rotation and progression
  // logic are carried over from the prototype's program.ts / actions.ts.
  // The key keeps its original name (renaming it would orphan every
  // stored workout); the version inside the value is the marker.
  // Version 1 logged two-implement exercises as the combined total
  // (70 = two 35s); version 2 logs one implement (35). Loading or
  // importing a version 1 value halves those loads exactly once and
  // rewrites it as version 2 in the same single write, so a reload
  // can never halve twice. An older build reading version 2 data
  // sees an unsupported version and blocks editing instead of
  // misreading per-implement loads as totals.
  const STORAGE_KEY = 'lando-world:workout-tracker:v1';
  const STORAGE_VERSION = 2;
  // The TPC Garage is the single bike list (Chief, 2026-12-26): LWWT
  // reads it from TPC's own storage key on this device — same-origin
  // localStorage, no sync, no second list to keep in step. A ride
  // session stores the garage bike's id as `bikeId` (not `bikeTag`,
  // which is the Bike 1 FTP/MAP progression tag); TPC sums the tagged
  // sessions' distances into each bike's miles.
  const TPC_STORAGE_KEY = 'lando-world:tire-pressure-calculator:v1';
  const TOTAL_LOAD_VERSION = 1;

  const TEMPLATES_LIST = ['A', 'B', 'C', 'Bike1', 'Bike2', 'FreeRide'];
  const PLACES = ['gym', 'home', 'trainer', 'outdoors'];
  const BIKE_TAGS = ['FTP1', 'FTP2', 'MAP1', 'MAP2', 'HM'];
  const PROGRESSION_TAGS = ['FTP1', 'FTP2', 'MAP1', 'MAP2'];
  // Multi-select (Chief, 2026-12-18): any combination, stored in this
  // spectrum order as one comma-joined string ("Solid, Steady") in the
  // existing feeling field — no schema change, and old single-value
  // entries parse as a one-item selection. All seven joined is 53
  // chars, inside the 60-char validation. Unknown/legacy tokens are
  // preserved after the known ones rather than silently dropped on
  // edit. Canonicalizing can expand a tight legacy value past 60
  // chars (commas gain spaces), so an edit that leaves the selection
  // unchanged keeps the original string byte-for-byte — an unrelated
  // notes edit must never be blocked by a feeling it didn't touch.
  // Only a changed selection canonicalizes, and if that exceeds 60
  // chars save validation rejects it plainly, draft intact.
  const FEELINGS = ['Strong', 'Solid', 'Steady', 'Flat', 'Tired legs', 'Sore', 'Cooked'];

  function feelingTokens(value) {
    if (typeof value !== 'string') return [];
    return [...new Set(value.split(',').map((part) => part.trim()).filter(Boolean))];
  }

  function canonicalFeeling(value) {
    const tokens = feelingTokens(value);
    return [
      ...FEELINGS.filter((f) => tokens.includes(f)),
      ...tokens.filter((t) => !FEELINGS.includes(t)),
    ].join(', ');
  }

  function toggleFeeling(value, feeling) {
    if (!FEELINGS.includes(feeling)) return canonicalFeeling(value);
    const tokens = feelingTokens(value);
    const next = tokens.includes(feeling)
      ? tokens.filter((t) => t !== feeling)
      : [...tokens, feeling];
    return canonicalFeeling(next.join(', '));
  }

  // The feeling to store for a draft. Editing a saved session whose
  // selection is unchanged (same tokens, any order/spacing — including
  // toggling an option on and back off) preserves the original stored
  // string exactly; anything else canonicalizes.
  function feelingForSave(d) {
    if (d.sessionId != null && typeof d.originalFeeling === 'string') {
      const current = feelingTokens(d.feeling);
      const original = feelingTokens(d.originalFeeling);
      if (current.length === original.length && current.every((t) => original.includes(t))) {
        return d.originalFeeling;
      }
    }
    return canonicalFeeling(d.feeling);
  }

  const ROTATION = ['A', 'Bike1', 'B', 'Bike2', 'C'];
  const MAIN_LIFTS = [
    'Double kettlebell front squat',
    'Double kettlebell deadlift',
    'Barbell back squat',
    'Barbell deadlift',
    'Barbell bench press',
    'Barbell overhead press',
    'Goblet squat',
    'Kettlebell deadlift',
  ];

  // Logging conventions (Chief, 2026-12-23, reversing 2026-12-21):
  // record the number printed on one implement — two 35s log as 35,
  // never 35+35 in your head mid-workout. The app does the arithmetic:
  // volume multiplies by the implements in hand and, for per-side
  // reps, by both sides. Unilateral exercises log reps PER SIDE, one
  // logged set = both sides done (the weaker side's reps when they
  // differ). Gorilla row is single-implement per-side: one bell moves
  // per rep, so volume doubles for the two sides only.
  const TWO_IMPLEMENT_EXERCISES = new Set([
    'Double kettlebell front squat',
    'Double kettlebell Romanian deadlift',
    'Double kettlebell deadlift',
    'RDL row',
    'Curl to press',
    'Dumbbell bench press',
    'Dumbbell overhead press',
    'Incline dumbbell press',
    'Dumbbell floor press',
    'Bent-over dumbbell row',
    "Farmer's carry",
  ]);
  const PER_SIDE_EXERCISES = new Set([
    'Suitcase carry',
    'Single-leg calf raise',
    'Angled dumbbell press',
    'Gorilla row',
    'One-arm dumbbell row',
    'Cable Pallof press',
    'Band Pallof press',
    'Bulgarian split squat',
    'Weighted step-up',
    'Walking lunges',
    'Reverse lunges',
  ]);
  const TWO_IMPLEMENT_PER_SIDE_EXERCISES = new Set([
    'Bulgarian split squat',
    'Weighted step-up',
    'Walking lunges',
    'Reverse lunges',
  ]);
  const isTwoImplement = (name) => TWO_IMPLEMENT_EXERCISES.has(name) || TWO_IMPLEMENT_PER_SIDE_EXERCISES.has(name);
  const isPerSide = (name) => PER_SIDE_EXERCISES.has(name);
  // Volume = logged load x reps x implements x sides: two-implement
  // bilateral x2, two-implement per-side x4, single per-side x2,
  // everything else x1. Halving a version 1 total and doubling its
  // multiplier leaves every session's volume exactly as it was.
  const volumeMultiplier = (name) => (isTwoImplement(name) ? 2 : 1) * (isPerSide(name) ? 2 : 1);
  const conventionHint = (name) => {
    if (TWO_IMPLEMENT_EXERCISES.has(name)) return 'Log lb each — 35 means two 35s.';
    if (TWO_IMPLEMENT_PER_SIDE_EXERCISES.has(name)) return 'Log lb each, both dumbbells — reps per side.';
    if (isPerSide(name)) return 'Reps per side — one set = both sides done.';
    return null;
  };

  // Rest timer: ONE duration for every set (Chief, 2026-12-18), chosen
  // in Settings and kept on this device. Default 1:30 — the old
  // accessory duration, so no rest gets longer than it was.
  const REST_SECONDS_KEY = 'lando-world:workout-tracker:rest-seconds:v1';
  const REST_SECOND_OPTIONS = [30, 45, 60, 75, 90, 105, 120, 150, 180];
  const DEFAULT_REST_SECONDS = 90;
  const fmtRestSeconds = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  const isBikeTemplate = (id) => id === 'Bike1' || id === 'Bike2';
  const isFreeRide = (id) => id === 'FreeRide';
  const isRideTemplate = (id) => isBikeTemplate(id) || id === 'FreeRide';
  const isStrengthTemplate = (id) => id === 'A' || id === 'B' || id === 'C';

  // The garage bikes a ride can be tagged with: active only (retired
  // bikes keep their miles in TPC but are never picked for a new ride).
  // Read defensively — a missing/corrupt TPC store, or a bike row that
  // does not look like a bike, simply means no picker choices and the
  // ride saves untagged; LWWT never blocks on TPC's data. Only the
  // fields the picker needs are kept.
  function garageActiveBikes(storage) {
    let raw = null;
    try {
      const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
      raw = store ? store.getItem(TPC_STORAGE_KEY) : null;
    } catch {
      return [];
    }
    if (!raw) return [];
    let value;
    try { value = JSON.parse(raw); } catch { return []; }
    if (!value || !Array.isArray(value.bikes)) return [];
    return value.bikes
      .filter((b) => b && Number.isInteger(b.id) && b.id >= 1
        && typeof b.name === 'string' && b.name.trim().length > 0
        && b.retired !== true)
      .map((b) => ({ id: b.id, name: b.name }));
  }

  // Every garage bike by id (retired included), for naming the bike an
  // edited ride is already tagged with. Same defensive read.
  function garageBikeName(bikeId, storage) {
    if (bikeId == null) return null;
    let raw = null;
    try {
      const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
      raw = store ? store.getItem(TPC_STORAGE_KEY) : null;
    } catch {
      return null;
    }
    if (!raw) return null;
    let value;
    try { value = JSON.parse(raw); } catch { return null; }
    if (!value || !Array.isArray(value.bikes)) return null;
    const bike = value.bikes.find((b) => b && b.id === bikeId && typeof b.name === 'string');
    return bike ? bike.name : null;
  }

  // The bike a new ride starts tagged with: the one on the most recent
  // tagged ride, so the usual case is zero taps. Derived from the
  // sessions themselves — no separate last-used preference to drift.
  // If that bike has since been retired or removed it is not in the
  // active list, so the scan continues to the most recent tag that
  // still is; no active tagged ride at all means untagged (null),
  // never a guess at the first bike in the garage.
  function defaultBikeId(sessions, activeBikes) {
    const activeIds = new Set((activeBikes || []).map((b) => b.id));
    if (activeIds.size === 0) return null;
    const newestFirst = [...(sessions || [])]
      .filter((s) => isRideTemplate(s.template) && s.bikeId != null)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
    const hit = newestFirst.find((s) => activeIds.has(s.bikeId));
    return hit ? hit.bikeId : null;
  }

  // Cool-down stretch block (Chief, 2026-12-23): the same six
  // stretches appended to every Day A/B/C logger — not a separate
  // rotation workout, so "what's next" and session counts never move.
  // Cuff-safe by construction: no overhead hanging, no forced
  // cross-body shoulder stretch, no direct ab work. Each stretch is
  // a fixed 30-second hold (per side where sides is 2), timed
  // independently of the user's rest-timer setting. Cool-down is
  // stored on the session as its own optional `cooldown` array —
  // never as exercises/sets — so sets, volume, Progress and the
  // export set count cannot see it. The field is omitted entirely
  // when nothing was checked off (and when editing a pre-cool-down
  // session without touching it), so old sessions render and
  // round-trip exactly as before.
  const COOLDOWN_SECONDS = 30;
  const COOLDOWN_STRETCHES = [
    { name: 'Standing quad stretch', sides: 2, cue: 'Heel to glute, knees together, stand tall — hold a wall for balance.' },
    { name: 'Half-kneeling hip flexor', sides: 2, cue: 'Half-kneel, tuck your tailbone, shift forward until the front of the hip stretches.' },
    { name: 'Standing hamstring', sides: 2, cue: 'Heel on the floor ahead, toes up, hinge from the hips with a flat back.' },
    { name: 'Figure-4 glute', sides: 2, cue: 'Ankle over the opposite knee, sit back slowly until the glute stretches.' },
    { name: 'Wall calf', sides: 2, cue: 'Hands on the wall, back heel down, lean in until the calf stretches.' },
    { name: 'Gentle chest opener', sides: 1, cue: 'Hands clasped behind your back, gently lift and open the chest — no forcing the shoulders.' },
  ];

  // The logger's cool-down rows: always the six current stretches,
  // checked from a stored session's cooldown by name when editing.
  // A pre-cool-down session (no field) starts all-unchecked — an
  // edit never invents completed stretches.
  function cooldownDraft(stored) {
    const doneByName = new Map((Array.isArray(stored) ? stored : []).map((c) => [c.name, c.done === true]));
    return COOLDOWN_STRETCHES.map((s) => ({ ...s, seconds: COOLDOWN_SECONDS, done: doneByName.get(s.name) === true }));
  }

  // What a draft stores, or null to omit the field: nothing checked
  // on a session that never had a cool-down record stays absent.
  // Once a record exists (something checked, or the edited session
  // already carried one) the full six rows store explicitly, so
  // unchecking everything is itself recorded (0/6), not erased.
  function cooldownToStore(d) {
    if (!isStrengthTemplate(d.template) || !Array.isArray(d.cooldown) || d.cooldown.length === 0) return null;
    if (!d.cooldownWasStored && !d.cooldown.some((c) => c.done)) return null;
    return d.cooldown.map((c) => ({ name: c.name, seconds: c.seconds, sides: c.sides, done: c.done === true }));
  }

  // { done, total } for History detail, or null when the session
  // carries no cool-down record (every pre-cool-down session).
  function cooldownSummary(s) {
    if (!s || !Array.isArray(s.cooldown) || s.cooldown.length === 0) return null;
    return { done: s.cooldown.filter((c) => c.done === true).length, total: s.cooldown.length };
  }

  // Kettlebell-forward home program (Chief, 2026-12-21): Day A/B keep
  // the heavy squat/hinge/single-leg spine, Day C is a KB circuit.
  // No direct ab work, no Pallof/incline/pulldown (no anchor or bar at
  // home), nothing ballistic, pressing slow and neutral-grip. The
  // gym/home slots carry the same exercise now — the program is
  // home-only; the place toggle still records where it happened.
  // `rx` is the exercise's own prescription from the program doc;
  // main lifts follow the phase scheme instead.
  const TEMPLATES = [
    {
      id: 'A',
      title: 'Squat + Push',
      focus: 'Front squat main lift, hinge accessory, press, row, carry, calves',
      exercises: [
        { slot: 'Squat — main lift', role: 'main', gym: 'Double kettlebell front squat', home: 'Double kettlebell front squat', note: '35s racked at shoulders — progress with pauses/tempo' },
        { slot: 'Hinge accessory', role: 'accessory', gym: 'Double kettlebell Romanian deadlift', home: 'Double kettlebell Romanian deadlift', rx: { sets: 3, reps: 9, label: '3 × 8–10', rpeLabel: 'RPE 7–8' } },
        { slot: 'Press', role: 'accessory', gym: 'Dumbbell bench press', home: 'Dumbbell bench press', note: 'Neutral grip, elbows ~45°, slow — floor press if bench bothers shoulders', rx: { sets: 3, reps: 9, label: '3 × 8–10', rpeLabel: 'RPE 7–8' } },
        { slot: 'Row', role: 'accessory', gym: 'One-arm dumbbell row', home: 'One-arm dumbbell row', note: 'Bench-supported', rx: { sets: 3, reps: 9, label: '3 × 8–10 / side', rpeLabel: 'RPE 7–8' } },
        { slot: 'Carry', role: 'carry', gym: 'Suitcase carry', home: 'Suitcase carry', note: '35 lb KB, walk tall, no leaning', rx: { sets: 3, reps: null, label: '3 × 40 m / side', rpeLabel: 'Walk tall' } },
        { slot: 'Calves', role: 'accessory', gym: 'Single-leg calf raise', home: 'Single-leg calf raise', note: 'On a step, slow 3-second lower', rx: { sets: 2, reps: 11, label: '2 × 10–12 / side', rpeLabel: 'RPE 7–8' } },
      ],
    },
    {
      id: 'B',
      title: 'Hinge + Single-Leg',
      focus: 'Deadlift main lift, single-leg strength, angled press, row, hamstrings, carry',
      exercises: [
        { slot: 'Deadlift — main lift', role: 'main', gym: 'Double kettlebell deadlift', home: 'Double kettlebell deadlift', note: 'Slow eccentrics — deficit on a step when it gets easy' },
        { slot: 'Single-leg', role: 'accessory', gym: 'Bulgarian split squat', home: 'Bulgarian split squat', note: 'Rear foot on bench, 25s building to 40s', rx: { sets: 3, reps: 7, label: '3 × 6–8 / side', rpeLabel: 'RPE 7–8' } },
        { slot: 'Press', role: 'accessory', gym: 'Angled dumbbell press', home: 'Angled dumbbell press', note: 'Half-kneeling, press up and forward ~45°, never straight overhead — slow', rx: { sets: 3, reps: 9, label: '3 × 8–10 / side', rpeLabel: 'RPE 7–8' } },
        { slot: 'Row', role: 'accessory', gym: 'Gorilla row', home: 'Gorilla row', note: 'KBs on the floor, hinge, row alternating', rx: { sets: 3, reps: 9, label: '3 × 8–10 / side', rpeLabel: 'RPE 7–8' } },
        { slot: 'Hamstrings', role: 'nordic', gym: 'Nordic curl (eccentric)', home: 'Nordic curl (eccentric)', note: 'Lower 3–5 sec, catch, push back up — or towel slider leg curls', rx: { sets: 2, reps: 5, label: '2 × 4–6 · 3–5 sec lower', rpeLabel: 'Control' } },
        { slot: 'Carry', role: 'carry', gym: "Farmer's carry", home: "Farmer's carry", note: '35 lb KBs or 40 lb DBs', rx: { sets: 3, reps: null, label: '3 × 40 m', rpeLabel: 'Walk tall' } },
      ],
    },
    {
      id: 'C',
      title: 'Kettlebell Circuit',
      focus: '3–4 rounds, station to station, 90 seconds between rounds — form over speed',
      exercises: [
        { slot: 'Circuit', role: 'circuit', gym: 'Kettlebell swing', home: 'Kettlebell swing', note: '35 lb — hips do the work, arms are hooks', rx: { sets: 3, reps: 11, label: '3–4 rounds × 10–12', rpeLabel: 'Form over speed' } },
        { slot: 'Circuit', role: 'circuit', gym: 'Dead-stop goblet squat', home: 'Dead-stop goblet squat', note: 'KB by the horns, set it down every rep, pick it up slow', rx: { sets: 3, reps: 9, label: '3–4 rounds × 8–10', rpeLabel: 'Form over speed' } },
        { slot: 'Circuit', role: 'circuit', gym: 'RDL row', home: 'RDL row', note: 'Hinge, row, stand — double KB', rx: { sets: 3, reps: 11, label: '3–4 rounds × 10–12', rpeLabel: 'Form over speed' } },
        { slot: 'Circuit', role: 'circuit', gym: 'Curl to press', home: 'Curl to press', note: '10 lb DBs, slow press — the press sets the weight', rx: { sets: 3, reps: 9, label: '3–4 rounds × 8–10', rpeLabel: 'Slow press' } },
        { slot: 'Circuit', role: 'circuit', gym: 'Weighted step-up', home: 'Weighted step-up', note: 'Bench or sturdy step, dumbbells in hand', rx: { sets: 3, reps: 6, label: '3–4 rounds × 6 / side', rpeLabel: 'Form over speed' } },
      ],
    },
  ];

  function templateById(id) {
    return TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
  }

  function templateHeading(id) {
    if (id === 'Bike1') return 'Bike 1 — Intervals';
    if (id === 'Bike2') return 'Bike 2 — Endurance';
    if (id === 'FreeRide') return 'Free Ride';
    return `Day ${id} — ${templateById(id).title}`;
  }

  function templateShortName(id) {
    if (id === 'Bike1') return 'Bike 1';
    if (id === 'Bike2') return 'Bike 2';
    if (id === 'FreeRide') return 'Free Ride';
    return `Day ${id}`;
  }

  function phaseForWeek(week) {
    if (week <= 3) return { name: 'Foundation', short: 'Phase 1 · Foundation', mainPrescription: '3 × 8–10 @ RPE 6–7' };
    if (week === 4) return { name: 'Deload', short: 'Deload', mainPrescription: '~60% load, half the sets' };
    if (week <= 7) return { name: 'Max Strength', short: 'Phase 2 · Max Strength', mainPrescription: '4 × 4–6 @ RPE 7–8.5' };
    if (week === 8) return { name: 'Deload', short: 'Deload', mainPrescription: '~60% load, half the sets' };
    if (week <= 11) return { name: 'Strength + Power', short: 'Phase 3 · Strength + Power', mainPrescription: '3 × 3–5 @ RPE 8, power work first' };
    return { name: 'Transition', short: 'Transition', mainPrescription: 'Keep loads, cut volume in half' };
  }

  function prescriptionFor(role, week, templateId, exerciseName = '', templateExercise = null) {
    const phase = phaseForWeek(week).name;
    const isDeload = phase === 'Deload';
    if (role === 'main') {
      if (phase === 'Foundation') return { sets: 3, reps: 8, label: '3 × 8–10', rpeLabel: 'RPE 6–7' };
      if (isDeload) return { sets: 2, reps: 8, label: '2 × 8 · ~60% load', rpeLabel: 'Easy' };
      if (phase === 'Max Strength') return { sets: 4, reps: 5, label: '4 × 4–6', rpeLabel: 'RPE 7–8.5' };
      if (phase === 'Strength + Power') return { sets: 3, reps: 4, label: '3 × 3–5', rpeLabel: 'RPE 8' };
      return { sets: 2, reps: 5, label: '2 × 5 · keep loads', rpeLabel: 'RPE 7–8' };
    }
    // Every non-main slot carries its program prescription on the
    // template. Deload weeks halve the sets (Day C: 2 easy rounds);
    // Phase 3 trims accessories to 2 sets. Circuit rounds stay 3.
    const rx = templateExercise?.rx;
    if (rx) {
      if (isDeload) return { ...rx, sets: 2, label: role === 'circuit' ? rx.label.replace('3–4 rounds', '2 easy rounds') : rx.label.replace(/^\d+/, '2'), rpeLabel: 'Easy' };
      if (phase === 'Strength + Power' && role === 'accessory' && rx.sets > 2) {
        return { ...rx, sets: 2, label: rx.label.replace(/^\d+/, '2') };
      }
      return { ...rx };
    }
    if (isDeload) return { sets: 2, reps: 8, label: '2 × 8 · ~60% load', rpeLabel: 'Easy' };
    if (phase === 'Strength + Power') return { sets: 2, reps: 9, label: '2 × 8–10', rpeLabel: 'RPE 7–8' };
    return { sets: 3, reps: 10, label: '3 × 8–12', rpeLabel: 'RPE 7–8' };
  }

  const WARMUP = '5 min easy spin or brisk walk · leg swings · walking lunges · hip openers · 10 band pull-aparts · 10 glute bridges · 10 bodyweight squats · 2–3 ramp-up sets before the first heavy lift.';

  const bike1KindOf = (tag) => (tag.startsWith('FTP') ? 'FTP' : 'MAP');
  const bike1StepOf = (tag) => (tag.endsWith('2') ? 2 : 1);
  const bike1WorkoutName = (tag) => `${bike1KindOf(tag)} Progression ${bike1StepOf(tag)}`;
  function bike1WorkoutTitle(tag) {
    const step = bike1StepOf(tag);
    if (bike1KindOf(tag) === 'FTP') return `FTP Progression ${step}: 5 × ${step === 1 ? 6 : 7}`;
    return `MAP Progression ${step}: 2 Sets ${step === 1 ? 8 : 11} × 30/15`;
  }
  const bike1Heading = (tag) => `Bike 1 — ${bike1WorkoutTitle(tag)}`;
  const HALF_MONTY_HEADING = 'Bike 1 — Half Monty (test)';
  const parseBike1Tag = (tag) => (PROGRESSION_TAGS.includes(tag) ? tag : null);
  const parseBikeTag = (tag) => (tag === 'HM' ? 'HM' : parseBike1Tag(tag));

  function halfMontyBlocks() {
    return [
      { name: 'Warm-up', slot: 'Warm-up', sets: 1, minutes: 10, minutesStep: 1, watts: null, label: '10 min easy · Target 140–165 W' },
      { name: 'Ramp', slot: 'Ramp test', sets: 1, minutes: 15, minutesStep: 1, watts: null, label: 'Ramp — follow the Wahoo workout; it sets every step' },
      { name: 'Cool-down', slot: 'Cool-down', sets: 1, minutes: 10, minutesStep: 1, watts: null, label: '10 min easy' },
    ];
  }

  function bike1Blocks(tag) {
    const step = bike1StepOf(tag);
    if (bike1KindOf(tag) === 'FTP') {
      const mins = step === 1 ? 6 : 7;
      const recovery = step === 1 ? 4 : 3;
      return [
        { name: 'Warm-up', slot: 'Warm-up', sets: 1, minutes: 10, minutesStep: 1, watts: null, label: '10 min easy · Target 140–165 W' },
        { name: 'Intervals', slot: 'Main set', sets: 5, minutes: mins, minutesStep: 1, watts: 250, label: `5 × ${mins} min @ 250 W · Target 245–255 W · ${recovery} min easy spin between intervals` },
        { name: 'Cool-down', slot: 'Cool-down', sets: 1, minutes: 10, minutesStep: 1, watts: null, label: '10 min easy' },
      ];
    }
    const reps = step === 1 ? 8 : 11;
    const blockMinutes = step === 1 ? 6 : 8;
    const mapLabel = `30 s hard at MAP / 15 s easy, ×${reps} · 4 min easy spin between sets · At MAP — Wahoo sets the target`;
    return [
      { name: 'Warm-up', slot: 'Warm-up', sets: 1, minutes: 8, minutesStep: 1, watts: null, label: '8 min easy' },
      { name: `Set 1 — ${reps} × 30/15`, slot: 'Main set', sets: 1, minutes: blockMinutes, minutesStep: 1, watts: null, label: mapLabel },
      { name: `Set 2 — ${reps} × 30/15`, slot: 'Main set', sets: 1, minutes: blockMinutes, minutesStep: 1, watts: null, label: mapLabel },
      { name: 'Cool-down', slot: 'Cool-down', sets: 1, minutes: 6, minutesStep: 1, watts: null, label: '6 min easy' },
    ];
  }

  function freeRideBlocks() {
    return [
      { name: 'Free ride', slot: 'Free ride', sets: 1, minutes: 60, minutesStep: 5, watts: null, label: 'Unstructured — ride how you feel, log the time' },
    ];
  }

  function bike2Minutes(week) {
    const phase = phaseForWeek(week).name;
    if (phase === 'Foundation') return 60;
    if (phase === 'Deload') return 45;
    if (phase === 'Max Strength') return 75;
    if (phase === 'Strength + Power') return 90;
    return 60;
  }

  function bikeBlocksFor(id, week, bikeTag) {
    if (id === 'Bike1') {
      if (bikeTag === 'HM') return halfMontyBlocks();
      return bike1Blocks(bikeTag || 'FTP1');
    }
    const mins = bike2Minutes(week);
    return [
      { name: 'Steady endurance', slot: 'Endurance', sets: 1, minutes: mins, minutesStep: 5, watts: null, label: `${mins} min steady · Target 140–190 W · RPE 3–4` },
    ];
  }

  // Total seconds a Bike 1 variant runs on the Wahoo clock, warm-up through
  // cool-down. A FIT import whose timer time covers at least 95% of this
  // total means Wahoo ran the whole workout, so its sets can be pre-ticked.
  function bike1PlannedWahooSeconds(tag) {
    switch (tag) {
      case 'FTP1':
        // 10 warm-up + 5 × 6 work + 4 × 4 recoveries + 10 cool-down = 66 min
        return 3960;
      case 'FTP2':
        // 10 warm-up + 5 × 7 work + 4 × 3 recoveries + 10 cool-down = 67 min
        return 4020;
      case 'MAP1':
        // 8 warm-up + 6 set + 4 spin + 6 set + 6 cool-down = 30 min
        return 1800;
      case 'MAP2':
        // 8 warm-up + 8.25 set + 4 spin + 8.25 set + 6 cool-down = 34.5 min.
        // Each set is 11 × 30/15 = 8 min 15 s on the Wahoo clock, even
        // though the template records the block as 8 minutes for logging.
        return 2070;
      case 'HM':
        // 10 warm-up + 15 ramp + 10 cool-down = 35 min
        return 2100;
      default:
        return null;
    }
  }

  const exerciseNameFor = (ex, place) => (place === 'gym' ? ex.gym : ex.home);

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function prettyDate(iso) {
    const d = new Date(`${iso}T00:00:00`);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  const ILLUSTRATIONS = {
    "Barbell back squat": "barbell-back-squat.webp",
    "Goblet squat": "goblet-squat.webp",
    "Barbell Romanian deadlift": "barbell-romanian-deadlift.webp",
    "Kettlebell Romanian deadlift": "kettlebell-romanian-deadlift.webp",
    "Barbell bench press": "barbell-bench-press.webp",
    "Dumbbell bench press": "dumbbell-bench-press.webp",
    "One-arm dumbbell row": "one-arm-dumbbell-row.webp",
    "Cable Pallof press": "cable-pallof-press.webp",
    "Band Pallof press": "band-pallof-press.webp",
    "Standing calf raise": "standing-calf-raise.webp",
    "Barbell deadlift": "barbell-deadlift.webp",
    "Kettlebell deadlift": "kettlebell-deadlift.webp",
    "Bulgarian split squat": "bulgarian-split-squat.webp",
    "Barbell overhead press": "barbell-overhead-press.webp",
    "Dumbbell overhead press": "dumbbell-overhead-press.webp",
    "Lat pulldown": "lat-pulldown.webp",
    "Band pulldown": "band-pulldown.webp",
    "Farmer's carry": "farmers-carry.webp",
    "Kettlebell swing": "kettlebell-swing.webp",
    "Weighted step-up": "weighted-step-up.webp",
    "Walking lunges": "walking-lunges.webp",
    "Reverse lunges": "reverse-lunges.webp",
    "Incline dumbbell press": "incline-dumbbell-press.webp",
    "Dumbbell floor press": "dumbbell-floor-press.webp",
    "Chest-supported row": "chest-supported-row.webp",
    "Bent-over dumbbell row": "bent-over-dumbbell-row.webp",
    "Nordic curl (eccentric)": "nordic-curl.webp",
    "Core circuit — dead bug / side plank / suitcase carry": "core-circuit-dead-bug.webp",
    "Double kettlebell front squat": "double-kettlebell-front-squat.webp",
    "Double kettlebell Romanian deadlift": "double-kettlebell-romanian-deadlift.webp",
    "Suitcase carry": "suitcase-carry.webp",
    "Single-leg calf raise": "single-leg-calf-raise.webp",
    "Double kettlebell deadlift": "double-kettlebell-deadlift.webp",
    "Angled dumbbell press": "angled-dumbbell-press.webp",
    "Gorilla row": "gorilla-row.webp",
    "Dead-stop goblet squat": "dead-stop-goblet-squat.webp",
    "RDL row": "rdl-row.webp",
    "Curl to press": "curl-to-press.webp",
    "Standing quad stretch": "standing-quad-stretch.webp",
    "Half-kneeling hip flexor": "half-kneeling-hip-flexor.webp",
    "Standing hamstring": "standing-hamstring.webp",
    "Figure-4 glute": "figure-4-glute.webp",
    "Wall calf": "wall-calf.webp",
    "Gentle chest opener": "gentle-chest-opener.webp"
  };
  const MOTION_GUIDES = {
    "Barbell back squat": {
      "split": 0.5,
      "imgW": 1001,
      "imgH": 2581
    },
    "Goblet squat": {
      "split": 0.4954,
      "imgW": 518,
      "imgH": 2596
    },
    "Barbell Romanian deadlift": {
      "split": 0.4954,
      "imgW": 771,
      "imgH": 2584
    },
    "Kettlebell Romanian deadlift": {
      "split": 0.4954,
      "imgW": 601,
      "imgH": 2605
    },
    "Barbell bench press": {
      "split": 0.4949,
      "imgW": 966,
      "imgH": 2355
    },
    "Dumbbell bench press": {
      "split": 0.4944,
      "imgW": 896,
      "imgH": 2125
    },
    "One-arm dumbbell row": {
      "split": 0.4947,
      "imgW": 888,
      "imgH": 2261
    },
    "Cable Pallof press": {
      "split": 0.4954,
      "imgW": 963,
      "imgH": 2586
    },
    "Band Pallof press": {
      "split": 0.4954,
      "imgW": 901,
      "imgH": 2584
    },
    "Standing calf raise": {
      "split": 0.4953,
      "imgW": 522,
      "imgH": 2580
    },
    "Barbell deadlift": {
      "split": 0.4954,
      "imgW": 810,
      "imgH": 2586
    },
    "Kettlebell deadlift": {
      "split": 0.4954,
      "imgW": 600,
      "imgH": 2584
    },
    "Bulgarian split squat": {
      "split": 0.4953,
      "imgW": 816,
      "imgH": 2572
    },
    "Barbell overhead press": {
      "split": 0.5,
      "imgW": 963,
      "imgH": 2601
    },
    "Dumbbell overhead press": {
      "split": 0.4954,
      "imgW": 695,
      "imgH": 2613
    },
    "Lat pulldown": {
      "split": 0.4954,
      "imgW": 798,
      "imgH": 2607
    },
    "Band pulldown": {
      "split": 0.4954,
      "imgW": 568,
      "imgH": 2613
    },
    "Farmer's carry": {
      "split": 0.494,
      "imgW": 1024,
      "imgH": 1536
    },
    "Kettlebell swing": {
      "split": 0.4953,
      "imgW": 742,
      "imgH": 2563
    },
    "Weighted step-up": {
      "split": 0.4954,
      "imgW": 627,
      "imgH": 2588
    },
    "Walking lunges": {
      "split": 0.4953,
      "imgW": 769,
      "imgH": 2578
    },
    "Reverse lunges": {
      "split": 0.4953,
      "imgW": 769,
      "imgH": 2578
    },
    "Incline dumbbell press": {
      "split": 0.4949,
      "imgW": 901,
      "imgH": 2355
    },
    "Dumbbell floor press": {
      "split": 0.4938,
      "imgW": 972,
      "imgH": 1921
    },
    "Chest-supported row": {
      "split": 0.4934,
      "imgW": 923,
      "imgH": 1814
    },
    "Bent-over dumbbell row": {
      "split": 0.4949,
      "imgW": 646,
      "imgH": 2343
    },
    "Nordic curl (eccentric)": {
      "split": 0.4947,
      "imgW": 1200,
      "imgH": 2100
    },
    "Double kettlebell front squat": {
      "cues": [
        "35s racked at your shoulders, elbows tucked, brace hard",
        "Sit down between your heels, torso tall, knees over toes",
        "Drive the floor away — progress with pauses and slow lowering"
      ],
      "mistake": "Letting the bells pull you forward and rounding over"
    },
    "Double kettlebell Romanian deadlift": {
      "cues": [
        "Soft knees, push your hips back like closing a door",
        "Bells slide down your thighs, lats tight, back flat",
        "Stop when hips stop moving back, then stand tall"
      ],
      "mistake": "Squatting it down or rounding the lower back"
    },
    "Suitcase carry": {
      "cues": [
        "One 35 lb bell, stand tall and level — no leaning away",
        "Ribs stacked over hips, free arm quiet at your side",
        "Walk the full distance, then switch sides"
      ],
      "mistake": "Leaning or shrugging toward the bell"
    },
    "Single-leg calf raise": {
      "cues": [
        "Ball of one foot on a step, full stretch at the bottom",
        "Rise straight up, pause at the top",
        "Slow 3-second lower on every rep, then switch sides"
      ],
      "mistake": "Bouncing out of the bottom stretch"
    },
    "Double kettlebell deadlift": {
      "cues": [
        "Bells between your feet, hinge down and grip hard, big brace",
        "Drive through the floor, hips and chest rising together",
        "Lower slowly — stand on a step for a deficit when it gets easy"
      ],
      "mistake": "Squatting the bells up instead of hinging"
    },
    "Angled dumbbell press": {
      "cues": [
        "Half-kneeling, dumbbell at shoulder height, neutral grip",
        "Press up and forward at about 45° — never straight overhead",
        "Slow both ways, ribs down, glute of the kneeling leg on"
      ],
      "mistake": "Pressing straight up or arching your back to finish"
    },
    "Gorilla row": {
      "cues": [
        "Bells on the floor, hinge with a flat back, brace hard",
        "Row one bell to your hip while the other stays planted",
        "Alternate sides without twisting or standing up"
      ],
      "mistake": "Rotating your torso to heave each bell up"
    },
    "Dead-stop goblet squat": {
      "cues": [
        "Hold the bell by the horns tight to your chest",
        "Squat down and set the bell on the floor every rep",
        "Pick it up slow and stand — no clean, shoulders stay quiet"
      ],
      "mistake": "Bouncing out of the bottom instead of a dead stop"
    },
    "RDL row": {
      "cues": [
        "Hinge with soft knees, bells sliding down your thighs",
        "Row both bells to your lower ribs at the bottom",
        "Stand tall to finish each rep"
      ],
      "mistake": "Rounding your back or standing up through the row"
    },
    "Curl to press": {
      "cues": [
        "10 lb dumbbells — the press sets the weight",
        "Curl with control, then press slowly, neutral grip",
        "Lower the same way: press down first, then uncurl"
      ],
      "mistake": "Swinging the curl or rushing the press"
    },
    "Core circuit — dead bug / side plank / suitcase carry": {
      "split": 0.5025,
      "imgW": 1200,
      "imgH": 1214
    },
    "Double kettlebell front squat": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Double kettlebell Romanian deadlift": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Suitcase carry": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Single-leg calf raise": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Double kettlebell deadlift": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Angled dumbbell press": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Gorilla row": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Dead-stop goblet squat": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "RDL row": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Curl to press": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Standing quad stretch": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Half-kneeling hip flexor": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Standing hamstring": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Figure-4 glute": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Wall calf": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    },
    "Gentle chest opener": {
      "split": 0.4954,
      "imgW": 640,
      "imgH": 2560
    }
  };
  const DEMOS = {
    "Barbell back squat": {
      "cues": [
        "Bar on upper back, brace hard before you unrack",
        "Sit down between your heels, knees tracking over toes",
        "Drive the floor away, chest and hips rising together"
      ],
      "mistake": "Letting the knees cave in on the way up"
    },
    "Goblet squat": {
      "cues": [
        "Hold the weight tight to your chest, elbows under it",
        "Sit down between your heels to full depth",
        "Keep the weight close — it acts as a counterbalance"
      ],
      "mistake": "Letting the weight drift away from your chest and rounding over"
    },
    "Barbell Romanian deadlift": {
      "cues": [
        "Soft knees, push your hips back like closing a door",
        "Bar slides down your thighs, lats tight",
        "Stop when hips stop moving back, then stand tall"
      ],
      "mistake": "Squatting it down or rounding the lower back"
    },
    "Kettlebell Romanian deadlift": {
      "cues": [
        "Weight between your feet, hinge with soft knees",
        "Push hips back, shins near vertical",
        "Squeeze glutes to stand — don't lift with your back"
      ],
      "mistake": "Turning it into a squat with big knee bend"
    },
    "Barbell bench press": {
      "cues": [
        "Shoulder blades pinched into the bench, feet planted",
        "Lower the bar to mid-chest with control",
        "Press up and slightly back toward the rack"
      ],
      "mistake": "Bouncing the bar off your chest"
    },
    "Dumbbell bench press": {
      "cues": [
        "Shoulder blades set, dumbbells over your chest",
        "Lower until upper arms are about parallel to the floor",
        "Press up without clanking the weights together"
      ],
      "mistake": "Letting the dumbbells drift out wide at the bottom"
    },
    "Barbell deadlift": {
      "cues": [
        "Bar over mid-foot, lats tight, big brace",
        "Push the floor away — hips and chest rise together",
        "Lock out tall, glutes squeezed, bar close throughout"
      ],
      "mistake": "Jerking the bar up with a rounded back"
    },
    "Kettlebell deadlift": {
      "cues": [
        "Bell between your heels, hinge down and grip hard",
        "Drive through the floor and stand tall",
        "Plank at the top — ribs down, glutes on"
      ],
      "mistake": "Squatting the bell up instead of hinging"
    },
    "Barbell overhead press": {
      "cues": [
        "Glutes squeezed, ribs down before you press",
        "Move your head around the bar, not the bar around you",
        "Finish with biceps by your ears, bar over mid-foot"
      ],
      "mistake": "Leaning back and turning it into a standing bench press"
    },
    "Dumbbell overhead press": {
      "cues": [
        "Stand tall, glutes on, weights at shoulder height",
        "Press straight up, forearms vertical",
        "Lower with control to ear level each rep"
      ],
      "mistake": "Shrugging the weights up with loose, flared ribs"
    },
    "One-arm dumbbell row": {
      "cues": [
        "Free hand/knee on the bench, back flat like a table",
        "Pull the weight to your hip, not your chest",
        "Lower slowly until your shoulder blade stretches"
      ],
      "mistake": "Twisting your torso to heave the weight up"
    },
    "Bent-over dumbbell row": {
      "cues": [
        "Hinge to about 45°, brace like a deadlift start",
        "Pull both weights to your lower ribs",
        "Squeeze shoulder blades, lower under control"
      ],
      "mistake": "Standing up through the rep to use momentum"
    },
    "Chest-supported row": {
      "cues": [
        "Chest glued to the pad for the whole set",
        "Pull to your lower ribs, elbows close",
        "Full stretch at the bottom without lifting your chest"
      ],
      "mistake": "Peeling your chest off the pad to finish reps"
    },
    "Lat pulldown": {
      "cues": [
        "Chest tall, slight lean back from the hips",
        "Drive elbows down to your ribs",
        "Control the bar all the way back up to a stretch"
      ],
      "mistake": "Yanking the bar behind your neck with momentum"
    },
    "Band pulldown": {
      "cues": [
        "Anchor high, half-kneel or stand tall and brace",
        "Drive elbows down to your ribs like a pulldown",
        "Keep tension on the band the whole way up"
      ],
      "mistake": "Letting the band snap your arms back up"
    },
    "Cable Pallof press": {
      "cues": [
        "Stand side-on to the cable, feet hip-width, ribs down",
        "Press straight out from your chest, arms long",
        "Don't let the cable rotate you — that's the whole exercise"
      ],
      "mistake": "Standing too far away so the weight pulls you sideways"
    },
    "Band Pallof press": {
      "cues": [
        "Anchor the band at chest height, stand side-on",
        "Press straight out, exhale as you extend",
        "Hips and shoulders stay square the whole set"
      ],
      "mistake": "Rotating toward the anchor as you press"
    },
    "Standing calf raise": {
      "cues": [
        "Full stretch at the bottom, pause there",
        "Rise straight up onto the balls of your feet",
        "Slow 3-second lower on every rep"
      ],
      "mistake": "Bouncing out of the bottom stretch"
    },
    "Bulgarian split squat": {
      "cues": [
        "Rear foot up on a bench, most weight on the front leg",
        "Drop straight down, front knee tracking over toes",
        "Drive through the whole front foot to stand"
      ],
      "mistake": "Pushing off the back leg to get up"
    },
    "Nordic curl (eccentric)": {
      "cues": [
        "Knees on padding, ankles anchored, body in one straight line",
        "Lower as slowly as you can — 3 to 5 seconds",
        "Catch yourself, push back up, repeat"
      ],
      "mistake": "Breaking at the hips instead of staying straight"
    },
    "Farmer's carry": {
      "cues": [
        "35 lb kettlebells or 40 lb dumbbells, stand tall",
        "Shoulders down and back, ribs stacked over hips",
        "Short, quick steps — walk like you're late, not leaning"
      ],
      "mistake": "Shrugging the weights up toward your ears"
    },
    "Kettlebell swing": {
      "cues": [
        "Hike the bell back like a football snap",
        "Snap your hips forward — it's a hinge, not a squat",
        "Let the bell float to chest height; arms are just ropes"
      ],
      "mistake": "Lifting the bell with your shoulders or squatting it"
    },
    "Weighted step-up": {
      "cues": [
        "Whole foot on the box, weight in hand",
        "Drive through the top leg only — no push off the floor",
        "Lower slowly, same leg does all the work"
      ],
      "mistake": "Bouncing off the bottom foot to get up"
    },
    "Walking lunges": {
      "cues": [
        "Step long enough that your front shin stays near vertical",
        "Torso tall, drop the back knee toward the floor",
        "Drive through the front heel into the next step"
      ],
      "mistake": "Walking a tightrope — keep feet hip-width apart"
    },
    "Reverse lunges": {
      "cues": [
        "Step back long, front foot flat and planted",
        "Drop straight down, torso tall",
        "Push through the front leg to return to standing"
      ],
      "mistake": "Falling backward instead of controlling the step"
    },
    "Incline dumbbell press": {
      "cues": [
        "Bench at 30–45°, shoulder blades set into it",
        "Lower the weights to upper-chest height",
        "Press up and slightly together"
      ],
      "mistake": "Setting the bench too steep and turning it into a shoulder press"
    },
    "Dumbbell floor press": {
      "cues": [
        "Lie on the floor, knees bent, upper arms resting lightly",
        "Press straight up from a dead stop each rep",
        "Elbows at about 45° from your torso"
      ],
      "mistake": "Slamming your elbows into the floor between reps"
    },
    "Double kettlebell front squat": {
      "cues": [
        "35s racked at your shoulders, elbows tucked, brace hard",
        "Sit down between your heels, torso tall, knees over toes",
        "Drive the floor away — progress with pauses and slow lowering"
      ],
      "mistake": "Letting the bells pull you forward and rounding over"
    },
    "Double kettlebell Romanian deadlift": {
      "cues": [
        "Soft knees, push your hips back like closing a door",
        "Bells slide down your thighs, lats tight, back flat",
        "Stop when hips stop moving back, then stand tall"
      ],
      "mistake": "Squatting it down or rounding the lower back"
    },
    "Suitcase carry": {
      "cues": [
        "One 35 lb bell, stand tall and level — no leaning away",
        "Ribs stacked over hips, free arm quiet at your side",
        "Walk the full distance, then switch sides"
      ],
      "mistake": "Leaning or shrugging toward the bell"
    },
    "Single-leg calf raise": {
      "cues": [
        "Ball of one foot on a step, full stretch at the bottom",
        "Rise straight up, pause at the top",
        "Slow 3-second lower on every rep, then switch sides"
      ],
      "mistake": "Bouncing out of the bottom stretch"
    },
    "Double kettlebell deadlift": {
      "cues": [
        "Bells between your feet, hinge down and grip hard, big brace",
        "Drive through the floor, hips and chest rising together",
        "Lower slowly — stand on a step for a deficit when it gets easy"
      ],
      "mistake": "Squatting the bells up instead of hinging"
    },
    "Angled dumbbell press": {
      "cues": [
        "Half-kneeling, dumbbell at shoulder height, neutral grip",
        "Press up and forward at about 45° — never straight overhead",
        "Slow both ways, ribs down, glute of the kneeling leg on"
      ],
      "mistake": "Pressing straight up or arching your back to finish"
    },
    "Gorilla row": {
      "cues": [
        "Bells on the floor, hinge with a flat back, brace hard",
        "Row one bell to your hip while the other stays planted",
        "Alternate sides without twisting or standing up"
      ],
      "mistake": "Rotating your torso to heave each bell up"
    },
    "Dead-stop goblet squat": {
      "cues": [
        "Hold the bell by the horns tight to your chest",
        "Squat down and set the bell on the floor every rep",
        "Pick it up slow and stand — no clean, shoulders stay quiet"
      ],
      "mistake": "Bouncing out of the bottom instead of a dead stop"
    },
    "RDL row": {
      "cues": [
        "Hinge with soft knees, bells sliding down your thighs",
        "Row both bells to your lower ribs at the bottom",
        "Stand tall to finish each rep"
      ],
      "mistake": "Rounding your back or standing up through the row"
    },
    "Curl to press": {
      "cues": [
        "10 lb dumbbells — the press sets the weight",
        "Curl with control, then press slowly, neutral grip",
        "Lower the same way: press down first, then uncurl"
      ],
      "mistake": "Swinging the curl or rushing the press"
    },
    "Core circuit — dead bug / side plank / suitcase carry": {
      "cues": [
        "Dead bug: low back glued to the floor, exhale as limbs extend",
        "Side plank: straight line from head to heels, hips stacked",
        "Suitcase carry: heavy in one hand, walk tall and level"
      ],
      "mistake": "Rushing the dead bug and letting your back arch off the floor"
    },
    "Standing quad stretch": {
      "cues": [
        "Heel to glute, knees together, stand tall",
        "Hold a wall for balance, hips level",
        "30 seconds a side — gentle pull, no bouncing"
      ],
      "mistake": "Arching your back or letting the knee drift out to the side"
    },
    "Half-kneeling hip flexor": {
      "cues": [
        "Half-kneel, tuck your tailbone under",
        "Shift forward until the front of the kneeling hip stretches",
        "Squeeze the glute of the kneeling leg, torso tall — 30 seconds a side"
      ],
      "mistake": "Arching your lower back instead of tucking and shifting"
    },
    "Standing hamstring": {
      "cues": [
        "Heel on the floor ahead, toes pulled up",
        "Hinge from the hips with a flat back, hands on the standing thigh",
        "Stop when the back of the front thigh stretches — 30 seconds a side"
      ],
      "mistake": "Rounding your back to reach farther"
    },
    "Figure-4 glute": {
      "cues": [
        "Ankle over the opposite knee, shin roughly level",
        "Sit back slowly, hold a wall for balance",
        "Stop when the glute of the crossed leg stretches — 30 seconds a side"
      ],
      "mistake": "Forcing the crossed knee down or rounding over"
    },
    "Wall calf": {
      "cues": [
        "Hands on the wall, staggered stance, back leg straight",
        "Back heel down, lean in until the calf stretches",
        "30 seconds a side, heel glued to the floor"
      ],
      "mistake": "Letting the back heel lift or the back knee bend"
    },
    "Gentle chest opener": {
      "cues": [
        "Hands clasped behind your back",
        "Gently lift and open the chest, shoulders down",
        "30 seconds total — easy stretch, no forcing the shoulders"
      ],
      "mistake": "Forcing the hands up or shrugging the shoulders to your ears"
    }
  };

  /* ---------------- FIT parser (ported from the prototype's fit.ts) ---------------- */

  /**
   * Minimal FIT (Flexible and Interoperable Data Transfer) binary parser,
   * sufficient for Wahoo ELEMNT ride files: it reads the `session` message
   * (global 18) for the ride summary and scans `record` messages (global 20)
   * for GPS positions so the logger can tell a trainer ride (positions barely
   * move) from an outdoor ride.
   *
   * FIT layout: a 12/14-byte header, then a stream of definition and data
   * messages, then a 2-byte CRC. Each data message follows the most recent
   * definition for its local message type. Timestamps are seconds since
   * 1989-12-31 UTC (the FIT epoch).
   *
   * parseFitRide returns a FitRide: { startMs, timerSeconds, distanceKm,
   * avgPower, normalizedPower, avgHr, maxHr, calories, avgCadence,
   * avgSpeedKmh, maxSpeedKmh, gpsSpreadM } — metrics are null when the file
   * carries none; gpsSpreadM is 0 when the file carries no positions at all.
   */

  const FIT_EPOCH_S = 631065600; // 1989-12-31T00:00:00Z in Unix seconds

  const BASE_TYPE_SIZE = {
    0: 1, // enum
    1: 1, // sint8
    2: 1, // uint8
    3: 2, // sint16
    4: 2, // uint16
    5: 4, // sint32
    6: 4, // uint32
    7: 1, // string (byte-wise)
    8: 4, // float32
    9: 8, // float64
    10: 1, // uint8z
    11: 2, // uint16z
    12: 4, // uint32z
    13: 1, // byte
    14: 8, // sint64
    15: 8, // uint64
    16: 8, // uint64z
  };

  // Read one scalar value of the given FIT base type; returns null for the
  // type's invalid sentinel (or an unreadable value).
  function readFitValue(view, offset, baseType, littleEndian) {
    switch (baseType) {
      case 0:
      case 2: {
        const v = view.getUint8(offset);
        return v === 0xff ? null : v;
      }
      case 10: {
        const v = view.getUint8(offset);
        return v === 0 ? null : v;
      }
      case 1: {
        const v = view.getInt8(offset);
        return v === 0x7f ? null : v;
      }
      case 13:
        return view.getUint8(offset);
      case 3: {
        const v = view.getInt16(offset, littleEndian);
        return v === 0x7fff ? null : v;
      }
      case 4: {
        const v = view.getUint16(offset, littleEndian);
        return v === 0xffff ? null : v;
      }
      case 11: {
        const v = view.getUint16(offset, littleEndian);
        return v === 0 ? null : v;
      }
      case 5: {
        const v = view.getInt32(offset, littleEndian);
        return v === 0x7fffffff ? null : v;
      }
      case 6: {
        const v = view.getUint32(offset, littleEndian);
        return v === 0xffffffff ? null : v;
      }
      case 12: {
        const v = view.getUint32(offset, littleEndian);
        return v === 0 ? null : v;
      }
      case 8: {
        const v = view.getFloat32(offset, littleEndian);
        return Number.isFinite(v) ? v : null;
      }
      case 9: {
        const v = view.getFloat64(offset, littleEndian);
        return Number.isFinite(v) ? v : null;
      }
      default:
        return null;
    }
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  const SEMICIRCLE_TO_DEG = 180 / 2 ** 31;

  /**
   * Parses a FIT file's bytes. Throws a plain Error when the bytes are not a
   * FIT file or carry no session message — the caller shows the message and
   * leaves manual entry untouched.
   */
  function parseFitRide(bytes) {
    if (bytes.byteLength < 16) throw new Error('That file is too small to be a FIT ride file.');
    const view = new DataView(bytes);
    const headerSize = view.getUint8(0);
    const signature = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    if ((headerSize !== 12 && headerSize !== 14) || signature !== '.FIT') {
      throw new Error("That doesn't look like a FIT file.");
    }
    const dataSize = view.getUint32(4, true);
    const dataEnd = Math.min(bytes.byteLength, headerSize + dataSize);

    const defs = new Map();
    let offset = headerSize;

    let session = null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let sawPosition = false;

    while (offset < dataEnd) {
      const header = view.getUint8(offset);
      offset += 1;
      const compressed = (header & 0x80) !== 0;
      const isDefinition = !compressed && (header & 0x40) !== 0;
      const hasDevFields = !compressed && (header & 0x20) !== 0;
      const localType = compressed ? (header >> 5) & 0x03 : header & 0x0f;

      if (isDefinition) {
        if (offset + 5 > dataEnd) break;
        const littleEndian = view.getUint8(offset + 1) === 0;
        const globalNum = littleEndian ? view.getUint16(offset + 2, true) : view.getUint16(offset + 2, false);
        const numFields = view.getUint8(offset + 4);
        offset += 5;
        const fields = [];
        let totalSize = 0;
        for (let i = 0; i < numFields; i++) {
          if (offset + 3 > dataEnd) break;
          const num = view.getUint8(offset);
          const size = view.getUint8(offset + 1);
          const baseType = view.getUint8(offset + 2) & 0x1f;
          fields.push({ num, size, baseType });
          totalSize += size;
          offset += 3;
        }
        if (hasDevFields) {
          if (offset >= dataEnd) break;
          const numDev = view.getUint8(offset);
          offset += 1;
          for (let i = 0; i < numDev; i++) {
            if (offset + 3 > dataEnd) break;
            totalSize += view.getUint8(offset + 1);
            offset += 3;
          }
        }
        defs.set(localType, { globalNum, littleEndian, fields, totalSize });
        continue;
      }

      const def = defs.get(localType);
      if (!def) break; // data message with no definition — file is malformed
      if (offset + def.totalSize > dataEnd) break;

      if (def.globalNum === 18 && session == null) {
        const values = {};
        let p = offset;
        for (const f of def.fields) {
          const baseSize = BASE_TYPE_SIZE[f.baseType] ?? 1;
          values[f.num] = f.size >= baseSize ? readFitValue(view, p, f.baseType, def.littleEndian) : null;
          p += f.size;
        }
        session = values;
      } else if (def.globalNum === 20) {
        let p = offset;
        let lat = null;
        let lon = null;
        for (const f of def.fields) {
          if (f.num === 0 || f.num === 1) {
            const v = readFitValue(view, p, f.baseType, def.littleEndian);
            if (f.num === 0) lat = v;
            else lon = v;
          }
          p += f.size;
        }
        if (lat != null && lon != null) {
          const latDeg = lat * SEMICIRCLE_TO_DEG;
          const lonDeg = lon * SEMICIRCLE_TO_DEG;
          if (latDeg >= -90 && latDeg <= 90 && lonDeg >= -180 && lonDeg <= 180) {
            sawPosition = true;
            if (latDeg < minLat) minLat = latDeg;
            if (latDeg > maxLat) maxLat = latDeg;
            if (lonDeg < minLon) minLon = lonDeg;
            if (lonDeg > maxLon) maxLon = lonDeg;
          }
        }
      }
      offset += def.totalSize;
    }

    if (!session) throw new Error('No ride session found in that file.');

    // Session message (global 18) field numbers, per the FIT profile:
    // 2 start_time, 7 total_elapsed_time, 8 total_timer_time, 9 total_distance,
    // 11 total_calories, 14 avg_speed, 15 max_speed, 16 avg_heart_rate,
    // 17 max_heart_rate, 18 avg_cadence, 20 avg_power, 34 normalized_power.
    // Scaled fields are divided by their profile scale: speeds are stored in
    // mm/s, so /1000 gives m/s and ×3.6 more gives the km/h kept here.
    const startRaw = session[2];
    const timerRaw = session[8] ?? session[7];
    if (startRaw == null || timerRaw == null) {
      throw new Error("That file's session is missing its start or duration.");
    }
    const distanceRaw = session[9];
    const hrOrNull = (v) => (v == null || v === 0 ? null : v);
    const speedKmh = (v) => (v == null ? null : (v / 1000) * 3.6);

    let gpsSpreadM = 0;
    if (sawPosition) {
      gpsSpreadM = Math.max(
        haversineM(minLat, minLon, maxLat, maxLon),
        haversineM(minLat, maxLon, maxLat, minLon),
      );
    }

    return {
      startMs: (startRaw + FIT_EPOCH_S) * 1000,
      timerSeconds: timerRaw / 1000,
      distanceKm: distanceRaw == null ? null : distanceRaw / 100000,
      avgPower: hrOrNull(session[20]),
      normalizedPower: hrOrNull(session[34]),
      avgHr: hrOrNull(session[16]),
      maxHr: hrOrNull(session[17]),
      calories: session[11] ?? null,
      avgCadence: hrOrNull(session[18]),
      avgSpeedKmh: speedKmh(session[14]),
      maxSpeedKmh: speedKmh(session[15]),
      gpsSpreadM,
    };
  }

  // YYYY-MM-DD for an instant in the viewer's local timezone.
  function localDateISO(ms) {
    const d = new Date(ms);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  /* ---------------- ride metrics ---------------- */

  // Ride metrics imported from a Wahoo FIT file; any bike session (Free
  // Ride, Bike 1, Bike 2) can carry them (all null = manual entry).
  const RIDE_METRIC_FIELDS = ['distanceKm', 'avgPower', 'normalizedPower', 'avgHr', 'maxHr', 'calories', 'avgCadence', 'avgSpeedKmh', 'maxSpeedKmh'];

  // The metrics a session actually stores: only bike templates may carry
  // them — strength templates store nulls no matter what was handed in
  // (the prototype's rideMetricsToStore). Values that are not finite
  // numbers become null.
  function rideMetricsToStore(template, source) {
    const out = {};
    const ride = isRideTemplate(template);
    for (const field of RIDE_METRIC_FIELDS) {
      const v = ride && source ? source[field] : null;
      out[field] = typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    return out;
  }

  // The metrics object a stored session carries, or null when every field
  // is null (the session was logged by hand).
  function rideMetricsOf(source) {
    if (!source) return null;
    const out = {};
    let any = false;
    for (const field of RIDE_METRIC_FIELDS) {
      const v = source[field];
      out[field] = typeof v === 'number' && Number.isFinite(v) ? v : null;
      if (out[field] != null) any = true;
    }
    return any ? out : null;
  }

  /* ---------------- storage ---------------- */

  function getStorage() {
    try {
      return window.localStorage || null;
    } catch {
      return null;
    }
  }

  const emptyData = () => ({ version: STORAGE_VERSION, sessions: [] });

  // The exact stored string this instance last read or wrote (null = no
  // stored value). Replace-style mutations (import, reset) compare against
  // it so a stale tab cannot silently overwrite workouts saved elsewhere;
  // single-session mutations re-read storage and merge instead (below).
  let knownRaw = null;

  // The stored value itself failing validation is the one protected case
  // (iMT load() pattern): editing is disabled, export still offered.
  function loadState(storage = getStorage()) {
    if (!storage) return { status: 'blocked', data: null };
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return { status: 'blocked', data: null };
    }
    if (raw === null) { knownRaw = null; return { status: 'ok', data: emptyData() }; }
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return { status: 'blocked', data: null };
    }
    if (!isValidStoredValue(value)) return { status: 'blocked', data: null };
    const normalized = sortSessionsDesc(value.sessions.map(normalizeSession));
    if (value.version === TOTAL_LOAD_VERSION) {
      // One-time conversion, persisted in the same single setItem
      // write (setItem never half-writes): either the version 2
      // value lands whole and no reload halves again, or the write
      // is refused, the version 1 raw stays untouched, and the next
      // load converts from it afresh — same result, never a double
      // halving. The converted data is usable either way; any later
      // save writes version 2. Drafts are built only from loaded
      // (already converted) sessions, so an in-progress or edit
      // draft never carries total loads.
      const data = { version: STORAGE_VERSION, sessions: convertTotalLoadSessions(normalized) };
      if (!saveData(data, storage)) knownRaw = raw;
      return { status: 'ok', data };
    }
    knownRaw = raw;
    return { status: 'ok', data: { version: STORAGE_VERSION, sessions: normalized } };
  }

  // Version 1 stored two-implement loads as the combined total;
  // halve exactly those, once, at the version boundary. Everything
  // else — single-implement, per-side, machine, barbell, bike —
  // is already per-implement and passes through untouched.
  function convertTotalLoadSessions(sessions) {
    return sessions.map((s) => ({
      ...s,
      exercises: s.exercises.map((e) => (isTwoImplement(e.name)
        ? { ...e, sets: e.sets.map((st) => ({ ...st, loadLb: st.loadLb == null ? null : st.loadLb / 2 })) }
        : e)),
    }));
  }

  // Single setItem write. Returns false when the write throws — the previous
  // stored value is untouched in that case (setItem never half-writes).
  function saveData(data, storage = getStorage()) {
    if (!storage) return false;
    const serialized = JSON.stringify({ version: STORAGE_VERSION, sessions: data.sessions });
    try {
      storage.setItem(STORAGE_KEY, serialized);
    } catch {
      return false;
    }
    knownRaw = serialized;
    return true;
  }

  function storedRawNow(storage = getStorage()) {
    if (!storage) return undefined;
    try {
      return storage.getItem(STORAGE_KEY);
    } catch {
      return undefined;
    }
  }

  // True when storage has moved on since this instance last read or wrote
  // it — the guard for replace-style mutations (import, reset).
  function replaceIsStale(storage = getStorage()) {
    const raw = storedRawNow(storage);
    return raw !== undefined && raw !== knownRaw;
  }

  // Apply a single-session change to a freshly read session list, so
  // sessions saved by another tab since this instance loaded survive.
  // Upsert returns { sessions, session } (session carries its final id and,
  // for edits, the stored createdAt); an edit whose target no longer exists
  // returns null so the caller can report the conflict. Delete never
  // conflicts: an already-deleted target is the desired end state.
  function planSessionChange(freshSessions, change) {
    if (change.type === 'delete') {
      return { sessions: sortSessionsDesc(freshSessions.filter((s) => s.id !== change.id)) };
    }
    if (change.type === 'upsert') {
      const target = change.session.id >= 1 ? freshSessions.find((s) => s.id === change.session.id) : null;
      if (target) {
        const session = { ...change.session, createdAt: target.createdAt };
        return { sessions: sortSessionsDesc(freshSessions.map((s) => (s.id === target.id ? session : s))), session };
      }
      if (change.mustExist) return null;
      const session = { ...change.session, id: nextSessionId(freshSessions) };
      return { sessions: sortSessionsDesc([...freshSessions, session]), session };
    }
    return null;
  }

  function isValidStoredValue(value) {
    return Boolean(
      value && typeof value === 'object' && !Array.isArray(value)
      && (value.version === STORAGE_VERSION || value.version === TOTAL_LOAD_VERSION)
      && Array.isArray(value.sessions)
      && value.sessions.every((s) => validateSession(s) === null),
    );
  }

  // Keep only the known fields, in stored order (exercises by order, sets by
  // setNumber) so a round trip is byte-stable in meaning.
  function normalizeSession(s) {
    return {
      id: s.id,
      date: s.date,
      template: s.template,
      place: s.place,
      week: s.week,
      phase: s.phase,
      notes: s.notes ?? '',
      feeling: s.feeling ?? '',
      durationMin: s.durationMin ?? null,
      bikeTag: s.template === 'Bike1' ? (s.bikeTag ?? null) : null,
      // Garage bike tag: ride sessions only, omitted entirely when
      // untagged so pre-picker sessions round-trip exactly as before.
      ...(isRideTemplate(s.template) && s.bikeId != null ? { bikeId: s.bikeId } : {}),
      ...rideMetricsToStore(s.template, s),
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : '',
      exercises: [...s.exercises]
        .sort((a, b) => a.order - b.order)
        .map((e) => ({
          name: e.name,
          order: e.order,
          sets: [...e.sets]
            .sort((a, b) => a.setNumber - b.setNumber)
            .map((st) => ({
              setNumber: st.setNumber,
              loadLb: st.loadLb ?? null,
              reps: st.reps ?? null,
              minutes: st.minutes ?? null,
              watts: st.watts ?? null,
              rpe: st.rpe ?? null,
              done: st.done === true,
            })),
        })),
      // Optional cool-down record (strength only, absent on every
      // pre-cool-down session): keep only the known fields so an
      // import/export round trip is stable in meaning.
      ...(isStrengthTemplate(s.template) && Array.isArray(s.cooldown) && s.cooldown.length > 0
        ? { cooldown: s.cooldown.map((c) => ({ name: c.name, seconds: c.seconds, sides: c.sides, done: c.done === true })) }
        : {}),
    };
  }

  function sortSessionsDesc(sessions) {
    return [...sessions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
  }

  /* ---------------- import validation (spec §3.2) ---------------- */

  const isNum = (v, min, max) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max);
  const isIntIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

  function isRealDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  // Returns null when valid, else a human-readable reason.
  function validateSession(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return 'a session is not an object';
    if (!Number.isInteger(s.id) || s.id < 1) return 'a session has an invalid id';
    if (!isRealDate(s.date)) return `session ${s.id} has an invalid date`;
    if (!TEMPLATES_LIST.includes(s.template)) return `session ${s.id} has an invalid template`;
    if (!PLACES.includes(s.place)) return `session ${s.id} has an invalid place`;
    if (!isIntIn(s.week, 1, 12)) return `session ${s.id} has an invalid week`;
    if (typeof s.phase !== 'string' || s.phase.length < 1 || s.phase.length > 60) return `session ${s.id} has an invalid phase`;
    if (s.notes != null && (typeof s.notes !== 'string' || s.notes.length > 2000)) return `session ${s.id} has invalid notes`;
    if (s.feeling != null && (typeof s.feeling !== 'string' || s.feeling.length > 60)) return `session ${s.id} has an invalid feeling`;
    if (!(s.durationMin == null || isIntIn(s.durationMin, 0, 600))) return `session ${s.id} has an invalid duration`;
    const tag = s.bikeTag ?? null;
    if (tag !== null && !BIKE_TAGS.includes(tag)) return `session ${s.id} has an invalid bike tag`;
    if (tag !== null && s.template !== 'Bike1') return `session ${s.id} carries a bike tag on a non-Bike 1 session`;
    // Garage bike id: absent/null on every pre-picker export. Any
    // positive integer is accepted — the bike may have been removed
    // from the garage since; the tag is history, not a live reference
    // LWWT can check (TPC simply has no card to add those miles to).
    if (s.bikeId != null && !(Number.isInteger(s.bikeId) && s.bikeId >= 1)) return `session ${s.id} has an invalid bike id`;
    if (s.bikeId != null && !isRideTemplate(s.template)) return `session ${s.id} carries a bike id on a non-ride session`;
    // Cool-down record: absent/null on every pre-cool-down export.
    // When present it is strength-only, 1–12 explicit stretch rows —
    // seconds are seconds, never reps in disguise.
    if (s.cooldown != null) {
      if (!isStrengthTemplate(s.template)) return `session ${s.id} carries a cool-down on a non-strength session`;
      if (!Array.isArray(s.cooldown) || s.cooldown.length < 1 || s.cooldown.length > 12) return `session ${s.id} has an invalid cool-down`;
      for (const c of s.cooldown) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) return `session ${s.id} has a cool-down stretch that is not an object`;
        if (typeof c.name !== 'string' || c.name.length < 1 || c.name.length > 120) return `session ${s.id} has a cool-down stretch with an invalid name`;
        if (!isIntIn(c.seconds, 1, 600)) return `session ${s.id} has a cool-down stretch with invalid seconds`;
        if (c.sides !== 1 && c.sides !== 2) return `session ${s.id} has a cool-down stretch with invalid sides`;
        if (typeof c.done !== 'boolean') return `session ${s.id} has a cool-down stretch whose done flag is not a boolean`;
      }
    }
    // Ride metrics mirror the prototype's zod limits; absent/null is always
    // fine (exports from before FIT import have none of these fields).
    if (!isNum(s.distanceKm ?? null, 0, 5000)) return `session ${s.id} has an invalid distance`;
    if (!(s.avgPower == null || isIntIn(s.avgPower, 0, 3000))) return `session ${s.id} has an invalid average power`;
    if (!(s.normalizedPower == null || isIntIn(s.normalizedPower, 0, 3000))) return `session ${s.id} has an invalid normalized power`;
    if (!(s.avgHr == null || isIntIn(s.avgHr, 0, 300))) return `session ${s.id} has an invalid average heart rate`;
    if (!(s.maxHr == null || isIntIn(s.maxHr, 0, 300))) return `session ${s.id} has an invalid max heart rate`;
    if (!(s.calories == null || isIntIn(s.calories, 0, 50000))) return `session ${s.id} has invalid calories`;
    if (!(s.avgCadence == null || isIntIn(s.avgCadence, 0, 300))) return `session ${s.id} has an invalid average cadence`;
    if (!isNum(s.avgSpeedKmh ?? null, 0, 300)) return `session ${s.id} has an invalid average speed`;
    if (!isNum(s.maxSpeedKmh ?? null, 0, 300)) return `session ${s.id} has an invalid max speed`;
    if (s.createdAt != null && typeof s.createdAt !== 'string') return `session ${s.id} has an invalid createdAt`;
    if (!Array.isArray(s.exercises) || s.exercises.length < 1 || s.exercises.length > 12) return `session ${s.id} must have 1–12 exercises`;
    const orders = new Set();
    for (const e of s.exercises) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return `session ${s.id} has an exercise that is not an object`;
      if (typeof e.name !== 'string' || e.name.length < 1 || e.name.length > 120) return `session ${s.id} has an exercise with an invalid name`;
      if (!Number.isInteger(e.order) || e.order < 0) return `session ${s.id} has an exercise with an invalid order`;
      if (orders.has(e.order)) return `session ${s.id} repeats exercise order ${e.order}`;
      orders.add(e.order);
      if (!Array.isArray(e.sets) || e.sets.length < 1 || e.sets.length > 12) return `session ${s.id} exercise "${e.name}" must have 1–12 sets`;
      const setNumbers = new Set();
      for (const st of e.sets) {
        if (!st || typeof st !== 'object' || Array.isArray(st)) return `session ${s.id} has a set that is not an object`;
        if (!Number.isInteger(st.setNumber) || st.setNumber < 1) return `session ${s.id} has a set with an invalid setNumber`;
        // Duplicates reject only within this one exercise — every exercise
        // legitimately has its own set 1.
        if (setNumbers.has(st.setNumber)) return `session ${s.id} exercise "${e.name}" repeats set ${st.setNumber}`;
        setNumbers.add(st.setNumber);
        if (!isNum(st.loadLb ?? null, 0, 2000)) return `session ${s.id} has an invalid load`;
        if (!(st.reps == null || isIntIn(st.reps, 0, 999))) return `session ${s.id} has invalid reps`;
        if (!isNum(st.minutes ?? null, 0, 600)) return `session ${s.id} has invalid minutes`;
        if (!isNum(st.watts ?? null, 0, 2000)) return `session ${s.id} has invalid watts`;
        if (!isNum(st.rpe ?? null, 0, 10)) return `session ${s.id} has an invalid RPE`;
        if (typeof st.done !== 'boolean') return `session ${s.id} has a set whose done flag is not a boolean`;
      }
    }
    return null;
  }

  function countSets(sessions) {
    return sessions.reduce((acc, s) => acc + s.exercises.reduce((a, e) => a + e.sets.length, 0), 0);
  }

  // Validates a full export file value. Returns { ok, error?, sessions? }.
  function validateImportValue(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'The file is not a Workout Tracker export.' };
    if (value.version !== STORAGE_VERSION && value.version !== TOTAL_LOAD_VERSION) return { ok: false, error: 'Select a valid Workout Tracker JSON export.' };
    if (!Array.isArray(value.sessions)) return { ok: false, error: 'The export has no sessions list.' };
    const ids = new Set();
    for (const s of value.sessions) {
      const reason = validateSession(s);
      if (reason) return { ok: false, error: `Invalid export: ${reason}.` };
      if (ids.has(s.id)) return { ok: false, error: `Invalid export: duplicate session id ${s.id}.` };
      ids.add(s.id);
    }
    if (value.sessionCount !== value.sessions.length) return { ok: false, error: 'Invalid export: the header session count does not match the sessions in the file.' };
    if (value.setCount !== countSets(value.sessions)) return { ok: false, error: 'Invalid export: the header set count does not match the sets in the file.' };
    const normalized = sortSessionsDesc(value.sessions.map(normalizeSession));
    // A version 1 export carries combined totals: convert on the way
    // in. A version 2 export is already per-implement and must not
    // halve again — the version in the file decides, nothing else.
    return { ok: true, sessions: value.version === TOTAL_LOAD_VERSION ? convertTotalLoadSessions(normalized) : normalized };
  }

  function buildExport(data, exportedAt = new Date().toISOString()) {
    const sessions = sortSessionsDesc(data.sessions);
    return {
      version: STORAGE_VERSION,
      exportedAt,
      sessionCount: sessions.length,
      setCount: countSets(sessions),
      sessions,
    };
  }

  // Import into a store-shaped data object. Never mutates `current` — the
  // caller writes the returned data with saveData and only adopts it when
  // the write succeeds. A rejection is just { ok:false } with a message.
  function prepareImport(current, value, { replace = false } = {}) {
    const check = validateImportValue(value);
    if (!check.ok) return check;
    if (current.sessions.length > 0 && !replace) return { ok: false, needsReplace: true, error: 'This tracker already has sessions. Confirm replace to import over them.' };
    return { ok: true, data: { version: STORAGE_VERSION, sessions: check.sessions } };
  }

  /* ---------------- derivations (ported from the prototype actions) ---------------- */

  function sessionSets(s) {
    return s.exercises.flatMap((e) => e.sets.map((st) => ({ ...st, exerciseName: e.name, exerciseOrder: e.order })));
  }

  // A session's clock time: the explicitly logged duration wins (a
  // Wahoo ride's elapsed time, an FTP session's recoveries included);
  // summed done-set minutes are only the fallback when no duration
  // was logged. Same rule as the History tiles.
  function sessionMinutes(s) {
    if (s.durationMin != null && s.durationMin > 0) return s.durationMin;
    return sessionSets(s).reduce((acc, x) => acc + (x.done ? (x.minutes ?? 0) : 0), 0);
  }

  function sessionVolume(s) {
    return sessionSets(s).reduce((acc, x) => acc + (x.done ? (x.loadLb ?? 0) * (x.reps ?? 0) * volumeMultiplier(x.exerciseName) : 0), 0);
  }

  function summarizeSession(s) {
    const sets = sessionSets(s);
    const names = [];
    for (const e of s.exercises) if (!names.includes(e.name)) names.push(e.name);
    return {
      id: s.id,
      date: s.date,
      template: s.template,
      place: s.place,
      week: s.week,
      phase: s.phase,
      notes: s.notes,
      feeling: s.feeling,
      durationMin: s.durationMin ?? null,
      bikeTag: s.bikeTag ?? null,
      bikeId: s.bikeId ?? null,
      createdAt: s.createdAt,
      doneSets: sets.filter((x) => x.done).length,
      totalSets: sets.length,
      exerciseNames: names,
      // History-card stat tiles read these; all already stored on the
      // session (FIT metrics) or its sets (top RPE, interval shape).
      distanceKm: s.distanceKm ?? null,
      normalizedPower: s.normalizedPower ?? null,
      avgHr: s.avgHr ?? null,
      topRpe: sets.reduce((acc, x) => (x.done && x.rpe != null ? (acc == null ? x.rpe : Math.max(acc, x.rpe)) : acc), null),
      intervals: (() => {
        const done = sets.filter((x) => x.done && x.exerciseName === 'Intervals' && x.minutes != null);
        if (done.length < 2) return null;
        const sameMinutes = done.every((x) => x.minutes === done[0].minutes);
        const watts = done.map((x) => x.watts).filter((w) => w != null);
        const sameWatts = watts.length === done.length && watts.every((w) => w === watts[0]);
        return { count: done.length, minutes: sameMinutes ? done[0].minutes : null, watts: sameWatts ? watts[0] : null };
      })(),
      totalVolume: sessionVolume(s),
      totalMinutes: sets.reduce((acc, x) => acc + (x.done ? (x.minutes ?? 0) : 0), 0),
    };
  }

  // Bike 1 alternates FTP ↔ MAP by visit, keyed off the most recent
  // progression-tagged Bike 1 session; each step advances 1 → 2 and stays.
  // HM and untagged sessions never move it. Input: Bike 1 sessions newest first.
  function nextBike1Tag(bike1NewestFirst) {
    const tagged = bike1NewestFirst.filter((s) => PROGRESSION_TAGS.includes(s.bikeTag));
    const last = tagged[0];
    if (!last || last.bikeTag == null) return 'FTP1';
    const ftpDone = tagged.some((s) => s.bikeTag === 'FTP1' || s.bikeTag === 'FTP2');
    const mapDone = tagged.some((s) => s.bikeTag === 'MAP1' || s.bikeTag === 'MAP2');
    if (last.bikeTag === 'FTP1' || last.bikeTag === 'FTP2') {
      return mapDone ? 'MAP2' : 'MAP1';
    }
    return ftpDone ? 'FTP2' : 'FTP1';
  }

  function getDashboard(sessions) {
    const rows = sortSessionsDesc(sessions);
    const rotationNext = { A: 'Bike1', Bike1: 'B', B: 'Bike2', Bike2: 'C', C: 'A' };
    const lastInRotation = rows.find((r) => r.template !== 'FreeRide') || null;
    const last = rows[0] || null;
    return {
      totalSessions: rows.length,
      programSessions: rows.filter((r) => r.template !== 'FreeRide').length,
      nextTemplate: lastInRotation ? (rotationNext[lastInRotation.template] || 'A') : 'A',
      nextBike1Tag: nextBike1Tag(rows.filter((r) => r.template === 'Bike1')),
      lastTemplate: last ? last.template : null,
      lastDate: last ? last.date : null,
      recent: rows.slice(0, 5).map(summarizeSession),
    };
  }

  function suggestedWeek(sessions) {
    const programSessions = sessions.filter((r) => r.template !== 'FreeRide').length;
    return Math.min(12, Math.floor(programSessions / 5) + 1);
  }

  // Most recent prior session's done sets per exercise name. The prototype
  // scans set rows by sessionId descending and takes the first session with
  // a done set for the exercise.
  function getLastPerformance(sessions, exerciseNames, excludeSessionId = null) {
    const out = [];
    const byIdDesc = [...sessions].sort((a, b) => b.id - a.id);
    for (const name of exerciseNames) {
      let chosen = null;
      for (const s of byIdDesc) {
        if (excludeSessionId != null && s.id === excludeSessionId) continue;
        const ex = s.exercises.find((e) => e.name === name);
        if (ex && ex.sets.some((st) => st.done)) { chosen = { session: s, exercise: ex }; break; }
      }
      if (!chosen) continue;
      const sets = chosen.exercise.sets
        .filter((st) => st.done)
        .sort((a, b) => a.setNumber - b.setNumber)
        .map((st) => ({ loadLb: st.loadLb ?? null, reps: st.reps ?? null, minutes: st.minutes ?? null, watts: st.watts ?? null, rpe: st.rpe ?? null, done: true }));
      if (sets.length > 0) out.push({ exerciseName: name, date: chosen.session.date, sets });
    }
    return out;
  }

  function getProgressPoints(sessions, exerciseName) {
    const byIdAsc = [...sessions].sort((a, b) => a.id - b.id);
    const points = [];
    for (const s of byIdAsc) {
      // Imported sessions can carry the same exercise name twice;
      // aggregate every matching entry, or the weighted sets in a
      // later entry are invisible and the series comes back empty.
      const done = s.exercises
        .filter((e) => e.name === exerciseName)
        .flatMap((e) => e.sets.filter((st) => st.done));
      if (done.length === 0) continue;
      let best = null;
      for (const st of done) {
        if (st.loadLb != null && (best == null || (best.loadLb ?? -1) < st.loadLb)) best = st;
      }
      points.push({
        sessionId: s.id,
        date: s.date,
        bestLoad: best ? (best.loadLb ?? null) : null,
        bestSetReps: best ? (best.reps ?? null) : null,
        volume: done.reduce((acc, st) => acc + (st.loadLb ?? 0) * (st.reps ?? 0) * volumeMultiplier(exerciseName), 0),
        topRpe: done.reduce((acc, st) => (st.rpe != null ? (acc == null ? st.rpe : Math.max(acc, st.rpe)) : acc), null),
      });
    }
    return points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.sessionId - b.sessionId));
  }

  // Total logged minutes per Bike 1 / Bike 2 session, oldest first. Half
  // Monty sessions are excluded from Bike 1; Free Rides from both.
  function getBikeProgress(sessions) {
    const rows = sessions
      .filter((s) => s.template === 'Bike1' || s.template === 'Bike2')
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
    const byTemplate = new Map();
    for (const s of rows) {
      if (s.template === 'Bike1' && s.bikeTag === 'HM') continue;
      const totalMinutes = sessionSets(s).reduce((acc, x) => acc + (x.done ? (x.minutes ?? 0) : 0), 0);
      const arr = byTemplate.get(s.template) || [];
      arr.push({ sessionId: s.id, date: s.date, totalMinutes });
      byTemplate.set(s.template, arr);
    }
    return ['Bike1', 'Bike2'].map((t) => ({ template: t, points: byTemplate.get(t) || [] }));
  }

  function listExerciseNames(sessions) {
    const names = new Set();
    for (const s of sessions) {
      for (const e of s.exercises) {
        if (e.sets.some((st) => st.done)) names.add(e.name);
      }
    }
    return [...names].sort();
  }

  /* ---------------- Progress derivations ---------------- */

  // Exercises that can chart a load: at least one done set with an
  // actual weight on it. Bodyweight-only work and bike blocks
  // (Warm-up, Cool-down, Intervals) never qualify — the old picker
  // defaulted to "Cool-down" and opened on an empty state. Ordered
  // most recently trained first, so the visible chips are the
  // current program, not last season's lifts.
  function listWeightedExercises(sessions) {
    const lastDate = new Map();
    for (const s of sessions) {
      for (const e of s.exercises) {
        if (!e.sets.some((st) => st.done && st.loadLb != null && st.loadLb > 0)) continue;
        if (!lastDate.has(e.name) || s.date > lastDate.get(e.name)) lastDate.set(e.name, s.date);
      }
    }
    return [...lastDate.keys()].sort((a, b) => (
      lastDate.get(a) === lastDate.get(b) ? a.localeCompare(b) : lastDate.get(a) < lastDate.get(b) ? 1 : -1
    ));
  }

  const isoOfDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // Weeks start on Monday.
  function mondayOfISO(iso) {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return isoOfDate(d);
  }

  function addDaysISO(iso, days) {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + days);
    return isoOfDate(d);
  }

  // This calendar week (Mon–Sun) across every template: how many
  // sessions, how much clock time, how much load moved.
  function getThisWeek(sessions, today = todayISO()) {
    const weekStart = mondayOfISO(today);
    const weekEnd = addDaysISO(weekStart, 7);
    const rows = sessions.filter((s) => s.date >= weekStart && s.date < weekEnd);
    return {
      weekStart,
      sessions: rows.length,
      minutes: rows.reduce((acc, s) => acc + sessionMinutes(s), 0),
      volume: rows.reduce((acc, s) => acc + sessionVolume(s), 0),
    };
  }

  // The last four Mon-start weeks on the bike, current week included.
  // ALL ride templates count — Bike 1, Bike 2 and Free Ride (the old
  // page counted only Bike 1/Bike 2, so real riding never showed).
  // Time is each ride's clock time (logged duration first).
  function getBikeWeeks(sessions, today = todayISO()) {
    const currentMonday = mondayOfISO(today);
    const weeks = [3, 2, 1, 0].map((ago) => ({
      start: addDaysISO(currentMonday, -7 * ago),
      rides: 0,
      minutes: 0,
    }));
    let rides = 0;
    let minutes = 0;
    let bestNp = null;
    for (const s of sessions) {
      if (!isRideTemplate(s.template)) continue;
      const monday = mondayOfISO(s.date);
      const ago = Math.round((new Date(`${currentMonday}T00:00:00`) - new Date(`${monday}T00:00:00`)) / (7 * 86400000));
      if (ago < 0 || ago > 3) continue;
      const mins = sessionMinutes(s);
      weeks[3 - ago].rides += 1;
      weeks[3 - ago].minutes += mins;
      rides += 1;
      minutes += mins;
      if (s.normalizedPower != null && (bestNp == null || s.normalizedPower > bestNp)) bestNp = s.normalizedPower;
    }
    return { rides, minutes, bestNp, weeks };
  }

  function nextSessionId(sessions) {
    return sessions.reduce((max, s) => Math.max(max, s.id), 0) + 1;
  }

  /* ---------------- UI ---------------- */

  const esc = (v = '') => String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

  function fmtLast(last, exerciseName = '') {
    if (!last || last.sets.length === 0) return null;
    const convention = isPerSide(exerciseName) ? 'per-side' : null;
    const loads = last.sets.map((s) => s.loadLb);
    const sameLoad = loads.every((l) => l === loads[0]);
    const reps = last.sets.map((s) => (s.reps == null ? '—' : String(s.reps))).join(',');
    const rpes = last.sets.map((s) => s.rpe).filter((r) => r != null);
    const rpeTxt = rpes.length ? ` @ RPE ${Math.max(...rpes)}` : '';
    const handTxt = isTwoImplement(exerciseName) ? ' each' : '';
    const sideTxt = convention === 'per-side' ? '/side' : '';
    const loadTxt = sameLoad && loads[0] != null ? `${loads[0]} lb${handTxt}` : last.sets.map((s) => `${s.loadLb ?? '—'}${s.loadLb != null ? ` lb${handTxt}` : ''} × ${s.reps ?? '—'}${sideTxt}`).join(', ');
    return sameLoad ? `Last: ${loadTxt} × ${reps}${sideTxt}${rpeTxt} · ${prettyDate(last.date)}` : `Last: ${loadTxt}${rpeTxt} · ${prettyDate(last.date)}`;
  }

  function fmtBikeLast(last) {
    if (!last || last.sets.length === 0) return null;
    const mins = last.sets.map((s) => (s.minutes == null ? '—' : String(s.minutes))).join(', ');
    const watts = last.sets.map((s) => s.watts).filter((w) => w != null);
    const sameWatts = watts.length === last.sets.length && watts.every((w) => w === watts[0]);
    const wTxt = sameWatts && watts[0] != null ? ` @ ${watts[0]} W` : '';
    return `Last: ${mins} min${wTxt} · ${prettyDate(last.date)}`;
  }

  // Human-facing duration for a session's total minutes: under an hour reads
  // "45 min"; an hour or more reads "3 h 13 min", or "2 h" when the remainder
  // is zero. Display only — stored values stay plain minutes.
  function fmtDuration(minutes) {
    const total = Math.round(minutes);
    if (total < 60) return `${total} min`;
    const h = Math.floor(total / 60);
    const rem = total % 60;
    return rem === 0 ? `${h} h` : `${h} h ${rem} min`;
  }

  // Session-total duration in both units once it reaches an hour:
  // "192 min · 3 h 12 min". Under an hour the two forms are identical,
  // so it collapses to "45 min". Display only.
  function fmtDurationBoth(minutes) {
    const total = Math.round(minutes);
    return total < 60 ? `${total} min` : `${total} min · ${fmtDuration(total)}`;
  }

  // Imported ride distance in both units: kilometers as stored (1 decimal)
  // plus miles = km × 0.621371 (1 decimal), e.g. "77.5 km · 48.2 mi".
  // Display only — stored values stay kilometers.
  function fmtDistance(km) {
    return `${km.toFixed(1)} km · ${(km * 0.621371).toFixed(1)} mi`;
  }

  // Miles only, for the session detail meta line where space is tight:
  // "45.8 mi". The Ride Metrics line below keeps both units.
  function fmtMiles(km) {
    return `${(km * 0.621371).toFixed(1)} mi`;
  }

  // Imported ride speed in both units: kilometers per hour as stored
  // (1 decimal) plus miles per hour = km/h × 0.621371 (1 decimal), e.g.
  // "24.1 km/h · 15.0 mph". Display only — stored values stay km/h.
  function fmtSpeed(kmh) {
    return `${kmh.toFixed(1)} km/h · ${(kmh * 0.621371).toFixed(1)} mph`;
  }

  // Cadence and speed items appended after calories on both ride-metrics
  // lines (import confirmation and History detail). Each item appears only
  // when the file carried it — an absent cadence is omitted, never zero.
  function appendCadenceSpeed(parts, m) {
    if (m.avgCadence != null) parts.push(`Avg cadence ${m.avgCadence} rpm`);
    if (m.avgSpeedKmh != null) parts.push(`Avg speed ${fmtSpeed(m.avgSpeedKmh)}`);
    if (m.maxSpeedKmh != null) parts.push(`Max speed ${fmtSpeed(m.maxSpeedKmh)}`);
  }

  // One-line summary of a parsed FIT ride, shown in the bike loggers so the
  // user can confirm they picked the right file before saving. The trailing
  // place label is the place the session will actually be saved with: a Free
  // Ride's place comes from the file's GPS spread, while Bike 1 / Bike 2
  // sessions always stay on the trainer.
  function fitSummaryText(r, placeLabel) {
    const parts = [fmtDuration(r.timerSeconds / 60)];
    if (r.distanceKm != null) parts.push(fmtDistance(r.distanceKm));
    if (r.normalizedPower != null) parts.push(`NP ${r.normalizedPower} W`);
    if (r.avgPower != null) parts.push(`Avg ${r.avgPower} W`);
    if (r.avgHr != null) parts.push(`HR ${r.avgHr} avg`);
    if (r.calories != null) parts.push(`${r.calories} kcal`);
    appendCadenceSpeed(parts, r);
    parts.push(placeLabel);
    return parts.join(' · ');
  }

  // One-line summary of the ride metrics stored on a session, shown in the
  // History detail. Null when the session was logged by hand.
  function rideMetricsLine(m) {
    const parts = [];
    if (m.distanceKm != null) parts.push(fmtDistance(m.distanceKm));
    if (m.normalizedPower != null) parts.push(`NP ${m.normalizedPower} W`);
    if (m.avgPower != null) parts.push(`Avg ${m.avgPower} W`);
    if (m.avgHr != null) parts.push(`HR ${m.avgHr} avg${m.maxHr != null ? ` / ${m.maxHr} max` : ''}`);
    if (m.calories != null) parts.push(`${m.calories} kcal`);
    appendCadenceSpeed(parts, m);
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  const numStr = (v) => (v == null ? '' : String(v));

  function buildDraft(template, place, week, lastMap, existing = null, bike1Tag = 'FTP1') {
    if (existing) {
      const exId = existing.template;
      const bike = isRideTemplate(exId);
      const existingTag = parseBikeTag(existing.bikeTag);
      const blocks = isFreeRide(exId) ? freeRideBlocks() : isBikeTemplate(exId) ? bikeBlocksFor(exId, existing.week, existingTag) : null;
      const tpl = bike ? null : templateById(exId);
      return {
        sessionId: existing.id,
        scheduledTag: parseBike1Tag(existingTag) || 'FTP1',
        date: existing.date,
        template: exId,
        place: existing.place,
        week: existing.week,
        bikeTag: existingTag,
        bikeId: bike ? (existing.bikeId ?? null) : null,
        notes: existing.notes,
        feeling: existing.feeling ?? '',
        originalFeeling: existing.feeling ?? '',
        durationMin: numStr(existing.durationMin),
        ride: rideMetricsOf(existing),
        cooldown: isStrengthTemplate(exId) ? cooldownDraft(existing.cooldown) : [],
        cooldownWasStored: isStrengthTemplate(exId) && Array.isArray(existing.cooldown) && existing.cooldown.length > 0,
        exercises: existing.exercises.map((e, i) => {
          const block = blocks ? blocks.find((b) => b.name === e.name) : null;
          return {
            name: e.name,
            slot: block ? block.slot : (tpl ? tpl.exercises[i]?.slot ?? '' : ''),
            role: tpl ? tpl.exercises[i]?.role ?? null : null,
            label: '',
            bike,
            minutesStep: block ? block.minutesStep : 1,
            showWatts: block ? block.watts != null : false,
            sets: e.sets.map((s) => ({
              load: numStr(s.loadLb), reps: numStr(s.reps), minutes: numStr(s.minutes),
              watts: numStr(s.watts), rpe: numStr(s.rpe), done: s.done,
            })),
          };
        }),
      };
    }
    if (isBikeTemplate(template) || isFreeRide(template)) {
      const tag = template === 'Bike1' ? bike1Tag : null;
      const blocks = isFreeRide(template) ? freeRideBlocks() : bikeBlocksFor(template, week, tag);
      const exercises = blocks.map((b) => {
        // Bike 1 always pre-fills from the progression prescription; Bike 2
        // keeps the last-time prefill; a Free Ride always starts at 60.
        const last = template === 'Bike1' || isFreeRide(template) ? undefined : lastMap.get(b.name);
        return {
          name: b.name,
          slot: b.slot,
          label: b.label,
          bike: true,
          minutesStep: b.minutesStep,
          showWatts: b.watts != null,
          sets: Array.from({ length: b.sets }, (_, i) => {
            const ls = last ? last.sets[Math.min(i, last.sets.length - 1)] : undefined;
            return {
              load: '', reps: '',
              minutes: ls?.minutes != null ? String(ls.minutes) : String(b.minutes),
              watts: b.watts == null ? '' : (ls?.watts != null ? String(ls.watts) : String(b.watts)),
              rpe: '', done: false,
            };
          }),
        };
      });
      return {
        sessionId: null, scheduledTag: parseBike1Tag(tag) || 'FTP1', date: todayISO(), template,
        place: 'trainer', week, bikeTag: tag, bikeId: null, notes: '', feeling: '', originalFeeling: null, durationMin: '', ride: null, cooldown: [], cooldownWasStored: false, exercises,
      };
    }
    const tpl = templateById(template);
    const exercises = [];
    for (const ex of tpl.exercises) {
      const rx = prescriptionFor(ex.role, week, template, exerciseNameFor(ex, place), ex);
      if (rx.sets === 0) continue;
      const name = exerciseNameFor(ex, place);
      const last = lastMap.get(name);
      // Straight-set prefill (Chief, 2026-12-23): every set starts at
      // the FIRST done set's load from last time, repeated — never
      // the ramp recreated set by set (Dec 23's squat ramp would
      // otherwise prefill past his straight-set cap). Reps come from
      // the prescription, not last time, so a x12 day cannot override
      // an 8-10 prescription; carries prescribe no reps, so they keep
      // last time's first-set reps. The "Last:" hint still shows the
      // full previous performance, ramp included. Caps themselves
      // stay program guidance — the app does not enforce them.
      const first = last?.sets[0];
      const sets = Array.from({ length: rx.sets }, () => ({
        load: first?.loadLb != null ? String(first.loadLb) : '',
        reps: rx.reps != null ? String(rx.reps) : (first?.reps != null ? String(first.reps) : ''),
        minutes: '', watts: '', rpe: '', done: false,
      }));
      exercises.push({ name, slot: ex.slot, role: ex.role, label: `${rx.label} · ${rx.rpeLabel}${ex.note ? ` · ${ex.note}` : ''}`, bike: false, minutesStep: 1, showWatts: false, sets });
    }
    return {
      sessionId: null, scheduledTag: 'FTP1', date: todayISO(), template, place, week,
      bikeTag: null, bikeId: null, notes: '', feeling: '', originalFeeling: null, durationMin: '', ride: null,
      cooldown: cooldownDraft(null), cooldownWasStored: false, exercises,
    };
  }

  function draftToSession(d, id, createdAt) {
    const parse = (v) => (String(v).trim() === '' ? null : Number(v));
    return {
      id,
      date: d.date,
      template: d.template,
      place: d.place,
      week: d.week,
      phase: phaseForWeek(d.week).name,
      notes: d.notes.trim(),
      feeling: feelingForSave(d),
      durationMin: parse(d.durationMin),
      bikeTag: d.template === 'Bike1' ? d.bikeTag : null,
      ...(isRideTemplate(d.template) && d.bikeId != null ? { bikeId: d.bikeId } : {}),
      ...rideMetricsToStore(d.template, d.ride),
      createdAt,
      exercises: d.exercises.map((e, ei) => ({
        name: e.name,
        order: ei,
        sets: e.sets.map((s, si) => ({
          setNumber: si + 1,
          loadLb: parse(s.load), reps: parse(s.reps), minutes: parse(s.minutes),
          watts: parse(s.watts), rpe: parse(s.rpe), done: s.done,
        })),
      })),
      ...(cooldownToStore(d) ? { cooldown: cooldownToStore(d) } : {}),
    };
  }

  /* UI state */
  let root = null;
  let store = { status: 'ok', data: emptyData() };
  let currentView = 'start';
  // Settings is an overlay on whatever is underneath (tab page or the
  // live logger), never a replacement for it: opening Settings mid-
  // workout must not discard the draft (Chief's Day C data loss,
  // 2026-12-17 — the gear handler used to null the draft outright).
  let settingsOpen = false;
  let draft = null;
  let draftError = '';
  // Wahoo FIT import (bike loggers): the last successful parse this draft
  // visit, the Bike 1 auto-tick verdict, and the last parse error. All
  // three reset whenever a new draft opens.
  let fitSummary = null;
  let fitError = '';
  let fitBike1Note = null;
  // Monotonic token for in-flight FIT reads. A read captures the token and
  // its destination draft before awaiting the file; anything that moves on
  // — cancel, a different workout, a save, a newer file — bumps the token
  // (resetFitState covers most exits), and the read applies nothing if its
  // token or draft is no longer current when the file arrives.
  let fitImportSeq = 0;
  let savedFlash = false;
  let savedTimer = null;
  let weekOverride = null;
  let placeSel = 'gym';
  let detailId = null;
  let confirmDeleteId = null;
  let selectedExercise = null;
  let progressChipsExpanded = false;
  let demoName = null;
  let demoPlaceLabel = '';
  let settingsMsg = '';
  let pendingImport = null;
  let confirmReset = false;
  let motionTimer = null;
  let motionPose = 0;
  let motionPlaying = false;
  let lastViewKey = '';
  // Rest timer (live strength logger only): an endsAt timestamp plus one
  // interval that repaints only the bar's text. Null endsAt = no timer.
  let restEndsAt = null;
  let restInterval = null;
  // Persistent polite live region (created in init, outside the re-rendered
  // root) so the Ready transition is announced exactly once and re-renders
  // while Ready persists never re-announce it.
  let restLive = null;
  let restReadyAnnounced = false;
  // Pulse trigger, separate from Ready styling: set only when the user
  // returns to an already-Ready timer (Ready entry pulses directly in
  // the tick). Ordinary re-renders never set it, so editing the next
  // set while Ready does not replay the pulse.
  let restPulseRequested = false;
  // Full-screen green frame at timer end (Chief, 2026-12-18: the pill
  // turning green was not enough to grab his attention). A persistent
  // node outside the re-rendered root, like restLive, so re-renders
  // never replay its pulse; purely visual, pointer-events: none.
  let restFrame = null;

  const restRemainingMs = () => (restEndsAt == null ? null : restEndsAt - Date.now());

  function restBarText(remainingMs) {
    if (remainingMs <= 0) return 'Ready — next set';
    const totalSec = Math.ceil(remainingMs / 1000);
    return `Rest ${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`;
  }

  // Accessible name carries the current state, so a screen-reader user
  // focusing the bar hears the remaining time (or Ready), not just the
  // dismiss action.
  function restBarLabel(remainingMs) {
    return `${restBarText(remainingMs)}. Dismiss rest timer`;
  }

  function renderRestBar() {
    const remaining = restRemainingMs();
    if (remaining == null) return '';
    const ready = remaining <= 0;
    // A rebuilt pill carries Ready styling but not the pulse, unless a
    // pulse was explicitly requested and no tick consumed it first
    // (bar absent when the return repaint ran).
    const pulse = ready && restPulseRequested;
    if (pulse) restPulseRequested = false;
    return `<button type="button" class="wt_rest_bar${ready ? ' wt_rest_bar--ready' : ''}${pulse ? ' wt_rest_bar--pulse' : ''}" data-wt-rest data-wt-action="rest-dismiss" aria-label="${restBarLabel(remaining)}"><span data-wt-rest-text>${restBarText(remaining)}</span><span class="wt_rest_x" aria-hidden="true">✕</span></button>`;
  }

  // (Re)start the attention pulse on the live bar: remove + reflow +
  // add so returning to an already-Ready bar pulses again even though
  // the class may still be sitting on it from Ready entry.
  function pulseRestBar(bar) {
    bar.classList.remove('wt_rest_bar--pulse');
    void bar.offsetWidth;
    bar.classList.add('wt_rest_bar--pulse');
    bar.addEventListener('animationend', () => bar.classList.remove('wt_rest_bar--pulse'), { once: true });
  }

  // Show/hide the Ready frame from current timer state. Pulse only
  // when explicitly due (Ready entry or return to an already-Ready
  // timer) — ordinary syncs keep the steady frame without replaying.
  function syncRestFrame(pulse = false) {
    if (!restFrame) return;
    const remaining = restRemainingMs();
    const ready = Boolean(draft) && remaining != null && remaining <= 0;
    restFrame.classList.toggle('wt_rest_frame--on', ready);
    if (!ready) {
      restFrame.classList.remove('wt_rest_frame--pulse');
      return;
    }
    if (pulse) {
      restFrame.classList.remove('wt_rest_frame--pulse');
      void restFrame.offsetWidth;
      restFrame.classList.add('wt_rest_frame--pulse');
      restFrame.addEventListener('animationend', () => restFrame.classList.remove('wt_rest_frame--pulse'), { once: true });
    }
  }

  function clearRestTimer() {
    restEndsAt = null;
    if (restFrame) restFrame.classList.remove('wt_rest_frame--on', 'wt_rest_frame--pulse');
    restReadyAnnounced = false;
    restPulseRequested = false;
    if (restLive && restLive.textContent) restLive.textContent = '';
    if (restInterval != null) { window.clearInterval(restInterval); restInterval = null; }
  }

  // Clear the timer AND its bar from the DOM (dismiss, cancel, save) —
  // leaving the view does NOT clear it (see tickRestTimer).
  function dismissRestBar() {
    clearRestTimer();
    root?.querySelector('[data-wt-rest]')?.remove();
    root?.querySelector('.wt_logger--resting')?.classList.remove('wt_logger--resting');
  }

  // Tick repaints only the bar (never a full render, which would steal
  // input focus mid-logging) and derives the time from endsAt, so
  // background/screen-lock drift self-corrects on the next tick.
  function tickRestTimer() {
    const shellView = document.getElementById('workout-tracker-view');
    if (!draft) {
      dismissRestBar();
      return;
    }
    if (shellView && shellView.hidden) {
      // In another LsW app: the timer keeps counting from endsAt
      // (Chief, 2026-12-10 — like VFGT, whose startedAt timestamps
      // derive elapsed from the clock, so time away counts). Don't
      // repaint or announce into a hidden view; if it expired while
      // away, stop the interval and let the return repaint announce
      // Ready once (see the MutationObserver in init).
      if (restRemainingMs() <= 0 && restInterval != null) {
        window.clearInterval(restInterval);
        restInterval = null;
      }
      return;
    }
    const remaining = restRemainingMs();
    if (remaining == null) { clearRestTimer(); return; }
    const bar = root?.querySelector('[data-wt-rest]');
    // Pulse only on entering Ready, or when a return to an
    // already-Ready timer requested one — never on ordinary ticks
    // or re-renders while Ready persists.
    const pulseDue = remaining <= 0 && (!restReadyAnnounced || restPulseRequested);
    if (bar) {
      const text = bar.querySelector('[data-wt-rest-text]');
      if (text) text.textContent = restBarText(remaining);
      const label = restBarLabel(remaining);
      if (bar.getAttribute('aria-label') !== label) bar.setAttribute('aria-label', label);
      bar.classList.toggle('wt_rest_bar--ready', remaining <= 0);
      if (pulseDue) { pulseRestBar(bar); restPulseRequested = false; }
    } else if (pulseDue) {
      // No bar in the DOM yet: leave the request for renderRestBar.
      restPulseRequested = true;
    }
    syncRestFrame(pulseDue);
    if (remaining <= 0 && !restReadyAnnounced) {
      // Announce the Ready transition once — never per second, and the
      // persistent live region means re-renders don't repeat it.
      restReadyAnnounced = true;
      if (restLive) restLive.textContent = 'Ready — next set';
    }
    if (remaining <= 0 && restInterval != null) {
      // Ready state stays up until dismissed or restarted; the interval
      // has nothing left to do.
      window.clearInterval(restInterval);
      restInterval = null;
    }
  }

  function loadRestSeconds(storage = getStorage()) {
    if (!storage) return DEFAULT_REST_SECONDS;
    try {
      const sec = Number(storage.getItem(REST_SECONDS_KEY));
      return REST_SECOND_OPTIONS.includes(sec) ? sec : DEFAULT_REST_SECONDS;
    } catch {
      return DEFAULT_REST_SECONDS;
    }
  }

  function saveRestSeconds(sec, storage = getStorage()) {
    if (!storage || !REST_SECOND_OPTIONS.includes(sec)) return false;
    try {
      storage.setItem(REST_SECONDS_KEY, String(sec));
      return true;
    } catch {
      return false;
    }
  }

  function startRestTimer() {
    // One duration for every set, read fresh so a Settings change made
    // mid-workout applies from the next rest. A running timer keeps
    // its endsAt — changing the setting never moves it.
    restEndsAt = Date.now() + loadRestSeconds() * 1000;
    syncRestFrame();
    restReadyAnnounced = false;
    restPulseRequested = false;
    if (restLive && restLive.textContent) restLive.textContent = '';
    if (restInterval == null) restInterval = window.setInterval(tickRestTimer, 250);
  }

  // Cool-down stretch timer: one stretch at a time, fixed 30 seconds
  // a side — deliberately separate state from the rest timer, so the
  // user's rest setting can neither change it nor be changed by it,
  // and a rest pill and a stretch countdown can run side by side.
  // Same endsAt mechanism as rest, so time in another LsW app counts
  // and lock/background drift self-corrects on the next tick. A
  // per-side stretch ends side 1 in a green "Switch sides" state and
  // waits for a second tap to start side 2 — auto-advancing would
  // eat the seconds spent repositioning. Finishing the last side
  // checks the stretch off. No sound/buzz, like rest.
  let cooldownTimer = null; // { index, side, endsAt, phase: 'running'|'switch'|'done' }
  let cooldownInterval = null;

  function clearCooldownTimer() {
    cooldownTimer = null;
    if (cooldownInterval != null) { window.clearInterval(cooldownInterval); cooldownInterval = null; }
  }

  function cooldownTimerText(index) {
    const row = draft?.cooldown?.[index];
    if (!row) return '';
    const t = cooldownTimer && cooldownTimer.index === index ? cooldownTimer : null;
    if (!t) return `▶ ${row.seconds} s`;
    if (t.phase === 'switch') return 'Switch sides';
    if (t.phase === 'done') return '✓ Done';
    const totalSec = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
    return `0:${String(totalSec).padStart(2, '0')}`;
  }

  function cooldownTimerLabel(index) {
    const row = draft?.cooldown?.[index];
    if (!row) return '';
    const t = cooldownTimer && cooldownTimer.index === index ? cooldownTimer : null;
    if (!t) return `Start ${row.seconds}-second timer for ${row.name}${row.sides === 2 ? ', side 1 of 2' : ''}`;
    if (t.phase === 'switch') return `${row.name}, side 1 done. Switch sides, then tap to start side 2`;
    if (t.phase === 'done') return `${row.name} done. Tap to restart the timer`;
    return `${row.name}${row.sides === 2 ? `, side ${t.side} of 2` : ''}, ${cooldownTimerText(index)} remaining. Tap to stop the timer`;
  }

  // Repaint only the active row's timer button, status line and
  // check circle — never a full render, which would steal input
  // focus mid-logging (same rule as the rest tick). When the logger
  // is not in the DOM (Settings overlay, another LsW app) this is a
  // no-op and the next render paints the true state from the draft.
  function paintCooldownRow(pulse = false) {
    if (!root || !cooldownTimer || !draft) return;
    const { index } = cooldownTimer;
    const btn = root.querySelector(`[data-wt-cooldown-timer="${index}"]`);
    if (btn) {
      btn.textContent = cooldownTimerText(index);
      btn.setAttribute('aria-label', cooldownTimerLabel(index));
      btn.classList.toggle('wt_cooldown_timer--running', cooldownTimer.phase === 'running');
      btn.classList.toggle('wt_cooldown_timer--ready', cooldownTimer.phase !== 'running');
      if (pulse) {
        btn.classList.remove('wt_cooldown_timer--pulse');
        void btn.offsetWidth;
        btn.classList.add('wt_cooldown_timer--pulse');
        btn.addEventListener('animationend', () => btn.classList.remove('wt_cooldown_timer--pulse'), { once: true });
      }
    }
    const status = root.querySelector(`[data-wt-cooldown-status="${index}"]`);
    if (status) {
      const row = draft.cooldown[index];
      status.textContent = cooldownTimer.phase === 'running' && row.sides === 2
        ? ` · side ${cooldownTimer.side} of 2`
        : cooldownTimer.phase === 'switch' ? ' · side 1 done' : '';
    }
    const count = root.querySelector('[data-wt-cooldown-count]');
    if (count) count.textContent = `${draft.cooldown.filter((c) => c.done).length}/${draft.cooldown.length}`;
    const check = root.querySelector(`[data-wt-cooldown-check="${index}"]`);
    if (check) {
      const done = draft.cooldown[index].done;
      check.classList.toggle('wt_done_btn--done', done);
      check.setAttribute('aria-pressed', String(done));
      check.setAttribute('aria-label', `Mark ${draft.cooldown[index].name} ${done ? 'not done' : 'done'}`);
      check.textContent = done ? '✓' : '';
    }
  }

  function tickCooldownTimer() {
    if (!draft || !cooldownTimer) { clearCooldownTimer(); return; }
    if (cooldownTimer.phase !== 'running') return;
    if (Date.now() < cooldownTimer.endsAt) { paintCooldownRow(); return; }
    // Expired — possibly while in another app or under Settings:
    // transition the state now, paint if the row is on screen, and
    // let the return render paint it otherwise.
    const row = draft.cooldown[cooldownTimer.index];
    if (row.sides === 2 && cooldownTimer.side === 1) {
      cooldownTimer = { ...cooldownTimer, phase: 'switch' };
      if (restLive) restLive.textContent = `Switch sides — ${row.name}`;
    } else {
      cooldownTimer = { ...cooldownTimer, phase: 'done' };
      row.done = true;
      if (restLive) restLive.textContent = `${row.name} done`;
    }
    if (cooldownInterval != null) { window.clearInterval(cooldownInterval); cooldownInterval = null; }
    paintCooldownRow(true);
  }

  function startCooldownSide(index, side) {
    cooldownTimer = { index, side, endsAt: Date.now() + COOLDOWN_SECONDS * 1000, phase: 'running' };
    if (cooldownInterval == null) cooldownInterval = window.setInterval(tickCooldownTimer, 250);
  }

  const sessions = () => (store.data ? store.data.sessions : []);
  const dash = () => getDashboard(sessions());

  function lastMapFor(names, excludeId = null) {
    return new Map(getLastPerformance(sessions(), names, excludeId).map((l) => [l.exerciseName, l]));
  }

  function startSession(tid) {
    const d = dash();
    const week = weekOverride ?? suggestedWeek(sessions());
    const names = isFreeRide(tid)
      ? freeRideBlocks().map((b) => b.name)
      : isBikeTemplate(tid)
        ? tid === 'Bike1' ? bike1Blocks(d.nextBike1Tag).map((b) => b.name) : bikeBlocksFor(tid, week).map((b) => b.name)
        : templateById(tid).exercises.map((e) => exerciseNameFor(e, placeSel));
    draft = buildDraft(tid, placeSel, week, lastMapFor(names), null, d.nextBike1Tag);
    // A new ride starts tagged with the last-used garage bike (zero
    // taps in the usual case); strength drafts never carry a bike.
    if (isRideTemplate(tid)) draft.bikeId = defaultBikeId(sessions(), garageActiveBikes());
    draftError = '';
    resetFitState();
    clearRestTimer();
    clearCooldownTimer();
    savedFlash = false;
    render();
  }

  function guideButton(name, small = false) {
    if (!DEMOS[name]) return '';
    return `<button type="button" class="wt_guide_btn${small ? ' wt_guide_btn--small' : ''}" data-wt-action="open-guide" data-name="${esc(name)}" aria-label="View guide: ${esc(name)}">Guide</button>`;
  }

  function renderTabs() {
    const tabs = [['start', 'Start'], ['history', 'History'], ['progress', 'Progress']];
    return `<nav class="wt_tabs" aria-label="Workout tracker sections">${tabs.map(([v, label]) => `
      <button type="button" class="wt_tab${currentView === v ? ' wt_tab--active' : ''}" data-wt-action="tab" data-view="${v}" aria-pressed="${currentView === v}">${label}</button>`).join('')}
    </nav>`;
  }

  function renderStart() {
    const d = dash();
    const total = d.totalSessions;
    const week = weekOverride ?? suggestedWeek(sessions());
    const next = d.nextTemplate;
    const nextIsBike = isBikeTemplate(next);
    const tag = d.nextBike1Tag;
    const nextTitle = next === 'Bike1' ? bike1Heading(tag) : templateHeading(next);
    const nextBlurb = nextIsBike
      ? (next === 'Bike1'
        ? `${[...new Set(bike1Blocks(tag).filter((b) => b.slot === 'Main set').map((b) => b.label))].join(' ')} Run it in the Wahoo app — it sets the targets — and log it here.`
        : `${bikeBlocksFor('Bike2', week)[0]?.label ?? ''} One steady block on the trainer.`)
      : `${next === 'C' ? 'Kettlebell circuit: 3–4 rounds, station to station, 90 seconds between rounds. Form over speed.' : `Main lift: ${phaseForWeek(week).mainPrescription}. Accessories as listed @ RPE 7–8.`} Stop 1–3 reps short of failure.`;
    const strengthCard = (t) => `
      <section class="wt_card" aria-label="Day ${t.id} template">
        <div class="wt_card_head">
          <h4 class="wt_card_title">Day ${t.id} — ${esc(t.title)}</h4>
          <button type="button" class="wt_start_btn" data-wt-action="start" data-template="${t.id}" aria-label="Start Day ${t.id} workout">Start</button>
        </div>
        <ol class="wt_card_list">
          ${t.exercises.map((e, i) => {
            const rx = prescriptionFor(e.role, week, t.id, exerciseNameFor(e, placeSel), e);
            const exName = exerciseNameFor(e, placeSel);
            return `<li class="wt_card_row"><span class="wt_card_ex"><span class="wt_dim">${i + 1}. </span>${esc(exName)}</span>
              <span class="wt_card_meta"><span class="wt_dim">${rx.sets === 0 ? 'Skip · Phase 1' : esc(rx.label)}</span>${guideButton(exName, true)}</span></li>`;
          }).join('')}
        </ol>
      </section>`;
    const bikeCard = (tid) => {
      const blocks = tid === 'Bike1' ? bike1Blocks(tag) : bikeBlocksFor(tid, week);
      return `
      <section class="wt_card" aria-label="${templateShortName(tid)} template">
        <div class="wt_card_head">
          <h4 class="wt_card_title">${tid === 'Bike1' ? esc(bike1Heading(tag)) : esc(templateHeading(tid))}</h4>
          <button type="button" class="wt_start_btn" data-wt-action="start" data-template="${tid}" aria-label="Start ${templateShortName(tid)} workout">Start</button>
        </div>
        <p class="wt_dim_text">🚴 Trainer</p>
        <ol class="wt_card_list">
          ${blocks.map((b, i) => `<li class="wt_card_row"><span class="wt_card_ex"><span class="wt_dim">${i + 1}. </span>${esc(b.name)}</span>
            <span class="wt_dim">${b.sets > 1 ? `${b.sets} × ${b.minutes} min${b.watts != null ? ` @ ${b.watts} W` : ''}` : `${b.minutes} min`}</span></li>`).join('')}
        </ol>
      </section>`;
    };
    return `
    <section class="wt_hero" aria-label="Next workout">
      <p class="wt_hero_kicker">${total === 0 ? 'First session · Week 1' : `Next up · Week ${week} · ${esc(phaseForWeek(week).short)}`}</p>
      <h2 class="wt_hero_title">${esc(nextTitle)}</h2>
      <p class="wt_hero_blurb">${esc(nextBlurb)}</p>
      ${d.lastDate
        ? `<p class="wt_hero_blurb">Last session: ${esc(templateShortName(d.lastTemplate))} · ${esc(prettyDate(d.lastDate))} · ${total} session${total === 1 ? '' : 's'} logged</p>`
        : '<p class="wt_hero_blurb">Your offseason program, pre-loaded. Tap start, lift, tap each set as you finish it.</p>'}
      ${!nextIsBike ? `
      <div class="wt_place_group" role="group" aria-label="Training place for next session">
        ${['gym', 'home'].map((p) => `
        <button type="button" class="wt_place_btn${placeSel === p ? ' wt_place_btn--active' : ''}" data-wt-action="hero-place" data-place="${p}" aria-pressed="${placeSel === p}">${placeSel === p ? '✓ ' : ''}${p === 'gym' ? '🏋️ Gym' : '🏠 Home'}</button>`).join('')}
      </div>` : ''}
      <button type="button" class="wt_hero_start" data-wt-action="start" data-template="${next}">Start ${esc(templateShortName(next))}</button>
    </section>
    <div class="wt_week_row">
      <h3 class="wt_section_title">Program week</h3>
      <div class="wt_week_stepper">
        <button type="button" class="wt_week_btn" data-wt-action="week" data-delta="-1" aria-label="Previous week">−</button>
        <span class="wt_week_label">Week ${week} of 12</span>
        <button type="button" class="wt_week_btn" data-wt-action="week" data-delta="1" aria-label="Next week">+</button>
      </div>
    </div>
    <p class="wt_dim_text">${esc(phaseForWeek(week).short)} — main lifts ${esc(phaseForWeek(week).mainPrescription)}. Deloads land on weeks 4 and 8.</p>
    <h3 class="wt_section_title wt_section_title--spaced">The rotation — all five days</h3>
    <div class="wt_cards">
      ${ROTATION.map((tid) => (isBikeTemplate(tid) ? bikeCard(tid) : strengthCard(templateById(tid)))).join('')}
    </div>
    <h3 class="wt_section_title wt_section_title--spaced">Off the plan</h3>
    <section class="wt_card" aria-label="Free Ride">
      <div class="wt_card_head">
        <h4 class="wt_card_title">Free Ride</h4>
        <button type="button" class="wt_start_btn" data-wt-action="start" data-template="FreeRide" aria-label="Start Free Ride">Start</button>
      </div>
      <p class="wt_dim_text">🚴 Trainer or 🌳 outdoors — no plan, no targets. Just log the minutes and how it felt. Doesn't move the rotation.</p>
      <ol class="wt_card_list">
        ${freeRideBlocks().map((b, i) => `<li class="wt_card_row"><span class="wt_card_ex"><span class="wt_dim">${i + 1}. </span>${esc(b.name)}</span><span class="wt_dim">${b.minutes} min</span></li>`).join('')}
      </ol>
    </section>
    <details class="wt_details">
      <summary>Warm-up</summary>
      <p>${esc(WARMUP)}</p>
      <p>Rest ${fmtRestSeconds(loadRestSeconds())} between sets (one timer for every set — change it in Settings). Progress by the double rule: top of the rep range on every set → add load next time (~2.5–5 lb upper, ~5–10 lb lower).</p>
    </details>
    ${d.recent.length > 0 ? `
    <h3 class="wt_section_title wt_section_title--spaced">Recent</h3>
    <div class="wt_rows">${d.recent.slice(0, 3).map((s) => sessionRowHtml(s, true)).join('')}</div>` : ''}`;
  }

  // History card stat tiles (Option C, Chief 2026-12-22): up to three
  // tiles, Time first for every session type, filled only from data the
  // session actually has — a hand-logged ride or a strength session with
  // no duration logged simply shows fewer, wider tiles, never a filler.
  function sessionTiles(s) {
    const bike = isRideTemplate(s.template);
    const tiles = [];
    // The explicitly logged session duration wins (an FTP session's
    // summed set minutes omit recoveries); summed sets are the fallback.
    const minutes = s.durationMin != null && s.durationMin > 0 ? s.durationMin : s.totalMinutes;
    if (minutes != null && minutes > 0) tiles.push(['Time', fmtDuration(minutes)]);
    if (bike) {
      if (s.intervals && s.intervals.minutes != null) {
        tiles.push(['Work', `${s.intervals.count} × ${s.intervals.minutes} min`]);
        if (s.intervals.watts != null) tiles.push(['Target', `${s.intervals.watts} W`]);
      }
      if (s.distanceKm != null) tiles.push(['Distance', `${s.distanceKm.toFixed(1)} km`]);
      if (s.normalizedPower != null) tiles.push(['NP', `${s.normalizedPower} W`]);
      if (s.avgHr != null) tiles.push(['HR avg', `${s.avgHr}`]);
    } else {
      tiles.push(['Sets', `${s.doneSets}/${s.totalSets}`]);
      if (s.totalVolume > 0) tiles.push(['Volume', `${Math.round(s.totalVolume).toLocaleString()} lb`]);
    }
    if (s.topRpe != null) tiles.push(['RPE', `${s.topRpe}`]);
    return tiles.slice(0, 3);
  }

  // The History tile row, reused by Progress (This Week, bike weeks).
  function tilesHtml(tiles) {
    if (tiles.length === 0) return '';
    return `<div class="wt_tiles wt_tiles--${tiles.length}">${tiles.map(([label, value]) => `
        <div class="wt_tile"><p class="wt_tile_label">${esc(label)}</p><p class="wt_tile_value">${esc(value)}</p></div>`).join('')}
      </div>`;
  }

  function sessionRowHtml(s, compact = false) {
    const bike = isRideTemplate(s.template);
    const tag = s.template === 'Bike1' ? parseBike1Tag(s.bikeTag) : null;
    const isHM = s.template === 'Bike1' && s.bikeTag === 'HM';
    const placeLabel = s.place === 'gym' ? 'Gym' : s.place === 'trainer' ? 'Trainer' : s.place === 'outdoors' ? 'Outdoors' : 'Home';
    if (compact) {
      // Start's Recent list keeps the slim row; only History gets tiles.
      return `
    <div class="wt_row">
      <div class="wt_row_main">
        <p class="wt_row_title">${esc(templateShortName(s.template))} · ${esc(prettyDate(s.date))}</p>
        ${tag ? `<p class="wt_row_sub">${esc(bike1WorkoutName(tag))}</p>` : isHM ? '<p class="wt_row_sub">Half Monty (test)</p>' : ''}
        <p class="wt_row_meta">${placeLabel} · Week ${s.week} · ${esc(s.phase)}${s.feeling ? ` · ${esc(s.feeling)}` : ''}</p>
      </div>
      <div class="wt_row_stats">
        <p class="wt_row_sets">${s.doneSets}/${s.totalSets} sets</p>
        ${bike
          ? (s.totalMinutes > 0 ? `<p class="wt_row_vol">${fmtDurationBoth(s.totalMinutes)} total</p>` : '')
          : (s.totalVolume > 0 ? `<p class="wt_row_vol">${Math.round(s.totalVolume).toLocaleString()} lb moved</p>` : '')}
      </div>
    </div>`;
    }
    const tiles = sessionTiles(s);
    const rpeInTiles = tiles.some(([label]) => label === 'RPE');
    const metaParts = [
      prettyDate(s.date),
      placeLabel,
      `Week ${s.week}`,
      s.phase,
      ...(tag ? [bike1WorkoutName(tag)] : isHM ? ['Half Monty (test)'] : []),
      ...(!bike && s.exerciseNames.length > 0
        ? [`${s.exerciseNames.slice(0, 3).join(', ')}${s.exerciseNames.length > 3 ? ` +${s.exerciseNames.length - 3} more` : ''}`]
        : []),
      ...(s.topRpe != null && !rpeInTiles ? [`RPE ${s.topRpe}`] : []),
    ];
    return `
    <div class="wt_row wt_row--card${bike ? '' : ' wt_row--strength'}">
      <div class="wt_card_top">
        <p class="wt_row_title">${esc(templateShortName(s.template))}</p>
        ${s.feeling ? `<span class="wt_feeling_pill">${esc(s.feeling)}</span>` : ''}
      </div>
      ${tilesHtml(tiles)}
      <p class="wt_row_meta wt_card_meta">${esc(metaParts.join(' · '))}</p>
    </div>`;
  }

  /* ---------------- Logger ---------------- */

  // Which-bike picker for ride loggers (Bike 1, Bike 2, Free Ride —
  // never strength). Tappable full-width pills, one per active garage
  // bike, plus "No bike" so a tag can always be cleared. The draft
  // arrives pre-tagged with the last-used bike, so this is usually
  // just a confirmation. Editing a ride tagged with a since-retired
  // or removed bike keeps that tag (its miles stay where they were)
  // and says so; picking an active bike moves the miles, "No bike"
  // clears them. No active bikes at all: a plain note, ride still
  // saves untagged.
  function renderBikePicker(d) {
    const active = garageActiveBikes();
    const taggedActive = d.bikeId != null && active.some((b) => b.id === d.bikeId);
    const staleName = d.bikeId != null && !taggedActive ? garageBikeName(d.bikeId) : null;
    const pill = (id, label, selected) => `
        <button type="button" class="wt_bike_btn${selected ? ' wt_bike_btn--active' : ''}" data-wt-action="pick-bike" data-id="${id === null ? '' : id}" aria-pressed="${selected}">${selected ? '✓ ' : ''}${esc(label)}</button>`;
    if (active.length === 0 && d.bikeId == null) {
      return `<div class="wt_variant"><span class="wt_label">Which bike?</span>
        <p class="wt_dim_text">No bikes in the Tire Pressure Garage yet — this ride saves without one. Add a bike there and its miles will add up in the Garage.</p></div>`;
    }
    return `<div class="wt_variant"><span class="wt_label">Which bike?</span>
      ${d.bikeId != null && !taggedActive ? `<p class="wt_dim_text">Tagged: ${staleName ? `${esc(staleName)} (retired)` : 'a bike no longer in the Garage'} — saving keeps those miles there. Pick a bike below to move them.</p>` : ''}
      <div class="wt_bike_group" role="group" aria-label="Which bike">
        ${active.map((b) => pill(b.id, b.name, d.bikeId === b.id)).join('')}
        ${pill(null, 'No bike', d.bikeId == null)}
      </div></div>`;
  }

  function renderLogger() {
    const d = draft;
    const bike = isRideTemplate(d.template);
    const freeRide = isFreeRide(d.template);
    const tpl = bike ? null : templateById(d.template);
    const isHM = d.template === 'Bike1' && d.bikeTag === 'HM';
    const title = freeRide
      ? 'Free Ride'
      : bike
        ? (d.template === 'Bike1' ? (isHM ? 'Half Monty — Fitness Test' : bike1WorkoutTitle(parseBike1Tag(d.bikeTag) || 'FTP1')) : 'Endurance')
        : (tpl ? tpl.title : '');
    const doneCount = d.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);
    const totalCount = d.exercises.reduce((a, e) => a + e.sets.length, 0);
    const canChooseVariant = d.template === 'Bike1' && d.sessionId == null;
    const placeButtons = (places, action) => `
      <div class="wt_place_group wt_place_group--logger" role="group" aria-label="Where">
        ${places.map(([p, label]) => `
        <button type="button" class="wt_place_btn wt_place_btn--dark${d.place === p ? ' wt_place_btn--active-dark' : ''}" data-wt-action="${action}" data-place="${p}" aria-pressed="${d.place === p}">${d.place === p ? '✓ ' : ''}${label}</button>`).join('')}
      </div>`;
    return `
    <div class="wt_logger${restEndsAt != null ? ' wt_logger--resting' : ''}">
      <div class="wt_logger_head">
        <div>
          <p class="wt_kicker">${esc(templateShortName(d.template))} · Week ${d.week} · ${esc(phaseForWeek(d.week).short)}</p>
          <h2 class="wt_logger_title">${esc(title)}</h2>
          <p class="wt_dim_text">${doneCount}/${totalCount} sets done · tap the circle as you finish each ${bike ? 'block' : 'set'}</p>
        </div>
        <button type="button" class="wt_cancel_btn" data-wt-action="cancel-logger" aria-label="Cancel session">✕ Cancel</button>
      </div>
      ${canChooseVariant ? `
      <div class="wt_variant">
        <span class="wt_label">Bike 1 workout</span>
        <div class="wt_place_group wt_place_group--logger" role="group" aria-label="Bike 1 workout choice">
          <button type="button" class="wt_place_btn wt_place_btn--dark${!isHM ? ' wt_place_btn--active-dark' : ''}" data-wt-action="bike1-variant" data-tag="${esc(d.scheduledTag)}" aria-pressed="${!isHM}">${!isHM ? '✓ ' : ''}${esc(bike1WorkoutName(d.scheduledTag))}</button>
          <button type="button" class="wt_place_btn wt_place_btn--dark${isHM ? ' wt_place_btn--active-dark' : ''}" data-wt-action="bike1-variant" data-tag="HM" aria-pressed="${isHM}">${isHM ? '✓ ' : ''}Half Monty — fitness test</button>
        </div>
        <p class="wt_dim_text">${isHM ? 'A ramp test instead of the scheduled progression — the progression stays up next time.' : 'The scheduled progression. Run it in the Wahoo app and log it here.'}</p>
      </div>` : ''}
      <div class="wt_logger_fields">
        <label class="wt_field">
          <span class="wt_label">Date</span>
          <input type="date" aria-label="Session date" value="${esc(d.date)}" data-wt-input="date">
        </label>
        <label class="wt_field">
          <span class="wt_label">Duration (min)</span>
          <input type="number" inputmode="numeric" aria-label="Duration in minutes" placeholder="60" value="${esc(d.durationMin)}" data-wt-input="durationMin">
        </label>
      </div>
      ${bike ? `
      <div class="wt_fit_card">
        <div class="wt_fit_head">
          <div class="wt_fit_text">
            <p class="wt_fit_title">Rode it on the Wahoo?</p>
            <p class="wt_dim_text">${freeRide
              ? "Import the ride's .fit file — date, minutes and place fill in, and its distance, power and heart rate are saved with the session."
              : d.template === 'Bike2'
                ? "Import the ride's .fit file — date and the endurance block's minutes fill in, and its distance, power and heart rate are saved with the session."
                : "Import the ride's .fit file — the date fills in and its distance, power and heart rate are saved with the session. If the file covers the whole workout, every set is ticked for you; a shorter file leaves the sets for you to tick."}</p>
          </div>
          <button type="button" class="wt_fit_btn" data-wt-action="fit-pick">Import .fit</button>
        </div>
        <input type="file" accept=".fit" aria-label="Import Wahoo file (.fit)" data-wt-fit-file hidden>
        ${fitSummary ? `
        <p class="wt_fit_summary">From the file: ${esc(fitSummaryText(fitSummary, freeRide ? (fitSummary.gpsSpreadM > 100 ? 'Outdoors' : 'Trainer') : 'Trainer'))} — check the fields below, then save as usual.${fitBike1Note === 'full' ? ' Full workout in file — all sets ticked.' : fitBike1Note === 'partial' ? ' Partial workout — tick the sets you completed.' : ''}</p>`
        : d.ride ? `
        <p class="wt_dim_text">This session carries imported ride data (${esc(rideMetricsLine(d.ride))}). Importing another file replaces it.</p>` : ''}
        ${fitError ? `<p class="wt_fit_error" role="alert">Couldn't import that file — ${esc(fitError)} You can still log the ride by hand below.</p>` : ''}
      </div>` : ''}
      ${freeRide
        ? `<div class="wt_variant"><span class="wt_label">Where</span>${placeButtons([['trainer', '🚴 Trainer'], ['outdoors', '🌳 Outdoors']], 'logger-place')}</div>`
        : bike
          ? '<div class="wt_variant"><span class="wt_label">Where</span><p class="wt_trainer_fixed">🚴 Trainer</p></div>'
          : `<div class="wt_variant"><span class="wt_label">Where</span>${placeButtons([['gym', '🏋️ Gym'], ['home', '🏠 Home']], 'logger-place')}</div>`}
      ${bike ? renderBikePicker(d) : ''}
      ${!bike ? `<details class="wt_details"><summary>Warm-up (8–10 min)</summary><p>${esc(WARMUP)}</p></details>` : ''}
      <div class="wt_exercises">
      ${d.exercises.map((ex, ei) => {
        const last = lastMapFor([ex.name], d.sessionId).get(ex.name);
        const hint = ex.bike ? fmtBikeLast(last) : fmtLast(last, ex.name);
        const convention = ex.bike ? null : (isPerSide(ex.name) ? 'per-side' : null);
        return `
        <section class="wt_exercise" aria-label="${esc(ex.name)}">
          <div class="wt_exercise_head">
            <h3 class="wt_exercise_name">${esc(ex.name)}</h3>
            <span class="wt_exercise_slot">${esc(ex.slot)}</span>
          </div>
          <div class="wt_guide_row">${guideButton(ex.name)}</div>
          ${ex.label ? `<p class="wt_dim_text">${esc(ex.label)}</p>` : ''}
          ${conventionHint(ex.name) ? `<p class="wt_dim_text">${conventionHint(ex.name)}</p>` : ''}
          ${hint ? `<p class="wt_last_hint">${esc(hint)}</p>` : ''}
          <div class="wt_sets">
          ${ex.sets.map((s, si) => `
            <div class="wt_set_row">
              <button type="button" class="wt_done_btn${s.done ? ' wt_done_btn--done' : ''}" data-wt-action="toggle-done" data-ei="${ei}" data-si="${si}" aria-pressed="${s.done}" aria-label="Mark set ${si + 1} of ${esc(ex.name)} ${s.done ? 'not done' : 'done'}">${s.done ? '✓' : si + 1}</button>
              ${ex.bike ? `
              <div class="wt_stepper wt_stepper--grow">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="minutes" data-delta="${-ex.minutesStep}" aria-label="Decrease minutes for set ${si + 1} of ${esc(ex.name)}">−</button>
                <input type="number" inputmode="numeric" class="wt_set_input" aria-label="Minutes, set ${si + 1} of ${esc(ex.name)}" placeholder="min" value="${esc(s.minutes)}" data-wt-set-input="minutes" data-ei="${ei}" data-si="${si}">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="minutes" data-delta="${ex.minutesStep}" aria-label="Increase minutes for set ${si + 1} of ${esc(ex.name)}">+</button>
              </div>
              ${ex.showWatts ? `
              <div class="wt_stepper">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="watts" data-delta="-5" aria-label="Decrease watts for set ${si + 1} of ${esc(ex.name)}">−</button>
                <input type="number" inputmode="numeric" class="wt_set_input wt_set_input--watts" aria-label="Watts, set ${si + 1} of ${esc(ex.name)}" placeholder="W" value="${esc(s.watts)}" data-wt-set-input="watts" data-ei="${ei}" data-si="${si}">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="watts" data-delta="5" aria-label="Increase watts for set ${si + 1} of ${esc(ex.name)}">+</button>
              </div>` : ''}` : `
              <div class="wt_stepper wt_stepper--grow">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="load" data-delta="-5" aria-label="Decrease load for set ${si + 1} of ${esc(ex.name)}">−</button>
                <input type="number" inputmode="decimal" class="wt_set_input" aria-label="Load in pounds${isTwoImplement(ex.name) ? ' each' : ''}, set ${si + 1} of ${esc(ex.name)}" placeholder="${isTwoImplement(ex.name) ? 'lb each' : 'lb'}" value="${esc(s.load)}" data-wt-set-input="load" data-ei="${ei}" data-si="${si}">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="load" data-delta="5" aria-label="Increase load for set ${si + 1} of ${esc(ex.name)}">+</button>
              </div>
              <div class="wt_stepper">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="reps" data-delta="-1" aria-label="Decrease reps for set ${si + 1} of ${esc(ex.name)}">−</button>
                <input type="number" inputmode="numeric" class="wt_set_input wt_set_input--reps" aria-label="Reps${convention === 'per-side' ? ' per side' : ''}, set ${si + 1} of ${esc(ex.name)}" placeholder="${convention === 'per-side' ? 'reps/side' : 'reps'}" value="${esc(s.reps)}" data-wt-set-input="reps" data-ei="${ei}" data-si="${si}">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="reps" data-delta="1" aria-label="Increase reps for set ${si + 1} of ${esc(ex.name)}">+</button>
              </div>`}
              <input type="number" inputmode="decimal" step="0.5" class="wt_set_input wt_set_input--rpe" aria-label="RPE, set ${si + 1} of ${esc(ex.name)}" placeholder="RPE" value="${esc(s.rpe)}" data-wt-set-input="rpe" data-ei="${ei}" data-si="${si}">
            </div>`).join('')}
          </div>
          <div class="wt_set_actions">
            <button type="button" class="wt_small_btn" data-wt-action="add-set" data-ei="${ei}">+ Add set</button>
            ${ex.sets.length > 1 ? `<button type="button" class="wt_small_btn" data-wt-action="remove-set" data-ei="${ei}">− Remove set</button>` : ''}
          </div>
        </section>`;
      }).join('')}
      </div>
      ${!bike ? `
      <section class="wt_cooldown" aria-label="Cool-down stretches">
        <div class="wt_cooldown_head">
          <h3 class="wt_cooldown_title">Cool-down</h3>
          <span class="wt_cooldown_count" data-wt-cooldown-count>${d.cooldown.filter((c) => c.done).length}/${d.cooldown.length}</span>
        </div>
        <p class="wt_dim_text">Six stretches, about 5½ minutes. Optional — save whenever you're ready, done or not.</p>
        <div class="wt_cooldown_rows">
        ${d.cooldown.map((c, ci) => {
          const t = cooldownTimer && cooldownTimer.index === ci ? cooldownTimer : null;
          return `
          <div class="wt_cooldown_row">
            <button type="button" class="wt_done_btn${c.done ? ' wt_done_btn--done' : ''}" data-wt-action="cooldown-toggle" data-ci="${ci}" data-wt-cooldown-check="${ci}" aria-pressed="${c.done}" aria-label="Mark ${esc(c.name)} ${c.done ? 'not done' : 'done'}">${c.done ? '✓' : ''}</button>
            <div class="wt_cooldown_text">
              <p class="wt_cooldown_name">${esc(c.name)} <span class="wt_cooldown_dur">${c.seconds} s${c.sides === 2 ? ' / side' : ''}<span data-wt-cooldown-status="${ci}">${t && t.phase === 'running' && c.sides === 2 ? ` · side ${t.side} of 2` : t && t.phase === 'switch' ? ' · side 1 done' : ''}</span></span></p>
              <p class="wt_cooldown_cue">${esc(c.cue)}</p>
              ${guideButton(c.name, true)}
            </div>
            <button type="button" class="wt_cooldown_timer${t && t.phase === 'running' ? ' wt_cooldown_timer--running' : t ? ' wt_cooldown_timer--ready' : ''}" data-wt-action="cooldown-timer" data-ci="${ci}" data-wt-cooldown-timer="${ci}" aria-label="${esc(cooldownTimerLabel(ci))}">${esc(cooldownTimerText(ci))}</button>
          </div>`;
        }).join('')}
        </div>
      </section>` : ''}
      <div class="wt_feeling_block">
        <span class="wt_label">How did it feel?</span>
        <div class="wt_feelings" role="group" aria-label="Session feeling — choose any that apply">
          ${FEELINGS.map((f) => { const active = feelingTokens(d.feeling).includes(f); return `<button type="button" class="wt_feeling${active ? ' wt_feeling--active' : ''}" data-wt-action="feeling" data-feeling="${esc(f)}" aria-pressed="${active}">${esc(f)}</button>`; }).join('')}
        </div>
        <label class="wt_field wt_field--notes">
          <span class="wt_label">Notes</span>
          <textarea rows="2" aria-label="Session notes" placeholder="Anything worth remembering — a swap, a sore knee, a load that moved easy…" data-wt-input="notes">${esc(d.notes)}</textarea>
        </label>
      </div>
      ${draftError ? `<p class="wt_error" role="alert">${esc(draftError)}</p>` : ''}
      <div class="wt_save_bar">
        <button type="button" class="wt_save_btn" data-wt-action="save-session" ${savedFlash ? 'disabled' : ''}>${savedFlash ? '✓ Saved' : (d.sessionId != null ? 'Save changes' : 'Finish & save session')}</button>
        <p class="wt_save_note">${doneCount} of ${totalCount} sets marked done — only done sets count toward progress.</p>
      </div>
      ${renderRestBar()}
    </div>`;
  }

  /**
   * Applies a parsed FIT ride to the open bike draft (mutates it) and
   * returns the Bike 1 note: 'full' | 'partial' | null. Every bike template
   * gets the ride's date (from its start, local time) and its parsed
   * metrics, which ride along on the draft and are stored on save. What
   * else the file fills in depends on the template:
   * - Free Ride: minutes from the timer time, and place from the GPS spread
   *   (>100 m of movement = outdoors, otherwise trainer).
   * - Bike 2: the endurance block's minutes from the timer time (any extra
   *   set the user added, like a flush spin, is left alone). Place stays
   *   Trainer — no GPS detection for the prescribed bike days.
   * - Bike 1 (progressions and Half Monty alike): the prescribed sets stay
   *   exactly as planned UNLESS the file's timer time covers at least 95% of
   *   the variant's planned Wahoo-clock total (see bike1PlannedWahooSeconds)
   *   — then Wahoo ran the workout start to finish, so every set is
   *   pre-ticked done (prescribed minutes untouched) and the note says
   *   'full'. Below the threshold the note is 'partial'. Either way the
   *   progression tag and FTP/MAP alternation never see the import.
   */
  function applyFitRideToDraft(d, ride) {
    const minutes = String(Math.round(ride.timerSeconds / 60));
    const plannedSeconds = d.template === 'Bike1' ? bike1PlannedWahooSeconds(d.bikeTag) : null;
    const autoTick = plannedSeconds != null && ride.timerSeconds >= 0.95 * plannedSeconds;
    const metrics = rideMetricsToStore(d.template, ride);
    d.date = localDateISO(ride.startMs);
    d.ride = metrics;
    if (isFreeRide(d.template)) {
      d.place = ride.gpsSpreadM > 100 ? 'outdoors' : 'trainer';
      const first = d.exercises[0]?.sets[0];
      if (first) first.minutes = minutes;
    } else if (d.template === 'Bike2') {
      const endurance = d.exercises.find((e) => e.slot === 'Endurance');
      const first = endurance?.sets[0];
      if (first) first.minutes = minutes;
    } else if (autoTick) {
      for (const e of d.exercises) for (const s of e.sets) s.done = true;
    }
    return plannedSeconds == null ? null : autoTick ? 'full' : 'partial';
  }

  // Reads a Wahoo .fit file and pre-fills the bike draft from it. A file
  // that won't parse shows a plain error and changes nothing. The result
  // (or the error) is applied only if this read is still the current one
  // and its destination draft is still open — a slow read must never land
  // on a different workout the user has since moved to.
  async function importFitFile(file) {
    const target = draft;
    const seq = ++fitImportSeq;
    fitError = '';
    try {
      const ride = parseFitRide(await file.arrayBuffer());
      if (seq !== fitImportSeq || draft !== target) return;
      fitSummary = ride;
      fitBike1Note = applyFitRideToDraft(target, ride);
    } catch (e) {
      if (seq !== fitImportSeq || draft !== target) return;
      fitSummary = null;
      fitBike1Note = null;
      fitError = e instanceof Error ? e.message : "Couldn't read that file.";
    }
    render();
  }

  function resetFitState() {
    fitImportSeq += 1;
    fitSummary = null;
    fitError = '';
    fitBike1Note = null;
  }

  function saveDraft() {
    const d = draft;
    if (!d) return;
    // Saving freezes this draft: a FIT read still in flight must not land
    // on it afterwards.
    fitImportSeq += 1;
    if (!isRealDate(d.date)) { draftError = 'Pick a valid date for this session.'; render(); return; }
    const existing = d.sessionId != null ? sessions().find((s) => s.id === d.sessionId) : null;
    // Recheck storage before writing: another tab may have saved since this
    // instance loaded, and writing this instance's whole list would erase
    // those sessions. The change is planned against the fresh list instead.
    const fresh = loadState();
    if (fresh.status !== 'ok' || !fresh.data) { store = fresh; draft = null; render(); return; }
    const sessionObj = draftToSession(d, existing ? existing.id : 0, new Date().toISOString());
    const planned = planSessionChange(fresh.data.sessions, { type: 'upsert', session: sessionObj, mustExist: Boolean(existing) });
    if (planned === null) {
      store = { status: 'ok', data: fresh.data };
      draft.sessionId = null;
      draftError = 'That session was deleted in another tab — your workouts have been refreshed, and saving now will add this as a new session.';
      render();
      return;
    }
    const reason = validateSession(planned.session);
    if (reason) { store = { status: 'ok', data: fresh.data }; draftError = `Couldn't save: ${reason}.`; render(); return; }
    const nextData = { version: STORAGE_VERSION, sessions: planned.sessions };
    if (!saveData(nextData)) {
      store = { status: 'ok', data: fresh.data };
      draftError = "Couldn't save — this device's storage refused the write. Your logged workouts are unchanged.";
      render();
      return;
    }
    store = { status: 'ok', data: nextData };
    draftError = '';
    clearRestTimer();
    clearCooldownTimer();
    savedFlash = true;
    render();
    if (savedTimer != null) window.clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => {
      savedFlash = false;
      draft = null;
      currentView = 'history';
      render();
    }, 900);
  }

  /* ---------------- History ---------------- */

  function renderHistory() {
    const all = sessions();
    // LLT-style: a history item opens its own page rather than expanding
    // inline. A stale id (session deleted elsewhere) falls back to the list.
    if (detailId != null) {
      const full = all.find((x) => x.id === detailId);
      if (full) return renderSessionPage(full);
      detailId = null;
    }
    const rows = sortSessionsDesc(all).map(summarizeSession);
    if (rows.length === 0) {
      return `<div class="wt_empty">
        <p class="wt_empty_title">No sessions yet</p>
        <p class="wt_empty_text">Head to Start, tap a day, and log your first one. It takes under a minute once the lifting is done — the loads are pre-filled from last time after that.</p>
      </div>`;
    }
    return `<div class="wt_rows">${rows.map((s) => `
      <div class="wt_history_item">
        <button type="button" class="wt_history_toggle" data-wt-action="open-session" data-id="${s.id}" aria-label="View ${esc(templateShortName(s.template))} session on ${esc(prettyDate(s.date))}">${sessionRowHtml(s)}<span class="wt_history_chev" aria-hidden="true">›</span></button>
      </div>`).join('')}</div>`;
  }

  function renderSessionPage(full) {
    const s = summarizeSession(full);
    const ride = isRideTemplate(full.template);
    const placeLabel = full.place === 'gym' ? 'Gym' : full.place === 'trainer' ? 'Trainer' : full.place === 'outdoors' ? 'Outdoors' : 'Home';
    // Meta line carries one ride fact right after the place, where the
    // line's ellipsis truncation can't hide it: distance (miles only) for
    // an outdoor ride that has one, otherwise total time in plain minutes.
    // The set lines and Duration line below carry the rest.
    const metaFact = !ride ? ''
      : (full.place === 'outdoors' && full.distanceKm != null) ? ` · ${fmtMiles(full.distanceKm)}`
      : (s.totalMinutes > 0 ? ` · ${Math.round(s.totalMinutes)} mins` : '');
    return `
    <div class="wt_history_page">
      <button type="button" class="wt_back_btn" data-wt-action="close-session">← All Sessions</button>
      <h3 class="wt_page_title">${esc(templateShortName(full.template))} · ${esc(prettyDate(full.date))}</h3>
      <p class="wt_row_meta">${placeLabel}${metaFact} · Week ${full.week} · ${esc(full.phase)}${full.feeling ? ` · ${esc(full.feeling)}` : ''} · ${s.doneSets}/${s.totalSets} sets</p>
      <div class="wt_history_detail">
        ${full.exercises.map((e) => `
        <div class="wt_detail_ex">
          <div class="wt_detail_head">
            <p class="wt_detail_name">${esc(e.name)}</p>
            ${guideButton(e.name, true)}
          </div>
          <p class="wt_detail_sets">${e.sets.filter((x) => x.done).map((x) => ride
            ? `${x.minutes ?? '—'} min${x.watts != null ? ` @ ${x.watts} W` : ''}${x.rpe != null ? ` · RPE ${x.rpe}` : ''}`
            : `${x.loadLb ?? 'BW'}${x.loadLb != null ? ` lb${isTwoImplement(e.name) ? ' each' : ''}` : ''} × ${x.reps ?? '—'}${isPerSide(e.name) ? '/side' : ''}${x.rpe != null ? ` @${x.rpe}` : ''}`).join(' · ') || 'No completed sets'}</p>
        </div>`).join('')}
        ${cooldownSummary(full) ? `
        <div class="wt_cooldown_detail">
          <p class="wt_cooldown_detail_line">Cool-down ${cooldownSummary(full).done}/${cooldownSummary(full).total}</p>
          ${full.cooldown.some((c) => c.done) ? `<p class="wt_detail_sets">${esc(full.cooldown.filter((c) => c.done).map((c) => c.name).join(' · '))}</p>` : ''}
        </div>` : ''}
        ${full.notes ? `<p class="wt_detail_notes">“${esc(full.notes)}”</p>` : ''}
        ${full.durationMin != null ? `<p class="wt_dim_text">Duration: ${fmtDuration(full.durationMin)}</p>` : ''}
        ${rideMetricsLine(full) ? `
        <div class="wt_ride_metrics">
          <p class="wt_ride_metrics_title">Ride Metrics</p>
          <p class="wt_ride_metrics_line">${esc(rideMetricsLine(full))}</p>
        </div>` : ''}
        <div class="wt_detail_actions">
          <button type="button" class="wt_primary_btn" data-wt-action="edit-session" data-id="${full.id}">Edit session</button>
          ${confirmDeleteId === full.id ? `
          <button type="button" class="wt_danger_btn" data-wt-action="delete-session" data-id="${full.id}">Yes, delete</button>
          <button type="button" class="wt_small_btn" data-wt-action="cancel-delete">Keep it</button>`
          : `<button type="button" class="wt_small_btn wt_delete_btn" data-wt-action="confirm-delete" data-id="${full.id}">Delete</button>`}
        </div>
      </div>
    </div>`;
  }

  /* ---------------- Progress ---------------- */

  // Short bar date: "Dec 22" — prettyDate's weekday is too wide
  // under a bar.
  function shortDate(iso) {
    return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  // Simple labelled bars instead of the old line chart with 9px
  // axes: every bar carries its value on top and its date below, so
  // the page reads without decoding a scale. `kind` picks the fill:
  // green for strength, amber for the bike (the History card accent
  // colours).
  function barsHtml(items, kind, ariaLabel) {
    const max = Math.max(...items.map((i) => i.value), 0);
    return `<div class="wt_bars" role="img" aria-label="${esc(ariaLabel)}">${items.map((i) => {
      const pct = max > 0 && i.value > 0 ? Math.max(8, Math.round((i.value / max) * 100)) : 0;
      return `
        <div class="wt_bar">
          <span class="wt_bar_value">${esc(i.label)}</span>
          <span class="wt_bar_track"><span class="wt_bar_fill wt_bar_fill--${kind}" style="height:${pct}%"></span></span>
          <span class="wt_bar_date">${esc(i.date)}</span>
        </div>`;
    }).join('')}
      </div>`;
  }

  // Progress (redesign, Chief 2026-12-23): the old page opened on a
  // bodyweight exercise with nothing to chart, counted only Bike 1 /
  // Bike 2 minutes (Free Ride — nearly all real riding — never
  // showed), and repeated itself in tiny type. Now: This Week tiles,
  // a Best Load card with tappable exercise chips (weighted exercises
  // only, no dropdown) and per-session bars, and an On the Bike card
  // over the last four weeks counting every ride at its clock time.
  // Sections appear only when their data exists; no filler tiles.
  function renderProgress() {
    const all = sessions();
    if (all.length === 0) {
      return `<div class="wt_empty">
        <p class="wt_empty_title">Nothing to show yet</p>
        <p class="wt_empty_text">Log a session from Start and this page fills in: your week at a glance, your best loads climbing, and your time on the bike.</p>
      </div>`;
    }
    let html = '';

    const week = getThisWeek(all);
    const weekTiles = [['Sessions', `${week.sessions}`]];
    if (week.minutes > 0) weekTiles.push(['Time', fmtDuration(week.minutes)]);
    if (week.volume > 0) weekTiles.push(['Volume', `${Math.round(week.volume).toLocaleString()} lb`]);
    html += `
    <h3 class="wt_progress_label">This Week</h3>
    ${tilesHtml(weekTiles)}`;

    const options = listWeightedExercises(all);
    if (options.length > 0) {
      // Default to a main lift when one is logged, else the most
      // recently trained exercise.
      const active = selectedExercise && options.includes(selectedExercise)
        ? selectedExercise
        : MAIN_LIFTS.find((m) => options.includes(m)) ?? options[0];
      // A full program logs 15+ weighted exercises; wrapping every
      // chip would bury the card. Show the six most recent (the
      // active chip always among them) behind a Show all toggle.
      const CHIP_LIMIT = 6;
      let shownChips = progressChipsExpanded ? options : options.slice(0, CHIP_LIMIT);
      if (!shownChips.includes(active)) shownChips = [...shownChips.slice(0, CHIP_LIMIT - 1), active];
      const points = getProgressPoints(all, active).filter((p) => p.bestLoad != null && p.bestLoad > 0);
      // Never assume a point exists: an empty series renders the
      // chips with a plain note instead of throwing on lastP.
      const first = points[0] ?? null;
      const lastP = points[points.length - 1] ?? null;
      const delta = points.length > 1 ? lastP.bestLoad - first.bestLoad : 0;
      const unit = isTwoImplement(active) ? 'lb each' : isPerSide(active) ? 'lb / side' : 'lb';
      const shown = points.slice(-8);
      html += `
    <h3 class="wt_progress_label">Strength — Best Load</h3>
    <section class="wt_card wt_progress_card" aria-label="Strength best load">
      <div class="wt_chips" role="group" aria-label="Exercise">
        ${shownChips.map((n) => `<button type="button" class="wt_chip${n === active ? ' wt_chip--active' : ''}" data-wt-action="progress-exercise" data-name="${esc(n)}" aria-pressed="${n === active}">${esc(n)}</button>`).join('')}
        ${options.length > CHIP_LIMIT ? `<button type="button" class="wt_chip wt_chip--toggle" data-wt-action="progress-chips-toggle" aria-expanded="${progressChipsExpanded}">${progressChipsExpanded ? 'Show fewer' : `Show all ${options.length}`}</button>` : ''}
      </div>
      ${lastP ? `
      <p class="wt_progress_big">${lastP.bestLoad} <span>${unit}</span>${delta !== 0 ? ` <span class="wt_progress_delta ${delta > 0 ? 'wt_delta_good' : 'wt_delta_bad'}">${delta > 0 ? '▲ +' : '▼ −'}${Math.abs(delta)} since ${esc(shortDate(first.date))}</span>` : ''}</p>
      <p class="wt_progress_sub">Best set ${lastP.bestLoad} ${unit}${lastP.bestSetReps != null ? ` × ${lastP.bestSetReps}${isPerSide(active) ? '/side' : ''}` : ''} · ${esc(prettyDate(lastP.date))}</p>
      ${barsHtml(
        // Past five bars "Dec 22" collides at phone width; M/D fits.
        shown.map((p) => ({ value: p.bestLoad, label: `${p.bestLoad}`, date: shown.length > 5 ? `${Number(p.date.slice(5, 7))}/${Number(p.date.slice(8, 10))}` : shortDate(p.date) })),
        'strength',
        `Best load per session for ${active}: ${shown.map((p) => `${p.bestLoad} ${unit} on ${prettyDate(p.date)}`).join(', ')}`,
      )}
      ${points.length > shown.length ? `<p class="wt_progress_note">Showing the last ${shown.length} of ${points.length} sessions.</p>` : ''}` : '<p class="wt_progress_note">No weighted sets logged for this exercise yet.</p>'}
    </section>`;
    }

    const bike = getBikeWeeks(all);
    if (bike.rides > 0) {
      const bikeTiles = [['Rides', `${bike.rides}`]];
      if (bike.minutes > 0) bikeTiles.push(['Time', fmtDuration(bike.minutes)]);
      if (bike.bestNp != null) bikeTiles.push(['Best NP', `${bike.bestNp} W`]);
      html += `
    <h3 class="wt_progress_label">On the Bike — Last 4 Weeks</h3>
    <section class="wt_card wt_progress_card" aria-label="On the bike, last 4 weeks">
      ${tilesHtml(bikeTiles)}
      ${barsHtml(
        bike.weeks.map((w) => ({ value: w.minutes, label: fmtDuration(w.minutes), date: shortDate(w.start) })),
        'bike',
        `Ride time per week: ${bike.weeks.map((w) => `${fmtDuration(w.minutes)} in the week of ${prettyDate(w.start)}`).join(', ')}`,
      )}
      <p class="wt_progress_note">All rides count — Bike 1, Bike 2 and Free Ride, using the Wahoo clock time.</p>
    </section>`;
    }
    return html;
  }

  /* ---------------- Settings ---------------- */

  function renderSettings() {
    const restSeconds = loadRestSeconds();
    return `
    <div class="wt_settings">
      <h2 class="wt_logger_title">Settings</h2>
      <section class="wt_card">
        <h3 class="wt_section_title">Rest timer</h3>
        <p class="wt_dim_text">One rest duration for every set, starting when you mark a set done. Changing it applies from the next rest.</p>
        <div class="wt_rest_options" role="group" aria-label="Rest timer duration">
          ${REST_SECOND_OPTIONS.map((sec) => `<button type="button" class="wt_rest_option${sec === restSeconds ? ' wt_rest_option--active' : ''}" data-wt-action="rest-seconds" data-seconds="${sec}" aria-pressed="${sec === restSeconds}">${sec === restSeconds ? '✓ ' : ''}${fmtRestSeconds(sec)}</button>`).join('')}
        </div>
      </section>
      <section class="wt_card">
        <p class="wt_dim_text">Workout Tracker stores your workout data on this device.</p>
        <button type="button" class="wt_primary_btn" data-wt-action="export">Download workout JSON</button>
        <p class="wt_dim_text" data-wt-export-status role="status"></p>
        <button type="button" class="wt_primary_btn" data-wt-action="import-pick">Import workout JSON</button>
        <input type="file" accept=".json,application/json" data-wt-import-file hidden>
        ${pendingImport ? `
        <p class="wt_dim_text" role="alert">This tracker already has sessions. Importing replaces all of them with the file's sessions.</p>
        <div class="wt_detail_actions">
          <button type="button" class="wt_danger_btn" data-wt-action="import-confirm">Replace everything &amp; import</button>
          <button type="button" class="wt_small_btn" data-wt-action="import-cancel">Cancel import</button>
        </div>` : ''}
        <p class="wt_dim_text" data-wt-import-status role="status">${esc(settingsMsg)}</p>
      </section>
      <section class="wt_card">
        <h3 class="wt_section_title">Reset workout data</h3>
        <p class="wt_dim_text">Permanently clear all logged sessions on this installation. Other apps and devices are unaffected.</p>
        ${confirmReset ? `
        <div class="wt_detail_actions">
          <button type="button" class="wt_danger_btn" data-wt-action="reset-confirm">Yes, reset everything</button>
          <button type="button" class="wt_small_btn" data-wt-action="reset-cancel">Keep my data</button>
        </div>` : `<button type="button" class="wt_primary_btn wt_primary_btn--danger" data-wt-action="reset">Reset Workout Data</button>`}
      </section>
    </div>`;
  }

  function renderProtected() {
    return `
    <div class="wt_settings">
      <h2 class="wt_logger_title">Workout Tracker</h2>
      <section class="wt_card">
        <p role="alert">Stored workout data could not be read or is unsupported. Editing is disabled to protect it. You can download the stored value below.</p>
        <button type="button" class="wt_primary_btn" data-wt-action="export-raw">Download stored workout data</button>
        <p class="wt_dim_text" data-wt-export-status role="status"></p>
      </section>
    </div>`;
  }

  /* ---------------- Guide sheet ---------------- */

  function motionStageHtml(name) {
    const guide = MOTION_GUIDES[name];
    const file = ILLUSTRATIONS[name];
    if (!guide || !file) return '';
    const src = `assets/workout-tracker/${file}`;
    const { split, imgW, imgH } = guide;
    const wide = Math.max(split, 1 - split);
    const imgSizePct = 100 / wide;
    const poseW = imgW;
    const poseH = wide * imgH;
    const poseAspect = poseW / poseH;
    const stageAspect = 1001 / 1290.5;
    const winW = poseAspect <= stageAspect ? (poseAspect / stageAspect) * 100 : 100;
    const winH = poseAspect <= stageAspect ? 100 : (stageAspect / poseAspect) * 100;
    const winStyle = `position:absolute;left:${((100 - winW) / 2).toFixed(3)}%;top:${((100 - winH) / 2).toFixed(3)}%;width:${winW.toFixed(3)}%;height:${winH.toFixed(3)}%`;
    const startStyle = `position:absolute;left:0;top:0;width:100%;height:${imgSizePct}%;max-width:none;clip-path:inset(0 0 ${((1 - split) * 100).toFixed(3)}% 0)`;
    const finishStyle = `position:absolute;left:0;top:${100 - imgSizePct}%;width:100%;height:${imgSizePct}%;max-width:none;clip-path:inset(${(split * 100).toFixed(3)}% 0 0 0)`;
    return `
    <div class="wt_motion_box">
      <div class="wt_motion_stage" style="aspect-ratio:1001/1290.5" role="img" aria-label="Motion guide for ${esc(name)}: crossfading between the start and finish poses of the guide image" data-wt-motion-stage>
        <div style="${winStyle}">
          <div class="wt_motion_layer wt_motion_layer--start" data-wt-motion-layer="0"><img src="${src}" alt="" style="${startStyle}" draggable="false"></div>
          <div class="wt_motion_layer wt_motion_layer--finish" data-wt-motion-layer="1"><img src="${src}" alt="" style="${finishStyle}" draggable="false"></div>
        </div>
      </div>
      <div class="wt_motion_bar">
        <p class="wt_motion_caption"><span class="wt_motion_word">Motion</span> <span class="wt_motion_pose" data-wt-motion-pose>Start</span></p>
        <button type="button" class="wt_motion_toggle" data-wt-action="motion-toggle" aria-pressed="${motionPlaying}" aria-label="${motionPlaying ? 'Pause' : 'Play'} motion guide for ${esc(name)}">${motionPlaying ? '⏸ Pause' : '▶ Play'}</button>
      </div>
    </div>`;
  }

  function renderGuideSheet() {
    const name = demoName;
    const info = DEMOS[name];
    if (!info) return '';
    const file = ILLUSTRATIONS[name];
    const endWord = name === 'Core circuit — dead bug / side plank / suitcase carry' ? 'extended' : 'finish';
    return `
    <div class="wt_sheet_wrap" role="dialog" aria-modal="true" aria-label="Demo for ${esc(name)}">
      <button type="button" class="wt_sheet_backdrop" data-wt-action="close-guide" aria-label="Close demo"></button>
      <div class="wt_sheet">
        <div class="wt_sheet_head">
          <div>
            <h3 class="wt_sheet_title">${esc(name)}</h3>
            <p class="wt_sheet_sub">${COOLDOWN_STRETCHES.some((c) => c.name === name) ? 'Illustrated guide' : `${esc(demoPlaceLabel)} version · Illustrated guide`}</p>
          </div>
          <button type="button" class="wt_cancel_btn" data-wt-action="close-guide" aria-label="Close demo for ${esc(name)}">✕ Close</button>
        </div>
        ${motionStageHtml(name)}
        ${file ? `
        <div class="wt_guide_static">
          <div class="wt_guide_frame">
            <img src="assets/workout-tracker/${file}" alt="Illustration of ${esc(name)}: start position on top, ${endWord} position below, worked muscles highlighted in red">
          </div>
          <p class="wt_guide_caption">Start (top) ↓ ${endWord} (bottom)</p>
        </div>` : ''}
        <h4 class="wt_label wt_label--spaced">Form cues</h4>
        <ul class="wt_cues">${info.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
        <p class="wt_watchout"><strong>Watch out:</strong> ${esc(info.mistake)}</p>
      </div>
    </div>`;
  }

  /* ---------------- render + motion ---------------- */

  function stopMotion() {
    if (motionTimer != null) { window.clearInterval(motionTimer); motionTimer = null; }
  }

  function startMotion() {
    stopMotion();
    if (!demoName || !motionPlaying || !root) return;
    motionTimer = window.setInterval(() => {
      motionPose = motionPose === 0 ? 1 : 0;
      const startLayer = root.querySelector('[data-wt-motion-layer="0"]');
      const finishLayer = root.querySelector('[data-wt-motion-layer="1"]');
      const poseLabel = root.querySelector('[data-wt-motion-pose]');
      if (!startLayer || !finishLayer) { stopMotion(); return; }
      startLayer.style.opacity = motionPose === 0 ? '1' : '0';
      finishLayer.style.opacity = motionPose === 1 ? '1' : '0';
      if (poseLabel) poseLabel.textContent = motionPose === 0 ? 'Start' : 'Finish';
    }, 1450);
  }

  function render() {
    if (!root) return;
    if (!draft) { clearRestTimer(); clearCooldownTimer(); }
    // Returning from Settings to an already-Ready timer pulses the
    // frame once, same as the pill; capture before renderRestBar
    // consumes the request. Renders while Settings is open keep the
    // steady frame (it stays up over Settings until dismissed).
    const framePulse = !settingsOpen && Boolean(draft)
      && restRemainingMs() != null && restRemainingMs() <= 0 && restPulseRequested;
    stopMotion();
    if (savedTimer != null && !draft) { window.clearTimeout(savedTimer); savedTimer = null; }
    let html;
    if (store.status === 'blocked') {
      html = renderProtected();
    } else if (settingsOpen) {
      html = renderSettings();
    } else if (draft) {
      html = renderLogger();
    } else {
      html = `${renderTabs()}${currentView === 'start' ? renderStart() : currentView === 'history' ? renderHistory() : renderProgress()}`;
    }
    if (demoName) html += renderGuideSheet();
    root.innerHTML = html;
    syncRestFrame(framePulse);
    // The History session page is a separate screen from the list, so the
    // list/session distinction belongs in the key: opening a session (or
    // returning to All Sessions) resets scroll like any page entry, while
    // same-screen re-renders (delete confirmations, edits in place) do not.
    const historyKey = currentView === 'history' ? (detailId != null ? `session-${detailId}` : 'list') : '';
    // The guide sheet is a fixed overlay, not a screen: demoName stays
    // out of the key, or opening/closing a guide resets the page scroll
    // to the top and the exercise you were looking at is lost.
    const viewKey = `${currentView}:${settingsOpen ? 'settings' : draft ? 'logger' : ''}:${historyKey}`;
    if (viewKey !== lastViewKey) {
      lastViewKey = viewKey;
      // Only scroll the document when LWWT is the shell's active view — a
      // delayed render (e.g. the post-save confirmation settling after the
      // user returned to the launcher) must not yank another view's scroll.
      const shellView = document.getElementById('workout-tracker-view');
      if (!shellView || !shellView.hidden) window.scrollTo(0, 0);
    }
    if (demoName && motionPlaying) {
      const finishLayer = root.querySelector('[data-wt-motion-layer="1"]');
      if (finishLayer) finishLayer.style.opacity = motionPose === 1 ? '1' : '0';
      startMotion();
    }
  }

  function openGuide(name, placeLabel) {
    if (!DEMOS[name]) return;
    demoName = name;
    demoPlaceLabel = placeLabel;
    motionPose = 0;
    motionPlaying = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    render();
  }

  /* ---------------- export / import ---------------- */

  async function downloadJson(filename, text, statusSelector) {
    const status = root.querySelector(statusSelector);
    try {
      const result = await window.LandosWorldExport.exportTextFile({ filename, text });
      if (status) {
        status.textContent = !result.completed
          ? 'Export cancelled.'
          : result.method === 'download'
            ? 'Export download requested.'
            : 'Export complete.';
      }
    } catch {
      if (status) status.textContent = 'Unable to export workout data. Please try again.';
    }
  }

  function doExport() {
    downloadJson(`workout-tracker-${todayISO()}.json`, JSON.stringify(buildExport(store.data), null, 2), '[data-wt-export-status]');
  }

  function doExportRaw() {
    const storage = getStorage();
    let raw = null;
    try { raw = storage ? storage.getItem(STORAGE_KEY) : null; } catch { raw = null; }
    const status = root.querySelector('[data-wt-export-status]');
    if (raw === null) { if (status) status.textContent = 'No saved workout data to export.'; return; }
    downloadJson(`workout-tracker-stored-${todayISO()}.json`, raw, '[data-wt-export-status]');
  }

  // A successful import replaces the stored sessions underneath any
  // edit draft preserved under the Settings overlay. That draft is a
  // snapshot of the pre-import session: saving it afterwards would
  // silently overwrite the imported version of the same session ID
  // (or resurrect a session the replacement removed). Discard the
  // edit draft instead, and say so in the import message — the
  // imported data wins, nothing is lost silently. A live (new)
  // workout draft is untouched: it has no stored session to clobber.
  function invalidateEditDraftAfterImport(importedSessions, replacedAll) {
    if (!draft || draft.sessionId == null) return false;
    if (!replacedAll && !importedSessions.some((x) => x.id === draft.sessionId)) return false;
    draft = null;
    draftError = '';
    confirmDeleteId = null;
    resetFitState();
    clearRestTimer();
    clearCooldownTimer();
    savedFlash = false;
    return true;
  }

  async function handleImportFile(file) {
    pendingImport = null;
    let value;
    try {
      value = JSON.parse(await file.text());
    } catch {
      settingsMsg = 'Unable to read this file as workout JSON.';
      render();
      return;
    }
    const prepared = prepareImport(store.data, value, { replace: false });
    if (!prepared.ok && prepared.needsReplace) {
      pendingImport = value;
      settingsMsg = '';
      render();
      return;
    }
    if (!prepared.ok) {
      settingsMsg = prepared.error;
      render();
      return;
    }
    if (replaceIsStale()) {
      store = loadState();
      settingsMsg = 'Your workouts changed in another tab since this page loaded, so the import was stopped to avoid overwriting them. Your list has been refreshed — please review it and import again.';
      render();
      return;
    }
    if (!saveData(prepared.data)) {
      settingsMsg = "Unable to import — this device's storage refused the write. Your existing workouts are unchanged.";
      render();
      return;
    }
    store = { status: 'ok', data: prepared.data };
    const draftDiscarded = invalidateEditDraftAfterImport(prepared.data.sessions, false);
    settingsMsg = `Imported ${prepared.data.sessions.length} session${prepared.data.sessions.length === 1 ? '' : 's'}.${draftDiscarded ? ' The session you were editing was replaced by this import, so that edit draft was discarded to avoid overwriting the imported version.' : ''}`;
    render();
  }

  function confirmPendingImport() {
    if (!pendingImport) return;
    const prepared = prepareImport(store.data, pendingImport, { replace: true });
    pendingImport = null;
    if (!prepared.ok) { settingsMsg = prepared.error; render(); return; }
    if (replaceIsStale()) {
      store = loadState();
      settingsMsg = 'Your workouts changed in another tab since this page loaded, so the import was stopped to avoid overwriting them. Your list has been refreshed — please review it and import again.';
      render();
      return;
    }
    if (!saveData(prepared.data)) {
      settingsMsg = "Unable to import — this device's storage refused the write. Your existing workouts are unchanged.";
      render();
      return;
    }
    store = { status: 'ok', data: prepared.data };
    const draftDiscarded = invalidateEditDraftAfterImport(prepared.data.sessions, true);
    settingsMsg = `Imported ${prepared.data.sessions.length} session${prepared.data.sessions.length === 1 ? '' : 's'} — previous sessions were replaced.${draftDiscarded ? ' The session you were editing was replaced by this import, so that edit draft was discarded to avoid overwriting the imported version.' : ''}`;
    render();
  }

  // The gear (and any in-app settings toggle) flips the overlay only.
  // Draft, logged sets, FIT state and a running rest timer all survive
  // the round-trip untouched; closing returns to exactly what was open.
  function toggleSettings() {
    // Returning from Settings to an already-expired timer replays the
    // Ready pulse (pill + frame), same as returning from another LsW
    // app — whether it expired before Settings opened or while it was
    // open. Opening Settings never pulses.
    if (settingsOpen && draft && restRemainingMs() != null && restRemainingMs() <= 0) {
      restPulseRequested = true;
    }
    settingsOpen = !settingsOpen;
    const gear = document.getElementById('lwwt_settings_toggle');
    if (gear) gear.setAttribute('aria-expanded', String(settingsOpen));
    render();
  }

  /* ---------------- events ---------------- */

  function onClick(event) {
    const el = event.target.closest('[data-wt-action]');
    if (!el || !root.contains(el)) return;
    const action = el.dataset.wtAction;
    const ei = Number(el.dataset.ei);
    const si = Number(el.dataset.si);
    switch (action) {
      case 'tab':
        currentView = el.dataset.view;
        detailId = null; confirmDeleteId = null;
        settingsMsg = ''; pendingImport = null; confirmReset = false;
        render();
        break;
      case 'settings-toggle':
        toggleSettings();
        break;
      case 'rest-seconds':
        saveRestSeconds(Number(el.dataset.seconds));
        render();
        break;
      case 'progress-exercise':
        selectedExercise = el.dataset.name;
        render();
        break;
      case 'progress-chips-toggle':
        progressChipsExpanded = !progressChipsExpanded;
        render();
        break;
      case 'start':
        startSession(el.dataset.template);
        break;
      case 'hero-place':
        placeSel = el.dataset.place;
        render();
        break;
      case 'week': {
        const week = weekOverride ?? suggestedWeek(sessions());
        weekOverride = Math.min(12, Math.max(1, week + Number(el.dataset.delta)));
        render();
        break;
      }
      case 'cancel-logger':
        if (savedTimer != null) { window.clearTimeout(savedTimer); savedTimer = null; }
        savedFlash = false;
        draft = null;
        draftError = '';
        resetFitState();
        render();
        break;
      case 'logger-place': {
        const p = el.dataset.place;
        if (draft.sessionId != null || !['gym', 'home'].includes(p) || isRideTemplate(draft.template)) {
          if (isRideTemplate(draft.template) && draft.template === 'FreeRide') draft.place = p;
          else if (draft.sessionId != null) draft.place = p;
          render();
          break;
        }
        // Rebuild exercise names for the other place, keeping entered sets.
        const fresh = buildDraft(draft.template, p, draft.week, new Map());
        draft = {
          ...draft,
          place: p,
          exercises: fresh.exercises.map((fe, i) => (draft.exercises[i] ? { ...fe, sets: draft.exercises[i].sets } : fe)),
        };
        render();
        break;
      }
      case 'pick-bike': {
        if (!draft || !isRideTemplate(draft.template)) break;
        draft.bikeId = el.dataset.id === '' ? null : Number(el.dataset.id);
        render();
        break;
      }
      case 'bike1-variant': {
        const tag = el.dataset.tag;
        if (draft.template !== 'Bike1' || draft.sessionId != null || draft.bikeTag === tag) break;
        const blocks = tag === 'HM' ? halfMontyBlocks() : bike1Blocks(tag);
        draft = {
          ...draft,
          bikeTag: tag,
          exercises: blocks.map((b) => ({
            name: b.name, slot: b.slot, label: b.label, bike: true,
            minutesStep: b.minutesStep, showWatts: b.watts != null,
            sets: Array.from({ length: b.sets }, () => ({ load: '', reps: '', minutes: String(b.minutes), watts: b.watts == null ? '' : String(b.watts), rpe: '', done: false })),
          })),
        };
        render();
        break;
      }
      case 'toggle-done': {
        const ex = draft.exercises[ei];
        const set = ex?.sets[si];
        if (set) {
          set.done = !set.done;
          // Auto-start the rest timer on marking a set done in a live
          // strength workout. Un-marking starts nothing (and cancels
          // nothing); bike blocks and editing a saved session never start
          // one. Between exercises is covered too: the last set of an
          // exercise starts the same timer before the next one.
          if (set.done && draft.sessionId == null && ex && !ex.bike) startRestTimer();
          render();
        }
        break;
      }
      case 'rest-dismiss':
        dismissRestBar();
        break;
      case 'cooldown-toggle': {
        const row = draft?.cooldown?.[Number(el.dataset.ci)];
        if (!row) break;
        row.done = !row.done;
        // A manual check/uncheck overrides any timer on that row.
        if (cooldownTimer && cooldownTimer.index === Number(el.dataset.ci)) clearCooldownTimer();
        render();
        break;
      }
      case 'cooldown-timer': {
        const ci = Number(el.dataset.ci);
        const row = draft?.cooldown?.[ci];
        if (!row) break;
        const t = cooldownTimer && cooldownTimer.index === ci ? cooldownTimer : null;
        if (t && t.phase === 'running') {
          // Tap while counting stops that stretch's timer; the
          // check-off is untouched either way.
          clearCooldownTimer();
        } else if (t && t.phase === 'switch') {
          startCooldownSide(ci, 2);
        } else {
          // Idle, or redoing a finished stretch: (re)start side 1.
          if (t && t.phase === 'done') row.done = false;
          startCooldownSide(ci, 1);
        }
        render();
        break;
      }
      case 'bump': {
        const set = draft.exercises[ei]?.sets[si];
        if (!set) break;
        const field = el.dataset.field;
        const raw = set[field];
        const next = Math.max(0, (String(raw).trim() === '' ? 0 : Number(raw)) + Number(el.dataset.delta));
        set[field] = String(next);
        render();
        break;
      }
      case 'add-set': {
        const ex = draft.exercises[ei];
        if (!ex) break;
        const lastSet = ex.sets[ex.sets.length - 1];
        ex.sets.push({ load: lastSet?.load ?? '', reps: lastSet?.reps ?? '', minutes: lastSet?.minutes ?? '', watts: lastSet?.watts ?? '', rpe: '', done: false });
        render();
        break;
      }
      case 'remove-set': {
        const ex = draft.exercises[ei];
        if (ex && ex.sets.length > 1) { ex.sets = ex.sets.slice(0, -1); render(); }
        break;
      }
      case 'feeling':
        draft.feeling = toggleFeeling(draft.feeling, el.dataset.feeling);
        render();
        break;
      case 'fit-pick':
        root.querySelector('[data-wt-fit-file]')?.click();
        break;
      case 'save-session':
        saveDraft();
        break;
      case 'open-session':
        detailId = Number(el.dataset.id);
        confirmDeleteId = null;
        render();
        break;
      case 'close-session':
        detailId = null;
        confirmDeleteId = null;
        render();
        break;
      case 'edit-session': {
        const full = sessions().find((s) => s.id === Number(el.dataset.id));
        if (full) {
          draft = buildDraft(full.template, full.place, full.week, new Map(), full);
          draftError = '';
          resetFitState();
          clearRestTimer();
          clearCooldownTimer();
          savedFlash = false;
          render();
        }
        break;
      }
      case 'confirm-delete':
        confirmDeleteId = Number(el.dataset.id);
        render();
        break;
      case 'cancel-delete':
        confirmDeleteId = null;
        render();
        break;
      case 'delete-session': {
        const id = Number(el.dataset.id);
        const fresh = loadState();
        if (fresh.status !== 'ok' || !fresh.data) { store = fresh; render(); break; }
        const nextData = { version: STORAGE_VERSION, sessions: planSessionChange(fresh.data.sessions, { type: 'delete', id }).sessions };
        if (!saveData(nextData)) { store = { status: 'ok', data: fresh.data }; render(); break; }
        store = { status: 'ok', data: nextData };
        confirmDeleteId = null;
        detailId = null;
        render();
        break;
      }
      case 'open-guide': {
        event.stopPropagation();
        const placeLabel = draft
          ? (draft.place === 'gym' ? 'Gym' : draft.place === 'trainer' ? 'Trainer' : draft.place === 'outdoors' ? 'Outdoors' : 'Home')
          : currentView === 'history' ? 'Logged session' : (placeSel === 'gym' ? 'Gym' : 'Home');
        openGuide(el.dataset.name, placeLabel);
        break;
      }
      case 'close-guide':
        demoName = null;
        render();
        break;
      case 'motion-toggle':
        motionPlaying = !motionPlaying;
        render();
        break;
      case 'export':
        doExport();
        break;
      case 'export-raw':
        doExportRaw();
        break;
      case 'import-pick':
        root.querySelector('[data-wt-import-file]')?.click();
        break;
      case 'import-confirm':
        confirmPendingImport();
        break;
      case 'import-cancel':
        pendingImport = null;
        settingsMsg = 'Import cancelled — nothing was changed.';
        render();
        break;
      case 'reset':
        confirmReset = true;
        render();
        break;
      case 'reset-cancel':
        confirmReset = false;
        render();
        break;
      case 'reset-confirm': {
        const empty = emptyData();
        confirmReset = false;
        if (replaceIsStale()) {
          store = loadState();
          settingsMsg = 'Your workouts changed in another tab since this page loaded, so the reset was stopped to avoid overwriting them. Your list has been refreshed.';
          render();
          break;
        }
        if (!saveData(empty)) {
          settingsMsg = "Unable to reset — this device's storage refused the write. Your workouts are unchanged.";
          render();
          break;
        }
        store = { status: 'ok', data: empty };
        settingsMsg = 'Workout data has been reset.';
        pendingImport = null;
        render();
        break;
      }
      default:
        break;
    }
  }

  function onInput(event) {
    const el = event.target;
    if (!root.contains(el)) return;
    if (el.dataset.wtInput && draft) {
      draft[el.dataset.wtInput] = el.value;
      return;
    }
    if (el.dataset.wtSetInput && draft) {
      const set = draft.exercises[Number(el.dataset.ei)]?.sets[Number(el.dataset.si)];
      if (set) set[el.dataset.wtSetInput] = el.value;
    }
  }

  function onChange(event) {
    const el = event.target;
    if (!root.contains(el)) return;
    if (el.hasAttribute('data-wt-import-file')) {
      const file = el.files && el.files[0];
      el.value = '';
      if (file) handleImportFile(file);
    }
    if (el.hasAttribute('data-wt-fit-file')) {
      const file = el.files && el.files[0];
      el.value = '';
      if (file && draft) importFitFile(file);
    }
  }

  // Tapping a numeric field that already holds a value selects the
  // whole value, so typing replaces it instead of forcing a precise
  // end-tap + delete (Chief, 2026-12-18). A second tap in the already-
  // focused field places the cursor normally (no focusin fires), and
  // the deferred select runs after the tap's own cursor placement,
  // which would otherwise collapse the selection on iOS WebKit.
  function onFocusIn(event) {
    const el = event.target;
    if (!root.contains(el) || el.tagName !== 'INPUT' || el.type !== 'number' || !el.value) return;
    window.setTimeout(() => {
      if (document.activeElement === el) {
        try { el.select(); } catch { /* number inputs without selection support */ }
      }
    }, 0);
  }

  function onKeydown(event) {
    if (event.key === 'Escape' && demoName) {
      demoName = null;
      render();
    }
  }

  function init() {
    root = document.getElementById('workout-tracker-root');
    if (!root) return;
    // Rest-timer a11y + app-switch resume, wired once for the app's life:
    // - a visually hidden polite live region OUTSIDE the re-rendered root,
    //   so the Ready announcement fires once and survives re-renders;
    // - a MutationObserver on the shell view's `hidden` attribute (how the
    //   router shows/hides views): leaving Workout Tracker keeps the
    //   timer counting from endsAt (Chief, 2026-12-10, superseding the
    //   earlier clear-on-exit), and returning repaints it immediately —
    //   remaining time minus the time away, or Ready (announced once
    //   then) if it expired in the other app. The draft itself is
    //   in-memory only, so unlike VFGT's persisted active game there is
    //   nothing to restore after a reload; within the session endsAt
    //   survival is the whole mechanism.
    const shellView = document.getElementById('workout-tracker-view');
    if (shellView) {
      restLive = document.createElement('span');
      restLive.className = 'wt_rest_live';
      restLive.setAttribute('aria-live', 'polite');
      restLive.setAttribute('data-wt-rest-live', '');
      shellView.appendChild(restLive);
      restFrame = document.createElement('div');
      restFrame.className = 'wt_rest_frame';
      restFrame.setAttribute('aria-hidden', 'true');
      restFrame.setAttribute('data-wt-rest-frame', '');
      shellView.appendChild(restFrame);
      if (window.MutationObserver) {
        new MutationObserver(() => {
          if (!shellView.hidden && restEndsAt != null && draft) {
            // Returning to an already-Ready timer pulses once more;
            // expiring while away pulses via the Ready-entry path.
            if (restRemainingMs() <= 0 && restReadyAnnounced) restPulseRequested = true;
            if (restInterval == null && restRemainingMs() > 0) {
              restInterval = window.setInterval(tickRestTimer, 250);
            }
            tickRestTimer();
          }
          // Same return repaint for a cool-down stretch timer: time
          // away counts (endsAt), expiry while away lands in the
          // Switch sides / Done state on return.
          if (!shellView.hidden && cooldownTimer && draft) {
            if (cooldownInterval == null && cooldownTimer.phase === 'running' && Date.now() < cooldownTimer.endsAt) {
              cooldownInterval = window.setInterval(tickCooldownTimer, 250);
            }
            tickCooldownTimer();
          }
        }).observe(shellView, { attributes: true, attributeFilter: ['hidden'] });
      }
    }
    store = loadState();
    render();
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeydown);
    const gear = document.getElementById('lwwt_settings_toggle');
    if (gear) gear.addEventListener('click', toggleSettings);
  }

  window.LandoLWWT = {
    STORAGE_KEY,
    TPC_STORAGE_KEY,
    garageActiveBikes,
    garageBikeName,
    defaultBikeId,
    draftToSession,
    TEMPLATES,
    DEMOS,
    ILLUSTRATIONS,
    MOTION_GUIDES,
    phaseForWeek,
    prescriptionFor,
    bikeBlocksFor,
    bike1Blocks,
    halfMontyBlocks,
    freeRideBlocks,
    bike1PlannedWahooSeconds,
    parseFitRide,
    localDateISO,
    rideMetricsToStore,
    rideMetricsOf,
    fmtDuration,
    fmtDurationBoth,
    fmtDistance,
    fmtMiles,
    fmtSpeed,
    fitSummaryText,
    rideMetricsLine,
    applyFitRideToDraft,
    loadState,
    saveData,
    storedRawNow,
    replaceIsStale,
    planSessionChange,
    validateSession,
    validateImportValue,
    prepareImport,
    buildExport,
    summarizeSession,
    getDashboard,
    getLastPerformance,
    getProgressPoints,
    getBikeProgress,
    listExerciseNames,
    listWeightedExercises,
    sessionMinutes,
    getThisWeek,
    getBikeWeeks,
    suggestedWeek,
    nextBike1Tag,
    sortSessionsDesc,
    isTwoImplement,
    isPerSide,
    convertTotalLoadSessions,
    STORAGE_VERSION,
    conventionHint,
    volumeMultiplier,
    FEELINGS,
    feelingTokens,
    canonicalFeeling,
    toggleFeeling,
    feelingForSave,
    fmtLast,
    buildDraft,
    REST_SECOND_OPTIONS,
    DEFAULT_REST_SECONDS,
    loadRestSeconds,
    saveRestSeconds,
    COOLDOWN_SECONDS,
    COOLDOWN_STRETCHES,
    cooldownSummary,
    renderApp: render,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
