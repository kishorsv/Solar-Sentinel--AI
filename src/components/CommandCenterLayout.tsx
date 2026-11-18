import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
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
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radio,
  RefreshCw,
  Satellite,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
import type {
  NasaFlaresApiResponse,
  NoaaXrayApiResponse,
  RiskLevel,
  SolarTelemetryResponse,
} from '../types/solar';

export type DashboardTab =
  | 'overview'
  | 'live'
  | 'predictions'
  | 'events'
  | 'analytics'
  | 'risk'
  | 'notifications'
  | 'profile'
  | 'settings';

interface CommandCenterLayoutProps {
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  onExitToLanding: () => void;
  telemetry: SolarTelemetryResponse | null;
  xrayData?: NoaaXrayApiResponse | null;
  flaresData?: NasaFlaresApiResponse | null;
  flaresLoading?: boolean;
  flaresError?: string | null;
  flareDateRange?: { startDate: string; endDate: string };
  onChangeFlareDateRange?: (range: { startDate: string; endDate: string }) => void;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  autoRefreshSec: number;
  onChangeAutoRefresh: (sec: number) => void;
  onManualRefresh: () => void;
  isDarkTheme: boolean;
  onToggleTheme: () => void;
}

const SIDEBAR_ITEMS: {
  id: DashboardTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Solar Monitoring', icon: Activity },
  { id: 'predictions', label: 'AI Predictions', icon: Cpu },
  { id: 'events', label: 'Solar Events', icon: Flame },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'risk', label: 'Risk Intelligence', icon: ShieldAlert },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function getRiskVisual(riskLevel: RiskLevel) {
  switch (riskLevel) {
    case 'Critical':
      return {
        text: 'text-rose-600 dark:text-rose-400',
        bg: 'bg-rose-500',
        border: 'border-rose-300 dark:border-rose-700/70',
        Icon: ShieldAlert,
      };
    case 'High':
      return {
        text: 'text-[#FF7518]',
        bg: 'bg-[#FF7518]',
        border: 'border-orange-300 dark:border-orange-700/70',
        Icon: AlertTriangle,
      };
    case 'Moderate':
      return {
        text: 'text-amber-600 dark:text-[#FFC857]',
        bg: 'bg-[#FFC857]',
        border: 'border-amber-300 dark:border-amber-700/70',
        Icon: Info,
      };
    default:
      return {
        text: 'text-emerald-600 dark:text-emerald-400',
        bg: 'bg-emerald-500',
        border: 'border-emerald-300 dark:border-emerald-700/70',
        Icon: ShieldCheck,
      };
  }
}

