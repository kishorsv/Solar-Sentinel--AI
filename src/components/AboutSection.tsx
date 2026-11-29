import solarPlasmaImg from '../assets/images/solar_coronal_plasma_1795934337063.jpg';
import orbitalConstellationImg from '../assets/images/orbital_constellation_earth_1795934338042.jpg';

export function AboutSection() {
  return (
    <section
      id="about"
      className="border-t border-slate-200 dark:border-slate-800/80 bg-[#F2F6F7] dark:bg-[#060A0D] py-14"
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-12">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
            Scientific Methodology · STARFORGE SW-2
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#091318] dark:text-[#ECF4F6] tracking-tight">
            Why Probabilistic Space Weather Intelligence Matters
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            M-class and X-class solar flares release intense extreme ultraviolet and X-ray bursts
            that ionize Earth&apos;s upper atmosphere within 8 minutes, disrupting HF aviation radio,
            GNSS precision, and low-Earth-orbit satellite drag.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-[#060A0D] via-[#0B1C20] to-[#12171B] min-h-[260px]">
            <img
              src={solarPlasmaImg}
              alt="Extreme ultraviolet observation of a solar coronal mass ejection and magnetic flare loop"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#060A0D]/90 via-transparent to-transparent"
            />
            <div className="absolute bottom-4 left-4 right-4 text-xs font-mono text-slate-200">
              Active region magnetic reconnection and soft X-ray flux escalation (0.1–0.8 nm)
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 sm:p-8 flex flex-col justify-center space-y-5">
            <h3 className="font-display text-xl font-semibold text-[#091318] dark:text-[#ECF4F6]">
              01. Rigorous Time-Ordered Forecasting
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Solar flare forecasting fails when models leak future timestamps into training folds
              or report inflated accuracy on imbalanced quiet days. Solar Sentinel AI enforces a
              strict chronological train/test split separated by a 24-hour embargo gap, ensuring
              zero target-window overlap.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800/80 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-teal-700 dark:text-teal-400">
                  Brier Score &amp; Calibration
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  Platt-calibrated probabilities are verified against observed flare frequencies so
                  a 35% forecast reflects historical occurrence.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-sky-600 dark:text-sky-400">
                  True Skill Statistic (TSS)
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  TSS = TPR − FPR remains invariant to rare-event imbalance, penalizing false
                  alarms while rewarding genuine M/X flare detection.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 sm:p-8 flex flex-col justify-center space-y-5 order-2 lg:order-1">
            <h3 className="font-display text-xl font-semibold text-[#091318] dark:text-[#ECF4F6]">
              02. Operational Resilience for Orbital &amp; Ground Systems
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Early probabilistic warning gives satellite operators, aviation dispatchers, and power
              grid engineers actionable lead time before solar energetic particles and geomagnetic
              storms compound orbital drag and navigation errors.
            </p>
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800/80 pt-4">
              <li>
                <span className="font-mono text-teal-700 dark:text-teal-400">LEO Satellites:</span>{' '}
                Thermospheric heating increases atmospheric drag and orbital conjunction uncertainty.
              </li>
              <li>
                <span className="font-mono text-sky-600 dark:text-sky-400">Polar Aviation:</span>{' '}
                Shortwave radio blackouts (NOAA R-scale) degrade trans-polar HF communications.
              </li>
              <li>
                <span className="font-mono text-orange-600 dark:text-orange-400">Power &amp; GNSS:</span>{' '}
                Ionospheric scintillation degrades dual-frequency GPS timing and carrier lock.
              </li>
            </ul>
          </div>

          <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-[#060A0D] via-[#0B1C20] to-[#12171B] min-h-[260px] order-1 lg:order-2">
            <img
              src={orbitalConstellationImg}
              alt="Orbital satellite gliding above glowing turquoise-emerald aurora horizon"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#060A0D]/90 via-transparent to-transparent"
            />
            <div className="absolute bottom-4 left-4 right-4 text-xs font-mono text-slate-200">
              Orbital conjunction sensitivity increases during solar-driven thermospheric expansion
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
