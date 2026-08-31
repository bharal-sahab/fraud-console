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

from sources.synthetic import SyntheticBase, SyntheticKnobs, SyntheticSource  # noqa: E402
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


# Locked from the seed=42 overlap-all search. Do not rediscover.
LOCKED_SYNTHETIC_KNOBS = SyntheticKnobs(
    label_noise=0.02,
    feature_overlap=0.36,
    signal_strength=1.00,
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


def log_odds_from_reference(reference_p: np.ndarray, target_p: np.ndarray) -> np.ndarray:
    def logit(p: np.ndarray) -> np.ndarray:
        clipped = np.clip(p.astype(np.float64), 1e-15, 1.0 - 1e-15)
        return np.log(clipped / (1.0 - clipped))

    ref = logit(reference_p)
    lo = float(np.percentile(ref, 0.1))
    hi = float(np.percentile(ref, 99.9))
    if hi <= lo:
        raise RuntimeError("Logit range collapsed; cannot scale to [0, 999]")
    tgt = np.clip(logit(target_p), lo, hi)
    scores = np.rint(999.0 * (tgt - lo) / (hi - lo)).astype(np.int32)
    return np.clip(scores, 0, 999)


def to_shared_risk_scores(
    train_p: np.ndarray,
    all_p: np.ndarray,
    serve_mask: np.ndarray,
) -> tuple[np.ndarray, str, dict[str, float]]:
    all_scores = log_odds_from_reference(train_p, all_p)
    serve_scores = all_scores[serve_mask]
    stats = _spread_stats(serve_scores)
    method = "log_odds_train"
    if not _spread_ok(stats):
        print(
            "SCORE_SPREAD log_odds_train failed checks "
            f"(occupied={int(stats['occupied'])} iqr={stats['iqr']:.1f} "
            f"max_share={stats['max_share'] * 100:.2f}%) — falling back to pooled percentile_rank"
        )
        all_scores = percentile_rank_risk_scores(all_p)
        serve_scores = all_scores[serve_mask]
        stats = _spread_stats(serve_scores)
        method = "percentile_rank_pooled"
    if not _spread_ok(stats):
        raise RuntimeError(
            f"Score spread still failing after {method}: occupied={int(stats['occupied'])} "
            f"iqr={stats['iqr']:.1f} max_share={stats['max_share'] * 100:.2f}%"
        )
    return all_scores, method, stats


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


GRAIN_CHANNEL_AMOUNT = "channel_amount_band"
GRAIN_CHANNEL_MCC_TIER = "channel_mcc_risk_tier"
# Locked after the seed=42 OOS comparison of the two 6-cell grains.
LOCKED_SEGMENT_GRAIN = GRAIN_CHANNEL_AMOUNT

MCC_RISK_TIER = {
    "gambling": "high",
    "digital_goods": "high",
    "electronics": "medium",
    "travel": "medium",
    "grocery": "low",
    "fuel": "low",
    "other": "low",
}
# Zod amountBand is low|mid|high; MCC "medium" maps to mid.
TIER_TO_AMOUNT_BAND = {"low": "low", "medium": "mid", "mid": "mid", "high": "high"}
GRAIN_LABELS = {
    GRAIN_CHANNEL_AMOUNT: "channel × amount band",
    GRAIN_CHANNEL_MCC_TIER: "channel × MCC risk tier",
}


def amount_band(amount: float) -> str:
    if amount < 25:
        return "low"
    if amount <= 200:
        return "mid"
    return "high"


def tenure_band(days: int) -> str:
    return "new" if days < 90 else "established"


def assign_segment_ids(df: pd.DataFrame, grain: str = GRAIN_CHANNEL_AMOUNT) -> pd.Series:
    channel = df["channel"].astype(str)
    if grain == GRAIN_CHANNEL_MCC_TIER:
        tier = df["mcc_group"].map(lambda m: MCC_RISK_TIER.get(str(m), "low"))
        return channel + ":" + tier.astype(str)
    amounts = df["amount"].to_numpy(dtype=np.float64)
    amt_band = np.where(amounts < 25, "low", np.where(amounts <= 200, "mid", "high"))
    return channel + ":" + pd.Series(amt_band, index=df.index).astype(str)


def build_segments(
    score_df: pd.DataFrame, grain: str = GRAIN_CHANNEL_AMOUNT
) -> list[dict]:
    segments: list[dict] = []
    score_df = score_df.copy()
    score_df["segment_id"] = assign_segment_ids(score_df, grain)
    score_df["score"] = score_df["score"].astype(np.int32)
    score_df["amount"] = score_df["amount"].round(2)

    for seg_id, group in score_df.groupby("segment_id", sort=True):
        group = group.sort_values("score", ascending=False, kind="mergesort")
        n = len(group)
        if n == 0:
            continue
        parts = str(seg_id).split(":")
        channel = parts[0]
        second = parts[1] if len(parts) > 1 else "mid"
        amt_band = TIER_TO_AMOUNT_BAND.get(second, "mid")
        mcc = "other"
        ten_band = "established"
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
                "cumLegitAmount": np.cumsum((1 - fraud) * amounts).round(2).tolist(),
            }
        )
    return segments

    for seg_id, group in score_df.groupby("segment_id", sort=True):
        group = group.sort_values("score", ascending=False, kind="mergesort")
        n = len(group)
        if n == 0:
            continue
        parts = str(seg_id).split(":")
        channel = parts[0]
        second = parts[1] if len(parts) > 1 else "mid"
        amt_band = TIER_TO_AMOUNT_BAND.get(second, "mid")
        mcc = "other"
        ten_band = "established"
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


