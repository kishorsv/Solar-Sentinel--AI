import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bookmark,
  BookmarkCheck,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Flame,
  Globe,
  Home,
  Image as ImageIcon,
  Info,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  Orbit,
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
  deleteSavedSolarEvent,
  deleteUserAlertRule,
  deleteUserNotification,
  markAllNotificationsRead,
  recordAlertNotification,
  saveSolarEventBookmark,
  toggleUserAlertRule,
  updateUserProfileSettings,
} from '../lib/firestoreStore';
import { LiveMonitoringSection } from './LiveMonitoringSection';
import { PredictionRiskSection } from './PredictionRiskSection';
import { AnalyticsSection } from './AnalyticsSection';
import { AboutSection } from './AboutSection';
import { SunCoronaVisualizer } from './SunCoronaVisualizer';
import { AuthPanel } from './AuthPanel';
import { AdminMonitorSection } from './AdminMonitorSection';
import { ImpactIntelligenceSection } from './ImpactIntelligenceSection';
import { SatelliteRiskSection } from './SatelliteRiskSection';
import { CopilotPanel } from './CopilotPanel';
import { SunEarthVisualization } from './SunEarthVisualization';
import type {
  AlertEvaluateResponse,
  ModelHealthResponse,
  ModelHistoryEntry,
  NasaFlareRecord,
  NasaFlaresApiResponse,
  NoaaXrayApiResponse,
  RiskLevel,
  SolarTelemetryResponse,
  SpaceWeatherEnvironmentResponse,
} from '../types/solar';

export type DashboardTab =
  | 'overview'
  | 'live'
  | 'predictions'
  | 'impact'
  | 'satellite'
  | 'events'
  | 'analytics'
  | 'risk'
  | 'copilot'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'admin';

