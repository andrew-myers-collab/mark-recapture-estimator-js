"use strict";
const path = require("node:path");
const { main } = require("../src/cli");

const ROOT = path.join(__dirname, "..");

// Run the CLI in-process from the repository root. Return exit code and output text.
function run(args) {
  const prev = process.cwd();
  process.chdir(ROOT);
  const out = [];
  const err = [];
  try {
    const code = main(args, { out: (l) => out.push(l), err: (l) => err.push(l) });
    return {
      code,
      stdout: out.map((l) => l + "\n").join(""),
      stderr: err.map((l) => l + "\n").join(""),
    };
  } finally {
    process.chdir(prev);
  }
}

// Compare two parsed JSON values. Numbers match within a relative tolerance.
function sameJson(a, b, where = "$") {
  if (typeof a === "number" && typeof b === "number") {
    const tol = 1e-9 * Math.max(1, Math.abs(b));
    if (Math.abs(a - b) > tol) throw new Error(`${where}: ${a} != ${b}`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) throw new Error(`${where}: length ${a.length} != ${b.length}`);
    a.forEach((v, i) => sameJson(v, b[i], `${where}[${i}]`));
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.join() !== kb.join()) throw new Error(`${where}: keys ${ka} != ${kb}`);
    ka.forEach((k) => sameJson(a[k], b[k], `${where}.${k}`));
    return;
  }
  if (a !== b) throw new Error(`${where}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}

module.exports = { ROOT, run, sameJson };
