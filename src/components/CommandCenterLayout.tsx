import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bookmark,
  Check,
  Cpu,
  Flame,
  Home,
  Info,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import {
  acknowledgeUserNotification,
  createUserAlertRule,
  deleteSavedSnapshot,
  deleteUserAlertRule,
  deleteUserNotification,
  recordAlertNotification,
  toggleUserAlertRule,
  updateUserProfileSettings,
} from '../lib/firestoreStore';
import { LiveMonitoringSection } from './LiveMonitoringSection';
import { PredictionRiskSection } from './PredictionRiskSection';
import { AnalyticsSection } from './AnalyticsSection';
import { AboutSection } from './AboutSection';
import { SunCoronaVisualizer } from './SunCoronaVisualizer';
import type { SolarTelemetryResponse } from '../types/solar';

export type DashboardTab =
  | 'overview'
  | 'live'
  | 'predictions'
  | 'events'
  | 'analytics'
  | 'alerts'
  | 'about'
  | 'profile';

interface CommandCenterLayoutProps {
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  onExitToLanding: () => void;
  telemetry: SolarTelemetryResponse | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  autoRefreshSec: number;
  onChangeAutoRefresh: (sec: number) => void;
  onManualRefresh: () => void;
  isDarkTheme: boolean;
  onToggleTheme: () => void;
}

const SIDEBAR_ITEMS: { id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Monitoring', icon: Activity },
  { id: 'predictions', label: 'AI Predictions', icon: Cpu },
  { id: 'events', label: 'Solar Events', icon: Flame },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'alerts', label: 'Alerts', icon: Bell },
  { id: 'about', label: 'About', icon: Info },
  { id: 'profile', label: 'User Profile', icon: User },
];

