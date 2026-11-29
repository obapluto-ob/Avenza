import { useState } from 'react';

import CookieConsent from './components/cookie-consent/CookieConsent';
import { CookieSettingsProvider } from './components/cookie-consent/CookieSettingsContext';

import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate
} from 'react-router-dom';

import {
  startRegistration,
  startAuthentication,
  browserSupportsWebAuthn
} from '@simplewebauthn/browser';

import {
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Sparkles,
  Fingerprint,
  CheckCircle2,
  Zap,
  Gift,
  Star,
  LockKeyhole,
  LoaderCircle
} from 'lucide-react';

import { motion, AnimatePresence } from 'motion/react';

import './App.css';

import SurveyProfile from './features/eligibility/components/SurveyProfile';

import RequireAuth from './features/auth/components/RequireAuth';

import Opportunities from './features/opportunities/Opportunities';
import OfferwallPage from './features/offerwall/OfferwallPage';

import WalletPage from './wallet/WalletPage';
import ProfilePage from './profile/ProfilePage';
import RecoverPage from './features/auth/components/RecoverPage';
import AdminDashboardPage from './pages/admin/AdminDashboardPage';

const API_URL = import.meta.env.VITE_API_URL || '/api';

type Account = {
  id: string;
  username: string;
  displayName: string;
};

type RegistrationState = {
  pendingId: string;
  options: Parameters<typeof startRegistration>[0]['optionsJSON'];
};

type AuthenticationState = {
  challengeId: string;
  options: Parameters<typeof startAuthentication>[0]['optionsJSON'];
};

const pageVariants = {
  initial: {
    opacity: 0,
    x: 35,
    filter: 'blur(8px)',
    scale: 0.98
  },
  animate: {
    opacity: 1,
    x: 0,
    filter: 'blur(0px)',
    scale: 1
  },
  exit: {
    opacity: 0,
    x: -25,
    filter: 'blur(6px)',
    scale: 0.98
  }
};

function Brand() {
  return (
    <motion.div
      initial={{ opacity: 0, y: -15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: 'easeOut' }}
    >
      <Link to="/register" className="av-brand">
        <motion.img
          src="/favicon.svg"
          alt=""
          whileHover={{ rotate: 12, scale: 1.12 }}
          transition={{ type: 'spring', stiffness: 300 }}
        />

        <span>
          avenza<span>.</span>
        </span>
      </Link>
    </motion.div>
  );
}

function FloatingDecorations() {
  return (
    <div className="av-decoration" aria-hidden="true">
      <motion.div
        className="av-orb av-orb-one"
        animate={{
          y: [0, -25, 0],
          x: [0, 12, 0],
          scale: [1, 1.08, 1]
        }}
        transition={{
          duration: 9,
          repeat: Infinity,
          ease: 'easeInOut'
        }}
      />

      <motion.div
        className="av-orb av-orb-two"
        animate={{
          y: [0, 30, 0],
          x: [0, -15, 0]
        }}
        transition={{
          duration: 11,
          repeat: Infinity,
          ease: 'easeInOut'
        }}
      />

      <motion.div
        className="av-orb av-orb-three"
        animate={{
          scale: [1, 1.2, 1],
          opacity: [0.35, 0.7, 0.35]
        }}
        transition={{
          duration: 7,
          repeat: Infinity,
          ease: 'easeInOut'
        }}
      />

      <motion.div
        className="av-floating-card av-card-one"
        animate={{ y: [0, -12, 0], rotate: [-2, 1, -2] }}
        transition={{
          duration: 5,
          repeat: Infinity,
          ease: 'easeInOut'
        }}
      >
        <Zap size={19} />
        <span>New opportunities</span>
      </motion.div>

      <motion.div
        className="av-floating-card av-card-two"
        animate={{ y: [0, 14, 0], rotate: [2, -1, 2] }}
        transition={{
          duration: 6,
          repeat: Infinity,
          ease: 'easeInOut'
        }}
      >
        <Gift size={19} />
        <span>Rewards await</span>
      </motion.div>

      <motion.div
        className="av-floating-card av-card-three"
        animate={{ y: [0, -10, 0], rotate: [-1, 2, -1] }}
        transition={{
          duration: 7,
          repeat: Infinity,
          ease: 'easeInOut'
        }}
      >
        <Star size={18} />
        <span>Your potential matters</span>
      </motion.div>
    </div>
  );
}

