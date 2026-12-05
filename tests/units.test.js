"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { ROOT, run } = require("./helpers");
const est = require("../src/estimate");
const checks = require("../src/checks");
const history = require("../src/history");
const { zValue, poissonLimits, poissonCdf } = require("../src/stats");
const { fixed1, general, pct, repr } = require("../src/format");
const { parseCsv } = require("../src/io");

const row = (session, caught, recaptured, released = caught) => ({ session, caught, recaptured, released });
const codes = (finds) => finds.map((f) => f.code);

// temp files for input tests
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mre-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
function write(name, text) {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, text);
  return p;
}

// ---------- formulas ----------

test("Chapman estimate and Lincoln-Petersen on the sample counts", () => {
  const r = est.petersen(120, 100, 25);
  assert.equal(r.lincoln_petersen, 480);
  assert.equal(r.chapman, (121 * 101) / 26 - 1);
});

test("Seber variance formula", () => {
  assert.ok(Math.abs(est.variance(120, 100, 25) - 4770.7) < 0.05);
});

test("R = 0 gives n/a values", () => {
  const r = est.petersen(120, 100, 0);
  assert.equal(r.lincoln_petersen, null);
  assert.equal(r.chapman, null);
  assert.equal(r.ci_high, null);
});

test("auto method: Poisson below R = 50, normal from R = 50", () => {
  assert.equal(est.resolveMethod("auto", 49), "poisson");
  assert.equal(est.resolveMethod("auto", 50), "normal");
  assert.equal(est.resolveMethod("normal", 5), "normal");
});

test("lower limit is raised to minimum known alive and flagged", () => {
  const r = est.petersen(100, 100, 90, "normal");
  assert.equal(r.clamped, true);
  assert.equal(r.ci_low, r.mka);
});

test("marked at large follows M(t+1) = M(t) + released - recaptured", () => {
  assert.deepEqual(est.markedAtLarge([row("S1", 40, 0), row("S2", 45, 6), row("S3", 50, 12)]), [0, 40, 79]);
});

test("Schnabel on the sample rows", () => {
  const rows = [row("S1", 40, 0), row("S2", 45, 6), row("S3", 50, 12), row("S4", 42, 14), row("S5", 48, 20)];
  const r = est.schnabel(rows);
  assert.equal(r.s, 17624);
  assert.equal(r.r, 52);
  assert.equal(r.schnabel, 17624 / 53);
  assert.equal(r.mka, 173);
});

test("planner stops at the first catch within the target", () => {
  const plan = est.plan(500, 100);
  assert.deepEqual(plan.map((p) => p[0]), [0.25, 0.1, 0.05]);
  assert.ok(plan[0][1] < plan[1][1] && plan[1][1] < plan[2][1]);
});

test("z value is rounded to three places", () => {
  assert.equal(zValue(0.95), 1.96);
  assert.equal(zValue(0.9), 1.645);
  assert.equal(zValue(0.99), 2.576);
});

test("Poisson limits match the known table values", () => {
  const [lo, hi] = poissonLimits(10, 0.95);
  assert.ok(Math.abs(lo - 4.7954) < 1e-3);
  assert.ok(Math.abs(hi - 18.3904) < 1e-3);
  assert.deepEqual(poissonLimits(0, 0.95)[0], 0);
  assert.ok(Math.abs(poissonLimits(0, 0.95)[1] - 3.6889) < 1e-3);
  assert.ok(Math.abs(poissonCdf(2, 1) - 0.9196986) < 1e-6);
  assert.throws(() => poissonLimits(-1));
});

// ---------- number formats ----------

test("fixed1 rounds exact ties to even like the original", () => {
  assert.equal(fixed1(2.25), "2.2");
  assert.equal(fixed1(2.75), "2.8");
  assert.equal(fixed1(480), "480.0");
});

test("general format matches the six-digit style", () => {
  assert.equal(general(95), "95");
  assert.equal(general(0.5), "0.5");
  assert.equal(general(1234567), "1.23457e+06");
  assert.equal(general(17624), "17624");
  assert.equal(pct(0.95), "95%");
  assert.equal(repr("a'b"), '"a\'b"');
  assert.equal(repr(null), "None");
});

// ---------- rules ----------

test("MRC001 fires when R > C", () => {
  assert.deepEqual(codes(checks.checkRows([row("S1", 50, 0), row("S2", 40, 45)])), ["MRC001"]);
});

