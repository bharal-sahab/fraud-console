# BUILD BRIEF — Fraud Decisioning Console

**Read this entire document before writing a single line of code.**

You are acting as Lead Engineer on a solo build. There is no one to ask questions of. Where this brief is silent, make the decision yourself, record it in `DECISIONS.md` with one sentence of rationale, and keep moving. Never stop to request clarification.

**Model split.** You are the orchestrator, running on Grok 4.6. Three subagents are defined in `.cursor/agents/`. Confirm they have loaded before Phase 0 and say so.

| Work | Runs on | How |
| --- | --- | --- |
| Architecture, data modelling, the economic model, design direction, phase planning, reading this brief | **You (Grok 4.6)** | Directly. Do not delegate judgement |
| Component code, engine functions, tests, styling | **Composer 2.5** | `implementer` subagent |
| Everything under `scripts/`, including the AUC calibration loop | **Composer 2.5** | `data-pipeline` subagent |
| Verifying a phase gate actually passed | Read-only check | `gate-verifier` subagent, at the end of every phase, before committing |

The division is judgement versus execution. You decide what to build and why; Composer builds it. When a subagent returns a spec ambiguity it resolved by judgement, review that decision — it may have quietly made an architectural choice that belongs to you.

Never commit a phase without running `gate-verifier` first, and never override a FAIL verdict without recording why in `DECISIONS.md`.

---

## 0. Agent operating protocol

Work in this loop, phase by phase. Do not skip steps.

1. **Plan** — before each phase, write the file-level plan into `PLAN.md` under that phase's heading.
2. **Build** — implement the phase.
3. **Verify** — run the phase's exit gate yourself, then invoke the `gate-verifier` subagent to check your claim independently. If either fails, fix before proceeding. Do not proceed on a failing gate.
4. **Commit** — one conventional commit per phase (`feat(engine): ...`).
5. **Report** — print a one-line status: `PHASE n COMPLETE — <gate result> — <files touched>`.

Hard rules:

- Never leave the repo in a non-building state at the end of a phase.
- Never write a placeholder, `TODO`, or stub that survives past the phase it was created in.
- Never invent an economic constant inline. Every number a human might argue with lives in one config file and is exposed in the UI.
- If you find yourself about to build something not in this brief, don't. Add it to `OUT_OF_SCOPE.md` instead.

---

## 1. What this is

A **fraud policy console** for a card issuer. It is the tool a fraud strategy PM or analyst uses to decide where to set decline thresholds, and to see — in dollars, immediately — what that decision costs and saves.

It is not a fraud detection model. It is not a dashboard of historical results. It is a **decision instrument**: move a control, watch the money move, understand the tradeoff you just made, and be able to defend it to a risk committee.

**The single job of the main screen:** make a person feel the tradeoff between fraud loss and false declines, with real numbers attached.

**Primary user:** fraud strategy analyst at a card issuer. Numerate, impatient, works in dense tools all day, will not tolerate decoration.

**The emotional core of the product** is one number: *for every fraudster we stop at this threshold, how many good customers do we decline?* At realistic fraud base rates this number is brutal, and surfacing it honestly is the whole point of the artifact.

---

## 2. Definition of done

The build is complete when all of these are true:

- [ ]  `npm install && npm run data:build && npm run dev` works from a clean clone with zero manual setup and zero credentials.
- [ ]  Moving any threshold control updates every metric on screen in under 16ms with 250,000 transactions loaded.
- [ ]  The decisioning engine is pure TypeScript with no React import, and has unit test coverage above 90% on statements.
- [ ]  Every economic assumption is visible and editable in the UI, with its default and its unit labelled.
- [ ]  Any single transaction can be inspected and shows ranked, human-readable reasons for its decision.
- [ ]  Two policies can be compared side by side with a signed delta on every metric.
- [ ]  The app is deployed to a public URL.
- [ ]  `README.md`, `DECISIONS.md`, and `docs/adr/*.md` exist and are written for a hiring manager, not a developer.
- [ ]  Lighthouse accessibility score ≥ 95.

---

## 3. Non-negotiable constraints

These exist because the failure modes they prevent are the ones that would ruin this artifact.

**Do not optimise the model.** A logistic regression with sensible features is correct and final. If you find yourself tuning hyperparameters, comparing classifiers, or chasing AUC, you have misunderstood the brief and are building a data science project. Print the model's metrics once, honestly, and move on. A mediocre model with an excellent decisioning layer is the goal.

**Do not add a backend, database, or authentication.** Static site. All decisioning math runs client-side.

**Do not add an LLM, chatbot, or "AI insights" panel.** The intelligence in this product is the economic model, not a text generator.

**Do not use pie charts, donut charts, 3D anything, gauge/speedometer charts, or animated number counters.**

**Do not put mock or hardcoded data anywhere in the UI layer.** All data flows from the built artifact through typed loaders.

**Do not silently assume an economic constant.** Interchange rate, dispute cost, attrition cost, step-up completion rates — all configurable, all labelled, all defaulted in one place.

---

## 4. Tech stack — decided, do not substitute

| Layer | Choice | Why |
| --- | --- | --- |
| Data prep | Python 3.11, pandas, scikit-learn, pyarrow | One-shot offline pipeline; scikit-learn's `LogisticRegression` gives us coefficients we need for explainability |
| Package mgmt (Python) | `uv` if available, else `venv` + `pip` with pinned `requirements.txt` | Reproducibility |
| App framework | Next.js 15 (App Router), static export | Zero-config deploy, no server needed |
| Language | TypeScript, `strict: true`, `noUncheckedIndexedAccess: true` | Engine correctness matters more than velocity here |
| Styling | Tailwind CSS **v3.4, pinned** with a custom token layer | Tokens defined once in CSS variables; see §9. **Pin `tailwindcss@3.4.x` explicitly in `package.json`.** v4 moved to CSS-first config (`@theme`, no `tailwind.config.js`) and mixing v3 and v4 patterns is the single most common way these builds break. Verify the installed version before writing any config, and do not upgrade mid-build |
| Components | Radix UI primitives (unstyled) styled by hand | shadcn/ui defaults are recognisable; use Radix directly for behaviour and a11y, style it yourself |
| Charts | Visx (`@visx/*`) | D3 power with React composition; Recharts cannot render the waterfall or the response curve to the standard required |
| State | Zustand | Policy state is global, read by many components, updated at 60fps. Context would re-render the world |
| Validation | Zod | Schema-validate the data artifact at load; fail loudly on shape mismatch |
| Testing | Vitest + `@testing-library/react`. Playwright **optional** — add only in Phase 6 and skip it if `npx playwright install` takes over two minutes | Engine tests carry the real weight; the browser smoke test is a nicety |
| Lint/format | ESLint (flat config) + Prettier |  |
| Deploy | Vercel via `next build` static export |  |

Do not add any dependency not listed here without recording it in `DECISIONS.md` with a justification.

---

## 5. Architecture — the load-bearing decision

**Scoring happens offline in Python. Decisioning happens live in the browser.**

This mirrors how it actually works at an issuer: model scoring is a batch/streaming concern owned by data science, while *policy* is a product surface that has to respond in real time. It also makes the app instant and free to host.

```
data/raw/                 → generated or downloaded source data
      ↓  scripts/prepare_data.py  (Python, run once)
      ↓  - feature engineering
      ↓  - train logistic regression
      ↓  - score every transaction
      ↓  - compute per-feature contributions
      ↓  - sort by score, build prefix-sum arrays per segment
public/data/dataset.json  → immutable, versioned artifact (columnar, gzipped by CDN)
      ↓  lib/data/loader.ts  (Zod-validated)
lib/engine/*.ts           → PURE TypeScript. No React. Fully unit tested.
      ↓
app/  + components/       → React reads engine output, renders. Contains no math.
```

### The performance mechanism — implement exactly this

Naive implementation re-scans all transactions on every slider tick. At 250k rows that is a janky slider and a bad demo.

