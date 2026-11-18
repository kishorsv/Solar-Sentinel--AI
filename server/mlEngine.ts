import type {
  BacktestPoint,
  CalibrationBin,
  ConfusionMatrix,
  CurrentFluxSnapshot,
  DailyFlareActivity,
  FeatureContribution,
  LivePredictionState,
  ModelEvaluationSummary,
  ModelMetrics,
  RiskLevel,
  SolarFlareEvent,
  SolarRegionSummary,
} from '../src/types/solar.ts';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const M_CLASS_FLUX_THRESHOLD = 1e-5; // M1.0 = 1.0e-5 W/m^2 in 0.1-0.8 nm
const C_CLASS_FLUX_THRESHOLD = 1e-6;

interface FeatureDef {
  key: string;
  label: string;
  format: (val: number) => string;
}

const FEATURE_DEFS: FeatureDef[] = [
  {
    key: 'logPeakFlux24h',
    label: '24h Peak X-Ray Log-Flux',
    format: (v) => `10^${v.toFixed(2)} W/m²`,
  },
  {
    key: 'logSumFlux24h',
    label: '24h Cumulative Flare Energy',
    format: (v) => `10^${v.toFixed(2)} W/m²`,
  },
  {
    key: 'cCount24h',
    label: '24h C+ Flare Frequency',
    format: (v) => `${Math.round(v)} events`,
  },
  {
    key: 'mPlusCount24h',
    label: '24h M/X Flare Persistence',
    format: (v) => `${Math.round(v)} M+ events`,
  },
  {
    key: 'cCount72h',
    label: '72h Sustained C+ Activity',
    format: (v) => `${Math.round(v)} events`,
  },
  {
    key: 'activityMomentum',
    label: '12h vs Prior 24h Flux Momentum',
    format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} dex`,
  },
  {
    key: 'mRecencyDecay',
    label: 'M/X Recency Decay (48h τ)',
    format: (v) => `${(v * 100).toFixed(1)}%`,
  },
];

interface SampleRow {
  timestampMs: number;
  features: number[];
  targetMPlusNext24h: number;
  mPlusPast24h: number;
  cCountPast24h: number;
  maxFluxPast24h: number;
}

function sigmoid(z: number): number {
  if (z > 30) return 1 - 1e-13;
  if (z < -30) return 1e-13;
  return 1 / (1 + Math.exp(-z));
}

function logit(p: number): number {
  const clamped = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(clamped / (1 - clamped));
}

function buildFeatureVector(
  tMs: number,
  flares: { beginMs: number; flux: number }[]
): { features: number[]; mPlusPast24h: number; cCountPast24h: number; maxFluxPast24h: number } {
  let maxFlux24 = 1e-7;
  let sumFlux24 = 1e-7;
  let sumFlux12 = 1e-7;
  let sumFluxPrior24 = 1e-7;
  let cCount24 = 0;
  let mPlus24 = 0;
  let cCount72 = 0;
  let minHoursSinceM = Number.POSITIVE_INFINITY;

  const t24 = tMs - DAY_MS;
  const t12 = tMs - 12 * HOUR_MS;
  const t36 = tMs - 36 * HOUR_MS;
  const t72 = tMs - 72 * HOUR_MS;

  for (let i = 0; i < flares.length; i++) {
    const f = flares[i];
    if (f.beginMs > tMs) continue; // Strictly causal: never look past tMs

    if (f.flux >= M_CLASS_FLUX_THRESHOLD) {
      const hoursAgo = (tMs - f.beginMs) / HOUR_MS;
      if (hoursAgo < minHoursSinceM) {
        minHoursSinceM = hoursAgo;
      }
    }

    if (f.beginMs > t72 && f.flux >= C_CLASS_FLUX_THRESHOLD) {
      cCount72++;
    }

    if (f.beginMs > t24) {
      if (f.flux > maxFlux24) maxFlux24 = f.flux;
      sumFlux24 += f.flux;
      if (f.flux >= C_CLASS_FLUX_THRESHOLD) cCount24++;
      if (f.flux >= M_CLASS_FLUX_THRESHOLD) mPlus24++;
    }

    if (f.beginMs > t12) {
      sumFlux12 += f.flux;
    } else if (f.beginMs > t36) {
      sumFluxPrior24 += f.flux;
    }
  }

  const logPeakFlux24h = Math.log10(Math.max(1e-7, maxFlux24));
  const logSumFlux24h = Math.log10(Math.max(1e-7, sumFlux24));
  const activityMomentum =
    Math.log10(Math.max(1e-7, sumFlux12)) - Math.log10(Math.max(1e-7, sumFluxPrior24 * 0.5));
  const mRecencyDecay = Number.isFinite(minHoursSinceM) ? Math.exp(-minHoursSinceM / 48) : 0;

  return {
    features: [
      logPeakFlux24h,
      logSumFlux24h,
      cCount24,
      mPlus24,
      cCount72,
      activityMomentum,
      mRecencyDecay,
    ],
    mPlusPast24h: mPlus24,
    cCountPast24h: cCount24,
    maxFluxPast24h: maxFlux24,
  };
}

function computeConfusionAndMetrics(
  yTrue: number[],
  yProb: number[],
  threshold: number,
  referenceBrier?: number
): ModelMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;

  for (let i = 0; i < yTrue.length; i++) {
    const y = yTrue[i];
    const p = yProb[i];
    brierSum += (p - y) * (p - y);
    const pred = p >= threshold ? 1 : 0;
    if (pred === 1 && y === 1) tp++;
    else if (pred === 1 && y === 0) fp++;
    else if (pred === 0 && y === 0) tn++;
    else fn++;
  }

  const n = Math.max(1, yTrue.length);
  const brierScore = brierSum / n;
  const tpr = tp + fn > 0 ? tp / (tp + fn) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const tss = tpr - fpr;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tpr;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // Exact Wilcoxon-Mann-Whitney ROC-AUC
  const posScores: number[] = [];
  const negScores: number[] = [];
  for (let i = 0; i < yTrue.length; i++) {
    if (yTrue[i] === 1) posScores.push(yProb[i]);
    else negScores.push(yProb[i]);
  }
  let rocAuc = 0.5;
  if (posScores.length > 0 && negScores.length > 0) {
    let wins = 0;
    for (const ps of posScores) {
      for (const ns of negScores) {
        if (ps > ns) wins += 1;
        else if (ps === ns) wins += 0.5;
      }
    }
    rocAuc = wins / (posScores.length * negScores.length);
  }

  const cm: ConfusionMatrix = { tp, fp, tn, fn };
  return {
    brierScore,
    brierSkillScore:
      referenceBrier !== undefined && referenceBrier > 1e-9
        ? 1 - brierScore / referenceBrier
        : undefined,
    tss,
    rocAuc,
    precision,
    recall,
    f1,
    threshold,
    confusionMatrix: cm,
  };
}

function invertSquareMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(aug[k][i]) > Math.abs(aug[maxRow][i])) {
        maxRow = k;
      }
    }
    if (Math.abs(aug[maxRow][i]) < 1e-10) return null;
    [aug[i], aug[maxRow]] = [aug[maxRow], aug[i]];

    const pivot = aug[i][i];
    for (let j = 0; j < 2 * n; j++) {
      aug[i][j] /= pivot;
    }
    for (let k = 0; k < n; k++) {
      if (k !== i) {
        const factor = aug[k][i];
        for (let j = 0; j < 2 * n; j++) {
          aug[k][j] -= factor * aug[i][j];
        }
      }
    }
  }

  return aug.map((row) => row.slice(n));
}

function classifyRiskLevel(probability: number): RiskLevel {
  if (probability >= 0.65) return 'Critical';
  if (probability >= 0.35) return 'High';
  if (probability >= 0.15) return 'Moderate';
  return 'Low';
}

export function runSolarMlPipeline(
  flares: SolarFlareEvent[],
  currentFlux: CurrentFluxSnapshot,
  regions: SolarRegionSummary[],
  nowMs: number = Date.now()
): {
  prediction: LivePredictionState;
  evaluation: ModelEvaluationSummary;
} {
  // Prepare sorted, valid flare records
  const flarePoints = flares
    .map((f) => ({
      beginMs: new Date(f.beginTime).getTime(),
      flux: f.peakFluxWm2,
      classLetter: f.classLetter,
    }))
    .filter((f) => Number.isFinite(f.beginMs) && f.flux > 0)
    .sort((a, b) => a.beginMs - b.beginMs);

  // Build daily activity summary across the observed catalog
  const dailyMap = new Map<string, DailyFlareActivity>();
  for (const f of flares) {
    const d = f.beginTime.slice(0, 10);
    if (!d) continue;
    const entry = dailyMap.get(d) ?? {
      date: d,
      bCount: 0,
      cCount: 0,
      mCount: 0,
      xCount: 0,
      maxFluxWm2: 0,
    };
    if (f.classLetter === 'B') entry.bCount++;
    else if (f.classLetter === 'C') entry.cCount++;
    else if (f.classLetter === 'M') entry.mCount++;
    else if (f.classLetter === 'X') entry.xCount++;
    if (f.peakFluxWm2 > entry.maxFluxWm2) entry.maxFluxWm2 = f.peakFluxWm2;
    dailyMap.set(d, entry);
  }
  const dailyActivity = Array.from(dailyMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Build chronological 2-hour sliding windows across the full historical catalog
  const earliestMs = flarePoints.length > 0 ? flarePoints[0].beginMs : nowMs - 30 * DAY_MS;
  const startGridMs = earliestMs + 72 * HOUR_MS;
  const endGridMs = nowMs - DAY_MS;
  const stepMs = 2 * HOUR_MS;

  const samples: SampleRow[] = [];
  for (let t = startGridMs; t <= endGridMs; t += stepMs) {
    const featRes = buildFeatureVector(t, flarePoints);
    let target = 0;
    for (let i = 0; i < flarePoints.length; i++) {
      const fb = flarePoints[i].beginMs;
      if (fb > t && fb <= t + DAY_MS && flarePoints[i].flux >= M_CLASS_FLUX_THRESHOLD) {
        target = 1;
        break;
      }
    }
    samples.push({
      timestampMs: t,
      features: featRes.features,
      targetMPlusNext24h: target,
      mPlusPast24h: featRes.mPlusPast24h,
      cCountPast24h: featRes.cCountPast24h,
      maxFluxPast24h: featRes.maxFluxPast24h,
    });
  }

  // Chronological 65% train / 35% holdout test split with 24h embargo gap
  const splitIdx = Math.max(20, Math.floor(samples.length * 0.65));
  const testSamplesRaw = samples.slice(splitIdx);
  const firstTestMs = testSamplesRaw[0]?.timestampMs ?? nowMs;
  const trainSamplesRaw = samples
    .slice(0, splitIdx)
    .filter((s) => s.timestampMs + DAY_MS <= firstTestMs);

  const numFeatures = FEATURE_DEFS.length;
  const trainN = Math.max(1, trainSamplesRaw.length);

  // Standardize features strictly using training statistics
  const means = new Array<number>(numFeatures).fill(0);
  const stds = new Array<number>(numFeatures).fill(1);

  for (const s of trainSamplesRaw) {
    for (let j = 0; j < numFeatures; j++) means[j] += s.features[j];
  }
  for (let j = 0; j < numFeatures; j++) means[j] /= trainN;

  const variances = new Array<number>(numFeatures).fill(0);
  for (const s of trainSamplesRaw) {
    for (let j = 0; j < numFeatures; j++) {
      const diff = s.features[j] - means[j];
      variances[j] += diff * diff;
    }
  }
  for (let j = 0; j < numFeatures; j++) {
    const sd = Math.sqrt(variances[j] / trainN);
    stds[j] = sd > 1e-6 ? sd : 1;
  }

  const normalize = (x: number[]): number[] => x.map((v, j) => (v - means[j]) / stds[j]);
  const XTrain = trainSamplesRaw.map((s) => normalize(s.features));
  const yTrain = trainSamplesRaw.map((s) => s.targetMPlusNext24h);

  const trainPosCount = yTrain.reduce((acc, y) => acc + y, 0);
  const trainNegCount = Math.max(1, trainN - trainPosCount);
  const trainPosRate = trainPosCount / trainN;

  // Class weighting for rare flare events (capped at 6x to avoid instability)
  const wPos = trainPosCount > 0 ? Math.min(6.0, trainN / (2 * trainPosCount)) : 1.0;
  const wNeg = trainN / (2 * trainNegCount);
  const sampleWeights = yTrain.map((y) => (y === 1 ? wPos : wNeg));

  // Train L2-regularized weighted Logistic Regression via gradient descent
  const weights = new Array<number>(numFeatures).fill(0);
  let bias = logit(Math.max(0.02, Math.min(0.95, trainPosRate || 0.1)));
  const lambdaL2 = 5.0;
  const lr = 0.08;
  const epochs = 450;

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array<number>(numFeatures).fill(0);
    let gradB = 0;
    let totalW = 0;

    for (let i = 0; i < XTrain.length; i++) {
      let z = bias;
      for (let j = 0; j < numFeatures; j++) z += weights[j] * XTrain[i][j];
      const p = sigmoid(z);
      const err = (p - yTrain[i]) * sampleWeights[i];
      gradB += err;
      for (let j = 0; j < numFeatures; j++) {
        gradW[j] += err * XTrain[i][j];
      }
      totalW += sampleWeights[i];
    }

    const denom = Math.max(1, totalW);
    bias -= lr * (gradB / denom);
    for (let j = 0; j < numFeatures; j++) {
      weights[j] -= lr * (gradW[j] / denom + (lambdaL2 * weights[j]) / trainN);
    }
  }

  // Fit Platt calibration parameters (a, c) on training logits against unweighted true labels
  const trainLogits = XTrain.map((row) => {
    let z = bias;
    for (let j = 0; j < numFeatures; j++) z += weights[j] * row[j];
    return z;
  });

  let plattA = 0.85;
  let plattC = logit(Math.max(0.02, trainPosRate));
  if (trainPosCount > 0 && trainPosCount < trainN) {
    for (let ep = 0; ep < 800; ep++) {
      let gA = 0;
      let gC = 0;
      for (let i = 0; i < trainLogits.length; i++) {
        const p = sigmoid(plattA * trainLogits[i] + plattC);
        const err = p - yTrain[i];
        gA += err * trainLogits[i];
        gC += err;
      }
      plattA -= 0.12 * (gA / trainN + 0.02 * (plattA - 1));
      plattC -= 0.15 * (gC / trainN);
    }
    if (plattA < 0.15) plattA = 0.15;
  } else {
    plattA = 0.25;
    plattC = logit(Math.max(0.02, trainPosRate));
  }

  const predictCalibrated = (normX: number[]): { prob: number; logitVal: number } => {
    let z = bias;
    for (let j = 0; j < numFeatures; j++) z += weights[j] * normX[j];
    const calZ = plattA * z + plattC;
    return { prob: sigmoid(calZ), logitVal: calZ };
  };

  // Determine TSS-optimal classification threshold strictly on the training set
  const trainProbs = XTrain.map((row) => predictCalibrated(row).prob);
  let bestTrainThresh = Math.max(0.12, Math.min(0.65, trainPosRate || 0.25));
  let bestTrainTss = -2;
  for (let t = 0.08; t <= 0.75; t += 0.02) {
    const m = computeConfusionAndMetrics(yTrain, trainProbs, t);
    if (m.tss > bestTrainTss) {
      bestTrainTss = m.tss;
      bestTrainThresh = Number(t.toFixed(2));
    }
  }

  // Persistence baseline conditional probabilities learned strictly from training set
  let persPosGivenPos = 0;
  let persCountPos = 0;
  let persPosGivenNeg = 0;
  let persCountNeg = 0;
  for (const s of trainSamplesRaw) {
    if (s.mPlusPast24h > 0) {
      persCountPos++;
      persPosGivenPos += s.targetMPlusNext24h;
    } else {
      persCountNeg++;
      persPosGivenNeg += s.targetMPlusNext24h;
    }
  }
  const pPersWhenActive = (persPosGivenPos + 0.5) / (persCountPos + 1);
  const pPersWhenQuiet = (persPosGivenNeg + 0.5) / (persCountNeg + 1);

  // Evaluate out-of-time on the holdout test split
  const XTest = testSamplesRaw.map((s) => normalize(s.features));
  const yTest = testSamplesRaw.map((s) => s.targetMPlusNext24h);
  const aiTestProbs = XTest.map((row) => predictCalibrated(row).prob);
  const persTestProbs = testSamplesRaw.map((s) =>
    s.mPlusPast24h > 0 ? pPersWhenActive : pPersWhenQuiet
  );

  // Strict persistence binary rule: predicts M+ if M+ occurred in past 24h (threshold = 0.5 between pPersWhenQuiet & pPersWhenActive)
  const persEvalThreshold =
    pPersWhenActive > pPersWhenQuiet ? (pPersWhenActive + pPersWhenQuiet) / 2 : 0.5;
  const persistenceMetrics = computeConfusionAndMetrics(yTest, persTestProbs, persEvalThreshold);
  const aiMetrics = computeConfusionAndMetrics(
    yTest,
    aiTestProbs,
    bestTrainThresh,
    persistenceMetrics.brierScore
  );

  // Calibration curve across 5 quantile/fixed bins on holdout test set
  const binEdges = [
    { label: '0–15%', min: 0, max: 0.15, mid: 0.075 },
    { label: '15–30%', min: 0.15, max: 0.3, mid: 0.225 },
    { label: '30–50%', min: 0.3, max: 0.5, mid: 0.4 },
    { label: '50–70%', min: 0.5, max: 0.7, mid: 0.6 },
    { label: '70–100%', min: 0.7, max: 1.01, mid: 0.85 },
  ];
  const calibrationBins: CalibrationBin[] = binEdges.map((b) => {
    const idxs: number[] = [];
    for (let i = 0; i < aiTestProbs.length; i++) {
      if (aiTestProbs[i] >= b.min && aiTestProbs[i] < b.max) idxs.push(i);
    }
    const count = idxs.length;
    const meanPred =
      count > 0 ? idxs.reduce((acc, idx) => acc + aiTestProbs[idx], 0) / count : b.mid;
    const obsFreq = count > 0 ? idxs.reduce((acc, idx) => acc + yTest[idx], 0) / count : 0;
    const persMean =
      count > 0 ? idxs.reduce((acc, idx) => acc + persTestProbs[idx], 0) / count : 0;
    return {
      binLabel: b.label,
      binMidpoint: b.mid,
      count,
      meanPredicted: Number(meanPred.toFixed(4)),
      observedFrequency: Number(obsFreq.toFixed(4)),
      persistenceMeanPredicted: Number(persMean.toFixed(4)),
    };
  });

  const backtestTimeline: BacktestPoint[] = testSamplesRaw.map((s, idx) => ({
    timestamp: new Date(s.timestampMs).toISOString(),
    timestampMs: s.timestampMs,
    actualMPlusNext24h: s.targetMPlusNext24h,
    aiProbability: Number(aiTestProbs[idx].toFixed(4)),
    persistenceProbability: Number(persTestProbs[idx].toFixed(4)),
    cCountPast24h: s.cCountPast24h,
    mCountPast24h: s.mPlusPast24h,
    maxFluxPast24h: s.maxFluxPast24h,
  }));

  // Live 24-hour inference at nowMs
  const liveRaw = buildFeatureVector(nowMs, flarePoints);
  // Incorporate real-time GOES current flux if it exceeds recent flare catalog peak
  const liveFeatures = [...liveRaw.features];
  if (currentFlux.longFluxWm2 > 1e-7) {
    const liveLog = Math.log10(currentFlux.longFluxWm2);
    if (liveLog > liveFeatures[0]) {
      liveFeatures[0] = liveLog;
    }
  }
  const liveNorm = normalize(liveFeatures);
  const { prob: liveProb, logitVal: liveLogit } = predictCalibrated(liveNorm);

  // Asymptotic covariance matrix (X^T W X + lambda I)^-1 for 95% confidence interval
  const hessian: number[][] = Array.from({ length: numFeatures }, (_, r) =>
    Array.from({ length: numFeatures }, (__, c) => (r === c ? lambdaL2 : 0))
  );
  for (let i = 0; i < XTrain.length; i++) {
    const p = trainProbs[i];
    const w = p * (1 - p);
    for (let r = 0; r < numFeatures; r++) {
      for (let c = 0; c < numFeatures; c++) {
        hessian[r][c] += w * XTrain[i][r] * XTrain[i][c];
      }
    }
  }
  const cov = invertSquareMatrix(hessian);
  let logitSe = 0.45;
  if (cov) {
    let quad = 0;
    for (let r = 0; r < numFeatures; r++) {
      for (let c = 0; c < numFeatures; c++) {
        quad += liveNorm[r] * cov[r][c] * liveNorm[c];
      }
    }
    logitSe = Math.min(1.2, Math.max(0.18, Math.sqrt(Math.max(0, quad)) * plattA + 0.12));
  }

  const ciLow = sigmoid(liveLogit - 1.96 * logitSe);
  const ciHigh = sigmoid(liveLogit + 1.96 * logitSe);
  const persistenceLive = liveRaw.mPlusPast24h > 0 ? pPersWhenActive : pPersWhenQuiet;

  const contributingFactors: FeatureContribution[] = FEATURE_DEFS.map((def, idx) => {
    const contrib = plattA * weights[idx] * liveNorm[idx];
    const direction: FeatureContribution['direction'] =
      contrib > 0.05 ? 'elevates' : contrib < -0.05 ? 'reduces' : 'neutral';
    return {
      feature: def.key,
      label: def.label,
      rawValue: liveFeatures[idx],
      formattedValue: def.format(liveFeatures[idx]),
      zScore: Number(liveNorm[idx].toFixed(2)),
      weight: Number((plattA * weights[idx]).toFixed(3)),
      contributionLogOdds: Number(contrib.toFixed(3)),
      direction,
    };
  }).sort((a, b) => Math.abs(b.contributionLogOdds) - Math.abs(a.contributionLogOdds));

  const complexRegions = regions.filter((r) => /G|D/i.test(r.magClass)).length;
  const riskLevel = classifyRiskLevel(liveProb);

  const testPosCount = yTest.reduce((acc, y) => acc + y, 0);
  const testPosRate = yTest.length > 0 ? testPosCount / yTest.length : 0;

  const limitations = [
    `Trained & evaluated strictly on ${samples.length} chronological 2-hour windows derived from the last ${dailyActivity.length} days of live NOAA/NASA flare telemetry (65% train / 24h embargo / 35% holdout test).`,
    `Does not ingest SDO/HMI vector magnetogram imagery or coronal hole EUV maps; active magnetic delta regions (${complexRegions} currently detected on disk) are surfaced as contextual telemetry.`,
    `Rare M/X-class events (${testPosCount} positive 24h windows in holdout test) create wider confidence bounds during rapid active-region emergence.`,
    `Risk bands (Low <15%, Moderate 15–35%, High 35–65%, Critical >=65%) are Solar Sentinel AI probability tiers and are NOT official NOAA SWPC R-scale warning levels.`,
  ];

  return {
    prediction: {
      predictedProbability24h: Number(liveProb.toFixed(4)),
      confidenceInterval95: [Number(ciLow.toFixed(4)), Number(ciHigh.toFixed(4))],
      persistenceBaseline24h: Number(persistenceLive.toFixed(4)),
      riskLevel,
      horizonHours: 24,
      modelUpdatedAt: new Date(nowMs).toISOString(),
      contributingFactors,
      summaryNote:
        liveRaw.mPlusPast24h > 0
          ? `${liveRaw.mPlusPast24h} M/X flare(s) and ${liveRaw.cCountPast24h} C+ flare(s) observed in the past 24 hours; elevated active-region cadence sustains forecast probability above baseline.`
          : `No M/X flares in the past 24 hours (${liveRaw.cCountPast24h} C+ events); forecast probability reflects recent C-class energy buildup and 72h flare momentum.`,
      disclaimer:
        'Solar Sentinel AI risk bands represent calibrated 24-hour model probability tiers and are not official NOAA Space Weather Prediction Center warning levels.',
    },
    evaluation: {
      modelName: 'Solar Sentinel L2-Logistic + Platt Calibration',
      algorithm: 'Class-Weighted L2 Logistic Regression with Platt Probability Scaling',
      horizonHours: 24,
      totalSamples: samples.length,
      trainSamples: trainSamplesRaw.length,
      testSamples: testSamplesRaw.length,
      trainPositiveRate: Number(trainPosRate.toFixed(4)),
      testPositiveRate: Number(testPosRate.toFixed(4)),
      splitTimestamp: new Date(firstTestMs).toISOString(),
      aiMetrics,
      persistenceMetrics,
      calibrationBins,
      backtestTimeline,
      dailyActivity,
      limitations,
    },
  };
}
