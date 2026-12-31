import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCheck2,
  MapPin,
  Phone,
  ShieldCheck,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  BulkRecruitmentRequest,
  JobCategory,
  JobPosting,
} from '../../shared/types.ts';
import { apiFetch, formatINR } from '../lib/api.ts';
import {
  CategoryIcon,
  FeedbackBanner,
  JobCard,
  LoadingRows,
} from '../components/ui/Primitives.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { QuickTestAccountsPanel } from '../components/QuickTestAccountsPanel.tsx';
import { useJobTranslations } from '../hooks/useJobTranslations.ts';
import { DynText, useDynamicTranslationStatus } from '../lib/dynamicTranslator.tsx';

interface PublicOverview {
  categories: JobCategory[];
  featuredJobs: JobPosting[];
  urgentJobs: JobPosting[];
  bulkRequests: BulkRecruitmentRequest[];
  counts: {
    activeJobs: number;
    totalVacancies: number;
    categoriesCount: number;
    urgentCount: number;
    isDemoPlaceholder: boolean;
  };
}

const WHY_CARDS = [
  { icon: MapPin, tone: 'navy', titleKey: 'home.why1Title', descKey: 'home.why1Desc' },
  { icon: ShieldCheck, tone: 'gold', titleKey: 'home.why2Title', descKey: 'home.why2Desc' },
  { icon: Zap, tone: 'navy', titleKey: 'home.why3Title', descKey: 'home.why3Desc' },
  { icon: Users, tone: 'gold', titleKey: 'home.why4Title', descKey: 'home.why4Desc' },
  { icon: Wallet, tone: 'navy', titleKey: 'home.why5Title', descKey: 'home.why5Desc' },
  { icon: Clock, tone: 'gold', titleKey: 'home.why6Title', descKey: 'home.why6Desc' },
];

const WORKER_STEPS = [
  { step: '01', titleKey: 'home.wStep1Title', descKey: 'home.wStep1Desc' },
  { step: '02', titleKey: 'home.wStep2Title', descKey: 'home.wStep2Desc' },
  { step: '03', titleKey: 'home.wStep3Title', descKey: 'home.wStep3Desc' },
  { step: '04', titleKey: 'home.wStep4Title', descKey: 'home.wStep4Desc' },
  { step: '05', titleKey: 'home.wStep5Title', descKey: 'home.wStep5Desc' },
];

const EMPLOYER_STEPS = [
  { step: '01', titleKey: 'home.eStep1Title', descKey: 'home.eStep1Desc' },
  { step: '02', titleKey: 'home.eStep2Title', descKey: 'home.eStep2Desc' },
  { step: '03', titleKey: 'home.eStep3Title', descKey: 'home.eStep3Desc' },
  { step: '04', titleKey: 'home.eStep4Title', descKey: 'home.eStep4Desc' },
  { step: '05', titleKey: 'home.eStep5Title', descKey: 'home.eStep5Desc' },
  { step: '06', titleKey: 'home.eStep6Title', descKey: 'home.eStep6Desc' },
];

const FAQS = [
  { qKey: 'home.faq1Q', aKey: 'home.faq1A' },
  { qKey: 'home.faq2Q', aKey: 'home.faq2A' },
  { qKey: 'home.faq3Q', aKey: 'home.faq3A' },
  { qKey: 'home.faq4Q', aKey: 'home.faq4A' },
  { qKey: 'home.faq5Q', aKey: 'home.faq5A' },
];

