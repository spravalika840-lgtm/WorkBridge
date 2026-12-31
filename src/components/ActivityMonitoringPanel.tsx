import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, RefreshCw, Search, X } from 'lucide-react';
import type { AuditLogItem } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import { DynText } from '../lib/dynamicTranslator.tsx';
import { EmptyState, FeedbackBanner, LoadingRows, StatusLabel } from './ui/Primitives.tsx';

interface AuditLogsResponse {
  logs: AuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  actionTypes: string[];
  readOnly: boolean;
}

const ROLE_OPTIONS = [
  { value: 'all', labelKey: 'sup.all' },
  { value: 'support_manager', labelKey: 'role.support_manager' },
  { value: 'verification_manager', labelKey: 'role.verification_manager' },
  { value: 'employer', labelKey: 'role.employer' },
  { value: 'worker', labelKey: 'role.worker' },
  { value: 'admin', labelKey: 'role.admin' },
  { value: 'super_admin', labelKey: 'role.super_admin' },
];

export function ActivityMonitoringPanel() {
  const { t } = useLanguage();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [actionTypes, setActionTypes] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const pageSize = 15;

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('pageSize', String(pageSize));
      if (search.trim()) qs.set('q', search.trim());
      if (roleFilter !== 'all') qs.set('role', roleFilter);
      if (actionFilter !== 'all') qs.set('action', actionFilter);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const res = await apiFetch<AuditLogsResponse>(`/api/admin/audit-logs?${qs.toString()}`);
      setLogs(res.logs || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
      if (Array.isArray(res.actionTypes)) setActionTypes(res.actionTypes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activity logs.');
    } finally {
      setLoading(false);
    }
  }, [page, search, roleFilter, actionFilter, dateFrom, dateTo]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const resetFilters = () => {
    setSearch('');
    setRoleFilter('all');
    setActionFilter('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const formatDay = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return iso.slice(0, 10);
    }
  };

  const formatClock = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso.slice(11, 19);
    }
  };

  const roleBadgeLabel = (role?: string) => {
    if (!role) return 'System';
    const key = `role.${role}`;
    const label = t(key);
    return label === key ? role : label;
  };

  const hasFilters =
    Boolean(search.trim()) ||
    roleFilter !== 'all' ||
    actionFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-xl bg-[#080B55] text-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            Activity Monitoring
          </h2>
          <p className="text-xs text-white/75 mt-1">
            Immutable audit trail covering Support Managers, Verification Managers, Employers, Workers, and Admins.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928]/15 border border-[#FFC928]/40 px-3 py-1.5 text-xs font-semibold text-[#FFC928]">
            <Lock className="w-3.5 h-3.5" /> Read-Only
          </span>
          <button
            type="button"
            onClick={() => loadLogs()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {error && <FeedbackBanner message={error} type="error" onClose={() => setError(null)} />}

      {/* Filter Bar */}
      <div className="rounded-xl bg-white border border-[#E5E7EB] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        <div className="lg:col-span-4">
          <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">
            {t('search')}
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search user, action, description, module..."
              className="w-full rounded-lg border border-[#E5E7EB] pl-9 pr-3 py-2 text-sm focus:border-[#080B55] focus:outline-none"
            />
          </div>
        </div>
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">Role</label>
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-sm"
          >
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === 'all' ? 'All Roles' : t(opt.labelKey)}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">
            Activity Type
          </label>
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-sm"
          >
            <option value="all">All Activities</option>
            {actionTypes.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">From</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-sm"
          />
        </div>
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">To</label>
          <div className="flex gap-1.5">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="w-full min-w-0 rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-sm"
            />
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Clear filters"
                className="rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-[#6B7280] hover:bg-[#F5F6FA] hover:text-[#080B55]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
        {loading ? (
          <div className="p-5">
            <LoadingRows count={6} />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching activity logs"
              description="Try clearing or adjusting the search, role, activity type, or date filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F5F6FA] border-b border-[#E5E7EB] text-[11px] uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">Date</th>
                  <th className="px-4 py-3 whitespace-nowrap">Time</th>
                  <th className="px-4 py-3">User / Staff</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Activity</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Module / Record</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#FAFBFE]">
                    <td className="px-4 py-3 font-mono text-xs text-[#374151] whitespace-nowrap">
                      {formatDay(l.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#6B7280] whitespace-nowrap">
                      {formatClock(l.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#0F172A] whitespace-nowrap">
                      <DynText text={l.actorName} mode="name" />
                    </td>
                    <td className="px-4 py-3 text-xs text-[#080B55] font-semibold whitespace-nowrap">
                      {roleBadgeLabel(l.actorRole)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#080B55] whitespace-nowrap">
                      {l.action}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#4B5563] max-w-xs">
                      <DynText text={l.details} mode="mixed" />
                    </td>
                    <td className="px-4 py-3 text-xs text-[#6B7280] whitespace-nowrap">
                      <span className="font-medium text-[#374151]">{l.module || l.entityType}</span>
                      {l.entityId && (
                        <span className="block font-mono text-[10px] text-[#9CA3AF]">
                          {l.entityId}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusLabel status={l.status || 'success'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-[#E5E7EB] bg-[#F5F6FA] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4B5563]">
          <span>
            Showing <strong>{logs.length}</strong> of <strong>{total}</strong> activity entries
            (sorted latest first)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-semibold text-[#080B55] hover:bg-[#EEF2FF] disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <span className="font-mono font-semibold text-[#080B55]">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-semibold text-[#080B55] hover:bg-[#EEF2FF] disabled:opacity-40"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
