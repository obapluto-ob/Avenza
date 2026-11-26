import type {
  CookieConsentRecord,
  CookiePreferences,
  OptionalCookieCategory
} from './cookieConsent.types';

export const COOKIE_CONSENT_VERSION = 1;
export const COOKIE_CONSENT_STORAGE_KEY = 'avenza_cookie_consent';

export const DEFAULT_COOKIE_PREFERENCES: CookiePreferences = {
  necessary: true,
  functional: false,
  analytics: false,
  marketing: false
};

export function readCookieConsent(): CookieConsentRecord | null {
  try {
    const stored = localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);

    if (!stored) return null;

    const parsed = JSON.parse(stored) as CookieConsentRecord;

    if (
      parsed.version !== COOKIE_CONSENT_VERSION ||
      !parsed.preferences ||
      typeof parsed.preferences.functional !== 'boolean' ||
      typeof parsed.preferences.analytics !== 'boolean' ||
      typeof parsed.preferences.marketing !== 'boolean'
    ) {
      return null;
    }

    return {
      ...parsed,
      preferences: {
        necessary: true,
        functional: parsed.preferences.functional,
        analytics: parsed.preferences.analytics,
        marketing: parsed.preferences.marketing
      }
    };
  } catch {
    return null;
  }
}

export function saveCookieConsent(
  preferences: CookiePreferences
): CookieConsentRecord {
  const record: CookieConsentRecord = {
    version: COOKIE_CONSENT_VERSION,
    preferences: {
      necessary: true,
      functional: preferences.functional,
      analytics: preferences.analytics,
      marketing: preferences.marketing
    },
    updatedAt: new Date().toISOString()
  };

  try {
    localStorage.setItem(
      COOKIE_CONSENT_STORAGE_KEY,
      JSON.stringify(record)
    );
  } catch {
    // Consent remains active for this page session.
  }

  window.dispatchEvent(
    new CustomEvent('avenza:cookie-consent-changed', {
      detail: record
    })
  );

  return record;
}

export function hasCookieConsent(
  category: OptionalCookieCategory
): boolean {
  return readCookieConsent()?.preferences[category] === true;
}
