import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  HOMES,
  STEPS,
  createRng,
  decodeWeek,
  exceedance,
  groupPeak,
  groupProfile,
  groupTotalPeak,
  peak,
  pickGroup,
  pickGroups,
  quantile,
  quantiles,
  samplePeaks,
  shiftClocks,
  shiftProfile,
  summarizePeaks,
} from '../web/js/model.mjs';

const weekBytes = readFileSync(new URL('../web/week.bin', import.meta.url));
const week = decodeWeek(weekBytes);
const ALL = new Uint16Array(HOMES);
for (let i = 0; i < HOMES; i += 1) ALL[i] = i;

function home(profile) {
  return profile;
}

function makeWeek(homes) {
  const steps = homes[0].length;
  const data = new Float64Array(homes.length * steps);
  homes.forEach((profile, h) => data.set(profile, h * steps));
  return { homes: homes.length, steps, data };
}

test('decodeWeek reads the expected size and little-endian values', () => {
  assert.equal(weekBytes.length, HOMES * STEPS * 2);
  assert.equal(week.homes, 500);
  assert.equal(week.steps, 336);
  assert.equal(week.data.length, 500 * 336);

  const samples = [0, 1, 2, 335, 336, 337, 1000, 168000 - 1];
  for (const i of samples) {
    const expected = weekBytes.readUInt16LE(i * 2) / 1000;
    assert.equal(week.data[i], expected);
  }
  assert.equal(week.data[0], weekBytes.readUInt16LE(0) / 1000);
  assert.ok(Math.min(...week.data.subarray(0, 1000)) >= 0);
  assert.throws(() => decodeWeek(new ArrayBuffer(10)), /336000 bytes/);
});

test('identical homes average to the same profile', () => {
  const identical = makeWeek([home([1, 2, 3, 4]), home([1, 2, 3, 4]), home([1, 2, 3, 4])]);
  const profile = groupProfile(identical, [0, 1, 2]);
  assert.deepEqual(Array.from(profile), [1, 2, 3, 4]);
  assert.equal(peak(profile), 4);
  assert.equal(groupPeak(identical, [0, 2]), 4);
  assert.equal(groupTotalPeak(identical, [0, 1, 2]), 12);
});

test('two opposite homes cancel their peaks by hand', () => {
  const opposite = makeWeek([home([1, 3, 1, 3]), home([3, 1, 3, 1])]);
  const profile = groupProfile(opposite, [0, 1]);
  assert.deepEqual(Array.from(profile), [2, 2, 2, 2]);
  assert.equal(peak(profile), 2);
  assert.equal(groupTotalPeak(opposite, [0, 1]), 4);
  assert.equal(peak(opposite.data.subarray(0, 4)), 3);
  assert.equal(peak(opposite.data.subarray(4, 8)), 3);
});

test('shifting clocks keeps energy and each home peak', () => {
  const rotated = shiftProfile([1, 2, 3, 4], 1);
  assert.deepEqual(Array.from(rotated), [4, 1, 2, 3]);
  assert.equal(peak(rotated), 4);
  assert.equal(rotated.reduce((a, b) => a + b, 0), 10);

  const shifted = shiftClocks(week, 1234);
  assert.equal(shifted.homes, week.homes);
  assert.equal(shifted.steps, week.steps);
  assert.equal(shifted.offsets.length, HOMES);
  assert.ok(shifted.offsets.some((offset) => offset !== 0));

  for (let h = 0; h < HOMES; h += 1) {
    const base = h * STEPS;
    let energyBefore = 0;
    let energyAfter = 0;
    let peakBefore = 0;
    let peakAfter = 0;
    for (let t = 0; t < STEPS; t += 1) {
      const before = week.data[base + t];
      const after = shifted.data[base + t];
      energyBefore += before;
      energyAfter += after;
      if (before > peakBefore) peakBefore = before;
      if (after > peakAfter) peakAfter = after;
    }
    assert.ok(Math.abs(energyBefore - energyAfter) < 1e-9);
    assert.equal(peakAfter, peakBefore);
  }
});

