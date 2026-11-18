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
  { label: 'Mission', href: '#why-it-matters' },
  { label: 'AI Model', href: '#ai-explanation' },
  { label: 'Events', href: '#historical-events' },
  { label: 'Architecture', href: '#architecture' },
];

export function Navbar({ onLaunchDashboard, onOpenAuth, userLabel, userPhotoUrl }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full bg-[#F5F7FF]/90 dark:bg-[#03040A]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#landing-hero"
          className="font-display text-lg font-semibold tracking-tight text-[#050816] dark:text-[#F5F7FF] whitespace-nowrap shrink-0 hover:text-[#FF7518] transition-colors"
        >
          Solar Sentinel AI
        </a>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#FF7518] hover:text-[#050816] dark:hover:text-[#F5F7FF] transition-colors"
            >
              {link.label}
            </a>
          ))}
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#37BFFF] hover:text-[#050816] dark:hover:text-[#F5F7FF] transition-colors cursor-pointer"
          >
            {userPhotoUrl && (
              <img
                src={userPhotoUrl}
                alt={userLabel || 'User avatar'}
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
            className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] hover:brightness-105 transition-all cursor-pointer"
          >
            Explore Intelligence
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-300 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-[#0B1026] transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-white dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 px-4 py-4 space-y-2">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#0B1026]"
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
            className="w-full flex items-center gap-2 text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#0B1026]"
          >
            {userPhotoUrl && (
              <img
                src={userPhotoUrl}
                alt={userLabel || 'User avatar'}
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
            className="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#03040A]"
          >
            Explore Intelligence
          </button>
        </div>
      )}
    </header>
  );
}
