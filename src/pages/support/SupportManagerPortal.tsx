import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  Paperclip,
  Search,
  Send,
  ShieldAlert,
  UserCircle,
  X,
} from 'lucide-react';
import type {
  ComplaintCategory,
  ComplaintItem,
  ComplaintStatus,
  SupportAttachment,
} from '../../../shared/types.ts';
import { apiFetch, formatDateTime } from '../../lib/api.ts';
import { DashboardLayout, type SidebarNavItem } from '../../components/layout/DashboardLayout.tsx';
import {
  AttachmentList,
  SUPPORT_CATEGORIES,
  readFileAsAttachment,
} from '../../components/SupportChatPanel.tsx';
import {
  EmptyState,
  FeedbackBanner,
  KpiCard,
  LoadingRows,
  StatusLabel,
} from '../../components/ui/Primitives.tsx';
import { LanguageSelect } from '../../components/ui/SessionControls.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { DynText } from '../../lib/dynamicTranslator.tsx';

interface SupportStats {
  total: number;
  newCount: number;
  pending: number;
  inProgress: number;
  resolved: number;
  closed: number;
  workerQueries: number;
  employerQueries: number;
  escalated: number;
}

interface StaffOption {
  id: string;
  fullName: string;
  role: string;
}

interface SubmitterAccount {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: string;
  accountStatus: string;
  city: string;
  code: string;
  businessName?: string;
  verificationStatus?: string;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
  'text/plain',
]);

const STATUS_OPTIONS: ComplaintStatus[] = [
  'New',
  'Open',
  'Pending',
  'Assigned',
  'In Progress',
  'Awaiting User',
  'Resolved',
  'Closed',
];