Instead, in `prepare_data.py`:

1. Within each segment, sort transactions by `score` **descending**.
2. Emit, for each segment, parallel prefix-sum arrays over that sorted order:
    - `cumFraudCount[k]` — number of fraud transactions in the top *k* scores
    - `cumLegitCount[k]`
    - `cumFraudAmount[k]`
    - `cumLegitAmount[k]`
    - `scores[k]` — the sorted score array itself
3. In the browser, a threshold `t` maps to an index via binary search on `scores`. Every aggregate at that threshold is then an **O(1)** array lookup, and any band between two thresholds is a subtraction.

A full policy evaluation across all segments is therefore `O(S · log n)`. The slider stays at 60fps regardless of row count.

Store arrays as flat numeric arrays in the JSON artifact and hydrate into `Float64Array` / `Int32Array` on load. Do not store an array of objects — it will be 6× larger and slower to parse.

### Artifact size budget — this constrains the design, respect it

Emitting full per-transaction detail for 250,000 rows would produce a artifact in the hundreds of megabytes and make the page unusable. Split the artifact by what each part is actually for:

| Part | Rows | Contents |
| --- | --- | --- |
| `aggregates` | all 250,000, via prefix arrays | scores + the four prefix-sum arrays per segment. Numeric only. This is what every metric reads from |
| `detail` | **stratified sample of 5,000** | full transaction attributes and top-4 contributions, for the inspector (F7) and the declined-customer sample (F9) |

Stratify the detail sample so it over-represents the interesting cases: all-fraud is only ~875 rows at this base rate, so include every fraud transaction plus a random draw of genuine ones, and **store the sampling weights** so any rate computed from the detail table can be correctly reweighted. Never compute a headline metric from the sample — headline metrics come from the prefix arrays only.

**Hard budget: the total artifact must be under 12MB uncompressed.** Round scores to 5 decimal places and amounts to 2 before serialising; full float precision is wasted bytes here. Print the final artifact size at the end of the build step and fail the phase gate if it exceeds budget.

---

## 6. Data strategy

### 6.1 The interpretability problem — read this carefully

The obvious public dataset (ULB `creditcard.csv`) has features `V1`–`V28` that are **anonymised principal components**. You cannot write a human-readable reason code from `V14`. Since explainability is a core requirement of this product, an anonymised dataset cannot be the primary source.

Therefore:

**Primary path — a calibrated synthetic generator with named, interpretable features.** This is the default and must run with zero setup.

**Secondary path — a real-data adapter** that ingests ULB `creditcard.csv` if the user drops it into `data/raw/`, runs the identical pipeline, and validates that the imbalance handling, threshold math, and metric computation behave the same on genuine data. Reason codes degrade gracefully to component labels in this mode. This proves the machinery is dataset-agnostic.

Implement both behind one interface:

```python
class TransactionSource(Protocol):
    def load(self) -> pd.DataFrame: ...   # returns canonical schema
```

- `-source=synthetic` (default) and `-source=ulb`. Detect the real file's presence and print which source is active.

### 6.2 Synthetic generator requirements

Seeded (`--seed=42`, deterministic). 250,000 transactions across 90 days. It must reproduce these properties, because they are what make the product problem real:

| Property | Target |
| --- | --- |
| Overall fraud rate | 0.35% of transactions |
| Fraud rate, card-not-present | ~4× the card-present rate |
| Amount distribution | Lognormal, median ≈ $42, p99 ≈ $1,800, long right tail |
| Fraud amount distribution | Bimodal: a cluster of low-value card-testing transactions ($1–$15) and a cluster of high-value cash-out attempts |
| Class separability | Deliberately imperfect. Target ROC-AUC in the 0.88–0.94 band. If your model exceeds 0.97 the problem is too easy and the demo is dishonest — add label noise and feature overlap until it lands in range |
| Segment skew | Fraud concentrated but not exclusive to specific MCCs, night hours, and new-account cohorts |

### 6.3 Canonical transaction schema

```
transaction_id      string
timestamp           ISO 8601
amount              float, USD
is_fraud            0 | 1              # ground truth
channel             "card_present" | "card_not_present"
mcc_group           "grocery" | "fuel" | "travel" | "digital_goods" | "electronics" | "gambling" | "other"
account_tenure_days int
amount_vs_p90       float              # this amount ÷ cardholder's trailing 90d p90 spend
txn_velocity_1h     int                # transactions on this card in the prior hour
distinct_mcc_24h    int
is_new_merchant     0 | 1              # first time this card used this merchant
hour_of_day         0–23
is_cross_border     0 | 1
```

Feature names are user-facing — they become reason codes. Name them for what a fraud analyst calls them, never for how they were computed.

### 6.4 Model requirements

`LogisticRegression(class_weight="balanced", max_iter=2000)` on standardised features. Temporal split: first 70 days train, last 20 days score and serve. No leakage — engineer trailing features using only prior data.

Print to console and write to `docs/model_card.md`: AUC, PR-AUC, base rate, coefficient table, confusion matrix at a 0.5 cut. Do not tune beyond this.

**Per-transaction contributions** for explainability: for transaction *i*, feature *j*, contribution = `β_j × (x_ij − x̄_j)`. Store the top 4 by absolute value with their signed contributions in the artifact.

---

## 7. The domain model and the math

Implement this exactly. Every formula lives in `lib/engine/` and is unit tested against hand-computed fixtures.

### 7.1 Policy

A **Policy** is a named set of **Rules**. Each Rule targets a segment and sets two thresholds:

```tsx
type Rule = {
  segmentId: string;      // "global" or e.g. "cnp:high_value"
  reviewThreshold: number;  // [0,1]
  declineThreshold: number; // [0,1], must be >= reviewThreshold
};
```

Decision for transaction with score *s* under the rule matching its segment (most specific rule wins; `global` is the fallback):

| Condition | Decision |
| --- | --- |
| `s < reviewThreshold` | **APPROVE** |
| `reviewThreshold ≤ s < declineThreshold` | **STEP_UP** |
| `s ≥ declineThreshold` | **DECLINE** |

### 7.2 Step-up behaviour model

Step-up (a 3DS challenge) is not free and not perfect. Model it with three tunable assumptions:

- `stepUpCompletionLegit` — fraction of genuine customers who complete the challenge. Default **0.75**.
- `stepUpCompletionFraud` — fraction of fraudsters who defeat it. Default **0.05**.
- `stepUpOpsCost` — operational cost per challenge issued. Default **$0.10**.

A legitimate customer who abandons a challenge is a **lost sale caused by your policy**. Count it. This is the most commonly ignored cost in fraud strategy and surfacing it is a differentiator.

### 7.3 Economic assumptions (all tunable, all defaulted here)

Perspective is the **issuer**.

| Key | Default | Unit | Meaning |
| --- | --- | --- | --- |
| `interchangeRate` | 0.015 | fraction of amount | Revenue earned on an approved genuine transaction |
| `disputeOpsCost` | 25.00 | USD per case | Cost to handle a fraud dispute, independent of amount |
| `falseDeclineRelationshipCost` | 8.00 | USD per event | Modelled damage to the cardholder relationship from a wrongly declined transaction — reduced future spend, service contact, attrition risk |
| `abandonmentRelationshipCost` | 2.00 | USD per event | Softer version of the above for a challenge the customer abandoned |
| `stepUpOpsCost` | 0.10 | USD per challenge |  |
| `stepUpCompletionLegit` | 0.75 | fraction |  |
| `stepUpCompletionFraud` | 0.05 | fraction |  |

`falseDeclineRelationshipCost` is the most consequential and most arguable number in the entire product. Give it prominence in the UI, label it plainly ("What one wrongly declined customer costs us"), and make its effect on the recommended threshold visible. This dial is the thesis of the case study.

### 7.4 Outcome ledger

For each transaction, compute a signed dollar value:

| Truth | Decision | Value |
| --- | --- | --- |
| Genuine | Approve | `+ amount × interchangeRate` |
| Genuine | Step-up, completed | `+ amount × interchangeRate − stepUpOpsCost` |
| Genuine | Step-up, abandoned | `− stepUpOpsCost − abandonmentRelationshipCost` |
| Genuine | Decline | `− falseDeclineRelationshipCost` |
| Fraud | Approve | `− amount − disputeOpsCost` |
| Fraud | Step-up, defeated | `− amount − disputeOpsCost − stepUpOpsCost` |
| Fraud | Step-up, blocked | `− stepUpOpsCost` |
| Fraud | Decline | `0` (loss avoided) |

Step-up outcomes are computed in expectation using the completion rates, not sampled — the numbers must be deterministic.

Foregone interchange on declines is deliberately *not* double-counted; it is folded into `falseDeclineRelationshipCost`. Document this in a code comment so a reviewer sees the choice was made, not missed.

### 7.5 Metrics to compute and display

**Headline (always visible):**

1. **Net policy value** — sum of the ledger, in dollars over the scored window
2. **Fraud loss** — dollars of fraud approved, plus the same figure as **basis points of approved volume** (this is how issuers actually talk)
3. **False decline cost** — dollars, and the raw count of genuine customers declined
4. **Approval rate** — % of genuine transactions approved outright

**The confrontation metric — give it visual prominence:**

> **Good customers declined per fraudster stopped** = `falseDeclineCount ÷ trueDeclineCount`
> 

**Secondary panel:**

- Fraud detection rate by *value* (% of fraud dollars prevented) and by *count* — show both, they diverge sharply and that divergence is worth a paragraph in the case study
- Precision at decline
- Step-up rate and estimated abandonment count
- Total approved volume

### 7.6 Baselines

Always compute and offer as comparison:

- **No controls** — approve everything. Establishes the total fraud exposure.
- **Naive single threshold** — one global cut at 0.50. This is the strawman most teams actually run.
- **Value-optimal global** — the single global threshold that maximises net value, found by sweeping. Compute it, mark it on the response curve.
- **Current policy** — whatever the user has configured.

Every headline metric displays a signed delta against the selected baseline.

---

## 8. Functional breakdown

### F1 — Policy control rail

Sliders for review and decline thresholds. Numeric entry alongside each slider (analysts type exact values). Keyboard accessible with arrow-key increments of 0.001 and shift-arrow of 0.01. Displays the current decision split (approve / step-up / decline counts) live.

### F2 — Headline metrics strip

The metrics in §7.5, each with: value, unit, delta vs selected baseline, and a one-line plain-language definition on hover or focus. Tabular numerals. Never animate the digits.

### F3 — The money bridge *(signature element — build this well)*

A waterfall chart decomposing net value from the "no controls" baseline to the current policy's net value.

**Construction — no charting library has a waterfall primitive, so build it directly.** Compute a running cumulative total across the steps below. Each step renders as a single `<Bar>` whose `y` is `yScale(max(runningBefore, runningAfter))` and whose height is `abs(yScale(runningBefore) − yScale(runningAfter))`, coloured by the sign of the step. First and last bars are absolute totals anchored at zero, not floating. Add thin connector lines between the top of one bar and the base of the next. Use `scaleBand` for x and `scaleLinear` for y. Write this as one component with the step array as its only prop, and unit test the bar-geometry function separately from the rendering — getting the floating-bar arithmetic wrong is the most likely visual bug in this build.

Steps:

```
No-controls baseline
  + fraud loss avoided
  − false decline cost
  − step-up ops cost
  − abandonment cost
  = Net policy value
```

Each bar is hoverable with its exact figure and the transaction count behind it. This single chart is the case study's hero image — it makes an abstract tradeoff legible in one glance.

### F4 — Threshold response curve

Net value plotted against decline threshold across [0,1], with the current threshold marked and the value-optimal point marked. A second y-axis, or a linked small-multiple below, shows fraud loss and false decline cost as separate lines so the crossover is visible. This is where a user *sees* that the optimum is not at either extreme.

### F5 — Segment policy table

Rows = segments (channel × amount band, plus MCC group and new-account cohort). Columns = volume, fraud rate, current thresholds, net value contribution, and the confrontation metric per segment. Each row's thresholds are independently editable. A "uniform vs segmented" toggle shows the dollar value unlocked by segmentation — this is the strongest product argument in the whole tool.

### F6 — Scenario comparison

Save the current policy as a named scenario. Hold two scenarios side by side with a signed delta column on every metric. Persist scenarios to `localStorage`.

### F7 — Transaction inspector

Select any transaction — from a sample table, or by searching an ID. Show: amount, segment attributes, score, decision under current policy, and the top 4 ranked contributions rendered as plain-language reason codes with signed impact.

Reason code copy must be readable by a customer service representative. Map features to language like:

- "Amount is 6.2× this cardholder's usual ceiling"
- "Card-not-present at a merchant never used before"
- "4 transactions on this card in the past hour"
- "Transaction at 3am, outside this account's normal pattern"

Never render a raw feature name or a coefficient in the UI.

### F8 — Assumptions panel

Every constant from §7.3, editable, each with its unit, its default, and a reset control. Changing any assumption recomputes everything live. Include a visible note that these are modelled assumptions, not measured values — intellectual honesty is part of the artifact.

### F9 — Declined customer sample

A table of genuine transactions the current policy declines. Real-feeling detail: amount, merchant category, how long the account has been open. The purpose is to make the false-positive cost concrete rather than abstract — a number in a cell is easy to dismiss, a list of ordinary grocery transactions from five-year customers is not.

---

## 9. Design direction

### 9.1 The brief for the visual work

The subject is risk operations infrastructure. Its vernacular is dense numeric tables, monospaced figures, terminal-adjacent information density, and a total absence of persuasion — this is a tool for someone who already knows what they're looking at.

The design must therefore be **quiet, dense, and precise**. Spend all boldness on the money bridge (F3). Everything else recedes.

**Explicitly avoid** these three looks, which read as machine-generated defaults: cream background with high-contrast serif and terracotta accent; near-black with a single acid-green accent; broadsheet layout with hairline rules and zero border radius.

### 9.2 Tokens

Define once as CSS custom properties. Ship light and dark; default to dark (analysts run these tools all day).

```
Ground        #12161C   deep blue-graphite, not black
Surface       #1A1F27
Surface-raised#222833
Hairline      #2E3642
Text-primary  #E4E8EE
Text-muted    #8A94A6
Accent        #4A7CFF   used only for the active control and the current-policy marker

Semantic — decision states
Approve       #3E8E7E   desaturated sea
Step-up       #C08A2E   ochre
Decline       #C0504A   clay red

Semantic — money
Positive      #3E8E7E
Negative      #C0504A
```

Accessibility: decision state must never be encoded by colour alone. Every state carries a distinct glyph in tables (`✓` / `?` / `✕`) and a distinct fill pattern in charts. Verify all text pairs at 4.5:1 minimum.

### 9.3 Typography

- **IBM Plex Sans** for interface text. Chosen deliberately: it was designed for technical documentation and carries an institutional-engineering character that suits payments infrastructure, and it is not the Inter/Geist default.
- **IBM Plex Mono** for every number, without exception. All figures use `font-variant-numeric: tabular-nums` so columns align and digits do not jitter as values change.
- Scale: 11 / 12 / 14 / 16 / 20 / 28 / 40. Tight leading on data, generous on prose.
- Labels in sentence case. No all-caps except for a single eyebrow label per panel at 11px with 0.08em tracking.

### 9.4 Number formatting rules

- Currency abbreviated in headline positions (`$1.24M`, `$847K`), full precision in the tooltip and in tables.
- Always show the sign on deltas. Colour by direction, but also prefix with `▲`/`▼`.
- Basis points as `142 bps`, never as a percentage with four decimals.
- Percentages to one decimal.
- Counts with thousands separators.
- Never show more precision than the underlying model justifies.

### 9.5 Layout

