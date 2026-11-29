import fs from 'node:fs/promises';
import type {
  CurrentFluxSnapshot,
  FeatureContribution,
  RiskLevel,
  SolarFlareEvent,
  XrayFluxPoint,
} from '../../src/types/solar.ts';
import {
  predictCalibratedProbability,
  predictGbdtRawLogit,
  predictLogRegProbability,
  type TrainedGbdtArtifact,
} from './gbdt.ts';
import { ML_FEATURE_LABELS, ML_FEATURE_NAMES } from './historicalIngestion.ts';
import {
  ARTIFACTS_DIR,
  EVALUATION_ARTIFACT_PATH,
  HISTORY_ARTIFACT_PATH,
  MODEL_ARTIFACT_PATH,
  runTrainingAndSaveArtifacts,
  type SavedEvaluationReport,
} from './trainModel.ts';
import { getNoaaXrayTelemetry } from '../services/noaaService.ts';
import { fetchJsonWithBackoff, isObservationStale, parseFlareClass, parseValidTimestampMs } from '../utils/dataValidation.ts';

export interface ModelPredictionRecord {
  predictionTimestamp: string;
  predictionGeneratedAt: string;
  forecastHorizonHours: number;
  probabilityMPlus24h: number;
  logRegProbability24h?: number;
  persistenceBaseline24h: number;
  confidenceInterval95: [number, number];
  riskCategory: RiskLevel;
  modelVersion: string;
  latestInputObservationTimestamp: string;
  dataQualityStatus: 'valid' | 'stale' | 'degraded';
  importantContributingFeatures: FeatureContribution[];
  summaryNote: string;
}

let cachedArtifact: TrainedGbdtArtifact | null = null;
let cachedReport: SavedEvaluationReport | null = null;
let cachedHistory: ModelPredictionRecord[] | null = null;
let loadingPromise: Promise<void> | null = null;

function classifyRiskCategory(prob: number): RiskLevel {
  if (prob >= 0.65) return 'Critical';
  if (prob >= 0.35) return 'High';
  if (prob >= 0.15) return 'Moderate';
  return 'Low';
}

async function ensureSavedModelLoaded(): Promise<{
  artifact: TrainedGbdtArtifact;
  report: SavedEvaluationReport;
}> {
  if (cachedArtifact && cachedReport) {
    return { artifact: cachedArtifact, report: cachedReport };
  }

  if (!loadingPromise) {
    loadingPromise = (async () => {
      try {
        const [modelRaw, reportRaw] = await Promise.all([
          fs.readFile(MODEL_ARTIFACT_PATH, 'utf8'),
          fs.readFile(EVALUATION_ARTIFACT_PATH, 'utf8'),
        ]);
        const parsedArtifact = JSON.parse(modelRaw) as TrainedGbdtArtifact;
        const parsedReport = JSON.parse(reportRaw) as SavedEvaluationReport;
        if (!parsedArtifact.logisticRegression || !parsedReport.testLogRegMetrics) {
          const { artifact, report } = await runTrainingAndSaveArtifacts();
          cachedArtifact = artifact;
          cachedReport = report;
        } else {
          cachedArtifact = parsedArtifact;
          cachedReport = parsedReport;
        }
      } catch {
        // First-time artifact bootstrap if model files don't exist yet on disk
        const { artifact, report } = await runTrainingAndSaveArtifacts();
        cachedArtifact = artifact;
        cachedReport = report;
      } finally {
        loadingPromise = null;
      }
    })();
  }

  await loadingPromise;
  return { artifact: cachedArtifact!, report: cachedReport! };
}

