import express from 'express';
import {
  getModelEvaluationReport,
  getModelHealth,
  getModelInfo,
  loadPredictionHistory,
  predictFromLiveEndpoints,
  retrainValidatedModel,
} from '../ml/modelService.ts';

export const modelRouter = express.Router();

let schedulerHandle: ReturnType<typeof setInterval> | null = null;

export function startModelScoringScheduler(): void {
  if (schedulerHandle) return;
  // Warm up saved artifact & log initial live prediction once on boot
  void predictFromLiveEndpoints().catch((err) => {
    console.warn('[ModelScheduler] Initial scoring skipped:', err instanceof Error ? err.message : err);
  });

  // Score live NOAA observations every 30 minutes and persist validated forecast history
  schedulerHandle = setInterval(() => {
    void predictFromLiveEndpoints().catch((err) => {
      console.warn('[ModelScheduler] Scheduled scoring failed:', err instanceof Error ? err.message : err);
    });
  }, 30 * 60 * 1000);
}

// GET /api/model/health
modelRouter.get('/health', async (_req, res) => {
  try {
    const health = await getModelHealth();
    res.status(health.modelLoaded ? 200 : 503).json(health);
  } catch (err) {
    res.status(503).json({
      status: 'untrained',
      modelLoaded: false,
      error: err instanceof Error ? err.message : 'Unable to check model health.',
    });
  }
});

// GET /api/model/info
modelRouter.get('/info', async (_req, res) => {
  try {
    const info = await getModelInfo();
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(info);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load model metadata.',
    });
  }
});

// POST /api/model/predict
modelRouter.post('/predict', async (_req, res) => {
  try {
    const prediction = await predictFromLiveEndpoints();
    res.json(prediction);
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Live prediction failed.',
    });
  }
});

// GET /api/model/evaluation
modelRouter.get('/evaluation', async (_req, res) => {
  try {
    const report = await getModelEvaluationReport();
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(report);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load evaluation report.',
    });
  }
});

// GET /api/model/history
modelRouter.get('/history', async (req, res) => {
  try {
    const limitRaw = parseInt(String(req.query.limit ?? '48'), 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(240, limitRaw) : 48;
    const history = await loadPredictionHistory();
    res.json({
      count: Math.min(limit, history.length),
      totalRecorded: history.length,
      predictions: history.slice(0, limit),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load prediction history.',
    });
  }
});

// POST /api/model/retrain
modelRouter.post('/retrain', async (_req, res) => {
  try {
    const { artifact, report } = await retrainValidatedModel();
    res.json({
      status: 'retrained',
      modelVersion: artifact.modelVersion,
      trainedAt: artifact.trainedAt,
      splits: report.splits,
      validationMetrics: report.validationMetrics,
      testAiMetrics: report.testAiMetrics,
      testPersistenceMetrics: report.testPersistenceMetrics,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Model retraining failed.',
    });
  }
});