export function SupportManagerPortal() {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<'dashboard' | 'tickets' | 'profile'>('dashboard');
  const [stats, setStats] = useState<SupportStats | null>(null);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [tickets, setTickets] = useState<Array<ComplaintItem & { messageCount?: number }>>([]);
  const [selectedTicket, setSelectedTicket] = useState<ComplaintItem | null>(null);
  const [submitter, setSubmitter] = useState<SubmitterAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [escalatedOnly, setEscalatedOnly] = useState(false);

  // Composer state
  const [composerMode, setComposerMode] = useState<'reply' | 'info' | 'internal'>('reply');
  const [replyText, setReplyText] = useState('');
  const [attachments, setAttachments] = useState<SupportAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [escalationNote, setEscalationNote] = useState('');
  const [escalationSeverity, setEscalationSeverity] = useState<'High' | 'Critical'>('High');
  const [showEscalate, setShowEscalate] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onNavTab = (e: Event) => {
      const detail = (e as CustomEvent<{ portal?: string; tab?: string }>).detail;
      if (detail?.portal === 'support' && detail?.tab) {
        if (detail.tab === 'dashboard' || detail.tab === 'tickets' || detail.tab === 'profile') {
          setTab(detail.tab);
        }
      }
    };
    window.addEventListener('wb:navigate-tab', onNavTab);
    return () => window.removeEventListener('wb:navigate-tab', onNavTab);
  }, []);

  const loadDashboard = async () => {
    const res = await apiFetch<{ stats: SupportStats; staff: StaffOption[] }>('/api/support/dashboard');
    setStats(res.stats);
    setStaff(res.staff || []);
  };

  const loadTickets = async () => {
    const qs = new URLSearchParams();
    if (statusFilter !== 'all') qs.set('status', statusFilter);
    if (priorityFilter !== 'all') qs.set('priority', priorityFilter);
    if (roleFilter !== 'all') qs.set('role', roleFilter);
    if (categoryFilter !== 'all') qs.set('category', categoryFilter);
    if (escalatedOnly) qs.set('escalated', 'true');
    if (search.trim()) qs.set('q', search.trim());
    const res = await apiFetch<{ tickets: Array<ComplaintItem & { messageCount?: number }> }>(
      `/api/support/tickets?${qs.toString()}`,
    );
    setTickets(res.tickets || []);
  };

  const loadTicketDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await apiFetch<{ ticket: ComplaintItem; submitterAccount: SubmitterAccount | null }>(
        `/api/support/tickets/${id}`,
      );
      setSelectedTicket(res.ticket);
      setSubmitter(res.submitterAccount);
      setEscalationNote(res.ticket.escalationNote || '');
      setShowEscalate(false);
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not load ticket.', type: 'error' });
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    Promise.all([loadDashboard(), loadTickets()])
      .catch((err) => setFeedback({ msg: err instanceof Error ? err.message : 'Load error.', type: 'error' }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!loading) {
      loadTickets().catch(() => {});
    }
  }, [statusFilter, priorityFilter, roleFilter, categoryFilter, escalatedOnly, search]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedTicket?.id, selectedTicket?.messages?.length]);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    if (attachments.length + files.length > 3) {
      setFeedback({ msg: t('sup.maxFiles'), type: 'error' });
      return;
    }
    const next = [...attachments];
    for (const file of Array.from(files)) {
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        setFeedback({ msg: t('sup.fileTypeBlocked'), type: 'error' });
        continue;
      }
      if (file.size > 2 * 1024 * 1024) {
        setFeedback({ msg: t('sup.fileTooLarge'), type: 'error' });
        continue;
      }
      try {
        next.push(await readFileAsAttachment(file));
      } catch {
        // Skip unreadable
      }
    }
    setAttachments(next);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ticket: ComplaintItem }>(
        `/api/support/tickets/${selectedTicket.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            body: replyText.trim(),
            isInternal: composerMode === 'internal',
            isInfoRequest: composerMode === 'info',
            attachments: attachments.map((a) => ({
              fileName: a.fileName,
              mimeType: a.mimeType,
              sizeBytes: a.sizeBytes,
              dataUrl: a.dataUrl,
            })),
          }),
        },
      );
      setSelectedTicket(res.ticket);
      setReplyText('');
      setAttachments([]);
      await Promise.all([loadDashboard(), loadTickets()]);
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Failed to send.', type: 'error' });
    } finally {
      setSending(false);
    }
  };

  const handleUpdateTicket = async (patch: Record<string, unknown>) => {
    if (!selectedTicket) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ ticket: ComplaintItem }>(`/api/support/tickets/${selectedTicket.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSelectedTicket(res.ticket);
      await Promise.all([loadDashboard(), loadTickets()]);
      setFeedback({ msg: `${res.ticket.ticketNo} updated.`, type: 'success' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Update failed.', type: 'error' });
    }
  };

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: t('sup.navDashboard'), icon: LayoutDashboard },
    {
      id: 'tickets',
      label: t('sup.navTickets'),
      icon: Inbox,
      badge: stats ? stats.newCount + stats.pending : undefined,
    },
    { id: 'profile', label: t('sup.navProfile'), icon: UserCircle },
  ];

  return (
    <DashboardLayout
      portalTitle={t('sup.portalTitle')}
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
              <KpiCard label={t('sup.totalQueries')} value={stats.total} accent="navy" />
              <KpiCard label={t('sup.newQueries')} value={stats.newCount} accent="red" />
              <KpiCard label={t('sup.pendingQueries')} value={stats.pending} accent="amber" />
              <KpiCard label={t('sup.inProgress')} value={stats.inProgress} accent="gold" />
              <KpiCard label={t('sup.resolved')} value={stats.resolved} accent="green" />
              <KpiCard label={t('sup.closed')} value={stats.closed} accent="navy" />
              <KpiCard label={t('sup.workerQueries')} value={stats.workerQueries} accent="navy" />
              <KpiCard label={t('sup.employerQueries')} value={stats.employerQueries} accent="navy" />
            </div>

            <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-xl bg-red-50 text-[#DC2626] flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#0F172A]">
                    {stats.escalated} {t('sup.escalated')}
                  </p>
                  <p className="text-xs text-[#6B7280]">{t('smon.subtitle')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEscalatedOnly(false);
                  setTab('tickets');
                }}
                className="rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] whitespace-nowrap"
              >
                {t('sup.navTickets')}
              </button>
            </div>
          </div>
        ) : tab === 'tickets' ? (
          <div className="space-y-4">
            {/* Filters Bar */}
            <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-center">
              <div className="relative lg:col-span-2">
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
                aria-label={t('sup.filterStatus')}
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('sup.filterStatus')}: {t('sup.all')}</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                aria-label={t('sup.filterPriority')}
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('sup.filterPriority')}: {t('sup.all')}</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label={t('sup.filterRole')}
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('sup.filterRole')}: {t('sup.all')}</option>
                <option value="worker">{t('sup.workerBadge')}</option>
                <option value="employer">{t('sup.employerBadge')}</option>
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label={t('sup.filterCategory')}
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="all">{t('sup.filterCategory')}: {t('sup.all')}</option>
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value as ComplaintCategory}>
                    {t(c.key)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer">
                <input
                  type="checkbox"
                  checked={escalatedOnly}
                  onChange={(e) => setEscalatedOnly(e.target.checked)}
                  className="accent-[#080B55]"
                />
                {t('smon.escalatedOnly')}
              </label>
              <span className="text-xs text-[#6B7280] tabular-nums">{tickets.length}</span>
            </div>

            {/* Split Pane Inbox */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Ticket List */}
              <div className="lg:col-span-4 rounded-xl bg-white border border-[#E5E7EB] overflow-hidden max-h-[720px] flex flex-col">
                {tickets.length === 0 ? (
                  <div className="p-6">
                    <EmptyState title={t('sup.noTickets')} description="" />
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E7EB] overflow-y-auto">
                    {tickets.map((tk) => {
                      const active = selectedTicket?.id === tk.id;
                      return (
                        <button
                          key={tk.id}
                          type="button"
                          onClick={() => loadTicketDetail(tk.id)}
                          className={`w-full text-left p-4 transition-colors ${
                            active ? 'bg-[#EEF2FF] border-l-4 border-[#080B55]' : 'hover:bg-[#F5F6FA]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#080B55]">
                              {tk.ticketNo}
                            </span>
                            <StatusLabel status={tk.status} />
                          </div>
                          <p className="mt-1 text-sm font-semibold text-[#0F172A] truncate">
                            <DynText text={tk.subject} mode="mixed" />
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6B7280]">
                            <span className="font-medium text-[#17165F]"><DynText text={tk.submittedByName} mode="name" /></span>
                            <span>
                              · {tk.submittedByRole === 'worker' ? t('sup.workerBadge') : t('sup.employerBadge')}
                            </span>
                            {tk.escalated && (
                              <span
                                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  tk.escalationStatus === 'resolved_by_super_admin'
                                    ? 'bg-green-100 text-green-800'
                                    : tk.escalationStatus === 'under_investigation'
                                      ? 'bg-indigo-100 text-[#080B55]'
                                      : 'bg-red-100 text-[#DC2626]'
                                }`}
                              >
                                {tk.escalationStatus === 'resolved_by_super_admin'
                                  ? 'Resolved by Super Admin'
                                  : tk.escalationStatus === 'under_investigation'
                                    ? 'Super Admin Reviewing'
                                    : 'Pending w/ Super Admin'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-[#6B7280]">
                            <span>{tk.priority}</span>
                            <span className="tabular-nums">{formatDateTime(tk.updatedAt)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Ticket Workspace */}
              <div className="lg:col-span-8 rounded-xl bg-white border border-[#E5E7EB] flex flex-col min-h-[540px] max-h-[720px] overflow-hidden">
                {detailLoading ? (
                  <div className="p-6"><LoadingRows count={4} /></div>
                ) : !selectedTicket ? (
                  <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#6B7280]">
                    {t('sup.selectTicket')}
                  </div>
                ) : (
                  <>
                    {/* Header & Controls */}
                    <div className="p-4 border-b border-[#E5E7EB] bg-[#F5F6FA] space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#080B55]">
                              {selectedTicket.ticketNo}
                            </span>
                            <span className="text-xs text-[#6B7280]">
                              · <DynText text={selectedTicket.category || 'General'} />
                            </span>
                            {selectedTicket.escalated && (
                              <>
                                <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                                  <ShieldAlert className="w-3 h-3" /> {selectedTicket.escalationSeverity || 'High'} · {t('sup.escalatedBadge')}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold ${
                                    selectedTicket.escalationStatus === 'resolved_by_super_admin'
                                      ? 'bg-green-100 text-green-800'
                                      : selectedTicket.escalationStatus === 'under_investigation'
                                        ? 'bg-indigo-100 text-[#080B55]'
                                        : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {selectedTicket.escalationStatus === 'resolved_by_super_admin'
                                    ? 'Resolved by Super Admin'
                                    : selectedTicket.escalationStatus === 'under_investigation'
                                      ? 'Under Super Admin Review'
                                      : 'Pending with Super Admin'}
                                </span>
                              </>
                            )}
                          </div>
                          <h3 className="font-display text-base font-bold text-[#0F172A] mt-0.5">
                            <DynText text={selectedTicket.subject} mode="mixed" />
                          </h3>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {(selectedTicket.escalationHistory || []).length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowAudit((v) => !v)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#080B55] hover:bg-[#EEF2FF]"
                            >
                              Audit ({selectedTicket.escalationHistory?.length || 0})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowEscalate((v) => !v)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-100"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" /> {t('sup.escalateBtn')}
                          </button>
                        </div>
                      </div>

                      {showEscalate && (
                        <div className="rounded-lg bg-white border border-red-200 p-3 space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <label className="font-semibold text-[#080B55]">Severity:</label>
                            <select
                              value={escalationSeverity}
                              onChange={(e) => setEscalationSeverity(e.target.value as 'High' | 'Critical')}
                              className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-semibold text-[#DC2626]"
                            >
                              <option value="High">High</option>
                              <option value="Critical">Critical</option>
                            </select>
                            <span className="text-[#6B7280]">Escalation reason is required (min 5 characters).</span>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={escalationNote}
                              onChange={(e) => setEscalationNote(e.target.value)}
                              placeholder="Enter escalation reason for Super Admin (e.g. wage fraud risk, safety issue)..."
                              className="flex-1 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (escalationNote.trim().length < 5) {
                                  setFeedback({
                                    msg: 'Provide a clear escalation reason (minimum 5 characters).',
                                    type: 'error',
                                  });
                                  return;
                                }
                                handleUpdateTicket({
                                  escalated: true,
                                  escalationSeverity,
                                  escalationNote: escalationNote.trim(),
                                });
                                setEscalationNote('');
                                setShowEscalate(false);
                              }}
                              className="rounded-lg bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                            >
                              {t('confirm')}
                            </button>
                          </div>
                        </div>
                      )}

                      {showAudit && (selectedTicket.escalationHistory || []).length > 0 && (
                        <div className="rounded-lg bg-white border border-[#C7D2FE] p-3 space-y-2 max-h-40 overflow-y-auto">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#080B55]">
                            Escalation &amp; Resolution Audit History
                          </p>
                          <ul className="divide-y divide-[#E5E7EB] text-xs">
                            {(selectedTicket.escalationHistory || []).map((entry) => (
                              <li key={entry.id} className="py-1.5 flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-semibold text-[#080B55] capitalize">
                                    {entry.action.replace(/_/g, ' ')}
                                  </span>{' '}
                                  <span className="text-[#4B5563]">by {entry.actorName} ({entry.actorRole})</span>
                                  {entry.severity && (
                                    <span className="ml-1.5 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626]">
                                      {entry.severity}
                                    </span>
                                  )}
                                  {(entry.reason || entry.note) && (
                                    <p className="text-[#374151] mt-0.5">{entry.reason || entry.note}</p>
                                  )}
                                  {entry.previousStatus && entry.nextStatus && entry.previousStatus !== entry.nextStatus && (
                                    <p className="text-[11px] text-[#6B7280]">
                                      {entry.previousStatus} → {entry.nextStatus}
                                    </p>
                                  )}
                                </div>
                                <span className="text-[10px] text-[#6B7280] tabular-nums shrink-0">
                                  {formatDateTime(entry.createdAt)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={selectedTicket.status}
                          onChange={(e) => handleUpdateTicket({ status: e.target.value })}
                          className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium"
                        >
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                        <select
                          value={selectedTicket.priority}
                          onChange={(e) => handleUpdateTicket({ priority: e.target.value })}
                          className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium"
                        >
                          <option value="Low">Low</option>
                          <option value="Medium">Medium</option>
                          <option value="High">High</option>
                        </select>
                      </div>

                      {submitter && (
                        <div className="rounded-lg bg-white border border-[#E5E7EB] px-3 py-2 text-xs flex flex-wrap items-center gap-x-4 gap-y-1 text-[#4B5563]">
                          <span className="font-semibold text-[#080B55]">{t('sup.accountDetails')}:</span>
                          <span><DynText text={submitter.fullName} mode="name" /> ({submitter.code || submitter.role})</span>
                          <span>{submitter.email}</span>
                          <span>{submitter.mobile}</span>
                          {submitter.city && <span><DynText text={submitter.city} mode="name" /></span>}
                          {submitter.businessName && <span>· <DynText text={submitter.businessName} mode="name" /></span>}
                        </div>
                      )}
                    </div>

                    {/* Thread Messages (includes private internal notes) */}
                    <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#FAFBFE]">
                      {(selectedTicket.messages || []).map((msg) => {
                        const isStaff =
                          msg.senderRole === 'support_manager' ||
                          msg.senderRole === 'super_admin' ||
                          msg.senderRole === 'admin';
                        return (
                          <div
                            key={msg.id}
                            className={`flex ${isStaff ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[85%] rounded-2xl px-4 py-3 border ${
                                msg.isInternal
                                  ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#78350F]'
                                  : isStaff
                                    ? 'bg-[#080B55] border-[#080B55] text-white'
                                    : 'bg-white border-[#E5E7EB] text-[#0F172A]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <span
                                  className={`text-[11px] font-semibold ${
                                    msg.isInternal
                                      ? 'text-[#92400E]'
                                      : isStaff
                                        ? 'text-[#FFC928]'
                                        : 'text-[#080B55]'
                                  }`}
                                >
                                  <DynText text={msg.senderName} mode="name" />
                                </span>
                                {msg.isInternal && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#92400E]">
                                    <Lock className="w-3 h-3" /> {t('sup.internalBadge')}
                                  </span>
                                )}
                                {msg.isInfoRequest && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#FFC928]">
                                    <HelpCircle className="w-3 h-3" /> {t('sup.infoRequestBadge')}
                                  </span>
                                )}
                              </div>
                              <p className="text-sm whitespace-pre-wrap leading-relaxed"><DynText text={msg.body} mode="mixed" /></p>
                              <AttachmentList attachments={msg.attachments} t={t} />
                              <p
                                className={`mt-1.5 text-[10px] tabular-nums ${
                                  msg.isInternal
                                    ? 'text-[#92400E]/80'
                                    : isStaff
                                      ? 'text-white/65'
                                      : 'text-[#6B7280]'
                                }`}
                              >
                                {formatDateTime(msg.createdAt)}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                      <div ref={threadEndRef} />
                    </div>

                    {/* Composer with Public Reply / Request Info / Private Internal Note tabs */}
                    <form onSubmit={handleSendMessage} className="p-4 border-t border-[#E5E7EB] bg-white space-y-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setComposerMode('reply')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            composerMode === 'reply'
                              ? 'bg-[#080B55] text-white'
                              : 'bg-[#F5F6FA] text-[#374151] hover:bg-[#E5E7EB]'
                          }`}
                        >
                          {t('sup.sendReply')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposerMode('info')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            composerMode === 'info'
                              ? 'bg-[#FFC928] text-[#080B55]'
                              : 'bg-[#F5F6FA] text-[#374151] hover:bg-[#E5E7EB]'
                          }`}
                        >
                          {t('sup.requestInfo')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposerMode('internal')}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            composerMode === 'internal'
                              ? 'bg-[#F59E0B] text-white'
                              : 'bg-[#F5F6FA] text-[#374151] hover:bg-[#E5E7EB]'
                          }`}
                        >
                          <Lock className="w-3 h-3" /> {t('sup.addInternalNote')}
                        </button>
                      </div>

                      {attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {attachments.map((a) => (
                            <span
                              key={a.id}
                              className="inline-flex items-center gap-1.5 rounded bg-[#F5F6FA] border border-[#E5E7EB] px-2 py-1 text-xs"
                            >
                              <span className="max-w-[140px] truncate">{a.fileName}</span>
                              <button
                                type="button"
                                onClick={() => setAttachments((p) => p.filter((x) => x.id !== a.id))}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-end gap-2">
                        <input
                          ref={fileRef}
                          type="file"
                          multiple
                          accept=".png,.jpg,.jpeg,.webp,.pdf,.txt"
                          onChange={(e) => {
                            handleFiles(e.target.files);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          className="rounded-lg border border-[#E5E7EB] p-2.5 text-[#080B55] hover:bg-[#F5F6FA] shrink-0"
                          title={t('sup.attachFile')}
                        >
                          <Paperclip className="w-4 h-4" />
                        </button>
                        <textarea
                          rows={2}
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder={
                            composerMode === 'internal'
                              ? t('sup.internalPlaceholder')
                              : t('sup.replyPlaceholder')
                          }
                          className={`flex-1 rounded-lg border px-3 py-2 text-sm resize-none focus:outline-none ${
                            composerMode === 'internal'
                              ? 'border-[#F59E0B] bg-[#FFFBEB]'
                              : 'border-[#E5E7EB] focus:border-[#080B55]'
                          }`}
                        />
                        <button
                          type="submit"
                          disabled={sending || !replyText.trim()}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-bold disabled:opacity-50 shrink-0 ${
                            composerMode === 'internal'
                              ? 'bg-[#D97706] text-white hover:bg-[#B45309]'
                              : 'bg-[#FFC928] text-[#080B55] hover:bg-[#F0B810]'
                          }`}
                        >
                          <Send className="w-4 h-4" />
                          <span className="hidden sm:inline">{t('sup.sendReply')}</span>
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Profile Tab */
          <div className="max-w-2xl space-y-5">
            <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#080B55]">{t('sup.navProfile')}</h2>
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
                  <dd className="mt-1">
                    <LanguageSelect id="sup-profile-lang" />
                  </dd>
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
    </DashboardLayout>
  );
}