export async function loadPredictionHistory(): Promise<ModelPredictionRecord[]> {
  if (cachedHistory) return cachedHistory;
  try {
    const raw = await fs.readFile(HISTORY_ARTIFACT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    cachedHistory = Array.isArray(parsed) ? (parsed as ModelPredictionRecord[]) : [];
  } catch {
    cachedHistory = [];
  }
  return cachedHistory;
}

async function appendPredictionHistory(entry: ModelPredictionRecord): Promise<void> {
  const history = await loadPredictionHistory();
  const hourPrefix = entry.predictionTimestamp.slice(0, 13);
  const existingIdx = history.findIndex(
    (h) => h.predictionTimestamp.slice(0, 13) === hourPrefix
  );
  if (existingIdx >= 0) {
    history[existingIdx] = entry;
  } else {
    history.unshift(entry);
  }
  const trimmed = history.slice(0, 240);
  cachedHistory = trimmed;
  await fs.mkdir(ARTIFACTS_DIR, { recursive: true });
  await fs.writeFile(HISTORY_ARTIFACT_PATH, JSON.stringify(trimmed, null, 2), 'utf8');
}

function buildFeatureVectorFromLiveInputs(params: {
  fluxSeries24h: Array<{ timestampMs: number; longFlux: number | null }>;
  recentFlares: SolarFlareEvent[];
  currentFluxWm2: number;
  nowMs: number;
}): {
  features: number[];
  yesterdayTier: 'M_PLUS' | 'C5_PLUS' | 'C_LOW' | 'QUIET';
} {
  const HOUR_MS = 3600 * 1000;
  const { fluxSeries24h, recentFlares, currentFluxWm2, nowMs } = params;

  let max1h = currentFluxWm2;
  let max6h = currentFluxWm2;
  let max24h = currentFluxWm2;
  let sumFlux = 0;
  let fluxCount = 0;
  const logVals: number[] = [];

  for (const pt of fluxSeries24h) {
    if (pt.longFlux === null || pt.longFlux <= 0) continue;
    const age = nowMs - pt.timestampMs;
    if (age < 0 || age > 24 * HOUR_MS) continue;
    sumFlux += pt.longFlux;
    fluxCount++;
    logVals.push(Math.log10(Math.max(1e-9, pt.longFlux)));
    if (pt.longFlux > max24h) max24h = pt.longFlux;
    if (age <= 6 * HOUR_MS && pt.longFlux > max6h) max6h = pt.longFlux;
    if (age <= HOUR_MS && pt.longFlux > max1h) max1h = pt.longFlux;
  }

  let cCount24h = 0;
  let cCount72h = 0;
  let mPlusCount24h = 0;
  let mPlusCount72h = 0;
  let lastMPlusMs: number | null = null;

  for (const f of recentFlares) {
    const fMs = Date.parse(f.maxTime || f.beginTime);
    if (!Number.isFinite(fMs) || fMs > nowMs) continue;
    const age = nowMs - fMs;
    const isMPlus = f.classLetter === 'M' || f.classLetter === 'X';
    if (isMPlus && (lastMPlusMs === null || fMs > lastMPlusMs)) {
      lastMPlusMs = fMs;
    }
    if (age <= 72 * HOUR_MS) {
      if (f.classLetter === 'C') cCount72h++;
      if (isMPlus) mPlusCount72h++;
    }
    if (age <= 24 * HOUR_MS) {
      if (f.classLetter === 'C') cCount24h++;
      if (isMPlus) mPlusCount24h++;
      if (f.peakFluxWm2 > max24h) max24h = f.peakFluxWm2;
      if (age <= 6 * HOUR_MS && f.peakFluxWm2 > max6h) max6h = f.peakFluxWm2;
      if (age <= HOUR_MS && f.peakFluxWm2 > max1h) max1h = f.peakFluxWm2;
    }
  }

  const mean24h = fluxCount > 0 ? Math.max(1e-8, sumFlux / fluxCount) : Math.max(1e-8, currentFluxWm2);
  const logMean24h = Math.log10(mean24h);
  const logMax1h = Math.log10(Math.max(1e-8, max1h));
  const logMax6h = Math.log10(Math.max(1e-8, max6h));
  const logMax24h = Math.log10(Math.max(1e-8, max24h));

  let fluxStd24h = 0;
  if (logVals.length > 1) {
    const m = logVals.reduce((s, v) => s + v, 0) / logVals.length;
    fluxStd24h = Math.sqrt(logVals.reduce((s, v) => s + (v - m) ** 2, 0) / logVals.length);
  }

  const fluxTrend6h = logMax6h - logMean24h;
  const hoursSinceLastMPlus =
    lastMPlusMs !== null ? Math.min(168, (nowMs - lastMPlusMs) / HOUR_MS) : 168;

  const yesterdayTier: 'M_PLUS' | 'C5_PLUS' | 'C_LOW' | 'QUIET' =
    mPlusCount24h > 0
      ? 'M_PLUS'
      : max24h >= 5e-6
        ? 'C5_PLUS'
        : cCount24h > 0
          ? 'C_LOW'
          : 'QUIET';

  return {
    features: [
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
    ],
    yesterdayTier,
  };
}

function formatFeatureValue(name: (typeof ML_FEATURE_NAMES)[number], val: number): string {
  if (name.startsWith('log')) return `${Math.pow(10, val).toExponential(2)} W/m²`;
  if (name === 'fluxStd24h' || name === 'fluxTrend6h') return `${val >= 0 ? '+' : ''}${val.toFixed(2)} dex`;
  if (name === 'hoursSinceLastMPlus') return val >= 167.5 ? '>168h' : `${val.toFixed(1)}h ago`;
  return `${Math.round(val)}`;
}

function computeLocalFeatureContributions(
  artifact: TrainedGbdtArtifact,
  x: number[]
): FeatureContribution[] {
  const baseProb = predictCalibratedProbability(artifact, x);
  const rawLogit = predictGbdtRawLogit(artifact, x);
  // Neutral reference values (quiescent solar conditions)
  const baselineVec = [-6.8, -6.7, -6.5, -6.8, 0.15, 0.0, 1, 3, 0, 0, 168];

  const importanceMap = new Map(
    artifact.featureGainImportance.map((g) => [g.feature, g.importance])
  );

  return ML_FEATURE_NAMES.map((featName, idx) => {
    const perturbed = [...x];
    perturbed[idx] = baselineVec[idx];
    const pWithout = predictCalibratedProbability(artifact, perturbed);
    const deltaLogOdds =
      Math.log(Math.max(1e-4, baseProb) / Math.max(1e-4, 1 - baseProb)) -
      Math.log(Math.max(1e-4, pWithout) / Math.max(1e-4, 1 - pWithout));

    const direction: FeatureContribution['direction'] =
      deltaLogOdds > 0.04 ? 'elevates' : deltaLogOdds < -0.04 ? 'reduces' : 'neutral';

    return {
      feature: featName,
      label: ML_FEATURE_LABELS[featName],
      rawValue: Number(x[idx].toFixed(4)),
      formattedValue: formatFeatureValue(featName, x[idx]),
      zScore: Number((rawLogit !== 0 ? deltaLogOdds : 0).toFixed(3)),
      weight: importanceMap.get(featName) ?? 0,
      contributionLogOdds: Number(deltaLogOdds.toFixed(3)),
      direction,
    };
  }).sort((a, b) => Math.abs(b.contributionLogOdds) - Math.abs(a.contributionLogOdds));
}

export async function scoreWithSavedModel(params: {
  fluxSeries24h: XrayFluxPoint[];
  recentFlares: SolarFlareEvent[];
  currentFlux: CurrentFluxSnapshot;
  isStaleInput: boolean;
  nowMs?: number;
  persistToHistory?: boolean;
}): Promise<{
  prediction: ModelPredictionRecord;
  report: SavedEvaluationReport;
  artifact: TrainedGbdtArtifact;
}> {
  // Optional external Python FastAPI microservice proxy when configured
  const externalUrl = process.env.ML_SERVICE_URL?.trim();
  const { artifact, report } = await ensureSavedModelLoaded();
  const nowMs = params.nowMs ?? Date.now();

  if (externalUrl) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`${externalUrl.replace(/\/$/, '')}/predict`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          observationTimestamp: params.currentFlux.timeTag,
          longFluxWm2: params.currentFlux.longFluxWm2,
          shortFluxWm2: params.currentFlux.shortFluxWm2,
          recentFlaresCount: params.recentFlares.length,
        }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const ext = (await res.json()) as Partial<ModelPredictionRecord>;
        if (typeof ext.probabilityMPlus24h === 'number') {
          const merged: ModelPredictionRecord = {
            predictionTimestamp: ext.predictionTimestamp ?? new Date(nowMs).toISOString(),
            predictionGeneratedAt: ext.predictionGeneratedAt ?? new Date(nowMs).toISOString(),
            forecastHorizonHours: ext.forecastHorizonHours ?? 24,
            probabilityMPlus24h: ext.probabilityMPlus24h,
            persistenceBaseline24h:
              ext.persistenceBaseline24h ?? artifact.persistenceRateByTier.QUIET,
            confidenceInterval95: ext.confidenceInterval95 ?? [
              Math.max(0.01, ext.probabilityMPlus24h - 0.08),
              Math.min(0.99, ext.probabilityMPlus24h + 0.08),
            ],
            riskCategory: ext.riskCategory ?? classifyRiskCategory(ext.probabilityMPlus24h),
            modelVersion: ext.modelVersion ?? artifact.modelVersion,
            latestInputObservationTimestamp:
              ext.latestInputObservationTimestamp ?? params.currentFlux.timeTag,
            dataQualityStatus: ext.dataQualityStatus ?? (params.isStaleInput ? 'stale' : 'valid'),
            importantContributingFeatures:
              ext.importantContributingFeatures ?? [],
            summaryNote:
              ext.summaryNote ??
              'Prediction generated via external Python FastAPI XGBoost microservice.',
          };
          if (params.persistToHistory) await appendPredictionHistory(merged);
          return { prediction: merged, report, artifact };
        }
      }
    } catch {
      // Fallback cleanly to saved local GBDT artifact
    }
  }

  const { features, yesterdayTier } = buildFeatureVectorFromLiveInputs({
    fluxSeries24h: params.fluxSeries24h.map((p) => ({
      timestampMs: p.timestampMs,
      longFlux: p.longFlux,
    })),
    recentFlares: params.recentFlares,
    currentFluxWm2: params.currentFlux.longFluxWm2,
    nowMs,
  });

  const prob = predictCalibratedProbability(artifact, features);
  const logRegProb = artifact.logisticRegression
    ? predictLogRegProbability(artifact.logisticRegression, features)
    : undefined;
  const persistenceProb = artifact.persistenceRateByTier[yesterdayTier];
  const seApprox = Math.sqrt((prob * (1 - prob)) / Math.max(40, report.splits.validationSamples * 0.04));
  const ciLow = Math.max(0.005, prob - 1.96 * seApprox);
  const ciHigh = Math.min(0.995, prob + 1.96 * seApprox);

  const contributing = computeLocalFeatureContributions(artifact, features);
  const riskCategory = classifyRiskCategory(prob);

  const dataQualityStatus: ModelPredictionRecord['dataQualityStatus'] = params.isStaleInput
    ? 'stale'
    : 'valid';

  const record: ModelPredictionRecord = {
    predictionTimestamp: new Date(nowMs).toISOString(),
    predictionGeneratedAt: new Date().toISOString(),
    forecastHorizonHours: 24,
    probabilityMPlus24h: Number(prob.toFixed(4)),
    ...(logRegProb !== undefined ? { logRegProbability24h: Number(logRegProb.toFixed(4)) } : {}),
    persistenceBaseline24h: Number(persistenceProb.toFixed(4)),
    confidenceInterval95: [Number(ciLow.toFixed(4)), Number(ciHigh.toFixed(4))],
    riskCategory,
    modelVersion: artifact.modelVersion,
    latestInputObservationTimestamp: params.currentFlux.timeTag,
    dataQualityStatus,
    importantContributingFeatures: contributing.slice(0, 7),
    summaryNote: `Saved ${artifact.modelVersion} predicts ${(prob * 100).toFixed(1)}% probability (95% CI: ${(ciLow * 100).toFixed(1)}%–${(ciHigh * 100).toFixed(1)}%) of an M1.0+ solar flare within 24 hours vs ${logRegProb !== undefined ? `${(logRegProb * 100).toFixed(1)}% balanced logistic regression and ` : ''}${(persistenceProb * 100).toFixed(1)}% persistence baseline.`,
  };

  if (params.persistToHistory) {
    await appendPredictionHistory(record);
  }

  return { prediction: record, report, artifact };
}