Desktop-first, three zones. Minimum supported width 1280px; below that, stack gracefully but do not pretend this is a mobile product.

```
┌──────────────────────────────────────────────────────────────────┐
│ Policy name  ·  Baseline selector  ·  Save scenario  ·  Compare  │
├────────────┬─────────────────────────────────────┬───────────────┤
│            │  HEADLINE METRICS STRIP             │               │
│  POLICY    │  net value · fraud loss · false     │  TRANSACTION  │
│  CONTROLS  │  decline cost · approval rate       │  INSPECTOR    │
│            ├─────────────────────────────────────┤               │
│  thresholds│  THE MONEY BRIDGE (waterfall)       │  reason codes │
│  segments  │                                     │               │
│  assumption├─────────────────────────────────────┤  ─────────────│
│  dials     │  THRESHOLD RESPONSE CURVE           │  DECLINED     │
│            ├─────────────────────────────────────┤  CUSTOMER     │
│            │  SEGMENT POLICY TABLE               │  SAMPLE       │
└────────────┴─────────────────────────────────────┴───────────────┘
```

### 9.6 Motion

Almost none. Chart transitions of 150ms ease-out when the underlying policy changes, so the eye can track what moved. No page-load animation, no scroll reveals, no counting digits. Respect `prefers-reduced-motion` by disabling all transitions.

### 9.7 Copy

Write from the analyst's side of the screen. Name things by what the person controls, not by how the system works: "Decline above" not "declineThreshold". Empty and error states explain what happened and what to do — they do not apologise and they are never vague.

---

## 10. Engineering standards

- TypeScript `strict`, plus `noUncheckedIndexedAccess`. Zero `any`. Zero `@ts-ignore`.
- `lib/engine/` is pure: no React, no browser globals, no I/O. Every exported function is deterministic and total.
- Zod-validate the data artifact at load. On mismatch, fail with a message naming the offending field — never render partial garbage.
- Every economic constant lives in `lib/engine/assumptions.ts` with an exported `DEFAULT_ASSUMPTIONS` object and inline comments citing why each default was chosen.
- No magic numbers anywhere outside that file.
- Conventional Commits. One commit per phase minimum.
- One ADR per architectural decision in `docs/adr/NNN-title.md`, using the format: Context / Decision / Consequences. At minimum, write ADRs for: offline-scoring split, prefix-sum evaluation, synthetic-primary data strategy, issuer-perspective economics.
- `README.md` must open with what the tool is and what decision it supports — not with installation instructions.

---

## 11. Testing

**Engine (mandatory, >90% statements):**

- Hand-computed fixtures: a 10-transaction dataset where every outcome bucket in §7.4 is exercised and the expected net value is calculated by hand in the test file's comments.
- Boundary conditions: threshold at exactly 0, exactly 1, review == decline (step-up band collapses to zero width), review > decline (must throw).
- Prefix-sum correctness: property test asserting that prefix-sum evaluation equals a naive full-scan over 1,000 random thresholds. This is the test that protects the core optimisation.
- Monotonicity: as the decline threshold rises, fraud loss must be non-decreasing and false-decline count non-increasing. Assert it.
- Baseline sanity: "no controls" net value must equal total interchange minus total fraud minus dispute costs.

**UI:** one Playwright smoke test — load, move the decline slider, assert the net value figure changed and no console errors occurred.

---

## 12. Phase plan

Each phase has a gate. Do not cross a gate that has not passed.

### Phase 0 — Scaffold

Next.js + TypeScript + Tailwind v4 + ESLint + Prettier + Vitest. Repo structure per §13. Design tokens as CSS variables. Empty three-zone layout shell.
**Gate:** `npm run dev` serves the shell; `npm run lint && npm run test` passes with zero warnings.

### Phase 1 — Data pipeline

`scripts/prepare_data.py` with both sources, feature engineering, temporal split, model training, scoring, contribution computation, prefix-sum construction, artifact emission. `docs/model_card.md` written.
**Gate:** `npm run data:build` produces `public/data/dataset.json`; console prints AUC in the 0.88–0.94 band and fraud base rate within 0.05pp of target; artifact passes its own Zod schema.

### Phase 2 — Decisioning engine

All of §7 as pure TypeScript. Full test suite from §11.
**Gate:** all engine tests green, coverage >90%, property test passes across 1,000 random thresholds.

### Phase 3 — Console MVP

F1, F2, F3, F4 wired to the engine with a single global threshold pair.
**Gate:** slider drag re-renders in under 16ms (measure it with the Performance panel and record the figure in `DECISIONS.md`); displayed figures match engine unit test expectations for the same inputs.

### Phase 4 — Segmentation

F5 and F6. Segment resolution with `global` fallback. Uniform-vs-segmented comparison.
**Gate:** per-segment overrides produce a different and correct net value; the uniform/segmented delta is non-zero and explicable.

### Phase 5 — Explainability

F7, F8, F9. Reason code mapping layer with the full copy catalogue.
**Gate:** every transaction in a random sample of 100 renders four reason codes with no raw feature names leaking into the UI.

### Phase 6 — Finish

Accessibility pass, keyboard navigation, focus states, empty and error states, `prefers-reduced-motion`, responsive degradation, deploy.
**Gate:** Lighthouse accessibility ≥ 95; deployed URL loads and is interactive.

### Phase 7 — Portfolio artifacts

`README.md`, `DECISIONS.md`, ADRs, `docs/model_card.md`, and `docs/screenshots/` containing captures of: the default view, a high-threshold policy, a low-threshold policy, the segment table, and the transaction inspector.
**Gate:** a reader who has never seen the repo can understand what decision this tool supports within 30 seconds of opening the README.

**If time runs short, cut in this exact order:** F9, then F6, then F5's MCC dimension. Never cut Phases 2, 3, or 7.

---

## 13. Repo structure

```
/
├── README.md
├── DECISIONS.md
├── PLAN.md
├── OUT_OF_SCOPE.md
├── docs/
│   ├── model_card.md
│   ├── adr/
│   └── screenshots/
├── scripts/
│   ├── prepare_data.py
│   ├── sources/{synthetic.py,ulb.py}
│   └── requirements.txt
├── public/data/dataset.json
├── lib/
│   ├── engine/
│   │   ├── assumptions.ts
│   │   ├── policy.ts
│   │   ├── decide.ts
│   │   ├── economics.ts
│   │   ├── metrics.ts
│   │   ├── baselines.ts
│   │   ├── prefix.ts
│   │   └── __tests__/
│   ├── data/{loader.ts,schema.ts}
│   ├── explain/{reasonCodes.ts,catalogue.ts}
│   └── format/{currency.ts,number.ts}
├── store/policyStore.ts
├── components/
│   ├── controls/
│   ├── metrics/
│   ├── charts/
│   └── tables/
└── app/
```

---

## 14. Out of scope

Do not build: user accounts, a real-time transaction feed, model retraining in-app, alerting, case management, a rules-engine builder beyond thresholds, multi-currency, mobile-first layouts, or any export beyond a PNG of the money bridge.

---

## 15. Final instruction

When every gate has passed, print a completion report containing: the deployed URL, engine test coverage, measured slider re-render time, the model's AUC, the value-optimal global threshold your sweep found, and the confrontation metric at that threshold.

Then stop. Do not begin unrequested improvements.

# BUILD BRIEF — Fraud Decisioning Console

**Read this entire document before writing a single line of code.**

You are acting as Lead Engineer on a solo build. There is no one to ask questions of. Where this brief is silent, make the decision yourself, record it in `DECISIONS.md` with one sentence of rationale, and keep moving. Never stop to request clarification.

**Model split.** You are the orchestrator, running on Grok 4.6. Three subagents are defined in `.cursor/agents/`. Confirm they have loaded before Phase 0 and say so.

