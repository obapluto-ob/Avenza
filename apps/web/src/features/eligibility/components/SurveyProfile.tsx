import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
  ShieldCheck,
  UserRound
} from 'lucide-react';

import './SurveyProfile.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface SurveyProfileData {
  age: number;
  gender: 'male' | 'female';
  consented_at: string;
}

export default function SurveyProfile() {
  const navigate = useNavigate();

  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [consent, setConsent] = useState(false);

  const [profile, setProfile] = useState<SurveyProfileData | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [saved, setSaved] = useState(false);

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const response = await fetch(`${API_URL}/survey-profile`, {
          credentials: 'include'
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || 'Unable to load your profile.');
        }

        if (!active) return;

        if (data.profile) {
          setProfile(data.profile);
          setAge(String(data.profile.age));
          setGender(data.profile.gender);
          setConsent(Boolean(data.profile.consented_at));
          setSaved(Boolean(data.profile.consented_at));
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load your survey profile.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, []);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError('');
    setMessage('');

    if (!age || Number(age) < 18 || Number(age) > 130) {
      setError('Please enter a valid age.');
      return;
    }

    if (!gender) {
      setError('Please select your gender.');
      return;
    }

    if (!consent) {
      setError('Please provide consent before continuing.');
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(`${API_URL}/survey-profile`, {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          age: Number(age),
          gender,
          consent: true
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to save your profile.');
      }

      setProfile(data.profile);
      setSaved(true);
      setMessage('Your survey profile has been saved successfully.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong while saving your profile.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function withdrawConsent() {
    const confirmed = window.confirm(
      'Withdraw survey consent and delete your survey profile?'
    );

    if (!confirmed) return;

    setError('');
    setMessage('');
    setWithdrawing(true);

    try {
      const response = await fetch(`${API_URL}/survey-profile`, {
        method: 'DELETE',
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to withdraw consent.');
      }

      setProfile(null);
      setAge('');
      setGender('');
      setConsent(false);
      setSaved(false);

      setMessage('Your survey profile was deleted and consent withdrawn.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to withdraw consent.'
      );
    } finally {
      setWithdrawing(false);
    }
  }

  if (loading) {
    return (
      <main className="survey-profile-page">
        <div className="survey-profile">
          <LoaderCircle className="av-spinner" size={30} />
          <p>Preparing your survey profile...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="survey-profile-page">
      <section className="survey-profile">

        <header>
          <div className="survey-profile-icon">
            <UserRound size={25} />
          </div>

          <span className="survey-profile-step">
            YOUR AVENZA ACCOUNT
          </span>

          <h1>Let's personalize your experience.</h1>

          <p>
            Complete your survey profile so we can help match you
            with relevant earning opportunities.
          </p>
        </header>

        {error && (
          <div className="survey-profile-error" role="alert">
            {error}
          </div>
        )}

        {message && (
          <div className="survey-profile-message" role="status">
            {message}
          </div>
        )}

        <form onSubmit={saveProfile}>
          <label htmlFor="survey-age">
            Your age
          </label>

          <input
            id="survey-age"
            type="number"
            min="18"
            max="130"
            placeholder="Enter your age"
            value={age}
            onChange={(event) => {
              setAge(event.target.value);
              setSaved(false);
            }}
            required
          />

          <label htmlFor="survey-gender">
            Gender
          </label>

          <select
            id="survey-gender"
            value={gender}
            onChange={(event) => {
              setGender(event.target.value as 'male' | 'female' | '');
              setSaved(false);
            }}
            required
          >
            <option value="">Select gender</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>

          <div className="survey-consent">
            <ShieldCheck size={23} />

            <h3>Your information and privacy</h3>

            <p>
              Avenza will share your age and gender with MyPinio
              to help match you with surveys. These details may
              be used for survey eligibility and matching.
            </p>

            <label>
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => {
                  setConsent(event.target.checked);
                  setSaved(false);
                }}
              />

              <span>
                I understand and agree to share these details
                with MyPinio for survey matching.
              </span>
            </label>
          </div>

          <button type="submit" disabled={saving}>
            {saving ? (
              <>
                <LoaderCircle size={18} className="av-spinner" />
                Saving your profile...
              </>
            ) : (
              <>
                Save survey profile
                <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>

        {saved && (
          <div className="survey-profile-success">
            <CheckCircle2 size={22} />

            <div>
              <strong>You're all set!</strong>
              <p>Your survey profile and consent have been saved.</p>
            </div>

            <button
              type="button"
              onClick={() => navigate('/opportunities')}
            >
              Continue to opportunities
              <ArrowRight size={18} />
            </button>
          </div>
        )}

        {profile && (
          <button
            type="button"
            onClick={withdrawConsent}
            disabled={withdrawing}
          >
            {withdrawing
              ? 'Withdrawing consent...'
              : 'Withdraw consent and delete profile'}
          </button>
        )}

        <footer className="survey-profile-footer">
          <ShieldCheck size={15} />
          Your information is handled securely by Avenza.
        </footer>

      </section>
    </main>
  );
}