export function HomePage() {
  const [data, setData] = useState<PublicOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const navigate = useNavigate();
  const { user, demoLogin } = useAuth();
  const { t } = useLanguage();

  useEffect(() => {
    apiFetch<PublicOverview>('/api/public/overview')
      .then(setData)
      .catch(() => setFeedback({ msg: 'Could not load overview data.', type: 'error' }))
      .finally(() => setLoading(false));
  }, []);

  const {
    translating: jobsTranslating,
    translateError: jobsTranslateError,
    getTranslated,
    retryTranslate,
  } = useJobTranslations(data?.featuredJobs || []);
  const dynStatus = useDynamicTranslationStatus();

  const filteredJobs = (data?.featuredJobs || []).filter(
    (j) => selectedCat === 'all' || j.categoryId === selectedCat,
  );

  const handleApply = async (job: JobPosting) => {
    if (!user) {
      navigate(`/login?next=/jobs/${job.id}`);
      return;
    }
    if ((user.activeRole || user.role) !== 'worker') {
      setFeedback({ msg: 'Switch to a Worker account to apply for jobs.', type: 'info' });
      return;
    }
    try {
      await apiFetch(`/api/worker/jobs/${job.id}/apply`, { method: 'POST', body: JSON.stringify({}) });
      setFeedback({ msg: `Application submitted for "${job.title}".`, type: 'success' });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Unable to apply right now.',
        type: 'error',
      });
    }
  };

  const handleQuickDemo = async (role: 'worker' | 'employer') => {
    try {
      await demoLogin(role);
      navigate(role === 'worker' ? '/worker' : '/employer');
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Demo sign-in failed.',
        type: 'error',
      });
    }
  };

  return (
    <div className="bg-[#F5F6FA]">
      {/* HERO SECTION — Futura-inspired Royal Navy + Golden Halo Split */}
      <section className="hero-navy-surface relative overflow-hidden">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-12 pb-20 lg:pt-16 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="inline-block text-xs font-semibold tracking-wider text-[#FFC928] uppercase">
                {t('brandTagline')}
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-extrabold text-white leading-[1.08] tracking-tight">
                {t('hero.title1')}{' '}
                <span className="text-[#FFC928]">{t('hero.title2')}</span>
              </h1>
              <p className="text-base sm:text-lg text-white/80 leading-relaxed max-w-xl">
                {t('hero.subtitle')}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/find-jobs"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] transition-colors whitespace-nowrap"
                >
                  {t('hero.findJobsCta')} <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/register?role=employer"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/35 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  {t('hero.hireWorkersCta')}
                </Link>
              </div>

              {/* Clean unboxed highlights */}
              <div className="pt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 text-sm text-white/85 max-w-lg">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#FFC928] shrink-0" />
                  {t('home.hlNearby')}
                </span>
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#FFC928] shrink-0" />
                  {t('home.hlVerified')}
                </span>
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#FFC928] shrink-0" />
                  {t('home.hlQuick')}
                </span>
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#FFC928] shrink-0" />
                  {t('home.hlWorkforce')}
                </span>
              </div>

              {/* Quick Demo Portal Entry */}
              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-white/70">
                <span>{t('home.explorePreview')}</span>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('worker')}
                  className="font-semibold text-[#FFC928] underline underline-offset-4 hover:text-white"
                >
                  {t('home.workerDemo')}
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('employer')}
                  className="font-semibold text-[#FFC928] underline underline-offset-4 hover:text-white"
                >
                  {t('home.employerDemo')}
                </button>
                <Link
                  to="/admin-login"
                  className="font-semibold text-white/90 underline underline-offset-4 hover:text-[#FFC928]"
                >
                  {t('home.adminPortalLink')}
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6 relative">
              <div className="relative rounded-2xl overflow-hidden border border-white/15 bg-[#080B55] shadow-2xl">
                <img
                  src="/src/assets/images/hero_workforce_india_1798525619860.jpg"
                  alt="Indian site engineer and skilled technician ready for recruitment through WorkBridge"
                  referrerPolicy="no-referrer"
                  className="w-full h-[340px] sm:h-[420px] object-cover object-top"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#080B55]/90 via-[#080B55]/30 to-transparent p-5 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-[#FFC928]">{t('home.heroBadge')}</p>
                    <p className="text-sm text-white/95">
                      {t('home.heroBadgeDesc')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Elevated Counter Strip (mirrors reference logo strip; transparently marked as preview store placeholders) */}
      <section className="relative z-10 -mt-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl bg-white border border-[#E5E7EB] shadow-lg px-6 py-5 grid grid-cols-2 md:grid-cols-4 gap-6 items-center">
          <div>
            <p className="font-display text-2xl font-extrabold text-[#080B55] tabular-nums">
              {data ? data.counts.activeJobs : '—'}
            </p>
            <p className="text-xs text-[#6B7280] mt-0.5">{t('home.statActiveJobs')}</p>
          </div>
          <div>
            <p className="font-display text-2xl font-extrabold text-[#080B55] tabular-nums">
              {data ? data.counts.totalVacancies : '—'}
            </p>
            <p className="text-xs text-[#6B7280] mt-0.5">{t('home.statOpenVacancies')}</p>
          </div>
          <div>
            <p className="font-display text-2xl font-extrabold text-[#080B55] tabular-nums">
              {data ? data.counts.categoriesCount : '—'}
            </p>
            <p className="text-xs text-[#6B7280] mt-0.5">{t('home.statCategories')}</p>
          </div>
          <div>
            <p className="font-display text-2xl font-extrabold text-[#B45309] tabular-nums">
              {data ? data.counts.urgentCount : '—'}
            </p>
            <p className="text-xs text-[#6B7280] mt-0.5">{t('home.statUrgent')}</p>
          </div>
        </div>
      </section>

      {feedback && (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 mt-6">
          <FeedbackBanner
            message={feedback.msg}
            type={feedback.type}
            onClose={() => setFeedback(null)}
          />
        </div>
      )}

      {/* QUICK TEST ACCOUNTS (SEEDED DB) — dev/demo mode only */}
      <QuickTestAccountsPanel />

      {/* WHY CHOOSE WORKBRIDGE */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="font-display text-3xl font-bold text-[#080B55]">
            {t('home.whyTitle')}
          </h2>
          <p className="mt-2 text-sm sm:text-base text-[#6B7280]">
            {t('home.whySubtitle')}
          </p>
        </div>
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {WHY_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.titleKey}
                className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col items-center text-center hover:shadow-md transition-shadow"
              >
                <div
                  className={`h-14 w-14 rounded-full flex items-center justify-center mb-4 ${
                    card.tone === 'gold'
                      ? 'bg-[#FFC928] text-[#080B55]'
                      : 'bg-[#080B55] text-white'
                  }`}
                >
                  <Icon className="w-6 h-6" />
                </div>
                <h3 className="font-display text-sm font-bold text-[#0F172A] leading-snug">
                  {t(card.titleKey)}
                </h3>
                <p className="mt-2 text-xs text-[#6B7280] leading-relaxed">
                  {t(card.descKey)}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* FEATURED JOBS WITH CATEGORY TABS */}
      <section className="bg-white border-y border-[#E5E7EB] py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-3xl font-bold text-[#080B55]">
                {t('home.featuredTitle')}
              </h2>
              <p className="mt-1 text-sm text-[#6B7280]">
                {t('home.featuredSubtitle')}
              </p>
            </div>
            <Link
              to="/find-jobs"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#080B55] hover:text-[#17165F] whitespace-nowrap"
            >
              {t('home.viewAllJobs')} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-3 mb-6">
            <button
              type="button"
              onClick={() => setSelectedCat('all')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedCat === 'all'
                  ? 'bg-[#080B55] text-white'
                  : 'bg-[#F5F6FA] text-[#374151] hover:bg-[#E5E7EB]'
              }`}
            >
              {t('jobs.allCategories')}
            </button>
            {(data?.categories || []).slice(0, 7).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCat(cat.id)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCat === cat.id
                    ? 'bg-[#080B55] text-white'
                    : 'bg-[#F5F6FA] text-[#374151] hover:bg-[#E5E7EB]'
                }`}
              >
                {cat.name ? <DynText text={cat.name} mode="text" /> : ''}
              </button>
            ))}
          </div>

          {(jobsTranslating || jobsTranslateError || dynStatus.error) && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F5F6FA] px-3.5 py-2 text-xs text-[#374151]">
              <span>
                {jobsTranslating
                  ? t('jobCard.translating')
                  : `${t('jobCard.translateError')} ${jobsTranslateError || dynStatus.error}`}
              </span>
              {(jobsTranslateError || dynStatus.error) && (
                <button
                  type="button"
                  onClick={() => {
                    retryTranslate();
                    dynStatus.retry();
                  }}
                  className="font-semibold text-[#080B55] underline shrink-0"
                >
                  {t('jobCard.retryTranslate')}
                </button>
              )}
            </div>
          )}

          {loading ? (
            <LoadingRows count={3} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {(filteredJobs.length > 0 ? filteredJobs : data?.featuredJobs || []).map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  translated={getTranslated(job)}
                  onView={(j) => navigate(`/jobs/${j.id}`)}
                  onApply={handleApply}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* JOB CATEGORIES GRID */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#080B55]">
              {t('home.exploreCategoriesTitle')}
            </h2>
            <p className="mt-1 text-sm text-[#6B7280]">
              {t('home.exploreCategoriesSubtitle')}
            </p>
          </div>
          <Link
            to="/find-jobs"
            className="text-sm font-semibold text-[#17165F] hover:underline whitespace-nowrap"
          >
            {t('home.browseDirectory')}
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {(data?.categories || []).map((cat) => (
            <Link
              key={cat.id}
              to={`/find-jobs?category=${cat.id}`}
              className="group rounded-xl bg-white border border-[#E5E7EB] p-5 flex items-start gap-3.5 hover:border-[#080B55] hover:shadow-sm transition-all"
            >
              <div className="h-10 w-10 rounded-lg bg-[#F5F6FA] text-[#080B55] flex items-center justify-center shrink-0 group-hover:bg-[#FFC928] transition-colors">
                <CategoryIcon name={cat.iconName} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[#0F172A] truncate">
                  <DynText text={cat.name} mode="text" />
                </h3>
                <p className="mt-1 text-xs text-[#6B7280] line-clamp-2">
                  <DynText text={cat.description} mode="text" />
                </p>
                <p className="mt-2 text-xs font-medium text-[#17165F] tabular-nums">
                  {t('home.activeOpenings', { count: cat.jobCount || 0 })}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* FULL-WIDTH ROYAL NAVY URGENT & BULK RECRUITMENT BAND */}
      <section className="band-navy-surface relative overflow-hidden py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <p className="text-xs font-semibold tracking-wider text-[#FFC928] uppercase">
              {t('home.bulkBandKicker')}
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
              {t('home.bulkBandTitle')}
            </h2>
            <p className="text-sm sm:text-base text-white/80 leading-relaxed">
              {t('home.bulkBandDesc')}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/find-jobs?urgent=true"
                className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
              >
                {t('home.viewUrgentJobs')} <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/for-employers"
                className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
              >
                {t('home.bulkSolutions')}
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            {(data?.bulkRequests || []).map((bulk) => {
              const pct = Math.min(100, Math.round((bulk.workersConfirmed / bulk.workersRequired) * 100));
              return (
                <div
                  key={bulk.id}
                  className="rounded-xl bg-[#17165F]/90 border border-white/15 p-5 text-white"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-medium text-[#FFC928]">
                        {t('home.bulkTrackerTag')}
                      </p>
                      <h3 className="font-display text-base font-bold mt-0.5">
                        <DynText text={bulk.jobTitle} mode="text" />
                      </h3>
                      <p className="text-xs text-white/70 mt-0.5">
                        <DynText text={bulk.employerName} mode="name" /> ·{' '}
                        <DynText text={bulk.city} mode="name" /> · {formatINR(bulk.dailyWage)}
                        {t('jobCard.perDay')}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#FFC928] tabular-nums shrink-0">
                      {pct}%
                    </span>
                  </div>
                  <div className="mt-4 h-2 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#FFC928]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-4 grid grid-cols-5 gap-2 text-center">
                    <div>
                      <p className="font-mono text-sm font-bold tabular-nums">{bulk.workersRequired}</p>
                      <p className="text-[10px] text-white/65">{t('home.bulkRequired')}</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold tabular-nums">{bulk.workersNotified}</p>
                      <p className="text-[10px] text-white/65">{t('home.bulkNotified')}</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold tabular-nums">{bulk.applicationsReceived}</p>
                      <p className="text-[10px] text-white/65">{t('home.bulkApplied')}</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold text-[#FFC928] tabular-nums">{bulk.workersConfirmed}</p>
                      <p className="text-[10px] text-white/65">{t('home.bulkConfirmed')}</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold tabular-nums">{bulk.remainingVacancies}</p>
                      <p className="text-[10px] text-white/65">{t('home.bulkRemaining')}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* HOW WORKBRIDGE WORKS */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="font-display text-3xl font-bold text-[#080B55]">
            {t('home.howTitle')}
          </h2>
          <p className="mt-2 text-sm text-[#6B7280]">
            {t('home.howSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="rounded-2xl bg-white border border-[#E5E7EB] p-7">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-lg bg-[#FFC928] text-[#080B55] flex items-center justify-center">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-[#080B55]">{t('home.forWorkers')}</h3>
                <p className="text-xs text-[#6B7280]">{t('home.forWorkersSub')}</p>
              </div>
            </div>
            <ol className="space-y-4">
              {WORKER_STEPS.map((s) => (
                <li key={s.step} className="flex items-start gap-4">
                  <span className="font-mono text-sm font-bold text-[#B45309] w-7 shrink-0 pt-0.5 tabular-nums">
                    {s.step}
                  </span>
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#0F172A]">{t(s.titleKey)}</h4>
                    <p className="text-xs text-[#6B7280] mt-0.5">{t(s.descKey)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-2xl bg-white border border-[#E5E7EB] p-7">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-lg bg-[#080B55] text-white flex items-center justify-center">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-[#080B55]">{t('home.forEmployers')}</h3>
                <p className="text-xs text-[#6B7280]">{t('home.forEmployersSub')}</p>
              </div>
            </div>
            <ol className="space-y-4">
              {EMPLOYER_STEPS.map((s) => (
                <li key={s.step} className="flex items-start gap-4">
                  <span className="font-mono text-sm font-bold text-[#080B55] w-7 shrink-0 pt-0.5 tabular-nums">
                    {s.step}
                  </span>
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#0F172A]">{t(s.titleKey)}</h4>
                    <p className="text-xs text-[#6B7280] mt-0.5">{t(s.descKey)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* BENEFITS + READY CTA (mirrors Futura lower section layout) */}
      <section className="bg-white border-t border-[#E5E7EB] py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#080B55]">
                {t('home.faqTitle')}
              </h2>
              <p className="mt-1 text-sm text-[#6B7280]">
                {t('home.faqSubtitle')}
              </p>
            </div>
            <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] bg-[#F5F6FA]/50">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.qKey}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left"
                    >
                      <span className="font-display text-sm font-semibold text-[#0F172A]">
                        {t(item.qKey)}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#6B7280] shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-sm text-[#4B5563] leading-relaxed">
                        {t(item.aKey)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-2xl bg-[#080B55] p-7 text-white space-y-5">
            <img
              src="/src/assets/images/workforce_coordination_hub_1798525620516.jpg"
              alt="Project manager coordinating morning shift teams"
              referrerPolicy="no-referrer"
              className="w-full h-36 object-cover rounded-xl border border-white/10"
            />
            <div>
              <h3 className="font-display text-xl font-bold">{t('home.readyTitle')}</h3>
              <p className="mt-1.5 text-sm text-white/75 leading-relaxed">
                {t('home.readyDesc')}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <Link
                to="/register"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFC928] px-5 py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
              >
                {t('home.registerNow')} <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/contact"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/25 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/10"
              >
                <Phone className="w-4 h-4 text-[#FFC928]" /> {t('home.contactSupport')}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