| Work | Runs on | How |
| --- | --- | --- |
| Architecture, data modelling, the economic model, design direction, phase planning, reading this brief | **You (Grok 4.6)** | Directly. Do not delegate judgement |
| Component code, engine functions, tests, styling | **Composer 2.5** | `implementer` subagent |
| Everything under `scripts/`, including the AUC calibration loop | **Composer 2.5** | `data-pipeline` subagent |
| Verifying a phase gate actually passed | Read-only check | `gate-verifier` subagent, at the end of every phase, before committing |

The division is judgement versus execution. You decide what to build and why; Composer builds it. When a subagent returns a spec ambiguity it resolved by judgement, review that decision — it may have quietly made an architectural choice that belongs to you.

Never commit a phase without running `gate-verifier` first, and never override a FAIL verdict without recording why in `DECISIONS.md`.

---

## 0. Agent operating protocol

Work in this loop, phase by phase. Do not skip steps.

1. **Plan** — before each phase, write the file-level plan into `PLAN.md` under that phase's heading.
2. **Build** — implement the phase.
3. **Verify** — run the phase's exit gate yourself, then invoke the `gate-verifier` subagent to check your claim independently. If either fails, fix before proceeding. Do not proceed on a failing gate.
4. **Commit** — one conventional commit per phase (`feat(engine): ...`).
5. **Report** — print a one-line status: `PHASE n COMPLETE — <gate result> — <files touched>`.

Hard rules:

- Never leave the repo in a non-building state at the end of a phase.
- Never write a placeholder, `TODO`, or stub that survives past the phase it was created in.
- Never invent an economic constant inline. Every number a human might argue with lives in one config file and is exposed in the UI.
- If you find yourself about to build something not in this brief, don't. Add it to `OUT_OF_SCOPE.md` instead.

---

## 1. What this is

A **fraud policy console** for a card issuer. It is the tool a fraud strategy PM or analyst uses to decide where to set decline thresholds, and to see — in dollars, immediately — what that decision costs and saves.

It is not a fraud detection model. It is not a dashboard of historical results. It is a **decision instrument**: move a control, watch the money move, understand the tradeoff you just made, and be able to defend it to a risk committee.

**The single job of the main screen:** make a person feel the tradeoff between fraud loss and false declines, with real numbers attached.

**Primary user:** fraud strategy analyst at a card issuer. Numerate, impatient, works in dense tools all day, will not tolerate decoration.

**The emotional core of the product** is one number: *for every fraudster we stop at this threshold, how many good customers do we decline?* At realistic fraud base rates this number is brutal, and surfacing it honestly is the whole point of the artifact.

---

## 2. Definition of done

The build is complete when all of these are true:

- [ ]  `npm install && npm run data:build && npm run dev` works from a clean clone with zero manual setup and zero credentials.
- [ ]  Moving any threshold control updates every metric on screen in under 16ms with 250,000 transactions loaded.
- [ ]  The decisioning engine is pure TypeScript with no React import, and has unit test coverage above 90% on statements.
- [ ]  Every economic assumption is visible and editable in the UI, with its default and its unit labelled.
- [ ]  Any single transaction can be inspected and shows ranked, human-readable reasons for its decision.
- [ ]  Two policies can be compared side by side with a signed delta on every metric.
- [ ]  The app is deployed to a public URL.
- [ ]  `README.md`, `DECISIONS.md`, and `docs/adr/*.md` exist and are written for a hiring manager, not a developer.
- [ ]  Lighthouse accessibility score ≥ 95.

---

## 3. Non-negotiable constraints

These exist because the failure modes they prevent are the ones that would ruin this artifact.

**Do not optimise the model.** A logistic regression with sensible features is correct and final. If you find yourself tuning hyperparameters, comparing classifiers, or chasing AUC, you have misunderstood the brief and are building a data science project. Print the model's metrics once, honestly, and move on. A mediocre model with an excellent decisioning layer is the goal.

**Do not add a backend, database, or authentication.** Static site. All decisioning math runs client-side.

**Do not add an LLM, chatbot, or "AI insights" panel.** The intelligence in this product is the economic model, not a text generator.

**Do not use pie charts, donut charts, 3D anything, gauge/speedometer charts, or animated number counters.**

**Do not put mock or hardcoded data anywhere in the UI layer.** All data flows from the built artifact through typed loaders.

**Do not silently assume an economic constant.** Interchange rate, dispute cost, attrition cost, step-up completion rates — all configurable, all labelled, all defaulted in one place.

---

## 4. Tech stack — decided, do not substitute

| Layer | Choice | Why |
| --- | --- | --- |
| Data prep | Python 3.11, pandas, scikit-learn, pyarrow | One-shot offline pipeline; scikit-learn's `LogisticRegression` gives us coefficients we need for explainability |
| Package mgmt (Python) | `uv` if available, else `venv` + `pip` with pinned `requirements.txt` | Reproducibility |
| App framework | Next.js 15 (App Router), static export | Zero-config deploy, no server needed |
| Language | TypeScript, `strict: true`, `noUncheckedIndexedAccess: true` | Engine correctness matters more than velocity here |
| Styling | Tailwind CSS **v3.4, pinned** with a custom token layer | Tokens defined once in CSS variables; see §9. **Pin `tailwindcss@3.4.x` explicitly in `package.json`.** v4 moved to CSS-first config (`@theme`, no `tailwind.config.js`) and mixing v3 and v4 patterns is the single most common way these builds break. Verify the installed version before writing any config, and do not upgrade mid-build |
| Components | Radix UI primitives (unstyled) styled by hand | shadcn/ui defaults are recognisable; use Radix directly for behaviour and a11y, style it yourself |
| Charts | Visx (`@visx/*`) | D3 power with React composition; Recharts cannot render the waterfall or the response curve to the standard required |
| State | Zustand | Policy state is global, read by many components, updated at 60fps. Context would re-render the world |
| Validation | Zod | Schema-validate the data artifact at load; fail loudly on shape mismatch |
| Testing | Vitest + `@testing-library/react`. Playwright **optional** — add only in Phase 6 and skip it if `npx playwright install` takes over two minutes | Engine tests carry the real weight; the browser smoke test is a nicety |
| Lint/format | ESLint (flat config) + Prettier |  |
| Deploy | Vercel via `next build` static export |  |

Do not add any dependency not listed here without recording it in `DECISIONS.md` with a justification.

---

## 5. Architecture — the load-bearing decision

**Scoring happens offline in Python. Decisioning happens live in the browser.**

This mirrors how it actually works at an issuer: model scoring is a batch/streaming concern owned by data science, while *policy* is a product surface that has to respond in real time. It also makes the app instant and free to host.

```
data/raw/                 → generated or downloaded source data
      ↓  scripts/prepare_data.py  (Python, run once)
      ↓  - feature engineering
      ↓  - train logistic regression
      ↓  - score every transaction
      ↓  - compute per-feature contributions
      ↓  - sort by score, build prefix-sum arrays per segment
public/data/dataset.json  → immutable, versioned artifact (columnar, gzipped by CDN)
      ↓  lib/data/loader.ts  (Zod-validated)
lib/engine/*.ts           → PURE TypeScript. No React. Fully unit tested.
      ↓
app/  + components/       → React reads engine output, renders. Contains no math.
```

### The performance mechanism — implement exactly this

Naive implementation re-scans all transactions on every slider tick. At 250k rows that is a janky slider and a bad demo.

Instead, in `prepare_data.py`:

1. Within each segment, sort transactions by `score` **descending**.
2. Emit, for each segment, parallel prefix-sum arrays over that sorted order:
    - `cumFraudCount[k]` — number of fraud transactions in the top *k* scores
    - `cumLegitCount[k]`
    - `cumFraudAmount[k]`
    - `cumLegitAmount[k]`
    - `scores[k]` — the sorted score array itself
3. In the browser, a threshold `t` maps to an index via binary search on `scores`. Every aggregate at that threshold is then an **O(1)** array lookup, and any band between two thresholds is a subtraction.

A full policy evaluation across all segments is therefore `O(S · log n)`. The slider stays at 60fps regardless of row count.

