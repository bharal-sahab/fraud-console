# Plan

## Phase 0 — Scaffold

File-level plan. Judgement stays here; Composer executes against this spec.

### Decisions already made (see `DECISIONS.md`)

- Pin **Tailwind CSS 3.4.x**, not v4, despite the Phase 0 heading. §4 is the binding stack table.
- Scaffold with `create-next-app` into a temp subdirectory, then move contents up so `BRIEF.md` and `.cursor/` survive.
- `output: 'export'` from day one so later deploy is a config, not a rewrite.
- Vitest (not Jest). One real shell-render test so `npm run test` is a real command, not a stub.

### Scaffold

- `npx create-next-app@15` with App Router, TypeScript, ESLint, npm. No src dir. Import alias `@/*`.
- Do **not** take create-next-app's Tailwind (it may be v4). Install `tailwindcss@3.4.x`, `postcss`, `autoprefixer` by hand and generate `tailwind.config.ts` + `postcss.config.mjs`.
- After move: delete create-next-app boilerplate (`app/page.tsx` default, `public/*.svg`, default README) and replace with this product's files.

### Config files

| File                   | Purpose                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsconfig.json`        | `strict: true`, `noUncheckedIndexedAccess: true`. Keep `@/*` alias.                                                                                                          |
| `next.config.ts`       | `output: 'export'`, `images.unoptimized: true` (required for static export).                                                                                                 |
| `tailwind.config.ts`   | v3 content globs; map semantic colours to CSS variables. Dark as default class strategy.                                                                                     |
| `postcss.config.mjs`   | `tailwindcss` + `autoprefixer`.                                                                                                                                              |
| `eslint.config.mjs`    | Flat config from create-next-app; zero warnings required.                                                                                                                    |
| `.prettierrc`          | Single quotes? No — match Next/TS community: double quotes off, keep Prettier defaults except `semi: true`, `singleQuote: true`, `trailingComma: "all"`, `printWidth: 100`.  |
| `vitest.config.ts`     | `environment: 'jsdom'`, alias `@` → root, include `**/*.{test,spec}.{ts,tsx}`.                                                                                               |
| `package.json` scripts | `dev`, `build`, `start` (or omit start under static export — keep `next start` only if it still works; prefer `dev` + `build`). Add `lint`, `test` (`vitest run`), `format`. |

### App shell

| File                                  | Purpose                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/globals.css`                     | CSS custom properties for every token in §9.2, light + dark. Default `:root` is dark. `@tailwind base/components/utilities`. IBM Plex applied via `next/font` in layout, not via CSS import. `font-variant-numeric: tabular-nums` on a `.font-mono` / numeric utility.                                                                                       |
| `app/layout.tsx`                      | `IBM_Plex_Sans` + `IBM_Plex_Mono` from `next/font/google`. `html` class `dark`. Metadata title: "Fraud Decisioning Console".                                                                                                                                                                                                                                 |
| `app/page.tsx`                        | Renders `AppShell` only. No mock metrics, no hardcoded numbers.                                                                                                                                                                                                                                                                                              |
| `components/layout/AppShell.tsx`      | Empty three-zone layout matching §9.5: top bar, left rail (policy controls), centre stack (headlines / money bridge / response curve / segment table), right rail (inspector / declined sample). Zone labels only — sentence case, one eyebrow per panel at 11px / 0.08em tracking. Min width 1280px; stack below that. No charts, no sliders, no fake data. |
| `components/layout/AppShell.test.tsx` | Renders three complementary landmarks / labelled regions so the test asserts the shell exists.                                                                                                                                                                                                                                                               |

### Directory structure (empty dirs with `.gitkeep` where needed)

Create the tree from §13 so later phases have a home. Do **not** add stub `.ts` modules (no empty `lib/engine/assumptions.ts`). Directories only:

```
docs/adr/
docs/screenshots/
scripts/sources/
public/data/
lib/engine/__tests__/
lib/data/
lib/explain/
lib/format/
store/
components/controls/
components/metrics/
components/charts/
components/tables/
```

### Root docs this phase

- `DECISIONS.md` — started; Phase 0 decisions logged.
- `OUT_OF_SCOPE.md` — §14 items, so we have a place to park later temptations.
- `README.md` — one paragraph: what the tool is and what decision it supports. Installation comes in Phase 7; do not write a tutorial.

### Gate

```
npm run dev     # serves the three-zone shell
npm run lint    # zero warnings
npm run test    # zero failures
```

Do not start Phase 1.

---

## Phase 1 — Data pipeline

Judgement is in this spec and `DECISIONS.md`. `data-pipeline` (Composer 2.5) owns everything under `scripts/` and `docs/model_card.md`. The Zod contract in `lib/data/` is the orchestrator’s data model — do not change keys without updating both sides.

### Files

| File | Owner | Purpose |
| --- | --- | --- |
| `scripts/requirements.txt` | data-pipeline | Pin `pandas`, `numpy`, `scikit-learn`, `pyarrow`. No extras. |
| `scripts/sources/synthetic.py` | data-pipeline | Seeded generator. Implements `TransactionSource`. |
| `scripts/sources/ulb.py` | data-pipeline | Reads `data/raw/creditcard.csv` into the canonical schema. |
| `scripts/prepare_data.py` | data-pipeline | CLI, feature engineering, split, train, calibrate, score, contributions, prefix sums, emit, size check. |
| `docs/model_card.md` | data-pipeline | AUC, PR-AUC, base rate, coefficients, confusion at 0.5. Written from the **final** model, not a calibration probe. |
| `lib/data/schema.ts` | orchestrator | Zod schema. Source of truth for artifact shape. |
| `lib/data/schema.test.ts` | orchestrator | Loads `public/data/dataset.json` and `safeParse`s. Fails loud on mismatch. |
| `package.json` `data:build` | orchestrator | venv + pip + `prepare_data.py --seed=42 --source=auto` + schema test. |

