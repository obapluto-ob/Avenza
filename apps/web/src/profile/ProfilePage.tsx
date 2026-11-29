import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  startRegistration, browserSupportsWebAuthn
} from '@simplewebauthn/browser';
import {
  UserRound, ShieldCheck, LogOut, ChevronRight,
  FileText, Mail, X,
  CheckCircle2, LoaderCircle, Key, Coins,
  AlertTriangle, RefreshCw, PlusCircle, Fingerprint, Download,
  Smartphone, Link2, Copy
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

function TermsContent() {
  return (
    <div className="prf-legal-text">
      <p className="prf-legal-updated">Last updated: January 2026</p>

      <h3>1. Acceptance of Terms</h3>
      <p>By creating an account and using Avenza, you agree to these Terms of Service. If you do not agree, do not use the platform.</p>

      <h3>2. Eligibility</h3>
      <p>You must be at least 18 years old to use Avenza. By registering, you confirm that you meet this requirement and that the information you provide is accurate.</p>

      <h3>3. Account Security</h3>
      <p>Your account is secured with a passkey tied to your device. You are responsible for keeping your recovery codes safe. Avenza will never ask for your recovery codes. Do not share them with anyone.</p>

      <h3>4. Earning Rewards</h3>
      <p>Rewards are earned by completing surveys and offers from third-party providers. Avenza does not guarantee the availability of any specific survey or offer. Rewards are credited only after verification by the relevant provider. Avenza reserves the right to withhold or reverse rewards obtained through fraudulent activity.</p>

      <h3>5. Prohibited Conduct</h3>
      <p>You must not use VPNs, proxies, or other tools to misrepresent your location. You must not create multiple accounts. You must not attempt to manipulate, reverse-engineer, or exploit the platform. Violations may result in permanent account suspension and forfeiture of any pending rewards.</p>

      <h3>6. Withdrawals</h3>
      <p>Withdrawal requests are subject to a minimum balance threshold and a processing period. Avenza reserves the right to delay or decline withdrawals pending fraud review.</p>

      <h3>7. Termination</h3>
      <p>Avenza may suspend or terminate your account at any time for violations of these terms. You may close your account by contacting support.</p>

      <h3>8. Limitation of Liability</h3>
      <p>Avenza is provided "as is". We are not liable for any indirect, incidental, or consequential damages arising from your use of the platform.</p>

      <h3>9. Changes to Terms</h3>
      <p>We may update these terms at any time. Continued use of Avenza after changes constitutes acceptance of the updated terms.</p>

      <h3>10. Contact</h3>
      <p>For questions about these terms, contact us at support@earngrid.app.</p>
    </div>
  );
}

function PrivacyContent() {
  return (
    <div className="prf-legal-text">
      <p className="prf-legal-updated">Last updated: January 2026</p>

      <h3>1. What We Collect</h3>
      <p>We collect the information you provide during registration (username, display name), your device passkey credential (public key only — your private key never leaves your device), your IP address and user agent for security logging, and your survey profile responses used to match you with relevant opportunities.</p>

      <h3>2. How We Use Your Data</h3>
      <p>We use your data to operate your account, match you with survey and offer opportunities, process reward credits and withdrawals, detect and prevent fraud, and communicate with you about your account.</p>

      <h3>3. Third-Party Providers</h3>
      <p>When you participate in surveys or offers, your anonymised identifier and IP address are shared with the relevant provider (e.g. MyPinio, OfferwallApi) to track completions and process rewards. These providers have their own privacy policies.</p>

      <h3>4. Data Retention</h3>
      <p>We retain your account data for as long as your account is active. Security event logs are retained for up to 12 months. You may request deletion of your account by contacting support.</p>

      <h3>5. Cookies</h3>
      <p>We use a single session cookie (avenza_session) to keep you signed in. This cookie is strictly necessary and cannot be disabled. We also use a device cookie (avenza_device) to prevent duplicate account creation. You can manage optional analytics cookies via Cookie Preferences in this profile.</p>

      <h3>6. Your Rights</h3>
      <p>You have the right to access, correct, or delete your personal data. To exercise these rights, contact us at support@earngrid.app.</p>

      <h3>7. Security</h3>
      <p>All data is transmitted over HTTPS. Session tokens and recovery codes are stored as cryptographic hashes — we cannot recover them in plain text. Your passkey private key is managed entirely by your device and never transmitted to our servers.</p>

      <h3>8. Contact</h3>
      <p>For privacy enquiries, contact us at support@earngrid.app.</p>
    </div>
  );
}

interface PasskeyInfo {
  id: string;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
  label: string;
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const { openSettings: openCookieSettings } = useCookieSettings();

  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);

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

  // Passkey list
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);

  // Device link (generate code on this device for another device to enter)
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [linkCodeCopied, setLinkCodeCopied] = useState(false);
  const [linkCodeExpiry, setLinkCodeExpiry] = useState(0);
  const [linkCodeLoading, setLinkCodeLoading] = useState(false);
  const [linkCodeError, setLinkCodeError] = useState('');
  const [showLinkFlow, setShowLinkFlow] = useState(false);

  // Device link (enter code on this new device)
  const [showEnterCode, setShowEnterCode] = useState(false);
  const [enterCodeValue, setEnterCodeValue] = useState('');
  const [enterCodeLoading, setEnterCodeLoading] = useState(false);
  const [enterCodeError, setEnterCodeError] = useState('');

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

    fetch(`${API_URL}/auth/passkeys`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => { if (d.success) setPasskeys(d.passkeys); })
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
      // Refresh passkey list
      fetch(`${API_URL}/auth/passkeys`, { credentials: 'include' })
        .then(r => r.json()).then(d => { if (d.success) setPasskeys(d.passkeys); }).catch(() => {});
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

  async function handleGenerateLinkCode() {
    setLinkCodeLoading(true);
    setLinkCodeError('');
    try {
      const res = await fetch(`${API_URL}/auth/device-link/generate`, {
        method: 'POST', credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Unable to generate code.');
      setLinkCode(data.code);
      setLinkCodeExpiry(data.expiresInSeconds);
      // Countdown
      const interval = setInterval(() => {
        setLinkCodeExpiry(prev => {
          if (prev <= 1) { clearInterval(interval); setLinkCode(null); return 0; }
          return prev - 1;
        });
      }, 1000);
    } catch (err) {
      setLinkCodeError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLinkCodeLoading(false);
    }
  }

  async function handleEnterLinkCode() {
    if (!/^\d{6}$/.test(enterCodeValue)) {
      setEnterCodeError('Enter the 6-digit code shown on your other device.');
      return;
    }
    setEnterCodeLoading(true);
    setEnterCodeError('');
    try {
      const verRes = await fetch(`${API_URL}/auth/device-link/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: enterCodeValue })
      });
      const verData = await verRes.json();
      if (!verRes.ok || !verData.success) throw new Error(verData.message || 'Invalid code.');

      const credential = await startRegistration({ optionsJSON: verData.options });

      const completeRes = await fetch(`${API_URL}/auth/device-link/complete`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pendingId: verData.pendingId,
          challengeRowId: verData.challengeRowId,
          response: credential
        })
      });
      const completeData = await completeRes.json();
      if (!completeRes.ok || !completeData.success) throw new Error(completeData.message || 'Failed to link device.');

      setShowEnterCode(false);
      setEnterCodeValue('');
      setAddPasskeySuccess('This device has been linked to your account.');
      fetch(`${API_URL}/auth/passkeys`, { credentials: 'include' })
        .then(r => r.json()).then(d => { if (d.success) setPasskeys(d.passkeys); }).catch(() => {});
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setEnterCodeError('Passkey creation was cancelled.');
      } else {
        setEnterCodeError(err instanceof Error ? err.message : 'Something went wrong.');
      }
    } finally {
      setEnterCodeLoading(false);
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

            {/* Linked passkeys */}
            {passkeys.length > 0 && (
              <>
                <div className="prf-item prf-item-static">
                  <div className="prf-item-icon prf-icon-purple"><Smartphone size={16} /></div>
                  <div className="prf-item-body">
                    <span className="prf-item-label">Linked devices</span>
                    <span className="prf-item-sub">{passkeys.length} device{passkeys.length !== 1 ? 's' : ''} with a passkey</span>
                  </div>
                </div>
                <div className="prf-passkeys-list">
                  {passkeys.map((pk, i) => (
                    <div key={pk.id} className="prf-passkey-row">
                      <div className="prf-passkey-icon">
                        {pk.deviceType === 'singleDevice' ? '📱' : '☁️'}
                      </div>
                      <div className="prf-passkey-info">
                        <span className="prf-passkey-label">
                          {i === 0 ? 'Primary device' : `Device ${i + 1}`}
                          {pk.backedUp && <span className="prf-passkey-synced">Synced</span>}
                        </span>
                        <span className="prf-passkey-meta">
                          Added {new Date(pk.createdAt).toLocaleDateString()}
                          {pk.lastUsedAt && ` · Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}`}
                        </span>
                      </div>
                      <CheckCircle2 size={14} style={{ color: 'var(--c-success)', flexShrink: 0 }} />
                    </div>
                  ))}
                </div>
                <div className="prf-divider" />
              </>
            )}

            {/* Add passkey to THIS device (already logged in) */}
            <div className="prf-item prf-item-action" onClick={!addPasskeyLoading ? handleAddPasskey : undefined}>
              <div className="prf-item-icon prf-icon-purple">
                {addPasskeyLoading ? <LoaderCircle size={16} className="av-spin" /> : <PlusCircle size={16} />}
              </div>
              <div className="prf-item-body">
                <span className="prf-item-label">Add passkey to this device</span>
                <span className="prf-item-sub">Register this browser or device as a trusted sign-in method</span>
              </div>
              <Fingerprint size={16} className="prf-item-arrow" />
            </div>

            {addPasskeySuccess && (
              <div className="prf-inline-success"><CheckCircle2 size={13} /> {addPasskeySuccess}</div>
            )}
            {addPasskeyError && (
              <div className="prf-inline-error"><AlertTriangle size={13} /> {addPasskeyError}</div>
            )}

            <div className="prf-divider" />

            {/* Link another device — generate a code on this device */}
            <div className="prf-item prf-item-action" onClick={() => { setShowLinkFlow(v => !v); setLinkCode(null); setLinkCodeError(''); }}>
              <div className="prf-item-icon prf-icon-blue"><Link2 size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Link another device</span>
                <span className="prf-item-sub">Generate a code to sign in on a new phone or laptop</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" style={{ transform: showLinkFlow ? 'rotate(90deg)' : 'none', transition: '0.2s' }} />
            </div>

            {showLinkFlow && (
              <div className="prf-link-flow">
                <p className="prf-link-flow-desc">
                  On your <strong>other device</strong>, go to <strong>Sign in → Link device</strong> and enter this code:
                </p>
                {!linkCode ? (
                  <>
                    {linkCodeError && <div className="prf-inline-error"><AlertTriangle size={13} /> {linkCodeError}</div>}
                    <button
                      className="av-btn av-btn-primary"
                      onClick={handleGenerateLinkCode}
                      disabled={linkCodeLoading}
                    >
                      {linkCodeLoading ? <><LoaderCircle size={14} className="av-spin" /> Generating...</> : 'Generate link code'}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="prf-link-code">
                      <span className="prf-link-code-digits">{linkCode}</span>
                      <button
                        className="prf-link-code-copy"
                        onClick={() => {
                          navigator.clipboard.writeText(linkCode).then(() => {
                            setLinkCodeCopied(true);
                            setTimeout(() => setLinkCodeCopied(false), 2000);
                          }).catch(() => {});
                        }}
                        aria-label="Copy code"
                      >
                        {linkCodeCopied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                      </button>
                    </div>
                    <p className="prf-link-code-expiry">
                      Expires in {Math.floor(linkCodeExpiry / 60)}:{String(linkCodeExpiry % 60).padStart(2, '0')}
                    </p>
                    <p className="prf-link-flow-desc" style={{ marginTop: 4 }}>
                      Enter this code on your other device under <strong>Sign in → Link device</strong>. The code expires in 5 minutes.
                    </p>
                  </>
                )}
              </div>
            )}

            <div className="prf-divider" />

            {/* Enter a code on THIS new device */}
            <div className="prf-item prf-item-action" onClick={() => { setShowEnterCode(v => !v); setEnterCodeValue(''); setEnterCodeError(''); }}>
              <div className="prf-item-icon prf-icon-green"><Key size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Link this device with a code</span>
                <span className="prf-item-sub">Enter a code generated on your already signed-in device</span>
              </div>
              <ChevronRight size={16} className="prf-item-arrow" style={{ transform: showEnterCode ? 'rotate(90deg)' : 'none', transition: '0.2s' }} />
            </div>

            {showEnterCode && (
              <div className="prf-link-flow">
                <p className="prf-link-flow-desc">Enter the 6-digit code shown on your other signed-in device:</p>
                <div className="prf-enter-code-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="000000"
                    value={enterCodeValue}
                    onChange={e => setEnterCodeValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="prf-enter-code-input"
                    autoFocus
                  />
                  <button
                    className="av-btn av-btn-primary"
                    onClick={handleEnterLinkCode}
                    disabled={enterCodeLoading || enterCodeValue.length !== 6}
                  >
                    {enterCodeLoading ? <><LoaderCircle size={14} className="av-spin" /> Linking...</> : 'Link device'}
                  </button>
                </div>
                {enterCodeError && <div className="prf-inline-error" style={{ marginTop: 8 }}><AlertTriangle size={13} /> {enterCodeError}</div>}
              </div>
            )}

            <div className="prf-divider" />

            {/* Passkey status */}
            <div className="prf-item prf-item-static">
              <div className="prf-item-icon prf-icon-purple"><ShieldCheck size={16} /></div>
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
            <a href="mailto:support@earngrid.app" className="prf-item">
              <div className="prf-item-icon prf-icon-blue"><Mail size={16} /></div>
              <div className="prf-item-body">
                <span className="prf-item-label">Contact support</span>
                <span className="prf-item-sub">support@earngrid.app</span>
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
            <button className="prf-item prf-item-action" onClick={() => setLegalModal('terms')}>
              <div className="prf-item-icon prf-icon-muted"><FileText size={16} /></div>
              <div className="prf-item-body"><span className="prf-item-label">Terms of service</span></div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </button>
            <div className="prf-divider" />
            <button className="prf-item prf-item-action" onClick={() => setLegalModal('privacy')}>
              <div className="prf-item-icon prf-icon-muted"><ShieldCheck size={16} /></div>
              <div className="prf-item-body"><span className="prf-item-label">Privacy policy</span></div>
              <ChevronRight size={16} className="prf-item-arrow" />
            </button>
          </div>
        </section>

        {/* Legal modals */}
        {legalModal && (
          <div className="prf-legal-overlay" role="dialog" aria-modal="true">
            <div className="prf-legal-sheet">
              <div className="prf-legal-header">
                <h2>{legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}</h2>
                <button className="prf-legal-close" onClick={() => setLegalModal(null)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <div className="prf-legal-body">
                {legalModal === 'terms' ? <TermsContent /> : <PrivacyContent />}
              </div>
            </div>
          </div>
        )}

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