ASSUMPTIONS = {
    "interchangeRate": 0.015,
    "disputeOpsCost": 25.0,
    "falseDeclineRelationshipCost": 8.0,
    "abandonmentRelationshipCost": 2.0,
    "stepUpOpsCost": 0.10,
    "stepUpCompletionLegit": 0.75,
    "stepUpCompletionFraud": 0.05,
}
MIN_TRAIN_FRAUD = 30


def _prefix_at(scores: np.ndarray, fraud: np.ndarray, legit: np.ndarray, fraud_amt: np.ndarray, legit_amt: np.ndarray, threshold: int) -> dict[str, float]:
    if scores.size == 0:
        return {"fraudCount": 0, "legitCount": 0, "fraudAmount": 0.0, "legitAmount": 0.0}
    idx = int(np.searchsorted(-scores, -threshold, side="right") - 1)
    if idx < 0:
        return {"fraudCount": 0, "legitCount": 0, "fraudAmount": 0.0, "legitAmount": 0.0}
    return {
        "fraudCount": float(fraud[idx]),
        "legitCount": float(legit[idx]),
        "fraudAmount": float(fraud_amt[idx]),
        "legitAmount": float(legit_amt[idx]),
    }


def _band_totals(group: pd.DataFrame) -> dict[str, np.ndarray]:
    ordered = group.sort_values("score", ascending=False, kind="mergesort")
    fraud = ordered["is_fraud"].to_numpy(dtype=np.int64)
    amounts = ordered["amount"].to_numpy(dtype=np.float64)
    return {
        "scores": ordered["score"].to_numpy(dtype=np.int32),
        "cumFraudCount": np.cumsum(fraud).astype(np.float64),
        "cumLegitCount": np.cumsum(1 - fraud).astype(np.float64),
        "cumFraudAmount": np.cumsum(fraud * amounts),
        "cumLegitAmount": np.cumsum((1 - fraud) * amounts),
        "n": len(ordered),
        "fraudN": int(fraud.sum()),
    }


def _approve_ledger(band: dict[str, float]) -> float:
    return (
        band["legitAmount"] * ASSUMPTIONS["interchangeRate"]
        - band["fraudAmount"]
        - band["fraudCount"] * ASSUMPTIONS["disputeOpsCost"]
    )


def _decline_ledger(band: dict[str, float]) -> float:
    return -band["legitCount"] * ASSUMPTIONS["falseDeclineRelationshipCost"]


