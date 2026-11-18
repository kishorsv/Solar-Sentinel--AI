import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bookmark,
  Check,
  LogOut,
  Mail,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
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
import type { SolarTelemetryResponse } from '../types/solar';

interface AccountAlertsDrawerProps {
  open: boolean;
  onClose: () => void;
  telemetry: SolarTelemetryResponse | null;
}

export function AccountAlertsDrawer({
  open,
  onClose,
  telemetry,
}: AccountAlertsDrawerProps) {
  const {
    user,
    authReady,
    authError,
    profile,
    alerts,
    notifications,
    savedReports,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<'alerts' | 'notifications' | 'snapshots' | 'profile'>(
    'alerts'
  );

  // Profile form state
  const [displayName, setDisplayName] = useState('');
  const [organization, setOrganization] = useState('');
  const [notificationEmail, setNotificationEmail] = useState('');
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(false);
  const [alertThresholdPct, setAlertThresholdPct] = useState(35);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  // New alert rule state
  const [ruleName, setRuleName] = useState('');
  const [ruleThreshold, setRuleThreshold] = useState(35);
  const [ruleMinClass, setRuleMinClass] = useState<'C5' | 'M1' | 'M5' | 'X1'>('M1');
  const [ruleEmailNotify, setRuleEmailNotify] = useState(true);
  const [creatingRule, setCreatingRule] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setOrganization(profile.organization || '');
      setNotificationEmail(profile.notificationEmail || profile.email || '');
      setEmailNotificationsEnabled(Boolean(profile.emailNotificationsEnabled));
      setAlertThresholdPct(profile.alertThresholdPct ?? 35);
    }
  }, [profile]);

  if (!open) return null;

  const currentProbPct = telemetry ? telemetry.prediction.predictedProbability24h * 100 : 0;
  const currentRisk = telemetry?.prediction.riskLevel ?? 'Low';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      await updateUserProfileSettings(user.uid, {
        displayName,
        organization,
        emailNotificationsEnabled,
        alertThresholdPct,
        notificationEmail,
      });
      setProfileMsg('Profile and email notification preferences saved.');
      setTimeout(() => setProfileMsg(null), 4000);
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreatingRule(true);
    setActionMsg(null);
    try {
      await createUserAlertRule(user.uid, {
        name: ruleName || `M+ >= ${ruleThreshold}% Alert`,
        probabilityThreshold: ruleThreshold,
        minFlareClass: ruleMinClass,
        emailNotify: ruleEmailNotify,
      });
      setRuleName('');
      setActionMsg('Alert rule created and persisted.');
      setTimeout(() => setActionMsg(null), 3500);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to create rule.');
    } finally {
      setCreatingRule(false);
    }
  };

  const handleEvaluateNow = async () => {
    if (!user || !telemetry) return;
    setActionMsg(null);
    const triggered = alerts.filter(
      (a) => a.active && currentProbPct >= a.probabilityThreshold
    );
    if (triggered.length === 0) {
      await recordAlertNotification(user.uid, {
        alertId: 'manual_check',
        alertName: 'Manual Threshold Verification',
        riskLevel: currentRisk,
        probabilityPct: currentProbPct,
        channel: emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Checked live 24h probability (${currentProbPct.toFixed(1)}%, ${currentRisk} Risk). No active rule threshold exceeded.`,
      });
      setActionMsg('Logged verification entry to Notification History.');
      setActiveTab('notifications');
      return;
    }

    for (const rule of triggered) {
      await recordAlertNotification(user.uid, {
        alertId: rule.id,
        alertName: rule.name,
        riskLevel: currentRisk,
        probabilityPct: currentProbPct,
        channel: rule.emailNotify && emailNotificationsEnabled ? 'email' : 'dashboard',
        message: `Alert "${rule.name}" triggered: AI 24h M+ probability is ${currentProbPct.toFixed(1)}% (threshold ${rule.probabilityThreshold}%).`,
      });
    }
    setActionMsg(`Dispatched ${triggered.length} alert notification(s).`);
    setActiveTab('notifications');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Account and Risk Alerts"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#0B1026] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col overflow-hidden text-[#050816] dark:text-[#F5F7FF]">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-[#FF7518]" />
            <h2 className="font-display text-lg font-semibold">
              Operator Account &amp; Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!authReady ? (
            <div className="text-sm text-slate-400 py-12 text-center">
              Checking authentication session...
            </div>
          ) : !user ? (
            <div className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="space-y-2">
                <h3 className="font-display text-xl font-semibold">
                  Sign in to Solar Sentinel AI
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Authenticate with your Google account to save custom M-class flare threshold
                  alerts, configure optional email notifications, and archive prediction snapshots.
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-200">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={signInWithGoogle}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] font-semibold text-sm hover:brightness-105 transition-all cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                Continue with Google
              </button>

              <p className="text-xs text-slate-500 leading-relaxed">
                Secured via Firebase Authentication. Only verified sessions can read or write
                owner-isolated alerts and notification preferences.
              </p>
            </div>
          ) : (
            <>
              {/* Authenticated Operator Banner */}
              <div className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">
                    {profile?.displayName || user.displayName || 'Operator'}
                  </div>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={signOutUser}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#FF7518] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>

              {/* Segmented Tabs */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                {(
                  [
                    { id: 'alerts', label: `Alerts (${alerts.length})` },
                    { id: 'notifications', label: `History (${notifications.length})` },
                    { id: 'snapshots', label: `Saved (${savedReports.length})` },
                    { id: 'profile', label: 'Preferences' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-2 px-2 rounded-md font-medium transition-colors truncate cursor-pointer ${
                      activeTab === tab.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {actionMsg && (
                <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/70 text-xs text-emerald-200">
                  {actionMsg}
                </div>
              )}

              {/* Tab 1: Custom Alert Rules */}
              {activeTab === 'alerts' && (
                <div className="space-y-5">
                  <form
                    onSubmit={handleCreateRule}
                    className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#050816] dark:text-[#F5F7FF]">
                        Create Risk Threshold Alert
                      </h3>
                      <button
                        type="button"
                        onClick={handleEvaluateNow}
                        className="text-xs font-mono text-amber-400 hover:text-amber-300 underline cursor-pointer"
                      >
                        Run Alert Check Now
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Alert Name</label>
                        <input
                          type="text"
                          value={ruleName}
                          onChange={(e) => setRuleName(e.target.value)}
                          placeholder="e.g., LEO Operations M-Flare Watch"
                          maxLength={80}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 text-xs text-[#050816] dark:text-[#F5F7FF] focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                          Min 24h Probability (%)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={ruleThreshold}
                          onChange={(e) => setRuleThreshold(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 text-xs font-mono text-[#050816] dark:text-[#F5F7FF] focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                          Target Flare Class
                        </label>
                        <select
                          value={ruleMinClass}
                          onChange={(e) =>
                            setRuleMinClass(e.target.value as 'C5' | 'M1' | 'M5' | 'X1')
                          }
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 text-xs font-mono text-[#050816] dark:text-[#F5F7FF] focus:outline-none focus:border-amber-400"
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
                        className="rounded border-slate-700 bg-[#06080F] text-amber-500"
                      />
                      Dispatch email notification when global email alerts are enabled
                    </label>

                    <button
                      type="submit"
                      disabled={creatingRule}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {creatingRule ? 'Saving Rule...' : 'Save Alert Rule'}
                    </button>
                  </form>

                  <div className="space-y-2.5">
                    {alerts.length === 0 ? (
                      <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-5 text-center">
                        No alert rules configured yet. Create your first threshold above.
                      </div>
                    ) : (
                      alerts.map((rule) => (
                        <div
                          key={rule.id}
                          className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-medium text-[#050816] dark:text-[#F5F7FF] truncate">
                              {rule.name}
                            </div>
                            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              Trigger: P(M+) &gt;= {rule.probabilityThreshold}% · Class {rule.minFlareClass}+ ·{' '}
                              {rule.emailNotify ? 'Email + Log' : 'Dashboard Log'}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleUserAlertRule(user.uid, rule.id, !rule.active)}
                              className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer ${
                                rule.active
                                  ? 'bg-emerald-950/50 border border-emerald-700/60 text-emerald-300'
                                  : 'bg-slate-900 border border-slate-700 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {rule.active ? 'Active' : 'Paused'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${rule.name}`}
                              onClick={() => deleteUserAlertRule(user.uid, rule.id)}
                              className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Notification History */}
              {activeTab === 'notifications' && (
                <div className="space-y-3">
                  {notifications.length === 0 ? (
                    <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center space-y-3">
                      <Bell className="w-5 h-5 text-slate-500 mx-auto" />
                      <p>No alerts have triggered yet.</p>
                      <button
                        type="button"
                        onClick={handleEvaluateNow}
                        className="px-3.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        Run Live Threshold Check
                      </button>
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#050816] dark:text-[#F5F7FF]">
                            {n.alertName}
                          </span>
                          <span className="text-[11px] font-mono text-amber-300">
                            {n.riskLevel} · {n.probabilityPct.toFixed(1)}% · {n.channel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{n.message}</p>
                        <div className="flex items-center justify-end gap-2">
                          {!n.acknowledged && (
                            <button
                              type="button"
                              onClick={() => acknowledgeUserNotification(user.uid, n.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Acknowledge
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteUserNotification(user.uid, n.id)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Tab 3: Saved Snapshots */}
              {activeTab === 'snapshots' && (
                <div className="space-y-3">
                  {savedReports.length === 0 ? (
                    <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center space-y-2">
                      <Bookmark className="w-5 h-5 text-slate-500 mx-auto" />
                      <p>
                        No saved prediction snapshots yet. Use &ldquo;Save Snapshot&rdquo; in the
                        Analytics section to archive a live model evaluation.
                      </p>
                    </div>
                  ) : (
                    savedReports.map((rep) => (
                      <div
                        key={rep.id}
                        className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-semibold text-[#050816] dark:text-[#F5F7FF] truncate">
                            {rep.title}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            P(M+): {rep.predictedProbabilityPct.toFixed(1)}% · Brier:{' '}
                            {rep.brierScore.toFixed(3)} · TSS: {rep.tss.toFixed(3)} · Flux:{' '}
                            {rep.currentFluxWm2.toExponential(1)}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete ${rep.title}`}
                          onClick={() => deleteSavedSnapshot(user.uid, rep.id)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Tab 4: Profile & Email Notification Preferences */}
              {activeTab === 'profile' && (
                <form
                  onSubmit={handleSaveProfile}
                  className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4"
                >
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[#050816] dark:text-[#F5F7FF]">
                      Profile &amp; Notification Preferences
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Configure optional email alert preferences and global risk threshold.
                    </p>
                  </div>

                  {profileMsg && (
                    <div className="p-2.5 rounded bg-emerald-950/30 border border-emerald-800/70 text-xs text-emerald-200">
                      {profileMsg}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Display Name</label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 text-xs text-[#050816] dark:text-[#F5F7FF] focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Organization</label>
                      <input
                        type="text"
                        maxLength={120}
                        value={organization}
                        onChange={(e) => setOrganization(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 text-xs text-[#050816] dark:text-[#F5F7FF] focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Notification Email Address
                      </label>
                      <div className="relative">
                        <Mail className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          maxLength={160}
                          value={notificationEmail}
                          onChange={(e) => setNotificationEmail(e.target.value)}
                          className="w-full pl-8 pr-3 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 text-xs text-[#050816] dark:text-[#F5F7FF] focus:outline-none focus:border-amber-400"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Global Alert Threshold ({alertThresholdPct}%)
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={alertThresholdPct}
                        onChange={(e) => setAlertThresholdPct(Number(e.target.value))}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={emailNotificationsEnabled}
                        onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
                        className="rounded border-slate-700 bg-[#06080F] text-amber-500"
                      />
                      Enable optional email risk notifications when threshold is exceeded
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {savingProfile ? 'Saving...' : 'Save Preferences'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
