import { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Bell,
  Bot,
  Compass,
  Cpu,
  Globe,
  Layers,
  Moon,
  Radio,
  Satellite,
  ShieldAlert,
  Sun,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SunCoronaVisualizer } from './SunCoronaVisualizer';
import { SolarParticlesCanvas } from './SolarParticlesCanvas';
import type { SolarTelemetryResponse } from '../types/solar';
import type { DashboardTab } from './CommandCenterLayout';

import heroObservatoryImg from '../assets/images/hero_solar_observatory_1795934334465.jpg';
import solarPlasmaImg from '../assets/images/solar_coronal_plasma_1795934337063.jpg';
import orbitalConstellationImg from '../assets/images/orbital_constellation_earth_1795934338042.jpg';
import observatoryCommandImg from '../assets/images/observatory_command_visual_1795934337559.jpg';

interface LandingViewProps {
  data: SolarTelemetryResponse | null;
  loading: boolean;
  onLaunchDashboard: (initialTab?: DashboardTab) => void;
  isDarkTheme: boolean;
  onToggleTheme: () => void;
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

const REVEAL_PROPS = {
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.14 as const },
  transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] as const },
};

export function LandingView({
  data,
  loading,
  onLaunchDashboard,
  isDarkTheme,
  onToggleTheme,
}: LandingViewProps) {
  const heroRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const parallaxY = useTransform(scrollYProgress, [0, 1], [0, 44]);

  const flareCount = data?.recentFlares.length ?? 0;
  const activeRegionCount = data?.activeRegions.length ?? 0;
  const mxCount = (data?.recentFlares ?? []).filter(
    (f) => f.classLetter === 'M' || f.classLetter === 'X'
  ).length;
  const probPct = data ? data.prediction.predictedProbability24h * 100 : 0;

  const animFlares = useCountUp(flareCount);
  const animRegions = useCountUp(activeRegionCount);
  const animMx = useCountUp(mxCount);
  const animProb = useCountUp(probPct);

  const previewSeries = (data?.fluxSeries24h ?? []).slice(-48).map((pt) => ({
    time: pt.timeTag.slice(11, 16),
    flux: pt.longFlux,
    flareClass: pt.flareClass,
  }));

  const recentMxEvents = (data?.recentFlares ?? [])
    .filter((f) => f.classLetter === 'M' || f.classLetter === 'X')
    .slice(0, 6);

  const aiMetrics = data?.evaluation.aiMetrics;
  const lrMetrics = data?.evaluation.logRegMetrics;
  const persMetrics = data?.evaluation.persistenceMetrics;

  return (
    <div className="bg-[#F2F6F7] dark:bg-[#060A0D] text-[#091318] dark:text-[#ECF4F6]">
      {/* 1. HERO EXPERIENCE — BESPOKE FULL-BLEED SOLAR OBSERVATORY VISUAL */}
      <section
        ref={heroRef}
        id="landing-hero"
        className="relative min-h-[88vh] flex items-center overflow-hidden border-b border-slate-200 dark:border-slate-800/80 bg-[#05080B] text-[#ECF4F6]"
      >
        <motion.div
          style={{ y: parallaxY }}
          aria-hidden="true"
          className="absolute inset-0 will-change-transform bg-gradient-to-br from-[#060A0D] via-[#0B181E] to-[#121619]"
        >
          <img
            src={heroObservatoryImg}
            alt="Earth nightside aurora ribbons and GOES weather satellite facing an active solar corona limb"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center opacity-70"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        </motion.div>
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#05080B]/95 via-[#060A0D]/80 to-[#060A0D]/30"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#060A0D] via-transparent to-[#05080B]/55"
        />
        <SolarParticlesCanvas />

        <div className="relative z-10 max-w-[1320px] mx-auto w-full px-4 sm:px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-teal-300">
              <span>STARFORGE SW-2</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>NOAA GOES-{data?.currentFlux.satellite ?? 18} Real-Time Flux</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Calibrated 24-Hour ML Forecasting</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.55rem] font-bold tracking-tight text-[#ECF4F6] leading-[1.06] [text-wrap:balance]">
              Real-Time Solar Intelligence for Orbital Resilience.
            </h1>

            <p className="text-lg sm:text-xl font-medium text-teal-300 tracking-wide">
              Predict. Monitor. Explain. Protect.
            </p>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Operational space weather forecasting powered by live NOAA GOES soft X-ray
              irradiance, NASA DONKI flare catalogs, and out-of-time calibrated Gradient Boosted
              Decision Trees benchmarked against Balanced Logistic Regression and Persistence.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => onLaunchDashboard('overview')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] font-semibold text-sm hover:brightness-110 hover:-translate-y-0.5 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Command Center
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#model-benchmark"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0D1318]/85 border border-slate-700/80 text-[#ECF4F6] font-medium text-sm hover:border-teal-400/70 hover:bg-[#121C22] transition-all whitespace-nowrap shrink-0"
              >
                <Compass className="w-4 h-4 text-teal-400" />
                Inspect Model Benchmarks
              </a>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 flex flex-col items-center"
          >
            <div className="relative w-full max-w-[430px] aspect-square rounded-2xl bg-[#090E12]/65 border border-teal-500/30 p-4 backdrop-blur-xs">
              <SunCoronaVisualizer fluxWm2={data?.currentFlux.longFluxWm2 ?? 1e-6} />
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-xs font-mono bg-[#060A0D]/92 border border-slate-800 rounded-lg px-3 py-2">
                <span className="text-slate-300">
                  Live Flux:{' '}
                  <span className="text-teal-300 font-semibold">
                    {data ? data.currentFlux.flareClass : 'Syncing...'}
                  </span>
                </span>
                <span className="text-amber-400 tabular-nums">
                  {data ? `${data.currentFlux.longFluxWm2.toExponential(2)} W/m²` : '—'}
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 2. LIVE SOLAR ACTIVITY OVERVIEW STRIP */}
      <motion.section
        {...REVEAL_PROPS}
        id="live-overview"
        className="bg-white dark:bg-[#0D1318] border-b border-slate-200 dark:border-slate-800/80"
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">24h AI M-Class+ Forecast</div>
            <div className="font-mono text-3xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
              {loading && !data ? '—' : `${animProb.toFixed(1)}%`}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Risk Tier: <span className="text-slate-900 dark:text-slate-200">{data?.prediction.riskLevel ?? '—'}</span>
            </div>
          </div>

          <div className="bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">31-Day Observed Flares</div>
            <div className="font-mono text-3xl font-bold text-[#091318] dark:text-[#ECF4F6] tabular-nums">
              {loading && !data ? '—' : Math.round(animFlares).toLocaleString()}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Verified NOAA GOES &amp; XRA events
            </div>
          </div>

          <div className="bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">M &amp; X-Class Eruptions (31d)</div>
            <div className="font-mono text-3xl font-bold text-orange-600 dark:text-orange-400 tabular-nums">
              {loading && !data ? '—' : Math.round(animMx)}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Active Disk Regions: {loading && !data ? '—' : Math.round(animRegions)}
            </div>
          </div>

          <div className="bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Out-of-Time Model Skill</div>
            <div className="font-mono text-3xl font-bold text-sky-600 dark:text-sky-400 tabular-nums">
              {aiMetrics ? aiMetrics.tss.toFixed(3) : '—'}
              <span className="text-xs font-normal text-slate-400 ml-1.5">TSS</span>
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Brier Score: {aiMetrics ? aiMetrics.brierScore.toFixed(4) : '—'}
            </div>
          </div>
        </div>
      </motion.section>

      {/* 3. NEW FRONT-PAGE SECTION: 3-MODEL SCIENTIFIC BENCHMARK SPOTLIGHT */}
      <motion.section
        {...REVEAL_PROPS}
        id="model-benchmark"
        className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16 space-y-8"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
              Verified Holdout Evaluation
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Three-Model Scientific Benchmark
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Every forecast is evaluated chronologically on untouched multi-year NOAA GOES holdout
              data against both a Balanced Logistic Regression baseline and a naive Persistence
              model.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onLaunchDashboard('analytics')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-teal-500/50 bg-teal-500/10 text-teal-700 dark:text-teal-300 text-xs font-semibold hover:bg-teal-500/20 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start"
          >
            Inspect Full Calibration Curves
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              label: 'Primary Forecasting Engine',
              title: 'Calibrated GBDT Classifier',
              accent: 'text-teal-600 dark:text-teal-400',
              border: 'border-teal-500/45',
              tss: aiMetrics?.tss,
              brier: aiMetrics?.brierScore,
              ece: aiMetrics?.ece,
              note: 'Class-weighted gradient boosting with Platt sigmoid calibration on 16 causal features.',
            },
            {
              label: 'Linear ML Comparator',
              title: 'Balanced Logistic Regression',
              accent: 'text-sky-600 dark:text-sky-400',
              border: 'border-slate-200 dark:border-slate-800',
              tss: lrMetrics?.tss,
              brier: lrMetrics?.brierScore,
              ece: lrMetrics?.ece,
              note: 'L2-regularized balanced linear model trained on identical chronological splits.',
            },
            {
              label: 'Climatology Control',
              title: 'Persistence Baseline',
              accent: 'text-amber-600 dark:text-amber-400',
              border: 'border-slate-200 dark:border-slate-800',
              tss: persMetrics?.tss,
              brier: persMetrics?.brierScore,
              ece: persMetrics?.ece,
              note: 'Assumes the next 24 hours mirror trailing 24-hour M/X flare activity.',
            },
          ].map((model) => (
            <div
              key={model.title}
              className={`bg-white dark:bg-[#0D1318] border ${model.border} rounded-xl p-6 space-y-4`}
            >
              <div className="space-y-1">
                <div className={`text-xs font-mono uppercase tracking-wider ${model.accent}`}>
                  {model.label}
                </div>
                <h3 className="font-display text-lg font-semibold">{model.title}</h3>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 font-mono">
                <div>
                  <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">TSS</div>
                  <div className={`text-lg font-bold tabular-nums ${model.accent}`}>
                    {model.tss !== undefined ? model.tss.toFixed(3) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">Brier</div>
                  <div className="text-lg font-bold tabular-nums text-[#091318] dark:text-[#ECF4F6]">
                    {model.brier !== undefined ? model.brier.toFixed(4) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">ECE</div>
                  <div className="text-lg font-bold tabular-nums text-slate-700 dark:text-slate-300">
                    {model.ece !== undefined ? model.ece.toFixed(4) : '—'}
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {model.note}
              </p>
            </div>
          ))}
        </div>
      </motion.section>

      {/* 4. WHY SOLAR PREDICTION MATTERS */}
      <motion.section
        {...REVEAL_PROPS}
        id="why-it-matters"
        className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1318]/60 py-16"
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-10">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono uppercase tracking-wider text-orange-600 dark:text-orange-400">
              Infrastructure Vulnerability
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Why Solar Flare Prediction Matters
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Energetic M-class and X-class solar eruptions arrive at Earth in minutes, triggering
              atmospheric drag spikes, high-frequency radio blackouts, and geomagnetically induced
              currents.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                icon: Satellite,
                title: 'Orbital Constellations & Drag',
                detail:
                  'Extreme ultraviolet bursts heat the thermosphere, inflating satellite drag in LEO and altering orbital conjunction forecasts.',
                accent: 'text-teal-600 dark:text-teal-400',
                tab: 'satellite' as DashboardTab,
              },
              {
                icon: Radio,
                title: 'Polar Aviation & HF Radio',
                detail:
                  'Ionospheric D-layer absorption causes immediate shortwave blackouts across trans-polar flight corridors and maritime links.',
                accent: 'text-sky-600 dark:text-sky-400',
                tab: 'impact' as DashboardTab,
              },
              {
                icon: Zap,
                title: 'Power Grids & GNSS Precision',
                detail:
                  'Follow-on coronal mass ejections induce transformer-threatening ground currents and dual-frequency GPS carrier lock loss.',
                accent: 'text-orange-600 dark:text-orange-400',
                tab: 'impact' as DashboardTab,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => onLaunchDashboard(item.tab)}
                  className="text-left bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 space-y-3 hover:border-teal-500/50 transition-colors cursor-pointer"
                >
                  <Icon className={`w-5 h-5 ${item.accent}`} />
                  <h3 className="font-display text-lg font-semibold">{item.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.detail}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </motion.section>

      {/* 5. AI-POWERED FORECASTING EXPLANATION */}
      <motion.section
        {...REVEAL_PROPS}
        id="ai-explanation"
        className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16 space-y-10"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-[#060A0D] via-[#0B1C20] to-[#12171B] min-h-[300px]">
            <img
              src={solarPlasmaImg}
              alt="Extreme ultraviolet visualization of active solar coronal magnetic loops and flare plasma"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#060A0D]/92 via-transparent to-transparent"
            />
            <div className="absolute bottom-4 left-4 right-4 text-xs font-mono text-slate-200">
              Magnetic reconnection &amp; soft X-ray flux escalation (0.1–0.8 nm)
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-center space-y-5">
            <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
              Calibrated Machine Learning Pipeline
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              AI Forecasting Without Data Leakage
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Solar Sentinel AI computes strictly causal 12h, 24h, and 72h flare energy integrals,
              flux momentum slopes, and M/X recency decay across chronological 2-hour windows.
              Training and testing splits are separated by a strict 24-hour embargo gap.
            </p>
            <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="font-semibold text-teal-700 dark:text-teal-400">
                  Class-Weighted + Platt Scaling
                </div>
                <p className="text-slate-500 dark:text-slate-400 mt-1">
                  Handles rare M/X events while keeping probabilities empirically calibrated.
                </p>
              </div>
              <div>
                <div className="font-semibold text-sky-600 dark:text-sky-400">
                  Triple-Model Validation
                </div>
                <p className="text-slate-500 dark:text-slate-400 mt-1">
                  Verified live on Brier Score, ECE, and True Skill Statistic (TSS).
                </p>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 6. LIVE SOLAR OBSERVATION VISUALIZATION */}
      <motion.section
        {...REVEAL_PROPS}
        id="observation-viz"
        className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1318]/60 py-16"
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
                Real-Time Telemetry Stream
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                Live GOES-{data?.currentFlux.satellite ?? 18} Solar Observation Visualization
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onLaunchDashboard('live')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 self-start"
            >
              Inspect Live Telemetry
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-4 space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Current Observed Class
                </div>
                <div className="font-mono text-3xl font-bold tabular-nums">
                  {data ? data.currentFlux.flareClass : '—'}
                </div>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {data
                    ? `${data.currentFlux.longFluxWm2.toExponential(2)} W/m² (0.1–0.8 nm)`
                    : 'Connecting to NOAA SWPC...'}
                </div>
              </div>
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  24h M-Class+ Forecast
                </div>
                <div className="font-mono text-2xl font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                  {data ? `${(data.prediction.predictedProbability24h * 100).toFixed(1)}%` : '—'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Persistence baseline:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {data ? `${(data.prediction.persistenceBaseline24h * 100).toFixed(1)}%` : '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 h-[250px] w-full">
              {previewSeries.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
                  Loading live GOES-18 irradiance curve...
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={previewSeries} margin={{ top: 10, right: 16, left: 6, bottom: 5 }}>
                    <defs>
                      <linearGradient id="landingFluxGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#14B8A6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="time" stroke="#64748B" tick={{ fontSize: 11 }} minTickGap={24} />
                    <YAxis
                      scale="log"
                      domain={[1e-8, 1e-3]}
                      allowDataOverflow
                      stroke="#64748B"
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v: number) => v.toExponential(0)}
                      width={54}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload;
                        return (
                          <div className="bg-[#060A0D] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100">
                            <div>{pt.time} UTC</div>
                            <div className="text-teal-300">
                              {Number(pt.flux).toExponential(2)} W/m² ({pt.flareClass})
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="flux"
                      stroke="#14B8A6"
                      strokeWidth={2}
                      fill="url(#landingFluxGrad)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </motion.section>

      {/* 7. HISTORICAL SOLAR EVENTS */}
      <motion.section
        {...REVEAL_PROPS}
        id="historical-events"
        className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16 space-y-8"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono uppercase tracking-wider text-orange-600 dark:text-orange-400">
              31-Day Verified Catalog
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Historical Solar Events &amp; Flare Cadence
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onLaunchDashboard('events')}
            className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer self-start"
          >
            Explore Full Event Catalog →
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-semibold">Recent M &amp; X-Class Flares</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs font-mono">
              {recentMxEvents.length === 0 ? (
                <p className="py-8 text-center text-slate-400 font-sans">
                  No M or X flares recorded in the trailing 31 days.
                </p>
              ) : (
                recentMxEvents.map((ev) => (
                  <div key={ev.id} className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-slate-600 dark:text-slate-300">
                      {ev.maxTime.slice(0, 16).replace('T', ' ')} UTC
                    </span>
                    <span className="font-semibold text-orange-600 dark:text-orange-400">
                      {ev.flareClass}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {ev.region ? `AR ${ev.region}` : ev.source}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-semibold">
              31-Day Daily Flare Distribution
            </h3>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.evaluation.dailyActivity ?? []} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    stroke="#64748B"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(v: string) => v.slice(5)}
                    minTickGap={18}
                  />
                  <YAxis stroke="#64748B" tick={{ fontSize: 10 }} width={30} />
                  <Bar dataKey="cCount" stackId="a" fill="#2DD4BF" isAnimationActive={false} />
                  <Bar dataKey="mCount" stackId="a" fill="#F97316" isAnimationActive={false} />
                  <Bar dataKey="xCount" stackId="a" fill="#F43F5E" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 8. NEW FRONT-PAGE SECTION: OBSERVATORY COMMAND CAPABILITIES + SHOWCASE BANNER */}
      <motion.section
        {...REVEAL_PROPS}
        id="capabilities"
        className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1318]/60 py-16"
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-10">
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-[#060A0D] via-[#0C1A20] to-[#11191E] min-h-[260px] flex items-end">
            <img
              src={observatoryCommandImg}
              alt="High-altitude space weather radio and solar observatory array under starry aurora sky"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-75"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#060A0D] via-[#060A0D]/60 to-transparent"
            />
            <div className="relative z-10 p-6 sm:p-10 max-w-2xl space-y-2 text-[#ECF4F6]">
              <p className="text-xs font-mono uppercase tracking-wider text-teal-300">
                Command Center Capabilities
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                Six Integrated Modules for Operational Space Weather Teams
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Jump directly into any live intelligence console — from 1-minute GOES irradiance and
                calibrated 24h ML predictions to AI explanations and satellite risk telemetry.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: Activity,
                title: 'Live GOES Telemetry',
                desc: '1-minute short & long X-ray channels with logarithmic C/M/X threshold overlays.',
                tab: 'live' as DashboardTab,
              },
              {
                icon: Cpu,
                title: 'Calibrated 24h ML',
                desc: 'Platt-scaled probabilities with 95% confidence intervals & feature attribution.',
                tab: 'predictions' as DashboardTab,
              },
              {
                icon: TrendingUp,
                title: '3-Model Analytics',
                desc: 'Holdout calibration curves comparing GBDT, Balanced Logistic Regression & Persistence.',
                tab: 'analytics' as DashboardTab,
              },
              {
                icon: Globe,
                title: 'Sun–Earth Impact',
                desc: 'Real-time NOAA R/S/G scale assessment for HF radio, GPS precision, and power grids.',
                tab: 'impact' as DashboardTab,
              },
              {
                icon: Bot,
                title: 'AI Solar Assistant',
                desc: 'Plain-language briefings grounded in live GOES telemetry and active forecast drivers.',
                tab: 'copilot' as DashboardTab,
              },
              {
                icon: Bell,
                title: 'Custom Alert Rules',
                desc: 'Firestore-persisted probability thresholds, history & instant workspace notifications.',
                tab: 'notifications' as DashboardTab,
              },
            ].map((cap) => {
              const Icon = cap.icon;
              return (
                <button
                  key={cap.title}
                  type="button"
                  onClick={() => onLaunchDashboard(cap.tab)}
                  className="text-left bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 space-y-3 hover:border-teal-500/60 transition-all cursor-pointer"
                >
                  <Icon className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                  <h3 className="font-display text-base font-semibold">{cap.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {cap.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </motion.section>

      {/* 9. TECHNOLOGY ARCHITECTURE */}
      <motion.section
        {...REVEAL_PROPS}
        id="architecture"
        className="max-w-[1320px] mx-auto px-4 sm:px-6 py-16"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-center space-y-5">
            <div className="flex items-center gap-2 text-xs font-mono text-teal-600 dark:text-teal-400">
              <Layers className="w-4 h-4" />
              <span>SYSTEM ARCHITECTURE</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              End-to-End Pipeline Architecture
            </h2>
            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
              <div className="p-3 rounded-lg bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-teal-700 dark:text-teal-400 font-semibold">
                  01. Ingestion Layer:
                </span>{' '}
                Express server fetches NOAA GOES-18, Edited XRA, Solar Regions, F10.7cm &amp; NASA
                DONKI with retries, timeouts, and caching.
              </div>
              <div className="p-3 rounded-lg bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-sky-600 dark:text-sky-400 font-semibold">
                  02. ML Engine:
                </span>{' '}
                Chronological feature engineering, 24h embargo split, class-weighted GBDT &amp;
                Balanced Logistic Regression, Platt calibration, and Brier/TSS diagnostics.
              </div>
              <div className="p-3 rounded-lg bg-[#F2F6F7] dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-amber-600 dark:text-amber-400 font-semibold">
                  03. Auth &amp; Store:
                </span>{' '}
                Firebase Authentication (Google + Email/Password) + owner-isolated Cloud Firestore
                for alerts, notifications, and persisted forecast logs.
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-[#060A0D] via-[#0B1C20] to-[#12171B] min-h-[280px]">
            <img
              src={orbitalConstellationImg}
              alt="Earth observation satellite gliding above glowing turquoise-emerald aurora horizon"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#060A0D]/92 via-transparent to-transparent"
            />
            <div className="absolute bottom-4 left-4 right-4 text-xs font-mono text-slate-200">
              Protecting orbital infrastructure and terrestrial communications networks
            </div>
          </div>
        </div>
      </motion.section>

      {/* 10. FINAL CTA */}
      <motion.section
        {...REVEAL_PROPS}
        id="final-cta"
        className="max-w-[1320px] mx-auto px-4 sm:px-6 pb-16"
      >
        <div className="bg-gradient-to-r from-[#090E12] via-[#0E1B20] to-[#090E12] border border-teal-500/35 rounded-2xl p-8 sm:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-6 text-[#ECF4F6]">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center gap-2 text-xs font-mono text-teal-300">
              <ShieldAlert className="w-4 h-4" />
              <span>LIVE MISSION COMMAND</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Launch the Solar Sentinel Intelligence Dashboard
            </h2>
            <p className="text-sm text-slate-300">
              Monitor live GOES-18 X-ray flux, inspect 24-hour flare forecasts, and configure custom
              risk thresholds.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchDashboard('overview')}
            className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] font-semibold text-sm hover:brightness-110 transition-all whitespace-nowrap shrink-0 cursor-pointer self-start lg:self-auto"
          >
            Open Command Center
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </motion.section>

      {/* 11. FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#05080B] py-10">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs text-slate-500 dark:text-slate-400">
          <div className="space-y-1.5">
            <div className="font-display text-sm font-semibold text-[#091318] dark:text-[#ECF4F6]">
              Solar Sentinel AI
            </div>
            <p>
              STARFORGE SW-2 Space Weather Intelligence · Live NOAA GOES-18 &amp; Calibrated
              24-Hour Flare Forecasting
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a href="#landing-hero" className="hover:text-[#091318] dark:hover:text-[#ECF4F6]">
              Top
            </a>
            <a href="#model-benchmark" className="hover:text-[#091318] dark:hover:text-[#ECF4F6]">
              Models
            </a>
            <a href="#why-it-matters" className="hover:text-[#091318] dark:hover:text-[#ECF4F6]">
              Mission
            </a>
            <a href="#ai-explanation" className="hover:text-[#091318] dark:hover:text-[#ECF4F6]">
              AI Model
            </a>
            <button
              type="button"
              onClick={() => onLaunchDashboard('overview')}
              className="text-teal-600 dark:text-teal-400 font-semibold hover:underline cursor-pointer"
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-teal-500 cursor-pointer"
            >
              {isDarkTheme ? (
                <Sun className="w-3.5 h-3.5 text-teal-400" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
              <span>{isDarkTheme ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
