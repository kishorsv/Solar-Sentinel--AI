import type { AdminSystemMetricsResponse } from '../../src/types/solar.ts';
import { getModelHealth, loadPredictionHistory } from '../ml/modelService.ts';
import { getSolarIntelligence } from '../solarService.ts';
import { getNasaFlareEvents } from './nasaService.ts';
import { getNoaaXrayTelemetry } from './noaaService.ts';
import { getAlertProcessorStats } from './alertEngineService.ts';
import {
  getLatestSpaceWeatherCache,
  getRecentJobFailures,
  getSpaceWeatherEnvironment,
} from './spaceWeatherService.ts';

const bootMs = Date.now();
let totalApiRequests = 0;
let rateLimitedCount = 0;
let serverErrorCount = 0;

export function trackApiRequest(): void {
  totalApiRequests++;
}

export function trackRateLimitHit(): void {
  rateLimitedCount++;
}

export function trackServerError(): void {
  serverErrorCount++;
}

export async function collectAdminSystemMetrics(): Promise<AdminSystemMetricsResponse> {
  const [telemetry, xray, nasaFlares, spaceWeather, modelHealth, history] = await Promise.all([
    getSolarIntelligence(false).catch(() => null),
    getNoaaXrayTelemetry(false).catch(() => null),
    getNasaFlareEvents({}).catch(() => null),
    getSpaceWeatherEnvironment(false).catch(() => null),
    getModelHealth().catch(() => null),
    loadPredictionHistory().catch(() => []),
  ]);

  const swCache = getLatestSpaceWeatherCache();
  const latencies = swCache.latencies;
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const nasaKey = process.env.NASA_API_KEY?.trim() || '';

  const feeds: AdminSystemMetricsResponse['feeds'] = [];

  if (xray) {
    feeds.push({
      name: 'NOAA GOES X-Ray 1d',
      status: xray.status,
      recordCount: xray.validation.validRecords,
      lastUpdated: xray.lastSynchronizedAt,
      cacheAgeSeconds: xray.cacheAgeSeconds,
      latencyMs: null,
      detail: xray.error || `GOES-${xray.latestObservation?.satellite ?? 18} (${xray.latestObservation?.flareClass ?? 'Unknown'})`,
    });
  }
  if (nasaFlares) {
    feeds.push({
      name: 'NASA DONKI FLR Catalog',
      status: nasaFlares.status,
      recordCount: nasaFlares.counts.total,
      lastUpdated: nasaFlares.lastSynchronizedAt,
      cacheAgeSeconds: nasaFlares.cacheAgeSeconds,
      latencyMs: null,
      detail: nasaFlares.error || `${nasaFlares.counts.total} flare events indexed`,
    });
  }
  if (telemetry) {
    feeds.push({
      name: 'NOAA Active Solar Regions',
      status: telemetry.sources.noaaRegions.status,
      recordCount: telemetry.sources.noaaRegions.recordCount,
      lastUpdated: telemetry.sources.noaaRegions.lastUpdated,
      cacheAgeSeconds: telemetry.cacheAgeSeconds,
      latencyMs: null,
      detail: telemetry.sources.noaaRegions.detail,
    });
  }
  if (spaceWeather) {
    const swEntries: Array<[string, keyof typeof spaceWeather.sources, string]> = [
      ['NOAA RTSW L1 Solar Wind', 'rtswWind', 'NOAA RTSW Wind'],
      ['NOAA RTSW L1 IMF Mag', 'rtswMag', 'NOAA RTSW IMF'],
      ['NOAA Planetary Kp', 'planetaryKp', 'NOAA Planetary Kp 3h'],
      ['NOAA GOES Magnetometer', 'goesMagnetometer', 'NOAA GOES Magnetometer'],
      ['NOAA GOES Protons', 'goesProtons', 'NOAA GOES Protons'],
      ['NASA DONKI CME', 'nasaCme', 'NASA DONKI CME'],
      ['NASA DONKI GST', 'nasaGst', 'NASA DONKI GST'],
    ];
    for (const [label, key, latKey] of swEntries) {
      const s = spaceWeather.sources[key];
      feeds.push({
        name: label,
        status: s.status,
        recordCount: s.recordCount,
        lastUpdated: s.lastUpdated,
        cacheAgeSeconds: spaceWeather.cacheAgeSeconds,
        latencyMs: latencies.get(latKey) ?? null,
        detail: s.detail,
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    uptimeSeconds: Math.round((Date.now() - bootMs) / 1000),
    apiTraffic: {
      totalRequests: totalApiRequests,
      rateLimitedCount,
      serverErrors: serverErrorCount,
    },
    integrations: {
      geminiConfigured: geminiKey.length > 0 && geminiKey !== 'MY_GEMINI_API_KEY',
      nasaApiKeyConfigured:
        nasaKey.length > 0 && nasaKey !== 'DEMO_KEY' && nasaKey !== 'MY_NASA_API_KEY',
      externalPythonServiceConfigured: Boolean(process.env.MODEL_SERVICE_URL?.trim()),
    },
    feeds,
    modelService: {
      status: modelHealth?.status ?? 'untrained',
      modelVersion:
        modelHealth?.modelVersion ??
        telemetry?.prediction.modelVersion ??
        'solar-sentinel-gbdt-v2.0',
      trainedAt: modelHealth?.trainedAt ?? null,
      testSamples: modelHealth?.testSamples ?? telemetry?.evaluation.testSamples ?? 0,
      totalHistoryRuns: history.length,
    },
    alertProcessor: getAlertProcessorStats(),
    recentJobFailures: getRecentJobFailures(),
  };
}
