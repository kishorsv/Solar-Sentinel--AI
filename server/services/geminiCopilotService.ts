import { GoogleGenAI } from '@google/genai';
import type { CopilotChatResponse } from '../../src/types/solar.ts';
import { getSolarIntelligence } from '../solarService.ts';
import { getSpaceWeatherEnvironment, recordJobFailure } from './spaceWeatherService.ts';

const COPILOT_MODEL = 'gemini-4-hydrogen';

export interface CopilotHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable the Solar Intelligence Copilot.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function askSolarCopilot(params: {
  message: string;
  history?: CopilotHistoryTurn[];
}): Promise<CopilotChatResponse> {
  const cleanMessage = params.message.trim().slice(0, 1500);
  if (!cleanMessage) {
    throw new Error('Message cannot be empty.');
  }

  const ai = getGeminiClient();

  const [telemetry, spaceWeather] = await Promise.all([
    getSolarIntelligence(false),
    getSpaceWeatherEnvironment(false).catch(() => null),
  ]);

  const currentFlux = telemetry.currentFlux;
  const pred = telemetry.prediction;
  const evalSummary = telemetry.evaluation;
  const recentMx = telemetry.recentFlares
    .filter((f) => f.classLetter === 'M' || f.classLetter === 'X')
    .slice(0, 5)
    .map(
      (f) =>
        `${f.flareClass} at ${f.maxTime.slice(0, 16).replace('T', ' ')} UTC (Region ${
          f.region ? `AR ${f.region}` : 'unassigned'
        }, source: ${f.source})`
    );

  const systemInstruction = `You are the Solar Sentinel AI Space-Weather Copilot for the STARFORGE SW-2 early warning command center.

STRICT SCIENTIFIC GROUNDING RULES:
1. Clearly separate LIVE OBSERVATIONS (measured right now by NOAA GOES / L1 RTSW / Planetary Kp) from PROBABILISTIC FORECASTS (24-hour M1.0+ probability predicted by Solar Sentinel GBDT).
2. Cite exact values, UTC timestamps, and source attribution from the telemetry context below. Never invent or guess numbers. If a feed (e.g., NASA DONKI CME/GST) is listed as unavailable or rate-limited, explicitly state that it is unavailable right now rather than estimating or fabricating CME arrival times.
3. Never assume every solar flare automatically causes a geomagnetic storm or satellite collision: explain the distinct physical regimes clearly (X-ray R-scale ionospheric blackout vs >=10 MeV Proton S-scale radiation vs Earth-directed CME + southward IMF Bz G-scale geomagnetic storm).
4. Explain evaluation metrics (Brier score, Brier Skill Score vs Persistence baseline, calibration reliability, True Skill Statistic TSS) and model limitations honestly, referring only to the verified holdout metrics in the context below.
5. Keep answers concise, structured with clean bullet points, operationally clear, and within ~220 words unless the operator asks for deeper technical detail.

=== LIVE TELEMETRY & MODEL GROUNDING CONTEXT ===
[OBSERVATIONS — CURRENT CONDITIONS]
- Latest GOES X-Ray Observation (${currentFlux.timeTag}): Class ${currentFlux.flareClass}, long channel 0.1–0.8 nm = ${currentFlux.longFluxWm2.toExponential(2)} W/m^2, short channel = ${currentFlux.shortFluxWm2.toExponential(2)} W/m^2, satellite GOES-${currentFlux.satellite}.
- Active Sunspot Regions on Solar Disk: ${telemetry.activeRegions.length} regions. Top regions: ${
    telemetry.activeRegions
      .slice(0, 3)
      .map((r) => `AR ${r.region} (${r.magClass}, ${r.location}, area ${r.area} uh)`)
      .join('; ') || 'None currently numbered'
  }.
- Recent M/X-Class Flares (trailing 31d): ${recentMx.length > 0 ? recentMx.join('; ') : 'None observed in trailing 31d'}.
- Official NOAA Scales: R${spaceWeather?.current.rScaleCurrent ?? currentFlux.rScaleCurrent} (${
    spaceWeather?.current.rScaleText ?? currentFlux.rScaleText
  }), S${spaceWeather?.current.sScaleCurrent ?? 0} (${
    spaceWeather?.current.sScaleText ?? 'unknown'
  }), G${spaceWeather?.current.gScaleCurrent ?? 0} (${
    spaceWeather?.current.gScaleText ?? 'unknown'
  }).
- L1 Solar Wind & IMF (${spaceWeather?.current.l1Source ?? 'N/A'} @ ${
    spaceWeather?.current.l1Timestamp ?? 'N/A'
  }): Speed = ${
    spaceWeather?.current.protonSpeedKms !== null && spaceWeather?.current.protonSpeedKms !== undefined
      ? `${Math.round(spaceWeather.current.protonSpeedKms)} km/s`
      : 'Unavailable'
  }, Density = ${
    spaceWeather?.current.protonDensityCm3 !== null && spaceWeather?.current.protonDensityCm3 !== undefined
      ? `${spaceWeather.current.protonDensityCm3.toFixed(1)} /cm^3`
      : 'Unavailable'
  }, IMF Bt = ${
    spaceWeather?.current.imfBtNt !== null && spaceWeather?.current.imfBtNt !== undefined
      ? `${spaceWeather.current.imfBtNt.toFixed(1)} nT`
      : 'Unavailable'
  }, IMF Bz = ${
    spaceWeather?.current.imfBzGsmNt !== null && spaceWeather?.current.imfBzGsmNt !== undefined
      ? `${spaceWeather.current.imfBzGsmNt.toFixed(1)} nT`
      : 'Unavailable'
  }.
- Planetary Kp (${spaceWeather?.current.kpTimestamp ?? 'N/A'}): ${
    spaceWeather?.current.kpIndex !== null && spaceWeather?.current.kpIndex !== undefined
      ? spaceWeather.current.kpIndex.toFixed(2)
      : 'Unavailable'
  }.
- GOES Magnetometer Hp: ${
    spaceWeather?.current.goesMagHpNt !== null && spaceWeather?.current.goesMagHpNt !== undefined
      ? `${spaceWeather.current.goesMagHpNt.toFixed(1)} nT`
      : 'Unavailable'
  }; GOES Protons >=10 MeV = ${
    spaceWeather?.current.proton10MeV !== null && spaceWeather?.current.proton10MeV !== undefined
      ? `${spaceWeather.current.proton10MeV.toFixed(2)} pfu`
      : 'Unavailable'
  }.
- NASA DONKI CME Feed Status: ${spaceWeather?.sources.nasaCme.status ?? 'unavailable'} (${
    spaceWeather?.sources.nasaCme.detail ?? 'Unavailable'
  }). Recent CME count (14d): ${spaceWeather?.recentCmes.length ?? 0}.

[FORECAST — 24-HOUR AI PROBABILITY MODEL (${pred.modelVersion ?? 'solar-sentinel-gbdt-v2.0'})]
- Predicted 24h M1.0+ Probability: ${(pred.predictedProbability24h * 100).toFixed(1)}% (95% CI: ${(
    pred.confidenceInterval95[0] * 100
  ).toFixed(1)}%–${(pred.confidenceInterval95[1] * 100).toFixed(1)}%)
- Persistence Baseline (last 24h proxy): ${(pred.persistenceBaseline24h * 100).toFixed(1)}%
- Risk Classification Tier: ${pred.riskLevel}
- Top Model Feature Drivers: ${pred.contributingFactors
    .slice(0, 4)
    .map((f) => `${f.label}=${f.formattedValue} (${f.direction})`)
    .join('; ')}
- Untouched Holdout Test Metrics (n=${evalSummary.testSamples}, positive rate ${(
    evalSummary.testPositiveRate * 100
  ).toFixed(1)}%): AI Brier=${evalSummary.aiMetrics.brierScore.toFixed(
    4
  )} vs Persistence Brier=${evalSummary.persistenceMetrics.brierScore.toFixed(
    4
  )} (BSS ${((evalSummary.aiMetrics.brierSkillScore ?? 0) * 100).toFixed(
    1
  )}%), AI TSS=${evalSummary.aiMetrics.tss.toFixed(3)} vs Persistence TSS=${evalSummary.persistenceMetrics.tss.toFixed(
    3
  )}, ROC-AUC=${evalSummary.aiMetrics.rocAuc.toFixed(3)}.
- Key Model Limitations: ${evalSummary.limitations.join(' | ')}`;

  const sanitizedHistory = (params.history ?? [])
    .filter(
      (h) =>
        (h.role === 'user' || h.role === 'assistant') &&
        typeof h.content === 'string' &&
        h.content.trim().length > 0
    )
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'Operator' : 'Copilot'}: ${h.content.trim().slice(0, 800)}`);

  const combinedPrompt =
    sanitizedHistory.length > 0
      ? `Previous conversation:\n${sanitizedHistory.join('\n')}\n\nOperator: ${cleanMessage}`
      : cleanMessage;

  try {
    const response = await ai.models.generateContent({
      model: COPILOT_MODEL,
      contents: combinedPrompt,
      config: {
        systemInstruction,
      },
    });

    const reply = (response.text ?? '').trim();
    if (!reply) {
      throw new Error('Gemini returned an empty response. Please try again.');
    }

    return {
      reply,
      model: COPILOT_MODEL,
      generatedAt: new Date().toISOString(),
      contextSnapshot: {
        observationTimestamp: currentFlux.timeTag,
        flareClass: currentFlux.flareClass,
        predictedProbabilityPct: Number((pred.predictedProbability24h * 100).toFixed(1)),
        riskLevel: pred.riskLevel,
        kpIndex: spaceWeather?.current.kpIndex ?? null,
        cmeStatus: spaceWeather?.sources.nasaCme.status ?? 'unavailable',
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordJobFailure('GeminiCopilot', msg);
    throw new Error(`Gemini Copilot error: ${msg}`);
  }
}
