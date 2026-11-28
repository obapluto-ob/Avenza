import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  UserRound, ShieldCheck, LogOut, ChevronRight,
  FileText, HelpCircle, Mail,
  CheckCircle2, LoaderCircle, Key, Coins
} from 'lucide-react';

import AppShell from '../components/AppShell';
import '../styles/design-system.css';
import './Profile.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  hasSurveyProfile: boolean;
}

export default function ProfilePage() {
  const navigate = useNavigate();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  useEffect(() => {
    fetch(`${API_URL}/auth/me`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.user) setUser(d.user);
        else navigate('/login', { replace: true });
      })
      .catch(() => navigate('/login', { replace: true }))
      .finally(() => setLoading(false));
  }, [navigate]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Even if the request fails, clear the session client-side.
    }
    navigate('/login', { replace: true });
  }

  if (loading) {
    return (
      <AppShell>
        <div className="prf-loading">
          <LoaderCircle size={24} className="av-spin" />
        </div>
      </AppShell>
    );
  }

  if (!user) return null;

  const initial = user.displayName.charAt(0).toUpperCase();

  return (
    <AppShell>
      <div className="prf-page">

        {/* Identity card */}
        <div className="prf-identity av-card">
          <div className="prf-avatar">{initial}</div>
          <div className="prf-identity-info">
            <h1 className="prf-name">{user.displayName}</h1>
            <span className="prf-username">@{user.username}</span>
          </div>
          <div className="prf-verified">
            <ShieldCheck size={14} />
            Passkey secured
          </div>
        </div>

        {/* Account section */}
        <section className="prf-section">
          <h2 className="prf-section-title">Account</h2>
          <div className="prf-list av-card">

            <Link to="/survey-profile" className="prf-item">
              <div className="prf-item-icon prf-icon-blue">
                <UserRound size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Survey profile</span>
                <span className="prf-item-sub">
                  {user.hasSurveyProfile ? 'Profile set up · Edit details' : 'Not set up · Required for surveys'}
                </span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </Link>

            <div className="prf-divider" />

            <Link to="/wallet" className="prf-item">
              <div className="prf-item-icon prf-icon-green">
                <Coins size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Wallet &amp; earnings</span>
                <span className="prf-item-sub">View balance and transaction history</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </Link>

            <div className="prf-divider" />

            <div className="prf-item prf-item-static">
              <div className="prf-item-icon prf-icon-purple">
                <Key size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Passkey authentication</span>
                <span className="prf-item-sub">
                  <CheckCircle2 size={11} style={{ color: 'var(--c-success)' }} /> Active · Managed by your device
                </span>
              </div>
            </div>

          </div>
        </section>

        {/* Support section */}
        <section className="prf-section">
          <h2 className="prf-section-title">Support</h2>
          <div className="prf-list av-card">

            <a
              href="mailto:support@avenza.app"
              className="prf-item"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="prf-item-icon prf-icon-blue">
                <Mail size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Contact support</span>
                <span className="prf-item-sub">support@avenza.app</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>

            <div className="prf-divider" />

            <a
              href="https://avenza.app/help"
              className="prf-item"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="prf-item-icon prf-icon-blue">
                <HelpCircle size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Help centre</span>
                <span className="prf-item-sub">FAQs and guides</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>

          </div>
        </section>

        {/* Legal section */}
        <section className="prf-section">
          <h2 className="prf-section-title">Legal</h2>
          <div className="prf-list av-card">

            <a
              href="https://avenza.app/terms"
              className="prf-item"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="prf-item-icon prf-icon-muted">
                <FileText size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Terms of service</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>

            <div className="prf-divider" />

            <a
              href="https://avenza.app/privacy"
              className="prf-item"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="prf-item-icon prf-icon-muted">
                <ShieldCheck size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Privacy policy</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>

          </div>
        </section>

        {/* Sign out */}
        <section className="prf-section">
          {!showLogoutConfirm ? (
            <button
              className="av-btn av-btn-danger prf-logout-btn"
              onClick={() => setShowLogoutConfirm(true)}
            >
              <LogOut size={15} />
              Sign out
            </button>
          ) : (
            <div className="prf-logout-confirm av-card">
              <p>Sign out of your Avenza account on this device?</p>
              <div className="prf-logout-actions">
                <button
                  className="av-btn av-btn-secondary"
                  onClick={() => setShowLogoutConfirm(false)}
                  disabled={loggingOut}
                >
                  Cancel
                </button>
                <button
                  className="av-btn av-btn-danger"
                  onClick={handleLogout}
                  disabled={loggingOut}
                >
                  {loggingOut
                    ? <><LoaderCircle size={14} className="av-spin" /> Signing out...</>
                    : <><LogOut size={14} /> Sign out</>
                  }
                </button>
              </div>
            </div>
          )}
        </section>

        <p className="prf-version">Avenza · v1.0</p>
      </div>
    </AppShell>
  );
}
