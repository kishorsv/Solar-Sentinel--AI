import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  onOpenAccount: () => void;
  unreadNotificationsCount: number;
}

const NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'Live Monitoring', href: '#live-monitoring' },
  { label: 'AI Predictions', href: '#ai-predictions' },
  { label: 'Analytics', href: '#analytics' },
  { label: 'About', href: '#about' },
];

export function Navbar({ onOpenAccount, unreadNotificationsCount }: NavbarProps) {
  const { user, profile } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const accountLabel = user
    ? (profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Account')
    : 'Login';

  return (
    <header className="sticky top-0 z-40 w-full bg-[#06080F]/90 backdrop-blur-md border-b border-slate-800/80">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#home"
          className="font-display text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0 hover:text-amber-400 transition-colors"
        >
          Solar Sentinel AI
        </a>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-amber-400 hover:text-slate-100 transition-colors"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAccount}
            className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer"
          >
            <span className="truncate max-w-[140px]">{accountLabel}</span>
            {unreadNotificationsCount > 0 && (
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-950/20 text-slate-950">
                {unreadNotificationsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-800 text-slate-200 hover:bg-slate-900 transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-[#0B0F1A] border-b border-slate-800 px-4 py-4 space-y-2">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-slate-200 hover:bg-slate-900"
            >
              {link.label}
            </a>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenAccount();
            }}
            className="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors"
          >
            {accountLabel}
          </button>
        </div>
      )}
    </header>
  );
}
