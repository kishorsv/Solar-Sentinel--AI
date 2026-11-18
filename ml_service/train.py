"""
Offline training & chronological out-of-time evaluation pipeline using
XGBoost + Scikit-learn Platt calibration, persistence baseline comparison,
and serialized joblib / JSON artifacts.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    precision_recall_fscore_support,
    roc_auc_score,
)
from xgboost import XGBClassifier

from data_ingestion import load_clean_ngdc_flares
from features import FEATURE_NAMES, build_causal_hourly_dataset

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
MODEL_JOBLIB_PATH = ARTIFACTS_DIR / "solar_sentinel_xgb.joblib"
EVAL_JSON_PATH = ARTIFACTS_DIR / "evaluation_report.json"


def compute_metrics(y_true: np.ndarray, probs: np.ndarray, threshold: float, base_brier: float | None = None) -> dict[str, Any]:
    preds = (probs >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, preds, labels=[0, 1]).ravel()
    tpr = tp / max(1, tp + fn)
    fpr = fp / max(1, fp + tn)
    tss = tpr - fpr
    prec, rec, f1, _ = precision_recall_fscore_support(y_true, preds, average="binary", zero_division=0)
    brier = float(brier_score_loss(y_true, probs))
    roc_auc = float(roc_auc_score(y_true, probs)) if len(np.unique(y_true)) > 1 else 0.5
    pr_auc = float(average_precision_score(y_true, probs)) if len(np.unique(y_true)) > 1 else 0.0

    return {
        "brierScore": round(brier, 4),
        "brierSkillScore": round(1.0 - brier / base_brier, 4) if base_brier and base_brier > 0 else None,
        "tss": round(float(tss), 4),
        "rocAuc": round(roc_auc, 4),
        "prAuc": round(pr_auc, 4),
        "precision": round(float(prec), 4),
        "recall": round(float(rec), 4),
        "falseAlarmRate": round(float(fpr), 4),
        "f1": round(float(f1), 4),
        "threshold": round(float(threshold), 3),
        "confusionMatrix": {"tp": int(tp), "fp": int(fp), "tn": int(tn), "fn": int(fn)},
    }


def train_and_save() -> dict[str, Any]:
    events_df, provenance = load_clean_ngdc_flares()
    ds = build_causal_hourly_dataset(events_df)
    n = len(ds)
    embargo = 24
    train_end = int(n * 0.6)
    val_start = train_end + embargo
    val_end = int(n * 0.8)
    test_start = val_end + embargo

    train_df = ds.iloc[:train_end]
    val_df = ds.iloc[val_start:val_end]
    test_df = ds.iloc[test_start:]

    X_train, y_train = train_df[FEATURE_NAMES].to_numpy(), train_df["target_m_plus_next_24h"].to_numpy()
    X_val, y_val = val_df[FEATURE_NAMES].to_numpy(), val_df["target_m_plus_next_24h"].to_numpy()
    X_test, y_test = test_df[FEATURE_NAMES].to_numpy(), test_df["target_m_plus_next_24h"].to_numpy()

    pos_rate = float(np.mean(y_train))
    scale_pos = min(3.0, max(1.0, np.sqrt((1.0 - pos_rate) / max(1e-4, pos_rate))))

    best_clf = None
    best_cal = None
    best_brier = float("inf")
    best_threshold = 0.4

    for max_depth, n_est, lr, reg_lam in [(3, 120, 0.05, 4.0), (4, 160, 0.04, 6.0)]:
        base = XGBClassifier(
            n_estimators=n_est,
            max_depth=max_depth,
            learning_rate=lr,
            reg_lambda=reg_lam,
            subsample=0.85,
            colsample_bytree=0.9,
            scale_pos_weight=scale_pos,
            eval_metric="logloss",
            random_state=42,
        )
        base.fit(X_train, y_train)
        cal = CalibratedClassifierCV(base, method="sigmoid", cv="prefit")
        cal.fit(X_val, y_val)
        val_probs = cal.predict_proba(X_val)[:, 1]
        val_brier = float(brier_score_loss(y_val, val_probs))
        if val_brier < best_brier:
            best_brier = val_brier
            best_clf = base
            best_cal = cal
            best_tss = -1.0
            for th in np.arange(0.15, 0.72, 0.025):
                m = compute_metrics(y_val, val_probs, float(th))
                if m["tss"] > best_tss:
                    best_tss = m["tss"]
                    best_threshold = float(th)

    persistence_rates = (
        train_df.groupby("yesterday_tier")["target_m_plus_next_24h"].mean().to_dict()
    )
    test_pers_probs = test_df["yesterday_tier"].map(persistence_rates).fillna(pos_rate).to_numpy()
    test_ai_probs = best_cal.predict_proba(X_test)[:, 1]

    test_pers_metrics = compute_metrics(y_test, test_pers_probs, best_threshold)
    test_ai_metrics = compute_metrics(y_test, test_ai_probs, best_threshold, test_pers_metrics["brierScore"])
    val_metrics = compute_metrics(y_val, best_cal.predict_proba(X_val)[:, 1], best_threshold)

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    bundle = {
        "modelVersion": "solar-sentinel-xgb-v2.0",
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "featureNames": FEATURE_NAMES,
        "calibrator": best_cal,
        "baseModel": best_clf,
        "decisionThreshold": best_threshold,
        "persistenceRates": persistence_rates,
    }
    joblib.dump(bundle, MODEL_JOBLIB_PATH)

    report = {
        "modelVersion": bundle["modelVersion"],
        "algorithm": "XGBoost Classifier + Sigmoid Platt Calibration (Scikit-learn)",
        "trainedAt": bundle["trainedAt"],
        "provenance": provenance,
        "splits": {
            "totalSamples": n,
            "trainSamples": len(train_df),
            "validationSamples": len(val_df),
            "testSamples": len(test_df),
            "embargoHours": embargo,
            "trainPeriod": [train_df["timestamp_iso"].iloc[0], train_df["timestamp_iso"].iloc[-1]],
            "validationPeriod": [val_df["timestamp_iso"].iloc[0], val_df["timestamp_iso"].iloc[-1]],
            "testPeriod": [test_df["timestamp_iso"].iloc[0], test_df["timestamp_iso"].iloc[-1]],
        },
        "validationMetrics": val_metrics,
        "testAiMetrics": test_ai_metrics,
        "testPersistenceMetrics": test_pers_metrics,
        "featureImportance": sorted(
            [
                {"feature": fname, "importance": round(float(imp), 4)}
                for fname, imp in zip(FEATURE_NAMES, best_clf.feature_importances_)
            ],
            key=lambda d: d["importance"],
            reverse=True,
        ),
    }
    EVAL_JSON_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    out = train_and_save()
    print(json.dumps(out, indent=2))
