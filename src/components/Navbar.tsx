import { useState } from 'react';
import { Menu, X } from 'lucide-react';

interface NavbarProps {
  onLaunchDashboard: () => void;
  onOpenAuth: () => void;
  userLabel: string | null;
  userPhotoUrl?: string | null;
}

const LANDING_LINKS = [
  { label: 'Activity', href: '#live-overview' },
  { label: 'Models', href: '#model-benchmark' },
  { label: 'Mission', href: '#why-it-matters' },
  { label: 'Events', href: '#historical-events' },
  { label: 'Architecture', href: '#architecture' },
];

export function Navbar({ onLaunchDashboard, onOpenAuth, userLabel, userPhotoUrl }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full bg-[#F2F6F7]/92 dark:bg-[#060A0D]/92 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800/80">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#landing-hero"
          className="font-display text-lg font-semibold tracking-tight text-[#091318] dark:text-[#ECF4F6] whitespace-nowrap shrink-0 hover:text-teal-600 dark:hover:text-teal-400 transition-colors"
        >
          Solar Sentinel AI
        </a>

        {/* Zone 2: 5 concise single-line text nav links + account trigger */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#091318] dark:hover:text-[#ECF4F6] transition-colors"
            >
              {link.label}
            </a>
          ))}
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-sky-500 dark:hover:border-sky-400 hover:text-[#091318] dark:hover:text-[#ECF4F6] transition-colors cursor-pointer"
          >
            {userPhotoUrl && (
              <img
                src={userPhotoUrl}
                alt={userLabel || 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-5 h-5 rounded-full object-cover border border-slate-300 dark:border-slate-700"
              />
            )}
            <span>{userLabel ? userLabel : 'Sign In'}</span>
          </button>
        </nav>

        {/* Zone 3: Single Primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onLaunchDashboard}
            className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] hover:brightness-105 transition-all cursor-pointer"
          >
            Open Command Center
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-300 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-[#0D1318] transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-white dark:bg-[#090E12] border-b border-slate-200 dark:border-slate-800 px-4 py-4 space-y-2">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#121B22]"
            >
              {link.label}
            </a>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenAuth();
            }}
            className="w-full flex items-center gap-2 text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#121B22]"
          >
            {userPhotoUrl && (
              <img
                src={userPhotoUrl}
                alt={userLabel || 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-5 h-5 rounded-full object-cover"
              />
            )}
            <span>{userLabel ? `Account (${userLabel})` : 'Sign In'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onLaunchDashboard();
            }}
            className="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014]"
          >
            Open Command Center
          </button>
        </div>
      )}
    </header>
  );
}
