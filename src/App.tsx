import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { LiveMonitoringSection } from './components/LiveMonitoringSection';
import { PredictionRiskSection } from './components/PredictionRiskSection';
import { AnalyticsSection } from './components/AnalyticsSection';
import { AboutSection } from './components/AboutSection';
import { AccountAlertsDrawer } from './components/AccountAlertsDrawer';
import { recordAlertNotification } from './lib/firestoreStore';
import type { SolarTelemetryResponse } from './types/solar';

function SolarSentinelShell() {
  const { user, alerts, notifications, profile } = useAuth();
  const [telemetry, setTelemetry] = useState<SolarTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(60);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const triggeredRulesSessionRef = useRef<Set<string>>(new Set());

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

  // Evaluate signed-in user's active alert rules against live AI forecast (once per rule per session)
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

  const unreadCount = notifications.filter((n) => !n.acknowledged).length;

  return (
    <div className="min-h-screen bg-[#06080F] text-slate-100 flex flex-col">
      <Navbar
        onOpenAccount={() => setDrawerOpen(true)}
        unreadNotificationsCount={unreadCount}
      />

      <main className="flex-1">
        <HeroSection data={telemetry} loading={loading} />
        <LiveMonitoringSection
          data={telemetry}
          loading={loading}
          refreshing={refreshing}
          error={error}
          autoRefreshSec={autoRefreshSec}
          onChangeAutoRefresh={setAutoRefreshSec}
          onManualRefresh={() => void fetchTelemetry(true)}
        />
        <PredictionRiskSection
          data={telemetry}
          onOpenAlerts={() => setDrawerOpen(true)}
        />
        <AnalyticsSection
          data={telemetry}
          onRequireSignIn={() => setDrawerOpen(true)}
        />
        <AboutSection />
      </main>

      <footer className="border-t border-slate-800/80 bg-[#05070D] py-8">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="space-y-1">
            <div className="font-display font-semibold text-slate-200">Solar Sentinel AI</div>
            <p>
              STARFORGE SW-2 · Live NOAA GOES X-Ray Telemetry &amp; Probabilistic Flare Intelligence
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#live-monitoring" className="hover:text-slate-200 transition-colors">
              Live Monitoring
            </a>
            <a href="#ai-predictions" className="hover:text-slate-200 transition-colors">
              AI Predictions
            </a>
            <a href="#analytics" className="hover:text-slate-200 transition-colors">
              Analytics
            </a>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="hover:text-slate-200 transition-colors cursor-pointer"
            >
              Account &amp; Alerts
            </button>
          </div>
        </div>
      </footer>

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
      <AuthProvider>
        <SolarSentinelShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
