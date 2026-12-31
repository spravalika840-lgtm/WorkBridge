import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  RotateCcw,
  Search,
  ShieldOff,
  UserCircle,
  XCircle,
} from 'lucide-react';
import type { DocumentItem, EmployerProfile, JobPosting, PublicUser, VerificationHistoryItem } from '../../../shared/types.ts';
import { apiFetch, formatDate, formatDateTime, formatINR } from '../../lib/api.ts';
import { DashboardLayout, type SidebarNavItem } from '../../components/layout/DashboardLayout.tsx';
import {
  EmptyState,
  FeedbackBanner,
  KpiCard,
  LoadingRows,
  Modal,
  StatusLabel,
} from '../../components/ui/Primitives.tsx';
import { LanguageSelect } from '../../components/ui/SessionControls.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { DynText } from '../../lib/dynamicTranslator.tsx';

interface VerStats {
  totalSubmitted: number;
  awaitingVerification: number;
  underReview: number;
  approved: number;
  rejected: number;
  changesRequired: number;
  pendingEmployers?: number;
  revokedEmployers?: number;
}

interface EnrichedEmployer extends EmployerProfile {
  user: PublicUser;
  jobsCount: number;
  history: VerificationHistoryItem[];
}

interface EnrichedVerificationJob extends JobPosting {
  employerDetails: {
    businessName: string;
    employerCode: string;
    businessCategory: string;
    city: string;
    state: string;
    address: string;
    verificationStatus: string;
    documents: DocumentItem[];
    contactName: string;
    contactEmail: string;
    contactMobile: string;
  } | null;
  flags: {
    possibleDuplicate: boolean;
    unverifiedEmployer: boolean;
    unusuallyHighWage: boolean;
  };
}

const CHECKLIST_KEYS = [
  'ver.chkDetails',
  'ver.chkWage',
  'ver.chkLocation',
  'ver.chkEmployer',
  'ver.chkNoDuplicate',
];

