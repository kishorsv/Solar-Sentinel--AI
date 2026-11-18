import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Compass, Info, Radio, Satellite, ShieldAlert, Sun, Wind } from 'lucide-react';
import type {
  SolarTelemetryResponse,
  SpaceWeatherEnvironmentResponse,
} from '../types/solar';

interface SunEarthVisualizationProps {
  telemetry: SolarTelemetryResponse | null;
  spaceWeather: SpaceWeatherEnvironmentResponse | null;
}

type LayerKey = 'xray' | 'wind' | 'magnetosphere' | 'cme';

export function SunEarthVisualization({
  telemetry,
  spaceWeather,
}: SunEarthVisualizationProps) {
  const shouldReduceMotion = useReducedMotion();
  const [activeLayer, setActiveLayer] = useState<LayerKey>('wind');

  const currentFlux = telemetry?.currentFlux;
  const sw = spaceWeather?.current;
  const latestCme = spaceWeather?.recentCmes[0] ?? null;
  const cmeStatus = spaceWeather?.sources.nasaCme.status ?? 'unavailable';

  const flareClass = currentFlux?.flareClass ?? '—';
  const rScale = sw?.rScaleCurrent ?? currentFlux?.rScaleCurrent ?? 0;
  const sScale = sw?.sScaleCurrent ?? 0;
  const gScale = sw?.gScaleCurrent ?? 0;
  const kpVal = sw?.kpIndex ?? null;
  const windSpeed = sw?.protonSpeedKms ?? null;
  const imfBz = sw?.imfBzGsmNt ?? null;
  const imfBt = sw?.imfBtNt ?? null;

  const isSouthwardBz = imfBz !== null && imfBz <= -5;
  const isStormKp = kpVal !== null && kpVal >= 5;
  const isFlareElevated = rScale >= 1 || (currentFlux?.longFluxWm2 ?? 0) >= 1e-5;

  const layers: Array<{
    id: LayerKey;
    label: string;
    icon: typeof Sun;
    badge: string;
  }> = [
    {
      id: 'xray',
      label: 'X-Ray & R-Scale',
      icon: Sun,
      badge: `${flareClass} · R${rScale}`,
    },
    {
      id: 'wind',
      label: 'L1 Wind & IMF Bz',
      icon: Wind,
      badge: windSpeed !== null ? `${Math.round(windSpeed)} km/s` : 'L1 Sync',
    },
    {
      id: 'magnetosphere',
      label: 'Earth Kp & Belts',
      icon: Compass,
      badge: kpVal !== null ? `Kp ${kpVal.toFixed(1)} · G${gScale}` : `G${gScale}`,
    },
    {
      id: 'cme',
      label: 'CME Catalog',
      icon: Radio,
      badge:
        cmeStatus === 'live' || cmeStatus === 'cached'
          ? `${spaceWeather?.recentCmes.length ?? 0} logged`
          : 'Unavailable',
    },
  ];

  return (
    <div className="bg-[#03040A] text-[#F5F7FF] border border-slate-800/90 rounded-xl p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#FFC857]">
            <Satellite className="w-3.5 h-3.5 text-[#FF7518]" />
            <span>Sun–Earth Space Weather Coupling Observatory</span>
          </div>
          <h3 className="font-display text-lg font-semibold mt-0.5">
            Live Heliopause, L1 Upstream &amp; Magnetosphere Geometry
          </h3>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {layers.map((layer) => {
            const Icon = layer.icon;
            const selected = activeLayer === layer.id;
            return (
              <button
                key={layer.id}
                type="button"
                onClick={() => setActiveLayer(layer.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#FF7518]/20 border-[#FF7518] text-[#FFC857]'
                    : 'bg-[#0B1026] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{layer.label}</span>
                <span className="text-slate-400">({layer.badge})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Coupling Diagram */}
      <div className="relative rounded-xl border border-slate-800/80 bg-gradient-to-r from-[#090603] via-[#050816] to-[#040B1A] overflow-hidden p-4">
        <svg
          viewBox="0 0 920 270"
          className="w-full h-auto max-h-[270px] select-none"
          role="img"
          aria-label="Conceptual Sun to Earth telemetry coupling visualization showing solar corona, L1 DSCOVR/ACE monitor, and Earth magnetosphere"
        >
          <defs>
            <radialGradient id="sunSphereGrad" cx="40%" cy="40%" r="65%">
              <stop offset="0%" stopColor="#FFF4D2" />
              <stop offset="45%" stopColor="#FFC857" />
              <stop offset="80%" stopColor="#FF7518" />
              <stop offset="100%" stopColor="#7C2D12" />
            </radialGradient>
            <radialGradient id="sunCoronaHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FF7518" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#FFC857" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#050816" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="earthSphereGrad" cx="35%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#7DD3FC" />
              <stop offset="55%" stopColor="#0284C7" />
              <stop offset="100%" stopColor="#0B1026" />
            </radialGradient>
          </defs>

          {/* Subtle orbital distance dashed scale */}
          <line
            x1="150"
            y1="135"
            x2="780"
            y2="135"
            stroke="#334155"
            strokeWidth="1"
            strokeDasharray="4 5"
          />

          {/* Electromagnetic X-Ray / Flare Stream (Light Speed ~8.3 min) */}
          <path
            d="M 145 108 Q 460 72 765 118"
            fill="none"
            stroke={isFlareElevated || activeLayer === 'xray' ? '#FFC857' : '#475569'}
            strokeWidth={activeLayer === 'xray' ? '2.5' : '1.4'}
            strokeDasharray={activeLayer === 'xray' ? '6 4' : '3 6'}
            opacity={activeLayer === 'xray' || isFlareElevated ? 0.95 : 0.45}
          />
          {!shouldReduceMotion && (activeLayer === 'xray' || isFlareElevated) && (
            <motion.circle
              r="4"
              fill="#FFC857"
              initial={{ cx: 155, cy: 108, opacity: 0.9 }}
              animate={{ cx: 760, cy: 118, opacity: [0.3, 1, 0.2] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
            />
          )}

          {/* Solar Wind Stream & IMF Vector through L1 */}
          <path
            d="M 150 135 L 755 135"
            fill="none"
            stroke={isSouthwardBz ? '#FF7518' : '#37BFFF'}
            strokeWidth={activeLayer === 'wind' ? '2.5' : '1.6'}
            opacity={activeLayer === 'wind' ? 0.95 : 0.65}
          />
          {!shouldReduceMotion && (
            <motion.circle
              r="3.5"
              fill={isSouthwardBz ? '#FF7518' : '#37BFFF'}
              initial={{ cx: 165, cy: 135, opacity: 0.9 }}
              animate={{ cx: 745, cy: 135, opacity: [0.2, 1, 0.2] }}
              transition={{
                duration: windSpeed && windSpeed > 550 ? 2.4 : 4.2,
                repeat: Infinity,
                ease: 'linear',
              }}
            />
          )}

          {/* CME Catalog Arc (shown distinctly only if recent CMEs exist; otherwise gray dashed unavailable/idle line) */}
          <path
            d="M 145 162 Q 460 198 765 152"
            fill="none"
            stroke={latestCme ? '#FB7185' : '#334155'}
            strokeWidth={activeLayer === 'cme' ? '2.2' : '1.2'}
            strokeDasharray="5 5"
            opacity={activeLayer === 'cme' || latestCme ? 0.85 : 0.4}
          />

          {/* Sun Halo & Disk */}
          <circle cx="92" cy="135" r="82" fill="url(#sunCoronaHalo)" />
          <circle cx="92" cy="135" r="52" fill="url(#sunSphereGrad)" stroke="#FFC857" strokeWidth="1.5" />
          {/* Active Sunspot Regions on Solar Disk (up to 4) */}
          {(telemetry?.activeRegions ?? []).slice(0, 4).map((ar, idx) => {
            const offsetY = -18 + idx * 12;
            const offsetX = idx % 2 === 0 ? 18 : 6;
            const isComplex =
              ar.magClass.toLowerCase().includes('gamma') ||
              ar.magClass.toLowerCase().includes('delta');
            return (
              <g key={ar.region}>
                <circle
                  cx={92 + offsetX}
                  cy={135 + offsetY}
                  r={isComplex ? 4.5 : 3}
                  fill={isComplex ? '#F43F5E' : '#FFFBEB'}
                  stroke="#03040A"
                  strokeWidth="1"
                />
              </g>
            );
          })}
          <text x="92" y="210" textAnchor="middle" fill="#FFC857" fontSize="11" fontFamily="monospace">
            SUN ({telemetry?.activeRegions.length ?? 0} AR)
          </text>
          <text x="92" y="225" textAnchor="middle" fill="#94A3B8" fontSize="10" fontFamily="monospace">
            Flux {flareClass}
          </text>

          {/* L1 Lagrange Monitor (~1.5M km upstream) */}
          <g transform="translate(565, 135)">
            <circle
              r="18"
              fill="#0B1026"
              stroke={activeLayer === 'wind' ? '#37BFFF' : '#475569'}
              strokeWidth="1.5"
            />
            <rect x="-5" y="-5" width="10" height="10" rx="2" fill="#37BFFF" />
            <text x="0" y="-25" textAnchor="middle" fill="#37BFFF" fontSize="10" fontFamily="monospace">
              L1 RTSW ({sw?.l1Source ?? 'DSCOVR/ACE'})
            </text>
            <text x="0" y="34" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="monospace">
              {windSpeed !== null ? `${Math.round(windSpeed)} km/s` : 'Wind N/A'} ·{' '}
              {imfBz !== null ? `Bz ${imfBz.toFixed(1)} nT` : 'Bz N/A'}
            </text>
          </g>

          {/* Earth Magnetopause Bow Shock & Planet */}
          <path
            d="M 738 78 Q 704 135 738 192"
            fill="none"
            stroke={isStormKp ? '#F43F5E' : activeLayer === 'magnetosphere' ? '#37BFFF' : '#38BDF8'}
            strokeWidth={isStormKp || activeLayer === 'magnetosphere' ? '2.6' : '1.6'}
          />
          <circle
            cx="792"
            cy="135"
            r="34"
            fill="none"
            stroke={isStormKp ? '#F43F5E' : '#38BDF8'}
            strokeOpacity="0.35"
            strokeDasharray="3 3"
          />
          <circle cx="792" cy="135" r="22" fill="url(#earthSphereGrad)" stroke="#7DD3FC" strokeWidth="1" />
          <text x="792" y="210" textAnchor="middle" fill="#37BFFF" fontSize="11" fontFamily="monospace">
            EARTH / GEO / LEO
          </text>
          <text x="792" y="225" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="monospace">
            Kp {kpVal !== null ? kpVal.toFixed(2) : 'N/A'} · G{gScale} · S{sScale}
          </text>

          {/* Top stream annotations */}
          <text x="360" y="72" textAnchor="middle" fill="#FFC857" fontSize="10" fontFamily="monospace">
            Photons (8.3 min): GOES X-Ray {flareClass} · Radio R{rScale}
          </text>
          <text x="360" y="196" textAnchor="middle" fill={latestCme ? '#FDA4AF' : '#64748B'} fontSize="10" fontFamily="monospace">
            {latestCme
              ? `Recent DONKI CME: ${latestCme.startTime.slice(0, 10)} (${
                  latestCme.speedKms !== null ? `${latestCme.speedKms} km/s` : 'speed N/A'
                })`
              : `CME Catalog: ${cmeStatus === 'unavailable' ? 'Unavailable (rate-limited/offline)' : '0 recent CMEs'}`}
          </text>
        </svg>
      </div>

      {/* Selected Layer Detail Readout */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="bg-[#0B1026] border border-slate-800 rounded-lg p-3 space-y-1">
          <div className="font-mono text-[11px] text-[#FFC857]">Selected Layer Readout</div>
          <div className="font-semibold text-slate-100">
            {activeLayer === 'xray' && `GOES X-Ray ${flareClass} (NOAA R${rScale})`}
            {activeLayer === 'wind' &&
              `L1 Wind ${windSpeed !== null ? `${Math.round(windSpeed)} km/s` : 'N/A'} · Bt ${
                imfBt !== null ? `${imfBt.toFixed(1)} nT` : 'N/A'
              } · Bz ${imfBz !== null ? `${imfBz.toFixed(1)} nT` : 'N/A'}`}
            {activeLayer === 'magnetosphere' &&
              `Planetary Kp ${kpVal !== null ? kpVal.toFixed(2) : 'N/A'} · GOES Hp ${
                sw?.goesMagHpNt !== null && sw?.goesMagHpNt !== undefined
                  ? `${sw.goesMagHpNt.toFixed(1)} nT`
                  : 'N/A'
              }`}
            {activeLayer === 'cme' &&
              (latestCme
                ? `${latestCme.activityId} (${latestCme.startTime.slice(0, 16).replace('T', ' ')} UTC)`
                : spaceWeather?.sources.nasaCme.detail || 'NASA DONKI CME catalog unavailable')}
          </div>
        </div>

        <div className="bg-[#0B1026] border border-slate-800 rounded-lg p-3 space-y-1">
          <div className="font-mono text-[11px] text-[#37BFFF]">Observed vs Forecast Separation</div>
          <div className="text-slate-300">
            Observed R{rScale}/S{sScale}/G{gScale} scales reflect current measured telemetry. AI 24h P(M+):{' '}
            <span className="text-[#FFC857] font-mono font-semibold">
              {telemetry ? `${(telemetry.prediction.predictedProbability24h * 100).toFixed(1)}%` : '—'}
            </span>
          </div>
        </div>

        <div className="bg-[#0B1026] border border-slate-800 rounded-lg p-3 space-y-1">
          <div className="font-mono text-[11px] text-slate-400 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#37BFFF]" />
            <span>Visualization Scope</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Illustrative conceptual space-weather telemetry coupling diagram. It does NOT simulate 3D
            WSA-ENLIL CME kinematic trajectories or claim unverified arrival times.
          </p>
        </div>
      </div>

      {isSouthwardBz && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#FF7518]/15 border border-[#FF7518]/40 text-xs text-[#FFC857]">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>
            Observed southward IMF Bz ({imfBz?.toFixed(1)} nT) at L1 increases magnetospheric reconnection efficiency.
          </span>
        </div>
      )}
    </div>
  );
}
