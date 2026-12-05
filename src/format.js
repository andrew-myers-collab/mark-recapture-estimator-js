"use strict";
// Text formatting helpers. They match the number formats of the original report.

// One decimal, like Python's f"{x:.1f}". Exact ties round to even.
function fixed1(x) {
  const t = x * 10;
  if (Number.isFinite(t) && Number.isInteger(x * 4) && !Number.isInteger(t)) {
    const lower = Math.floor(t);
    const even = Math.abs(lower % 2) === 1 ? lower + 1 : lower;
    return (even / 10).toFixed(1);
  }
  return x.toFixed(1);
}

// One decimal, or "n/a" for a missing value.
function num(x) {
  return x === null || x === undefined ? "n/a" : fixed1(x);
}

// Six significant digits, no trailing zeros, like Python's f"{x:g}".
function general(x) {
  if (x === 0) return "0";
  if (!Number.isFinite(x)) return Number.isNaN(x) ? "nan" : x > 0 ? "inf" : "-inf";
  const exp = Number(x.toExponential(5).split("e")[1]);
  if (exp < -4 || exp >= 6) {
    const [mant, e] = x.toExponential(5).split("e");
    const digits = mant.includes(".") ? mant.replace(/\.?0+$/, "") : mant;
    const sign = Number(e) < 0 ? "-" : "+";
    return `${digits}e${sign}${String(Math.abs(Number(e))).padStart(2, "0")}`;
  }
  const text = x.toFixed(Math.max(0, 5 - exp));
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

function pct(level) {
  return `${general(level * 100)}%`;
}

// Quoted text like Python's repr() for a string. None for a missing value.
function repr(value) {
  if (value === null || value === undefined) return "None";
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  const body = value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .split(quote)
    .join("\\" + quote);
  return quote + body + quote;
}

// JSON with two-space indent and ASCII only, like Python's json.dumps(indent=2).
function toJson(value) {
  return JSON.stringify(value, null, 2).replace(
    /[\u0080-￿]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

module.exports = { fixed1, num, general, pct, repr, toJson };
