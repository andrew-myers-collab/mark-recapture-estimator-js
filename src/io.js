"use strict";
// Read the two CSV input forms. Return rows plus findings.

const fs = require("node:fs");
const { finding } = require("./checks");
const { repr } = require("./format");

const COUNT_COLUMNS = ["session", "caught", "recaptured"];
const HISTORY_COLUMNS = ["animal_id", "history", "removed"];

class InputError extends Error {}

// Read a UTF-8 file. Strip a leading byte order mark.
function readText(path) {
  let buffer;
  try {
    buffer = fs.readFileSync(path);
  } catch (err) {
    throw new InputError(`cannot read ${repr(path)}: ${err.code || err.message}`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^﻿/, "");
  } catch {
    throw new InputError(`${repr(path)} is not valid UTF-8`);
  }
}

// Split CSV text into records of fields. Blank lines give empty records.
function parseCsv(text) {
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  let started = false; // true when the current record has any content
  const endField = () => { row.push(field); field = ""; };
  const endRecord = () => {
    if (started) { endField(); records.push(row); } else records.push([]);
    row = [];
    started = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") {
      quoted = true;
      started = true;
    } else if (ch === ",") {
      started = true;
      endField();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRecord();
    } else {
      field += ch;
      started = true;
    }
  }
  if (started) endRecord();
  return records;
}

// Header names (trimmed) and one object per record. A short record gives null values.
function readTable(path) {
  const records = parseCsv(readText(path)).filter((r) => r.length > 0);
  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).map((rec) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = i < rec.length ? rec[i] : null; });
    return obj;
  });
  return { headers, rows };
}

const missingColumns = (headers, required) => required.filter((c) => !headers.includes(c));
const missingFinding = (cols) =>
  finding("MRC002", "error", `missing column: ${cols.join(", ")}`);

// Parse a non-negative integer. Return null when the text is not one.
function toCount(text) {
  const t = (text || "").trim();
  return /^[+-]?\d+$/.test(t) && parseInt(t, 10) >= 0 ? parseInt(t, 10) : null;
}

// Read a counts CSV. Return { rows, findings }; rows is empty after an error.
function readCounts(path) {
  const { headers, rows: records } = readTable(path);
  const missing = missingColumns(headers, COUNT_COLUMNS);
  if (missing.length > 0) return { rows: [], findings: [missingFinding(missing)] };
  const rows = [];
  const findings = [];
  records.forEach((rec, index) => {
    const name = (rec.session || "").trim() || `line ${index + 2}`;
    const vals = {};
    let bad = false;
    for (const col of ["caught", "recaptured", "released_marked"]) {
      const text = rec[col];
      if (col === "released_marked" && (text === null || text === undefined || !text.trim())) {
        vals[col] = null; // default: released = caught
        continue;
      }
      const n = toCount(text);
      if (n === null) {
        bad = true;
        findings.push(finding("MRC002", "error",
          `${name}: ${col} = ${repr(text)} is not a non-negative integer`));
      }
      vals[col] = n;
    }
    if (!bad) {
      rows.push({
        session: name, caught: vals.caught, recaptured: vals.recaptured,
        released: vals.released_marked === null ? vals.caught : vals.released_marked,
      });
    }
  });
  return { rows: findings.length > 0 ? [] : rows, findings };
}

// Read a history CSV. Return { records, findings }; a record is { id, history, removed }.
function readHistory(path) {
  const { headers, rows } = readTable(path);
  const missing = missingColumns(headers, HISTORY_COLUMNS);
  if (missing.length > 0) return { records: [], findings: [missingFinding(missing)] };
  const records = rows.map((rec) => ({
    id: (rec.animal_id || "").trim(),
    history: (rec.history || "").trim(),
    removed: (rec.removed || "").trim(),
  }));
  return { records, findings: [] };
}

// Return "history" or "counts" from the header line.
function sniff(path) {
  const head = readText(path).split("\n", 1)[0];
  return head.includes("animal_id") ? "history" : "counts";
}

module.exports = { InputError, parseCsv, readText, readCounts, readHistory, sniff, toCount };
