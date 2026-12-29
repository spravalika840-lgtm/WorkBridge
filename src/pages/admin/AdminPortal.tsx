import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  CheckSquare,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  ShieldCheck,
  User,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ActionKey,
  AttendanceRecord,
  AuditLogItem,
  BulkRecruitmentRequest,
  ComplaintItem,
  EmployerProfile,
  JobApplication,
  JobCategory,
  JobPosting,
  ModuleKey,
  NotificationItem,
  NotificationTemplate,
  PaymentRecord,
  PublicUser,
  RoleDefinition,
  SystemSettings,
  UrgentRecruitmentRequest,
  VerificationHistoryItem,
  WageRecord,
  WorkerProfile,
} from '../../../shared/types.ts';
import { DashboardLayout, type SidebarNavItem } from '../../components/layout/DashboardLayout.tsx';
import {
  FeedbackBanner,
  KpiCard,
  LoadingRows,
  Modal,
  StatusLabel,
} from '../../components/ui/Primitives.tsx';
import { LanguageSelect } from '../../components/ui/SessionControls.tsx';
import { apiFetch, downloadCsvFile, formatDate, formatINR, getDashboardPathForRole, getRoleLabel, hasClientPermission } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';

interface AdminDashData {
  stats: Record<string, number>;
  charts: {
    cityActivity: Array<{ city: string; jobs: number; workers: number }>;
    categoryJobs: Array<{ name: string; jobs: number }>;
    applicationPipeline: Array<{ stage: string; count: number }>;
    registrationTrend: Array<{ month: string; workers: number; employers: number; jobs: number }>;
  };
  recentLogs: AuditLogItem[];
}

