import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, RotateCcw } from 'lucide-react';
import type { JobCategory, JobPosting } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import {
  EmptyState,
  FeedbackBanner,
  JobCard,
  LoadingRows,
} from '../components/ui/Primitives.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useJobTranslations } from '../hooks/useJobTranslations.ts';
import { useDynText, type TranslateMode } from '../lib/dynamicTranslator.tsx';

function LocalizedOption({ value, text, mode }: { value: string; text: string; mode: TranslateMode }) {
  const localized = useDynText(text, mode);
  return <option value={value}>{localized}</option>;
}

export function FindJobsPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useLanguage();

  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [appliedIds, setAppliedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const {
    translating: jobsTranslating,
    translateError: jobsTranslateError,
    getTranslated,
    retryTranslate,
  } = useJobTranslations(jobs);

  const [q, setQ] = useState(params.get('q') || '');
  const [categoryId, setCategoryId] = useState(params.get('category') || 'all');
  const [city, setCity] = useState(params.get('city') || 'all');
  const [minWage, setMinWage] = useState('0');
  const [maxDistance, setMaxDistance] = useState('50');
  const [urgentOnly, setUrgentOnly] = useState(params.get('urgent') === 'true');
  const [bulkOnly, setBulkOnly] = useState(params.get('bulk') === 'true');

  useEffect(() => {
    const pq = params.get('q');
    const pcity = params.get('city');
    const pcat = params.get('category');
    if (pq !== null) setQ(pq);
    if (pcity !== null) setCity(pcity || 'all');
    if (pcat !== null) setCategoryId(pcat || 'all');
    if (params.has('urgent')) setUrgentOnly(params.get('urgent') === 'true');
    if (params.has('bulk')) setBulkOnly(params.get('bulk') === 'true');
  }, [params]);

  useEffect(() => {
    apiFetch<{ categories: JobCategory[] }>('/api/categories')
      .then((res) => setCategories(res.categories.filter((c) => c.isActive)))
      .catch(() => {});
  }, []);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (categoryId !== 'all') qs.set('categoryId', categoryId);
      if (city !== 'all') qs.set('city', city);
      if (Number(minWage) > 0) qs.set('minWage', minWage);
      if (Number(maxDistance) < 50) qs.set('maxDistance', maxDistance);
      if (urgentOnly) qs.set('urgent', 'true');
      if (bulkOnly) qs.set('bulk', 'true');

      const res = await apiFetch<{ jobs: JobPosting[] }>(`/api/jobs?${qs.toString()}`);
      setJobs(res.jobs);

      if ((user?.activeRole || user?.role) === 'worker') {
        const appRes = await apiFetch<{ applications: Array<{ jobId: string; status: string }> }>(
          '/api/worker/applications',
        );
        setAppliedIds(
          appRes.applications.filter((a) => a.status !== 'Cancelled').map((a) => a.jobId),
        );
      }
    } catch {
      setFeedback({ msg: t('findJobs.errLoad'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [q, categoryId, city, minWage, maxDistance, urgentOnly, bulkOnly, user, t]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const handleApply = async (job: JobPosting) => {
    if (!user) {
      navigate(`/login?next=/jobs/${job.id}`);
      return;
    }
    if ((user.activeRole || user.role) !== 'worker') {
      setFeedback({ msg: t('findJobs.errWorkerOnly'), type: 'info' });
      return;
    }
    try {
      await apiFetch(`/api/worker/jobs/${job.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setAppliedIds((prev) => [...prev, job.id]);
      setFeedback({ msg: t('findJobs.appliedSuccess', { title: job.title }), type: 'success' });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Application failed.',
        type: 'error',
      });
    }
  };

  const resetFilters = () => {
    setQ('');
    setCategoryId('all');
    setCity('all');
    setMinWage('0');
    setMaxDistance('50');
    setUrgentOnly(false);
    setBulkOnly(false);
  };

  return (
    <div className="min-h-[80vh]">
      <section className="bg-[#080B55] text-white py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h1 className="font-display text-3xl font-bold">{t('jobs.title')}</h1>
          <p className="mt-1.5 text-sm text-white/75">
            {t('jobs.subtitle')}
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('hero.searchPlaceholder')}
                className="w-full rounded-lg bg-white pl-10 pr-4 py-3 text-sm text-[#0F172A] placeholder:text-[#9CA3AF]"
              />
            </div>
            <button
              type="button"
              onClick={loadJobs}
              className="rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] whitespace-nowrap"
            >
              {t('hero.searchBtn')}
            </button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3 space-y-5">
          <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#080B55] flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4" /> {t('findJobs.filters')}
              </h2>
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#6B7280] hover:text-[#080B55]"
              >
                <RotateCcw className="w-3.5 h-3.5" /> {t('findJobs.reset')}
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {t('findJobs.jobCategory')}
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('jobs.allCategories')}</option>
                {categories.map((c) => (
                  <LocalizedOption key={c.id} value={c.id} text={c.name} mode="text" />
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {t('findJobs.cityLocation')}
              </label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('findJobs.allLocations')}</option>
                {['Bengaluru', 'Hyderabad', 'Mumbai', 'Pune', 'Chennai'].map((cityName) => (
                  <LocalizedOption key={cityName} value={cityName} text={cityName} mode="name" />
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {t('findJobs.minWageLabel', { amount: minWage })}
              </label>
              <input
                type="range"
                min={0}
                max={1200}
                step={100}
                value={minWage}
                onChange={(e) => setMinWage(e.target.value)}
                className="w-full accent-[#080B55]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {t('findJobs.maxDistanceLabel', {
                  distance: maxDistance === '50' ? t('findJobs.anyDistance') : `${maxDistance} km`,
                })}
              </label>
              <input
                type="range"
                min={3}
                max={50}
                step={1}
                value={maxDistance}
                onChange={(e) => setMaxDistance(e.target.value)}
                className="w-full accent-[#080B55]"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-[#E5E7EB]">
              <label className="flex items-center gap-2 text-sm text-[#374151] cursor-pointer">
                <input
                  type="checkbox"
                  checked={urgentOnly}
                  onChange={(e) => setUrgentOnly(e.target.checked)}
                  className="rounded border-[#D1D5DB] accent-[#080B55]"
                />
                {t('findJobs.urgentHiringOnly')}
              </label>
              <label className="flex items-center gap-2 text-sm text-[#374151] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkOnly}
                  onChange={(e) => setBulkOnly(e.target.checked)}
                  className="rounded border-[#D1D5DB] accent-[#080B55]"
                />
                {t('findJobs.bulkProjects')}
              </label>
            </div>
          </div>
        </aside>

        <section className="lg:col-span-9 space-y-5">
          {feedback && (
            <FeedbackBanner
              message={feedback.msg}
              type={feedback.type}
              onClose={() => setFeedback(null)}
            />
          )}

          <div className="flex items-center justify-between text-sm text-[#6B7280]">
            <span className="font-medium text-[#0F172A]">
              {jobs.length === 1
                ? t('findJobs.showingOne')
                : t('findJobs.showingCount', { count: jobs.length })}
            </span>
            <span className="text-xs">{t('findJobs.demoNote')}</span>
          </div>

          {(jobsTranslating || jobsTranslateError) && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs text-[#374151]">
              <span>
                {jobsTranslating ? t('jobCard.translating') : `${t('jobCard.translateError')} ${jobsTranslateError}`}
              </span>
              {jobsTranslateError && (
                <button
                  type="button"
                  onClick={retryTranslate}
                  className="font-semibold text-[#080B55] underline shrink-0"
                >
                  {t('jobCard.retryTranslate')}
                </button>
              )}
            </div>
          )}

          {loading ? (
            <LoadingRows count={4} />
          ) : jobs.length === 0 ? (
            <EmptyState
              title={t('findJobs.emptyTitle')}
              description={t('findJobs.emptyDesc')}
              actionLabel={t('jobs.resetFilters')}
              onAction={resetFilters}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {jobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  translated={getTranslated(job)}
                  applied={appliedIds.includes(job.id)}
                  onView={(j) => navigate(`/jobs/${j.id}`)}
                  onApply={handleApply}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