### CLI

```
python scripts/prepare_data.py --seed=42 --source=synthetic|ulb|auto
```

`--source=auto` (default): use ULB if `data/raw/creditcard.csv` exists, else synthetic. Print `SOURCE active=<synthetic|ulb>` before doing work.

`--source=ulb` with no file: exit non-zero with a message telling the operator to drop `creditcard.csv` into `data/raw/`. Do not download it.

### Generator (synthetic)

- Seeded. Same seed + same knobs ⇒ byte-identical artifact.
- Time span: 90 days. **The last 20 days (the score/serve window) contain 250,000 transactions.** The first 70 days are additional history at the same arrival rate, used only to train and to compute trailing features. This is the resolution of §6.2 vs §5’s “aggregates = 250,000”.
- Score-window fraud rate: 0.35% ± 0.05pp (875 ± ~125 fraud rows). Target 875.
- CNP fraud rate ≈ 4× CP fraud rate.
- Amounts: lognormal, median ≈ $42, p99 ≈ $1,800.
- Fraud amounts: bimodal — card-testing $1–$15 and a high-value cash-out cluster.
- Fraud denser (not exclusive) in gambling/digital_goods, night hours (0–5), new accounts (`account_tenure_days < 90`).
- Canonical columns exactly as BRIEF §6.3. Trailing features (`amount_vs_p90`, `txn_velocity_1h`, `distinct_mcc_24h`, `is_new_merchant`) use **only prior rows** for that card.
- Vectorise. No Python `groupby.apply` over 1M rows.

### Model

- Features (names are user-facing, used as reason-code keys): `amount`, `amount_vs_p90`, `txn_velocity_1h`, `distinct_mcc_24h`, `is_new_merchant`, `is_cross_border`, `is_card_not_present`, `hour_of_day`, `account_tenure_days`, and MCC dummies `mcc_<group>` for each group except `other` as the reference.
- `StandardScaler` fit on **train only**. `LogisticRegression(class_weight="balanced", max_iter=2000)`. No other tuning.
- Train = first 70 days. Score = last 20 days. AUC / PR-AUC / confusion at 0.5 are holdout-only.
- Contribution for scored row i, feature j: `coef_j * (x_ij - mean_j) / std_j` which equals `β_j × (x_ij − x̄_j)` with `β_j = coef_j / std_j` on the raw scale. Store top 4 by absolute value.

### Calibration loop — must actually run

Start with a **strong** fraud signal (expect AUC > 0.94 on iter 1). Then iterate:

```
generate → train → measure holdout ROC-AUC
  if AUC > 0.94: increase label_noise and feature_overlap, regenerate, re-measure
  if AUC < 0.88: decrease noise / sharpen signal, regenerate, re-measure
  stop when AUC ∈ [0.88, 0.94]
```

Print this line **every iteration**, not just the last:

```
CALIBRATION iter=<n> auc=<0.xxxx> pr_auc=<0.xxxx> base_rate=<0.xxxx> label_noise=<...> feature_overlap=<...>
```

Do not accept the first in-band result without having executed this loop in code. Do not hardcode AUC. If a probe size is used for speed, lock knobs there then **re-run at full 250k score size** and print that AUC too; the emitted artifact’s holdout AUC must be in band. Cap at 12 iterations; fail loudly if still out of band.

### Segments (atomic partition)

Each scored row belongs to exactly one atomic segment. Prefix arrays are emitted **per atomic segment only** (no duplicate global copy — a global threshold is the sum of per-segment lookups).

- `channel`: `card_present` | `card_not_present`
- `amountBand`: `low` (< 25), `mid` (25–200), `high` (> 200)
- `mccGroup`: canonical MCC group
- `tenureBand`: `new` if `account_tenure_days < 90`, else `established`
- `id`: `{channel}:{amountBand}:{mccGroup}:{tenureBand}` e.g. `card_not_present:high:gambling:new`

