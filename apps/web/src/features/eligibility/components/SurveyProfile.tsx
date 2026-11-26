import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface SurveyProfileData {
  age: number;
  gender: 'male' | 'female';
  consented_at: string;
}

export default function SurveyProfile() {
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [consent, setConsent] = useState(false);
  const [profile, setProfile] = useState<SurveyProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function loadProfile() {
    try {
      const response = await fetch(`${API_URL}/survey-profile`, {
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load profile.');
      }

      if (data.profile) {
        setProfile(data.profile);
        setAge(String(data.profile.age));
        setGender(data.profile.gender);
        setConsent(Boolean(data.profile.consented_at));
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Something went wrong.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setMessage('');

    if (!consent) {
      setMessage('You must provide consent before continuing.');
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(`${API_URL}/survey-profile`, {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          age: Number(age),
          gender,
          consent: true
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to save profile.');
      }

      setProfile(data.profile);
      setMessage('Your survey profile has been saved.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Something went wrong.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function withdrawConsent() {
    if (!window.confirm(
      'Withdraw survey consent and delete your survey profile?'
    )) return;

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
      setMessage('Your survey profile was deleted and consent withdrawn.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Something went wrong.'
      );
    }
  }

  if (loading) {
    return <div className="survey-profile">Loading survey profile...</div>;
  }

  return (
    <section className="survey-profile">
      <header>
        <h1>Survey profile</h1>
        <p>
          Your details help match you with relevant survey opportunities.
        </p>
      </header>

      {message && <div role="status">{message}</div>}

      <form onSubmit={saveProfile}>
        <label htmlFor="survey-age">Your age</label>
        <input
          id="survey-age"
          type="number"
          min="18"
          max="130"
          value={age}
          onChange={(event) => setAge(event.target.value)}
          required
        />

        <label htmlFor="survey-gender">Gender</label>
        <select
          id="survey-gender"
          value={gender}
          onChange={(event) =>
            setGender(event.target.value as 'male' | 'female' | '')
          }
          required
        >
          <option value="">Select gender</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
        </select>

        <div className="survey-consent">
          <h3>Data sharing and consent</h3>
          <p>
            Avenza will share your age and gender with MyPinio to help match
            you with surveys. MyPinio may use these details for survey
            eligibility and matching.
          </p>

          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            I understand and agree to share these details with MyPinio
            for survey matching.
          </label>
        </div>

        <button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save survey profile'}
        </button>
      </form>

      {profile && (
        <button type="button" onClick={withdrawConsent}>
          Withdraw consent and delete profile
        </button>
      )}
    </section>
  );
}