import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  Shield,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface AuthPanelProps {
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

type AuthMode = 'signin' | 'signup' | 'reset';

export function AuthPanel({
  title = 'Authenticate with Solar Sentinel AI',
  subtitle = 'Sign in with Google or email credentials to synchronize custom flare alerts, saved predictions, bookmarked events, and workspace preferences.',
  compact = false,
}: AuthPanelProps) {
  const {
    user,
    authReady,
    authError,
    authNotice,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshUserSession,
    signOutUser,
    clearAuthError,
    clearAuthNotice,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!authReady) {
    return (
      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
        Verifying Firebase Authentication session...
      </div>
    );
  }

  // Signed-in but awaiting email verification
  if (user && !user.emailVerified) {
    return (
      <div className="bg-white dark:bg-[#0D1318] border border-amber-400/50 dark:border-teal-400/40 rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400 shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#ECF4F6]">
              Email Verification Required
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Signed in as <span className="font-mono font-semibold">{user.email}</span>. Cloud
              Firestore security rules require a verified email address before reading or saving
              personal alerts and snapshots.
            </p>
          </div>
        </div>

        {authError && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        {authNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/60 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authNotice}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={async () => {
              setSubmitting(true);
              await refreshUserSession();
              setSubmitting(false);
            }}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`} />
            Refresh Verification Status
          </button>
          <button
            type="button"
            onClick={resendVerificationEmail}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-400 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            Resend Verification Email
          </button>
          <button
            type="button"
            onClick={signOutUser}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-rose-500 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const handleModeSwitch = (next: AuthMode) => {
    setMode(next);
    clearAuthError();
    clearAuthNotice();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else if (mode === 'signup') {
        await signUpWithEmail(email, password, displayName);
      } else {
        await sendPasswordReset(email);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`bg-white dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl ${
        compact ? 'p-5' : 'p-6 sm:p-8'
      } space-y-5`}
    >
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
          <Shield className="w-3.5 h-3.5" />
          Firebase Secure Access
        </div>
        <h3 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-[#ECF4F6]">
          {title}
        </h3>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {subtitle}
        </p>
      </div>

      {authError && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{authError}</span>
        </div>
      )}

      {authNotice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/60 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{authNotice}</span>
        </div>
      )}

      <button
        type="button"
        onClick={signInWithGoogle}
        className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] font-semibold text-xs sm:text-sm hover:brightness-105 transition-all cursor-pointer"
      >
        <UserCheck className="w-4 h-4" />
        Continue with Google
      </button>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
        <span className="shrink mx-3 text-[11px] font-mono uppercase text-slate-400">
          Or use email credentials
        </span>
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 text-xs">
        <button
          type="button"
          onClick={() => handleModeSwitch('signin')}
          className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'signin'
              ? 'bg-teal-500 text-[#041014] font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => handleModeSwitch('signup')}
          className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'signup'
              ? 'bg-teal-500 text-[#041014] font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Create Account
        </button>
        <button
          type="button"
          onClick={() => handleModeSwitch('reset')}
          className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'reset'
              ? 'bg-teal-500 text-[#041014] font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Reset Password
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {mode === 'signup' && (
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Operator Name
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Dr. Elena Vance"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-[#ECF4F6] focus:outline-none focus:border-teal-500"
            />
          </div>
        )}

        <div>
          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
            Email Address
          </label>
          <input
            type="email"
            required
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="operator@observatory.org"
            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-[#ECF4F6] focus:outline-none focus:border-teal-500"
          />
        </div>

        {mode !== 'reset' && (
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-[#ECF4F6] focus:outline-none focus:border-teal-500"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-[#0D1318] text-xs font-semibold text-slate-900 dark:text-[#ECF4F6] hover:border-sky-400 disabled:opacity-60 transition-colors cursor-pointer"
        >
          {mode === 'signup' ? (
            <UserPlus className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
          ) : (
            <KeyRound className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
          )}
          {submitting
            ? 'Processing...'
            : mode === 'signin'
              ? 'Sign In with Email'
              : mode === 'signup'
                ? 'Create Account & Send Verification'
                : 'Send Password Reset Email'}
        </button>
      </form>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
        Owner-isolated Cloud Firestore access is enforced via Firebase Authentication. Regular
        operators can manage personal alerts and saved snapshots; official space-weather archives
        remain read-only to non-admin accounts.
      </p>
    </div>
  );
}
