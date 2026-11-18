"""
FastAPI ML Inference Microservice for Solar Sentinel AI.
Loads pre-trained serialized XGBoost + Platt calibration artifacts once at startup.
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import requests
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from features import FEATURE_NAMES
from train import ARTIFACTS_DIR, EVAL_JSON_PATH, MODEL_JOBLIB_PATH

HISTORY_JSON_PATH = ARTIFACTS_DIR / "prediction_history.json"

app = FastAPI(title="Solar Sentinel ML Inference Service", version="2.0.0")
_MODEL_BUNDLE: dict[str, Any] | None = None
_EVAL_REPORT: dict[str, Any] | None = None


class PredictPayload(BaseModel):
    observationTimestamp: str | None = None
    longFluxWm2: float | None = None
    shortFluxWm2: float | None = None
    recentFlaresCount: int | None = None


def _ensure_loaded() -> tuple[dict[str, Any], dict[str, Any]]:
    global _MODEL_BUNDLE, _EVAL_REPORT
    if _MODEL_BUNDLE is None or _EVAL_REPORT is None:
        if not MODEL_JOBLIB_PATH.exists() or not EVAL_JSON_PATH.exists():
            raise HTTPException(
                status_code=503,
                detail="Trained ML artifacts not found. Run `python train.py` offline before serving.",
            )
        _MODEL_BUNDLE = joblib.load(MODEL_JOBLIB_PATH)
        _EVAL_REPORT = json.loads(EVAL_JSON_PATH.read_text(encoding="utf-8"))
    return _MODEL_BUNDLE, _EVAL_REPORT


def _classify_risk(prob: float) -> str:
    if prob >= 0.65:
        return "Critical"
    if prob >= 0.35:
        return "High"
    if prob >= 0.15:
        return "Moderate"
    return "Low"


@app.get("/health")
def health() -> dict[str, Any]:
    loaded = MODEL_JOBLIB_PATH.exists() and EVAL_JSON_PATH.exists()
    return {
        "status": "ready" if loaded else "untrained",
        "modelLoaded": loaded,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/model/info")
def model_info() -> dict[str, Any]:
    bundle, report = _ensure_loaded()
    return {
        "modelVersion": bundle["modelVersion"],
        "algorithm": report["algorithm"],
        "trainedAt": bundle["trainedAt"],
        "horizonHours": 24,
        "featureNames": FEATURE_NAMES,
        "decisionThreshold": bundle["decisionThreshold"],
        "splits": report["splits"],
        "provenance": report["provenance"],
    }


@app.get("/model/evaluation")
def model_evaluation() -> dict[str, Any]:
    _, report = _ensure_loaded()
    return report


@app.get("/model/history")
def model_history(limit: int = 48) -> dict[str, Any]:
    if not HISTORY_JSON_PATH.exists():
        return {"count": 0, "predictions": []}
    rows = json.loads(HISTORY_JSON_PATH.read_text(encoding="utf-8"))
    return {"count": min(limit, len(rows)), "predictions": rows[:limit]}


@app.post("/predict")
def predict(payload: PredictPayload | None = None) -> dict[str, Any]:
    bundle, _ = _ensure_loaded()
    now_dt = datetime.now(timezone.utc)
    now_ts = now_dt.timestamp()

    # Fetch live NOAA GOES flux & 7d flare catalog
    xray_resp = requests.get(
        "https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json", timeout=8
    )
    flare_resp = requests.get(
        "https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json", timeout=8
    )
    xray_rows = xray_resp.json() if xray_resp.ok else []
    flare_rows = flare_resp.json() if flare_resp.ok else []

    long_flux = payload.longFluxWm2 if payload and payload.longFluxWm2 else 1.5e-7
    latest_obs_iso = payload.observationTimestamp or now_dt.isoformat()
    max1h, max6h, max24h, sum24h, cnt24h = long_flux, long_flux, long_flux, 0.0, 0
    log_vals: list[float] = []

    for row in xray_rows:
        if row.get("energy") != "0.1-0.8nm":
            continue
        fl = float(row.get("flux") or 0.0)
        if fl <= 0:
            continue
        ts_str = row.get("time_tag", "")
        try:
            obs_ts = datetime.fromisoformat(ts_str.replace("Z", "+00:00")).timestamp()
        except Exception:
            continue
        age_h = (now_ts - obs_ts) / 3600.0
        if 0 <= age_h <= 24:
            max24h = max(max24h, fl)
            sum24h += fl
            cnt24h += 1
            log_vals.append(math.log10(max(1e-9, fl)))
            if age_h <= 6:
                max6h = max(max6h, fl)
            if age_h <= 1:
                max1h = max(max1h, fl)
            latest_obs_iso = ts_str

    c24, c72, m24, m72 = 0, 0, 0, 0
    last_m_ts: float | None = None
    for row in flare_rows:
        ts_str = row.get("max_time") or row.get("begin_time") or ""
        try:
            f_ts = datetime.fromisoformat(ts_str.replace("Z", "+00:00")).timestamp()
        except Exception:
            continue
        age_h = (now_ts - f_ts) / 3600.0
        cls = str(row.get("max_class") or "").upper()
        is_m = cls.startswith("M") or cls.startswith("X")
        if is_m and (last_m_ts is None or f_ts > last_m_ts):
            last_m_ts = f_ts
        if age_h <= 72:
            if cls.startswith("C"):
                c72 += 1
            if is_m:
                m72 += 1
        if age_h <= 24:
            if cls.startswith("C"):
                c24 += 1
            if is_m:
                m24 += 1

    mean24h = max(1e-8, sum24h / cnt24h) if cnt24h > 0 else max(1e-8, long_flux)
    log_mean24 = math.log10(mean24h)
    log_max1 = math.log10(max(1e-8, max1h))
    log_max6 = math.log10(max(1e-8, max6h))
    log_max24 = math.log10(max(1e-8, max24h))
    std24 = float(np.std(log_vals)) if len(log_vals) > 1 else 0.0
    trend6 = log_max6 - log_mean24
    hours_since_m = min(168.0, (now_ts - last_m_ts) / 3600.0) if last_m_ts else 168.0

    vec = np.array([[
        log_max1, log_max6, log_max24, log_mean24, std24, trend6,
        c24, c72, m24, m72, hours_since_m
    ]], dtype=float)
    prob = float(bundle["calibrator"].predict_proba(vec)[0, 1])

    tier = "M_PLUS" if m24 > 0 else "C5_PLUS" if max24h >= 5e-6 else "C_LOW" if c24 > 0 else "QUIET"
    pers_prob = float(bundle["persistenceRates"].get(tier, 0.15))

    result = {
        "predictionTimestamp": now_dt.isoformat(),
        "predictionGeneratedAt": now_dt.isoformat(),
        "forecastHorizonHours": 24,
        "probabilityMPlus24h": round(prob, 4),
        "persistenceBaseline24h": round(pers_prob, 4),
        "riskCategory": _classify_risk(prob),
        "modelVersion": bundle["modelVersion"],
        "latestInputObservationTimestamp": latest_obs_iso,
        "dataQualityStatus": "valid" if xray_rows else "degraded",
    }

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    hist = json.loads(HISTORY_JSON_PATH.read_text(encoding="utf-8")) if HISTORY_JSON_PATH.exists() else []
    hist.insert(0, result)
    HISTORY_JSON_PATH.write_text(json.dumps(hist[:240], indent=2), encoding="utf-8")
    return result
