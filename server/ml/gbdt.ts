import type { CalibrationBin, ConfusionMatrix, ModelMetrics } from '../../src/types/solar.ts';

export interface GbdtNode {
  featureIndex: number; // -1 for leaf
  threshold: number;
  leftChild: number;
  rightChild: number;
  leafValue: number;
  gain: number;
}

export interface GbdtTree {
  nodes: GbdtNode[];
}

export interface TrainedLogRegModel {
  modelVersion: string;
  algorithm: string;
  featureMeans: number[];
  featureStds: number[];
  weights: number[];
  bias: number;
  plattA: number;
  plattB: number;
  decisionThreshold: number;
}

export interface TrainedGbdtArtifact {
  modelVersion: string;
  algorithm: string;
  trainedAt: string;
  featureNames: string[];
  baseLogit: number;
  learningRate: number;
  trees: GbdtTree[];
  plattA: number;
  plattB: number;
  decisionThreshold: number;
  featureGainImportance: Array<{ feature: string; importance: number }>;
  persistenceRateByTier: Record<'M_PLUS' | 'C5_PLUS' | 'C_LOW' | 'QUIET', number>;
  logisticRegression?: TrainedLogRegModel;
}

export interface ExtendedModelMetrics extends ModelMetrics {
  prAuc: number;
  falseAlarmRate: number;
  ece: number;
}

function sigmoid(z: number): number {
  if (z >= 30) return 1 - 1e-13;
  if (z <= -30) return 1e-13;
  return 1 / (1 + Math.exp(-z));
}

function logit(p: number): number {
  const c = Math.min(1 - 1e-12, Math.max(1e-12, p));
  return Math.log(c / (1 - c));
}

function predictTree(tree: GbdtTree, x: number[]): number {
  let idx = 0;
  while (idx >= 0 && idx < tree.nodes.length) {
    const node = tree.nodes[idx];
    if (node.featureIndex === -1) {
      return node.leafValue;
    }
    idx = x[node.featureIndex] <= node.threshold ? node.leftChild : node.rightChild;
  }
  return 0;
}

export function predictGbdtRawLogit(
  artifact: Pick<TrainedGbdtArtifact, 'baseLogit' | 'learningRate' | 'trees'>,
  x: number[]
): number {
  let sum = artifact.baseLogit;
  for (let i = 0; i < artifact.trees.length; i++) {
    sum += artifact.learningRate * predictTree(artifact.trees[i], x);
  }
  return sum;
}

export function predictCalibratedProbability(artifact: TrainedGbdtArtifact, x: number[]): number {
  const raw = predictGbdtRawLogit(artifact, x);
  return sigmoid(artifact.plattA * raw + artifact.plattB);
}

export function predictLogRegRawLogit(model: TrainedLogRegModel, x: number[]): number {
  let z = model.bias;
  for (let f = 0; f < model.weights.length; f++) {
    const std = model.featureStds[f] > 1e-9 ? model.featureStds[f] : 1;
    const norm = (x[f] - model.featureMeans[f]) / std;
    z += model.weights[f] * norm;
  }
  return z;
}

export function predictLogRegProbability(model: TrainedLogRegModel, x: number[]): number {
  const raw = predictLogRegRawLogit(model, x);
  return sigmoid(model.plattA * raw + model.plattB);
}

function buildQuantileCandidates(X: number[][], indices: number[], featureIndex: number, bins = 24): number[] {
  const vals = new Array<number>(indices.length);
  for (let i = 0; i < indices.length; i++) {
    vals[i] = X[indices[i]][featureIndex];
  }
  vals.sort((a, b) => a - b);
  const thresholds: number[] = [];
  let prev = NaN;
  for (let b = 1; b < bins; b++) {
    const pos = Math.floor((b / bins) * (vals.length - 1));
    const v = vals[pos];
    if (v !== prev && v < vals[vals.length - 1]) {
      thresholds.push(v);
      prev = v;
    }
  }
  return thresholds;
}

