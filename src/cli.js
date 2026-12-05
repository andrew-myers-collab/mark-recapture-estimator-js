"use strict";
// Command line: petersen, schnabel, check, plan, demo.

const fs = require("node:fs");
const path = require("node:path");
const checks = require("./checks");
const est = require("./estimate");
const history = require("./history");
const capio = require("./io");
const { num, general, pct, toJson } = require("./format");

const { finding, findingText, hasError } = checks;

class UsageError extends Error {}

const SAMPLES = path.join(__dirname, "..", "samples");
const FLOAT_RE = /^[+-]?((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?|inf(inity)?|nan)$/i;

// ---------- option parsing ----------

const SOURCE = { counts: { type: "str" }, history: { type: "str" } };
const COMMON = {
  ci: { type: "choice", choices: ["auto", "poisson", "normal"], dflt: "auto" },
  level: { type: "float", dflt: 0.95 },
  format: { type: "choice", choices: ["text", "csv", "json"], dflt: "text" },
  out: { type: "str" },
};

const COMMANDS = {
  petersen: { opts: { ...SOURCE, first: { type: "str" }, second: { type: "str" }, ...COMMON }, source: true },
  schnabel: { opts: { ...SOURCE, ...COMMON }, source: true },
  check: { opts: { ...SOURCE }, source: true },
  plan: {
    opts: {
      guess: { type: "int", required: true },
      marked: { type: "int", required: true },
      level: { type: "float", dflt: 0.95 },
    },
  },
  demo: { opts: {} },
};

function convert(name, spec, text) {
  if (spec.type === "choice" && !spec.choices.includes(text)) {
    throw new UsageError(`argument --${name}: invalid choice: '${text}' (choose from ${spec.choices.join(", ")})`);
  }
  if (spec.type === "int") {
    if (!/^\s*[+-]?\d+\s*$/.test(text)) throw new UsageError(`argument --${name}: invalid int value: '${text}'`);
    return parseInt(text, 10);
  }
  if (spec.type === "float") {
    if (!FLOAT_RE.test(text.trim())) throw new UsageError(`argument --${name}: invalid float value: '${text}'`);
    return Number(text.trim().replace(/^([+-]?)inf$/i, "$1Infinity"));
  }
  return text;
}

// Parse "--name value" and "--name=value" pairs for one command.
function parseOptions(command, argv) {
  const { opts, source } = COMMANDS[command];
  const args = {};
  for (const [name, spec] of Object.entries(opts)) if ("dflt" in spec) args[name] = spec.dflt;
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([^=]+)(?:=(.*))?$/s.exec(argv[i]);
    if (!m || !(m[1] in opts)) throw new UsageError(`unrecognized arguments: ${argv[i]}`);
    let value = m[2];
    if (value === undefined) {
      if (i + 1 >= argv.length) throw new UsageError(`argument --${m[1]}: expected one argument`);
      value = argv[++i];
    }
    args[m[1]] = convert(m[1], opts[m[1]], value);
  }
  for (const [name, spec] of Object.entries(opts)) {
    if (spec.required && !(name in args)) throw new UsageError(`the following arguments are required: --${name}`);
  }
  if (source) {
    if (args.counts !== undefined && args.history !== undefined) {
      throw new UsageError("argument --history: not allowed with argument --counts");
    }
    if (args.counts === undefined && args.history === undefined) {
      throw new UsageError("one of the arguments --counts --history is required");
    }
  }
  return args;
}

const USAGE = [
  "usage: cli.js {petersen,schnabel,check,plan,demo} [options]",
  "  petersen --counts FILE | --history FILE [--first S] [--second S] [--ci auto|poisson|normal]",
  "           [--level 0.95] [--format text|csv|json] [--out FILE]",
  "  schnabel --counts FILE | --history FILE [--ci ...] [--level ...] [--format ...] [--out FILE]",
  "  check    --counts FILE | --history FILE   (a folder checks every CSV in it)",
  "  plan     --guess N --marked M [--level 0.95]",
  "  demo     run petersen and schnabel on the sample data",
].join("\n");

// ---------- loading ----------

// Return { rows, findings, animals }. rows is empty when an error blocks the estimate.
function loadRows(args) {
  if (args.counts !== undefined) {
    const { rows, findings } = capio.readCounts(args.counts);
    return { rows, findings, animals: null };
  }
  const { records, findings } = capio.readHistory(args.history);
  const parsed = history.parse(records);
  const all = findings.concat(parsed.findings);
  if (hasError(all)) return { rows: [], findings: all, animals: null };
  return { rows: history.toCounts(parsed.animals), findings: all, animals: parsed.animals };
}

