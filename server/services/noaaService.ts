import {
  fetchJsonWithBackoff,
  fluxToFlareClass,
  isObservationStale,
  validateNoaaXrayRow,
  type ValidatedNoaaXraySample,
} from '../utils/dataValidation.ts';

const NOAA_XRAY_1D_URL =
  'https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json';
const NOAA_CACHE_TTL_MS = 60 * 1000; // ~60s refresh cadence
const STALE_OBSERVATION_THRESHOLD_MS = 15 * 60 * 1000;

export interface NoaaXraySeriesPoint {
  timestamp: string;
  timestampMs: number;
  satellite: number;
  longChannelFluxWm2: number | null;
  shortChannelFluxWm2: number | null;
  hardnessRatio: number | null;
  flareClass: string;
}

export interface NoaaXrayEndpointResponse {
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

let cachedNoaaResponse: NoaaXrayEndpointResponse | null = null;
let cachedNoaaAtMs = 0;
let inflightNoaaPromise: Promise<NoaaXrayEndpointResponse> | null = null;
let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;

function buildSeries(samples: ValidatedNoaaXraySample[], bucketMs = 5 * 60 * 1000): {
  series: NoaaXraySeriesPoint[];
  latest: NoaaXrayEndpointResponse['latestObservation'];
} {
  if (samples.length === 0) {
    return { series: [], latest: null };
  }

  // Pair exact 1-minute timestamps first to find the latest valid observation
  const exactMap = new Map<
    number,
    { satellite: number; longFlux: number | null; shortFlux: number | null }
  >();
  // Bucketed map for chart time-series (5-min max pooling preserves flare peaks)
  const bucketMap = new Map<
    number,
    { satellite: number; longFlux: number | null; shortFlux: number | null }
  >();

  for (const s of samples) {
    const ex = exactMap.get(s.timestampMs) ?? {
      satellite: s.satellite,
      longFlux: null,
      shortFlux: null,
    };
    if (s.energy === '0.1-0.8nm') {
      ex.longFlux = s.fluxWm2;
    } else {
      ex.shortFlux = s.fluxWm2;
    }
    ex.satellite = s.satellite;
    exactMap.set(s.timestampMs, ex);

    const bKey = Math.floor(s.timestampMs / bucketMs) * bucketMs;
    const bk = bucketMap.get(bKey) ?? {
      satellite: s.satellite,
      longFlux: null,
      shortFlux: null,
    };
    if (s.energy === '0.1-0.8nm') {
      bk.longFlux = bk.longFlux === null ? s.fluxWm2 : Math.max(bk.longFlux, s.fluxWm2);
    } else {
      bk.shortFlux = bk.shortFlux === null ? s.fluxWm2 : Math.max(bk.shortFlux, s.fluxWm2);
    }
    bk.satellite = s.satellite;
    bucketMap.set(bKey, bk);
  }

  const sortedExact = Array.from(exactMap.entries()).sort((a, b) => b[0] - a[0]);
  const latestPair = sortedExact.find(([, v]) => v.longFlux !== null) ?? sortedExact[0];

  const latest: NoaaXrayEndpointResponse['latestObservation'] = latestPair
    ? {
        timestamp: new Date(latestPair[0]).toISOString(),
        satellite: latestPair[1].satellite,
        longChannelFluxWm2: latestPair[1].longFlux,
        shortChannelFluxWm2: latestPair[1].shortFlux,
        hardnessRatio:
          latestPair[1].longFlux !== null && latestPair[1].shortFlux !== null
            ? Number((latestPair[1].shortFlux / latestPair[1].longFlux).toFixed(4))
            : null,
        flareClass: fluxToFlareClass(latestPair[1].longFlux),
      }
    : null;

  const series: NoaaXraySeriesPoint[] = Array.from(bucketMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([tsMs, v]) => ({
      timestamp: new Date(tsMs).toISOString(),
      timestampMs: tsMs,
      satellite: v.satellite,
      longChannelFluxWm2: v.longFlux,
      shortChannelFluxWm2: v.shortFlux,
      hardnessRatio:
        v.longFlux !== null && v.shortFlux !== null
          ? Number((v.shortFlux / v.longFlux).toFixed(4))
          : null,
      flareClass: fluxToFlareClass(v.longFlux),
    }));

  return { series, latest };
}

export async function getNoaaXrayTelemetry(
  forceRefresh = false
): Promise<NoaaXrayEndpointResponse> {
  const nowMs = Date.now();

  if (!forceRefresh && cachedNoaaResponse && nowMs - cachedNoaaAtMs < NOAA_CACHE_TTL_MS) {
    const latestMs = cachedNoaaResponse.latestObservation
      ? Date.parse(cachedNoaaResponse.latestObservation.timestamp)
      : null;
    return {
      ...cachedNoaaResponse,
      cacheAgeSeconds: Math.round((nowMs - cachedNoaaAtMs) / 1000),
      observationIsStale: isObservationStale(latestMs, STALE_OBSERVATION_THRESHOLD_MS, nowMs),
    };
  }

  if (inflightNoaaPromise) {
    return inflightNoaaPromise;
  }

  inflightNoaaPromise = (async () => {
    try {
      const result = await fetchJsonWithBackoff<unknown[]>(NOAA_XRAY_1D_URL, {
        timeoutMs: 9000,
        maxRetries: 2,
        baseDelayMs: 400,
      });

      if (!result.data || !Array.isArray(result.data)) {
        if (cachedNoaaResponse) {
          const latestMs = cachedNoaaResponse.latestObservation
            ? Date.parse(cachedNoaaResponse.latestObservation.timestamp)
            : null;
          return {
            ...cachedNoaaResponse,
            status: 'cached',
            cached: true,
            cacheAgeSeconds: Math.round((Date.now() - cachedNoaaAtMs) / 1000),
            observationIsStale: isObservationStale(
              latestMs,
              STALE_OBSERVATION_THRESHOLD_MS,
              Date.now()
            ),
            error: `Upstream NOAA fetch failed (${result.error}); serving cached observation from ${cachedNoaaResponse.lastSynchronizedAt}.`,
          };
        }

        return {
          source: {
            name: 'NOAA SWPC GOES Primary X-Ray Flux (1-Day)',
            endpoint: NOAA_XRAY_1D_URL,
            attribution: 'NOAA Space Weather Prediction Center (SWPC)',
          },
          status: 'unavailable',
          cached: false,
          cacheAgeSeconds: 0,
          lastSynchronizedAt: new Date(nowMs).toISOString(),
          observationIsStale: true,
          latestObservation: null,
          validation: {
            totalRawRecords: 0,
            validRecords: 0,
            rejectedRecords: 0,
          },
          series: [],
          error: result.error || 'Unable to reach NOAA GOES X-ray endpoint.',
        };
      }

      const validSamples: ValidatedNoaaXraySample[] = [];
      let rejectedRecords = 0;

      for (const row of result.data) {
        const validated = validateNoaaXrayRow(row);
        if (validated) {
          validSamples.push(validated);
        } else {
          rejectedRecords++;
        }
      }

      const { series, latest } = buildSeries(validSamples);
      const syncIso = new Date().toISOString();
      const latestMs = latest ? Date.parse(latest.timestamp) : null;

      const freshResponse: NoaaXrayEndpointResponse = {
        source: {
          name: 'NOAA SWPC GOES Primary X-Ray Flux (1-Day)',
          endpoint: NOAA_XRAY_1D_URL,
          attribution: 'NOAA Space Weather Prediction Center (SWPC)',
        },
        status: latest ? 'live' : 'unavailable',
        cached: false,
        cacheAgeSeconds: 0,
        lastSynchronizedAt: syncIso,
        observationIsStale: isObservationStale(latestMs, STALE_OBSERVATION_THRESHOLD_MS),
        latestObservation: latest,
        validation: {
          totalRawRecords: result.data.length,
          validRecords: validSamples.length,
          rejectedRecords,
        },
        series,
        error: latest ? null : 'NOAA response contained zero valid X-ray measurements.',
      };

      if (latest) {
        cachedNoaaResponse = freshResponse;
        cachedNoaaAtMs = Date.now();
      }

      return freshResponse;
    } finally {
      inflightNoaaPromise = null;
    }
  })();

  return inflightNoaaPromise;
}

export function startNoaaAutoRefresh(): void {
  if (autoRefreshTimer) return;
  autoRefreshTimer = setInterval(() => {
    void getNoaaXrayTelemetry(true).catch((err) => {
      console.warn('[NOAA Scheduler] Refresh failed:', err instanceof Error ? err.message : err);
    });
  }, NOAA_CACHE_TTL_MS);
  if (typeof autoRefreshTimer.unref === 'function') {
    autoRefreshTimer.unref();
  }
}
