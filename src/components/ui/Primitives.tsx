import React from 'react';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Factory,
  Hammer,
  HardHat,
  MapPin,
  Package,
  Paintbrush,
  Printer,
  Shield,
  Sparkles,
  Truck,
  Users,
  Utensils,
  Wrench,
  X,
  Zap,
  AlertCircle,
  Calendar,
  Volume2,
} from 'lucide-react';
import type { JobPosting, PaymentRecord, TranslatedJobFields } from '../../../shared/types.ts';
import { formatDate, formatDateLocale, formatINR } from '../../lib/api.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  HardHat,
  Zap,
  Wrench,
  Paintbrush,
  Hammer,
  Truck,
  Sparkles,
  Factory,
  Users,
  Shield,
  Utensils,
  Package,
  Briefcase,
};

export function CategoryIcon({
  name,
  className = 'w-5 h-5',
}: {
  name: string;
  className?: string;
}) {
  const Icon = ICON_MAP[name] || Briefcase;
  return <Icon className={className} />;
}

export function StatusLabel({ status }: { status: string }) {
  const s = status.toLowerCase();
  let tone = 'text-[#4B5563]';
  if (
    s.includes('approved') ||
    s.includes('active') ||
    s.includes('selected') ||
    s.includes('completed') ||
    s.includes('resolved') ||
    s.includes('filled') ||
    s.includes('present') ||
    s.includes('paid')
  ) {
    tone = 'text-[#16A34A]';
  } else if (
    s.includes('pending') ||
    s.includes('review') ||
    s.includes('shortlisted') ||
    s.includes('progress') ||
    s.includes('assigned') ||
    s.includes('half') ||
    s.includes('paused') ||
    s.includes('high')
  ) {
    tone = 'text-[#B45309]';
  } else if (
    s.includes('rejected') ||
    s.includes('blocked') ||
    s.includes('cancelled') ||
    s.includes('absent') ||
    s.includes('removed') ||
    s.includes('critical') ||
    s.includes('open')
  ) {
    tone = 'text-[#DC2626]';
  }
  return (
    <span className={`font-medium text-xs whitespace-nowrap ${tone}`}>
      {status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
    </span>
  );
}

export function FeedbackBanner({
  message,
  type = 'success',
  onClose,
}: {
  message: string;
  type?: 'success' | 'error' | 'info';
  onClose?: () => void;
}) {
  const { t } = useLanguage();
  if (!message) return null;
  const styles =
    type === 'error'
      ? 'bg-red-50 border-red-200 text-red-800'
      : type === 'info'
        ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#17165F]'
        : 'bg-green-50 border-green-200 text-green-800';
  return (
    <div
      role="status"
      className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${styles}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {type === 'error' ? (
          <AlertCircle className="w-4 h-4 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0" />
        )}
        <span>{message}</span>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-black/5 shrink-0"
          aria-label={t('common.dismiss')}
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  accent = 'navy',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  accent?: 'navy' | 'gold' | 'green' | 'amber' | 'red';
}) {
  const numColor =
    accent === 'gold'
      ? 'text-[#B45309]'
      : accent === 'green'
        ? 'text-[#16A34A]'
        : accent === 'amber'
          ? 'text-[#D97706]'
          : accent === 'red'
            ? 'text-[#DC2626]'
            : 'text-[#080B55]';
  return (
    <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col justify-between">
      <p className="text-xs font-medium text-[#6B7280]">{label}</p>
      <p className={`mt-2 text-2xl font-bold tabular-nums font-display ${numColor}`}>
        {value}
      </p>
      {subtext && <p className="mt-1 text-xs text-[#6B7280]">{subtext}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white p-10 text-center">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#F5F6FA] text-[#17165F]">
        <Briefcase className="w-5 h-5" />
      </div>
      <h3 className="text-base font-semibold text-[#0F172A]">{title}</h3>
      <p className="mt-1 text-sm text-[#6B7280] max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center justify-center rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-semibold text-[#080B55] hover:bg-[#F0B810] transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function LoadingRows({ count = 4 }: { count?: number }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-3" aria-busy="true" aria-label={t('common.loadingContent')}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-14 rounded-lg bg-white border border-[#E5E7EB] animate-pulse"
        />
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const { t } = useLanguage();
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B55]/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={`w-full ${maxWidth} rounded-2xl bg-white shadow-2xl border border-[#E5E7EB] overflow-hidden my-auto`}>
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <h3 className="font-display text-lg font-bold text-[#080B55]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F5F6FA] hover:text-[#080B55]"
            aria-label={t('common.closeDialog')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <p className="text-sm text-[#4B5563] leading-relaxed">{description}</p>
      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[#E5E7EB] px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F5F6FA]"
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors ${
            destructive
              ? 'bg-[#DC2626] hover:bg-red-700'
              : 'bg-[#080B55] hover:bg-[#17165F]'
          }`}
        >
          {confirmLabel || t('confirm')}
        </button>
      </div>
    </Modal>
  );
}

export function ReceiptPrintModal({
  payment,
  onClose,
}: {
  payment: PaymentRecord | null;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  if (!payment) return null;
  return (
    <Modal open={Boolean(payment)} title={t('common.receiptTitle')} onClose={onClose} maxWidth="max-w-lg">
      <div className="space-y-4">
        <div className="flex items-start justify-between border-b border-[#E5E7EB] pb-4">
          <div>
            <p className="font-display text-lg font-bold text-[#080B55]">WorkBridge</p>
            <p className="text-xs text-[#6B7280]">{t('common.recordedVoucher')}</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-xs font-semibold text-[#080B55]">{payment.receiptNo}</p>
            <p className="text-xs text-[#6B7280]">{formatDate(payment.recordedAt)}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-y-3 text-sm">
          <dt className="text-[#6B7280]">{t('common.worker')}</dt>
          <dd className="font-medium text-[#0F172A] text-right">{payment.workerName}</dd>
          <dt className="text-[#6B7280]">{t('common.employer')}</dt>
          <dd className="font-medium text-[#0F172A] text-right">{payment.employerName}</dd>
          <dt className="text-[#6B7280]">{t('common.job')}</dt>
          <dd className="font-medium text-[#0F172A] text-right">{payment.jobTitle}</dd>
          <dt className="text-[#6B7280]">{t('common.method')}</dt>
          <dd className="font-medium text-[#0F172A] text-right">{payment.paymentMethod}</dd>
          <dt className="text-[#6B7280]">{t('common.refNote')}</dt>
          <dd className="font-medium text-[#0F172A] text-right">{payment.referenceNote}</dd>
          <dt className="text-[#6B7280]">{t('common.recordedBy')}</dt>
          <dd className="font-medium text-[#0F172A] text-right">{payment.recordedByName}</dd>
        </dl>
        <div className="rounded-lg bg-[#F5F6FA] p-4 flex items-center justify-between border border-[#E5E7EB]">
          <span className="text-sm font-semibold text-[#080B55]">{t('common.amountRecorded')}</span>
          <span className="font-display text-xl font-bold tabular-nums text-[#16A34A]">
            {formatINR(payment.amount)}
          </span>
        </div>
        <p className="text-xs text-[#6B7280]">{t('common.receiptDisclaimer')}</p>
        <div className="flex justify-end gap-3 pt-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#080B55] px-4 py-2 text-sm font-semibold text-white hover:bg-[#17165F]"
          >
            <Printer className="w-4 h-4" /> {t('common.printPdf')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const JOB_VISUAL_MAP: Record<string, string> = {
  cat_construction: '/src/assets/images/work_construction_site_1798525621008.jpg',
  cat_plumber: '/src/assets/images/work_construction_site_1798525621008.jpg',
  cat_painter: '/src/assets/images/work_construction_site_1798525621008.jpg',
  cat_carpenter: '/src/assets/images/work_construction_site_1798525621008.jpg',
  cat_electrician: '/src/assets/images/work_electrician_panel_1798525620406.jpg',
  cat_factory: '/src/assets/images/work_electrician_panel_1798525620406.jpg',
  cat_delivery: '/src/assets/images/work_warehouse_logistics_1798525621254.jpg',
  cat_driver: '/src/assets/images/work_warehouse_logistics_1798525621254.jpg',
  cat_helper: '/src/assets/images/work_warehouse_logistics_1798525621254.jpg',
  cat_hotel: '/src/assets/images/work_hospitality_facility_1798525620955.jpg',
  cat_housekeeping: '/src/assets/images/work_hospitality_facility_1798525620955.jpg',
  cat_security: '/src/assets/images/work_hospitality_facility_1798525620955.jpg',
};

export function getJobImageUrl(categoryId: string): string {
  return JOB_VISUAL_MAP[categoryId] || '/src/assets/images/workforce_coordination_hub_1798525620516.jpg';
}

export function JobCard({
  job,
  translated,
  onView,
  onApply,
  onExplain,
  applied = false,
  compact = false,
}: {
  job: JobPosting;
  translated?: TranslatedJobFields;
  onView: (job: JobPosting) => void;
  onApply: (job: JobPosting) => void;
  onExplain?: (job: JobPosting) => void;
  applied?: boolean;
  compact?: boolean;
}) {
  const { lang, t } = useLanguage();
  const displayCategory = translated?.categoryName || job.categoryName;
  const displayEmployer = translated?.employerName || job.employerName;
  const displayTitle = translated?.title || job.title;
  const displayLocation = translated?.locationLabel || job.locationLabel;
  const displaySkills = translated?.requiredSkills || job.requiredSkills;
  const jobTypeKey = `jobCard.jobType_${job.jobType}`;
  const localizedJobType =
    translated?.jobType ||
    (t(jobTypeKey) !== jobTypeKey ? t(jobTypeKey) : job.jobType);

  return (
    <article className="group flex flex-col rounded-xl bg-white border border-[#E5E7EB] overflow-hidden transition-shadow duration-200 hover:shadow-md h-full">
      {!compact && (
        <div className="relative h-36 w-full overflow-hidden bg-[#080B55] shrink-0">
          <img
            src={getJobImageUrl(job.categoryId)}
            alt={displayTitle}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080B55]/85 via-[#080B55]/25 to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-xs text-white/95">
            <span className="font-semibold truncate min-w-0">{displayCategory}</span>
            {job.isUrgent && (
              <span className="font-bold text-[#FFC928] shrink-0 whitespace-nowrap">
                {t('jobCard.urgentHiring')}
              </span>
            )}
          </div>
        </div>
      )}
      <div className="flex flex-1 flex-col p-5 min-w-0">
        <div className="flex items-center gap-1.5 text-xs text-[#6B7280] min-w-0">
          <span className="truncate font-medium text-[#17165F] min-w-0">{displayEmployer}</span>
          {job.employerVerified && (
            <>
              <span aria-hidden="true" className="shrink-0">·</span>
              <span className="text-[#16A34A] font-semibold shrink-0 whitespace-nowrap">
                {t('jobCard.verified')}
              </span>
            </>
          )}
        </div>
        <h3 className="mt-1.5 font-display text-base font-bold text-[#0F172A] leading-snug line-clamp-2 min-h-[2.75rem]">
          {displayTitle}
        </h3>
        <div className="mt-3 space-y-1.5 text-xs text-[#6B7280]">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-[#17165F]" />
            <span className="truncate min-w-0">{displayLocation}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
              <Users className="w-3.5 h-3.5 text-[#17165F] shrink-0" />
              {job.vacancies} {t('jobCard.vacancies')}
            </span>
            <span className="inline-flex items-center gap-1 min-w-0">
              <Clock className="w-3.5 h-3.5 text-[#17165F] shrink-0" />
              <span className="truncate">{localizedJobType}</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <Calendar className="w-3.5 h-3.5 shrink-0 text-[#17165F]" />
            <span className="truncate min-w-0">
              {formatDateLocale(job.startDate, lang)} – {formatDateLocale(job.endDate, lang)}
            </span>
          </div>
        </div>
        <p className="mt-3 text-xs text-[#6B7280] line-clamp-2 leading-relaxed">
          <span className="font-medium text-[#374151]">{t('jobCard.skills')}</span>{' '}
          {displaySkills.join(' · ')}
        </p>
        <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-[#F1F5F9]">
          <div className="min-w-0">
            <p className="font-display text-lg font-bold text-[#080B55] tabular-nums whitespace-nowrap">
              {formatINR(job.dailyWage)}
              <span className="text-xs font-normal text-[#6B7280]"> {t('jobCard.perDay')}</span>
            </p>
            <p className="text-[11px] text-[#6B7280] truncate">
              {t('jobCard.posted')} {formatDateLocale(job.postedAt, lang)}
            </p>
          </div>
          {onExplain && (
            <button
              type="button"
              onClick={() => onExplain(job)}
              title={t('jobCard.explainJob')}
              aria-label={t('jobCard.explainJob')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#080B55]/20 bg-[#EEF2FF] px-2.5 py-2 text-xs font-semibold text-[#080B55] hover:bg-[#FFC928] hover:border-[#FFC928] transition-colors shrink-0"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onView(job)}
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA] transition-colors truncate"
          >
            {t('jobCard.viewDetails')}
          </button>
          <button
            type="button"
            onClick={() => onApply(job)}
            disabled={applied}
            className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors truncate ${
              applied
                ? 'bg-[#E5E7EB] text-[#6B7280] cursor-not-allowed'
                : 'bg-[#FFC928] text-[#080B55] hover:bg-[#F0B810]'
            }`}
          >
            {applied ? t('jobCard.applied') : t('jobCard.applyNow')}
          </button>
        </div>
      </div>
    </article>
  );
}