Store arrays as flat numeric arrays in the JSON artifact and hydrate into `Float64Array` / `Int32Array` on load. Do not store an array of objects — it will be 6× larger and slower to parse.

### Artifact size budget — this constrains the design, respect it

Emitting full per-transaction detail for 250,000 rows would produce a artifact in the hundreds of megabytes and make the page unusable. Split the artifact by what each part is actually for:

| Part | Rows | Contents |
| --- | --- | --- |
| `aggregates` | all 250,000, via prefix arrays | scores + the four prefix-sum arrays per segment. Numeric only. This is what every metric reads from |
| `detail` | **stratified sample of 5,000** | full transaction attributes and top-4 contributions, for the inspector (F7) and the declined-customer sample (F9) |

Stratify the detail sample so it over-represents the interesting cases: all-fraud is only ~875 rows at this base rate, so include every fraud transaction plus a random draw of genuine ones, and **store the sampling weights** so any rate computed from the detail table can be correctly reweighted. Never compute a headline metric from the sample — headline metrics come from the prefix arrays only.

**Hard budget: the total artifact must be under 12MB uncompressed.** Risk scores are integers (see section 6.4) so need no rounding; round amounts to 2 decimal places and contribution values to 4 before serialising. Print the final artifact size at the end of the build step and fail the phase gate if it exceeds budget.

---

## 6. Data strategy

### 6.1 The interpretability problem — read this carefully

The obvious public dataset (ULB `creditcard.csv`) has features `V1`–`V28` that are **anonymised principal components**. You cannot write a human-readable reason code from `V14`. Since explainability is a core requirement of this product, an anonymised dataset cannot be the primary source.

Therefore:

**Primary path — a calibrated synthetic generator with named, interpretable features.** This is the default and must run with zero setup.

**Secondary path — a real-data adapter** that ingests ULB `creditcard.csv` if the user drops it into `data/raw/`, runs the identical pipeline, and validates that the imbalance handling, threshold math, and metric computation behave the same on genuine data. Reason codes degrade gracefully to component labels in this mode. This proves the machinery is dataset-agnostic.

Implement both behind one interface:

```python
class TransactionSource(Protocol):
    def load(self) -> pd.DataFrame: ...   # returns canonical schema
```

- `-source=synthetic` (default) and `-source=ulb`. Detect the real file's presence and print which source is active.

### 6.2 Synthetic generator requirements

Seeded (`--seed=42`, deterministic). 250,000 transactions across 90 days. It must reproduce these properties, because they are what make the product problem real:

| Property | Target |
| --- | --- |
| Overall fraud rate | 0.35% of transactions |
| Fraud rate, card-not-present | ~4× the card-present rate |
| Amount distribution | Lognormal, median ≈ $42, p99 ≈ $1,800, long right tail |
| Fraud amount distribution | Bimodal: a cluster of low-value card-testing transactions ($1–$15) and a cluster of high-value cash-out attempts |
| Class separability | Deliberately imperfect. Target ROC-AUC in the 0.88–0.94 band. If your model exceeds 0.97 the problem is too easy and the demo is dishonest — add label noise and feature overlap until it lands in range |
| Segment skew | Fraud concentrated but not exclusive to specific MCCs, night hours, and new-account cohorts |

### 6.3 Canonical transaction schema

```
transaction_id      string
timestamp           ISO 8601
amount              float, USD
is_fraud            0 | 1              # ground truth
channel             "card_present" | "card_not_present"
mcc_group           "grocery" | "fuel" | "travel" | "digital_goods" | "electronics" | "gambling" | "other"
account_tenure_days int
amount_vs_p90       float              # this amount ÷ cardholder's trailing 90d p90 spend
txn_velocity_1h     int                # transactions on this card in the prior hour
distinct_mcc_24h    int
is_new_merchant     0 | 1              # first time this card used this merchant
hour_of_day         0–23
is_cross_border     0 | 1
```

Feature names are user-facing — they become reason codes. Name them for what a fraud analyst calls them, never for how they were computed.

### 6.4 Model requirements

`LogisticRegression(class_weight="balanced", max_iter=2000)` on standardised features. Temporal split: first 70 days train, last 20 days score and serve. No leakage — engineer trailing features using only prior data.

Print to console and write to `docs/model_card.md`: AUC, PR-AUC, base rate, coefficient table, confusion matrix at the median score. Do not tune beyond this.

### Score scaling — mandatory, do not threshold on raw probability

At a 0.35% base rate a logistic model produces probabilities crushed against zero: almost every transaction lands within a rounding error of the others, and a threshold control over [0,1] is dead across 99% of its travel. This is not a modelling flaw, it is what the arithmetic does at low base rates, and it is why no issuer sets policy on raw probability. Falcon and every comparable engine expose a bounded integer risk score instead.

Emit a **`risk_score` as an integer in [0, 999]** and use it everywhere downstream. Derive it from log-odds, not probability:

```
logit_i  = log(p_i / (1 - p_i))
score_i  = round(999 × (logit_i − min_logit) / (max_logit − min_logit))
```

Clip the logit range at the 0.1st and 99.9th percentiles before scaling so a single outlier cannot compress the rest of the distribution.

**Then verify the spread and fail the phase if it is bad:**

- No single score value may hold more than 5% of transactions
- The interquartile range must span at least 100 score points
- At least 400 of the 1,000 possible values must be occupied

If log-odds scaling still fails these checks, fall back to percentile-rank scaling (`score = round(999 × empirical CDF rank)`), which is uniform by construction. Record which method was used in `docs/model_card.md`.

This is a monotone transform, so AUC, ranking, and the prefix-sum architecture are all unaffected — nothing already built needs rebuilding. Integers also serialise smaller than floats, so the artifact will shrink.

**Per-transaction contributions** for explainability: for transaction *i*, feature *j*, contribution = `β_j × (x_ij − x̄_j)`. Store the top 4 by absolute value with their signed contributions in the artifact.

---

## 7. The domain model and the math

Implement this exactly. Every formula lives in `lib/engine/` and is unit tested against hand-computed fixtures.

### 7.1 Policy

A **Policy** is a named set of **Rules**. Each Rule targets a segment and sets two thresholds:

```tsx
type Rule = {
  segmentId: string;      // "global" or e.g. "cnp:high_value"
  reviewThreshold: number;  // integer risk score, [0,999]
  declineThreshold: number; // integer risk score, [0,999], must be >= reviewThreshold
};
```

Decision for transaction with score *s* under the rule matching its segment (most specific rule wins; `global` is the fallback):

| Condition | Decision |
| --- | --- |
| `s < reviewThreshold` | **APPROVE** |
| `reviewThreshold ≤ s < declineThreshold` | **STEP_UP** |
| `s ≥ declineThreshold` | **DECLINE** |

### 7.2 Step-up behaviour model

Step-up (a 3DS challenge) is not free and not perfect. Model it with three tunable assumptions:

- `stepUpCompletionLegit` — fraction of genuine customers who complete the challenge. Default **0.75**.
- `stepUpCompletionFraud` — fraction of fraudsters who defeat it. Default **0.05**.
- `stepUpOpsCost` — operational cost per challenge issued. Default **$0.10**.

A legitimate customer who abandons a challenge is a **lost sale caused by your policy**. Count it. This is the most commonly ignored cost in fraud strategy and surfacing it is a differentiator.

### 7.3 Economic assumptions (all tunable, all defaulted here)

Perspective is the **issuer**.

| Key | Default | Unit | Meaning |
| --- | --- | --- | --- |
| `interchangeRate` | 0.015 | fraction of amount | Revenue earned on an approved genuine transaction |
| `disputeOpsCost` | 25.00 | USD per case | Cost to handle a fraud dispute, independent of amount |
| `falseDeclineRelationshipCost` | 8.00 | USD per event | Modelled damage to the cardholder relationship from a wrongly declined transaction — reduced future spend, service contact, attrition risk |
| `abandonmentRelationshipCost` | 2.00 | USD per event | Softer version of the above for a challenge the customer abandoned |
| `stepUpOpsCost` | 0.10 | USD per challenge |  |
| `stepUpCompletionLegit` | 0.75 | fraction |  |
| `stepUpCompletionFraud` | 0.05 | fraction |  |

