// Drawing and events for the household peak demand browser simulation.
// All computation lives in model.mjs; this file only handles the page.

import {
  DAY_NAMES,
  GROUP_SIZES,
  HOMES,
  STEPS,
  createRng,
  decodeWeek,
  exceedance,
  formatReadingTime,
  groupPeak,
  groupProfile,
  peak,
  peakIndex,
  pickGroup,
  pickGroups,
  shiftClocks,
  summarizePeaks,
} from './model.mjs';

const CURVE_GROUPS = 200;
const SIZING_GROUPS = 1000;

const COLORS = {
  card: '#ffffff',
  ink: '#14213a',
  soft: '#51607a',
  grid: '#e3e8ee',
  real: '#1558c0',
  random: '#a84808',
  bandReal: 'rgba(21, 88, 192, 0.16)',
  bandRandom: 'rgba(168, 72, 8, 0.14)',
};

const ALL_HOMES = new Uint16Array(HOMES);
for (let i = 0; i < HOMES; i += 1) ALL_HOMES[i] = i;

const els = {
  loadError: document.getElementById('load-error'),
  homes: document.getElementById('homes'),
  homesValue: document.getElementById('homes-value'),
  pick: document.getElementById('pick'),
  clockInputs: Array.from(document.querySelectorAll('input[name="clocks"]')),
  modeHint: document.getElementById('mode-hint'),
  statPeak: document.getElementById('stat-peak'),
  statAvg: document.getElementById('stat-avg'),
  statTotal: document.getElementById('stat-total'),
  chartA: document.getElementById('chart-a'),
  chartACaption: document.getElementById('chart-a-caption'),
  chartB: document.getElementById('chart-b'),
  curveProgress: document.getElementById('curve-progress'),
  limit: document.getElementById('limit'),
  limitValue: document.getElementById('limit-value'),
  sizingText: document.getElementById('sizing-text'),
  sizingN: document.getElementById('sizing-n'),
  sizingMode: document.getElementById('sizing-mode'),
  sizingNote: document.getElementById('sizing-note'),
  yearRows: document.getElementById('year-rows'),
  yearNote: document.getElementById('year-note'),
};

const state = {
  week: null,
  weekAverage: 0,
  shifted: null,
  mode: 'real',
  sizeIndex: Number(els.homes.value),
  limit: Number(els.limit.value) || 100,
  pickRng: createRng(2013),
  order: null,
  current: null,
};

const curve = {
  states: [],
  si: 0,
  mode: 'real',
  g: 0,
  completedSizes: 0,
  done: false,
  scratchReal: new Float64Array(STEPS),
  scratchRandom: new Float64Array(STEPS),
};

const sizing = {
  cache: new Map(),
  active: null,
  lastTextUpdate: 0,
};

let rafId = 0;
let resizeRaf = 0;

function currentN() {
  return GROUP_SIZES[state.sizeIndex];
}

function activeWeek() {
  return state.mode === 'real' ? state.week : state.shifted;
}

function currentGroup() {
  return state.order.slice(0, currentN());
}

function formatKw(value) {
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(3);
}

function formatTick(value) {
  if (value === 0) return '0';
  if (Math.abs(value) >= 10) return value.toFixed(0);
  if (Math.abs(value) >= 1) return Number(value.toFixed(2)).toString();
  return Number(value.toFixed(3)).toString();
}

function niceAxis(maxValue, targetTicks = 4) {
  const value = maxValue > 0 && Number.isFinite(maxValue) ? maxValue : 1;
  const raw = value / targetTicks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  let step;
  if (norm <= 1) step = 1;
  else if (norm <= 2) step = 2;
  else if (norm <= 2.5) step = 2.5;
  else if (norm <= 5) step = 5;
  else step = 10;
  step *= mag;
  const top = Math.ceil(value / step - 1e-9) * step;
  const count = Math.round(top / step);
  const ticks = [];
  for (let i = 0; i <= count; i += 1) ticks.push(i * step);
  return { top, step, ticks };
}

function prepareCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(240, rect.width || canvas.parentElement.clientWidth || 320);
  const cssH = Math.max(180, rect.height || 300);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = COLORS.card;
  ctx.fillRect(0, 0, cssW, cssH);
  ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  return { ctx, w: cssW, h: cssH };
}

function roundedRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function computeCurrent() {
  const week = activeWeek();
  const group = currentGroup();
  const profile = groupProfile(week, group);
  const p = peak(profile);
  const idx = peakIndex(profile);
  let sum = 0;
  for (let t = 0; t < profile.length; t += 1) sum += profile[t];
  return {
    week,
    group,
    profile,
    peak: p,
    peakIndex: idx,
    average: sum / profile.length,
    totalPeak: p * group.length,
  };
}

function renderCurrent() {
  if (!state.week) return;
  const cur = computeCurrent();
  state.current = cur;
  const n = cur.group.length;

  els.statPeak.textContent = formatKw(cur.peak);
  els.statAvg.textContent = formatKw(cur.average);
  els.statTotal.textContent = formatKw(cur.totalPeak);

  const individualNote =
    n <= 20
      ? ` Faint lines are the ${n} individual home${n === 1 ? '' : 's'}.`
      : '';
  if (state.mode === 'real') {
    els.chartACaption.textContent =
      `Average power per home in kW through Monday to Sunday, in half-hour steps. ` +
      `Peak at ${formatReadingTime(cur.peakIndex)} (${formatKw(cur.peak)} kW per home).` +
      individualNote;
  } else {
    els.chartACaption.textContent =
      `Average power per home in kW through Monday to Sunday, with each home shifted by its own random offset. ` +
      `No time-of-day peak is marked.` +
      individualNote;
  }
  els.chartA.setAttribute(
    'aria-label',
    `Average power per home through the week for ${n} home${n === 1 ? '' : 's'} with ` +
      `${state.mode === 'real' ? 'real clocks' : 'random clocks'}. ` +
      `Peak ${formatKw(cur.peak)} kW per home, average ${formatKw(cur.average)} kW per home, ` +
      `group total peak ${formatKw(cur.totalPeak)} kW.`,
  );
  drawChartA(cur);
  drawChartB();
}

