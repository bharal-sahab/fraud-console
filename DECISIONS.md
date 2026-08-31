# Decisions

Where the brief was silent or in conflict, the choice and one-sentence rationale.

## Phase 0

- **Tailwind 3.4, not v4.** Phase 0's heading says "Tailwind v4"; §4 pins `tailwindcss@3.4.x` and forbids substituting the stack. §4 is the binding constraint because mixing v3 config with v4 is the stated failure mode of this build.
- **Scaffold via temp subdirectory.** `create-next-app` refuses a non-empty root (this repo already has `BRIEF.md` and `.cursor/`). Scaffold into `scaffold-tmp/` (not `_scaffold/` — npm rejects leading-underscore package names) and move contents up, leaving those two intact.
- **Static export enabled now.** `output: 'export'` in Phase 0 so the app is a static site from the first build, matching the no-backend constraint rather than bolting export on at deploy time.
- **Vitest over a later-added runner.** The stack table names Vitest; a single AppShell render test makes `npm run test` a real gate instead of an empty script.
- **Prettier defaults: single quotes, trailing commas, 100-wide.** Brief names Prettier but not options; this is the least surprising TS/React baseline and avoids bikeshedding later diffs.
- **Dark class on `<html>` from first paint.** §9.2 defaults to dark; setting the class in `layout.tsx` avoids a light flash that a `localStorage` theme toggle would cause (and we are not building a theme toggle this phase).
- **Zone labels, no placeholder metrics.** An empty shell with labelled regions is the Phase 0 deliverable; putting dummy dollar figures in the UI would violate the "no mock data in the UI layer" constraint.
- **Light palette invented from the dark tokens.** §9.2 specifies only dark; light uses cool graphite greys (`#F4F6F8` ground, `#1A1F27` text) rather than cream, which the brief explicitly forbids as a generated-looking default.
- **Supporting packages not named in §4.** `postcss` and `autoprefixer` are required by Tailwind 3; `jsdom` is required by Vitest for React; `eslint-config-prettier` turns off ESLint rules that would fight Prettier so the zero-warning lint gate is real. None of these change the architecture.
- **React 19 via Next.js 15.5.** create-next-app@15 installed `next@15.5.23` / `react@19.1.0`; the brief pins Next 15, not a React major, so we keep the generator's pairing.
- **Vitest 4 needs an explicit oxc JSX runtime.** npm installed Vitest 4.1, which transforms with oxc rather than esbuild; `esbuild.jsx` is ignored, so tests set `oxc.jsx.runtime: 'automatic'` instead of adding `@vitejs/plugin-react`.
- **Vitest config is `.mts`.** Vitest 4 warned that `vitest.config.ts` was loaded as CJS despite ESM syntax; renaming removes the warning so the zero-warning gate is literal.
- **Implementer subagent aborted on launch.** Phase 0 shell, tokens, and the AppShell test were written by the orchestrator (Grok 4.6) after the Composer 2.5 Task invocation failed to start; the split is restored from Phase 1.

## Phase 1

