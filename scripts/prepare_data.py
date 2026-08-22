#!/usr/bin/env python3
"""Offline data pipeline: generate/load, train, calibrate, emit dataset.json."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    roc_auc_score,
)
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from sources.synthetic import SyntheticKnobs, SyntheticSource  # noqa: E402
from sources.ulb import ULBSource, ulb_feature_names  # noqa: E402

ARTIFACT_PATH = ROOT / "public/data/dataset.json"
MODEL_CARD_PATH = ROOT / "docs/model_card.md"
ARTIFACT_BUDGET = 12 * 1024 * 1024
DETAIL_ROWS = 5000
MCC_DUMMY_GROUPS = [
    "grocery",
    "fuel",
    "travel",
    "digital_goods",
    "electronics",
    "gambling",
]


@dataclass
class ModelBundle:
    feature_names: list[str]
    coef: np.ndarray
    intercept: float
    mean: np.ndarray
    scale: np.ndarray
    scaler: StandardScaler
    clf: LogisticRegression


@dataclass
class HoldoutMetrics:
    auc: float
    pr_auc: float
    base_rate: float
    confusion: dict[str, int]


# Locked from the seed=42 calibration search (difficulty 0.5). Do not rediscover.
LOCKED_SYNTHETIC_KNOBS = SyntheticKnobs(
    label_noise=0.24,
    feature_overlap=0.44,
    signal_strength=0.675,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build fraud decisioning dataset artifact")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--source",
        choices=["synthetic", "ulb", "auto"],
        default="auto",
        help="Data source (default: auto)",
    )
    parser.add_argument(
        "--skip-calibration",
        action="store_true",
        help="Reuse locked knobs from the seed=42 search instead of re-running the loop",
    )
    return parser.parse_args()


def resolve_source(source_arg: str) -> tuple[str, object]:
    ulb_available = ULBSource.is_available(ROOT / "data/raw/creditcard.csv")

    if source_arg == "auto":
        active = "ulb" if ulb_available else "synthetic"
    elif source_arg == "ulb":
        if not ulb_available:
            print(
                "ERROR: --source=ulb but data/raw/creditcard.csv is missing. "
                "Drop the ULB CSV into data/raw/ and retry.",
                file=sys.stderr,
            )
            sys.exit(1)
        active = "ulb"
    else:
        active = "synthetic"

    print(f"SOURCE active={active}")
    return active, ulb_available


def synthetic_feature_frame(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    out = pd.DataFrame(
        {
            "amount": df["amount"].to_numpy(dtype=np.float64),
            "amount_vs_p90": df["amount_vs_p90"].to_numpy(dtype=np.float64),
            "txn_velocity_1h": df["txn_velocity_1h"].to_numpy(dtype=np.float64),
            "distinct_mcc_24h": df["distinct_mcc_24h"].to_numpy(dtype=np.float64),
            "is_new_merchant": df["is_new_merchant"].to_numpy(dtype=np.float64),
            "is_cross_border": df["is_cross_border"].to_numpy(dtype=np.float64),
            "is_card_not_present": (df["channel"] == "card_not_present")
            .astype(np.float64)
            .to_numpy(),
            "hour_of_day": df["hour_of_day"].to_numpy(dtype=np.float64),
            "account_tenure_days": df["account_tenure_days"].to_numpy(dtype=np.float64),
        }
    )
    mcc = pd.get_dummies(df["mcc_group"], prefix="mcc", dtype=np.float64)
    for group in MCC_DUMMY_GROUPS:
        col = f"mcc_{group}"
        out[col] = mcc[col] if col in mcc.columns else 0.0
    feature_names = list(out.columns)
    return out, feature_names


def ulb_feature_frame(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    names = ulb_feature_names()
    out = df[names].astype(np.float64)
    return out, names


def train_model(
    x_train: np.ndarray,
    y_train: np.ndarray,
    feature_names: list[str],
) -> ModelBundle:
    scaler = StandardScaler()
    x_scaled = scaler.fit_transform(x_train)
    clf = LogisticRegression(class_weight="balanced", max_iter=2000)
    clf.fit(x_scaled, y_train)
    return ModelBundle(
        feature_names=feature_names,
        coef=clf.coef_[0].astype(np.float64),
        intercept=float(clf.intercept_[0]),
        mean=scaler.mean_.astype(np.float64),
        scale=scaler.scale_.astype(np.float64),
        scaler=scaler,
        clf=clf,
    )


def predict_scores(model: ModelBundle, x: np.ndarray) -> np.ndarray:
    x_scaled = model.scaler.transform(x)
    return model.clf.predict_proba(x_scaled)[:, 1]


def _spread_stats(scores: np.ndarray) -> dict[str, float]:
    n = int(scores.size)
    _unique, counts = np.unique(scores, return_counts=True)
    occupied = int(_unique.size)
    max_share = float(counts.max() / n)
    q25, q75 = np.percentile(scores.astype(np.float64), [25.0, 75.0])
    iqr = float(q75 - q25)
    return {"occupied": occupied, "iqr": iqr, "max_share": max_share, "n": n}


def _spread_ok(stats: dict[str, float]) -> bool:
    return (
        stats["max_share"] <= 0.05
        and stats["iqr"] >= 100.0
        and stats["occupied"] >= 400
    )


def _print_score_histogram(scores: np.ndarray, method: str, stats: dict[str, float]) -> None:
    print(
        f"SCORE_SPREAD method={method} occupied={int(stats['occupied'])}/1000 "
        f"iqr={stats['iqr']:.1f} max_share={stats['max_share'] * 100:.2f}%"
    )
    edges = list(range(0, 1000, 100)) + [1000]
    for lo, hi in zip(edges[:-1], edges[1:]):
        if hi == 1000:
            count = int(np.sum((scores >= lo) & (scores <= 999)))
            label = f"[{lo},999]"
        else:
            count = int(np.sum((scores >= lo) & (scores < hi)))
            label = f"[{lo},{hi})"
        print(f"SCORE_HIST {label} n={count} share={count / scores.size * 100:.2f}%")


def log_odds_risk_scores(probabilities: np.ndarray) -> np.ndarray:
    p = np.clip(probabilities.astype(np.float64), 1e-15, 1.0 - 1e-15)
    logit = np.log(p / (1.0 - p))
    lo = float(np.percentile(logit, 0.1))
    hi = float(np.percentile(logit, 99.9))
    if hi <= lo:
        raise RuntimeError("Logit range collapsed; cannot scale to [0, 999]")
    clipped = np.clip(logit, lo, hi)
    scores = np.rint(999.0 * (clipped - lo) / (hi - lo)).astype(np.int32)
    return np.clip(scores, 0, 999)


def percentile_rank_risk_scores(probabilities: np.ndarray) -> np.ndarray:
    n = int(probabilities.size)
    order = np.argsort(probabilities, kind="mergesort")
    ranks = np.empty(n, dtype=np.float64)
    ranks[order] = np.linspace(0.0, 1.0, n)
    return np.clip(np.rint(999.0 * ranks).astype(np.int32), 0, 999)


def to_risk_scores(probabilities: np.ndarray) -> tuple[np.ndarray, str, dict[str, float]]:
    scores = log_odds_risk_scores(probabilities)
    stats = _spread_stats(scores)
    method = "log_odds"
    if not _spread_ok(stats):
        print(
            "SCORE_SPREAD log_odds failed checks "
            f"(occupied={int(stats['occupied'])} iqr={stats['iqr']:.1f} "
            f"max_share={stats['max_share'] * 100:.2f}%) — falling back to percentile_rank"
        )
        scores = percentile_rank_risk_scores(probabilities)
        stats = _spread_stats(scores)
        method = "percentile_rank"
    if not _spread_ok(stats):
        raise RuntimeError(
            f"Score spread still failing after {method}: occupied={int(stats['occupied'])} "
            f"iqr={stats['iqr']:.1f} max_share={stats['max_share'] * 100:.2f}%"
        )
    return scores, method, stats


def evaluate_holdout(
    y_true: np.ndarray,
    scores: np.ndarray,
) -> HoldoutMetrics:
    auc = float(roc_auc_score(y_true, scores))
    pr_auc = float(average_precision_score(y_true, scores))
    base_rate = float(y_true.mean())
    preds = (scores >= 0.5).astype(np.int8)
    tn, fp, fn, tp = confusion_matrix(y_true, preds, labels=[0, 1]).ravel()
    return HoldoutMetrics(
        auc=auc,
        pr_auc=pr_auc,
        base_rate=base_rate,
        confusion={"tp": int(tp), "fp": int(fp), "tn": int(tn), "fn": int(fn)},
    )


def compute_contributions(
    model: ModelBundle,
    x_raw: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Return (top4_feature_names, top4_values) per row."""
    beta = model.coef / model.scale
    centered = x_raw - model.mean
    contribs = centered * beta[np.newaxis, :]
    n, p = contribs.shape
    names_out = np.empty((n, 4), dtype=object)
    vals_out = np.empty((n, 4), dtype=np.float64)
    abs_c = np.abs(contribs)
    top_idx = np.argpartition(-abs_c, kth=min(3, p - 1), axis=1)[:, :4]
    row_idx = np.arange(n)[:, None]
    sorted_order = np.argsort(-abs_c[row_idx, top_idx], axis=1)
    top_idx = top_idx[row_idx, sorted_order]
    for i in range(n):
        for j in range(4):
            idx = int(top_idx[i, j])
            names_out[i, j] = model.feature_names[idx]
            vals_out[i, j] = float(contribs[i, idx])
    return names_out, vals_out


