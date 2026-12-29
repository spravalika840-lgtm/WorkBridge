import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  Bookmark,
  Briefcase,
  CheckSquare,
  Clock,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquare,
  Search,
  Settings,
  User,
  Wallet,
  Zap,
  Upload,
} from 'lucide-react';
import type {
  AttendanceRecord,
  ComplaintItem,
  JobApplication,
  JobCategory,
  JobPosting,
  NotificationItem,
  PaymentRecord,
  WageRecord,
  WorkerProfile,
} from '../../../shared/types.ts';
import { DashboardLayout, type SidebarNavItem } from '../../components/layout/DashboardLayout.tsx';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  JobCard,
  KpiCard,
  LoadingRows,
  Modal,
  ReceiptPrintModal,
  StatusLabel,
} from '../../components/ui/Primitives.tsx';
import { JobVoiceExplainer } from '../../components/JobVoiceExplainer.tsx';
import { LanguageSelect } from '../../components/ui/SessionControls.tsx';
import { apiFetch, formatDate, formatINR } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';

interface WorkerDashboardData {
  stats: {
    totalApplications: number;
    pendingApplications: number;
    selectedJobs: number;
    activeAssignments: number;
    completedJobs: number;
    totalWorkingDays: number;
    paidWages: number;
    pendingWages: number;
  };
  profileCompletion: number;
  recommendedJobs: JobPosting[];
  nearbyJobs: JobPosting[];
  urgentJobs: JobPosting[];
  recentApplications: JobApplication[];
  notifications: NotificationItem[];
  savedJobIds: string[];
}

