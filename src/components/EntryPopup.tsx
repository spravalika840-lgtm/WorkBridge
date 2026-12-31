import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Briefcase, Building2, X } from 'lucide-react';
import { WorkBridgeLogo } from './WorkBridgeLogo.tsx';
import { LanguageSelect } from './ui/SessionControls.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';

const POPUP_ROUTES = new Set(['/', '/login', '/register']);

interface PopupNavState {
  skipEntryPopup?: boolean;
}

export function EntryPopup() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const lastHandledKeyRef = useRef<string | null>(null);

  const isTargetRoute = POPUP_ROUTES.has(location.pathname);

  useEffect(() => {
    if (user) {
      setOpen(false);
      return;
    }

    if (!isTargetRoute) {
      setOpen(false);
      return;
    }

    // Only react once per distinct router entry (prevents reopening during the same render)
    if (lastHandledKeyRef.current === location.key) return;
    lastHandledKeyRef.current = location.key;

    const state = location.state as PopupNavState | null;
    if (state?.skipEntryPopup) {
      setOpen(false);
      return;
    }

    setOpen(true);
  }, [user, isTargetRoute, location.key, location.pathname, location.state]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleDismiss = () => {
    setOpen(false);
  };

  const handleSelectPortal = (portal: 'worker' | 'employer') => {
    setOpen(false);
    navigate(`/login?portal=${portal}`, { state: { skipEntryPopup: true } });
  };

  if (!open || user || !isTargetRoute) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#080B55]/75 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wb-entry-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-[#E5E7EB] overflow-hidden my-auto">
        {/* Top Royal Navy Header */}
        <div className="bg-[#080B55] px-6 py-5 text-white flex items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <WorkBridgeLogo darkSurface compact />
            <h2
              id="wb-entry-title"
              className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-white pt-1"
            >
              {t('entry.title')}
            </h2>
            <p className="text-sm text-white/80 max-w-lg">{t('entry.subtitle')}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <LanguageSelect variant="dark" compact id="entry-popup-lang" />
            <button
              type="button"
              onClick={handleDismiss}
              aria-label={t('entry.closeAria')}
              className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Two Equal Choice Cards */}
        <div className="p-6 sm:p-7 bg-[#F5F6FA]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Option 1: Find a Job (Worker) */}
            <div className="group rounded-2xl bg-white border-2 border-[#E5E7EB] hover:border-[#FFC928] p-6 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="h-12 w-12 rounded-xl bg-[#FFC928] text-[#080B55] flex items-center justify-center shadow-sm">
                  <Briefcase className="w-6 h-6" />
                </div>
                <h3 className="font-display text-lg font-bold text-[#080B55]">
                  {t('entry.findJobTitle')}
                </h3>
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  {t('entry.findJobDesc')}
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectPortal('worker')}
                  className="inline-flex items-center justify-center gap-2 w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] transition-colors"
                >
                  {t('entry.findJobBtn')} <ArrowRight className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <Link
                    to="/register?portal=worker"
                    state={{ skipEntryPopup: true }}
                    onClick={handleDismiss}
                    className="text-xs font-semibold text-[#17165F] hover:text-[#080B55] hover:underline"
                  >
                    {t('auth.workerRegisterTitle')}
                  </Link>
                </div>
              </div>
            </div>

            {/* Option 2: Post a Job (Employer) */}
            <div className="group rounded-2xl bg-white border-2 border-[#E5E7EB] hover:border-[#080B55] p-6 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="h-12 w-12 rounded-xl bg-[#080B55] text-[#FFC928] flex items-center justify-center shadow-sm">
                  <Building2 className="w-6 h-6" />
                </div>
                <h3 className="font-display text-lg font-bold text-[#080B55]">
                  {t('entry.postJobTitle')}
                </h3>
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  {t('entry.postJobDesc')}
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectPortal('employer')}
                  className="inline-flex items-center justify-center gap-2 w-full rounded-lg bg-[#080B55] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#17165F] transition-colors"
                >
                  {t('entry.postJobBtn')} <ArrowRight className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <Link
                    to="/register?portal=employer"
                    state={{ skipEntryPopup: true }}
                    onClick={handleDismiss}
                    className="text-xs font-semibold text-[#17165F] hover:text-[#080B55] hover:underline"
                  >
                    {t('auth.employerRegisterTitle')}
                  </Link>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6B7280]">
            <span>{t('entry.footerNote')}</span>
            <button
              type="button"
              onClick={handleDismiss}
              className="font-semibold text-[#080B55] hover:underline whitespace-nowrap"
            >
              {t('close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
