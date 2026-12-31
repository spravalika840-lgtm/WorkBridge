import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  Building2,
  Calendar,
  Clock,
  MapPin,
  ShieldCheck,
  Users,
  Utensils,
  Home,
} from 'lucide-react';
import type { JobPosting } from '../../shared/types.ts';
import { apiFetch, formatDateLocale, formatINR } from '../lib/api.ts';
import { FeedbackBanner, getJobImageUrl, LoadingRows } from '../components/ui/Primitives.tsx';
import { JobVoiceExplainer } from '../components/JobVoiceExplainer.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useJobTranslations } from '../hooks/useJobTranslations.ts';
import { DynText } from '../lib/dynamicTranslator.tsx';

export function JobDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useLanguage();

  const [job, setJob] = useState<JobPosting | null>(null);
  const [employerInfo, setEmployerInfo] = useState<{
    businessName: string;
    businessCategory: string;
    city: string;
    state: string;
    description: string;
    verificationStatus: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [applied, setApplied] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const {
    lang,
    translating: jobTranslating,
    translateError: jobTranslateError,
    getTranslated,
    retryTranslate,
  } = useJobTranslations(job ? [job] : []);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    apiFetch<{ job: JobPosting; employer: typeof employerInfo }>(`/api/jobs/${id}`)
      .then((res) => {
        setJob(res.job);
        setEmployerInfo(res.employer);
      })
      .catch(() => setFeedback({ msg: t('jobDetail.errNotFound'), type: 'error' }))
      .finally(() => setLoading(false));

    if ((user?.activeRole || user?.role) === 'worker') {
      apiFetch<{ savedJobIds: string[] }>('/api/worker/saved-jobs')
        .then((res) => setSaved(res.savedJobIds.includes(id)))
        .catch(() => {});
      apiFetch<{ applications: Array<{ jobId: string; status: string }> }>('/api/worker/applications')
        .then((res) =>
          setApplied(res.applications.some((a) => a.jobId === id && a.status !== 'Cancelled')),
        )
        .catch(() => {});
    }
  }, [id, user]);

  const handleApply = async () => {
    if (!job) return;
    if (!user) {
      navigate(`/login?next=/jobs/${job.id}`);
      return;
    }
    if ((user.activeRole || user.role) !== 'worker') {
      setFeedback({ msg: t('jobDetail.errOnlyWorker'), type: 'info' });
      return;
    }
    try {
      await apiFetch(`/api/worker/jobs/${job.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      setApplied(true);
      setFeedback({ msg: t('jobDetail.successApplied'), type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : t('jobDetail.errApply'), type: 'error' });
    }
  };

  const handleToggleSave = async () => {
    if (!job) return;
    if (!user || (user.activeRole || user.role) !== 'worker') {
      setFeedback({ msg: t('jobDetail.errSaveWorker'), type: 'info' });
      return;
    }
    try {
      if (saved) {
        await apiFetch(`/api/worker/saved-jobs/${job.id}`, { method: 'DELETE' });
        setSaved(false);
      } else {
        await apiFetch(`/api/worker/saved-jobs/${job.id}`, { method: 'POST' });
        setSaved(true);
      }
    } catch {
      setFeedback({ msg: t('jobDetail.errSave'), type: 'error' });
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <LoadingRows count={4} />
      </div>
    );
  }

  if (!job) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#080B55]">{t('jobDetail.notFound')}</h1>
        <Link to="/find-jobs" className="mt-4 inline-block text-sm font-semibold text-[#17165F] underline">
          {t('jobDetail.returnToFind')}
        </Link>
      </div>
    );
  }

  const tr = getTranslated(job);
  const jobTitle = tr?.title || job.title;
  const categoryLabel = tr?.categoryName || job.categoryName;
  const employerLabel = tr?.employerName || job.employerName;
  const descriptionText = tr?.description || job.description;
  const skillsList = tr?.requiredSkills?.length ? tr.requiredSkills : job.requiredSkills;
  const jobTypeLabel = tr?.jobType || t(`jobCard.jobType_${job.jobType}`) || job.jobType;
  const payFreqLabel = tr?.paymentFrequency || job.paymentFrequency;
  const instructionsText = tr?.instructions || job.instructions;
  const locationText = tr?.locationLabel || job.locationLabel;
  const cityText = tr?.city || job.city;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <Link
        to="/find-jobs"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#17165F] hover:text-[#080B55]"
      >
        <ArrowLeft className="w-4 h-4" /> {t('jobDetail.backToJobs')}
      </Link>

      {feedback && (
        <FeedbackBanner
          message={feedback.msg}
          type={feedback.type}
          onClose={() => setFeedback(null)}
        />
      )}

      {(jobTranslating || jobTranslateError) && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs text-[#374151]">
          <span>
            {jobTranslating ? t('jobCard.translating') : `${t('jobCard.translateError')} ${jobTranslateError}`}
          </span>
          {jobTranslateError && (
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="rounded-2xl bg-white border border-[#E5E7EB] overflow-hidden">
            <div className="relative h-52 w-full bg-[#080B55]">
              <img
                src={getJobImageUrl(job.categoryId)}
                alt={jobTitle}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#080B55]/90 via-[#080B55]/30 to-transparent" />
              <div className="absolute bottom-5 left-6 right-6 text-white">
                <p className="text-xs font-medium text-[#FFC928]">
                  {categoryLabel} · {jobTypeLabel}
                  {job.isUrgent ? ` · ${t('jobDetail.urgentTag')}` : ''}
                  {job.isBulk ? ` · ${t('jobDetail.bulkTag')}` : ''}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">{jobTitle}</h1>
                <p className="text-sm text-white/85 mt-1">{employerLabel}</p>
              </div>
            </div>

            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-6 border-b border-[#E5E7EB]">
                <div>
                  <p className="text-xs text-[#6B7280]">{t('jobDetail.dailyWage')}</p>
                  <p className="font-display text-xl font-bold text-[#080B55] tabular-nums">
                    {formatINR(job.dailyWage)}
                  </p>
                  <p className="text-[11px] text-[#6B7280]">{payFreqLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-[#6B7280]">{t('jobDetail.vacancies')}</p>
                  <p className="font-display text-xl font-bold text-[#0F172A] tabular-nums">
                    {job.vacancies}
                  </p>
                  <p className="text-[11px] text-[#6B7280]">
                    {job.confirmedCount || 0} {t('jobDetail.confirmed')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B7280]">{t('jobDetail.experience')}</p>
                  <p className="font-display text-base font-bold text-[#0F172A] mt-1">
                    {tr?.experienceRequired || job.experienceRequired}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B7280]">{t('jobDetail.deadline')}</p>
                  <p className="font-display text-base font-bold text-[#0F172A] mt-1">
                    {formatDateLocale(job.applicationDeadline, lang)}
                  </p>
                </div>
              </div>

              {/* Dedicated Voice Assistant to explain this job's real translated database details */}
              <JobVoiceExplainer job={job} translatedJob={tr} />

              <div>
                <h2 className="font-display text-base font-bold text-[#080B55]">
                  {t('jobDetail.description')}
                </h2>
                <p className="mt-2 text-sm text-[#374151] leading-relaxed">{descriptionText}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-[#374151]">
                <div className="flex items-start gap-2.5">
                  <Calendar className="w-4 h-4 text-[#17165F] mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-[#0F172A]">{t('jobDetail.duration')}</p>
                    <p className="text-xs text-[#6B7280]">
                      {formatDateLocale(job.startDate, lang)} – {formatDateLocale(job.endDate, lang)}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-[#17165F] mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-[#0F172A]">{t('jobDetail.workingHours')}</p>
                    <p className="text-xs text-[#6B7280]">{tr?.workingHours || job.workingHours}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Utensils className="w-4 h-4 text-[#17165F] mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-[#0F172A]">{t('jobDetail.food')}</p>
                    <p className="text-xs text-[#6B7280]">
                      {job.foodProvided ? t('jobDetail.foodYes') : t('jobDetail.notIncluded')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Home className="w-4 h-4 text-[#17165F] mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-[#0F172A]">{t('jobDetail.accommodation')}</p>
                    <p className="text-xs text-[#6B7280]">
                      {job.accommodationProvided ? t('jobDetail.accYes') : t('jobDetail.notIncluded')}
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <h2 className="font-display text-base font-bold text-[#080B55]">
                  {t('jobDetail.requiredSkills')}
                </h2>
                <p className="mt-2 text-sm text-[#374151]">{skillsList.join(' · ')}</p>
              </div>

              {instructionsText && (
                <div className="rounded-lg bg-[#F5F6FA] border border-[#E5E7EB] p-4">
                  <h2 className="font-display text-sm font-bold text-[#080B55]">
                    {t('jobDetail.additionalInstructions')}
                  </h2>
                  <p className="mt-1 text-xs text-[#4B5563] leading-relaxed">{instructionsText}</p>
                </div>
              )}

              <div>
                <h2 className="font-display text-base font-bold text-[#080B55]">
                  {t('jobDetail.workSiteLocation')}
                </h2>
                <div className="mt-2 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="w-5 h-5 text-[#080B55] mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-[#080B55]">{locationText}</p>
                      <p className="text-xs text-[#4B5563] mt-0.5">
                        {cityText}, {tr?.state || job.state} · {t('jobDetail.approxDistance', { km: job.distanceKm })}
                        {job.gpsCoords ? ` · GPS: ${job.gpsCoords}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-[#17165F] font-medium shrink-0">
                    {t('jobDetail.mapNotice')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <aside className="lg:col-span-4 space-y-5">
          <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#080B55]">
              {t('jobDetail.applyHeading')}
            </h2>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {t('jobDetail.noteLabel')}
              </label>
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={applied}
                placeholder={t('jobDetail.notePlaceholder')}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm disabled:bg-[#F5F6FA]"
              />
            </div>
            <button
              type="button"
              disabled={applied}
              onClick={handleApply}
              className={`w-full rounded-lg px-5 py-3 text-sm font-bold transition-colors ${
                applied
                  ? 'bg-[#E5E7EB] text-[#6B7280] cursor-not-allowed'
                  : 'bg-[#FFC928] text-[#080B55] hover:bg-[#F0B810]'
              }`}
            >
              {applied ? t('jobDetail.submittedBtn') : t('jobDetail.applyBtn')}
            </button>
            <button
              type="button"
              onClick={handleToggleSave}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-4 py-2.5 text-sm font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
            >
              <Bookmark className={`w-4 h-4 ${saved ? 'fill-[#080B55]' : ''}`} />
              {saved ? t('jobDetail.savedJob') : t('jobDetail.saveJob')}
            </button>
          </div>

          {employerInfo && (
            <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-lg bg-[#080B55] text-white flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[#0F172A] truncate">
                    <DynText text={employerInfo.businessName} mode="name" />
                  </p>
                  <p className="text-xs text-[#6B7280]">
                    <DynText text={employerInfo.businessCategory} mode="text" />
                  </p>
                </div>
              </div>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                {employerInfo.description ? (
                  <DynText text={employerInfo.description} mode="mixed" />
                ) : (
                  t('jobDetail.defaultEmployerDesc')
                )}
              </p>
              <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between text-xs gap-2">
                <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  {t('jobDetail.verification')}:{' '}
                  <DynText text={employerInfo.verificationStatus} mode="text" />
                </span>
                <span className="inline-flex items-center gap-1 text-[#6B7280] shrink-0">
                  <Users className="w-3.5 h-3.5" />{' '}
                  <DynText text={employerInfo.city} mode="name" />
                </span>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
