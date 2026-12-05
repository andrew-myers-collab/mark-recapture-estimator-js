# Golden files

Each case in `cases.json` is one run of the original tool (`mark-recapture-estimator`, Python) on its
synthetic sample data. The input files are in `../samples/` (copied from the original). For each case,
`cases/<name>.stdout` and `cases/<name>.stderr` hold the output of the original, and `cases.json` holds the
arguments and the exit code. Paths in the arguments are relative to the repository root.

- Clean cases: `petersen_*`, `schnabel_*`, `check_*_clean`, `plan_*`.
- Planted defects: `defect_*` and `check_defects_folder` (samples in `samples/defects/`).
- Edge cases: R = 0, R < 7, history windows, clamped limits, usage errors (`usage_*`).

The tests compare text and CSV output as exact text. They compare JSON output as parsed values, with
numbers equal within a relative tolerance of 1e-9. For usage errors (exit code 2) only the exit code is compared.