function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="av-page">
      <section className="av-showcase">
        <Brand />

        <FloatingDecorations />

        <div className="av-showcase-content">
          <motion.div
            className="av-pill"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            <motion.span
              className="av-live-dot"
              animate={{
                scale: [1, 1.5, 1],
                opacity: [1, 0.5, 1]
              }}
              transition={{
                duration: 2,
                repeat: Infinity
              }}
            />

            OPPORTUNITY STARTS HERE
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 35 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.8,
              delay: 0.2,
              ease: 'easeOut'
            }}
          >
            Your time.
            <br />
            Your skills.
            <br />
            <span>Your value.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.4 }}
          >
            Discover digital opportunities, complete meaningful tasks
            and get rewarded for your contribution.
          </motion.p>

          <motion.div
            className="av-trust-card"
            initial={{ opacity: 0, y: 25 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, duration: 0.7 }}
            whileHover={{ y: -5, scale: 1.015 }}
          >
            <div className="av-trust-icon">
              <ShieldCheck size={24} />
            </div>

            <div>
              <strong>Built with trust in mind</strong>
              <span>Transparent opportunities. Secure accounts.</span>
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
          <span>Designed for opportunity.</span>
          <span>Available worldwide</span>
        </motion.div>
      </section>

      <section className="av-main">
        <div className="av-mobile-brand">
          <Brand />
        </div>

        {children}

        <footer className="av-footer">
          <span>© 2026 Avenza</span>

          <span>
            <ShieldCheck size={15} /> Secure account access
          </span>
        </footer>
      </section>
    </main>
  );
}

function Progress({ step }: { step: number }) {
  const labels = ['Welcome', 'Identity', 'Security', 'Complete'];

  return (
    <motion.div
      className="av-progress"
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="av-progress-track">
        <motion.div
          className="av-progress-fill"
          animate={{
            width: `${((step - 1) / 3) * 100}%`
          }}
          transition={{
            duration: 0.6,
            ease: 'easeInOut'
          }}
        />
      </div>

      <div className="av-progress-labels">
        {labels.map((label, index) => (
          <motion.span
            key={label}
            className={index + 1 <= step ? 'active' : ''}
            animate={{
              opacity: index + 1 <= step ? 1 : 0.45,
              y: index + 1 === step ? -2 : 0
            }}
            transition={{ duration: 0.3 }}
          >
            {label}
          </motion.span>
        ))}
      </div>
    </motion.div>
  );
}

function WelcomeStep({ onContinue }: { onContinue: () => void }) {
  return (
    <motion.div
      className="av-step av-enter"
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ duration: 0.45, ease: 'easeOut' }}
    >
      <div className="av-heading">
        <span className="av-step-label">
          A BETTER WAY TO GET STARTED
        </span>

        <h2>
          Your next opportunity
          <span> starts here.</span>
        </h2>

        <p>
          Create your Avenza account and open the door to new possibilities.
        </p>
      </div>

      <motion.div
        className="av-welcome-art"
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.7, delay: 0.15 }}
      >
        <motion.div
          className="av-art-circle"
          animate={{
            rotate: [0, 8, -8, 0],
            scale: [1, 1.05, 1]
          }}
          transition={{
            duration: 7,
            repeat: Infinity,
            ease: 'easeInOut'
          }}
        >
          <Sparkles size={44} />
        </motion.div>

        <motion.div
          className="av-art-label av-art-label-one"
          animate={{ y: [0, -8, 0] }}
          transition={{ duration: 4, repeat: Infinity }}
        >
          <Zap size={17} /> Discover opportunities
        </motion.div>

        <motion.div
          className="av-art-label av-art-label-two"
          animate={{ y: [0, 8, 0] }}
          transition={{ duration: 5, repeat: Infinity }}
        >
          <Gift size={17} /> Get rewarded
        </motion.div>

        <motion.div
          className="av-art-label av-art-label-three"
          animate={{ y: [0, -7, 0] }}
          transition={{ duration: 4.5, repeat: Infinity }}
        >
          <Star size={17} /> Grow your value
        </motion.div>
      </motion.div>

      <div className="av-benefits">
        {[
          'Discover meaningful opportunities',
          'One secure account for your journey',
          'Passwordless sign-in with passkeys'
        ].map((benefit, index) => (
          <motion.div
            key={benefit}
            initial={{ opacity: 0, x: -15 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2 + index * 0.12 }}
          >
            <CheckCircle2 size={18} />
            <span>{benefit}</span>
          </motion.div>
        ))}
      </div>

      <motion.button
        className="av-primary"
        onClick={onContinue}
        whileHover={{ scale: 1.025, y: -2 }}
        whileTap={{ scale: 0.97 }}
      >
        Get started <ArrowRight size={19} />
      </motion.button>

      <p className="av-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </motion.div>
  );
}