export function AdminPortal() {
  const { user, switchRole } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isSuperAdmin = user?.role === 'super_admin';
  const canViewDashboard = isSuperAdmin || hasClientPermission(user, 'dashboard', 'view');

  const defaultTab = canViewDashboard
    ? 'dashboard'
    : user?.role === 'verification_manager'
      ? 'verifications'
      : user?.role === 'support_manager'
        ? 'complaints'
        : 'profile';

  const [section, setSection] = useState(defaultTab);
  const [dash, setDash] = useState<AdminDashData | null>(null);
  const [dashDenied, setDashDenied] = useState(false);
  const [workers, setWorkers] = useState<Array<PublicUser & { profile?: WorkerProfile; categoryName: string }>>([]);
  const [employers, setEmployers] = useState<Array<PublicUser & { profile?: EmployerProfile; jobsCount: number }>>([]);
  const [verifData, setVerifData] = useState<{
    workers: Array<WorkerProfile & { user: PublicUser }>;
    employers: Array<EmployerProfile & { user: PublicUser }>;
    history: VerificationHistoryItem[];
  } | null>(null);
  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [applications, setApplications] = useState<Array<JobApplication & { workerName: string }>>([]);
  const [recruitment, setRecruitment] = useState<{
    urgent: UrgentRecruitmentRequest[];
    bulk: BulkRecruitmentRequest[];
  } | null>(null);
  const [attWages, setAttWages] = useState<{
    attendance: AttendanceRecord[];
    wages: WageRecord[];
    payments: PaymentRecord[];
  } | null>(null);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [supportStaff, setSupportStaff] = useState<Array<{ id: string; fullName: string; role: string }>>([]);
  const [notifData, setNotifData] = useState<{
    notifications: NotificationItem[];
    templates: NotificationTemplate[];
  } | null>(null);
  const [rolesData, setRolesData] = useState<{
    roles: RoleDefinition[];
    modules: Array<{ key: ModuleKey; label: string }>;
    actions: ActionKey[];
  } | null>(null);
  const [admins, setAdmins] = useState<PublicUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Form states
  const [catForm, setCatForm] = useState({ name: '', description: '', iconName: 'Briefcase' });
  const [broadcastForm, setBroadcastForm] = useState({ title: '', message: '', targetRole: 'all', channel: 'in_app' });
  const [newAdminForm, setNewAdminForm] = useState({
    fullName: '',
    email: '',
    mobile: '',
    password: '',
    role: 'admin',
    allowWorker: false,
    allowEmployer: false,
  });
  const [showNewAdminPwd, setShowNewAdminPwd] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<PublicUser | null>(null);
  const [editAdminForm, setEditAdminForm] = useState({
    fullName: '',
    mobile: '',
    role: 'admin',
    accountStatus: 'active',
    allowWorker: false,
    allowEmployer: false,
  });
  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<PublicUser | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  // Sync tab with ?tab= and Voice Assistant custom navigation events
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam) {
      const normalized =
        tabParam === 'audit'
          ? 'audit-logs'
          : tabParam === 'attendance_wages'
            ? 'attendance-wages'
            : tabParam;
      setSection(normalized);
    }
  }, [searchParams]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ portal?: string; tab?: string }>).detail;
      if (detail?.portal === 'admin' && detail.tab) {
        const normalized =
          detail.tab === 'audit'
            ? 'audit-logs'
            : detail.tab === 'attendance_wages'
              ? 'attendance-wages'
              : detail.tab;
        setSection(normalized);
      }
    };
    window.addEventListener('wb:navigate-tab', handler);
    return () => window.removeEventListener('wb:navigate-tab', handler);
  }, []);

  const loadSectionData = useCallback(async () => {
    setLoading(true);
    setDashDenied(false);
    try {
      if (canViewDashboard) {
        try {
          const dRes = await apiFetch<AdminDashData>('/api/admin/dashboard');
          setDash(dRes);
        } catch {
          setDash(null);
          setDashDenied(true);
        }
      } else {
        setDash(null);
        setDashDenied(true);
      }

      if (hasClientPermission(user, 'workers', 'view')) {
        const res = await apiFetch<{ workers: typeof workers }>('/api/admin/workers');
        setWorkers(res.workers);
      }
      if (hasClientPermission(user, 'employers', 'view')) {
        const res = await apiFetch<{ employers: typeof employers }>('/api/admin/employers');
        setEmployers(res.employers);
      }
      if (hasClientPermission(user, 'verifications', 'view')) {
        const res = await apiFetch<NonNullable<typeof verifData>>('/api/admin/verifications');
        setVerifData(res);
      }
      const catRes = await apiFetch<{ categories: JobCategory[] }>('/api/categories');
      setCategories(catRes.categories);
      if (hasClientPermission(user, 'jobs', 'view')) {
        const res = await apiFetch<{ jobs: JobPosting[] }>('/api/admin/jobs');
        setJobs(res.jobs);
      }
      if (hasClientPermission(user, 'applications', 'view')) {
        const res = await apiFetch<{ applications: typeof applications }>('/api/admin/applications');
        setApplications(res.applications);
      }
      if (hasClientPermission(user, 'recruitment', 'view')) {
        const res = await apiFetch<NonNullable<typeof recruitment>>('/api/admin/recruitment');
        setRecruitment(res);
      }
      if (hasClientPermission(user, 'attendance_wages', 'view')) {
        const res = await apiFetch<NonNullable<typeof attWages>>('/api/admin/attendance-wages');
        setAttWages(res);
      }
      if (hasClientPermission(user, 'complaints', 'view')) {
        const res = await apiFetch<{ complaints: ComplaintItem[]; supportStaff: typeof supportStaff }>('/api/admin/complaints');
        setComplaints(res.complaints);
        setSupportStaff(res.supportStaff);
      }
      if (hasClientPermission(user, 'notifications', 'view')) {
        const res = await apiFetch<NonNullable<typeof notifData>>('/api/admin/notifications');
        setNotifData(res);
      }
      if (isSuperAdmin) {
        const [rRes, admRes, logRes, setRes] = await Promise.all([
          apiFetch<NonNullable<typeof rolesData>>('/api/admin/roles'),
          apiFetch<{ admins: PublicUser[] }>('/api/admin/admins'),
          apiFetch<{ logs: AuditLogItem[] }>('/api/admin/audit-logs'),
          apiFetch<{ settings: SystemSettings }>('/api/admin/settings'),
        ]);
        setRolesData(rRes);
        setAdmins(admRes.admins);
        setAuditLogs(logRes.logs);
        setSettings(setRes.settings);
      }
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Unable to load admin data.', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [user, isSuperAdmin, canViewDashboard]);

  useEffect(() => {
    loadSectionData();
  }, [loadSectionData]);

  const navItems: SidebarNavItem[] = [
    ...(canViewDashboard ? [{ id: 'dashboard', label: t('admin.dashboard'), icon: LayoutDashboard }] : []),
    ...(hasClientPermission(user, 'workers', 'view')
      ? [{ id: 'workers', label: t('admin.workers'), icon: Users }]
      : []),
    ...(hasClientPermission(user, 'employers', 'view')
      ? [{ id: 'employers', label: t('admin.employers'), icon: Building2 }]
      : []),
    ...(hasClientPermission(user, 'verifications', 'view')
      ? [{ id: 'verifications', label: t('admin.verifications'), icon: ShieldCheck, badge: dash?.stats.pendingVerifications }]
      : []),
    ...(hasClientPermission(user, 'categories', 'view') || isSuperAdmin
      ? [{ id: 'categories', label: t('admin.categories'), icon: FolderKanban }]
      : []),
    ...(hasClientPermission(user, 'jobs', 'view')
      ? [{ id: 'jobs', label: t('admin.jobs'), icon: Briefcase }]
      : []),
    ...(hasClientPermission(user, 'applications', 'view')
      ? [{ id: 'applications', label: t('admin.applications'), icon: FileText }]
      : []),
    ...(hasClientPermission(user, 'recruitment', 'view')
      ? [{ id: 'recruitment', label: t('admin.recruitment'), icon: Activity }]
      : []),
    ...(hasClientPermission(user, 'attendance_wages', 'view')
      ? [{ id: 'attendance-wages', label: t('admin.attendance_wages'), icon: Wallet }]
      : []),
    ...(hasClientPermission(user, 'complaints', 'view')
      ? [{ id: 'complaints', label: t('admin.complaints'), icon: MessageSquare, badge: dash?.stats.openComplaints }]
      : []),
    ...(hasClientPermission(user, 'notifications', 'view')
      ? [{ id: 'notifications', label: t('admin.notifications'), icon: Bell }]
      : []),
    ...(hasClientPermission(user, 'reports', 'view')
      ? [{ id: 'reports', label: t('admin.reports'), icon: BarChart3 }]
      : []),
    ...(isSuperAdmin
      ? [
          { id: 'roles', label: t('admin.roles'), icon: UserCog },
          { id: 'audit-logs', label: t('admin.audit'), icon: CheckSquare },
          { id: 'settings', label: t('admin.settings'), icon: Settings },
        ]
      : []),
    { id: 'profile', label: t('admin.profile'), icon: User },
  ];

  const handleWorkerAction = async (id: string, body: Record<string, string>) => {
    try {
      await apiFetch(`/api/admin/workers/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setFeedback({ msg: 'Worker account updated.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const handleEmployerAction = async (id: string, body: Record<string, string>) => {
    try {
      await apiFetch(`/api/admin/employers/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setFeedback({ msg: 'Employer account updated.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const handleVerificationDecision = async (
    type: 'worker' | 'employer',
    id: string,
    decision: 'approved' | 'rejected',
  ) => {
    try {
      await apiFetch(`/api/admin/verifications/${type}/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          checklist: ['Profile data reviewed', 'Document number checked', 'Contact consistent'],
          reason: rejectReasons[id] || (decision === 'approved' ? 'Verified by review team.' : ''),
        }),
      });
      setFeedback({ msg: `${type} verification ${decision}.`, type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Decision failed.', type: 'error' });
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/categories', { method: 'POST', body: JSON.stringify(catForm) });
      setCatForm({ name: '', description: '', iconName: 'Briefcase' });
      setFeedback({ msg: 'Job category created.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not create category.', type: 'error' });
    }
  };

  const handleToggleCategory = async (id: string) => {
    try {
      await apiFetch(`/api/admin/categories/${id}/toggle`, { method: 'PATCH' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Toggle failed.', type: 'error' });
    }
  };

  const handleJobStatus = async (id: string, status: string) => {
    try {
      await apiFetch(`/api/admin/jobs/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setFeedback({ msg: `Job updated to ${status}.`, type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const handleUpdateComplaint = async (id: string, body: Record<string, string>) => {
    try {
      await apiFetch(`/api/admin/complaints/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setFeedback({ msg: 'Complaint updated.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ sentCount: number }>('/api/admin/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify(broadcastForm),
      });
      setBroadcastForm({ title: '', message: '', targetRole: 'all', channel: 'in_app' });
      setFeedback({ msg: `Announcement dispatched to ${res.sentCount} users.`, type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Broadcast failed.', type: 'error' });
    }
  };

  const handleToggleRolePerm = async (role: RoleDefinition, moduleKey: ModuleKey, action: ActionKey) => {
    const current = role.permissions[moduleKey] || [];
    const next = current.includes(action)
      ? current.filter((a) => a !== action)
      : [...current, action];
    const updated = { ...role.permissions, [moduleKey]: next };
    try {
      await apiFetch(`/api/admin/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: updated }),
      });
      setFeedback({ msg: `Updated ${role.name} permission for ${moduleKey}.${action}.`, type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Permission update failed.', type: 'error' });
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const allowedPortalRoles: Array<'worker' | 'employer'> = [];
      if (newAdminForm.role === 'admin') {
        if (newAdminForm.allowWorker) allowedPortalRoles.push('worker');
        if (newAdminForm.allowEmployer) allowedPortalRoles.push('employer');
      }
      await apiFetch('/api/admin/admins', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newAdminForm.fullName,
          email: newAdminForm.email,
          mobile: newAdminForm.mobile,
          password: newAdminForm.password,
          role: newAdminForm.role,
          allowedPortalRoles,
        }),
      });
      setNewAdminForm({
        fullName: '',
        email: '',
        mobile: '',
        password: '',
        role: 'admin',
        allowWorker: false,
        allowEmployer: false,
      });
      setFeedback({ msg: 'Administrator account created.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Admin creation failed.', type: 'error' });
    }
  };

  const openEditAdmin = (admin: PublicUser) => {
    setEditingAdmin(admin);
    setEditAdminForm({
      fullName: admin.fullName,
      mobile: admin.mobile,
      role: admin.role,
      accountStatus: admin.accountStatus,
      allowWorker: Boolean(admin.allowedPortalRoles?.includes('worker')),
      allowEmployer: Boolean(admin.allowedPortalRoles?.includes('employer')),
    });
  };

  const handleSaveAdminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;
    const allowedPortalRoles: Array<'worker' | 'employer'> = [];
    if (editAdminForm.role === 'admin') {
      if (editAdminForm.allowWorker) allowedPortalRoles.push('worker');
      if (editAdminForm.allowEmployer) allowedPortalRoles.push('employer');
    }
    try {
      await apiFetch(`/api/admin/admins/${editingAdmin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editAdminForm.fullName,
          mobile: editAdminForm.mobile,
          role: editAdminForm.role,
          accountStatus: editAdminForm.accountStatus,
          allowedPortalRoles,
        }),
      });
      setEditingAdmin(null);
      setFeedback({ msg: 'Administrator access updated. Active sessions refreshed.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const handleAdminQuickStatus = async (admin: PublicUser, accountStatus: 'active' | 'inactive' | 'suspended') => {
    try {
      await apiFetch(`/api/admin/admins/${admin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus }),
      });
      setFeedback({
        msg:
          accountStatus === 'active'
            ? `Access restored for ${admin.fullName}.`
            : `Access updated to ${accountStatus} and active sessions invalidated for ${admin.fullName}.`,
        type: 'success',
      });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Status update failed.', type: 'error' });
    }
  };

  const handleResetAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPasswordVal.length < 8) {
      setFeedback({ msg: t('auth.errMinPassword'), type: 'error' });
      return;
    }
    try {
      await apiFetch(`/api/admin/admins/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPasswordVal }),
      });
      setResetTarget(null);
      setResetPasswordVal('');
      setFeedback({ msg: 'Password reset and existing sessions invalidated.', type: 'success' });
      await loadSectionData();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Password reset failed.', type: 'error' });
    }
  };

  const handleSwitchPortal = async (target: 'worker' | 'employer') => {
    try {
      const updated = await switchRole(target);
      navigate(getDashboardPathForRole(updated.activeRole || updated.role), { replace: true });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Switch failed.', type: 'error' });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settings) });
      setFeedback({ msg: 'Platform settings saved.', type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Save failed.', type: 'error' });
    }
  };

  const exportPlatformCsv = () => {
    downloadCsvFile(
      'workbridge-platform-report.csv',
      ['Job ID', 'Title', 'Employer', 'Category', 'City', 'Daily Wage', 'Vacancies', 'Status'],
      jobs.map((j) => [j.id, j.title, j.employerName, j.categoryName, j.city, j.dailyWage, j.vacancies, j.status]),
    );
  };

  return (
    <DashboardLayout
      portalTitle={t(`role.${user?.role || 'admin'}`)}
      items={navItems}
      activeId={section}
      onSelect={setSection}
    >
      <div className="space-y-6">
        {feedback && (
          <FeedbackBanner message={feedback.msg} type={feedback.type} onClose={() => setFeedback(null)} />
        )}

        {loading && !dash && section !== 'profile' ? (
          <LoadingRows count={5} />
        ) : (
          <>
            {/* DASHBOARD */}
            {section === 'dashboard' && dashDenied && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
                {t('admin.noDashboardAccess')}
              </div>
            )}
            {section === 'dashboard' && dash && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <KpiCard label={t('ap.kpiTotalWorkers')} value={dash.stats.totalWorkers} />
                  <KpiCard label={t('ap.kpiTotalEmployers')} value={dash.stats.totalEmployers} />
                  <KpiCard label={t('ap.kpiAdmins')} value={dash.stats.totalAdmins} />
                  <KpiCard label={t('ap.kpiActiveJobs')} value={dash.stats.activeJobs} accent="green" />
                  <KpiCard label={t('ap.kpiTotalApps')} value={dash.stats.totalApplications} />
                  <KpiCard label={t('ap.kpiWorkersHired')} value={dash.stats.workersHired} accent="green" />
                  <KpiCard label={t('ap.kpiPendingVerif')} value={dash.stats.pendingVerifications} accent="amber" />
                  <KpiCard label={t('ap.kpiOpenComplaints')} value={dash.stats.openComplaints} accent="red" />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5">
                    <h2 className="font-display text-base font-bold text-[#080B55] mb-4">{t('ap.trendsTitle')}</h2>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={dash.charts.registrationTrend}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                          <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="workers" stroke="#080B55" strokeWidth={2} name={t('admin.workers')} />
                          <Line type="monotone" dataKey="employers" stroke="#FFC928" strokeWidth={2} name={t('admin.employers')} />
                          <Line type="monotone" dataKey="jobs" stroke="#16A34A" strokeWidth={2} name={t('admin.jobs')} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5">
                    <h2 className="font-display text-base font-bold text-[#080B55] mb-4">{t('ap.locationActivityTitle')}</h2>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dash.charts.cityActivity}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                          <XAxis dataKey="city" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Bar dataKey="jobs" fill="#080B55" radius={[4, 4, 0, 0]} name={t('admin.jobs')} />
                          <Bar dataKey="workers" fill="#FFC928" radius={[4, 4, 0, 0]} name={t('admin.workers')} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* WORKERS */}
            {section === 'workers' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('ap.colWorkerId')}</th>
                      <th className="px-4 py-3">{t('ap.colNameContact')}</th>
                      <th className="px-4 py-3">{t('ap.colCatCity')}</th>
                      <th className="px-4 py-3">{t('ap.colVerification')}</th>
                      <th className="px-4 py-3">{t('ap.colAccount')}</th>
                      <th className="px-4 py-3 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {workers.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3 font-mono text-xs">{w.profile?.workerCode}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0F172A]">{w.fullName}</p>
                          <p className="text-xs text-[#6B7280]">{w.mobile} · {w.email}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">{w.categoryName} · {w.profile?.city}</td>
                        <td className="px-4 py-3"><StatusLabel status={w.profile?.verificationStatus || 'pending'} /></td>
                        <td className="px-4 py-3"><StatusLabel status={w.accountStatus} /></td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {hasClientPermission(user, 'workers', 'edit') && (
                            <>
                              <button type="button" onClick={() => handleWorkerAction(w.id, { verificationStatus: 'approved' })} className="text-xs font-semibold text-[#16A34A] hover:underline">{t('common.verify')}</button>
                              <button type="button" onClick={() => handleWorkerAction(w.id, { accountStatus: w.accountStatus === 'active' ? 'blocked' : 'active' })} className="text-xs font-semibold text-[#DC2626] hover:underline">
                                {w.accountStatus === 'active' ? t('ap.block') : t('ap.activate')}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* EMPLOYERS */}
            {section === 'employers' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">ID</th>
                      <th className="px-4 py-3">{t('ap.colBusiness')}</th>
                      <th className="px-4 py-3">{t('ap.colCityJobs')}</th>
                      <th className="px-4 py-3">{t('ap.colVerification')}</th>
                      <th className="px-4 py-3">{t('ap.colAccount')}</th>
                      <th className="px-4 py-3 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {employers.map((e) => (
                      <tr key={e.id}>
                        <td className="px-4 py-3 font-mono text-xs">{e.profile?.employerCode}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0F172A]">{e.profile?.businessName}</p>
                          <p className="text-xs text-[#6B7280]">{e.fullName} · {e.email}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">{e.profile?.city} · {e.jobsCount} jobs</td>
                        <td className="px-4 py-3"><StatusLabel status={e.profile?.verificationStatus || 'pending'} /></td>
                        <td className="px-4 py-3"><StatusLabel status={e.accountStatus} /></td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {hasClientPermission(user, 'employers', 'edit') && (
                            <>
                              <button type="button" onClick={() => handleEmployerAction(e.id, { verificationStatus: 'approved' })} className="text-xs font-semibold text-[#16A34A] hover:underline">{t('common.approve')}</button>
                              <button type="button" onClick={() => handleEmployerAction(e.id, { accountStatus: e.accountStatus === 'active' ? 'blocked' : 'active' })} className="text-xs font-semibold text-[#DC2626] hover:underline">
                                {e.accountStatus === 'active' ? t('ap.block') : t('ap.activate')}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* VERIFICATION WORKSPACE */}
            {section === 'verifications' && verifData && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-4">
                    <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.workerVerifTitle')}</h2>
                    {verifData.workers.map((w) => (
                      <div key={w.userId} className="rounded-lg bg-[#F5F6FA] p-4 space-y-2 border border-[#E5E7EB]">
                        <div className="flex justify-between">
                          <div>
                            <p className="font-semibold text-sm text-[#0F172A]">{w.user.fullName}</p>
                            <p className="text-xs text-[#6B7280]">{w.workerCode} · {w.city}</p>
                          </div>
                          <StatusLabel status={w.verificationStatus} />
                        </div>
                        <p className="text-xs text-[#4B5563]">
                          Docs: {w.documents.map((d) => `${d.docType} (${d.docNumberMasked})`).join(', ') || 'None uploaded'}
                        </p>
                        {w.verificationStatus === 'pending' && (
                          <div className="flex flex-col sm:flex-row gap-2 pt-2">
                            <input
                              type="text"
                              placeholder={t('ap.rejectReasonPlaceholder')}
                              value={rejectReasons[w.userId] || ''}
                              onChange={(e) => setRejectReasons({ ...rejectReasons, [w.userId]: e.target.value })}
                              className="flex-1 rounded border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
                            />
                            <button type="button" onClick={() => handleVerificationDecision('worker', w.userId, 'approved')} className="rounded bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white">{t('common.approve')}</button>
                            <button type="button" onClick={() => handleVerificationDecision('worker', w.userId, 'rejected')} className="rounded bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white">{t('common.reject')}</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-4">
                    <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.employerVerifTitle')}</h2>
                    {verifData.employers.map((e) => (
                      <div key={e.userId} className="rounded-lg bg-[#F5F6FA] p-4 space-y-2 border border-[#E5E7EB]">
                        <div className="flex justify-between">
                          <div>
                            <p className="font-semibold text-sm text-[#0F172A]">{e.businessName}</p>
                            <p className="text-xs text-[#6B7280]">{e.employerCode} · {e.city}</p>
                          </div>
                          <StatusLabel status={e.verificationStatus} />
                        </div>
                        <p className="text-xs text-[#4B5563]">
                          Docs: {e.documents.map((d) => `${d.docType} (${d.docNumberMasked})`).join(', ') || 'None uploaded'}
                        </p>
                        {e.verificationStatus === 'pending' && (
                          <div className="flex flex-col sm:flex-row gap-2 pt-2">
                            <input
                              type="text"
                              placeholder={t('ap.rejectReasonPlaceholder')}
                              value={rejectReasons[e.userId] || ''}
                              onChange={(e2) => setRejectReasons({ ...rejectReasons, [e.userId]: e2.target.value })}
                              className="flex-1 rounded border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
                            />
                            <button type="button" onClick={() => handleVerificationDecision('employer', e.userId, 'approved')} className="rounded bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white">{t('common.approve')}</button>
                            <button type="button" onClick={() => handleVerificationDecision('employer', e.userId, 'rejected')} className="rounded bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white">{t('common.reject')}</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-[#E5E7EB] p-5">
                  <h2 className="font-display text-base font-bold text-[#080B55] mb-3">{t('ap.verifHistoryTitle')}</h2>
                  <ul className="divide-y divide-[#E5E7EB] text-xs">
                    {verifData.history.map((h) => (
                      <li key={h.id} className="py-2.5 flex items-center justify-between gap-4">
                        <span><strong>{h.subjectName}</strong> ({h.subjectType}) — {h.reason} · by {h.reviewedByName}</span>
                        <StatusLabel status={h.decision} />
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* CATEGORIES */}
            {section === 'categories' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {hasClientPermission(user, 'categories', 'create') && (
                  <form onSubmit={handleCreateCategory} className="lg:col-span-4 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3 h-fit">
                    <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.addCategoryTitle')}</h2>
                    <input type="text" required placeholder={t('ap.categoryNamePlaceholder')} value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <input type="text" placeholder={t('ap.shortDescPlaceholder')} value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <button type="submit" className="w-full rounded-lg bg-[#FFC928] py-2 text-sm font-bold text-[#080B55]">{t('ap.createCategory')}</button>
                  </form>
                )}
                <div className="lg:col-span-8 rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-3">{t('ap.colCategory')}</th>
                        <th className="px-4 py-3 text-right">{t('ap.colActiveJobs')}</th>
                        <th className="px-4 py-3">{t('status')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colAction')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {categories.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-medium">{c.name}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{c.jobCount || 0}</td>
                          <td className="px-4 py-3"><StatusLabel status={c.isActive ? 'active' : 'inactive'} /></td>
                          <td className="px-4 py-3 text-right">
                            <button type="button" onClick={() => handleToggleCategory(c.id)} className="text-xs font-semibold text-[#080B55] hover:underline">
                              {c.isActive ? t('admin.deactivate') : t('ap.activate')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* JOBS */}
            {section === 'jobs' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('wp.colJobTitle')}</th>
                      <th className="px-4 py-3">{t('common.employer')}</th>
                      <th className="px-4 py-3 text-right">{t('wp.colWage')}</th>
                      <th className="px-4 py-3">{t('status')}</th>
                      <th className="px-4 py-3 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {jobs.map((j) => (
                      <tr key={j.id}>
                        <td className="px-4 py-3 font-semibold">{j.title}</td>
                        <td className="px-4 py-3 text-xs text-[#4B5563]">{j.employerName}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(j.dailyWage)}</td>
                        <td className="px-4 py-3"><StatusLabel status={j.status} /></td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          <button type="button" onClick={() => handleJobStatus(j.id, j.status === 'active' ? 'paused' : 'active')} className="text-xs font-semibold text-[#080B55] hover:underline">
                            {j.status === 'active' ? t('ep.pause') : t('ap.activate')}
                          </button>
                          <button type="button" onClick={() => handleJobStatus(j.id, 'removed')} className="text-xs font-semibold text-[#DC2626] hover:underline">{t('common.remove')}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* APPLICATIONS */}
            {section === 'applications' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('common.worker')}</th>
                      <th className="px-4 py-3">{t('common.job')}</th>
                      <th className="px-4 py-3">{t('wp.colApplied')}</th>
                      <th className="px-4 py-3">{t('status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {applications.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3 font-medium">{a.workerName}</td>
                        <td className="px-4 py-3 text-xs">{a.job?.title}</td>
                        <td className="px-4 py-3 text-xs text-[#6B7280]">{formatDate(a.appliedAt)}</td>
                        <td className="px-4 py-3"><StatusLabel status={a.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* RECRUITMENT MONITORING */}
            {section === 'recruitment' && recruitment && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.urgentMonitorTitle')}</h2>
                  {recruitment.urgent.map((u) => (
                    <div key={u.id} className="rounded-lg bg-[#F5F6FA] p-4 text-xs space-y-1">
                      <div className="flex justify-between font-semibold"><span>{u.jobTitle}</span><StatusLabel status={u.urgencyLevel} /></div>
                      <p className="text-[#6B7280]">{u.employerName} · {u.city} · {t('home.bulkConfirmed')} {u.workersConfirmed}/{u.workersRequired}</p>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.bulkMonitorTitle')}</h2>
                  {recruitment.bulk.map((b) => (
                    <div key={b.id} className="rounded-lg bg-[#F5F6FA] p-4 text-xs space-y-1">
                      <div className="flex justify-between font-semibold"><span>{b.jobTitle}</span><StatusLabel status={b.status} /></div>
                      <p className="text-[#6B7280]">{t('home.bulkRequired')} {b.workersRequired} · {t('home.bulkNotified')} {b.workersNotified} · {t('home.bulkConfirmed')} {b.workersConfirmed} · {t('home.bulkRemaining')} {b.remainingVacancies}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ATTENDANCE & WAGES MONITOR */}
            {section === 'attendance-wages' && attWages && (
              <div className="space-y-6">
                <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                  <div className="px-5 py-4 border-b border-[#E5E7EB]"><h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.wageRecordsTitle')}</h2></div>
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-3">{t('common.worker')}</th>
                        <th className="px-4 py-3">{t('common.employer')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colDays')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colGross')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colPaid')}</th>
                        <th className="px-4 py-3 text-right">{t('wp.colPending')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {attWages.wages.map((w) => (
                        <tr key={w.id}>
                          <td className="px-4 py-3 font-medium">{w.workerName}</td>
                          <td className="px-4 py-3 text-xs text-[#6B7280]">{w.employerName}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{w.approvedDays}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(w.grossPayable)}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#16A34A] tabular-nums">{formatINR(w.paidAmount)}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#B45309] tabular-nums">{formatINR(w.pendingAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* COMPLAINTS / SUPPORT MANAGER */}
            {section === 'complaints' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] divide-y divide-[#E5E7EB]">
                {complaints.map((c) => (
                  <div key={c.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs text-[#6B7280]">{c.ticketNo} · {c.submittedByRole} · {c.submittedByName}</span>
                        <h3 className="text-sm font-bold text-[#0F172A]">{c.subject}</h3>
                      </div>
                      <StatusLabel status={c.status} />
                    </div>
                    <p className="text-xs text-[#4B5563]">{c.description}</p>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={c.status}
                        onChange={(e) => handleUpdateComplaint(c.id, { status: e.target.value })}
                        className="rounded border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="Open">Open</option>
                        <option value="Assigned">Assigned</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Resolved">Resolved</option>
                        <option value="Closed">Closed</option>
                      </select>
                      {supportStaff.length > 0 && (
                        <select
                          value={c.assignedToUserId || ''}
                          onChange={(e) => handleUpdateComplaint(c.id, { assignedToUserId: e.target.value, status: 'Assigned' })}
                          className="rounded border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="">{t('ap.assignStaffPlaceholder')}</option>
                          {supportStaff.map((s) => (
                            <option key={s.id} value={s.id}>{s.fullName}</option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUpdateComplaint(c.id, { status: 'Resolved', resolutionNote: 'Reviewed and resolved by Support team.' })}
                        className="rounded bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        {t('ap.markResolved')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* NOTIFICATIONS */}
            {section === 'notifications' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form onSubmit={handleBroadcast} className="lg:col-span-5 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3 h-fit">
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.broadcastTitle')}</h2>
                  <input type="text" required placeholder={t('ap.titlePlaceholder')} value={broadcastForm.title} onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                  <select value={broadcastForm.targetRole} onChange={(e) => setBroadcastForm({ ...broadcastForm, targetRole: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm">
                    <option value="all">All Users</option>
                    <option value="worker">Workers Only</option>
                    <option value="employer">Employers Only</option>
                    <option value="admin">Administrators Only</option>
                  </select>
                  <select value={broadcastForm.channel} onChange={(e) => setBroadcastForm({ ...broadcastForm, channel: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm">
                    <option value="in_app">In-App (Live)</option>
                    <option value="email">Email (Queued — needs provider)</option>
                    <option value="sms">SMS (Queued — needs provider)</option>
                  </select>
                  <textarea rows={3} required placeholder={t('ap.announcementPlaceholder')} value={broadcastForm.message} onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                  <button type="submit" className="w-full rounded-lg bg-[#FFC928] py-2.5 text-sm font-bold text-[#080B55]">{t('ap.broadcastBtn')}</button>
                </form>
                <div className="lg:col-span-7 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#080B55]">{t('ap.templatesTitle')}</h2>
                  {notifData?.templates.map((tpl) => (
                    <div key={tpl.id} className="rounded-lg bg-[#F5F6FA] p-3 text-xs">
                      <p className="font-mono font-semibold text-[#080B55]">{tpl.code}</p>
                      <p className="text-[#4B5563] mt-0.5">{tpl.bodyTemplate}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* REPORTS */}
            {section === 'reports' && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#080B55]">{t('ap.reportsTitle')}</h2>
                <p className="text-sm text-[#6B7280]">{t('ap.reportsDesc')}</p>
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={exportPlatformCsv} className="inline-flex items-center gap-2 rounded-lg bg-[#080B55] px-4 py-2.5 text-sm font-semibold text-white">
                    <Download className="w-4 h-4" /> {t('ap.exportExcelCsv')}
                  </button>
                  <button type="button" onClick={() => window.print()} className="rounded-lg border border-[#E5E7EB] px-4 py-2.5 text-sm font-semibold text-[#080B55]">
                    {t('common.printPdf')}
                  </button>
                </div>
              </div>
            )}

            {/* SUPER ADMIN: ROLES & PERMISSIONS */}
            {section === 'roles' && isSuperAdmin && rolesData && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form onSubmit={handleCreateAdmin} className="lg:col-span-5 rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3 h-fit">
                    <h2 className="font-display text-base font-bold text-[#080B55]">{t('admin.createAdmin')}</h2>
                    <input type="text" required placeholder={t('auth.fullName')} value={newAdminForm.fullName} onChange={(e) => setNewAdminForm({ ...newAdminForm, fullName: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <input type="email" required placeholder={t('auth.email')} value={newAdminForm.email} onChange={(e) => setNewAdminForm({ ...newAdminForm, email: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <input type="tel" required placeholder={t('auth.mobile')} value={newAdminForm.mobile} onChange={(e) => setNewAdminForm({ ...newAdminForm, mobile: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                    <div className="relative">
                      <input
                        type={showNewAdminPwd ? 'text' : 'password'}
                        required
                        minLength={8}
                        placeholder={t('ap.passwordMin8Placeholder')}
                        value={newAdminForm.password}
                        onChange={(e) => setNewAdminForm({ ...newAdminForm, password: e.target.value })}
                        className="w-full rounded-lg border border-[#E5E7EB] pl-3 pr-10 py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewAdminPwd((v) => !v)}
                        aria-label={showNewAdminPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#080B55]"
                      >
                        {showNewAdminPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <select value={newAdminForm.role} onChange={(e) => setNewAdminForm({ ...newAdminForm, role: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm">
                      <option value="admin">{t('role.admin')}</option>
                      <option value="verification_manager">{t('role.verification_manager')}</option>
                      <option value="support_manager">{t('role.support_manager')}</option>
                    </select>
                    {newAdminForm.role === 'admin' && (
                      <div className="rounded-lg border border-[#E5E7EB] bg-[#F5F6FA] p-3 space-y-2 text-xs">
                        <p className="font-semibold text-[#080B55]">{t('dash.portalAccess')}</p>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newAdminForm.allowWorker}
                            onChange={(e) => setNewAdminForm({ ...newAdminForm, allowWorker: e.target.checked })}
                            className="accent-[#080B55]"
                          />
                          <span>{t('admin.workerAccess')}</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newAdminForm.allowEmployer}
                            onChange={(e) => setNewAdminForm({ ...newAdminForm, allowEmployer: e.target.checked })}
                            className="accent-[#080B55]"
                          />
                          <span>{t('admin.employerAccess')}</span>
                        </label>
                      </div>
                    )}
                    <button type="submit" className="w-full rounded-lg bg-[#FFC928] py-2 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]">
                      {t('admin.createAdmin')}
                    </button>
                  </form>

                  <div className="lg:col-span-7 rounded-xl bg-white border border-[#E5E7EB] p-5">
                    <h2 className="font-display text-base font-bold text-[#080B55] mb-3">{t('admin.manageAdmins')}</h2>
                    <ul className="divide-y divide-[#E5E7EB] text-sm">
                      {admins.map((a) => {
                        const isTargetSuper = a.role === 'super_admin';
                        return (
                          <li key={a.id} className="py-3.5 space-y-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-[#0F172A]">{a.fullName}</p>
                                <p className="text-xs text-[#6B7280]">
                                  {a.email} · {a.mobile} · {t(`role.${a.role}`)}
                                </p>
                                <p className="text-[11px] text-[#6B7280] mt-0.5">
                                  {t('dash.lastLogin')}: {a.lastLoginAt ? formatDate(a.lastLoginAt) : 'Never'}
                                  {a.allowedPortalRoles && a.allowedPortalRoles.length > 0 && (
                                    <span className="ml-2 text-[#080B55] font-medium">
                                      · Portals: {a.allowedPortalRoles.map((r) => t(`role.${r}`)).join(', ')}
                                    </span>
                                  )}
                                </p>
                              </div>
                              <StatusLabel status={a.accountStatus} />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => setHistoryTarget(a)}
                                className="rounded-md border border-[#E5E7EB] px-2.5 py-1 text-xs font-medium text-[#080B55] hover:bg-[#F5F6FA]"
                              >
                                {t('dash.loginActivity')} ({a.loginHistory?.length || 0})
                              </button>
                              {!isTargetSuper && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditAdmin(a)}
                                    className="rounded-md border border-[#080B55]/30 px-2.5 py-1 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
                                  >
                                    {t('admin.editAdmin')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResetTarget(a);
                                      setResetPasswordVal('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] px-2.5 py-1 text-xs font-medium text-[#374151] hover:bg-[#F5F6FA]"
                                  >
                                    <KeyRound className="w-3 h-3" /> {t('admin.resetPassword')}
                                  </button>
                                  {a.accountStatus === 'active' ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleAdminQuickStatus(a, 'suspended')}
                                        className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                                      >
                                        {t('admin.revokeAccess')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleAdminQuickStatus(a, 'inactive')}
                                        className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                                      >
                                        {t('admin.deactivate')}
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleAdminQuickStatus(a, 'active')}
                                      className="rounded-md border border-green-300 bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-800 hover:bg-green-100"
                                    >
                                      {t('admin.restoreAccess')}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                {rolesData.roles.filter((r) => r.isAdminRole && r.slug !== 'super_admin').map((role) => (
                  <div key={role.id} className="rounded-xl bg-white border border-[#E5E7EB] p-5 overflow-x-auto">
                    <h3 className="font-display text-base font-bold text-[#080B55] mb-3">
                      {t('ap.permMatrixTitle')} {role.name}
                    </h3>
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB]">
                        <tr>
                          <th className="px-3 py-2">{t('ap.colModule')}</th>
                          {rolesData.actions.map((act) => (
                            <th key={act} className="px-2 py-2 text-center capitalize">{act}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {rolesData.modules.map((mod) => (
                          <tr key={mod.key}>
                            <td className="px-3 py-2 font-medium">{mod.label}</td>
                            {rolesData.actions.map((act) => {
                              const checked = (role.permissions[mod.key] || []).includes(act);
                              return (
                                <td key={act} className="px-2 py-2 text-center">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => handleToggleRolePerm(role, mod.key, act)}
                                    className="accent-[#080B55]"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}

            {/* AUDIT LOGS */}
            {section === 'audit-logs' && isSuperAdmin && (
              <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">{t('ap.colTimestamp')}</th>
                      <th className="px-4 py-3">{t('ap.colActor')}</th>
                      <th className="px-4 py-3">{t('wp.colAction')}</th>
                      <th className="px-4 py-3">{t('ap.colDetails')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-3 font-mono text-xs text-[#6B7280] whitespace-nowrap">{formatDate(l.createdAt)}</td>
                        <td className="px-4 py-3 font-medium">{l.actorName}</td>
                        <td className="px-4 py-3 font-mono text-xs text-[#080B55]">{l.action}</td>
                        <td className="px-4 py-3 text-xs text-[#4B5563]">{l.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* GENERAL SETTINGS */}
            {section === 'settings' && isSuperAdmin && settings && (
              <form onSubmit={handleSaveSettings} className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4 max-w-2xl">
                <h2 className="font-display text-lg font-bold text-[#080B55]">{t('ap.generalSettingsTitle')}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ap.platformName')}</label>
                    <input type="text" value={settings.platformName} onChange={(e) => setSettings({ ...settings, platformName: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">{t('ap.supportPhone')}</label>
                    <input type="text" value={settings.supportPhone} onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">{t('ap.supportEmail')}</label>
                  <input type="email" value={settings.supportEmail} onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">{t('ap.officeAddress')}</label>
                  <input type="text" value={settings.officeAddress} onChange={(e) => setSettings({ ...settings, officeAddress: e.target.value })} className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm" />
                </div>
                <div className="rounded-lg bg-[#F5F6FA] border border-[#E5E7EB] p-4 space-y-1 text-xs text-[#4B5563]">
                  <p><strong>{t('ap.whatsappStatus')}</strong> {settings.whatsappIntegrationStatus}</p>
                  <p><strong>{t('ap.paymentGateway')}</strong> {settings.paymentGatewayStatus}</p>
                </div>
                <button type="submit" className="rounded-lg bg-[#FFC928] px-6 py-2.5 text-sm font-bold text-[#080B55]">{t('ap.saveSettings')}</button>
              </form>
            )}

            {/* MY PROFILE */}
            {section === 'profile' && user && (
              <div className="space-y-6 max-w-3xl">
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#080B55]">{user.fullName}</h2>
                      <p className="text-sm text-[#6B7280]">{user.email} · {user.mobile}</p>
                    </div>
                    <StatusLabel status={user.accountStatus} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E5E7EB] text-sm">
                    <div>
                      <p className="text-xs text-[#6B7280]">{t('ap.roleLabel')}</p>
                      <p className="font-semibold text-[#080B55]">{t(`role.${user.role}`)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#6B7280]">{t('dash.lastLogin')}</p>
                      <p className="font-medium">{user.lastLoginAt ? formatDate(user.lastLoginAt) : '—'}</p>
                    </div>
                  </div>
                </div>

                {/* Language Preference */}
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                  <h3 className="font-display text-base font-bold text-[#080B55]">{t('dash.languagePref')}</h3>
                  <p className="text-xs text-[#6B7280]">{t('dash.languageHint')}</p>
                  <LanguageSelect id="admin-profile-lang" />
                </div>

                {/* Authorized Workspace Switching */}
                {user.availableRoles && user.availableRoles.length > 1 && (
                  <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                    <h3 className="font-display text-base font-bold text-[#080B55]">{t('dash.portalAccess')}</h3>
                    <div className="flex flex-wrap gap-3">
                      {user.availableRoles.includes('worker') && (
                        <button
                          type="button"
                          onClick={() => handleSwitchPortal('worker')}
                          className="rounded-lg border border-[#080B55] bg-white px-4 py-2 text-sm font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
                        >
                          {t('dash.switchToWorker')}
                        </button>
                      )}
                      {user.availableRoles.includes('employer') && (
                        <button
                          type="button"
                          onClick={() => handleSwitchPortal('employer')}
                          className="rounded-lg bg-[#080B55] px-4 py-2 text-sm font-semibold text-[#FFC928] hover:bg-[#17165F]"
                        >
                          {t('dash.switchToEmployer')}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Login History */}
                <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
                  <h3 className="font-display text-base font-bold text-[#080B55]">{t('dash.loginActivity')}</h3>
                  {user.loginHistory && user.loginHistory.length > 0 ? (
                    <ul className="divide-y divide-[#E5E7EB] text-xs">
                      {user.loginHistory.map((h, i) => (
                        <li key={`${h.at}-${i}`} className="py-2 flex items-center justify-between gap-3">
                          <span className="text-[#0F172A] font-medium">{h.note}</span>
                          <span className="font-mono text-[#6B7280] whitespace-nowrap">{formatDate(h.at)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#6B7280]">{t('noData')}</p>
                  )}
                </div>

                {/* Sign Out Section */}
                <div className="rounded-xl bg-white border border-red-200 p-6 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-red-700">{t('logout.profileHeading')}</h3>
                    <p className="text-xs text-[#6B7280] mt-0.5">{t('logout.profileHint')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('wb:request-logout'))}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700"
                  >
                    <LogOut className="w-4 h-4" /> {t('nav.signOut')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Edit Admin Modal */}
      <Modal
        open={Boolean(editingAdmin)}
        title={t('admin.editAdmin')}
        onClose={() => setEditingAdmin(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveAdminEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.fullName')}</label>
            <input
              type="text"
              required
              value={editAdminForm.fullName}
              onChange={(e) => setEditAdminForm({ ...editAdminForm, fullName: e.target.value })}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.mobile')}</label>
            <input
              type="tel"
              required
              value={editAdminForm.mobile}
              onChange={(e) => setEditAdminForm({ ...editAdminForm, mobile: e.target.value })}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('ap.roleLabel')}</label>
            <select
              value={editAdminForm.role}
              onChange={(e) => setEditAdminForm({ ...editAdminForm, role: e.target.value })}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
            >
              <option value="admin">{t('role.admin')}</option>
              <option value="verification_manager">{t('role.verification_manager')}</option>
              <option value="support_manager">{t('role.support_manager')}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('status')}</label>
            <select
              value={editAdminForm.accountStatus}
              onChange={(e) => setEditAdminForm({ ...editAdminForm, accountStatus: e.target.value })}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
            >
              <option value="active">{t('active')}</option>
              <option value="suspended">{t('suspended')}</option>
              <option value="inactive">{t('inactive')}</option>
              <option value="blocked">{t('blocked')}</option>
            </select>
          </div>
          {editAdminForm.role === 'admin' && (
            <div className="rounded-lg border border-[#E5E7EB] bg-[#F5F6FA] p-3 space-y-2 text-xs">
              <p className="font-semibold text-[#080B55]">{t('dash.portalAccess')}</p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAdminForm.allowWorker}
                  onChange={(e) => setEditAdminForm({ ...editAdminForm, allowWorker: e.target.checked })}
                  className="accent-[#080B55]"
                />
                <span>{t('admin.workerAccess')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAdminForm.allowEmployer}
                  onChange={(e) => setEditAdminForm({ ...editAdminForm, allowEmployer: e.target.checked })}
                  className="accent-[#080B55]"
                />
                <span>{t('admin.employerAccess')}</span>
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingAdmin(null)}
              className="rounded-lg border border-[#E5E7EB] px-4 py-2 text-sm font-semibold text-[#374151]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#080B55] px-4 py-2 text-sm font-semibold text-white"
            >
              {t('save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Admin Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        title={`${t('admin.resetPassword')}: ${resetTarget?.fullName || ''}`}
        onClose={() => setResetTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleResetAdminPassword} className="space-y-4">
          <p className="text-xs text-[#6B7280]">
            {t('ap.resetPwdHint')}
          </p>
          <div className="relative">
            <input
              type={showResetPwd ? 'text' : 'password'}
              required
              minLength={8}
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              placeholder={t('ap.newPwdPlaceholder')}
              className="w-full rounded-lg border border-[#E5E7EB] pl-3.5 pr-10 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => setShowResetPwd((v) => !v)}
              aria-label={showResetPwd ? t('auth.hidePassword') : t('auth.showPassword')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#080B55]"
            >
              {showResetPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-lg border border-[#E5E7EB] px-4 py-2 text-sm font-semibold text-[#374151]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-bold text-[#080B55]"
            >
              {t('admin.resetPassword')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Admin Login Activity Modal */}
      <Modal
        open={Boolean(historyTarget)}
        title={`${t('dash.loginActivity')}: ${historyTarget?.fullName || ''}`}
        onClose={() => setHistoryTarget(null)}
        maxWidth="max-w-lg"
      >
        {historyTarget?.loginHistory && historyTarget.loginHistory.length > 0 ? (
          <ul className="divide-y divide-[#E5E7EB] text-xs max-h-80 overflow-y-auto">
            {historyTarget.loginHistory.map((h, i) => (
              <li key={`${h.at}-${i}`} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#0F172A]">{h.note}</p>
                  <p className="text-[#6B7280] capitalize">{h.portal}</p>
                </div>
                <span className="font-mono text-[#6B7280] whitespace-nowrap">{formatDate(h.at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[#6B7280]">{t('noData')}</p>
        )}
      </Modal>
    </DashboardLayout>
  );
}
