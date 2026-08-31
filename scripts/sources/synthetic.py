"""Seeded synthetic transaction generator with interpretable features."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

MCC_GROUPS = [
    "grocery",
    "fuel",
    "travel",
    "digital_goods",
    "electronics",
    "gambling",
    "other",
]

SCORE_ROWS = 250_000
TRAIN_DAYS = 70
SCORE_DAYS = 20
TARGET_FRAUD_RATE = 0.0035

_AMOUNT_MU = np.log(42.0)
_AMOUNT_SIGMA = np.log(1800.0 / 42.0) / 2.3263478740408408

MCC_WEIGHTS = np.array([0.28, 0.14, 0.10, 0.12, 0.08, 0.05, 0.23], dtype=np.float64)
CHANNEL_CNP_SHARE = 0.42


@dataclass(frozen=True)
class SyntheticKnobs:
    label_noise: float = 0.0
    feature_overlap: float = 0.0
    signal_strength: float = 1.0


@dataclass
class SyntheticBase:
    """Deterministic world state before calibration knobs."""

    seed: int
    transaction_id: np.ndarray
    timestamps: np.ndarray
    seconds: np.ndarray
    hour_of_day: np.ndarray
    amount: np.ndarray
    true_fraud: np.ndarray
    channel: np.ndarray
    channel_is_cnp: np.ndarray
    mcc_group: np.ndarray
    mcc_idx: np.ndarray
    account_tenure_days: np.ndarray
    is_cross_border: np.ndarray
    amount_vs_p90: np.ndarray
    txn_velocity_1h: np.ndarray
    distinct_mcc_24h: np.ndarray
    is_new_merchant: np.ndarray
    is_score_window: np.ndarray
    n_train: int


class SyntheticSource:
    """Generate a deterministic 90-day transaction world."""

    def __init__(self, seed: int, knobs: SyntheticKnobs | None = None) -> None:
        self.seed = seed
        self.knobs = knobs or SyntheticKnobs()

    @property
    def score_rows(self) -> int:
        return SCORE_ROWS

    @property
    def train_rows(self) -> int:
        return int(SCORE_ROWS * TRAIN_DAYS / SCORE_DAYS)

    @property
    def total_rows(self) -> int:
        return self.train_rows + self.score_rows

    def build_base(self) -> SyntheticBase:
        rng = np.random.default_rng(self.seed)
        n = self.total_rows
        n_train = self.train_rows
        origin = datetime(2024, 1, 1, tzinfo=timezone.utc)

        day_offsets = rng.random(n)
        day_offsets[:n_train] *= TRAIN_DAYS
        day_offsets[n_train:] = TRAIN_DAYS + rng.random(SCORE_ROWS) * SCORE_DAYS
        seconds = (day_offsets * 86400.0).astype(np.float64)
        order = np.argsort(seconds, kind="mergesort")
        seconds = seconds[order]

        timestamps = np.array(
            [
                (origin + timedelta(seconds=float(s))).strftime("%Y-%m-%dT%H:%M:%SZ")
                for s in seconds
            ],
            dtype=object,
        )
        hour_of_day = ((seconds % 86400) // 3600).astype(np.int32)

        n_cards = 85_000
        card_ids = rng.integers(0, n_cards, size=n, dtype=np.int32)
        merchant_ids = rng.integers(0, 250_000, size=n, dtype=np.int32)
        account_tenure_days = rng.integers(1, 3650, size=n_cards, dtype=np.int32)[card_ids]

        channel_is_cnp = rng.random(n) < CHANNEL_CNP_SHARE
        channel = np.where(channel_is_cnp, "card_not_present", "card_present")

        mcc_idx = rng.choice(len(MCC_GROUPS), size=n, p=MCC_WEIGHTS)
        mcc_group = np.array([MCC_GROUPS[i] for i in mcc_idx], dtype=object)
        is_cross_border = (rng.random(n) < 0.06).astype(np.int8)

        amount = rng.lognormal(_AMOUNT_MU, _AMOUNT_SIGMA, size=n).astype(np.float64)
        true_fraud = _assign_true_fraud(
            rng, n, n_train, channel_is_cnp, mcc_idx, hour_of_day, account_tenure_days
        )

        fraud_mask = true_fraud == 1
        n_fraud = int(fraud_mask.sum())
        if n_fraud > 0:
            testing = rng.random(n_fraud) < 0.55
            fraud_amounts = np.empty(n_fraud, dtype=np.float64)
            fraud_amounts[testing] = rng.uniform(1.0, 15.0, size=int(testing.sum()))
            fraud_amounts[~testing] = rng.lognormal(np.log(650.0), 0.55, size=int((~testing).sum()))
            amount[fraud_mask] = fraud_amounts

        amount_vs_p90, txn_velocity_1h, distinct_mcc_24h, is_new_merchant = (
            _compute_trailing_features(seconds, card_ids, merchant_ids, mcc_idx, amount)
        )

        transaction_id = np.array([f"TXN-{self.seed:06d}-{i:07d}" for i in range(n)], dtype=object)
        is_score_window = (seconds >= TRAIN_DAYS * 86400.0).astype(np.int8)

        return SyntheticBase(
            seed=self.seed,
            transaction_id=transaction_id,
            timestamps=timestamps,
            seconds=seconds,
            hour_of_day=hour_of_day,
            amount=amount,
            true_fraud=true_fraud.astype(np.int8),
            channel=channel,
            channel_is_cnp=channel_is_cnp,
            mcc_group=mcc_group,
            mcc_idx=mcc_idx,
            account_tenure_days=account_tenure_days.astype(np.int32),
            is_cross_border=is_cross_border,
            amount_vs_p90=amount_vs_p90,
            txn_velocity_1h=txn_velocity_1h,
            distinct_mcc_24h=distinct_mcc_24h,
            is_new_merchant=is_new_merchant,
            is_score_window=is_score_window,
            n_train=n_train,
        )

    def materialize(self, base: SyntheticBase, knobs: SyntheticKnobs | None = None) -> pd.DataFrame:
        knobs = knobs or self.knobs
        rng = np.random.default_rng(base.seed + int(knobs.label_noise * 10_000) + int(knobs.feature_overlap * 10_000))

        amount_vs_p90 = base.amount_vs_p90.copy()
        txn_velocity_1h = base.txn_velocity_1h.copy().astype(np.float64)
        distinct_mcc_24h = base.distinct_mcc_24h.copy().astype(np.float64)
        is_new_merchant = base.is_new_merchant.copy().astype(np.float64)
        amount = base.amount.copy()
        channel_is_cnp = base.channel_is_cnp.copy()
        channel = base.channel.copy()
        mcc_idx = base.mcc_idx.copy()
        mcc_group = base.mcc_group.copy()

        true_fraud = base.true_fraud.copy()
        fraud_mask = true_fraud == 1
        genuine_mask = ~fraud_mask
        strength = float(max(knobs.signal_strength, 0.05))

        if fraud_mask.any():
            n_signal = int(fraud_mask.sum())
            # Independent per-row tactics so fraud does not share one linear
            # direction. A shared boost plus overlap still leaves a ray the
            # logistic model isolates as a 60%+ top-score clique.
            amt_on = rng.random(n_signal) < 0.55
            vel_on = rng.random(n_signal) < 0.55
            mcc_on = rng.random(n_signal) < 0.45
            new_on = rng.random(n_signal) < 0.50
            amount_vs_p90[fraud_mask] *= np.where(
                amt_on, rng.uniform(1.35, 2.60, size=n_signal) * strength, 1.0
            )
            txn_velocity_1h[fraud_mask] += np.where(
                vel_on, rng.integers(1, 4, size=n_signal) * strength, 0.0
            )
            distinct_mcc_24h[fraud_mask] += np.where(
                mcc_on, rng.integers(1, 3, size=n_signal) * strength, 0.0
            )
            is_new_merchant[fraud_mask] = np.maximum(
                is_new_merchant[fraud_mask],
                (new_on & (rng.random(n_signal) < (0.40 + 0.20 * strength))).astype(np.float64),
            )

        hour_of_day = base.hour_of_day.copy().astype(np.float64)
        account_tenure_days = base.account_tenure_days.copy().astype(np.float64)
        is_cross_border = base.is_cross_border.copy().astype(np.float64)

        overlap = float(np.clip(knobs.feature_overlap, 0.0, 1.0))
        if overlap > 0 and fraud_mask.any() and genuine_mask.any():
            # Mix EVERY fraud row toward a genuine donor. A random subset left
            # un-overlapped keeps the iteration-1 signature and ranks as a
            # trivially separable clique at the top of the score range.
            fraud_idx = np.flatnonzero(fraud_mask)
            genuine_idx = np.flatnonzero(genuine_mask)
            donors = rng.choice(genuine_idx, size=len(fraud_idx), replace=True)

            for arr in (
                amount_vs_p90,
                txn_velocity_1h,
                distinct_mcc_24h,
                is_new_merchant,
            ):
                arr[fraud_idx] = (1.0 - overlap) * arr[fraud_idx] + overlap * arr[donors]

            # Replace fraud amounts with genuine donor amounts so a $650 pile
            # cannot make a razor-thin high-score cut look value-optimal.
            amount[fraud_idx] = amount[donors]

        is_fraud = _apply_label_noise(rng, true_fraud, base.is_score_window, knobs.label_noise)

        return pd.DataFrame(
            {
                "transaction_id": base.transaction_id,
                "timestamp": base.timestamps,
                "amount": np.round(amount, 2),
                "is_fraud": is_fraud.astype(np.int8),
                "channel": channel,
                "mcc_group": mcc_group,
                "account_tenure_days": np.clip(np.rint(account_tenure_days), 1, 3650).astype(np.int32),
                "amount_vs_p90": amount_vs_p90.astype(np.float64),
                "txn_velocity_1h": txn_velocity_1h.astype(np.int32),
                "distinct_mcc_24h": distinct_mcc_24h.astype(np.int32),
                "is_new_merchant": np.clip(np.rint(is_new_merchant), 0, 1).astype(np.int8),
                "hour_of_day": np.clip(np.rint(hour_of_day), 0, 23).astype(np.int32),
                "is_cross_border": np.clip(np.rint(is_cross_border), 0, 1).astype(np.int8),
                "_seconds": base.seconds,
                "_is_score_window": base.is_score_window,
            }
        )

    def load(self) -> pd.DataFrame:
        return self.materialize(self.build_base(), self.knobs)


def _assign_true_fraud(
    rng: np.random.Generator,
    n: int,
    n_train: int,
    channel_is_cnp: np.ndarray,
    mcc_idx: np.ndarray,
    hour_of_day: np.ndarray,
    account_tenure_days: np.ndarray,
) -> np.ndarray:
    score_mask = np.zeros(n, dtype=bool)
    score_mask[n_train:] = True

    cp_share = float((~channel_is_cnp[score_mask]).mean())
    cp_rate = TARGET_FRAUD_RATE / (cp_share + 4.0 * (1.0 - cp_share))
    cnp_rate = 4.0 * cp_rate

    logit = np.zeros(n, dtype=np.float64)
    logit[channel_is_cnp] += np.log(cnp_rate / (1.0 - cnp_rate))
    logit[~channel_is_cnp] += np.log(cp_rate / (1.0 - cp_rate))
    logit += np.isin(mcc_idx, [3, 5]).astype(np.float64) * 1.85
    logit += (hour_of_day <= 5).astype(np.float64) * 1.15
    logit += (account_tenure_days < 90).astype(np.float64) * 0.95
    logit += channel_is_cnp.astype(np.float64) * 0.55

    is_fraud = np.zeros(n, dtype=np.int8)
    _fill_window_fraud(rng, is_fraud, score_mask, logit, TARGET_FRAUD_RATE)
    _fill_window_fraud(rng, is_fraud, ~score_mask, logit, TARGET_FRAUD_RATE)
    return is_fraud


def _fill_window_fraud(
    rng: np.random.Generator,
    is_fraud: np.ndarray,
    mask: np.ndarray,
    logit: np.ndarray,
    target_rate: float,
) -> None:
    indices = np.flatnonzero(mask)
    n_window = int(indices.size)
    if n_window == 0:
        return
    target_fraud = int(round(target_rate * n_window))
    window_logit = logit[indices]
    probs = 1.0 / (1.0 + np.exp(-window_logit))
    expected = float(probs.sum())
    scale = np.log(
        (target_fraud / max(n_window - target_fraud, 1))
        / (expected / max(n_window - expected, 1))
    )
    probs = 1.0 / (1.0 + np.exp(-(window_logit + scale)))
    is_fraud[indices] = (rng.random(n_window) < probs).astype(np.int8)

    current = int(is_fraud[indices].sum())
    if current < target_fraud:
        need = target_fraud - current
        candidates = indices[is_fraud[indices] == 0]
        weights = probs[is_fraud[indices] == 0]
        weights = weights / weights.sum()
        is_fraud[rng.choice(candidates, size=need, replace=False, p=weights)] = 1
    elif current > target_fraud:
        excess = current - target_fraud
        candidates = indices[is_fraud[indices] == 1]
        weights = 1.0 - probs[is_fraud[indices] == 1]
        weights = np.maximum(weights, 1e-12)
        weights /= weights.sum()
        is_fraud[rng.choice(candidates, size=excess, replace=False, p=weights)] = 0


def _apply_label_noise(
    rng: np.random.Generator,
    true_fraud: np.ndarray,
    is_score_window: np.ndarray,
    label_noise: float,
) -> np.ndarray:
    """Flip a fraction of fraud/genuine labels in the score window, preserving base rate."""
    noise = float(np.clip(label_noise, 0.0, 0.49))
    if noise <= 0:
        return true_fraud.copy()

    observed = true_fraud.copy()
    score_idx = np.flatnonzero(is_score_window == 1)
    score_fraud = score_idx[true_fraud[score_idx] == 1]
    score_genuine = score_idx[true_fraud[score_idx] == 0]

    n_flip = int(round(noise * len(score_fraud)))
    n_flip = min(n_flip, len(score_fraud), len(score_genuine))
    if n_flip == 0:
        return observed

    flip_fraud = rng.choice(score_fraud, size=n_flip, replace=False)
    flip_genuine = rng.choice(score_genuine, size=n_flip, replace=False)
    observed[flip_fraud] = 0
    observed[flip_genuine] = 1
    return observed


def _compute_trailing_features(
    seconds: np.ndarray,
    card_ids: np.ndarray,
    merchant_ids: np.ndarray,
    mcc_idx: np.ndarray,
    amount: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    n = len(seconds)
    out_amount_vs = np.ones(n, dtype=np.float64)
    out_velocity = np.zeros(n, dtype=np.int32)
    out_distinct = np.zeros(n, dtype=np.int32)
    out_new_merchant = np.zeros(n, dtype=np.int8)

    sort_idx = np.lexsort((seconds, card_ids))
    sorted_seconds = seconds[sort_idx]
    sorted_amount = amount[sort_idx]
    sorted_merchant = merchant_ids[sort_idx]
    sorted_mcc = mcc_idx[sort_idx]
    sorted_cards = card_ids[sort_idx]

    _, first_pos = np.unique(sorted_cards, return_index=True)
    card_starts = np.sort(first_pos)
    card_ends = np.append(card_starts[1:], n)

    window_90d = 90.0 * 86400.0
    window_1h = 3600.0
    window_24h = 86400.0

    for start, end in zip(card_starts, card_ends):
        idx = sort_idx[start:end]
        t = sorted_seconds[start:end]
        a = sorted_amount[start:end]
        m = sorted_merchant[start:end]
        c = sorted_mcc[start:end]
        m_len = end - start
        if m_len == 0:
            continue

        positions = np.arange(m_len)
        left_1h = np.searchsorted(t, t - window_1h, side="left")
        out_velocity[idx] = (positions - left_1h).astype(np.int32)

        left_24h = np.searchsorted(t, t - window_24h, side="left")
        left_90 = np.searchsorted(t, t - window_90d, side="left")

        first_merchant = np.empty(m_len, dtype=np.int8)
        seen: set[int] = set()
        for i in range(m_len):
            first_merchant[i] = 0 if m[i] in seen else 1
            seen.add(int(m[i]))
        out_new_merchant[idx] = first_merchant

        for i in range(1, m_len):
            w90 = int(left_90[i])
            if i > w90:
                window = a[w90:i]
                if window.size <= 8:
                    p90 = float(np.max(window))
                else:
                    k = int(0.9 * (window.size - 1))
                    p90 = float(np.partition(window, k)[k])
                out_amount_vs[idx[i]] = float(a[i] / max(p90, 1.0))

            w24 = int(left_24h[i])
            if i > w24:
                out_distinct[idx[i]] = len(np.unique(c[w24:i]))

    return out_amount_vs, out_velocity, out_distinct, out_new_merchant