export function VerificationManagerPortal() {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<'dashboard' | 'queue' | 'employers' | 'history' | 'profile'>('dashboard');
  const [stats, setStats] = useState<VerStats | null>(null);
  const [recentHistory, setRecentHistory] = useState<VerificationHistoryItem[]>([]);
  const [jobs, setJobs] = useState<EnrichedVerificationJob[]>([]);
  const [employers, setEmployers] = useState<EnrichedEmployer[]>([]);
  const [empSearch, setEmpSearch] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState('all');
  const [selectedEmployer, setSelectedEmployer] = useState<EnrichedEmployer | null>(null);
  const [empReason, setEmpReason] = useState('');
  const [empDeciding, setEmpDeciding] = useState(false);

  const [history, setHistory] = useState<VerificationHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Inspection modal state
  const [selectedJob, setSelectedJob] = useState<EnrichedVerificationJob | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [deciding, setDeciding] = useState(false);

  useEffect(() => {
    const onNavTab = (e: Event) => {
      const detail = (e as CustomEvent<{ portal?: string; tab?: string }>).detail;
      if (detail?.portal === 'verification' && detail?.tab) {
        if (['dashboard', 'queue', 'employers', 'history', 'profile'].includes(detail.tab)) {
          setTab(detail.tab as typeof tab);
        }
      }
    };
    window.addEventListener('wb:navigate-tab', onNavTab);
    return () => window.removeEventListener('wb:navigate-tab', onNavTab);
  }, []);

  const loadDashboard = async () => {
    const res = await apiFetch<{ stats: VerStats; recentHistory: VerificationHistoryItem[] }>(
      '/api/verification/dashboard',
    );
    setStats(res.stats);
    setRecentHistory(res.recentHistory || []);
  };

  const loadJobs = async () => {
    const qs = new URLSearchParams();
    if (statusFilter !== 'all') qs.set('status', statusFilter);
    if (search.trim()) qs.set('q', search.trim());
    const res = await apiFetch<{ jobs: EnrichedVerificationJob[] }>(
      `/api/verification/jobs?${qs.toString()}`,
    );
    setJobs(res.jobs || []);
  };

  const loadEmployers = async () => {
    const qs = new URLSearchParams();
    if (empStatusFilter !== 'all') qs.set('status', empStatusFilter);
    if (empSearch.trim()) qs.set('q', empSearch.trim());
    const res = await apiFetch<{ employers: EnrichedEmployer[] }>(
      `/api/verification/employers?${qs.toString()}`,
    );
    setEmployers(res.employers || []);
  };

  const loadHistory = async () => {
    const res = await apiFetch<{ history: VerificationHistoryItem[] }>('/api/verification/history');
    setHistory(res.history || []);
  };

  useEffect(() => {
    Promise.all([loadDashboard(), loadJobs(), loadEmployers(), loadHistory()])
      .catch((err) => setFeedback({ msg: err instanceof Error ? err.message : 'Load failed.', type: 'error' }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!loading) loadJobs().catch(() => {});
  }, [statusFilter, search]);

  useEffect(() => {
    if (!loading) loadEmployers().catch(() => {});
  }, [empStatusFilter, empSearch]);

  const openInspect = (job: EnrichedVerificationJob) => {
    setSelectedJob(job);
    setCheckedKeys([]);
    setReason(job.rejectionReason || job.verificationNotes || '');
    setFeedback(null);
  };

  const handleDecision = async (decision: 'under_review' | 'approved' | 'rejected' | 'changes_required') => {
    if (!selectedJob) return;
    if ((decision === 'rejected' || decision === 'changes_required') && reason.trim().length < 5) {
      setFeedback({ msg: t('ver.reasonRequired'), type: 'error' });
      return;
    }
    setDeciding(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/verification/jobs/${selectedJob.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: reason.trim(),
          checklist: checkedKeys.map((k) => t(k)),
        }),
      });
      setSelectedJob(null);
      await Promise.all([loadDashboard(), loadJobs(), loadHistory()]);
      setFeedback({ msg: t('ver.decisionSaved'), type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not save decision.', type: 'error' });
    } finally {
      setDeciding(false);
    }
  };

  const statusText = (s: string) => {
    const key = `ver.status_${s}`;
    const label = t(key);
    return label === key ? s : label;
  };

  const handleEmployerDecision = async (decision: 'approved' | 'rejected' | 'revoked' | 'restored') => {
    if (!selectedEmployer) return;
    if ((decision === 'rejected' || decision === 'revoked') && empReason.trim().length < 5) {
      setFeedback({
        msg:
          decision === 'revoked'
            ? 'Provide a clear reason for revoking employer access (min 5 characters).'
            : 'Provide a clear rejection reason (min 5 characters).',
        type: 'error',
      });
      return;
    }
    setEmpDeciding(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/verification/employers/${selectedEmployer.userId}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: empReason.trim(),
          checklist: ['Business identity verified', 'Contact & documents reviewed'],
        }),
      });
      setSelectedEmployer(null);
      setEmpReason('');
      await Promise.all([loadDashboard(), loadEmployers(), loadJobs(), loadHistory()]);
      setFeedback({ msg: `Employer access ${decision}.`, type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not update employer access.', type: 'error' });
    } finally {
      setEmpDeciding(false);
    }
  };

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: t('ver.navDashboard'), icon: LayoutDashboard },
    {
      id: 'employers',
      label: 'Employer Access',
      icon: Building2,
      badge: stats?.pendingEmployers || undefined,
    },
    {
      id: 'queue',
      label: t('ver.navQueue'),
      icon: ClipboardCheck,
      badge: stats ? stats.awaitingVerification + stats.underReview : undefined,
    },
    { id: 'history', label: t('ver.navHistory'), icon: History },
    { id: 'profile', label: t('ver.navProfile'), icon: UserCircle },
  ];

  return (
    <DashboardLayout
      portalTitle={t('ver.portalTitle')}
      items={navItems}
      activeId={tab}
      onSelect={(id) => setTab(id as typeof tab)}
    >
      <div className="space-y-6">
        {feedback && (
          <FeedbackBanner message={feedback.msg} type={feedback.type} onClose={() => setFeedback(null)} />
        )}

        {loading ? (
          <LoadingRows count={5} />
        ) : tab === 'dashboard' && stats ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard label={t('ver.totalSubmitted')} value={stats.totalSubmitted} accent="navy" />
              <KpiCard label={t('ver.awaiting')} value={stats.awaitingVerification} accent="amber" />
              <KpiCard label={t('ver.underReview')} value={stats.underReview} accent="gold" />
              <KpiCard label={t('ver.approved')} value={stats.approved} accent="green" />
              <KpiCard label={t('ver.rejected')} value={stats.rejected} accent="red" />
              <KpiCard label={t('ver.changesRequired')} value={stats.changesRequired} accent="amber" />
              <KpiCard label="Pending Employers" value={stats.pendingEmployers || 0} accent="amber" />
              <KpiCard label="Revoked Employers" value={stats.revokedEmployers || 0} accent="red" />
            </div>

            <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#080B55]">
                  {t('ver.navHistory')}
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('queue')}
                  className="rounded-lg bg-[#FFC928] px-3.5 py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810]"
                >
                  {t('ver.navQueue')}
                </button>
              </div>
              {recentHistory.length === 0 ? (
                <p className="p-6 text-sm text-[#6B7280]">{t('ver.noHistory')}</p>
              ) : (
                <div className="divide-y divide-[#E5E7EB]">
                  {recentHistory.map((h) => (
                    <div key={h.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0F172A] truncate"><DynText text={h.subjectName} mode="name" /></p>
                        <p className="text-xs text-[#6B7280]">
                          <DynText text={h.reviewedByName} mode="name" /> · <DynText text={h.reason} mode="mixed" />
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <StatusLabel status={h.decision} />
                        <p className="text-[11px] text-[#6B7280] tabular-nums">{formatDateTime(h.decidedAt)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === 'queue' ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('search')}
                  className="w-full rounded-lg border border-[#E5E7EB] pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('sup.all')}</option>
                <option value="pending_verification">{t('ver.status_pending_verification')}</option>
                <option value="under_review">{t('ver.status_under_review')}</option>
                <option value="changes_required">{t('ver.status_changes_required')}</option>
                <option value="rejected">{t('ver.status_rejected')}</option>
                <option value="approved">{t('ver.status_active')}</option>
              </select>
            </div>

            {jobs.length === 0 ? (
              <EmptyState title={t('ver.noJobs')} description="" />
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {jobs.map((job) => {
                  const hasFlags =
                    job.flags.possibleDuplicate ||
                    job.flags.unverifiedEmployer ||
                    job.flags.unusuallyHighWage;
                  return (
                    <div
                      key={job.id}
                      className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:shadow-sm transition-shadow"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-bold text-[#0F172A]">
                            <DynText text={job.title} />
                          </h3>
                          <span className="rounded bg-[#F5F6FA] border border-[#E5E7EB] px-2 py-0.5 text-[11px] font-semibold text-[#080B55]">
                            {statusText(job.status)}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B7280]">
                          <strong className="text-[#17165F]"><DynText text={job.employerName} mode="name" /></strong> · <DynText text={job.categoryName} /> · <DynText text={job.city} mode="name" />, <DynText text={job.state} mode="name" /> · {formatINR(job.dailyWage)}/day · {job.vacancies}
                        </p>
                        {hasFlags && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {job.flags.possibleDuplicate && (
                              <span className="inline-flex items-center gap-1 rounded bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-medium text-[#DC2626]">
                                <AlertTriangle className="w-3 h-3" /> {t('ver.flagDuplicate')}
                              </span>
                            )}
                            {job.flags.unverifiedEmployer && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                                <AlertTriangle className="w-3 h-3" /> {t('ver.flagUnverified')}
                              </span>
                            )}
                            {job.flags.unusuallyHighWage && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                                <AlertTriangle className="w-3 h-3" /> {t('ver.flagHighWage')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openInspect(job)}
                        className="rounded-lg bg-[#080B55] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#17165F] whitespace-nowrap shrink-0"
                      >
                        {t('ver.inspectJob')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === 'employers' ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#080B55] text-white p-5">
              <h2 className="font-display text-lg font-bold">Employer &amp; Job Provider Access Control</h2>
              <p className="text-xs text-white/75 mt-1">
                Exclusively review, approve, reject, revoke, or restore Employer access. Revoked employers lose access immediately while their records and job history stay preserved.
              </p>
            </div>
            <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  placeholder="Search business, owner, email, city, code..."
                  className="w-full rounded-lg border border-[#E5E7EB] pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <select
                value={empStatusFilter}
                onChange={(e) => setEmpStatusFilter(e.target.value)}
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>

            {employers.length === 0 ? (
              <EmptyState title="No employers match your filter" description="" />
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {employers.map((emp) => (
                  <div
                    key={emp.userId}
                    className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-[#0F172A]">
                          <DynText text={emp.businessName} mode="name" />
                        </h3>
                        <StatusLabel status={emp.verificationStatus} />
                        <StatusLabel status={emp.user.accountStatus} />
                      </div>
                      <p className="text-xs text-[#6B7280]">
                        {emp.employerCode} · <DynText text={emp.user.fullName} mode="name" /> · {emp.user.email} · {emp.user.mobile}
                      </p>
                      <p className="text-xs text-[#4B5563]">
                        <DynText text={emp.businessCategory} /> · <DynText text={emp.city} mode="name" />, <DynText text={emp.state} mode="name" /> · {emp.jobsCount} jobs · Docs: {emp.documents.length}
                      </p>
                      {emp.rejectionReason && (
                        <p className="text-xs text-red-700 font-medium">
                          Last reason: <DynText text={emp.rejectionReason} mode="mixed" />
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEmployer(emp);
                        setEmpReason('');
                      }}
                      className="rounded-lg bg-[#080B55] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#17165F] whitespace-nowrap shrink-0"
                    >
                      Manage Access
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'history' ? (
          <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
            {history.length === 0 ? (
              <p className="p-6 text-sm text-[#6B7280]">{t('ver.noHistory')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs uppercase tracking-wider text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('common.job')}</th>
                      <th className="px-4 py-3">{t('sup.filterStatus')}</th>
                      <th className="px-4 py-3">Reviewer</th>
                      <th className="px-4 py-3">{t('ver.reasonLabel')}</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {history.map((h) => (
                      <tr key={h.id} className="hover:bg-[#FAFBFE]">
                        <td className="px-4 py-3 font-semibold text-[#0F172A]"><DynText text={h.subjectName} mode="name" /></td>
                        <td className="px-4 py-3"><StatusLabel status={h.decision} /></td>
                        <td className="px-4 py-3 text-[#4B5563]"><DynText text={h.reviewedByName} mode="name" /></td>
                        <td className="px-4 py-3 text-[#4B5563] max-w-sm"><DynText text={h.reason} mode="mixed" /></td>
                        <td className="px-4 py-3 text-xs text-[#6B7280] tabular-nums whitespace-nowrap">
                          {formatDateTime(h.decidedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-2xl space-y-5">
            <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#080B55]">{t('ver.navProfile')}</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-[#6B7280]">{t('auth.fullName')}</dt>
                  <dd className="font-semibold text-[#0F172A] mt-0.5"><DynText text={user?.fullName} mode="name" /></dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B7280]">{t('auth.email')}</dt>
                  <dd className="font-semibold text-[#0F172A] mt-0.5">{user?.email}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B7280]">{t('auth.mobile')}</dt>
                  <dd className="font-semibold text-[#0F172A] mt-0.5">{user?.mobile}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B7280]">{t('language')}</dt>
                  <dd className="mt-1"><LanguageSelect id="ver-profile-lang" /></dd>
                </div>
              </dl>
              <div className="pt-4 border-t border-[#E5E7EB] flex justify-end">
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('wb:request-logout'))}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                >
                  <LogOut className="w-4 h-4" /> {t('nav.signOut')}
                </button>
              </div>
            </div>
            {user?.loginHistory && user.loginHistory.length > 0 && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#080B55]">Login Activity</h3>
                <ul className="divide-y divide-[#E5E7EB] text-xs">
                  {user.loginHistory.slice(0, 8).map((entry, idx) => (
                    <li key={idx} className="py-2 flex items-center justify-between gap-3">
                      <span className="text-[#374151]">{entry.note} ({entry.portal})</span>
                      <span className="text-[#6B7280] tabular-nums">{formatDateTime(entry.at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Job Inspection Modal */}
      <Modal
        open={Boolean(selectedJob)}
        title={selectedJob ? `${t('ver.inspectJob')}: ${selectedJob.title}` : ''}
        onClose={() => setSelectedJob(null)}
        maxWidth="max-w-3xl"
      >
        {selectedJob && (
          <div className="space-y-5 text-sm">
            {/* Risk Flags */}
            {(selectedJob.flags.possibleDuplicate ||
              selectedJob.flags.unverifiedEmployer ||
              selectedJob.flags.unusuallyHighWage) && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-1.5">
                {selectedJob.flags.possibleDuplicate && (
                  <p className="text-xs font-semibold text-[#DC2626] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> {t('ver.flagDuplicate')}
                  </p>
                )}
                {selectedJob.flags.unverifiedEmployer && (
                  <p className="text-xs font-semibold text-[#B45309] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> {t('ver.flagUnverified')}
                  </p>
                )}
                {selectedJob.flags.unusuallyHighWage && (
                  <p className="text-xs font-semibold text-[#B45309] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> {t('ver.flagHighWage')}
                  </p>
                )}
              </div>
            )}

            {/* Job Details */}
            <div className="rounded-xl bg-[#F5F6FA] border border-[#E5E7EB] p-4 space-y-2">
              <h4 className="font-display text-sm font-bold text-[#080B55]">{t('ver.jobInfo')}</h4>
              <p className="text-sm text-[#374151] whitespace-pre-wrap"><DynText text={selectedJob.description} /></p>
              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 text-xs">
                <div><dt className="text-[#6B7280]">Category</dt><dd className="font-semibold"><DynText text={selectedJob.categoryName} /></dd></div>
                <div><dt className="text-[#6B7280]">Wage</dt><dd className="font-semibold">{formatINR(selectedJob.dailyWage)}/day (<DynText text={selectedJob.paymentFrequency} />)</dd></div>
                <div><dt className="text-[#6B7280]">Vacancies</dt><dd className="font-semibold">{selectedJob.vacancies}</dd></div>
                <div><dt className="text-[#6B7280]">Location</dt><dd className="font-semibold"><DynText text={selectedJob.locationLabel} mode="mixed" /></dd></div>
                <div><dt className="text-[#6B7280]">Schedule</dt><dd className="font-semibold">{formatDate(selectedJob.startDate)} – {formatDate(selectedJob.endDate)}</dd></div>
                <div><dt className="text-[#6B7280]">Hours</dt><dd className="font-semibold"><DynText text={selectedJob.workingHours} /></dd></div>
                <div><dt className="text-[#6B7280]">Job Type</dt><dd className="font-semibold"><DynText text={selectedJob.jobType} /></dd></div>
                <div><dt className="text-[#6B7280]">Food / Stay</dt><dd className="font-semibold">{selectedJob.foodProvided ? 'Food' : 'No Food'} / {selectedJob.accommodationProvided ? 'Stay' : 'No Stay'}</dd></div>
                <div><dt className="text-[#6B7280]">Skills</dt><dd className="font-semibold"><DynText text={selectedJob.requiredSkills.join(', ')} /></dd></div>
              </dl>
              {selectedJob.instructions && (
                <p className="text-xs text-[#4B5563] pt-2 border-t border-[#E5E7EB]">
                  <strong>Instructions:</strong> <DynText text={selectedJob.instructions} />
                </p>
              )}
            </div>

            {/* Employer & Contact Info */}
            {selectedJob.employerDetails && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1 text-xs">
                  <h4 className="font-display text-sm font-bold text-[#080B55]">{t('ver.employerInfo')}</h4>
                  <p><strong><DynText text={selectedJob.employerDetails.businessName} mode="name" /></strong> ({selectedJob.employerDetails.employerCode})</p>
                  <p><DynText text={selectedJob.employerDetails.businessCategory} /></p>
                  <p><DynText text={`${selectedJob.employerDetails.address}, ${selectedJob.employerDetails.city}, ${selectedJob.employerDetails.state}`} mode="mixed" /></p>
                  <p>Status: <StatusLabel status={selectedJob.employerDetails.verificationStatus} /></p>
                </div>
                <div className="space-y-1 text-xs">
                  <h4 className="font-display text-sm font-bold text-[#080B55]">{t('ver.contactInfo')}</h4>
                  <p><DynText text={selectedJob.employerDetails.contactName} mode="name" /></p>
                  <p>{selectedJob.employerDetails.contactEmail}</p>
                  <p>{selectedJob.employerDetails.contactMobile}</p>
                  {selectedJob.contactInfo && <p className="text-[#17165F]">{selectedJob.contactInfo}</p>}
                </div>
              </div>
            )}

            {/* Supporting Documents */}
            {((selectedJob.documents || []).length > 0 || (selectedJob.employerDetails?.documents || []).length > 0) && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 space-y-2">
                <h4 className="font-display text-sm font-bold text-[#080B55]">{t('ver.documents')}</h4>
                <div className="flex flex-wrap gap-2">
                  {[...(selectedJob.documents || []), ...(selectedJob.employerDetails?.documents || [])].map((doc) => (
                    <span
                      key={doc.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5F6FA] border border-[#E5E7EB] px-2.5 py-1.5 text-xs"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#080B55]" />
                      {doc.docType}: {doc.fileName} ({doc.verificationStatus})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Checklist */}
            <div className="space-y-2">
              <h4 className="font-display text-sm font-bold text-[#080B55]">{t('ver.checklistTitle')}</h4>
              <div className="grid grid-cols-1 gap-2">
                {CHECKLIST_KEYS.map((key) => {
                  const checked = checkedKeys.includes(key);
                  return (
                    <label
                      key={key}
                      className="flex items-center gap-2.5 rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs cursor-pointer hover:bg-[#F5F6FA]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setCheckedKeys((prev) =>
                            e.target.checked ? [...prev, key] : prev.filter((x) => x !== key),
                          )
                        }
                        className="accent-[#080B55]"
                      />
                      <span>{t(key)}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Reason / Feedback */}
            <div>
              <label className="block text-xs font-semibold text-[#080B55] mb-1">
                {t('ver.reasonLabel')}
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('ver.reasonPlaceholder')}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm focus:border-[#080B55] focus:outline-none"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#E5E7EB]">
              <button
                type="button"
                disabled={deciding}
                onClick={() => handleDecision('under_review')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#080B55] px-3.5 py-2 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA] disabled:opacity-50"
              >
                <Clock className="w-3.5 h-3.5" /> {t('ver.markUnderReview')}
              </button>
              <button
                type="button"
                disabled={deciding}
                onClick={() => handleDecision('changes_required')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-3.5 py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-50"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> {t('ver.requestChangesBtn')}
              </button>
              <button
                type="button"
                disabled={deciding}
                onClick={() => handleDecision('rejected')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" /> {t('ver.rejectBtn')}
              </button>
              <button
                type="button"
                disabled={deciding}
                onClick={() => handleDecision('approved')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> {t('ver.approveBtn')}
              </button>
            </div>
          </div>
        )}
      </Modal>
      {/* Employer Access Control Modal */}
      <Modal
        open={Boolean(selectedEmployer)}
        title={selectedEmployer ? `Employer Access: ${selectedEmployer.businessName}` : ''}
        onClose={() => setSelectedEmployer(null)}
        maxWidth="max-w-2xl"
      >
        {selectedEmployer && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl bg-[#F5F6FA] border border-[#E5E7EB] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[#6B7280]">Owner / Contact</p>
                <p className="font-semibold text-[#0F172A]"><DynText text={selectedEmployer.user.fullName} mode="name" /></p>
                <p>{selectedEmployer.user.email}</p>
                <p>{selectedEmployer.user.mobile}</p>
              </div>
              <div>
                <p className="text-[#6B7280]">Verification &amp; Account Status</p>
                <div className="flex flex-wrap gap-2 mt-1">
                  <StatusLabel status={selectedEmployer.verificationStatus} />
                  <StatusLabel status={selectedEmployer.user.accountStatus} />
                </div>
                <p className="mt-1 text-[#4B5563]">{selectedEmployer.jobsCount} historical job postings</p>
              </div>
            </div>

            {selectedEmployer.documents.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-2">
                <h4 className="font-display text-xs font-bold text-[#080B55] uppercase tracking-wider">Submitted Documents</h4>
                <div className="flex flex-wrap gap-2">
                  {selectedEmployer.documents.map((doc) => (
                    <span
                      key={doc.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5F6FA] border border-[#E5E7EB] px-2.5 py-1.5 text-xs"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#080B55]" />
                      {doc.docType}: {doc.docNumberMasked} ({doc.verificationStatus})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {selectedEmployer.history && selectedEmployer.history.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-2">
                <h4 className="font-display text-xs font-bold text-[#080B55] uppercase tracking-wider">Verification History</h4>
                <ul className="divide-y divide-[#E5E7EB] text-xs max-h-40 overflow-y-auto">
                  {selectedEmployer.history.map((h) => (
                    <li key={h.id} className="py-2 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-[#0F172A]"><DynText text={h.reason} mode="mixed" /></p>
                        <p className="text-[#6B7280]"><DynText text={h.reviewedByName} mode="name" /> · {formatDateTime(h.decidedAt)}</p>
                      </div>
                      <StatusLabel status={h.decision} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#080B55] mb-1">
                Reason / Verification Note (required for Reject or Revoke)
              </label>
              <textarea
                rows={3}
                value={empReason}
                onChange={(e) => setEmpReason(e.target.value)}
                placeholder="Enter reason for rejection, revocation, or verification note..."
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm focus:border-[#080B55] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
              {(selectedEmployer.verificationStatus === 'revoked' ||
                selectedEmployer.verificationStatus === 'rejected' ||
                selectedEmployer.user.accountStatus !== 'active') && (
                <button
                  type="button"
                  disabled={empDeciding}
                  onClick={() => handleEmployerDecision('restored')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#080B55] px-4 py-2 text-xs font-bold text-[#FFC928] hover:bg-[#17165F] disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Access
                </button>
              )}
              {selectedEmployer.verificationStatus === 'approved' && (
                <button
                  type="button"
                  disabled={empDeciding}
                  onClick={() => handleEmployerDecision('revoked')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <ShieldOff className="w-3.5 h-3.5" /> Revoke Access
                </button>
              )}
              {selectedEmployer.verificationStatus === 'pending' && (
                <>
                  <button
                    type="button"
                    disabled={empDeciding}
                    onClick={() => handleEmployerDecision('rejected')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                  <button
                    type="button"
                    disabled={empDeciding}
                    onClick={() => handleEmployerDecision('approved')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve Access
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
