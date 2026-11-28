import { useEffect, useState } from 'react';

import {
  DEFAULT_COOKIE_PREFERENCES,
  readCookieConsent,
  saveCookieConsent
} from './cookieConsent';

import type {
  CookiePreferences
} from './cookieConsent.types';

import './CookieConsent.css';

export default function CookieConsent() {
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [customizing, setCustomizing] = useState(false);

  const [draft, setDraft] =
    useState<CookiePreferences>(DEFAULT_COOKIE_PREFERENCES);

  useEffect(() => {
    const existing = readCookieConsent();

    setDraft(existing?.preferences ?? DEFAULT_COOKIE_PREFERENCES);
    setVisible(!existing);
    setReady(true);

    // Allow other components (e.g. Profile page) to open settings
    // without a floating button that blocks mobile UI.
    function handleOpen() {
      setDraft(readCookieConsent()?.preferences ?? DEFAULT_COOKIE_PREFERENCES);
      setCustomizing(true);
      setVisible(true);
    }
    window.addEventListener('avenza:open-cookie-settings', handleOpen);
    return () => window.removeEventListener('avenza:open-cookie-settings', handleOpen);
  }, []);

  function save(preferences: CookiePreferences) {
    const saved = saveCookieConsent(preferences);

    setDraft(saved.preferences);
    setVisible(false);
    setCustomizing(false);
  }

  function acceptAll() {
    save({
      necessary: true,
      functional: true,
      analytics: true,
      marketing: true
    });
  }

  function rejectOptional() {
    save(DEFAULT_COOKIE_PREFERENCES);
  }

  function updatePreference(
    category: 'functional' | 'analytics' | 'marketing',
    enabled: boolean
  ) {
    setDraft(current => ({
      ...current,
      [category]: enabled
    }));
  }

  if (!ready) return null;

  if (!visible) {
    // After consent is given, render nothing — user can access cookie settings
    // from the Profile page. No floating button that blocks mobile UI.
    return null;
  }

  return (
    <div className="av-cookie-layer">
      <section
        className="av-cookie-panel"
        role={customizing ? 'dialog' : 'region'}
        aria-modal={customizing ? true : undefined}
        aria-labelledby="av-cookie-title"
      >
        <div className="av-cookie-header">
          <div className="av-cookie-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
              <path
                d="M15.5 3.8a3.2 3.2 0 0 0 4.7 4.7"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
              <circle cx="8" cy="10" r="1" fill="currentColor" />
              <circle cx="13" cy="15" r="1" fill="currentColor" />
              <circle cx="8" cy="16" r="1" fill="currentColor" />
            </svg>
          </div>

          <div>
            <span className="av-cookie-eyebrow">
              YOUR PRIVACY MATTERS
            </span>

            <h2 id="av-cookie-title">
              {customizing
                ? 'Your cookie preferences'
                : 'Your privacy, your choice.'}
            </h2>
          </div>
        </div>

        {!customizing ? (
          <>
            <p className="av-cookie-description">
              Avenza uses essential cookies to keep your account
              secure and the platform working. With your permission,
              we can also use optional cookies to improve your
              experience, understand platform usage and measure
              advertising.
            </p>

            <p className="av-cookie-note">
              You can accept everything, reject optional cookies,
              or choose exactly what you allow.
            </p>

            <div className="av-cookie-actions">
              <button
                type="button"
                className="av-cookie-button av-cookie-accept"
                onClick={acceptAll}
              >
                Accept all
              </button>

              <button
                type="button"
                className="av-cookie-button av-cookie-reject"
                onClick={rejectOptional}
              >
                Reject optional
              </button>

              <button
                type="button"
                className="av-cookie-customize"
                onClick={() => setCustomizing(true)}
              >
                Customize preferences
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="av-cookie-description">
              Choose which optional cookies Avenza may use.
              Necessary cookies are always active because they
              support essential security and account functions.
            </p>

            <div className="av-cookie-categories">
              <div className="av-cookie-category">
                <div>
                  <strong>Strictly necessary</strong>
                  <p>
                    Account authentication, security and essential
                    platform functions.
                  </p>
                </div>

                <span className="av-cookie-always">
                  Always on
                </span>
              </div>

              <label className="av-cookie-category">
                <div>
                  <strong>Functional</strong>
                  <p>
                    Remember your preferences and improve
                    your experience.
                  </p>
                </div>

                <input
                  type="checkbox"
                  checked={draft.functional}
                  onChange={event =>
                    updatePreference('functional', event.target.checked)
                  }
                />
              </label>

              <label className="av-cookie-category">
                <div>
                  <strong>Analytics</strong>
                  <p>
                    Help us understand how people use Avenza
                    and improve the platform.
                  </p>
                </div>

                <input
                  type="checkbox"
                  checked={draft.analytics}
                  onChange={event =>
                    updatePreference('analytics', event.target.checked)
                  }
                />
              </label>

              <label className="av-cookie-category">
                <div>
                  <strong>Marketing</strong>
                  <p>
                    Measure advertising and relevant promotional
                    campaigns.
                  </p>
                </div>

                <input
                  type="checkbox"
                  checked={draft.marketing}
                  onChange={event =>
                    updatePreference('marketing', event.target.checked)
                  }
                />
              </label>
            </div>

            <div className="av-cookie-actions">
              <button
                type="button"
                className="av-cookie-button av-cookie-accept"
                onClick={() => save(draft)}
              >
                Save my choices
              </button>

              <button
                type="button"
                className="av-cookie-button av-cookie-reject"
                onClick={rejectOptional}
              >
                Reject optional
              </button>

              <button
                type="button"
                className="av-cookie-customize"
                onClick={acceptAll}
              >
                Accept all
              </button>
            </div>
          </>
        )}

        <div className="av-cookie-footer">
          <span>
            Your choices can be changed anytime through Cookie settings.
          </span>
        </div>
      </section>
    </div>
  );
}