def _single_cut_net(segments: list[dict], threshold: int) -> tuple[float, dict[str, float]]:
    decline = {"fraudCount": 0.0, "legitCount": 0.0, "fraudAmount": 0.0, "legitAmount": 0.0}
    approve = {"fraudCount": 0.0, "legitCount": 0.0, "fraudAmount": 0.0, "legitAmount": 0.0}
    for seg in segments:
        dec = _prefix_at(
            seg["scores"],
            seg["cumFraudCount"],
            seg["cumLegitCount"],
            seg["cumFraudAmount"],
            seg["cumLegitAmount"],
            threshold,
        )
        last = seg["n"] - 1
        tot = {
            "fraudCount": float(seg["cumFraudCount"][last]) if last >= 0 else 0.0,
            "legitCount": float(seg["cumLegitCount"][last]) if last >= 0 else 0.0,
            "fraudAmount": float(seg["cumFraudAmount"][last]) if last >= 0 else 0.0,
            "legitAmount": float(seg["cumLegitAmount"][last]) if last >= 0 else 0.0,
        }
        for key in decline:
            decline[key] += dec[key]
            approve[key] += tot[key] - dec[key]
    net = _approve_ledger(approve) + _decline_ledger(decline)
    return net, decline


def _value_optimal(segments: list[dict]) -> tuple[int, float, dict[str, float]]:
    best_t = 0
    best_net, best_dec = _single_cut_net(segments, 0)
    for t in range(1, 1000):
        net, dec = _single_cut_net(segments, t)
        if net > best_net:
            best_net = net
            best_t = t
            best_dec = dec
    return best_t, best_net, best_dec


def _segments_from_frame(df: pd.DataFrame, grain: str = GRAIN_CHANNEL_AMOUNT) -> list[dict]:
    out: list[dict] = []
    frame = df.copy()
    frame["segment_id"] = assign_segment_ids(frame, grain)
    for seg_id, group in frame.groupby("segment_id", sort=True):
        stats = _band_totals(group)
        stats["id"] = str(seg_id)
        out.append(stats)
    return out


def _score_decay_rows(scores: np.ndarray, y: np.ndarray) -> list[tuple[int, int, int, int, float]]:
    rows: list[tuple[int, int, int, int, float]] = []
    for lo in range(0, 1000, 50):
        hi = min(lo + 50, 1000)
        if hi == 1000:
            mask = (scores >= lo) & (scores <= 999)
        else:
            mask = (scores >= lo) & (scores < hi)
        n = int(mask.sum())
        fraud = int(y[mask].sum()) if n else 0
        rate = fraud / n if n else 0.0
        rows.append((lo, hi, n, fraud, rate))
    return rows


def _print_score_decay(scores: np.ndarray, y: np.ndarray) -> tuple[list[tuple[int, int, int, int, float]], bool]:
    rows = _score_decay_rows(scores, y)
    print("SCORE_DECAY bin_lo bin_hi n fraud fraud_rate")
    for lo, hi, n, fraud, rate in rows:
        print(f"SCORE_DECAY {lo} {hi} n={n} fraud={fraud} rate={rate:.4f}")
    occupied = [(lo, rate, n) for lo, _hi, n, _fraud, rate in rows if n >= 200]
    cliff = False
    high_to_low = list(reversed(occupied))
    for i in range(len(high_to_low) - 1):
        lo_hi, rate_hi, _n_hi = high_to_low[i]
        lo_lo, rate_lo, _n_lo = high_to_low[i + 1]
        if rate_hi >= 0.40 and rate_lo <= 0.08 and rate_hi >= 5.0 * max(rate_lo, 1e-9):
            cliff = True
            print(
                f"SCORE_CLIFF from [{lo_hi},{lo_hi + 50}) rate={rate_hi:.4f} "
                f"to [{lo_lo},{lo_lo + 50}) rate={rate_lo:.4f}"
            )
            break
    if not cliff:
        print("SCORE_CLIFF none")
    return rows, cliff