`falseDeclineRelationshipCost` is the most consequential and most arguable number in the entire product. Give it prominence in the UI, label it plainly ("What one wrongly declined customer costs us"), and make its effect on the recommended threshold visible. This dial is the thesis of the case study.

### 7.4 Outcome ledger

For each transaction, compute a signed dollar value:

| Truth | Decision | Value |
| --- | --- | --- |
| Genuine | Approve | `+ amount × interchangeRate` |
| Genuine | Step-up, completed | `+ amount × interchangeRate − stepUpOpsCost` |
| Genuine | Step-up, abandoned | `− stepUpOpsCost − abandonmentRelationshipCost` |
| Genuine | Decline | `− falseDeclineRelationshipCost` |
| Fraud | Approve | `− amount − disputeOpsCost` |
| Fraud | Step-up, defeated | `− amount − disputeOpsCost − stepUpOpsCost` |
| Fraud | Step-up, blocked | `− stepUpOpsCost` |
| Fraud | Decline | `0` (loss avoided) |

Step-up outcomes are computed in expectation using the completion rates, not sampled — the numbers must be deterministic.

Foregone interchange on declines is deliberately *not* double-counted; it is folded into `falseDeclineRelationshipCost`. Document this in a code comment so a reviewer sees the choice was made, not missed.

### 7.5 Metrics to compute and display

**Headline (always visible):**

1. **Net policy value** — sum of the ledger, in dollars over the scored window
2. **Fraud loss** — dollars of fraud approved, plus the same figure as **basis points of approved volume** (this is how issuers actually talk)
3. **False decline cost** — dollars, and the raw count of genuine customers declined
4. **Approval rate** — % of genuine transactions approved outright

**The confrontation metric — give it visual prominence:**

> **Good customers declined per fraudster stopped** = `falseDeclineCount ÷ trueDeclineCount`
> 

**Secondary panel:**

- Fraud detection rate by *value* (% of fraud dollars prevented) and by *count* — show both, they diverge sharply and that divergence is worth a paragraph in the case study
- Precision at decline
- Step-up rate and estimated abandonment count
- Total approved volume

### 7.6 Baselines

Always compute and offer as comparison:

- **No controls** — approve everything. Establishes the total fraud exposure.
- **Naive single threshold** — one global cut at score 500. This is the strawman most teams actually run.
- **Value-optimal global** — the single global threshold that maximises net value, found by sweeping. Compute it, mark it on the response curve.
- **Current policy** — whatever the user has configured.

Every headline metric displays a signed delta against the selected baseline.

---

## 8. Functional breakdown

### F1 — Policy control rail

Sliders for review and decline thresholds. Numeric entry alongside each slider (analysts type exact values). Keyboard accessible with arrow-key increments of 1 score point and shift-arrow of 10. Displays the current decision split (approve / step-up / decline counts) live.

### F2 — Headline metrics strip

The metrics in §7.5, each with: value, unit, delta vs selected baseline, and a one-line plain-language definition on hover or focus. Tabular numerals. Never animate the digits.

### F3 — The money bridge *(signature element — build this well)*

A waterfall chart decomposing net value from the "no controls" baseline to the current policy's net value.

**Construction — no charting library has a waterfall primitive, so build it directly.** Compute a running cumulative total across the steps below. Each step renders as a single `<Bar>` whose `y` is `yScale(max(runningBefore, runningAfter))` and whose height is `abs(yScale(runningBefore) − yScale(runningAfter))`, coloured by the sign of the step. First and last bars are absolute totals anchored at zero, not floating. Add thin connector lines between the top of one bar and the base of the next. Use `scaleBand` for x and `scaleLinear` for y. Write this as one component with the step array as its only prop, and unit test the bar-geometry function separately from the rendering — getting the floating-bar arithmetic wrong is the most likely visual bug in this build.

Steps:

```
No-controls baseline
  + fraud loss avoided
  − false decline cost
  − step-up ops cost
  − abandonment cost
  = Net policy value
```

Each bar is hoverable with its exact figure and the transaction count behind it. This single chart is the case study's hero image — it makes an abstract tradeoff legible in one glance.

### F4 — Threshold response curve

Net value plotted against decline threshold across the full [0,999] score range, with the current threshold marked and the value-optimal point marked. A second y-axis, or a linked small-multiple below, shows fraud loss and false decline cost as separate lines so the crossover is visible. This is where a user *sees* that the optimum is not at either extreme.

### F5 — Segment policy table

Rows = segments (channel × amount band, plus MCC group and new-account cohort). Columns = volume, fraud rate, current thresholds, net value contribution, and the confrontation metric per segment. Each row's thresholds are independently editable. A "uniform vs segmented" toggle shows the dollar value unlocked by segmentation — this is the strongest product argument in the whole tool.

### F6 — Scenario comparison

Save the current policy as a named scenario. Hold two scenarios side by side with a signed delta column on every metric. Persist scenarios to `localStorage`.

### F7 — Transaction inspector

Select any transaction — from a sample table, or by searching an ID. Show: amount, segment attributes, score, decision under current policy, and the top 4 ranked contributions rendered as plain-language reason codes with signed impact.

Reason code copy must be readable by a customer service representative. Map features to language like:

- "Amount is 6.2× this cardholder's usual ceiling"
- "Card-not-present at a merchant never used before"
- "4 transactions on this card in the past hour"
- "Transaction at 3am, outside this account's normal pattern"

Never render a raw feature name or a coefficient in the UI.

### F8 — Assumptions panel

Every constant from §7.3, editable, each with its unit, its default, and a reset control. Changing any assumption recomputes everything live. Include a visible note that these are modelled assumptions, not measured values — intellectual honesty is part of the artifact.

### F9 — Declined customer sample

A table of genuine transactions the current policy declines. Real-feeling detail: amount, merchant category, how long the account has been open. The purpose is to make the false-positive cost concrete rather than abstract — a number in a cell is easy to dismiss, a list of ordinary grocery transactions from five-year customers is not.

---

## 9. Design direction

### 9.1 The brief for the visual work

The subject is risk operations infrastructure. Its vernacular is dense numeric tables, monospaced figures, terminal-adjacent information density, and a total absence of persuasion — this is a tool for someone who already knows what they're looking at.

The design must therefore be **quiet, dense, and precise**. Spend all boldness on the money bridge (F3). Everything else recedes.

**Explicitly avoid** these three looks, which read as machine-generated defaults: cream background with high-contrast serif and terracotta accent; near-black with a single acid-green accent; broadsheet layout with hairline rules and zero border radius.

### 9.2 Tokens

Define once as CSS custom properties. Ship light and dark; default to dark (analysts run these tools all day).

```
Ground        #12161C   deep blue-graphite, not black
Surface       #1A1F27
Surface-raised#222833
Hairline      #2E3642
Text-primary  #E4E8EE
Text-muted    #8A94A6
Accent        #4A7CFF   used only for the active control and the current-policy marker

Semantic — decision states
Approve       #3E8E7E   desaturated sea
Step-up       #C08A2E   ochre
Decline       #C0504A   clay red

Semantic — money
Positive      #3E8E7E
Negative      #C0504A
```

Accessibility: decision state must never be encoded by colour alone. Every state carries a distinct glyph in tables (`✓` / `?` / `✕`) and a distinct fill pattern in charts. Verify all text pairs at 4.5:1 minimum.

### 9.3 Typography

- **IBM Plex Sans** for interface text. Chosen deliberately: it was designed for technical documentation and carries an institutional-engineering character that suits payments infrastructure, and it is not the Inter/Geist default.
- **IBM Plex Mono** for every number, without exception. All figures use `font-variant-numeric: tabular-nums` so columns align and digits do not jitter as values change.
- Scale: 11 / 12 / 14 / 16 / 20 / 28 / 40. Tight leading on data, generous on prose.
- Labels in sentence case. No all-caps except for a single eyebrow label per panel at 11px with 0.08em tracking.

