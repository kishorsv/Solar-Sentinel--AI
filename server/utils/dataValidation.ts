export interface FetchRetryResult<T> {
  data: T | null;
  error: string | null;
  statusCode: number | null;
  attempts: number;
}

export interface ValidatedNoaaXraySample {
  timestamp: string;
  timestampMs: number;
  satellite: number;
  energy: '0.1-0.8nm' | '0.05-0.4nm';
  fluxWm2: number;
}

export function parseValidTimestampMs(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const s = raw.trim();
  const normalized =
    s.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(s) ? s : `${s}Z`;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) return null;
  // Reject implausible timestamps before 1975 or > 24h in the future
  if (ms < Date.UTC(1975, 0, 1) || ms > Date.now() + 24 * 3600 * 1000) {
    return null;
  }
  return ms;
}

export function ensureIsoUtc(raw: unknown): string | null {
  const ms = parseValidTimestampMs(raw);
  if (ms === null) return null;
  return new Date(ms).toISOString();
}

export function isValidFluxMeasurement(raw: unknown): raw is number {
  return (
    typeof raw === 'number' &&
    Number.isFinite(raw) &&
    raw > 0 &&
    raw < 1.0
  );
}

export function fluxToFlareClass(fluxWm2: number | null | undefined): string {
  if (fluxWm2 === null || fluxWm2 === undefined || !Number.isFinite(fluxWm2) || fluxWm2 <= 0) {
    return 'Unknown';
  }
  if (fluxWm2 >= 1e-4) return `X${(fluxWm2 / 1e-4).toFixed(1)}`;
  if (fluxWm2 >= 1e-5) return `M${(fluxWm2 / 1e-5).toFixed(1)}`;
  if (fluxWm2 >= 1e-6) return `C${(fluxWm2 / 1e-6).toFixed(1)}`;
  if (fluxWm2 >= 1e-7) return `B${(fluxWm2 / 1e-7).toFixed(1)}`;
  return `A${Math.max(0.1, fluxWm2 / 1e-8).toFixed(1)}`;
}

export function parseFlareClass(
  classStr: unknown,
  fallbackFlux?: number | null
): {
  flareClass: string;
  letter: 'A' | 'B' | 'C' | 'M' | 'X';
  magnitude: number;
  fluxWm2: number | null;
} {
  const clean = typeof classStr === 'string' ? classStr.trim().toUpperCase() : '';
  const match = clean.match(/^([ABCMX])(\d+(?:\.\d+)?)$/);
  const scaleMap: Record<'A' | 'B' | 'C' | 'M' | 'X', number> = {
    A: 1e-8,
    B: 1e-7,
    C: 1e-6,
    M: 1e-5,
    X: 1e-4,
  };

  if (match) {
    const letter = match[1] as 'A' | 'B' | 'C' | 'M' | 'X';
    const mag = parseFloat(match[2]);
    const validFallback = isValidFluxMeasurement(fallbackFlux) ? fallbackFlux : null;
    return {
      flareClass: `${letter}${mag.toFixed(1)}`,
      letter,
      magnitude: mag,
      fluxWm2: validFallback ?? mag * scaleMap[letter],
    };
  }

  if (isValidFluxMeasurement(fallbackFlux)) {
    const derived = fluxToFlareClass(fallbackFlux);
    return {
      flareClass: derived,
      letter: derived[0] as 'A' | 'B' | 'C' | 'M' | 'X',
      magnitude: parseFloat(derived.slice(1)) || 1.0,
      fluxWm2: fallbackFlux,
    };
  }

  return {
    flareClass: clean || 'Unknown',
    letter: 'B',
    magnitude: 1.0,
    fluxWm2: null,
  };
}

export function validateNoaaXrayRow(row: unknown): ValidatedNoaaXraySample | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const tsMs = parseValidTimestampMs(r.time_tag);
  if (tsMs === null) return null;

  // Never convert missing or non-positive measurements into zero
  if (!isValidFluxMeasurement(r.flux)) return null;

  const energy = r.energy;
  if (energy !== '0.1-0.8nm' && energy !== '0.05-0.4nm') return null;

  const sat = typeof r.satellite === 'number' && Number.isFinite(r.satellite) ? r.satellite : null;
  if (sat === null || sat <= 0) return null;

  return {
    timestamp: new Date(tsMs).toISOString(),
    timestampMs: tsMs,
    satellite: sat,
    energy,
    fluxWm2: r.flux,
  };
}

export function isObservationStale(
  observationTimestampMs: number | null,
  maxAgeMs = 15 * 60 * 1000,
  nowMs = Date.now()
): boolean {
  if (observationTimestampMs === null || !Number.isFinite(observationTimestampMs)) {
    return true;
  }
  return nowMs - observationTimestampMs > maxAgeMs;
}

export function isValidIsoDateParam(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const ms = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(ms);
}

export async function fetchJsonWithBackoff<T>(
  url: string,
  options: {
    timeoutMs?: number;
    maxRetries?: number;
    baseDelayMs?: number;
    headers?: Record<string, string>;
  } = {}
): Promise<FetchRetryResult<T>> {
  const timeoutMs = options.timeoutMs ?? 9000;
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 400;

  let lastError = 'Unknown upstream error';
  let lastStatusCode: number | null = null;
  let attempts = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    attempts = attempt + 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SolarSentinelAI/2.0',
          ...(options.headers ?? {}),
        },
      });
      clearTimeout(timer);
      lastStatusCode = res.status;

      if (!res.ok) {
        lastError = `HTTP ${res.status} ${res.statusText}`;
        // Retry 429 rate-limit and 5xx transient server errors with exponential backoff
        const shouldRetry = res.status === 429 || res.status >= 500;
        if (!shouldRetry || attempt >= maxRetries) {
          return { data: null, error: lastError, statusCode: lastStatusCode, attempts };
        }
      } else {
        const parsed = (await res.json()) as T;
        return { data: parsed, error: null, statusCode: res.status, attempts };
      }
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = `Request timed out after ${timeoutMs}ms`;
      } else {
        lastError = err instanceof Error ? err.message : String(err);
      }
      if (attempt >= maxRetries) {
        return { data: null, error: lastError, statusCode: lastStatusCode, attempts };
      }
    }

    const backoffMs = baseDelayMs * Math.pow(2, attempt);
    await new Promise((resolve) => setTimeout(resolve, backoffMs));
  }

  return { data: null, error: lastError, statusCode: lastStatusCode, attempts };
}
