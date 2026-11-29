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
  logRegMeanPredicted?: number;
}

export interface BacktestPoint {
  timestamp: string;
  timestampMs: number;
  actualMPlusNext24h: number;
  aiProbability: number;
  logRegProbability?: number;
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
  ece?: number;
  tss: number;
  rocAuc: number;
  prAuc?: number;
  precision: number;
  recall: number;
  falseAlarmRate?: number;
  f1: number;
  threshold: number;
  confusionMatrix: ConfusionMatrix;
}

export interface ModelEvaluationSummary {
  modelName: string;
  modelVersion?: string;
  algorithm: string;
  horizonHours: number;
  totalSamples: number;
  trainSamples: number;
  validationSamples?: number;
  testSamples: number;
  trainPositiveRate: number;
  validationPositiveRate?: number;
  testPositiveRate: number;
  splitTimestamp: string;
  splits?: {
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
  provenance?: {
    sources: string[];
    totalRawEvents: number;
    validEvents: number;
    rejectedEvents: number;
    calibrationNote: string;
    dateStartIso: string;
    dateEndIso: string;
  };
  validationMetrics?: ModelMetrics;
  aiMetrics: ModelMetrics;
  logRegMetrics?: ModelMetrics;
  logRegAlgorithm?: string;
  persistenceMetrics: ModelMetrics;
  featureImportance?: Array<{ feature: string; importance: number }>;
  calibrationBins: CalibrationBin[];
  backtestTimeline: BacktestPoint[];
  dailyActivity: DailyFlareActivity[];
  limitations: string[];
}

export interface LivePredictionState {
  predictedProbability24h: number;
  logRegProbability24h?: number;
  confidenceInterval95: [number, number];
  persistenceBaseline24h: number;
  riskLevel: RiskLevel;
  horizonHours: number;
  modelUpdatedAt: string;
  modelVersion?: string;
  dataQualityStatus?: 'valid' | 'stale' | 'degraded';
  latestInputObservationTimestamp?: string;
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
  photoURL?: string;
  organization?: string;
  preferredTheme: 'dark' | 'light';
  accountStatus: 'active' | 'suspended';
  emailNotificationsEnabled: boolean;
  alertThresholdPct: number;
  notificationEmail?: string;
  createdAt: unknown;
  lastLoginAt?: unknown;
  updatedAt: unknown;
}

export interface UserPreferenceDoc {
  uid: string;
  preferredTheme: 'dark' | 'light';
  emailNotificationsEnabled: boolean;
  alertThresholdPct: number;
  notificationEmail?: string;
  autoRefreshSec: number;
  defaultClassFilter: 'ALL' | 'C+' | 'M+' | 'X';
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
  lastTriggeredKey?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NotificationDoc {
  id: string;
  uid: string;
  alertId: string;
  alertName: string;
  dedupeKey?: string;
  eventType?: 'forecast' | 'observed_event' | 'manual_check';
  sourceTimestamp?: string;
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
  persistenceBaselinePct?: number;
  riskLevel: RiskLevel;
  modelVersion?: string;
  brierScore: number;
  tss: number;
  currentFluxWm2: number;
  predictionTimestamp?: string;
  createdAt: unknown;
  collectionSource?: 'saved_predictions' | 'reports';
}

export interface SavedEventDoc {
  id: string;
  uid: string;
  eventId: string;
  flareClass: string;
  beginTime: string;
  peakTime?: string;
  peakFluxWm2: number;
  source: string;
  activeRegion?: number;
  createdAt: unknown;
}

export interface SolarObservationArchiveDoc {
  id: string;
  observationTimestamp: string;
  satellite: string;
  shortChannelFluxWm2: number;
  longChannelFluxWm2: number;
  flareClass: string;
  dataSource: string;
  dataQualityStatus: 'valid' | 'stale' | 'degraded';
  recordedByUid: string;
  ingestedAt: unknown;
}

export interface SolarEventArchiveDoc {
  id: string;
  eventId: string;
  beginTime: string;
  peakTime: string;
  endTime: string;
  flareClass: string;
  peakFluxWm2: number;
  sourceLocation?: string;
  sourceAttribution: string;
  recordedByUid: string;
  ingestedAt: unknown;
}

export interface OfficialPredictionArchiveDoc {
  id: string;
  predictionTimestamp: string;
  forecastHorizonHours: number;
  probabilityMPlus24h: number;
  persistenceBaseline24h: number;
  riskCategory: RiskLevel;
  modelVersion: string;
  latestInputObservationTimestamp: string;
  dataFreshnessStatus: 'valid' | 'stale' | 'degraded';
  recordedByUid: string;
  modelGeneratedAt: unknown;
}

export interface ModelEvaluationArchiveDoc {
  id: string;
  modelVersion: string;
  brierScore: number;
  brierSkillScore: number;
  tss: number;
  rocAuc: number;
  prAuc?: number;
  logRegBrierScore?: number;
  logRegTss?: number;
  calibrationError?: number;
  testSamples?: number;
  persistenceBrierScore: number;
  persistenceTss: number;
  testPeriodStart: string;
  testPeriodEnd: string;
  calibrationSummary: string;
  recordedByUid: string;
  evaluatedAt: unknown;
}

export interface SystemStatusArchiveDoc {
  id: string;
  serviceName: string;
  noaaStatus: string;
  nasaStatus: string;
  mlModelStatus: string;
  modelVersion: string;
  ingestionRecordCount: number;
  note?: string;
  updatedByUid: string;
  lastCheckedAt: unknown;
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

export interface ModelHealthResponse {
  status: 'ready' | 'untrained' | 'stale_input';
  modelLoaded: boolean;
  modelVersion?: string;
  trainedAt?: string;
  testSamples?: number;
  externalPythonServiceUrlConfigured?: boolean;
  error?: string;
}

export interface ModelHistoryEntry {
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
  summaryNote: string;
}

export interface ModelHistoryResponse {
  count: number;
  totalRecorded: number;
  predictions: ModelHistoryEntry[];
}

export interface FastApiForecastResponse {
  forecast_horizon_hours: number;
  target: 'M_CLASS_OR_STRONGER';
  probability: number | null;
  logistic_regression_probability: number | null;
  persistence_baseline_probability: number | null;
  risk_level: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'UNAVAILABLE';
  risk_level_note: string;
  model_name: string;
  model_version: string;
  issued_at: string;
  valid_until: string;
  input_cutoff: string | null;
  data_quality: 'OK' | 'STALE' | 'DEGRADED' | 'UNAVAILABLE';
  error?: string;
}

export type AlertEventType = 'forecast' | 'observed_event' | 'manual_check';

export interface SolarWindPoint {
  timestamp: string;
  timestampMs: number;
  source: string;
  protonSpeedKms: number | null;
  protonDensityCm3: number | null;
  protonTempK: number | null;
  imfBtNt: number | null;
  imfBzGsmNt: number | null;
}

export interface KpSeriesPoint {
  timestamp: string;
  timestampMs: number;
  kpIndex: number;
  estimatedKp: number | null;
  aRunning: number | null;
}

export interface MagnetometerPoint {
  timestamp: string;
  timestampMs: number;
  satellite: number;
  hpNt: number | null;
  heNt: number | null;
  hnNt: number | null;
  totalNt: number | null;
}

export interface ProtonSeriesPoint {
  timestamp: string;
  timestampMs: number;
  satellite: number;
  flux10MeV: number | null;
  flux100MeV: number | null;
}

export interface CmeEventRecord {
  activityId: string;
  startTime: string;
  sourceLocation: string | null;
  activeRegionNum: number | null;
  note: string | null;
  speedKms: number | null;
  halfAngleDeg: number | null;
  type: string | null;
  earthDirectedNote: string | null;
  link: string | null;
}

export interface GeomagneticStormRecord {
  gstId: string;
  startTime: string;
  maxKp: number | null;
  link: string | null;
}

export interface PhysicalRegimeAssessment {
  id: 'xray_r_scale' | 'proton_s_scale' | 'cme_transient' | 'solar_wind_g_scale';
  title: string;
  scaleLabel: string;
  statusLevel: 'Nominal' | 'Elevated' | 'High' | 'Severe' | 'Unavailable';
  primaryMetric: string;
  secondaryMetric: string;
  sourceName: string;
  observedAt: string | null;
  explanation: string;
  limitations: string;
}

export interface SectorImpactAssessment {
  id: 'gps_gnss' | 'hf_radio' | 'satellites' | 'power_grid' | 'radiation_avionics';
  sector: string;
  riskTier: 'Low' | 'Moderate' | 'High' | 'Severe';
  primaryDrivers: string[];
  observedEvidence: string;
  operationalGuidance: string;
  sourceAttribution: string;
  observedAt: string | null;
  confidence: 'High (Observed)' | 'Moderate (Model + Observed)' | 'Limited (Feed Partial)';
  limitationNote: string;
}

export interface SatelliteRiskContextItem {
  id: string;
  regime: string;
  orbitScope: 'LEO (<2,000 km)' | 'MEO / GNSS' | 'GEO (~35,786 km)' | 'Polar Orbits';
  riskTier: 'Low' | 'Moderate' | 'High' | 'Severe';
  metricSummary: string;
  explanation: string;
  sourceTimestamp: string | null;
}

export interface SpaceWeatherEnvironmentResponse {
  fetchedAt: string;
  cacheAgeSeconds: number;
  isStale: boolean;
  sources: {
    rtswWind: SourceStatus;
    rtswMag: SourceStatus;
    planetaryKp: SourceStatus;
    goesMagnetometer: SourceStatus;
    goesProtons: SourceStatus;
    noaaScales: SourceStatus;
    nasaCme: SourceStatus;
    nasaGst: SourceStatus;
  };
  current: {
    l1Source: string | null;
    l1Timestamp: string | null;
    protonSpeedKms: number | null;
    protonDensityCm3: number | null;
    imfBtNt: number | null;
    imfBzGsmNt: number | null;
    kpIndex: number | null;
    kpTimestamp: string | null;
    rScaleCurrent: number;
    rScaleText: string;
    sScaleCurrent: number;
    sScaleText: string;
    gScaleCurrent: number;
    gScaleText: string;
    goesMagHpNt: number | null;
    goesMagTotalNt: number | null;
    goesMagTimestamp: string | null;
    proton10MeV: number | null;
    proton100MeV: number | null;
    protonTimestamp: string | null;
  };
  solarWindSeries: SolarWindPoint[];
  kpSeries: KpSeriesPoint[];
  magnetometerSeries: MagnetometerPoint[];
  protonSeries: ProtonSeriesPoint[];
  recentCmes: CmeEventRecord[];
  recentGeomagneticStorms: GeomagneticStormRecord[];
  physicalRegimes: PhysicalRegimeAssessment[];
  sectorImpacts: SectorImpactAssessment[];
  satelliteContext: {
    disclaimer: string;
    items: SatelliteRiskContextItem[];
  };
}

export interface CopilotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  model?: string;
}

export interface CopilotChatResponse {
  reply: string;
  model: string;
  generatedAt: string;
  contextSnapshot: {
    observationTimestamp: string | null;
    flareClass: string;
    predictedProbabilityPct: number;
    riskLevel: RiskLevel;
    kpIndex: number | null;
    cmeStatus: string;
  };
}

export interface EvaluatedAlertCandidate {
  alertId: string;
  alertName: string;
  dedupeKey: string;
  eventType: AlertEventType;
  sourceTimestamp: string;
  riskLevel: RiskLevel;
  probabilityPct: number;
  channel: 'email' | 'dashboard';
  message: string;
}

export interface AlertEvaluateResponse {
  evaluatedAt: string;
  observationTimestamp: string | null;
  forecastProbabilityPct: number;
  forecastRiskLevel: RiskLevel;
  candidates: EvaluatedAlertCandidate[];
  summary: string;
}

export interface ServiceJobFailure {
  timestamp: string;
  service: string;
  message: string;
}

export interface AdminSystemMetricsResponse {
  generatedAt: string;
  uptimeSeconds: number;
  apiTraffic: {
    totalRequests: number;
    rateLimitedCount: number;
    serverErrors: number;
  };
  integrations: {
    geminiConfigured: boolean;
    nasaApiKeyConfigured: boolean;
    externalPythonServiceConfigured: boolean;
  };
  feeds: Array<{
    name: string;
    status: string;
    recordCount: number;
    lastUpdated: string | null;
    cacheAgeSeconds: number;
    latencyMs: number | null;
    detail: string;
  }>;
  modelService: {
    status: string;
    modelVersion: string;
    trainedAt: string | null;
    testSamples: number;
    totalHistoryRuns: number;
  };
  alertProcessor: {
    evaluationsRun: number;
    candidatesGenerated: number;
    lastEvaluatedAt: string | null;
    emailDeliveryMode: string;
  };
  recentJobFailures: ServiceJobFailure[];
}