export function CommandCenterLayout({
  activeTab,
  onSelectTab,
  onExitToLanding,
  telemetry,
  loading,
  refreshing,
  error,
  autoRefreshSec,
  onChangeAutoRefresh,
  onManualRefresh,
  isDarkTheme,
  onToggleTheme,
}: CommandCenterLayoutProps) {
  const {
    user,
    authError,
    profile,
    alerts,
    notifications,
    savedReports,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Solar Events explorer filters
  const [eventsClassFilter, setEventsClassFilter] = useState<'ALL' | 'M+' | 'X' | 'C+'>('M+');
  const [eventsSearch, setEventsSearch] = useState('');

  // Inline Alerts & Profile form state
  const [ruleName, setRuleName] = useState('');
  const [ruleThreshold, setRuleThreshold] = useState(35);
  const [ruleMinClass, setRuleMinClass] = useState<'C5' | 'M1' | 'M5' | 'X1'>('M1');
  const [ruleEmailNotify, setRuleEmailNotify] = useState(true);
  const [creatingRule, setCreatingRule] = useState(false);
  const [alertStatusMsg, setAlertStatusMsg] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [organization, setOrganization] = useState(profile?.organization || '');
  const [notificationEmail, setNotificationEmail] = useState(
    profile?.notificationEmail || user?.email || ''
  );
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(
    Boolean(profile?.emailNotificationsEnabled)
  );
  const [alertThresholdPct, setAlertThresholdPct] = useState(profile?.alertThresholdPct ?? 35);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);

  const unreadCount = notifications.filter((n) => !n.acknowledged).length;
  const activeLabel = SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Overview';

  const mxFlares = useMemo(() => {
    return (telemetry?.recentFlares ?? []).filter(
      (f) => f.classLetter === 'M' || f.classLetter === 'X'
    );
  }, [telemetry]);

  const filteredEvents = useMemo(() => {
    const q = eventsSearch.trim().toLowerCase();
    return (telemetry?.recentFlares ?? []).filter((f) => {
      if (eventsClassFilter === 'X' && f.classLetter !== 'X') return false;
      if (eventsClassFilter === 'M+' && f.classLetter !== 'M' && f.classLetter !== 'X') return false;
      if (
        eventsClassFilter === 'C+' &&
        f.classLetter !== 'C' &&
        f.classLetter !== 'M' &&
        f.classLetter !== 'X'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        f.flareClass.toLowerCase().includes(q) ||
        f.source.toLowerCase().includes(q) ||
        (f.region ? String(f.region).includes(q) : false) ||
        f.location.toLowerCase().includes(q)
      );
    });
  }, [telemetry, eventsClassFilter, eventsSearch]);

  const overviewFluxData = useMemo(() => {
    return (telemetry?.fluxSeries24h ?? []).slice(-60).map((pt) => ({
      time: pt.timeTag.slice(11, 16),
      longFlux: pt.longFlux,
      flareClass: pt.flareClass,
    }));
  }, [telemetry]);

  const overviewProbData = useMemo(() => {
    return (telemetry?.evaluation.backtestTimeline ?? []).slice(-40).map((pt) => ({
      label: `${pt.timestamp.slice(5, 10)} ${pt.timestamp.slice(11, 16)}`,
      aiPct: Number((pt.aiProbability * 100).toFixed(1)),
      persPct: Number((pt.persistenceProbability * 100).toFixed(1)),
    }));
  }, [telemetry]);

  const handleSelectSidebar = (tab: DashboardTab) => {
    onSelectTab(tab);
    setMobileNavOpen(false);
    if (tab === 'profile' && profile) {
      setDisplayName(profile.displayName || '');
      setOrganization(profile.organization || '');
      setNotificationEmail(profile.notificationEmail || profile.email || '');
      setEmailNotificationsEnabled(Boolean(profile.emailNotificationsEnabled));
      setAlertThresholdPct(profile.alertThresholdPct ?? 35);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreatingRule(true);
    setAlertStatusMsg(null);
    try {
      await createUserAlertRule(user.uid, {
        name: ruleName || `M+ >= ${ruleThreshold}% Rule`,
        probabilityThreshold: ruleThreshold,
        minFlareClass: ruleMinClass,
        emailNotify: ruleEmailNotify,
      });
      setRuleName('');
      setAlertStatusMsg('Alert rule saved to Firestore.');
    } catch (err) {
      setAlertStatusMsg(err instanceof Error ? err.message : 'Unable to save rule.');
    } finally {
      setCreatingRule(false);
    }
  };

  const handleRunAlertCheck = async () => {
    if (!user || !telemetry) return;
    const probPct = telemetry.prediction.predictedProbability24h * 100;
    const riskLevel = telemetry.prediction.riskLevel;
    const matched = alerts.filter((a) => a.active && probPct >= a.probabilityThreshold);
    if (matched.length === 0) {
      await recordAlertNotification(user.uid, {
        alertId: 'manual_check',
        alertName: 'Live Threshold Evaluation',
        riskLevel,
        probabilityPct: probPct,
        channel: emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Checked live 24h probability (${probPct.toFixed(1)}%, ${riskLevel}). No active rule thresholds exceeded.`,
      });
      setAlertStatusMsg('Verification check logged to Notification History.');
      return;
    }
    for (const r of matched) {
      await recordAlertNotification(user.uid, {
        alertId: r.id,
        alertName: r.name,
        riskLevel,
        probabilityPct: probPct,
        channel: r.emailNotify && emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Alert "${r.name}" triggered at ${probPct.toFixed(1)}% (threshold ${r.probabilityThreshold}%).`,
      });
    }
    setAlertStatusMsg(`Dispatched ${matched.length} alert(s).`);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    setProfileStatusMsg(null);
    try {
      await updateUserProfileSettings(user.uid, {
        displayName: displayName || user.displayName || 'Solar Operator',
        organization,
        emailNotificationsEnabled,
        alertThresholdPct,
        notificationEmail: notificationEmail || user.email || '',
      });
      setProfileStatusMsg('Profile & email preferences updated.');
    } catch (err) {
      setProfileStatusMsg(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const riskLevel = telemetry?.prediction.riskLevel ?? 'Low';
  const RiskIcon =
    riskLevel === 'Critical'
      ? ShieldAlert
      : riskLevel === 'High'
        ? AlertTriangle
        : riskLevel === 'Moderate'
          ? Info
          : ShieldCheck;

  const riskColor =
    riskLevel === 'Critical'
      ? 'text-rose-500 dark:text-rose-400'
      : riskLevel === 'High'
        ? 'text-orange-500 dark:text-orange-400'
        : riskLevel === 'Moderate'
          ? 'text-amber-600 dark:text-[#FFC857]'
          : 'text-emerald-600 dark:text-emerald-400';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050816] text-slate-900 dark:text-[#F5F7FF] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white dark:bg-[#0B1026] border-r border-slate-200 dark:border-slate-800/80 sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
          <button
            type="button"
            onClick={onExitToLanding}
            className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-[#F5F7FF] hover:text-[#FF7A18] transition-colors cursor-pointer"
          >
            Solar Sentinel AI
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSidebar(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500/15 text-[#FF7A18] dark:text-[#FFC857] border border-amber-500/30'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836] hover:text-slate-900 dark:hover:text-[#F5F7FF] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'alerts' && unreadCount > 0 && (
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#FF7A18] text-[#050816] font-semibold">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
          <button
            type="button"
            onClick={onExitToLanding}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836] transition-colors cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            Back to Landing Page
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-72 bg-white dark:bg-[#0B1026] border-r border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-base font-semibold text-slate-900 dark:text-[#F5F7FF]">
                Solar Sentinel AI
              </span>
              <button
                type="button"
                aria-label="Close sidebar"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSidebar(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-amber-500/15 text-[#FF7A18] dark:text-[#FFC857] border border-amber-500/30'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'alerts' && unreadCount > 0 && (
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#FF7A18] text-[#050816] font-semibold">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onExitToLanding();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836]"
              >
                <Home className="w-3.5 h-3.5" />
                Back to Landing Page
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Command Header */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#050816]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open command center menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium truncate">
              <span className="text-slate-400">Command Center / </span>
              <span className="text-slate-900 dark:text-[#F5F7FF] font-semibold">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {telemetry && (
              <span className="hidden md:inline-block text-xs font-mono text-slate-500 dark:text-slate-400">
                UTC {telemetry.fetchedAt.slice(11, 16)} ·{' '}
                {telemetry.isStale ? 'Cached' : 'Live NOAA'}
              </span>
            )}

            <button
              type="button"
              onClick={onManualRefresh}
              disabled={refreshing}
              title="Refresh live solar data"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B1026] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#FF7A18] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDarkTheme ? 'Switch to light observatory theme' : 'Switch to midnight dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B1026] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#FF7A18] transition-colors cursor-pointer"
            >
              {isDarkTheme ? <Sun className="w-3.5 h-3.5 text-[#FFC857]" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDarkTheme ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSidebar('profile')}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816] text-xs font-semibold cursor-pointer"
            >
              <User className="w-3.5 h-3.5" />
              <span className="truncate max-w-[100px]">
                {user ? profile?.displayName || user.displayName || 'Profile' : 'Sign In'}
              </span>
            </button>
          </div>
        </header>

        {/* Active View Body */}
        <main className="flex-1 overflow-x-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  {error && (
                    <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 rounded-lg p-4 flex items-center justify-between gap-4 text-xs text-rose-800 dark:text-rose-200">
                      <span>{error}</span>
                      <button
                        type="button"
                        onClick={onManualRefresh}
                        className="px-3 py-1.5 rounded bg-rose-600 text-white font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {/* Top 4 Command Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Current Solar X-Ray Flux
                      </div>
                      <div className="font-mono text-2xl font-bold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                        {loading && !telemetry
                          ? 'Loading...'
                          : telemetry
                            ? telemetry.currentFlux.longFluxWm2.toExponential(2)
                            : '—'}
                        <span className="text-xs font-normal text-slate-400 ml-1">W/m²</span>
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        Class{' '}
                        <span className="text-[#FF7A18] dark:text-[#FFC857] font-semibold">
                          {telemetry?.currentFlux.flareClass ?? '—'}
                        </span>{' '}
                        · GOES-{telemetry?.currentFlux.satellite ?? 18}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        24h AI M-Class+ Forecast
                      </div>
                      <div className="font-mono text-2xl font-bold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                        {telemetry
                          ? `${(telemetry.prediction.predictedProbability24h * 100).toFixed(1)}%`
                          : '—'}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        Persistence baseline:{' '}
                        {telemetry
                          ? `${(telemetry.prediction.persistenceBaseline24h * 100).toFixed(1)}%`
                          : '—'}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Solar Sentinel Risk Tier
                      </div>
                      <div className={`flex items-center gap-2 font-display text-2xl font-bold ${riskColor}`}>
                        <RiskIcon className="w-6 h-6 shrink-0" />
                        <span>{riskLevel}</span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Model probability band (non-NOAA)
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Latest Observed Solar Activity
                      </div>
                      <div className="font-mono text-2xl font-bold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                        {mxFlares.length}
                        <span className="text-xs font-normal text-slate-400 ml-1.5">
                          M/X flares (31d)
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        Latest M/X:{' '}
                        {mxFlares[0]
                          ? `${mxFlares[0].flareClass} (${mxFlares[0].maxTime.slice(5, 16).replace('T', ' ')})`
                          : 'None in 31d'}
                      </div>
                    </div>
                  </div>

                  {/* Overview Charts + Sun Visualizer Split */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Live Observation Chart (7 cols) */}
                    <div className="lg:col-span-7 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#F5F7FF]">
                            Live GOES-{telemetry?.currentFlux.satellite ?? 18} Observation Chart
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            0.1–0.8 nm X-ray flux irradiance (W/m²)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('live')}
                          className="text-xs font-semibold text-[#FF7A18] hover:underline cursor-pointer"
                        >
                          Full Telemetry
                        </button>
                      </div>

                      <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={overviewFluxData} margin={{ top: 10, right: 16, left: 4, bottom: 5 }}>
                            <defs>
                              <linearGradient id="overviewFluxGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#FF7A18" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#FF7A18" stopOpacity={0} />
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
                              width={52}
                            />
                            <Tooltip
                              content={({ active, payload }) => {
                                if (!active || !payload || !payload.length) return null;
                                const pt = payload[0].payload;
                                return (
                                  <div className="bg-[#050816] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100">
                                    <div>{pt.time} UTC</div>
                                    <div className="text-[#FFC857]">
                                      {Number(pt.longFlux).toExponential(2)} W/m² ({pt.flareClass})
                                    </div>
                                  </div>
                                );
                              }}
                            />
                            <ReferenceLine y={1e-5} stroke="#F97316" strokeDasharray="4 4" strokeOpacity={0.6} />
                            <Area
                              type="monotone"
                              dataKey="longFlux"
                              stroke="#FF7A18"
                              strokeWidth={2}
                              fill="url(#overviewFluxGrad)"
                              isAnimationActive={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Prediction Probability Chart (5 cols) */}
                    <div className="lg:col-span-5 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#F5F7FF]">
                            AI Probability vs Persistence
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Out-of-time 24h M+ forecast trajectory (%)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('analytics')}
                          className="text-xs font-semibold text-[#FF7A18] hover:underline cursor-pointer"
                        >
                          Brier / TSS
                        </button>
                      </div>

                      <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={overviewProbData} margin={{ top: 10, right: 12, left: 0, bottom: 5 }}>
                            <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="label" stroke="#64748B" tick={{ fontSize: 10 }} minTickGap={26} />
                            <YAxis domain={[0, 100]} stroke="#64748B" tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} width={38} />
                            <Tooltip
                              content={({ active, payload }) => {
                                if (!active || !payload || !payload.length) return null;
                                const pt = payload[0].payload;
                                return (
                                  <div className="bg-[#050816] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100 space-y-0.5">
                                    <div>{pt.label} UTC</div>
                                    <div className="text-[#FFC857]">AI: {pt.aiPct}%</div>
                                    <div className="text-sky-400">Persistence: {pt.persPct}%</div>
                                  </div>
                                );
                              }}
                            />
                            <Line type="monotone" dataKey="aiPct" stroke="#FFC857" strokeWidth={2} dot={false} isAnimationActive={false} />
                            <Line type="stepAfter" dataKey="persPct" stroke="#38BDF8" strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* M-Class & X-Class Flare History + Live Corona */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#F5F7FF]">
                            Recent M-Class &amp; X-Class Flare History (31 Days)
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Verified major solar eruptions from NOAA GOES &amp; Edited XRA catalogs
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('events')}
                          className="text-xs font-semibold text-[#FF7A18] hover:underline cursor-pointer"
                        >
                          All {telemetry?.recentFlares.length ?? 0} Events
                        </button>
                      </div>

                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                            <tr>
                              <th className="py-2.5 px-3">Peak UTC</th>
                              <th className="py-2.5 px-3">Class</th>
                              <th className="py-2.5 px-3 text-right">Peak Flux</th>
                              <th className="py-2.5 px-3 text-right">Region</th>
                              <th className="py-2.5 px-3">Source</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                            {mxFlares.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-slate-400 font-sans">
                                  No M-class or X-class flares observed in the trailing 31 days.
                                </td>
                              </tr>
                            ) : (
                              mxFlares.slice(0, 8).map((f) => (
                                <tr key={f.id}>
                                  <td className="py-2 px-3">{f.maxTime.slice(0, 16).replace('T', ' ')}</td>
                                  <td className="py-2 px-3 font-semibold text-[#FF7A18] dark:text-[#FFC857]">
                                    {f.flareClass}
                                  </td>
                                  <td className="py-2 px-3 text-right">{f.peakFluxWm2.toExponential(2)}</td>
                                  <td className="py-2 px-3 text-right">{f.region ? `AR ${f.region}` : '—'}</td>
                                  <td className="py-2 px-3 font-sans text-slate-500 dark:text-slate-400">{f.source}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="lg:col-span-4 bg-[#050816] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
                      <div className="text-xs font-mono text-slate-400 flex items-center justify-between">
                        <span>Live Corona Flux Proxy</span>
                        <span className="text-[#FFC857]">{telemetry?.currentFlux.flareClass ?? '—'}</span>
                      </div>
                      <div className="h-52 my-2">
                        <SunCoronaVisualizer fluxWm2={telemetry?.currentFlux.longFluxWm2 ?? 1e-6} />
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between border-t border-slate-800/80 pt-2">
                        <span>Sources: NOAA GOES / XRA</span>
                        <span>{telemetry ? `${telemetry.fetchedAt.slice(11, 19)} UTC` : '—'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: LIVE MONITORING */}
              {activeTab === 'live' && (
                <div className="bg-[#050816] text-[#F5F7FF]">
                  <LiveMonitoringSection
                    data={telemetry}
                    loading={loading}
                    refreshing={refreshing}
                    error={error}
                    autoRefreshSec={autoRefreshSec}
                    onChangeAutoRefresh={onChangeAutoRefresh}
                    onManualRefresh={onManualRefresh}
                  />
                </div>
              )}

              {/* TAB 3: AI PREDICTIONS */}
              {activeTab === 'predictions' && (
                <div className="bg-[#050816] text-[#F5F7FF]">
                  <PredictionRiskSection
                    data={telemetry}
                    onOpenAlerts={() => handleSelectSidebar('alerts')}
                  />
                </div>
              )}

              {/* TAB 4: SOLAR EVENTS */}
              {activeTab === 'events' && (
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div className="space-y-1">
                      <p className="text-xs font-mono uppercase tracking-wider text-[#FF7A18]">
                        31-Day Solar Flare Catalog
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Solar Events &amp; Active Regions Explorer
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={eventsSearch}
                          onChange={(e) => setEventsSearch(e.target.value)}
                          placeholder="Search class, region, source..."
                          className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 focus:outline-none focus:border-[#FF7A18]"
                        />
                      </div>
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800">
                        {(['ALL', 'C+', 'M+', 'X'] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setEventsClassFilter(tab)}
                            className={`px-2.5 py-1 text-xs font-mono rounded cursor-pointer ${
                              eventsClassFilter === tab
                                ? 'bg-[#FF7A18] text-[#050816] font-semibold'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {tab}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 font-mono text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-3 px-4">Begin UTC</th>
                            <th className="py-3 px-4">Peak UTC</th>
                            <th className="py-3 px-4">Class</th>
                            <th className="py-3 px-4 text-right">Peak Flux (W/m²)</th>
                            <th className="py-3 px-4 text-right">Region</th>
                            <th className="py-3 px-4">Location</th>
                            <th className="py-3 px-4">Source</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                          {filteredEvents.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-10 text-center text-slate-400 font-sans">
                                No solar flare events match your current filter criteria.
                              </td>
                            </tr>
                          ) : (
                            filteredEvents.map((ev) => (
                              <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#111836]/60">
                                <td className="py-2.5 px-4">{ev.beginTime.slice(0, 16).replace('T', ' ')}</td>
                                <td className="py-2.5 px-4">{ev.maxTime.slice(0, 16).replace('T', ' ')}</td>
                                <td
                                  className={`py-2.5 px-4 font-semibold ${
                                    ev.classLetter === 'X'
                                      ? 'text-rose-500'
                                      : ev.classLetter === 'M'
                                        ? 'text-[#FF7A18]'
                                        : ev.classLetter === 'C'
                                          ? 'text-amber-500'
                                          : 'text-slate-400'
                                  }`}
                                >
                                  {ev.flareClass}
                                </td>
                                <td className="py-2.5 px-4 text-right">{ev.peakFluxWm2.toExponential(2)}</td>
                                <td className="py-2.5 px-4 text-right">{ev.region ? `AR ${ev.region}` : '—'}</td>
                                <td className="py-2.5 px-4">{ev.location || '—'}</td>
                                <td className="py-2.5 px-4 font-sans text-slate-500 dark:text-slate-400">{ev.source}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: ANALYTICS */}
              {activeTab === 'analytics' && (
                <div className="bg-[#050816] text-[#F5F7FF]">
                  <AnalyticsSection
                    data={telemetry}
                    onRequireSignIn={() => handleSelectSidebar('profile')}
                  />
                </div>
              )}

              {/* TAB 6: ALERTS */}
              {activeTab === 'alerts' && (
                <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div>
                      <p className="text-xs font-mono uppercase tracking-wider text-[#FF7A18]">
                        Threshold Alert Rules &amp; History
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Early Warning Alert Configuration
                      </h2>
                    </div>
                    {user && (
                      <button
                        type="button"
                        onClick={handleRunAlertCheck}
                        className="px-4 py-2 rounded-lg bg-[#FF7A18] text-[#050816] text-xs font-semibold cursor-pointer"
                      >
                        Run Live Threshold Check
                      </button>
                    )}
                  </div>

                  {!user ? (
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Sign in with Google to configure persistent flare probability alerts and
                        notification history in Firestore.
                      </p>
                      <button
                        type="button"
                        onClick={signInWithGoogle}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816] text-xs font-semibold cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4" />
                        Sign In with Google
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      <div className="lg:col-span-5 space-y-4">
                        <form
                          onSubmit={handleCreateRule}
                          className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                        >
                          <h3 className="font-display text-base font-semibold">New Alert Rule</h3>
                          {alertStatusMsg && (
                            <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">
                              {alertStatusMsg}
                            </div>
                          )}
                          <div>
                            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                              Alert Name
                            </label>
                            <input
                              type="text"
                              maxLength={80}
                              value={ruleName}
                              onChange={(e) => setRuleName(e.target.value)}
                              placeholder="e.g., Polar HF Advisory"
                              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 text-xs"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                                Min Probability (%)
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={99}
                                value={ruleThreshold}
                                onChange={(e) => setRuleThreshold(Number(e.target.value))}
                                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                                Flare Class
                              </label>
                              <select
                                value={ruleMinClass}
                                onChange={(e) =>
                                  setRuleMinClass(e.target.value as 'C5' | 'M1' | 'M5' | 'X1')
                                }
                                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 text-xs font-mono"
                              >
                                <option value="C5">C5.0+</option>
                                <option value="M1">M1.0+</option>
                                <option value="M5">M5.0+</option>
                                <option value="X1">X1.0+</option>
                              </select>
                            </div>
                          </div>
                          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={ruleEmailNotify}
                              onChange={(e) => setRuleEmailNotify(e.target.checked)}
                            />
                            Send optional email alerts when enabled
                          </label>
                          <button
                            type="submit"
                            disabled={creatingRule}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#FF7A18] text-[#050816] text-xs font-semibold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {creatingRule ? 'Saving...' : 'Create Alert Rule'}
                          </button>
                        </form>

                        <div className="space-y-2.5">
                          {alerts.map((r) => (
                            <div
                              key={r.id}
                              className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">{r.name}</div>
                                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                  &gt;= {r.probabilityThreshold}% · {r.minFlareClass}+
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleUserAlertRule(user.uid, r.id, !r.active)}
                                  className="px-2.5 py-1 rounded text-xs font-mono border border-slate-300 dark:border-slate-700 cursor-pointer"
                                >
                                  {r.active ? 'Active' : 'Paused'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteUserAlertRule(user.uid, r.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="lg:col-span-7 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                        <h3 className="font-display text-base font-semibold">
                          Notification Dispatch History
                        </h3>
                        {notifications.length === 0 ? (
                          <div className="py-12 text-center text-xs text-slate-400">
                            No notifications triggered yet.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {notifications.map((n) => (
                              <div
                                key={n.id}
                                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5"
                              >
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-semibold">{n.alertName}</span>
                                  <span className="font-mono text-[#FF7A18]">
                                    {n.riskLevel} · {n.probabilityPct.toFixed(1)}% · {n.channel}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                                <div className="flex justify-end gap-3 text-[11px]">
                                  {!n.acknowledged && (
                                    <button
                                      type="button"
                                      onClick={() => acknowledgeUserNotification(user.uid, n.id)}
                                      className="inline-flex items-center gap-1 text-emerald-500 cursor-pointer"
                                    >
                                      <Check className="w-3 h-3" />
                                      Acknowledge
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => deleteUserNotification(user.uid, n.id)}
                                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 7: ABOUT */}
              {activeTab === 'about' && (
                <div className="bg-[#050816] text-[#F5F7FF]">
                  <AboutSection />
                </div>
              )}

              {/* TAB 8: USER PROFILE */}
              {activeTab === 'profile' && (
                <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
                    <p className="text-xs font-mono uppercase tracking-wider text-[#FF7A18]">
                      Account &amp; Workspace Settings
                    </p>
                    <h2 className="font-display text-2xl font-semibold">
                      Operator Profile &amp; Saved Snapshots
                    </h2>
                  </div>

                  {!user ? (
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4">
                      <h3 className="font-display text-lg font-semibold">
                        Sign in with Google
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400">
                        Manage your personal flare alert thresholds, email preferences, and saved
                        model evaluation snapshots securely via Firebase Authentication.
                      </p>
                      {authError && (
                        <div className="p-3 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                          {authError}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={signInWithGoogle}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816] text-xs font-semibold cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4" />
                        Continue with Google
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                      <form
                        onSubmit={handleSaveProfile}
                        className="md:col-span-6 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-sm font-semibold">{user.email}</div>
                            <div className="text-xs text-slate-400">Verified Firebase Session</div>
                          </div>
                          <button
                            type="button"
                            onClick={signOutUser}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            Sign Out
                          </button>
                        </div>

                        {profileStatusMsg && (
                          <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-500">
                            {profileStatusMsg}
                          </div>
                        )}

                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                            Display Name
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                            Organization
                          </label>
                          <input
                            type="text"
                            maxLength={120}
                            value={organization}
                            onChange={(e) => setOrganization(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                            Notification Email
                          </label>
                          <div className="relative">
                            <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="email"
                              maxLength={160}
                              value={notificationEmail}
                              onChange={(e) => setNotificationEmail(e.target.value)}
                              className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 text-xs"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                            Global Risk Threshold ({alertThresholdPct}%)
                          </label>
                          <input
                            type="range"
                            min={5}
                            max={95}
                            value={alertThresholdPct}
                            onChange={(e) => setAlertThresholdPct(Number(e.target.value))}
                            className="w-full accent-[#FF7A18]"
                          />
                        </div>

                        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={emailNotificationsEnabled}
                            onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
                          />
                          Enable optional email notifications
                        </label>

                        <button
                          type="submit"
                          disabled={savingProfile}
                          className="px-4 py-2 rounded-lg bg-[#FF7A18] text-[#050816] text-xs font-semibold cursor-pointer"
                        >
                          {savingProfile ? 'Saving...' : 'Save Preferences'}
                        </button>
                      </form>

                      <div className="md:col-span-6 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                        <h3 className="font-display text-base font-semibold">
                          Saved Prediction Snapshots
                        </h3>
                        {savedReports.length === 0 ? (
                          <div className="py-10 text-center text-xs text-slate-400 space-y-2">
                            <Bookmark className="w-5 h-5 mx-auto text-slate-500" />
                            <p>No saved snapshots yet. Save one from the Analytics view.</p>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {savedReports.map((rep) => (
                              <div
                                key={rep.id}
                                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">{rep.title}</div>
                                  <div className="text-[11px] font-mono text-slate-400">
                                    P(M+): {rep.predictedProbabilityPct.toFixed(1)}% · Brier:{' '}
                                    {rep.brierScore.toFixed(3)} · TSS: {rep.tss.toFixed(3)}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => deleteSavedSnapshot(user.uid, rep.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
