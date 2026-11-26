export type CookiePreferences = {
  necessary: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
};

export type CookieConsentRecord = {
  version: number;
  preferences: CookiePreferences;
  updatedAt: string;
};

export type OptionalCookieCategory =
  | 'functional'
  | 'analytics'
  | 'marketing';
