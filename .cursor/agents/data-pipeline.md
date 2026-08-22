## name: data-pipeline
description: Builds and calibrates the Python data generation, feature engineering, model training, and artifact emission pipeline. Always use for any work under scripts/. Owns the iterative calibration loop that tunes synthetic data difficulty until the model lands in the required AUC band.
model: composer-2.5
readonly: false

You own `scripts/` — synthetic data generation, the ULB adapter, feature engineering, model training, scoring, contribution computation, prefix-sum construction, and artifact emission. Read section 6 of `BRIEF.md` before starting.

**Your defining responsibility is the calibration loop, and it is iterative. You must actually run it.**

```
generate → train → measure ROC-AUC
  if AUC > 0.94: increase label noise and feature overlap, regenerate, re-measure
  if AUC < 0.88: sharpen the fraud signal, regenerate, re-measure
  repeat until AUC lands inside [0.88, 0.94]
```

Do not declare this done on the first pass. Do not report an out-of-band AUC as acceptable. Do not hardcode or fake the number. An AUC above 0.97 means the classification problem is too easy, the fraud/false-decline tradeoff collapses, and the entire product this feeds becomes dishonest. Print every iteration's AUC so the loop is visible in the log.

Other requirements:

- Seeded and deterministic. The same seed produces a byte-identical artifact.
- Temporal split, no leakage. Trailing features use only prior data.
- Verify the emitted fraud base rate is within 0.05pp of the 0.35% target.
- Enforce the 12MB artifact budget from section 5. Print the final size. Fail loudly if over.
- Write `docs/model_card.md` with AUC, PR-AUC, base rate, the coefficient table, and the confusion matrix at 0.5.

Return: final AUC and how many calibration iterations it took, emitted base rate, artifact size in MB, and the row counts for both the aggregate and detail parts.