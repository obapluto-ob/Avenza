import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, CheckCircle2, LoaderCircle,
  ShieldCheck, UserRound, AlertCircle, Trash2
} from 'lucide-react';

import AppShell from '../../../components/AppShell';
import '../../../styles/design-system.css';
import './SurveyProfile.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface SurveyProfileData {
  age: number;
  gender: 'male' | 'female';
  consented_at: string;
}

export default function SurveyProfile() {
  const navigate = useNavigate();

  const [age, setAge]       = useState('');
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [consent, setConsent] = useState(false);
  const [profile, setProfile] = useState<SurveyProfileData | null>(null);

  const [loading,    setLoading]    = useState(true);
  const [saving,     setSaving]     = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [saved,      setSaved]      = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [message, setMessage] = useState('');
  const [error,   setError]   = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res  = await fetch(`${API_URL}/survey-profile`, { credentials: 'include' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Unable to load profile.');
        if (!active) return;
        if (data.profile) {
          setProfile(data.profile);
          setAge(String(data.profile.age));
          setGender(data.profile.gender);
          setConsent(Boolean(data.profile.consented_at));
          setSaved(Boolean(data.profile.consented_at));
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load profile.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setMessage('');
    if (!age || Number(age) < 18 || Number(age) > 130) { setError('Enter a valid age (18–130).'); return; }
    if (!gender) { setError('Select your gender.'); return; }
    if (!consent) { setError('Consent is required to continue.'); return; }
    setSaving(true);
    try {
      const res  = await fetch(`${API_URL}/survey-profile`, {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ age: Number(age), gender, consent: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Unable to save profile.');
      setProfile(data.profile);
      setSaved(true);
      setMessage('Profile saved successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  async function withdrawConsent() {
    setError(''); setMessage(''); setWithdrawing(true);
    try {
      const res  = await fetch(`${API_URL}/survey-profile`, { method: 'DELETE', credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Unable to withdraw consent.');
      setProfile(null); setAge(''); setGender(''); setConsent(false); setSaved(false);
      setMessage('Profile deleted and consent withdrawn.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to withdraw consent.');
    } finally {
      setWithdrawing(false); setShowConfirm(false);
    }
  }

  if (loading) {
    return (
      <AppShell>
        <div className="sp-loading">
          <LoaderCircle size={24} className="av-spin" />
          <span>Loading your profile...</span>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="sp-page">
        <div className="sp-card av-card">
          {/* Header */}
          <div className="sp-header">
            <div className="sp-icon">
              <UserRound size={20} />
            </div>
            <div>
              <span className="av-eyebrow">Account setup</span>
              <h1 className="sp-title">Survey profile</h1>
              <p className="sp-subtitle">
                Set your profile so we can match you with relevant surveys.
                Your details are shared only with survey providers.
              </p>
            </div>
          </div>

          <div className="av-divider" />

          {/* Alerts */}
          {error && (
            <div className="av-alert av-alert-error" role="alert">
              <AlertCircle size={15} /> {error}
            </div>
          )}
          {message && (
            <div className="av-alert av-alert-success" role="status">
              <CheckCircle2 size={15} /> {message}
            </div>
          )}

          {/* Form */}
          <form onSubmit={saveProfile} className="sp-form">
            <div className="av-field">
              <label className="av-label" htmlFor="sp-age">Age</label>
              <input
                id="sp-age"
                className="av-input"
                type="number"
                min="18" max="130"
                placeholder="Your age"
                value={age}
                onChange={e => { setAge(e.target.value); setSaved(false); }}
                required
              />
              <span className="av-hint">Must be 18 or older to participate.</span>
            </div>

            <div className="av-field">
              <label className="av-label" htmlFor="sp-gender">Gender</label>
              <select
                id="sp-gender"
                className="av-select"
                value={gender}
                onChange={e => { setGender(e.target.value as 'male' | 'female' | ''); setSaved(false); }}
                required
              >
                <option value="">Select gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>

            {/* Consent block */}
            <div className="sp-consent">
              <div className="sp-consent-header">
                <ShieldCheck size={16} />
                <strong>Data sharing consent</strong>
              </div>
              <p>
                Avenza will share your age and gender with survey providers (MyPinio)
                to match you with relevant surveys. This data is used only for eligibility
                and matching — never sold.
              </p>
              <label className="sp-consent-check">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={e => { setConsent(e.target.checked); setSaved(false); }}
                />
                <span>I agree to share my age and gender with survey providers.</span>
              </label>
            </div>

            <button
              type="submit"
              className="av-btn av-btn-primary av-btn-full"
              disabled={saving}
            >
              {saving ? (
                <><LoaderCircle size={16} className="av-spin" /> Saving...</>
              ) : (
                <>Save profile <ArrowRight size={16} /></>
              )}
            </button>
          </form>

          {/* Success CTA */}
          {saved && (
            <div className="sp-success">
              <CheckCircle2 size={18} />
              <div>
                <strong>You're all set</strong>
                <p>Your profile is saved. Head to opportunities to start earning.</p>
              </div>
              <button
                className="av-btn av-btn-primary"
                onClick={() => navigate('/opportunities')}
              >
                Earn now <ArrowRight size={14} />
              </button>
            </div>
          )}

          {/* Withdraw consent */}
          {profile && (
            <>
              <div className="av-divider" />
              {!showConfirm ? (
                <button
                  className="av-btn av-btn-danger"
                  onClick={() => setShowConfirm(true)}
                  style={{ width: '100%' }}
                >
                  <Trash2 size={14} /> Withdraw consent &amp; delete profile
                </button>
              ) : (
                <div className="sp-confirm">
                  <p>This will delete your survey profile and withdraw consent. Are you sure?</p>
                  <div className="sp-confirm-actions">
                    <button className="av-btn av-btn-secondary" onClick={() => setShowConfirm(false)} disabled={withdrawing}>
                      Cancel
                    </button>
                    <button className="av-btn av-btn-danger" onClick={withdrawConsent} disabled={withdrawing}>
                      {withdrawing ? <><LoaderCircle size={14} className="av-spin" /> Deleting...</> : 'Yes, delete'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