function fitTree(
  X: number[][],
  gradients: number[],
  hessians: number[],
  rowIndices: number[],
  featureCount: number,
  maxDepth: number,
  l2Lambda: number,
  minChildWeight: number,
  gainTracker: number[]
): GbdtTree {
  const nodes: GbdtNode[] = [];

  function buildNode(indices: number[], depth: number): number {
    let G = 0;
    let H = 0;
    for (let i = 0; i < indices.length; i++) {
      const r = indices[i];
      G += gradients[r];
      H += hessians[r];
    }

    const leafVal = -G / (H + l2Lambda);
    if (depth >= maxDepth || indices.length < 20 || H < 2 * minChildWeight) {
      const nodeId = nodes.length;
      nodes.push({
        featureIndex: -1,
        threshold: 0,
        leftChild: -1,
        rightChild: -1,
        leafValue: Math.max(-4, Math.min(4, leafVal)),
        gain: 0,
      });
      return nodeId;
    }

    const parentScore = (G * G) / (H + l2Lambda);
    let bestGain = 0;
    let bestFeat = -1;
    let bestThresh = 0;

    for (let f = 0; f < featureCount; f++) {
      const candidates = buildQuantileCandidates(X, indices, f, 20);
      for (let c = 0; c < candidates.length; c++) {
        const thresh = candidates[c];
        let GL = 0;
        let HL = 0;
        let countL = 0;
        for (let i = 0; i < indices.length; i++) {
          const r = indices[i];
          if (X[r][f] <= thresh) {
            GL += gradients[r];
            HL += hessians[r];
            countL++;
          }
        }
        const countR = indices.length - countL;
        const GR = G - GL;
        const HR = H - HL;
        if (countL < 10 || countR < 10 || HL < minChildWeight || HR < minChildWeight) {
          continue;
        }
        const gain = 0.5 * ((GL * GL) / (HL + l2Lambda) + (GR * GR) / (HR + l2Lambda) - parentScore);
        if (gain > bestGain) {
          bestGain = gain;
          bestFeat = f;
          bestThresh = thresh;
        }
      }
    }

    if (bestFeat === -1 || bestGain <= 1e-4) {
      const nodeId = nodes.length;
      nodes.push({
        featureIndex: -1,
        threshold: 0,
        leftChild: -1,
        rightChild: -1,
        leafValue: Math.max(-4, Math.min(4, leafVal)),
        gain: 0,
      });
      return nodeId;
    }

    gainTracker[bestFeat] += bestGain;
    const leftIdx: number[] = [];
    const rightIdx: number[] = [];
    for (let i = 0; i < indices.length; i++) {
      const r = indices[i];
      if (X[r][bestFeat] <= bestThresh) {
        leftIdx.push(r);
      } else {
        rightIdx.push(r);
      }
    }

    const nodeId = nodes.length;
    nodes.push({
      featureIndex: bestFeat,
      threshold: bestThresh,
      leftChild: -1,
      rightChild: -1,
      leafValue: 0,
      gain: bestGain,
    });
    const leftId = buildNode(leftIdx, depth + 1);
    const rightId = buildNode(rightIdx, depth + 1);
    nodes[nodeId].leftChild = leftId;
    nodes[nodeId].rightChild = rightId;
    return nodeId;
  }

  buildNode(rowIndices, 0);
  return { nodes };
}

function fitPlattCalibration(logits: number[], y: number[]): { a: number; b: number } {
  let a = 1.0;
  let b = 0.0;
  const lr = 0.05;
  for (let step = 0; step < 300; step++) {
    let ga = 0;
    let gb = 0;
    for (let i = 0; i < logits.length; i++) {
      const p = sigmoid(a * logits[i] + b);
      const err = p - y[i];
      ga += err * logits[i];
      gb += err;
    }
    ga = ga / logits.length + 1e-3 * (a - 1);
    gb = gb / logits.length + 1e-3 * b;
    a -= lr * ga;
    b -= lr * gb;
  }
  return { a: Math.max(0.25, Math.min(2.5, a)), b };
}

