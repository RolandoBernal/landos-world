(() => {
  // TPC — Tire Pressure Calculator. A vanilla-JS port of the validated
  // `bike-tire-calculator` prototype (rideMath.ts / App.tsx / server actions).
  // The pressure model, options, and standalone theme are carried over as-is;
  // storage is localStorage (spec §3.5) with Settings Import / Export / Reset.
  const STORAGE_KEY = 'lando-world:tire-pressure-calculator:v1';
  const STORAGE_VERSION = 1;
  // LWWT ride sessions live under their own key on this device. The
  // Garage reads them (never writes) to total each bike's miles:
  // starting miles + the distances of sessions tagged with the bike.
  const LWWT_STORAGE_KEY = 'lando-world:workout-tracker:v1';

  const SURFACES = [
    { id: 'smooth', label: 'Smooth road', hint: 'Fresh asphalt' },
    { id: 'greenway', label: 'Greenway', hint: 'Paved path' },
    { id: 'chipseal', label: 'Rough / chipseal', hint: 'Worn pavement' },
    { id: 'gravel', label: 'Gravel', hint: 'Loose surface' },
  ];
  const RIDE_TYPES = [
    { id: 'recovery', label: 'Recovery', hint: 'Z1, easy spin' },
    { id: 'endurance', label: 'Endurance', hint: 'Z2, conversational' },
    { id: 'tempo', label: 'Tempo', hint: 'Z3, steady work' },
    { id: 'intervals', label: 'Intervals', hint: 'Hard efforts' },
  ];
  const SURFACE_IDS = SURFACES.map((s) => s.id);
  const RIDE_TYPE_IDS = RIDE_TYPES.map((r) => r.id);
  const DURATION_PRESETS = [30, 60, 90, 120, 180, 240];

  // The 22 cities: exactly LWW's POPULAR_CITIES (js/weather-app.js), with the
  // ids / labels / coordinates from the prototype's server catalog.
  const CITY_GROUPS = [
    {
      heading: 'United States',
      cities: [
        { id: 'nashville', name: 'Nashville', hint: 'Tennessee · Home', label: 'Nashville, Tennessee', lat: 36.16589, lon: -86.78444 },
        { id: 'new-york', name: 'New York', hint: 'New York', label: 'New York, New York', lat: 40.71427, lon: -74.00597 },
        { id: 'los-angeles', name: 'Los Angeles', hint: 'California', label: 'Los Angeles, California', lat: 34.05223, lon: -118.24368 },
        { id: 'chicago', name: 'Chicago', hint: 'Illinois', label: 'Chicago, Illinois', lat: 41.85003, lon: -87.65005 },
        { id: 'miami', name: 'Miami', hint: 'Florida', label: 'Miami, Florida', lat: 25.77427, lon: -80.19366 },
        { id: 'atlanta', name: 'Atlanta', hint: 'Georgia', label: 'Atlanta, Georgia', lat: 33.749, lon: -84.38798 },
        { id: 'san-francisco', name: 'San Francisco', hint: 'California', label: 'San Francisco, California', lat: 37.77493, lon: -122.41942 },
        { id: 'seattle', name: 'Seattle', hint: 'Washington', label: 'Seattle, Washington', lat: 47.60621, lon: -122.33207 },
        { id: 'boston', name: 'Boston', hint: 'Massachusetts', label: 'Boston, Massachusetts', lat: 42.35843, lon: -71.05977 },
        { id: 'washington-dc', name: 'Washington', hint: 'DC', label: 'Washington, DC', lat: 38.89511, lon: -77.03637 },
      ],
    },
    {
      heading: 'International',
      cities: [
        { id: 'mexico-city', name: 'Mexico City', hint: 'Mexico', label: 'Mexico City, Mexico', lat: 19.42847, lon: -99.12766 },
        { id: 'cancun', name: 'Cancún', hint: 'Mexico', label: 'Cancún, Mexico', lat: 21.17429, lon: -86.84656 },
        { id: 'london', name: 'London', hint: 'United Kingdom', label: 'London, United Kingdom', lat: 51.50853, lon: -0.12574 },
        { id: 'paris', name: 'Paris', hint: 'France', label: 'Paris, France', lat: 48.85341, lon: 2.3488 },
        { id: 'madrid', name: 'Madrid', hint: 'Spain', label: 'Madrid, Spain', lat: 40.4165, lon: -3.70256 },
        { id: 'barcelona', name: 'Barcelona', hint: 'Spain', label: 'Barcelona, Spain', lat: 41.38879, lon: 2.15899 },
        { id: 'rome', name: 'Rome', hint: 'Italy', label: 'Rome, Italy', lat: 41.89193, lon: 12.51133 },
        { id: 'tokyo', name: 'Tokyo', hint: 'Japan', label: 'Tokyo, Japan', lat: 35.6895, lon: 139.69171 },
        { id: 'toronto', name: 'Toronto', hint: 'Canada', label: 'Toronto, Canada', lat: 43.70643, lon: -79.39864 },
        { id: 'vancouver', name: 'Vancouver', hint: 'Canada', label: 'Vancouver, Canada', lat: 49.24966, lon: -123.11934 },
        { id: 'sydney', name: 'Sydney', hint: 'Australia', label: 'Sydney, Australia', lat: -33.86785, lon: 151.20732 },
        { id: 'berlin', name: 'Berlin', hint: 'Germany', label: 'Berlin, Germany', lat: 52.52437, lon: 13.41053 },
      ],
    },
  ];
  const CITIES = CITY_GROUPS.flatMap((g) => g.cities);
  const CITY_IDS = CITIES.map((c) => c.id);
  const cityById = (id) => CITIES.find((c) => c.id === id) || CITIES[0];

  /* ---------------- pressure model (ported from rideMath.ts) ---------------- */

  const SURFACE_FACTOR = { smooth: 1.05, greenway: 1.0, chipseal: 0.94, gravel: 0.87 };
  const RIDE_FACTOR = { recovery: 0.97, endurance: 1.0, tempo: 1.03, intervals: 1.03 };
  const MODEL_K = 1620;
  const FRONT_LOAD_SHARE = 0.46;
  const PRESSURE_FLOOR = 18;
  const WET_FACTOR = 0.95;
  const WET_RAIN_CHANCE_PCT = 40;
  const WET_CONDITIONS = new Set(['Drizzle', 'Rain', 'Rain showers', 'Thunderstorm', 'Snow', 'Snow showers']);

  function isWetWeather(condition, precipChancePct) {
    if (condition !== null && condition !== undefined && WET_CONDITIONS.has(condition)) return true;
    return precipChancePct !== null && precipChancePct !== undefined && precipChancePct >= WET_RAIN_CHANCE_PCT;
  }

  // The wet rule (spec §2): the adjustment applies only when the rider opted
  // in AND the forecast for the ride location is actually wet.
  function wetAdjustmentApplies(wetAdjust, weather) {
    if (!wetAdjust || !weather || weather.ok !== true) return false;
    return isWetWeather(weather.condition ?? null, weather.precipChancePct ?? null);
  }

  function capPsi(setup, widthMm) {
    if (setup === 'tubes') return 110;
    return widthMm >= 32 ? 60 : 65;
  }

  function wheelPressure(loadKg, widthMm, setup, surface, rideType, wet) {
    let raw = (MODEL_K * Math.pow(loadKg, 0.55)) / Math.pow(widthMm, 1.6);
    raw *= SURFACE_FACTOR[surface] * RIDE_FACTOR[rideType];
    if (wet) raw *= WET_FACTOR;
    if (setup === 'tubes') raw += 2;
    const cap = capPsi(setup, widthMm);
    const capped = raw > cap;
    const psi = Math.round(Math.min(Math.max(raw, PRESSURE_FLOOR), cap));
    const half = surface === 'gravel' ? 3 : 2;
    return { psi, low: Math.max(12, psi - half), high: Math.min(cap, psi + half), capped };
  }

  function computePressures(bike, riderWeightLb, surface, rideType, wet = false) {
    const systemWeightLb = riderWeightLb + bike.weightLb;
    const systemKg = systemWeightLb * 0.45359237;
    return {
      front: wheelPressure(systemKg * FRONT_LOAD_SHARE, bike.frontMm, bike.setup, surface, rideType, wet),
      rear: wheelPressure(systemKg * (1 - FRONT_LOAD_SHARE), bike.rearMm, bike.setup, surface, rideType, wet),
      systemWeightLb: Math.round(systemWeightLb),
    };
  }

  /* ---------------- hydration / fueling / workout / clothing ---------------- */

  const BOTTLES_PER_HOUR = { recovery: 0.5, endurance: 0.65, tempo: 0.8, intervals: 0.9 };

  function hydrationPlan(durationMin, rideType, tempF) {
    let rate = BOTTLES_PER_HOUR[rideType];
    if (tempF !== null && tempF !== undefined && tempF >= 85) rate *= 1.25;
    const bottles = Math.max(1, Math.ceil((durationMin / 60) * rate));
    let note = "Drink steadily, small sips — don't wait until you're thirsty.";
    if (tempF !== null && tempF !== undefined && tempF < 45) {
      note = 'Cold suppresses thirst — drink on a schedule anyway, and start with room-temperature bottles.';
    } else if (tempF !== null && tempF !== undefined && tempF >= 85) {
      note = "Hot day — add electrolytes and plan a refill stop if you're out past two bottles.";
    } else if (durationMin <= 60 && rideType === 'recovery') {
      note = 'Short and easy — one bottle is plenty.';
    }
    return { bottles, sodiumPerBottle: '400–600 mg sodium per bottle', note };
  }

  const CARBS_PER_HOUR = {
    recovery: { low: 0, high: 30 },
    endurance: { low: 45, high: 60 },
    tempo: { low: 60, high: 75 },
    intervals: { low: 70, high: 90 },
  };

  function fuelingPlan(durationMin, rideType) {
    const perHour = CARBS_PER_HOUR[rideType];
    const hours = durationMin / 60;
    const totalLow = Math.round(perHour.low * hours);
    const totalHigh = Math.round(perHour.high * hours);
    let note;
    if (rideType === 'recovery') {
      note = durationMin <= 60
        ? "Under an hour, easy — ride on water alone if you've eaten."
        : 'Easy pace burns mostly fat; a small snack is enough.';
    } else if (durationMin < 75) {
      note = 'A gel or a few chews mid-ride covers it.';
    } else {
      note = 'Start fueling in the first 30 minutes and eat on a schedule — a gel is ~25 g, a bar ~40 g of carbs.';
    }
    return { carbsLow: perHour.low, carbsHigh: perHour.high, totalLow, totalHigh, note };
  }

  const fmtMin = (min) => `${Math.round(min)} min`;

  function workoutPlan(durationMin, rideType) {
    const warm = Math.min(15, Math.max(8, Math.round(durationMin * 0.12)));
    const cool = Math.min(15, Math.max(5, Math.round(durationMin * 0.1)));
    const main = Math.max(10, durationMin - warm - cool);
    switch (rideType) {
      case 'recovery':
        return [
          { label: fmtMin(durationMin), detail: 'Easy Z1 spinning the whole way — conversational, soft-pedal every little rise. Let the legs flush out.' },
          { label: 'Cadence', detail: 'Keep it light and quick, around 90 rpm on the flats. No gear mashing.' },
        ];
      case 'tempo':
        return [
          { label: fmtMin(warm), detail: 'Progressive warm-up, finishing with 2 × 1 min at tempo to open up.' },
          { label: fmtMin(main), detail: 'Tempo blocks at strong-but-controlled effort (RPE 6–7): ride in ~12 min blocks with 4 min easy between. Smooth, aero, steady.' },
          { label: fmtMin(cool), detail: 'Easy Z1–Z2 cooldown.' },
        ];
      case 'intervals':
        return [
          { label: fmtMin(Math.max(warm, 15)), detail: 'Thorough warm-up with 3 × 30 sec build-ups to hard effort.' },
          { label: fmtMin(main), detail: 'Main set: 4–5 min efforts at RPE 9 (hard, just sustainable) with equal easy recovery between. Stop the set while you can still hold form and cadence.' },
          { label: fmtMin(cool), detail: 'Long easy cooldown — don\'t cut this short after hard work.' },
        ];
      default: // endurance
        return [
          { label: fmtMin(warm), detail: 'Easy Z1–Z2 warm-up, building gradually.' },
          { label: fmtMin(main), detail: 'Steady Z2, conversational pace. Add 5 × 30 sec high-cadence spin-ups (110+ rpm) spread through the middle, easy spinning between.' },
          { label: fmtMin(cool), detail: 'Easy cooldown, let the breathing settle.' },
        ];
    }
  }

  function clothingFor(tempF, precipChancePct) {
    let items;
    if (tempF < 35) {
      items = ['Thermal bib tights', 'Winter jacket over a thermal base layer', 'Insulated shoe covers', 'Warm gloves with liners', 'Skull cap or balaclava'];
    } else if (tempF < 45) {
      items = ['Thermal tights or bib tights', 'Thermal long-sleeve jersey plus a vest or light jacket', 'Full-finger gloves', 'Shoe covers', 'Ear band or cap under the helmet'];
    } else if (tempF < 55) {
      items = ['Bib shorts with leg warmers', 'Long-sleeve jersey plus a packable vest', 'Full-finger gloves', 'Toe covers'];
    } else if (tempF < 65) {
      items = ['Short-sleeve jersey with arm warmers', 'Packable vest for a cool start', 'Light full-finger gloves'];
    } else if (tempF < 78) {
      items = ['Short-sleeve jersey and bib shorts', 'Lightweight base layer'];
    } else {
      items = ['Lightest short-sleeve jersey and bib shorts', 'Sunscreen', 'Extra bottle — heat pushes fluid needs up'];
    }
    if (precipChancePct !== null && precipChancePct !== undefined && precipChancePct >= 50) {
      items = [...items, 'Rain jacket — rain is likely'];
    } else if (precipChancePct !== null && precipChancePct !== undefined && precipChancePct >= 30) {
      items = [...items, 'Packable rain shell, just in case'];
    }
    return [...items, 'Sunglasses', 'Front and rear lights'];
  }

  function formatDuration(durationMin) {
    if (durationMin < 60) return `${durationMin} min`;
    const h = Math.floor(durationMin / 60);
    const m = durationMin % 60;
    return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
  }

  /* ---------------- unit conversion (storage/model stay lb/psi) ---------------- */

  const LB_PER_KG = 2.2046226218;
  const PSI_PER_BAR = 14.5037738;
  const lbToKg = (lb) => lb / LB_PER_KG;
  const kgToLb = (kg) => kg * LB_PER_KG;
  const psiToBar = (psi) => psi / PSI_PER_BAR;
  const barToPsi = (bar) => bar * PSI_PER_BAR;

  function fmtPressure(psi, metric) {
    return metric ? psiToBar(psi).toFixed(2) : String(psi);
  }
  function pressureUnit(metric) {
    return metric ? 'bar' : 'psi';
  }
  function fmtWeight(lb, metric) {
    return metric ? `${lbToKg(lb).toFixed(1)} kg` : `${Number(lb.toFixed(1))} lb`;
  }
  function weightInputValue(lb, metric) {
    return metric ? lbToKg(lb).toFixed(1) : String(lb);
  }
  function weightInputToLb(value, metric) {
    const n = Number(value);
    return metric ? kgToLb(n) : n;
  }

  /* ---------------- data shape, validation, storage (spec §3.2/§3.5) ---------------- */

  const DEFAULT_LOCATION = { mode: 'city', cityId: 'nashville', label: 'Nashville, Tennessee', lat: 36.16589, lon: -86.78444 };
  const DEFAULT_PREFS = { bikeId: null, surface: 'greenway', rideType: 'endurance', durationMin: 120, unitSystem: 'imperial', wetAdjust: false };
  const DEFAULT_RIDER_WEIGHT_LB = 200;

  const emptyData = () => ({
    version: STORAGE_VERSION,
    // High-water mark for bike ids: ids are identities LWWT rides tag
    // by, so an id is never reused — deleting a bike must not let the
    // next bike added inherit its ride history/miles.
    nextBikeId: 1,
    bikes: [],
    riderWeightLb: DEFAULT_RIDER_WEIGHT_LB,
    location: { ...DEFAULT_LOCATION },
    prefs: { ...DEFAULT_PREFS },
  });

  const isNumIn = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  const isIntIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

  // Returns null when valid, else a human-readable reason.
  function validateBike(bike) {
    if (!bike || typeof bike !== 'object' || Array.isArray(bike)) return 'a bike is not an object';
    if (!Number.isInteger(bike.id) || bike.id < 1) return 'a bike has an invalid id';
    if (typeof bike.name !== 'string' || bike.name.trim().length < 1 || bike.name.length > 60) return 'a bike has an invalid name';
    if (!isIntIn(bike.frontMm, 15, 60)) return `bike "${bike.name}" has an invalid front tire width`;
    if (!isIntIn(bike.rearMm, 15, 60)) return `bike "${bike.name}" has an invalid rear tire width`;
    if (!['tubeless', 'tubes'].includes(bike.setup)) return `bike "${bike.name}" has an invalid setup`;
    if (!['disc', 'rim'].includes(bike.brake)) return `bike "${bike.name}" has an invalid brake type`;
    if (!isNumIn(bike.weightLb, 0, 60)) return `bike "${bike.name}" has an invalid weight`;
    // Retired is optional: data saved before retire-a-bike has no flag
    // and reads as active. When present it must be a plain boolean.
    if (bike.retired !== undefined && typeof bike.retired !== 'boolean') return `bike "${bike.name}" has an invalid retired flag`;
    // Starting miles is optional too: absent reads as 0. When present
    // it is the baseline the rider typed once — never negative.
    if (bike.startingMiles !== undefined && !isNumIn(bike.startingMiles, 0, 1000000)) return `bike "${bike.name}" has invalid starting miles`;
    return null;
  }

  function validateDataValue(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'the value is not a Tire Pressure Calculator data object';
    if (value.version !== STORAGE_VERSION) return 'the version is not 1';
    // Optional for data saved before non-reused ids; when present it
    // is the next id to hand out and must be a positive integer.
    if (value.nextBikeId !== undefined && !(Number.isInteger(value.nextBikeId) && value.nextBikeId >= 1)) return 'the next bike id is invalid';
    if (!Array.isArray(value.bikes)) return 'the bikes list is missing';
    const ids = new Set();
    for (const bike of value.bikes) {
      const reason = validateBike(bike);
      if (reason) return reason;
      if (ids.has(bike.id)) return `duplicate bike id ${bike.id}`;
      ids.add(bike.id);
    }
    if (!isNumIn(value.riderWeightLb, 50, 400)) return 'the rider weight is out of range';
    const loc = value.location;
    if (!loc || typeof loc !== 'object' || Array.isArray(loc)) return 'the location is missing';
    if (!['city', 'current'].includes(loc.mode)) return 'the location mode is invalid';
    if (!CITY_IDS.includes(loc.cityId)) return 'the location city is not in the city list';
    if (typeof loc.label !== 'string' || loc.label.trim().length < 1 || loc.label.length > 120) return 'the location label is invalid';
    if (!(loc.lat === null || loc.lat === undefined || isNumIn(loc.lat, -90, 90))) return 'the location latitude is invalid';
    if (!(loc.lon === null || loc.lon === undefined || isNumIn(loc.lon, -180, 180))) return 'the location longitude is invalid';
    const prefs = value.prefs;
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return 'the ride preferences are missing';
    if (!(prefs.bikeId === null || prefs.bikeId === undefined || ids.has(prefs.bikeId))) return 'the preferred bike is not in the garage';
    if (!SURFACE_IDS.includes(prefs.surface)) return 'the preferred surface is invalid';
    if (!RIDE_TYPE_IDS.includes(prefs.rideType)) return 'the preferred ride type is invalid';
    if (!isIntIn(prefs.durationMin, 0, 600)) return 'the preferred duration is invalid';
    if (!['imperial', 'metric'].includes(prefs.unitSystem)) return 'the preferred unit system is invalid';
    if (typeof prefs.wetAdjust !== 'boolean') return 'the wet adjustment preference is invalid';
    return null;
  }

  const isRetired = (bike) => bike.retired === true;
  const activeBikes = (d) => d.bikes.filter((b) => !isRetired(b));

  /* ---------------- bike miles (computed, never counted) ---------------- */

  // A bike's miles are always derived, never stored as a running
  // total: the starting-miles baseline typed once in the Garage plus
  // the recorded distance of every LWWT ride session tagged with
  // this bike. Editing, deleting, re-tagging or re-importing a ride
  // therefore recalculates correctly with nothing to double-count.
  // LWWT stores distance in kilometers (from the Wahoo FIT file);
  // 0.621371 is the same conversion LWWT itself displays.
  const KM_TO_MILES = 0.621371;
  // Indoor miles count too (Chief, 2026-12-26): any recorded
  // distance adds to the bike, trainer or outdoors; a ride with no
  // recorded distance adds zero. Place is never consulted here.
  const RIDE_TEMPLATES = ['Bike1', 'Bike2', 'FreeRide'];

  function sessionCountsForMiles(session) {
    if (!session || !RIDE_TEMPLATES.includes(session.template)) return false;
    if (!Number.isInteger(session.bikeId) || session.bikeId < 1) return false;
    if (typeof session.distanceKm !== 'number' || !Number.isFinite(session.distanceKm) || session.distanceKm <= 0) return false;
    return true;
  }

  // Tagged ride miles per bike id, from a sessions list. Sessions
  // tagged with a bike no longer in the garage land in the map under
  // that id and simply have no card to show on — clean orphaning.
  function rideMilesByBikeId(sessions) {
    const byId = new Map();
    for (const session of Array.isArray(sessions) ? sessions : []) {
      if (!sessionCountsForMiles(session)) continue;
      byId.set(session.bikeId, (byId.get(session.bikeId) || 0) + session.distanceKm * KM_TO_MILES);
    }
    return byId;
  }

  function bikeTotalMiles(bike, rideMiles) {
    const baseline = typeof bike.startingMiles === 'number' && Number.isFinite(bike.startingMiles) && bike.startingMiles > 0
      ? bike.startingMiles : 0;
    return baseline + (rideMiles?.get(bike.id) || 0);
  }

  // Whole miles with thousands separators — no false precision from
  // summing one-decimal kilometer readings. Always shown, including
  // "0 mi": every card reads the same way, and a new bike plainly
  // starts at zero rather than the number being missing.
  function fmtBikeMiles(totalMiles) {
    return `${Math.round(totalMiles).toLocaleString('en-US')} mi`;
  }

  // LWWT sessions, read defensively: no LWWT data, a corrupt value,
  // or a shape that is not a sessions list all mean zero ride miles —
  // the Garage still renders from its baseline alone.
  function loadWorkoutSessions(storage = getStorage()) {
    if (!storage) return [];
    let raw;
    try {
      raw = storage.getItem(LWWT_STORAGE_KEY);
    } catch {
      return [];
    }
    if (!raw) return [];
    let value;
    try { value = JSON.parse(raw); } catch { return []; }
    return value && Array.isArray(value.sessions) ? value.sessions : [];
  }

  // The next bike id to hand out for a data value: its stored
  // high-water mark, raised past every bike currently in the garage.
  // Data saved before the mark existed derives it as max(id) + 1 —
  // the best that can be known for ids deleted before then.
  function nextBikeIdFor(value) {
    const stored = Number.isInteger(value?.nextBikeId) && value.nextBikeId >= 1 ? value.nextBikeId : 1;
    const pastGarage = (Array.isArray(value?.bikes) ? value.bikes : [])
      .reduce((max, b) => (Number.isInteger(b?.id) ? Math.max(max, b.id + 1) : max), 1);
    return Math.max(stored, pastGarage);
  }

  // Allocate a fresh bike id against the current garage AND the ride
  // history on this device: an id any LWWT session already tags is
  // never handed out again, even if it arrived via an import whose
  // garage counter never knew about those rides. Deleted bikes'
  // miles therefore stay orphaned, never inherited.
  function allocateBikeId(data, sessions) {
    const pastRides = (Array.isArray(sessions) ? sessions : [])
      .reduce((max, s) => (Number.isInteger(s?.bikeId) && s.bikeId >= 1 ? Math.max(max, s.bikeId + 1) : max), 1);
    return Math.max(nextBikeIdFor(data), pastRides);
  }

  // Keep only the known fields, in stored order, so a round trip is stable.
  // The retired flag is written only when true, so a garage with no retired
  // bikes serializes exactly as it did before retire-a-bike. A preferred
  // bike that has been retired (e.g. an imported file) heals to the first
  // active bike, or null when every bike is retired — Home never lands on
  // a retired bike.
  function normalizeData(value) {
    const loc = value.location;
    const bikes = value.bikes.map((b) => ({
      id: b.id, name: b.name, frontMm: b.frontMm, rearMm: b.rearMm,
      setup: b.setup, brake: b.brake, weightLb: b.weightLb,
      ...(isRetired(b) ? { retired: true } : {}),
      // Written only when it says something, like retired: a garage
      // that never set a baseline serializes exactly as before.
      ...(typeof b.startingMiles === 'number' && b.startingMiles > 0 ? { startingMiles: b.startingMiles } : {}),
    }));
    const preferred = bikes.find((b) => b.id === value.prefs.bikeId);
    const bikeId = preferred && !isRetired(preferred)
      ? preferred.id
      : (value.prefs.bikeId === null || value.prefs.bikeId === undefined
        ? null
        : (bikes.find((b) => !isRetired(b))?.id ?? null));
    return {
      version: STORAGE_VERSION,
      // Always written: the mark must survive deleting the highest-id
      // bike (or every bike), or that id could be handed out again.
      nextBikeId: nextBikeIdFor(value),
      bikes,
      riderWeightLb: value.riderWeightLb,
      location: {
        mode: loc.mode,
        cityId: loc.cityId,
        label: loc.label,
        lat: loc.lat ?? null,
        lon: loc.lon ?? null,
      },
      prefs: {
        bikeId,
        surface: value.prefs.surface,
        rideType: value.prefs.rideType,
        durationMin: value.prefs.durationMin,
        unitSystem: value.prefs.unitSystem,
        wetAdjust: value.prefs.wetAdjust,
      },
    };
  }

  function getStorage() {
    try {
      return window.localStorage || null;
    } catch {
      return null;
    }
  }

  // The exact stored string this instance last read or wrote (null = no
  // stored value). Replace-style mutations (import, reset) compare against
  // it so a stale tab cannot silently overwrite data saved elsewhere;
  // ordinary mutations re-read storage and merge instead (below). This is
  // the LWWT storage pattern, adapted to TPC's single-object store.
  let knownRaw = null;

  // The stored value itself failing validation is the one protected case:
  // editing is disabled, export still offered (LWWT/iMT pattern).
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
    if (validateDataValue(value) !== null) return { status: 'blocked', data: null };
    knownRaw = raw;
    return { status: 'ok', data: normalizeData(value) };
  }

  // Single setItem write of one serialized value. Returns false when the
  // write throws — the previous stored value is untouched in that case.
  function saveData(data, storage = getStorage()) {
    if (!storage) return false;
    const serialized = JSON.stringify(normalizeData(data));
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

  // Apply a mutation to a freshly read store, so data saved by another tab
  // since this instance loaded survives this write. The mutator receives
  // the fresh data and returns the next data, or null to signal a conflict
  // (e.g. the bike being edited was deleted in another tab) — on conflict
  // nothing is written and the caller adopts the fresh data.
  function mutateData(mutator, storage = getStorage()) {
    const fresh = loadState(storage);
    if (fresh.status !== 'ok' || !fresh.data) return { ok: false, blocked: true, data: null };
    const next = mutator(fresh.data);
    if (next === null || next === undefined) return { ok: false, conflict: true, data: fresh.data };
    // Defense in depth: never write a value the loader itself would
    // reject (e.g. prefs pointing at a bike deleted in another tab) —
    // that stored value would lock editing in the protected state on the
    // next load. Refuse it as a conflict and adopt the fresh data instead.
    if (validateDataValue(next) !== null) return { ok: false, conflict: true, data: fresh.data };
    if (!saveData(next, storage)) return { ok: false, writeFailed: true, data: fresh.data };
    return { ok: true, data: normalizeData(next) };
  }

  // Replace the whole store (import, reset), but only when storage has not
  // moved on since this instance last read or wrote it. A stale replace is
  // refused and the caller refreshes from the fresh data instead.
  function replaceData(nextData, storage = getStorage()) {
    if (replaceIsStale(storage)) {
      const fresh = loadState(storage);
      return { ok: false, stale: true, status: fresh.status, data: fresh.data };
    }
    if (!saveData(nextData, storage)) return { ok: false, writeFailed: true, data: null };
    return { ok: true, data: normalizeData(nextData) };
  }

  function buildExport(data, exportedAt = new Date().toISOString()) {
    const normalized = normalizeData(data);
    return {
      version: STORAGE_VERSION,
      exportedAt,
      bikeCount: normalized.bikes.length,
      nextBikeId: normalized.nextBikeId,
      bikes: normalized.bikes,
      riderWeightLb: normalized.riderWeightLb,
      location: normalized.location,
      prefs: normalized.prefs,
    };
  }

  // Validates a full export file value. Returns { ok, error?, data? }.
  function validateImportValue(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'The file is not a Tire Pressure Calculator export.' };
    if (value.version !== STORAGE_VERSION) return { ok: false, error: 'Select a valid version 1 Tire Pressure Calculator JSON export.' };
    const reason = validateDataValue(value);
    if (reason) return { ok: false, error: `Invalid export: ${reason}.` };
    if (value.bikeCount !== value.bikes.length) return { ok: false, error: 'Invalid export: the header bike count does not match the bikes in the file.' };
    return { ok: true, data: normalizeData(value) };
  }

  // Import into a data object. Never mutates `current` — the caller writes
  // the returned data with saveData and only adopts it when the write
  // succeeds. A rejection is just { ok:false } with a message.
  function prepareImport(current, value, { replace = false } = {}) {
    const check = validateImportValue(value);
    if (!check.ok) return check;
    if (current.bikes.length > 0 && !replace) {
      return { ok: false, needsReplace: true, error: 'This calculator already has bikes in the garage. Confirm replace to import over them.' };
    }
    // Never rewind the id high-water mark: restoring an older export
    // over this garage must not resurrect ids handed out since (their
    // rides may still be tagged in LWWT).
    const data = { ...check.data, nextBikeId: Math.max(check.data.nextBikeId, nextBikeIdFor(current)) };
    return { ok: true, data };
  }

  /* ---------------- weather (reuse of js/weather-service.js) ---------------- */

  // The shared service maps its own condition labels; TPC's wet rule works
  // off the rain chance plus any rain-family label, per spec §2 (≥40%).
  function snapshotToWeather(snapshot, placeLabel) {
    if (!snapshot) return { ok: false, placeLabel };
    const label = snapshot.currentConditionLabel || null;
    const rainFamily = label !== null && /rain|drizzle|thunderstorm|snow/i.test(label);
    return {
      ok: true,
      tempF: snapshot.currentTemperature ?? null,
      feelsLikeF: snapshot.apparentTemperature ?? null,
      condition: rainFamily ? label : label,
      windMph: snapshot.windSpeed ?? null,
      windDir: null,
      highF: snapshot.todayHigh ?? null,
      precipChancePct: snapshot.precipitationProbability ?? null,
      fetchedAt: snapshot.fetchedAt ?? null,
      placeLabel: snapshot.locationName || placeLabel,
      timezone: snapshot.timezone || null,
    };
  }

  // The forecast is always looked up by coordinates when the location
  // carries them (city picks and GPS fixes both do); the place label is
  // display-only. In particular the generic GPS label "Current location"
  // is never sent as a place query — a reverse-geocode failure must not
  // turn into a weather lookup for that literal string.
  function weatherLocationFor(location) {
    if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lon)) return null;
    return {
      locationIdentifier: `tpc:${location.lat},${location.lon}`,
      locationName: location.label,
      latitude: location.lat,
      longitude: location.lon,
      timezone: 'auto',
    };
  }

  async function fetchWeatherFor(location) {
    const service = window.LandosWeatherService;
    if (!service) return { ok: false, placeLabel: location.label };
    try {
      const weatherLocation = weatherLocationFor(location);
      if (weatherLocation && typeof service.getWeatherForLocation === 'function') {
        const result = await service.getWeatherForLocation(weatherLocation, { unitSystem: 'imperial' });
        if (!result || !result.snapshot) return { ok: false, placeLabel: location.label };
        return snapshotToWeather(result.snapshot, location.label);
      }
      // No coordinates to look up by: fall back to the label query, except
      // for the generic GPS label, which is not a place.
      if (location.label === 'Current location' || typeof service.getWeather !== 'function') {
        return { ok: false, placeLabel: location.label };
      }
      const result = await service.getWeather(location.label, { unitSystem: 'imperial' });
      if (!result || !result.snapshot) return { ok: false, placeLabel: location.label };
      return snapshotToWeather(result.snapshot, location.label);
    } catch {
      return { ok: false, placeLabel: location.label };
    }
  }

  /* ---------------- app state / rendering ---------------- */

  let root = null;
  let store = { status: 'blocked', data: null };
  let currentView = 'home'; // 'home' | 'garage' | 'settings'
  let settingsReturn = 'home';
  let cityPanelOpen = false;
  let editingBikeId = null;
  let editDraft = null;
  let showAdd = false;
  let addDraft = null;
  let confirmDeleteId = null;
  let riderDraft = null;
  let bikeFormError = '';
  let settingsMsg = '';
  let settingsError = '';
  let pendingImport = null;
  let confirmReset = false;
  let savedFlash = null;
  let errorFlash = null;
  let copiedFlash = null;
  let flashTimer = null;
  let weatherState = { status: 'idle', weather: null, key: '' };
  let locating = false;
  let locationError = '';

  const data = () => store.data;
  const metric = () => data().prefs.unitSystem === 'metric';
  const selectedBike = () => {
    const d = data();
    const active = activeBikes(d);
    return active.find((b) => b.id === d.prefs.bikeId) || active[0] || null;
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function flash(msg) {
    savedFlash = msg;
    errorFlash = null;
    if (flashTimer) window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => { savedFlash = null; render(); }, 2500);
    render();
  }

  function flashError(msg) {
    errorFlash = msg;
    savedFlash = null;
    render();
  }

  // Persist a mutation. The mutator is applied to a freshly read store
  // (mutateData), never to this tab's possibly stale in-memory copy, so a
  // change saved by another tab is not overwritten. On a write failure the
  // fresh stored data is adopted and editing is never disabled (spec §3.2).
  // `onCommitted` runs after the write succeeds but BEFORE the render that
  // follows, so callers clear editor state there — the rendered UI must
  // never show a form whose draft is already gone.
  function commit(mutator, successMsg, onCommitted) {
    const result = mutateData(mutator);
    if (result.blocked) {
      store = { status: 'blocked', data: null };
      render();
      return false;
    }
    if (result.conflict) {
      store = { status: 'ok', data: result.data };
      flashError('That bike was removed in another tab — your garage has been refreshed, so nothing was overwritten.');
      return false;
    }
    if (!result.ok) {
      store = { status: 'ok', data: result.data };
      flashError("Unable to save — this device's storage refused the write. Your existing data is unchanged.");
      return false;
    }
    store = { status: 'ok', data: result.data };
    if (onCommitted) onCommitted(result.data);
    if (successMsg) flash(successMsg);
    else render();
    return true;
  }

  // Build the next data for a prefs patch against the FRESH store, or
  // return null to reject the patch as a conflict. A bikeId in the patch
  // (the bike-selection path) must exist in the fresh garage — a stale
  // tab can still show a button for a bike another tab deleted, and
  // writing that id would store a value the loader rejects ("the
  // preferred bike is not in the garage"), locking editing on reload.
  // The resulting data is also run through the loader's own validation,
  // so this path can never produce a stored value that fails it.
  function applyPrefsPatch(fresh, patch) {
    // A retired bike is not pickable either: a stale tab can still show a
    // button for a bike another tab retired.
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'bikeId')
      && patch.bikeId !== null && patch.bikeId !== undefined
      && !activeBikes(fresh).some((b) => b.id === patch.bikeId)) return null;
    const active = activeBikes(fresh);
    const bike = active.find((b) => b.id === fresh.prefs.bikeId) || active[0] || null;
    const next = { ...fresh, prefs: { ...fresh.prefs, bikeId: bike ? bike.id : null, ...patch } };
    if (validateDataValue(next) !== null) return null;
    return next;
  }

  function updatePrefs(patch) {
    return commit((fresh) => applyPrefsPatch(fresh, patch));
  }

  function setUnitSystem(unitSystem) {
    if (unitSystem === data().prefs.unitSystem) return;
    const toMetric = unitSystem === 'metric';
    riderDraft = null;
    if (editDraft) editDraft = convertDraftWeight(editDraft, toMetric);
    if (addDraft) addDraft = convertDraftWeight(addDraft, toMetric);
    updatePrefs({ unitSystem });
  }

  function navigate(view) {
    currentView = view;
    render();
    window.scrollTo({ top: 0 });
  }

  function openSettings() {
    settingsReturn = currentView === 'settings' ? 'home' : currentView;
    cityPanelOpen = false;
    settingsMsg = '';
    settingsError = '';
    pendingImport = null;
    confirmReset = false;
    navigate('settings');
  }

  /* ---------------- weather loading ---------------- */

  function locationKey(location) {
    return `${location.mode}:${location.cityId}:${location.label}:${location.lat}:${location.lon}`;
  }

  function ensureWeather() {
    if (store.status !== 'ok') return;
    const key = locationKey(data().location);
    if (weatherState.key === key && weatherState.status !== 'idle') return;
    weatherState = { status: 'loading', weather: null, key };
    fetchWeatherFor(data().location).then((weather) => {
      if (weatherState.key !== key) return;
      weatherState = { status: 'done', weather, key };
      render();
    });
  }

  function retryWeather() {
    weatherState = { status: 'idle', weather: null, key: '' };
    ensureWeather();
    render();
  }

  /* ---------------- ride card ---------------- */

  function currentDerived() {
    const d = data();
    const bike = selectedBike();
    if (!bike) return null;
    const { surface, rideType, durationMin } = d.prefs;
    const weatherOk = weatherState.weather && weatherState.weather.ok ? weatherState.weather : null;
    const wetApplied = wetAdjustmentApplies(d.prefs.wetAdjust, weatherOk);
    const pressures = computePressures(bike, d.riderWeightLb, surface, rideType, wetApplied);
    return {
      bike,
      surface,
      rideType,
      durationMin,
      weatherOk,
      wetApplied,
      pressures,
      surfaceLabel: SURFACES.find((s) => s.id === surface)?.label || surface,
      rideLabel: RIDE_TYPES.find((r) => r.id === rideType)?.label || rideType,
      hydration: hydrationPlan(durationMin, rideType, weatherOk ? weatherOk.tempF : null),
      fueling: fuelingPlan(durationMin, rideType),
      blocks: workoutPlan(durationMin, rideType),
    };
  }

  function rideCardText() {
    const derived = currentDerived();
    if (!derived) return '';
    const { bike, pressures, surfaceLabel, rideLabel, durationMin, wetApplied, weatherOk, hydration, fueling, blocks } = derived;
    const m = metric();
    const lines = [
      `${bike.name} — ${surfaceLabel} · ${rideLabel} · ${formatDuration(durationMin)}`,
      `Front ${fmtPressure(pressures.front.psi, m)} ${pressureUnit(m)} (${fmtPressure(pressures.front.low, m)}–${fmtPressure(pressures.front.high, m)}) · Rear ${fmtPressure(pressures.rear.psi, m)} ${pressureUnit(m)} (${fmtPressure(pressures.rear.low, m)}–${fmtPressure(pressures.rear.high, m)})`,
      `${bike.frontMm}/${bike.rearMm} mm ${bike.setup} · system weight ${fmtWeight(pressures.systemWeightLb, m)}`,
    ];
    if (wetApplied) lines.push(`Wet adjustment: −${Math.round((1 - WET_FACTOR) * 100)}% applied`);
    if (weatherOk) {
      const bits = [
        weatherOk.tempF !== null ? `${Math.round(weatherOk.tempF)}°F` : null,
        weatherOk.condition,
        weatherOk.windMph !== null ? `wind ${Math.round(weatherOk.windMph)} mph` : null,
        weatherOk.precipChancePct !== null ? `rain chance ${Math.round(weatherOk.precipChancePct)}%` : null,
      ].filter((b) => b !== null);
      if (bits.length) lines.push(`${weatherOk.placeLabel} weather: ${bits.join(', ')}`);
    }
    lines.push(
      `Hydration: ${hydration.bottles} × 24 oz bottle${hydration.bottles === 1 ? '' : 's'} · ${hydration.sodiumPerBottle}`,
      `Fueling: ${fueling.carbsLow}–${fueling.carbsHigh} g carbs/hr (≈ ${fueling.totalLow}–${fueling.totalHigh} g total)`,
      `Suggested ride — ${rideLabel.toLowerCase()}:`,
      ...blocks.map((b) => `• ${b.label} — ${b.detail}`),
    );
    return lines.join('\n');
  }

  async function copyRideCard() {
    const text = rideCardText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch { /* nothing more to try */ }
    }
    copiedFlash = 'Ride card copied';
    render();
    window.setTimeout(() => { copiedFlash = null; render(); }, 2500);
  }

  async function shareRideCard() {
    try {
      await navigator.share({ title: 'Ride card', text: rideCardText() });
    } catch {
      // User dismissed the share sheet — nothing to report.
    }
  }

  /* ---------------- location ---------------- */

  function chooseCity(city) {
    locationError = '';
    cityPanelOpen = false;
    commit((fresh) => ({
      ...fresh,
      location: { mode: 'city', cityId: city.id, label: city.label, lat: city.lat, lon: city.lon },
    }), 'Location saved');
  }

  // One tap, on demand only — no background tracking. Denied/failed
  // permission falls back to the place already chosen, with a message.
  function useCurrentLocation() {
    locationError = '';
    const d = data();
    if (!('geolocation' in navigator)) {
      locationError = `This device doesn't offer location — still using ${d.location.label}.`;
      render();
      return;
    }
    locating = true;
    render();
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Math.round(position.coords.latitude * 1000) / 1000;
        const lon = Math.round(position.coords.longitude * 1000) / 1000;
        // Place-name lookup (same BigDataCloud lookup the prototype used);
        // any failure just labels it "Current location".
        let label = 'Current location';
        try {
          const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
          if (res.ok) {
            const payload = await res.json();
            const city = payload.city || payload.locality;
            if (city) label = [city, payload.principalSubdivision].filter(Boolean).join(', ');
          }
        } catch { /* keep the generic label */ }
        locating = false;
        commit((fresh) => ({
          ...fresh,
          location: { mode: 'current', cityId: fresh.location.cityId, label, lat, lon },
        }), `Location set to ${label}`);
      },
      () => {
        locating = false;
        locationError = `Couldn't get your location — still using ${data().location.label}. Check location permission and try again.`;
        render();
      },
      { timeout: 10000, maximumAge: 5 * 60 * 1000 },
    );
  }

  /* ---------------- garage drafts ---------------- */

  function blankDraft() {
    return { name: '', frontMm: '28', rearMm: '28', setup: 'tubeless', brake: 'disc', weight: weightInputValue(18, metric()), startingMiles: '' };
  }

  function draftFromBike(bike) {
    return {
      name: bike.name,
      frontMm: String(bike.frontMm),
      rearMm: String(bike.rearMm),
      setup: bike.setup,
      brake: bike.brake,
      weight: weightInputValue(bike.weightLb, metric()),
      startingMiles: bike.startingMiles > 0 ? String(bike.startingMiles) : '',
    };
  }

  function convertDraftWeight(draft, toMetric) {
    const lb = weightInputToLb(draft.weight, !toMetric);
    return Number.isFinite(lb) ? { ...draft, weight: weightInputValue(lb, toMetric) } : draft;
  }

  // Garage form ranges follow the import validation (spec §3.2) so anything
  // saved in the app always re-imports cleanly from its own export.
  function validateDraft(draft) {
    if (!draft.name.trim()) return 'Give the bike a name first.';
    const front = Number(draft.frontMm);
    const rear = Number(draft.rearMm);
    if (!Number.isInteger(front) || front < 15 || front > 60 || !Number.isInteger(rear) || rear < 15 || rear > 60) {
      return 'Tire widths need to be whole numbers between 15 and 60 mm.';
    }
    const weightLb = weightInputToLb(draft.weight, metric());
    if (!Number.isFinite(weightLb) || weightLb <= 0 || weightLb > 60) {
      return metric() ? 'Bike weight needs to be between 0 and 27.2 kg.' : 'Bike weight needs to be between 0 and 60 lb.';
    }
    // Starting miles: blank means no baseline (0). Anything typed
    // must be a plain non-negative number within the import range,
    // so a saved garage always re-imports from its own export.
    const starting = String(draft.startingMiles ?? '').trim();
    if (starting !== '') {
      const miles = Number(starting);
      if (!Number.isFinite(miles) || miles < 0 || miles > 1000000) {
        return 'Starting miles needs to be 0 or more — or leave it blank.';
      }
    }
    return null;
  }

  function draftToBikeFields(draft) {
    return {
      name: draft.name.trim(),
      frontMm: Number(draft.frontMm),
      rearMm: Number(draft.rearMm),
      setup: draft.setup,
      brake: draft.brake,
      weightLb: Math.round(weightInputToLb(draft.weight, metric()) * 10) / 10,
      // Explicit even when blank/0, so clearing the field on edit
      // removes the baseline instead of the old value surviving the
      // spread; normalizeData drops it from the stored record.
      startingMiles: (() => {
        const miles = Number(String(draft.startingMiles ?? '').trim());
        return Number.isFinite(miles) && miles > 0 ? Math.round(miles * 10) / 10 : undefined;
      })(),
    };
  }

  function saveAddBike() {
    const error = validateDraft(addDraft);
    if (error) { bikeFormError = error; render(); return; }
    bikeFormError = '';
    const fields = draftToBikeFields(addDraft);
    // The new id is assigned against the fresh store inside the mutator,
    // and the add form is cleared in onCommitted — before commit renders —
    // so the form never stays visible with its draft already reset.
    commit((fresh) => {
      // Non-reused identity: past the garage high-water mark and past
      // every id LWWT rides already tag, so a deleted bike's miles
      // can never be inherited by the next bike added.
      const nextId = allocateBikeId(fresh, loadWorkoutSessions());
      return { ...fresh, nextBikeId: nextId + 1, bikes: [...fresh.bikes, { id: nextId, ...fields }] };
    }, 'Bike added', () => {
      showAdd = false;
      addDraft = blankDraft();
    });
  }

  function saveEditBike() {
    const error = validateDraft(editDraft);
    if (error) { bikeFormError = error; render(); return; }
    bikeFormError = '';
    const fields = draftToBikeFields(editDraft);
    const id = editingBikeId;
    // Editor state is cleared in onCommitted — before commit renders — so
    // the rendered UI never shows the edit form (or its Save button) after
    // editDraft is gone; a second Save activation cannot throw.
    commit((fresh) => {
      if (!fresh.bikes.some((b) => b.id === id)) return null; // deleted in another tab
      return { ...fresh, bikes: fresh.bikes.map((b) => (b.id === id ? { ...b, ...fields } : b)) };
    }, 'Bike saved', () => {
      editingBikeId = null;
      editDraft = null;
    });
  }

  function deleteBike(id) {
    // Same ordering as the saves: the editor state is cleared before the
    // render that follows the successful write. The preferred-bike
    // fallback is the first ACTIVE bike left — never a retired one.
    commit((fresh) => {
      const bikes = fresh.bikes.filter((b) => b.id !== id);
      const fallback = bikes.find((b) => !isRetired(b));
      const prefs = fresh.prefs.bikeId === id ? { ...fresh.prefs, bikeId: fallback ? fallback.id : null } : fresh.prefs;
      return { ...fresh, bikes, prefs };
    }, 'Bike removed', () => {
      editingBikeId = null;
      editDraft = null;
      confirmDeleteId = null;
    });
  }

  // Retire / un-retire: one flag on the bike record, specs untouched.
  // Retiring the preferred bike moves Home to the first active bike left
  // (or null when all are retired); un-retiring into an empty preference
  // (every bike was retired) makes that bike the preferred one again.
  // Reversible, so no confirm step — unlike Remove.
  function setBikeRetired(id, retired) {
    commit((fresh) => {
      if (!fresh.bikes.some((b) => b.id === id)) return null; // deleted in another tab
      const bikes = fresh.bikes.map((b) => {
        if (b.id !== id) return b;
        if (retired) return { ...b, retired: true };
        const { retired: _wasRetired, ...rest } = b;
        return rest;
      });
      let prefs = fresh.prefs;
      if (retired && fresh.prefs.bikeId === id) {
        const fallback = bikes.find((b) => !isRetired(b));
        prefs = { ...fresh.prefs, bikeId: fallback ? fallback.id : null };
      } else if (!retired && (fresh.prefs.bikeId === null || fresh.prefs.bikeId === undefined)) {
        prefs = { ...fresh.prefs, bikeId: id };
      }
      return { ...fresh, bikes, prefs };
    }, retired ? 'Bike retired' : 'Bike back in the garage', () => {
      editingBikeId = null;
      editDraft = null;
      confirmDeleteId = null;
    });
  }

  /* ---------------- export / import / reset ---------------- */

  async function downloadJson(filename, text, statusEl) {
    try {
      const result = await window.LandosWorldExport.exportTextFile({ filename, text });
      if (statusEl) {
        statusEl.textContent = !result.completed
          ? 'Export cancelled.'
          : result.method === 'download'
            ? 'Export download requested.'
            : 'Export complete.';
      }
    } catch {
      if (statusEl) statusEl.textContent = 'Unable to export right now. Please try again.';
    }
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function doExport() {
    downloadJson(`tire-pressure-calculator-${todayISO()}.json`, JSON.stringify(buildExport(data()), null, 2), root.querySelector('[data-tpc-export-status]'));
  }

  function doExportRaw() {
    const storage = getStorage();
    let raw = null;
    try { raw = storage ? storage.getItem(STORAGE_KEY) : null; } catch { raw = null; }
    const status = root.querySelector('[data-tpc-export-status]');
    if (raw === null) { if (status) status.textContent = 'No saved data to export.'; return; }
    downloadJson(`tire-pressure-calculator-stored-${todayISO()}.json`, raw, status);
  }

  async function handleImportFile(file) {
    pendingImport = null;
    settingsError = '';
    settingsMsg = '';
    let value;
    try {
      value = JSON.parse(await file.text());
    } catch {
      settingsError = 'Unable to read this file as Tire Pressure Calculator JSON.';
      render();
      return;
    }
    const prepared = prepareImport(data(), value, { replace: false });
    if (!prepared.ok && prepared.needsReplace) {
      pendingImport = value;
      render();
      return;
    }
    if (!prepared.ok) {
      settingsError = prepared.error;
      render();
      return;
    }
    // Replace-style write: refuse when another tab saved since this page
    // loaded, rather than overwriting its data (LWWT pattern).
    const result = replaceData(prepared.data);
    if (result.stale) {
      store = { status: result.status, data: result.data };
      settingsError = 'Your calculator data changed in another tab since this page loaded, so the import was stopped to avoid overwriting it. Your data has been refreshed — please review it and import again.';
      render();
      return;
    }
    if (!result.ok) {
      settingsError = "Unable to import — this device's storage refused the write. Your existing data is unchanged.";
      render();
      return;
    }
    store = { status: 'ok', data: result.data };
    weatherState = { status: 'idle', weather: null, key: '' };
    settingsMsg = `Imported ${result.data.bikes.length} bike${result.data.bikes.length === 1 ? '' : 's'}.`;
    render();
  }

  function confirmPendingImport() {
    if (!pendingImport) return;
    const prepared = prepareImport(data(), pendingImport, { replace: true });
    pendingImport = null;
    if (!prepared.ok) { settingsError = prepared.error; render(); return; }
    const result = replaceData(prepared.data);
    if (result.stale) {
      store = { status: result.status, data: result.data };
      settingsError = 'Your calculator data changed in another tab since this page loaded, so the import was stopped to avoid overwriting it. Your data has been refreshed — please review it and import again.';
      render();
      return;
    }
    if (!result.ok) {
      settingsError = "Unable to import — this device's storage refused the write. Your existing data is unchanged.";
      render();
      return;
    }
    store = { status: 'ok', data: result.data };
    weatherState = { status: 'idle', weather: null, key: '' };
    settingsMsg = `Imported ${result.data.bikes.length} bike${result.data.bikes.length === 1 ? '' : 's'} — previous data was replaced.`;
    render();
  }

  function doReset() {
    // Replace-style write, stale-guarded like the imports above. The
    // id high-water mark survives the reset — LWWT rides may still
    // tag those ids, and a post-reset bike must not inherit them.
    const result = replaceData({ ...emptyData(), nextBikeId: nextBikeIdFor(data()) });
    if (result.stale) {
      store = { status: result.status, data: result.data };
      settingsError = 'Your calculator data changed in another tab since this page loaded, so the reset was stopped to avoid overwriting it. Your data has been refreshed.';
      render();
      return;
    }
    if (!result.ok) {
      settingsError = "Unable to reset — this device's storage refused the write. Your data is unchanged.";
      render();
      return;
    }
    store = { status: 'ok', data: result.data };
    confirmReset = false;
    pendingImport = null;
    editingBikeId = null;
    editDraft = null;
    showAdd = false;
    weatherState = { status: 'idle', weather: null, key: '' };
    settingsMsg = 'Calculator data has been reset.';
    render();
  }

  /* ---------------- rendering ---------------- */

  function choiceButton({ selected, action, attrs = '', label, hint }) {
    return `<button type="button" class="tpc_choice${selected ? ' tpc_choice--selected' : ''}" aria-pressed="${selected ? 'true' : 'false'}" data-tpc-action="${action}" ${attrs}>
      <span class="tpc_choice_label">${escapeHtml(label)}</span>
      ${hint ? `<span class="tpc_choice_hint">${escapeHtml(hint)}</span>` : ''}
    </button>`;
  }

  function renderHeader() {
    if (currentView === 'settings') {
      return `<div class="tpc_topbar">
        <button type="button" class="tpc_back" data-tpc-action="settings-back">← Back</button>
        <h1 class="tpc_title">Settings</h1>
      </div>`;
    }
    return `<div class="tpc_topbar">
      <h1 class="tpc_title">${currentView === 'garage' ? 'Garage' : 'Set up your ride'}</h1>
      <button type="button" class="tpc_gear" aria-label="Settings" data-tpc-action="open-settings">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path></svg>
      </button>
    </div>`;
  }

  function renderPillNav() {
    if (currentView === 'settings') return '';
    const item = (view, label, icon) => `<button type="button" class="tpc_pill_item${currentView === view ? ' tpc_pill_item--active' : ''}" ${currentView === view ? 'aria-current="page"' : ''} data-tpc-action="nav" data-view="${view}">${icon}<span>${label}</span></button>`;
    const homeIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>';
    const garageIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V9l9-6 9 6v12"/><path d="M7 21v-9h10v9"/><path d="M7 15.5h10"/><path d="M7 18.5h10"/></svg>';
    // The shell is the unfiltered wrapper carrying the bottom veil; the
    // pill inside it carries the frosted backdrop blur. They must stay
    // separate elements: a backdrop-filter on the veil's parent creates
    // a backdrop root the veil cannot sample the page through.
    return `<div class="tpc_pill_nav_shell"><nav class="tpc_pill_nav" aria-label="Primary">${item('home', 'Home', homeIcon)}${item('garage', 'Garage', garageIcon)}</nav></div>`;
  }

  function renderFlash() {
    if (!savedFlash && !errorFlash) return '';
    const bottomClass = currentView === 'settings' ? ' tpc_flash--settings' : '';
    return `<div class="tpc_flash${bottomClass}">${savedFlash
      ? `<p role="status" class="tpc_flash_ok">${escapeHtml(savedFlash)}</p>`
      : `<p role="alert" class="tpc_flash_error">${escapeHtml(errorFlash)}</p>`}</div>`;
  }

  function wetStatusText(derived) {
    const d = data();
    const wetPct = Math.round((1 - WET_FACTOR) * 100);
    if (!d.prefs.wetAdjust) return 'Off — pressure ignores the weather.';
    if (weatherState.status === 'loading' || weatherState.status === 'idle') return 'On — checking the weather…';
    if (!derived || !derived.weatherOk) return 'On, but weather is unavailable — no adjustment applied.';
    if (derived.wetApplied) {
      return `Wet adjustment applied: −${wetPct}%${derived.weatherOk.precipChancePct !== null ? ` (rain chance ${Math.round(derived.weatherOk.precipChancePct)}%)` : derived.weatherOk.condition ? ` (${derived.weatherOk.condition.toLowerCase()})` : ''}.`;
    }
    return 'On — forecast is dry, no adjustment.';
  }

  function renderHome() {
    const d = data();
    const derived = currentDerived();
    if (!derived) {
      const allRetired = d.bikes.length > 0;
      return `<section class="tpc_card tpc_empty">
        <p class="tpc_empty_title">${allRetired ? 'All your bikes are retired.' : 'No bikes in the garage yet.'}</p>
        <p class="tpc_dim">${allRetired ? 'Un-retire one in the Garage, or add a new bike, and the calculator will have something to work with.' : 'Add your first bike in the Garage and the calculator will have something to work with.'}</p>
        <button type="button" class="tpc_primary_btn" data-tpc-action="nav" data-view="garage">Go to the Garage</button>
      </section>
      ${renderWeatherCard()}`;
    }
    const { bike, pressures, surfaceLabel, rideLabel, durationMin, hydration, fueling, blocks } = derived;
    const m = metric();
    const wetPct = Math.round((1 - WET_FACTOR) * 100);
    const cappedWheels = [pressures.front.capped ? 'Front' : null, pressures.rear.capped ? 'Rear' : null].filter(Boolean);
    const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
    const gauge = (label, wheel) => `<div class="tpc_gauge_wheel">
        <p class="tpc_gauge_label">${label}</p>
        <p class="tpc_gauge_num${m ? ' tpc_gauge_num--metric' : ''}">${fmtPressure(wheel.psi, m)}</p>
        <p class="tpc_gauge_unit">${pressureUnit(m)}</p>
        <p class="tpc_gauge_range">${fmtPressure(wheel.low, m)}–${fmtPressure(wheel.high, m)}</p>
      </div>`;
    return `
    <div class="tpc_sticky" aria-label="Current recommended pressure">
      <p class="tpc_sticky_pressures">F ${fmtPressure(pressures.front.psi, m)}<span class="tpc_sticky_sep">·</span>R ${fmtPressure(pressures.rear.psi, m)}<span class="tpc_sticky_unit">${pressureUnit(m)}</span>${derived.wetApplied ? `<span class="tpc_sticky_wet">wet −${wetPct}%</span>` : ''}</p>
      <p class="tpc_sticky_bike">${escapeHtml(bike.name)} · ${escapeHtml(surfaceLabel)}</p>
    </div>

    <section aria-label="Choose a bike">
      <h2 class="tpc_section_title">Pick your bike</h2>
      <div class="tpc_grid">
        ${activeBikes(d).map((b) => choiceButton({ selected: b.id === bike.id, action: 'pick-bike', attrs: `data-id="${b.id}"`, label: b.name, hint: `${b.frontMm}/${b.rearMm} mm · ${b.setup} · ${b.brake}` })).join('')}
      </div>
    </section>

    <section aria-label="Ride details" class="tpc_stack">
      <div>
        <h2 class="tpc_section_title">Surface</h2>
        <div class="tpc_grid">
          ${SURFACES.map((s) => choiceButton({ selected: d.prefs.surface === s.id, action: 'pick-surface', attrs: `data-id="${s.id}"`, label: s.label, hint: s.hint })).join('')}
        </div>
      </div>
      <div>
        <h2 class="tpc_section_title">Ride type</h2>
        <div class="tpc_grid">
          ${RIDE_TYPES.map((r) => choiceButton({ selected: d.prefs.rideType === r.id, action: 'pick-ride-type', attrs: `data-id="${r.id}"`, label: r.label, hint: r.hint })).join('')}
        </div>
      </div>
      <div>
        <h2 class="tpc_section_title">Duration</h2>
        <div class="tpc_duration_row">
          ${DURATION_PRESETS.map((mins) => `<button type="button" class="tpc_duration_preset${durationMin === mins ? ' tpc_duration_preset--selected' : ''}" aria-pressed="${durationMin === mins ? 'true' : 'false'}" data-tpc-action="pick-duration" data-min="${mins}">${formatDuration(mins)}</button>`).join('')}
        </div>
        <div class="tpc_stepper">
          <button type="button" aria-label="Shorter ride" data-tpc-action="duration-step" data-delta="-15">−</button>
          <p class="tpc_stepper_value">${formatDuration(durationMin)}</p>
          <button type="button" aria-label="Longer ride" data-tpc-action="duration-step" data-delta="15">+</button>
        </div>
      </div>
    </section>

    <section aria-label="Recommended tire pressure" class="tpc_panel">
      <div class="tpc_panel_head">
        <div class="tpc_panel_bike">
          <p class="tpc_panel_name">${escapeHtml(bike.name)}</p>
          <p class="tpc_panel_sub">${escapeHtml(surfaceLabel)} · ${escapeHtml(rideLabel)} · ${formatDuration(durationMin)}</p>
        </div>
        <div class="tpc_units_toggle" role="group" aria-label="Units">
          ${[{ id: 'imperial', label: 'lb · psi' }, { id: 'metric', label: 'kg · bar' }].map((u) => `<button type="button" class="tpc_units_btn${d.prefs.unitSystem === u.id ? ' tpc_units_btn--active' : ''}" aria-pressed="${d.prefs.unitSystem === u.id ? 'true' : 'false'}" data-tpc-action="units" data-id="${u.id}">${u.label}</button>`).join('')}
        </div>
      </div>
      <div class="tpc_gauges">${gauge('Front', pressures.front)}<div class="tpc_gauge_divider" aria-hidden="true"></div>${gauge('Rear', pressures.rear)}</div>
      <p class="tpc_panel_note">${bike.frontMm}/${bike.rearMm} mm ${escapeHtml(bike.setup)} · system weight <span class="tpc_num">${fmtWeight(pressures.systemWeightLb, m)}</span> (you + bike)</p>
      ${cappedWheels.length ? `<p class="tpc_capped">${cappedWheels.join(' and ')} held at the safe max for this tire setup — don't inflate past it.</p>` : ''}
      <div class="tpc_wet_row">
        <div class="tpc_wet_text">
          <p class="tpc_wet_title">Lower pressure when wet</p>
          <p class="tpc_wet_status">${escapeHtml(wetStatusText(derived))}</p>
        </div>
        <button type="button" role="switch" aria-checked="${d.prefs.wetAdjust ? 'true' : 'false'}" aria-label="Lower pressure when wet" class="tpc_switch${d.prefs.wetAdjust ? ' tpc_switch--on' : ''}" data-tpc-action="wet-toggle"><span class="tpc_switch_knob" aria-hidden="true"></span></button>
      </div>
      <div class="tpc_card_actions">
        <button type="button" class="tpc_outline_btn" data-tpc-action="copy-card">${copiedFlash ? escapeHtml(copiedFlash) : 'Copy ride card'}</button>
        ${canShare ? '<button type="button" class="tpc_primary_btn" data-tpc-action="share-card">Share ride card</button>' : ''}
      </div>
    </section>

    ${renderWeatherCard()}

    <section aria-label="Fueling and workout" class="tpc_card">
      <h3 class="tpc_card_title">Hydration</h3>
      <p class="tpc_card_main">${hydration.bottles} × 24 oz bottle${hydration.bottles === 1 ? '' : 's'} <span class="tpc_dim_inline">${escapeHtml(hydration.sodiumPerBottle)}</span></p>
      <p class="tpc_dim">${escapeHtml(hydration.note)}</p>
      <div class="tpc_card_divider">
        <h3 class="tpc_card_title">Fueling</h3>
        <p class="tpc_card_main">${fueling.carbsLow}–${fueling.carbsHigh} g carbs/hr <span class="tpc_dim_inline">≈ ${fueling.totalLow}–${fueling.totalHigh} g total</span></p>
        <p class="tpc_dim">${escapeHtml(fueling.note)}</p>
      </div>
      <div class="tpc_card_divider">
        <h3 class="tpc_card_title">Suggested ride — ${escapeHtml(rideLabel.toLowerCase())}</h3>
        <ul class="tpc_blocks">
          ${blocks.map((b) => `<li class="tpc_block"><span class="tpc_block_label">${escapeHtml(b.label)}</span><span>${escapeHtml(b.detail)}</span></li>`).join('')}
        </ul>
      </div>
    </section>`;
  }

  function renderWeatherCard() {
    const d = data();
    const place = data() ? d.location.label : '';
    const weather = weatherState.weather;
    if (weatherState.status === 'loading' || weatherState.status === 'idle') {
      return `<section aria-label="Weather" class="tpc_card">
        <h2 class="tpc_section_title">${escapeHtml(place)} weather</h2>
        <p class="tpc_dim tpc_card_spaced">Checking the sky…</p>
      </section>`;
    }
    if (!weather || !weather.ok) {
      return `<section aria-label="Weather" class="tpc_card">
        <h2 class="tpc_section_title">${escapeHtml(place)} weather</h2>
        <p class="tpc_card_main tpc_card_spaced">Weather unavailable right now.</p>
        <p class="tpc_dim">Check a forecast before you dress for the ride — no guessing here.</p>
        <button type="button" class="tpc_outline_btn tpc_card_spaced" data-tpc-action="weather-retry">Try again</button>
      </section>`;
    }
    const clothingTemp = weather.feelsLikeF ?? weather.tempF ?? 60;
    const clothing = clothingFor(clothingTemp, weather.precipChancePct);
    const updated = weather.fetchedAt
      ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: weather.timezone || 'America/Chicago', timeZoneName: 'short' }).format(new Date(weather.fetchedAt))
      : null;
    return `<section aria-label="Weather" class="tpc_card">
      <div class="tpc_weather_head">
        <div>
          <h2 class="tpc_section_title">${escapeHtml(weather.placeLabel)} weather</h2>
          <p class="tpc_card_main tpc_card_spaced">${escapeHtml(weather.condition ?? '—')}${weather.highF !== null ? `<span class="tpc_dim_inline"> · high ${Math.round(weather.highF)}°</span>` : ''}</p>
          <p class="tpc_dim">${weather.feelsLikeF !== null ? `Feels like ${Math.round(weather.feelsLikeF)}° · ` : ''}${weather.windMph !== null ? `Wind ${Math.round(weather.windMph)} mph · ` : ''}${weather.precipChancePct !== null ? `Rain chance ${Math.round(weather.precipChancePct)}%` : ''}</p>
        </div>
        <p class="tpc_weather_temp">${weather.tempF !== null ? `${Math.round(weather.tempF)}°` : '—'}</p>
      </div>
      <h3 class="tpc_card_title tpc_teal">Dress for it</h3>
      <ul class="tpc_clothing">
        ${clothing.map((item) => `<li class="tpc_clothing_item"><span class="tpc_dot" aria-hidden="true"></span>${escapeHtml(item)}</li>`).join('')}
      </ul>
      <p class="tpc_fineprint">Open-Meteo${updated ? ` · updated ${updated}` : ''}</p>
    </section>`;
  }

  function toggleGroup(label, options, value, field) {
    return `<div>
      <span class="tpc_field_label">${escapeHtml(label)}</span>
      <div class="tpc_toggle_row" role="group" aria-label="${escapeHtml(label)}">
        ${options.map((opt) => `<button type="button" class="tpc_toggle_btn${value === opt ? ' tpc_toggle_btn--selected' : ''}" aria-pressed="${value === opt ? 'true' : 'false'}" data-tpc-action="draft-toggle" data-field="${field}" data-value="${opt}">${escapeHtml(opt)}</button>`).join('')}
      </div>
    </div>`;
  }

  function renderBikeForm(draft, { saveLabel, editingId = null, editingRetired = false }) {
    const m = metric();
    const numField = (label, field) => `<label class="tpc_field">
        <span class="tpc_field_label">${escapeHtml(label)}</span>
        <input class="tpc_input tpc_num" type="text" inputmode="decimal" value="${escapeHtml(draft[field])}" data-tpc-draft="${field}" aria-label="${escapeHtml(label)}">
      </label>`;
    return `<div class="tpc_form">
      <label class="tpc_field">
        <span class="tpc_field_label">Name</span>
        <input class="tpc_input tpc_input--name" type="text" value="${escapeHtml(draft.name)}" data-tpc-draft="name" aria-label="Bike name">
      </label>
      <div class="tpc_form_row3">
        ${numField('Front tire (mm)', 'frontMm')}
        ${numField('Rear tire (mm)', 'rearMm')}
        ${numField(m ? 'Bike weight (kg)' : 'Bike weight (lb)', 'weight')}
      </div>
      <div class="tpc_form_row2">
        ${toggleGroup('Setup', ['tubeless', 'tubes'], draft.setup, 'setup')}
        ${toggleGroup('Brakes', ['disc', 'rim'], draft.brake, 'brake')}
      </div>
      <label class="tpc_field">
        <span class="tpc_field_label">Starting miles (mi, optional)</span>
        <input class="tpc_input tpc_num" type="text" inputmode="decimal" placeholder="0" value="${escapeHtml(draft.startingMiles ?? '')}" data-tpc-draft="startingMiles" aria-label="Starting miles">
      </label>
      <p class="tpc_fineprint">Miles already on this bike before Workout Tracker. Rides you tag with this bike there add on top.</p>
      ${bikeFormError ? `<p role="alert" class="tpc_error">${escapeHtml(bikeFormError)}</p>` : ''}
      <div class="tpc_form_actions">
        <button type="button" class="tpc_primary_btn" data-tpc-action="${editingId !== null ? 'save-edit-bike' : 'save-add-bike'}">${escapeHtml(saveLabel)}</button>
        ${editingId !== null ? `<button type="button" class="tpc_outline_btn" data-tpc-action="${editingRetired ? 'unretire-bike' : 'retire-bike'}" data-id="${editingId}">${editingRetired ? 'Un-retire' : 'Retire'}</button>` : ''}
        ${editingId !== null ? `<button type="button" class="tpc_danger_btn" data-tpc-action="delete-bike" data-id="${editingId}">${confirmDeleteId === editingId ? 'Tap again to remove' : 'Remove'}</button>` : ''}
      </div>
      ${editingId !== null ? '<button type="button" class="tpc_cancel_btn" data-tpc-action="cancel-edit-bike">Cancel</button>' : ''}
    </div>`;
  }

  function renderGarage() {
    const d = data();
    const m = metric();
    const active = activeBikes(d);
    const retired = d.bikes.filter(isRetired);
    // Miles are computed fresh from LWWT's sessions on every render —
    // active and retired cards alike, so a retired bike keeps her total.
    const rideMiles = rideMilesByBikeId(loadWorkoutSessions());
    const bikeCard = (bike) => `<div class="tpc_card${isRetired(bike) ? ' tpc_card--retired' : ''}">
        ${editingBikeId === bike.id && editDraft ? renderBikeForm(editDraft, { saveLabel: 'Save bike', editingId: bike.id, editingRetired: isRetired(bike) }) : `<div class="tpc_bike_row">
          <div>
            <p class="tpc_bike_name">${escapeHtml(bike.name)}</p>
            <p class="tpc_bike_sub">${bike.frontMm}/${bike.rearMm} mm · ${escapeHtml(bike.setup)} · ${escapeHtml(bike.brake)} brakes · ${fmtWeight(bike.weightLb, m)} · ${fmtBikeMiles(bikeTotalMiles(bike, rideMiles))}</p>
          </div>
          <button type="button" class="tpc_edit_btn" data-tpc-action="edit-bike" data-id="${bike.id}">Edit</button>
        </div>`}
      </div>`;
    return `<section aria-label="Garage" class="tpc_stack">
      <h2 class="tpc_section_title">Your bikes</h2>
      ${active.map(bikeCard).join('')}
      ${active.length === 0 && retired.length > 0 ? '<p class="tpc_dim">No active bikes — un-retire one below, or add a new bike.</p>' : ''}
      ${showAdd && addDraft ? `<div class="tpc_card tpc_card--accent">
        ${renderBikeForm(addDraft, { saveLabel: 'Add bike' })}
        <button type="button" class="tpc_cancel_btn" data-tpc-action="cancel-add-bike">Cancel</button>
      </div>` : `<button type="button" class="tpc_add_btn" data-tpc-action="show-add-bike">+ Add a bike</button>`}
      ${retired.length > 0 ? `<h2 class="tpc_section_title tpc_retired_title">Retired</h2>
      ${retired.map(bikeCard).join('')}` : ''}
      <p class="tpc_fineprint">Miles are each bike's starting miles plus the Workout Tracker rides tagged with it. Pressures come from a Silca/SRAM-style model: system weight, tire width, and surface, front lower than rear, capped at safe limits for each setup. Cross-check the result against the max pressure printed on your tire and rim.</p>
    </section>`;
  }

  function renderSettings() {
    const d = data();
    const m = metric();
    const riderValue = riderDraft ?? weightInputValue(d.riderWeightLb, m);
    const riderLb = riderDraft === null ? null : weightInputToLb(riderDraft, m);
    const riderInvalid = riderLb !== null && !(riderLb >= 50 && riderLb <= 400);
    const location = d.location;
    return `<section aria-label="Settings" class="tpc_stack">
      <h2 class="tpc_section_title">Rider weight</h2>
      <div class="tpc_card">
        <div class="tpc_rider_row">
          <label class="tpc_field tpc_field--grow">
            <span class="tpc_field_label">Your weight (${m ? 'kg' : 'lb'}) — pressures scale with it</span>
            <input class="tpc_input tpc_num" type="text" inputmode="decimal" value="${escapeHtml(riderValue)}" data-tpc-rider="1" aria-label="${m ? 'Rider weight in kilograms' : 'Rider weight in pounds'}">
          </label>
          <button type="button" class="tpc_primary_btn" data-tpc-action="save-rider" ${riderDraft === null || riderInvalid ? 'disabled' : ''}>Save</button>
        </div>
        ${riderInvalid
          ? `<p role="alert" class="tpc_error tpc_card_spaced">${m ? `Enter a weight between ${Math.round(lbToKg(50))} and ${Math.round(lbToKg(400))} kg.` : 'Enter a weight between 50 and 400 lb.'}</p>`
          : '<p class="tpc_fineprint tpc_card_spaced">Every pressure scales with this, so the numbers are only as honest as this field. Stored on this device only.</p>'}
      </div>

      <h2 class="tpc_section_title">Location</h2>
      <div class="tpc_card">
        <div class="tpc_city_box">
          <button type="button" class="tpc_city_header" aria-expanded="${cityPanelOpen ? 'true' : 'false'}" aria-controls="tpc-city-panel" data-tpc-action="city-panel">
            <span class="tpc_city_header_text">
              <span class="tpc_city_header_label">${escapeHtml(location.label)}</span>
              <span class="tpc_choice_hint">${location.mode === 'current' ? 'Current location — tap to choose a city instead' : cityPanelOpen ? 'Tap a city to use it' : 'Tap to choose a city'}</span>
            </span>
            <span class="tpc_chevron${cityPanelOpen ? ' tpc_chevron--open' : ''}" aria-hidden="true">▾</span>
          </button>
          ${cityPanelOpen ? `<div id="tpc-city-panel" class="tpc_city_panel">
            ${CITY_GROUPS.map((group) => `<div class="tpc_city_group">
              <h3 class="tpc_city_group_title">${escapeHtml(group.heading)}</h3>
              <div class="tpc_grid" role="group" aria-label="${escapeHtml(group.heading)} cities">
                ${group.cities.map((city) => choiceButton({ selected: location.mode === 'city' && location.cityId === city.id, action: 'pick-city', attrs: `data-id="${city.id}"`, label: city.name, hint: city.hint })).join('')}
              </div>
            </div>`).join('')}
          </div>` : ''}
        </div>
        <button type="button" class="tpc_choice tpc_choice--full${location.mode === 'current' ? ' tpc_choice--selected' : ''}" aria-pressed="${location.mode === 'current' ? 'true' : 'false'}" data-tpc-action="current-location" ${locating ? 'disabled' : ''}>
          <span class="tpc_choice_label">${locating ? 'Finding you…' : 'Use current location'}</span>
          <span class="tpc_choice_hint">${location.mode === 'current' ? `Now using ${escapeHtml(location.label)} — tap to update` : 'One tap, only when you ask — no background tracking'}</span>
        </button>
        ${locationError
          ? `<p role="alert" class="tpc_error tpc_card_spaced">${escapeHtml(locationError)}</p>`
          : `<p class="tpc_fineprint tpc_card_spaced">Weather, clothing, and the wet adjustment follow <strong>${escapeHtml(location.label)}</strong>.</p>`}
      </div>

      <h2 class="tpc_section_title">Units</h2>
      <div class="tpc_card">
        <div class="tpc_grid" role="group" aria-label="Units">
          ${choiceButton({ selected: d.prefs.unitSystem === 'imperial', action: 'units', attrs: 'data-id="imperial"', label: 'lb · psi', hint: 'Pounds and psi' })}
          ${choiceButton({ selected: d.prefs.unitSystem === 'metric', action: 'units', attrs: 'data-id="metric"', label: 'kg · bar', hint: 'Kilograms and bar' })}
        </div>
        <p class="tpc_fineprint tpc_card_spaced">Applies to pressures and weights everywhere, including the gauge on Home.</p>
      </div>

      <h2 class="tpc_section_title">Wet weather</h2>
      <div class="tpc_card">
        <div class="tpc_wet_row">
          <div class="tpc_wet_text">
            <p class="tpc_wet_title tpc_dark_text">Lower pressure when wet</p>
            <p class="tpc_wet_status tpc_dim">${escapeHtml(wetStatusText(currentDerived()))}</p>
          </div>
          <button type="button" role="switch" aria-checked="${d.prefs.wetAdjust ? 'true' : 'false'}" aria-label="Lower pressure when wet" class="tpc_switch${d.prefs.wetAdjust ? ' tpc_switch--on' : ''}" data-tpc-action="wet-toggle"><span class="tpc_switch_knob" aria-hidden="true"></span></button>
        </div>
      </div>

      <h2 class="tpc_section_title">Your data</h2>
      <div class="tpc_card">
        <p class="tpc_dim">Your garage, rider weight, location, and ride preferences are saved on this device only. Export a backup before switching devices — import it on the new one to bring everything over.</p>
        <div class="tpc_data_actions">
          <button type="button" class="tpc_outline_btn" data-tpc-action="export">Export JSON</button>
          <button type="button" class="tpc_outline_btn" data-tpc-action="import-pick">Import JSON</button>
          <input type="file" accept="application/json,.json" data-tpc-import-file hidden>
        </div>
        <p class="tpc_fineprint" data-tpc-export-status role="status"></p>
        ${pendingImport ? `<div class="tpc_confirm_box">
          <p class="tpc_card_main">Replace everything?</p>
          <p class="tpc_dim">This calculator already has bikes in the garage. Importing will replace all of its data with the file's contents.</p>
          <div class="tpc_form_actions">
            <button type="button" class="tpc_primary_btn" data-tpc-action="import-confirm">Replace everything</button>
            <button type="button" class="tpc_outline_btn" data-tpc-action="import-cancel">Cancel</button>
          </div>
        </div>` : ''}
        ${confirmReset ? `<div class="tpc_confirm_box">
          <p class="tpc_card_main">Reset the calculator?</p>
          <p class="tpc_dim">This clears the garage, rider weight, location, and preferences on this device. Export first if you want a backup.</p>
          <div class="tpc_form_actions">
            <button type="button" class="tpc_danger_btn" data-tpc-action="reset-confirm">Reset everything</button>
            <button type="button" class="tpc_outline_btn" data-tpc-action="reset-cancel">Cancel</button>
          </div>
        </div>` : `<div class="tpc_data_actions">
          <button type="button" class="tpc_danger_btn" data-tpc-action="reset">Reset</button>
        </div>`}
        ${settingsError ? `<p role="alert" class="tpc_error tpc_card_spaced">${escapeHtml(settingsError)}</p>` : ''}
        ${settingsMsg ? `<p role="status" class="tpc_ok tpc_card_spaced">${escapeHtml(settingsMsg)}</p>` : ''}
        <p class="tpc_fineprint">Saved on this device</p>
      </div>
    </section>`;
  }

  function renderProtected() {
    return `<section aria-label="Settings" class="tpc_stack">
      <div class="tpc_card">
        <p class="tpc_card_main">Your saved calculator data couldn't be read.</p>
        <p class="tpc_dim tpc_card_spaced">Editing is paused so nothing overwrites it by accident. You can still export the stored data exactly as it sits on this device.</p>
        <div class="tpc_data_actions">
          <button type="button" class="tpc_outline_btn" data-tpc-action="export-raw">Export stored data</button>
        </div>
        <p class="tpc_fineprint" data-tpc-export-status role="status"></p>
      </div>
    </section>`;
  }

  function render() {
    if (!root) return;
    if (store.status !== 'ok') {
      root.innerHTML = `${renderHeader()}${renderProtected()}`;
      return;
    }
    ensureWeather();
    const body = currentView === 'garage' ? renderGarage() : currentView === 'settings' ? renderSettings() : renderHome();
    root.innerHTML = `${renderHeader()}<div class="tpc_main${currentView === 'settings' ? ' tpc_main--settings' : ''}">${body}</div>${renderPillNav()}${renderFlash()}`;
  }

  /* ---------------- events ---------------- */

  function activeDraft() {
    if (currentView !== 'garage') return null;
    if (editingBikeId !== null) return editDraft;
    if (showAdd) return addDraft;
    return null;
  }

  function onClick(event) {
    const el = event.target.closest('[data-tpc-action]');
    if (!el || !root.contains(el)) return;
    const action = el.dataset.tpcAction;
    switch (action) {
      case 'nav':
        settingsMsg = ''; settingsError = ''; pendingImport = null; confirmReset = false;
        navigate(el.dataset.view);
        break;
      case 'open-settings':
        openSettings();
        break;
      case 'settings-back':
        navigate(settingsReturn);
        break;
      case 'pick-bike':
        updatePrefs({ bikeId: Number(el.dataset.id) });
        break;
      case 'pick-surface':
        updatePrefs({ surface: el.dataset.id });
        break;
      case 'pick-ride-type':
        updatePrefs({ rideType: el.dataset.id });
        break;
      case 'pick-duration':
        updatePrefs({ durationMin: Number(el.dataset.min) });
        break;
      case 'duration-step': {
        const next = Math.min(480, Math.max(15, data().prefs.durationMin + Number(el.dataset.delta)));
        updatePrefs({ durationMin: next });
        break;
      }
      case 'units':
        setUnitSystem(el.dataset.id);
        break;
      case 'wet-toggle':
        updatePrefs({ wetAdjust: !data().prefs.wetAdjust });
        break;
      case 'copy-card':
        copyRideCard();
        break;
      case 'share-card':
        shareRideCard();
        break;
      case 'weather-retry':
        retryWeather();
        break;
      case 'edit-bike': {
        const bike = data().bikes.find((b) => b.id === Number(el.dataset.id));
        if (bike) {
          editingBikeId = bike.id;
          editDraft = draftFromBike(bike);
          confirmDeleteId = null;
          bikeFormError = '';
          render();
        }
        break;
      }
      case 'cancel-edit-bike':
        editingBikeId = null; editDraft = null; confirmDeleteId = null; bikeFormError = '';
        render();
        break;
      case 'show-add-bike':
        showAdd = true;
        addDraft = blankDraft();
        bikeFormError = '';
        render();
        break;
      case 'cancel-add-bike':
        showAdd = false; addDraft = null; bikeFormError = '';
        render();
        break;
      case 'save-add-bike':
        saveAddBike();
        break;
      case 'save-edit-bike':
        saveEditBike();
        break;
      case 'retire-bike':
        setBikeRetired(Number(el.dataset.id), true);
        break;
      case 'unretire-bike':
        setBikeRetired(Number(el.dataset.id), false);
        break;
      case 'delete-bike': {
        const id = Number(el.dataset.id);
        if (confirmDeleteId === id) deleteBike(id);
        else { confirmDeleteId = id; render(); }
        break;
      }
      case 'draft-toggle': {
        const draft = activeDraft();
        if (draft) {
          draft[el.dataset.field] = el.dataset.value;
          render();
        }
        break;
      }
      case 'save-rider': {
        if (riderDraft === null) break;
        const lb = weightInputToLb(riderDraft, metric());
        if (!(lb >= 50 && lb <= 400)) break;
        commit((fresh) => ({ ...fresh, riderWeightLb: Math.round(lb * 10) / 10 }), 'Rider weight saved', () => { riderDraft = null; });
        break;
      }
      case 'city-panel':
        cityPanelOpen = !cityPanelOpen;
        render();
        break;
      case 'pick-city': {
        const city = cityById(el.dataset.id);
        if (city) chooseCity(city);
        break;
      }
      case 'current-location':
        useCurrentLocation();
        break;
      case 'export':
        doExport();
        break;
      case 'export-raw':
        doExportRaw();
        break;
      case 'import-pick':
        root.querySelector('[data-tpc-import-file]')?.click();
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
      case 'reset-confirm':
        confirmReset = false;
        doReset();
        break;
      default:
        break;
    }
  }

  function onInput(event) {
    const el = event.target;
    if (!root.contains(el)) return;
    if (el.dataset.tpcDraft) {
      const draft = activeDraft();
      if (draft) draft[el.dataset.tpcDraft] = el.value;
      return;
    }
    if (el.dataset.tpcRider) {
      riderDraft = el.value;
      // Refresh only the Save button / validation line without losing focus:
      // a full render would rebuild the input being typed in, so toggle the
      // button state directly.
      const lb = weightInputToLb(riderDraft, metric());
      const invalid = !(lb >= 50 && lb <= 400);
      const saveBtn = root.querySelector('[data-tpc-action="save-rider"]');
      if (saveBtn) {
        if (invalid) saveBtn.setAttribute('disabled', '');
        else saveBtn.removeAttribute('disabled');
      }
    }
  }

  function onChange(event) {
    const el = event.target;
    if (!root.contains(el)) return;
    if (el.hasAttribute('data-tpc-import-file')) {
      const file = el.files && el.files[0];
      el.value = '';
      if (file) handleImportFile(file);
    }
  }

  function init() {
    root = document.getElementById('tire-pressure-calculator-root');
    if (!root) return;
    store = loadState();
    render();
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
  }

  window.LandoTPC = {
    STORAGE_KEY,
    SURFACES,
    RIDE_TYPES,
    CITIES,
    CITY_GROUPS,
    WET_FACTOR,
    WET_RAIN_CHANCE_PCT,
    isWetWeather,
    wetAdjustmentApplies,
    computePressures,
    hydrationPlan,
    fuelingPlan,
    workoutPlan,
    clothingFor,
    formatDuration,
    lbToKg,
    kgToLb,
    psiToBar,
    barToPsi,
    fmtPressure,
    fmtWeight,
    emptyData,
    validateBike,
    validateDataValue,
    validateImportValue,
    prepareImport,
    buildExport,
    loadState,
    saveData,
    mutateData,
    applyPrefsPatch,
    isRetired,
    activeBikes,
    sessionCountsForMiles,
    rideMilesByBikeId,
    bikeTotalMiles,
    fmtBikeMiles,
    loadWorkoutSessions,
    nextBikeIdFor,
    allocateBikeId,
    replaceData,
    replaceIsStale,
    storedRawNow,
    weatherLocationFor,
    fetchWeatherFor,
    snapshotToWeather,
    renderApp: render,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