function IdentityStep({
  onContinue,
  onBack,
  username,
  setUsername,
  displayName,
  setDisplayName,
  error
}: {
  onContinue: () => void;
  onBack: () => void;
  username: string;
  setUsername: (value: string) => void;
  displayName: string;
  setDisplayName: (value: string) => void;
  error: string;
}) {
  const usernameValid = /^[a-z0-9_]{3,24}$/.test(username);

  return (
    <motion.div
      className="av-step av-enter"
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ duration: 0.45, ease: 'easeOut' }}
    >
      <motion.button
        className="av-back"
        onClick={onBack}
        whileHover={{ x: -4 }}
        whileTap={{ scale: 0.95 }}
      >
        <ArrowLeft size={17} /> Back
      </motion.button>

      <div className="av-heading">
        <span className="av-step-label">
          STEP 01 · YOUR IDENTITY
        </span>

        <h2>
          Let's get to
          <span> know you.</span>
        </h2>

        <p>
          Choose how people will recognise you on Avenza.
        </p>
      </div>

      <motion.div
        className="av-form"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
      >
        <label>
          Display name

          <input
            type="text"
            placeholder="e.g. Alex Morgan"
            value={displayName}
            maxLength={60}
            onChange={(event) => setDisplayName(event.target.value)}
          />

          <small>Your name as it appears on Avenza.</small>
        </label>

        <label>
          Username

          <div className="av-username-input">
            <span>@</span>

            <input
              type="text"
              placeholder="choose_username"
              value={username}
              maxLength={24}
              onChange={(event) =>
                setUsername(
                  event.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9_]/g, '')
                )
              }
            />
          </div>

          <small>
            3–24 characters. Lowercase letters, numbers and underscores.
          </small>

          <AnimatePresence mode="wait">
            {username.length > 0 && (
              <motion.div
                key={usernameValid ? 'valid' : 'invalid'}
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                className={
                  usernameValid
                    ? 'av-field-valid'
                    : 'av-field-error'
                }
              >
                {usernameValid
                  ? 'Username format looks good.'
                  : 'Username must contain 3–24 valid characters.'}
              </motion.div>
            )}
          </AnimatePresence>
        </label>

        <AnimatePresence>
          {error && (
            <motion.div
              className="av-error"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          className="av-primary"
          disabled={!usernameValid || !displayName.trim()}
          onClick={onContinue}
          whileHover={{ scale: 1.02, y: -2 }}
          whileTap={{ scale: 0.97 }}
        >
          Continue <ArrowRight size={19} />
        </motion.button>
      </motion.div>
    </motion.div>
  );
}