def report_oos_unlock(
    train_df: pd.DataFrame,
    score_df: pd.DataFrame,
    grain: str = GRAIN_CHANNEL_AMOUNT,
) -> dict[str, float]:
    train_segs = _segments_from_frame(train_df, grain)
    serve_segs = _segments_from_frame(score_df, grain)
    global_t, train_global_net, _ = _value_optimal(train_segs)
    serve_uniform_net, _ = _single_cut_net(serve_segs, global_t)

    local_cuts: dict[str, int] = {}
    print(f"SEGMENT_SUPPORT grain={grain} id train_fraud serve_fraud fallback")
    for train_seg in train_segs:
        seg_id = train_seg["id"]
        train_fraud = int(train_seg["fraudN"])
        serve_match = next((s for s in serve_segs if s["id"] == seg_id), None)
        serve_fraud = int(serve_match["fraudN"]) if serve_match is not None else 0
        if train_fraud < MIN_TRAIN_FRAUD:
            print(
                f"SEGMENT_SUPPORT grain={grain} id={seg_id} train_fraud={train_fraud} "
                f"serve_fraud={serve_fraud} fallback=global reason=min_support_{MIN_TRAIN_FRAUD}"
            )
            local_cuts[seg_id] = global_t
        else:
            t_star, _, _ = _value_optimal([train_seg])
            local_cuts[seg_id] = t_star
            print(
                f"SEGMENT_SUPPORT grain={grain} id={seg_id} train_fraud={train_fraud} "
                f"serve_fraud={serve_fraud} fallback=local t={t_star}"
            )

    serve_by_id = {s["id"]: s for s in serve_segs}
    segmented_net = 0.0
    for seg_id, t_star in local_cuts.items():
        serve_seg = serve_by_id.get(seg_id)
        if serve_seg is None:
            continue
        net, _ = _single_cut_net([serve_seg], t_star)
        segmented_net += net

    delta = segmented_net - serve_uniform_net
    pct = (delta / abs(serve_uniform_net) * 100.0) if serve_uniform_net != 0 else 0.0
    print(
        f"OOS_UNLOCK grain={grain} train_global_t={global_t} "
        f"serve_uniform_net={serve_uniform_net:.2f} "
        f"serve_segmented_net={segmented_net:.2f} delta={delta:.2f} pct_of_net={pct:.3f}"
    )
    if abs(pct) < 1.0:
        print(
            f"OOS_UNLOCK_NOTE grain={grain} out-of-sample segmentation unlock is under 1% "
            "of net value and is not a material win."
        )
    return {
        "train_global_t": float(global_t),
        "serve_uniform_net": float(serve_uniform_net),
        "serve_segmented_net": float(segmented_net),
        "delta": float(delta),
        "pct_of_net": float(pct),
        "grain": grain,
        "n_cells": float(len(train_segs)),
    }


def _print_mcc_train_rates(train_df: pd.DataFrame) -> None:
    print("MCC_TRAIN_RATE mcc n fraud rate mapped_tier")
    for mcc, group in train_df.groupby("mcc_group", sort=True):
        n = len(group)
        fraud = int(group["is_fraud"].sum())
        rate = fraud / n if n else 0.0
        tier = MCC_RISK_TIER.get(str(mcc), "low")
        print(f"MCC_TRAIN_RATE mcc={mcc} n={n} fraud={fraud} rate={rate:.4f} tier={tier}")