def amount_band(amount: float) -> str:
    if amount < 25:
        return "low"
    if amount <= 200:
        return "mid"
    return "high"


def tenure_band(days: int) -> str:
    return "new" if days < 90 else "established"


def assign_segment_ids(score_df: pd.DataFrame) -> pd.Series:
    amounts = score_df["amount"].to_numpy(dtype=np.float64)
    tenure = score_df["account_tenure_days"].to_numpy(dtype=np.int32)
    amt_band = np.where(amounts < 25, "low", np.where(amounts <= 200, "mid", "high"))
    ten_band = np.where(tenure < 90, "new", "established")
    return (
        score_df["channel"].astype(str)
        + ":"
        + pd.Series(amt_band, index=score_df.index).astype(str)
        + ":"
        + score_df["mcc_group"].astype(str)
        + ":"
        + pd.Series(ten_band, index=score_df.index).astype(str)
    )


def build_segments(score_df: pd.DataFrame) -> list[dict]:
    segments: list[dict] = []
    score_df = score_df.copy()
    score_df["segment_id"] = assign_segment_ids(score_df)
    score_df["score"] = score_df["score"].astype(np.int32)
    score_df["amount"] = score_df["amount"].round(2)

    for seg_id, group in score_df.groupby("segment_id", sort=True):
        group = group.sort_values("score", ascending=False, kind="mergesort")
        n = len(group)
        if n == 0:
            continue
        parts = seg_id.split(":")
        channel, amt_band, mcc, ten_band = parts
        fraud = group["is_fraud"].to_numpy(dtype=np.int64)
        legit = 1 - fraud
        amounts = group["amount"].to_numpy(dtype=np.float64)
        scores = group["score"].to_numpy(dtype=np.int32)

        segments.append(
            {
                "id": seg_id,
                "channel": channel,
                "amountBand": amt_band,
                "mccGroup": mcc,
                "tenureBand": ten_band,
                "n": n,
                "scores": scores.tolist(),
                "cumFraudCount": np.cumsum(fraud).astype(int).tolist(),
                "cumLegitCount": np.cumsum(legit).astype(int).tolist(),
                "cumFraudAmount": np.cumsum(fraud * amounts).round(2).tolist(),
                "cumLegitAmount": np.cumsum(legit * amounts).round(2).tolist(),
            }
        )
    return segments