### 9.4 Number formatting rules

- Currency abbreviated in headline positions (`$1.24M`, `$847K`), full precision in the tooltip and in tables.
- Always show the sign on deltas. Colour by direction, but also prefix with `▲`/`▼`.
- Basis points as `142 bps`, never as a percentage with four decimals.
- Percentages to one decimal.
- Counts with thousands separators.
- Never show more precision than the underlying model justifies.

### 9.5 Layout

Desktop-first, three zones. Minimum supported width 1280px; below that, stack gracefully but do not pretend this is a mobile product.

```
┌──────────────────────────────────────────────────────────────────┐
│ Policy name  ·  Baseline selector  ·  Save scenario  ·  Compare  │
├────────────┬─────────────────────────────────────┬───────────────┤
│            │  HEADLINE METRICS STRIP             │               │
│  POLICY    │  net value · fraud loss · false     │  TRANSACTION  │
│  CONTROLS  │  decline cost · approval rate       │  INSPECTOR    │
│            ├─────────────────────────────────────┤               │
│  thresholds│  THE MONEY BRIDGE (waterfall)       │  reason codes │
│  segments  │                                     │               │
│  assumption├─────────────────────────────────────┤  ─────────────│
│  dials     │  THRESHOLD RESPONSE CURVE           │  DECLINED     │
│            ├─────────────────────────────────────┤  CUSTOMER     │
│            │  SEGMENT POLICY TABLE               │  SAMPLE       │
└────────────┴─────────────────────────────────────┴───────────────┘
```

### 9.6 Motion

Almost none. Chart transitions of 150ms ease-out when the underlying policy changes, so the eye can track what moved. No page-load animation, no scroll reveals, no counting digits. Respect `prefers-reduced-motion` by disabling all transitions.

### 9.7 Copy

Write from the analyst's side of the screen. Name things by what the person controls, not by how the system works: "Decline above" not "declineThreshold". Empty and error states explain what happened and what to do — they do not apologise and they are never vague.

---

## 10. Engineering standards

- TypeScript `strict`, plus `noUncheckedIndexedAccess`. Zero `any`. Zero `@ts-ignore`.
- `lib/engine/` is pure: no React, no browser globals, no I/O. Every exported function is deterministic and total.
- Zod-validate the data artifact at load. On mismatch, fail with a message naming the offending field — never render partial garbage.
- Every economic constant lives in `lib/engine/assumptions.ts` with an exported `DEFAULT_ASSUMPTIONS` object and inline comments citing why each default was chosen.
- No magic numbers anywhere outside that file.
- Conventional Commits. One commit per phase minimum.
- One ADR per architectural decision in `docs/adr/NNN-title.md`, using the format: Context / Decision / Consequences. At minimum, write ADRs for: offline-scoring split, prefix-sum evaluation, synthetic-primary data strategy, issuer-perspective economics.
- `README.md` must open with what the tool is and what decision it supports — not with installation instructions.

---

## 11. Testing

**Engine (mandatory, >90% statements):**

- Hand-computed fixtures: a 10-transaction dataset where every outcome bucket in §7.4 is exercised and the expected net value is calculated by hand in the test file's comments.
- Boundary conditions: threshold at exactly 0, exactly 999, review == decline (step-up band collapses to zero width), review > decline (must throw).
- Prefix-sum correctness: property test asserting that prefix-sum evaluation equals a naive full-scan over 1,000 random thresholds drawn from [0,999]. This is the test that protects the core optimisation.
- Monotonicity: as the decline threshold rises, fraud loss must be non-decreasing and false-decline count non-increasing. Assert it.
- Baseline sanity: "no controls" net value must equal total interchange minus total fraud minus dispute costs.

**UI:** one Playwright smoke test — load, move the decline slider, assert the net value figure changed and no console errors occurred.

---

## 12. Phase plan

Each phase has a gate. Do not cross a gate that has not passed.

### Phase 0 — Scaffold

Next.js + TypeScript + Tailwind v4 + ESLint + Prettier + Vitest. Repo structure per §13. Design tokens as CSS variables. Empty three-zone layout shell.
**Gate:** `npm run dev` serves the shell; `npm run lint && npm run test` passes with zero warnings.

### Phase 1 — Data pipeline

`scripts/prepare_data.py` with both sources, feature engineering, temporal split, model training, scoring, contribution computation, prefix-sum construction, artifact emission. `docs/model_card.md` written.
**Gate:** `npm run data:build` produces `public/data/dataset.json`; console prints AUC in the 0.88–0.94 band and fraud base rate within 0.05pp of target; artifact passes its own Zod schema.

### Phase 2 — Decisioning engine

All of §7 as pure TypeScript. Full test suite from §11.
**Gate:** all engine tests green, coverage >90%, property test passes across 1,000 random thresholds.

### Phase 3 — Console MVP

F1, F2, F3, F4 wired to the engine with a single global threshold pair.
**Gate:** slider drag re-renders in under 16ms (measure it with the Performance panel and record the figure in `DECISIONS.md`); displayed figures match engine unit test expectations for the same inputs.

### Phase 4 — Segmentation

F5 and F6. Segment resolution with `global` fallback. Uniform-vs-segmented comparison.
**Gate:** per-segment overrides produce a different and correct net value; the uniform/segmented delta is non-zero and explicable.

### Phase 5 — Explainability

F7, F8, F9. Reason code mapping layer with the full copy catalogue.
**Gate:** every transaction in a random sample of 100 renders four reason codes with no raw feature names leaking into the UI.

### Phase 6 — Finish

Accessibility pass, keyboard navigation, focus states, empty and error states, `prefers-reduced-motion`, responsive degradation, deploy.
**Gate:** Lighthouse accessibility ≥ 95; deployed URL loads and is interactive.

### Phase 7 — Portfolio artifacts

`README.md`, `DECISIONS.md`, ADRs, `docs/model_card.md`, and `docs/screenshots/` containing captures of: the default view, a high-threshold policy, a low-threshold policy, the segment table, and the transaction inspector.
**Gate:** a reader who has never seen the repo can understand what decision this tool supports within 30 seconds of opening the README.

**If time runs short, cut in this exact order:** F9, then F6, then F5's MCC dimension. Never cut Phases 2, 3, or 7.

---

## 13. Repo structure

```
/
├── README.md
├── DECISIONS.md
├── PLAN.md
├── OUT_OF_SCOPE.md
├── docs/
│   ├── model_card.md
│   ├── adr/
│   └── screenshots/
├── scripts/
│   ├── prepare_data.py
│   ├── sources/{synthetic.py,ulb.py}
│   └── requirements.txt
├── public/data/dataset.json
├── lib/
│   ├── engine/
│   │   ├── assumptions.ts
│   │   ├── policy.ts
│   │   ├── decide.ts
│   │   ├── economics.ts
│   │   ├── metrics.ts
│   │   ├── baselines.ts
│   │   ├── prefix.ts
│   │   └── __tests__/
│   ├── data/{loader.ts,schema.ts}
│   ├── explain/{reasonCodes.ts,catalogue.ts}
│   └── format/{currency.ts,number.ts}
├── store/policyStore.ts
├── components/
│   ├── controls/
│   ├── metrics/
│   ├── charts/
│   └── tables/
└── app/
```

---

## 14. Out of scope

Do not build: user accounts, a real-time transaction feed, model retraining in-app, alerting, case management, a rules-engine builder beyond thresholds, multi-currency, mobile-first layouts, or any export beyond a PNG of the money bridge.

---

## 15. Final instruction

When every gate has passed, print a completion report containing: the deployed URL, engine test coverage, measured slider re-render time, the model's AUC, the value-optimal global threshold your sweep found, and the confrontation metric at that threshold.

Then stop. Do not begin unrequested improvements.