- **Python 3.10, not 3.11.** The brief names 3.11; this machine has 3.10.13 and no `uv`. A `.venv` + pinned `requirements.txt` is the brief’s fallback, and 3.10 runs the same sklearn we need.
- **Score window is 250k rows; 90 days is the world.** §6.2 says 250k across 90 days; §5 says aggregates cover 250k. The last 20 days are sized to 250k and are what we score and serve; the first 70 days are extra history at the same rate so the temporal split and trailing features are real.
- **Atomic segments default to channel × amount band (6 cells).** Eighty-four cells (channel × amount × MCC × tenure) overfit 875 fraud events in-sample. A second 6-cell grain, channel × MCC risk tier (high = gambling/digital_goods, medium = electronics/travel, low = grocery/fuel/other), was measured on the same locked scores with the same min-support-30 / train-fit / serve-measured rule. Amount band unlocked **$3,209.55 (0.71% of net)**; MCC tier unlocked **$2,358.43 (0.52% of net)**. Amount band stays the default. Dummy `mccGroup=other` / `tenureBand=established` keep the Zod segment shape so the engine and UI do not change.
- **Feature overlap applies to every fraud row.** Iteration 2 used to mix only a random slice; the unmixed remainder kept the iteration-1 signature and sat as a 76% fraud clique at the top of the score range. Every fraud row is now mixed toward a genuine donor on the signature features, and fraud tactics are heterogeneous so they do not share one linear ray.
- **No global prefix-array copy.** A global threshold is the sum of per-segment O(log n) lookups, which is the O(S log n) the brief asked for and keeps the artifact under 12MB.
- **Prefix arrays are length n, inclusive.** `cumFraudCount[i]` is fraud in `scores[0]..=scores[i]` after sorting by score descending, so a binary search for the last `score >= t` is a single index lookup.
- **Contributions use scaler-aware β.** Sklearn coefficients are on standardised features; stored contribution is `coef_j / std_j * (x_ij - mean_j)` so it matches the brief’s `β_j × (x_ij − x̄_j)` on the raw scale.
- **Commit the generated artifact.** Vercel cannot run Python; the static export needs `public/data/dataset.json` in the repo.
- **Zod lives in `lib/data/schema.ts`, not in `scripts/`.** The JSON contract is a data-modelling decision; the Python pipeline must emit that shape. `npm run data:build` runs the schema test after emit.
- **Calibration searches a locked candidate list at seed=42**, not a 1-D difficulty scalar. Overlap-on-all-fraud made AUC and top-band precision move in opposite directions along a single difficulty axis, so the loop tries a short list of `(label_noise, feature_overlap, signal_strength)` triples and stops at the first set that clears AUC, precision, confrontation, and score-cliff gates.
- **Label noise preserves the 0.35% base rate.** Fraud/genuine flips are symmetric inside the score window rather than a fraction of all rows, so the rate gate does not fight the AUC gate.
- **Pin `zod@3.24.2`.** The stack names Zod but not a major; v3 is the contract `schema.ts` is written against.
- **CNP 6.59× vs the 4× brief target is an accepted deviation.** Strengthening channel / MCC / hour logits was required to keep AUC in [0.88, 0.94] after overlapping every fraud row; the served rates are 0.69% CNP / 0.10% CP.
- **Integer `risk_score` in [0, 999].** Train-fitted clipped log-odds now clears the §6.4 spread checks (981 occupied, IQR 214, max share 0.32%). AUC is 0.8944 on probability; prefix arrays store the integer score.
- **Calibration knobs locked at seed=42 after the overlap-all regen:** `label_noise=0.02`, `feature_overlap=0.36`, `signal_strength=1.00`. `--skip-calibration` replays these; do not rediscover.
- **Min-support 30 training-window fraud.** A segment below that falls back to the global threshold. On this artifact all six cells meet support (train fraud 84–1115).
- **Out-of-sample unlock is the number that matters.** Segment cuts are fit on train and scored on the serving window.
  - channel × amount band: **$3,209.55 (0.71% of net)** — default. Train fraud per cell: CNP high 439 / low 993 / mid 1,115; CP high 84 / low 207 / mid 224. All six ≥ 30, no fallback.
  - channel × MCC risk tier: **$2,358.43 (0.52% of net)**. Train fraud per cell: CNP high 1,387 / low 900 / medium 260; CP high 289 / low 190 / medium 36. All six ≥ 30, no fallback. Train MCC rates match the specified high tier (gambling 1.11%, digital_goods 1.14%) vs the rest (~0.17–0.20%); medium vs low are close on this artifact.
  Both are under 1% of net value; neither is a material win. The in-sample F5 callout still uses the untouched engine.

## Phase 2

- **No-controls is a dedicated evaluate-all-approve path**, not an illegal threshold of 1000. Thresholds are closed on [0,999]; approve-everything is a separate baseline function.
- **Value-optimal sweep uses a single cut** (`review = decline = t`) so it is comparable to the naive-500 strawman. A two-threshold optimum is a later search, not this baseline.
- **Confrontation is `+Infinity` when fraud declined is 0 and genuine declined is >0**, and `0` when both are 0 — division by zero would otherwise NaN the UI.
- **`@vitest/coverage-v8`** is added so the >90% statements gate is a measured number, not a guess. The stack names Vitest; the coverage plugin is how Vitest measures.

## Phase 3