export function WorkerPortal() {
  const { user, refreshUser } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [section, setSection] = useState('dashboard');
  const [dash, setDash] = useState<WorkerDashboardData | null>(null);
  const [profile, setProfile] = useState<WorkerProfile | null>(null);
  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [allJobs, setAllJobs] = useState<JobPosting[]>([]);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [savedJobs, setSavedJobs] = useState<JobPosting[]>([]);
  const [assignments, setAssignments] = useState<Array<JobApplication & { wage?: WageRecord }>>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [wages, setWages] = useState<WageRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentRecord | null>(null);
  const [cancelAppId, setCancelAppId] = useState<string | null>(null);
  const [explainJob, setExplainJob] = useState<JobPosting | null>(null);

  // Form states
  const [skillsInput, setSkillsInput] = useState('');
  const [locsInput, setLocsInput] = useState('');
  const [docForm, setDocForm] = useState({ docType: 'Government ID Proof', docNumber: '', fileName: '' });
  const [complaintForm, setComplaintForm] = useState({ subject: '', description: '', priority: 'Medium' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, pRes, cRes, jRes, aRes, sRes, wRes, attRes, wgRes, nRes, cmpRes] =
        await Promise.all([
          apiFetch<WorkerDashboardData>('/api/worker/dashboard'),
          apiFetch<{ profile: WorkerProfile }>('/api/worker/profile'),
          apiFetch<{ categories: JobCategory[] }>('/api/categories'),
          apiFetch<{ jobs: JobPosting[] }>('/api/jobs'),
          apiFetch<{ applications: JobApplication[] }>('/api/worker/applications'),
          apiFetch<{ jobs: JobPosting[] }>('/api/worker/saved-jobs'),
          apiFetch<{ assignments: Array<JobApplication & { wage?: WageRecord }> }>('/api/worker/work'),
          apiFetch<{ records: AttendanceRecord[] }>('/api/worker/attendance'),
          apiFetch<{ wages: WageRecord[]; payments: PaymentRecord[] }>('/api/worker/wages'),
          apiFetch<{ notifications: NotificationItem[] }>('/api/worker/notifications'),
          apiFetch<{ complaints: ComplaintItem[] }>('/api/worker/complaints'),
        ]);
      setDash(dRes);
      setProfile(pRes.profile);
      setSkillsInput(pRes.profile.skills.join(', '));
      setLocsInput(pRes.profile.preferredLocations.join(', '));
      setCategories(cRes.categories.filter((c) => c.isActive));
      setAllJobs(jRes.jobs);
      setApplications(aRes.applications);
      setSavedJobs(sRes.jobs);
      setAssignments(wRes.assignments);
      setAttendance(attRes.records);
      setWages(wgRes.wages);
      setPayments(wgRes.payments);
      setNotifications(nRes.notifications);
      setComplaints(cmpRes.complaints);
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Failed to load worker data.', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Sync tab from ?tab= query param or Voice Assistant event
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam) {
      setSection(tabParam === 'complaints' ? 'support' : tabParam);
    }
  }, [searchParams]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ portal?: string; tab?: string }>).detail;
      if (detail?.portal === 'worker' && detail.tab) {
        setSection(detail.tab === 'complaints' ? 'support' : detail.tab);
      }
    };
    window.addEventListener('wb:navigate-tab', handler);
    return () => window.removeEventListener('wb:navigate-tab', handler);
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: t('worker.dashboard'), icon: LayoutDashboard },
    { id: 'profile', label: t('worker.profile'), icon: User },
    { id: 'find', label: t('worker.find_jobs'), icon: Search },
    { id: 'nearby', label: t('portal.nearby'), icon: MapPin },
    { id: 'urgent', label: t('nav.urgentJobs'), icon: Zap, badge: dash?.urgentJobs.length },
    { id: 'applications', label: t('worker.applications'), icon: FileText },
    { id: 'saved', label: t('worker.saved'), icon: Bookmark },
    { id: 'work', label: t('worker.work'), icon: Briefcase },
    { id: 'attendance', label: t('worker.attendance'), icon: CheckSquare },
    { id: 'wages', label: t('worker.wages'), icon: Wallet },
    { id: 'notifications', label: t('worker.notifications'), icon: Bell, badge: unreadCount },
    { id: 'support', label: t('worker.complaints'), icon: MessageSquare },
    { id: 'settings', label: t('portal.settings'), icon: Settings },
  ];

  const appliedJobIds = new Set(
    applications.filter((a) => a.status !== 'Cancelled').map((a) => a.jobId),
  );

  const handleApply = async (job: JobPosting) => {
    try {
      await apiFetch(`/api/worker/jobs/${job.id}/apply`, { method: 'POST', body: JSON.stringify({}) });
      setFeedback({ msg: `Applied for "${job.title}".`, type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not apply.', type: 'error' });
    }
  };

  const handleCancelApplication = async () => {
    if (!cancelAppId) return;
    try {
      await apiFetch(`/api/worker/applications/${cancelAppId}`, { method: 'DELETE' });
      setFeedback({ msg: 'Application cancelled.', type: 'info' });
      setCancelAppId(null);
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Unable to cancel.', type: 'error' });
      setCancelAppId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await apiFetch('/api/worker/profile', {
        method: 'PUT',
        body: JSON.stringify({
          dateOfBirth: profile.dateOfBirth,
          gender: profile.gender,
          address: profile.address,
          city: profile.city,
          state: profile.state,
          pinCode: profile.pinCode,
          gpsLabel: profile.gpsLabel,
          primaryCategoryId: profile.primaryCategoryId,
          experienceYears: Number(profile.experienceYears),
          expectedDailyWage: Number(profile.expectedDailyWage),
          availabilityStatus: profile.availabilityStatus,
          skills: skillsInput.split(',').map((s) => s.trim()).filter(Boolean),
          preferredLocations: locsInput.split(',').map((s) => s.trim()).filter(Boolean),
          notificationPreferences: profile.notificationPreferences,
        }),
      });
      await refreshUser();
      await loadAll();
      setFeedback({ msg: 'Profile updated successfully.', type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not update profile.', type: 'error' });
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation || !profile) {
      setFeedback({ msg: 'Browser location permission unavailable. Enter address manually.', type: 'info' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setProfile({
          ...profile,
          gpsLabel: `${pos.coords.latitude.toFixed(4)}° N, ${pos.coords.longitude.toFixed(4)}° E`,
        });
        setFeedback({ msg: 'Location coordinates captured. Save profile to persist.', type: 'success' });
      },
      () => setFeedback({ msg: 'Location permission denied.', type: 'info' }),
    );
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/worker/documents', {
        method: 'POST',
        body: JSON.stringify(docForm),
      });
      setDocForm({ docType: 'Government ID Proof', docNumber: '', fileName: '' });
      setFeedback({ msg: 'Document record added for Verification Manager review.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Upload failed.', type: 'error' });
    }
  };

  const handleCheckIn = async (jobId: string) => {
    try {
      await apiFetch('/api/worker/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ jobId }),
      });
      setFeedback({ msg: 'Check-in logged for today.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Check-in failed.', type: 'error' });
    }
  };

  const handleCheckOut = async (jobId: string) => {
    try {
      await apiFetch('/api/worker/attendance/check-out', {
        method: 'POST',
        body: JSON.stringify({ jobId }),
      });
      setFeedback({ msg: 'Check-out logged and shift hours updated.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Check-out failed.', type: 'error' });
    }
  };

  const handleConfirmComplete = async (jobId: string) => {
    try {
      await apiFetch(`/api/worker/work/${jobId}/confirm-completion`, { method: 'POST' });
      setFeedback({ msg: 'Work completion confirmed.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not confirm.', type: 'error' });
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/worker/complaints', {
        method: 'POST',
        body: JSON.stringify(complaintForm),
      });
      setComplaintForm({ subject: '', description: '', priority: 'Medium' });
      setFeedback({ msg: 'Complaint ticket submitted to Support Manager.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Failed to submit ticket.', type: 'error' });
    }
  };

  const markRead = async (id: string) => {
    try {
      await apiFetch(`/api/worker/notifications/${id}/read`, { method: 'PATCH' });
      await loadAll();
    } catch {
      // ignore
    }
  };

  return (
    <DashboardLayout
      portalTitle={t('footer.workerPortal')}
      items={navItems}
      activeId={section}
      onSelect={setSection}
    >
      <div className="space-y-6">
        {feedback && (
          <FeedbackBanner
            message={feedback.msg}
            type={feedback.type}
            onClose={() => setFeedback(null)}
          />
        )}

        {loading && !dash ? (
          <LoadingRows count={5} />
        ) : (
          <>
            {/* DASHBOARD */}
            {section === 'dashboard' && dash && (
              <div className="space-y-6">
                <div className="rounded-2xl bg-[#080B55] text-white p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-bold">
                      {t('portal.welcome', { name: user?.fullName || '' })}
                    </h2>
                    <p className="text-sm text-white/75 mt-1">
                      {t('wp.verificationStatus')} <strong className="text-[#FFC928] capitalize">{profile?.verificationStatus}</strong> · {t('wp.profileCompletion')} <strong className="text-[#FFC928] tabular-nums">{dash.profileCompletion}%</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSection('profile')}
                      className="rounded-lg border border-white/30 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      {t('wp.completeProfile')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('urgent')}
                      className="rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810]"
                    >
                      {t('wp.viewUrgentJobs')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <KpiCard label={t('wp.kpiTotalApps')} value={dash.stats.totalApplications} />
                  <KpiCard label={t('wp.kpiPendingApps')} value={dash.stats.pendingApplications} accent="amber" />
                  <KpiCard label={t('wp.kpiSelectedActive')} value={dash.stats.selectedJobs} accent="green" />
                  <KpiCard label={t('wp.kpiCompletedJobs')} value={dash.stats.completedJobs} />
                  <KpiCard label={t('wp.kpiWorkingDays')} value={dash.stats.totalWorkingDays} />
                  <KpiCard label={t('wp.kpiPaidWages')} value={formatINR(dash.stats.paidWages)} accent="green" />
                  <KpiCard label={t('wp.kpiPendingWages')} value={formatINR(dash.stats.pendingWages)} accent="gold" />
                  <KpiCard label={t('wp.kpiProfileComp')} value={`${dash.profileCompletion}%`} />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 space-y-4">
                    <h3 className="font-display text-lg font-bold text-[#080B55]">{t('wp.recommendedJobs')}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {dash.recommendedJobs.slice(0, 2).map((job) => (
                        <JobCard
                          key={job.id}
                          job={job}
                          compact
                          applied={appliedJobIds.has(job.id)}
                          onView={(j) => navigate(`/jobs/${j.id}`)}
                          onApply={handleApply}
                          onExplain={setExplainJob}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="lg:col-span-5 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
                    <h3 className="font-display text-base font-bold text-[#080B55]">{t('wp.recentApplications')}</h3>
                    {dash.recentApplications.length === 0 ? (
                      <p className="text-sm text-[#6B7280]">{t('wp.noAppsYet')}</p>
                    ) : (
                      <ul className="divide-y divide-[#E5E7EB]">
                        {dash.recentApplications.map((a) => (
                          <li key={a.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                            <div className="min-w-0">
                              <p className="font-semibold text-[#0F172A] truncate">{a.job?.title || 'Job'}</p>
                              <p className="text-xs text-[#6B7280]">{t('wp.appliedOn')} {formatDate(a.appliedAt)}</p>
                            </div>
                            <StatusLabel status={a.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* MY PROFILE */}
            {section === 'profile' && profile && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveProfile}
                  className="lg:col-span-8 rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-bold text-[#080B55]">
                      {t('wp.workerProfileTitle', { code: profile.workerCode })}
                    </h2>
                    <StatusLabel status={profile.verificationStatus} />
                  </div>
                  <div className="h-2 rounded-full bg-[#E5E7EB] overflow-hidden">
                    <div
                      className="h-full bg-[#FFC928]"
                      style={{ width: `${dash?.profileCompletion || 0}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.dob')}</label>
                      <input
                        type="date"
                        value={profile.dateOfBirth}
                        onChange={(e) => setProfile({ ...profile, dateOfBirth: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.gender')}</label>
                      <select
                        value={profile.gender}
                        onChange={(e) => setProfile({ ...profile, gender: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                      >
                        <option value="">{t('wp.select')}</option>
                        <option value="Male">{t('wp.male')}</option>
                        <option value="Female">{t('wp.female')}</option>
                        <option value="Other">{t('wp.other')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.availability')}</label>
                      <select
                        value={profile.availabilityStatus}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            availabilityStatus: e.target.value as WorkerProfile['availabilityStatus'],
                          })
                        }
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                      >
                        <option value="available">{t('wp.availNow')}</option>
                        <option value="busy">{t('wp.availBusy')}</option>
                        <option value="unavailable">{t('wp.availUnavailable')}</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.address')}</label>
                    <input
                      type="text"
                      value={profile.address}
                      onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.city')}</label>
                      <input
                        type="text"
                        value={profile.city}
                        onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.state')}</label>
                      <input
                        type="text"
                        value={profile.state}
                        onChange={(e) => setProfile({ ...profile, state: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.pinCode')}</label>
                      <input
                        type="text"
                        value={profile.pinCode}
                        onChange={(e) => setProfile({ ...profile, pinCode: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.gpsOptional')}</label>
                      <input
                        type="text"
                        value={profile.gpsLabel || ''}
                        onChange={(e) => setProfile({ ...profile, gpsLabel: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleCaptureGps}
                      className="rounded-lg border border-[#080B55] px-4 py-2 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA] whitespace-nowrap"
                    >
                      {t('wp.useCurrentGps')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.primaryCategory')}</label>
                      <select
                        value={profile.primaryCategoryId}
                        onChange={(e) => setProfile({ ...profile, primaryCategoryId: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.experienceYears')}</label>
                      <input
                        type="number"
                        min={0}
                        value={profile.experienceYears}
                        onChange={(e) =>
                          setProfile({ ...profile, experienceYears: Number(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.expectedDailyWage')}</label>
                      <input
                        type="number"
                        min={100}
                        value={profile.expectedDailyWage}
                        onChange={(e) =>
                          setProfile({ ...profile, expectedDailyWage: Number(e.target.value) })
                        }
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.skillsComma')}</label>
                    <input
                      type="text"
                      value={skillsInput}
                      onChange={(e) => setSkillsInput(e.target.value)}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.preferredLocsComma')}</label>
                    <input
                      type="text"
                      value={locsInput}
                      onChange={(e) => setLocsInput(e.target.value)}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#FFC928] px-6 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
                  >
                    {t('wp.saveProfile')}
                  </button>
                </form>

                <div className="lg:col-span-4 space-y-5">
                  <form
                    onSubmit={handleUploadDoc}
                    className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3"
                  >
                    <h3 className="font-display text-base font-bold text-[#080B55] flex items-center gap-2">
                      <Upload className="w-4 h-4" /> {t('wp.identityDocs')}
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      {t('wp.identityDocsHint')}
                    </p>
                    <select
                      value={docForm.docType}
                      onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                    >
                      <option value="Government ID Proof">Government ID Proof</option>
                      <option value="Driving License">Driving License</option>
                      <option value="Trade Skill Certificate">Trade Skill Certificate</option>
                    </select>
                    <input
                      type="text"
                      required
                      placeholder={t('wp.docRefPlaceholder')}
                      value={docForm.docNumber}
                      onChange={(e) => setDocForm({ ...docForm, docNumber: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder={t('wp.docFilePlaceholder')}
                      value={docForm.fileName}
                      onChange={(e) => setDocForm({ ...docForm, fileName: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-[#080B55] py-2 text-xs font-semibold text-white hover:bg-[#17165F]"
                    >
                      {t('wp.submitForVerification')}
                    </button>
                  </form>

                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
                    <h3 className="font-display text-sm font-bold text-[#080B55]">{t('wp.submittedDocs')}</h3>
                    {profile.documents.length === 0 ? (
                      <p className="text-xs text-[#6B7280]">{t('wp.noDocsUploaded')}</p>
                    ) : (
                      <ul className="space-y-2.5">
                        {profile.documents.map((d) => (
                          <li key={d.id} className="text-xs border-b border-[#F1F5F9] pb-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-[#0F172A] truncate">{d.docType}</p>
                              <p className="font-mono text-[#6B7280]">{d.docNumberMasked}</p>
                            </div>
                            <StatusLabel status={d.verificationStatus} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Language Preference inside My Profile */}
                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-2.5">
                    <h3 className="font-display text-sm font-bold text-[#080B55]">{t('dash.languagePref')}</h3>
                    <p className="text-xs text-[#6B7280]">{t('dash.languageHint')}</p>
                    <LanguageSelect id="worker-profile-lang" compact />
                  </div>

                  {/* Prominent Sign Out inside My Profile */}
                  <div className="rounded-xl bg-white border border-red-200 p-5 space-y-2.5">
                    <h3 className="font-display text-sm font-bold text-red-700">{t('logout.profileHeading')}</h3>
                    <p className="text-xs text-[#6B7280]">{t('logout.profileHint')}</p>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('wb:request-logout'))}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700"
                    >
                      <LogOut className="w-4 h-4" /> {t('nav.signOut')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* FIND / NEARBY / URGENT JOBS */}
            {(section === 'find' || section === 'nearby' || section === 'urgent') && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
                  <h2 className="font-display text-xl font-bold text-[#080B55]">
                    {section === 'urgent'
                      ? t('wp.urgentAlertsTitle')
                      : section === 'nearby'
                        ? t('wp.nearbyTitle')
                        : t('wp.searchAllJobsTitle')}
                  </h2>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('wp.filterPlaceholder')}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm w-full sm:w-72"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {(section === 'urgent'
                    ? allJobs.filter((j) => j.isUrgent)
                    : section === 'nearby'
                      ? [...allJobs].sort((a, b) => a.distanceKm - b.distanceKm)
                      : allJobs
                  )
                    .filter(
                      (j) =>
                        !searchQuery.trim() ||
                        j.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        j.city.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        j.requiredSkills.some((s) =>
                          s.toLowerCase().includes(searchQuery.toLowerCase()),
                        ),
                    )
                    .map((job) => (
                      <JobCard
                        key={job.id}
                        job={job}
                        applied={appliedJobIds.has(job.id)}
                        onView={(j) => navigate(`/jobs/${j.id}`)}
                        onApply={handleApply}
                        onExplain={setExplainJob}
                      />
                    ))}
                </div>
              </div>
            )}

            {/* MY APPLICATIONS */}
            {section === 'applications' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('wp.colJobTitle')}</th>
                      <th className="px-4 py-3">{t('wp.colEmployer')}</th>
                      <th className="px-4 py-3">{t('wp.colWage')}</th>
                      <th className="px-4 py-3">{t('wp.colApplied')}</th>
                      <th className="px-4 py-3">{t('wp.colStatus')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colAction')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {applications.map((a) => (
                      <tr key={a.id} className="hover:bg-[#F9FAFB]">
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">{a.job?.title}</td>
                        <td className="px-4 py-3 text-[#4B5563]">{a.job?.employerName}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{formatINR(a.job?.dailyWage || 0)}{t('jobs.perDay')}</td>
                        <td className="px-4 py-3 text-xs text-[#6B7280]">{formatDate(a.appliedAt)}</td>
                        <td className="px-4 py-3"><StatusLabel status={a.status} /></td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {a.job && (
                            <button
                              type="button"
                              onClick={() => navigate(`/jobs/${a.job!.id}`)}
                              className="text-xs font-semibold text-[#17165F] hover:underline"
                            >
                              {t('common.view')}
                            </button>
                          )}
                          {['Applied', 'Under Review', 'Shortlisted'].includes(a.status) && (
                            <button
                              type="button"
                              onClick={() => setCancelAppId(a.id)}
                              className="text-xs font-semibold text-[#DC2626] hover:underline"
                            >
                              {t('cancel')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {applications.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[#6B7280]">
                          {t('wp.noAppsTable')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* SAVED JOBS */}
            {section === 'saved' &&
              (savedJobs.length === 0 ? (
                <EmptyState
                  title={t('wp.noSavedTitle')}
                  description={t('wp.noSavedDesc')}
                  actionLabel={t('wp.browseJobs')}
                  onAction={() => setSection('find')}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {savedJobs.map((job) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      applied={appliedJobIds.has(job.id)}
                      onView={(j) => navigate(`/jobs/${j.id}`)}
                      onApply={handleApply}
                      onExplain={setExplainJob}
                    />
                  ))}
                </div>
              ))}

            {/* MY WORK */}
            {section === 'work' && (
              <div className="space-y-4">
                {assignments.length === 0 ? (
                  <EmptyState
                    title={t('wp.noWorkTitle')}
                    description={t('wp.noWorkDesc')}
                  />
                ) : (
                  assignments.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl bg-white border border-[#E5E7EB] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-3">
                          <h3 className="font-display text-lg font-bold text-[#080B55]">
                            {item.job?.title}
                          </h3>
                          <StatusLabel status={item.status} />
                        </div>
                        <p className="text-sm text-[#4B5563]">
                          {item.job?.employerName} · {item.job?.locationLabel}
                        </p>
                        <p className="text-xs text-[#6B7280] tabular-nums">
                          {formatDate(item.job?.startDate || '')} – {formatDate(item.job?.endDate || '')} · {formatINR(item.job?.dailyWage || 0)}{t('jobs.perDay')}
                        </p>
                      </div>
                      {item.status === 'Selected' && item.job && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleCheckIn(item.job!.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#080B55] px-4 py-2 text-xs font-semibold text-white hover:bg-[#17165F]"
                          >
                            <Clock className="w-3.5 h-3.5" /> {t('wp.checkIn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCheckOut(item.job!.id)}
                            className="rounded-lg border border-[#080B55] px-4 py-2 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
                          >
                            {t('wp.checkOut')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmComplete(item.job!.id)}
                            className="rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810]"
                          >
                            {t('wp.confirmCompleted')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* ATTENDANCE */}
            {section === 'attendance' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('wp.colDate')}</th>
                      <th className="px-4 py-3">{t('wp.colJob')}</th>
                      <th className="px-4 py-3">{t('wp.colCheckIn')}</th>
                      <th className="px-4 py-3">{t('wp.colCheckOut')}</th>
                      <th className="px-4 py-3">{t('wp.colHours')}</th>
                      <th className="px-4 py-3">{t('wp.colStatus')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {attendance.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.workDate}</td>
                        <td className="px-4 py-3 font-medium text-[#0F172A]">{r.jobTitle}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.checkIn || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.checkOut || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.hoursWorked} hrs</td>
                        <td className="px-4 py-3"><StatusLabel status={r.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* WAGE HISTORY */}
            {section === 'wages' && (
              <div className="space-y-6">
                <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                  <div className="px-5 py-4 border-b border-[#E5E7EB]">
                    <h2 className="font-display text-base font-bold text-[#080B55]">{t('wp.wageSummaryTitle')}</h2>
                    <p className="text-xs text-[#6B7280]">{t('wp.wageFormula')}</p>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-3">{t('wp.colJob')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colDailyWage')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colDays')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colAdj')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colGross')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colPaid')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colPending')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {wages.map((w) => (
                        <tr key={w.id}>
                          <td className="px-4 py-3 font-medium text-[#0F172A]">{w.jobTitle}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(w.dailyWage)}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{w.approvedDays}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(w.adjustmentAmount)}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatINR(w.grossPayable)}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#16A34A] tabular-nums">{formatINR(w.paidAmount)}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#B45309] tabular-nums">{formatINR(w.pendingAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                  <div className="px-5 py-4 border-b border-[#E5E7EB]">
                    <h2 className="font-display text-base font-bold text-[#080B55]">{t('wp.receiptsTitle')}</h2>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-3">{t('wp.colReceipt')}</th>
                        <th className="px-4 py-3">{t('wp.colEmployer')}</th>
                        <th className="px-4 py-3">{t('wp.colMethod')}</th>
                        <th className="px-4 py-3">{t('wp.colDate')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colAmount')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colAction')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3 font-mono text-xs">{p.receiptNo}</td>
                          <td className="px-4 py-3">{p.employerName}</td>
                          <td className="px-4 py-3 text-xs">{p.paymentMethod}</td>
                          <td className="px-4 py-3 text-xs text-[#6B7280]">{formatDate(p.recordedAt)}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-[#16A34A] tabular-nums">
                            {formatINR(p.amount)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedReceipt(p)}
                              className="text-xs font-semibold text-[#080B55] hover:underline"
                            >
                              {t('wp.viewReceipt')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* NOTIFICATIONS */}
            {section === 'notifications' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] divide-y divide-[#E5E7EB]">
                {notifications.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#6B7280]">{t('wp.noNotifs')}</p>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="p-5 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs font-medium text-[#17165F]">
                          {n.category} · {formatDate(n.createdAt)}
                        </p>
                        <h3 className={`text-sm mt-0.5 ${n.isRead ? 'font-medium text-[#374151]' : 'font-bold text-[#080B55]'}`}>
                          {n.title}
                        </h3>
                        <p className="text-xs text-[#6B7280] mt-1">{n.message}</p>
                      </div>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markRead(n.id)}
                          className="text-xs font-semibold text-[#080B55] hover:underline shrink-0"
                        >
                          {t('wp.markRead')}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* SUPPORT */}
            {section === 'support' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSubmitComplaint}
                  className="lg:col-span-5 rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4"
                >
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('wp.submitComplaintTitle')}</h2>
                  <input
                    type="text"
                    required
                    placeholder={t('wp.subjectPlaceholder')}
                    value={complaintForm.subject}
                    onChange={(e) => setComplaintForm({ ...complaintForm, subject: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                  />
                  <select
                    value={complaintForm.priority}
                    onChange={(e) => setComplaintForm({ ...complaintForm, priority: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                  >
                    <option value="Low">{t('wp.priorityLow')}</option>
                    <option value="Medium">{t('wp.priorityMedium')}</option>
                    <option value="High">{t('wp.priorityHigh')}</option>
                  </select>
                  <textarea
                    rows={4}
                    required
                    placeholder={t('wp.complaintDescPlaceholder')}
                    value={complaintForm.description}
                    onChange={(e) => setComplaintForm({ ...complaintForm, description: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#FFC928] py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
                  >
                    {t('wp.submitTicket')}
                  </button>
                </form>
                <div className="lg:col-span-7 rounded-xl bg-white border border-[#E5E7EB] divide-y divide-[#E5E7EB]">
                  {complaints.map((c) => (
                    <div key={c.id} className="p-5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-[#6B7280]">{c.ticketNo}</span>
                        <StatusLabel status={c.status} />
                      </div>
                      <h3 className="text-sm font-bold text-[#0F172A]">{c.subject}</h3>
                      <p className="text-xs text-[#4B5563]">{c.description}</p>
                      {c.resolutionNote && (
                        <p className="text-xs text-[#16A34A] pt-1">{t('wp.resolution')} {c.resolutionNote}</p>
                      )}
                    </div>
                  ))}
                  {complaints.length === 0 && (
                    <p className="p-8 text-center text-sm text-[#6B7280]">{t('wp.noTickets')}</p>
                  )}
                </div>
              </div>
            )}

            {/* SETTINGS */}
            {section === 'settings' && profile && (
              <div className="space-y-5 max-w-xl">
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#080B55]">{t('dash.languagePref')}</h2>
                  <p className="text-xs text-[#6B7280]">{t('dash.languageHint')}</p>
                  <LanguageSelect id="worker-settings-lang" />
                </div>
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
                  <h2 className="font-display text-lg font-bold text-[#080B55]">{t('wp.notifPrefsTitle')}</h2>
                {(
                  [
                    ['jobAlerts', t('wp.prefJobAlerts')],
                    ['urgentAlerts', t('wp.prefUrgentAlerts')],
                    ['applicationUpdates', t('wp.prefAppUpdates')],
                    ['wageUpdates', t('wp.prefWageUpdates')],
                    ['smsEnabled', t('wp.prefSmsEnabled')],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-4 text-sm text-[#374151] py-1">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={profile.notificationPreferences[key]}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          notificationPreferences: {
                            ...profile.notificationPreferences,
                            [key]: e.target.checked,
                          },
                        })
                      }
                      className="accent-[#080B55] h-4 w-4"
                    />
                  </label>
                ))}
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  className="rounded-lg bg-[#080B55] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#17165F]"
                >
                  {t('wp.savePreferences')}
                </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <Modal
        open={Boolean(explainJob)}
        title={t('jobCard.explainModalTitle')}
        onClose={() => setExplainJob(null)}
        maxWidth="max-w-2xl"
      >
        {explainJob && <JobVoiceExplainer job={explainJob} autoPlay compact />}
      </Modal>
      <ConfirmDialog
        open={Boolean(cancelAppId)}
        title={t('wp.cancelAppTitle')}
        description={t('wp.cancelAppDesc')}
        confirmLabel={t('wp.cancelAppConfirm')}
        destructive
        onConfirm={handleCancelApplication}
        onCancel={() => setCancelAppId(null)}
      />
      <ReceiptPrintModal payment={selectedReceipt} onClose={() => setSelectedReceipt(null)} />
    </DashboardLayout>
  );
}
