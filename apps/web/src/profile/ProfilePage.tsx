import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  startRegistration, browserSupportsWebAuthn
} from '@simplewebauthn/browser';
import {
  UserRound, ShieldCheck, LogOut, ChevronRight,
  FileText, HelpCircle, Mail,
  CheckCircle2, LoaderCircle, Key, Coins,
  AlertTriangle, RefreshCw, PlusCircle, Fingerprint, Download
} from 'lucide-react';

import { useCookieSettings } from '../components/cookie-consent/CookieSettingsContext';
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
  const { openSettings: openCookieSettings } = useCookieSettings();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Recovery codes
  const [codesRemaining, setCodesRemaining] = useState<number | null>(null);
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);
  const [newCodes, setNewCodes] = useState<string[]>([]);
  const [codesCopied, setCodesCopied] = useState(false);
  const [codesDownloaded, setCodesDownloaded] = useState(false);
  const [regenError, setRegenError] = useState('');
  // Verify gate for regen codes
  const [regenVerifyIndices, setRegenVerifyIndices] = useState<[number, number]>([0, 1]);
  const [regenVerifyInputs, setRegenVerifyInputs] = useState(['', '']);
  const [regenVerifyError, setRegenVerifyError] = useState('');
  const [regenVerified, setRegenVerified] = useState(false);

  // Add passkey
  const [addPasskeyLoading, setAddPasskeyLoading] = useState(false);
  const [addPasskeySuccess, setAddPasskeySuccess] = useState('');
  const [addPasskeyError, setAddPasskeyError] = useState('');

  useEffect(() => {
    fetch(`${API_URL}/auth/me`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.user) setUser(d.user);
        else navigate('/login', { replace: true });
      })
      .catch(() => navigate('/login', { replace: true }))
      .finally(() => setLoading(false));

    fetch(`${API_URL}/auth/recovery-codes/status`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => { if (d.success) setCodesRemaining(d.remaining); })
      .catch(() => {});
  }, [navigate]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch { /* clear cookie regardless */ }
    navigate('/login', { replace: true });
  }

  async function handleRegenCodes() {
    setRegenLoading(true);
    setRegenError('');
    try {
      const res = await fetch(`${API_URL}/auth/recovery-codes/generate`, {
        method: 'POST', credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to generate codes.');
      const codes = data.recoveryCodes as string[];
      setNewCodes(codes);
      setCodesRemaining(8);
      setShowRegenConfirm(false);
      setCodesDownloaded(false);
      setCodesCopied(false);
      setRegenVerified(false);
      setRegenVerifyInputs(['', '']);
      setRegenVerifyError('');
      // Pick 2 random indices to verify
      const a = Math.floor(Math.random() * 8);
      let b = Math.floor(Math.random() * 7);
      if (b >= a) b++;
      setRegenVerifyIndices([a, b]);
    } catch (err) {
      setRegenError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setRegenLoading(false);
    }
  }

  function copyNewCodes() {
    navigator.clipboard.writeText(newCodes.join('\n')).then(() => {
      setCodesCopied(true);
      setTimeout(() => setCodesCopied(false), 2500);
    }).catch(() => {});
  }

  function downloadNewCodes() {
    if (!user) return;
    const text = [
      'Avenza Recovery Codes',
      '======================',
      'Keep these codes safe. Each can only be used once.',
      '',
      ...newCodes.map((c, i) => `${i + 1}. ${c}`),
      '',
      `Generated: ${new Date().toISOString()}`,
      `Account: @${user.username}`,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'avenza-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
    setCodesDownloaded(true);
  }

  function handleRegenVerify() {
    setRegenVerifyError('');
    const normalize = (s: string) => s.replace(/[-\s]/g, '').toUpperCase();
    const ok0 = normalize(regenVerifyInputs[0]) === normalize(newCodes[regenVerifyIndices[0]]);
    const ok1 = normalize(regenVerifyInputs[1]) === normalize(newCodes[regenVerifyIndices[1]]);
    if (ok0 && ok1) {
      setRegenVerified(true);
    } else {
      setRegenVerifyError('One or both codes are incorrect. Check your saved codes and try again.');
    }
  }

  async function handleAddPasskey() {
    setAddPasskeyError('');
    setAddPasskeySuccess('');
    if (!browserSupportsWebAuthn()) {
      setAddPasskeyError('Passkeys require HTTPS. Use the production site.');
      return;
    }
    setAddPasskeyLoading(true);
    try {
      const optRes = await fetch(`${API_URL}/auth/passkey/add`, {
        method: 'POST', credentials: 'include'
      });
      const optData = await optRes.json();
      if (!optRes.ok || !optData.success) throw new Error(optData.message || 'Unable to start passkey registration.');

      const credential = await startRegistration({ optionsJSON: optData.options });

      const verRes = await fetch(`${API_URL}/auth/passkey/add/verify`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingId: optData.pendingId, response: credential })
      });
      const verData = await verRes.json();
      if (!verRes.ok || !verData.success) throw new Error(verData.message || 'Passkey registration failed.');
      setAddPasskeySuccess('Passkey added to this device successfully.');
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setAddPasskeyError('Passkey creation was cancelled.');
      } else {
        setAddPasskeyError(err instanceof Error ? err.message : 'Something went wrong.');
      }
    } finally {
      setAddPasskeyLoading(false);
    }
  }

  if (loading) {
    return (
      <AppShell>
        <div className="prf-loading"><LoaderCircle size={24} className="av-spin" /></div>
      </AppShell>
    );
  }

  if (!user) return null;

  const initial = user.displayName.charAt(0).toUpperCase();
  const codesLow = codesRemaining !== null && codesRemaining <= 2;
  const codesNone = codesRemaining === 0;
  // DiceBear avatar URL — deterministic per username, always looks great
  const avatarUrl = `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(user.username)}&backgroundColor=0d1220&radius=50`;

  return (
    <AppShell>
      <div className="prf-page">

        {/* Identity card */}
        <div className="prf-identity av-card">
          <div className="prf-avatar">
            <img src={avatarUrl} alt={initial} className="prf-avatar-img" />
          </div>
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
              <div className="prf-item-icon prf-icon-blue"><UserRound size={16} /></div>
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
              <div className="prf-item-icon prf-icon-green"><Coins size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Wallet &amp; earnings</span>
                <span className="prf-item-sub">View balance and transaction history</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </Link>

          </div>
        </section>

        {/* Security section */}
        <section className="prf-section">
          <h2 className="prf-section-title">Security</h2>
          <div className="prf-list av-card">

            {/* Add passkey to this device */}
            <div className="prf-item prf-item-action" onClick={!addPasskeyLoading ? handleAddPasskey : undefined}>
              <div className="prf-item-icon prf-icon-purple">
                {addPasskeyLoading ? <LoaderCircle size={16} className="av-spin" /> : <PlusCircle size={16} />}
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Add passkey to this device</span>
                <span className="prf-item-sub">
                  Sign in on a new phone, laptop or browser without needing a recovery code
                </span>
              </div>
              <Fingerprint size={16} className="prf-item-arrow" />
            </div>

            {addPasskeySuccess && (
              <div className="prf-inline-success">
                <CheckCircle2 size={13} /> {addPasskeySuccess}
              </div>
            )}
            {addPasskeyError && (
              <div className="prf-inline-error">
                <AlertTriangle size={13} /> {addPasskeyError}
              </div>
            )}

            <div className="prf-divider" />

            {/* Passkey status */}
            <div className="prf-item prf-item-static">
              <div className="prf-item-icon prf-icon-purple"><Key size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Passkey authentication</span>
                <span className="prf-item-sub">
                  <CheckCircle2 size={11} style={{ color: 'var(--c-success)' }} /> Active · Managed by your device
                </span>
              </div>
            </div>

            <div className="prf-divider" />

            {/* Recovery codes */}
            <div className="prf-item prf-item-static">
              <div className={`prf-item-icon ${codesNone ? 'prf-icon-red' : codesLow ? 'prf-icon-warn' : 'prf-icon-green'}`}>
                <ShieldCheck size={16} />
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Recovery codes</span>
                <span className="prf-item-sub">
                  {codesRemaining === null
                    ? 'Loading...'
                    : codesNone
                      ? <><AlertTriangle size={11} style={{ color: 'var(--c-error)' }} /> No codes left — generate new ones below</>
                      : codesLow
                        ? <><AlertTriangle size={11} style={{ color: 'var(--c-warn)' }} /> {codesRemaining} remaining — consider regenerating</>
                        : <><CheckCircle2 size={11} style={{ color: 'var(--c-success)' }} /> {codesRemaining} of 8 remaining</>
                  }
                </span>
              </div>
            </div>

            {/* Show new codes if just generated */}
            {newCodes.length > 0 && (
              <div className="prf-recovery-codes-reveal">
                <div className="prf-recovery-codes-header">
                  <ShieldCheck size={14} />
                  <strong>Your new recovery codes — save these now</strong>
                </div>
                <p className="prf-recovery-codes-desc">
                  These codes replace your old ones. Each can only be used once. They won't be shown again.
                </p>
                <div className="prf-recovery-codes-grid">
                  {newCodes.map(code => (
                    <code key={code} className="prf-recovery-code">{code}</code>
                  ))}
                </div>
                <div className="prf-recovery-actions">
                  <button className="prf-recovery-copy" onClick={downloadNewCodes}>
                    {codesDownloaded ? <><CheckCircle2 size={13} /> Downloaded</> : <><Download size={13} /> Download .txt</>}
                  </button>
                  <button className="prf-recovery-copy" onClick={copyNewCodes}>
                    {codesCopied ? <><CheckCircle2 size={13} /> Copied!</> : 'Copy all'}
                  </button>
                </div>

                {/* Verify gate */}
                {!regenVerified ? (
                  <div className="prf-recovery-verify">
                    <p className="prf-recovery-verify-title">
                      <ShieldCheck size={12} />
                      Confirm you've saved them — enter codes #{regenVerifyIndices[0] + 1} and #{regenVerifyIndices[1] + 1}:
                    </p>
                    <div className="prf-recovery-verify-inputs">
                      <input
                        type="text"
                        placeholder={`Code #${regenVerifyIndices[0] + 1}`}
                        value={regenVerifyInputs[0]}
                        maxLength={20}
                        onChange={e => setRegenVerifyInputs([e.target.value.toUpperCase(), regenVerifyInputs[1]])}
                      />
                      <input
                        type="text"
                        placeholder={`Code #${regenVerifyIndices[1] + 1}`}
                        value={regenVerifyInputs[1]}
                        maxLength={20}
                        onChange={e => setRegenVerifyInputs([regenVerifyInputs[0], e.target.value.toUpperCase()])}
                      />
                    </div>
                    {regenVerifyError && (
                      <p className="prf-recovery-verify-error">{regenVerifyError}</p>
                    )}
                    <button
                      className="prf-recovery-copy prf-recovery-verify-btn"
                      onClick={handleRegenVerify}
                      disabled={!regenVerifyInputs[0].trim() || !regenVerifyInputs[1].trim()}
                    >
                      Verify I've saved them
                    </button>
                    {!(codesCopied || codesDownloaded) && (
                      <p className="prf-recovery-verify-hint">Download or copy your codes first.</p>
                    )}
                  </div>
                ) : (
                  <div className="prf-recovery-verified">
                    <CheckCircle2 size={13} /> Codes verified — you're protected!
                  </div>
                )}
              </div>
            )}

            {/* Regen confirm or button */}
            {newCodes.length === 0 && (
              <>
                <div className="prf-divider" />
                {!showRegenConfirm ? (
                  <button
                    className="prf-item prf-item-action"
                    onClick={() => setShowRegenConfirm(true)}
                  >
                    <div className="prf-item-icon prf-icon-warn"><RefreshCw size={16} /></div>
                    <div className="prf-item-body">
                      <span className="prf-item-label">
                        {codesNone ? 'Generate recovery codes' : 'Regenerate recovery codes'}
                      </span>
                      <span className="prf-item-sub">
                        {codesNone
                          ? 'You have no codes — generate a new set now'
                          : 'Replaces all existing unused codes with 8 new ones'}
                      </span>
                    </div>
                    <ChevronRight size={16} className="prf-item-arrow" />
                  </button>
                ) : (
                  <div className="prf-regen-confirm">
                    <p>
                      {codesNone
                        ? 'Generate 8 new recovery codes for your account?'
                        : 'This will invalidate your existing unused codes and generate 8 new ones. Continue?'}
                    </p>
                    {regenError && (
                      <div className="prf-inline-error"><AlertTriangle size={13} /> {regenError}</div>
                    )}
                    <div className="prf-regen-actions">
                      <button
                        className="av-btn av-btn-secondary"
                        onClick={() => { setShowRegenConfirm(false); setRegenError(''); }}
                        disabled={regenLoading}
                      >
                        Cancel
                      </button>
                      <button
                        className="av-btn av-btn-primary"
                        onClick={handleRegenCodes}
                        disabled={regenLoading}
                      >
                        {regenLoading
                          ? <><LoaderCircle size={14} className="av-spin" /> Generating...</>
                          : <><RefreshCw size={14} /> Generate codes</>
                        }
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

          </div>
        </section>

        {/* Support section */}
        <section className="prf-section">
          <h2 className="prf-section-title">Support</h2>
          <div className="prf-list av-card">
            <a href="mailto:support@avenza.app" className="prf-item" target="_blank" rel="noopener noreferrer">
              <div className="prf-item-icon prf-icon-blue"><Mail size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Contact support</span>
                <span className="prf-item-sub">support@avenza.app</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>
            <div className="prf-divider" />
            <a href="https://avenza.app/help" className="prf-item" target="_blank" rel="noopener noreferrer">
              <div className="prf-item-icon prf-icon-blue"><HelpCircle size={16} /></div>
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
          <h2 className="prf-section-title">Legal &amp; Privacy</h2>
          <div className="prf-list av-card">
            <button className="prf-item prf-item-action" onClick={openCookieSettings}>
              <div className="prf-item-icon prf-icon-muted"><ShieldCheck size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Cookie preferences</span>
                <span className="prf-item-sub">Manage what data we can collect</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </button>
            <div className="prf-divider" />
            <a href="https://avenza.app/terms" className="prf-item" target="_blank" rel="noopener noreferrer">
              <div className="prf-item-icon prf-icon-muted"><FileText size={16} /></div>
              <div className="prf-item-body"><span className="prf-item-label">Terms of service</span></div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>
            <div className="prf-divider" />
            <a href="https://avenza.app/privacy" className="prf-item" target="_blank" rel="noopener noreferrer">
              <div className="prf-item-icon prf-icon-muted"><ShieldCheck size={16} /></div>
              <div className="prf-item-body"><span className="prf-item-label">Privacy policy</span></div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </a>
          </div>
        </section>

        {/* Sign out */}
        <section className="prf-section">
          {!showLogoutConfirm ? (
            <button className="av-btn av-btn-danger prf-logout-btn" onClick={() => setShowLogoutConfirm(true)}>
              <LogOut size={15} /> Sign out
            </button>
          ) : (
            <div className="prf-logout-confirm av-card">
              <p>Sign out of your Avenza account on this device?</p>
              <div className="prf-logout-actions">
                <button className="av-btn av-btn-secondary" onClick={() => setShowLogoutConfirm(false)} disabled={loggingOut}>
                  Cancel
                </button>
                <button className="av-btn av-btn-danger" onClick={handleLogout} disabled={loggingOut}>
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
