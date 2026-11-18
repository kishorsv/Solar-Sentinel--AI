import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fetchJsonWithBackoff,
  isValidFluxMeasurement,
  parseFlareClass,
  parseValidTimestampMs,
} from '../utils/dataValidation.ts';

export interface NgdcFlareSample {
  id: string;
  beginMs: number;
  peakMs: number;
  endMs: number;
  flareClass: string;
  classLetter: 'A' | 'B' | 'C' | 'M' | 'X';
  peakFluxWm2: number;
  backgroundFluxWm2: number | null;
  satellite: string;
  activeRegion: number | null;
  isMPlus: boolean;
}

export interface HourlySampleRow {
  timestampMs: number;
  timestampIso: string;
  features: number[];
  targetMPlusNext24h: 0 | 1;
  yesterdayStrongestClass: 'M_PLUS' | 'C5_PLUS' | 'C_LOW' | 'QUIET';
  cCount24h: number;
  mPlusCount24h: number;
  maxFlux24h: number;
}

export const ML_FEATURE_NAMES = [
  'logMaxFlux1h',
  'logMaxFlux6h',
  'logMaxFlux24h',
  'logMeanFlux24h',
  'fluxStd24h',
  'fluxTrend6h',
  'cCount24h',
  'cCount72h',
  'mPlusCount24h',
  'mPlusCount72h',
  'hoursSinceLastMPlus',
] as const;

export const ML_FEATURE_LABELS: Record<(typeof ML_FEATURE_NAMES)[number], string> = {
  logMaxFlux1h: 'Max X-Ray Flux (1h Window, log10)',
  logMaxFlux6h: 'Max X-Ray Flux (6h Window, log10)',
  logMaxFlux24h: 'Max X-Ray Flux (24h Window, log10)',
  logMeanFlux24h: 'Mean X-Ray Flux (24h Window, log10)',
  fluxStd24h: 'Flux Volatility Std Dev (24h, log10)',
  fluxTrend6h: 'Short-Term Flux Trend (6h vs 24h Mean)',
  cCount24h: 'C-Class Flare Count (Past 24h)',
  cCount72h: 'C-Class Flare Count (Past 72h)',
  mPlusCount24h: 'M/X-Class Flare Count (Past 24h)',
  mPlusCount72h: 'M/X-Class Flare Count (Past 72h)',
  hoursSinceLastMPlus: 'Hours Since Last M/X Eruption',
};

const NGDC_YEARS = [2024, 2025, 2026];
const NGDC_BASE_URL =
  'https://data.ngdc.noaa.gov/platforms/solar-space-observing-satellites/goes/multi/l2/data/xrsf-l2-flrpt_science/csv';
const DATA_CACHE_DIR = path.resolve(process.cwd(), 'server', 'ml', 'data');

async function downloadOrReadNgdcCsv(year: number): Promise<{
  csvText: string;
  sourceUrl: string;
  fromDiskCache: boolean;
}> {
  const filename = `sci_xrsf-l2-flrpt_geo_y${year}_v1-0-1.csv`;
  const sourceUrl = `${NGDC_BASE_URL}/${filename}`;
  await fs.mkdir(DATA_CACHE_DIR, { recursive: true });
  const localPath = path.join(DATA_CACHE_DIR, filename);

  // Use disk cache if < 12h old for current year, or any age for finalized prior years
  try {
    const stat = await fs.stat(localPath);
    const ageMs = Date.now() - stat.mtimeMs;
    const isPriorYear = year < new Date().getUTCFullYear();
    if (stat.size > 1024 && (isPriorYear || ageMs < 12 * 3600 * 1000)) {
      const csvText = await fs.readFile(localPath, 'utf8');
      return { csvText, sourceUrl, fromDiskCache: true };
    }
  } catch {
    // Cache miss; fetch from NGDC
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(sourceUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SolarSentinelAI/2.0' },
    });
    clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`NGDC returned HTTP ${res.status} for ${filename}`);
    }
    const csvText = await res.text();
    await fs.writeFile(localPath, csvText, 'utf8');
    return { csvText, sourceUrl, fromDiskCache: false };
  } catch (err) {
    clearTimeout(timer);
    // Fallback to existing disk cache if network fails
    try {
      const csvText = await fs.readFile(localPath, 'utf8');
      if (csvText.length > 100) {
        return { csvText, sourceUrl, fromDiskCache: true };
      }
    } catch {
      // No disk cache
    }
    throw err;
  }
}

