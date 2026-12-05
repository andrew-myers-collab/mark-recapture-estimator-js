#!/usr/bin/env node
"use strict";
const { main } = require("../src/cli");

const io = {
  out: (line) => process.stdout.write(line + "\n"),
  err: (line) => process.stderr.write(line + "\n"),
};
process.exitCode = main(process.argv.slice(2), io);
