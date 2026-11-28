import { Link, useLocation } from 'react-router-dom';
import { LayoutGrid, Wallet, UserRound, Coins } from 'lucide-react';

interface AppShellProps {
  children: React.ReactNode;
  username?: string;
  displayName?: string;
  balance?: number;
  balanceUnit?: string;
}

const NAV_ITEMS = [
  { to: '/opportunities', label: 'Earn',    icon: LayoutGrid },
  { to: '/wallet',        label: 'Wallet',  icon: Wallet     },
  { to: '/profile',       label: 'Profile', icon: UserRound  },
];

export default function AppShell({
  children,
  username,
  displayName,
  balance,
  balanceUnit = 'pts',
}: AppShellProps) {
  const { pathname } = useLocation();

  const initial = (displayName ?? username ?? 'A').charAt(0).toUpperCase();

  return (
    <div className="av-shell">
      {/* ── Top nav ── */}
      <nav className="av-nav" aria-label="Main navigation">
        <Link to="/opportunities" className="av-nav-brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          avenza<span className="av-nav-brand-dot">.</span>
        </Link>

        <div className="av-nav-links">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={`av-nav-link${pathname.startsWith(to) ? ' active' : ''}`}
            >
              <Icon size={15} />
              {label}
            </Link>
          ))}
        </div>

        <div className="av-nav-right">
          {balance !== undefined && (
            <div className="av-nav-balance" aria-label="Wallet balance">
              <Coins size={13} />
              {balance.toLocaleString()} {balanceUnit}
            </div>
          )}

          {username && (
            <Link to="/profile" className="av-nav-avatar" aria-label="Profile">
              {initial}
            </Link>
          )}
        </div>
      </nav>

      {/* ── Page content ── */}
      <main className="av-page-content">
        {children}
      </main>

      {/* ── Mobile bottom nav ── */}
      <nav className="av-mobile-nav" aria-label="Mobile navigation">
        <div className="av-mobile-nav-inner">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={`av-mobile-nav-item${pathname.startsWith(to) ? ' active' : ''}`}
            >
              <Icon size={20} />
              {label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
