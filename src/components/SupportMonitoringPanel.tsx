import { useEffect, useState } from 'react';
import { Eye, Lock, Search, Send, ShieldAlert } from 'lucide-react';
import type { ComplaintCategory, ComplaintItem, EscalationSeverity, EscalationState } from '../../shared/types.ts';
import { apiFetch, formatDateTime } from '../lib/api.ts';
import { AttachmentList, SUPPORT_CATEGORIES } from './SupportChatPanel.tsx';
import {
  EmptyState,
  FeedbackBanner,
  KpiCard,
  LoadingRows,
  Modal,
  StatusLabel,
} from './ui/Primitives.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';

interface MonitoringMetrics {
  totalConversations: number;
  unresolvedCount: number;
  escalatedCount: number;
  pendingSuperAdminCount?: number;
  resolvedCount: number;
  resolutionRatePct: number;
  avgFirstResponseMinutes: number;
  workerCount: number;
  employerCount: number;
}

interface StaffPerf {
  id: string;
  fullName: string;
  role: string;
  assignedCount: number;
  resolvedCount: number;
  escalatedCount: number;
}

interface MonitoredConversation {
  id: string;
  ticketNo: string;
  subject: string;
  category: string;
  submittedByName: string;
  submittedByRole: 'worker' | 'employer';
  assignedToUserId?: string;
  assignedToName: string;
  status: string;
  priority: string;
  escalated: boolean;
  escalationSeverity?: EscalationSeverity;
  escalationStatus?: EscalationState;
  escalationNote?: string;
  escalatedByName?: string;
  escalatedAt?: string;
  handledByName?: string;
  handledByRole?: string;
  canSuperAdminHandle: boolean;
  messageCount: number;
  internalNoteCount: number;
  createdAt: string;
  updatedAt: string;
}

