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
  AlertEvaluateResponse,
  ModelHealthResponse,
  ModelHistoryEntry,
  ModelHistoryResponse,
  NasaFlaresApiResponse,
  NoaaXrayApiResponse,
  SolarTelemetryResponse,
  SpaceWeatherEnvironmentResponse,
} from './types/solar';

const VALID_TABS: ReadonlySet<DashboardTab> = new Set<DashboardTab>([
  'overview',
  'live',
  'predictions',
  'impact',
  'satellite',
  'events',
  'analytics',
  'risk',
  'copilot',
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
  const [spaceWeather, setSpaceWeather] = useState<SpaceWeatherEnvironmentResponse | null>(null);
  const [spaceWeatherLoading, setSpaceWeatherLoading] = useState(true);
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

  const fetchWithRetry = useCallback(
    async (url: string, signal?: AbortSignal, retries = 2): Promise<Response> => {
      let lastError: unknown = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const res = await fetch(url, { signal });
          if (res.status >= 502 && res.status <= 504 && attempt < retries) {
            await new Promise((r) => window.setTimeout(r, 800 * (attempt + 1)));
            continue;
          }
          return res;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err;
          }
          lastError = err;
          if (attempt < retries) {
            await new Promise((r) => window.setTimeout(r, 800 * (attempt + 1)));
          }
        }
      }
      throw lastError ?? new Error('Network request failed');
    },
    []
  );

  const fetchNoaaAndIntelligence = useCallback(
    async (forceRefresh = false, signal?: AbortSignal) => {
      setError(null);
      if (forceRefresh) setRefreshing(true);
      try {
        const suffix = forceRefresh ? '?refresh=1' : '';
        const [intelResult, xrayResult, healthResult, historyResult] = await Promise.allSettled([
          fetchWithRetry(`/api/solar/intelligence${suffix}`, signal, 2),
          fetchWithRetry(`/api/solar/xray${suffix}`, signal, 1),
          fetchWithRetry('/api/model/health', signal, 1),
          fetchWithRetry('/api/model/history?limit=25', signal, 1),
        ]);

        if (intelResult.status === 'rejected') {
          if (intelResult.reason instanceof DOMException && intelResult.reason.name === 'AbortError') {
            return;
          }
          throw intelResult.reason;
        }
        const intelRes = intelResult.value;
        if (!intelRes.ok) {
          const body = await intelRes.json().catch(() => ({}));
          throw new Error(body.error || `API returned HTTP ${intelRes.status}`);
        }
        const intelJson = (await intelRes.json()) as SolarTelemetryResponse;
        setTelemetry(intelJson);

        if (xrayResult.status === 'fulfilled' && xrayResult.value.ok) {
          const xrayJson = (await xrayResult.value.json()) as NoaaXrayApiResponse;
          setXrayData(xrayJson);
        }
        if (
          healthResult.status === 'fulfilled' &&
          (healthResult.value.ok || healthResult.value.status === 503)
        ) {
          const healthJson = (await healthResult.value
            .json()
            .catch(() => null)) as ModelHealthResponse | null;
          if (healthJson) setModelHealth(healthJson);
        }
        if (historyResult.status === 'fulfilled' && historyResult.value.ok) {
          const historyJson = (await historyResult.value.json()) as ModelHistoryResponse;
          setModelHistory(historyJson.predictions ?? []);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load solar telemetry.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchWithRetry]
  );

  const fetchSpaceWeather = useCallback(
    async (forceRefresh = false, signal?: AbortSignal) => {
      setSpaceWeatherLoading(true);
      try {
        const suffix = forceRefresh ? '?refresh=1' : '';
        const res = await fetchWithRetry(`/api/solar/space-weather${suffix}`, signal, 2);
        if (res.ok) {
          const json = (await res.json()) as SpaceWeatherEnvironmentResponse;
          setSpaceWeather(json);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Gracefully ignore transient network drops (auto-refresh will retry cleanly)
      } finally {
        setSpaceWeatherLoading(false);
      }
    },
    [fetchWithRetry]
  );

  const fetchFlaresFeed = useCallback(
    async (startDate: string, endDate: string, forceRefresh = false, signal?: AbortSignal) => {
      setFlaresError(null);
      setFlaresLoading(true);
      try {
        const params = new URLSearchParams({
          startDate,
          endDate,
          classFilter: 'ALL',
        });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetchWithRetry(`/api/solar/flares?${params.toString()}`, signal, 2);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `Flares API returned HTTP ${res.status}`);
        }
        const json = (await res.json()) as NasaFlaresApiResponse;
        setFlaresData(json);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setFlaresError(err instanceof Error ? err.message : 'Unable to load solar flare events.');
      } finally {
        setFlaresLoading(false);
      }
    },
    [fetchWithRetry]
  );

  // Initial fetch with clean abort on unmount
  useEffect(() => {
    const controller = new AbortController();
    void fetchNoaaAndIntelligence(false, controller.signal);
    void fetchSpaceWeather(false, controller.signal);
    return () => controller.abort();
  }, [fetchNoaaAndIntelligence, fetchSpaceWeather]);

  // Fetch flares initially & whenever date filter changes
  useEffect(() => {
    const controller = new AbortController();
    void fetchFlaresFeed(flareDateRange.startDate, flareDateRange.endDate, false, controller.signal);
    return () => controller.abort();
  }, [flareDateRange.startDate, flareDateRange.endDate, fetchFlaresFeed]);

  // NOAA X-ray auto-refresh (~60s default, configurable)
  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const id = window.setInterval(() => {
      void fetchNoaaAndIntelligence(false);
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, fetchNoaaAndIntelligence]);

  // Multi-feed space weather refresh (~3 minutes)
  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const id = window.setInterval(() => {
      void fetchSpaceWeather(false);
    }, 3 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, fetchSpaceWeather]);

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
    const activeRuleCount = alerts.filter((a) => a.active).length;
    if (activeRuleCount === 0) return;

    const evalKey = `${user.uid}_${telemetry.fetchedAt.slice(0, 13)}_${activeRuleCount}`;
    if (triggeredRulesSessionRef.current.has(evalKey)) return;
    triggeredRulesSessionRef.current.add(evalKey);

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/alerts/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rules: alerts,
            emailNotificationsEnabled: Boolean(profile?.emailNotificationsEnabled),
            includeManualFallback: false,
          }),
        });
        if (!res.ok || cancelled) return;
        const evaluated = (await res.json()) as AlertEvaluateResponse;
        for (const candidate of evaluated.candidates) {
          if (cancelled) break;
          await recordAlertNotification(user.uid, {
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
        }
      } catch (err) {
        console.error('Auto alert evaluation failed:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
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
    void fetchSpaceWeather(true);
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
    <div className="min-h-screen bg-[#F2F6F7] dark:bg-[#060A0D] text-[#091318] dark:text-[#ECF4F6]">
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
          spaceWeather={spaceWeather}
          spaceWeatherLoading={spaceWeatherLoading}
          onRefreshSpaceWeather={() => void fetchSpaceWeather(true)}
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
