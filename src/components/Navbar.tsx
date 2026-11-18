import { useState } from 'react';
import { Menu, X } from 'lucide-react';

interface NavbarProps {
  onLaunchDashboard: () => void;
  onOpenAuth: () => void;
  userLabel: string | null;
}

const LANDING_LINKS = [
  { label: 'Overview', href: '#landing-hero' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Live Preview', href: '#monitoring-preview' },
  { label: 'Mission', href: '#about' },
];

export function Navbar({ onLaunchDashboard, onOpenAuth, userLabel }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full bg-white/90 dark:bg-[#050816]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#landing-hero"
          className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-[#F5F7FF] whitespace-nowrap shrink-0 hover:text-[#FF7A18] transition-colors"
        >
          Solar Sentinel AI
        </a>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#FF7A18] hover:text-slate-900 dark:hover:text-[#F5F7FF] transition-colors"
            >
              {link.label}
            </a>
          ))}
          <button
            type="button"
            onClick={onOpenAuth}
            className="whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#FFC857] hover:text-slate-900 dark:hover:text-[#F5F7FF] transition-colors cursor-pointer"
          >
            {userLabel ? userLabel : 'Sign In'}
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onLaunchDashboard}
            className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816] hover:brightness-105 transition-all cursor-pointer"
          >
            Explore Live Intelligence
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-300 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#0B1026] transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-white dark:bg-[#0B1026] border-b border-slate-200 dark:border-slate-800 px-4 py-4 space-y-2">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#050816]"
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
            className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#050816]"
          >
            {userLabel ? `Account (${userLabel})` : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onLaunchDashboard();
            }}
            className="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-gradient-to-r from-[#FF7A18] to-[#FFC857] text-[#050816]"
          >
            Explore Live Intelligence
          </button>
        </div>
      )}
    </header>
  );
}