export function SupportMonitoringPanel() {
  const { t } = useLanguage();
  const [metrics, setMetrics] = useState<MonitoringMetrics | null>(null);
  const [staffPerf, setStaffPerf] = useState<StaffPerf[]>([]);
  const [conversations, setConversations] = useState<MonitoredConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Filters
  const [roleFilter, setRoleFilter] = useState('all');
  const [managerFilter, setManagerFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [escalatedOnly, setEscalatedOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');

  // Modal inspection state (audit-logged on backend)
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectedConv, setInspectedConv] = useState<ComplaintItem | null>(null);
  const [canHandle, setCanHandle] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [inspectedAccount, setInspectedAccount] = useState<{
    fullName: string;
    email: string;
    mobile: string;
    role: string;
    accountStatus: string;
  } | null>(null);

  const loadData = async () => {
    try {
      const qs = new URLSearchParams();
      if (roleFilter !== 'all') qs.set('role', roleFilter);
      if (managerFilter !== 'all') qs.set('assignedToUserId', managerFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (escalatedOnly) qs.set('escalated', 'true');
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch<{
        metrics: MonitoringMetrics;
        staffPerformance: StaffPerf[];
        conversations: MonitoredConversation[];
      }>(`/api/admin/support-monitoring?${qs.toString()}`);
      setMetrics(res.metrics);
      setStaffPerf(res.staffPerformance || []);
      setConversations(res.conversations || []);
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Could not load support monitoring data.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [roleFilter, managerFilter, statusFilter, categoryFilter, escalatedOnly, dateFrom, dateTo, search]);

  const handleInspect = async (id: string) => {
    setInspectOpen(true);
    setInspectLoading(true);
    setInspectedConv(null);
    setInspectedAccount(null);
    setCanHandle(false);
    setReplyBody('');
    setReplyInternal(false);
    setResolutionNote('');
    setActionError(null);
    try {
      const res = await apiFetch<{
        conversation: ComplaintItem;
        canSuperAdminHandle: boolean;
        submitterAccount: typeof inspectedAccount;
      }>(`/api/admin/support-monitoring/${id}`);
      setInspectedConv(res.conversation);
      setCanHandle(Boolean(res.canSuperAdminHandle));
      setResolutionNote(res.conversation.resolutionNote || '');
      setInspectedAccount(res.submitterAccount);
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Could not inspect conversation.',
        type: 'error',
      });
      setInspectOpen(false);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleSendEscalationReply = async () => {
    if (!inspectedConv || !replyBody.trim() || !canHandle) return;
    setActing(true);
    setActionError(null);
    try {
      const res = await apiFetch<{ conversation: ComplaintItem; canSuperAdminHandle: boolean }>(
        `/api/admin/support-monitoring/${inspectedConv.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body: replyBody.trim(), isInternal: replyInternal }),
        },
      );
      setInspectedConv(res.conversation);
      setReplyBody('');
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send reply.');
    } finally {
      setActing(false);
    }
  };

  const handleEscalationStatusUpdate = async (status: 'In Progress' | 'Awaiting User' | 'Resolved' | 'Closed') => {
    if (!inspectedConv || !canHandle) return;
    setActing(true);
    setActionError(null);
    try {
      const res = await apiFetch<{ conversation: ComplaintItem }>(
        `/api/admin/support-monitoring/${inspectedConv.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status, resolutionNote: resolutionNote.trim() || undefined }),
        },
      );
      setInspectedConv(res.conversation);
      setFeedback({ msg: `${res.conversation.ticketNo} marked ${status} by Super Admin.`, type: 'success' });
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update escalated ticket.');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-[#080B55]">{t('smon.title')}</h2>
        <p className="text-xs text-[#6B7280] mt-1">{t('smon.subtitle')}</p>
      </div>

      {feedback && (
        <FeedbackBanner message={feedback.msg} type={feedback.type} onClose={() => setFeedback(null)} />
      )}

      {metrics && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
          <KpiCard label={t('smon.totalConv')} value={metrics.totalConversations} accent="navy" />
          <KpiCard label={t('smon.unresolved')} value={metrics.unresolvedCount} accent="amber" />
          <KpiCard label={t('smon.escalated')} value={metrics.escalatedCount} accent="red" />
          <KpiCard label="Actionable (SA)" value={metrics.pendingSuperAdminCount ?? 0} accent="red" />
          <KpiCard
            label={t('smon.avgResponse')}
            value={`${metrics.avgFirstResponseMinutes} ${t('smon.minutes')}`}
            accent="gold"
          />
          <KpiCard
            label={t('smon.resolutionRate')}
            value={`${metrics.resolutionRatePct}%`}
            accent="green"
          />
        </div>
      )}

      {/* Support Manager Performance */}
      {staffPerf.length > 0 && (
        <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E5E7EB] bg-[#F5F6FA]">
            <h3 className="font-display text-sm font-bold text-[#080B55]">{t('smon.staffPerf')}</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[#E5E7EB] text-xs uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th className="px-4 py-2.5">{t('smon.filterManager')}</th>
                  <th className="px-4 py-2.5 text-right">{t('smon.assigned')}</th>
                  <th className="px-4 py-2.5 text-right">{t('smon.resolvedCount')}</th>
                  <th className="px-4 py-2.5 text-right">{t('smon.escalated')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {staffPerf.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-semibold text-[#0F172A]">
                      {s.fullName}{' '}
                      <span className="text-xs font-normal text-[#6B7280]">({s.role})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{s.assignedCount}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#16A34A]">
                      {s.resolvedCount}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#DC2626]">
                      {s.escalatedCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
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
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
        >
          <option value="all">{t('sup.filterRole')}: {t('sup.all')}</option>
          <option value="worker">{t('sup.workerBadge')}</option>
          <option value="employer">{t('sup.employerBadge')}</option>
        </select>
        <select
          value={managerFilter}
          onChange={(e) => setManagerFilter(e.target.value)}
          className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
        >
          <option value="all">{t('smon.filterManager')}: {t('sup.all')}</option>
          {staffPerf.map((s) => (
            <option key={s.id} value={s.id}>{s.fullName}</option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
        >
          <option value="all">{t('sup.filterCategory')}: {t('sup.all')}</option>
          {SUPPORT_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value as ComplaintCategory}>
              {t(c.key)}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
        >
          <option value="all">{t('sup.filterStatus')}: {t('sup.all')}</option>
          <option value="unresolved">{t('smon.unresolved')}</option>
          <option value="New">New</option>
          <option value="Open">Open</option>
          <option value="Pending">Pending</option>
          <option value="In Progress">In Progress</option>
          <option value="Awaiting User">Awaiting User</option>
          <option value="Resolved">Resolved</option>
          <option value="Closed">Closed</option>
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label={t('smon.dateFrom')}
          className="rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label={t('smon.dateTo')}
          className="rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
        />
        <label className="flex items-center gap-2 text-xs font-semibold text-[#DC2626] px-2 cursor-pointer">
          <input
            type="checkbox"
            checked={escalatedOnly}
            onChange={(e) => setEscalatedOnly(e.target.checked)}
            className="accent-[#DC2626]"
          />
          {t('smon.escalatedOnly')}
        </label>
      </div>

      {/* Conversations Table */}
      {loading ? (
        <LoadingRows count={4} />
      ) : conversations.length === 0 ? (
        <EmptyState title={t('sup.noTickets')} description="" />
      ) : (
        <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-xs uppercase tracking-wider text-[#6B7280]">
              <tr>
                <th className="px-4 py-3">Ticket</th>
                <th className="px-4 py-3">{t('sup.subject')}</th>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">{t('smon.filterManager')}</th>
                <th className="px-4 py-3">{t('sup.filterStatus')}</th>
                <th className="px-4 py-3">Messages</th>
                <th className="px-4 py-3 text-right">{t('actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {conversations.map((c) => (
                <tr key={c.id} className="hover:bg-[#FAFBFE]">
                  <td className="px-4 py-3 font-mono text-xs font-bold text-[#080B55] whitespace-nowrap">
                    {c.ticketNo}
                    {c.escalated && (
                      <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626] inline ml-1.5" />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#0F172A] max-w-xs truncate">{c.subject}</p>
                    <p className="text-[11px] text-[#6B7280] flex flex-wrap items-center gap-1.5">
                      <span>{c.category} · {c.priority}</span>
                      {c.canSuperAdminHandle ? (
                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626]">
                          {c.escalated ? `Escalated (${c.escalationSeverity || 'High'})` : 'High Severity'}
                        </span>
                      ) : (
                        <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                          Read-Only
                        </span>
                      )}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-medium text-[#0F172A]">{c.submittedByName}</p>
                    <p className="text-[#6B7280]">
                      {c.submittedByRole === 'worker' ? t('sup.workerBadge') : t('sup.employerBadge')}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#4B5563]">
                    <div>{c.assignedToName}</div>
                    {c.handledByRole === 'super_admin' && (
                      <span className="text-[10px] font-semibold text-[#080B55]">Handled by Super Admin</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusLabel status={c.status} />
                    {c.escalated && c.escalationStatus && c.escalationStatus !== 'none' && (
                      <div className="text-[10px] font-semibold mt-0.5 text-[#6B7280]">
                        {c.escalationStatus === 'resolved_by_super_admin'
                          ? 'Resolved by SA'
                          : c.escalationStatus === 'under_investigation'
                            ? 'SA Reviewing'
                            : 'Pending w/ SA'}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-[#4B5563]">
                    {c.messageCount}
                    {c.internalNoteCount > 0 && (
                      <span className="ml-1 text-[#B45309]">
                        ({c.internalNoteCount} {t('smon.internalNotes')})
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleInspect(c.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        c.canSuperAdminHandle
                          ? 'bg-[#FFC928] text-[#080B55] hover:bg-[#F0B810]'
                          : 'bg-[#080B55] text-white hover:bg-[#17165F]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" /> {c.canSuperAdminHandle ? 'Review & Handle' : t('smon.inspectBtn')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Audit-logged Thread Viewer Modal */}
      <Modal
        open={inspectOpen}
        title={inspectedConv ? `${inspectedConv.ticketNo} — ${inspectedConv.subject}` : t('smon.title')}
        onClose={() => setInspectOpen(false)}
        maxWidth="max-w-3xl"
      >
        {inspectLoading ? (
          <LoadingRows count={4} />
        ) : inspectedConv ? (
          <div className="space-y-4">
            {canHandle ? (
              <div className="rounded-lg bg-[#FFFBEB] border border-[#F59E0B] px-3.5 py-2.5 text-xs text-[#78350F] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0" />
                  Exception Handling Enabled ({inspectedConv.escalated ? `Escalated · ${inspectedConv.escalationSeverity || 'High'}` : `High Severity (${inspectedConv.priority})`})
                </p>
                {inspectedConv.escalationNote && (
                  <p>
                    <strong>Escalation Reason:</strong> {inspectedConv.escalationNote}
                    {inspectedConv.escalatedByName ? ` — escalated by ${inspectedConv.escalatedByName}` : ''}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] px-3.5 py-2.5 text-xs font-medium text-[#17165F] flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                Read-only view. Non-escalated standard queries are handled exclusively by the Support Manager.
              </div>
            )}

            {actionError && (
              <FeedbackBanner message={actionError} type="error" onClose={() => setActionError(null)} />
            )}

            {inspectedAccount && (
              <div className="rounded-lg bg-[#F5F6FA] border border-[#E5E7EB] px-4 py-2.5 text-xs flex flex-wrap gap-x-4 gap-y-1">
                <span><strong>{inspectedAccount.fullName}</strong> ({inspectedAccount.role})</span>
                <span>{inspectedAccount.email}</span>
                <span>{inspectedAccount.mobile}</span>
                <span>Status: {inspectedAccount.accountStatus}</span>
                <span className="ml-auto font-semibold text-[#080B55]">Ticket: {inspectedConv.status}</span>
              </div>
            )}

            <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
              {(inspectedConv.messages || []).map((msg) => {
                const isStaff =
                  msg.senderRole === 'support_manager' ||
                  msg.senderRole === 'super_admin' ||
                  msg.senderRole === 'admin';
                return (
                  <div
                    key={msg.id}
                    className={`rounded-xl border px-4 py-3 text-sm ${
                      msg.isInternal
                        ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#78350F]'
                        : isStaff
                          ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#0F172A]'
                          : 'bg-white border-[#E5E7EB] text-[#0F172A]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-[#080B55]">
                        {msg.senderName}{' '}
                        <span className="font-normal text-[#6B7280]">({msg.senderRole})</span>
                        {msg.isInternal && (
                          <span className="ml-2 text-[10px] font-bold text-[#92400E]">
                            · {t('sup.internalBadge')}
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-[#6B7280] tabular-nums">
                        {formatDateTime(msg.createdAt)}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap">{msg.body}</p>
                    <AttachmentList attachments={msg.attachments} t={t} />
                  </div>
                );
              })}
            </div>

            {/* Escalation Response & Resolution Controls (ONLY when canHandle === true) */}
            {canHandle && (
              <div className="rounded-xl border border-[#080B55]/20 bg-[#F5F6FA] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#080B55]">
                    Super Admin Response &amp; Resolution
                  </h4>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#92400E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replyInternal}
                      onChange={(e) => setReplyInternal(e.target.checked)}
                      className="accent-[#F59E0B]"
                    />
                    Internal Note (hidden from user)
                  </label>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder={
                      replyInternal
                        ? 'Write internal guidance for the Support Manager...'
                        : 'Write your reply to the Worker/Employer on this escalated issue...'
                    }
                    className="flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm focus:border-[#080B55] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={acting || !replyBody.trim()}
                    onClick={handleSendEscalationReply}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#080B55] px-4 py-2 text-xs font-bold text-[#FFC928] hover:bg-[#17165F] disabled:opacity-50 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" /> {replyInternal ? 'Add Note' : 'Send Reply'}
                  </button>
                </div>

                <div className="pt-2 border-t border-[#E5E7EB] space-y-2">
                  <input
                    type="text"
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="Resolution or investigation summary note..."
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleEscalationStatusUpdate('In Progress')}
                      className="rounded-lg border border-[#080B55] bg-white px-3 py-1.5 text-xs font-semibold text-[#080B55] hover:bg-[#EEF2FF] disabled:opacity-50"
                    >
                      Mark Investigating
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleEscalationStatusUpdate('Awaiting User')}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Awaiting User
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleEscalationStatusUpdate('Resolved')}
                      className="rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      Resolve Escalation
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleEscalationStatusUpdate('Closed')}
                      className="rounded-lg bg-[#374151] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#111827] disabled:opacity-50"
                    >
                      Close Ticket
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Complete Escalation & Resolution Audit History */}
            {(inspectedConv.escalationHistory || []).length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 space-y-2">
                <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#080B55]">
                  Escalation &amp; Audit History
                </h4>
                <ul className="divide-y divide-[#E5E7EB] text-xs max-h-40 overflow-y-auto">
                  {(inspectedConv.escalationHistory || []).map((entry) => (
                    <li key={entry.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
                      <div>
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
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
