"use strict";
// Normal quantile and exact Poisson limits. Pure JavaScript, no dependency.

const TOL = 1e-9;

// Standard normal CDF by the power series. Good to double precision for |x| < 10.
function normalCdf(x) {
  let term = x;
  let sum = x;
  for (let n = 1; n < 1000; n++) {
    term *= (x * x) / (2 * n + 1);
    sum += term;
    if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
  }
  return 0.5 + (sum * Math.exp((-x * x) / 2)) / Math.sqrt(2 * Math.PI);
}

// Two-sided normal quantile, rounded to three places (1.960 at 95%).
function zValue(level) {
  const p = 1 - (1 - level) / 2;
  let lo = 0;
  let hi = 10;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 1000) / 1000;
}

// P(X <= r) for X ~ Poisson(lam). The terms are summed in log space.
function poissonCdf(r, lam) {
  if (r < 0) return 0;
  if (lam <= 0) return 1;
  const ln = Math.log(lam);
  const terms = [];
  let logFact = 0;
  for (let k = 0; k <= r; k++) {
    if (k > 1) logFact += Math.log(k);
    terms.push(-lam + k * ln - logFact);
  }
  const top = Math.max(...terms);
  const total = terms.reduce((acc, t) => acc + Math.exp(t - top), 0);
  return Math.exp(top + Math.log(total));
}

// Find lam in [lo, hi] where f crosses zero. Stop at width TOL.
function bisect(f, lo, hi, increasing) {
  for (let i = 0; i < 200 && hi - lo > TOL; i++) {
    const mid = (lo + hi) / 2;
    if ((f(mid) < 0) === increasing) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// Exact (lower, upper) limits on the Poisson mean for the count r.
function poissonLimits(r, level = 0.95) {
  if (!Number.isInteger(r) || r < 0) throw new RangeError("count must be a non-negative integer");
  if (!(level > 0 && level < 1)) throw new RangeError("level must be between 0 and 1");
  const half = (1 - level) / 2;
  let top = r + 10 * Math.sqrt(r) + 20;
  while (poissonCdf(r, top) > half) top *= 2;
  const upper = bisect((lam) => poissonCdf(r, lam) - half, 0, top, false);
  if (r === 0) return [0, upper];
  const lower = bisect((lam) => 1 - poissonCdf(r - 1, lam) - half, 0, top, true);
  return [lower, upper];
}

module.exports = { zValue, poissonCdf, poissonLimits, normalCdf };
