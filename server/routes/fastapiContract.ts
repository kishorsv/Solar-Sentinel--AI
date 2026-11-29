import { Router } from 'express';
import type { FastApiForecastResponse, RiskLevel } from '../../src/types/solar.ts';
import {
  getModelEvaluationReport,
  getModelHealth,
  loadPredictionHistory,
  predictFromLiveEndpoints,
  type ModelPredictionRecord,
} from '../ml/modelService.ts';
import { getNoaaXrayTelemetry } from '../services/noaaService.ts';
import { getNasaFlareEvents } from '../services/nasaService.ts';
import { getSolarIntelligence } from '../solarService.ts';
import { trackServerError } from '../services/systemMetricsService.ts';

export const fastapiContractRouter = Router();

function toContractRiskLevel(level: RiskLevel): FastApiForecastResponse['risk_level'] {
  switch (level) {
    case 'Critical':
      return 'CRITICAL';
    case 'High':
      return 'HIGH';
    case 'Moderate':
      return 'MODERATE';
    default:
      return 'LOW';
  }
}

function toContractQuality(
  status?: 'valid' | 'stale' | 'degraded'
): FastApiForecastResponse['data_quality'] {
  if (status === 'stale') return 'STALE';
  if (status === 'degraded') return 'DEGRADED';
  return 'OK';
}

function formatContractForecast(record: ModelPredictionRecord): FastApiForecastResponse {
  const issuedMs = Date.parse(record.predictionTimestamp) || Date.now();
  const horizonHours = record.forecastHorizonHours || 24;
  return {
    forecast_horizon_hours: horizonHours,
    target: 'M_CLASS_OR_STRONGER',
    probability: Number(record.probabilityMPlus24h.toFixed(4)),
    logistic_regression_probability:
      record.logRegProbability24h !== undefined
        ? Number(record.logRegProbability24h.toFixed(4))
        : null,
    persistence_baseline_probability: Number(record.persistenceBaseline24h.toFixed(4)),
    risk_level: toContractRiskLevel(record.riskCategory),
    risk_level_note:
      'Project-defined probability tiers (<15% LOW, 15-34.9% MODERATE, 35-64.9% HIGH, >=65% CRITICAL); not official NOAA SWPC R-scale advisories.',
    model_name: 'Solar Sentinel GBDT + Balanced Logistic Regression',
    model_version: record.modelVersion,
    issued_at: new Date(issuedMs).toISOString(),
    valid_until: new Date(issuedMs + horizonHours * 3600 * 1000).toISOString(),
    input_cutoff: record.latestInputObservationTimestamp || null,
    data_quality: toContractQuality(record.dataQualityStatus),
  };
}

/**
 * GET /health
 * Service status, model loaded/version, and live NOAA feed freshness.
 */
fastapiContractRouter.get('/health', async (_req, res) => {
  try {
    const [modelHealth, noaa] = await Promise.all([
      getModelHealth(),
      getNoaaXrayTelemetry(false).catch(() => null),
    ]);
    res.json({
      status: modelHealth.modelLoaded ? 'ok' : 'degraded',
      service: 'solar-sentinel-ai',
      timestamp: new Date().toISOString(),
      model: {
        loaded: modelHealth.modelLoaded,
        status: modelHealth.status,
        version: modelHealth.modelVersion ?? null,
        trained_at: modelHealth.trainedAt ?? null,
        test_samples: modelHealth.testSamples ?? null,
      },
      telemetry: {
        noaa_status: noaa?.status ?? 'unavailable',
        latest_observation_at: noaa?.latestObservation?.timestamp ?? null,
        observation_is_stale: noaa?.observationIsStale ?? true,
        cache_age_seconds: noaa?.cacheAgeSeconds ?? null,
      },
    });
  } catch (err) {
    res.status(503).json({
      status: 'unavailable',
      service: 'solar-sentinel-ai',
      timestamp: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Health check failed.',
    });
  }
});

/**
 * GET /observations/latest
 * Latest validated NOAA GOES XRS-A (0.05-0.4nm) and XRS-B (0.1-0.8nm) observation.
 */
