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

Round `scores` to 5 decimal places, amounts to 2, before JSON.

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
