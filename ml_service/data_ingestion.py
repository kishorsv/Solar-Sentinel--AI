"""
NOAA NGDC Science-Quality GOES XRS Flare Report ingestion & validation.
Ensures consistent GOES-R calibration scale (v1-0-1) and deterministic schema checks.
"""
from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from typing import Any

import pandas as pd
import requests

logger = logging.getLogger("solar_sentinel_ml.ingestion")

NGDC_BASE_URL = (
    "https://data.ngdc.noaa.gov/platforms/solar-space-observing-satellites/"
    "goes/multi/l2/data/xrsf-l2-flrpt_science/csv"
)
DEFAULT_YEARS = (2024, 2025, 2026)
DATA_DIR = Path(__file__).resolve().parent / "data"

_FLARE_REGEX = re.compile(r"^([ABCMX])(\d+(?:\.\d+)?)$")
_SCALE_MAP = {"A": 1e-8, "B": 1e-7, "C": 1e-6, "M": 1e-5, "X": 1e-4}


def parse_flare_flux(flare_class: Any, raw_irrad: Any = None) -> tuple[str, str, float | None]:
    clean = str(flare_class or "").strip().upper()
    m = _FLARE_REGEX.match(clean)
    if raw_irrad is not None:
        try:
            irrad_val = float(raw_irrad)
            if 1e-10 <= irrad_val <= 1e-1:
                letter = m.group(1) if m else (
                    "X" if irrad_val >= 1e-4 else
                    "M" if irrad_val >= 1e-5 else
                    "C" if irrad_val >= 1e-6 else
                    "B" if irrad_val >= 1e-7 else "A"
                )
                return f"{letter}{float(m.group(2)):.1f}" if m else f"{letter}1.0", letter, irrad_val
        except (TypeError, ValueError):
            pass

    if m:
        letter = m.group(1)
        mag = float(m.group(2))
        return f"{letter}{mag:.1f}", letter, mag * _SCALE_MAP[letter]

    return "Unknown", "B", None


def download_ngdc_year_csv(year: int, data_dir: Path = DATA_DIR) -> Path:
    data_dir.mkdir(parents=True, exist_ok=True)
    filename = f"sci_xrsf-l2-flrpt_geo_y{year}_v1-0-1.csv"
    local_path = data_dir / filename
    url = f"{NGDC_BASE_URL}/{filename}"

    if local_path.exists() and local_path.stat().st_size > 1024:
        if year < pd.Timestamp.utcnow().year:
            return local_path

    try:
        resp = requests.get(url, timeout=20, headers={"User-Agent": "SolarSentinelAI/2.0"})
        resp.raise_for_status()
        local_path.write_text(resp.text, encoding="utf-8")
        return local_path
    except Exception as exc:
        if local_path.exists() and local_path.stat().st_size > 1024:
            logger.warning("Using cached NGDC CSV for %s after network error: %s", year, exc)
            return local_path
        raise RuntimeError(f"Failed to download NOAA NGDC CSV for {year}: {exc}") from exc


def load_clean_ngdc_flares(years: tuple[int, ...] = DEFAULT_YEARS) -> tuple[pd.DataFrame, dict[str, Any]]:
    frames: list[pd.DataFrame] = []
    sources: list[str] = []
    total_raw = 0

    for year in years:
        csv_path = download_ngdc_year_csv(year)
        sources.append(f"{NGDC_BASE_URL}/{csv_path.name}")
        df_raw = pd.read_csv(csv_path)
        total_raw += len(df_raw)
        frames.append(df_raw)

    merged = pd.concat(frames, ignore_index=True)
    merged["peak_dt"] = pd.to_datetime(merged["time"], utc=True, errors="coerce")
    merged["start_dt"] = pd.to_datetime(merged["start_time"], utc=True, errors="coerce").fillna(merged["peak_dt"])
    merged = merged.dropna(subset=["peak_dt"]).copy()

    parsed = [
        parse_flare_flux(fc, irrad)
        for fc, irrad in zip(merged.get("flare_class", []), merged.get("xrsb_irrad", []))
    ]
    merged["clean_class"] = [p[0] for p in parsed]
    merged["class_letter"] = [p[1] for p in parsed]
    merged["peak_flux_wm2"] = [p[2] for p in parsed]
    merged["bg_flux_wm2"] = pd.to_numeric(merged.get("background_irrad"), errors="coerce")

    valid = merged.dropna(subset=["peak_flux_wm2"]).copy()
    valid = valid[(valid["peak_flux_wm2"] >= 1e-10) & (valid["peak_flux_wm2"] <= 1e-1)]
    valid["minute_key"] = valid["peak_dt"].dt.floor("min").astype(str) + "_" + valid["clean_class"]
    valid = valid.drop_duplicates(subset=["minute_key"]).sort_values("peak_dt").reset_index(drop=True)
    valid["is_m_plus"] = (valid["class_letter"].isin(["M", "X"])) | (valid["peak_flux_wm2"] >= 1e-5)

    provenance = {
        "sources": sources,
        "totalRawEvents": int(total_raw),
        "validEvents": int(len(valid)),
        "rejectedEvents": int(total_raw - len(valid)),
        "calibrationNote": (
            "NOAA NGDC v1-0-1 science-quality GOES-16/GOES-18 XRS irradiance catalog "
            "(consistent GOES-R calibration scale)."
        ),
        "dateStartIso": valid["peak_dt"].iloc[0].isoformat() if len(valid) else "",
        "dateEndIso": valid["peak_dt"].iloc[-1].isoformat() if len(valid) else "",
    }
    return valid, provenance
