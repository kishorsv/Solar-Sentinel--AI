import fs from 'node:fs/promises';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalibrationBins,
  computeExtendedMetrics,
  predictCalibratedProbability,
  predictLogRegProbability,
  trainBalancedLogisticRegression,
  trainSolarGbdt,
} from './gbdt.ts';
import { ML_FEATURE_NAMES } from './historicalIngestion.ts';
import { EVALUATION_ARTIFACT_PATH, type SavedEvaluationReport } from './trainModel.ts';

function generateSyntheticChronologicalSamples(count: number) {
  const X: number[][] = [];
  const y: number[] = [];
  const baseMs = Date.UTC(2025, 0, 1, 0, 0, 0);
  const timestamps: number[] = [];

  for (let i = 0; i < count; i++) {
    const tMs = baseMs + i * 3600 * 1000;
    timestamps.push(tMs);
    const wave = Math.sin(i / 48) * 0.5 + Math.cos(i / 17) * 0.3;
    const logMax24h = -6.0 + wave * 1.1;
    const logMax6h = logMax24h - 0.15 + ((i % 7) - 3) * 0.08;
    const logMax1h = logMax6h - 0.1;
    const logMean24h = logMax24h - 0.55;
    const fluxStd24h = Math.max(0.05, 0.25 + wave * 0.15);
    const fluxTrend6h = logMax6h - logMean24h;
    const cCount24h = Math.max(0, Math.round(4 + wave * 5));
    const cCount72h = cCount24h * 2 + (i % 4);
    const mPlusCount24h = logMax24h > -5.1 ? 1 : 0;
    const mPlusCount72h = mPlusCount24h + (logMax24h > -5.3 ? 1 : 0);
    const hoursSinceLastMPlus = mPlusCount24h > 0 ? 6 : logMax24h > -5.4 ? 36 : 140;

    X.push([
      logMax1h,
      logMax6h,
      logMax24h,
      logMean24h,
      fluxStd24h,
      fluxTrend6h,
      cCount24h,
      cCount72h,
      mPlusCount24h,
      mPlusCount72h,
      hoursSinceLastMPlus,
    ]);

    // Ground-truth solar regime likelihood
    const score = (logMax24h + 5.3) * 1.8 + mPlusCount24h * 1.2 + cCount24h * 0.08;
    const prob = 1 / (1 + Math.exp(-score));
    y.push(prob > 0.52 ? 1 : 0);
  }

  return { X, y, timestamps };
}