interface CommandCenterLayoutProps {
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  onExitToLanding: () => void;
  telemetry: SolarTelemetryResponse | null;
  spaceWeather?: SpaceWeatherEnvironmentResponse | null;
  spaceWeatherLoading?: boolean;
  onRefreshSpaceWeather?: () => void;
  xrayData?: NoaaXrayApiResponse | null;
  flaresData?: NasaFlaresApiResponse | null;
  modelHealth?: ModelHealthResponse | null;
  modelHistory?: ModelHistoryEntry[];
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
  adminOnly?: boolean;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Solar Monitoring', icon: Activity },
  { id: 'predictions', label: 'AI Predictions', icon: Cpu },
  { id: 'impact', label: 'Impact & Sun–Earth', icon: Globe },
  { id: 'satellite', label: 'Satellite Risk', icon: Orbit },
  { id: 'events', label: 'Solar Events', icon: Flame },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'risk', label: 'Risk Intelligence', icon: ShieldAlert },
  { id: 'copilot', label: 'AI Copilot', icon: Bot },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'admin', label: 'Admin Monitor', icon: Database, adminOnly: true },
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
        text: 'text-orange-600 dark:text-orange-400',
        bg: 'bg-orange-500',
        border: 'border-orange-300 dark:border-orange-700/70',
        Icon: AlertTriangle,
      };
    case 'Moderate':
      return {
        text: 'text-amber-600 dark:text-amber-400',
        bg: 'bg-amber-400',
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
  spaceWeather = null,
  spaceWeatherLoading = false,
  onRefreshSpaceWeather,
  xrayData = null,
  flaresData = null,
  modelHealth = null,
  modelHistory = [],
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
    isAdmin,
    profile,
    alerts,
    notifications,
    savedReports,
    savedEvents,
    signOutUser,
    deleteAccount,
  } = useAuth();

  const shouldReduceMotion = useReducedMotion();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [copilotDrawerOpen, setCopilotDrawerOpen] = useState(false);

  // Solar Events explorer filters, pagination & inspector
  const [eventsClassFilter, setEventsClassFilter] = useState<'ALL' | 'M+' | 'X' | 'C+'>('M+');
  const [eventsSearch, setEventsSearch] = useState('');
  const [eventsPage, setEventsPage] = useState(1);
  const [selectedEvent, setSelectedEvent] = useState<NasaFlareRecord | null>(null);
  const [eventBookmarkMsg, setEventBookmarkMsg] = useState<string | null>(null);

  // Alerts & Notifications state
  const [ruleName, setRuleName] = useState('');
  const [ruleThreshold, setRuleThreshold] = useState(35);
  const [ruleMinClass, setRuleMinClass] = useState<'C5' | 'M1' | 'M5' | 'X1'>('M1');
  const [ruleEmailNotify, setRuleEmailNotify] = useState(true);
  const [creatingRule, setCreatingRule] = useState(false);
  const [runningAlertCheck, setRunningAlertCheck] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'forecast' | 'observed_event'>('all');
  const [alertStatusMsg, setAlertStatusMsg] = useState<string | null>(null);

  // Profile & Settings form state
  const [displayName, setDisplayName] = useState('');
  const [photoURL, setPhotoURL] = useState('');
  const [organization, setOrganization] = useState('');
  const [preferredTheme, setPreferredTheme] = useState<'dark' | 'light'>(
    isDarkTheme ? 'dark' : 'light'
  );
  const [notificationEmail, setNotificationEmail] = useState('');
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(false);
  const [alertThresholdPct, setAlertThresholdPct] = useState(35);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || user?.displayName || '');
      setPhotoURL(profile.photoURL || user?.photoURL || '');
      setOrganization(profile.organization || '');
      setPreferredTheme(profile.preferredTheme === 'light' ? 'light' : 'dark');
      setNotificationEmail(profile.notificationEmail || profile.email || user?.email || '');
      setEmailNotificationsEnabled(Boolean(profile.emailNotificationsEnabled));
      setAlertThresholdPct(profile.alertThresholdPct ?? 35);
    } else if (user) {
      setDisplayName(user.displayName || '');
      setPhotoURL(user.photoURL || '');
      setNotificationEmail(user.email || '');
    }
  }, [profile, user]);

  const unreadCount = notifications.filter((n) => !n.acknowledged).length;
  const visibleSidebarItems = useMemo(
    () => SIDEBAR_ITEMS.filter((item) => !item.adminOnly || isAdmin),
    [isAdmin]
  );
  const activeLabel = SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Overview';
  const savedEventIds = useMemo(
    () => new Set(savedEvents.map((e) => e.eventId)),
    [savedEvents]
  );
  const isVerifiedSession = Boolean(user && user.emailVerified);

  const formatTimestamp = (ts: unknown): string => {
    if (
      ts &&
      typeof ts === 'object' &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    }
    return 'Active Session';
  };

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

  const EVENTS_PAGE_SIZE = 15;
  const totalEventPages = Math.max(1, Math.ceil(filteredEvents.length / EVENTS_PAGE_SIZE));
  const safeEventsPage = Math.min(eventsPage, totalEventPages);
  const pagedEvents = useMemo(() => {
    const start = (safeEventsPage - 1) * EVENTS_PAGE_SIZE;
    return filteredEvents.slice(start, start + EVENTS_PAGE_SIZE);
  }, [filteredEvents, safeEventsPage]);

  useEffect(() => {
    setEventsPage(1);
  }, [eventsClassFilter, eventsSearch, flareDateRange?.startDate, flareDateRange?.endDate]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (notifFilter === 'unread') return !n.acknowledged;
      if (notifFilter === 'forecast') return n.eventType === 'forecast' || !n.eventType;
      if (notifFilter === 'observed_event') return n.eventType === 'observed_event';
      return true;
    });
  }, [notifications, notifFilter]);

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
    if (!user || !user.emailVerified || !telemetry) return;
    setRunningAlertCheck(true);
    setAlertStatusMsg(null);
    try {
      const res = await fetch('/api/alerts/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rules: alerts,
          emailNotificationsEnabled,
          includeManualFallback: true,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Alert evaluation failed (HTTP ${res.status})`);
      }
      const evaluated = (await res.json()) as AlertEvaluateResponse;
      let dispatchedCount = 0;
      for (const candidate of evaluated.candidates) {
        const id = await recordAlertNotification(user.uid, {
          alertId: candidate.alertId,
          alertName: candidate.alertName,
          dedupeKey: candidate.dedupeKey,
          eventType: candidate.eventType,
          sourceTimestamp: candidate.sourceTimestamp,
          riskLevel: candidate.riskLevel,
          probabilityPct: candidate.probabilityPct,
          channel: candidate.channel,
          message: candidate.message,
        });
        if (id) dispatchedCount++;
      }

      setAlertStatusMsg(
        dispatchedCount > 0
          ? `Dispatched ${dispatchedCount} new alert(s) to Firestore Dispatch History (${evaluated.summary}).`
          : `All matching forecast rules and observed events are already deduplicated for this window (${evaluated.summary}).`
      );
    } catch (err) {
      setAlertStatusMsg(
        err instanceof Error ? err.message : 'Unable to evaluate alert thresholds.'
      );
    } finally {
      setRunningAlertCheck(false);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!user || !user.emailVerified) return;
    const unreadIds = notifications.filter((n) => !n.acknowledged).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setMarkingAllRead(true);
    try {
      await markAllNotificationsRead(user.uid, unreadIds);
      setAlertStatusMsg(`Marked ${unreadIds.length} notification(s) as read.`);
    } catch (err) {
      setAlertStatusMsg(err instanceof Error ? err.message : 'Failed to mark notifications read.');
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) return;
    setSavingProfile(true);
    setProfileStatusMsg(null);
    try {
      await updateUserProfileSettings(
        user.uid,
        {
          displayName: displayName || user.displayName || 'Solar Operator',
          photoURL,
          organization,
          preferredTheme,
          emailNotificationsEnabled,
          alertThresholdPct,
          notificationEmail: notificationEmail || user.email || '',
        },
        user
      );
      if ((preferredTheme === 'dark') !== isDarkTheme) {
        onToggleTheme();
      }
      setProfileStatusMsg('Profile & notification preferences updated.');
    } catch (err) {
      setProfileStatusMsg(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleBookmarkEvent = async (ev: {
    id: string;
    classType: string;
    beginTime: string;
    peakTime: string | null;
    peakFluxWm2: number | null;
    source: string;
    activeRegionNum: number | null;
  }) => {
    if (!user || !user.emailVerified) {
      handleSelectSidebar('profile');
      return;
    }
    try {
      await saveSolarEventBookmark(user.uid, {
        id: ev.id,
        flareClass: ev.classType,
        beginTime: ev.beginTime,
        peakTime: ev.peakTime,
        peakFluxWm2: ev.peakFluxWm2 ?? 0,
        source: ev.source,
        activeRegion: ev.activeRegionNum,
      });
      setEventBookmarkMsg(`Bookmarked ${ev.classType} flare (${ev.beginTime.slice(0, 10)}) to your profile.`);
      setTimeout(() => setEventBookmarkMsg(null), 3500);
    } catch (err) {
      setEventBookmarkMsg(err instanceof Error ? err.message : 'Failed to bookmark event.');
    }
  };

  const riskLevel = telemetry?.prediction.riskLevel ?? 'Low';
  const riskVisual = getRiskVisual(riskLevel);
  const RiskIcon = riskVisual.Icon;
  const currentProbPct = telemetry ? telemetry.prediction.predictedProbability24h * 100 : 0;

  return (
    <div className="min-h-screen bg-[#F2F6F7] dark:bg-[#060A0D] text-[#091318] dark:text-[#ECF4F6] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 bg-white dark:bg-[#0D1318] border-r border-slate-200 dark:border-slate-800/80 sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[74px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={onExitToLanding}
              className="font-display text-base font-semibold tracking-tight text-[#091318] dark:text-[#ECF4F6] hover:text-teal-600 dark:text-teal-400 transition-colors truncate cursor-pointer"
            >
              Solar Sentinel AI
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#121C22] hover:text-[#091318] dark:hover:text-[#ECF4F6] transition-colors cursor-pointer ${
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
          {visibleSidebarItems.map((item) => {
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
                    ? 'bg-gradient-to-r from-[#14B8A6]/15 to-[#2DD4BF]/10 text-teal-700 dark:text-teal-400 border border-teal-500/35'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#121C22] hover:text-[#091318] dark:hover:text-[#ECF4F6] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span
                    className={`font-mono text-[10px] rounded bg-teal-500 text-[#041014] font-semibold ${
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
            } py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#121C22] transition-colors cursor-pointer`}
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
          <aside className="relative z-10 w-72 bg-white dark:bg-[#0D1318] border-r border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-base font-semibold text-[#091318] dark:text-[#ECF4F6]">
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
              {visibleSidebarItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSidebar(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-teal-500/15 text-teal-700 dark:text-teal-400 border border-teal-500/35'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#121C22]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-teal-500 text-[#041014] font-semibold">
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
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#121C22] cursor-pointer"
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
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#05080B]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-4">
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
              <span className="text-[#091318] dark:text-[#ECF4F6] font-semibold">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {telemetry && (
              <span className="hidden md:inline-block text-xs font-mono text-slate-500 dark:text-slate-400">
                UTC {telemetry.fetchedAt.slice(11, 16)} ·{' '}
                <span className={telemetry.isStale ? 'text-teal-300' : 'text-emerald-600 dark:text-emerald-400'}>
                  {telemetry.isStale ? 'Cached' : 'Live NOAA'}
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={() => setCopilotDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-400/45 bg-sky-400/10 text-xs font-semibold text-sky-700 dark:text-sky-500 dark:text-sky-400 hover:bg-sky-400/20 transition-colors cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ask Copilot</span>
            </button>

            <button
              type="button"
              onClick={onManualRefresh}
              disabled={refreshing}
              title="Refresh live solar data"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0D1318] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-500 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDarkTheme ? 'Switch to light observatory theme' : 'Switch to midnight dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0D1318] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-500 transition-colors cursor-pointer"
            >
              {isDarkTheme ? <Sun className="w-3.5 h-3.5 text-teal-300" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDarkTheme ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSidebar('profile')}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold cursor-pointer"
            >
              {(photoURL || user?.photoURL) ? (
                <img
                  src={photoURL || user?.photoURL || ''}
                  alt={profile?.displayName || 'User'}
                  className="w-4 h-4 rounded-full object-cover"
                />
              ) : (
                <User className="w-3.5 h-3.5" />
              )}
              <span className="truncate max-w-[110px]">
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
                  <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
                      <span className="text-slate-500 dark:text-slate-400">
                        Telemetry Status:{' '}
                        <span
                          className={
                            telemetry?.isStale
                              ? 'text-teal-300 font-semibold'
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
                      <span className="text-slate-400 hidden sm:inline">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        ML Model:{' '}
                        <span className={modelHealth?.modelLoaded ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-teal-300'}>
                          {modelHealth?.modelVersion ?? telemetry?.prediction.modelVersion ?? 'GBDT'} ({modelHealth?.status ?? 'ready'})
                        </span>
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
                          className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-3 animate-pulse"
                        >
                          <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                          <div className="h-7 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                          <div className="h-3 w-36 bg-slate-200 dark:bg-slate-800 rounded" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Solar X-Ray Flux (0.1–0.8 nm)
                        </div>
                        <div className="font-mono text-2xl font-bold tabular-nums">
                          {telemetry ? telemetry.currentFlux.longFluxWm2.toExponential(2) : '—'}
                          <span className="text-xs font-normal text-slate-400 ml-1">W/m²</span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          Class{' '}
                          <span className="text-teal-700 dark:text-teal-400 font-semibold">
                            {telemetry?.currentFlux.flareClass ?? '—'}
                          </span>{' '}
                          · GOES-{telemetry?.currentFlux.satellite ?? 18}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          24h Flare Probability (M1.0+)
                        </div>
                        <div className="font-mono text-2xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                          {telemetry ? `${currentProbPct.toFixed(1)}%` : '—'}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          Persistence baseline:{' '}
                          {telemetry
                            ? `${(telemetry.prediction.persistenceBaseline24h * 100).toFixed(1)}%`
                            : '—'}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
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

                      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-1.5">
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
                    <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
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
                          className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Full Telemetry →
                        </button>
                      </div>

                      <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={overviewFluxData} margin={{ top: 10, right: 16, left: 4, bottom: 5 }}>
                            <defs>
                              <linearGradient id="overviewFluxGradV2" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.35} />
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
                              width={52}
                            />
                            <Tooltip
                              content={({ active, payload }) => {
                                if (!active || !payload || !payload.length) return null;
                                const pt = payload[0].payload;
                                return (
                                  <div className="bg-[#05080B] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100">
                                    <div>{pt.time} UTC</div>
                                    <div className="text-teal-300">
                                      {Number(pt.longFlux).toExponential(2)} W/m² ({pt.flareClass})
                                    </div>
                                  </div>
                                );
                              }}
                            />
                            <ReferenceLine y={1e-5} stroke="#14B8A6" strokeDasharray="4 4" strokeOpacity={0.7} />
                            <Area
                              type="monotone"
                              dataKey="longFlux"
                              stroke="#14B8A6"
                              strokeWidth={2}
                              fill="url(#overviewFluxGradV2)"
                              isAnimationActive={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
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
                          className="text-xs font-semibold text-sky-500 dark:text-sky-400 hover:underline cursor-pointer"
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
                                  <div className="bg-[#05080B] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100 space-y-0.5">
                                    <div>{pt.label} UTC</div>
                                    <div className="text-teal-300">AI: {pt.aiPct}%</div>
                                    <div className="text-sky-500 dark:text-sky-400">Persistence: {pt.persPct}%</div>
                                  </div>
                                );
                              }}
                            />
                            <Line type="monotone" dataKey="aiPct" stroke="#2DD4BF" strokeWidth={2} dot={false} isAnimationActive={false} />
                            <Line type="stepAfter" dataKey="persPct" stroke="#38BDF8" strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* M-Class & X-Class Flare History + Solar Activity Timeline + Live Corona */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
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
                          className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          All {telemetry?.recentFlares.length ?? 0} Events →
                        </button>
                      </div>

                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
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
                                  <td className="py-2 px-3 font-semibold text-teal-700 dark:text-teal-400">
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

                    <div className="lg:col-span-4 bg-[#05080B] border border-slate-800 rounded-xl p-4 flex flex-col justify-between text-[#ECF4F6]">
                      <div className="text-xs font-mono text-slate-400 flex items-center justify-between">
                        <span>Live Corona Flux Proxy</span>
                        <span className="text-teal-300">{telemetry?.currentFlux.flareClass ?? '—'}</span>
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
                    <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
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
                                  <div className="bg-[#05080B] border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-slate-100">
                                    <div>{d.date}</div>
                                    <div className="text-teal-300">C: {d.cCount}</div>
                                    <div className="text-teal-600 dark:text-teal-400">M: {d.mCount}</div>
                                    <div className="text-rose-400">X: {d.xCount}</div>
                                  </div>
                                );
                              }}
                            />
                            <Bar dataKey="cCount" stackId="a" fill="#2DD4BF" isAnimationActive={false} />
                            <Bar dataKey="mCount" stackId="a" fill="#14B8A6" isAnimationActive={false} />
                            <Bar dataKey="xCount" stackId="a" fill="#F43F5E" isAnimationActive={false} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-6 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-4">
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
                          className="text-xs font-semibold text-sky-500 dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          Feature Drivers →
                        </button>
                      </div>
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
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
                                <td className="py-2 px-3 text-right text-teal-700 dark:text-teal-400 font-semibold">
                                  {(pt.aiProbability * 100).toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 text-right text-sky-600 dark:text-sky-500 dark:text-sky-400">
                                  {(pt.persistenceProbability * 100).toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 text-right">
                                  {pt.actualMPlusNext24h === 1 ? (
                                    <span className="text-teal-600 dark:text-teal-400 font-semibold">Yes</span>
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

                  {/* Interactive Sun-Earth Coupling Overview */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-semibold">
                          Live Sun–Earth Space Weather Coupling
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Conceptual visualization grounded in live NOAA GOES X-ray, L1 solar wind/IMF, and planetary Kp feeds
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('impact')}
                          className="text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Impact Intelligence →
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectSidebar('satellite')}
                          className="text-sky-500 dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          Satellite Risk →
                        </button>
                      </div>
                    </div>
                    <SunEarthVisualization telemetry={telemetry} spaceWeather={spaceWeather} />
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
                  modelHealth={modelHealth}
                  modelHistory={modelHistory}
                  onOpenAlerts={() => handleSelectSidebar('notifications')}
                  onRefreshForecast={onManualRefresh}
                />
              )}

              {/* TAB 4: SOLAR EVENTS */}
              {activeTab === 'events' && (
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-8">
                  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div className="space-y-1">
                      <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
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
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800"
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
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800"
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
                          className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 focus:outline-none focus:border-teal-500"
                        />
                      </div>
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800">
                        {(['ALL', 'C+', 'M+', 'X'] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setEventsClassFilter(tab)}
                            className={`px-2.5 py-1 text-xs font-mono rounded cursor-pointer ${
                              eventsClassFilter === tab
                                ? 'bg-teal-500 text-[#041014] font-semibold'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {tab}
                          </button>
                        ))}
                      </div>
                      <a
                        href={`/api/solar/events.csv?${new URLSearchParams({
                          startDate: flareDateRange?.startDate ?? '',
                          endDate: flareDateRange?.endDate ?? '',
                          classFilter: eventsClassFilter,
                          ...(eventsSearch.trim() ? { q: eventsSearch.trim() } : {}),
                        }).toString()}`}
                        download
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1318] text-xs font-semibold hover:border-sky-400 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                        CSV
                      </a>
                    </div>
                  </div>

                  {/* M-Class & X-Class Count Summary Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-xs text-slate-500 dark:text-slate-400">Total Filtered Flares</div>
                      <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                        {filteredEvents.length}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-xs text-slate-500 dark:text-slate-400">M-Class Flares (Window)</div>
                      <div className="font-mono text-2xl font-bold text-teal-600 dark:text-teal-400 tabular-nums mt-1">
                        {flaresData ? flaresData.counts.mClassCount : mxFlares.filter((f) => f.classLetter === 'M').length}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-xs text-slate-500 dark:text-slate-400">X-Class Flares (Window)</div>
                      <div className="font-mono text-2xl font-bold text-rose-500 tabular-nums mt-1">
                        {flaresData ? flaresData.counts.xClassCount : mxFlares.filter((f) => f.classLetter === 'X').length}
                      </div>
                    </div>
                  </div>

                  {eventBookmarkMsg && (
                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">
                      {eventBookmarkMsg}
                    </div>
                  )}

                  {/* Click-to-Inspect Event Detail Drawer Card */}
                  {selectedEvent && (
                    <div className="bg-white dark:bg-[#0D1318] border border-teal-500/50 rounded-xl p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
                            Solar Event Detail Inspector · {selectedEvent.id}
                          </div>
                          <h3 className="font-display text-lg font-semibold mt-0.5">
                            Class {selectedEvent.classType} Solar Flare ({selectedEvent.source})
                          </h3>
                        </div>
                        <div className="flex items-center gap-2">
                          {selectedEvent.link && (
                            <a
                              href={selectedEvent.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-sky-500 dark:text-sky-400 hover:border-sky-400"
                            >
                              NASA Reference
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedEvent(null)}
                            aria-label="Close event inspector"
                            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500">Begin UTC</div>
                          <div className="mt-0.5 font-semibold">{selectedEvent.beginTime.slice(0, 19).replace('T', ' ')}</div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500">Peak UTC</div>
                          <div className="mt-0.5 font-semibold">
                            {selectedEvent.peakTime ? selectedEvent.peakTime.slice(0, 19).replace('T', ' ') : 'N/A'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500">End UTC</div>
                          <div className="mt-0.5 font-semibold">
                            {selectedEvent.endTime ? selectedEvent.endTime.slice(0, 19).replace('T', ' ') : 'N/A'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500">Peak Flux</div>
                          <div className="mt-0.5 font-semibold text-teal-300">
                            {selectedEvent.peakFluxWm2 !== null ? `${selectedEvent.peakFluxWm2.toExponential(2)} W/m²` : 'N/A'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500">Active Region</div>
                          <div className="mt-0.5 font-semibold">
                            {selectedEvent.activeRegionNum ? `AR ${selectedEvent.activeRegionNum}` : 'N/A'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500">Disk Location</div>
                          <div className="mt-0.5 font-semibold">{selectedEvent.sourceLocation || 'N/A'}</div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 col-span-2">
                          <div className="text-[11px] text-slate-500">Current L1 / Kp Context (Live Telemetry)</div>
                          <div className="mt-0.5 font-semibold">
                            {spaceWeather?.current
                              ? `Kp ${spaceWeather.current.kpIndex !== null ? spaceWeather.current.kpIndex.toFixed(1) : 'N/A'} · Wind ${spaceWeather.current.protonSpeedKms !== null ? Math.round(spaceWeather.current.protonSpeedKms) + ' km/s' : 'N/A'} · G${spaceWeather.current.gScaleCurrent}`
                              : 'Syncing space weather context...'}
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Missing fields are explicitly marked N/A when omitted by upstream NASA DONKI or NOAA catalogs. Live L1 wind and Kp readings reflect current conditions rather than archival event-time magnetospheric states.
                      </p>
                    </div>
                  )}

                  <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 font-mono text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-3 px-4">Begin UTC</th>
                            <th className="py-3 px-4">Peak UTC</th>
                            <th className="py-3 px-4">Class</th>
                            <th className="py-3 px-4 text-right">Peak Flux (W/m²)</th>
                            <th className="py-3 px-4 text-right">Region</th>
                            <th className="py-3 px-4">Location</th>
                            <th className="py-3 px-4">Source</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                          {flaresLoading ? (
                            <tr>
                              <td colSpan={8} className="py-10 text-center text-slate-400 font-sans">
                                Fetching flare records for selected dates...
                              </td>
                            </tr>
                          ) : pagedEvents.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="py-10 text-center text-slate-400 font-sans">
                                No solar flare events match your selected date range and filter criteria.
                              </td>
                            </tr>
                          ) : (
                            pagedEvents.map((ev) => {
                              const isBookmarked = savedEventIds.has(ev.id);
                              const isSelected = selectedEvent?.id === ev.id;
                              return (
                                <tr
                                  key={ev.id}
                                  onClick={() => setSelectedEvent(ev)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-teal-500/10'
                                      : 'hover:bg-slate-50 dark:hover:bg-[#121C22]/60'
                                  }`}
                                >
                                  <td className="py-2.5 px-4">{ev.beginTime.slice(0, 16).replace('T', ' ')}</td>
                                  <td className="py-2.5 px-4">
                                    {ev.peakTime ? ev.peakTime.slice(0, 16).replace('T', ' ') : 'N/A'}
                                  </td>
                                  <td
                                    className={`py-2.5 px-4 font-semibold ${
                                      ev.classLetter === 'X'
                                        ? 'text-rose-500'
                                        : ev.classLetter === 'M'
                                          ? 'text-teal-600 dark:text-teal-400'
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
                                    {ev.activeRegionNum ? `AR ${ev.activeRegionNum}` : 'N/A'}
                                  </td>
                                  <td className="py-2.5 px-4">{ev.sourceLocation || 'N/A'}</td>
                                  <td className="py-2.5 px-4 font-sans text-slate-500 dark:text-slate-400">{ev.source}</td>
                                  <td className="py-2.5 px-4 text-right">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleBookmarkEvent(ev);
                                      }}
                                      title={isBookmarked ? 'Saved to profile' : 'Bookmark flare event'}
                                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-sans cursor-pointer ${
                                        isBookmarked
                                          ? 'bg-emerald-500/15 text-emerald-400'
                                          : 'border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:border-teal-500'
                                      }`}
                                    >
                                      {isBookmarked ? (
                                        <BookmarkCheck className="w-3.5 h-3.5" />
                                      ) : (
                                        <Bookmark className="w-3.5 h-3.5" />
                                      )}
                                      {isBookmarked ? 'Saved' : 'Save'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Pagination Controls */}
                    {filteredEvents.length > EVENTS_PAGE_SIZE && (
                      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-500">
                          Showing {(safeEventsPage - 1) * EVENTS_PAGE_SIZE + 1}–
                          {Math.min(safeEventsPage * EVENTS_PAGE_SIZE, filteredEvents.length)} of{' '}
                          {filteredEvents.length} events
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={safeEventsPage <= 1}
                            onClick={() => setEventsPage((p) => Math.max(1, p - 1))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            Prev
                          </button>
                          <span>
                            {safeEventsPage} / {totalEventPages}
                          </span>
                          <button
                            type="button"
                            disabled={safeEventsPage >= totalEventPages}
                            onClick={() => setEventsPage((p) => Math.min(totalEventPages, p + 1))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                          >
                            Next
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Active Disk Regions Table */}
                  <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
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
                        <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 font-mono text-slate-500 dark:text-slate-400">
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
                                <td className="py-2 px-4 font-semibold text-teal-700 dark:text-teal-400">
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
                  modelHistory={modelHistory}
                  onRequireSignIn={() => handleSelectSidebar('profile')}
                />
              )}

              {/* NEW TAB: IMPACT & SUN-EARTH */}
              {activeTab === 'impact' && (
                <ImpactIntelligenceSection
                  telemetry={telemetry}
                  spaceWeather={spaceWeather}
                  loading={spaceWeatherLoading}
                  onRefresh={() => onRefreshSpaceWeather?.()}
                />
              )}

              {/* NEW TAB: SATELLITE RISK */}
              {activeTab === 'satellite' && (
                <SatelliteRiskSection
                  spaceWeather={spaceWeather}
                  loading={spaceWeatherLoading}
                  onRefresh={() => onRefreshSpaceWeather?.()}
                />
              )}

              {/* NEW TAB: AI COPILOT */}
              {activeTab === 'copilot' && (
                <div className="max-w-[1060px] mx-auto px-4 sm:px-6 py-8">
                  <CopilotPanel telemetry={telemetry} spaceWeather={spaceWeather} />
                </div>
              )}

              {/* TAB 6: RISK INTELLIGENCE */}
              {activeTab === 'risk' && (
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-8">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div className="space-y-1">
                      <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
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
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold cursor-pointer self-start"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      Manage Alert Rules
                    </button>
                  </div>

                  {/* Two Distinct Classification Systems Side-by-Side */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-xs font-mono text-teal-600 dark:text-teal-400">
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
                          <div className="col-span-2 bg-teal-400/80" title="Moderate: 15–35%" />
                          <div className="col-span-3 bg-teal-500/85" title="High: 35–65%" />
                          <div className="col-span-3 bg-rose-500/85" title="Critical: 65–100%" />
                        </div>
                        <div className="relative h-4">
                          <div
                            className="absolute -top-1 -translate-x-1/2 flex flex-col items-center"
                            style={{ left: `${Math.min(98, Math.max(2, currentProbPct))}%` }}
                          >
                            <div className="w-2.5 h-2.5 rotate-45 bg-[#060A0D] dark:bg-[#F2F6F7] border border-teal-500" />
                            <span className="text-[10px] font-mono text-teal-600 dark:text-teal-400 font-semibold mt-0.5">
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

                    <div className="lg:col-span-5 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                      <div className="text-xs font-mono text-sky-500 dark:text-sky-400">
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
                          <span className="text-teal-600 dark:text-teal-400 font-semibold">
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
                        accent: 'text-teal-300',
                      },
                      {
                        icon: Radio,
                        sector: 'Aviation Polar HF Comms',
                        guidance:
                          riskLevel === 'Critical' || riskLevel === 'High'
                            ? 'Increased D-layer absorption probability on sunlit hemispheres. Prepare SATCOM backup routing.'
                            : 'HF propagation nominal across polar corridors; monitor GOES-18 short-channel hardness.',
                        accent: 'text-sky-500 dark:text-sky-400',
                      },
                      {
                        icon: Zap,
                        sector: 'Power Grids & GNSS Timing',
                        guidance:
                          riskLevel === 'Critical' || riskLevel === 'High'
                            ? 'Watch for follow-on coronal mass ejections if Earth-facing active regions erupt.'
                            : 'Low probability of flare-driven carrier lock disruption over the next 24 hours.',
                        accent: 'text-teal-600 dark:text-teal-400',
                      },
                    ].map((item) => {
                      const SectorIcon = item.icon;
                      return (
                        <div
                          key={item.sector}
                          className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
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
                <div className="max-w-[1140px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div>
                      <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
                        Intelligent Threshold &amp; Observed Event Engine
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Notifications &amp; Early Warning Rules
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Separates AI 24-hour Forecast Alerts from Observed Solar Flare / Kp Storm Events with deterministic deduplication.
                      </p>
                    </div>
                    {isVerifiedSession && (
                      <div className="flex flex-wrap items-center gap-2">
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllNotificationsRead}
                            disabled={markingAllRead}
                            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:border-sky-400 cursor-pointer"
                          >
                            {markingAllRead ? 'Updating...' : `Mark All Read (${unreadCount})`}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleRunAlertCheck}
                          disabled={runningAlertCheck}
                          className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {runningAlertCheck ? 'Evaluating Feeds...' : 'Evaluate Forecasts & Events'}
                        </button>
                      </div>
                    )}
                  </div>

                  {!isVerifiedSession || !user ? (
                    <div className="max-w-[680px]">
                      <AuthPanel
                        title="Sign In to Manage Alert Rules"
                        subtitle="Sign in with Google or verified email credentials to create owner-isolated flare threshold alerts and view dispatch history."
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      <div className="lg:col-span-5 space-y-4">
                        <form
                          onSubmit={handleCreateRule}
                          className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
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
                              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs"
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
                                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs font-mono"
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
                                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs font-mono"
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
                            Prefer email notification channel when enabled
                          </label>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Email preference saved in Firestore; no external SMTP delivery server is configured in this preview—alerts are recorded directly to your Dispatch History.
                          </p>
                          <button
                            type="submit"
                            disabled={creatingRule}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-500 text-[#041014] text-xs font-semibold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {creatingRule ? 'Saving...' : 'Create Alert Rule'}
                          </button>
                        </form>

                        <div className="space-y-2.5">
                          {alerts.map((r) => (
                            <div
                              key={r.id}
                              className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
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

                      <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="font-display text-base font-semibold">
                            Notification Dispatch History ({filteredNotifications.length})
                          </h3>
                          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 text-[11px] font-mono">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'unread', label: 'Unread' },
                                { id: 'forecast', label: 'Forecasts' },
                                { id: 'observed_event', label: 'Observed' },
                              ] as const
                            ).map((tab) => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setNotifFilter(tab.id)}
                                className={`px-2 py-1 rounded cursor-pointer ${
                                  notifFilter === tab.id
                                    ? 'bg-teal-500 text-[#041014] font-semibold'
                                    : 'text-slate-500 dark:text-slate-300'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {filteredNotifications.length === 0 ? (
                          <div className="py-12 text-center text-xs text-slate-400">
                            No notifications match this filter.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {filteredNotifications.map((n) => {
                              const isObserved = n.eventType === 'observed_event';
                              const isManual = n.eventType === 'manual_check';
                              return (
                                <div
                                  key={n.id}
                                  className={`p-3.5 rounded-lg border space-y-1.5 ${
                                    !n.acknowledged
                                      ? 'border-teal-500/45 bg-teal-500/5'
                                      : 'border-slate-200 dark:border-slate-800'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase border ${
                                          isObserved
                                            ? 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                                            : isManual
                                              ? 'bg-slate-500/15 text-slate-400 border-slate-500/35'
                                              : 'bg-sky-400/15 text-sky-500 dark:text-sky-400 border-sky-400/35'
                                        }`}
                                      >
                                        {isObserved
                                          ? 'Observed Event'
                                          : isManual
                                            ? 'Manual Check'
                                            : 'Forecast Alert'}
                                      </span>
                                      <span className="font-semibold">{n.alertName}</span>
                                    </div>
                                    <span className="font-mono text-teal-600 dark:text-teal-400">
                                      {n.riskLevel} · {n.probabilityPct.toFixed(1)}% · {n.channel}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                                  <div className="flex items-center justify-between gap-3 text-[11px]">
                                    <span className="font-mono text-slate-400">
                                      {n.sourceTimestamp
                                        ? `Source UTC: ${n.sourceTimestamp.slice(0, 19).replace('T', ' ')}`
                                        : ''}
                                    </span>
                                    <div className="flex items-center gap-3">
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
                                </div>
                              );
                            })}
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
                    <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
                      Operator Account &amp; Archive
                    </p>
                    <h2 className="font-display text-2xl font-semibold">
                      Operator Profile &amp; Saved Snapshots
                    </h2>
                  </div>

                  {!isVerifiedSession || !user ? (
                    <div className="max-w-[680px]">
                      <AuthPanel />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                      <div className="md:col-span-6 space-y-5">
                        <form
                          onSubmit={handleSaveProfile}
                          className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {(photoURL || user.photoURL) ? (
                                <img
                                  src={photoURL || user.photoURL || ''}
                                  alt={displayName || 'Operator'}
                                  className="w-10 h-10 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-teal-500/20 text-teal-600 dark:text-teal-400 flex items-center justify-center font-semibold text-sm shrink-0">
                                  {(displayName || user.email || 'O').slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">{user.email}</div>
                                <div className="text-[11px] font-mono text-slate-400">
                                  {isAdmin ? 'Administrator · ' : 'Operator · '}
                                  Joined {formatTimestamp(profile?.createdAt)}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  Last Login: {formatTimestamp(profile?.lastLoginAt)}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={signOutUser}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs shrink-0 cursor-pointer"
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
                              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs"
                            />
                          </div>

                          <div>
                            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                              Profile Photo URL
                            </label>
                            <div className="relative">
                              <ImageIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="url"
                                maxLength={500}
                                value={photoURL}
                                onChange={(e) => setPhotoURL(e.target.value)}
                                placeholder="https://..."
                                className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs"
                              />
                            </div>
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
                              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                                Preferred Theme
                              </label>
                              <select
                                value={preferredTheme}
                                onChange={(e) => setPreferredTheme(e.target.value as 'dark' | 'light')}
                                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs"
                              >
                                <option value="dark">Midnight Space (Dark)</option>
                                <option value="light">Solar Lab (Light)</option>
                              </select>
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
                                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs"
                                />
                              </div>
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={savingProfile}
                            className="px-4 py-2 rounded-lg bg-teal-500 text-[#041014] text-xs font-semibold cursor-pointer"
                          >
                            {savingProfile ? 'Saving...' : 'Save Profile'}
                          </button>
                        </form>

                        {/* 2-Step Account Deletion */}
                        <div className="bg-rose-50/70 dark:bg-rose-950/20 border border-rose-300 dark:border-rose-900/60 rounded-xl p-4 space-y-2.5">
                          <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                            Account Deletion &amp; Privacy Erasure
                          </div>
                          {!confirmDeleteOpen ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOpen(true)}
                              className="px-3.5 py-1.5 rounded-lg border border-rose-400 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                            >
                              Delete My Account &amp; Firestore Data
                            </button>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-[11px] text-rose-700 dark:text-rose-200">
                                This permanently erases your profile, preferences, alert rules,
                                notifications, saved predictions, bookmarked events, and login
                                credentials.
                              </p>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={deletingAccount}
                                  onClick={async () => {
                                    setDeletingAccount(true);
                                    await deleteAccount();
                                    setDeletingAccount(false);
                                    setConfirmDeleteOpen(false);
                                  }}
                                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-60 cursor-pointer"
                                >
                                  {deletingAccount ? 'Deleting...' : 'Confirm Permanent Deletion'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteOpen(false)}
                                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="md:col-span-6 space-y-5">
                        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                          <h3 className="font-display text-base font-semibold">
                            Saved Prediction Snapshots ({savedReports.length})
                          </h3>
                          {savedReports.length === 0 ? (
                            <div className="py-8 text-center text-xs text-slate-400 space-y-2">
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
                                    onClick={() =>
                                      deleteSavedSnapshot(user.uid, rep.id, rep.collectionSource)
                                    }
                                    className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                          <h3 className="font-display text-base font-semibold">
                            Bookmarked Solar Events ({savedEvents.length})
                          </h3>
                          {savedEvents.length === 0 ? (
                            <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                              <Flame className="w-5 h-5 mx-auto text-slate-500" />
                              <p>Bookmark solar flare events in the Solar Events Explorer.</p>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              {savedEvents.map((ev) => (
                                <div
                                  key={ev.id}
                                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold">
                                      {ev.flareClass} Flare · {ev.beginTime.slice(0, 16).replace('T', ' ')} UTC
                                    </div>
                                    <div className="text-[11px] font-mono text-slate-400">
                                      Flux {ev.peakFluxWm2.toExponential(2)} W/m² · {ev.source}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${ev.flareClass}`}
                                    onClick={() => deleteSavedSolarEvent(user.uid, ev.id)}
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
                    </div>
                  )}
                </div>
              )}

              {/* TAB 9: SETTINGS */}
              {activeTab === 'settings' && (
                <div className="space-y-10">
                  <div className="max-w-[1000px] mx-auto px-4 sm:px-6 pt-8 space-y-6">
                    <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
                      <p className="text-xs font-mono uppercase tracking-wider text-sky-500 dark:text-sky-400">
                        Workspace &amp; Telemetry Controls
                      </p>
                      <h2 className="font-display text-2xl font-semibold">
                        Platform Settings &amp; Architecture
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Appearance Theme */}
                      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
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
                                ? 'bg-[#05080B] border-teal-500 text-teal-300'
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
                                ? 'bg-slate-100 border-teal-500 text-[#091318]'
                                : 'border-slate-800 text-slate-300'
                            }`}
                          >
                            <Sun className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            Light Observatory
                          </button>
                        </div>
                      </div>

                      {/* Auto-Refresh Cadence */}
                      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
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
                                  ? 'bg-teal-500 border-teal-500 text-[#041014] font-semibold'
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
                        className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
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
                              className="w-full accent-[#14B8A6]"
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
                          className="px-4 py-2 rounded-lg bg-teal-500 text-[#041014] text-xs font-semibold cursor-pointer"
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

              {/* TAB 10: ADMIN MONITOR (RBAC PROTECTED) */}
              {activeTab === 'admin' && (
                <AdminMonitorSection
                  telemetry={telemetry}
                  modelHealth={modelHealth}
                  modelHistory={modelHistory}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Quick Slide-Over Solar Intelligence Copilot Drawer */}
      {copilotDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={() => setCopilotDrawerOpen(false)}
          />
          <div className="relative z-10 w-full max-w-[460px] h-full bg-[#060A0D] border-l border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-800">
              <div className="text-xs font-mono uppercase tracking-wider text-sky-500 dark:text-sky-400">
                Quick Copilot Panel
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCopilotDrawerOpen(false);
                    handleSelectSidebar('copilot');
                  }}
                  className="text-xs text-teal-300 hover:underline cursor-pointer"
                >
                  Full View →
                </button>
                <button
                  type="button"
                  aria-label="Close Copilot drawer"
                  onClick={() => setCopilotDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0">
              <CopilotPanel telemetry={telemetry} spaceWeather={spaceWeather} compact />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
