import { AlertTriangle, Compass, Info, Radio, RefreshCw, Satellite, ShieldAlert, Zap } from 'lucide-react';
import { SunEarthVisualization } from './SunEarthVisualization';
import type {
  SectorImpactAssessment,
  SolarTelemetryResponse,
  SpaceWeatherEnvironmentResponse,
} from '../types/solar';

interface ImpactIntelligenceSectionProps {
  telemetry: SolarTelemetryResponse | null;
  spaceWeather: SpaceWeatherEnvironmentResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

function tierBadgeClass(tier: string): string {
  switch (tier) {
    case 'Severe':
      return 'bg-rose-500/15 text-rose-500 border-rose-500/35';
    case 'High':
      return 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/35';
    case 'Elevated':
    case 'Moderate':
      return 'bg-teal-400/15 text-teal-300 border-teal-400/35';
    case 'Unavailable':
      return 'bg-slate-500/15 text-slate-400 border-slate-500/35';
    default:
      return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35';
  }
}

function sectorIcon(id: SectorImpactAssessment['id']) {
  switch (id) {
    case 'gps_gnss':
      return Compass;
    case 'hf_radio':
      return Radio;
    case 'satellites':
      return Satellite;
    case 'power_grid':
      return Zap;
    case 'radiation_avionics':
      return ShieldAlert;
  }
}

export function ImpactIntelligenceSection({
  telemetry,
  spaceWeather,
  loading,
  onRefresh,
}: ImpactIntelligenceSectionProps) {
  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1 max-w-3xl">
          <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
            Multi-Regime Space Weather Assessment
          </p>
          <h2 className="font-display text-2xl font-semibold">
            Solar Impact Intelligence &amp; Sun–Earth Coupling
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Distinguishes instantaneous flare photon radiation (R-scale) from energetic protons (S-scale),
            CME transients, and L1 solar wind / Kp geomagnetic storms (G-scale). Never assumes a solar flare
            automatically produces a geomagnetic storm.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1318] text-xs font-semibold hover:border-teal-500 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sync Space Weather Feeds
        </button>
      </div>

      {/* Live Sun-Earth Coupling Map */}
      <SunEarthVisualization telemetry={telemetry} spaceWeather={spaceWeather} />

      {/* 4 Distinct Physical Regimes */}
      <div className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold">
            Four Distinct Space-Weather Physical Regimes
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Independent physical mechanisms monitored across NOAA GOES, DSCOVR/ACE L1, Planetary Kp, and NASA DONKI
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(spaceWeather?.physicalRegimes ?? []).map((reg) => (
            <div
              key={reg.id}
              className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-sky-500 dark:text-sky-400">{reg.scaleLabel}</div>
                  <h4 className="font-display text-base font-semibold mt-0.5">{reg.title}</h4>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-mono border shrink-0 ${tierBadgeClass(
                    reg.statusLevel
                  )}`}
                >
                  {reg.statusLevel}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                <div>
                  <div className="text-[10px] text-slate-400 font-sans">Primary Measurement</div>
                  <div className="text-teal-700 dark:text-teal-400 font-semibold mt-0.5">
                    {reg.primaryMetric}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-sans">Secondary Context</div>
                  <div className="text-slate-700 dark:text-slate-200 mt-0.5">{reg.secondaryMetric}</div>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {reg.explanation}
              </p>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                <div className="flex flex-wrap justify-between gap-2 font-mono">
                  <span>Source: {reg.sourceName}</span>
                  <span>
                    Observed:{' '}
                    {reg.observedAt ? reg.observedAt.slice(0, 16).replace('T', ' ') + ' UTC' : 'N/A'}
                  </span>
                </div>
                <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                  <Info className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0 mt-0.5" />
                  <span>{reg.limitations}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 5 Critical Infrastructure Sector Impacts */}
      <div className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold">
            Critical Infrastructure Sector Impact Intelligence
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Observed space-weather driver attribution, operational readiness notes, confidence levels, and analytical caveats
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {(spaceWeather?.sectorImpacts ?? []).map((sec) => {
            const Icon = sectorIcon(sec.id);
            return (
              <div
                key={sec.id}
                className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Icon className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0" />
                    <div>
                      <h4 className="font-display text-base font-semibold">{sec.sector}</h4>
                      <div className="text-[11px] font-mono text-slate-400">{sec.confidence}</div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded text-xs font-mono border shrink-0 ${tierBadgeClass(
                      sec.riskTier
                    )}`}
                  >
                    {sec.riskTier} Risk
                  </span>
                </div>

                <div className="text-xs bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
                  <div className="font-mono text-[11px] text-sky-500 dark:text-sky-400">
                    Drivers: {sec.primaryDrivers.join(' · ')}
                  </div>
                  <div className="text-slate-700 dark:text-slate-200">{sec.observedEvidence}</div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <strong>Guidance:</strong> {sec.operationalGuidance}
                </p>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                  <div className="flex flex-wrap justify-between gap-2 font-mono">
                    <span>{sec.sourceAttribution}</span>
                    <span>
                      {sec.observedAt ? sec.observedAt.slice(0, 16).replace('T', ' ') + ' UTC' : 'N/A'}
                    </span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-teal-300 shrink-0 mt-0.5" />
                    <span>{sec.limitationNote}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
