"use strict";
// Data checks. A finding is { code, severity, message }.

const { markedAtLarge } = require("./estimate");
const { general, fixed1 } = require("./format");

const finding = (code, severity, message) => ({ code, severity, message });
const findingText = (f) => `${f.code} ${f.severity}: ${f.message}`;
const hasError = (findings) => findings.some((f) => f.severity === "error");

// MRC003, MRC001, MRC009 on a list of session rows.
function checkRows(rows, minSessions = 2) {
  const out = [];
  if (rows.length < minSessions) {
    out.push(finding("MRC003", "error", `${rows.length} session(s); at least ${minSessions} needed`));
  }
  const marked = markedAtLarge(rows);
  rows.forEach((row, i) => {
    if (row.recaptured > row.caught) {
      out.push(finding("MRC001", "error",
        `${row.session}: recaptured ${row.recaptured} > caught ${row.caught}`));
    } else if (row.recaptured > marked[i]) {
      out.push(finding("MRC001", "error",
        `${row.session}: recaptured ${row.recaptured} > marked at large ${general(marked[i])}`));
    }
    if (row.released > row.caught) {
      out.push(finding("MRC009", "warning",
        `${row.session}: released_marked ${row.released} > caught ${row.caught}`));
    }
  });
  return out;
}

// MRC004 and MRC005 on the recapture count used for an estimate.
function checkRecaptures(r) {
  if (r === 0) {
    return [finding("MRC004", "warning",
      "R = 0; the estimate and the upper limit are not defined (n/a)")];
  }
  if (r < 7) {
    return [finding("MRC005", "warning",
      `R = ${general(r)} < 7; Chapman bias is not negligible`)];
  }
  return [];
}

// Per-session Lincoln-Petersen estimates M_t x C_t / R_t (R_t > 0 and M_t > 0 only).
function trend(rows) {
  const marked = markedAtLarge(rows);
  const out = [];
  rows.forEach((row, i) => {
    if (row.recaptured > 0 && marked[i] > 0) {
      out.push([row.session, (marked[i] * row.caught) / row.recaptured]);
    }
  });
  return out;
}

// MRC010: per-session estimates move by more than 50% (a hint, not a test).
function checkTrend(rows) {
  const est = trend(rows);
  if (est.length >= 2 && est[0][1] > 0 &&
      Math.abs(est[est.length - 1][1] - est[0][1]) / est[0][1] > 0.5) {
    const text = est.map(([s, v]) => `${s} ${fixed1(v)}`).join(", ");
    return [finding("MRC010", "info",
      `per-session estimates trend by more than 50% (closure doubt): ${text}`)];
  }
  return [];
}

module.exports = {
  finding, findingText, hasError, checkRows, checkRecaptures, checkTrend,
};
