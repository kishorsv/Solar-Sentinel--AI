import { motion } from 'motion/react';
import { ArrowRight, Activity, ShieldAlert, TrendingUp } from 'lucide-react';
import { SolarParticlesCanvas } from './SolarParticlesCanvas';
import type { SolarTelemetryResponse } from '../types/solar';
import heroObservatoryImg from '../assets/images/hero_solar_observatory_1795934334465.jpg';

interface HeroSectionProps {
  data: SolarTelemetryResponse | null;
  loading: boolean;
}

export function HeroSection({ data, loading }: HeroSectionProps) {
  const currentFlux = data?.currentFlux;
  const prediction = data?.prediction;
  const evaluation = data?.evaluation;

  const probPct = prediction ? (prediction.predictedProbability24h * 100).toFixed(1) : '—';
  const riskLabel = prediction?.riskLevel ?? 'Evaluating';
  const riskTone =
    riskLabel === 'Critical'
      ? 'text-rose-400'
      : riskLabel === 'High'
        ? 'text-orange-400'
        : riskLabel === 'Moderate'
          ? 'text-amber-400'
          : 'text-teal-400';

  return (
    <section id="home" className="relative overflow-hidden border-b border-slate-800/80 bg-[#05080B]">
      {/* Full-bleed solar/magnetosphere background artwork */}
      <div className="relative min-h-[78vh] flex items-center bg-gradient-to-br from-[#060A0D] via-[#0B181E] to-[#121619]">
        <img
          src={heroObservatoryImg}
          alt="Earth nightside aurora ribbons and GOES weather satellite facing an active solar corona limb"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-70"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        {/* Measured contrast scrim ensuring > 4.5:1 text legibility */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#05080B]/95 via-[#060A0D]/80 to-[#060A0D]/35"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#060A0D] via-transparent to-[#05080B]/45"
        />
        <SolarParticlesCanvas />

        <div className="relative z-10 max-w-[1320px] mx-auto w-full px-4 sm:px-6 py-20 lg:py-24">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-teal-300">
              <span>STARFORGE SW-2</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>NOAA GOES-18 X-Ray Telemetry</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>24-Hour M-Class+ Forecast</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-[#ECF4F6] leading-[1.08] [text-wrap:balance]">
              Predict Solar Activity. Protect Our Connected World.
            </h1>

            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              Real-time space weather intelligence combining live NOAA GOES X-ray flux, multi-week
              solar flare catalogs, and calibrated machine learning evaluated rigorously against
              persistence baselines.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <a
                href="#ai-predictions"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] font-semibold text-sm hover:brightness-110 transition-all whitespace-nowrap shrink-0"
              >
                Launch Intelligence Dashboard
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="#live-monitoring"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0D1318]/85 backdrop-blur-md border border-slate-700/80 text-[#ECF4F6] font-medium text-sm hover:border-teal-400/70 hover:bg-[#121C22] transition-colors whitespace-nowrap shrink-0"
              >
                Explore Live Data
              </a>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Full-width 4-column live telemetry summary row anchored below hero split */}
      <div className="bg-[#060A0D] border-t border-slate-800/80">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#0D1318] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Live Observation · GOES-{currentFlux?.satellite ?? 18}</span>
              <Activity className="w-3.5 h-3.5 text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-semibold text-[#ECF4F6] tabular-nums">
              {loading && !currentFlux
                ? 'Loading...'
                : currentFlux
                  ? `${currentFlux.longFluxWm2.toExponential(2)} `
                  : '—'}
              <span className="text-xs text-slate-400 font-normal">W/m²</span>
            </div>
            <div className="text-xs font-mono text-slate-400">
              Current class: <span className="text-teal-300 font-semibold">{currentFlux?.flareClass ?? '—'}</span>
            </div>
          </div>

          <div className="bg-[#0D1318] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>AI 24h Forecast · P(M/X Flare)</span>
              <ShieldAlert className="w-3.5 h-3.5 text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-semibold text-[#ECF4F6] tabular-nums">
              {loading && !prediction ? 'Loading...' : `${probPct}%`}
            </div>
            <div className="text-xs font-mono">
              Model risk tier:{' '}
              <span className={`font-semibold ${riskTone}`}>{riskLabel}</span>
            </div>
          </div>

          <div className="bg-[#0D1318] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Holdout Brier Score (vs Pers.)</span>
              <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
            </div>
            <div className="font-mono text-2xl font-semibold text-[#ECF4F6] tabular-nums">
              {evaluation ? evaluation.aiMetrics.brierScore.toFixed(3) : '—'}
              <span className="text-xs text-slate-400 font-normal ml-1.5">
                vs {evaluation ? evaluation.persistenceMetrics.brierScore.toFixed(3) : '—'}
              </span>
            </div>
            <div className="text-xs font-mono text-slate-400">
              Skill:{' '}
              <span className="text-sky-400">
                {evaluation?.aiMetrics.brierSkillScore !== undefined
                  ? `${(evaluation.aiMetrics.brierSkillScore * 100).toFixed(1)}%`
                  : '—'}
              </span>
            </div>
          </div>

          <div className="bg-[#0D1318] border border-slate-800/90 rounded-lg p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>True Skill Statistic (TSS)</span>
              <TrendingUp className="w-3.5 h-3.5 text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-semibold text-[#ECF4F6] tabular-nums">
              {evaluation ? evaluation.aiMetrics.tss.toFixed(3) : '—'}
              <span className="text-xs text-slate-400 font-normal ml-1.5">
                vs {evaluation ? evaluation.persistenceMetrics.tss.toFixed(3) : '—'}
              </span>
            </div>
            <div className="text-xs font-mono text-slate-400">
              Test split: {evaluation ? `${evaluation.testSamples} windows (24h embargo)` : '—'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