def build_detail(
    score_df: pd.DataFrame,
    contrib_names: np.ndarray,
    contrib_vals: np.ndarray,
    seed: int,
) -> dict:
    score_df = score_df.reset_index(drop=True)
    fraud_idx = np.flatnonzero(score_df["is_fraud"].to_numpy() == 1)
    genuine_idx = np.flatnonzero(score_df["is_fraud"].to_numpy() == 0)
    n_fraud = len(fraud_idx)
    n_genuine_needed = DETAIL_ROWS - n_fraud
    if n_genuine_needed < 0:
        raise ValueError(f"Fraud rows {n_fraud} exceed detail budget {DETAIL_ROWS}")

    rng = np.random.default_rng(seed + 17)
    if n_genuine_needed > 0:
        chosen_genuine = rng.choice(genuine_idx, size=n_genuine_needed, replace=False)
    else:
        chosen_genuine = np.array([], dtype=np.int64)

    detail_positions = np.concatenate([fraud_idx, chosen_genuine])
    detail_df = score_df.iloc[detail_positions].copy()
    detail_df = detail_df.sort_values("score", ascending=False, kind="mergesort").reset_index(drop=True)

    if len(detail_df) != DETAIL_ROWS:
        raise ValueError(f"Detail sample size {len(detail_df)} != {DETAIL_ROWS}")

    n_genuine_score = len(genuine_idx)
    n_genuine_sampled = len(chosen_genuine)
    genuine_weight = float(n_genuine_score / max(n_genuine_sampled, 1))
    weights = np.where(detail_df["is_fraud"].to_numpy() == 1, 1.0, genuine_weight)

    id_to_pos = {tid: i for i, tid in enumerate(score_df["transaction_id"].to_numpy())}
    positions = np.array([id_to_pos[tid] for tid in detail_df["transaction_id"].to_numpy()])

    cf = contrib_names[positions].tolist()
    cv = np.round(contrib_vals[positions], 6).tolist()

    return {
        "transaction_id": detail_df["transaction_id"].tolist(),
        "timestamp": detail_df["timestamp"].tolist(),
        "amount": detail_df["amount"].round(2).tolist(),
        "is_fraud": detail_df["is_fraud"].astype(int).tolist(),
        "channel": detail_df["channel"].tolist(),
        "mcc_group": detail_df["mcc_group"].tolist(),
        "account_tenure_days": detail_df["account_tenure_days"].astype(int).tolist(),
        "amount_vs_p90": detail_df["amount_vs_p90"].round(6).tolist(),
        "txn_velocity_1h": detail_df["txn_velocity_1h"].astype(int).tolist(),
        "distinct_mcc_24h": detail_df["distinct_mcc_24h"].astype(int).tolist(),
        "is_new_merchant": detail_df["is_new_merchant"].astype(int).tolist(),
        "hour_of_day": detail_df["hour_of_day"].astype(int).tolist(),
        "is_cross_border": detail_df["is_cross_border"].astype(int).tolist(),
        "score": detail_df["score"].astype(int).tolist(),
        "weight": [float(w) for w in weights],
        "contrib_features": cf,
        "contrib_values": cv,
    }


