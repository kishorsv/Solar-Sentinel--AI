"""
Strictly causal hourly time-series feature engineering & 24h target labeling.
Zero future information ever enters any trailing lookback window <= t.
"""
from __future__ import annotations

import math
from typing import Literal

import numpy as np
import pandas as pd

FEATURE_NAMES: list[str] = [
    "logMaxFlux1h",
    "logMaxFlux6h",
    "logMaxFlux24h",
    "logMeanFlux24h",
    "fluxStd24h",
    "fluxTrend6h",
    "cCount24h",
    "cCount72h",
    "mPlusCount24h",
    "mPlusCount72h",
    "hoursSinceLastMPlus",
]

PersistenceTier = Literal["M_PLUS", "C5_PLUS", "C_LOW", "QUIET"]


def build_causal_hourly_dataset(events_df: pd.DataFrame) -> pd.DataFrame:
    if events_df.empty or len(events_df) < 100:
        raise ValueError("Insufficient historical solar flare events for dataset construction.")

    peak_ns = events_df["peak_dt"].astype("int64").to_numpy()
    fluxes = events_df["peak_flux_wm2"].to_numpy(dtype=float)
    bgs = events_df["bg_flux_wm2"].to_numpy(dtype=float)
    letters = events_df["class_letter"].to_numpy()
    is_m_plus = events_df["is_m_plus"].to_numpy(dtype=bool)

    hour_ns = 3600 * 1_000_000_000
    first_hour = int(math.ceil((peak_ns[0] + 72 * hour_ns) / hour_ns) * hour_ns)
    # Exclude incomplete trailing 24-hour target windows
    last_hour = int(math.floor((peak_ns[-1] - 24 * hour_ns) / hour_ns) * hour_ns)

    rows: list[dict] = []
    left_72 = 0
    right_past = 0
    fut_left = 0
    fut_right = 0
    last_m_ns: int | None = None
    n_events = len(peak_ns)

    for t in range(first_hour, last_hour + 1, hour_ns):
        while right_past < n_events and peak_ns[right_past] <= t:
            if is_m_plus[right_past]:
                last_m_ns = int(peak_ns[right_past])
            right_past += 1
        while left_72 < right_past and peak_ns[left_72] <= t - 72 * hour_ns:
            left_72 += 1

        while fut_left < n_events and peak_ns[fut_left] <= t:
            fut_left += 1
        if fut_right < fut_left:
            fut_right = fut_left
        while fut_right < n_events and peak_ns[fut_right] <= t + 24 * hour_ns:
            fut_right += 1

        target = 1 if np.any(is_m_plus[fut_left:fut_right]) else 0

        max1h = 1.5e-7
        max6h = 1.5e-7
        max24h = 1.5e-7
        sum24h = 0.0
        cnt24h = 0
        log_vals: list[float] = []
        c24 = 0
        c72 = 0
        m24 = 0
        m72 = 0
        latest_bg = 1.5e-7

        for k in range(left_72, right_past):
            if not math.isnan(bgs[k]) and bgs[k] > 0:
                latest_bg = float(bgs[k])
            age_h = (t - int(peak_ns[k])) / hour_ns
            if letters[k] == "C":
                c72 += 1
            if is_m_plus[k]:
                m72 += 1
            if age_h <= 24.0:
                if letters[k] == "C":
                    c24 += 1
                if is_m_plus[k]:
                    m24 += 1
                fl = float(fluxes[k])
                max24h = max(max24h, fl)
                sum24h += fl
                cnt24h += 1
                log_vals.append(math.log10(max(1e-9, fl)))
                if age_h <= 6.0:
                    max6h = max(max6h, fl)
                if age_h <= 1.0:
                    max1h = max(max1h, fl)

        bg_floor = max(1e-8, latest_bg)
        max1h = max(max1h, bg_floor)
        max6h = max(max6h, bg_floor)
        max24h = max(max24h, bg_floor)
        mean24h = max(bg_floor, sum24h / cnt24h) if cnt24h > 0 else bg_floor

        log_mean24 = math.log10(mean24h)
        log_max1 = math.log10(max1h)
        log_max6 = math.log10(max6h)
        log_max24 = math.log10(max24h)
        std24 = float(np.std(log_vals)) if len(log_vals) > 1 else 0.0
        trend6 = log_max6 - log_mean24
        hours_since_m = min(168.0, (t - last_m_ns) / hour_ns) if last_m_ns is not None else 168.0

        tier: PersistenceTier = (
            "M_PLUS" if m24 > 0 else
            "C5_PLUS" if max24h >= 5e-6 else
            "C_LOW" if c24 > 0 else "QUIET"
        )

        rows.append({
            "timestamp_iso": pd.Timestamp(t, tz="UTC").isoformat(),
            "logMaxFlux1h": log_max1,
            "logMaxFlux6h": log_max6,
            "logMaxFlux24h": log_max24,
            "logMeanFlux24h": log_mean24,
            "fluxStd24h": std24,
            "fluxTrend6h": trend6,
            "cCount24h": c24,
            "cCount72h": c72,
            "mPlusCount24h": m24,
            "mPlusCount72h": m72,
            "hoursSinceLastMPlus": hours_since_m,
            "target_m_plus_next_24h": target,
            "yesterday_tier": tier,
        })

    return pd.DataFrame(rows)
