import type {
  AlertEvaluateResponse,
  EvaluatedAlertCandidate,
  RiskLevel,
} from '../../src/types/solar.ts';
import { getSolarIntelligence } from '../solarService.ts';
import { getSpaceWeatherEnvironment, recordJobFailure } from './spaceWeatherService.ts';

export interface AlertRuleInput {
  id: string;
  name: string;
  probabilityThreshold: number;
  minFlareClass: 'C5' | 'M1' | 'M5' | 'X1';
  emailNotify: boolean;
  active: boolean;
}

const processorStats = {
  evaluationsRun: 0,
  candidatesGenerated: 0,
  lastEvaluatedAt: null as string | null,
};

export function getAlertProcessorStats() {
  return {
    ...processorStats,
    emailDeliveryMode: 'Firestore Preference & Notification Queue Logged (No Unconfigured SMTP)',
  };
}

function classThresholdRank(cls: 'C5' | 'M1' | 'M5' | 'X1'): number {
  switch (cls) {
    case 'C5':
      return 5e-6;
    case 'M1':
      return 1e-5;
    case 'M5':
      return 5e-5;
    case 'X1':
      return 1e-4;
  }
}

export async function evaluateUserAlertsServerSide(params: {
  rules: AlertRuleInput[];
  emailNotificationsEnabled: boolean;
  includeManualFallback?: boolean;
}): Promise<AlertEvaluateResponse> {
  const evaluatedAt = new Date().toISOString();
  processorStats.evaluationsRun++;
  processorStats.lastEvaluatedAt = evaluatedAt;

  try {
    const [telemetry, spaceWeather] = await Promise.all([
      getSolarIntelligence(false),
      getSpaceWeatherEnvironment(false).catch(() => null),
    ]);

    const forecastProbPct = Number(
      (telemetry.prediction.predictedProbability24h * 100).toFixed(2)
    );
    const forecastRiskLevel: RiskLevel = telemetry.prediction.riskLevel;
    const hourWindow = telemetry.fetchedAt.slice(0, 13);
    const activeRules = params.rules.filter((r) => r && r.active);
    const candidates: EvaluatedAlertCandidate[] = [];

    // 1. Forecast threshold evaluation (Forecast Alert)
    for (const rule of activeRules) {
      if (forecastProbPct >= rule.probabilityThreshold) {
        candidates.push({
          alertId: rule.id,
          alertName: `${rule.name} (24h Forecast)`,
          dedupeKey: `forecast_${rule.id}_${hourWindow}`,
          eventType: 'forecast',
          sourceTimestamp: telemetry.fetchedAt,
          riskLevel: forecastRiskLevel,
          probabilityPct: forecastProbPct,
          channel:
            rule.emailNotify && params.emailNotificationsEnabled ? 'email' : 'dashboard',
          message: `24h AI probability (${forecastProbPct.toFixed(1)}%, ${forecastRiskLevel}) exceeded rule threshold (${rule.probabilityThreshold}%).`,
        });
      }
    }

    // 2. Observed space-weather event evaluation (Observed Event)
    // Check live observed flare events within the last 12 hours matching active rule flare classes
    const twelveHoursAgoMs = Date.now() - 12 * 3600 * 1000;
    const recentStrongFlares = telemetry.recentFlares.filter((f) => {
      const tMs = Date.parse(f.maxTime || f.beginTime);
      return Number.isFinite(tMs) && tMs >= twelveHoursAgoMs && f.peakFluxWm2 >= 5e-6;
    });

    for (const flare of recentStrongFlares.slice(0, 3)) {
      const matchingRule = activeRules.find(
        (r) => flare.peakFluxWm2 >= classThresholdRank(r.minFlareClass)
      );
      if (matchingRule) {
        const obsRisk: RiskLevel =
          flare.classLetter === 'X'
            ? 'Critical'
            : flare.classLetter === 'M'
              ? 'High'
              : 'Moderate';
        candidates.push({
          alertId: matchingRule.id,
          alertName: `Observed ${flare.flareClass} Flare (${flare.source})`,
          dedupeKey: `obs_flare_${flare.id}_${matchingRule.id}`,
          eventType: 'observed_event',
          sourceTimestamp: flare.maxTime || flare.beginTime,
          riskLevel: obsRisk,
          probabilityPct: forecastProbPct,
          channel:
            matchingRule.emailNotify && params.emailNotificationsEnabled
              ? 'email'
              : 'dashboard',
          message: `Observed ${flare.flareClass} eruption peaked at ${(flare.maxTime || flare.beginTime)
            .slice(0, 16)
            .replace('T', ' ')} UTC (${flare.peakFluxWm2.toExponential(2)} W/m^2). Matched rule "${matchingRule.name}" (${matchingRule.minFlareClass}+).`,
        });
      }
    }

    // Check observed geomagnetic storm Kp >= 5 or NOAA S1+ proton event
    const kpNow = spaceWeather?.current.kpIndex ?? null;
    const sScaleNow = spaceWeather?.current.sScaleCurrent ?? 0;
    if (kpNow !== null && kpNow >= 5) {
      candidates.push({
        alertId: 'obs_kp_storm',
        alertName: `Observed Geomagnetic Storm (Kp ${kpNow.toFixed(1)})`,
        dedupeKey: `obs_kp_${hourWindow}`,
        eventType: 'observed_event',
        sourceTimestamp: spaceWeather?.current.kpTimestamp ?? evaluatedAt,
        riskLevel: kpNow >= 7 ? 'Critical' : 'High',
        probabilityPct: forecastProbPct,
        channel: params.emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Observed NOAA Planetary Kp reached ${kpNow.toFixed(2)} (NOAA G${
          spaceWeather?.current.gScaleCurrent ?? 1
        }). Monitor GNSS & high-latitude power grids.`,
      });
    }
    if (sScaleNow >= 1) {
      candidates.push({
        alertId: 'obs_proton_storm',
        alertName: `Observed Proton Radiation Event (S${sScaleNow})`,
        dedupeKey: `obs_proton_${hourWindow}`,
        eventType: 'observed_event',
        sourceTimestamp: spaceWeather?.current.protonTimestamp ?? evaluatedAt,
        riskLevel: sScaleNow >= 3 ? 'Critical' : 'High',
        probabilityPct: forecastProbPct,
        channel: params.emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Observed GOES >=10 MeV proton flux reached ${
          spaceWeather?.current.proton10MeV?.toFixed(2) ?? 'elevated'
        } pfu (NOAA S${sScaleNow}).`,
      });
    }

    // 3. Optional manual verification log when operator triggers check explicitly & nothing matched
    if (candidates.length === 0 && params.includeManualFallback) {
      candidates.push({
        alertId: 'manual_check',
        alertName: 'Threshold Verification Check',
        dedupeKey: `manual_${hourWindow}`,
        eventType: 'manual_check',
        sourceTimestamp: telemetry.fetchedAt,
        riskLevel: forecastRiskLevel,
        probabilityPct: forecastProbPct,
        channel: 'dashboard',
        message: `Verified 24h AI probability (${forecastProbPct.toFixed(1)}%, ${forecastRiskLevel}) & current space weather (Kp ${
          kpNow !== null ? kpNow.toFixed(2) : 'N/A'
        }). No alert thresholds exceeded.`,
      });
    }

    processorStats.candidatesGenerated += candidates.length;

    const forecastCount = candidates.filter((c) => c.eventType === 'forecast').length;
    const observedCount = candidates.filter((c) => c.eventType === 'observed_event').length;

    return {
      evaluatedAt,
      observationTimestamp: telemetry.currentFlux.timeTag,
      forecastProbabilityPct: forecastProbPct,
      forecastRiskLevel,
      candidates,
      summary:
        observedCount > 0 || forecastCount > 0
          ? `Server evaluation generated ${forecastCount} forecast alert(s) and ${observedCount} observed event alert(s).`
          : 'No forecast rules or observed flare/storm thresholds exceeded in the current evaluation window.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordJobFailure('AlertEngine', msg);
    throw err;
  }
}
