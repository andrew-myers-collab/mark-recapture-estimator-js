# mark-recapture-estimator-js

[![ci](https://github.com/andrew-myers-collab/mark-recapture-estimator-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/mark-recapture-estimator-js/actions/workflows/ci.yml)

Field crews often compute closed-population estimates by hand or in ad hoc spreadsheets, and the small-sample bias and the confidence limits are easy to get wrong. This tool reads capture records, computes Lincoln-Petersen, Chapman, and Schnabel estimates with stated confidence limits, and checks the data for errors that make an estimate invalid. It is a JavaScript (Node) port of the Python tool `mark-recapture-estimator`, with the same rules, rounding, rule IDs, and exit codes. No npm dependency.

## Quick start

```
node bin/cli.js demo
node bin/cli.js petersen --counts samples/petersen.csv
node bin/cli.js schnabel --counts samples/schnabel.csv --format json
node bin/cli.js check --history samples/history.csv
node bin/cli.js plan --guess 500 --marked 100
node --test
```

Commands: `petersen`, `schnabel`, `check`, `plan`, `demo`. Common options: `--ci auto|poisson|normal`, `--level 0.95`, `--format text|csv|json`, `--out FILE`. `petersen` also takes `--first S` and `--second S` (default `S1` and `S2`). Sessions between the two count as marking sessions. Sessions outside the window are ignored.
Exit codes: 0 no error finding, 1 an error finding fired, 2 usage or file error. Findings go to stderr for estimate commands and to stdout for `check`. `check` also accepts a folder and checks every CSV in it.

## Input files

Counts CSV, one row per session in time order: `session,caught,recaptured,released_marked`. `released_marked` is optional and defaults to `caught`.
History CSV, one row per animal: `animal_id,history,removed`. `history` is a 0/1 string with one character per session. `removed` is empty or the 1-based session in which the animal died or was kept.

## Formulas

M = marked animals at large at the second session, C = second-session catch, R = marked animals in C. For Schnabel: C_t, R_t, M_t (marked at large before session t), S = sum of C_t x M_t, R = sum of R_t.

| Item | Formula |
|---|---|
| M_t | M_1 = 0; M_(t+1) = M_t + released_t - R_t. Removed animals do not count after removal. |
| Lincoln-Petersen | N = M x C / R (n/a when R = 0) |
| Chapman (1951) | N = (M + 1)(C + 1) / (R + 1) - 1 |
| Seber variance | (M + 1)(C + 1)(M - R)(C - R) / ((R + 1)^2 (R + 2)); SE = sqrt(variance) |
| Schnabel, "+1" form | N = S / (R + 1); raw form S / R (n/a when R = 0) |
| Exact Poisson limits on r | lower L = 0 if r = 0, else lambda with P(X >= r) = a/2; upper U = lambda with P(X <= r) = a/2; bisection, tolerance 1e-9 |
| Chapman limits, Poisson | low = (M+1)(C+1)/(U+1) - 1; high = (M+1)(C+1)/(L+1) - 1 |
| Chapman limits, normal | N -/+ z x SE |
| Schnabel limits, Poisson | low = S/(U+1); high = S/(L+1) |
| Schnabel limits, normal | R_lo, R_hi = R -/+ z sqrt(R); low = S/(R_hi+1); high = S/(R_lo+1) |
| Minimum known alive | distinct marked animals seen (Petersen: M + C - R). A lower limit below it is raised to it. Upper limits are never capped. |
| Planner | for C = 1, 2, ...: R_exp = M x C / N; stop at the first C where the Chapman normal half-width / N is within the target |

Use Chapman, not Lincoln-Petersen, for two sessions: Lincoln-Petersen is biased high when R is small. Use Schnabel for three or more sessions.

`--ci auto` uses exact Poisson limits on the recapture count when R < 50 and the normal approximation when R >= 50. The normal quantile z is rounded to three places (1.960 at 95%), as in the original.

## Checks

| ID | Severity | Meaning |
|---|---|---|
| MRC001 | error | R > C, or R > M (more recaptures than marked animals at large) |
| MRC002 | error | negative or non-integer count, or a missing column |
| MRC003 | error | fewer than 2 sessions (petersen) or 3 sessions (schnabel) |
| MRC004 | warning | R = 0; the Petersen estimate and the upper limit are n/a |
| MRC005 | warning | R < 7; Chapman bias is not negligible (Robson-Regier rule of thumb) |
| MRC006 | error | history length differs between rows, or a character other than 0/1 |
| MRC007 | error | duplicate `animal_id` |
| MRC008 | error | animal seen after its `removed` session |
| MRC009 | warning | released_marked > caught |
| MRC010 | info | Schnabel per-session estimates trend by more than 50% (closure doubt; a hint only) |
| MRC020 | info | lower limit raised to minimum known alive |

For `check`, MRC004 and MRC005 use the total R over all sessions.

## Sample output

```
$ node bin/cli.js demo
Lincoln-Petersen N = 480.0  (M = 120, C = 100, R = 25)
Chapman N = 469.0  95% CI 321.4 .. 710.4 (poisson, R = 25)  min known alive 195
Variance = 4770.7  SE = 69.1
session    C_t   R_t    M_t  C_t x M_t
S1          40     0      0          0
S2          45     6     40       1800
S3          50    12     79       3950
S4          42    14    117       4914
S5          48    20    145       6960
Raw S / R = 338.9  (S = 17624, R = 52)
Schnabel N = 332.5  95% CI 262.5 .. 453.5 (normal, R = 52)
Minimum known alive 173
```

## Assumptions you must meet

- The population is closed: no births, deaths, immigration, or emigration between sessions.
- Marks are not lost and are read correctly.
- Every animal has the same chance of capture in each session.
- Marking does not change an animal's behavior or survival.

The tool cannot test most of these. MRC010 only hints at a closure problem.

## Design notes

- Plain CommonJS modules, Node standard library only. `src/stats.js` holds the normal quantile and the Poisson limits, `src/estimate.js` the estimators and the planner, `src/checks.js` the rules, `src/io.js` and `src/history.js` the input, `src/cli.js` the commands.
- JavaScript has no `lgamma` and no normal inverse CDF. The port sums log factorials directly and finds the normal quantile by bisection on a power-series CDF. Both are accurate far beyond the one-decimal print.
- `src/format.js` reproduces the number formats of the original (one decimal with round-half-even on exact ties, six-digit general format, Python-style quoted text in messages).
- The "+1" Schnabel form is the default; the raw form is printed beside it. Numbers stay floating point inside; one decimal is used only when printing. JSON keeps full precision.
- Tests: `node --test` runs golden tests (output of the original on the sample data, see `golden/README.md`), rule tests, and input tests.

## Differences from the original

- New command `demo`: it runs `petersen` and `schnabel` on the files in `samples/` and prints the two text reports. The original has no demo command.
- Not ported: `tools/gen_samples.py` (the sample generator). The sample files are copied from the original.
- Python prints JSON floats with a trailing `.0` (`480.0`); JavaScript prints `480`. The values are equal. The key order is the same.
- Usage errors: the exit code is 2 as in the original, but the error text of Python `argparse` is replaced by a short message and a usage summary. The port does not accept abbreviated option names.
- The text of file errors on stderr differs from Python (`error: cannot read '<file>': ENOENT`). The exit code is the same.
- Python `float` and `int` text forms that JavaScript lacks (for example `1_0`) are not accepted in `--level`, `--guess`, and `--marked`.

## Limits

No open-population models (Jolly-Seber), no Schumacher-Eschmeyer regression, no heterogeneity models, no Bayesian methods, no spatial models, no plots, no t limits. For history files with `--first` and `--second`, an animal marked before the window counts as unmarked inside it. The planning and estimate output is an aid for field analysis and does not replace review by a qualified biologist or statistician.

## References

- Chapman, D. G. (1951). Some properties of the hypergeometric distribution with applications to zoological sample censuses. Univ. California Publ. Statistics 1:131-160.
- Seber, G. A. F. (1982). The Estimation of Animal Abundance and Related Parameters, 2nd ed. Griffin. Variance first given in Seber, Biometrika 1970.
- Schnabel, Z. E. (1938). The estimation of the total fish population of a lake. American Mathematical Monthly 45:348-352.
- Krebs, C. J. Ecological Methodology, chapter 2 (author's online revision, 2021, zoology.ubc.ca).
- Robson, D. S. and Regier, H. A. (1964). Sample size in Petersen mark-recapture experiments. Trans. American Fisheries Society 93:215-226.

All data is synthetic.

## License

MIT, see `LICENSE`.
