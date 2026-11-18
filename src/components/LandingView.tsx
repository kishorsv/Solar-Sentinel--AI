import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Compass, Cpu, Database, Radio, ShieldAlert } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SunCoronaVisualizer } from './SunCoronaVisualizer';
import { SolarParticlesCanvas } from './SolarParticlesCanvas';
import { AboutSection } from './AboutSection';
import type { SolarTelemetryResponse } from '../types/solar';

interface LandingViewProps {
  data: SolarTelemetryResponse | null;
  loading: boolean;
  onLaunchDashboard: (initialTab?: 'overview' | 'live' | 'predictions' | 'analytics') => void;
}

function useCountUp(target: number, durationMs = 900): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(target) || target <= 0) {
      setValue(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const elapsed = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setValue(target * eased);
      if (elapsed < 1) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return value;
}

export function LandingView({ data, loading, onLaunchDashboard }: LandingViewProps) {
  const flareCount = data?.recentFlares.length ?? 0;
  const activeRegionCount = data?.activeRegions.length ?? 0;
  const testWindowsCount = data?.evaluation.testSamples ?? 0;
  const probPct = data ? data.prediction.predictedProbability24h * 100 : 0;

  const animFlares = useCountUp(flareCount);
  const animRegions = useCountUp(activeRegionCount);
  const animWindows = useCountUp(testWindowsCount);
  const animProb = useCountUp(probPct);

  const previewSeries = (data?.fluxSeries24h ?? []).slice(-48).map((pt) => ({
    time: pt.timeTag.slice(11, 16),
    flux: pt.longFlux,
    flareClass: pt.flareClass,
  }));

  const steps = [
    {
      num: '01',
      title: 'Live NOAA Telemetry Ingestion',
      desc: 'Streams 1-minute GOES-18 dual-band X-ray flux, 31-day XRA flare catalogs, F10.7 cm solar radio flux, and active sunspot magnetic classes.',
      icon: Radio,
    },
    {
      num: '02',
      title: 'Causal Time-Ordered Features',
      desc: 'Builds strictly causal rolling 12h, 24h, and 72h energy integrals, flare momentum deltas, and M/X recency decay without future leakage.',
      icon: Database,
    },
    {
      num: '03',
      title: 'Calibrated 24h ML Forecasting',
      desc: 'Trains a class-weighted L2 logistic model with Platt probability scaling over a 24h-embargoed split, verified by Brier Score and TSS.',
      icon: Cpu,
    },
    {
      num: '04',
      title: 'Actionable Risk Intelligence',
      desc: 'Translates calibrated flare probabilities into Low, Moderate, High, and Critical alert thresholds with operator notification rules.',
      icon: ShieldAlert,
    },
  ];

  return (
    <div className="bg-[#050816] text-[#F5F7FF]">
      {/* 1. Full-Screen Cinematic Sun & Solar Flare Hero */}
      <section
        id="landing-hero"
        className="relative min-h-[88vh] flex items-center overflow-hidden border-b border-slate-800/70"
      >
        <img
          src="/assets/aistudio/Screenshot_2026-11-18_182821_5fb91e79.png"
          alt="Solar flare plasma field interacting with Earth magnetosphere and orbital satellite"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#050816] via-[#050816]/85 to-[#050816]/50"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#050816] via-transparent to-[#050816]/60"
        />
        <SolarParticlesCanvas />

        <div className="relative z-10 max-w-[1320px] mx-auto w-full px-4 sm:px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left Hero Copy (7 cols) */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#FFC857]">
              <span>STARFORGE SW-2</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>NOAA GOES-{data?.currentFlux.satellite ?? 18} Telemetry</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>24-Hour M-Class+ Forecast</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-[#F5F7FF] leading-[1.06] [text-wrap:balance]">
              PREDICT THE UNSEEN. PROTECT THE CONNECTED.
            </h1>

            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              AI-powered solar intelligence for a more resilient digital world. Monitor real-time
              X-ray flux, evaluate calibrated 24-hour flare probabilities, and safeguard orbital and
              terrestrial infrastructure.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => onLaunchDashboard('overview')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816] font-semibold text-sm hover:brightness-105 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                Explore Live Intelligence
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0B1026]/85 border border-slate-700/80 text-[#F5F7FF] font-medium text-sm hover:border-[#FFC857]/60 hover:bg-[#111836] transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-4 h-4 text-[#FFC857]" />
                Discover Our Mission
              </a>
            </div>
          </motion.div>

          {/* Right Animated Sun Corona Stage (5 cols) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 flex flex-col items-center"
          >
            <div className="relative w-full max-w-[420px] aspect-square rounded-2xl bg-[#0B1026]/55 border border-amber-500/20 p-4 backdrop-blur-xs">
              <SunCoronaVisualizer fluxWm2={data?.currentFlux.longFluxWm2 ?? 1e-6} />
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-xs font-mono bg-[#050816]/85 border border-slate-800/90 rounded-lg px-3 py-2">
                <span className="text-slate-300">
                  Live Flux:{' '}
                  <span className="text-[#FFC857] font-semibold">
                    {data ? data.currentFlux.flareClass : 'Syncing...'}
                  </span>
                </span>
                <span className="text-slate-400 tabular-nums">
                  {data ? `${data.currentFlux.longFluxWm2.toExponential(2)} W/m²` : '—'}
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 2. Animated Live Telemetry Statistics Strip */}
      <section className="bg-[#0B1026] border-b border-slate-800/80">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="bg-[#050816]/70 border border-slate-800/90 rounded-xl p-5 space-y-1">
            <div className="text-xs text-slate-400">24h AI M-Class+ Probability</div>
            <div className="font-mono text-3xl font-bold text-[#FFC857] tabular-nums">
              {loading && !data ? '—' : `${animProb.toFixed(1)}%`}
            </div>
            <div className="text-xs font-mono text-slate-400">
              Model risk tier: <span className="text-slate-200">{data?.prediction.riskLevel ?? '—'}</span>
            </div>
          </div>

          <div className="bg-[#050816]/70 border border-slate-800/90 rounded-xl p-5 space-y-1">
            <div className="text-xs text-slate-400">31-Day Observed Flare Catalog</div>
            <div className="font-mono text-3xl font-bold text-[#F5F7FF] tabular-nums">
              {loading && !data ? '—' : Math.round(animFlares).toLocaleString()}
            </div>
            <div className="text-xs font-mono text-slate-400">
              Deduplicated NOAA GOES &amp; XRA events
            </div>
          </div>

          <div className="bg-[#050816]/70 border border-slate-800/90 rounded-xl p-5 space-y-1">
            <div className="text-xs text-slate-400">Active Solar Disk Regions</div>
            <div className="font-mono text-3xl font-bold text-[#F5F7FF] tabular-nums">
              {loading && !data ? '—' : Math.round(animRegions)}
            </div>
            <div className="text-xs font-mono text-slate-400">
              Daily NOAA magnetogram classifications
            </div>
          </div>

          <div className="bg-[#050816]/70 border border-slate-800/90 rounded-xl p-5 space-y-1">
            <div className="text-xs text-slate-400">Out-of-Time Verification Windows</div>
            <div className="font-mono text-3xl font-bold text-[#FF7A18] tabular-nums">
              {loading && !data ? '—' : Math.round(animWindows)}
            </div>
            <div className="text-xs font-mono text-slate-400">
              TSS: {data ? data.evaluation.aiMetrics.tss.toFixed(3) : '—'} · Brier:{' '}
              {data ? data.evaluation.aiMetrics.brierScore.toFixed(3) : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* 3. How It Works Section */}
      <section id="how-it-works" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16 space-y-10">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-[#FF7A18]">
            End-to-End Intelligence Architecture
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F5F7FF] tracking-tight">
            How Solar Sentinel AI Works
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Every prediction traces directly from live orbital X-ray measurements through causal
            time-series feature engineering and calibrated probabilistic verification.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="bg-[#0B1026] border border-slate-800/90 rounded-xl p-6 space-y-4 hover:border-[#FF7A18]/45 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#FFC857]">
                    {step.num}
                  </span>
                  <Icon className="w-4 h-4 text-[#FF7A18]" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#F5F7FF]">
                  {step.title}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">{step.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Live Solar Monitoring Preview */}
      <section
        id="monitoring-preview"
        className="border-t border-slate-800/80 bg-[#0B1026]/55 py-16"
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-[#FFC857]">
                Live Command Center Preview
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F5F7FF] tracking-tight">
                Real-Time GOES X-Ray Flux &amp; Forecast Signal
              </h2>
              <p className="text-sm text-slate-400">
                Previewing live NOAA GOES-{data?.currentFlux.satellite ?? 18} observations alongside
                our 24-hour model output.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onLaunchDashboard('live')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816] text-xs font-semibold hover:brightness-105 transition-all whitespace-nowrap shrink-0 cursor-pointer self-start"
            >
              Open Full Command Center
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-[#0B1026] border border-slate-800/90 rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-4 space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-mono text-slate-400">Live Observation</div>
                <div className="font-mono text-3xl font-bold text-[#F5F7FF] tabular-nums">
                  {data ? data.currentFlux.flareClass : '—'}
                </div>
                <div className="text-xs font-mono text-slate-400">
                  {data ? `${data.currentFlux.longFluxWm2.toExponential(2)} W/m² (0.1–0.8 nm)` : 'Syncing GOES-18...'}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-800/80 space-y-1">
                <div className="text-xs font-mono text-slate-400">
                  AI 24h M-Class+ Forecast
                </div>
                <div className="font-mono text-2xl font-semibold text-[#FFC857] tabular-nums">
                  {data ? `${(data.prediction.predictedProbability24h * 100).toFixed(1)}%` : '—'}
                  <span className="text-xs text-slate-400 ml-2">
                    ({data?.prediction.riskLevel ?? '—'} Risk)
                  </span>
                </div>
                <div className="text-xs text-slate-400">
                  Persistence baseline:{' '}
                  <span className="font-mono text-slate-200">
                    {data ? `${(data.prediction.persistenceBaseline24h * 100).toFixed(1)}%` : '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 h-[240px] w-full">
              {previewSeries.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 border border-slate-800/70 rounded-lg">
                  {loading ? 'Loading live GOES-18 flux stream...' : 'Live stream initializing...'}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={previewSeries} margin={{ top: 10, right: 16, left: 6, bottom: 5 }}>
                    <defs>
                      <linearGradient id="solarFluxFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#FF7A18" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#FF7A18" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="time"
                      stroke="#64748B"
                      tick={{ fontSize: 11, fill: '#94A3B8' }}
                      minTickGap={24}
                    />
                    <YAxis
                      scale="log"
                      domain={[1e-8, 1e-3]}
                      allowDataOverflow
                      stroke="#64748B"
                      tick={{ fontSize: 11, fill: '#94A3B8' }}
                      tickFormatter={(v: number) => v.toExponential(0)}
                      width={56}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload;
                        return (
                          <div className="bg-[#050816] border border-slate-700 rounded-lg p-2.5 text-xs font-mono space-y-1">
                            <div className="text-slate-300">{pt.time} UTC</div>
                            <div className="text-[#FFC857]">
                              {Number(pt.flux).toExponential(2)} W/m² ({pt.flareClass})
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="flux"
                      stroke="#FF7A18"
                      strokeWidth={2}
                      fill="url(#solarFluxFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 5. Technology & Mission Section */}
      <AboutSection />

      {/* 6. Professional Footer */}
      <footer className="border-t border-slate-800/80 bg-[#040611] py-10">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs text-slate-400">
          <div className="space-y-1.5">
            <div className="font-display text-sm font-semibold text-[#F5F7FF]">
              Solar Sentinel AI
            </div>
            <p>
              STARFORGE SW-2 Space Weather Intelligence · Live NOAA GOES-18 &amp; Calibrated
              24-Hour Flare Forecasting
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#landing-hero" className="hover:text-[#F5F7FF] transition-colors">
              Overview
            </a>
            <a href="#how-it-works" className="hover:text-[#F5F7FF] transition-colors">
              How It Works
            </a>
            <a href="#monitoring-preview" className="hover:text-[#F5F7FF] transition-colors">
              Live Preview
            </a>
            <button
              type="button"
              onClick={() => onLaunchDashboard('overview')}
              className="text-[#FFC857] hover:underline font-medium cursor-pointer"
            >
              Launch Command Center
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