function parseNgdcCsv(csvText: string): {
  events: NgdcFlareSample[];
  totalRows: number;
  rejectedRows: number;
} {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { events: [], totalRows: 0, rejectedRows: 0 };
  }

  const header = lines[0].split(',').map((h) => h.trim());
  const idxTime = header.indexOf('time');
  const idxStart = header.indexOf('start_time');
  const idxEnd = header.indexOf('end_time');
  const idxId = header.indexOf('flare_id');
  const idxIrrad = header.indexOf('xrsb_irrad');
  const idxClass = header.indexOf('flare_class');
  const idxSource = header.indexOf('xrsb_irrad_source');
  const idxBg = header.indexOf('background_irrad');
  const idxRegion = header.indexOf('active_region');

  const events: NgdcFlareSample[] = [];
  let rejectedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 6) {
      rejectedRows++;
      continue;
    }

    const peakMs = parseValidTimestampMs(cols[idxTime]);
    const beginMs = parseValidTimestampMs(cols[idxStart]) ?? peakMs;
    const endMs = parseValidTimestampMs(cols[idxEnd]) ?? peakMs;
    if (peakMs === null || beginMs === null || endMs === null) {
      rejectedRows++;
      continue;
    }

    const irradNum = parseFloat(cols[idxIrrad] ?? '');
    const parsedClass = parseFlareClass(cols[idxClass], Number.isFinite(irradNum) ? irradNum : null);
    if (!isValidFluxMeasurement(parsedClass.fluxWm2)) {
      rejectedRows++;
      continue;
    }

    const bgNum = parseFloat(cols[idxBg] ?? '');
    const regNum = parseInt(cols[idxRegion] ?? '', 10);
    const sat = (cols[idxSource] ?? '').trim() || 'GOES-R';

    events.push({
      id: (cols[idxId] ?? '').trim() || `ngdc-${peakMs}-${parsedClass.flareClass}`,
      beginMs,
      peakMs,
      endMs,
      flareClass: parsedClass.flareClass,
      classLetter: parsedClass.letter,
      peakFluxWm2: parsedClass.fluxWm2,
      backgroundFluxWm2: isValidFluxMeasurement(bgNum) ? bgNum : null,
      satellite: sat,
      activeRegion: Number.isFinite(regNum) ? regNum : null,
      isMPlus: parsedClass.letter === 'M' || parsedClass.letter === 'X' || parsedClass.fluxWm2 >= 1e-5,
    });
  }

  return { events, totalRows: lines.length - 1, rejectedRows };
}

