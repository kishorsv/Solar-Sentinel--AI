import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BacktestPoint, CalibrationBin } from '../../src/types/solar.ts';
import {
  buildCalibrationBins,
  computeExtendedMetrics,
  predictCalibratedProbability,
  predictLogRegProbability,
  trainBalancedLogisticRegression,
  trainSolarGbdt,
  type ExtendedModelMetrics,
  type TrainedGbdtArtifact,
} from './gbdt.ts';
import {
  loadHistoricalNgdcDataset,
  ML_FEATURE_NAMES,
  type HourlySampleRow,
} from './historicalIngestion.ts';

export interface SavedEvaluationReport {
  modelVersion: string;
  algorithm: string;
  logRegAlgorithm: string;
  trainedAt: string;
  horizonHours: number;
  provenance: {
    sources: string[];
    totalRawEvents: number;
    validEvents: number;
    rejectedEvents: number;
    calibrationNote: string;
    dateStartIso: string;
    dateEndIso: string;
  };
  splits: {
    totalSamples: number;
    trainSamples: number;
    validationSamples: number;
    testSamples: number;
    embargoHours: number;
    trainPeriod: [string, string];
    validationPeriod: [string, string];
    testPeriod: [string, string];
    trainPositiveRate: number;
    validationPositiveRate: number;
    testPositiveRate: number;
  };
  persistenceRuleDescription: string;
  validationMetrics: ExtendedModelMetrics;
  validationLogRegMetrics: ExtendedModelMetrics;
  testAiMetrics: ExtendedModelMetrics;
  testLogRegMetrics: ExtendedModelMetrics;
  testPersistenceMetrics: ExtendedModelMetrics;
  calibrationBins: CalibrationBin[];
  featureImportance: Array<{ feature: string; importance: number }>;
  testBacktestTimeline: BacktestPoint[];
  limitations: string[];
}

export const ARTIFACTS_DIR = path.resolve(process.cwd(), 'server', 'ml', 'artifacts');
export const MODEL_ARTIFACT_PATH = path.join(ARTIFACTS_DIR, 'trained_model.json');
export const EVALUATION_ARTIFACT_PATH = path.join(ARTIFACTS_DIR, 'evaluation_report.json');
export const HISTORY_ARTIFACT_PATH = path.join(ARTIFACTS_DIR, 'prediction_history.json');

function computePersistenceLookup(
  trainRows: HourlySampleRow[]
): TrainedGbdtArtifact['persistenceRateByTier'] {
  const tiers: Array<HourlySampleRow['yesterdayStrongestClass']> = [
    'M_PLUS',
    'C5_PLUS',
    'C_LOW',
    'QUIET',
  ];
  const sums: Record<string, { pos: number; total: number }> = {};
  for (const t of tiers) sums[t] = { pos: 0, total: 0 };

  for (const r of trainRows) {
    sums[r.yesterdayStrongestClass].total += 1;
    sums[r.yesterdayStrongestClass].pos += r.targetMPlusNext24h;
  }

  const globalPos = trainRows.filter((r) => r.targetMPlusNext24h === 1).length;
  const globalRate = globalPos / Math.max(1, trainRows.length);

  return {
    M_PLUS:
      sums.M_PLUS.total >= 20
        ? Number((sums.M_PLUS.pos / sums.M_PLUS.total).toFixed(4))
        : Math.min(0.85, globalRate * 2.1),
    C5_PLUS:
      sums.C5_PLUS.total >= 20
        ? Number((sums.C5_PLUS.pos / sums.C5_PLUS.total).toFixed(4))
        : Math.min(0.7, globalRate * 1.4),
    C_LOW:
      sums.C_LOW.total >= 20
        ? Number((sums.C_LOW.pos / sums.C_LOW.total).toFixed(4))
        : globalRate * 0.85,
    QUIET:
      sums.QUIET.total >= 20
        ? Number((sums.QUIET.pos / sums.QUIET.total).toFixed(4))
        : Math.max(0.03, globalRate * 0.45),
  };
}

