"use strict";
// Lincoln-Petersen, Chapman, Schnabel estimates and the sample-size planner.

const { zValue, poissonLimits } = require("./stats");

const PLAN_TARGETS = [0.25, 0.1, 0.05];

// "auto" picks Poisson below R = 50 and normal from R = 50.
function resolveMethod(method, r) {
  if (method === "auto") return r < 50 ? "poisson" : "normal";
  return method;
}

// M_t: marked animals at large before each session. M_1 = 0.
function markedAtLarge(rows) {
  let m = 0;
  return rows.map((row) => {
    const before = m;
    m += row.released - row.recaptured;
    return before;
  });
}

const chapman = (m, c, r) => ((m + 1) * (c + 1)) / (r + 1) - 1;

// Seber variance of the Chapman estimate.
const variance = (m, c, r) =>
  ((m + 1) * (c + 1) * (m - r) * (c - r)) / ((r + 1) ** 2 * (r + 2));

function petersen(m, c, r, method = "auto", level = 0.95) {
  method = resolveMethod(method, r);
  const mka = m + c - r;
  const out = {
    m, c, r, level, ci_method: method, mka,
    lincoln_petersen: r === 0 ? null : (m * c) / r,
    chapman: null, variance: null, se: null, ci_low: null, ci_high: null,
    clamped: false,
  };
  if (r === 0) return out;
  const nC = chapman(m, c, r);
  const v = variance(m, c, r);
  const se = Math.sqrt(Math.max(v, 0));
  let low;
  let high;
  if (method === "poisson") {
    const [loR, hiR] = poissonLimits(r, level);
    low = ((m + 1) * (c + 1)) / (hiR + 1) - 1;
    high = ((m + 1) * (c + 1)) / (loR + 1) - 1;
  } else {
    const z = zValue(level);
    low = nC - z * se;
    high = nC + z * se;
  }
  if (low < mka) {
    low = mka; // fewer than the distinct marked animals seen is impossible
    out.clamped = true;
  }
  return Object.assign(out, { chapman: nC, variance: v, se, ci_low: low, ci_high: high });
}

// Per-session rows: session, C_t, R_t, M_t, C_t x M_t.
function schnabelTable(rows) {
  const marked = markedAtLarge(rows);
  return rows.map((row, i) => ({
    session: row.session, caught: row.caught, recaptured: row.recaptured,
    marked: marked[i], cxm: row.caught * marked[i],
  }));
}

function schnabel(rows, method = "auto", level = 0.95) {
  const sessions = schnabelTable(rows);
  const s = sessions.reduce((acc, t) => acc + t.cxm, 0);
  const r = sessions.reduce((acc, t) => acc + t.recaptured, 0);
  method = resolveMethod(method, r);
  const mka = rows.reduce((acc, row) => acc + row.caught - row.recaptured, 0);
  let low;
  let high;
  if (method === "poisson") {
    const [loR, hiR] = poissonLimits(r, level);
    low = s / (hiR + 1);
    high = s / (loR + 1);
  } else {
    const z = zValue(level);
    const rLo = r - z * Math.sqrt(r);
    const rHi = r + z * Math.sqrt(r);
    low = s / (rHi + 1);
    high = rLo + 1 > 0 ? s / (rLo + 1) : null;
  }
  const clamped = low < mka;
  if (clamped) low = mka;
  return {
    sessions, s, r, level, ci_method: method, schnabel: s / (r + 1),
    raw: r === 0 ? null : s / r, ci_low: low, ci_high: high, mka, clamped,
  };
}

// Chapman normal half-width / N with the expected R = M x C / N.
function halfWidthRatio(n, m, c, level) {
  const r = (m * c) / n;
  return (zValue(level) * Math.sqrt(Math.max(variance(m, c, r), 0))) / n;
}

// First C in 1..N whose expected half-width is within the target of N.
function sampleSize(n, m, target, level) {
  for (let c = 1; c <= n; c++) {
    if (halfWidthRatio(n, m, c, level) <= target) return c;
  }
  return n;
}

const plan = (n, m, level = 0.95) =>
  PLAN_TARGETS.map((target) => [target, sampleSize(n, m, target, level)]);

module.exports = {
  resolveMethod, markedAtLarge, chapman, variance, petersen, schnabel, schnabelTable, plan,
};
