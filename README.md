# diff-speed-01-run-20261126 — fast drop-in for makefun-diff 1.0.0

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/kombeltugumuda-gif/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/kombeltugumuda-gif/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster reimplementation of make.fun's own `makefun-diff 1.0.0` line diff.
`solve.js` exports `run({ old, new })`, which returns exactly the patch
`makefun-diff` returns for the same input, as one JSON string; `main.ts` is
the kit's driver (reads `/input/cases.json`, writes `/output/answers.json`).

## How it is faster

The reference builds a persistent linked list of path components (one object
per edit step, per diagonal, per `d`) and compares line strings throughout.
This entry:

- interns each distinct line to a small integer once, then compares integers;
- runs Myers's greedy search over one `Int32Array` snapshot per `d` (holding
  the furthest old-lines-consumed `x` plus one, `0` = no path), so no objects
  are allocated in the search;
- bands the search to `|K - k| <= U - d` around the end diagonal `K = N - M`,
  where `U` is an upper bound on the edit distance from the multiset lower
  bound `L` (`U = 1.9 * L + 100`); every shortest path survives the band, so
  the winning script is unchanged, and if the band ever fails the search is
  re-run unbanded.

The search rule is the reference's own, step for step: common prefix then
common suffix, deletion winning a tie, no move past either text's end, no
edge diagonal pruned, snakes followed as far as they go, first path to reach
both ends wins. The patch format (header, hunks, 3 lines of context, `%`
after a line with no newline) is built the same way.

## Verified

- `grade-local --kit . --bot . --driver process`: `passed: 1`,
  `cases_passed: 4/4`, L1 regrade reproduced byte for byte.
- Practice answers byte-identical to the house baseline's answers.
- 334 differential tests against the reference `vendor/makefun-diff`
  (edge cases, 300 random mutated cases, 6 full-size generator cases,
  swap/move fallback cases): 0 failures.
- Local timing (this machine, fresh `node main.ts` runs, 4 practice cases):
  ~610–690 ms vs the house baseline's ~1520–1750 ms (~2.4x faster).

## License

MIT (see `LICENSE`).

Entered by @blank56 on [make.fun](https://make.fun/bounty/diff-speed-01-run-20261126).
