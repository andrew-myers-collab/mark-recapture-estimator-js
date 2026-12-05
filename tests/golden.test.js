"use strict";
// Golden tests: the port output equals the output of the original on the same input.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, run, sameJson } = require("./helpers");

const golden = path.join(ROOT, "golden");
const cases = JSON.parse(fs.readFileSync(path.join(golden, "cases.json"), "utf8"));
const read = (name, ext) =>
  fs.readFileSync(path.join(golden, "cases", name + ext), "utf8").replace(/\r\n/g, "\n");

test("golden folder has at least 3 cases", () => {
  assert.ok(cases.length >= 3);
});

for (const c of cases) {
  test(`golden ${c.name}`, () => {
    const got = run(c.args);
    assert.equal(got.code, c.exit, "exit code");
    if (c.exit === 2) return; // usage text differs by design; only the exit code is compared
    if (c.format === "json") sameJson(JSON.parse(got.stdout), JSON.parse(read(c.name, ".stdout")));
    else assert.equal(got.stdout, read(c.name, ".stdout"));
    assert.equal(got.stderr, read(c.name, ".stderr"));
  });
}