export async function predictFromLiveEndpoints(): Promise<ModelPredictionRecord> {
  const noaa = await getNoaaXrayTelemetry(false);
  const flaresRes = await fetchJsonWithBackoff<
    Array<{
      begin_time?: string;
      max_time?: string;
      end_time?: string;
      max_class?: string;
      max_xrlong?: number;
      satellite?: number;
    }>
  >('https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json', {
    timeoutMs: 7000,
    maxRetries: 1,
  });

  const recentFlares: SolarFlareEvent[] = [];
  for (const r of flaresRes.data ?? []) {
    const maxMs = parseValidTimestampMs(r.max_time || r.begin_time);
    if (maxMs === null) continue;
    const parsed = parseFlareClass(r.max_class, r.max_xrlong ?? null);
    if (parsed.fluxWm2 === null) continue;
    recentFlares.push({
      id: `live-${maxMs}-${parsed.flareClass}`,
      source: 'NOAA GOES-18',
      beginTime: new Date(parseValidTimestampMs(r.begin_time) ?? maxMs).toISOString(),
      maxTime: new Date(maxMs).toISOString(),
      endTime: new Date(parseValidTimestampMs(r.end_time) ?? maxMs).toISOString(),
      flareClass: parsed.flareClass,
      classLetter: parsed.letter,
      classMagnitude: parsed.magnitude,
      peakFluxWm2: parsed.fluxWm2,
      region: null,
      location: '',
      satellite: `GOES-${r.satellite ?? 18}`,
      integratedFlux: null,
    });
  }

  const latestObs = noaa.latestObservation;
  const longFluxWm2 = latestObs?.longChannelFluxWm2 ?? 1e-7;
  const shortFluxWm2 = latestObs?.shortChannelFluxWm2 ?? longFluxWm2 * 0.02;
  const obsIso = latestObs?.timestamp ?? new Date(0).toISOString();
  const isStaleInput =
    noaa.status !== 'live' ||
    noaa.observationIsStale ||
    isObservationStale(parseValidTimestampMs(obsIso));

  const currentFlux: CurrentFluxSnapshot = {
    longFluxWm2,
    shortFluxWm2,
    flareClass: latestObs?.flareClass ?? 'Unknown',
    hardnessRatio: latestObs?.hardnessRatio ?? 0.02,
    satellite: latestObs?.satellite ?? 18,
    timeTag: obsIso,
    rScaleCurrent: 0,
    rScaleText: 'none',
    noaaMinorProb24h: null,
    noaaMajorProb24h: null,
    f107Flux: null,
    f107NinetyDayMean: null,
  };

  const seriesPoints: XrayFluxPoint[] = noaa.series
    .filter((s) => s.longChannelFluxWm2 !== null)
    .map((s) => ({
      timeTag: s.timestamp,
      timestampMs: s.timestampMs,
      longFlux: s.longChannelFluxWm2!,
      shortFlux: s.shortChannelFluxWm2 ?? s.longChannelFluxWm2! * 0.02,
      hardnessRatio: s.hardnessRatio ?? 0.02,
      flareClass: s.flareClass,
    }));

  const { prediction } = await scoreWithSavedModel({
    fluxSeries24h: seriesPoints,
    recentFlares,
    currentFlux,
    isStaleInput,
    persistToHistory: true,
  });

  return prediction;
}