test("MRC001 fires when R > marked at large", () => {
  const f = checks.checkRows([row("S1", 50, 0), row("S2", 90, 60)]);
  assert.match(f[0].message, /marked at large 50/);
});

test("MRC001 does not fire on valid rows", () => {
  assert.deepEqual(checks.checkRows([row("S1", 50, 0), row("S2", 40, 10)]), []);
});

test("MRC003 fires below the minimum session count", () => {
  assert.deepEqual(codes(checks.checkRows([row("S1", 50, 0)], 2)), ["MRC003"]);
  assert.deepEqual(codes(checks.checkRows([row("S1", 50, 0), row("S2", 5, 1)], 3)), ["MRC003"]);
  assert.deepEqual(checks.checkRows([row("S1", 50, 0), row("S2", 5, 1)], 2), []);
});

test("MRC009 fires when released > caught", () => {
  const f = checks.checkRows([row("S1", 50, 0, 60), row("S2", 40, 10)]);
  assert.deepEqual(f.map((x) => [x.code, x.severity]), [["MRC009", "warning"]]);
});

test("MRC004 fires at R = 0 and MRC005 below 7", () => {
  assert.deepEqual(codes(checks.checkRecaptures(0)), ["MRC004"]);
  assert.deepEqual(codes(checks.checkRecaptures(6)), ["MRC005"]);
  assert.deepEqual(checks.checkRecaptures(7), []);
});

test("MRC010 fires on a trend over 50% and not on a flat series", () => {
  const trending = [row("S1", 45, 0), row("S2", 41, 3), row("S3", 42, 13), row("S4", 57, 25)];
  assert.deepEqual(codes(checks.checkTrend(trending)), ["MRC010"]);
  const flat = [row("S1", 40, 0), row("S2", 40, 10), row("S3", 40, 20), row("S4", 40, 30)];
  assert.deepEqual(checks.checkTrend(flat), []);
});

test("MRC006 fires on a bad character and a length mismatch", () => {
  const bad = history.parse([{ id: "A", history: "01201", removed: "" }]);
  assert.deepEqual(codes(bad.findings), ["MRC006"]);
  const len = history.parse([{ id: "A", history: "0110", removed: "" }, { id: "B", history: "011", removed: "" }]);
  assert.deepEqual(codes(len.findings), ["MRC006"]);
});

test("MRC006 fires on a removed value outside the session range", () => {
  const f = history.parse([{ id: "A", history: "0110", removed: "9" }]).findings;
  assert.deepEqual(codes(f), ["MRC006"]);
});

test("MRC007 fires on a duplicate animal id", () => {
  const f = history.parse([{ id: "A", history: "01", removed: "" }, { id: "A", history: "10", removed: "" }]);
  assert.deepEqual(codes(f.findings), ["MRC007"]);
  assert.equal(f.animals.length, 1);
});

test("MRC008 fires when an animal is seen after removal", () => {
  const f = history.parse([{ id: "A", history: "01101", removed: "2" }]).findings;
  assert.deepEqual(codes(f), ["MRC008"]);
  assert.deepEqual(history.parse([{ id: "A", history: "01000", removed: "2" }]).findings, []);
});

test("MRC002 fires on a negative count and on a missing column", () => {
  const neg = run(["petersen", "--counts", "samples/defects/negative.csv"]);
  assert.match(neg.stderr, /^MRC002 error: S2: caught = '-5'/);
  const nocol = write("nocol.csv", "session,caught\nS1,5\n");
  const r = run(["petersen", "--counts", nocol]);
  assert.match(r.stderr, /MRC002 error: missing column: recaptured/);
  assert.equal(r.code, 1);
});

test("MRC002 fires on a non-integer count", () => {
  const p = write("float.csv", "session,caught,recaptured\nS1,5.5,0\nS2,4,1\n");
  assert.match(run(["petersen", "--counts", p]).stderr, /MRC002 error: S1: caught = '5.5'/);
});

test("MRC020 appears when the lower limit is clamped", () => {
  const p = write("clamp.csv", "session,caught,recaptured\nS1,100,0\nS2,100,90\n");
  const r = run(["petersen", "--counts", p, "--ci", "normal"]);
  assert.equal(r.code, 0);
  assert.match(r.stderr, /MRC020 info: lower limit raised to minimum known alive 110/);
});

test("released_marked column is optional and defaults to caught", () => {
  const p = write("norel.csv", "session,caught,recaptured\nS1,120,0\nS2,100,25\n");
  assert.equal(run(["petersen", "--counts", p]).stdout, run(["petersen", "--counts", "samples/petersen.csv"]).stdout);
});

