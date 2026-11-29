import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LayoutGrid, Wallet, UserRound, Coins, ShieldCheck } from 'lucide-react';

interface AppShellProps {
  children: React.ReactNode;
}

interface UserMeta {
  username: string;
  displayName: string;
  hasSurveyProfile: boolean;
  isAdmin: boolean;
}

interface WalletMeta {
  balance: number;
  unit: string;
}

const NAV_ITEMS = [
  { to: '/opportunities', label: 'Earn',    icon: LayoutGrid },
  { to: '/wallet',        label: 'Wallet',  icon: Wallet     },
  { to: '/profile',       label: 'Profile', icon: UserRound  },
];

const ADMIN_NAV = { to: '/admin/offerwall', label: 'Admin', icon: ShieldCheck };

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function AppShell({ children }: AppShellProps) {
  const { pathname } = useLocation();

  const [user, setUser] = useState<UserMeta | null>(null);
  const [wallet, setWallet] = useState<WalletMeta | null>(null);

  useEffect(() => {
    // Fetch user identity
    fetch(`${API_URL}/auth/me`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => { if (d.success && d.user) setUser(d.user); })
      .catch(() => {});

    // Fetch wallet balance for nav display
    fetch(`${API_URL}/wallet/summary`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.summary) {
          setWallet({ balance: d.summary.balance, unit: d.summary.unit });
        }
      })
      .catch(() => {});
  }, [pathname]); // re-fetch on route change so balance stays fresh

  const initial = (user?.displayName ?? user?.username ?? 'A').charAt(0).toUpperCase();
  const avatarUrl = user
    ? `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(user.username)}&backgroundColor=0d1220&radius=50`
    : null;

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
          {user?.isAdmin && (
            <Link
              to={ADMIN_NAV.to}
              className={`av-nav-link av-nav-link-admin${pathname.startsWith(ADMIN_NAV.to) ? ' active' : ''}`}
            >
              <ADMIN_NAV.icon size={15} />
              {ADMIN_NAV.label}
            </Link>
          )}
        </div>

        <div className="av-nav-right">
          {wallet !== null && (
            <div className="av-nav-balance" aria-label="Wallet balance">
              <Coins size={13} />
              {wallet.balance.toLocaleString()} {wallet.unit}
            </div>
          )}

          <Link to="/profile" className="av-nav-avatar" aria-label="Profile">
            {avatarUrl
              ? <img src={avatarUrl} alt={initial} style={{ width: '100%', height: '100%', borderRadius: 'inherit', objectFit: 'cover' }} />
              : initial
            }
            {user?.isAdmin && (
              <span className="av-nav-avatar-crown" title="Administrator">👑</span>
            )}
          </Link>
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
          {user?.isAdmin && (
            <Link
              to={ADMIN_NAV.to}
              className={`av-mobile-nav-item av-mobile-nav-item-admin${pathname.startsWith(ADMIN_NAV.to) ? ' active' : ''}`}
            >
              <ADMIN_NAV.icon size={20} />
              {ADMIN_NAV.label}
            </Link>
          )}
        </div>
      </nav>
    </div>
  );
}