test('N = 500 equals the mean of all homes', () => {
  const mean = new Float64Array(STEPS);
  for (let h = 0; h < HOMES; h += 1) {
    const base = h * STEPS;
    for (let t = 0; t < STEPS; t += 1) mean[t] += week.data[base + t];
  }
  for (let t = 0; t < STEPS; t += 1) mean[t] /= HOMES;

  const profile = groupProfile(week, ALL);
  for (let t = 0; t < STEPS; t += 1) {
    assert.ok(Math.abs(profile[t] - mean[t]) < 1e-12);
  }
  const meanPeak = peak(mean);
  assert.ok(Math.abs(peak(profile) - meanPeak) < 1e-12);
  assert.ok(Math.abs(groupPeak(week, ALL) - meanPeak) < 1e-12);

  const peaks = samplePeaks(week, HOMES, { seed: 7, groups: 5 });
  for (const value of peaks) {
    assert.ok(Math.abs(value - meanPeak) < 1e-12);
  }

  const shifted = shiftClocks(week, 99);
  const shiftedMean = new Float64Array(STEPS);
  for (let h = 0; h < HOMES; h += 1) {
    const base = h * STEPS;
    for (let t = 0; t < STEPS; t += 1) shiftedMean[t] += shifted.data[base + t];
  }
  for (let t = 0; t < STEPS; t += 1) shiftedMean[t] /= HOMES;
  assert.ok(Math.abs(groupPeak(shifted, ALL) - peak(shiftedMean)) < 1e-12);
});

test('random clocks give a lower N = 500 peak than real clocks', () => {
  const shifted = shiftClocks(week, 2024);
  const realPeak = peak(groupProfile(week, ALL));
  const randomPeak = peak(groupProfile(shifted, ALL));
  assert.ok(randomPeak < realPeak, `expected ${randomPeak} < ${realPeak}`);
});

test('quantiles by hand', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.ok(Math.abs(quantile([1, 2, 3, 4, 5], 0.05) - 1.2) < 1e-12);
  assert.ok(Math.abs(quantile([1, 2, 3, 4, 5], 0.95) - 4.8) < 1e-12);
  assert.equal(quantile([5, 1, 3, 2, 4], 0.25), 2);
  assert.deepEqual(
    quantiles([10, 0, 20, 30], [0, 0.5, 1]),
    [0, 15, 30],
  );
  const summary = summarizePeaks([1, 2, 3, 4, 5]);
  assert.equal(summary.mean, 3);
  assert.ok(Math.abs(summary.low - 1.2) < 1e-12);
  assert.equal(summary.median, 3);
  assert.ok(Math.abs(summary.high - 4.8) < 1e-12);
});

test('exceedance counts groups strictly above the limit', () => {
  assert.equal(exceedance([1, 5, 10, 15], 5), 0.5);
  assert.equal(exceedance([1, 5, 10, 15], 15), 0);
  assert.equal(exceedance([1, 5, 10, 15], 0), 1);
});

test('seeded picks, shifts and sampled peaks repeat', () => {
  const group = pickGroup(createRng(1), HOMES, 10);
  assert.equal(group.length, 10);
  assert.equal(new Set(group).size, 10);

  const groupsA = pickGroups(createRng(7), HOMES, 20, 5);
  const groupsB = pickGroups(createRng(7), HOMES, 20, 5);
  assert.deepEqual(
    groupsA.map((g) => Array.from(g)),
    groupsB.map((g) => Array.from(g)),
  );

  const a = samplePeaks(week, 10, { seed: 42, groups: 8 });
  const b = samplePeaks(week, 10, { seed: 42, groups: 8 });
  const c = samplePeaks(week, 10, { seed: 43, groups: 8 });
  assert.deepEqual(Array.from(a), Array.from(b));
  assert.notDeepEqual(Array.from(a), Array.from(c));

  const shiftA = shiftClocks(week, 55);
  const shiftB = shiftClocks(week, 55);
  assert.deepEqual(shiftA.offsets, shiftB.offsets);
  assert.deepEqual(
    Array.from(shiftA.data.subarray(0, 1000)),
    Array.from(shiftB.data.subarray(0, 1000)),
  );
});