export async function getModelHealth() {
  try {
    const { artifact, report } = await ensureSavedModelLoaded();
    return {
      status: 'ready',
      modelLoaded: true,
      modelVersion: artifact.modelVersion,
      trainedAt: artifact.trainedAt,
      testSamples: report.splits.testSamples,
      externalPythonServiceUrlConfigured: Boolean(process.env.ML_SERVICE_URL?.trim()),
    };
  } catch (err) {
    return {
      status: 'untrained',
      modelLoaded: false,
      error: err instanceof Error ? err.message : 'Model artifact unavailable.',
    };
  }
}

export async function getModelInfo() {
  const { artifact, report } = await ensureSavedModelLoaded();
  return {
    modelVersion: artifact.modelVersion,
    algorithm: artifact.algorithm,
    trainedAt: artifact.trainedAt,
    horizonHours: 24,
    featureNames: artifact.featureNames,
    decisionThreshold: artifact.decisionThreshold,
    plattCalibration: { a: artifact.plattA, b: artifact.plattB },
    treeCount: artifact.trees.length,
    provenance: report.provenance,
    splits: report.splits,
    limitations: report.limitations,
  };
}

export async function getModelEvaluationReport(): Promise<SavedEvaluationReport> {
  const { report } = await ensureSavedModelLoaded();
  return report;
}

export async function retrainValidatedModel(): Promise<{
  artifact: TrainedGbdtArtifact;
  report: SavedEvaluationReport;
}> {
  const { artifact, report } = await runTrainingAndSaveArtifacts();
  cachedArtifact = artifact;
  cachedReport = report;
  return { artifact, report };
}
