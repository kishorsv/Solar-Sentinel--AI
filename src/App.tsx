import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { LandingView } from './components/LandingView';
import { CommandCenterLayout, type DashboardTab } from './components/CommandCenterLayout';
import { AccountAlertsDrawer } from './components/AccountAlertsDrawer';
import { recordAlertNotification, saveUserPreferences } from './lib/firestoreStore';
import type {
  ModelHealthResponse,
  ModelHistoryEntry,
  ModelHistoryResponse,
  NasaFlaresApiResponse,
  NoaaXrayApiResponse,
  SolarTelemetryResponse,
} from './types/solar';

const VALID_TABS: ReadonlySet<DashboardTab> = new Set<DashboardTab>([
  'overview',
  'live',
  'predictions',
  'events',
  'analytics',
  'risk',
  'notifications',
  'profile',
  'settings',
  'admin',
]);

function parseHashRoute(): { viewMode: 'landing' | 'dashboard'; tab: DashboardTab } {
  if (typeof window === 'undefined') return { viewMode: 'landing', tab: 'overview' };
  const hash = window.location.hash;
  if (hash.startsWith('#dashboard')) {
    const seg = hash.replace(/^#dashboard\/?/, '') as DashboardTab;
    return {
      viewMode: 'dashboard',
      tab: VALID_TABS.has(seg) ? seg : 'overview',
    };
  }
  return { viewMode: 'landing', tab: 'overview' };
}

function defaultFlareDateRange(): { startDate: string; endDate: string } {
  const now = Date.now();
  const endDate = new Date(now).toISOString().slice(0, 10);
  const startDate = new Date(now - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  return { startDate, endDate };
}

function SolarSentinelShell() {
  const { user, alerts, profile, preferences } = useAuth();
  const initialRoute = parseHashRoute();
  const [viewMode, setViewMode] = useState<'landing' | 'dashboard'>(initialRoute.viewMode);
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>(initialRoute.tab);
  const [isDarkTheme, setIsDarkTheme] = useState(true);

  const [telemetry, setTelemetry] = useState<SolarTelemetryResponse | null>(null);
  const [xrayData, setXrayData] = useState<NoaaXrayApiResponse | null>(null);
  const [flaresData, setFlaresData] = useState<NasaFlaresApiResponse | null>(null);
  const [modelHealth, setModelHealth] = useState<ModelHealthResponse | null>(null);
  const [modelHistory, setModelHistory] = useState<ModelHistoryEntry[]>([]);
  const [flareDateRange, setFlareDateRange] = useState(defaultFlareDateRange);
  const [loading, setLoading] = useState(true);
  const [flaresLoading, setFlaresLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flaresError, setFlaresError] = useState<string | null>(null);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(60);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const triggeredRulesSessionRef = useRef<Set<string>>(new Set());
  const syncedPrefUidRef = useRef<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkTheme) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDarkTheme]);

  // Hydrate theme & auto-refresh preference once per authenticated session
  useEffect(() => {
    if (!user || !user.emailVerified) {
      syncedPrefUidRef.current = null;
      return;
    }
    if (profile && syncedPrefUidRef.current !== user.uid) {
      syncedPrefUidRef.current = user.uid;
      if (profile.preferredTheme === 'light' || profile.preferredTheme === 'dark') {
        setIsDarkTheme(profile.preferredTheme === 'dark');
      }
      if (preferences && typeof preferences.autoRefreshSec === 'number') {
        setAutoRefreshSec(preferences.autoRefreshSec);
      }
    }
  }, [user, profile, preferences]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashRoute();
      if (window.location.hash.startsWith('#dashboard')) {
        setViewMode('dashboard');
        setDashboardTab(next.tab);
      } else if (window.location.hash === '#landing' || window.location.hash === '') {
        setViewMode('landing');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const fetchNoaaAndIntelligence = useCallback(async (forceRefresh = false) => {
    setError(null);
    if (forceRefresh) setRefreshing(true);
    try {
      const suffix = forceRefresh ? '?refresh=1' : '';
      const [intelRes, xrayRes, healthRes, historyRes] = await Promise.all([
        fetch(`/api/solar/intelligence${suffix}`),
        fetch(`/api/solar/xray${suffix}`),
        fetch('/api/model/health'),
        fetch('/api/model/history?limit=12'),
      ]);

      if (!intelRes.ok) {
        const body = await intelRes.json().catch(() => ({}));
        throw new Error(body.error || `API returned HTTP ${intelRes.status}`);
      }
      const intelJson = (await intelRes.json()) as SolarTelemetryResponse;
      setTelemetry(intelJson);

      if (xrayRes.ok) {
        const xrayJson = (await xrayRes.json()) as NoaaXrayApiResponse;
        setXrayData(xrayJson);
      }
      if (healthRes.ok || healthRes.status === 503) {
        const healthJson = (await healthRes.json().catch(() => null)) as ModelHealthResponse | null;
        if (healthJson) setModelHealth(healthJson);
      }
      if (historyRes.ok) {
        const historyJson = (await historyRes.json()) as ModelHistoryResponse;
        setModelHistory(historyJson.predictions ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load solar telemetry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchFlaresFeed = useCallback(
    async (startDate: string, endDate: string, forceRefresh = false) => {
      setFlaresError(null);
      setFlaresLoading(true);
      try {
        const params = new URLSearchParams({
          startDate,
          endDate,
          classFilter: 'ALL',
        });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/solar/flares?${params.toString()}`);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `Flares API returned HTTP ${res.status}`);
        }
        const json = (await res.json()) as NasaFlaresApiResponse;
        setFlaresData(json);
      } catch (err) {
        setFlaresError(err instanceof Error ? err.message : 'Unable to load solar flare events.');
      } finally {
        setFlaresLoading(false);
      }
    },
    []
  );

  // Initial fetch
  useEffect(() => {
    void fetchNoaaAndIntelligence(false);
  }, [fetchNoaaAndIntelligence]);

  // Fetch flares initially & whenever date filter changes
  useEffect(() => {
    void fetchFlaresFeed(flareDateRange.startDate, flareDateRange.endDate, false);
  }, [flareDateRange.startDate, flareDateRange.endDate, fetchFlaresFeed]);

  // NOAA X-ray auto-refresh (~60s default, configurable)
  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const id = window.setInterval(() => {
      void fetchNoaaAndIntelligence(false);
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, fetchNoaaAndIntelligence]);

  // NASA DONKI flare auto-refresh (~15 minutes)
  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const id = window.setInterval(() => {
      void fetchFlaresFeed(flareDateRange.startDate, flareDateRange.endDate, false);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, flareDateRange.startDate, flareDateRange.endDate, fetchFlaresFeed]);

  useEffect(() => {
    if (!user || !user.emailVerified || !telemetry || alerts.length === 0) return;
    const probPct = telemetry.prediction.predictedProbability24h * 100;
    const windowKey = telemetry.fetchedAt.slice(0, 13);
    for (const rule of alerts) {
      if (!rule.active) continue;
      const sessionKey = `${rule.id}_${windowKey}`;
      if (
        probPct >= rule.probabilityThreshold &&
        !triggeredRulesSessionRef.current.has(sessionKey)
      ) {
        triggeredRulesSessionRef.current.add(sessionKey);
        void recordAlertNotification(user.uid, {
          alertId: rule.id,
          alertName: rule.name,
          dedupeKey: `rule_${sessionKey}`,
          riskLevel: telemetry.prediction.riskLevel,
          probabilityPct: probPct,
          channel:
            rule.emailNotify && profile?.emailNotificationsEnabled ? 'email' : 'dashboard',
          message: `Live 24h AI probability (${probPct.toFixed(1)}%) crossed rule threshold (${rule.probabilityThreshold}%).`,
        }).catch((err) => console.error('Auto alert dispatch failed:', err));
      }
    }
  }, [user, telemetry, alerts, profile]);

  const handleLaunchDashboard = (tab: DashboardTab = 'overview') => {
    setDashboardTab(tab);
    setViewMode('dashboard');
    window.location.hash = `#dashboard/${tab}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectDashboardTab = (tab: DashboardTab) => {
    setDashboardTab(tab);
    window.location.hash = `#dashboard/${tab}`;
  };

  const handleExitToLanding = () => {
    setViewMode('landing');
    window.location.hash = '#landing';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleManualRefreshAll = () => {
    void fetchNoaaAndIntelligence(true);
    void fetchFlaresFeed(flareDateRange.startDate, flareDateRange.endDate, true);
  };

  const handleToggleTheme = () => {
    const nextDark = !isDarkTheme;
    setIsDarkTheme(nextDark);
    if (user && user.emailVerified) {
      void saveUserPreferences(user.uid, {
        preferredTheme: nextDark ? 'dark' : 'light',
        autoRefreshSec,
        defaultClassFilter: preferences?.defaultClassFilter ?? 'M+',
      }).catch(() => undefined);
    }
  };

  const handleChangeAutoRefresh = (sec: number) => {
    setAutoRefreshSec(sec);
    if (user && user.emailVerified) {
      void saveUserPreferences(user.uid, {
        preferredTheme: isDarkTheme ? 'dark' : 'light',
        autoRefreshSec: sec,
        defaultClassFilter: preferences?.defaultClassFilter ?? 'M+',
      }).catch(() => undefined);
    }
  };

  const userLabel = user
    ? profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Account'
    : null;
  const userPhotoUrl = profile?.photoURL || user?.photoURL || null;

  return (
    <div className="min-h-screen bg-[#F5F7FF] dark:bg-[#050816] text-[#050816] dark:text-[#F5F7FF]">
      {viewMode === 'landing' ? (
        <>
          <Navbar
            onLaunchDashboard={() => handleLaunchDashboard('overview')}
            onOpenAuth={() => setDrawerOpen(true)}
            userLabel={userLabel}
            userPhotoUrl={userPhotoUrl}
          />
          <LandingView
            data={telemetry}
            loading={loading}
            onLaunchDashboard={(tab) => handleLaunchDashboard(tab || 'overview')}
            isDarkTheme={isDarkTheme}
            onToggleTheme={handleToggleTheme}
          />
        </>
      ) : (
        <CommandCenterLayout
          activeTab={dashboardTab}
          onSelectTab={handleSelectDashboardTab}
          onExitToLanding={handleExitToLanding}
          telemetry={telemetry}
          xrayData={xrayData}
          flaresData={flaresData}
          modelHealth={modelHealth}
          modelHistory={modelHistory}
          flaresLoading={flaresLoading}
          flaresError={flaresError}
          flareDateRange={flareDateRange}
          onChangeFlareDateRange={setFlareDateRange}
          loading={loading}
          refreshing={refreshing}
          error={error}
          autoRefreshSec={autoRefreshSec}
          onChangeAutoRefresh={handleChangeAutoRefresh}
          onManualRefresh={handleManualRefreshAll}
          isDarkTheme={isDarkTheme}
          onToggleTheme={handleToggleTheme}
        />
      )}

      <AccountAlertsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        telemetry={telemetry}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <SolarSentinelShell />
        </AuthProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