def write_model_card(
    metrics: HoldoutMetrics,
    model: ModelBundle,
    n_score: int,
    n_detail: int,
    n_train: int,
    source: str,
    score_method: str,
    spread: dict[str, float],
    median_confusion: dict[str, int],
    median_score: int,
) -> None:
    MODEL_CARD_PATH.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        "# Model card",
        "",
        "Holdout metrics from the final calibrated logistic regression (temporal split).",
        "",
        "## Summary",
        "",
        f"- **Source:** {source}",
        f"- **ROC-AUC:** {metrics.auc:.4f}",
        f"- **PR-AUC:** {metrics.pr_auc:.4f}",
        f"- **Base rate (holdout):** {metrics.base_rate:.4f} ({metrics.base_rate * 100:.2f}%)",
        f"- **Train rows:** {n_train:,}",
        f"- **Score rows:** {n_score:,}",
        f"- **Detail sample rows:** {n_detail:,}",
        "",
        "## Risk score",
        "",
        f"- **Method:** `{score_method}` (integer in [0, 999])",
        f"- **Occupied values:** {int(spread['occupied'])} / 1000",
        f"- **IQR span:** {spread['iqr']:.1f} score points",
        f"- **Largest single-value share:** {spread['max_share'] * 100:.2f}%",
        "",
        "## Confusion matrix at probability 0.5 (model identity)",
        "",
        "| | Predicted fraud | Predicted genuine |",
        "| --- | ---: | ---: |",
        f"| Actual fraud | {metrics.confusion['tp']:,} | {metrics.confusion['fn']:,} |",
        f"| Actual genuine | {metrics.confusion['fp']:,} | {metrics.confusion['tn']:,} |",
        "",
        f"## Confusion matrix at median risk score ({median_score})",
        "",
        "| | Predicted fraud | Predicted genuine |",
        "| --- | ---: | ---: |",
        f"| Actual fraud | {median_confusion['tp']:,} | {median_confusion['fn']:,} |",
        f"| Actual genuine | {median_confusion['fp']:,} | {median_confusion['tn']:,} |",
        "",
        "## Coefficients (standardised features)",
        "",
        "| Feature | Coefficient |",
        "| --- | ---: |",
    ]
    for name, coef in zip(model.feature_names, model.coef):
        lines.append(f"| {name} | {coef:.6f} |")
    lines.extend(
        [
            f"| (intercept) | {model.intercept:.6f} |",
            "",
            "## Prefix arrays",
            "",
            "Per-segment arrays are length *n* where `cumFraudCount[i]` counts fraud among "
            "the first *i+1* rows after sorting by integer risk_score descending within the segment.",
            "",
        ]
    )
    MODEL_CARD_PATH.write_text("\n".join(lines), encoding="utf-8")