export function CommandCenterLayout({
  activeTab,
  onSelectTab,
  onExitToLanding,
  telemetry,
  xrayData = null,
  flaresData = null,
  flaresLoading = false,
  flaresError = null,
  flareDateRange,
  onChangeFlareDateRange,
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

  const shouldReduceMotion = useReducedMotion();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Solar Events explorer filters
  const [eventsClassFilter, setEventsClassFilter] = useState<'ALL' | 'M+' | 'X' | 'C+'>('M+');
  const [eventsSearch, setEventsSearch] = useState('');

  // Alerts & Notifications state
  const [ruleName, setRuleName] = useState('');
  const [ruleThreshold, setRuleThreshold] = useState(35);
  const [ruleMinClass, setRuleMinClass] = useState<'C5' | 'M1' | 'M5' | 'X1'>('M1');
  const [ruleEmailNotify, setRuleEmailNotify] = useState(true);
  const [creatingRule, setCreatingRule] = useState(false);
  const [alertStatusMsg, setAlertStatusMsg] = useState<string | null>(null);

  // Profile & Settings form state
  const [displayName, setDisplayName] = useState('');
  const [organization, setOrganization] = useState('');
  const [notificationEmail, setNotificationEmail] = useState('');
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(false);
  const [alertThresholdPct, setAlertThresholdPct] = useState(35);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || user?.displayName || '');
      setOrganization(profile.organization || '');
      setNotificationEmail(profile.notificationEmail || profile.email || user?.email || '');
      setEmailNotificationsEnabled(Boolean(profile.emailNotificationsEnabled));
      setAlertThresholdPct(profile.alertThresholdPct ?? 35);
    } else if (user) {
      setDisplayName(user.displayName || '');
      setNotificationEmail(user.email || '');
    }
  }, [profile, user]);

  const unreadCount = notifications.filter((n) => !n.acknowledged).length;
  const activeLabel = SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Overview';

  const mxFlares = useMemo(() => {
    return (telemetry?.recentFlares ?? []).filter(
      (f) => f.classLetter === 'M' || f.classLetter === 'X'
    );
  }, [telemetry]);

  const eventsSourceList = useMemo(() => {
    if (flaresData) {
      if (flaresData.events.length > 0 || flaresData.status === 'live') {
        return flaresData.events;
      }
      return flaresData.supplementalNoaaEvents;
    }
    return (telemetry?.recentFlares ?? []).map((f) => ({
      id: f.id,
      source: f.source,
      beginTime: f.beginTime,
      peakTime: f.maxTime,
      endTime: f.endTime,
      classType: f.flareClass,
      classLetter: f.classLetter,
      magnitude: f.classMagnitude,
      peakFluxWm2: f.peakFluxWm2,
      sourceLocation: f.location || null,
      activeRegionNum: f.region,
      link: null,
    }));
  }, [flaresData, telemetry]);

  const filteredEvents = useMemo(() => {
    const q = eventsSearch.trim().toLowerCase();
    return eventsSourceList.filter((f) => {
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
        f.classType.toLowerCase().includes(q) ||
        f.source.toLowerCase().includes(q) ||
        (f.activeRegionNum ? String(f.activeRegionNum).includes(q) : false) ||
        (f.sourceLocation ? f.sourceLocation.toLowerCase().includes(q) : false)
      );
    });
  }, [eventsSourceList, eventsClassFilter, eventsSearch]);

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

  const recentPredictionHistory = useMemo(() => {
    return [...(telemetry?.evaluation.backtestTimeline ?? [])].slice(-8).reverse();
  }, [telemetry]);

  const complexActiveRegions = useMemo(() => {
    return (telemetry?.activeRegions ?? []).filter((r) =>
      r.magClass.toLowerCase().includes('gamma') || r.magClass.toLowerCase().includes('delta')
    );
  }, [telemetry]);

  const handleSelectSidebar = (tab: DashboardTab) => {
    onSelectTab(tab);
    setMobileNavOpen(false);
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
    const currentRisk = telemetry.prediction.riskLevel;
    const matched = alerts.filter((a) => a.active && probPct >= a.probabilityThreshold);
    if (matched.length === 0) {
      await recordAlertNotification(user.uid, {
        alertId: 'manual_check',
        alertName: 'Live Threshold Evaluation',
        riskLevel: currentRisk,
        probabilityPct: probPct,
        channel: emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Checked live 24h probability (${probPct.toFixed(1)}%, ${currentRisk}). No active rule thresholds exceeded.`,
      });
      setAlertStatusMsg('Verification check logged to Notification History.');
      return;
    }
    for (const r of matched) {
      await recordAlertNotification(user.uid, {
        alertId: r.id,
        alertName: r.name,
        riskLevel: currentRisk,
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
      setProfileStatusMsg('Profile & notification preferences updated.');
    } catch (err) {
      setProfileStatusMsg(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const riskLevel = telemetry?.prediction.riskLevel ?? 'Low';
  const riskVisual = getRiskVisual(riskLevel);
  const RiskIcon = riskVisual.Icon;
  const currentProbPct = telemetry ? telemetry.prediction.predictedProbability24h * 100 : 0;

  return (
    <div className="min-h-screen bg-[#F5F7FF] dark:bg-[#050816] text-[#050816] dark:text-[#F5F7FF] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 bg-white dark:bg-[#0B1026] border-r border-slate-200 dark:border-slate-800/80 sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[74px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={onExitToLanding}
              className="font-display text-base font-semibold tracking-tight text-[#050816] dark:text-[#F5F7FF] hover:text-[#FF7518] transition-colors truncate cursor-pointer"
            >
              Solar Sentinel AI
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#111836] hover:text-[#050816] dark:hover:text-[#F5F7FF] transition-colors cursor-pointer ${
              sidebarCollapsed ? 'mx-auto' : ''
            }`}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => handleSelectSidebar(item.id)}
                className={`relative w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                } py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#FF7518]/15 to-[#FFC857]/10 text-[#FF7518] dark:text-[#FFC857] border border-[#FF7518]/35'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836] hover:text-[#050816] dark:hover:text-[#F5F7FF] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span
                    className={`font-mono text-[10px] rounded bg-[#FF7518] text-[#03040A] font-semibold ${
                      sidebarCollapsed ? 'absolute top-1.5 right-1.5 px-1 leading-tight' : 'px-1.5 py-0.5'
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 space-y-1.5">
          <button
            type="button"
            title={sidebarCollapsed ? 'Back to Landing Page' : undefined}
            onClick={onExitToLanding}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836] transition-colors cursor-pointer`}
          >
            <Home className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Back to Landing Page</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/65" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 w-72 bg-white dark:bg-[#0B1026] border-r border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-base font-semibold text-[#050816] dark:text-[#F5F7FF]">
                Solar Sentinel AI
              </span>
              <button
                type="button"
                aria-label="Close sidebar"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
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
                        ? 'bg-[#FF7518]/15 text-[#FF7518] dark:text-[#FFC857] border border-[#FF7518]/35'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#FF7518] text-[#03040A] font-semibold">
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
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111836] cursor-pointer"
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
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#03040A]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open command center menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium truncate">
              <span className="text-slate-400">Command Center / </span>
              <span className="text-[#050816] dark:text-[#F5F7FF] font-semibold">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {telemetry && (
              <span className="hidden md:inline-block text-xs font-mono text-slate-500 dark:text-slate-400">
                UTC {telemetry.fetchedAt.slice(11, 16)} ·{' '}
                <span className={telemetry.isStale ? 'text-[#FFC857]' : 'text-emerald-600 dark:text-emerald-400'}>
                  {telemetry.isStale ? 'Cached' : 'Live NOAA'}
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={onManualRefresh}
              disabled={refreshing}
              title="Refresh live solar data"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B1026] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#FF7518] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDarkTheme ? 'Switch to light observatory theme' : 'Switch to midnight dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B1026] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#FF7518] transition-colors cursor-pointer"
            >
              {isDarkTheme ? <Sun className="w-3.5 h-3.5 text-[#FFC857]" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDarkTheme ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSidebar('profile')}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold cursor-pointer"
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
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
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

                  {/* Data Source Status & Last Updated Bar */}
                  <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
                      <span className="text-slate-500 dark:text-slate-400">
                        Telemetry Status:{' '}
                        <span
                          className={
                            telemetry?.isStale
                              ? 'text-[#FFC857] font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          }
                        >
                          {loading && !telemetry
                            ? 'Connecting...'
                            : telemetry?.isStale
                              ? `Cached (${telemetry.cacheAgeSeconds}s)`
                              : 'Live NOAA SWPC'}
                        </span>
                      </span>
                      <span className="text-slate-400 hidden sm:inline">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        GOES Flux: {telemetry?.sources.noaaFlux.status ?? '—'}
                      </span>
                      <span className="text-slate-400 hidden sm:inline">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Flare Catalog: {telemetry?.sources.noaaFlares.status ?? '—'}
                      </span>
                      <span className="text-slate-400 hidden sm:inline">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        NASA DONKI: {telemetry?.sources.nasaDonki.status ?? '—'}
                      </span>
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400">
                      Updated: {telemetry ? telemetry.fetchedAt.replace('T', ' ').slice(0, 19) + ' UTC' : '—'}
                    </div>
                  </div>

                  {/* Top 4 Command Cards (or clean Skeleton on first load) */}
                  {loading && !telemetry ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {[0, 1, 2, 3].map((idx) => (
                        <div
                          key={idx}
                          className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-3 animate-pulse"
                        >
                          <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                          <div className="h-7 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                          <div className="h-3 w-36 bg-slate-200 dark:bg-slate-800 rounded" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Solar X-Ray Flux (0.1–0.8 nm)
                        </div>
                        <div className="font-mono text-2xl font-bold tabular-nums">
                          {telemetry ? telemetry.currentFlux.longFluxWm2.toExponential(2) : '—'}
                          <span className="text-xs font-normal text-slate-400 ml-1">W/m²</span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          Class{' '}
                          <span className="text-[#FF7518] dark:text-[#FFC857] font-semibold">
                            {telemetry?.currentFlux.flareClass ?? '—'}
                          </span>{' '}
                          · GOES-{telemetry?.currentFlux.satellite ?? 18}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          24h Flare Probability (M1.0+)
                        </div>
                        <div className="font-mono text-2xl font-bold text-[#FF7518] dark:text-[#FFC857] tabular-nums">
                          {telemetry ? `${currentProbPct.toFixed(1)}%` : '—'}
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
                          Risk-Level Classification
                        </div>
                        <div className={`flex items-center gap-2 font-display text-2xl font-bold ${riskVisual.text}`}>
                          <RiskIcon className="w-6 h-6 shrink-0" />
                          <span>{riskLevel}</span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          NOAA Scale: {telemetry?.currentFlux.rScaleText ?? 'R0 (None)'}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Current Solar Activity (31d)
                        </div>
                        <div className="font-mono text-2xl font-bold tabular-nums">
                          {mxFlares.length}
                          <span className="text-xs font-normal text-slate-400 ml-1.5">
                            M/X flares
                          </span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          Active Disk Regions: {telemetry?.activeRegions.length ?? 0}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Overview Charts Split */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <h3 className="font-display text-base font-semibold">
                            Live GOES-{telemetry?.currentFlux.satellite ?? 18} X-Ray Flux Chart
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            0.1–0.8 nm irradiance with M1.0 flare threshold (10⁻⁵ W/m²)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('live')}
                          className="text-xs font-semibold text-[#FF7518] hover:underline cursor-pointer"
                        >
                          Full Telemetry →
                        </button>
                      </div>

                      <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={overviewFluxData} margin={{ top: 10, right: 16, left: 4, bottom: 5 }}>
                            <defs>
                              <linearGradient id="overviewFluxGradV2" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#FF7518" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#FF7518" stopOpacity={0} />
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
                                  <div className="bg-[#03040A] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100">
                                    <div>{pt.time} UTC</div>
                                    <div className="text-[#FFC857]">
                                      {Number(pt.longFlux).toExponential(2)} W/m² ({pt.flareClass})
                                    </div>
                                  </div>
                                );
                              }}
                            />
                            <ReferenceLine y={1e-5} stroke="#FF7518" strokeDasharray="4 4" strokeOpacity={0.7} />
                            <Area
                              type="monotone"
                              dataKey="longFlux"
                              stroke="#FF7518"
                              strokeWidth={2}
                              fill="url(#overviewFluxGradV2)"
                              isAnimationActive={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <h3 className="font-display text-base font-semibold">
                            AI Probability vs Persistence
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Out-of-time 24h M+ forecast trajectory (%)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('analytics')}
                          className="text-xs font-semibold text-[#37BFFF] hover:underline cursor-pointer"
                        >
                          Brier &amp; TSS →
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
                                  <div className="bg-[#03040A] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100 space-y-0.5">
                                    <div>{pt.label} UTC</div>
                                    <div className="text-[#FFC857]">AI: {pt.aiPct}%</div>
                                    <div className="text-[#37BFFF]">Persistence: {pt.persPct}%</div>
                                  </div>
                                );
                              }}
                            />
                            <Line type="monotone" dataKey="aiPct" stroke="#FFC857" strokeWidth={2} dot={false} isAnimationActive={false} />
                            <Line type="stepAfter" dataKey="persPct" stroke="#37BFFF" strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* M-Class & X-Class Flare History + Solar Activity Timeline + Live Corona */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-display text-base font-semibold">
                            M-Class &amp; X-Class Event History (31 Days)
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Verified major solar eruptions from NOAA GOES &amp; Edited XRA catalogs
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('events')}
                          className="text-xs font-semibold text-[#FF7518] hover:underline cursor-pointer"
                        >
                          All {telemetry?.recentFlares.length ?? 0} Events →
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
                              mxFlares.slice(0, 7).map((f) => (
                                <tr key={f.id}>
                                  <td className="py-2 px-3">{f.maxTime.slice(0, 16).replace('T', ' ')}</td>
                                  <td className="py-2 px-3 font-semibold text-[#FF7518] dark:text-[#FFC857]">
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

                    <div className="lg:col-span-4 bg-[#03040A] border border-slate-800 rounded-xl p-4 flex flex-col justify-between text-[#F5F7FF]">
                      <div className="text-xs font-mono text-slate-400 flex items-center justify-between">
                        <span>Live Corona Flux Proxy</span>
                        <span className="text-[#FFC857]">{telemetry?.currentFlux.flareClass ?? '—'}</span>
                      </div>
                      <div className="h-52 my-2">
                        <SunCoronaVisualizer fluxWm2={telemetry?.currentFlux.longFluxWm2 ?? 1e-6} />
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between border-t border-slate-800/80 pt-2">
                        <span>NOAA GOES-{telemetry?.currentFlux.satellite ?? 18}</span>
                        <span>{telemetry ? `${telemetry.fetchedAt.slice(11, 19)} UTC` : '—'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Solar Activity Timeline & Prediction History */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-6 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-display text-base font-semibold">
                            Solar Activity Timeline (31-Day Cadence)
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Daily C, M, and X-class flare frequency across the solar disk
                          </p>
                        </div>
                      </div>
                      <div className="h-[200px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={telemetry?.evaluation.dailyActivity ?? []} margin={{ top: 8, right: 10, left: -10, bottom: 0 }}>
                            <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="date"
                              stroke="#64748B"
                              tick={{ fontSize: 10 }}
                              tickFormatter={(v: string) => v.slice(5)}
                              minTickGap={16}
                            />
                            <YAxis stroke="#64748B" tick={{ fontSize: 10 }} />
                            <Tooltip
                              content={({ active, payload }) => {
                                if (!active || !payload || !payload.length) return null;
                                const d = payload[0].payload;
                                return (
                                  <div className="bg-[#03040A] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100">
                                    <div>{d.date}</div>
                                    <div className="text-[#FFC857]">C: {d.cCount}</div>
                                    <div className="text-[#FF7518]">M: {d.mCount}</div>
                                    <div className="text-rose-400">X: {d.xCount}</div>
                                  </div>
                                );
                              }}
                            />
                            <Bar dataKey="cCount" stackId="a" fill="#FFC857" isAnimationActive={false} />
                            <Bar dataKey="mCount" stackId="a" fill="#FF7518" isAnimationActive={false} />
                            <Bar dataKey="xCount" stackId="a" fill="#F43F5E" isAnimationActive={false} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-6 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-display text-base font-semibold">
                            Out-of-Time Prediction History
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Recent chronological holdout windows vs realized next-24h outcome
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('predictions')}
                          className="text-xs font-semibold text-[#37BFFF] hover:underline cursor-pointer"
                        >
                          Feature Drivers →
                        </button>
                      </div>
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                            <tr>
                              <th className="py-2 px-3">Window UTC</th>
                              <th className="py-2 px-3 text-right">AI Prob</th>
                              <th className="py-2 px-3 text-right">Persist.</th>
                              <th className="py-2 px-3 text-right">Observed M+</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                            {recentPredictionHistory.map((pt) => (
                              <tr key={pt.timestamp}>
                                <td className="py-2 px-3">{pt.timestamp.slice(5, 16).replace('T', ' ')}</td>
                                <td className="py-2 px-3 text-right text-[#FF7518] dark:text-[#FFC857] font-semibold">
                                  {(pt.aiProbability * 100).toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 text-right text-sky-600 dark:text-[#37BFFF]">
                                  {(pt.persistenceProbability * 100).toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 text-right">
                                  {pt.actualMPlusNext24h === 1 ? (
                                    <span className="text-[#FF7518] font-semibold">Yes</span>
                                  ) : (
                                    <span className="text-slate-400">Quiet</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: LIVE SOLAR MONITORING */}
              {activeTab === 'live' && (
                <LiveMonitoringSection
                  data={telemetry}
                  xrayData={xrayData}
                  flaresData={flaresData}
                  flaresLoading={flaresLoading}
                  flaresError={flaresError}
                  flareDateRange={flareDateRange}
                  onChangeFlareDateRange={onChangeFlareDateRange}
                  loading={loading}
                  refreshing={refreshing}
                  error={error}
                  autoRefreshSec={autoRefreshSec}
                  onChangeAutoRefresh={onChangeAutoRefresh}
                  onManualRefresh={onManualRefresh}
                />
              )}

              {/* TAB 3: AI PREDICTIONS */}
              {activeTab === 'predictions' && (
                <PredictionRiskSection
                  data={telemetry}
                  onOpenAlerts={() => handleSelectSidebar('notifications')}
                />
              )}

              {/* TAB 4: SOLAR EVENTS */}
              {activeTab === 'events' && (
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-8">
                  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div className="space-y-1">
                      <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
                        NASA DONKI &amp; NOAA Flare Event Catalog
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Solar Events &amp; Active Regions Explorer
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {flaresData?.status === 'live'
                          ? `Live NASA DONKI FLR feed (${flaresData.events.length} events)`
                          : flaresData?.error || 'Observed solar flare records'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {flareDateRange && onChangeFlareDateRange && (
                        <div className="flex items-center gap-1.5 text-xs font-mono">
                          <input
                            type="date"
                            aria-label="Start date"
                            value={flareDateRange.startDate}
                            max={flareDateRange.endDate}
                            onChange={(e) =>
                              onChangeFlareDateRange({
                                ...flareDateRange,
                                startDate: e.target.value,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800"
                          />
                          <span className="text-slate-400">→</span>
                          <input
                            type="date"
                            aria-label="End date"
                            value={flareDateRange.endDate}
                            min={flareDateRange.startDate}
                            onChange={(e) =>
                              onChangeFlareDateRange({
                                ...flareDateRange,
                                endDate: e.target.value,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800"
                          />
                        </div>
                      )}
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={eventsSearch}
                          onChange={(e) => setEventsSearch(e.target.value)}
                          placeholder="Search class, region, source..."
                          className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 focus:outline-none focus:border-[#FF7518]"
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
                                ? 'bg-[#FF7518] text-[#03040A] font-semibold'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {tab}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* M-Class & X-Class Count Summary Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-xs text-slate-500 dark:text-slate-400">Total Filtered Flares</div>
                      <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                        {filteredEvents.length}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-xs text-slate-500 dark:text-slate-400">M-Class Flares (Window)</div>
                      <div className="font-mono text-2xl font-bold text-[#FF7518] tabular-nums mt-1">
                        {flaresData ? flaresData.counts.mClassCount : mxFlares.filter((f) => f.classLetter === 'M').length}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-xs text-slate-500 dark:text-slate-400">X-Class Flares (Window)</div>
                      <div className="font-mono text-2xl font-bold text-rose-500 tabular-nums mt-1">
                        {flaresData ? flaresData.counts.xClassCount : mxFlares.filter((f) => f.classLetter === 'X').length}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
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
                          {flaresLoading ? (
                            <tr>
                              <td colSpan={7} className="py-10 text-center text-slate-400 font-sans">
                                Fetching flare records for selected dates...
                              </td>
                            </tr>
                          ) : filteredEvents.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-10 text-center text-slate-400 font-sans">
                                No solar flare events match your selected date range and filter criteria.
                              </td>
                            </tr>
                          ) : (
                            filteredEvents.map((ev) => (
                              <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#111836]/60">
                                <td className="py-2.5 px-4">{ev.beginTime.slice(0, 16).replace('T', ' ')}</td>
                                <td className="py-2.5 px-4">
                                  {ev.peakTime ? ev.peakTime.slice(0, 16).replace('T', ' ') : '—'}
                                </td>
                                <td
                                  className={`py-2.5 px-4 font-semibold ${
                                    ev.classLetter === 'X'
                                      ? 'text-rose-500'
                                      : ev.classLetter === 'M'
                                        ? 'text-[#FF7518]'
                                        : ev.classLetter === 'C'
                                          ? 'text-amber-500'
                                          : 'text-slate-400'
                                  }`}
                                >
                                  {ev.classType}
                                </td>
                                <td className="py-2.5 px-4 text-right">
                                  {ev.peakFluxWm2 !== null ? ev.peakFluxWm2.toExponential(2) : 'N/A'}
                                </td>
                                <td className="py-2.5 px-4 text-right">
                                  {ev.activeRegionNum ? `AR ${ev.activeRegionNum}` : '—'}
                                </td>
                                <td className="py-2.5 px-4">{ev.sourceLocation || '—'}</td>
                                <td className="py-2.5 px-4 font-sans text-slate-500 dark:text-slate-400">{ev.source}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Active Disk Regions Table */}
                  <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                    <div>
                      <h3 className="font-display text-base font-semibold">
                        Active NOAA Sunspot Regions ({telemetry?.activeRegions.length ?? 0})
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Hale magnetic complexity and spot counts reported by NOAA SWPC
                      </p>
                    </div>
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 font-mono text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-2.5 px-4">Region</th>
                            <th className="py-2.5 px-4">Location</th>
                            <th className="py-2.5 px-4">Magnetic Class</th>
                            <th className="py-2.5 px-4">Spot Class</th>
                            <th className="py-2.5 px-4 text-right">Area (μh)</th>
                            <th className="py-2.5 px-4 text-right">C / M / X</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                          {(telemetry?.activeRegions ?? []).length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                                No numbered active regions currently reported.
                              </td>
                            </tr>
                          ) : (
                            (telemetry?.activeRegions ?? []).map((ar) => (
                              <tr key={ar.region}>
                                <td className="py-2 px-4 font-semibold text-[#FF7518] dark:text-[#FFC857]">
                                  AR {ar.region}
                                </td>
                                <td className="py-2 px-4">{ar.location}</td>
                                <td className="py-2 px-4">{ar.magClass}</td>
                                <td className="py-2 px-4">{ar.spotClass}</td>
                                <td className="py-2 px-4 text-right">{ar.area}</td>
                                <td className="py-2 px-4 text-right">
                                  {ar.cFlares} / {ar.mFlares} / {ar.xFlares}
                                </td>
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
                <AnalyticsSection
                  data={telemetry}
                  onRequireSignIn={() => handleSelectSidebar('profile')}
                />
              )}

              {/* TAB 6: RISK INTELLIGENCE */}
              {activeTab === 'risk' && (
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-8">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div className="space-y-1">
                      <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
                        Operational Risk Matrix
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Risk Intelligence &amp; Sector Readiness
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
                        Translating Solar Sentinel AI&apos;s calibrated 24-hour M-class probability
                        bands alongside official NOAA R-Scale blackout telemetry.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectSidebar('notifications')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold cursor-pointer self-start"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      Manage Alert Rules
                    </button>
                  </div>

                  {/* Two Distinct Classification Systems Side-by-Side */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-xs font-mono text-[#FF7518]">
                            SOLAR SENTINEL AI PROBABILITY BANDS
                          </div>
                          <h3 className="font-display text-xl font-semibold mt-1">
                            Current Risk Level:{' '}
                            <span className={riskVisual.text}>{riskLevel}</span>
                          </h3>
                        </div>
                        <div className="text-right font-mono">
                          <div className="text-2xl font-bold tabular-nums">
                            {currentProbPct.toFixed(1)}%
                          </div>
                          <div className="text-[11px] text-slate-400">
                            95% CI:{' '}
                            {telemetry
                              ? `${(telemetry.prediction.confidenceInterval95[0] * 100).toFixed(1)}%–${(
                                  telemetry.prediction.confidenceInterval95[1] * 100
                                ).toFixed(1)}%`
                              : '—'}
                          </div>
                        </div>
                      </div>

                      {/* Segmented Risk Scale Bar */}
                      <div className="space-y-2">
                        <div className="relative h-4 rounded-full overflow-hidden grid grid-cols-10 bg-slate-200 dark:bg-slate-900">
                          <div className="col-span-2 bg-emerald-500/75" title="Low: 0–15%" />
                          <div className="col-span-2 bg-[#FFC857]/80" title="Moderate: 15–35%" />
                          <div className="col-span-3 bg-[#FF7518]/85" title="High: 35–65%" />
                          <div className="col-span-3 bg-rose-500/85" title="Critical: 65–100%" />
                        </div>
                        <div className="relative h-4">
                          <div
                            className="absolute -top-1 -translate-x-1/2 flex flex-col items-center"
                            style={{ left: `${Math.min(98, Math.max(2, currentProbPct))}%` }}
                          >
                            <div className="w-2.5 h-2.5 rotate-45 bg-[#050816] dark:bg-[#F5F7FF] border border-[#FF7518]" />
                            <span className="text-[10px] font-mono text-[#FF7518] font-semibold mt-0.5">
                              {currentProbPct.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                        <div className="grid grid-cols-4 text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-1">
                          <div>Low (&lt;15%)</div>
                          <div>Moderate (15–34%)</div>
                          <div>High (35–64%)</div>
                          <div className="text-right">Critical (&ge;65%)</div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-2 border-t border-slate-200 dark:border-slate-800">
                        {telemetry?.prediction.summaryNote ??
                          'Waiting for live telemetry summary.'}
                      </p>
                    </div>

                    <div className="lg:col-span-5 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                      <div className="text-xs font-mono text-[#37BFFF]">
                        OFFICIAL NOAA SPACE WEATHER SCALES
                      </div>
                      <div className="flex items-baseline justify-between">
                        <div className="font-display text-3xl font-bold">
                          R{telemetry?.currentFlux.rScaleCurrent ?? 0}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {telemetry?.currentFlux.rScaleText ?? 'No Radio Blackout'}
                        </div>
                      </div>
                      <div className="space-y-2 text-xs border-t border-slate-200 dark:border-slate-800 pt-3">
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-500 dark:text-slate-400">
                            NOAA 24h Minor (R1–R2)
                          </span>
                          <span>
                            {telemetry?.currentFlux.noaaMinorProb24h !== null &&
                            telemetry?.currentFlux.noaaMinorProb24h !== undefined
                              ? `${telemetry.currentFlux.noaaMinorProb24h}%`
                              : 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-500 dark:text-slate-400">
                            NOAA 24h Major (R3–R5)
                          </span>
                          <span>
                            {telemetry?.currentFlux.noaaMajorProb24h !== null &&
                            telemetry?.currentFlux.noaaMajorProb24h !== undefined
                              ? `${telemetry.currentFlux.noaaMajorProb24h}%`
                              : 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-500 dark:text-slate-400">
                            Complex Magnetic Regions (γ / δ)
                          </span>
                          <span className="text-[#FF7518] font-semibold">
                            {complexActiveRegions.length}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Note: Official NOAA R-scales measure current ionospheric blackout severity
                        (M1=R1 through X20=R5), whereas Solar Sentinel risk tiers reflect predicted
                        24-hour M-class+ probability.
                      </p>
                    </div>
                  </div>

                  {/* Infrastructure Sector Operational Readiness */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {[
                      {
                        icon: Satellite,
                        sector: 'LEO Satellites & Orbital Drag',
                        guidance:
                          riskLevel === 'Critical' || riskLevel === 'High'
                            ? 'Elevated thermospheric heating risk. Schedule star-tracker checks and monitor conjunction drag updates.'
                            : 'Nominal orbital drag envelope. Maintain standard 24-hour telemetry ephemeris updates.',
                        accent: 'text-[#FFC857]',
                      },
                      {
                        icon: Radio,
                        sector: 'Aviation Polar HF Comms',
                        guidance:
                          riskLevel === 'Critical' || riskLevel === 'High'
                            ? 'Increased D-layer absorption probability on sunlit hemispheres. Prepare SATCOM backup routing.'
                            : 'HF propagation nominal across polar corridors; monitor GOES-18 short-channel hardness.',
                        accent: 'text-[#37BFFF]',
                      },
                      {
                        icon: Zap,
                        sector: 'Power Grids & GNSS Timing',
                        guidance:
                          riskLevel === 'Critical' || riskLevel === 'High'
                            ? 'Watch for follow-on coronal mass ejections if Earth-facing active regions erupt.'
                            : 'Low probability of flare-driven carrier lock disruption over the next 24 hours.',
                        accent: 'text-[#FF7518]',
                      },
                    ].map((item) => {
                      const SectorIcon = item.icon;
                      return (
                        <div
                          key={item.sector}
                          className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                        >
                          <SectorIcon className={`w-5 h-5 ${item.accent}`} />
                          <h3 className="font-display text-base font-semibold">{item.sector}</h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {item.guidance}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 7: NOTIFICATIONS */}
              {activeTab === 'notifications' && (
                <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div>
                      <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
                        Threshold Alert Rules &amp; Dispatch History
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Notifications &amp; Early Warning Rules
                      </h2>
                    </div>
                    {user && (
                      <button
                        type="button"
                        onClick={handleRunAlertCheck}
                        className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold cursor-pointer"
                      >
                        Run Live Threshold Check
                      </button>
                    )}
                  </div>

                  {!user ? (
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Sign in with Google to configure persistent flare probability alerts and
                        notification history in Cloud Firestore.
                      </p>
                      <button
                        type="button"
                        onClick={signInWithGoogle}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold cursor-pointer"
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
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#FF7518] text-[#03040A] text-xs font-semibold cursor-pointer"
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
                                  aria-label={`Delete ${r.name}`}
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
                                  <span className="font-mono text-[#FF7518]">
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

              {/* TAB 8: PROFILE */}
              {activeTab === 'profile' && (
                <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
                    <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
                      Operator Account &amp; Archive
                    </p>
                    <h2 className="font-display text-2xl font-semibold">
                      Operator Profile &amp; Saved Snapshots
                    </h2>
                  </div>

                  {!user ? (
                    <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4">
                      <h3 className="font-display text-lg font-semibold">Sign in with Google</h3>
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
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold cursor-pointer"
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

                        <button
                          type="submit"
                          disabled={savingProfile}
                          className="px-4 py-2 rounded-lg bg-[#FF7518] text-[#03040A] text-xs font-semibold cursor-pointer"
                        >
                          {savingProfile ? 'Saving...' : 'Save Profile'}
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
                                  aria-label={`Delete ${rep.title}`}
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

              {/* TAB 9: SETTINGS */}
              {activeTab === 'settings' && (
                <div className="space-y-10">
                  <div className="max-w-[1000px] mx-auto px-4 sm:px-6 pt-8 space-y-6">
                    <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
                      <p className="text-xs font-mono uppercase tracking-wider text-[#37BFFF]">
                        Workspace &amp; Telemetry Controls
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Platform Settings &amp; Architecture
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Appearance Theme */}
                      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                        <h3 className="font-display text-base font-semibold">Interface Theme</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Switch between Midnight Space Observatory (dark) and High-Contrast Solar
                          Lab (light).
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!isDarkTheme) onToggleTheme();
                            }}
                            className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              isDarkTheme
                                ? 'bg-[#03040A] border-[#FF7518] text-[#FFC857]'
                                : 'border-slate-300 text-slate-600'
                            }`}
                          >
                            <Moon className="w-3.5 h-3.5" />
                            Midnight Space
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isDarkTheme) onToggleTheme();
                            }}
                            className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              !isDarkTheme
                                ? 'bg-slate-100 border-[#FF7518] text-[#050816]'
                                : 'border-slate-800 text-slate-300'
                            }`}
                          >
                            <Sun className="w-3.5 h-3.5 text-[#FF7518]" />
                            Light Observatory
                          </button>
                        </div>
                      </div>

                      {/* Auto-Refresh Cadence */}
                      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                        <h3 className="font-display text-base font-semibold">
                          Live Telemetry Polling Cadence
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Control how frequently the dashboard requests updated NOAA GOES-18 flux
                          and re-scores the 24-hour model.
                        </p>
                        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                          {[
                            { sec: 60, label: '60s Live' },
                            { sec: 300, label: '5m Standard' },
                            { sec: 0, label: 'Manual' },
                          ].map((opt) => (
                            <button
                              key={opt.sec}
                              type="button"
                              onClick={() => onChangeAutoRefresh(opt.sec)}
                              className={`py-2.5 px-3 rounded-lg border cursor-pointer ${
                                autoRefreshSec === opt.sec
                                  ? 'bg-[#FF7518] border-[#FF7518] text-[#03040A] font-semibold'
                                  : 'border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Global Alert & Email Preferences (when signed in) */}
                    {user && (
                      <form
                        onSubmit={handleSaveProfile}
                        className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                      >
                        <div className="flex items-center justify-between">
                          <h3 className="font-display text-base font-semibold">
                            Global Risk &amp; Email Notification Preferences
                          </h3>
                          {profileStatusMsg && (
                            <span className="text-xs text-emerald-500">{profileStatusMsg}</span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                          <div>
                            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                              Global Alert Probability Threshold ({alertThresholdPct}%)
                            </label>
                            <input
                              type="range"
                              min={5}
                              max={95}
                              value={alertThresholdPct}
                              onChange={(e) => setAlertThresholdPct(Number(e.target.value))}
                              className="w-full accent-[#FF7518]"
                            />
                          </div>
                          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={emailNotificationsEnabled}
                              onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
                            />
                            Enable optional email notifications ({notificationEmail || user.email})
                          </label>
                        </div>
                        <button
                          type="submit"
                          disabled={savingProfile}
                          className="px-4 py-2 rounded-lg bg-[#FF7518] text-[#03040A] text-xs font-semibold cursor-pointer"
                        >
                          {savingProfile ? 'Saving...' : 'Save Settings'}
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Full Methodology & Architecture Section */}
                  <AboutSection />
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