function PasskeyStep({
  onBack,
  onRegister,
  loading,
  error
}: {
  onBack: () => void;
  onRegister: () => void;
  loading: boolean;
  error: string;
}) {
  return (
    <motion.div
      className="av-step av-enter"
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ duration: 0.45, ease: 'easeOut' }}
    >
      <motion.button
        className="av-back"
        onClick={onBack}
        disabled={loading}
        whileHover={{ x: -4 }}
        whileTap={{ scale: 0.95 }}
      >
        <ArrowLeft size={17} /> Back
      </motion.button>

      <div className="av-heading">
        <span className="av-step-label">
          STEP 02 · ACCOUNT SECURITY
        </span>

        <h2>
          Your account.
          <span> Your security.</span>
        </h2>

        <p>
          Create a passkey to protect your Avenza account.
          No password to remember.
        </p>
      </div>

      <motion.div
        className="av-passkey-visual"
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.6 }}
      >
        <motion.div
          className="av-passkey-ring av-ring-one"
          animate={{ rotate: 360 }}
          transition={{
            duration: 24,
            repeat: Infinity,
            ease: 'linear'
          }}
        />

        <motion.div
          className="av-passkey-ring av-ring-two"
          animate={{ rotate: -360 }}
          transition={{
            duration: 18,
            repeat: Infinity,
            ease: 'linear'
          }}
        />

        <motion.div
          className="av-passkey-icon"
          animate={{
            scale: [1, 1.06, 1],
            boxShadow: [
              '0 0 15px rgba(16,185,129,0.1)',
              '0 0 35px rgba(16,185,129,0.3)',
              '0 0 15px rgba(16,185,129,0.1)'
            ]
          }}
          transition={{
            duration: 3,
            repeat: Infinity
          }}
        >
          <Fingerprint size={65} strokeWidth={1.5} />
        </motion.div>

        <motion.div
          className="av-secure-badge"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
        >
          <ShieldCheck size={18} />
          Secure authentication
        </motion.div>
      </motion.div>

      <div className="av-security-info">
        <motion.div
          initial={{ opacity: 0, x: -15 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.15 }}
        >
          <LockKeyhole size={20} />

          <span>
            <strong>Protected by your device</strong>
            <small>
              Use biometrics, PIN or your device's security method.
            </small>
          </span>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: -15 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.3 }}
        >
          <ShieldCheck size={20} />

          <span>
            <strong>No password required</strong>
            <small>
              Your passkey is designed to resist phishing.
            </small>
          </span>
        </motion.div>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            className="av-error"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        className="av-primary"
        onClick={onRegister}
        disabled={loading}
        whileHover={!loading ? { scale: 1.02, y: -2 } : {}}
        whileTap={!loading ? { scale: 0.97 } : {}}
      >
        {loading ? (
          <>
            <LoaderCircle className="av-spinner" size={19} />
            Creating your passkey...
          </>
        ) : (
          <>
            Create my passkey <ArrowRight size={19} />
          </>
        )}
      </motion.button>

      <p className="av-encryption-note">
        <ShieldCheck size={15} />
        Your private passkey never leaves your authenticator.
      </p>
    </motion.div>
  );
}