fastapiContractRouter.get('/observations/latest', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const noaa = await getNoaaXrayTelemetry(refresh);

    if (!noaa.latestObservation || noaa.status === 'unavailable') {
      res.status(503).json({
        status: 'unavailable',
        data_quality: 'UNAVAILABLE',
        observation: null,
        source: noaa.source,
        error: noaa.error || 'Latest NOAA GOES X-ray observation is currently unavailable.',
      });
      return;
    }

    const obs = noaa.latestObservation;
    res.json({
      status: noaa.status,
      data_quality: noaa.observationIsStale ? 'STALE' : 'OK',
      observation: {
        observed_at: obs.timestamp,
        satellite: `GOES-${obs.satellite}`,
        xrsa_flux_wm2: obs.shortChannelFluxWm2,
        xrsb_flux_wm2: obs.longChannelFluxWm2,
        hardness_ratio: obs.hardnessRatio,
        flare_class: obs.flareClass,
      },
      validation: noaa.validation,
      cache_age_seconds: noaa.cacheAgeSeconds,
      source: noaa.source,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch latest observation.';
    trackServerError();
    res.status(503).json({
      status: 'unavailable',
      data_quality: 'UNAVAILABLE',
      observation: null,
      error: message,
    });
  }
});

/**
 * GET /forecast/current
 * Current 24-hour M1.0+ flare forecast in the STARFORGE SW-2 REST contract.
 */
fastapiContractRouter.get('/forecast/current', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const intel = await getSolarIntelligence(refresh);
    const issuedMs = Date.parse(intel.fetchedAt) || Date.now();
    const horizonHours = intel.prediction.horizonHours || 24;

    const payload: FastApiForecastResponse = {
      forecast_horizon_hours: horizonHours,
      target: 'M_CLASS_OR_STRONGER',
      probability: Number(intel.prediction.predictedProbability24h.toFixed(4)),
      logistic_regression_probability:
        intel.prediction.logRegProbability24h !== undefined
          ? Number(intel.prediction.logRegProbability24h.toFixed(4))
          : null,
      persistence_baseline_probability: Number(intel.prediction.persistenceBaseline24h.toFixed(4)),
      risk_level: toContractRiskLevel(intel.prediction.riskLevel),
      risk_level_note:
        'Project-defined probability tiers (<15% LOW, 15-34.9% MODERATE, 35-64.9% HIGH, >=65% CRITICAL); not official NOAA SWPC R-scale advisories.',
      model_name: 'Solar Sentinel GBDT + Balanced Logistic Regression',
      model_version: intel.prediction.modelVersion ?? intel.evaluation.modelVersion ?? 'solar-sentinel-gbdt-v2.0',
      issued_at: new Date(issuedMs).toISOString(),
      valid_until: new Date(issuedMs + horizonHours * 3600 * 1000).toISOString(),
      input_cutoff: intel.prediction.latestInputObservationTimestamp ?? intel.currentFlux.timeTag ?? null,
      data_quality: toContractQuality(intel.prediction.dataQualityStatus),
    };

    res.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Live forecast unavailable.';
    trackServerError();
    const nowIso = new Date().toISOString();
    const fallback: FastApiForecastResponse = {
      forecast_horizon_hours: 24,
      target: 'M_CLASS_OR_STRONGER',
      probability: null,
      logistic_regression_probability: null,
      persistence_baseline_probability: null,
      risk_level: 'UNAVAILABLE',
      risk_level_note: 'Upstream telemetry or saved model artifact is currently unavailable.',
      model_name: 'Solar Sentinel GBDT + Balanced Logistic Regression',
      model_version: 'unavailable',
      issued_at: nowIso,
      valid_until: nowIso,
      input_cutoff: null,
      data_quality: 'UNAVAILABLE',
      error: message,
    };
    res.status(503).json(fallback);
  }
});

/**
 * POST /forecast/run
 * Triggers an on-demand live inference run using the saved GBDT & Balanced Logistic Regression
 * artifacts, persists it to forecast history, and returns the Phase 6 contract payload.
 */
