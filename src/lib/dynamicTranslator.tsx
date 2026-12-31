import { useEffect, useState } from 'react';
import type { LanguageCode } from '../../shared/types.ts';
import { apiFetch } from './api.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

export type TranslateMode = 'name' | 'text' | 'mixed';

// Client-side cache: lang -> cacheKey (`mode:text`) -> translated string
const clientCache: Partial<Record<LanguageCode, Map<string, string>>> = {};
const inflightKeys: Partial<Record<LanguageCode, Set<string>>> = {};
const pendingQueues: Partial<
  Record<LanguageCode, Map<string, { text: string; mode: TranslateMode }>>
> = {};
const flushTimers: Partial<Record<LanguageCode, number>> = {};
const listeners = new Set<() => void>();
let lastErrorByLang: Partial<Record<LanguageCode, string>> = {};

function notifyListeners() {
  for (const fn of listeners) fn();
}

function getBucket(lang: LanguageCode): Map<string, string> {
  if (!clientCache[lang]) clientCache[lang] = new Map<string, string>();
  return clientCache[lang]!;
}

function makeKey(mode: TranslateMode, text: string): string {
  return `${mode}:${text.trim()}`;
}

function shouldSkip(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  // Pure numbers, currency, punctuation, emails, or URLs
  if (/^[\d\s.,:/\-₹%+()•·]+$/.test(clean)) return true;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return true;
  return false;
}

async function flushQueue(lang: LanguageCode) {
  const queue = pendingQueues[lang];
  if (!queue || queue.size === 0) return;

  const entries = Array.from(queue.entries()).slice(0, 60);
  for (const [k] of entries) queue.delete(k);

  if (queue.size > 0) {
    flushTimers[lang] = window.setTimeout(() => flushQueue(lang), 40);
  } else {
    delete flushTimers[lang];
  }

  const inflight = (inflightKeys[lang] ||= new Set<string>());
  for (const [k] of entries) inflight.add(k);

  try {
    const res = await apiFetch<{ translations: Record<string, string> }>(
      '/api/translate/texts',
      {
        method: 'POST',
        body: JSON.stringify({
          targetLang: lang,
          items: entries.map(([key, val]) => ({
            key,
            text: val.text,
            mode: val.mode,
          })),
        }),
      },
    );
    const bucket = getBucket(lang);
    for (const [k, v] of Object.entries(res.translations || {})) {
      if (v && v.trim()) bucket.set(k, v.trim());
    }
    delete lastErrorByLang[lang];
  } catch (err) {
    lastErrorByLang[lang] =
      err instanceof Error ? err.message : 'Translation failed.';
  } finally {
    for (const [k] of entries) inflight.delete(k);
    notifyListeners();
  }
}

export function requestDynamicTranslation(
  lang: LanguageCode,
  text: string | undefined | null,
  mode: TranslateMode = 'mixed',
): string {
  if (!text) return '';
  if (lang === 'en' || shouldSkip(text)) return text;

  const clean = text.trim();
  const key = makeKey(mode, clean);
  const bucket = getBucket(lang);
  const cached = bucket.get(key);
  if (cached) return cached;

  const inflight = inflightKeys[lang];
  const queue = (pendingQueues[lang] ||= new Map());
  if (!inflight?.has(key) && !queue.has(key)) {
    queue.set(key, { text: clean, mode });
    if (flushTimers[lang] === undefined) {
      flushTimers[lang] = window.setTimeout(() => flushQueue(lang), 30);
    }
  }
  return text;
}

export function getLastTranslationError(lang: LanguageCode): string {
  return lastErrorByLang[lang] || '';
}

export function retryDynamicTranslations(lang: LanguageCode) {
  delete lastErrorByLang[lang];
  notifyListeners();
}

export function useDynText(
  text: string | undefined | null,
  mode: TranslateMode = 'mixed',
): string {
  const { lang } = useLanguage();
  const [, setTick] = useState(0);

  useEffect(() => {
    if (lang === 'en') return;
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [lang]);

  return requestDynamicTranslation(lang, text, mode);
}

/**
 * Drop-in React component that dynamically translates descriptive text
 * or transliterates proper names (people, employers, cities) in the active language.
 */
export function DynText({
  text,
  mode = 'mixed',
  className,
}: {
  text: string | undefined | null;
  mode?: TranslateMode;
  className?: string;
}) {
  const translated = useDynText(text, mode);
  if (!text) return null;
  if (className) return <span className={className}>{translated}</span>;
  return <>{translated}</>;
}

export function useDynamicTranslationStatus() {
  const { lang } = useLanguage();
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const active =
    lang !== 'en' &&
    Boolean(
      (inflightKeys[lang] && inflightKeys[lang]!.size > 0) ||
        (pendingQueues[lang] && pendingQueues[lang]!.size > 0),
    );
  return {
    translating: active,
    error: lang === 'en' ? '' : lastErrorByLang[lang] || '',
    retry: () => retryDynamicTranslations(lang),
  };
}