function SuccessStep({
  account,
  recoveryCodes,
  onContinue
}: {
  account: Account;
  recoveryCodes: string[];
  onContinue: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  // Verification: pick 2 random indices to ask the user to confirm
  const [verifyIndices] = useState<[number, number]>(() => {
    const a = Math.floor(Math.random() * 8);
    let b = Math.floor(Math.random() * 7);
    if (b >= a) b++;
    return [a, b];
  });
  const [verifyInputs, setVerifyInputs] = useState(['', '']);
  const [verifyError, setVerifyError] = useState('');
  const [verified, setVerified] = useState(false);

  function copyAll() {
    navigator.clipboard.writeText(recoveryCodes.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }).catch(() => {});
  }

  function downloadCodes() {
    const text = [
      'Avenza Recovery Codes',
      '======================',
      'Keep these codes safe. Each can only be used once.',
      '',
      ...recoveryCodes.map((c, i) => `${i + 1}. ${c}`),
      '',
      `Generated: ${new Date().toISOString()}`,
      'Account: @' + account.username,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'avenza-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
    setDownloaded(true);
  }

  function handleVerify() {
    setVerifyError('');
    const normalize = (s: string) => s.replace(/[-\s]/g, '').toUpperCase();
    const ok0 = normalize(verifyInputs[0]) === normalize(recoveryCodes[verifyIndices[0]]);
    const ok1 = normalize(verifyInputs[1]) === normalize(recoveryCodes[verifyIndices[1]]);
    if (ok0 && ok1) {
      setVerified(true);
    } else {
      setVerifyError('One or both codes are incorrect. Check your saved codes and try again.');
    }
  }

  const hasSaved = copied || downloaded;

  return (
    <motion.div
      className="av-step av-enter av-success"
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ duration: 0.5, ease: 'easeOut' }}
    >
      <motion.div
        className="av-success-icon"
        initial={{ scale: 0, rotate: -45 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 180, damping: 12 }}
      >
        <CheckCircle2 size={55} />
      </motion.div>

      <motion.span className="av-step-label"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
        ACCOUNT SUCCESSFULLY CREATED
      </motion.span>

      <motion.h2
        initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
        You're officially<span> part of Avenza!</span>
      </motion.h2>

      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
        Welcome aboard, {account.displayName}. Your journey starts now.
      </motion.p>

      {recoveryCodes.length > 0 && (
        <motion.div
          className="av-recovery-codes"
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}
        >
          <div className="av-recovery-codes-header">
            <ShieldCheck size={16} />
            <strong>Save your recovery codes — shown once only</strong>
          </div>
          <p className="av-recovery-codes-desc">
            If you lose your passkey, these codes let you recover your account.
            Each code can only be used once. <strong>They will not be shown again.</strong>
          </p>
          <div className="av-recovery-codes-grid">
            {recoveryCodes.map(code => (
              <code key={code} className="av-recovery-code">{code}</code>
            ))}
          </div>
          <div className="av-recovery-actions">
            <button className="av-recovery-copy" onClick={downloadCodes}>
              {downloaded ? <><CheckCircle2 size={14} /> Downloaded</> : '⬇ Download as .txt'}
            </button>
            <button className="av-recovery-copy" onClick={copyAll}>
              {copied ? <><CheckCircle2 size={14} /> Copied!</> : 'Copy all codes'}
            </button>
          </div>

          {/* Verification gate */}
          {!verified ? (
            <div className="av-recovery-verify">
              <p className="av-recovery-verify-title">
                <ShieldCheck size={13} />
                Confirm you've saved them — enter codes #{verifyIndices[0] + 1} and #{verifyIndices[1] + 1}:
              </p>
              <div className="av-recovery-verify-inputs">
                <input
                  type="text"
                  placeholder={`Code #${verifyIndices[0] + 1}`}
                  value={verifyInputs[0]}
                  maxLength={20}
                  style={{ fontFamily: 'monospace', letterSpacing: '1px' }}
                  onChange={e => setVerifyInputs([e.target.value.toUpperCase(), verifyInputs[1]])}
                />
                <input
                  type="text"
                  placeholder={`Code #${verifyIndices[1] + 1}`}
                  value={verifyInputs[1]}
                  maxLength={20}
                  style={{ fontFamily: 'monospace', letterSpacing: '1px' }}
                  onChange={e => setVerifyInputs([verifyInputs[0], e.target.value.toUpperCase()])}
                />
              </div>
              {verifyError && (
                <p className="av-recovery-verify-error">{verifyError}</p>
              )}
              <button
                className="av-recovery-copy av-recovery-verify-btn"
                onClick={handleVerify}
                disabled={!verifyInputs[0].trim() || !verifyInputs[1].trim()}
              >
                Verify I've saved them
              </button>
              {!hasSaved && (
                <p className="av-recovery-verify-hint">
                  Download or copy your codes first, then verify.
                </p>
              )}
            </div>
          ) : (
            <div className="av-recovery-verified">
              <CheckCircle2 size={14} /> Codes verified — you're good to go!
            </div>
          )}
        </motion.div>
      )}

      <motion.div
        className="av-account-card"
        initial={{ opacity: 0, y: 25, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.35, duration: 0.6 }}
        whileHover={{ y: -5, scale: 1.015 }}
      >
        <span>YOUR AVENZA IDENTITY</span>
        <motion.div
          className="av-account-avatar"
          initial={{ scale: 0 }} animate={{ scale: 1 }}
          transition={{ delay: 0.6, type: 'spring', stiffness: 200 }}
        >
          {account.displayName.charAt(0).toUpperCase()}
        </motion.div>
        <strong>{account.displayName}</strong>
        <small>@{account.username}</small>
        <div className="av-account-verified">
          <CheckCircle2 size={16} /> Passkey registered
        </div>
      </motion.div>

      <motion.button
        className="av-primary"
        whileHover={{ scale: 1.025, y: -2 }}
        whileTap={{ scale: 0.97 }}
        onClick={onContinue}
        disabled={recoveryCodes.length > 0 && !verified}
        title={recoveryCodes.length > 0 && !verified ? 'Verify your recovery codes first' : undefined}
      >
        Continue to Avenza <ArrowRight size={19} />
      </motion.button>

      {recoveryCodes.length > 0 && !verified && (
        <p className="av-success-note" style={{ color: '#f59e0b' }}>
          ⚠ Verify your recovery codes above to continue.
        </p>
      )}
      {verified && (
        <p className="av-success-note">
          Your account was successfully created and secured.
        </p>
      )}
    </motion.div>
  );
}

