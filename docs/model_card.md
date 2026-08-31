# Model card

Holdout metrics from the final calibrated logistic regression (temporal split).

## Summary

- **Source:** synthetic
- **ROC-AUC:** 0.8944
- **PR-AUC:** 0.1336
- **Base rate (holdout):** 0.0035 (0.35%)
- **Train rows:** 875,000
- **Score rows:** 250,000
- **Detail sample rows:** 5,000
- **CNP vs CP fraud-rate ratio:** 6.59×

## Risk score

- **Method:** `log_odds` (integer in [0, 999])
- **Occupied values:** 981 / 1000
- **IQR span:** 214.0 score points
- **Largest single-value share:** 0.32%

## Confusion matrix at probability 0.5 (model identity)

| | Predicted fraud | Predicted genuine |
| --- | ---: | ---: |
| Actual fraud | 660 | 215 |
| Actual genuine | 31,124 | 218,001 |

## Confusion matrix at median risk score (230)

| | Predicted fraud | Predicted genuine |
| --- | ---: | ---: |
| Actual fraud | 829 | 46 |
| Actual genuine | 124,571 | 124,554 |

## Coefficients (standardised features)

| Feature | Coefficient |
| --- | ---: |
| amount | -0.020132 |
| amount_vs_p90 | 0.239666 |
| txn_velocity_1h | 0.394446 |
| distinct_mcc_24h | 0.327850 |
| is_new_merchant | 0.019763 |
| is_cross_border | -0.006820 |
| is_card_not_present | 0.949602 |
| hour_of_day | -0.453276 |
| account_tenure_days | -0.049777 |
| mcc_grocery | 0.028486 |
| mcc_fuel | 0.032373 |
| mcc_travel | 0.010461 |
| mcc_digital_goods | 0.613540 |
| mcc_electronics | -0.035762 |
| mcc_gambling | 0.397230 |
| (intercept) | -1.357396 |

## Prefix arrays

Per-segment arrays are length *n* where `cumFraudCount[i]` counts fraud among the first *i+1* rows after sorting by integer risk_score descending within the segment.

Atomic segments are **channel × amount band** (6 cells). Dummy `mccGroup=other` /
`tenureBand=established` keep the Zod segment shape. A segment with fewer than 30
fraud events in the training window falls back to the global threshold; that support
rule is applied when measuring out-of-sample unlock on the serving window.

## Serving-window value-optimal (single cut)

- **Threshold:** 699
- **Precision / declined-band fraud rate:** 19.7%
- **Confrontation:** 4.07
- **Net value:** $454,819.88

## Out-of-sample segmentation unlock

Segment thresholds are fit on the training window (min-support 30 fraud) and
evaluated on the held-out serving window against the training-window global cut.

- **Training global threshold:** 730
- **Serving uniform net:** $454,545.15
- **Serving segmented net:** $457,754.70
- **Unlock:** $3,209.55 (0.706% of |net|)

This unlock is under 1% of net value and is not a material win.
