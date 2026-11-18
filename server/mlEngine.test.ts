import assert from 'node:assert/strict';
import test from 'node:test';
import { runSolarMlPipeline } from './mlEngine.ts';
import type { CurrentFluxSnapshot, SolarFlareEvent } from '../src/types/solar.ts';

function makeSyntheticCatalog(nowMs: number): SolarFlareEvent[] {
  const events: SolarFlareEvent[] = [];
  const hourMs = 3600 * 1000;
  // Create 28 days of causal C-class buildup preceding M-class bursts
  for (let day = 28; day >= 1; day--) {
    const baseMs = nowMs - day * 24 * hourMs;
    const activeDay = day % 5 === 0;
    const cCount = activeDay ? 6 : 1;
    for (let c = 0; c < cCount; c++) {
      const t = new Date(baseMs + c * 2 * hourMs).toISOString();
      events.push({
        id: `c-${day}-${c}`,
        source: 'NOAA Edited XRA',
        beginTime: t,
        maxTime: t,
        endTime: t,
        flareClass: activeDay ? 'C6.5' : 'C1.2',
        classLetter: 'C',
        classMagnitude: activeDay ? 6.5 : 1.2,
        peakFluxWm2: activeDay ? 6.5e-6 : 1.2e-6,
        region: 4500 + day,
        location: 'S12W20',
        satellite: 'GOES-18',
        integratedFlux: 0.002,
      });
    }
    if (activeDay) {
      const mt = new Date(baseMs + 14 * hourMs).toISOString();
      events.push({
        id: `m-${day}`,
        source: 'NOAA GOES-18',
        beginTime: mt,
        maxTime: mt,
        endTime: mt,
        flareClass: 'M2.4',
        classLetter: 'M',
        classMagnitude: 2.4,
        peakFluxWm2: 2.4e-5,
        region: 4500 + day,
        location: 'S12W22',
        satellite: 'GOES-18',
        integratedFlux: 0.014,
      });
    }
  }
  return events;
}

test('runSolarMlPipeline produces calibrated probabilities, valid Brier score, TSS, and embargoed split', () => {
  const nowMs = Date.UTC(2026, 10, 18, 12, 0, 0);
  const flares = makeSyntheticCatalog(nowMs);
  const currentFlux: CurrentFluxSnapshot = {
    longFluxWm2: 1.5e-6,
    shortFluxWm2: 3.0e-8,
    flareClass: 'C1.5',
    hardnessRatio: 0.02,
    satellite: 18,
    timeTag: new Date(nowMs).toISOString(),
    rScaleCurrent: 0,
    rScaleText: 'none',
    noaaMinorProb24h: 20,
    noaaMajorProb24h: 5,
    f107Flux: 120,
    f107NinetyDayMean: 112,
  };

  const { prediction, evaluation } = runSolarMlPipeline(flares, currentFlux, [], nowMs);

  assert.ok(prediction.predictedProbability24h >= 0 && prediction.predictedProbability24h <= 1);
  assert.ok(prediction.confidenceInterval95[0] <= prediction.predictedProbability24h);
  assert.ok(prediction.confidenceInterval95[1] >= prediction.predictedProbability24h);
  assert.ok(['Low', 'Moderate', 'High', 'Critical'].includes(prediction.riskLevel));

  assert.ok(evaluation.trainSamples > 0);
  assert.ok(evaluation.testSamples > 0);
  assert.ok(evaluation.aiMetrics.brierScore >= 0 && evaluation.aiMetrics.brierScore <= 1);
  assert.ok(evaluation.aiMetrics.tss >= -1 && evaluation.aiMetrics.tss <= 1);
  assert.equal(evaluation.calibrationBins.length, 5);
  assert.ok(evaluation.backtestTimeline.length === evaluation.testSamples);
});