function Register() {
  const navigate = useNavigate();

  const [step, setStep] = useState(1);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [account, setAccount] = useState<Account | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  async function registerAccount() {
    setError('');

    if (!browserSupportsWebAuthn()) {
      setError(
        'Your browser does not support passkeys. Please use an updated browser.'
      );
      return;
    }

    setLoading(true);

    try {
      const optionsResponse = await fetch(
        `${API_URL}/auth/register/options`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            username,
            displayName: displayName.trim()
          })
        }
      );

      const registration = await optionsResponse.json();

      if (!optionsResponse.ok || !registration.success) {
        throw new Error(
          registration.message || 'Unable to start registration.'
        );
      }

      const registrationState: RegistrationState = {
        pendingId: registration.pendingId,
        options: registration.options
      };

      const credential = await startRegistration({
        optionsJSON: registrationState.options
      });

      const verifyResponse = await fetch(
        `${API_URL}/auth/register/verify`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            pendingId: registrationState.pendingId,
            response: credential
          })
        }
      );

      const result = await verifyResponse.json();

      if (!verifyResponse.ok || !result.success) {
        throw new Error(
          result.message || 'Passkey verification failed.'
        );
      }

      setAccount(result.user);
      setStep(4);
      // Store recovery codes in state to show them on the success screen.
      if (result.recoveryCodes) {
        setRecoveryCodes(result.recoveryCodes as string[]);
      }

    } catch (err) {
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          setError(
            'Passkey creation was cancelled or not completed. You can try again.'
          );
        } else {
          setError(err.message);
        }
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout>
      <motion.div
        className="av-auth-container"
        layout
        transition={{ duration: 0.35 }}
      >
        <Progress step={step} />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            variants={pageVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={{
              duration: 0.4,
              ease: 'easeInOut'
            }}
          >
            {step === 1 && (
              <WelcomeStep
                onContinue={() => setStep(2)}
              />
            )}

            {step === 2 && (
              <IdentityStep
                username={username}
                setUsername={setUsername}
                displayName={displayName}
                setDisplayName={setDisplayName}
                error={error}
                onBack={() => {
                  setError('');
                  setStep(1);
                }}
                onContinue={() => {
                  setError('');
                  setStep(3);
                }}
              />
            )}

            {step === 3 && (
              <PasskeyStep
                loading={loading}
                error={error}
                onBack={() => {
                  setError('');
                  setStep(2);
                }}
                onRegister={registerAccount}
              />
            )}

            {step === 4 && account && (
              <SuccessStep
                account={account}
                recoveryCodes={recoveryCodes}
                onContinue={() => navigate('/survey-profile')}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </AuthLayout>
  );
}

function Login() {
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [account, setAccount] = useState<Account | null>(null);

  async function loginAccount() {
    setError('');

    const normalizedUsername = username.trim().toLowerCase();

    if (!/^[a-z0-9_]{3,24}$/.test(normalizedUsername)) {
      setError('Enter a valid Avenza username.');
      return;
    }

    if (!browserSupportsWebAuthn()) {
      setError(
        'Passkeys require a secure connection. You can use this feature after Avenza is deployed over HTTPS.'
      );
      return;
    }

    setLoading(true);

    try {
      const optionsResponse = await fetch(
        `${API_URL}/auth/login/options`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            username: normalizedUsername
          })
        }
      );

      const optionsResult = await optionsResponse.json();

      if (!optionsResponse.ok || !optionsResult.success) {
        throw new Error(
          optionsResult.message || 'Unable to start sign-in.'
        );
      }

      const authenticationState: AuthenticationState = {
        challengeId: optionsResult.challengeId,
        options: optionsResult.options
      };

      const credential = await startAuthentication({
        optionsJSON: authenticationState.options
      });

      const verifyResponse = await fetch(
        `${API_URL}/auth/login/verify`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            challengeId: authenticationState.challengeId,
            response: credential
          })
        }
      );

      const result = await verifyResponse.json();

      if (!verifyResponse.ok || !result.success) {
        throw new Error(
          result.message || 'Passkey authentication failed.'
        );
      }

      setAccount(result.user);

      // If the user already has a survey profile, go straight to opportunities.
      if (result.user?.hasSurveyProfile) {
        navigate('/opportunities');
      } else {
        navigate('/survey-profile');
      }

    } catch (err) {
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          setError(
            'Passkey sign-in was cancelled or not completed. Please try again.'
          );
        } else {
          setError(err.message);
        }
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout>
      <motion.div
        className="av-auth-container av-login-placeholder"
        variants={pageVariants}
        initial="initial"
        animate="animate"
        transition={{ duration: 0.5 }}
      >
        {!account ? (
          <>
            <span className="av-step-label">WELCOME BACK</span>

            <div className="av-heading">
              <h2>
                Good to
                <span> have you back.</span>
              </h2>

              <p>
                Sign in securely using the passkey saved on your device.
              </p>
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
                    autoComplete="username webauthn"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={loading}
                    onChange={(event) =>
                      setUsername(
                        event.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9_]/g, '')
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !loading) {
                        loginAccount();
                      }
                    }}
                  />
                </div>

                <small>
                  Enter the username you used when creating your account.
                </small>
              </label>

              <AnimatePresence>
                {error && (
                  <motion.div
                    className="av-error"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                  >
                    {error}
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                className="av-primary"
                disabled={
                  loading ||
                  !/^[a-z0-9_]{3,24}$/.test(username)
                }
                onClick={loginAccount}
                whileHover={{ scale: 1.025, y: -2 }}
                whileTap={{ scale: 0.97 }}
              >
                {loading ? (
                  <>
                    <LoaderCircle size={19} className="av-spinner" />
                    Signing in...
                  </>
                ) : (
                  <>
                    <Fingerprint size={19} />
                    Continue with passkey
                    <ArrowRight size={19} />
                  </>
                )}
              </motion.button>
            </div>

            <p className="av-switch">
              New to Avenza? <Link to="/register">Create an account</Link>
            </p>
            <p className="av-switch" style={{ marginTop: 4 }}>
              Lost your passkey? <Link to="/recover">Recover account</Link>
            </p>
          </>
        ) : (
          <>
            <span className="av-step-label">AUTHENTICATION COMPLETE</span>

            <div className="av-account-avatar">
              {account.displayName.charAt(0).toUpperCase()}
            </div>

            <h2>Welcome back.</h2>

            <strong>{account.displayName}</strong>
            <small>@{account.username}</small>

            <div className="av-account-verified">
              <CheckCircle2 size={16} />
              Passkey verified · Signed in
            </div>

            <p>
              Your Avenza session has been created successfully.
            </p>
          </>
        )}
      </motion.div>
    </AuthLayout>
  );
}