function drawChartA(cur) {
  const { ctx, w, h } = prepareCanvas(els.chartA);
  const profile = cur.profile;
  const steps = profile.length;
  const n = cur.group.length;
  const color = state.mode === 'real' ? COLORS.real : COLORS.random;

  const individual = [];
  if (n <= 20) {
    for (let k = 0; k < cur.group.length; k += 1) {
      const base = cur.group[k] * steps;
      individual.push(cur.week.data.subarray(base, base + steps));
    }
  }
  let maxValue = cur.peak;
  for (const line of individual) maxValue = Math.max(maxValue, peak(line));
  const axis = niceAxis(maxValue * 1.06, 4);

  const padLeft = w < 420 ? 42 : 52;
  const padRight = 14;
  const padTop = 25;
  const padBottom = 30;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;
  const x = (t) => padLeft + ((t + 0.5) / steps) * plotW;
  const y = (value) => padTop + plotH - (value / axis.top) * plotH;

  // Alternating day bands.
  for (let d = 0; d < DAY_NAMES.length; d += 1) {
    if (d % 2 === 1) {
      ctx.fillStyle = '#f7f9fb';
      ctx.fillRect(padLeft + (d / 7) * plotW, padTop, plotW / 7, plotH);
    }
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    const bx = Math.round(padLeft + (d / 7) * plotW) + 0.5;
    ctx.beginPath();
    ctx.moveTo(bx, padTop);
    ctx.lineTo(bx, padTop + plotH);
    ctx.stroke();
  }

  // Horizontal grid, y ticks and labels.
  ctx.textAlign = 'right';
  for (const tick of axis.ticks) {
    const ty = Math.round(y(tick)) + 0.5;
    ctx.strokeStyle = tick === 0 ? COLORS.soft : COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, ty);
    ctx.lineTo(w - padRight, ty);
    ctx.stroke();
    ctx.fillStyle = COLORS.soft;
    ctx.fillText(formatTick(tick), padLeft - 6, ty);
  }

  // Day labels.
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.soft;
  for (let d = 0; d < DAY_NAMES.length; d += 1) {
    ctx.fillText(DAY_NAMES[d], padLeft + ((d + 0.5) / 7) * plotW, padTop + plotH + 16);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.soft;
  ctx.fillText('kW per home', padLeft, padTop - 14);

  // Individual homes (only for small groups).
  ctx.strokeStyle = 'rgba(81, 96, 122, 0.22)';
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  for (const line of individual) {
    ctx.beginPath();
    for (let t = 0; t < steps; t += 1) {
      const px = x(t);
      const py = y(line[t]);
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Group average profile.
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let t = 0; t < steps; t += 1) {
    const px = x(t);
    const py = y(profile[t]);
    if (t === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Peak marker with day and time (real clocks only).
  if (state.mode === 'real') {
    const px = x(cur.peakIndex);
    const py = y(cur.peak);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(21, 88, 192, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px, padTop + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.real;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.card;
    ctx.stroke();

    const label = `${formatReadingTime(cur.peakIndex)} · ${formatKw(cur.peak)} kW`;
    ctx.font = '600 11.5px system-ui, -apple-system, "Segoe UI", sans-serif';
    const textW = ctx.measureText(label).width;
    const boxW = textW + 12;
    const boxH = 21;
    let bx = px + 8;
    if (bx + boxW > w - padRight) bx = px - 8 - boxW;
    bx = Math.max(padLeft, Math.min(bx, w - padRight - boxW));
    let by = py - boxH - 8;
    if (by < padTop) by = py + 8;
    by = Math.max(padTop, Math.min(by, padTop + plotH - boxH));
    roundedRect(ctx, bx, by, boxW, boxH, 5);
    ctx.fillStyle = COLORS.card;
    ctx.fill();
    ctx.strokeStyle = COLORS.real;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = COLORS.ink;
    ctx.textAlign = 'left';
    ctx.fillText(label, bx + 6, by + boxH / 2 + 0.5);
    ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  }
}

function initCurve() {
  curve.states = GROUP_SIZES.map((n, si) => ({
    n,
    si,
    groups: null,
    real: { peaks: new Float64Array(CURVE_GROUPS), done: 0, summary: null },
    random: { peaks: new Float64Array(CURVE_GROUPS), done: 0, summary: null },
  }));
  curve.si = 0;
  curve.mode = 'real';
  curve.g = 0;
  curve.completedSizes = 0;
  curve.done = false;
  els.chartB.setAttribute('aria-busy', 'true');
  els.curveProgress.textContent = `0 of ${GROUP_SIZES.length} group sizes ready`;
}

function summaryOf(ms) {
  if (ms.done === 0) return null;
  if (ms.done === CURVE_GROUPS && ms.summary) return ms.summary;
  return summarizePeaks(ms.peaks.subarray(0, ms.done));
}

function fillAllHomesState(st) {
  const pReal = groupPeak(state.week, ALL_HOMES, curve.scratchReal);
  const pRandom = groupPeak(state.shifted, ALL_HOMES, curve.scratchRandom);
  st.real.peaks.fill(pReal);
  st.random.peaks.fill(pRandom);
  st.real.done = CURVE_GROUPS;
  st.random.done = CURVE_GROUPS;
  st.real.summary = { mean: pReal, low: pReal, median: pReal, high: pReal };
  st.random.summary = { mean: pRandom, low: pRandom, median: pRandom, high: pRandom };
}

function updateCurveProgress() {
  if (curve.done) return;
  els.curveProgress.textContent =
    `${curve.completedSizes} of ${GROUP_SIZES.length} group sizes ready`;
}

function finishCurve() {
  if (curve.done) return;
  curve.done = true;
  els.chartB.setAttribute('aria-busy', 'false');
  els.curveProgress.textContent = `All ${GROUP_SIZES.length} group sizes ready.`;
}

function stepCurve(budgetMs) {
  if (curve.done) return false;
  const start = performance.now();
  let changed = false;
  do {
    if (curve.si >= GROUP_SIZES.length) {
      finishCurve();
      break;
    }
    const st = curve.states[curve.si];
    if (st.n === HOMES) {
      fillAllHomesState(st);
      curve.si += 1;
      curve.mode = 'real';
      curve.g = 0;
      curve.completedSizes += 1;
      updateCurveProgress();
      changed = true;
      break;
    }
    if (!st.groups) {
      const rng = createRng(2013 + st.si * 7919);
      st.groups = pickGroups(rng, state.week.homes, st.n, CURVE_GROUPS);
    }
    const ms = st[curve.mode];
    const week = curve.mode === 'real' ? state.week : state.shifted;
    const scratch = curve.mode === 'real' ? curve.scratchReal : curve.scratchRandom;
    ms.peaks[curve.g] = groupPeak(week, st.groups[curve.g], scratch);
    ms.done = curve.g + 1;
    curve.g += 1;
    changed = true;
    if (curve.g >= CURVE_GROUPS) {
      ms.summary = summarizePeaks(ms.peaks);
      curve.g = 0;
      if (curve.mode === 'real') {
        curve.mode = 'random';
      } else {
        curve.mode = 'real';
        curve.si += 1;
        curve.completedSizes += 1;
        updateCurveProgress();
      }
    }
  } while (performance.now() - start < budgetMs);
  if (curve.si >= GROUP_SIZES.length) finishCurve();
  return changed;
}

function collectCurvePoints(mode) {
  const points = [];
  for (const st of curve.states) {
    const summary = summaryOf(st[mode]);
    if (summary) points.push({ n: st.n, ...summary });
  }
  return points;
}

function drawBand(ctx, points, x, y) {
  if (points.length === 0) return;
  if (points.length === 1) {
    const p = points[0];
    ctx.beginPath();
    ctx.moveTo(x(p.n), y(p.low));
    ctx.lineTo(x(p.n), y(p.high));
    ctx.lineWidth = 3;
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x(points[0].n), y(points[0].high));
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(x(points[i].n), y(points[i].high));
  }
  for (let i = points.length - 1; i >= 0; i -= 1) {
    ctx.lineTo(x(points[i].n), y(points[i].low));
  }
  ctx.closePath();
  ctx.fill();
}

function drawMeanLine(ctx, points, x, y, color, dashed) {
  if (points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dashed) ctx.setLineDash([6, 4]);
  if (points.length === 1) {
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x(points[0].n), y(points[0].mean), 2.6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(x(points[0].n), y(points[0].mean));
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(x(points[i].n), y(points[i].mean));
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawChartB() {
  if (!state.week) return;
  const { ctx, w, h } = prepareCanvas(els.chartB);
  const realPoints = collectCurvePoints('real');
  const randomPoints = collectCurvePoints('random');

  let maxValue = state.current ? state.current.peak : 1;
  for (const p of realPoints) maxValue = Math.max(maxValue, p.high);
  for (const p of randomPoints) maxValue = Math.max(maxValue, p.high);
  // Logarithmic power axis: the gap between the two curves at large groups stays visible.
  const yTicks = [0.5, 1, 2, 5, 10].filter((tick) => tick <= maxValue);
  const yMin = 0.4;
  const yMax = maxValue * 1.1;

  const padLeft = w < 420 ? 42 : 52;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 44;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;
  const x = (n) => padLeft + (Math.log10(n) / Math.log10(HOMES)) * plotW;
  const y = (value) =>
    padTop + plotH * (1 - Math.log(Math.max(value, yMin) / yMin) / Math.log(yMax / yMin));

  // Horizontal grid and y ticks.
  ctx.textAlign = 'right';
  for (const tick of yTicks) {
    const ty = Math.round(y(tick)) + 0.5;
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, ty);
    ctx.lineTo(w - padRight, ty);
    ctx.stroke();
    ctx.fillStyle = COLORS.soft;
    ctx.fillText(formatTick(tick), padLeft - 6, ty);
  }

  // Vertical grid and x ticks on a log axis.
  const xTicks = [1, 2, 5, 10, 20, 50, 100, 200, 500];
  ctx.textAlign = 'center';
  for (const tick of xTicks) {
    const tx = Math.round(x(tick)) + 0.5;
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, padTop);
    ctx.lineTo(tx, padTop + plotH);
    ctx.stroke();
    ctx.fillStyle = COLORS.soft;
    ctx.fillText(String(tick), tx, padTop + plotH + 15);
  }
  ctx.fillStyle = COLORS.soft;
  ctx.fillText('Homes in group (log scale)', padLeft + plotW / 2, h - 10);
  ctx.textAlign = 'left';
  ctx.fillText('Peak per home (kW, log scale)', padLeft, padTop - 15);

  // 5-95 % bands.
  ctx.fillStyle = COLORS.bandReal;
  ctx.strokeStyle = COLORS.bandReal;
  drawBand(ctx, realPoints, x, y);
  ctx.fillStyle = COLORS.bandRandom;
  ctx.strokeStyle = COLORS.bandRandom;
  drawBand(ctx, randomPoints, x, y);

  // Mean lines.
  drawMeanLine(ctx, realPoints, x, y, COLORS.real, false);
  drawMeanLine(ctx, randomPoints, x, y, COLORS.random, true);

  // Average load of all homes in the week: no group can go below its own average.
  const averageY = y(state.weekAverage);
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(padLeft, averageY);
  ctx.lineTo(w - padRight, averageY);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = COLORS.ink;
  ctx.textAlign = 'left';
  ctx.fillText(`average load ${formatKw(state.weekAverage)}`, padLeft + 6, averageY + 11);

  // Current group dot.
  if (state.current) {
    const n = state.current.group.length;
    const px = x(n);
    const py = y(state.current.peak);
    const dotColor = state.mode === 'real' ? COLORS.real : COLORS.random;
    ctx.beginPath();
    ctx.arc(px, py, 5.6, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = COLORS.card;
    ctx.stroke();
  }
}

function renderSizingResult(peaks) {
  const n = currentN();
  const count = Math.round(exceedance(peaks, state.limit) * SIZING_GROUPS);
  const share = (count / SIZING_GROUPS) * 100;
  const homeWord = n === 1 ? 'home' : 'homes';
  els.sizingText.innerHTML =
    `<strong>${share.toFixed(1)}%</strong> (${count} of ${SIZING_GROUPS}) of random groups of ` +
    `${n} ${homeWord} exceed a ${state.limit} kW line limit in this week's data.`;
}

function updateSizingLabels() {
  const n = currentN();
  els.sizingN.textContent = String(n);
  els.sizingMode.textContent = state.mode === 'real' ? 'with real clocks' : 'with random clocks';
  els.sizingNote.hidden = n !== HOMES;
}

function refreshSizing() {
  const n = currentN();
  updateSizingLabels();
  const key = `${state.mode}:${n}`;
  const cached = sizing.cache.get(key);
  if (cached) {
    if (sizing.active && sizing.active.key !== key) sizing.active = null;
    renderSizingResult(cached);
    return;
  }
  if (sizing.active && sizing.active.key === key) return;

  sizing.active = null;
  if (n === HOMES) {
    const week = activeWeek();
    const totalPeak = groupPeak(week, ALL_HOMES) * n;
    const peaks = new Float64Array(SIZING_GROUPS);
    peaks.fill(totalPeak);
    sizing.cache.set(key, peaks);
    renderSizingResult(peaks);
    return;
  }

  sizing.active = {
    key,
    n,
    mode: state.mode,
    peaks: new Float64Array(SIZING_GROUPS),
    done: 0,
    rng: createRng(8001 + state.sizeIndex * 7919),
    scratch: new Float64Array(state.week.steps),
  };
  sizing.lastTextUpdate = 0;
  els.sizingText.textContent = 'Calculating 1000 random groups… 0%';
  ensureTick();
}

function stepSizing(budgetMs) {
  const st = sizing.active;
  if (!st) return;
  const start = performance.now();
  const week = st.mode === 'real' ? state.week : state.shifted;
  while (st.done < SIZING_GROUPS && performance.now() - start < budgetMs) {
    const group = pickGroup(st.rng, HOMES, st.n);
    st.peaks[st.done] = groupPeak(week, group, st.scratch) * st.n;
    st.done += 1;
  }
  if (st.done >= SIZING_GROUPS) {
    sizing.cache.set(st.key, st.peaks);
    sizing.active = null;
    renderSizingResult(st.peaks);
    return;
  }
  const now = performance.now();
  if (now - sizing.lastTextUpdate > 120) {
    sizing.lastTextUpdate = now;
    const pct = Math.round((st.done / SIZING_GROUPS) * 100);
    els.sizingText.textContent = `Calculating 1000 random groups… ${pct}%`;
  }
}

function ensureTick() {
  if (!rafId) rafId = requestAnimationFrame(tick);
}

function tick() {
  rafId = 0;
  if (!curve.done) {
    const changed = stepCurve(4.5);
    if (changed) drawChartB();
  }
  if (sizing.active) stepSizing(4.5);
  if (!curve.done || sizing.active) ensureTick();
}

function updateHomesLabel() {
  const n = currentN();
  els.homesValue.textContent = String(n);
  els.homes.setAttribute('aria-valuetext', `${n} home${n === 1 ? '' : 's'}`);
}

function updateModeHint() {
  els.modeHint.textContent =
    state.mode === 'real'
      ? "Real clocks: every home as it was measured."
      : "Random clocks shift each home's week by its own circular offset, so peaks spread out.";
}

function updateLimitLabel() {
  els.limitValue.textContent = `${state.limit} kW`;
}

function bindControls() {
  els.homes.addEventListener('input', () => {
    state.sizeIndex = Number(els.homes.value);
    updateHomesLabel();
    renderCurrent();
    refreshSizing();
  });

  els.pick.addEventListener('click', () => {
    state.order = pickGroup(state.pickRng, HOMES, HOMES);
    renderCurrent();
  });

  for (const input of els.clockInputs) {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.mode = input.value;
      updateModeHint();
      renderCurrent();
      refreshSizing();
    });
  }

  els.limit.addEventListener('input', () => {
    state.limit = Number(els.limit.value);
    updateLimitLabel();
    const key = `${state.mode}:${currentN()}`;
    const cached = sizing.cache.get(key);
    if (cached) renderSizingResult(cached);
  });

  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      if (state.week) {
        renderCurrent();
      }
    });
  });
}

