import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  CheckSquare,
  Download,
  FileText,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Pencil,
  PlusCircle,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  Zap,
  Upload,
} from 'lucide-react';
import type {
  AttendanceRecord,
  BulkRecruitmentRequest,
  ComplaintItem,
  EmployerProfile,
  JobApplication,
  JobCategory,
  JobPosting,
  NotificationItem,
  PaymentRecord,
  UrgentRecruitmentRequest,
  WageRecord,
} from '../../../shared/types.ts';
import { DashboardLayout, type SidebarNavItem } from '../../components/layout/DashboardLayout.tsx';
import {
  EmptyState,
  FeedbackBanner,
  KpiCard,
  LoadingRows,
  Modal,
  ReceiptPrintModal,
  StatusLabel,
} from '../../components/ui/Primitives.tsx';
import { SupportChatPanel } from '../../components/SupportChatPanel.tsx';
import { LanguageSelect } from '../../components/ui/SessionControls.tsx';
import { apiFetch, downloadCsvFile, formatDate, formatINR } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { DynText } from '../../lib/dynamicTranslator.tsx';

interface EmployerDashboardData {
  profile: EmployerProfile;
  stats: {
    totalJobsPosted: number;
    activeJobs: number;
    closedJobs: number;
    totalApplications: number;
    workersSelected: number;
    workersRequired: number;
    workersConfirmed: number;
    remainingVacancies: number;
    urgentRequests: number;
    bulkRequests: number;
    activeAssignments: number;
    attendanceLogs: number;
    totalPayable: number;
    totalPaid: number;
    totalPending: number;
  };
  recentApplications: JobApplication[];
  activeJobList: JobPosting[];
  bulkRequests: BulkRecruitmentRequest[];
  notifications: NotificationItem[];
}

