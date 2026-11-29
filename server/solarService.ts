import type {
  CurrentFluxSnapshot,
  DailyFlareActivity,
  LivePredictionState,
  ModelEvaluationSummary,
  SolarFlareEvent,
  SolarRegionSummary,
  SolarTelemetryResponse,
  SourceStatus,
  XrayFluxPoint,
} from '../src/types/solar.ts';
import { scoreWithSavedModel } from './ml/modelService.ts';
import { isObservationStale, parseValidTimestampMs } from './utils/dataValidation.ts';

function buildDailyActivitySeries(flares: SolarFlareEvent[], nowMs: number): DailyFlareActivity[] {
  const DAY_MS = 24 * 3600 * 1000;
  const map = new Map<string, DailyFlareActivity>();
  for (let d = 30; d >= 0; d--) {
    const dateStr = new Date(nowMs - d * DAY_MS).toISOString().slice(0, 10);
    map.set(dateStr, { date: dateStr, bCount: 0, cCount: 0, mCount: 0, xCount: 0, maxFluxWm2: 0 });
  }
  for (const f of flares) {
    const dateStr = f.beginTime.slice(0, 10);
    const bucket = map.get(dateStr);
    if (!bucket) continue;
    if (f.classLetter === 'B') bucket.bCount++;
    else if (f.classLetter === 'C') bucket.cCount++;
    else if (f.classLetter === 'M') bucket.mCount++;
    else if (f.classLetter === 'X') bucket.xCount++;
    if (f.peakFluxWm2 > bucket.maxFluxWm2) bucket.maxFluxWm2 = f.peakFluxWm2;
  }
  return Array.from(map.values());
}

interface NoaaXrayRow {
  time_tag: string;
  satellite: number;
  flux: number;
  energy: string;
}

interface NoaaFlare7dRow {
  time_tag: string;
  begin_time: string;
  max_time: string;
  end_time: string;
  max_class: string;
  max_xrlong: number;
  current_int_xrlong?: number;
  satellite?: number;
}

interface NoaaFlareLatestRow {
  time_tag: string;
  satellite: number;
  current_class: string;
  current_ratio: number;
  max_class?: string;
  max_xrlong?: number;
}

interface NoaaEditedEventRow {
  begin_datetime: string;
  max_datetime: string;
  end_datetime: string;
  observatory: string;
  type: string;
  location: string;
  particulars1: string | null;
  particulars2: string | null;
  particulars10: string | null;
  region: number | null;
  bin: number | null;
}

interface NoaaSolarRegionRow {
  observed_date: string;
  region: number;
  location: string;
  area: number | null;
  spot_class: string | null;
  mag_class: string | null;
  number_spots: number | null;
  c_xray_events: number | null;
  m_xray_events: number | null;
  x_xray_events: number | null;
}

interface NoaaF107Row {
  time_tag: string;
  flux: number;
  ninety_day_mean: number | null;
}

interface NasaDonkiFlrRow {
  flrID: string;
  beginTime: string;
  peakTime?: string;
  endTime?: string;
  classType: string;
  sourceLocation?: string;
  activeRegionNum?: number | null;
}

const CACHE_TTL_MS = 120 * 1000;
let cachedResponse: SolarTelemetryResponse | null = null;
let cachedAtMs = 0;
let inflightPromise: Promise<SolarTelemetryResponse> | null = null;

function fluxToFlareClass(fluxWm2: number): string {
  if (!Number.isFinite(fluxWm2) || fluxWm2 <= 0) return 'A0.0';
  if (fluxWm2 >= 1e-4) return `X${(fluxWm2 / 1e-4).toFixed(1)}`;
  if (fluxWm2 >= 1e-5) return `M${(fluxWm2 / 1e-5).toFixed(1)}`;
  if (fluxWm2 >= 1e-6) return `C${(fluxWm2 / 1e-6).toFixed(1)}`;
  if (fluxWm2 >= 1e-7) return `B${(fluxWm2 / 1e-7).toFixed(1)}`;
  return `A${Math.max(0.1, fluxWm2 / 1e-8).toFixed(1)}`;
}