function loadPath(file, kind) {
  if (kind === "history") {
    const { rows, findings, animals } = loadRows({ history: file });
    return { rows, findings, animals };
  }
  return loadRows({ counts: file });
}

function checkLevel(level) {
  if (!(level > 0 && level < 1)) throw new UsageError("--level must be between 0 and 1");
}

// ---------- output ----------

function csvText(header, row, floatKeys) {
  const cells = row.map((v, i) => (floatKeys.has(header[i]) || v === null ? num(v) : String(v)));
  return `${header.join(",")}\n${cells.join(",")}`;
}

// Columns that Python writes as floats. A clamped lower limit stays an integer.
function csvFloatKeys(res) {
  const keys = new Set(["lincoln_petersen", "chapman", "variance", "se", "ci_high", "level",
    "schnabel", "raw"]);
  if (!res.clamped) keys.add("ci_low");
  return keys;
}

// ---------- petersen ----------

function indexOfSession(names, name) {
  if (!names.includes(name)) {
    throw new UsageError(`unknown session '${name}'; sessions are ${names.join(", ")}`);
  }
  return names.indexOf(name);
}

function pickWindow(rows, animals, first, second) {
  const names = rows.map((r) => r.session);
  const fi = first === undefined ? 0 : indexOfSession(names, first);
  const si = second === undefined ? 1 : indexOfSession(names, second);
  if (fi >= si) throw new UsageError("--first must come before --second");
  if (animals) return history.toCounts(animals, fi, si + 1);
  const win = rows.slice(fi, si + 1).map((r) => ({ ...r }));
  win[0].recaptured = 0; // the first window session only marks
  return win;
}

function petersenText(res) {
  const { m, c, r } = res;
  return [
    `Lincoln-Petersen N = ${num(res.lincoln_petersen)}  (M = ${m}, C = ${c}, R = ${r})`,
    `Chapman N = ${num(res.chapman)}  ${pct(res.level)} CI ${num(res.ci_low)} .. ` +
      `${num(res.ci_high)} (${res.ci_method}, R = ${r})  min known alive ${general(res.mka)}`,
    `Variance = ${num(res.variance)}  SE = ${num(res.se)}`,
  ].join("\n");
}

function schnabelText(res) {
  const lines = [`${"session".padEnd(8)}${"C_t".padStart(6)}${"R_t".padStart(6)}` +
    `${"M_t".padStart(7)}${"C_t x M_t".padStart(11)}`];
  for (const t of res.sessions) {
    lines.push(`${t.session.padEnd(8)}${String(t.caught).padStart(6)}${String(t.recaptured).padStart(6)}` +
      `${general(t.marked).padStart(7)}${general(t.cxm).padStart(11)}`);
  }
  lines.push(`Raw S / R = ${num(res.raw)}  (S = ${general(res.s)}, R = ${res.r})`);
  lines.push(`Schnabel N = ${num(res.schnabel)}  ${pct(res.level)} CI ${num(res.ci_low)} .. ` +
    `${num(res.ci_high)} (${res.ci_method}, R = ${res.r})`);
  lines.push(`Minimum known alive ${general(res.mka)}`);
  return lines.join("\n");
}

const mkaFinding = (mka) =>
  finding("MRC020", "info", `lower limit raised to minimum known alive ${general(mka)}`);

// Print findings on stderr and return exit code 1.
function fail(io, finds) {
  finds.forEach((f) => io.err(findingText(f)));
  return 1;
}

function emit(io, args, text) {
  if (args.out !== undefined) fs.writeFileSync(args.out, text + "\n", "utf8");
  else io.out(text);
}

function cmdPetersen(io, args) {
  checkLevel(args.level);
  const { rows, findings: finds, animals } = loadRows(args);
  if (!hasError(finds) && rows.length < 2) finds.push(...checks.checkRows(rows, 2));
  if (hasError(finds)) return fail(io, finds);
  const win = pickWindow(rows, animals, args.first, args.second);
  finds.push(...checks.checkRows(win, 2));
  const last = win[win.length - 1];
  const m = est.markedAtLarge(win)[win.length - 1];
  if (hasError(finds)) return fail(io, finds);
  const res = est.petersen(m, last.caught, last.recaptured, args.ci, args.level);
  finds.push(...checks.checkRecaptures(last.recaptured));
  if (res.clamped) finds.push(mkaFinding(res.mka));
  res.findings = finds;
  if (args.format === "json") emit(io, args, toJson(res));
  else if (args.format === "csv") {
    const keys = ["m", "c", "r", "lincoln_petersen", "chapman", "variance", "se",
      "ci_low", "ci_high", "ci_method", "level", "mka"];
    emit(io, args, csvText(keys, keys.map((k) => res[k]), csvFloatKeys(res)));
  } else emit(io, args, petersenText(res));
  finds.forEach((f) => io.err(findingText(f)));
  return 0;
}