function AppRoutes() {
  return (
    <Routes>
      {/* Default route */}
      <Route
        path="/"
        element={<Navigate to="/register" replace />}
      />

      {/* Public authentication routes */}
      <Route
        path="/register"
        element={<Register />}
      />

      <Route
        path="/login"
        element={<Login />}
      />

      <Route
        path="/recover"
        element={<RecoverPage />}
      />
      {/* Protected application routes */}
      <Route
        path="/survey-profile"
        element={
          <RequireAuth>
            <SurveyProfile />
          </RequireAuth>
        }
      />
      <Route
        path="/offerwall"
        element={
          <RequireAuth>
            <OfferwallPage />
          </RequireAuth>
        }
      />
      <Route
  path="/opportunities"
  element={
    <RequireAuth>
      <Opportunities />
    </RequireAuth>
  }
/>

      <Route
        path="/wallet"
        element={
          <RequireAuth>
            <WalletPage />
          </RequireAuth>
        }
      />

      <Route
        path="/profile"
        element={
          <RequireAuth>
            <ProfilePage />
          </RequireAuth>
        }
      />

      <Route
        path="/admin/offerwall"
        element={
          <RequireAuth>
            <AdminDashboardPage />
          </RequireAuth>
        }
      />

      {/* Unknown routes */}
      <Route
        path="*"
        element={<Navigate to="/register" replace />}
      />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <CookieSettingsProvider>
        <AppRoutes />
        <CookieConsent />
      </CookieSettingsProvider>
    </BrowserRouter>
  );
}