import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  startRegistration,
  browserSupportsWebAuthn
} from '@simplewebauthn/browser';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight, ArrowLeft, ShieldCheck, Fingerprint,
  CheckCircle2, LoaderCircle, KeyRound, AlertTriangle
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const pageVariants = {
  initial: { opacity: 0, x: 35, filter: 'blur(8px)', scale: 0.98 },
  animate: { opacity: 1, x: 0, filter: 'blur(0px)', scale: 1 },
  exit:    { opacity: 0, x: -25, filter: 'blur(6px)', scale: 0.98 }
};

// Reuse the same AuthLayout shell from App.tsx by duplicating the minimal
// structure — avoids prop-drilling the entire layout component.
function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="av-page">
      <section className="av-showcase">
        <motion.div
          initial={{ opacity: 0, y: -15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
        >
          <Link to="/login" className="av-brand">
            <img src="/favicon.svg" alt="" />
            <span>avenza<span>.</span></span>
          </Link>
        </motion.div>

        <div className="av-showcase-content">
          <motion.h1
            initial={{ opacity: 0, y: 35 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.2 }}
          >
            Account<br />
            <span>Recovery.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.4 }}
          >
            Use one of your saved recovery codes to regain access and register a new passkey on this device.
          </motion.p>
          <motion.div
            className="av-trust-card"
            initial={{ opacity: 0, y: 25 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6 }}
          >
            <div className="av-trust-icon"><ShieldCheck size={24} /></div>
            <div>
              <strong>One-time recovery codes</strong>
              <span>Each code can only be used once.</span>
            </div>
            <CheckCircle2 className="av-trust-check" size={21} />
          </motion.div>
        </div>

        <motion.div
          className="av-showcase-footer"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.9 }}
        >
          <span>Remember your passkey?</span>
          <Link to="/login" style={{ color: 'rgba(255,255,255,0.7)', textDecoration: 'underline' }}>
            Sign in instead
          </Link>
        </motion.div>
      </section>

      <section className="av-main">
        <div className="av-mobile-brand">
          <Link to="/login" className="av-brand">
            <img src="/favicon.svg" alt="" />
            <span>avenza<span>.</span></span>
          </Link>
        </div>
        {children}
        <footer className="av-footer">
          <span>© 2026 Avenza</span>
          <span><ShieldCheck size={15} /> Secure account access</span>
        </footer>
      </section>
    </main>
  );
}

type RecoveryStep = 'form' | 'passkey' | 'done';