def _topk_precision(y: np.ndarray, scores: np.ndarray, k: int) -> float:
    k = min(max(k, 1), int(y.size))
    order = np.argsort(-scores, kind="mergesort")[:k]
    return float(y[order].mean())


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
    serve_opt: dict[str, float] | None = None,
    oos: dict[str, float] | None = None,
    cnp_ratio: float | None = None,
    grain: str = GRAIN_CHANNEL_AMOUNT,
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
        *(
            [f"- **CNP vs CP fraud-rate ratio:** {cnp_ratio:.2f}×"]
            if cnp_ratio is not None
            else []
        ),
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
            f"Atomic segments are **{GRAIN_LABELS[grain]}** (6 cells). Dummy `mccGroup=other` /",
            "`tenureBand=established` keep the Zod segment shape. A segment with fewer than 30",
            "fraud events in the training window falls back to the global threshold; that support",
            "rule is applied when measuring out-of-sample unlock on the serving window.",
            "",
        ]
    )
    if serve_opt is not None:
        lines.extend(
            [
                "## Serving-window value-optimal (single cut)",
                "",
                f"- **Threshold:** {int(serve_opt['threshold'])}",
                f"- **Precision / declined-band fraud rate:** {serve_opt['precision'] * 100:.1f}%",
                f"- **Confrontation:** {serve_opt['confrontation']:.2f}",
                f"- **Net value:** ${serve_opt['net']:,.2f}",
                "",
            ]
        )
    if oos is not None:
        lines.extend(
            [
                "## Out-of-sample segmentation unlock",
                "",
                "Segment thresholds are fit on the training window (min-support 30 fraud) and",
                "evaluated on the held-out serving window against the training-window global cut.",
                "",
                f"- **Training global threshold:** {int(oos['train_global_t'])}",
                f"- **Serving uniform net:** ${oos['serve_uniform_net']:,.2f}",
                f"- **Serving segmented net:** ${oos['serve_segmented_net']:,.2f}",
                f"- **Unlock:** ${oos['delta']:,.2f} ({oos['pct_of_net']:.3f}% of |net|)",
                "",
            ]
        )
        if abs(oos["pct_of_net"]) < 1.0:
            lines.extend(
                [
                    "This unlock is under 1% of net value and is not a material win.",
                    "",
                ]
            )
    MODEL_CARD_PATH.write_text("\n".join(lines), encoding="utf-8")


def _value_optimal_stats(score_df: pd.DataFrame, risk_scores: np.ndarray) -> tuple[int, float, float, float]:
    frame = score_df.copy()
    frame["score"] = risk_scores
    segs = _segments_from_frame(frame)
    opt_t, opt_net, opt_dec = _value_optimal(segs)
    declined = opt_dec["fraudCount"] + opt_dec["legitCount"]
    precision = opt_dec["fraudCount"] / declined if declined else 0.0
    confrontation = (
        opt_dec["legitCount"] / opt_dec["fraudCount"] if opt_dec["fraudCount"] else float("inf")
    )
    return opt_t, float(opt_net), float(precision), float(confrontation)


def _has_score_cliff(scores: np.ndarray, y: np.ndarray) -> bool:
    rows = _score_decay_rows(scores, y)
    occupied = [(lo, rate, n) for lo, _hi, n, _fraud, rate in rows if n >= 150]
    if occupied and occupied[-1][1] >= 0.50:
        return True
    high_to_low = list(reversed(occupied))
    for i in range(len(high_to_low) - 1):
        _lo_hi, rate_hi, _n_hi = high_to_low[i]
        _lo_lo, rate_lo, _n_lo = high_to_low[i + 1]
        if rate_hi >= 0.40 and rate_lo <= 0.08 and rate_hi >= 5.0 * max(rate_lo, 1e-9):
            return True
    return False


def _gates_ok(auc: float, precision: float, confrontation: float, cliff: bool = False) -> bool:
    return (
        0.88 <= auc <= 0.94
        and precision < 0.40
        and 0.10 <= precision <= 0.25
        and 3.0 <= confrontation <= 15.0
        and not cliff
    )


