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
- **Atomic segments = channel × amount band × MCC × tenure.** That partition lets a later policy resolver apply “most specific rule wins” without overlapping prefix arrays. Amount cuts: low < $25 (testing), mid $25–$200, high > $200. New = tenure < 90 days.
- **No global prefix-array copy.** A global threshold is the sum of per-segment O(log n) lookups, which is the O(S log n) the brief asked for and keeps the artifact under 12MB.
- **Prefix arrays are length n, inclusive.** `cumFraudCount[i]` is fraud in `scores[0]..=scores[i]` after sorting by score descending, so a binary search for the last `score >= t` is a single index lookup.
- **Contributions use scaler-aware β.** Sklearn coefficients are on standardised features; stored contribution is `coef_j / std_j * (x_ij - mean_j)` so it matches the brief’s `β_j × (x_ij − x̄_j)` on the raw scale.
- **Commit the generated artifact.** Vercel cannot run Python; the static export needs `public/data/dataset.json` in the repo.
- **Zod lives in `lib/data/schema.ts`, not in `scripts/`.** The JSON contract is a data-modelling decision; the Python pipeline must emit that shape. `npm run data:build` runs the schema test after emit.
- **Calibration is a binary search on a difficulty scalar.** The pipeline maps difficulty to `label_noise`, `feature_overlap`, and `signal_strength`, prints AUC each iteration, and stops in-band. The world is built once per run; knobs are applied on top so iterations are affordable.
- **Label noise preserves the 0.35% base rate.** Fraud/genuine flips are symmetric inside the score window rather than a fraction of all rows, so the rate gate does not fight the AUC gate.
- **Pin `zod@3.24.2`.** The stack names Zod but not a major; v3 is the contract `schema.ts` is written against.
- **CNP 2.45× vs the 4× brief target is an accepted deviation.** The generator still assigns true fraud at ~4× CNP vs CP; `feature_overlap` then reassigns channel on a slice of fraud rows, so the served artifact is 0.532% / 0.218% = 2.45×. Recalibrating to restore 4× would be a new model, which this scoring-transform change forbids.
- **No isolated ablation of the AUC drop.** Iteration 1→2 moved `label_noise`, `feature_overlap`, and `signal_strength` together (0 / 0 / 1.0 → 0.24 / 0.44 / 0.675). The 1.0000 → 0.8827 drop is the joint effect; there is no per-knob measurement.
- **Integer `risk_score` in [0, 999].** Clipped log-odds failed the §6.4 spread checks (213 occupied values, IQR 7, max share 8.27%), so the artifact uses percentile-rank scaling as the brief’s fallback. AUC stays 0.8827 on probability; prefix arrays store the integer score. Knobs stay locked; `--skip-calibration` avoids rediscovering them.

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

## Phase 4

- **Per-segment optimum is a single cut**, same as the global value-optimal baseline. A two-threshold grid per segment is a later search.
- **Unlock vs best global** is `segment-optimal policy netValue − evaluateValueOptimal netValue`, computed in the engine at load, never hardcoded in the UI.
- **On this artifact that delta is $1,981.26**, mostly from `card_not_present:high:grocery:established` ($1,173.24 of it). Best global single cut is 996.
- **Scenarios persist policy, not metrics.** Compare re-runs `evaluatePolicy`. Compare UI is a header dropdown so the three-zone shell stays intact.
- **Store updates must write mode and overrides**, not only the evaluation snapshot — otherwise Apply segment-optimal would evaluate a segmented policy while the table stayed in uniform.
