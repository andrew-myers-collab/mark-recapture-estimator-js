"use strict";
// Turn per-animal capture histories into the counts form.

const { finding } = require("./checks");
const { repr } = require("./format");

// Validate raw records. Return { animals, findings }.
function parse(records) {
  const animals = [];
  const findings = [];
  const seen = new Set();
  let length = null;
  for (const { id, history, removed: rem } of records) {
    if (seen.has(id)) {
      findings.push(finding("MRC007", "error", `duplicate animal_id ${id}`));
      continue;
    }
    seen.add(id);
    if (!history || /[^01]/.test(history)) {
      findings.push(finding("MRC006", "error",
        `${id}: history ${repr(history)} has a character other than 0/1`));
      continue;
    }
    if (length === null) length = history.length;
    else if (history.length !== length) {
      findings.push(finding("MRC006", "error",
        `${id}: history length ${history.length} differs from ${length}`));
      continue;
    }
    let removed = null;
    if (rem) {
      if (!/^\d+$/.test(rem) || parseInt(rem, 10) < 1 || parseInt(rem, 10) > history.length) {
        findings.push(finding("MRC006", "error",
          `${id}: removed ${repr(rem)} is not a session 1..${history.length}`));
        continue;
      }
      removed = parseInt(rem, 10);
      if (history.slice(removed).includes("1")) {
        findings.push(finding("MRC008", "error",
          `${id}: seen after removal in session ${removed}`));
      }
    }
    animals.push({ id, history, removed });
  }
  return { animals, findings };
}

// Counts rows for sessions start..stop-1 (0-based). Marks seen before start are ignored.
function toCounts(animals, start = 0, stop = null) {
  const n = animals.length > 0 ? animals[0].history.length : 0;
  const end = stop === null ? n : stop;
  const rows = [];
  for (let t = start; t < end; t++) {
    let caught = 0;
    let recaptured = 0;
    let removedNow = 0;
    for (const a of animals) {
      if (a.removed !== null && t + 1 > a.removed) continue; // gone before this session
      if (a.history[t] === "1") {
        caught++;
        if (a.history.slice(start, t).includes("1")) recaptured++;
        if (a.removed === t + 1) removedNow++;
      }
    }
    rows.push({ session: `S${t + 1}`, caught, recaptured, released: caught - removedNow });
  }
  return rows;
}

module.exports = { parse, toCounts };
