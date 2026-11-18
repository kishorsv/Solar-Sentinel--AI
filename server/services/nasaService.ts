import {
  ensureIsoUtc,
  fetchJsonWithBackoff,
  isValidIsoDateParam,
  parseFlareClass,
} from '../utils/dataValidation.ts';

const NASA_DONKI_FLR_URL = 'https://api.nasa.gov/DONKI/FLR';
const NOAA_FLARES_7D_URL =
  'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json';
const NOAA_EDITED_EVENTS_URL =
  'https://services.swpc.noaa.gov/json/edited_events.json';

const NASA_CACHE_TTL_MS = 15 * 60 * 1000; // ~15m refresh cadence

export interface ValidatedFlareRecord {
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

export interface NasaFlaresEndpointResponse {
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
  events: ValidatedFlareRecord[];
  supplementalNoaaEvents: ValidatedFlareRecord[];
  error: string | null;
}

interface RawNasaDonkiRow {
  flrID?: unknown;
  beginTime?: unknown;
  peakTime?: unknown;
  endTime?: unknown;
  classType?: unknown;
  sourceLocation?: unknown;
  activeRegionNum?: unknown;
  link?: unknown;
}

interface RawNoaaFlare7d {
  begin_time?: string;
  max_time?: string;
  end_time?: string;
  max_class?: string;
  max_xrlong?: number;
  satellite?: number;
}

interface RawNoaaEditedEvent {
  begin_datetime?: string;
  max_datetime?: string;
  end_datetime?: string;
  type?: string;
  location?: string;
  particulars1?: string | null;
  particulars10?: string | null;
  region?: number | null;
  bin?: number | null;
}

interface CachedNasaEntry {
  fetchedAtMs: number;
  base: Omit<NasaFlaresEndpointResponse, 'query' | 'counts' | 'events' | 'supplementalNoaaEvents' | 'cached' | 'cacheAgeSeconds'> & {
    allEvents: ValidatedFlareRecord[];
    allSupplemental: ValidatedFlareRecord[];
  };
}

const rangeCache = new Map<string, CachedNasaEntry>();
const inflightByRange = new Map<string, Promise<CachedNasaEntry>>();
let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;

function defaultDateRange(): { startDate: string; endDate: string } {
  const now = Date.now();
  const endDate = new Date(now).toISOString().slice(0, 10);
  const startDate = new Date(now - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  return { startDate, endDate };
}

function validateNasaDonkiRow(row: RawNasaDonkiRow): ValidatedFlareRecord | null {
  if (!row || typeof row !== 'object') return null;
  const beginIso = ensureIsoUtc(row.beginTime);
  if (!beginIso) return null;

  const peakIso = ensureIsoUtc(row.peakTime);
  const endIso = ensureIsoUtc(row.endTime);
  const parsed = parseFlareClass(row.classType, null);

  return {
    id: typeof row.flrID === 'string' && row.flrID ? row.flrID : `donki-${beginIso}-${parsed.flareClass}`,
    source: 'NASA DONKI',
    beginTime: beginIso,
    peakTime: peakIso,
    endTime: endIso,
    classType: parsed.flareClass,
    classLetter: parsed.letter,
    magnitude: parsed.magnitude,
    peakFluxWm2: parsed.fluxWm2,
    sourceLocation:
      typeof row.sourceLocation === 'string' && row.sourceLocation.trim()
        ? row.sourceLocation.trim()
        : null,
    activeRegionNum:
      typeof row.activeRegionNum === 'number' && Number.isFinite(row.activeRegionNum)
        ? row.activeRegionNum
        : null,
    link: typeof row.link === 'string' && row.link.startsWith('http') ? row.link : null,
  };
}

async function fetchSupplementalNoaaFlares(
  startDate: string,
  endDate: string
): Promise<ValidatedFlareRecord[]> {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T23:59:59.999Z`);

  const [flares7dRes, editedRes] = await Promise.all([
    fetchJsonWithBackoff<RawNoaaFlare7d[]>(NOAA_FLARES_7D_URL, {
      timeoutMs: 7000,
      maxRetries: 1,
    }),
    fetchJsonWithBackoff<RawNoaaEditedEvent[]>(NOAA_EDITED_EVENTS_URL, {
      timeoutMs: 8000,
      maxRetries: 1,
    }),
  ]);

  const dedup = new Map<string, ValidatedFlareRecord>();

  for (const e of editedRes.data ?? []) {
    if (e.type !== 'XRA') continue;
    const beginIso = ensureIsoUtc(e.begin_datetime);
    if (!beginIso) continue;
    const ms = Date.parse(beginIso);
    if (ms < startMs || ms > endMs) continue;
    const parsedFlux = e.particulars10 ? parseFloat(e.particulars10) : null;
    const parsed = parseFlareClass(e.particulars1, parsedFlux);
    const key = `${beginIso.slice(0, 15)}_${parsed.flareClass}`;
    if (dedup.has(key)) continue;
    dedup.set(key, {
      id: `noaa-xra-${e.bin ?? beginIso}-${parsed.flareClass}`,
      source: 'NOAA Edited XRA',
      beginTime: beginIso,
      peakTime: ensureIsoUtc(e.max_datetime),
      endTime: ensureIsoUtc(e.end_datetime),
      classType: parsed.flareClass,
      classLetter: parsed.letter,
      magnitude: parsed.magnitude,
      peakFluxWm2: parsed.fluxWm2,
      sourceLocation: e.location && e.location.trim() ? e.location.trim() : null,
      activeRegionNum: typeof e.region === 'number' ? e.region : null,
      link: null,
    });
  }

  for (const f of flares7dRes.data ?? []) {
    const beginIso = ensureIsoUtc(f.begin_time);
    if (!beginIso) continue;
    const ms = Date.parse(beginIso);
    if (ms < startMs || ms > endMs) continue;
    const parsed = parseFlareClass(f.max_class, f.max_xrlong ?? null);
    const key = `${beginIso.slice(0, 15)}_${parsed.flareClass}`;
    const existing = dedup.get(key);
    dedup.set(key, {
      id: `noaa-goes-${beginIso}-${parsed.flareClass}`,
      source: 'NOAA GOES-18',
      beginTime: beginIso,
      peakTime: ensureIsoUtc(f.max_time),
      endTime: ensureIsoUtc(f.end_time),
      classType: parsed.flareClass,
      classLetter: parsed.letter,
      magnitude: parsed.magnitude,
      peakFluxWm2: parsed.fluxWm2,
      sourceLocation: existing?.sourceLocation ?? null,
      activeRegionNum: existing?.activeRegionNum ?? null,
      link: null,
    });
  }

  return Array.from(dedup.values()).sort(
    (a, b) => Date.parse(b.beginTime) - Date.parse(a.beginTime)
  );
}

function applyClassFilter(
  records: ValidatedFlareRecord[],
  filter: 'ALL' | 'C+' | 'M+' | 'X'
): ValidatedFlareRecord[] {
  return records.filter((r) => {
    if (filter === 'X') return r.classLetter === 'X';
    if (filter === 'M+') return r.classLetter === 'M' || r.classLetter === 'X';
    if (filter === 'C+') {
      return r.classLetter === 'C' || r.classLetter === 'M' || r.classLetter === 'X';
    }
    return true;
  });
}

function computeCounts(records: ValidatedFlareRecord[]) {
  let mClassCount = 0;
  let xClassCount = 0;
  let cClassCount = 0;
  for (const r of records) {
    if (r.classLetter === 'M') mClassCount++;
    else if (r.classLetter === 'X') xClassCount++;
    else if (r.classLetter === 'C') cClassCount++;
  }
  return {
    total: records.length,
    mClassCount,
    xClassCount,
    cClassCount,
  };
}

async function fetchRangeInternal(
  startDate: string,
  endDate: string,
  forceRefresh: boolean
): Promise<{ entry: CachedNasaEntry; fromCache: boolean }> {
  const key = `${startDate}:${endDate}`;
  const nowMs = Date.now();
  const cached = rangeCache.get(key);

  if (!forceRefresh && cached && nowMs - cached.fetchedAtMs < NASA_CACHE_TTL_MS) {
    return { entry: cached, fromCache: false };
  }

  let inflight = inflightByRange.get(key);
  if (!inflight) {
    inflight = (async (): Promise<CachedNasaEntry> => {
      try {
        const rawKey = process.env.NASA_API_KEY?.trim() || '';
        const apiKeyConfigured = rawKey.length > 0 && rawKey !== 'DEMO_KEY' && rawKey !== 'MY_NASA_API_KEY';
        const effectiveKey = apiKeyConfigured ? rawKey : 'DEMO_KEY';

        const nasaUrl = `${NASA_DONKI_FLR_URL}?startDate=${startDate}&endDate=${endDate}&api_key=${encodeURIComponent(
          effectiveKey
        )}`;

        // Keep retry count conservative (1 retry) to avoid exhausting NASA DEMO_KEY quota
        const nasaRes = await fetchJsonWithBackoff<unknown>(nasaUrl, {
          timeoutMs: 8000,
          maxRetries: 1,
          baseDelayMs: 500,
        });

        const syncIso = new Date().toISOString();

        // NASA DONKI returns [] or null when zero flares occur in range
        if (nasaRes.error === null) {
          const rawArr = Array.isArray(nasaRes.data) ? (nasaRes.data as RawNasaDonkiRow[]) : [];
          const dedupMap = new Map<string, ValidatedFlareRecord>();
          for (const row of rawArr) {
            const valid = validateNasaDonkiRow(row);
            if (!valid) continue;
            dedupMap.set(valid.id, valid);
          }
          const events = Array.from(dedupMap.values()).sort(
            (a, b) => Date.parse(b.beginTime) - Date.parse(a.beginTime)
          );

          const entry: CachedNasaEntry = {
            fetchedAtMs: Date.now(),
            base: {
              source: {
                name: 'NASA DONKI Solar Flare (FLR)',
                endpoint: NASA_DONKI_FLR_URL,
                attribution: 'NASA Community Coordinated Modeling Center (DONKI)',
                apiKeyConfigured,
              },
              status: 'live',
              lastSynchronizedAt: syncIso,
              error: null,
              allEvents: events,
              allSupplemental: [],
            },
          };
          rangeCache.set(key, entry);
          return entry;
        }

        // If cached NASA data exists for this range, return it explicitly labeled as cached
        if (cached && cached.base.status === 'live') {
          return {
            fetchedAtMs: cached.fetchedAtMs,
            base: {
              ...cached.base,
              status: 'cached',
              error: `NASA DONKI temporarily unavailable (${nasaRes.error}); serving cached records from ${cached.base.lastSynchronizedAt}.`,
            },
          };
        }

        // Otherwise supplement clearly with NOAA's verified flare catalog without mislabeling it as NASA
        const supplementalNoaa = await fetchSupplementalNoaaFlares(startDate, endDate).catch(
          () => []
        );
        const isRateLimited = nasaRes.statusCode === 429;

        const fallbackEntry: CachedNasaEntry = {
          fetchedAtMs: Date.now(),
          base: {
            source: {
              name: 'NASA DONKI Solar Flare (FLR)',
              endpoint: NASA_DONKI_FLR_URL,
              attribution: 'NASA Community Coordinated Modeling Center (DONKI)',
              apiKeyConfigured,
            },
            status: isRateLimited ? 'rate_limited' : 'unavailable',
            lastSynchronizedAt: syncIso,
            error: isRateLimited
              ? apiKeyConfigured
                ? 'NASA DONKI API key rate limit exceeded (HTTP 429). Serving supplemental NOAA flare records while NASA quota resets.'
                : 'NASA DONKI DEMO_KEY rate limit reached (HTTP 429). Configure server-side NASA_API_KEY in Secrets for direct NASA records; displaying attributed NOAA flare records below.'
              : `NASA DONKI request returned ${nasaRes.error}. Displaying attributed NOAA flare records for this window.`,
            allEvents: [],
            allSupplemental: supplementalNoaa,
          },
        };
        // Cache rate-limited/fallback entry briefly (3 min) so we don't hammer NASA on every request
        rangeCache.set(key, {
          ...fallbackEntry,
          fetchedAtMs: Date.now() - (NASA_CACHE_TTL_MS - 3 * 60 * 1000),
        });
        return fallbackEntry;
      } finally {
        inflightByRange.delete(key);
      }
    })();

    inflightByRange.set(key, inflight);
  }

  const entry = await inflight;
  return {
    entry,
    fromCache: entry.base.status === 'cached' || (!forceRefresh && Boolean(cached)),
  };
}

export async function getNasaFlareEvents(params: {
  startDate?: unknown;
  endDate?: unknown;
  classFilter?: unknown;
  forceRefresh?: boolean;
}): Promise<NasaFlaresEndpointResponse> {
  const defaults = defaultDateRange();
  const startDate = isValidIsoDateParam(params.startDate) ? params.startDate : defaults.startDate;
  const endDate = isValidIsoDateParam(params.endDate) ? params.endDate : defaults.endDate;

  const orderedStart = startDate <= endDate ? startDate : endDate;
  const orderedEnd = startDate <= endDate ? endDate : startDate;

  const rawFilter = typeof params.classFilter === 'string' ? params.classFilter.toUpperCase() : 'ALL';
  const classFilter: 'ALL' | 'C+' | 'M+' | 'X' =
    rawFilter === 'C+' || rawFilter === 'M+' || rawFilter === 'X' ? rawFilter : 'ALL';

  const { entry } = await fetchRangeInternal(
    orderedStart,
    orderedEnd,
    Boolean(params.forceRefresh)
  );

  const events = applyClassFilter(entry.base.allEvents, classFilter);
  const supplemental = applyClassFilter(entry.base.allSupplemental, classFilter);
  const combinedForCounts = events.length > 0 ? entry.base.allEvents : entry.base.allSupplemental;

  return {
    source: entry.base.source,
    query: {
      startDate: orderedStart,
      endDate: orderedEnd,
      classFilter,
    },
    status: entry.base.status,
    cached: entry.base.status === 'cached',
    cacheAgeSeconds: Math.max(0, Math.round((Date.now() - entry.fetchedAtMs) / 1000)),
    lastSynchronizedAt: entry.base.lastSynchronizedAt,
    counts: computeCounts(combinedForCounts),
    events,
    supplementalNoaaEvents: supplemental,
    error: entry.base.error,
  };
}

export function startNasaAutoRefresh(): void {
  if (autoRefreshTimer) return;
  autoRefreshTimer = setInterval(() => {
    const { startDate, endDate } = defaultDateRange();
    void fetchRangeInternal(startDate, endDate, true).catch((err) => {
      console.warn('[NASA Scheduler] Refresh failed:', err instanceof Error ? err.message : err);
    });
  }, NASA_CACHE_TTL_MS);
  if (typeof autoRefreshTimer.unref === 'function') {
    autoRefreshTimer.unref();
  }
}
