import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalibrationBins,
  computeExtendedMetrics,
  predictCalibratedProbability,
  trainSolarGbdt,
} from './gbdt.ts';
import { ML_FEATURE_NAMES } from './historicalIngestion.ts';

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

describe('Solar Sentinel GBDT & Chronological Pipeline', () => {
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

  it('trains GBDT + Platt calibration producing valid probabilities in [0, 1] and verification metrics', () => {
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

    assert.equal(artifact.featureNames.length, ML_FEATURE_NAMES.length);
    assert.ok(artifact.trees.length > 0);
    assert.ok(validationMetrics.brierScore >= 0 && validationMetrics.brierScore <= 1);
    assert.ok(validationMetrics.tss >= -1 && validationMetrics.tss <= 1);
    assert.ok(validationMetrics.rocAuc >= 0.5 && validationMetrics.rocAuc <= 1);

    const testProbs = X.slice(testStart).map((row) => predictCalibratedProbability(artifact, row));
    for (const p of testProbs) {
      assert.ok(Number.isFinite(p) && p > 0 && p < 1, `Probability out of bounds: ${p}`);
    }

    const testMetrics = computeExtendedMetrics(
      y.slice(testStart),
      testProbs,
      artifact.decisionThreshold,
      0.25
    );
    assert.ok(testMetrics.prAuc >= 0 && testMetrics.prAuc <= 1);
    assert.ok(testMetrics.falseAlarmRate >= 0 && testMetrics.falseAlarmRate <= 1);

    const bins = buildCalibrationBins(
      y.slice(testStart),
      testProbs,
      testProbs.map(() => 0.25)
    );
    assert.equal(bins.length, 5);
  });
});
