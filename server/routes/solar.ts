import express from 'express';
import { getSolarIntelligence } from '../solarService.ts';
import { getNoaaXrayTelemetry } from '../services/noaaService.ts';
import { getNasaFlareEvents } from '../services/nasaService.ts';

export const solarRouter = express.Router();

// GET /api/solar/xray - Real-time NOAA GOES primary 1-day X-ray observations
solarRouter.get('/xray', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await getNoaaXrayTelemetry(forceRefresh);
    res.setHeader('Cache-Control', 'public, max-age=20');
    res.json(data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to fetch NOAA GOES X-ray observations.';
    console.error('[API /api/solar/xray] Error:', message);
    res.status(503).json({
      error: message,
      timestamp: new Date().toISOString(),
    });
  }
});

// GET /api/solar/flares - NASA DONKI solar flare event records with date & class filtering
solarRouter.get('/flares', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await getNasaFlareEvents({
      startDate: req.query.startDate,
      endDate: req.query.endDate,
      classFilter: req.query.classFilter,
      forceRefresh,
    });
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to fetch NASA DONKI flare events.';
    console.error('[API /api/solar/flares] Error:', message);
    res.status(503).json({
      error: message,
      timestamp: new Date().toISOString(),
    });
  }
});

// GET /api/solar/intelligence - Combined telemetry & calibrated ML evaluation
solarRouter.get('/intelligence', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await getSolarIntelligence(forceRefresh);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to fetch live solar telemetry.';
    console.error('[API /api/solar/intelligence] Error:', message);
    res.status(503).json({
      error: message,
      timestamp: new Date().toISOString(),
    });
  }
});

// GET /api/solar/report.csv - Export out-of-time ML evaluation history as CSV
solarRouter.get('/report.csv', async (_req, res) => {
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
