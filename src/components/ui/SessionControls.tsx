import React from 'react';
import { Globe, LogOut, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext.tsx';
import type { LanguageCode } from '../../../shared/types.ts';

export function LanguageSelect({
  variant = 'light',
  compact = false,
  id,
}: {
  variant?: 'light' | 'dark';
  compact?: boolean;
  id?: string;
}) {
  const { lang, setLang, languages, t } = useLanguage();
  const baseClass =
    variant === 'dark'
      ? 'border-white/25 bg-[#17165F] text-white focus:border-[#FFC928]'
      : 'border-slate-300 bg-white text-[#080B55] focus:border-[#080B55]';

  return (
    <label className="inline-flex items-center gap-1.5" htmlFor={id}>
      <Globe
        className={`h-4 w-4 shrink-0 ${variant === 'dark' ? 'text-[#FFC928]' : 'text-[#080B55]'}`}
      />
      <select
        id={id}
        aria-label={t('language')}
        value={lang}
        onChange={(e) => setLang(e.target.value as LanguageCode)}
        className={`rounded-lg border font-medium focus:outline-none ${baseClass} ${
          compact ? 'px-2 py-1.5 text-xs' : 'px-3 py-2 text-sm'
        }`}
      >
        {languages.map((opt) => (
          <option key={opt.code} value={opt.code} className="bg-white text-slate-900">
            {opt.nativeLabel} ({opt.label})
          </option>
        ))}
      </select>
    </label>
  );
}

export function LogoutConfirmModal({
  open,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLanguage();
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wb-logout-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 bg-[#080B55] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <LogOut className="h-5 w-5 text-[#FFC928]" />
            <h2 id="wb-logout-title" className="font-heading text-base font-bold">
              {t('logout.confirmTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label={t('close')}
            className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">
          <p className="text-sm font-medium text-slate-800">{t('logout.confirmMessage')}</p>
          <p className="mt-2 text-xs text-slate-500">{t('logout.profileHint')}</p>
          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t('logout.confirmCancel')}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" />
              {busy ? t('loading') : t('logout.confirmYes')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
