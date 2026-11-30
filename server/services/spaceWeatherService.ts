import type {
  CmeEventRecord,
  GeomagneticStormRecord,
  KpSeriesPoint,
  MagnetometerPoint,
  PhysicalRegimeAssessment,
  ProtonSeriesPoint,
  SatelliteRiskContextItem,
  SectorImpactAssessment,
  ServiceJobFailure,
  SolarWindPoint,
  SourceStatus,
  SpaceWeatherEnvironmentResponse,
} from '../../src/types/solar.ts';
import {
  ensureIsoUtc,
  fetchJsonWithBackoff,
  parseValidTimestampMs,
} from '../utils/dataValidation.ts';
import { getSolarIntelligence } from '../solarService.ts';

const RTSW_WIND_URL = 'https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json';
const RTSW_MAG_URL = 'https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json';
const PLANETARY_KP_1M_URL = 'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json';
const PLANETARY_KP_3H_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
const GOES_MAG_1D_URL = 'https://services.swpc.noaa.gov/json/goes/primary/magnetometers-1-day.json';
const GOES_PROTON_1D_URL =
  'https://services.swpc.noaa.gov/json/goes/primary/integral-protons-1-day.json';
const NOAA_SCALES_URL = 'https://services.swpc.noaa.gov/products/noaa-scales.json';
const NASA_CME_URL = 'https://api.nasa.gov/DONKI/CME';
const NASA_GST_URL = 'https://api.nasa.gov/DONKI/GST';

const SW_CACHE_TTL_MS = 90 * 1000;
const NASA_DONKI_SUB_TTL_MS = 10 * 60 * 1000;

let cachedSwResponse: SpaceWeatherEnvironmentResponse | null = null;
let cachedSwAtMs = 0;
let inflightSwPromise: Promise<SpaceWeatherEnvironmentResponse> | null = null;
let swAutoRefreshTimer: ReturnType<typeof setInterval> | null = null;

interface DonkiSubCache<T> {
  fetchedAtMs: number;
  status: SourceStatus;
  records: T[];
  latencyMs: number | null;
}

let cmeCache: DonkiSubCache<CmeEventRecord> | null = null;
let gstCache: DonkiSubCache<GeomagneticStormRecord> | null = null;

export interface FeedHealthTelemetry {
  name: string;
  status: string;
  recordCount: number;
  lastUpdated: string | null;
  cacheAgeSeconds: number;
  latencyMs: number | null;
  detail: string;
}

const latestFeedLatencies = new Map<string, number>();
const recentFailures: ServiceJobFailure[] = [];

export function recordJobFailure(service: string, message: string): void {
  recentFailures.unshift({
    timestamp: new Date().toISOString(),
    service,
    message: message.slice(0, 240),
  });
  if (recentFailures.length > 25) {
    recentFailures.length = 25;
  }
}

export function getRecentJobFailures(): ServiceJobFailure[] {
  return [...recentFailures];
}

export function getLatestSpaceWeatherCache(): {
  data: SpaceWeatherEnvironmentResponse | null;
  latencies: Map<string, number>;
} {
  return {
    data: cachedSwResponse,
    latencies: latestFeedLatencies,
  };
}

function finiteOrNull(val: unknown, min = -1e12, max = 1e12): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return val;
}

function normalizeStatusLevel(
  scale: number
): 'Nominal' | 'Elevated' | 'High' | 'Severe' {
  if (scale >= 3) return 'Severe';
  if (scale === 2) return 'High';
  if (scale === 1) return 'Elevated';
  return 'Nominal';
}

async function fetchTimedJson<T>(
  key: string,
  url: string,
  options: { timeoutMs?: number; maxRetries?: number } = {}
) {
  const t0 = Date.now();
  const res = await fetchJsonWithBackoff<T>(url, options);
  latestFeedLatencies.set(key, Date.now() - t0);
  if (res.error) {
    recordJobFailure(key, res.error);
  }
  return { ...res, latencyMs: Date.now() - t0 };
}