// ---------- schnabel ----------

function cmdSchnabel(io, args) {
  checkLevel(args.level);
  const { rows, findings: finds } = loadRows(args);
  if (!hasError(finds)) finds.push(...checks.checkRows(rows, 3));
  if (hasError(finds)) return fail(io, finds);
  const res = est.schnabel(rows, args.ci, args.level);
  finds.push(...checks.checkRecaptures(res.r), ...checks.checkTrend(rows));
  if (res.clamped) finds.push(mkaFinding(res.mka));
  res.findings = finds;
  if (args.format === "json") emit(io, args, toJson(res));
  else if (args.format === "csv") {
    const keys = ["s", "r", "schnabel", "raw", "ci_low", "ci_high", "ci_method", "level", "mka"];
    emit(io, args, csvText(keys, keys.map((k) => res[k]), csvFloatKeys(res)));
  } else emit(io, args, schnabelText(res));
  finds.forEach((f) => io.err(findingText(f)));
  return 0;
}

// ---------- check ----------

// Return the findings for one file.
function checkFile(file, kind) {
  const loaded = loadPath(file, kind);
  let finds = loaded.findings;
  const rows = loaded.rows;
  if (!hasError(finds)) finds = finds.concat(checks.checkRows(rows, 2));
  if (!hasError(finds)) {
    finds = finds.concat(checks.checkRecaptures(rows.reduce((acc, r) => acc + r.recaptured, 0)));
    if (rows.length >= 3) finds = finds.concat(checks.checkTrend(rows));
  }
  return finds;
}

function cmdCheck(io, args) {
  const target = args.counts !== undefined ? args.counts : args.history;
  const kind = args.counts !== undefined ? "counts" : "history";
  let jobs = [[target, kind]];
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    const files = fs.readdirSync(target).filter((n) => n.toLowerCase().endsWith(".csv"))
      .map((n) => path.join(target, n)).sort();
    jobs = files.map((p) => [p, capio.sniff(p)]);
  }
  let code = 0;
  for (const [file, k] of jobs) {
    const finds = checkFile(file, k);
    if (jobs.length > 1) io.out(`== ${path.basename(file)}`);
    finds.forEach((f) => io.out(findingText(f)));
    if (finds.length === 0) io.out("no findings");
    if (hasError(finds)) code = 1;
  }
  return code;
}

// ---------- plan ----------

function cmdPlan(io, args) {
  checkLevel(args.level);
  if (args.guess < 1 || !(args.marked >= 1 && args.marked <= args.guess)) {
    throw new UsageError("need --guess >= 1 and 1 <= --marked <= --guess");
  }
  io.out(`Planner: guess N = ${args.guess}, marked M = ${args.marked}, level ${pct(args.level)}`);
  for (const [target, c] of est.plan(args.guess, args.marked, args.level)) {
    io.out(`Within ${general(target * 100)}% of N: second-session catch C = ${c}`);
  }
  return 0;
}

// ---------- demo ----------

// Run petersen and schnabel on the sample files. Print both reports.
function cmdDemo(io) {
  const sources = [
    ["petersen", { counts: path.join(SAMPLES, "petersen.csv") }, cmdPetersen],
    ["schnabel", { counts: path.join(SAMPLES, "schnabel.csv") }, cmdSchnabel],
  ];
  for (const [, source, run] of sources) {
    const args = { ...source, ci: "auto", level: 0.95, format: "text" };
    const code = run(io, args);
    if (code !== 0) return code;
  }
  return 0;
}

const RUNNERS = { petersen: cmdPetersen, schnabel: cmdSchnabel, check: cmdCheck, plan: cmdPlan, demo: cmdDemo };

// Run the tool. io = { out(line), err(line) }. Return the exit code.
function main(argv, io) {
  if (argv.length === 0) {
    io.err(USAGE);
    io.err("error: a command is required");
    return 2;
  }
  if (argv[0] === "-h" || argv[0] === "--help") {
    io.out(USAGE);
    return 0;
  }
  try {
    if (!(argv[0] in COMMANDS)) throw new UsageError(`invalid command: '${argv[0]}'`);
    if (argv.includes("-h") || argv.includes("--help")) {
      io.out(USAGE);
      return 0;
    }
    return RUNNERS[argv[0]](io, parseOptions(argv[0], argv.slice(1)));
  } catch (err) {
    if (err instanceof UsageError || err instanceof capio.InputError) {
      io.err(`error: ${err.message}`);
      return 2;
    }
    if (err && typeof err.code === "string" && /^E[A-Z]+$/.test(err.code)) {
      io.err(`error: ${err.message}`);
      return 2;
    }
    throw err;
  }
}

module.exports = { main, UsageError };