export function computeExtendedMetrics(
  yTrue: number[],
  probs: number[],
  threshold: number,
  baselineBrier?: number
): ExtendedModelMetrics {
  const n = yTrue.length;
  let brier = 0;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  for (let i = 0; i < n; i++) {
    const p = probs[i];
    const y = yTrue[i];
    brier += (p - y) * (p - y);
    const pred = p >= threshold ? 1 : 0;
    if (pred === 1 && y === 1) tp++;
    else if (pred === 1 && y === 0) fp++;
    else if (pred === 0 && y === 0) tn++;
    else fn++;
  }
  brier /= Math.max(1, n);

  const tpr = tp + fn > 0 ? tp / (tp + fn) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const tss = tpr - fpr;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tpr;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // ROC-AUC and PR-AUC via descending probability rank
  const paired = probs
    .map((p, i) => ({ p, y: yTrue[i] }))
    .sort((a, b) => b.p - a.p);
  const totalPos = paired.filter((d) => d.y === 1).length;
  const totalNeg = paired.length - totalPos;

  let rocAuc = 0.5;
  let prAuc = totalPos / Math.max(1, n);

  if (totalPos > 0 && totalNeg > 0) {
    let cumPos = 0;
    let cumNeg = 0;
    let prevTpr = 0;
    let prevFpr = 0;
    let prevRec = 0;
    let prevPrec = 1;
    let rocSum = 0;
    let prSum = 0;

    for (let i = 0; i < paired.length; i++) {
      if (paired[i].y === 1) cumPos++;
      else cumNeg++;
      const curTpr = cumPos / totalPos;
      const curFpr = cumNeg / totalNeg;
      const curPrec = cumPos / (cumPos + cumNeg);
      rocSum += ((curFpr - prevFpr) * (curTpr + prevTpr)) / 2;
      if (curTpr > prevRec) {
        prSum += (curTpr - prevRec) * ((curPrec + prevPrec) / 2);
      }
      prevTpr = curTpr;
      prevFpr = curFpr;
      prevRec = curTpr;
      prevPrec = curPrec;
    }
    rocAuc = rocSum;
    prAuc = prSum;
  }

  // Expected Calibration Error (ECE) across 10 equal-width probability bins
  const numEceBins = 10;
  const binCounts = new Array<number>(numEceBins).fill(0);
  const binProbSum = new Array<number>(numEceBins).fill(0);
  const binObsSum = new Array<number>(numEceBins).fill(0);
  for (let i = 0; i < n; i++) {
    const p = Math.min(0.999999, Math.max(0, probs[i]));
    const idx = Math.min(numEceBins - 1, Math.floor(p * numEceBins));
    binCounts[idx]++;
    binProbSum[idx] += p;
    binObsSum[idx] += yTrue[i];
  }
  let ece = 0;
  for (let b = 0; b < numEceBins; b++) {
    if (binCounts[b] > 0) {
      const avgP = binProbSum[b] / binCounts[b];
      const avgY = binObsSum[b] / binCounts[b];
      ece += (binCounts[b] / Math.max(1, n)) * Math.abs(avgP - avgY);
    }
  }

  const cm: ConfusionMatrix = { tp, fp, tn, fn };
  return {
    brierScore: Number(brier.toFixed(4)),
    brierSkillScore:
      baselineBrier !== undefined && baselineBrier > 0
        ? Number((1 - brier / baselineBrier).toFixed(4))
        : undefined,
    ece: Number(ece.toFixed(4)),
    tss: Number(tss.toFixed(4)),
    rocAuc: Number(rocAuc.toFixed(4)),
    prAuc: Number(prAuc.toFixed(4)),
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    falseAlarmRate: Number(fpr.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    threshold: Number(threshold.toFixed(3)),
    confusionMatrix: cm,
  };
}

export function buildCalibrationBins(
  yTrue: number[],
  aiProbs: number[],
  persProbs: number[],
  logRegProbs?: number[]
): CalibrationBin[] {
  const ranges = [
    { label: '0–15%', min: 0, max: 0.15, mid: 0.075 },
    { label: '15–30%', min: 0.15, max: 0.3, mid: 0.225 },
    { label: '30–50%', min: 0.3, max: 0.5, mid: 0.4 },
    { label: '50–70%', min: 0.5, max: 0.7, mid: 0.6 },
    { label: '70–100%', min: 0.7, max: 1.01, mid: 0.85 },
  ];

  return ranges.map((r) => {
    let count = 0;
    let sumAi = 0;
    let sumObs = 0;
    let sumPers = 0;
    let sumLogReg = 0;
    for (let i = 0; i < aiProbs.length; i++) {
      if (aiProbs[i] >= r.min && aiProbs[i] < r.max) {
        count++;
        sumAi += aiProbs[i];
        sumObs += yTrue[i];
        sumPers += persProbs[i];
        if (logRegProbs) sumLogReg += logRegProbs[i];
      }
    }
    return {
      binLabel: r.label,
      binMidpoint: r.mid,
      count,
      meanPredicted: count > 0 ? Number((sumAi / count).toFixed(4)) : r.mid,
      observedFrequency: count > 0 ? Number((sumObs / count).toFixed(4)) : 0,
      persistenceMeanPredicted: count > 0 ? Number((sumPers / count).toFixed(4)) : 0,
      ...(logRegProbs
        ? { logRegMeanPredicted: count > 0 ? Number((sumLogReg / count).toFixed(4)) : r.mid }
        : {}),
    };
  });
}

/**
 * Trains an L2-regularized Class-Balanced Logistic Regression model strictly on Train,
 * then calibrates probabilities (Platt scaling) and tunes the TSS decision threshold
 * strictly on the chronological Validation split.
 */
export function trainBalancedLogisticRegression(params: {
  XTrain: number[][];
  yTrain: number[];
  XVal: number[][];
  yVal: number[];
}): {
  model: TrainedLogRegModel;
  validationMetrics: ExtendedModelMetrics;
} {
  const { XTrain, yTrain, XVal, yVal } = params;
  const nTrain = XTrain.length;
  const featureCount = XTrain[0]?.length ?? 0;

  // Train-only feature standardization (no validation/test leakage)
  const featureMeans = new Array<number>(featureCount).fill(0);
  const featureStds = new Array<number>(featureCount).fill(1);

  for (let f = 0; f < featureCount; f++) {
    let sum = 0;
    for (let i = 0; i < nTrain; i++) sum += XTrain[i][f];
    featureMeans[f] = sum / Math.max(1, nTrain);
    let sq = 0;
    for (let i = 0; i < nTrain; i++) {
      const diff = XTrain[i][f] - featureMeans[f];
      sq += diff * diff;
    }
    featureStds[f] = Math.max(1e-6, Math.sqrt(sq / Math.max(1, nTrain)));
  }

  const XTrainNorm = XTrain.map((row) =>
    row.map((val, f) => (val - featureMeans[f]) / featureStds[f])
  );

  // Class-balanced weights matching sklearn class_weight="balanced"
  const posCount = Math.max(1, yTrain.filter((y) => y === 1).length);
  const negCount = Math.max(1, nTrain - posCount);
  const wPos = nTrain / (2 * posCount);
  const wNeg = nTrain / (2 * negCount);

  const l2Grid = [0.02, 0.1, 0.4];
  let bestModel: TrainedLogRegModel | null = null;
  let bestValBrier = Infinity;
  let bestValMetrics: ExtendedModelMetrics | null = null;

  for (const l2Lambda of l2Grid) {
    const weights = new Array<number>(featureCount).fill(0);
    let bias = 0;
    const lr = 0.08;
    const epochs = 320;

    for (let ep = 0; ep < epochs; ep++) {
      const gradW = new Array<number>(featureCount).fill(0);
      let gradB = 0;

      for (let i = 0; i < nTrain; i++) {
        let z = bias;
        const row = XTrainNorm[i];
        for (let f = 0; f < featureCount; f++) z += weights[f] * row[f];
        const p = sigmoid(z);
        const w = yTrain[i] === 1 ? wPos : wNeg;
        const err = w * (p - yTrain[i]);
        gradB += err;
        for (let f = 0; f < featureCount; f++) {
          gradW[f] += err * row[f];
        }
      }

      bias -= lr * (gradB / nTrain);
      for (let f = 0; f < featureCount; f++) {
        weights[f] -= lr * (gradW[f] / nTrain + l2Lambda * weights[f]);
      }
    }

    const candidateBase: TrainedLogRegModel = {
      modelVersion: 'solar-sentinel-logreg-v2.0',
      algorithm: `Class-Balanced Logistic Regression (L2 λ=${l2Lambda}) + Platt Calibration`,
      featureMeans,
      featureStds,
      weights: weights.map((w) => Number(w.toFixed(6))),
      bias: Number(bias.toFixed(6)),
      plattA: 1,
      plattB: 0,
      decisionThreshold: 0.35,
    };

    const valRawLogits = XVal.map((x) => predictLogRegRawLogit(candidateBase, x));
    const { a: plattA, b: plattB } = fitPlattCalibration(valRawLogits, yVal);
    const valCalProbs = valRawLogits.map((z) => sigmoid(plattA * z + plattB));

    let bestThreshold = 0.35;
    let bestValTss = -1;
    for (let th = 0.15; th <= 0.7; th += 0.025) {
      const m = computeExtendedMetrics(yVal, valCalProbs, th);
      if (m.tss > bestValTss) {
        bestValTss = m.tss;
        bestThreshold = th;
      }
    }

    const valMetrics = computeExtendedMetrics(yVal, valCalProbs, bestThreshold);
    if (valMetrics.brierScore < bestValBrier) {
      bestValBrier = valMetrics.brierScore;
      bestValMetrics = valMetrics;
      bestModel = {
        ...candidateBase,
        plattA: Number(plattA.toFixed(6)),
        plattB: Number(plattB.toFixed(6)),
        decisionThreshold: Number(bestThreshold.toFixed(3)),
      };
    }
  }

  return {
    model: bestModel!,
    validationMetrics: bestValMetrics!,
  };
}

export function trainSolarGbdt(params: {
  XTrain: number[][];
  yTrain: number[];
  XVal: number[][];
  yVal: number[];
  featureNames: string[];
  persistenceRateByTier: TrainedGbdtArtifact['persistenceRateByTier'];
}): {
  artifact: TrainedGbdtArtifact;
  validationMetrics: ExtendedModelMetrics;
} {
  const { XTrain, yTrain, XVal, yVal, featureNames, persistenceRateByTier } = params;
  const nTrain = XTrain.length;
  const featureCount = featureNames.length;

  const posCount = yTrain.filter((y) => y === 1).length;
  const negCount = Math.max(1, nTrain - posCount);
  // Moderate positive weighting so probabilities stay informative before Platt calibration
  const scalePosWeight = Math.min(3.0, Math.max(1.0, Math.sqrt(negCount / Math.max(1, posCount))));
  const baseRate = Math.min(0.95, Math.max(0.05, posCount / Math.max(1, nTrain)));
  const baseLogit = logit(baseRate);

  const configs = [
    { nEstimators: 32, maxDepth: 3, learningRate: 0.1, l2Lambda: 4.0 },
    { nEstimators: 45, maxDepth: 3, learningRate: 0.08, l2Lambda: 6.0 },
  ];

  let bestModel: TrainedGbdtArtifact | null = null;
  let bestValBrier = Infinity;
  let bestValMetrics: ExtendedModelMetrics | null = null;

  const allTrainIndices = Array.from({ length: nTrain }, (_, i) => i);

  for (const cfg of configs) {
    const trainLogits = new Array<number>(nTrain).fill(baseLogit);
    const trees: GbdtTree[] = [];
    const gainTracker = new Array<number>(featureCount).fill(0);

    for (let t = 0; t < cfg.nEstimators; t++) {
      const gradients = new Array<number>(nTrain);
      const hessians = new Array<number>(nTrain);

      for (let i = 0; i < nTrain; i++) {
        const p = sigmoid(trainLogits[i]);
        const w = yTrain[i] === 1 ? scalePosWeight : 1.0;
        gradients[i] = w * (p - yTrain[i]);
        hessians[i] = w * Math.max(1e-5, p * (1 - p));
      }

      const tree = fitTree(
        XTrain,
        gradients,
        hessians,
        allTrainIndices,
        featureCount,
        cfg.maxDepth,
        cfg.l2Lambda,
        10,
        gainTracker
      );
      trees.push(tree);

      for (let i = 0; i < nTrain; i++) {
        trainLogits[i] += cfg.learningRate * predictTree(tree, XTrain[i]);
      }
    }

    const valRawLogits = XVal.map((x) =>
      predictGbdtRawLogit({ baseLogit, learningRate: cfg.learningRate, trees }, x)
    );
    const { a: plattA, b: plattB } = fitPlattCalibration(valRawLogits, yVal);
    const valCalProbs = valRawLogits.map((z) => sigmoid(plattA * z + plattB));

    // Tune classification threshold strictly on Validation split (maximizing TSS)
    let bestThreshold = 0.35;
    let bestValTss = -1;
    for (let th = 0.15; th <= 0.7; th += 0.025) {
      const m = computeExtendedMetrics(yVal, valCalProbs, th);
      if (m.tss > bestValTss) {
        bestValTss = m.tss;
        bestThreshold = th;
      }
    }

    const valMetrics = computeExtendedMetrics(yVal, valCalProbs, bestThreshold);
    if (valMetrics.brierScore < bestValBrier) {
      bestValBrier = valMetrics.brierScore;
      bestValMetrics = valMetrics;

      const totalGain = Math.max(1e-9, gainTracker.reduce((s, v) => s + v, 0));
      const featureGainImportance = featureNames
        .map((name, idx) => ({
          feature: name,
          importance: Number((gainTracker[idx] / totalGain).toFixed(4)),
        }))
        .sort((a, b) => b.importance - a.importance);

      bestModel = {
        modelVersion: 'solar-sentinel-gbdt-v2.0',
        algorithm: `L2-Regularized Gradient Boosted Decision Trees (${cfg.nEstimators} trees, depth=${cfg.maxDepth}) + Platt Calibration`,
        trainedAt: new Date().toISOString(),
        featureNames: [...featureNames],
        baseLogit,
        learningRate: cfg.learningRate,
        trees,
        plattA,
        plattB,
        decisionThreshold: Number(bestThreshold.toFixed(3)),
        featureGainImportance,
        persistenceRateByTier,
      };
    }
  }

  return {
    artifact: bestModel!,
    validationMetrics: bestValMetrics!,
  };
}