async function loadResults() {
  try {
    const response = await fetch(new URL('../results.json', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    renderResultsTable(data);
  } catch (error) {
    els.yearRows.innerHTML = '<tr><td colspan="3">Could not load the full-year results.</td></tr>';
    els.yearNote.textContent = '';
  }
}

function renderResultsTable(data) {
  const rows = [];
  const wanted = [1, 10, 50, 100, 500];
  for (const n of wanted) {
    const index = data.group_sizes.indexOf(n);
    if (index === -1) continue;
    const real = Number(data.real.mean[index]).toFixed(2);
    const random = Number(data.random_clocks.mean[index]).toFixed(2);
    rows.push(`<tr><th scope="row">${n}</th><td>${real}</td><td>${random}</td></tr>`);
  }
  const homesLabel = Number(data.homes).toLocaleString('en-US');
  const allReal = Number(data.real.all_homes).toFixed(2);
  const allRandom = Number(data.random_clocks.all_homes).toFixed(2);
  rows.push(
    `<tr><th scope="row">${homesLabel} (all homes)</th><td>${allReal}</td><td>${allRandom}</td></tr>`,
  );
  els.yearRows.innerHTML = rows.join('');
  els.yearNote.textContent =
    `Full-year mean demand: ${Number(data.mean_kw).toFixed(2)} kW per home.`;
}

function disableControls() {
  els.homes.disabled = true;
  els.pick.disabled = true;
  els.limit.disabled = true;
  for (const input of els.clockInputs) input.disabled = true;
}

async function init() {
  updateHomesLabel();
  updateLimitLabel();
  updateModeHint();
  updateSizingLabels();

  const resultsPromise = loadResults();

  try {
    const response = await fetch(new URL('../week.bin', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    state.week = decodeWeek(buffer);
  } catch (error) {
    els.loadError.hidden = false;
    els.loadError.textContent =
      `Could not load week.bin (${error.message}). Serve this folder over HTTP so the ` +
      `browser can fetch week.bin next to index.html; opening the page directly from disk usually blocks it.`;
    els.curveProgress.textContent = 'week.bin could not be loaded.';
    els.sizingText.textContent = 'week.bin could not be loaded.';
    disableControls();
    await resultsPromise;
    return;
  }

  state.weekAverage = state.week.data.reduce((sum, v) => sum + v, 0) / state.week.data.length;
  state.shifted = shiftClocks(state.week, 2024);
  state.pickRng = createRng(2013);
  state.order = pickGroup(state.pickRng, HOMES, HOMES);

  initCurve();
  bindControls();
  renderCurrent();
  refreshSizing();
  ensureTick();
  await resultsPromise;
}

init();
