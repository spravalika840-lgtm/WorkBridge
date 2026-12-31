import { useCallback, useEffect, useRef, useState } from 'react';
import type { JobPosting, LanguageCode, TranslatedJobFields } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

// In-memory client cache across navigation for fast instant language switches
const memoryCache: Partial<Record<LanguageCode, Record<string, TranslatedJobFields>>> = {};

export function useJobTranslations(jobs: JobPosting[]) {
  const { lang } = useLanguage();
  const [map, setMap] = useState<Record<string, TranslatedJobFields>>({});
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string>('');
  const reqIdRef = useRef(0);

  const jobIdsKey = jobs.map((j) => j.id).sort().join(',');

  const fetchTranslations = useCallback(
    async (force = false) => {
      if (lang === 'en' || jobs.length === 0) {
        setMap({});
        setError('');
        setTranslating(false);
        return;
      }

      const langBucket = (memoryCache[lang] ||= {});
      if (!force && jobs.every((j) => Boolean(langBucket[j.id]))) {
        const next: Record<string, TranslatedJobFields> = {};
        for (const j of jobs) next[j.id] = langBucket[j.id];
        setMap(next);
        setError('');
        setTranslating(false);
        return;
      }

      const missingIds = force
        ? jobs.map((j) => j.id)
        : jobs.filter((j) => !langBucket[j.id]).map((j) => j.id);

      const currentReqId = ++reqIdRef.current;
      setTranslating(true);
      setError('');

      try {
        const res = await apiFetch<{ translations: Record<string, TranslatedJobFields> }>(
          '/api/jobs/translate',
          {
            method: 'POST',
            body: JSON.stringify({ targetLang: lang, jobIds: missingIds }),
          },
        );
        if (currentReqId !== reqIdRef.current) return;
        Object.assign(langBucket, res.translations || {});
        const merged: Record<string, TranslatedJobFields> = {};
        for (const j of jobs) {
          if (langBucket[j.id]) merged[j.id] = langBucket[j.id];
        }
        setMap(merged);
      } catch (err) {
        if (currentReqId !== reqIdRef.current) return;
        setError(err instanceof Error ? err.message : 'Translation failed.');
      } finally {
        if (currentReqId === reqIdRef.current) {
          setTranslating(false);
        }
      }
    },
    [lang, jobIdsKey],
  );

  useEffect(() => {
    fetchTranslations(false);
  }, [fetchTranslations]);

  const getTranslated = useCallback(
    (job: JobPosting): TranslatedJobFields | undefined => {
      if (lang === 'en') return undefined;
      return map[job.id];
    },
    [lang, map],
  );

  return {
    lang,
    translating,
    translateError: error,
    getTranslated,
    retryTranslate: () => fetchTranslations(true),
  };
}
