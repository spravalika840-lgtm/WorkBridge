import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LanguageCode } from '../../shared/types.ts';
import { LANGUAGES, translate, type LanguageOption } from '../i18n/translations.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from './AuthContext.tsx';

const STORAGE_KEY = 'wb_lang';
const EXPLICIT_KEY = 'wb_lang_explicit';

function isValidLang(value: string | null | undefined): value is LanguageCode {
  return (
    value === 'en' ||
    value === 'kn' ||
    value === 'hi' ||
    value === 'te' ||
    value === 'ta' ||
    value === 'ml'
  );
}

function readStoredLang(): { lang: LanguageCode; explicit: boolean } {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const explicit = window.localStorage.getItem(EXPLICIT_KEY) === '1';
    if (isValidLang(saved)) return { lang: saved, explicit };
  } catch {
    // Ignore storage failures
  }
  return { lang: 'en', explicit: false };
}

interface LanguageContextValue {
  lang: LanguageCode;
  languageMeta: LanguageOption;
  languages: LanguageOption[];
  setLang: (next: LanguageCode) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { user, token } = useAuth();
  const [lang, setLangState] = useState<LanguageCode>(() => readStoredLang().lang);

  // Sync policy on login:
  // - If the user explicitly picked a language in this browser (e.g. on the homepage before signing in),
  //   keep that choice across login and persist it to their account profile.
  // - Otherwise, restore the language preference stored on their account profile.
  // - On logout, never reset the selected browser language.
  useEffect(() => {
    if (!user || !token) return;
    const stored = readStoredLang();
    if (stored.explicit) {
      if (user.preferredLanguage !== stored.lang) {
        apiFetch('/api/auth/preferences', {
          method: 'PUT',
          body: JSON.stringify({ preferredLanguage: stored.lang }),
        }).catch(() => {
          // Non-fatal: active language stays synchronized locally
        });
      }
      return;
    }
    if (user.preferredLanguage && isValidLang(user.preferredLanguage)) {
      setLangState(user.preferredLanguage);
      try {
        window.localStorage.setItem(STORAGE_KEY, user.preferredLanguage);
      } catch {
        // Ignore storage failures
      }
    }
  }, [user?.id, token]);

  // Keep other browser tabs synchronized immediately if language changes
  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && isValidLang(ev.newValue)) {
        setLangState(ev.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Update <html lang="..."> immediately for accessibility and script shaping
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback(
    (next: LanguageCode) => {
      if (!isValidLang(next)) return;
      setLangState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
        window.localStorage.setItem(EXPLICIT_KEY, '1');
      } catch {
        // Ignore storage failures
      }
      if (token && user) {
        apiFetch('/api/auth/preferences', {
          method: 'PUT',
          body: JSON.stringify({ preferredLanguage: next }),
        }).catch(() => {
          // Non-fatal: UI stays in selected language locally
        });
      }
    },
    [token, user],
  );

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang],
  );

  const languageMeta = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];

  return (
    <LanguageContext.Provider value={{ lang, languageMeta, languages: LANGUAGES, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}