def _knobs_from_difficulty(difficulty: float) -> SyntheticKnobs:
    d = float(np.clip(difficulty, 0.0, 1.0))
    return SyntheticKnobs(
        label_noise=d * 0.48,
        feature_overlap=d * 0.88,
        signal_strength=max(0.2, 1.0 - d * 0.65),
    )


def calibrate_synthetic(seed: int) -> tuple[pd.DataFrame, SyntheticKnobs, int, SyntheticBase]:
    base = SyntheticSource(seed).build_base()
    max_iters = 12
    best_knobs = _knobs_from_difficulty(0.0)
    best_df: pd.DataFrame | None = None
    iteration = 0

    lo, hi = 0.0, 1.0

    while iteration < max_iters:
        iteration += 1
        difficulty = (lo + hi) / 2.0 if iteration > 1 else 0.0
        knobs = _knobs_from_difficulty(difficulty)
        df = SyntheticSource(seed).materialize(base, knobs)
        metrics = _quick_holdout_metrics(df)

        print(
            f"CALIBRATION iter={iteration} auc={metrics.auc:.4f} pr_auc={metrics.pr_auc:.4f} "
            f"base_rate={metrics.base_rate:.4f} label_noise={knobs.label_noise:.4f} "
            f"feature_overlap={knobs.feature_overlap:.4f}"
        )

        if 0.88 <= metrics.auc <= 0.94:
            best_knobs = knobs
            best_df = df
            break

        if metrics.auc > 0.94:
            lo = difficulty
        else:
            hi = difficulty

    if best_df is None:
        # Final attempt at midpoint of remaining interval
        iteration += 1
        difficulty = (lo + hi) / 2.0
        knobs = _knobs_from_difficulty(difficulty)
        df = SyntheticSource(seed).materialize(base, knobs)
        metrics = _quick_holdout_metrics(df)
        print(
            f"CALIBRATION iter={iteration} auc={metrics.auc:.4f} pr_auc={metrics.pr_auc:.4f} "
            f"base_rate={metrics.base_rate:.4f} label_noise={knobs.label_noise:.4f} "
            f"feature_overlap={knobs.feature_overlap:.4f}"
        )
        if 0.88 <= metrics.auc <= 0.94:
            best_knobs = knobs
            best_df = df
        else:
            raise RuntimeError(
                f"Calibration failed after {iteration} iterations — AUC still outside [0.88, 0.94]"
            )

    return best_df, best_knobs, iteration, base


def _quick_holdout_metrics(df: pd.DataFrame) -> HoldoutMetrics:
    train_df = df[df["_is_score_window"] == 0]
    score_df = df[df["_is_score_window"] == 1]
    x_frame, names = synthetic_feature_frame(df)
    x_train = x_frame.loc[train_df.index].to_numpy()
    y_train = train_df["is_fraud"].to_numpy()
    x_score = x_frame.loc[score_df.index].to_numpy()
    y_score = score_df["is_fraud"].to_numpy()
    model = train_model(x_train, y_train, names)
    scores = predict_scores(model, x_score)
    return evaluate_holdout(y_score, scores)