function parseFlareClass(
  classStr: string | null | undefined,
  fallbackFlux?: number | null
): {
  flareClass: string;
  letter: 'A' | 'B' | 'C' | 'M' | 'X';
  magnitude: number;
  fluxWm2: number;
} {
  const clean = (classStr || '').trim().toUpperCase();
  const match = clean.match(/^([ABCMX])(\d+(?:\.\d+)?)$/);
  if (match) {
    const letter = match[1] as 'A' | 'B' | 'C' | 'M' | 'X';
    const mag = parseFloat(match[2]);
    const scaleMap: Record<'A' | 'B' | 'C' | 'M' | 'X', number> = {
      A: 1e-8,
      B: 1e-7,
      C: 1e-6,
      M: 1e-5,
      X: 1e-4,
    };
    const fluxWm2 =
      fallbackFlux && Number.isFinite(fallbackFlux) && fallbackFlux > 0
        ? fallbackFlux
        : mag * scaleMap[letter];
    return {
      flareClass: `${letter}${mag.toFixed(1)}`,
      letter,
      magnitude: mag,
      fluxWm2,
    };
  }
  const safeFlux =
    fallbackFlux && Number.isFinite(fallbackFlux) && fallbackFlux > 0 ? fallbackFlux : 1e-7;
  const derived = fluxToFlareClass(safeFlux);
  return {
    flareClass: derived,
    letter: derived[0] as 'A' | 'B' | 'C' | 'M' | 'X',
    magnitude: parseFloat(derived.slice(1)) || 1.0,
    fluxWm2: safeFlux,
  };
}

function ensureIsoUtc(raw: string | null | undefined): string {
  if (!raw) return new Date().toISOString();
  const s = raw.trim();
  if (s.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(s)) return new Date(s).toISOString();
  return new Date(`${s}Z`).toISOString();
}

async function fetchJsonWithRetry<T>(
  url: string,
  timeoutMs = 9000,
  retries = 1
): Promise<{ data: T | null; error: string | null }> {
  let lastError = 'Unknown fetch error';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SolarSentinelAI/1.0',
        },
      });
      clearTimeout(timer);
      if (!res.ok) {
        lastError = `HTTP ${res.status} ${res.statusText}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          return { data: null, error: lastError };
        }
        continue;
      }
      const data = (await res.json()) as T;
      return { data, error: null };
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    }
  }
  return { data: null, error: lastError };
}

function downsampleXraySeries(
  rawRows: NoaaXrayRow[],
  cutoffMs: number,
  bucketMs: number
): XrayFluxPoint[] {
  const byTime = new Map<number, { longFlux?: number; shortFlux?: number; timeTag: string }>();

  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const ts = new Date(r.time_tag).getTime();
    if (!Number.isFinite(ts) || ts < cutoffMs || !Number.isFinite(r.flux) || r.flux <= 0) {
      continue;
    }
    const bucket = Math.floor(ts / bucketMs) * bucketMs;
    const entry = byTime.get(bucket) ?? { timeTag: new Date(bucket).toISOString() };
    if (r.energy === '0.1-0.8nm') {
      entry.longFlux = Math.max(entry.longFlux ?? 0, r.flux);
    } else if (r.energy === '0.05-0.4nm') {
      entry.shortFlux = Math.max(entry.shortFlux ?? 0, r.flux);
    }
    byTime.set(bucket, entry);
  }

  return Array.from(byTime.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.longFlux !== undefined && v.longFlux > 0)
    .map(([ts, v]) => {
      const longFlux = v.longFlux!;
      const shortFlux = v.shortFlux ?? longFlux * 0.02;
      return {
        timeTag: v.timeTag,
        timestampMs: ts,
        longFlux,
        shortFlux,
        hardnessRatio: Number((shortFlux / Math.max(1e-10, longFlux)).toFixed(4)),
        flareClass: fluxToFlareClass(longFlux),
      };
    });
}

async function fetchNasaDonkiFlares(
  startDate: string,
  endDate: string
): Promise<{ rows: NasaDonkiFlrRow[]; status: SourceStatus }> {
  const apiKey = process.env.NASA_API_KEY || 'DEMO_KEY';
  const nasaUrl = `https://api.nasa.gov/DONKI/FLR?startDate=${startDate}&endDate=${endDate}&api_key=${encodeURIComponent(
    apiKey
  )}`;
  const primary = await fetchJsonWithRetry<NasaDonkiFlrRow[]>(nasaUrl, 5500, 0);
  if (primary.data && Array.isArray(primary.data)) {
    return {
      rows: primary.data,
      status: {
        name: 'NASA DONKI FLR',
        status: 'live',
        recordCount: primary.data.length,
        lastUpdated: new Date().toISOString(),
        detail: `Live NASA DONKI flare feed (${primary.data.length} events)`,
      },
    };
  }

  const ccmcUrl = `https://kauai.ccmc.nasa.gov/DONKI/WS/get/FLR?startDate=${startDate}&endDate=${endDate}`;
  const secondary = await fetchJsonWithRetry<NasaDonkiFlrRow[]>(ccmcUrl, 5500, 0);
  if (secondary.data && Array.isArray(secondary.data)) {
    return {
      rows: secondary.data,
      status: {
        name: 'NASA DONKI FLR',
        status: 'live',
        recordCount: secondary.data.length,
        lastUpdated: new Date().toISOString(),
        detail: `Live NASA CCMC DONKI feed (${secondary.data.length} events)`,
      },
    };
  }

  return {
    rows: [],
    status: {
      name: 'NASA DONKI FLR',
      status: 'unavailable',
      recordCount: 0,
      lastUpdated: null,
      detail: `Upstream unavailable (${primary.error || secondary.error}); supplemented by NOAA 31-day XRA catalog`,
    },
  };
}

