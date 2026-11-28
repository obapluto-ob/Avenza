import { createContext, useContext, useState, useCallback } from 'react';

interface CookieSettingsCtx {
  openSettings: () => void;
}

const Ctx = createContext<CookieSettingsCtx>({ openSettings: () => {} });

export function useCookieSettings() {
  return useContext(Ctx);
}

export function CookieSettingsProvider({ children }: { children: React.ReactNode }) {
  const [, setTick] = useState(0);

  const openSettings = useCallback(() => {
    // Dispatch a custom event that CookieConsent listens to.
    window.dispatchEvent(new CustomEvent('avenza:open-cookie-settings'));
    setTick(t => t + 1);
  }, []);

  return <Ctx.Provider value={{ openSettings }}>{children}</Ctx.Provider>;
}
