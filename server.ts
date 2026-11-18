import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getSolarIntelligence } from './server/solarService.ts';

dotenv.config();

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '100kb' }));

// Simple sliding-window in-memory rate limiter for /api/* routes
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 120;

app.use('/api', (req, res, next) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const timestamps = (rateBuckets.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    res.status(429).json({
      error: 'Too many requests to Solar Sentinel API. Please retry in 60 seconds.',
    });
    return;
  }
  timestamps.push(now);
  rateBuckets.set(ip, timestamps);
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'solar-sentinel-ai',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/solar/intelligence', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await getSolarIntelligence(forceRefresh);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch live solar telemetry.';
    console.error('[API /api/solar/intelligence] Error:', message);
    res.status(503).json({
      error: message,
      timestamp: new Date().toISOString(),
    });
  }
});

app.get('/api/solar/report.csv', async (_req, res) => {
  try {
    const data = await getSolarIntelligence(false);
    const lines = [
      'timestamp,actual_m_plus_next_24h,ai_probability,persistence_probability,c_count_past_24h,m_count_past_24h,max_flux_past_24h_wm2',
      ...data.evaluation.backtestTimeline.map(
        (b) =>
          `${b.timestamp},${b.actualMPlusNext24h},${b.aiProbability},${b.persistenceProbability},${b.cCountPast24h},${b.mCountPast24h},${b.maxFluxPast24h.toExponential(3)}`
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="solar-sentinel-evaluation-${data.fetchedAt.slice(0, 10)}.csv"`
    );
    res.send(lines.join('\n'));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate CSV report.';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Solar Sentinel AI server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