async function fetchNasaCmes(): Promise<DonkiSubCache<CmeEventRecord>> {
  const nowMs = Date.now();
  if (cmeCache && nowMs - cmeCache.fetchedAtMs < NASA_DONKI_SUB_TTL_MS) {
    return cmeCache;
  }

  const endDate = new Date(nowMs).toISOString().slice(0, 10);
  const startDate = new Date(nowMs - 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const rawKey = process.env.NASA_API_KEY?.trim() || '';
  const apiKeyConfigured =
    rawKey.length > 0 && rawKey !== 'DEMO_KEY' && rawKey !== 'MY_NASA_API_KEY';
  const effectiveKey = apiKeyConfigured ? rawKey : 'DEMO_KEY';

  const url = `${NASA_CME_URL}?startDate=${startDate}&endDate=${endDate}&api_key=${encodeURIComponent(
    effectiveKey
  )}`;
  const res = await fetchTimedJson<unknown[]>('NASA DONKI CME', url, {
    timeoutMs: 7000,
    maxRetries: 0,
  });

  if (res.error === null && Array.isArray(res.data)) {
    const records: CmeEventRecord[] = res.data
      .map((raw): CmeEventRecord | null => {
        if (!raw || typeof raw !== 'object') return null;
        const r = raw as Record<string, unknown>;
        const startIso = ensureIsoUtc(r.startTime);
        if (!startIso) return null;
        const analyses = Array.isArray(r.cmeAnalyses) ? r.cmeAnalyses : [];
        const primaryAnalysis =
          (analyses.find(
            (a) => a && typeof a === 'object' && (a as Record<string, unknown>).isMostAccurate
          ) as Record<string, unknown> | undefined) ??
          (analyses[0] as Record<string, unknown> | undefined);

        const speedKms = finiteOrNull(primaryAnalysis?.speed, 0, 10000);
        const halfAngleDeg = finiteOrNull(primaryAnalysis?.halfAngle, 0, 180);
        const note = typeof r.note === 'string' && r.note.trim() ? r.note.trim() : null;
        const isWide = halfAngleDeg !== null && halfAngleDeg >= 45;
        const earthDirectedNote = isWide
          ? 'Wide angular width noted in catalog; verify coronagraph ENLIL guidance before assuming Earth impact.'
          : null;

        return {
          activityId:
            typeof r.activityID === 'string' ? r.activityID : `cme-${startIso}`,
          startTime: startIso,
          sourceLocation:
            typeof r.sourceLocation === 'string' && r.sourceLocation.trim()
              ? r.sourceLocation.trim()
              : null,
          activeRegionNum:
            typeof r.activeRegionNum === 'number' && Number.isFinite(r.activeRegionNum)
              ? r.activeRegionNum
              : null,
          note: note ? note.slice(0, 220) : null,
          speedKms,
          halfAngleDeg,
          type:
            typeof primaryAnalysis?.type === 'string' ? primaryAnalysis.type : null,
          earthDirectedNote,
          link:
            typeof r.link === 'string' && r.link.startsWith('http') ? r.link : null,
        };
      })
      .filter((x): x is CmeEventRecord => x !== null)
      .sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime));

    cmeCache = {
      fetchedAtMs: nowMs,
      latencyMs: res.latencyMs,
      records,
      status: {
        name: 'NASA DONKI CME',
        status: 'live',
        recordCount: records.length,
        lastUpdated: new Date(nowMs).toISOString(),
        detail: `Live NASA DONKI CME catalog (${records.length} CMEs in past 14d)`,
      },
    };
    return cmeCache;
  }

  if (cmeCache && cmeCache.status.status === 'live') {
    return {
      ...cmeCache,
      latencyMs: res.latencyMs,
      status: {
        ...cmeCache.status,
        status: 'cached',
        detail: `Cached NASA CME records (${res.error})`,
      },
    };
  }

  const isRateLimited = res.statusCode === 429;
  const fallback: DonkiSubCache<CmeEventRecord> = {
    fetchedAtMs: nowMs - (NASA_DONKI_SUB_TTL_MS - 3 * 60 * 1000),
    latencyMs: res.latencyMs,
    records: [],
    status: {
      name: 'NASA DONKI CME',
      status: 'unavailable',
      recordCount: 0,
      lastUpdated: null,
      detail: isRateLimited
        ? 'NASA DONKI CME rate limited (HTTP 429 on DEMO_KEY); CME catalog unavailable right now.'
        : `NASA DONKI CME unavailable (${res.error || 'upstream error'}).`,
    },
  };
  cmeCache = fallback;
  return fallback;
}

async function fetchNasaGsts(): Promise<DonkiSubCache<GeomagneticStormRecord>> {
  const nowMs = Date.now();
  if (gstCache && nowMs - gstCache.fetchedAtMs < NASA_DONKI_SUB_TTL_MS) {
    return gstCache;
  }

  const endDate = new Date(nowMs).toISOString().slice(0, 10);
  const startDate = new Date(nowMs - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const rawKey = process.env.NASA_API_KEY?.trim() || '';
  const apiKeyConfigured =
    rawKey.length > 0 && rawKey !== 'DEMO_KEY' && rawKey !== 'MY_NASA_API_KEY';
  const effectiveKey = apiKeyConfigured ? rawKey : 'DEMO_KEY';

  const url = `${NASA_GST_URL}?startDate=${startDate}&endDate=${endDate}&api_key=${encodeURIComponent(
    effectiveKey
  )}`;
  const res = await fetchTimedJson<unknown[]>('NASA DONKI GST', url, {
    timeoutMs: 7000,
    maxRetries: 0,
  });

  if (res.error === null && Array.isArray(res.data)) {
    const records: GeomagneticStormRecord[] = res.data
      .map((raw): GeomagneticStormRecord | null => {
        if (!raw || typeof raw !== 'object') return null;
        const r = raw as Record<string, unknown>;
        const startIso = ensureIsoUtc(r.startTime);
        if (!startIso) return null;
        const kpList = Array.isArray(r.allKpIndex) ? r.allKpIndex : [];
        let maxKp: number | null = null;
        for (const item of kpList) {
          if (item && typeof item === 'object') {
            const val = finiteOrNull((item as Record<string, unknown>).kpIndex, 0, 9.5);
            if (val !== null) {
              maxKp = maxKp === null ? val : Math.max(maxKp, val);
            }
          }
        }
        return {
          gstId: typeof r.gstID === 'string' ? r.gstID : `gst-${startIso}`,
          startTime: startIso,
          maxKp,
          link:
            typeof r.link === 'string' && r.link.startsWith('http') ? r.link : null,
        };
      })
      .filter((x): x is GeomagneticStormRecord => x !== null)
      .sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime));

    gstCache = {
      fetchedAtMs: nowMs,
      latencyMs: res.latencyMs,
      records,
      status: {
        name: 'NASA DONKI GST',
        status: 'live',
        recordCount: records.length,
        lastUpdated: new Date(nowMs).toISOString(),
        detail: `Live NASA DONKI Geomagnetic Storms (${records.length} in 30d)`,
      },
    };
    return gstCache;
  }

  const isRateLimited = res.statusCode === 429;
  const fallback: DonkiSubCache<GeomagneticStormRecord> = {
    fetchedAtMs: nowMs - (NASA_DONKI_SUB_TTL_MS - 3 * 60 * 1000),
    latencyMs: res.latencyMs,
    records: [],
    status: {
      name: 'NASA DONKI GST',
      status: 'unavailable',
      recordCount: 0,
      lastUpdated: null,
      detail: isRateLimited
        ? 'NASA DONKI GST rate limited (HTTP 429); relying on live NOAA Planetary Kp.'
        : `NASA DONKI GST unavailable (${res.error || 'upstream error'}).`,
    },
  };
  gstCache = fallback;
  return fallback;
}

