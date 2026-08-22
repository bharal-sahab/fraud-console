# Model card

Holdout metrics from the final calibrated logistic regression (temporal split).

## Summary

- **Source:** synthetic
- **ROC-AUC:** 0.8827
- **PR-AUC:** 0.5774
- **Base rate (holdout):** 0.0035 (0.35%)
- **Train rows:** 875,000
- **Score rows:** 250,000
- **Detail sample rows:** 5,000

## Risk score

- **Method:** `percentile_rank` (integer in [0, 999])
- **Occupied values:** 1000 / 1000
- **IQR span:** 499.0 score points
- **Largest single-value share:** 0.10%

## Confusion matrix at probability 0.5 (model identity)

| | Predicted fraud | Predicted genuine |
| --- | ---: | ---: |
| Actual fraud | 665 | 210 |
| Actual genuine | 220 | 248,905 |

## Confusion matrix at median risk score (499)

| | Predicted fraud | Predicted genuine |
| --- | ---: | ---: |
| Actual fraud | 772 | 103 |
| Actual genuine | 124,478 | 124,647 |

## Coefficients (standardised features)

| Feature | Coefficient |
| --- | ---: |
| amount | 0.032539 |
| amount_vs_p90 | 0.014009 |
| txn_velocity_1h | 0.303905 |
| distinct_mcc_24h | -0.182458 |
| is_new_merchant | -0.601374 |
| is_cross_border | -0.041305 |
| is_card_not_present | 0.018884 |
| hour_of_day | -0.030311 |
| account_tenure_days | 0.058196 |
| mcc_grocery | -0.004102 |
| mcc_fuel | 0.046003 |
| mcc_travel | 0.030345 |
| mcc_digital_goods | 0.037500 |
| mcc_electronics | -0.002929 |
| mcc_gambling | -0.040766 |
| (intercept) | -11.633538 |

## Prefix arrays

Per-segment arrays are length *n* where `cumFraudCount[i]` counts fraud among the first *i+1* rows after sorting by integer risk_score descending within the segment.