test("history counts: removal at the first session lowers released", () => {
  const { animals } = history.parse([
    { id: "A", history: "110", removed: "1" }, { id: "B", history: "101", removed: "" },
  ]);
  const rows = history.toCounts(animals);
  assert.deepEqual(rows[0], { session: "S1", caught: 2, recaptured: 0, released: 1 });
  assert.equal(rows[1].caught, 0);
});

// ---------- input and option tests ----------

test("missing file gives exit code 2", () => {
  assert.equal(run(["petersen", "--counts", path.join(tmp, "none.csv")]).code, 2);
  assert.equal(run(["check", "--history", path.join(tmp, "none.csv")]).code, 2);
});

test("empty file gives a missing-column error and exit code 1", () => {
  const r = run(["petersen", "--counts", write("empty.csv", "")]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /MRC002 error: missing column: session, caught, recaptured/);
});

test("header-only counts file gives MRC003", () => {
  const r = run(["petersen", "--counts", write("head.csv", "session,caught,recaptured\n")]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /MRC003 error: 0 session\(s\); at least 2 needed/);
});

test("file that is not UTF-8 gives exit code 2", () => {
  const p = path.join(tmp, "bad.csv");
  fs.writeFileSync(p, Buffer.from([0xff, 0xfe, 0x41]));
  assert.equal(run(["petersen", "--counts", p]).code, 2);
});

test("byte order mark and CRLF line ends are accepted", () => {
  const p = write("crlf.csv", "﻿session,caught,recaptured\r\nS1,120,0\r\nS2,100,25\r\n");
  assert.equal(run(["petersen", "--counts", p]).stdout, run(["petersen", "--counts", "samples/petersen.csv"]).stdout);
});

test("wrong options give exit code 2", () => {
  assert.equal(run(["petersen"]).code, 2);
  assert.equal(run(["petersen", "--counts", "a", "--history", "b"]).code, 2);
  assert.equal(run(["petersen", "--counts", "samples/petersen.csv", "--ci", "bogus"]).code, 2);
  assert.equal(run(["petersen", "--counts", "samples/petersen.csv", "--level", "abc"]).code, 2);
  assert.equal(run(["petersen", "--counts", "samples/petersen.csv", "--level", "0"]).code, 2);
  assert.equal(run(["petersen", "--counts", "samples/petersen.csv", "--wat"]).code, 2);
  assert.equal(run(["plan", "--guess", "10"]).code, 2);
  assert.equal(run(["plan", "--guess", "x", "--marked", "1"]).code, 2);
  assert.equal(run(["nothing"]).code, 2);
  assert.equal(run([]).code, 2);
});

test("--opt=value form works", () => {
  const r = run(["petersen", "--counts=samples/petersen.csv", "--level=0.9"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /90% CI/);
});

test("--help exits 0", () => {
  assert.equal(run(["--help"]).code, 0);
});

test("--out writes the report to a file and prints nothing", () => {
  const out = path.join(tmp, "report.json");
  const r = run(["petersen", "--counts", "samples/petersen.csv", "--format", "json", "--out", out]);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
  assert.equal(JSON.parse(fs.readFileSync(out, "utf8")).r, 25);
});

test("error findings give exit code 1 and warnings give 0", () => {
  assert.equal(run(["petersen", "--counts", "samples/defects/r_gt_c.csv"]).code, 1);
  assert.equal(run(["petersen", "--counts", "samples/defects/r_zero.csv"]).code, 0);
  assert.equal(run(["schnabel", "--counts", "samples/petersen.csv"]).code, 1);
});

test("check on a folder prints one block per file", () => {
  const r = run(["check", "--counts", "samples/defects"]);
  assert.equal(r.code, 1);
  assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("== ")).length, 10);
});

test("CSV parser handles quotes, blank lines, and embedded commas", () => {
  assert.deepEqual(parseCsv('a,b\n\n"x,1","y ""q"""\n'), [["a", "b"], [], ["x,1", 'y "q"']]);
});

// ---------- demo ----------

test("demo exits 0 and prints both reports", () => {
  const r = run(["demo"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /^Lincoln-Petersen N = 480\.0/);
  assert.match(r.stdout, /Schnabel N = 332\.5 {2}95% CI 262\.5 \.\. 453\.5/);
});

test("the real command line runs the demo", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "cli.js"), "demo"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Minimum known alive 173/);
});