export async function getSpaceWeatherEnvironment(
  forceRefresh = false
): Promise<SpaceWeatherEnvironmentResponse> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedSwResponse) {
    const ageMs = nowMs - cachedSwAtMs;
    if (ageMs < SW_CACHE_TTL_MS) {
      return {
        ...cachedSwResponse,
        cacheAgeSeconds: Math.round(ageMs / 1000),
      };
    }
    // Serve stale snapshot immediately while refreshing in the background
    if (!inflightSwPromise) {
      void getSpaceWeatherEnvironment(true).catch(() => undefined);
    }
    return {
      ...cachedSwResponse,
      cacheAgeSeconds: Math.round(ageMs / 1000),
      isStale: true,
    };
  }

  if (inflightSwPromise) {
    return inflightSwPromise;
  }

  inflightSwPromise = (async () => {
    try {
      const [
        windRes,
        magRes,
        kp1mRes,
        kp3hRes,
        goesMagRes,
        goesProtonRes,
        scalesRes,
        cmeSub,
        gstSub,
        solarIntel,
      ] = await Promise.all([
        fetchTimedJson<unknown[]>('NOAA RTSW Wind', RTSW_WIND_URL, {
          timeoutMs: 6500,
          maxRetries: 1,
        }),
        fetchTimedJson<unknown[]>('NOAA RTSW IMF', RTSW_MAG_URL, {
          timeoutMs: 6500,
          maxRetries: 1,
        }),
        fetchTimedJson<unknown[]>('NOAA Planetary Kp 1m', PLANETARY_KP_1M_URL, {
          timeoutMs: 6500,
          maxRetries: 1,
        }),
        fetchTimedJson<unknown[]>('NOAA Planetary Kp 3h', PLANETARY_KP_3H_URL, {
          timeoutMs: 6500,
          maxRetries: 1,
        }),
        fetchTimedJson<unknown[]>('NOAA GOES Magnetometer', GOES_MAG_1D_URL, {
          timeoutMs: 6500,
          maxRetries: 1,
        }),
        fetchTimedJson<unknown[]>('NOAA GOES Protons', GOES_PROTON_1D_URL, {
          timeoutMs: 6500,
          maxRetries: 1,
        }),
        fetchTimedJson<Record<string, unknown>>('NOAA Scales', NOAA_SCALES_URL, {
          timeoutMs: 6000,
          maxRetries: 1,
        }),
        fetchNasaCmes(),
        fetchNasaGsts(),
        getSolarIntelligence(false).catch(() => null),
      ]);

      // 1. Parse L1 Solar Wind & IMF (bucketed to 5-minute intervals over last ~24h for charts)
      const windBucket = new Map<
        number,
        {
          source: string;
          speed: number | null;
          density: number | null;
          temp: number | null;
        }
      >();
      let latestWind: {
        timestamp: string;
        source: string;
        speed: number | null;
        density: number | null;
      } | null = null;

      if (Array.isArray(windRes.data)) {
        const activeRows = windRes.data.filter(
          (r) =>
            r &&
            typeof r === 'object' &&
            ((r as Record<string, unknown>).active === true ||
              (r as Record<string, unknown>).active === undefined)
        );
        const rows = activeRows.length > 0 ? activeRows : windRes.data;
        for (const raw of rows) {
          if (!raw || typeof raw !== 'object') continue;
          const r = raw as Record<string, unknown>;
          const tsMs = parseValidTimestampMs(r.time_tag);
          if (tsMs === null) continue;
          const speed = finiteOrNull(r.proton_speed, 100, 3500);
          const density = finiteOrNull(r.proton_density, 0, 500);
          const temp = finiteOrNull(r.proton_temperature, 0, 1e8);
          const src = typeof r.source === 'string' && r.source ? r.source : 'DSCOVR/ACE';
          if (speed !== null || density !== null) {
            latestWind = {
              timestamp: new Date(tsMs).toISOString(),
              source: src,
              speed,
              density,
            };
          }
          const bKey = Math.floor(tsMs / (5 * 60 * 1000)) * (5 * 60 * 1000);
          windBucket.set(bKey, { source: src, speed, density, temp });
        }
      }

      const magBucket = new Map<number, { bt: number | null; bz: number | null }>();
      let latestMag: {
        timestamp: string;
        source: string;
        bt: number | null;
        bz: number | null;
      } | null = null;

      if (Array.isArray(magRes.data)) {
        const activeRows = magRes.data.filter(
          (r) =>
            r &&
            typeof r === 'object' &&
            ((r as Record<string, unknown>).active === true ||
              (r as Record<string, unknown>).active === undefined)
        );
        const rows = activeRows.length > 0 ? activeRows : magRes.data;
        for (const raw of rows) {
          if (!raw || typeof raw !== 'object') continue;
          const r = raw as Record<string, unknown>;
          const tsMs = parseValidTimestampMs(r.time_tag);
          if (tsMs === null) continue;
          const bt = finiteOrNull(r.bt, 0, 200);
          const bz = finiteOrNull(r.bz_gsm, -150, 150);
          const src = typeof r.source === 'string' && r.source ? r.source : 'DSCOVR/ACE';
          if (bt !== null || bz !== null) {
            latestMag = {
              timestamp: new Date(tsMs).toISOString(),
              source: src,
              bt,
              bz,
            };
          }
          const bKey = Math.floor(tsMs / (5 * 60 * 1000)) * (5 * 60 * 1000);
          magBucket.set(bKey, { bt, bz });
        }
      }

      const combinedTimestamps = Array.from(
        new Set([...windBucket.keys(), ...magBucket.keys()])
      )
        .sort((a, b) => a - b)
        .slice(-96);

      const solarWindSeries: SolarWindPoint[] = combinedTimestamps.map((tsMs) => {
        const w = windBucket.get(tsMs);
        const m = magBucket.get(tsMs);
        return {
          timestamp: new Date(tsMs).toISOString(),
          timestampMs: tsMs,
          source: w?.source ?? 'L1 Monitor',
          protonSpeedKms: w?.speed ?? null,
          protonDensityCm3: w?.density ?? null,
          protonTempK: w?.temp ?? null,
          imfBtNt: m?.bt ?? null,
          imfBzGsmNt: m?.bz ?? null,
        };
      });

      // 2. Parse Planetary Kp 1m + 3h
      const kpSeries: KpSeriesPoint[] = [];
      let latestKp: { timestamp: string; kp: number } | null = null;

      if (Array.isArray(kp3hRes.data)) {
        for (const raw of kp3hRes.data) {
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            const r = raw as Record<string, unknown>;
            const tsMs = parseValidTimestampMs(r.time_tag);
            const kpVal = finiteOrNull(
              typeof r.Kp === 'string' ? parseFloat(r.Kp) : r.Kp,
              0,
              9.5
            );
            const aVal = finiteOrNull(
              typeof r.a_running === 'string' ? parseFloat(r.a_running) : r.a_running,
              0,
              500
            );
            if (tsMs !== null && kpVal !== null) {
              kpSeries.push({
                timestamp: new Date(tsMs).toISOString(),
                timestampMs: tsMs,
                kpIndex: kpVal,
                estimatedKp: null,
                aRunning: aVal,
              });
            }
          }
        }
      }

      if (Array.isArray(kp1mRes.data)) {
        for (const raw of kp1mRes.data) {
          if (!raw || typeof raw !== 'object') continue;
          const r = raw as Record<string, unknown>;
          const tsMs = parseValidTimestampMs(r.time_tag);
          const kpVal = finiteOrNull(r.kp_index ?? r.estimated_kp, 0, 9.5);
          if (tsMs !== null && kpVal !== null) {
            latestKp = { timestamp: new Date(tsMs).toISOString(), kp: kpVal };
          }
        }
      }
      if (!latestKp && kpSeries.length > 0) {
        const tail = kpSeries[kpSeries.length - 1];
        latestKp = { timestamp: tail.timestamp, kp: tail.kpIndex };
      }

      // 3. Parse GOES Magnetometer (1-day, downsampled to ~10m buckets)
      const goesMagBucket = new Map<number, MagnetometerPoint>();
      let latestGoesMag: MagnetometerPoint | null = null;
      if (Array.isArray(goesMagRes.data)) {
        for (const raw of goesMagRes.data) {
          if (!raw || typeof raw !== 'object') continue;
          const r = raw as Record<string, unknown>;
          const tsMs = parseValidTimestampMs(r.time_tag);
          if (tsMs === null) continue;
          const sat = finiteOrNull(r.satellite, 1, 99) ?? 18;
          const hp = finiteOrNull(r.Hp, -500, 1000);
          const he = finiteOrNull(r.He, -500, 1000);
          const hn = finiteOrNull(r.Hn, -500, 1000);
          const total = finiteOrNull(r.total, 0, 1000);
          const pt: MagnetometerPoint = {
            timestamp: new Date(tsMs).toISOString(),
            timestampMs: tsMs,
            satellite: sat,
            hpNt: hp,
            heNt: he,
            hnNt: hn,
            totalNt: total,
          };
          latestGoesMag = pt;
          const bKey = Math.floor(tsMs / (10 * 60 * 1000)) * (10 * 60 * 1000);
          goesMagBucket.set(bKey, pt);
        }
      }
      const magnetometerSeries = Array.from(goesMagBucket.values())
        .sort((a, b) => a.timestampMs - b.timestampMs)
        .slice(-144);

      // 4. Parse GOES Integral Protons (>=10 MeV and >=100 MeV)
      const protonBucket = new Map<number, ProtonSeriesPoint>();
      let latestProton10: { ts: string; val: number } | null = null;
      let latestProton100: { ts: string; val: number } | null = null;

      if (Array.isArray(goesProtonRes.data)) {
        for (const raw of goesProtonRes.data) {
          if (!raw || typeof raw !== 'object') continue;
          const r = raw as Record<string, unknown>;
          const tsMs = parseValidTimestampMs(r.time_tag);
          const flux = finiteOrNull(r.flux, 0, 1e8);
          const energy = typeof r.energy === 'string' ? r.energy.trim() : '';
          if (tsMs === null || flux === null) continue;
          const sat = finiteOrNull(r.satellite, 1, 99) ?? 18;
          const bKey = Math.floor(tsMs / (10 * 60 * 1000)) * (10 * 60 * 1000);
          const entry = protonBucket.get(bKey) ?? {
            timestamp: new Date(bKey).toISOString(),
            timestampMs: bKey,
            satellite: sat,
            flux10MeV: null,
            flux100MeV: null,
          };

          if (energy === '>=10 MeV') {
            entry.flux10MeV = entry.flux10MeV === null ? flux : Math.max(entry.flux10MeV, flux);
            latestProton10 = { ts: new Date(tsMs).toISOString(), val: flux };
          } else if (energy === '>=100 MeV') {
            entry.flux100MeV =
              entry.flux100MeV === null ? flux : Math.max(entry.flux100MeV, flux);
            latestProton100 = { ts: new Date(tsMs).toISOString(), val: flux };
          }
          protonBucket.set(bKey, entry);
        }
      }
      const protonSeries = Array.from(protonBucket.values())
        .sort((a, b) => a.timestampMs - b.timestampMs)
        .slice(-144);

      // 5. Official NOAA R / S / G Scales
      const s0 = (scalesRes.data?.['0'] ?? {}) as Record<string, Record<string, unknown>>;
      const rScaleCurrent = Number(s0?.R?.Scale ?? 0);
      const rScaleText = String(s0?.R?.Text ?? 'none');
      const sScaleCurrent = Number(s0?.S?.Scale ?? 0);
      const sScaleText = String(s0?.S?.Text ?? 'none');
      const gScaleCurrent = Number(s0?.G?.Scale ?? 0);
      const gScaleText = String(s0?.G?.Text ?? 'none');

      // 6. Build the 4 Scientific Physical Regimes (explicitly separating flares vs particles vs CMEs vs storms)
      const currentFlareClass = solarIntel?.currentFlux.flareClass ?? 'Unknown';
      const currentLongFlux = solarIntel?.currentFlux.longFluxWm2 ?? null;
      const xrayTime = solarIntel?.currentFlux.timeTag ?? null;
      const probMPlusPct = solarIntel
        ? Number((solarIntel.prediction.predictedProbability24h * 100).toFixed(1))
        : null;

      const physicalRegimes: PhysicalRegimeAssessment[] = [
        {
          id: 'xray_r_scale',
          title: 'Flare Electromagnetic Radiation (R-Scale)',
          scaleLabel: `NOAA R${rScaleCurrent} (${rScaleText})`,
          statusLevel: normalizeStatusLevel(rScaleCurrent),
          primaryMetric:
            currentLongFlux !== null
              ? `${currentFlareClass} · ${currentLongFlux.toExponential(2)} W/m²`
              : 'Unavailable',
          secondaryMetric:
            probMPlusPct !== null
              ? `AI 24h P(M+): ${probMPlusPct}%`
              : 'Model standby',
          sourceName: 'NOAA SWPC GOES Primary X-Ray',
          observedAt: xrayTime,
          explanation:
            'Soft X-ray and extreme ultraviolet (EUV) photons travel at light speed (~8.3 min), ionizing the sunlit D-region ionosphere without causing geomagnetic storms by themselves.',
          limitations:
            'X-ray peak irradiance reflects instantaneous photon absorption; it does not verify whether a coronal mass ejection escaped toward Earth.',
        },
        {
          id: 'proton_s_scale',
          title: 'Solar Energetic Particle Radiation (S-Scale)',
          scaleLabel: `NOAA S${sScaleCurrent} (${sScaleText})`,
          statusLevel: latestProton10 ? normalizeStatusLevel(sScaleCurrent) : 'Unavailable',
          primaryMetric: latestProton10
            ? `>=10 MeV: ${latestProton10.val.toFixed(2)} pfu`
            : 'Unavailable',
          secondaryMetric: latestProton100
            ? `>=100 MeV: ${latestProton100.val.toFixed(3)} pfu`
            : '>=100 MeV unavailable',
          sourceName: 'NOAA GOES Integral Protons',
          observedAt: latestProton10?.ts ?? null,
          explanation:
            'High-energy solar protons arrive in minutes to hours after major eruptions or shock fronts, driving polar cap absorption (PCA) and satellite single-event upsets.',
          limitations:
            'NOAA S1 threshold requires >=10 MeV flux >= 10 pfu; most C-class and confined M-class flares produce negligible proton enhancements.',
        },
        {
          id: 'cme_transient',
          title: 'Coronal Mass Ejection (CME) Transients',
          scaleLabel:
            cmeSub.status.status === 'live' || cmeSub.status.status === 'cached'
              ? `${cmeSub.records.length} CMEs (14d)`
              : 'Catalog Limited',
          statusLevel:
            cmeSub.records.length > 0 && cmeSub.records[0].speedKms && cmeSub.records[0].speedKms >= 900
              ? 'Elevated'
              : cmeSub.status.status === 'unavailable'
                ? 'Unavailable'
                : 'Nominal',
          primaryMetric:
            cmeSub.records.length > 0
              ? `Latest: ${cmeSub.records[0].startTime.slice(0, 16).replace('T', ' ')} UTC`
              : cmeSub.status.status === 'unavailable'
                ? 'Feed rate-limited / unavailable'
                : '0 CMEs logged (14d)',
          secondaryMetric:
            cmeSub.records[0]?.speedKms !== null && cmeSub.records[0]?.speedKms !== undefined
              ? `Speed: ${cmeSub.records[0].speedKms} km/s`
              : 'No speed estimate verified',
          sourceName: 'NASA CCMC DONKI CME',
          observedAt: cmeSub.records[0]?.startTime ?? cmeSub.status.lastUpdated,
          explanation:
            'CMEs are magnetized plasma clouds taking 15 to 72+ hours to cross 1 AU. Only Earth-directed CMEs that reach L1 with sustained southward magnetic fields drive geomagnetic storms.',
          limitations:
            'Without real-time coronagraph trajectory fitting (WSA-ENLIL cone runs), arrival times and shock strengths cannot be forecasted from flare class alone.',
        },
        {
          id: 'solar_wind_g_scale',
          title: 'Solar Wind & Geomagnetic Coupling (G-Scale / Kp)',
          scaleLabel: `NOAA G${gScaleCurrent} (${gScaleText})`,
          statusLevel:
            latestKp || latestWind
              ? normalizeStatusLevel(
                  Math.max(gScaleCurrent, latestKp && latestKp.kp >= 5 ? 1 : 0)
                )
              : 'Unavailable',
          primaryMetric: latestKp
            ? `Kp ${latestKp.kp.toFixed(2)} · Wind ${
                latestWind?.speed !== null && latestWind?.speed !== undefined
                  ? `${Math.round(latestWind.speed)} km/s`
                  : 'N/A'
              }`
            : 'Unavailable',
          secondaryMetric:
            latestMag?.bz !== null && latestMag?.bz !== undefined
              ? `IMF Bt ${latestMag.bt?.toFixed(1) ?? 'N/A'} nT · Bz ${latestMag.bz.toFixed(1)} nT`
              : 'IMF N/A',
          sourceName: `NOAA SWPC RTSW (${latestWind?.source ?? 'DSCOVR/ACE'}) & Kp`,
          observedAt: latestKp?.timestamp ?? latestWind?.timestamp ?? null,
          explanation:
            'Measured ~1.5 million km upstream at L1 (~30–60 min warning to Earth). Sustained negative IMF Bz (southward) unlocks magnetic reconnection into Earth’s magnetosphere.',
          limitations:
            'L1 monitors detect plasma arriving in minutes, not 24 hours ahead; quiet-to-moderate solar wind does not elevate storm risk even during C-class flare activity.',
        },
      ];

      // 7. Build 5 Critical Infrastructure Sector Impact Assessments
      const kpVal = latestKp?.kp ?? null;
      const bzVal = latestMag?.bz ?? null;
      const speedVal = latestWind?.speed ?? null;
      const p10Val = latestProton10?.val ?? null;

      const sectorImpacts: SectorImpactAssessment[] = [
        {
          id: 'hf_radio',
          sector: 'HF Radio & Aviation Polar Comms',
          riskTier:
            rScaleCurrent >= 3 || sScaleCurrent >= 2
              ? 'Severe'
              : rScaleCurrent >= 1 || sScaleCurrent >= 1
                ? 'High'
                : probMPlusPct !== null && probMPlusPct >= 35
                  ? 'Moderate'
                  : 'Low',
          primaryDrivers: ['GOES 0.1–0.8 nm X-Ray Flux', 'GOES >=10 MeV Protons', 'NOAA R & S Scales'],
          observedEvidence: `Observed GOES flux ${currentFlareClass} (NOAA R${rScaleCurrent}); >=10 MeV protons ${
            p10Val !== null ? `${p10Val.toFixed(2)} pfu` : 'unavailable'
          } (S${sScaleCurrent}).`,
          operationalGuidance:
            rScaleCurrent >= 1 || sScaleCurrent >= 1
              ? 'D-layer absorption active or elevated on sunlit/polar routes. Prepare multi-frequency HF switching and SATCOM fallback.'
              : 'HF propagation conditions currently nominal. Monitor rapid GOES short-channel flux increases if active regions erupt.',
          sourceAttribution: 'NOAA SWPC GOES X-Ray + Protons + NOAA Scales',
          observedAt: xrayTime,
          confidence: currentLongFlux !== null ? 'High (Observed)' : 'Limited (Feed Partial)',
          limitationNote:
            'Forecast probability applies to 24h M1.0+ flare occurrence (not pinpointing exact blackout minutes ahead).',
        },
        {
          id: 'gps_gnss',
          sector: 'GPS / GNSS Navigation & Timing',
          riskTier:
            gScaleCurrent >= 3 || (kpVal !== null && kpVal >= 7)
              ? 'Severe'
              : gScaleCurrent >= 1 || (kpVal !== null && kpVal >= 5)
                ? 'High'
                : bzVal !== null && bzVal <= -7
                  ? 'Moderate'
                  : 'Low',
          primaryDrivers: ['Planetary Kp Index', 'IMF Bz_gsm Coupling', 'Ionospheric TEC Scintillation Proxy'],
          observedEvidence: `Planetary Kp is ${kpVal !== null ? kpVal.toFixed(2) : 'N/A'} (NOAA G${gScaleCurrent}); IMF Bz is ${
            bzVal !== null ? `${bzVal.toFixed(1)} nT` : 'N/A'
          }.`,
          operationalGuidance:
            kpVal !== null && kpVal >= 5
              ? 'Geomagnetic storming elevates phase/amplitude scintillation in high and equatorial latitudes. Verify multi-constellation RTK lock.'
              : 'Low ionospheric storm scintillation currently observed. Standard dual-frequency carrier tracking nominal.',
          sourceAttribution: 'NOAA SWPC Planetary Kp + DSCOVR/ACE RTSW IMF',
          observedAt: latestKp?.timestamp ?? latestMag?.timestamp ?? null,
          confidence: kpVal !== null ? 'High (Observed)' : 'Limited (Feed Partial)',
          limitationNote:
            'Planetary Kp is a 3-hour global index; localized equatorial plasma bubble scintillation cannot be resolved without regional GNSS receivers.',
        },
        {
          id: 'satellites',
          sector: 'Satellite Operations & Orbital Drag',
          riskTier:
            sScaleCurrent >= 2 || gScaleCurrent >= 2 || (kpVal !== null && kpVal >= 6)
              ? 'High'
              : probMPlusPct !== null && probMPlusPct >= 35 || (kpVal !== null && kpVal >= 4) || (speedVal !== null && speedVal >= 600)
                ? 'Moderate'
                : 'Low',
          primaryDrivers: ['GOES >=10 MeV Protons', 'Planetary Kp / Thermospheric Heating', 'GOES Magnetometer Hp'],
          observedEvidence: `Kp ${kpVal !== null ? kpVal.toFixed(2) : 'N/A'}, Solar Wind ${
            speedVal !== null ? `${Math.round(speedVal)} km/s` : 'N/A'
          }, GOES Hp ${
            latestGoesMag?.hpNt !== null && latestGoesMag?.hpNt !== undefined
              ? `${latestGoesMag.hpNt.toFixed(1)} nT`
              : 'N/A'
          }.`,
          operationalGuidance:
            kpVal !== null && kpVal >= 5
              ? 'Elevated thermospheric heating increases LEO orbital drag; audit GEO surface charging during eclipse entry.'
              : 'Drag and GEO charging regime within typical background envelope. Continue routine ephemeris monitoring.',
          sourceAttribution: 'NOAA GOES Magnetometer & Protons + SWPC Kp/RTSW',
          observedAt: latestGoesMag?.timestamp ?? latestKp?.timestamp ?? null,
          confidence: 'Moderate (Model + Observed)',
          limitationNote:
            'Contextual space-weather telemetry only; does NOT compute individual satellite conjunctions or orbital decay trajectories.',
        },
        {
          id: 'power_grid',
          sector: 'Power Grid & Ground Infrastructure (GIC)',
          riskTier:
            gScaleCurrent >= 3 || (kpVal !== null && kpVal >= 7)
              ? 'Severe'
              : gScaleCurrent >= 1 || (kpVal !== null && kpVal >= 5)
                ? 'High'
                : speedVal !== null && speedVal >= 650 && bzVal !== null && bzVal < -5
                  ? 'Moderate'
                  : 'Low',
          primaryDrivers: ['Geomagnetic Storm Scale (G)', 'IMF Bz Southward Reconnection', 'Solar Wind Speed'],
          observedEvidence: `Observed G${gScaleCurrent} storm scale (Kp ${kpVal !== null ? kpVal.toFixed(2) : 'N/A'}), solar wind ${
            speedVal !== null ? `${Math.round(speedVal)} km/s` : 'N/A'
          }, IMF Bz ${bzVal !== null ? `${bzVal.toFixed(1)} nT` : 'N/A'}.`,
          operationalGuidance:
            kpVal !== null && kpVal >= 5
              ? 'High-latitude transmission utilities should monitor transformer reactive power reserves and dB/dt sensors.'
              : 'Negligible geomagnetically induced current (GIC) threat under current quiet geomagnetic field conditions.',
          sourceAttribution: 'NOAA SWPC Planetary Kp + RTSW L1 Plasma/IMF',
          observedAt: latestKp?.timestamp ?? latestWind?.timestamp ?? null,
          confidence: kpVal !== null ? 'High (Observed)' : 'Limited (Feed Partial)',
          limitationNote:
            'Solar X-ray flares alone do NOT trigger GICs; GIC risk requires CME shock arrival or fast solar wind coupling driving dB/dt.',
        },
        {
          id: 'radiation_avionics',
          sector: 'Space Radiation & Spacecraft Electronics',
          riskTier:
            sScaleCurrent >= 3 || (p10Val !== null && p10Val >= 100)
              ? 'Severe'
              : sScaleCurrent >= 1 || (p10Val !== null && p10Val >= 10)
                ? 'High'
                : latestProton100 && latestProton100.val >= 0.5
                  ? 'Moderate'
                  : 'Low',
          primaryDrivers: ['GOES >=10 MeV Proton Flux', 'GOES >=100 MeV Penetrating Protons', 'NOAA S-Scale'],
          observedEvidence: `Observed >=10 MeV flux: ${
            p10Val !== null ? `${p10Val.toFixed(2)} pfu` : 'N/A'
          }; >=100 MeV flux: ${
            latestProton100 ? `${latestProton100.val.toFixed(3)} pfu` : 'N/A'
          } (NOAA S${sScaleCurrent}).`,
          operationalGuidance:
            sScaleCurrent >= 1
              ? 'Active solar radiation storm: enable memory EDAC scrubbing, defer critical thruster burns or polar aviation high-altitude routes as required.'
              : 'Solar particle flux near background quiet levels; nominal single-event upset background rate.',
          sourceAttribution: 'NOAA SWPC GOES Integral Protons',
          observedAt: latestProton10?.ts ?? null,
          confidence: latestProton10 ? 'High (Observed)' : 'Limited (Feed Partial)',
          limitationNote:
            'GOES sensors sit in geosynchronous orbit; trapped inner Van Allen belt dosing in LEO South Atlantic Anomaly differs locally.',
        },
      ];

      // 8. Satellite Risk Context Items
      const satelliteItems: SatelliteRiskContextItem[] = [
        {
          id: 'leo_drag',
          regime: 'Thermospheric Expansion & Orbital Drag',
          orbitScope: 'LEO (<2,000 km)',
          riskTier: kpVal !== null && kpVal >= 6 ? 'High' : kpVal !== null && kpVal >= 4 ? 'Moderate' : 'Low',
          metricSummary: `Kp ${kpVal !== null ? kpVal.toFixed(2) : 'N/A'} · AI 24h P(M+): ${
            probMPlusPct !== null ? `${probMPlusPct}%` : 'N/A'
          }`,
          explanation:
            'Solar EUV/X-ray irradiance and geomagnetic Joule heating expand the upper thermosphere, increasing atmospheric density and drag uncertainty for LEO constellations.',
          sourceTimestamp: latestKp?.timestamp ?? xrayTime,
        },
        {
          id: 'geo_magnetosphere',
          regime: 'Magnetopause Compression & GEO Charging',
          orbitScope: 'GEO (~35,786 km)',
          riskTier:
            latestGoesMag?.hpNt !== null && latestGoesMag?.hpNt !== undefined && latestGoesMag.hpNt < 20
              ? 'High'
              : bzVal !== null && bzVal <= -7
                ? 'Moderate'
                : 'Low',
          metricSummary: `GOES Hp: ${
            latestGoesMag?.hpNt !== null && latestGoesMag?.hpNt !== undefined
              ? `${latestGoesMag.hpNt.toFixed(1)} nT`
              : 'N/A'
          } · IMF Bz: ${bzVal !== null ? `${bzVal.toFixed(1)} nT` : 'N/A'}`,
          explanation:
            'Strong solar wind dynamic pressure and southward IMF Bz compress dayside magnetic field Hp (negative shifts warn magnetopause may cross inside GEO orbit).',
          sourceTimestamp: latestGoesMag?.timestamp ?? latestMag?.timestamp ?? null,
        },
        {
          id: 'proton_seu',
          regime: 'Single-Event Upsets (SEU) & Solar Cell Degradation',
          orbitScope: 'Polar Orbits',
          riskTier:
            sScaleCurrent >= 2
              ? 'Severe'
              : sScaleCurrent >= 1
                ? 'High'
                : 'Low',
          metricSummary: `>=10 MeV: ${p10Val !== null ? `${p10Val.toFixed(2)} pfu` : 'N/A'} · >=100 MeV: ${
            latestProton100 ? `${latestProton100.val.toFixed(3)} pfu` : 'N/A'
          }`,
          explanation:
            'Solar energetic protons bypass Earth’s dipole shielding across polar cap latitudes, creating memory bit-flips and sensor noise in star trackers and imagers.',
          sourceTimestamp: latestProton10?.ts ?? null,
        },
        {
          id: 'gnss_phase',
          regime: 'GNSS L-Band Ionospheric Scintillation Context',
          orbitScope: 'MEO / GNSS',
          riskTier: kpVal !== null && kpVal >= 5 ? 'High' : 'Low',
          metricSummary: `NOAA G${gScaleCurrent} (${gScaleText}) · Wind ${
            speedVal !== null ? `${Math.round(speedVal)} km/s` : 'N/A'
          }`,
          explanation:
            'Storm-time electron density irregularities disturb cross-link and ground-to-MEO L-band phase coherence across auroral and equatorial arcs.',
          sourceTimestamp: latestKp?.timestamp ?? latestWind?.timestamp ?? null,
        },
      ];

      const response: SpaceWeatherEnvironmentResponse = {
        fetchedAt: new Date(nowMs).toISOString(),
        cacheAgeSeconds: 0,
        isStale: false,
        sources: {
          rtswWind: {
            name: 'NOAA RTSW L1 Solar Wind',
            status: windRes.data ? 'live' : 'unavailable',
            recordCount: Array.isArray(windRes.data) ? windRes.data.length : 0,
            lastUpdated: latestWind?.timestamp ?? null,
            detail: windRes.data
              ? `${latestWind?.source ?? 'L1'} plasma wind stream`
              : `Error: ${windRes.error}`,
          },
          rtswMag: {
            name: 'NOAA RTSW L1 IMF Mag',
            status: magRes.data ? 'live' : 'unavailable',
            recordCount: Array.isArray(magRes.data) ? magRes.data.length : 0,
            lastUpdated: latestMag?.timestamp ?? null,
            detail: magRes.data
              ? `${latestMag?.source ?? 'L1'} IMF Bt/Bz`
              : `Error: ${magRes.error}`,
          },
          planetaryKp: {
            name: 'NOAA Planetary Kp Index',
            status: kp1mRes.data || kp3hRes.data ? 'live' : 'unavailable',
            recordCount: kpSeries.length,
            lastUpdated: latestKp?.timestamp ?? null,
            detail: kpSeries.length > 0 ? `${kpSeries.length} 3-hour synoptic Kp points` : `Error: ${kp3hRes.error}`,
          },
          goesMagnetometer: {
            name: 'NOAA GOES Magnetometer (1d)',
            status: goesMagRes.data ? 'live' : 'unavailable',
            recordCount: magnetometerSeries.length,
            lastUpdated: latestGoesMag?.timestamp ?? null,
            detail: goesMagRes.data ? `GOES-${latestGoesMag?.satellite ?? 18} Hp/He/Hn` : `Error: ${goesMagRes.error}`,
          },
          goesProtons: {
            name: 'NOAA GOES Integral Protons',
            status: goesProtonRes.data ? 'live' : 'unavailable',
            recordCount: protonSeries.length,
            lastUpdated: latestProton10?.ts ?? null,
            detail: goesProtonRes.data ? '>=10 & >=100 MeV particle channels' : `Error: ${goesProtonRes.error}`,
          },
          noaaScales: {
            name: 'NOAA SWPC R/S/G Scales',
            status: scalesRes.data ? 'live' : 'unavailable',
            recordCount: scalesRes.data ? 1 : 0,
            lastUpdated: new Date(nowMs).toISOString(),
            detail: `R${rScaleCurrent} · S${sScaleCurrent} · G${gScaleCurrent}`,
          },
          nasaCme: cmeSub.status,
          nasaGst: gstSub.status,
        },
        current: {
          l1Source: latestWind?.source ?? latestMag?.source ?? null,
          l1Timestamp: latestWind?.timestamp ?? latestMag?.timestamp ?? null,
          protonSpeedKms: latestWind?.speed ?? null,
          protonDensityCm3: latestWind?.density ?? null,
          imfBtNt: latestMag?.bt ?? null,
          imfBzGsmNt: latestMag?.bz ?? null,
          kpIndex: latestKp?.kp ?? null,
          kpTimestamp: latestKp?.timestamp ?? null,
          rScaleCurrent,
          rScaleText,
          sScaleCurrent,
          sScaleText,
          gScaleCurrent,
          gScaleText,
          goesMagHpNt: latestGoesMag?.hpNt ?? null,
          goesMagTotalNt: latestGoesMag?.totalNt ?? null,
          goesMagTimestamp: latestGoesMag?.timestamp ?? null,
          proton10MeV: latestProton10?.val ?? null,
          proton100MeV: latestProton100?.val ?? null,
          protonTimestamp: latestProton10?.ts ?? null,
        },
        solarWindSeries,
        kpSeries,
        magnetometerSeries,
        protonSeries,
        recentCmes: cmeSub.records.slice(0, 15),
        recentGeomagneticStorms: gstSub.records.slice(0, 10),
        physicalRegimes,
        sectorImpacts,
        satelliteContext: {
          disclaimer:
            'Contextual space-weather risk indicators summarize ambient radiation, geomagnetic compression, and thermospheric drag environments from NOAA SWPC & NASA DONKI. They do NOT predict individual satellite orbits, conjunctions, or physical collisions.',
          items: satelliteItems,
        },
      };

      cachedSwResponse = response;
      cachedSwAtMs = Date.now();
      return response;
    } finally {
      inflightSwPromise = null;
    }
  })();

  return inflightSwPromise;
}

export function startSpaceWeatherAutoRefresh(): void {
  if (swAutoRefreshTimer) return;
  void getSpaceWeatherEnvironment(false).catch((err) => {
    recordJobFailure(
      'SpaceWeatherScheduler',
      err instanceof Error ? err.message : String(err)
    );
  });
  swAutoRefreshTimer = setInterval(() => {
    void getSpaceWeatherEnvironment(true).catch((err) => {
      recordJobFailure(
        'SpaceWeatherScheduler',
        err instanceof Error ? err.message : String(err)
      );
    });
  }, 3 * 60 * 1000);
  if (typeof swAutoRefreshTimer.unref === 'function') {
    swAutoRefreshTimer.unref();
  }
}