export default function RecoverPage() {
  const navigate = useNavigate();

  const [step, setStep] = useState<RecoveryStep>('form');
  const [username, setUsername] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Stored between steps
  const [pendingId, setPendingId] = useState('');
  const [recoveryCodeId, setRecoveryCodeId] = useState('');
  const [options, setOptions] = useState<Parameters<typeof startRegistration>[0]['optionsJSON'] | null>(null);
  const [doneUser, setDoneUser] = useState<{ displayName: string; username: string } | null>(null);

  const usernameValid = /^[a-z0-9_]{3,24}$/.test(username.trim().toLowerCase());
  const codeValid = recoveryCode.replace(/[-\s]/g, '').length >= 10;

  async function handleSubmitCode() {
    setError('');
    if (!browserSupportsWebAuthn()) {
      setError('Passkeys require a secure HTTPS connection. Use the production site.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/recover/options`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim().toLowerCase(), recoveryCode: recoveryCode.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Recovery failed.');
      setPendingId(data.pendingId);
      setRecoveryCodeId(data.recoveryCodeId);
      setOptions(data.options);
      setStep('passkey');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterPasskey() {
    if (!options) return;
    setError('');
    setLoading(true);
    try {
      const credential = await startRegistration({ optionsJSON: options });
      const res = await fetch(`${API_URL}/auth/recover/verify`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingId, recoveryCodeId, response: credential })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Passkey registration failed.');
      setDoneUser(data.user);
      setStep('done');
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('Passkey creation was cancelled. Try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Something went wrong.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell>
      <div className="av-auth-container">
        <AnimatePresence mode="wait" initial={false}>

          {/* ── Step 1: Enter username + recovery code ── */}
          {step === 'form' && (
            <motion.div
              key="form"
              className="av-step av-enter"
              variants={pageVariants}
              initial="initial" animate="animate" exit="exit"
              transition={{ duration: 0.4 }}
            >
              <div className="av-heading">
                <span className="av-step-label">STEP 01 · VERIFY IDENTITY</span>
                <h2>Recover your<span> account.</span></h2>
                <p>Enter your username and one of your saved recovery codes.</p>
              </div>

              <div className="av-recover-notice">
                <AlertTriangle size={15} />
                <span>
                  Recovery codes were shown once when you registered. Each code can only be used once.
                  If you have no codes left, contact <a href="mailto:support@avenza.app">support@avenza.app</a>.
                </span>
              </div>

              <div className="av-form">
                <label>
                  Username
                  <div className="av-username-input">
                    <span>@</span>
                    <input
                      type="text"
                      placeholder="your_username"
                      value={username}
                      maxLength={24}
                      autoCapitalize="none"
                      spellCheck={false}
                      disabled={loading}
                      onChange={e => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    />
                  </div>
                </label>

                <label>
                  Recovery code
                  <input
                    type="text"
                    placeholder="XXXX-XXXX-XXXX"
                    value={recoveryCode}
                    maxLength={20}
                    autoCapitalize="characters"
                    spellCheck={false}
                    disabled={loading}
                    style={{ fontFamily: 'monospace', letterSpacing: '1px' }}
                    onChange={e => setRecoveryCode(e.target.value.toUpperCase())}
                    onKeyDown={e => { if (e.key === 'Enter' && !loading && usernameValid && codeValid) handleSubmitCode(); }}
                  />
                  <small>Format: XXXX-XXXX-XXXX (from your registration)</small>
                </label>

                <AnimatePresence>
                  {error && (
                    <motion.div className="av-error"
                      initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                      {error}
                    </motion.div>
                  )}
                </AnimatePresence>

                <motion.button
                  className="av-primary"
                  disabled={loading || !usernameValid || !codeValid}
                  onClick={handleSubmitCode}
                  whileHover={{ scale: 1.02, y: -2 }}
                  whileTap={{ scale: 0.97 }}
                >
                  {loading
                    ? <><LoaderCircle size={19} className="av-spinner" /> Verifying...</>
                    : <>Verify code <ArrowRight size={19} /></>
                  }
                </motion.button>
              </div>

              <p className="av-switch">
                Remember your passkey? <Link to="/login">Sign in</Link>
              </p>
            </motion.div>
          )}

          {/* ── Step 2: Register new passkey ── */}
          {step === 'passkey' && (
            <motion.div
              key="passkey"
              className="av-step av-enter"
              variants={pageVariants}
              initial="initial" animate="animate" exit="exit"
              transition={{ duration: 0.4 }}
            >
              <motion.button
                className="av-back"
                onClick={() => { setStep('form'); setError(''); }}
                disabled={loading}
                whileHover={{ x: -4 }} whileTap={{ scale: 0.95 }}
              >
                <ArrowLeft size={17} /> Back
              </motion.button>

              <div className="av-heading">
                <span className="av-step-label">STEP 02 · NEW PASSKEY</span>
                <h2>Register this<span> device.</span></h2>
                <p>
                  Code verified. Now create a passkey on this device so you can sign in here in the future.
                </p>
              </div>

              <motion.div
                className="av-passkey-visual"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.6 }}
              >
                <motion.div className="av-passkey-ring av-ring-one"
                  animate={{ rotate: 360 }} transition={{ duration: 24, repeat: Infinity, ease: 'linear' }} />
                <motion.div className="av-passkey-ring av-ring-two"
                  animate={{ rotate: -360 }} transition={{ duration: 18, repeat: Infinity, ease: 'linear' }} />
                <motion.div className="av-passkey-icon"
                  animate={{ scale: [1, 1.06, 1], boxShadow: ['0 0 15px rgba(16,185,129,0.1)', '0 0 35px rgba(16,185,129,0.3)', '0 0 15px rgba(16,185,129,0.1)'] }}
                  transition={{ duration: 3, repeat: Infinity }}>
                  <Fingerprint size={65} strokeWidth={1.5} />
                </motion.div>
                <motion.div className="av-secure-badge"
                  initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
                  <ShieldCheck size={18} /> Recovery in progress
                </motion.div>
              </motion.div>

              <AnimatePresence>
                {error && (
                  <motion.div className="av-error"
                    initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
                    {error}
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                className="av-primary"
                onClick={handleRegisterPasskey}
                disabled={loading}
                whileHover={!loading ? { scale: 1.02, y: -2 } : {}}
                whileTap={!loading ? { scale: 0.97 } : {}}
              >
                {loading
                  ? <><LoaderCircle className="av-spinner" size={19} /> Registering passkey...</>
                  : <><KeyRound size={19} /> Create passkey on this device <ArrowRight size={19} /></>
                }
              </motion.button>

              <p className="av-encryption-note">
                <ShieldCheck size={15} />
                Your recovery code will be consumed after this step.
              </p>
            </motion.div>
          )}

          {/* ── Step 3: Done ── */}
          {step === 'done' && doneUser && (
            <motion.div
              key="done"
              className="av-step av-enter av-success"
              variants={pageVariants}
              initial="initial" animate="animate" exit="exit"
              transition={{ duration: 0.5 }}
            >
              <motion.div
                className="av-success-icon"
                initial={{ scale: 0, rotate: -45 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 180, damping: 12 }}
              >
                <CheckCircle2 size={55} />
              </motion.div>

              <span className="av-step-label">RECOVERY COMPLETE</span>

              <motion.h2
                initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
                You're back,<span> {doneUser.displayName}.</span>
              </motion.h2>

              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
                A new passkey has been registered on this device. You are now signed in.
              </motion.p>

              <motion.div
                className="av-recover-tip"
                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}
              >
                <ShieldCheck size={15} />
                <span>
                  <strong>Important:</strong> Go to your Profile → Security to generate new recovery codes.
                  The code you just used is now consumed.
                </span>
              </motion.div>

              <motion.button
                className="av-primary"
                whileHover={{ scale: 1.025, y: -2 }} whileTap={{ scale: 0.97 }}
                onClick={() => navigate('/opportunities')}
              >
                Go to Avenza <ArrowRight size={19} />
              </motion.button>
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </AuthShell>
  );
}
