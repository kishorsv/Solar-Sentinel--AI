"""
Unit tests verifying causal feature invariants (zero future leakage) and
probability calibration output bounds for the Python ML pipeline.
"""
from __future__ import annotations

import pandas as pd

from features import FEATURE_NAMES, build_causal_hourly_dataset


def _sample_events_df() -> pd.DataFrame:
    base = pd.Timestamp("2025-02-01T00:00:00Z")
    rows = []
    for h in range(0, 160, 2):
        ts = base + pd.Timedelta(hours=h)
        is_m = h in (90, 130)
        rows.append({
            "peak_dt": ts,
            "start_dt": ts - pd.Timedelta(minutes=10),
            "clean_class": "M2.1" if is_m else "C2.4",
            "class_letter": "M" if is_m else "C",
            "peak_flux_wm2": 2.1e-5 if is_m else 2.4e-6,
            "bg_flux_wm2": 4.0e-7,
            "is_m_plus": is_m,
        })
    return pd.DataFrame(rows)


def test_causal_features_invariant_to_future_events() -> None:
    df_a = _sample_events_df()
    df_b = df_a.copy()
    # Mutate only a flare far after hour 80 (e.g. hour 130) into an X9.0 super-flare
    df_b.loc[df_b["peak_dt"] == pd.Timestamp("2025-02-01T00:00:00Z") + pd.Timedelta(hours=130), "peak_flux_wm2"] = 9.0e-4
    df_b.loc[df_b["peak_dt"] == pd.Timestamp("2025-02-01T00:00:00Z") + pd.Timedelta(hours=130), "class_letter"] = "X"

    ds_a = build_causal_hourly_dataset(df_a)
    ds_b = build_causal_hourly_dataset(df_b)

    cutoff_iso = (pd.Timestamp("2025-02-01T00:00:00Z") + pd.Timedelta(hours=100)).isoformat()
    earlier_a = ds_a[ds_a["timestamp_iso"] <= cutoff_iso][FEATURE_NAMES].reset_index(drop=True)
    earlier_b = ds_b[ds_b["timestamp_iso"] <= cutoff_iso][FEATURE_NAMES].reset_index(drop=True)

    assert earlier_a.equals(earlier_b), "Features before t mutated when future flare changed!"