Sort each segment by `score` **descending**. Prefix counts are inclusive of the first k rows in that order (`cumFraudCount[k]` = fraud in `scores[0..k]` — use length-n arrays where index `k` is the prefix of `k+1` rows, **or** length n+1 with a leading 0; pick length n where `cum*[i]` is the sum of the first `i+1` items, and document it in the model card. **Decision: length n, `cumFraudCount[i]` = fraud count in scores[0]..scores[i] inclusive.** Binary search finds the last index with `score >= t`.

Omit empty segments.

Round `scores` as integers in [0, 999] (clipped log-odds; see BRIEF §6.4). Amounts still round to 2.

If log-odds fails the three spread checks, fall back to percentile-rank and record the method in `docs/model_card.md`. Do not retrain or recalibrate; use `--skip-calibration` with the locked knobs from the seed=42 search.

### Detail sample

5,000 rows, columnar. Include **every fraud row** in the score window plus a seeded draw of genuine rows to fill 5,000. `weight` = 1.0 for a fraud row; for a genuine row `N_genuine_score / N_genuine_sampled`.

### Artifact `public/data/dataset.json`

Keys must match `lib/data/schema.ts`. Print `ARTIFACT bytes=<n> mb=<x.xx>` and exit non-zero if uncompressed size ≥ 12 * 1024 * 1024.

### ULB adapter

Map `Amount` → `amount`, `Class` → `is_fraud`, `Time` → timestamp (seconds from a fixed origin). Model features are `V1`–`V28` plus `amount`. Canonical interpretive fields that ULB does not have: derive `hour_of_day` from Time; set `channel` to `card_not_present`, `mcc_group` to `other`, `account_tenure_days` to 365, trailing features from Amount/Time where possible, else 0. Print that reason codes will be component labels. Same prefix-sum + detail machinery.

### Gate

```
npm run data:build
```

Must print AUC in [0.88, 0.94], base rate within 0.05pp of 0.35%, write `public/data/dataset.json`, and pass Zod via `lib/data/schema.test.ts`.

Do not start Phase 2.

---

## Phase 2 — Decisioning engine

Judgement stays here. `implementer` writes `lib/engine/**`. No React. No I/O. No `any`.

Score scale is the integer `risk_score` in **[0, 999]** from Phase 1. Do not threshold on probability.

### Files

| File | Purpose |
| --- | --- |
| `lib/engine/assumptions.ts` | `DEFAULT_ASSUMPTIONS` + comments citing why each default. Only economic constants. |
| `lib/engine/score.ts` | `SCORE_MIN = 0`, `SCORE_MAX = 999`, `NAIVE_THRESHOLD = 500`. |
| `lib/engine/policy.ts` | `Rule`, `Policy`, `assertValidRule` (throws if review > decline, or either outside [0,999]). |
| `lib/engine/decide.ts` | `decide(score, rule) → 'APPROVE' \| 'STEP_UP' \| 'DECLINE'`. Most-specific rule resolver. |
| `lib/engine/economics.ts` | Expected ledger value for one (truth, decision, amount). Comment on foregone interchange. |
| `lib/engine/prefix.ts` | Binary search on descending scores; band aggregates; `evaluatePolicy` via prefix sums. |
| `lib/engine/metrics.ts` | Headline + secondary metrics from band totals. |
| `lib/engine/baselines.ts` | No-controls, naive-500, value-optimal sweep (review=decline=t), current. |
| `lib/engine/naive.ts` | Full-scan evaluator used only by tests (still pure, still in engine). |
| `lib/engine/__tests__/ledger.fixture.test.ts` | Hand-computed 10-txn fixture. |
| `lib/engine/__tests__/boundaries.test.ts` | 0, 999, review==decline, review>decline. |
| `lib/engine/__tests__/prefix.property.test.ts` | **1000 random thresholds vs naive scan. Mandatory. Not optional.** |
| `lib/engine/__tests__/monotonicity.test.ts` | Fraud loss ↑, false-decline count ↓ as decline threshold rises. |
| `lib/engine/__tests__/baselines.test.ts` | No-controls identity. |

Playwright is Phase 6. Do not add it.

### Assumptions (`DEFAULT_ASSUMPTIONS`)

Use BRIEF §7.3 defaults. Comment, one line each:

- `interchangeRate` 0.015 — typical US consumer interchange, not a measured book.
- `disputeOpsCost` 25 — ops to run a fraud dispute, independent of amount.
- `falseDeclineRelationshipCost` 8 — the thesis dial; includes foregone interchange so it is not added again on genuine declines.
- `abandonmentRelationshipCost` 2 — softer relationship hit for an abandoned challenge.
- `stepUpOpsCost` 0.10 — 3DS challenge issuance.
- `stepUpCompletionLegit` 0.75 — genuine customers who finish the challenge.
- `stepUpCompletionFraud` 0.05 — fraudsters who defeat it.

No other file may contain these numbers.

### Decision

```
s < reviewThreshold            → APPROVE
reviewThreshold ≤ s < decline  → STEP_UP
s ≥ declineThreshold           → DECLINE
```

`review > decline` throws. `review === decline` is valid: step-up band has width 0.

Rule matching: `global` matches every atomic segment. Otherwise a rule matches segment `id` if `id === rule.segmentId` or `id.startsWith(rule.segmentId + ':')`. Specificity = number of `:` in segmentId plus one, `global` = 0. Highest specificity wins. Tie: throw.

### Prefix evaluation

Each segment is sorted **score descending**. `cumFraudCount[i]` = fraud in `scores[0]..=scores[i]`.

`prefixIndex(scores, t)` = last index `i` with `scores[i] >= t`, or `-1` if none. Binary search. `O(log n)`.

`prefixAt(seg, t)` = zeros if index -1, else the four cum arrays at that index.

Bands for a rule `(R, D)`:

- decline = `prefixAt(D)`
- step-up = `prefixAt(R) − prefixAt(D)`
- approve = `totals − prefixAt(R)`

Evaluate every atomic segment with its resolved rule; sum bands; then metrics. A global policy is the sum of per-segment lookups at the same `(R, D)`.

### Expected ledger (deterministic, not sampled)

Let `a` be amount, `A` the assumptions.

Genuine approve: `+ a * interchangeRate`
Genuine step-up: `stepUpCompletionLegit * (a * interchangeRate - stepUpOpsCost) + (1 - stepUpCompletionLegit) * (-stepUpOpsCost - abandonmentRelationshipCost)`
Genuine decline: `- falseDeclineRelationshipCost`  // foregone interchange is inside this number — do not subtract interchange again
Fraud approve: `- a - disputeOpsCost`
Fraud step-up: `stepUpCompletionFraud * (-a - disputeOpsCost - stepUpOpsCost) + (1 - stepUpCompletionFraud) * (-stepUpOpsCost)`
Fraud decline: `0`

Prefix form: apply those linear formulas to band counts/amounts (legitAmount, fraudAmount, legitCount, fraudCount).

### Metrics

- `netValue` — sum of expected ledger
- `fraudLoss` — fraud dollars that got through: `fraudAmount_approve + stepUpCompletionFraud * fraudAmount_stepup`
- `fraudLossBps` — `fraudLoss / approvedVolume * 10000`, or 0 if volume 0
- `approvedVolume` — `legitAmount_approve + stepUpCompletionLegit * legitAmount_stepup + fraudAmount_approve + stepUpCompletionFraud * fraudAmount_stepup`
- `falseDeclineCost` — `falseDeclineRelationshipCost * legitCount_decline`
- `falseDeclineCount` — `legitCount_decline`
- `approvalRate` — `legitCount_approve / (legitCount_approve+stepup+decline)`, 0 if no genuine
- `confrontation` — `falseDeclineCount / trueDeclineCount` (`trueDeclineCount` = fraudCount_decline). `+Infinity` if denominator 0 and numerator > 0; `0` if both 0
- detection rate by value and by count; precision at decline; step-up rate; expected abandonment count = `(1 - stepUpCompletionLegit) * legitCount_stepup`
- waterfall components from no-controls to current (fraud loss avoided, false decline cost, step-up ops, abandonment)

### Baselines

- **No controls:** review=0, decline=0? No — approve everything means decline and review above 1000, i.e. `review=1000` is invalid. Encode as `reviewThreshold = 1000` not allowed. Use `review=SCORE_MAX+1` internally **or** a dedicated `evaluateApproveAll` that puts every row in approve. Dedicated function, no illegal threshold.
- **Naive:** one global cut, `review = decline = 500`.
- **Value-optimal global:** sweep `t = 0..999`, policy `review = decline = t` (no step-up band), pick `t` maximising netValue. Deterministic; if ties, smallest `t`.
- **Current:** caller-supplied policy.

Deltas: current minus selected baseline, every headline metric.

### Hand-computed fixture (copy into the test comments)

Assumptions = defaults. Policy `review=300`, `decline=700`.

| # | fraud | amount | score | decision |
| --- | --- | ---: | ---: | --- |
| 1 | 0 | 100 | 100 | APPROVE |
| 2 | 0 | 200 | 200 | APPROVE |
| 3 | 0 | 80 | 400 | STEP_UP |
| 4 | 0 | 40 | 500 | STEP_UP |
| 5 | 0 | 50 | 800 | DECLINE |
| 6 | 0 | 30 | 900 | DECLINE |
| 7 | 1 | 1000 | 50 | APPROVE |
| 8 | 1 | 15 | 450 | STEP_UP |
| 9 | 1 | 500 | 750 | DECLINE |
| 10 | 1 | 2000 | 999 | DECLINE |

Ledger (show this arithmetic in comments):

1. G approve: `100 * 0.015 = 1.50`
2. G approve: `200 * 0.015 = 3.00`
3. G step-up: completed `0.75 * (80*0.015 - 0.10) = 0.825`; abandoned `0.25 * (-0.10-2) = -0.525`; **E = 0.300**
4. G step-up: `0.75*(40*0.015-0.10)=0.375`; `0.25*(-2.10)=-0.525`; **E = -0.150**
5. G decline: `-8`
6. G decline: `-8`
7. F approve: `-1000-25 = -1025`
8. F step-up: defeated `0.05*(-15-25-0.10)=-2.005`; blocked `0.95*(-0.10)=-0.095`; **E = -2.100**
9. F decline: `0`
10. F decline: `0`

**Expected netValue = -1038.45**

Prefix-sum evaluation on this same 10-row set (one segment) must match. Naive scan must match.

### Property test — mandatory, do not weaken

In `prefix.property.test.ts`:

1. Build a deterministic in-memory population: seeded RNG (`seed = 42`), **N ≥ 400** rows, at least 2 atomic segments, scores uniform integers in [0,999], mixed fraud, mixed amounts.
2. Build prefix arrays exactly as production (`sort desc`, inclusive cumsums).
3. Draw **1,000** pairs `(review, decline)` with a seeded RNG: `decline` uniform in [0,999], `review` uniform in [0, decline].
4. For **each** of the 1000 pairs, `evaluatePolicy` (prefix) must equal `evaluateNaive` (full scan) on `netValue`, `fraudLoss`, `falseDeclineCount`, `approvalRate`, band counts. Use a tight absolute tolerance (e.g. `1e-9`) for floats.
5. The loop must be 1000 iterations. Do not replace it with a handful of fixed cases. Do not `it.skip`. Do not `it.each` of 3 examples and call it a property test.

### Other tests

- Threshold 0: with review=0, decline=0, everyone with s≥0 declines (all rows). Net value = `-falseDeclineRelationshipCost * legitCount` (fraud declines are 0).
- Threshold 999/999: only score 999 declines.
- review==decline: step-up counts are 0.
- review>decline: throw.
- Monotonicity: fix review=0, sweep decline 0..999, fraudLoss non-decreasing, falseDeclineCount non-increasing.
- No-controls netValue equals `interchangeRate * totalLegitAmount - totalFraudAmount - disputeOpsCost * fraudCount`.

### Coverage

Install `@vitest/coverage-v8` (log in DECISIONS.md). Configure vitest coverage `include: ['lib/engine/**/*.ts']`, exclude tests, `statements: 90`. `npm run test` must collect coverage and fail under 90% on the engine.

### Gate

```
npm run lint && npm run test
```

Engine tests green, statements coverage >90% on `lib/engine`, property test 1000/1000.

Do not start Phase 3.

---

## Phase 3 — Console MVP (F1–F4)

Judgement here. `implementer` writes UI + loader + store + formatters. **No component may compute economics.** Every displayed dollar/count/rate is a field from `evaluatePolicy` / `computeWaterfall` / `metricDelta` / baselines.

Single global threshold pair. Score scale **[0, 999]**. Read BRIEF §9 before any className.

### Dependencies to add (record in DECISIONS.md)

- `zustand`
- `@visx/scale` `@visx/shape` `@visx/axis` `@visx/group`
- `@radix-ui/react-slider`
- `@radix-ui/react-tooltip`

Do not add Recharts, shadcn, or a colour package. Colours are CSS variables already in `app/globals.css`. Tailwind classes: `bg-ground`, `text-text-primary`, `border-hairline`, `text-approve`, `bg-accent`, etc. **Forbidden:** `bg-blue-*`, `text-gray-*`, `bg-white`, `text-black`, `slate-`, `zinc-`, `neutral-` palette utilities.

### Files

| File | Purpose |
| --- | --- |
| `lib/data/loader.ts` | `fetch('/data/dataset.json')`, `datasetSchema.parse`, throw naming the Zod path on failure. Map `segments` → `SegmentData[]`. |
| `lib/format/currency.ts` | Headline abbreviate `$1.24M` / `$847K` / `$12.50`; tooltip/table full. |
| `lib/format/number.ts` | Deltas with `▲`/`▼` and sign; `142 bps`; percents 1 decimal; counts with separators; tabular-nums via `font-mono`. |
| `store/policyStore.ts` | Zustand: `reviewThreshold`, `declineThreshold` (ints, `review ≤ decline`), `baselineKind`, setters that clamp. Default review=400, decline=700. No economics in the store. |
| `components/controls/ThresholdSlider.tsx` | F1. Radix slider 0–999 step 1. Label "Decline above" / "Review above". Numeric input. Arrow ±1, Shift+Arrow ±10. Live approve/step-up/decline counts from engine bands (passed as props — do not recount). |
| `components/metrics/HeadlineStrip.tsx` | F2. net value, fraud loss (+ bps), false decline cost (+ count), approval rate, confrontation. Each: value, unit, delta vs baseline, definition on hover/focus (Radix tooltip). `font-mono tabular-nums`. No digit animation. |
| `components/charts/waterfallGeometry.ts` | **Pure.** Unit-tested. See geometry below. |
| `components/charts/MoneyBridge.tsx` | F3. Visx. Props: `steps` from `computeWaterfall` plus counts. Only renders geometry. |
| `components/charts/ResponseCurve.tsx` | F4. Precomputed series from engine; markers for current decline and value-optimal. |
| `components/layout/AppShell.tsx` | Wire F1–F4 into existing three-zone shell. Segment table / inspector / declined / save / compare stay labelled empty slots. |
| `app/page.tsx` | Client console: load artifact, show named error if Zod fails. |

### Data / eval path

On load: parse artifact once. Hold `segments` in module-level or store (immutable).

Memo **once** (assumptions are default this phase):

- `noControls` = `evaluateNoControls(segments)`
- `naive` = `evaluateNaiveBaseline(segments)`
- `valueOptimal` = `evaluateValueOptimal(segments)` (the 0..999 sweep)
- response-curve series: for `t = 0..999`, metrics of `singleCutPolicy(t)` — compute **once at load**, not on slider tick

On slider tick:

1. `evaluatePolicy(segments, globalRulePolicy(..., review, decline), DEFAULT_ASSUMPTIONS)` — **once**
2. `metricDelta(current, selectedBaseline)`
3. `computeWaterfall(noControls.netValue, current)`
4. Re-render F1–F4. Curve **path** is the precomputed series; only the current-policy marker moves.

Do not call `evaluatePolicy` 1000 times per drag.

### F3 bar geometry (test this function, not the SVG)

`waterfallBarGeometry(steps, yScale) → { id, xIndex, y, height, isAbsolute, sign }[]`

`yScale` is a function `number → number` (Visx `scaleLinear`, range inverted so larger value → smaller y).

Walk a running total. **First and last steps are absolute, anchored at 0** (`runningBefore = 0`, `runningAfter = step.value`). Middle steps are floating: `runningBefore = running`, `runningAfter = running + step.value`, then `running = runningAfter`.

Each bar:

```
y      = yScale(Math.max(runningBefore, runningAfter))
height = Math.abs(yScale(runningBefore) - yScale(runningAfter))
```

Connector from top of bar i to the base (the y of the next bar’s start) of bar i+1.

Unit test with a fake linear `yScale` (e.g. `y => 100 - v`) and a 6-step fixture: assert y/height for a positive floating step, a negative floating step, and that first/last have one edge at `yScale(0)`.

**Engine fix if needed:** `computeWaterfall` currently assigns the last `runningTotal` to `current.netValue` even if middle signs are wrong. Fix it so the running total after the four floating steps **equals** net policy value without overwriting. `falseDeclineCost` from `declineBandLedger` is already signed (negative); `stepUpOpsCostTotal` / `abandonmentCostTotal` are positive magnitudes — the waterfall must apply them as signed deltas. Add an engine test: last running total equals `current.netValue` *and* equals the sum-walk, not an assignment.

### Styling (BRIEF §9 — required)

- Quiet, dense, precise. Boldness only on the money bridge.
- IBM Plex Sans UI, IBM Plex Mono every number, `font-variant-numeric: tabular-nums`.
- Scale 11 / 12 / 14 / 16 / 20 / 28 / 40. Eyebrows 11px uppercase 0.08em tracking. Other labels sentence case.
- Decision state: colour **and** glyph `✓` / `?` / `✕`. Chart fills: solid approve, striped or hatched step-up, solid decline (not colour-only).
- Accent `#4A7CFF` only on the active slider and the current-policy marker.
- Motion: 150ms ease-out on chart path/bar changes; none if `prefers-reduced-motion`. No counting digits.
- Copy: "Decline above", "Review above". Empty/error states say what happened and what to do.

### Tests

- `waterfallGeometry.test.ts` — geometry only.
- `HeadlineStrip` (or a small wrapper test): given the 10-txn fixture metrics (`netValue = -1038.45`), the strip **shows that number** (formatted). Proves UI does not invent economics.
- Threshold slider: changing decline calls the setter; review cannot exceed decline.
- `npm run lint && npm run test` green. Engine coverage threshold still 90%.

### Slider timing (orchestrator will measure after you return)

Instrument the decline setter path with `performance.mark('policy-update-start')` before `evaluatePolicy` and `performance.mark('policy-update-end')` / `performance.measure('policy-update', ...)` after React has committed (double `requestAnimationFrame`). Do not write a fake millisecond into DECISIONS.md — the orchestrator records the measured figure.

### Gate

`npm run dev` shows F1–F4 on the loaded artifact. Slider drag re-render **measured** < 16ms. Displayed figures match engine for the same inputs.

Do not start Phase 4. No F5–F9 behaviour.

---

## Phase 4 — Segmentation (F5–F6)

Judgement here. `implementer` writes engine helpers + table + scenarios. **No component may compute economics.** Read BRIEF §9 before any className.

Score scale remains **[0, 999]**. Existing `resolveRuleForSegment` (most specific wins, `global` fallback) is the resolver — do not invent a second one.

### Decisions already made (log in `DECISIONS.md`)

- **Per-segment optimum is a single cut** (`review = decline = t`), matching the global value-optimal baseline. Two-threshold search per segment is out of scope this phase.
- **Unlock figure** is `evaluatePolicy(segment-optimal policy) − evaluateValueOptimal(global)`. Compute it in the engine at load. Do not hardcode a dollar amount.
- **Uniform vs segmented toggle** is live policy: Uniform = global rule only (current F1 sliders). Segmented = global rule + per-atomic-segment overrides. Editing a row writes an override and switches to segmented if needed.
- Scenarios persist the **policy** (name, global pair, overrides, mode), not cached metrics. Re-evaluate on compare.

### Engine (`lib/engine/`)

| File | Purpose |
| --- | --- |
| `segments.ts` | Pure helpers. `segmentVolume` / `segmentFraudRate` from prefix totals. `evaluateSegment` = `evaluatePolicy([segment], policy)`. `segmentOptimalCuts(segments)` — for each atomic segment, sweep `t=0..999` single-cut, keep max netValue. `segmentOptimalPolicy(cuts)` — one rule per segment id. `segmentationUnlock(segments)` — `{ uniform, segmented, delta, perSegment, topSegmentId }` where `delta = segmented.netValue - uniform.netValue` and `uniform` is `evaluateValueOptimal`. |
| `__tests__/segments.test.ts` | Hand-computed 2-segment fixture: a global rule vs an override on one segment must change netValue and match `evaluateNaive` on the same rows. Unlock delta on that fixture is non-zero and equals the sum of per-segment (local-opt − global-opt) contributions. |

Also export whatever the table needs as a row DTO from the engine (`id`, `n`, `fraudRate`, `reviewThreshold`, `declineThreshold`, `netValue`, `confrontation`) given `(segments, policy)`. Components only format.

### Store

Extend `store/policyStore.ts`:

- `overrides: Record<string, { reviewThreshold: number; declineThreshold: number }>`
- `policyMode: 'uniform' | 'segmented'`
- `setSegmentThresholds(segmentId, review, decline)` — clamp, `review ≤ decline`, set override, mode=`segmented`
- `clearSegmentOverride(segmentId)`
- `applySegmentOptimal()` — set overrides from precomputed cuts, mode=`segmented`
- `setPolicyMode(mode)`
- Policy builder: uniform → `globalRulePolicy(name, review, decline)`; segmented → that plus one rule per override (atomic ids). Always include the global rule so unmatched rows inherit.
- Slider tick still **one** `evaluatePolicy` of the built policy. Do not resweep 1000×S on drag.
- Precompute at `initializeSegments`: existing baselines + `segmentationUnlock` + per-segment cuts.

### F5 — `components/tables/SegmentPolicyTable.tsx`

Rows = **atomic** segments (`channel:amountBand:mccGroup:tenureBand`). Sort by volume descending.

Columns: segment id (sentence case labels you derive from the id, not raw dumping if you can split on `:`), volume, fraud rate, review threshold, decline threshold, net value contribution, confrontation.

- Threshold cells editable only when mode is segmented (numeric inputs, same clamp as F1, IBM Plex Mono tabular-nums).
- Uniform mode: show the resolved global pair, read-only.
- Toggle **Uniform / Segmented** above the table.
- Callout (the product argument): **"Segmentation unlocks {formatCurrencyFull(delta)} versus the best single global threshold ({t})."** Values from `segmentationUnlock`, not live slider delta.
- Button **Apply segment-optimal thresholds** calls `applySegmentOptimal`.
- Live delta vs uniform for the *current* sliders may be shown as a secondary line ("This policy vs uniform at these sliders") from `metricDelta` — still engine-sourced.
- Empty F5 slot in AppShell is replaced. F7–F9 stay labelled slots.

Do not render a mock dollar figure. If unlock is $0 that would be a gate fail — on this artifact it is not.

### F6 — scenarios

| File | Purpose |
| --- | --- |
| `store/scenarioStorage.ts` | `load/save` `localStorage` key `fraud-console.scenarios.v1`. Schema: `{ id, name, savedAt, reviewThreshold, declineThreshold, overrides, policyMode }[]`. Swallow quota errors with a named message. |
| `components/scenarios/SaveScenario.tsx` | Header control. Name field + Save. Writes current policy. |
| `components/scenarios/CompareScenarios.tsx` | Pick two saved scenarios. Side-by-side metrics (same F2 set) + signed delta column (`▲`/`▼`, colour + glyph). Re-evaluate both through `evaluatePolicy`. Persist list across reload. |

Wire Save / Compare into the existing AppShell header slots. Policy name: a text input bound to `policy.name` (default `"Current policy"`).

### Styling (BRIEF §9 — required)

Same tokens as Phase 3. No Tailwind palette. Table: dense, hairline rows, `font-mono tabular-nums` on every number. Eyebrow remains "Segment policy". One accent usage: the active Uniform/Segmented control. No new chart libraries.

### Tests

- Engine 2-segment override fixture (see above) + naive match.
- `segmentationUnlock` delta non-zero on a constructed fixture (do not require loading `dataset.json` in the unit test; the orchestrator already measured the 250k figure).
- Segment table: changing a decline input calls `setSegmentThresholds`.
- Scenarios: save then load round-trips from a mock `localStorage`; compare delta equals `metricDelta` of the two evaluated policies.
- `npm run lint && npm run test` green. Engine coverage still 90%.

### Gate

Per-segment overrides produce a different and **correct** net value (matches naive/prefix). Uniform/segmented delta is non-zero and equals the engine unlock figure. F5 and F6 visible on the loaded artifact. F7–F9 still empty slots.

Do not start Phase 5. No F7–F9 behaviour.

---

## Phase 5 — Explainability (F7–F9)

Judgement here. `implementer` writes explain layer + inspector + assumptions + declined sample. **No component may compute economics.** Reason-code copy is a pure function of `(feature, contribution sign, transaction attributes)` — the UI only renders strings that function returns. Read BRIEF §8 F7–F9 and §9 before any className.

Score scale remains **[0, 999]**. `decide` + `resolveRuleForSegment` already exist — do not invent a second decision path.

### Decisions already made (log in `DECISIONS.md`)

- **Reason codes never show numbers from the model.** No raw feature names (`amount_vs_p90`, `mcc_gambling`, `is_card_not_present`, …), no coefficients, no contribution magnitudes. Signed impact is language only: the code *raised* or *lowered* the assessed risk. Interpolate human facts from the row (amount vs p90, hour, velocity, tenure, channel, MCC) the way a CSR would say them. BRIEF examples are the voice, not a closed list.
- **Assumptions live in the store, defaulted from `DEFAULT_ASSUMPTIONS`.** Editing any constant rebuilds precomputed baselines / response curve / segment-optimal cuts with the new assumptions, then re-evaluates the current policy. Slider ticks still call `evaluatePolicy` once. Do not bake assumption values into components.
- **F9 lists genuine (`is_fraud === 0`) rows the current policy declines.** At the value-optimal single cut (~699) most declines are genuine, so the sample is easy to fill from the 5,000-row detail. Columns: amount, MCC (sentence-case merchant category), account tenure. Cap the visible list (e.g. 25) so the rail stays dense; empty state if the policy currently declines no genuines from the sample.
- **Detail load is additive.** Extend the loader to return segments **and** the detail sample. Do not change `lib/data/schema.ts` field names. Do not touch `scripts/` or regenerate the artifact.

### Explain layer (`lib/explain/`)

| File | Purpose |
| --- | --- |
| `catalogue.ts` | Map every artifact feature name (`amount`, `amount_vs_p90`, `txn_velocity_1h`, `distinct_mcc_24h`, `is_new_merchant`, `is_cross_border`, `is_card_not_present`, `hour_of_day`, `account_tenure_days`, `mcc_*`) to a function that returns CSR copy given the transaction + contribution sign. Full catalogue — every feature the model can emit in `contrib_features` must have a template. Unknown feature → a generic sentence that still contains **no** raw name. |
| `reasonCodes.ts` | `reasonCodesForTransaction(tx, contribFeatures, contribValues) → { text: string; direction: 'raised' \| 'lowered' }[]` length 4, same order as stored top-4. Pure. No React. |
| `__tests__/reasonCodes.test.ts` | (1) Fixture rows covering amount, velocity, new merchant, CNP, hour, tenure, each MCC dummy — assert copy matches the voice and contains none of the raw names. (2) **Leakage gate:** load `public/data/dataset.json` detail, sample 100 rows with a fixed seed, map all four codes, fail if any string matches `/amount_vs_p90|txn_velocity|distinct_mcc|is_new_merchant|is_cross_border|is_card_not_present|hour_of_day|account_tenure|mcc_|coef|β|beta/i` or contains a contribution number from that row. Report sampled IDs on failure. |

### Loader

| File | Change |
| --- | --- |
| `lib/data/loader.ts` | Parse the full dataset (already Zod-validated). Export `loadDataset()` returning `{ segments, detail }` (or keep `parseDatasetJson` for segments and add `parseDataset` / `loadFullDataset`). `PolicyConsole` initializes both. Detail stays columnar as in the artifact; a small row-view helper in `lib/data/` or `lib/explain/` is fine. |

### Store

Extend `store/policyStore.ts`:

- `assumptions: Assumptions` default `DEFAULT_ASSUMPTIONS`.
- `setAssumption(key, value)` — clamp to a sane range (rates in (0,1], costs ≥ 0), then **rebuild precomputed** with the new assumptions and re-evaluate.
- `resetAssumptions()` — back to `DEFAULT_ASSUMPTIONS`, same rebuild.
- Thread `state.assumptions` through every `evaluatePolicy` / baseline / unlock / segment-row call. Stop using the `DEFAULT_ASSUMPTIONS` default argument from the store.
- `detail` rows (or a typed array) on the store after load, used only by F7/F9. Policy evaluation of the 250k prefix arrays does not iterate detail.

### F7 — `components/inspect/TransactionInspector.tsx`

Replace the right-rail "Reason codes" slot.

- Search by transaction ID (exact match on the 5k sample) **and** a scrollable sample table (id, amount, score) to pick a row.
- Selected row shows: amount, segment attributes (channel, amount band, MCC, tenure as sentences), integer score, decision under **current** policy (`decide` + `resolveRuleForSegment` on `channel:amountBand` — the live 6-cell grain), four reason codes as plain sentences with a raise/lower glyph (not a number).
- Decision glyph: `✓` / `?` / `✕` plus the word Approve / Step-up / Decline (colour is not the only encoding).
- No contribution values, no coefficients, no `font-mono` dump of feature keys.

### F8 — `components/controls/AssumptionsPanel.tsx`

Replace the left-rail "Assumptions" slot (keep "Segments" as a labelled slot unless already wired).

- One row per §7.3 key: label, unit, current value, default, reset-this-key.
- Global **Reset all**.
- Visible note: these are modelled assumptions, not measured values.
- Changing a value calls `setAssumption` so headlines, waterfall, curve, F5, F7 decisions, and F9 all move.
- Dense, hairline, `font-mono tabular-nums` on the inputs. No Tailwind palette.

### F9 — `components/inspect/DeclinedCustomerSample.tsx`

Replace the "Declined customer sample" slot.

- Filter detail: `is_fraud === 0` and current policy decides `DECLINE`.
- Columns: amount (full currency), merchant category (sentence case from `mcc_group`), account tenure (e.g. "5 years" / "41 days" — not a raw field name).
- Clicking a row selects it in F7 if that is cheap; optional, do not block on it.
- Empty copy if none: the current policy is not declining genuine customers in this sample.

### AppShell / PolicyConsole

- Add props for inspector, declined sample, assumptions. Remove those three dashed slots when the real panels are passed.
- Wire in `PolicyConsole` after dataset load. Do not fetch dataset.json a second time.

### Styling (BRIEF §9)

Same tokens. Eyebrows stay "Transaction inspector", "Declined customers", and a new 11px uppercase eyebrow on the assumptions block ("Assumptions"). Accent only on the focused/active control. No new libraries.

### Tests

- Reason-code leakage sample of 100 (see above) — this **is** the Phase 5 gate.
- Inspector: search finds a known id from a fixture; reason list has length 4; container text does not include `amount_vs_p90`.
- Assumptions: changing `falseDeclineRelationshipCost` changes `current.netValue` for a fixed policy (store test).
- F9: with a fixture policy that declines a known genuine row, the table lists it; with approve-all, the empty state shows.
- `npm run lint && npm run test` green. Engine coverage still >90% statements.

### Gate

Every transaction in a random sample of 100 detail rows renders four reason codes with **no** raw feature names, coefficients, or contribution numbers leaking into the copy. F7/F8/F9 visible on the loaded artifact. F9 is populated at the default value-optimal-ish cut (t≈699) because most declines are genuine.

Do not start Phase 6.

---

## Phase 6 — Finish (accessibility, responsive, deploy)

Judgement here. Orchestrator writes the a11y/responsive pass and deploys; Lighthouse is measured, not estimated. **Do not start Phase 7.**

### Corrections that land in this phase (before the a11y pass)

**F9 undercount.** The rail listed genuine declines from the fraud-oversampled 5,000-row detail, so the caption counted sample rows (e.g. 24) as if they were the policy's population. The population count is `current.falseDeclineCount` from the **same** `evaluatePolicy` snapshot the headline strip already uses (`decline.legitCount` on the prefix arrays). Caption: `Showing {n} of {formatCount(falseDeclineCount)} genuine customers this policy declines`. No tilde — Correction 2 requires an exact match with the headline. `{n}` is how many sample rows are visible (capped at 25). Empty copy only when the engine count is 0. If the engine count is > 0 but the 5k sample has no examples, still show the caption.

**F9 vs engine test.** Render `HeadlineStrip` and `DeclinedCustomerSample` from one store snapshot. The formatted count in the False decline cost sub-line and the F9 caption must be identical, and that number must equal `current.falseDeclineCount`. Fixture: prefix arrays with several genuine declines, detail sample with fewer, so a sample-length caption would fail.

### Files

| File | Change |
| --- | --- |
| `components/inspect/DeclinedCustomerSample.tsx` | Take `falseDeclineCount` from the live engine snapshot. Caption helper. Keyboard-activatable rows. |
| `components/inspect/DeclinedCustomerSample.test.tsx` | Engine-match test + prefix-vs-sample fixture. |
| `components/console/PolicyConsole.tsx` | Pass `current.falseDeclineCount` into F9 (same `current` as `HeadlineStrip`). Fill every region on loading/error. |
| `components/layout/AppShell.tsx` | Skip link, `h1`/`h2`, `id` on main, wrap header below 1280px, drop unused Segments slot. |
| `app/globals.css` | Global `:focus-visible`, `prefers-reduced-motion`. |
| `components/metrics/HeadlineStrip.tsx` | Focusable metric cards (tooltip on keyboard). Responsive columns. |
| `components/inspect/TransactionInspector.tsx` | Keyboard-selectable sample rows. |
| `components/tables/SegmentPolicyTable.tsx` | Unique input labels per segment. |
| `components/scenarios/CompareScenarios.tsx` | Dialog semantics, Escape, viewport width. |
| `components/controls/*` | Focus rings on remaining inputs. |
| `components/charts/*` | Already `role="img"`; keep `motion-reduce:transition-none`. Empty-size fallback text in the console. |

Playwright is optional per BRIEF §4. Skip it if `npx playwright install` would stall deploy; Lighthouse is the gate.

### Responsive

Stack already exists (`max-[1279px]:grid-cols-1`). Finish it: header wrap, headline 5→2→1 columns, compare panel `max-w`, no horizontal page lock below 1280px (`min-w-0`).

### Deploy

Static export (`out/`). Public URL (Vercel). Gate requires the URL to load and be interactive.

### Gate

Measured Lighthouse accessibility ≥ 95 on the deployed URL. Deployed URL loads and is interactive. F9 caption count equals headline `falseDeclineCount` from the same engine call.

Do not start Phase 7.