export function EmployerPortal() {
  const { user, refreshUser } = useAuth();
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const [section, setSection] = useState('dashboard');
  const [dash, setDash] = useState<EmployerDashboardData | null>(null);
  const [profile, setProfile] = useState<EmployerProfile | null>(null);
  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [workerDirectory, setWorkerDirectory] = useState<
    Array<{
      userId: string;
      fullName: string;
      workerCode: string;
      city: string;
      state: string;
      categoryName: string;
      skills: string[];
      experienceYears: number;
      expectedDailyWage: number;
      availabilityStatus: string;
      verificationStatus: string;
    }>
  >([]);
  const [urgentList, setUrgentList] = useState<UrgentRecruitmentRequest[]>([]);
  const [bulkList, setBulkList] = useState<BulkRecruitmentRequest[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [assignedWorkers, setAssignedWorkers] = useState<
    Array<{ jobId: string; jobTitle: string; workerUserId: string; workerName: string }>
  >([]);
  const [wages, setWages] = useState<WageRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [workerSearch, setWorkerSearch] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentRecord | null>(null);

  // Modals
  const [adjustWage, setAdjustWage] = useState<WageRecord | null>(null);
  const [adjustForm, setAdjustForm] = useState({ amount: 0, reason: '' });
  const [payWage, setPayWage] = useState<WageRecord | null>(null);
  const [payForm, setPayForm] = useState<{
    amount: number;
    paymentMethod: 'Cash' | 'Bank Transfer (Recorded)' | 'UPI (Recorded)';
    referenceNote: string;
  }>({ amount: 0, paymentMethod: 'UPI (Recorded)', referenceNote: '' });

  // Forms
  const [jobForm, setJobForm] = useState({
    title: '',
    categoryId: 'cat_construction',
    description: '',
    vacancies: 10,
    dailyWage: 800,
    paymentFrequency: 'Weekly',
    locationLabel: '',
    city: 'Bengaluru',
    state: 'Karnataka',
    startDate: '2027-01-05',
    endDate: '2027-01-30',
    workingHours: '8:00 AM – 5:00 PM',
    requiredSkills: 'Masonry, Safety',
    experienceRequired: '1+ Year',
    foodProvided: true,
    accommodationProvided: false,
    instructions: '',
    applicationDeadline: '2027-01-12',
    jobType: 'Daily Wage',
    isUrgent: false,
    isBulk: false,
    urgencyLevel: 'High',
  });
  const [docForm, setDocForm] = useState({ docType: 'GST Registration Certificate', docNumber: '', fileName: '' });
  const [attForm, setAttForm] = useState({
    jobId: '',
    workerUserId: '',
    workDate: new Date().toISOString().slice(0, 10),
    checkIn: '08:00',
    checkOut: '17:00',
    hoursWorked: 8,
    status: 'approved',
    notes: '',
  });
  const [complaintForm, setComplaintForm] = useState({ subject: '', description: '', priority: 'Medium' });
  const [bulkSelectedApps, setBulkSelectedApps] = useState<string[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, pRes, cRes, jRes, aRes, wRes, uRes, bRes, attRes, wgRes, nRes, cmpRes] =
        await Promise.all([
          apiFetch<EmployerDashboardData>('/api/employer/dashboard'),
          apiFetch<{ profile: EmployerProfile }>('/api/employer/profile'),
          apiFetch<{ categories: JobCategory[] }>('/api/categories'),
          apiFetch<{ jobs: JobPosting[] }>('/api/employer/jobs'),
          apiFetch<{ applications: JobApplication[] }>('/api/employer/applications'),
          apiFetch<{ workers: typeof workerDirectory }>('/api/employer/workers'),
          apiFetch<{ requests: UrgentRecruitmentRequest[] }>('/api/employer/urgent'),
          apiFetch<{ requests: BulkRecruitmentRequest[] }>('/api/employer/bulk'),
          apiFetch<{ records: AttendanceRecord[]; assignedWorkers: typeof assignedWorkers }>('/api/employer/attendance'),
          apiFetch<{ wages: WageRecord[]; payments: PaymentRecord[] }>('/api/employer/wages'),
          apiFetch<{ notifications: NotificationItem[] }>('/api/employer/notifications'),
          apiFetch<{ complaints: ComplaintItem[] }>('/api/employer/complaints'),
        ]);
      setDash(dRes);
      setProfile(pRes.profile);
      setCategories(cRes.categories.filter((c) => c.isActive));
      setJobs(jRes.jobs);
      setApplications(aRes.applications);
      setWorkerDirectory(wRes.workers);
      setUrgentList(uRes.requests);
      setBulkList(bRes.requests);
      setAttendance(attRes.records);
      setAssignedWorkers(attRes.assignedWorkers);
      if (attRes.assignedWorkers.length > 0 && !attForm.workerUserId) {
        setAttForm((prev) => ({
          ...prev,
          jobId: attRes.assignedWorkers[0].jobId,
          workerUserId: attRes.assignedWorkers[0].workerUserId,
        }));
      }
      setWages(wgRes.wages);
      setPayments(wgRes.payments);
      setNotifications(nRes.notifications);
      setComplaints(cmpRes.complaints);
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Failed to load employer workspace.', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [attForm.workerUserId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Sync tab from ?tab= query param or Voice Assistant event
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam) {
      const normalized =
        tabParam === 'jobs'
          ? 'manage-jobs'
          : tabParam === 'post_job'
            ? 'post-job'
            : tabParam === 'complaints'
              ? 'support'
              : tabParam;
      setSection(normalized);
    }
  }, [searchParams]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ portal?: string; tab?: string }>).detail;
      if (detail?.portal === 'employer' && detail.tab) {
        const normalized =
          detail.tab === 'jobs'
            ? 'manage-jobs'
            : detail.tab === 'post_job'
              ? 'post-job'
              : detail.tab === 'complaints'
                ? 'support'
                : detail.tab;
        setSection(normalized);
      }
    };
    window.addEventListener('wb:navigate-tab', handler);
    return () => window.removeEventListener('wb:navigate-tab', handler);
  }, []);

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: t('employer.dashboard'), icon: LayoutDashboard },
    { id: 'profile', label: t('employer.profile'), icon: Building2 },
    { id: 'post-job', label: t('employer.post_job'), icon: PlusCircle },
    { id: 'manage-jobs', label: t('employer.jobs'), icon: Briefcase },
    { id: 'applications', label: t('employer.applications'), icon: FileText, badge: applications.filter((a) => a.status === 'Applied').length },
    { id: 'worker-search', label: t('ep.workerSearchNav'), icon: Search },
    { id: 'shortlisted', label: t('ep.shortlistedNav'), icon: UserCheck },
    { id: 'selected', label: t('employer.workers'), icon: Users },
    { id: 'urgent', label: t('employer.urgent'), icon: Zap },
    { id: 'bulk', label: t('employer.bulk'), icon: Users },
    { id: 'attendance', label: t('employer.attendance'), icon: CheckSquare },
    { id: 'wages', label: t('employer.wages'), icon: Wallet },
    { id: 'payments', label: t('ep.paymentHistoryNav'), icon: FileText },
    { id: 'reports', label: t('admin.reports'), icon: BarChart3 },
    { id: 'notifications', label: t('employer.notifications'), icon: Bell },
    { id: 'support', label: t('employer.complaints'), icon: MessageSquare },
    { id: 'settings', label: t('portal.settings'), icon: Settings },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await apiFetch('/api/employer/profile', {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      await refreshUser();
      await loadAll();
      setFeedback({ msg: 'Business profile saved.', type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Save failed.', type: 'error' });
    }
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/employer/documents', {
        method: 'POST',
        body: JSON.stringify(docForm),
      });
      setDocForm({ docType: 'GST Registration Certificate', docNumber: '', fileName: '' });
      setFeedback({ msg: 'Business document submitted for verification.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Upload failed.', type: 'error' });
    }
  };

  const [editJob, setEditJob] = useState<JobPosting | null>(null);
  const [editJobForm, setEditJobForm] = useState({
    title: '',
    description: '',
    dailyWage: 0,
    vacancies: 1,
    locationLabel: '',
    city: '',
    workingHours: '',
    instructions: '',
    contactInfo: '',
  });

  const openEditJob = (job: JobPosting) => {
    setEditJob(job);
    setEditJobForm({
      title: job.title,
      description: job.description,
      dailyWage: job.dailyWage,
      vacancies: job.vacancies,
      locationLabel: job.locationLabel,
      city: job.city,
      workingHours: job.workingHours,
      instructions: job.instructions,
      contactInfo: job.contactInfo || '',
    });
  };

  const handleSaveResubmitJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editJob) return;
    try {
      await apiFetch(`/api/employer/jobs/${editJob.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editJobForm,
          dailyWage: Number(editJobForm.dailyWage),
          vacancies: Number(editJobForm.vacancies),
          resubmitForVerification: true,
        }),
      });
      setEditJob(null);
      setFeedback({ msg: t('ver.submittedForReview'), type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const handleCreateJob = async (status: 'active' | 'draft') => {
    try {
      const res = await apiFetch<{ job?: JobPosting }>('/api/employer/jobs', {
        method: 'POST',
        body: JSON.stringify({
          ...jobForm,
          vacancies: Number(jobForm.vacancies),
          dailyWage: Number(jobForm.dailyWage),
          requiredSkills: jobForm.requiredSkills.split(',').map((s) => s.trim()).filter(Boolean),
          status,
        }),
      });
      const resultingStatus = res.job?.status;
      setFeedback({
        msg:
          status === 'draft'
            ? 'Job saved as draft.'
            : resultingStatus === 'pending_verification'
              ? t('ver.submittedForReview')
              : 'Job published successfully.',
        type: 'success',
      });
      setJobForm({ ...jobForm, title: '', description: '', locationLabel: '' });
      setSection('manage-jobs');
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not create job.', type: 'error' });
    }
  };

  const handleJobStatus = async (jobId: string, status: JobPosting['status']) => {
    try {
      await apiFetch(`/api/employer/jobs/${jobId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setFeedback({ msg: `Job status changed to ${status}.`, type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Status update failed.', type: 'error' });
    }
  };

  const handleAppStatus = async (appId: string, status: string) => {
    try {
      await apiFetch(`/api/employer/applications/${appId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setFeedback({ msg: `Application updated to "${status}".`, type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not update application.', type: 'error' });
    }
  };

  const handleMarkAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/employer/attendance', {
        method: 'POST',
        body: JSON.stringify({
          ...attForm,
          hoursWorked: Number(attForm.hoursWorked),
        }),
      });
      setFeedback({ msg: 'Attendance saved and gross payable wage recalculated.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not log attendance.', type: 'error' });
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustWage) return;
    try {
      await apiFetch(`/api/employer/wages/${adjustWage.id}/adjust`, {
        method: 'PATCH',
        body: JSON.stringify({
          adjustmentAmount: Number(adjustForm.amount),
          adjustmentReason: adjustForm.reason,
        }),
      });
      setAdjustWage(null);
      setFeedback({ msg: 'Audited wage adjustment saved.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Adjustment failed.', type: 'error' });
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payWage) return;
    try {
      const res = await apiFetch<{ payment: PaymentRecord }>(`/api/employer/wages/${payWage.id}/payment`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          referenceNote: payForm.referenceNote,
        }),
      });
      setPayWage(null);
      setSelectedReceipt(res.payment);
      setFeedback({ msg: `Payment recorded (${res.payment.receiptNo}).`, type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Payment recording failed.', type: 'error' });
    }
  };

  const handleBulkConfirm = async (bulkId: string) => {
    if (bulkSelectedApps.length === 0) {
      setFeedback({ msg: 'Select one or more pending applications below first.', type: 'info' });
      return;
    }
    try {
      await apiFetch(`/api/employer/bulk/${bulkId}/confirm-workers`, {
        method: 'POST',
        body: JSON.stringify({ applicationIds: bulkSelectedApps }),
      });
      setBulkSelectedApps([]);
      setFeedback({ msg: 'Selected workers confirmed and vacancy progress updated.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Bulk confirmation failed.', type: 'error' });
    }
  };

  const handleCloseBulk = async (bulkId: string) => {
    try {
      await apiFetch(`/api/employer/bulk/${bulkId}/close`, { method: 'PATCH' });
      setFeedback({ msg: 'Bulk recruitment request closed.', type: 'info' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Close failed.', type: 'error' });
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/employer/complaints', {
        method: 'POST',
        body: JSON.stringify(complaintForm),
      });
      setComplaintForm({ subject: '', description: '', priority: 'Medium' });
      setFeedback({ msg: 'Support ticket submitted.', type: 'success' });
      await loadAll();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Failed to submit ticket.', type: 'error' });
    }
  };

  const exportJobsReport = () => {
    downloadCsvFile(
      'workbridge-employer-jobs.csv',
      ['Title', 'Category', 'City', 'Wage (INR)', 'Vacancies', 'Confirmed', 'Status'],
      jobs.map((j) => [
        j.title,
        j.categoryName,
        j.city,
        j.dailyWage,
        j.vacancies,
        j.confirmedCount || 0,
        j.status,
      ]),
    );
  };

  const visibleApps =
    section === 'shortlisted'
      ? applications.filter((a) => a.status === 'Shortlisted')
      : section === 'selected'
        ? applications.filter((a) => a.status === 'Selected' || a.status === 'Completed')
        : applications;

  return (
    <DashboardLayout
      portalTitle={t('footer.employerPortal')}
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
            {section === 'dashboard' && dash && (
              <div className="space-y-6">
                <div className="rounded-2xl bg-[#080B55] text-white p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-bold">
                      <DynText text={profile?.businessName || user?.fullName} mode="name" />
                    </h2>
                    <p className="text-sm text-white/75 mt-1">
                      {t('ep.verificationLabel')} <strong className="text-[#FFC928] capitalize">{profile?.verificationStatus}</strong> · {t('ep.remainingVacancies')} <strong className="text-[#FFC928] tabular-nums">{dash.stats.remainingVacancies}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSection('bulk')}
                      className="rounded-lg border border-white/30 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      {t('ep.bulkHiringTracker')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('post-job')}
                      className="rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810]"
                    >
                      {t('ep.postNewJob')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <KpiCard label={t('ep.kpiJobsPosted')} value={dash.stats.totalJobsPosted} />
                  <KpiCard label={t('ep.kpiActiveJobs')} value={dash.stats.activeJobs} accent="green" />
                  <KpiCard label={t('ep.kpiTotalApps')} value={dash.stats.totalApplications} />
                  <KpiCard label={t('ep.kpiConfirmed')} value={`${dash.stats.workersConfirmed} / ${dash.stats.workersRequired}`} accent="gold" />
                  <KpiCard label={t('ep.kpiUrgentReqs')} value={dash.stats.urgentRequests} accent="red" />
                  <KpiCard label={t('ep.kpiBulkProjects')} value={dash.stats.bulkRequests} />
                  <KpiCard label={t('ep.kpiWagesPaid')} value={formatINR(dash.stats.totalPaid)} accent="green" />
                  <KpiCard label={t('ep.kpiWagesPending')} value={formatINR(dash.stats.totalPending)} accent="amber" />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
                    <h3 className="font-display text-base font-bold text-[#080B55]">{t('ep.recentApps')}</h3>
                    <div className="divide-y divide-[#E5E7EB]">
                      {dash.recentApplications.map((a) => (
                        <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F172A] truncate"><DynText text={a.worker?.fullName} mode="name" /></p>
                            <p className="text-xs text-[#6B7280] truncate"><DynText text={a.job?.title} /></p>
                          </div>
                          <StatusLabel status={a.status} />
                        </div>
                      ))}
                      {dash.recentApplications.length === 0 && (
                        <p className="py-4 text-sm text-[#6B7280]">{t('ep.noAppsReceived')}</p>
                      )}
                    </div>
                  </div>
                  <div className="lg:col-span-5 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-4">
                    <h3 className="font-display text-base font-bold text-[#080B55]">{t('ep.bulkProgress')}</h3>
                    {dash.bulkRequests.map((b) => {
                      const pct = Math.min(100, Math.round((b.workersConfirmed / b.workersRequired) * 100));
                      return (
                        <div key={b.id} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#0F172A] truncate"><DynText text={b.jobTitle} /></span>
                            <span className="font-mono text-[#080B55] tabular-nums">{b.workersConfirmed}/{b.workersRequired}</span>
                          </div>
                          <div className="h-2 rounded-full bg-[#E5E7EB] overflow-hidden">
                            <div className="h-full bg-[#FFC928]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* BUSINESS PROFILE */}
            {section === 'profile' && profile && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveProfile}
                  className="lg:col-span-8 rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-bold text-[#080B55]">
                      {t('ep.businessProfileTitle', { code: profile.employerCode })}
                    </h2>
                    <StatusLabel status={profile.verificationStatus} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.businessName')}</label>
                      <input
                        type="text"
                        value={profile.businessName}
                        onChange={(e) => setProfile({ ...profile, businessName: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.businessCategory')}</label>
                      <input
                        type="text"
                        value={profile.businessCategory}
                        onChange={(e) => setProfile({ ...profile, businessCategory: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.description')}</label>
                    <textarea
                      rows={3}
                      value={profile.description}
                      onChange={(e) => setProfile({ ...profile, description: e.target.value })}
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
                  <button
                    type="submit"
                    className="rounded-lg bg-[#FFC928] px-6 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
                  >
                    {t('ep.saveBusinessProfile')}
                  </button>
                </form>

                <form
                  onSubmit={handleUploadDoc}
                  className="lg:col-span-4 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3 h-fit"
                >
                  <h3 className="font-display text-base font-bold text-[#080B55] flex items-center gap-2">
                    <Upload className="w-4 h-4" /> {t('ep.businessDocs')}
                  </h3>
                  <select
                    value={docForm.docType}
                    onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                  >
                    <option value="GST Registration Certificate">GST Registration Certificate</option>
                    <option value="Shop & Establishment License">Shop & Establishment License</option>
                    <option value="Incorporation Certificate">Incorporation Certificate</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder={t('ep.docNumberPlaceholder')}
                    value={docForm.docNumber}
                    onChange={(e) => setDocForm({ ...docForm, docNumber: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    placeholder={t('ep.gstFilePlaceholder')}
                    value={docForm.fileName}
                    onChange={(e) => setDocForm({ ...docForm, fileName: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#080B55] py-2 text-xs font-semibold text-white hover:bg-[#17165F]"
                  >
                    {t('ep.submitDocument')}
                  </button>
                  <ul className="pt-3 border-t border-[#E5E7EB] space-y-2 text-xs">
                    {profile.documents.map((d) => (
                      <li key={d.id} className="flex items-center justify-between">
                        <span className="truncate">{d.docType} ({d.docNumberMasked})</span>
                        <StatusLabel status={d.verificationStatus} />
                      </li>
                    ))}
                  </ul>
                </form>

                {/* Language & Sign Out Controls inside Business Profile */}
                <div className="lg:col-span-12 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-2.5">
                    <h3 className="font-display text-sm font-bold text-[#080B55]">{t('dash.languagePref')}</h3>
                    <p className="text-xs text-[#6B7280]">{t('dash.languageHint')}</p>
                    <LanguageSelect id="employer-profile-lang" compact />
                  </div>
                  <div className="rounded-xl bg-white border border-red-200 p-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-bold text-red-700">{t('logout.profileHeading')}</h3>
                      <p className="text-xs text-[#6B7280] mt-0.5">{t('logout.profileHint')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('wb:request-logout'))}
                      className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700"
                    >
                      <LogOut className="w-4 h-4" /> {t('nav.signOut')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* POST A JOB */}
            {section === 'post-job' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-5 max-w-4xl">
                <h2 className="font-display text-xl font-bold text-[#080B55]">{t('ep.postJobHeading')}</h2>
                <div className="rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] px-4 py-3 text-xs font-medium text-[#17165F] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{t('ver.pendingBanner')}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.jobTitle')}</label>
                    <input
                      type="text"
                      required
                      value={jobForm.title}
                      onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })}
                      placeholder={t('ep.jobTitlePlaceholder')}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.jobCategory')}</label>
                    <select
                      value={jobForm.categoryId}
                      onChange={(e) => setJobForm({ ...jobForm, categoryId: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.jobType')}</label>
                    <select
                      value={jobForm.jobType}
                      onChange={(e) => setJobForm({ ...jobForm, jobType: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                    >
                      <option value="Daily Wage">Daily Wage</option>
                      <option value="Contract">Contract</option>
                      <option value="Shift-Based">Shift-Based</option>
                      <option value="Bulk Project">Bulk Project</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.workersRequired')}</label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={jobForm.vacancies}
                      onChange={(e) => setJobForm({ ...jobForm, vacancies: Number(e.target.value) })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.dailyWageInr')}</label>
                    <input
                      type="number"
                      min={150}
                      value={jobForm.dailyWage}
                      onChange={(e) => setJobForm({ ...jobForm, dailyWage: Number(e.target.value) })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.paymentFrequency')}</label>
                    <select
                      value={jobForm.paymentFrequency}
                      onChange={(e) => setJobForm({ ...jobForm, paymentFrequency: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                    >
                      <option value="Daily">Daily</option>
                      <option value="Weekly">Weekly</option>
                      <option value="Bi-weekly">Bi-weekly</option>
                      <option value="Upon Completion">Upon Completion</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.workingHours')}</label>
                    <input
                      type="text"
                      value={jobForm.workingHours}
                      onChange={(e) => setJobForm({ ...jobForm, workingHours: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.jobSiteAddress')}</label>
                    <input
                      type="text"
                      value={jobForm.locationLabel}
                      onChange={(e) => setJobForm({ ...jobForm, locationLabel: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.city')}</label>
                    <input
                      type="text"
                      value={jobForm.city}
                      onChange={(e) => setJobForm({ ...jobForm, city: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.state')}</label>
                    <input
                      type="text"
                      value={jobForm.state}
                      onChange={(e) => setJobForm({ ...jobForm, state: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.startDate')}</label>
                    <input
                      type="date"
                      value={jobForm.startDate}
                      onChange={(e) => setJobForm({ ...jobForm, startDate: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.endDate')}</label>
                    <input
                      type="date"
                      value={jobForm.endDate}
                      onChange={(e) => setJobForm({ ...jobForm, endDate: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('wp.skillsComma')}</label>
                    <input
                      type="text"
                      value={jobForm.requiredSkills}
                      onChange={(e) => setJobForm({ ...jobForm, requiredSkills: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.description')}</label>
                    <textarea
                      rows={3}
                      value={jobForm.description}
                      onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-6 text-sm text-[#374151]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={jobForm.foodProvided}
                      onChange={(e) => setJobForm({ ...jobForm, foodProvided: e.target.checked })}
                      className="accent-[#080B55]"
                    />
                    {t('ep.foodProvided')}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={jobForm.accommodationProvided}
                      onChange={(e) => setJobForm({ ...jobForm, accommodationProvided: e.target.checked })}
                      className="accent-[#080B55]"
                    />
                    {t('ep.accProvided')}
                  </label>
                  <label className="flex items-center gap-2 font-medium text-[#DC2626]">
                    <input
                      type="checkbox"
                      checked={jobForm.isUrgent}
                      onChange={(e) => setJobForm({ ...jobForm, isUrgent: e.target.checked })}
                      className="accent-[#DC2626]"
                    />
                    {t('ep.markUrgent')}
                  </label>
                  <label className="flex items-center gap-2 font-medium text-[#080B55]">
                    <input
                      type="checkbox"
                      checked={jobForm.isBulk}
                      onChange={(e) => setJobForm({ ...jobForm, isBulk: e.target.checked })}
                      className="accent-[#080B55]"
                    />
                    {t('ep.enableBulk')}
                  </label>
                </div>
                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => handleCreateJob('active')}
                    className="rounded-lg bg-[#FFC928] px-6 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
                  >
                    {t('ep.publishJob')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateJob('draft')}
                    className="rounded-lg border border-[#E5E7EB] px-5 py-2.5 text-sm font-semibold text-[#374151] hover:bg-[#F5F6FA]"
                  >
                    {t('ep.saveDraft')}
                  </button>
                </div>
              </div>
            )}

            {/* MANAGE JOBS */}
            {section === 'manage-jobs' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('wp.colJobTitle')}</th>
                      <th className="px-4 py-3">{t('auth.city')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colWage')}</th>
                      <th className="px-4 py-3 text-right">{t('ep.colApplicants')}</th>
                      <th className="px-4 py-3 text-right">{t('ep.colConfirmed')}</th>
                      <th className="px-4 py-3">{t('status')}</th>
                      <th className="px-4 py-3 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {jobs.map((j) => {
                      const canResubmit =
                        j.status === 'rejected' ||
                        j.status === 'changes_required' ||
                        j.status === 'draft';
                      const statusKey = `ver.status_${j.status}`;
                      const localizedStatus = t(statusKey);
                      return (
                        <tr key={j.id}>
                          <td className="px-4 py-3 font-semibold text-[#0F172A]">
                            <div>
                              <DynText text={j.title} />
                              {j.isUrgent && <span className="ml-2 text-xs text-[#DC2626]">{t('jobCard.urgentHiring')}</span>}
                            </div>
                            {j.rejectionReason && (j.status === 'rejected' || j.status === 'changes_required') && (
                              <p className="mt-1 text-[11px] font-normal text-[#DC2626] max-w-xs">
                                {t('ver.rejectedNotice')} <DynText text={j.rejectionReason} mode="mixed" />
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[#4B5563]"><DynText text={j.city} mode="name" /></td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(j.dailyWage)}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{j.applicantsCount || 0}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{j.confirmedCount || 0}/{j.vacancies}</td>
                          <td className="px-4 py-3">
                            {localizedStatus !== statusKey ? (
                              <span className="inline-block text-xs font-semibold text-[#080B55] whitespace-nowrap">
                                {localizedStatus}
                              </span>
                            ) : (
                              <StatusLabel status={j.status} />
                            )}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                            {canResubmit && (
                              <button
                                type="button"
                                onClick={() => openEditJob(j)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#080B55] hover:underline"
                              >
                                <Pencil className="w-3 h-3" /> {t('ver.editResubmit')}
                              </button>
                            )}
                            {j.status === 'active' && (
                              <button type="button" onClick={() => handleJobStatus(j.id, 'paused')} className="text-xs font-medium text-[#B45309] hover:underline">{t('ep.pause')}</button>
                            )}
                            {j.status === 'paused' && (
                              <button type="button" onClick={() => handleJobStatus(j.id, 'active')} className="text-xs font-medium text-[#16A34A] hover:underline">{t('ep.publish')}</button>
                            )}
                            {j.status !== 'closed' && j.status !== 'removed' && (
                              <button type="button" onClick={() => handleJobStatus(j.id, 'closed')} className="text-xs font-medium text-[#6B7280] hover:underline">{t('ep.closeJob')}</button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* APPLICATIONS / SHORTLISTED / SELECTED */}
            {(section === 'applications' || section === 'shortlisted' || section === 'selected') && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('common.worker')}</th>
                      <th className="px-4 py-3">{t('common.job')}</th>
                      <th className="px-4 py-3">{t('ep.skillsLabel')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.expectedDailyWage')}</th>
                      <th className="px-4 py-3">{t('status')}</th>
                      <th className="px-4 py-3 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {visibleApps.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0F172A]"><DynText text={a.worker?.fullName} mode="name" /></p>
                          <p className="text-xs text-[#6B7280]"><DynText text={a.worker?.city} mode="name" /> · {a.worker?.mobile}</p>
                        </td>
                        <td className="px-4 py-3 text-[#374151]"><DynText text={a.job?.title} /></td>
                        <td className="px-4 py-3 text-xs text-[#6B7280]"><DynText text={a.worker?.skills.join(', ')} /></td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(a.worker?.expectedDailyWage || 0)}</td>
                        <td className="px-4 py-3"><StatusLabel status={a.status} /></td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {['Applied', 'Under Review'].includes(a.status) && (
                            <button type="button" onClick={() => handleAppStatus(a.id, 'Shortlisted')} className="text-xs font-semibold text-[#17165F] hover:underline">{t('ep.shortlist')}</button>
                          )}
                          {['Applied', 'Under Review', 'Shortlisted'].includes(a.status) && (
                            <>
                              <button type="button" onClick={() => handleAppStatus(a.id, 'Selected')} className="text-xs font-semibold text-[#16A34A] hover:underline">{t('ep.selectWorker')}</button>
                              <button type="button" onClick={() => handleAppStatus(a.id, 'Rejected')} className="text-xs font-semibold text-[#DC2626] hover:underline">{t('common.reject')}</button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                    {visibleApps.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[#6B7280]">{t('ep.noAppsInView')}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* WORKER SEARCH */}
            {section === 'worker-search' && (
              <div className="space-y-4">
                <input
                  type="text"
                  value={workerSearch}
                  onChange={(e) => setWorkerSearch(e.target.value)}
                  placeholder={t('ep.searchWorkersPlaceholder')}
                  className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white px-4 py-2.5 text-sm"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {workerDirectory
                    .filter(
                      (w) =>
                        !workerSearch.trim() ||
                        w.fullName.toLowerCase().includes(workerSearch.toLowerCase()) ||
                        w.city.toLowerCase().includes(workerSearch.toLowerCase()) ||
                        w.categoryName.toLowerCase().includes(workerSearch.toLowerCase()) ||
                        w.skills.some((s) => s.toLowerCase().includes(workerSearch.toLowerCase())),
                    )
                    .map((w) => (
                      <div key={w.userId} className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm font-bold text-[#080B55]"><DynText text={w.fullName} mode="name" /></h3>
                            <p className="text-xs text-[#6B7280]"><DynText text={w.categoryName} /> · <DynText text={w.city} mode="name" /></p>
                          </div>
                          <StatusLabel status={w.verificationStatus} />
                        </div>
                        <p className="text-xs text-[#4B5563]">{t('ep.skillsLabel')} <DynText text={w.skills.join(' · ') || 'General'} /></p>
                        <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-[#080B55] tabular-nums">{formatINR(w.expectedDailyWage)}{t('jobs.perDay')}</span>
                          <span className="text-[#6B7280]">{w.experienceYears} {t('ep.yrsExp')}</span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* URGENT RECRUITMENT */}
            {section === 'urgent' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <h2 className="font-display text-lg font-bold text-[#080B55]">{t('ep.urgentReqsTitle')}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setJobForm({ ...jobForm, isUrgent: true });
                      setSection('post-job');
                    }}
                    className="rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-bold text-[#080B55]"
                  >
                    {t('ep.newUrgentReq')}
                  </button>
                </div>
                {urgentList.map((u) => (
                  <div key={u.id} className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#DC2626] font-semibold">{t('ep.urgencyLabel')} {u.urgencyLevel} {u.isDemoData ? '· Demo Data' : ''}</p>
                      <h3 className="font-display text-base font-bold text-[#080B55]"><DynText text={u.jobTitle} /></h3>
                      <p className="text-xs text-[#6B7280]"><DynText text={u.city} mode="name" /> · {t('ep.joining')} {formatDate(u.joiningDate)} · {formatINR(u.dailyWage)}{t('jobs.perDay')}</p>
                    </div>
                    <div className="flex gap-6 text-center text-xs tabular-nums">
                      <div><p className="font-mono text-base font-bold">{u.workersRequired}</p><p className="text-[#6B7280]">{t('home.bulkRequired')}</p></div>
                      <div><p className="font-mono text-base font-bold">{u.workersNotified}</p><p className="text-[#6B7280]">{t('home.bulkNotified')}</p></div>
                      <div><p className="font-mono text-base font-bold text-[#16A34A]">{u.workersConfirmed}</p><p className="text-[#6B7280]">{t('home.bulkConfirmed')}</p></div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* BULK RECRUITMENT */}
            {section === 'bulk' && (
              <div className="space-y-5">
                {bulkList.length === 0 ? (
                  <EmptyState
                    title={t('ep.noBulkTitle')}
                    description={t('ep.noBulkDesc')}
                    actionLabel={t('ep.createBulkJob')}
                    onAction={() => {
                      setJobForm({ ...jobForm, isBulk: true, vacancies: 20, jobType: 'Bulk Project' });
                      setSection('post-job');
                    }}
                  />
                ) : (
                  bulkList.map((b) => {
                    const pct = Math.min(100, Math.round((b.workersConfirmed / b.workersRequired) * 100));
                    const relatedApps = applications.filter(
                      (a) => a.jobId === b.jobId && ['Applied', 'Under Review', 'Shortlisted'].includes(a.status),
                    );
                    return (
                      <div key={b.id} className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs text-[#6B7280]">{b.isDemoData ? 'Demonstration Data · ' : ''}<DynText text={b.city} mode="name" /></p>
                            <h3 className="font-display text-lg font-bold text-[#080B55]"><DynText text={b.jobTitle} /></h3>
                          </div>
                          <div className="flex items-center gap-3">
                            <StatusLabel status={b.status} />
                            {b.status === 'open' && (
                              <button
                                type="button"
                                onClick={() => handleCloseBulk(b.id)}
                                className="rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F5F6FA]"
                              >
                                {t('ep.closeManually')}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="h-2.5 rounded-full bg-[#E5E7EB] overflow-hidden">
                          <div className="h-full bg-[#FFC928]" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                          <KpiCard label={t('home.bulkRequired')} value={b.workersRequired} />
                          <KpiCard label={t('home.bulkNotified')} value={b.workersNotified} />
                          <KpiCard label={t('home.bulkApplied')} value={b.applicationsReceived} />
                          <KpiCard label={t('home.bulkConfirmed')} value={b.workersConfirmed} accent="green" />
                          <KpiCard label={t('home.bulkRemaining')} value={b.remainingVacancies} accent="amber" />
                        </div>
                        {relatedApps.length > 0 && b.status === 'open' && (
                          <div className="pt-3 border-t border-[#E5E7EB] space-y-2">
                            <p className="text-xs font-semibold text-[#080B55]">{t('ep.multiSelectConfirm')}</p>
                            {relatedApps.map((app) => (
                              <label key={app.id} className="flex items-center gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={bulkSelectedApps.includes(app.id)}
                                  onChange={(e) =>
                                    setBulkSelectedApps((prev) =>
                                      e.target.checked
                                        ? [...prev, app.id]
                                        : prev.filter((x) => x !== app.id),
                                    )
                                  }
                                  className="accent-[#080B55]"
                                />
                                <span>{app.worker?.fullName} ({app.status})</span>
                              </label>
                            ))}
                            <button
                              type="button"
                              onClick={() => handleBulkConfirm(b.id)}
                              className="rounded-lg bg-[#080B55] px-4 py-2 text-xs font-semibold text-white"
                            >
                              {t('ep.confirmSelectedWorkers')}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* ATTENDANCE */}
            {section === 'attendance' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleMarkAttendance}
                  className="lg:col-span-4 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3 h-fit"
                >
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('ep.markDailyAttendance')}</h2>
                  <select
                    required
                    value={`${attForm.jobId}|${attForm.workerUserId}`}
                    onChange={(e) => {
                      const [jobId, workerUserId] = e.target.value.split('|');
                      setAttForm({ ...attForm, jobId, workerUserId });
                    }}
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                  >
                    <option value="|">{t('ep.selectAssignedWorker')}</option>
                    {assignedWorkers.map((aw) => (
                      <option key={`${aw.jobId}|${aw.workerUserId}`} value={`${aw.jobId}|${aw.workerUserId}`}>
                        {aw.workerName} — {aw.jobTitle}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={attForm.workDate}
                    onChange={(e) => setAttForm({ ...attForm, workDate: e.target.value })}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input type="time" value={attForm.checkIn} onChange={(e) => setAttForm({ ...attForm, checkIn: e.target.value })} className="rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <input type="time" value={attForm.checkOut} onChange={(e) => setAttForm({ ...attForm, checkOut: e.target.value })} className="rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input type="number" step="0.5" min={0} max={24} value={attForm.hoursWorked} onChange={(e) => setAttForm({ ...attForm, hoursWorked: Number(e.target.value) })} className="rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <select value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })} className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm">
                      <option value="approved">Approved Full Day</option>
                      <option value="present">Present</option>
                      <option value="half_day">Half Day (0.5)</option>
                      <option value="absent">Absent</option>
                    </select>
                  </div>
                  <input type="text" placeholder={t('ep.supervisorNotesPlaceholder')} value={attForm.notes} onChange={(e) => setAttForm({ ...attForm, notes: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                  <button type="submit" className="w-full rounded-lg bg-[#FFC928] py-2.5 text-sm font-bold text-[#080B55]">
                    {t('ep.saveAttendance')}
                  </button>
                </form>

                <div className="lg:col-span-8 rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-3">{t('wp.colDate')}</th>
                        <th className="px-4 py-3">{t('common.worker')}</th>
                        <th className="px-4 py-3">{t('ep.colInOut')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colHours')}</th>
                        <th className="px-4 py-3">{t('status')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {attendance.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.workDate}</td>
                          <td className="px-4 py-3 font-medium"><DynText text={r.workerName} mode="name" /></td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.checkIn} – {r.checkOut || '—'}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{r.hoursWorked}</td>
                          <td className="px-4 py-3"><StatusLabel status={r.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* WAGES */}
            {section === 'wages' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <div className="px-5 py-4 border-b border-[#E5E7EB]">
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('ep.wageLedgerTitle')}</h2>
                  <p className="text-xs text-[#6B7280]">
                    {t('ep.wageLedgerHint')}
                  </p>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('common.worker')}</th>
                      <th className="px-4 py-3 text-right">{t('ep.colRate')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colDays')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colAdj')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colGross')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colPaid')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colPending')}</th>
                      <th className="px-4 py-3 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {wages.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0F172A]"><DynText text={w.workerName} mode="name" /></p>
                          <p className="text-xs text-[#6B7280]"><DynText text={w.jobTitle} /></p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(w.dailyWage)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{w.approvedDays}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(w.adjustmentAmount)}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatINR(w.grossPayable)}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#16A34A] tabular-nums">{formatINR(w.paidAmount)}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#B45309] tabular-nums">{formatINR(w.pendingAmount)}</td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustWage(w);
                              setAdjustForm({ amount: w.adjustmentAmount, reason: w.adjustmentReason });
                            }}
                            className="text-xs font-medium text-[#17165F] hover:underline"
                          >
                            {t('ep.adjust')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPayWage(w);
                              setPayForm({ amount: w.pendingAmount || w.dailyWage, paymentMethod: 'UPI (Recorded)', referenceNote: '' });
                            }}
                            className="text-xs font-semibold text-[#16A34A] hover:underline"
                          >
                            {t('ep.recordPay')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* PAYMENTS */}
            {section === 'payments' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('wp.colReceipt')}</th>
                      <th className="px-4 py-3">{t('common.worker')}</th>
                      <th className="px-4 py-3">{t('wp.colMethod')}</th>
                      <th className="px-4 py-3">{t('wp.colDate')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colAmount')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colReceipt')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-mono text-xs">{p.receiptNo}</td>
                        <td className="px-4 py-3 font-medium"><DynText text={p.workerName} mode="name" /></td>
                        <td className="px-4 py-3 text-xs"><DynText text={p.paymentMethod} /></td>
                        <td className="px-4 py-3 text-xs text-[#6B7280]">{formatDate(p.recordedAt)}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#16A34A] tabular-nums">{formatINR(p.amount)}</td>
                        <td className="px-4 py-3 text-right">
                          <button type="button" onClick={() => setSelectedReceipt(p)} className="text-xs font-semibold text-[#080B55] hover:underline">
                            {t('ep.openReceipt')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* REPORTS */}
            {section === 'reports' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#080B55]">{t('ep.reportsTitle')}</h2>
                <p className="text-sm text-[#6B7280]">{t('ep.reportsDesc')}</p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={exportJobsReport}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#080B55] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#17165F]"
                  >
                    <Download className="w-4 h-4" /> {t('ep.exportJobsCsv')}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-lg border border-[#E5E7EB] px-4 py-2.5 text-sm font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
                  >
                    {t('common.printPdf')}
                  </button>
                </div>
              </div>
            )}

            {/* NOTIFICATIONS */}
            {section === 'notifications' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] divide-y divide-[#E5E7EB]">
                {notifications.map((n) => (
                  <div key={n.id} className="p-5">
                    <p className="text-xs text-[#6B7280]"><DynText text={n.category} /> · {formatDate(n.createdAt)}</p>
                    <h3 className="text-sm font-bold text-[#080B55] mt-0.5"><DynText text={n.title} mode="mixed" /></h3>
                    <p className="text-xs text-[#4B5563] mt-1"><DynText text={n.message} mode="mixed" /></p>
                  </div>
                ))}
                {notifications.length === 0 && (
                  <p className="p-8 text-center text-sm text-[#6B7280]">{t('wp.noNotifs')}</p>
                )}
              </div>
            )}

            {/* SUPPORT */}
            {section === 'support' && (
              <SupportChatPanel role="employer" jobs={jobs} onUpdated={loadAll} />
            )}

            {/* SETTINGS */}
            {section === 'settings' && (
              <div className="space-y-5 max-w-xl">
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#080B55]">{t('dash.languagePref')}</h2>
                  <p className="text-xs text-[#6B7280]">{t('dash.languageHint')}</p>
                  <LanguageSelect id="employer-settings-lang" />
                </div>
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#080B55]">{t('ep.accountSettingsTitle')}</h2>
                  <p className="text-sm text-[#4B5563]">{t('ep.accountEmail')} <strong>{user?.email}</strong></p>
                  <p className="text-sm text-[#4B5563]">{t('ep.verificationLabel')} <StatusLabel status={profile?.verificationStatus || 'pending'} /></p>
                  <p className="text-xs text-[#6B7280] pt-2">
                    {t('ep.externalNotice')}
                  </p>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Adjust Wage Modal */}
      <Modal open={Boolean(adjustWage)} title={t('ep.adjustModalTitle')} onClose={() => setAdjustWage(null)} maxWidth="max-w-md">
        <form onSubmit={handleSaveAdjustment} className="space-y-4">
          <p className="text-xs text-[#6B7280]">{t('ep.adjustAuditHint')}</p>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.adjustAmountLabel')}</label>
            <input type="number" required value={adjustForm.amount} onChange={(e) => setAdjustForm({ ...adjustForm, amount: Number(e.target.value) })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.reasonLabel')}</label>
            <input type="text" required value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <button type="submit" className="w-full rounded-lg bg-[#080B55] py-2.5 text-sm font-semibold text-white">{t('ep.saveAdjustment')}</button>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal open={Boolean(payWage)} title={t('ep.payModalTitle')} onClose={() => setPayWage(null)} maxWidth="max-w-md">
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <p className="text-xs text-[#6B7280]">
            {t('ep.payModalHint')}
          </p>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.amountInrLabel')}</label>
            <input type="number" min={1} required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.paymentMethodLabel')}</label>
            <select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value as typeof payForm.paymentMethod })} className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm">
              <option value="Cash">Cash</option>
              <option value="UPI (Recorded)">UPI (Recorded)</option>
              <option value="Bank Transfer (Recorded)">Bank Transfer (Recorded)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.refNoteLabel')}</label>
            <input type="text" value={payForm.referenceNote} onChange={(e) => setPayForm({ ...payForm, referenceNote: e.target.value })} placeholder={t('ep.refNotePlaceholder')} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <button type="submit" className="w-full rounded-lg bg-[#FFC928] py-2.5 text-sm font-bold text-[#080B55]">{t('ep.savePaymentReceipt')}</button>
        </form>
      </Modal>

      <Modal open={Boolean(editJob)} title={t('ver.editResubmit')} onClose={() => setEditJob(null)} maxWidth="max-w-xl">
        <form onSubmit={handleSaveResubmitJob} className="space-y-3">
          {editJob?.rejectionReason && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-[#DC2626]">
              <strong>{t('ver.rejectedNotice')}</strong> {editJob.rejectionReason}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.jobTitle')}</label>
            <input type="text" required value={editJobForm.title} onChange={(e) => setEditJobForm({ ...editJobForm, title: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.description')}</label>
            <textarea rows={3} required value={editJobForm.description} onChange={(e) => setEditJobForm({ ...editJobForm, description: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.dailyWage')}</label>
              <input type="number" min={100} required value={editJobForm.dailyWage} onChange={(e) => setEditJobForm({ ...editJobForm, dailyWage: Number(e.target.value) })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.vacancies')}</label>
              <input type="number" min={1} required value={editJobForm.vacancies} onChange={(e) => setEditJobForm({ ...editJobForm, vacancies: Number(e.target.value) })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('ep.locationLabel')}</label>
              <input type="text" required value={editJobForm.locationLabel} onChange={(e) => setEditJobForm({ ...editJobForm, locationLabel: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.city')}</label>
              <input type="text" required value={editJobForm.city} onChange={(e) => setEditJobForm({ ...editJobForm, city: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ver.contactInfo')}</label>
            <input type="text" value={editJobForm.contactInfo} onChange={(e) => setEditJobForm({ ...editJobForm, contactInfo: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
          </div>
          <button type="submit" className="w-full rounded-lg bg-[#FFC928] py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]">
            {t('ver.resubmitBtn')}
          </button>
        </form>
      </Modal>

      <ReceiptPrintModal payment={selectedReceipt} onClose={() => setSelectedReceipt(null)} />
    </DashboardLayout>
  );
}