- **Response curve is a single-cut sweep computed once at load.** Slider ticks run `evaluatePolicy` once and move a marker; recomputing 1,000 points per drag would be the thing that misses 16ms, not the prefix sums.
- **F3 geometry is a pure function** (`waterfallBarGeometry`) with the brief’s `yScale(max)` / `abs(yScale(before)-yScale(after))` rule, tested without SVG.
- **New packages:** `zustand`, `@visx/scale|shape|axis|group`, `@radix-ui/react-slider`, `@radix-ui/react-tooltip` — all named in the stack table. No extra colour or chart libraries.
- **Abandonment bar is the residual that closes the walk.** The four named floating steps (fraud avoided, false decline, step-up ops, abandonment) do not otherwise sum to `netValue`, because step-up interchange and mixed outcomes sit outside ops+abandonment magnitudes. The last floating bar is back-solved so the running total equals `current.netValue` without assigning the final absolute bar. The label stays "Abandonment cost" to match F3’s construction.
- **Slider drag User Timing, measured, not inferred.** Chromium 1440×900, 250k artifact loaded, F3/F4 mounted (`svgCount=70`), Decline-above thumb dragged via CDP. User Timing `policy-update` (mark before `evaluatePolicy`, measure after React `useLayoutEffect` commit). Two consecutive runs with F3/F4 live: **p50=2.9ms / 2.8ms, p95=9.9ms / 10.1ms, max=10.0ms / 10.5ms, n=36**. Gate is <16ms.
- **Response-curve paths are a memoized static layer.** The 1,000-point series and axes do not rebuild on slider ticks; only the current-policy marker moves. Without that split, drag ticks reached 16.1ms.
- **Metric labels stay sentence case.** §9.3 reserves 11px uppercase + 0.08em tracking for one eyebrow per panel; F1/F2 field labels are 12px sentence case.
- **Full-frame slider drag (Performance panel cadence), measured.** Chromium 1440×900, 250k artifact, F3/F4 mounted, hard Decline-above drag (80 pointer moves, no 16ms pacing). rAF-to-rAF intervals (includes React commit + chart paint): **n=91, p50=8.3ms, p95=9.3ms, max=15.9ms**. Frames >16.67ms: **0**. Chrome trace `DroppedFrame` events in the recording window: **1**. `DrawFrame`=74, `BeginMainThreadFrame`=92.

## Phase 5

- **Reason codes never show model internals.** Copy interpolates human facts from the row; signed impact is ▲ raised / ▼ lowered risk, not a contribution magnitude or coefficient.
- **F7 resolves the live 6-cell grain** `{channel}:{amountBand}`. That matches the serving artifact; a 4-part MCC×tenure id would not hit current overrides.
- **Assumptions live in the store.** Editing a constant rebuilds precomputed baselines, the response curve, and segment-optimal cuts, then re-evaluates. Slider ticks stay one `evaluatePolicy`.
- **F9 is genuine declines only** (`is_fraud === 0` and current policy `DECLINE`), capped at 25 rows in the rail, with amount / merchant category / human tenure.
- **Approve-all for the F9 empty-state test** uses review=decline=999 because `decide` has no dedicated approve-everything path on a threshold of 1000.
- **ID search is case-insensitive substring.** Exact-only match would reject a pasted prefix; the leakage gate still uses full IDs.

- **Per-segment optimum is a single cut**, same as the global value-optimal baseline. A two-threshold grid per segment is a later search.
- **Unlock vs best global** is `segment-optimal policy netValue − evaluateValueOptimal netValue`, computed in the engine at load, never hardcoded in the UI.
- **On the Phase-4 artifact that delta was $1,981.26**, mostly from `card_not_present:high:grocery:established`. That figure is obsolete after the 6-segment regen; measure unlock out-of-sample (see Phase 1).
- **Scenarios persist policy, not metrics.** Compare re-runs `evaluatePolicy`. Compare UI is a header dropdown so the three-zone shell stays intact.
- **Store updates must write mode and overrides**, not only the evaluation snapshot — otherwise Apply segment-optimal would evaluate a segmented policy while the table stayed in uniform.

## Phase 6

- **F9 population count is `current.falseDeclineCount` from the same `evaluatePolicy` snapshot as the headline strip**, not the 5,000-row sample length. The sample is fraud-oversampled; prefix arrays are the 250k window.
- **F9 caption has no tilde.** Exact match with the headline is the gate; approximating 880 as ~880 would hide a wiring bug.
- **Playwright skipped.** BRIEF §4 allows skipping if install would stall; the Phase 6 gate is a measured Lighthouse accessibility score on the deployed URL.
- **Orchestrator implemented the a11y pass.** Lighthouse and deploy need a tight measure-fix loop; Composer is not in that loop.
- **Unused left-rail Segments slot removed.** F5 lives in the workspace; a dashed placeholder that never fills is an empty state, not a control.
- **Metric cards are buttons.** Radix tooltips only open on hover unless the trigger is focusable; keyboard users need the definitions too.
- **Approve/decline text tokens lightened for WCAG AA on the dark surface.** Brief hex `#3E8E7E` / `#C0504A` measured 4.23:1 and 3.53:1 against `#1A1F27`; dark-theme values are now `#46A090` / `#E0726C`. Hues and light-theme tokens are unchanged. Step-up already cleared 4.5:1.
- **Anonymous Vercel deploy.** No CLI credentials on this machine; `vercel deploy --temporary` published `https://temporary-express-copper-d0b6hll.vercel.app`. It is a public production URL that expires unless claimed.
