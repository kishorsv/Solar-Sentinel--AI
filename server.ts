import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { solarRouter } from './server/routes/solar.ts';
import { modelRouter, startModelScoringScheduler } from './server/routes/model.ts';
import { intelligenceRouter } from './server/routes/intelligence.ts';
import { fastapiContractRouter } from './server/routes/fastapiContract.ts';
import { startNoaaAutoRefresh } from './server/services/noaaService.ts';
import { startNasaAutoRefresh } from './server/services/nasaService.ts';
import { startSpaceWeatherAutoRefresh } from './server/services/spaceWeatherService.ts';
import { trackApiRequest, trackRateLimitHit } from './server/services/systemMetricsService.ts';

dotenv.config();

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '100kb' }));

// Simple sliding-window in-memory rate limiter for /api/* routes
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 120;

app.use('/api', (req, res, next) => {
  trackApiRequest();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const timestamps = (rateBuckets.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    trackRateLimitHit();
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

app.use('/api/solar', solarRouter);
app.use('/api/model', modelRouter);
app.use('/api', intelligenceRouter);
app.use('/api/v1', fastapiContractRouter);
app.use('/', fastapiContractRouter);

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
    startNoaaAutoRefresh();
    startNasaAutoRefresh();
    startSpaceWeatherAutoRefresh();
    startModelScoringScheduler();
  });
}

void startServer();