export async function loadHistoricalNgdcDataset(): Promise<{
  samples: HourlySampleRow[];
  events: NgdcFlareSample[];
  provenance: {
    sources: string[];
    totalRawEvents: number;
    validEvents: number;
    rejectedEvents: number;
    calibrationNote: string;
    dateStartIso: string;
    dateEndIso: string;
  };
}> {
  const loadedCsvs = await Promise.all(NGDC_YEARS.map((y) => downloadOrReadNgdcCsv(y)));

  // Also grab latest 7d NOAA SWPC flares to ensure near-present timestamps are complete
  const recentSwpc = await fetchJsonWithBackoff<
    Array<{ begin_time?: string; max_time?: string; end_time?: string; max_class?: string; max_xrlong?: number; satellite?: number }>
  >('https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json', {
    timeoutMs: 8000,
    maxRetries: 1,
  });

  const dedup = new Map<string, NgdcFlareSample>();
  let totalRawEvents = 0;
  let rejectedEvents = 0;

  for (const csv of loadedCsvs) {
    const parsed = parseNgdcCsv(csv.csvText);
    totalRawEvents += parsed.totalRows;
    rejectedEvents += parsed.rejectedRows;
    for (const ev of parsed.events) {
      const key = `${Math.round(ev.peakMs / 60000)}_${ev.flareClass}`;
      if (!dedup.has(key)) {
        dedup.set(key, ev);
      }
    }
  }

  for (const row of recentSwpc.data ?? []) {
    const peakMs = parseValidTimestampMs(row.max_time || row.begin_time);
    const beginMs = parseValidTimestampMs(row.begin_time) ?? peakMs;
    const endMs = parseValidTimestampMs(row.end_time) ?? peakMs;
    if (peakMs === null || beginMs === null || endMs === null) continue;
    const parsed = parseFlareClass(row.max_class, row.max_xrlong ?? null);
    if (!isValidFluxMeasurement(parsed.fluxWm2)) continue;
    const key = `${Math.round(peakMs / 60000)}_${parsed.flareClass}`;
    if (!dedup.has(key)) {
      dedup.set(key, {
        id: `swpc-${peakMs}-${parsed.flareClass}`,
        beginMs,
        peakMs,
        endMs,
        flareClass: parsed.flareClass,
        classLetter: parsed.letter,
        peakFluxWm2: parsed.fluxWm2,
        backgroundFluxWm2: null,
        satellite: `GOES-${row.satellite ?? 18}`,
        activeRegion: null,
        isMPlus: parsed.letter === 'M' || parsed.letter === 'X' || parsed.fluxWm2 >= 1e-5,
      });
    }
  }

  const events = Array.from(dedup.values()).sort((a, b) => a.peakMs - b.peakMs);
  if (events.length < 100) {
    throw new Error(`Insufficient historical NGDC solar flare events (${events.length}) for training.`);
  }

  const HOUR_MS = 3600 * 1000;
  // Start 72h after first event so 72h lookback is complete; stop 24h before last event so future window is complete
  const firstHourMs = Math.ceil((events[0].peakMs + 72 * HOUR_MS) / HOUR_MS) * HOUR_MS;
  const lastHourMs = Math.floor((events[events.length - 1].peakMs - 24 * HOUR_MS) / HOUR_MS) * HOUR_MS;

  const samples: HourlySampleRow[] = [];
  let left72 = 0;
  let rightPast = 0;
  let futureLeft = 0;
  let futureRight = 0;
  let lastMPlusMs: number | null = null;

  for (let t = firstHourMs; t <= lastHourMs; t += HOUR_MS) {
    while (rightPast < events.length && events[rightPast].peakMs <= t) {
      if (events[rightPast].isMPlus) {
        lastMPlusMs = events[rightPast].peakMs;
      }
      rightPast++;
    }
    while (left72 < rightPast && events[left72].peakMs <= t - 72 * HOUR_MS) {
      left72++;
    }

    while (futureLeft < events.length && events[futureLeft].peakMs <= t) {
      futureLeft++;
    }
    if (futureRight < futureLeft) futureRight = futureLeft;
    while (futureRight < events.length && events[futureRight].peakMs <= t + 24 * HOUR_MS) {
      futureRight++;
    }

    // Check binary target in (t, t + 24h]
    let target: 0 | 1 = 0;
    for (let k = futureLeft; k < futureRight; k++) {
      if (events[k].isMPlus) {
        target = 1;
        break;
      }
    }

    // Strictly causal past statistics across [left72, rightPast)
    let max1h = 1.5e-7;
    let max6h = 1.5e-7;
    let max24h = 1.5e-7;
    let sum24h = 0;
    let count24h = 0;
    const logVals24h: number[] = [];
    let cCount24h = 0;
    let cCount72h = 0;
    let mPlusCount24h = 0;
    let mPlusCount72h = 0;
    let latestBg = 1.5e-7;

    for (let k = left72; k < rightPast; k++) {
      const ev = events[k];
      if (ev.backgroundFluxWm2) latestBg = ev.backgroundFluxWm2;
      const ageMs = t - ev.peakMs;

      if (ev.classLetter === 'C') cCount72h++;
      if (ev.isMPlus) mPlusCount72h++;

      if (ageMs <= 24 * HOUR_MS) {
        if (ev.classLetter === 'C') cCount24h++;
        if (ev.isMPlus) mPlusCount24h++;
        if (ev.peakFluxWm2 > max24h) max24h = ev.peakFluxWm2;
        sum24h += ev.peakFluxWm2;
        count24h++;
        logVals24h.push(Math.log10(Math.max(1e-9, ev.peakFluxWm2)));
        if (ageMs <= 6 * HOUR_MS && ev.peakFluxWm2 > max6h) max6h = ev.peakFluxWm2;
        if (ageMs <= HOUR_MS && ev.peakFluxWm2 > max1h) max1h = ev.peakFluxWm2;
      }
    }

    // Quiescent floor from latest reported solar X-ray background when window has few flares
    const bgFloor = Math.max(1e-8, latestBg);
    max1h = Math.max(max1h, bgFloor);
    max6h = Math.max(max6h, bgFloor);
    max24h = Math.max(max24h, bgFloor);

    const mean24h = count24h > 0 ? Math.max(bgFloor, sum24h / count24h) : bgFloor;
    const logMean24h = Math.log10(mean24h);
    const logMax1h = Math.log10(max1h);
    const logMax6h = Math.log10(max6h);
    const logMax24h = Math.log10(max24h);

    let fluxStd24h = 0;
    if (logVals24h.length > 1) {
      const m = logVals24h.reduce((s, v) => s + v, 0) / logVals24h.length;
      const variance = logVals24h.reduce((s, v) => s + (v - m) ** 2, 0) / logVals24h.length;
      fluxStd24h = Math.sqrt(variance);
    }

    const fluxTrend6h = logMax6h - logMean24h;
    const hoursSinceLastMPlus =
      lastMPlusMs !== null ? Math.min(168, (t - lastMPlusMs) / HOUR_MS) : 168;

    const yesterdayStrongestClass: HourlySampleRow['yesterdayStrongestClass'] =
      mPlusCount24h > 0
        ? 'M_PLUS'
        : max24h >= 5e-6
          ? 'C5_PLUS'
          : cCount24h > 0
            ? 'C_LOW'
            : 'QUIET';

    samples.push({
      timestampMs: t,
      timestampIso: new Date(t).toISOString(),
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
      targetMPlusNext24h: target,
      yesterdayStrongestClass,
      cCount24h,
      mPlusCount24h,
      maxFlux24h: max24h,
    });
  }

  return {
    samples,
    events,
    provenance: {
      sources: [
        ...loadedCsvs.map((c) => c.sourceUrl),
        'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json',
      ],
      totalRawEvents,
      validEvents: events.length,
      rejectedEvents,
      calibrationNote:
        'NOAA NGDC v1-0-1 science-quality GOES-16/GOES-18 XRS irradiance catalog (consistent GOES-R calibration scale, avoiding pre-GOES-16 SWPC 0.7 scaling discontinuity).',
      dateStartIso: samples[0]?.timestampIso ?? '',
      dateEndIso: samples[samples.length - 1]?.timestampIso ?? '',
    },
  };
}
