import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { LandingView } from './components/LandingView';
import { CommandCenterLayout, type DashboardTab } from './components/CommandCenterLayout';
import { AccountAlertsDrawer } from './components/AccountAlertsDrawer';
import { recordAlertNotification } from './lib/firestoreStore';
import type { SolarTelemetryResponse } from './types/solar';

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

function SolarSentinelShell() {
  const { user, alerts, profile } = useAuth();
  const initialRoute = parseHashRoute();
  const [viewMode, setViewMode] = useState<'landing' | 'dashboard'>(initialRoute.viewMode);
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>(initialRoute.tab);
  const [isDarkTheme, setIsDarkTheme] = useState(true);

  const [telemetry, setTelemetry] = useState<SolarTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(60);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const triggeredRulesSessionRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkTheme) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDarkTheme]);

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

  const fetchTelemetry = useCallback(async (forceRefresh = false) => {
    setError(null);
    if (forceRefresh) setRefreshing(true);
    try {
      const url = forceRefresh ? '/api/solar/intelligence?refresh=1' : '/api/solar/intelligence';
      const res = await fetch(url);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `API returned HTTP ${res.status}`);
      }
      const json = (await res.json()) as SolarTelemetryResponse;
      setTelemetry(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load solar telemetry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchTelemetry(false);
  }, [fetchTelemetry]);

  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const id = window.setInterval(() => {
      void fetchTelemetry(false);
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, fetchTelemetry]);

  useEffect(() => {
    if (!user || !user.emailVerified || !telemetry || alerts.length === 0) return;
    const probPct = telemetry.prediction.predictedProbability24h * 100;
    for (const rule of alerts) {
      if (!rule.active) continue;
      if (probPct >= rule.probabilityThreshold && !triggeredRulesSessionRef.current.has(rule.id)) {
        triggeredRulesSessionRef.current.add(rule.id);
        void recordAlertNotification(user.uid, {
          alertId: rule.id,
          alertName: rule.name,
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

  const userLabel = user
    ? profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Account'
    : null;

  return (
    <div className="min-h-screen bg-[#F5F7FF] dark:bg-[#050816] text-[#050816] dark:text-[#F5F7FF]">
      {viewMode === 'landing' ? (
        <>
          <Navbar
            onLaunchDashboard={() => handleLaunchDashboard('overview')}
            onOpenAuth={() => setDrawerOpen(true)}
            userLabel={userLabel}
          />
          <LandingView
            data={telemetry}
            loading={loading}
            onLaunchDashboard={(tab) => handleLaunchDashboard(tab || 'overview')}
            isDarkTheme={isDarkTheme}
            onToggleTheme={() => setIsDarkTheme((prev) => !prev)}
          />
        </>
      ) : (
        <CommandCenterLayout
          activeTab={dashboardTab}
          onSelectTab={handleSelectDashboardTab}
          onExitToLanding={handleExitToLanding}
          telemetry={telemetry}
          loading={loading}
          refreshing={refreshing}
          error={error}
          autoRefreshSec={autoRefreshSec}
          onChangeAutoRefresh={setAutoRefreshSec}
          onManualRefresh={() => void fetchTelemetry(true)}
          isDarkTheme={isDarkTheme}
          onToggleTheme={() => setIsDarkTheme((prev) => !prev)}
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
