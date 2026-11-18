export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Critical';

export interface XrayFluxPoint {
  timeTag: string;
  timestampMs: number;
  longFlux: number; // 0.1-0.8 nm (W/m^2)
  shortFlux: number; // 0.05-0.4 nm (W/m^2)
  hardnessRatio: number;
  flareClass: string;
}

export interface SolarFlareEvent {
  id: string;
  source: 'NOAA GOES-18' | 'NOAA Edited XRA' | 'NASA DONKI';
  beginTime: string;
  maxTime: string;
  endTime: string;
  flareClass: string;
  classLetter: 'A' | 'B' | 'C' | 'M' | 'X';
  classMagnitude: number;
  peakFluxWm2: number;
  region: number | null;
  location: string;
  satellite: string;
  integratedFlux: number | null;
}

export interface SolarRegionSummary {
  region: number;
  observedDate: string;
  location: string;
  area: number;
  spotClass: string;
  magClass: string;
  numberSpots: number;
  cFlares: number;
  mFlares: number;
  xFlares: number;
}

export interface FeatureContribution {
  feature: string;
  label: string;
  rawValue: number;
  formattedValue: string;
  zScore: number;
  weight: number;
  contributionLogOdds: number;
  direction: 'elevates' | 'reduces' | 'neutral';
}

export interface CalibrationBin {
  binLabel: string;
  binMidpoint: number;
  count: number;
  meanPredicted: number;
  observedFrequency: number;
  persistenceMeanPredicted: number;
}

export interface BacktestPoint {
  timestamp: string;
  timestampMs: number;
  actualMPlusNext24h: number;
  aiProbability: number;
  persistenceProbability: number;
  cCountPast24h: number;
  mCountPast24h: number;
  maxFluxPast24h: number;
}

export interface DailyFlareActivity {
  date: string;
  bCount: number;
  cCount: number;
  mCount: number;
  xCount: number;
  maxFluxWm2: number;
}

export interface ConfusionMatrix {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface ModelMetrics {
  brierScore: number;
  brierSkillScore?: number;
  tss: number;
  rocAuc: number;
  precision: number;
  recall: number;
  f1: number;
  threshold: number;
  confusionMatrix: ConfusionMatrix;
}

export interface ModelEvaluationSummary {
  modelName: string;
  algorithm: string;
  horizonHours: number;
  totalSamples: number;
  trainSamples: number;
  testSamples: number;
  trainPositiveRate: number;
  testPositiveRate: number;
  splitTimestamp: string;
  aiMetrics: ModelMetrics;
  persistenceMetrics: ModelMetrics;
  calibrationBins: CalibrationBin[];
  backtestTimeline: BacktestPoint[];
  dailyActivity: DailyFlareActivity[];
  limitations: string[];
}

export interface LivePredictionState {
  predictedProbability24h: number;
  confidenceInterval95: [number, number];
  persistenceBaseline24h: number;
  riskLevel: RiskLevel;
  horizonHours: number;
  modelUpdatedAt: string;
  contributingFactors: FeatureContribution[];
  summaryNote: string;
  disclaimer: string;
}

export interface SourceStatus {
  name: string;
  status: 'live' | 'cached' | 'unavailable';
  recordCount: number;
  lastUpdated: string | null;
  detail: string;
}

export interface CurrentFluxSnapshot {
  longFluxWm2: number;
  shortFluxWm2: number;
  flareClass: string;
  hardnessRatio: number;
  satellite: number;
  timeTag: string;
  rScaleCurrent: number;
  rScaleText: string;
  noaaMinorProb24h: number | null;
  noaaMajorProb24h: number | null;
  f107Flux: number | null;
  f107NinetyDayMean: number | null;
}

export interface SolarTelemetryResponse {
  fetchedAt: string;
  isStale: boolean;
  cacheAgeSeconds: number;
  sources: {
    noaaFlux: SourceStatus;
    noaaFlares: SourceStatus;
    noaaRegions: SourceStatus;
    nasaDonki: SourceStatus;
  };
  currentFlux: CurrentFluxSnapshot;
  fluxSeries24h: XrayFluxPoint[];
  fluxSeries7d: XrayFluxPoint[];
  recentFlares: SolarFlareEvent[];
  activeRegions: SolarRegionSummary[];
  prediction: LivePredictionState;
  evaluation: ModelEvaluationSummary;
}

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  email: string;
  organization?: string;
  emailNotificationsEnabled: boolean;
  alertThresholdPct: number;
  notificationEmail?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UserAlertDoc {
  id: string;
  uid: string;
  name: string;
  probabilityThreshold: number;
  minFlareClass: 'C5' | 'M1' | 'M5' | 'X1';
  emailNotify: boolean;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NotificationDoc {
  id: string;
  uid: string;
  alertId: string;
  alertName: string;
  riskLevel: RiskLevel;
  probabilityPct: number;
  channel: 'email' | 'dashboard';
  message: string;
  acknowledged: boolean;
  createdAt: unknown;
}

export interface SavedReportDoc {
  id: string;
  uid: string;
  title: string;
  predictedProbabilityPct: number;
  riskLevel: RiskLevel;
  brierScore: number;
  tss: number;
  currentFluxWm2: number;
  createdAt: unknown;
}

export interface NoaaXraySeriesPoint {
  timestamp: string;
  timestampMs: number;
  satellite: number;
  longChannelFluxWm2: number | null;
  shortChannelFluxWm2: number | null;
  hardnessRatio: number | null;
  flareClass: string;
}

export interface NoaaXrayApiResponse {
  source: {
    name: string;
    endpoint: string;
    attribution: string;
  };
  status: 'live' | 'cached' | 'unavailable';
  cached: boolean;
  cacheAgeSeconds: number;
  lastSynchronizedAt: string;
  observationIsStale: boolean;
  latestObservation: {
    timestamp: string;
    satellite: number;
    longChannelFluxWm2: number | null;
    shortChannelFluxWm2: number | null;
    hardnessRatio: number | null;
    flareClass: string;
  } | null;
  validation: {
    totalRawRecords: number;
    validRecords: number;
    rejectedRecords: number;
  };
  series: NoaaXraySeriesPoint[];
  error: string | null;
}

export interface NasaFlareRecord {
  id: string;
  source: 'NASA DONKI' | 'NOAA GOES-18' | 'NOAA Edited XRA';
  beginTime: string;
  peakTime: string | null;
  endTime: string | null;
  classType: string;
  classLetter: 'A' | 'B' | 'C' | 'M' | 'X';
  magnitude: number;
  peakFluxWm2: number | null;
  sourceLocation: string | null;
  activeRegionNum: number | null;
  link: string | null;
}

export interface NasaFlaresApiResponse {
  source: {
    name: string;
    endpoint: string;
    attribution: string;
    apiKeyConfigured: boolean;
  };
  query: {
    startDate: string;
    endDate: string;
    classFilter: 'ALL' | 'C+' | 'M+' | 'X';
  };
  status: 'live' | 'cached' | 'rate_limited' | 'unavailable';
  cached: boolean;
  cacheAgeSeconds: number;
  lastSynchronizedAt: string;
  counts: {
    total: number;
    mClassCount: number;
    xClassCount: number;
    cClassCount: number;
  };
  events: NasaFlareRecord[];
  supplementalNoaaEvents: NasaFlareRecord[];
  error: string | null;
}

