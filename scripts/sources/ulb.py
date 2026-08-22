"""ULB creditcard.csv adapter — maps anonymised PCA features into canonical schema."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ULB_PATH = Path("data/raw/creditcard.csv")
ORIGIN = datetime(2013, 9, 1, tzinfo=timezone.utc)

CANONICAL_COLUMNS = [
    "transaction_id",
    "timestamp",
    "amount",
    "is_fraud",
    "channel",
    "mcc_group",
    "account_tenure_days",
    "amount_vs_p90",
    "txn_velocity_1h",
    "distinct_mcc_24h",
    "is_new_merchant",
    "hour_of_day",
    "is_cross_border",
]

V_COLUMNS = [f"V{i}" for i in range(1, 29)]


class ULBSource:
    """Load ULB Credit Card Fraud dataset when present on disk."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or ULB_PATH

    @staticmethod
    def is_available(path: Path | None = None) -> bool:
        return (path or ULB_PATH).is_file()

    def load(self) -> pd.DataFrame:
        if not self.path.is_file():
            raise FileNotFoundError(
                f"ULB dataset not found at {self.path}. "
                "Drop creditcard.csv into data/raw/ and retry."
            )

        raw = pd.read_csv(self.path)
        n = len(raw)

        seconds = raw["Time"].to_numpy(dtype=np.float64)
        timestamps = np.array(
            [
                (ORIGIN + timedelta(seconds=float(s))).strftime("%Y-%m-%dT%H:%M:%SZ")
                for s in seconds
            ],
            dtype=object,
        )
        hour_of_day = ((seconds % 86400) // 3600).astype(np.int32)

        amount = raw["Amount"].to_numpy(dtype=np.float64)
        is_fraud = raw["Class"].astype(np.int8).to_numpy()

        # Trailing proxies from Amount/Time where possible (single pseudo-card world)
        order = np.argsort(seconds, kind="mergesort")
        amount_vs_p90 = np.ones(n, dtype=np.float64)
        txn_velocity_1h = np.zeros(n, dtype=np.int32)
        distinct_mcc_24h = np.zeros(n, dtype=np.int32)
        is_new_merchant = np.zeros(n, dtype=np.int8)

        sorted_seconds = seconds[order]
        sorted_amount = amount[order]
        window_90d = 90.0 * 86400.0
        window_1h = 3600.0

        left_1h = np.searchsorted(sorted_seconds, sorted_seconds - window_1h, side="left")
        txn_velocity_1h[order] = (np.arange(n) - left_1h).astype(np.int32)

        left_90 = np.searchsorted(sorted_seconds, sorted_seconds - window_90d, side="left")
        for i in range(n):
            w = int(left_90[i])
            if i > w:
                p90 = float(np.quantile(sorted_amount[w:i], 0.9))
                amount_vs_p90[order[i]] = float(sorted_amount[i] / max(p90, 1.0))

        # 70/30 temporal split markers from sorted time
        split_idx = int(n * 0.7)
        is_score_window = np.zeros(n, dtype=np.int8)
        is_score_window[order[split_idx:]] = 1

        transaction_id = np.array([f"ULB-{i:06d}" for i in range(n)], dtype=object)

        df = pd.DataFrame(
            {
                "transaction_id": transaction_id,
                "timestamp": timestamps,
                "amount": np.round(amount, 2),
                "is_fraud": is_fraud,
                "channel": np.full(n, "card_not_present", dtype=object),
                "mcc_group": np.full(n, "other", dtype=object),
                "account_tenure_days": np.full(n, 365, dtype=np.int32),
                "amount_vs_p90": amount_vs_p90,
                "txn_velocity_1h": txn_velocity_1h,
                "distinct_mcc_24h": distinct_mcc_24h,
                "is_new_merchant": is_new_merchant,
                "hour_of_day": hour_of_day,
                "is_cross_border": np.zeros(n, dtype=np.int8),
                "_seconds": seconds,
                "_is_score_window": is_score_window,
            }
        )

        for col in V_COLUMNS:
            df[col] = raw[col].to_numpy(dtype=np.float64)

        print(
            "NOTE: ULB mode — reason codes degrade to V1–V28 component labels; "
            "interpretive fields use defaults per PLAN.md."
        )
        return df


def ulb_feature_names() -> list[str]:
    return ["amount", *V_COLUMNS]