def calibrate_synthetic(seed: int) -> tuple[pd.DataFrame, SyntheticKnobs, int, SyntheticBase]:
    base = SyntheticSource(seed).build_base()
    candidates = [
        (0.00, 0.20, 1.00),
        (0.02, 0.36, 1.00),
        (0.02, 0.38, 1.00),
        (0.00, 0.40, 1.00),
        (0.02, 0.42, 1.00),
        (0.00, 0.35, 1.00),
        (0.03, 0.40, 1.00),
        (0.04, 0.38, 1.00),
        (0.02, 0.32, 1.00),
        (0.06, 0.30, 1.00),
        (0.08, 0.35, 1.00),
        (0.04, 0.42, 1.00),
    ]
    best_knobs = SyntheticKnobs()
    best_df: pd.DataFrame | None = None
    last_metrics = None
    last_prec = 0.0
    last_conf = 0.0

    for iteration, (noise, overlap, signal) in enumerate(candidates, start=1):
        knobs = SyntheticKnobs(
            label_noise=noise, feature_overlap=overlap, signal_strength=signal
        )
        df = SyntheticSource(seed).materialize(base, knobs)
        metrics, topk, precision, confrontation, cliff = _quick_holdout_metrics(df)
        last_metrics, last_prec, last_conf = metrics, precision, confrontation

        print(
            f"CALIBRATION iter={iteration} auc={metrics.auc:.4f} pr_auc={metrics.pr_auc:.4f} "
            f"base_rate={metrics.base_rate:.4f} label_noise={knobs.label_noise:.4f} "
            f"feature_overlap={knobs.feature_overlap:.4f} signal_strength={knobs.signal_strength:.4f} "
            f"topk_prec={topk:.4f} vo_prec={precision:.4f} vo_confrontation={confrontation:.3f} "
            f"cliff={int(cliff)}"
        )

        if _gates_ok(metrics.auc, precision, confrontation, cliff):
            best_knobs = knobs
            best_df = df
            return best_df, best_knobs, iteration, base

    raise RuntimeError(
        f"Calibration failed after {len(candidates)} iterations — "
        f"AUC={last_metrics.auc:.4f} vo_prec={last_prec:.4f} "
        f"vo_confrontation={last_conf:.3f} outside gates"
        if last_metrics is not None
        else "Calibration failed with empty candidate list"
    )