export async function runTrainingAndSaveArtifacts(): Promise<{
  artifact: TrainedGbdtArtifact;
  report: SavedEvaluationReport;
}> {
  const { samples, provenance } = await loadHistoricalNgdcDataset();
  const n = samples.length;
  if (n < 500) {
    throw new Error(`Dataset too small for train/val/test split (${n} hourly windows).`);
  }

  // Strict chronological 60% / 20% / 20% split with 24-hour embargo gaps
  const embargoHours = 24;
  const trainEndIdx = Math.floor(n * 0.6);
  const valStartIdx = trainEndIdx + embargoHours;
  const valEndIdx = Math.floor(n * 0.8);
  const testStartIdx = valEndIdx + embargoHours;

  if (testStartIdx >= n - 50) {
    throw new Error('Chronological dataset boundaries leave insufficient test windows.');
  }

  const trainRows = samples.slice(0, trainEndIdx);
  const valRows = samples.slice(valStartIdx, valEndIdx);
  const testRows = samples.slice(testStartIdx);

  const persistenceRateByTier = computePersistenceLookup(trainRows);

  const XTrain = trainRows.map((r) => r.features);
  const yTrain = trainRows.map((r) => r.targetMPlusNext24h);
  const XVal = valRows.map((r) => r.features);
  const yVal = valRows.map((r) => r.targetMPlusNext24h);
  const XTest = testRows.map((r) => r.features);
  const yTest = testRows.map((r) => r.targetMPlusNext24h);

  const { artifact, validationMetrics } = trainSolarGbdt({
    XTrain,
    yTrain,
    XVal,
    yVal,
    featureNames: [...ML_FEATURE_NAMES],
    persistenceRateByTier,
  });

  const { model: logRegModel, validationMetrics: validationLogRegMetrics } =
    trainBalancedLogisticRegression({
      XTrain,
      yTrain,
      XVal,
      yVal,
    });

  artifact.logisticRegression = logRegModel;

  // Untouched holdout Test evaluation (identical samples across all 3 models)
  const testAiProbs = XTest.map((x) => predictCalibratedProbability(artifact, x));
  const testLogRegProbs = XTest.map((x) => predictLogRegProbability(logRegModel, x));
  const testPersProbs = testRows.map((r) => persistenceRateByTier[r.yesterdayStrongestClass]);

  const testPersMetrics = computeExtendedMetrics(
    yTest,
    testPersProbs,
    artifact.decisionThreshold
  );
  const testAiMetrics = computeExtendedMetrics(
    yTest,
    testAiProbs,
    artifact.decisionThreshold,
    testPersMetrics.brierScore
  );
  const testLogRegMetrics = computeExtendedMetrics(
    yTest,
    testLogRegProbs,
    logRegModel.decisionThreshold,
    testPersMetrics.brierScore
  );

  const calibrationBins = buildCalibrationBins(
    yTest,
    testAiProbs,
    testPersProbs,
    testLogRegProbs
  );

  // Sample up to 140 chronological points from the untouched test period for dashboard charting
  const step = Math.max(1, Math.floor(testRows.length / 140));
  const testBacktestTimeline: BacktestPoint[] = [];
  for (let i = 0; i < testRows.length; i += step) {
    const r = testRows[i];
    testBacktestTimeline.push({
      timestamp: r.timestampIso,
      timestampMs: r.timestampMs,
      actualMPlusNext24h: r.targetMPlusNext24h,
      aiProbability: Number(testAiProbs[i].toFixed(4)),
      logRegProbability: Number(testLogRegProbs[i].toFixed(4)),
      persistenceProbability: Number(testPersProbs[i].toFixed(4)),
      cCountPast24h: r.cCount24h,
      mCountPast24h: r.mPlusCount24h,
      maxFluxPast24h: r.maxFlux24h,
    });
  }

  const trainPos = yTrain.filter((y) => y === 1).length;
  const valPos = yVal.filter((y) => y === 1).length;
  const testPos = yTest.filter((y) => y === 1).length;

  const report: SavedEvaluationReport = {
    modelVersion: artifact.modelVersion,
    algorithm: artifact.algorithm,
    logRegAlgorithm: logRegModel.algorithm,
    trainedAt: artifact.trainedAt,
    horizonHours: 24,
    provenance,
    splits: {
      totalSamples: n,
      trainSamples: trainRows.length,
      validationSamples: valRows.length,
      testSamples: testRows.length,
      embargoHours,
      trainPeriod: [trainRows[0].timestampIso, trainRows[trainRows.length - 1].timestampIso],
      validationPeriod: [valRows[0].timestampIso, valRows[valRows.length - 1].timestampIso],
      testPeriod: [testRows[0].timestampIso, testRows[testRows.length - 1].timestampIso],
      trainPositiveRate: Number((trainPos / trainRows.length).toFixed(4)),
      validationPositiveRate: Number((valPos / valRows.length).toFixed(4)),
      testPositiveRate: Number((testPos / testRows.length).toFixed(4)),
    },
    persistenceRuleDescription:
      'Persistence maps the strongest solar flare tier observed in the trailing 24 hours (M/X, C5+, C1–C4.9, or Quiet) to its empirical Training-period 24-hour M+ recurrence rate.',
    validationMetrics,
    validationLogRegMetrics,
    testAiMetrics,
    testLogRegMetrics,
    testPersistenceMetrics: testPersMetrics,
    calibrationBins,
    featureImportance: artifact.featureGainImportance,
    testBacktestTimeline,
    limitations: [
      'Model uses multi-year NOAA NGDC GOES X-ray flare irradiance & cadence history; it does not ingest SDO/HMI full-disk vector magnetograms.',
      'Holdout performance depends on solar-cycle activity regime and cannot guarantee identical skill during sudden behind-the-limb active region emergence.',
      'Decision thresholds and Platt probability calibrations for both GBDT and Balanced Logistic Regression are fit strictly on the chronological Validation period before untouched Test scoring.',
    ],
  };

  await fs.mkdir(ARTIFACTS_DIR, { recursive: true });
  await fs.writeFile(MODEL_ARTIFACT_PATH, JSON.stringify(artifact), 'utf8');
  await fs.writeFile(EVALUATION_ARTIFACT_PATH, JSON.stringify(report, null, 2), 'utf8');

  return { artifact, report };
}

// Allow CLI execution: npx tsx server/ml/trainModel.ts
const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  runTrainingAndSaveArtifacts()
    .then(({ artifact, report }) => {
      console.log('=== Solar Sentinel AI Training Complete ===');
      console.log('Model Version:', artifact.modelVersion);
      console.log('Splits (Train / Val / Test):', report.splits.trainSamples, report.splits.validationSamples, report.splits.testSamples);
      console.log('Validation Metrics:', report.validationMetrics);
      console.log('Untouched Test GBDT Metrics:', report.testAiMetrics);
      console.log('Untouched Test Balanced LogReg Metrics:', report.testLogRegMetrics);
      console.log('Untouched Test Persistence Metrics:', report.testPersistenceMetrics);
      console.log('Saved Artifacts to:', ARTIFACTS_DIR);
    })
    .catch((err) => {
      console.error('Training failed:', err);
      process.exit(1);
    });
}