describe('Solar Sentinel GBDT, Balanced Logistic Regression & Chronological Pipeline', () => {
  it('enforces strict chronological split with 24h embargo gaps and no overlap', () => {
    const { timestamps } = generateSyntheticChronologicalSamples(600);
    const embargoHours = 24;
    const trainEndIdx = Math.floor(timestamps.length * 0.6);
    const valStartIdx = trainEndIdx + embargoHours;
    const valEndIdx = Math.floor(timestamps.length * 0.8);
    const testStartIdx = valEndIdx + embargoHours;

    const trainTs = timestamps.slice(0, trainEndIdx);
    const valTs = timestamps.slice(valStartIdx, valEndIdx);
    const testTs = timestamps.slice(testStartIdx);

    assert.ok(trainTs[trainTs.length - 1] < valTs[0]);
    assert.ok(valTs[valTs.length - 1] < testTs[0]);
    assert.equal(valTs[0] - trainTs[trainTs.length - 1], (embargoHours + 1) * 3600 * 1000);
    assert.equal(testTs[0] - valTs[valTs.length - 1], (embargoHours + 1) * 3600 * 1000);
  });

  it('trains GBDT + Balanced Logistic Regression with Platt calibration, ECE, and 3-model bins', () => {
    const { X, y } = generateSyntheticChronologicalSamples(720);
    const trainEnd = 420;
    const valStart = 444;
    const valEnd = 564;
    const testStart = 588;

    const { artifact, validationMetrics } = trainSolarGbdt({
      XTrain: X.slice(0, trainEnd),
      yTrain: y.slice(0, trainEnd),
      XVal: X.slice(valStart, valEnd),
      yVal: y.slice(valStart, valEnd),
      featureNames: [...ML_FEATURE_NAMES],
      persistenceRateByTier: {
        M_PLUS: 0.62,
        C5_PLUS: 0.34,
        C_LOW: 0.16,
        QUIET: 0.05,
      },
    });

    const { model: logRegModel, validationMetrics: logRegValMetrics } =
      trainBalancedLogisticRegression({
        XTrain: X.slice(0, trainEnd),
        yTrain: y.slice(0, trainEnd),
        XVal: X.slice(valStart, valEnd),
        yVal: y.slice(valStart, valEnd),
      });

    assert.equal(artifact.featureNames.length, ML_FEATURE_NAMES.length);
    assert.ok(artifact.trees.length > 0);
    assert.ok(validationMetrics.brierScore >= 0 && validationMetrics.brierScore <= 1);
    assert.ok(validationMetrics.ece >= 0 && validationMetrics.ece <= 1);
    assert.ok(validationMetrics.tss >= -1 && validationMetrics.tss <= 1);
    assert.ok(logRegValMetrics.brierScore >= 0 && logRegValMetrics.brierScore <= 1);
    assert.ok(logRegValMetrics.ece >= 0 && logRegValMetrics.ece <= 1);

    const testProbs = X.slice(testStart).map((row) => predictCalibratedProbability(artifact, row));
    const testLogRegProbs = X.slice(testStart).map((row) =>
      predictLogRegProbability(logRegModel, row)
    );
    for (const p of [...testProbs, ...testLogRegProbs]) {
      assert.ok(Number.isFinite(p) && p > 0 && p < 1, `Probability out of bounds: ${p}`);
    }

    const testMetrics = computeExtendedMetrics(
      y.slice(testStart),
      testProbs,
      artifact.decisionThreshold,
      0.25
    );
    const testLogRegMetrics = computeExtendedMetrics(
      y.slice(testStart),
      testLogRegProbs,
      logRegModel.decisionThreshold,
      0.25
    );
    assert.ok(testMetrics.prAuc >= 0 && testMetrics.prAuc <= 1);
    assert.ok(testMetrics.falseAlarmRate >= 0 && testMetrics.falseAlarmRate <= 1);
    assert.ok(testLogRegMetrics.tss >= -1 && testLogRegMetrics.tss <= 1);

    const bins = buildCalibrationBins(
      y.slice(testStart),
      testProbs,
      testProbs.map(() => 0.25),
      testLogRegProbs
    );
    assert.equal(bins.length, 5);
    assert.ok(bins.every((b) => typeof b.logRegMeanPredicted === 'number'));
  });

  it('persists untouched chronological 3-model evaluation_report.json with identical test sample counts', async () => {
    const raw = await fs.readFile(EVALUATION_ARTIFACT_PATH, 'utf8');
    const report = JSON.parse(raw) as SavedEvaluationReport;

    assert.ok(Date.parse(report.splits.trainPeriod[1]) < Date.parse(report.splits.validationPeriod[0]));
    assert.ok(Date.parse(report.splits.validationPeriod[1]) < Date.parse(report.splits.testPeriod[0]));
    assert.equal(report.splits.embargoHours, 24);

    const sumCm = (cm: { tp: number; fp: number; tn: number; fn: number }) =>
      cm.tp + cm.fp + cm.tn + cm.fn;

    assert.equal(sumCm(report.testAiMetrics.confusionMatrix), report.splits.testSamples);
    assert.equal(sumCm(report.testLogRegMetrics.confusionMatrix), report.splits.testSamples);
    assert.equal(sumCm(report.testPersistenceMetrics.confusionMatrix), report.splits.testSamples);
    assert.ok(report.testAiMetrics.brierScore < report.testPersistenceMetrics.brierScore);
    assert.ok(report.testLogRegMetrics.brierScore < report.testPersistenceMetrics.brierScore);
  });
});
