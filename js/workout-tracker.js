(() => {
  // LWWT — Lando's World Workout Tracker. A vanilla-JS port of the validated
  // `space:workout-tracker` prototype: templates, rotation and progression
  // logic are carried over from the prototype's program.ts / actions.ts.
  const STORAGE_KEY = 'lando-world:workout-tracker:v1';
  const STORAGE_VERSION = 1;

  const TEMPLATES_LIST = ['A', 'B', 'C', 'Bike1', 'Bike2', 'FreeRide'];
  const PLACES = ['gym', 'home', 'trainer', 'outdoors'];
  const BIKE_TAGS = ['FTP1', 'FTP2', 'MAP1', 'MAP2', 'HM'];
  const PROGRESSION_TAGS = ['FTP1', 'FTP2', 'MAP1', 'MAP2'];
  const FEELINGS = ['Strong', 'Solid', 'Steady', 'Tired legs', 'Cooked'];
  const ROTATION = ['A', 'Bike1', 'B', 'Bike2', 'C'];
  const MAIN_LIFTS = [
    'Barbell back squat',
    'Barbell deadlift',
    'Barbell bench press',
    'Barbell overhead press',
    'Goblet squat',
    'Kettlebell deadlift',
  ];

  const isBikeTemplate = (id) => id === 'Bike1' || id === 'Bike2';
  const isFreeRide = (id) => id === 'FreeRide';
  const isRideTemplate = (id) => isBikeTemplate(id) || id === 'FreeRide';

  const TEMPLATES = [
    {
      id: 'A',
      title: 'Squat + Push',
      focus: 'Squat main lift, hinge accessory, push, row, core, calves',
      exercises: [
        { slot: 'Squat — main lift', role: 'main', gym: 'Barbell back squat', home: 'Goblet squat' },
        { slot: 'Hinge accessory', role: 'accessory', gym: 'Barbell Romanian deadlift', home: 'Kettlebell Romanian deadlift' },
        { slot: 'Press', role: 'accessory', gym: 'Barbell bench press', home: 'Dumbbell bench press' },
        { slot: 'Row', role: 'accessory', gym: 'One-arm dumbbell row', home: 'One-arm dumbbell row' },
        { slot: 'Core', role: 'core', gym: 'Cable Pallof press', home: 'Band Pallof press' },
        { slot: 'Calves', role: 'accessory', gym: 'Standing calf raise', home: 'Standing calf raise', note: 'Slow 3-second lower' },
      ],
    },
    {
      id: 'B',
      title: 'Hinge + Single-Leg',
      focus: 'Deadlift main lift, single-leg strength, press, pull, hamstrings, carry',
      exercises: [
        { slot: 'Deadlift — main lift', role: 'main', gym: 'Barbell deadlift', home: 'Kettlebell deadlift' },
        { slot: 'Single-leg', role: 'accessory', gym: 'Bulgarian split squat', home: 'Bulgarian split squat' },
        { slot: 'Press', role: 'accessory', gym: 'Barbell overhead press', home: 'Dumbbell overhead press' },
        { slot: 'Pull', role: 'accessory', gym: 'Lat pulldown', home: 'Band pulldown' },
        { slot: 'Hamstrings', role: 'nordic', gym: 'Nordic curl (eccentric)', home: 'Nordic curl (eccentric)', note: 'Lower 3–5 sec, catch, push back up' },
        { slot: 'Carry', role: 'carry', gym: "Farmer's carry", home: "Farmer's carry", note: 'Heaviest dumbbells you have' },
      ],
    },
    {
      id: 'C',
      title: 'Power + Complete-Body',
      focus: 'Power first when fresh, step-ups, lunges, press, row, core circuit',
      exercises: [
        { slot: 'Power', role: 'power', gym: 'Kettlebell swing', home: 'Kettlebell swing', note: 'Phase 1: skip this slot and start with step-ups' },
        { slot: 'Step-up', role: 'accessory', gym: 'Weighted step-up', home: 'Weighted step-up' },
        { slot: 'Lunge pattern', role: 'accessory', gym: 'Walking lunges', home: 'Reverse lunges' },
        { slot: 'Press', role: 'accessory', gym: 'Incline dumbbell press', home: 'Dumbbell floor press' },
        { slot: 'Row', role: 'accessory', gym: 'Chest-supported row', home: 'Bent-over dumbbell row' },
        { slot: 'Core circuit', role: 'core', gym: 'Core circuit — dead bug / side plank / suitcase carry', home: 'Core circuit — dead bug / side plank / suitcase carry' },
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

  function prescriptionFor(role, week, templateId, exerciseName = '') {
    const phase = phaseForWeek(week).name;
    const isDeload = phase === 'Deload';
    if (phase === 'Foundation' && role === 'accessory') {
      if (/romanian deadlift|bench press/i.test(exerciseName)) {
        return { sets: 3, reps: 9, label: '3 × 8–10', rpeLabel: 'RPE 6–7' };
      }
      if (/calf raise/i.test(exerciseName)) {
        return { sets: 2, reps: 10, label: '2–3 × 8–12', rpeLabel: 'RPE 7–8' };
      }
    }
    if (role === 'main') {
      if (phase === 'Foundation') return { sets: 3, reps: 8, label: '3 × 8–10', rpeLabel: 'RPE 6–7' };
      if (isDeload) return { sets: 2, reps: 8, label: '2 × 8 · ~60% load', rpeLabel: 'Easy' };
      if (phase === 'Max Strength') return { sets: 4, reps: 5, label: '4 × 4–6', rpeLabel: 'RPE 7–8.5' };
      if (phase === 'Strength + Power') return { sets: 3, reps: 4, label: '3 × 3–5', rpeLabel: 'RPE 8' };
      return { sets: 2, reps: 5, label: '2 × 5 · keep loads', rpeLabel: 'RPE 7–8' };
    }
    if (role === 'power') {
      if (phase === 'Foundation' && templateId === 'C') return { sets: 0, reps: null, label: 'Skip in Phase 1', rpeLabel: '—' };
      return { sets: 4, reps: 7, label: '4 × 6–8 · explosive', rpeLabel: 'Full recovery' };
    }
    if (role === 'nordic') return { sets: 3, reps: 4, label: '3 × 3–5 · 3–5 sec lower', rpeLabel: 'Control' };
    if (role === 'carry') return { sets: 3, reps: null, label: '3 walks', rpeLabel: 'Heaviest DBs' };
    if (role === 'core') return { sets: 3, reps: 10, label: '2–3 × 8–12 / side', rpeLabel: 'RPE 7–8' };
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
    "Core circuit — dead bug / side plank / suitcase carry": "core-circuit-dead-bug.webp"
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
    "Core circuit — dead bug / side plank / suitcase carry": {
      "split": 0.5025,
      "imgW": 1200,
      "imgH": 1214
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
        "Heaviest dumbbells you have, stand tall",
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
    "Core circuit — dead bug / side plank / suitcase carry": {
      "cues": [
        "Dead bug: low back glued to the floor, exhale as limbs extend",
        "Side plank: straight line from head to heels, hips stacked",
        "Suitcase carry: heavy in one hand, walk tall and level"
      ],
      "mistake": "Rushing the dead bug and letting your back arch off the floor"
    }
  };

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
    knownRaw = raw;
    return { status: 'ok', data: { version: STORAGE_VERSION, sessions: sortSessionsDesc(value.sessions.map(normalizeSession)) } };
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
      && value.version === STORAGE_VERSION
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
    if (value.version !== STORAGE_VERSION) return { ok: false, error: 'Select a valid version 1 Workout Tracker JSON export.' };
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
    return { ok: true, sessions: sortSessionsDesc(value.sessions.map(normalizeSession)) };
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
      createdAt: s.createdAt,
      doneSets: sets.filter((x) => x.done).length,
      totalSets: sets.length,
      exerciseNames: names,
      totalVolume: sets.reduce((acc, x) => acc + (x.done ? (x.loadLb ?? 0) * (x.reps ?? 0) : 0), 0),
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
      const ex = s.exercises.find((e) => e.name === exerciseName);
      if (!ex) continue;
      const done = ex.sets.filter((st) => st.done);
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
        volume: done.reduce((acc, st) => acc + (st.loadLb ?? 0) * (st.reps ?? 0), 0),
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

  function fmtLast(last) {
    if (!last || last.sets.length === 0) return null;
    const loads = last.sets.map((s) => s.loadLb);
    const sameLoad = loads.every((l) => l === loads[0]);
    const reps = last.sets.map((s) => (s.reps == null ? '—' : String(s.reps))).join(',');
    const rpes = last.sets.map((s) => s.rpe).filter((r) => r != null);
    const rpeTxt = rpes.length ? ` @ RPE ${Math.max(...rpes)}` : '';
    const loadTxt = sameLoad && loads[0] != null ? `${loads[0]} lb` : last.sets.map((s) => `${s.loadLb ?? '—'}×${s.reps ?? '—'}`).join(', ');
    return sameLoad ? `Last: ${loadTxt} × ${reps}${rpeTxt} · ${prettyDate(last.date)}` : `Last: ${loadTxt}${rpeTxt} · ${prettyDate(last.date)}`;
  }

  function fmtBikeLast(last) {
    if (!last || last.sets.length === 0) return null;
    const mins = last.sets.map((s) => (s.minutes == null ? '—' : String(s.minutes))).join(', ');
    const watts = last.sets.map((s) => s.watts).filter((w) => w != null);
    const sameWatts = watts.length === last.sets.length && watts.every((w) => w === watts[0]);
    const wTxt = sameWatts && watts[0] != null ? ` @ ${watts[0]} W` : '';
    return `Last: ${mins} min${wTxt} · ${prettyDate(last.date)}`;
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
        notes: existing.notes,
        feeling: existing.feeling,
        durationMin: numStr(existing.durationMin),
        exercises: existing.exercises.map((e, i) => {
          const block = blocks ? blocks.find((b) => b.name === e.name) : null;
          return {
            name: e.name,
            slot: block ? block.slot : (tpl ? tpl.exercises[i]?.slot ?? '' : ''),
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
        place: 'trainer', week, bikeTag: tag, notes: '', feeling: '', durationMin: '', exercises,
      };
    }
    const tpl = templateById(template);
    const exercises = [];
    for (const ex of tpl.exercises) {
      const rx = prescriptionFor(ex.role, week, template, exerciseNameFor(ex, place));
      if (rx.sets === 0) continue;
      const name = exerciseNameFor(ex, place);
      const last = lastMap.get(name);
      const sets = Array.from({ length: rx.sets }, (_, i) => {
        const ls = last ? last.sets[Math.min(i, last.sets.length - 1)] : undefined;
        return {
          load: ls?.loadLb != null ? String(ls.loadLb) : '',
          reps: ls?.reps != null ? String(ls.reps) : (rx.reps != null ? String(rx.reps) : ''),
          minutes: '', watts: '', rpe: '', done: false,
        };
      });
      exercises.push({ name, slot: ex.slot, label: `${rx.label} · ${rx.rpeLabel}${ex.note ? ` · ${ex.note}` : ''}`, bike: false, minutesStep: 1, showWatts: false, sets });
    }
    return {
      sessionId: null, scheduledTag: 'FTP1', date: todayISO(), template, place, week,
      bikeTag: null, notes: '', feeling: '', durationMin: '', exercises,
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
      feeling: d.feeling,
      durationMin: parse(d.durationMin),
      bikeTag: d.template === 'Bike1' ? d.bikeTag : null,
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
    };
  }

  /* UI state */
  let root = null;
  let store = { status: 'ok', data: emptyData() };
  let currentView = 'start';
  let draft = null;
  let draftError = '';
  let savedFlash = false;
  let savedTimer = null;
  let weekOverride = null;
  let placeSel = 'gym';
  let openId = null;
  let confirmDeleteId = null;
  let selectedExercise = null;
  let demoName = null;
  let demoPlaceLabel = '';
  let settingsMsg = '';
  let pendingImport = null;
  let confirmReset = false;
  let motionTimer = null;
  let motionPose = 0;
  let motionPlaying = false;
  let lastViewKey = '';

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
    draftError = '';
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
      : `Main lift: ${phaseForWeek(week).mainPrescription}. Accessories 2–3 × 8–12 @ RPE 7–8. Stop 1–3 reps short of failure.`;
    const strengthCard = (t) => `
      <section class="wt_card" aria-label="Day ${t.id} template">
        <div class="wt_card_head">
          <h4 class="wt_card_title">Day ${t.id} — ${esc(t.title)}</h4>
          <button type="button" class="wt_start_btn" data-wt-action="start" data-template="${t.id}" aria-label="Start Day ${t.id} workout">Start</button>
        </div>
        <ol class="wt_card_list">
          ${t.exercises.map((e, i) => {
            const rx = prescriptionFor(e.role, week, t.id, exerciseNameFor(e, placeSel));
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
      <p>Rest ~2 min on main lifts, 60–90 sec on accessories. Progress by the double rule: top of the rep range on every set → add load next time (~2.5–5 lb upper, ~5–10 lb lower).</p>
    </details>
    ${d.recent.length > 0 ? `
    <h3 class="wt_section_title wt_section_title--spaced">Recent</h3>
    <div class="wt_rows">${d.recent.slice(0, 3).map((s) => sessionRowHtml(s, true)).join('')}</div>` : ''}`;
  }

  function sessionRowHtml(s, compact = false) {
    const bike = isRideTemplate(s.template);
    const tag = s.template === 'Bike1' ? parseBike1Tag(s.bikeTag) : null;
    const isHM = s.template === 'Bike1' && s.bikeTag === 'HM';
    const placeLabel = s.place === 'gym' ? 'Gym' : s.place === 'trainer' ? 'Trainer' : s.place === 'outdoors' ? 'Outdoors' : 'Home';
    return `
    <div class="wt_row">
      <div class="wt_row_main">
        <p class="wt_row_title">${esc(templateShortName(s.template))} · ${esc(prettyDate(s.date))}</p>
        ${tag ? `<p class="wt_row_sub">${esc(bike1WorkoutName(tag))}</p>` : isHM ? '<p class="wt_row_sub">Half Monty (test)</p>' : ''}
        <p class="wt_row_meta">${placeLabel} · Week ${s.week} · ${esc(s.phase)}${s.feeling ? ` · ${esc(s.feeling)}` : ''}${compact ? '' : ` · ${esc(s.exerciseNames.slice(0, 3).join(', '))}${s.exerciseNames.length > 3 ? '…' : ''}`}</p>
      </div>
      <div class="wt_row_stats">
        <p class="wt_row_sets">${s.doneSets}/${s.totalSets} sets</p>
        ${bike
          ? (s.totalMinutes > 0 ? `<p class="wt_row_vol">${Math.round(s.totalMinutes)} min total</p>` : '')
          : (s.totalVolume > 0 ? `<p class="wt_row_vol">${Math.round(s.totalVolume).toLocaleString()} lb moved</p>` : '')}
      </div>
    </div>`;
  }

  /* ---------------- Logger ---------------- */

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
    <div class="wt_logger">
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
      ${freeRide
        ? `<div class="wt_variant"><span class="wt_label">Where</span>${placeButtons([['trainer', '🚴 Trainer'], ['outdoors', '🌳 Outdoors']], 'logger-place')}</div>`
        : bike
          ? '<div class="wt_variant"><span class="wt_label">Where</span><p class="wt_trainer_fixed">🚴 Trainer</p></div>'
          : `<div class="wt_variant"><span class="wt_label">Where</span>${placeButtons([['gym', '🏋️ Gym'], ['home', '🏠 Home']], 'logger-place')}</div>`}
      ${!bike ? `<details class="wt_details"><summary>Warm-up (8–10 min)</summary><p>${esc(WARMUP)}</p></details>` : ''}
      <div class="wt_exercises">
      ${d.exercises.map((ex, ei) => {
        const last = lastMapFor([ex.name], d.sessionId).get(ex.name);
        const hint = ex.bike ? fmtBikeLast(last) : fmtLast(last);
        return `
        <section class="wt_exercise" aria-label="${esc(ex.name)}">
          <div class="wt_exercise_head">
            <h3 class="wt_exercise_name">${esc(ex.name)}</h3>
            <span class="wt_exercise_slot">${esc(ex.slot)}</span>
          </div>
          <div class="wt_guide_row">${guideButton(ex.name)}</div>
          ${ex.label ? `<p class="wt_dim_text">${esc(ex.label)}</p>` : ''}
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
                <input type="number" inputmode="decimal" class="wt_set_input" aria-label="Load in pounds, set ${si + 1} of ${esc(ex.name)}" placeholder="lb" value="${esc(s.load)}" data-wt-set-input="load" data-ei="${ei}" data-si="${si}">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="load" data-delta="5" aria-label="Increase load for set ${si + 1} of ${esc(ex.name)}">+</button>
              </div>
              <div class="wt_stepper">
                <button type="button" class="wt_step_btn" data-wt-action="bump" data-ei="${ei}" data-si="${si}" data-field="reps" data-delta="-1" aria-label="Decrease reps for set ${si + 1} of ${esc(ex.name)}">−</button>
                <input type="number" inputmode="numeric" class="wt_set_input wt_set_input--reps" aria-label="Reps, set ${si + 1} of ${esc(ex.name)}" placeholder="reps" value="${esc(s.reps)}" data-wt-set-input="reps" data-ei="${ei}" data-si="${si}">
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
      <div class="wt_feeling_block">
        <span class="wt_label">How did it feel?</span>
        <div class="wt_feelings" role="group" aria-label="Session feeling">
          ${FEELINGS.map((f) => `<button type="button" class="wt_feeling${d.feeling === f ? ' wt_feeling--active' : ''}" data-wt-action="feeling" data-feeling="${esc(f)}" aria-pressed="${d.feeling === f}">${esc(f)}</button>`).join('')}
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
    </div>`;
  }

  function saveDraft() {
    const d = draft;
    if (!d) return;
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
    const rows = sortSessionsDesc(sessions()).map(summarizeSession);
    if (rows.length === 0) {
      return `<div class="wt_empty">
        <p class="wt_empty_title">No sessions yet</p>
        <p class="wt_empty_text">Head to Start, tap a day, and log your first one. It takes under a minute once the lifting is done — the loads are pre-filled from last time after that.</p>
      </div>`;
    }
    return `<div class="wt_rows">${rows.map((s) => {
      const full = sessions().find((x) => x.id === s.id);
      const ride = isRideTemplate(s.template);
      return `
      <div class="wt_history_item">
        <button type="button" class="wt_history_toggle" data-wt-action="toggle-session" data-id="${s.id}" aria-expanded="${openId === s.id}" aria-label="View ${esc(templateShortName(s.template))} session on ${esc(prettyDate(s.date))}">${sessionRowHtml(s)}</button>
        ${openId === s.id && full ? `
        <div class="wt_history_detail">
          ${full.exercises.map((e) => `
          <div class="wt_detail_ex">
            <div class="wt_detail_head">
              <p class="wt_detail_name">${esc(e.name)}</p>
              ${guideButton(e.name, true)}
            </div>
            <p class="wt_detail_sets">${e.sets.filter((x) => x.done).map((x) => ride
              ? `${x.minutes ?? '—'} min${x.watts != null ? ` @ ${x.watts} W` : ''}${x.rpe != null ? ` · RPE ${x.rpe}` : ''}`
              : `${x.loadLb ?? 'BW'}${x.loadLb != null ? ' lb' : ''} × ${x.reps ?? '—'}${x.rpe != null ? ` @${x.rpe}` : ''}`).join(' · ') || 'No completed sets'}</p>
          </div>`).join('')}
          ${full.notes ? `<p class="wt_detail_notes">“${esc(full.notes)}”</p>` : ''}
          ${full.durationMin != null ? `<p class="wt_dim_text">Duration: ${full.durationMin} min</p>` : ''}
          <div class="wt_detail_actions">
            <button type="button" class="wt_primary_btn" data-wt-action="edit-session" data-id="${s.id}">Edit session</button>
            ${confirmDeleteId === s.id ? `
            <button type="button" class="wt_danger_btn" data-wt-action="delete-session" data-id="${s.id}">Yes, delete</button>
            <button type="button" class="wt_small_btn" data-wt-action="cancel-delete">Keep it</button>`
            : `<button type="button" class="wt_small_btn wt_delete_btn" data-wt-action="confirm-delete" data-id="${s.id}">Delete</button>`}
          </div>
        </div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  /* ---------------- Progress ---------------- */

  function lineChartSvg(points, yOf, minY, maxY) {
    const W = 320; const H = 180; const PL = 34; const PR = 10; const PT = 10; const PB = 22;
    const iw = W - PL - PR; const ih = H - PT - PB;
    const span = (maxY - minY) || 1;
    const x = (i) => PL + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v) => PT + ih - ((v - minY) / span) * ih;
    const coords = points.map((p, i) => `${x(i).toFixed(1)},${y(yOf(p)).toFixed(1)}`).join(' ');
    const grid = [0, 0.5, 1].map((f) => {
      const gy = PT + ih * f;
      const val = maxY - span * f;
      return `<line x1="${PL}" y1="${gy}" x2="${W - PR}" y2="${gy}" stroke="var(--wt-border)" stroke-dasharray="3 3"/><text x="${PL - 4}" y="${gy + 3}" text-anchor="end" font-size="9" fill="var(--wt-dim)">${Math.round(val)}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="wt_chart" role="img" aria-hidden="true">
      ${grid}
      <polyline points="${coords}" fill="none" stroke="#e9a23b" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(yOf(p))}" r="4" fill="#e9a23b"/>`).join('')}
      <text x="${PL}" y="${H - 6}" font-size="9" fill="var(--wt-dim)">${esc(points[0].date.slice(5))}</text>
      <text x="${W - PR}" y="${H - 6}" text-anchor="end" font-size="9" fill="var(--wt-dim)">${esc(points[points.length - 1].date.slice(5))}</text>
    </svg>`;
  }

  function renderProgress() {
    const logged = listExerciseNames(sessions());
    const options = [...MAIN_LIFTS.filter((m) => logged.includes(m)), ...logged.filter((n) => !MAIN_LIFTS.includes(n))];
    const bikeSeries = getBikeProgress(sessions()).filter((s) => s.points.length > 0);
    if (options.length === 0 && bikeSeries.length === 0) {
      return `<div class="wt_empty">
        <p class="wt_empty_title">Nothing to chart yet</p>
        <p class="wt_empty_text">Once you've logged a couple of sessions, each lift gets a line here — best load per session, so you can see the squat, deadlift, bench and press climb through the phases.</p>
      </div>`;
    }
    const active = selectedExercise && options.includes(selectedExercise) ? selectedExercise : options[0] ?? null;
    let html = '';
    if (active) {
      const allPoints = getProgressPoints(sessions(), active);
      const points = allPoints.filter((p) => p.bestLoad != null);
      const first = points[0];
      const lastP = points[points.length - 1];
      const delta = first && lastP ? lastP.bestLoad - first.bestLoad : null;
      html += `
      <label class="wt_field">
        <span class="wt_label">Exercise</span>
        <select aria-label="Exercise to chart" data-wt-change="progress-exercise">
          ${options.map((n) => `<option value="${esc(n)}"${n === active ? ' selected' : ''}>${esc(n)}</option>`).join('')}
        </select>
      </label>
      ${first && lastP ? `
      <div class="wt_progress_head">
        <p class="wt_progress_big">${lastP.bestLoad} <span>lb</span></p>
        <p class="wt_dim_text">best load · ${esc(prettyDate(lastP.date))}${delta != null && points.length > 1 ? ` <span class="${delta >= 0 ? 'wt_delta_good' : 'wt_delta_bad'}">(${delta >= 0 ? '+' : ''}${delta} lb since ${esc(prettyDate(first.date))})</span>` : ''}</p>
      </div>` : ''}
      ${points.length >= 2
        ? `<div class="wt_chart_box" aria-label="Best load chart for ${esc(active)}">${lineChartSvg(points, (p) => p.bestLoad, Math.min(...points.map((p) => p.bestLoad)) - 10, Math.max(...points.map((p) => p.bestLoad)) + 10)}</div>`
        : `<p class="wt_chart_note">${points.length === 1 ? 'One session logged for this lift — the line appears after the second.' : "No weighted sets logged for this exercise yet (bodyweight work doesn't chart a load)."}</p>`}
      <div class="wt_rows wt_rows--spaced">
        ${[...allPoints].reverse().map((p) => `
        <div class="wt_row wt_row--flat">
          <span class="wt_row_date">${esc(prettyDate(p.date))}</span>
          <span class="wt_row_point">${p.bestLoad != null
            ? `Best <strong>${p.bestLoad} lb × ${p.bestSetReps ?? '—'}</strong>${p.topRpe != null ? ` @ RPE ${p.topRpe}` : ''} · ${Math.round(p.volume).toLocaleString()} lb total`
            : 'Bodyweight sets'}</span>
        </div>`).join('')}
      </div>`;
    }
    if (bikeSeries.length > 0) {
      html += `<h3 class="wt_section_title wt_section_title--spaced">On the bike — minutes per session</h3>`;
      for (const s of bikeSeries) {
        const heading = s.template === 'Bike1' ? 'Bike 1 — Intervals' : 'Bike 2 — Endurance';
        const lastP = s.points[s.points.length - 1];
        const maxMin = Math.max(...s.points.map((p) => p.totalMinutes));
        html += `
        <div class="wt_bike_section">
          <div class="wt_bike_head">
            <h4 class="wt_card_title">${heading}</h4>
            ${lastP ? `<p class="wt_dim_text">Latest <strong>${Math.round(lastP.totalMinutes)} min</strong> · ${esc(prettyDate(lastP.date))}</p>` : ''}
          </div>
          ${s.points.length >= 2
            ? `<div class="wt_chart_box" aria-label="Total minutes chart for ${heading}">${lineChartSvg(s.points, (p) => p.totalMinutes, 0, Math.max(1, maxMin * 1.1))}</div>`
            : '<p class="wt_chart_note">One session logged — the line appears after the second.</p>'}
          <div class="wt_rows wt_rows--spaced">
            ${[...s.points].reverse().map((p) => `
            <div class="wt_row wt_row--flat">
              <span class="wt_row_date">${esc(prettyDate(p.date))}</span>
              <span class="wt_row_point"><strong>${Math.round(p.totalMinutes)} min</strong> total</span>
            </div>`).join('')}
          </div>
        </div>`;
      }
    }
    return html;
  }

  /* ---------------- Settings ---------------- */

  function renderSettings() {
    return `
    <div class="wt_settings">
      <h2 class="wt_logger_title">Settings</h2>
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
            <p class="wt_sheet_sub">${esc(demoPlaceLabel)} version · Illustrated guide</p>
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
    stopMotion();
    if (savedTimer != null && !draft) { window.clearTimeout(savedTimer); savedTimer = null; }
    let html;
    if (store.status === 'blocked') {
      html = renderProtected();
    } else if (draft) {
      html = renderLogger();
    } else if (currentView === 'settings') {
      html = renderSettings();
    } else {
      html = `${renderTabs()}${currentView === 'start' ? renderStart() : currentView === 'history' ? renderHistory() : renderProgress()}`;
    }
    if (demoName) html += renderGuideSheet();
    root.innerHTML = html;
    const viewKey = `${currentView}:${draft ? 'logger' : ''}:${demoName || ''}`;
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

  function downloadJson(filename, text, statusSelector) {
    const status = root.querySelector(statusSelector);
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      try { document.body.append(link); link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      if (status) status.textContent = 'Export download requested.';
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
    settingsMsg = `Imported ${prepared.data.sessions.length} session${prepared.data.sessions.length === 1 ? '' : 's'}.`;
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
    settingsMsg = `Imported ${prepared.data.sessions.length} session${prepared.data.sessions.length === 1 ? '' : 's'} — previous sessions were replaced.`;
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
        settingsMsg = ''; pendingImport = null; confirmReset = false;
        render();
        break;
      case 'settings-toggle':
        draft = null;
        currentView = currentView === 'settings' ? 'start' : 'settings';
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
        const set = draft.exercises[ei]?.sets[si];
        if (set) { set.done = !set.done; render(); }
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
        draft.feeling = draft.feeling === el.dataset.feeling ? '' : el.dataset.feeling;
        render();
        break;
      case 'save-session':
        saveDraft();
        break;
      case 'toggle-session': {
        const id = Number(el.dataset.id);
        openId = openId === id ? null : id;
        confirmDeleteId = null;
        render();
        break;
      }
      case 'edit-session': {
        const full = sessions().find((s) => s.id === Number(el.dataset.id));
        if (full) {
          draft = buildDraft(full.template, full.place, full.week, new Map(), full);
          draftError = '';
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
        openId = null;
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
    if (el.dataset.wtChange === 'progress-exercise') {
      selectedExercise = el.value;
      render();
      return;
    }
    if (el.hasAttribute('data-wt-import-file')) {
      const file = el.files && el.files[0];
      el.value = '';
      if (file) handleImportFile(file);
    }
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
    store = loadState();
    render();
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeydown);
    const gear = document.getElementById('lwwt_settings_toggle');
    if (gear) {
      gear.addEventListener('click', () => {
        draft = null;
        const entering = currentView !== 'settings';
        currentView = entering ? 'settings' : 'start';
        gear.setAttribute('aria-expanded', String(entering));
        render();
      });
    }
  }

  window.LandoLWWT = {
    STORAGE_KEY,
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
    suggestedWeek,
    nextBike1Tag,
    sortSessionsDesc,
    renderApp: render,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