def _quick_holdout_metrics(
    df: pd.DataFrame,
) -> tuple[HoldoutMetrics, float, float, float, bool]:
    train_df = df[df["_is_score_window"] == 0]
    score_df = df[df["_is_score_window"] == 1]
    x_frame, names = synthetic_feature_frame(df)
    x_train = x_frame.loc[train_df.index].to_numpy()
    y_train = train_df["is_fraud"].to_numpy()
    y_score = score_df["is_fraud"].to_numpy()
    model = train_model(x_train, y_train, names)
    all_p = predict_scores(model, x_frame.to_numpy())
    serve_mask = df["_is_score_window"].to_numpy() == 1
    probabilities = all_p[serve_mask]
    metrics = evaluate_holdout(y_score, probabilities)
    k = max(1, int(round(metrics.base_rate * len(y_score))))
    topk = _topk_precision(y_score, probabilities, k)
    all_scores, _, _ = to_shared_risk_scores(all_p[~serve_mask], all_p, serve_mask)
    risk_scores = all_scores[serve_mask]
    _t, _net, precision, confrontation = _value_optimal_stats(score_df, risk_scores)
    cliff = _has_score_cliff(risk_scores, y_score)
    return metrics, topk, precision, confrontation, cliff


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
    all_p = predict_scores(model, x_frame.to_numpy())
    serve_mask = df["_is_score_window"].to_numpy() == 1
    train_mask = ~serve_mask
    probabilities = all_p[serve_mask]
    metrics = evaluate_holdout(y_score, probabilities)

    if not (0.88 <= metrics.auc <= 0.94):
        raise RuntimeError(
            f"Final holdout AUC {metrics.auc:.4f} outside [0.88, 0.94] — rebuild required"
        )

    all_scores, score_method_raw, spread = to_shared_risk_scores(
        all_p[train_mask], all_p, serve_mask
    )
    score_method = "log_odds" if score_method_raw.startswith("log_odds") else "percentile_rank"
    risk_scores = all_scores[serve_mask]
    train_scores = all_scores[train_mask]
    print(f"SCORE_SCALE method={score_method_raw} artifact_enum={score_method}")
    _print_score_histogram(risk_scores, score_method, spread)

    cnp = score_df["channel"].to_numpy() == "card_not_present"
    y = y_score.astype(np.int64)
    cnp_rate = float(y[cnp].mean()) if cnp.any() else 0.0
    cp_rate = float(y[~cnp].mean()) if (~cnp).any() else 0.0
    cnp_ratio = cnp_rate / cp_rate if cp_rate > 0 else float("inf")
    print(
        f"CNP_RATIO cnp_fraud_rate={cnp_rate:.4f} cp_fraud_rate={cp_rate:.4f} ratio={cnp_ratio:.2f}"
    )

    median_score = int(np.median(risk_scores))
    tn, fp, fn, tp = confusion_matrix(
        y_score, (risk_scores >= median_score).astype(np.int8), labels=[0, 1]
    ).ravel()
    median_confusion = {"tp": int(tp), "fp": int(fp), "tn": int(tn), "fn": int(fn)}

    score_df = score_df.copy()
    score_df["score"] = risk_scores
    train_scored = train_df.copy()
    train_scored["score"] = train_scores
    _print_mcc_train_rates(train_scored)

    contrib_names, contrib_vals = compute_contributions(model, x_score)

    amount_oos = report_oos_unlock(train_scored, score_df, GRAIN_CHANNEL_AMOUNT)
    mcc_oos = report_oos_unlock(train_scored, score_df, GRAIN_CHANNEL_MCC_TIER)
    print(
        f"SEGMENT_GRAIN_COMPARE grain={GRAIN_CHANNEL_AMOUNT} "
        f"delta={amount_oos['delta']:.2f} pct_of_net={amount_oos['pct_of_net']:.3f}"
    )
    print(
        f"SEGMENT_GRAIN_COMPARE grain={GRAIN_CHANNEL_MCC_TIER} "
        f"delta={mcc_oos['delta']:.2f} pct_of_net={mcc_oos['pct_of_net']:.3f}"
    )
    if mcc_oos["delta"] > amount_oos["delta"]:
        grain = GRAIN_CHANNEL_MCC_TIER
        oos = mcc_oos
    else:
        grain = GRAIN_CHANNEL_AMOUNT
        oos = amount_oos
    print(f"SEGMENT_GRAIN_WINNER grain={grain} delta={oos['delta']:.2f} pct_of_net={oos['pct_of_net']:.3f}")
    if grain != LOCKED_SEGMENT_GRAIN:
        print(
            f"SEGMENT_GRAIN_NOTE winner {grain} differs from LOCKED_SEGMENT_GRAIN="
            f"{LOCKED_SEGMENT_GRAIN} — update the constant after this run"
        )

    train_ids = assign_segment_ids(train_scored, grain)
    for seg_id, group in train_scored.groupby(train_ids, sort=True):
        print(f"SEGMENT_TRAIN grain={grain} id={seg_id} n={len(group)} fraud={int(group['is_fraud'].sum())}")

    segments = build_segments(score_df, grain)
    if active == "synthetic" and len(segments) != 6:
        raise RuntimeError(f"Expected 6 segments for grain={grain}, got {len(segments)}")
    for seg in segments:
        fraud_n = int(seg["cumFraudCount"][-1]) if seg["n"] else 0
        print(f"SEGMENT_SERVE grain={grain} id={seg['id']} n={seg['n']} fraud={fraud_n}")

    opt_t, opt_net, precision, confrontation = _value_optimal_stats(score_df, risk_scores)
    print(
        f"SERVE_VALUE_OPTIMAL t={opt_t} net={opt_net:.2f} "
        f"precision={precision:.4f} confrontation={confrontation:.3f} "
        f"decline_fraud_rate={precision:.4f}"
    )

    _decay_rows, cliff = _print_score_decay(risk_scores, y_score)

    if active == "synthetic":
        if not _gates_ok(metrics.auc, precision, confrontation, cliff):
            raise RuntimeError(
                f"Serving gates failed — AUC={metrics.auc:.4f} precision={precision:.4f} "
                f"confrontation={confrontation:.3f} cliff={cliff}"
            )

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
        serve_opt={
            "threshold": float(opt_t),
            "precision": float(precision),
            "confrontation": float(confrontation),
            "net": float(opt_net),
        },
        oos=oos,
        cnp_ratio=cnp_ratio,
        grain=grain,
    )


def main() -> None:
    args = parse_args()
    run_pipeline(args.seed, args.source, args.skip_calibration)


if __name__ == "__main__":
    main()