fastapiContractRouter.post('/forecast/run', async (_req, res) => {
  try {
    const record = await predictFromLiveEndpoints();
    res.json(formatContractForecast(record));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to run live forecast.';
    trackServerError();
    const nowIso = new Date().toISOString();
    res.status(503).json({
      forecast_horizon_hours: 24,
      target: 'M_CLASS_OR_STRONGER',
      probability: null,
      logistic_regression_probability: null,
      persistence_baseline_probability: null,
      risk_level: 'UNAVAILABLE',
      risk_level_note: 'On-demand forecast run failed due to unavailable upstream data.',
      model_name: 'Solar Sentinel GBDT + Balanced Logistic Regression',
      model_version: 'unavailable',
      issued_at: nowIso,
      valid_until: nowIso,
      input_cutoff: null,
      data_quality: 'UNAVAILABLE',
      error: message,
    } satisfies FastApiForecastResponse);
  }
});

/**
 * GET /forecast/history
 * Returns persisted forecast run history.
 */
fastapiContractRouter.get('/forecast/history', async (req, res) => {
  try {
    const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(240, rawLimit) : 50;
    const history = await loadPredictionHistory();
    const sliced = history.slice(0, safeLimit);

    res.json({
      count: sliced.length,
      total_recorded: history.length,
      forecasts: sliced.map((entry) => formatContractForecast(entry)),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load forecast history.',
    });
  }
});

/**
 * GET /analytics/metrics
 * Chronological untouched-test scientific benchmark comparing GBDT, Balanced Logistic Regression,
 * and Persistence Baseline across Brier Score, BSS, TSS, ROC-AUC, PR-AUC, ECE, and Calibration.
 */
fastapiContractRouter.get('/analytics/metrics', async (_req, res) => {
  try {
    const report = await getModelEvaluationReport();
    res.json({
      model_version: report.modelVersion,
      trained_at: report.trainedAt,
      forecast_horizon_hours: report.horizonHours,
      target: 'M_CLASS_OR_STRONGER',
      provenance: report.provenance,
      splits: report.splits,
      persistence_rule: report.persistenceRuleDescription,
      models: {
        gbdt: {
          name: 'Solar Sentinel GBDT',
          algorithm: report.algorithm,
          validation_metrics: report.validationMetrics,
          test_metrics: report.testAiMetrics,
        },
        logistic_regression: {
          name: 'Balanced Logistic Regression',
          algorithm: report.logRegAlgorithm,
          validation_metrics: report.validationLogRegMetrics,
          test_metrics: report.testLogRegMetrics,
        },
        persistence: {
          name: 'Persistence Baseline',
          algorithm: 'Empirical Trailing-24h Flare Tier Recurrence Rate (Train Split)',
          test_metrics: report.testPersistenceMetrics,
        },
      },
      calibration_bins: report.calibrationBins,
      feature_importance: report.featureImportance,
      limitations: report.limitations,
    });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Evaluation metrics unavailable.',
    });
  }
});

/**
 * GET /events/recent
 * Recent NASA DONKI / NOAA flare event catalog with date & class filters.
 */
fastapiContractRouter.get('/events/recent', async (req, res) => {
  try {
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const rawFilter = typeof req.query.classFilter === 'string' ? req.query.classFilter.toUpperCase() : 'ALL';
    const classFilter: 'ALL' | 'C+' | 'M+' | 'X' =
      rawFilter === 'C+' || rawFilter === 'M+' || rawFilter === 'X' ? rawFilter : 'ALL';
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

    const flares = await getNasaFlareEvents({
      startDate,
      endDate,
      classFilter,
      forceRefresh: refresh,
    });

    res.json({
      status: flares.status,
      query: flares.query,
      counts: flares.counts,
      last_synchronized_at: flares.lastSynchronizedAt,
      source: flares.source,
      events: flares.events.length > 0 ? flares.events : flares.supplementalNoaaEvents,
      supplemental_noaa_events: flares.supplementalNoaaEvents,
      error: flares.error,
    });
  } catch (err) {
    res.status(503).json({
      status: 'unavailable',
      events: [],
      error: err instanceof Error ? err.message : 'Recent flare events unavailable.',
    });
  }
});
