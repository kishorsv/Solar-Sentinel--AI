import express from 'express';
import { getNasaFlareEvents } from '../services/nasaService.ts';
import { askSolarCopilot, type CopilotHistoryTurn } from '../services/geminiCopilotService.ts';
import { evaluateUserAlertsServerSide, type AlertRuleInput } from '../services/alertEngineService.ts';
import { getSpaceWeatherEnvironment } from '../services/spaceWeatherService.ts';
import { collectAdminSystemMetrics, trackRateLimitHit, trackServerError } from '../services/systemMetricsService.ts';
import { verifyFirebaseAdminBearerToken } from '../utils/firebaseAuthVerify.ts';

export const intelligenceRouter = express.Router();

// Per-IP tighter rate limit specifically for Gemini Copilot calls (20 req / 2 min)
const copilotBuckets = new Map<string, number[]>();
const COPILOT_WINDOW_MS = 2 * 60 * 1000;
const COPILOT_MAX_REQUESTS = 20;

function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === '') return 'N/A';
  const s = String(raw);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// GET /api/solar/space-weather - Live NOAA RTSW, Kp, GOES Mag/Protons, NASA CME/GST & Impact Assessments
intelligenceRouter.get('/solar/space-weather', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await getSpaceWeatherEnvironment(forceRefresh);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(data);
  } catch (err) {
    trackServerError();
    const message =
      err instanceof Error ? err.message : 'Unable to fetch space-weather environment telemetry.';
    console.error('[API /api/solar/space-weather] Error:', message);
    res.status(503).json({ error: message });
  }
});

// GET /api/solar/events.csv - Download filtered solar flare catalog CSV report with honest N/A fields
intelligenceRouter.get('/solar/events.csv', async (req, res) => {
  try {
    const data = await getNasaFlareEvents({
      startDate: req.query.startDate,
      endDate: req.query.endDate,
      classFilter: req.query.classFilter,
    });
    const list =
      data.events.length > 0 || data.status === 'live'
        ? data.events
        : data.supplementalNoaaEvents;

    const searchQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const filtered = searchQ
      ? list.filter(
          (f) =>
            f.classType.toLowerCase().includes(searchQ) ||
            f.source.toLowerCase().includes(searchQ) ||
            (f.activeRegionNum ? String(f.activeRegionNum).includes(searchQ) : false) ||
            (f.sourceLocation ? f.sourceLocation.toLowerCase().includes(searchQ) : false)
        )
      : list;

    const header =
      'id,begin_time_utc,peak_time_utc,end_time_utc,flare_class,peak_flux_wm2,active_region,location,source,reference_link';
    const rows = filtered.map((ev) =>
      [
        escapeCsvCell(ev.id),
        escapeCsvCell(ev.beginTime),
        escapeCsvCell(ev.peakTime),
        escapeCsvCell(ev.endTime),
        escapeCsvCell(ev.classType),
        escapeCsvCell(ev.peakFluxWm2 !== null ? ev.peakFluxWm2.toExponential(3) : null),
        escapeCsvCell(ev.activeRegionNum !== null ? `AR ${ev.activeRegionNum}` : null),
        escapeCsvCell(ev.sourceLocation),
        escapeCsvCell(ev.source),
        escapeCsvCell(ev.link),
      ].join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="solar-sentinel-events-${data.query.startDate}-to-${data.query.endDate}.csv"`
    );
    res.send([header, ...rows].join('\n'));
  } catch (err) {
    trackServerError();
    const message = err instanceof Error ? err.message : 'Unable to generate flare events CSV.';
    res.status(500).json({ error: message });
  }
});

// POST /api/copilot/chat - Server-side Gemini Solar Intelligence Copilot grounded in live telemetry
intelligenceRouter.post('/copilot/chat', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const timestamps = (copilotBuckets.get(ip) ?? []).filter((t) => now - t < COPILOT_WINDOW_MS);
  if (timestamps.length >= COPILOT_MAX_REQUESTS) {
    trackRateLimitHit();
    res.status(429).json({
      error: 'Copilot rate limit reached (20 requests per 2 minutes). Please wait shortly before sending another question.',
    });
    return;
  }
  timestamps.push(now);
  copilotBuckets.set(ip, timestamps);

  const body = req.body as { message?: unknown; history?: unknown } | undefined;
  const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) {
    res.status(400).json({ error: 'A non-empty question message is required.' });
    return;
  }
  if (rawMessage.length > 1500) {
    res.status(400).json({ error: 'Question must be 1,500 characters or fewer.' });
    return;
  }

  const rawHistory = Array.isArray(body?.history) ? body.history : [];
  const history: CopilotHistoryTurn[] = rawHistory
    .filter(
      (item): item is CopilotHistoryTurn =>
        Boolean(item) &&
        typeof item === 'object' &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string'
    )
    .slice(-8);

  try {
    const result = await askSolarCopilot({ message: rawMessage, history });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Solar Copilot request failed.';
    if (message.includes('GEMINI_API_KEY is not configured')) {
      res.status(503).json({ error: message });
      return;
    }
    trackServerError();
    console.error('[API /api/copilot/chat] Error:', message);
    res.status(502).json({ error: message });
  }
});

// POST /api/alerts/evaluate - Server-side evaluation of Forecast Rules & Observed Space-Weather Events
intelligenceRouter.post('/alerts/evaluate', async (req, res) => {
  const body = (req.body ?? {}) as {
    rules?: unknown;
    emailNotificationsEnabled?: unknown;
    includeManualFallback?: unknown;
  };
  const rawRules = Array.isArray(body.rules) ? body.rules : [];
  const rules: AlertRuleInput[] = rawRules
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .slice(0, 30)
    .map((r, idx) => ({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 128) : `rule_${idx}`,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : 'Custom Rule',
      probabilityThreshold:
        typeof r.probabilityThreshold === 'number' && Number.isFinite(r.probabilityThreshold)
          ? Math.min(99, Math.max(1, r.probabilityThreshold))
          : 35,
      minFlareClass:
        r.minFlareClass === 'C5' ||
        r.minFlareClass === 'M1' ||
        r.minFlareClass === 'M5' ||
        r.minFlareClass === 'X1'
          ? r.minFlareClass
          : 'M1',
      emailNotify: Boolean(r.emailNotify),
      active: r.active !== false,
    }));

  try {
    const evaluation = await evaluateUserAlertsServerSide({
      rules,
      emailNotificationsEnabled: Boolean(body.emailNotificationsEnabled),
      includeManualFallback: Boolean(body.includeManualFallback),
    });
    res.json(evaluation);
  } catch (err) {
    trackServerError();
    const message = err instanceof Error ? err.message : 'Server alert evaluation failed.';
    res.status(503).json({ error: message });
  }
});

// GET /api/admin/system-metrics - Admin RBAC protected operational telemetry (zero PII / secrets)
intelligenceRouter.get('/admin/system-metrics', async (req, res) => {
  try {
    await verifyFirebaseAdminBearerToken(req.headers.authorization);
  } catch (err) {
    const status =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode: number }).statusCode)
        : 401;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Unauthorized admin request.',
    });
    return;
  }

  try {
    const metrics = await collectAdminSystemMetrics();
    res.json(metrics);
  } catch (err) {
    trackServerError();
    const message = err instanceof Error ? err.message : 'Failed to collect system metrics.';
    res.status(500).json({ error: message });
  }
});