def run_pipeline(seed: int, source: str, skip_calibration: bool) -> None:
    active, ulb_available = resolve_source(source)

    if active == "synthetic":
        if skip_calibration:
            base = SyntheticSource(seed).build_base()
            knobs = LOCKED_SYNTHETIC_KNOBS
            df = SyntheticSource(seed).materialize(base, knobs)
            cal_iters = 0
            print(
                "CALIBRATION skipped — locked knobs from seed=42 search "
                f"label_noise={knobs.label_noise:.4f} feature_overlap={knobs.feature_overlap:.4f} "
                f"signal_strength={knobs.signal_strength:.4f}"
            )
        else:
            df, knobs, cal_iters, _base = calibrate_synthetic(seed)
            print(
                f"CALIBRATION locked label_noise={knobs.label_noise:.4f} "
                f"feature_overlap={knobs.feature_overlap:.4f} "
                f"signal_strength={knobs.signal_strength:.4f} after {cal_iters} iteration(s)"
            )
        feature_fn = synthetic_feature_frame
    else:
        df = ULBSource(ROOT / "data/raw/creditcard.csv").load()
        feature_fn = lambda d: ulb_feature_frame(d)  # noqa: E731
        cal_iters = 0

    train_df = df[df["_is_score_window"] == 0]
    score_df = df[df["_is_score_window"] == 1].copy()
    n_train = len(train_df)
    n_score = len(score_df)

    if active == "synthetic" and n_score != 250_000:
        raise ValueError(f"Expected 250,000 score rows, got {n_score}")

    x_frame, feature_names = feature_fn(df)
    x_train = x_frame.loc[train_df.index].to_numpy()
    y_train = train_df["is_fraud"].to_numpy()
    x_score = x_frame.loc[score_df.index].to_numpy()
    y_score = score_df["is_fraud"].to_numpy()

    model = train_model(x_train, y_train, feature_names)
    probabilities = predict_scores(model, x_score)
    metrics = evaluate_holdout(y_score, probabilities)

    if not (0.88 <= metrics.auc <= 0.94):
        raise RuntimeError(
            f"Final holdout AUC {metrics.auc:.4f} outside [0.88, 0.94] — rebuild required"
        )

    risk_scores, score_method, spread = to_risk_scores(probabilities)
    _print_score_histogram(risk_scores, score_method, spread)
    median_score = int(np.median(risk_scores))
    tn, fp, fn, tp = confusion_matrix(
        y_score, (risk_scores >= median_score).astype(np.int8), labels=[0, 1]
    ).ravel()
    median_confusion = {"tp": int(tp), "fp": int(fp), "tn": int(tn), "fn": int(fn)}

    score_df["score"] = risk_scores
    contrib_names, contrib_vals = compute_contributions(model, x_score)
    segments = build_segments(score_df)
    detail = build_detail(score_df, contrib_names, contrib_vals, seed)

    artifact = {
        "version": 1,
        "source": active,
        "seed": seed,
        "nScore": n_score,
        "nDetail": DETAIL_ROWS,
        "nTrain": n_train,
        "model": {
            "auc": round(metrics.auc, 6),
            "prAuc": round(metrics.pr_auc, 6),
            "baseRate": round(metrics.base_rate, 6),
            "featureNames": model.feature_names,
            "coefficients": [float(c) for c in model.coef],
            "intercept": float(model.intercept),
            "featureMeans": [float(m) for m in model.mean],
            "featureStds": [float(s) for s in model.scale],
            "confusionAt05": metrics.confusion,
            "scoreMethod": score_method,
            "scoreOccupied": int(spread["occupied"]),
            "scoreIqr": round(spread["iqr"], 2),
            "scoreMaxShare": round(spread["max_share"], 6),
        },
        "segments": segments,
        "detail": detail,
    }

    ARTIFACT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(artifact, separators=(",", ":"))
    ARTIFACT_PATH.write_text(payload, encoding="utf-8")
    nbytes = len(payload.encode("utf-8"))
    mb = nbytes / (1024 * 1024)

    print(
        f"FINAL auc={metrics.auc:.4f} pr_auc={metrics.pr_auc:.4f} "
        f"base_rate={metrics.base_rate:.4f} n_score={n_score} n_detail={DETAIL_ROWS} "
        f"n_train={n_train}"
    )
    print(f"ARTIFACT bytes={nbytes} mb={mb:.2f}")

    if nbytes >= ARTIFACT_BUDGET:
        raise RuntimeError(
            f"Artifact size {mb:.2f} MB exceeds budget of {ARTIFACT_BUDGET / (1024 * 1024):.0f} MB"
        )

    write_model_card(
        metrics,
        model,
        n_score,
        DETAIL_ROWS,
        n_train,
        active,
        score_method,
        spread,
        median_confusion,
        median_score,
    )


def main() -> None:
    args = parse_args()
    run_pipeline(args.seed, args.source, args.skip_calibration)


if __name__ == "__main__":
    main()