export async function getSolarIntelligence(forceRefresh = false): Promise<SolarTelemetryResponse> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedResponse && nowMs - cachedAtMs < CACHE_TTL_MS) {
    return {
      ...cachedResponse,
      isStale: false,
      cacheAgeSeconds: Math.round((nowMs - cachedAtMs) / 1000),
    };
  }

  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async () => {
    try {
      const endDateStr = new Date(nowMs).toISOString().slice(0, 10);
      const startDateStr = new Date(nowMs - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

      const [
        xrays7dRes,
        flares7dRes,
        flaresLatestRes,
        editedEventsRes,
        regionsRes,
        f107Res,
        scalesRes,
        donkiRes,
      ] = await Promise.all([
        fetchJsonWithRetry<NoaaXrayRow[]>(
          'https://services.swpc.noaa.gov/json/goes/primary/xrays-7-day.json',
          12000,
          1
        ),
        fetchJsonWithRetry<NoaaFlare7dRow[]>(
          'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json',
          9000,
          1
        ),
        fetchJsonWithRetry<NoaaFlareLatestRow[]>(
          'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json',
          7000,
          1
        ),
        fetchJsonWithRetry<NoaaEditedEventRow[]>(
          'https://services.swpc.noaa.gov/json/edited_events.json',
          9000,
          1
        ),
        fetchJsonWithRetry<NoaaSolarRegionRow[]>(
          'https://services.swpc.noaa.gov/json/solar_regions.json',
          7000,
          1
        ),
        fetchJsonWithRetry<NoaaF107Row[]>(
          'https://services.swpc.noaa.gov/json/f107_cm_flux.json',
          7000,
          1
        ),
        fetchJsonWithRetry<Record<string, any>>(
          'https://services.swpc.noaa.gov/products/noaa-scales.json',
          7000,
          1
        ),
        fetchNasaDonkiFlares(startDateStr, endDateStr),
      ]);

      // If primary NOAA flux and flares both failed AND we have a cached snapshot, return stale cache explicitly
      if (!xrays7dRes.data && !editedEventsRes.data && cachedResponse) {
        return {
          ...cachedResponse,
          isStale: true,
          cacheAgeSeconds: Math.round((Date.now() - cachedAtMs) / 1000),
          sources: {
            ...cachedResponse.sources,
            noaaFlux: {
              ...cachedResponse.sources.noaaFlux,
              status: 'cached',
              detail: `Serving cached data (${xrays7dRes.error})`,
            },
          },
        };
      }

      if (!xrays7dRes.data && !editedEventsRes.data) {
        throw new Error(
          `Unable to reach NOAA Space Weather Prediction Center APIs (${xrays7dRes.error || editedEventsRes.error}).`
        );
      }

      const rawXrays = xrays7dRes.data ?? [];
      const fluxSeries24h = downsampleXraySeries(
        rawXrays,
        nowMs - 24 * 3600 * 1000,
        5 * 60 * 1000
      );
      const fluxSeries7d = downsampleXraySeries(
        rawXrays,
        nowMs - 7 * 24 * 3600 * 1000,
        30 * 60 * 1000
      );

      // Extract latest real-time GOES observation
      const latestLong = [...rawXrays]
        .reverse()
        .find((r) => r.energy === '0.1-0.8nm' && r.flux > 0);
      const latestShort = [...rawXrays]
        .reverse()
        .find((r) => r.energy === '0.05-0.4nm' && r.flux > 0);
      const latestFlareRow = flaresLatestRes.data?.[0];

      const longFluxWm2 = latestLong?.flux ?? 1e-7;
      const shortFluxWm2 = latestShort?.flux ?? longFluxWm2 * 0.02;
      const hardnessRatio = Number((shortFluxWm2 / Math.max(1e-10, longFluxWm2)).toFixed(4));
      const f107Latest = f107Res.data?.[0];
      const scales0 = scalesRes.data?.['0'];
      const scales1 = scalesRes.data?.['1'];

      const currentFlux: CurrentFluxSnapshot = {
        longFluxWm2,
        shortFluxWm2,
        flareClass: latestFlareRow?.current_class || fluxToFlareClass(longFluxWm2),
        hardnessRatio,
        satellite: latestLong?.satellite ?? latestFlareRow?.satellite ?? 18,
        timeTag: ensureIsoUtc(latestLong?.time_tag || latestFlareRow?.time_tag),
        rScaleCurrent: Number(scales0?.R?.Scale ?? 0),
        rScaleText: String(scales0?.R?.Text ?? 'none'),
        noaaMinorProb24h:
          scales1?.R?.MinorProb !== null && scales1?.R?.MinorProb !== undefined
            ? Number(scales1.R.MinorProb)
            : null,
        noaaMajorProb24h:
          scales1?.R?.MajorProb !== null && scales1?.R?.MajorProb !== undefined
            ? Number(scales1.R.MajorProb)
            : null,
        f107Flux: f107Latest?.flux ?? null,
        f107NinetyDayMean: f107Latest?.ninety_day_mean ?? null,
      };

      // Merge and deduplicate flare catalogs (NOAA 7d GOES, NOAA 31d Edited XRA, NASA DONKI)
      const flareMap = new Map<string, SolarFlareEvent>();

      // 1. NOAA Edited XRA (31 days)
      const editedXra = (editedEventsRes.data ?? []).filter((e) => e.type === 'XRA');
      for (const e of editedXra) {
        const beginIso = ensureIsoUtc(e.begin_datetime);
        const dedupKey = `${beginIso.slice(0, 15)}_${e.particulars1 || ''}`;
        if (flareMap.has(dedupKey)) continue;
        const parsedFlux = e.particulars10 ? parseFloat(e.particulars10) : null;
        const parsedInt = e.particulars2 ? parseFloat(e.particulars2) : null;
        const cls = parseFlareClass(e.particulars1, parsedFlux);
        flareMap.set(dedupKey, {
          id: `xra-${e.bin ?? beginIso}-${cls.flareClass}`,
          source: 'NOAA Edited XRA',
          beginTime: beginIso,
          maxTime: ensureIsoUtc(e.max_datetime || e.begin_datetime),
          endTime: ensureIsoUtc(e.end_datetime || e.max_datetime || e.begin_datetime),
          flareClass: cls.flareClass,
          classLetter: cls.letter,
          classMagnitude: cls.magnitude,
          peakFluxWm2: cls.fluxWm2,
          region: e.region ?? null,
          location: e.location || '',
          satellite: e.observatory || 'GOES',
          integratedFlux: parsedInt && Number.isFinite(parsedInt) ? parsedInt : null,
        });
      }

      // 2. NOAA GOES 7-day Primary X-Ray Flares (higher priority for recent 7 days)
      for (const f of flares7dRes.data ?? []) {
        const beginIso = ensureIsoUtc(f.begin_time || f.time_tag);
        const cls = parseFlareClass(f.max_class, f.max_xrlong);
        const dedupKey = `${beginIso.slice(0, 15)}_${cls.flareClass}`;
        flareMap.set(dedupKey, {
          id: `goes-${beginIso}-${cls.flareClass}`,
          source: 'NOAA GOES-18',
          beginTime: beginIso,
          maxTime: ensureIsoUtc(f.max_time || f.begin_time),
          endTime: ensureIsoUtc(f.end_time || f.max_time),
          flareClass: cls.flareClass,
          classLetter: cls.letter,
          classMagnitude: cls.magnitude,
          peakFluxWm2: cls.fluxWm2,
          region: flareMap.get(dedupKey)?.region ?? null,
          location: flareMap.get(dedupKey)?.location ?? '',
          satellite: `GOES-${f.satellite ?? 18}`,
          integratedFlux: f.current_int_xrlong ?? null,
        });
      }

      // 3. NASA DONKI Flares (if available)
      for (const d of donkiRes.rows) {
        const beginIso = ensureIsoUtc(d.beginTime);
        const cls = parseFlareClass(d.classType, null);
        const dedupKey = `${beginIso.slice(0, 15)}_${cls.flareClass}`;
        const existing = flareMap.get(dedupKey);
        flareMap.set(dedupKey, {
          id: d.flrID || `donki-${beginIso}`,
          source: 'NASA DONKI',
          beginTime: beginIso,
          maxTime: ensureIsoUtc(d.peakTime || d.beginTime),
          endTime: ensureIsoUtc(d.endTime || d.peakTime || d.beginTime),
          flareClass: cls.flareClass,
          classLetter: cls.letter,
          classMagnitude: cls.magnitude,
          peakFluxWm2: existing?.peakFluxWm2 ?? cls.fluxWm2,
          region: d.activeRegionNum ?? existing?.region ?? null,
          location: d.sourceLocation || existing?.location || '',
          satellite: existing?.satellite ?? 'DONKI',
          integratedFlux: existing?.integratedFlux ?? null,
        });
      }

      const recentFlares = Array.from(flareMap.values()).sort(
        (a, b) => new Date(b.beginTime).getTime() - new Date(a.beginTime).getTime()
      );

      // Deduplicate active solar regions to latest observed date per region number
      const latestRegionsMap = new Map<number, SolarRegionSummary>();
      for (const r of regionsRes.data ?? []) {
        if (!r.region) continue;
        const prev = latestRegionsMap.get(r.region);
        if (!prev || r.observed_date >= prev.observedDate) {
          latestRegionsMap.set(r.region, {
            region: r.region,
            observedDate: r.observed_date,
            location: r.location || '—',
            area: r.area ?? 0,
            spotClass: r.spot_class || '—',
            magClass: r.mag_class || 'A',
            numberSpots: r.number_spots ?? 0,
            cFlares: r.c_xray_events ?? 0,
            mFlares: r.m_xray_events ?? 0,
            xFlares: r.x_xray_events ?? 0,
          });
        }
      }
      // Filter to regions from the latest observed date
      const latestRegionDate = Array.from(latestRegionsMap.values()).reduce(
        (maxD, r) => (r.observedDate > maxD ? r.observedDate : maxD),
        ''
      );
      const activeRegions = Array.from(latestRegionsMap.values())
        .filter((r) => !latestRegionDate || r.observedDate === latestRegionDate)
        .sort((a, b) => b.area - a.area);

      // Score live NOAA/NASA observations with pre-trained multi-year NGDC GBDT artifact (no per-request retraining)
      const isStaleInput =
        !xrays7dRes.data || isObservationStale(parseValidTimestampMs(currentFlux.timeTag));

      const { prediction: scored, report } = await scoreWithSavedModel({
        fluxSeries24h,
        recentFlares,
        currentFlux,
        isStaleInput,
        nowMs,
        persistToHistory: true,
      });

      const prediction: LivePredictionState = {
        predictedProbability24h: scored.probabilityMPlus24h,
        logRegProbability24h: scored.logRegProbability24h,
        confidenceInterval95: scored.confidenceInterval95,
        persistenceBaseline24h: scored.persistenceBaseline24h,
        riskLevel: scored.riskCategory,
        horizonHours: scored.forecastHorizonHours,
        modelUpdatedAt: report.trainedAt,
        modelVersion: scored.modelVersion,
        dataQualityStatus: scored.dataQualityStatus,
        latestInputObservationTimestamp: scored.latestInputObservationTimestamp,
        contributingFactors: scored.importantContributingFeatures,
        summaryNote: scored.summaryNote,
        disclaimer:
          'Forecast reflects statistical probability trained on multi-year NOAA NGDC GOES-16/GOES-18 science-quality catalogs (60% train / 24h embargo / 20% val / 24h embargo / 20% untouched test). Risk levels are project-defined tiers, not official operational SWPC advisories.',
      };

      const evaluation: ModelEvaluationSummary = {
        modelName: 'Solar Sentinel GBDT Classifier (Multi-Year NOAA NGDC)',
        modelVersion: report.modelVersion,
        algorithm: report.algorithm,
        horizonHours: report.horizonHours,
        totalSamples: report.splits.totalSamples,
        trainSamples: report.splits.trainSamples,
        validationSamples: report.splits.validationSamples,
        testSamples: report.splits.testSamples,
        trainPositiveRate: report.splits.trainPositiveRate,
        validationPositiveRate: report.splits.validationPositiveRate,
        testPositiveRate: report.splits.testPositiveRate,
        splitTimestamp: report.splits.testPeriod[0],
        splits: report.splits,
        provenance: report.provenance,
        validationMetrics: report.validationMetrics,
        aiMetrics: report.testAiMetrics,
        logRegMetrics: report.testLogRegMetrics,
        logRegAlgorithm: report.logRegAlgorithm,
        persistenceMetrics: report.testPersistenceMetrics,
        featureImportance: report.featureImportance,
        calibrationBins: report.calibrationBins,
        backtestTimeline: report.testBacktestTimeline,
        dailyActivity: buildDailyActivitySeries(recentFlares, nowMs),
        limitations: report.limitations,
      };

      const response: SolarTelemetryResponse = {
        fetchedAt: new Date(nowMs).toISOString(),
        isStale: false,
        cacheAgeSeconds: 0,
        sources: {
          noaaFlux: {
            name: 'NOAA GOES X-Ray Flux',
            status: xrays7dRes.data ? 'live' : 'unavailable',
            recordCount: rawXrays.length,
            lastUpdated: currentFlux.timeTag,
            detail: xrays7dRes.data
              ? `GOES-${currentFlux.satellite} 1-min dual-band (${rawXrays.length.toLocaleString()} records)`
              : `Error: ${xrays7dRes.error}`,
          },
          noaaFlares: {
            name: 'NOAA Flare Catalog (7d + 31d XRA)',
            status: flares7dRes.data || editedEventsRes.data ? 'live' : 'unavailable',
            recordCount: recentFlares.length,
            lastUpdated: new Date(nowMs).toISOString(),
            detail: `${recentFlares.length} deduplicated flare events across 31-day window`,
          },
          noaaRegions: {
            name: 'NOAA Active Solar Regions',
            status: regionsRes.data ? 'live' : 'unavailable',
            recordCount: activeRegions.length,
            lastUpdated: latestRegionDate || null,
            detail: `${activeRegions.length} active regions on solar disk (${latestRegionDate || 'N/A'})`,
          },
          nasaDonki: donkiRes.status,
        },
        currentFlux,
        fluxSeries24h,
        fluxSeries7d,
        recentFlares,
        activeRegions,
        prediction,
        evaluation,
      };

      cachedResponse = response;
      cachedAtMs = nowMs;
      return response;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}
