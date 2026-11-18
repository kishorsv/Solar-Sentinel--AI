# Solar Sentinel AI — Python XGBoost + FastAPI ML Service

## Architecture Overview
- **Offline Training (`train.py`)**: Downloads multi-year NOAA NGDC GOES XRS Flare Reports (`y2024`, `y2025`, `y2026`), builds strictly causal hourly features (`features.py`), trains `XGBClassifier` + Scikit-learn Platt calibration (`CalibratedClassifierCV`) on chronological 60% / 24h embargo / 20% Val / 24h embargo / 20% Test splits, and saves `artifacts/solar_sentinel_xgb.joblib` + `artifacts/evaluation_report.json`.
- **FastAPI Serving (`main.py`)**: Loads saved artifacts at boot (never retraining on API requests) and exposes `GET /health`, `GET /model/info`, `POST /predict`, `GET /model/evaluation`, and `GET /model/history`.
- **Node.js Bridge**: Set `ML_SERVICE_URL=http://127.0.0.1:8000` in environment variables so the Solar Sentinel Node.js server proxies live scoring to this FastAPI service (falling back automatically to the built-in Node.js GBDT artifacts when running standalone).

## Running Standalone
```bash
cd ml_service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python train.py
uvicorn main:app --host 0.0.0.0 --port 8000
```

## Running Tests
```bash
pytest test_pipeline.py
```
