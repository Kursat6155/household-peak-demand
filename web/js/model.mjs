// Pure data model for the household peak demand browser simulation.
// No DOM access here: every function can be tested in Node.

export const HOMES = 500;
export const STEPS = 336;
export const HALF_HOURS = 336;
export const STEPS_PER_DAY = 48;
export const DAYS = 7;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Group sizes offered by the slider (logarithmic spacing, ending at all 500 homes).
export const GROUP_SIZES = [1, 2, 3, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500];

const BYTES_PER_READING = 2;
const EXPECTED_BYTES = HOMES * STEPS * BYTES_PER_READING;

/**
 * Decode web/week.bin: 500 homes x 336 half-hours, Uint16 little-endian watts,
 * home after home. Returns average power in kW as a flat Float64Array.
 */
export function decodeWeek(source) {
  let bytes;
  if (source instanceof ArrayBuffer) {
    bytes = new Uint8Array(source);
  } else if (ArrayBuffer.isView(source)) {
    bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  } else {
    throw new TypeError('decodeWeek expects an ArrayBuffer or a typed array');
  }
  if (bytes.byteLength !== EXPECTED_BYTES) {
    throw new Error(
      `week.bin must be ${EXPECTED_BYTES} bytes, got ${bytes.byteLength} bytes`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data = new Float64Array(HOMES * STEPS);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = view.getUint16(i * BYTES_PER_READING, true) / 1000;
  }
  return { homes: HOMES, steps: STEPS, data };
}

function checkWeek(week) {
  if (!week || !week.data || !Number.isInteger(week.homes) || !Number.isInteger(week.steps)) {
    throw new TypeError('Expected a decoded week with homes, steps and data');
  }
  if (week.data.length !== week.homes * week.steps) {
    throw new Error('Week data length does not match homes x steps');
  }
}

/** Deterministic 32-bit seeded generator (mulberry32), returning floats in [0, 1). */
export function createRng(seed = 2013) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Copy of an array of integers in random order (Fisher-Yates). */
export function shuffle(rng, values) {
  const out = Array.from(values);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Pick one group of `size` distinct homes without replacement. */
export function pickGroup(rng, homeCount, size) {
  if (!Number.isInteger(size) || size < 1 || size > homeCount) {
    throw new RangeError(`Group size must be between 1 and ${homeCount}`);
  }
  const pool = new Uint16Array(homeCount);
  for (let i = 0; i < homeCount; i += 1) pool[i] = i;
  for (let i = 0; i < size; i += 1) {
    const j = i + Math.floor(rng() * (homeCount - i));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, size);
}

/** Pick `count` independent random groups, each an array of `size` distinct homes. */
export function pickGroups(rng, homeCount, size, count = 200) {
  const groups = new Array(count);
  for (let g = 0; g < count; g += 1) {
    groups[g] = pickGroup(rng, homeCount, size);
  }
  return groups;
}

/** Average power profile (kW per home) of the chosen homes, one value per half-hour. */
export function groupProfile(week, indices) {
  checkWeek(week);
  if (!indices || indices.length === 0) throw new Error('A group needs at least one home');
  const { steps, data } = week;
  const sums = new Float64Array(steps);
  for (let k = 0; k < indices.length; k += 1) {
    const base = indices[k] * steps;
    for (let t = 0; t < steps; t += 1) sums[t] += data[base + t];
  }
  const n = indices.length;
  for (let t = 0; t < steps; t += 1) sums[t] /= n;
  return sums;
}

/** Highest value of a power profile and its index. */
export function peak(profile) {
  if (!profile || profile.length === 0) throw new Error('Cannot take the peak of an empty profile');
  let max = profile[0];
  for (let i = 1; i < profile.length; i += 1) {
    if (profile[i] > max) max = profile[i];
  }
  return max;
}

export function peakIndex(profile) {
  if (!profile || profile.length === 0) throw new Error('Cannot locate the peak of an empty profile');
  let best = 0;
  for (let i = 1; i < profile.length; i += 1) {
    if (profile[i] > profile[best]) best = i;
  }
  return best;
}

/**
 * Peak of the average profile of a group, without allocating a profile array.
 * `scratch` is an optional reusable Float64Array of length steps.
 */
export function groupPeak(week, indices, scratch) {
  checkWeek(week);
  if (!indices || indices.length === 0) throw new Error('A group needs at least one home');
  const { steps, data } = week;
  const sums = scratch || new Float64Array(steps);
  if (scratch) sums.fill(0);
  for (let k = 0; k < indices.length; k += 1) {
    const base = indices[k] * steps;
    for (let t = 0; t < steps; t += 1) sums[t] += data[base + t];
  }
  let max = -Infinity;
  for (let t = 0; t < steps; t += 1) {
    if (sums[t] > max) max = sums[t];
  }
  return max / indices.length;
}

/** Group total peak in kW (group average peak times the number of homes). */
export function groupTotalPeak(week, indices) {
  return groupPeak(week, indices) * indices.length;
}

/** Rotate one half-hour profile by `offset` slots: out[(t + offset) mod n] = profile[t]. */
export function shiftProfile(profile, offset) {
  const n = profile.length;
  const s = ((Math.trunc(offset) % n) + n) % n;
  const out = new Float64Array(n);
  for (let t = 0; t < n; t += 1) {
    out[(t + s) % n] = profile[t];
  }
  return out;
}

/**
 * Give every home its own random circular offset. Accepts a seed or an rng function.
 * Returns a new week with the same energy and the same individual-home peak values.
 */
export function shiftClocks(week, seedOrRng = 2013) {
  checkWeek(week);
  const rng = typeof seedOrRng === 'function' ? seedOrRng : createRng(seedOrRng);
  const { homes, steps, data: src } = week;
  const data = new Float64Array(src.length);
  const offsets = new Uint16Array(homes);
  for (let h = 0; h < homes; h += 1) {
    const offset = Math.floor(rng() * steps);
    offsets[h] = offset;
    const base = h * steps;
    for (let t = 0; t < steps; t += 1) {
      data[base + ((t + offset) % steps)] = src[base + t];
    }
  }
  return { homes, steps, data, offsets };
}

/** Peak per home for `groups` random groups of `size` homes. */
export function samplePeaks(week, size, { seed = 2013, groups = 200 } = {}) {
  checkWeek(week);
  if (!Number.isInteger(size) || size < 1 || size > week.homes) {
    throw new RangeError(`Group size must be between 1 and ${week.homes}`);
  }
  const peaks = new Float64Array(groups);
  const scratch = new Float64Array(week.steps);
  if (size === week.homes) {
    const all = new Uint16Array(week.homes);
    for (let i = 0; i < week.homes; i += 1) all[i] = i;
    peaks.fill(groupPeak(week, all, scratch));
    return peaks;
  }
  const rng = createRng(seed);
  for (let g = 0; g < groups; g += 1) {
    const indices = pickGroup(rng, week.homes, size);
    peaks[g] = groupPeak(week, indices, scratch);
  }
  return peaks;
}

/** Quantile of sorted ascending values, linear interpolation between order statistics. */
export function quantileSorted(sorted, p) {
  if (!sorted || sorted.length === 0) throw new Error('Cannot take a quantile of no values');
  if (!(p >= 0 && p <= 1)) throw new RangeError('Quantile probability must be in [0, 1]');
  if (sorted.length === 1) return sorted[0];
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

/** Quantile of an unsorted collection; an array of probabilities returns an array. */
export function quantile(values, p) {
  const sorted = Float64Array.from(values).sort();
  return quantileSorted(sorted, p);
}

export function quantiles(values, ps = [0.05, 0.5, 0.95]) {
  const sorted = Float64Array.from(values).sort();
  return ps.map((p) => quantileSorted(sorted, p));
}

/** Mean and 5-95 % band (and median) of a set of group peaks. */
export function summarizePeaks(values) {
  if (!values || values.length === 0) throw new Error('Cannot summarise no peaks');
  const sorted = Float64Array.from(values).sort();
  let total = 0;
  for (let i = 0; i < sorted.length; i += 1) total += sorted[i];
  return {
    mean: total / sorted.length,
    low: quantileSorted(sorted, 0.05),
    median: quantileSorted(sorted, 0.5),
    high: quantileSorted(sorted, 0.95),
  };
}

/** Share of group peaks that exceed `limitKw` (strictly greater than the limit). */
export function exceedance(peaks, limitKw) {
  if (!peaks || peaks.length === 0) throw new Error('Cannot take a share of no peaks');
  let count = 0;
  for (let i = 0; i < peaks.length; i += 1) {
    if (peaks[i] > limitKw) count += 1;
  }
  return count / peaks.length;
}

/** Clock label of the end of reading `index` (reading 0 ends Monday 00:30 GMT). */
export function formatReadingTime(index) {
  const minutes = (index + 1) * 30;
  if (minutes === DAYS * 24 * 60) return 'Sun 24:00';
  const dayIndex = Math.floor(minutes / (24 * 60));
  const mins = minutes % (24 * 60);
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `${DAY_NAMES[dayIndex]} ${hh}:${mm}`;
}
