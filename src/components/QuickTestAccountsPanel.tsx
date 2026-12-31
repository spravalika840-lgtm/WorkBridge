import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Sparkles,
} from 'lucide-react';
import type { DemoAccountInfo } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import { DynText } from '../lib/dynamicTranslator.tsx';

function getRoleBadgeStyle(role: DemoAccountInfo['role']): string {
  switch (role) {
    case 'super_admin':
      return 'bg-[#FFC928] text-[#080B55]';
    case 'admin':
      return 'bg-[#FFC928]/90 text-[#080B55]';
    case 'verification_manager':
      return 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/40';
    case 'support_manager':
      return 'bg-sky-400/20 text-sky-200 border border-sky-400/40';
    case 'employer':
      return 'bg-amber-400/20 text-[#FFC928] border border-[#FFC928]/40';
    default:
      return 'bg-white/15 text-white border border-white/25';
  }
}

export function QuickTestAccountsPanel() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<DemoAccountInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    apiFetch<{ enabled: boolean; accounts: DemoAccountInfo[] }>('/api/auth/demo-accounts')
      .then((res) => {
        if (res.enabled && Array.isArray(res.accounts)) {
          setAccounts(res.accounts);
        }
      })
      .catch(() => {
        // Hidden cleanly when disabled in locked production environments
        setAccounts([]);
      })
      .finally(() => setLoaded(true));
  }, []);

  if (!loaded || accounts.length === 0) return null;

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleUseDemo = (acct: DemoAccountInfo) => {
    const sep = acct.loginPath.includes('?') ? '&' : '?';
    navigate(`${acct.loginPath}${sep}demo=${encodeURIComponent(acct.email)}`);
  };

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14">
      <div className="rounded-3xl bg-gradient-to-br from-[#080B55] via-[#0D136B] to-[#060942] border border-white/15 shadow-2xl p-6 sm:p-8 lg:p-10 text-white">
        <div className="max-w-3xl space-y-3 mb-7">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#FFC928]/15 border border-[#FFC928]/40 px-3.5 py-1 text-[11px] font-bold tracking-wider text-[#FFC928] uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            {t('quickDemo.kicker')}
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {t('quickDemo.title')}
          </h2>
          <p className="text-sm sm:text-base text-white/75 leading-relaxed">
            {t('quickDemo.subtitle')}
          </p>
        </div>

        {/* Stacked Role Cards (mirroring Screenshot 2 structure in WorkBridge Navy/Gold/White) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {accounts.map((acct) => {
            const revealed = Boolean(revealedIds[acct.id]);
            const emailCopied = copiedKey === `email_${acct.id}`;
            const pwdCopied = copiedKey === `pwd_${acct.id}`;
            return (
              <div
                key={acct.id}
                className="rounded-2xl bg-white/[0.06] hover:bg-white/[0.09] border border-white/15 hover:border-[#FFC928]/60 transition-all p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-display text-base font-bold text-white leading-snug truncate">
                      {t(`role.${acct.role}`)} (<DynText text={acct.fullName} mode="name" />)
                    </p>
                    <p className="text-xs sm:text-sm text-white/75 font-mono truncate">
                      {acct.email}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[10px] font-extrabold tracking-wider uppercase whitespace-nowrap ${getRoleBadgeStyle(acct.role)}`}
                  >
                    {acct.roleLabel}
                  </span>
                </div>

                {acct.demoPassword && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#05073A]/70 border border-white/10 px-3 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-white/60 shrink-0">{t('quickDemo.passwordLabel')}:</span>
                      <code className="font-mono text-[#FFC928] truncate">
                        {revealed ? acct.demoPassword : '••••••••••••'}
                      </code>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [acct.id]: !prev[acct.id] }))
                        }
                        aria-label={revealed ? t('quickDemo.hidePwd') : t('quickDemo.showPwd')}
                        className="rounded p-1 text-white/75 hover:text-[#FFC928] hover:bg-white/10"
                      >
                        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(acct.demoPassword!, `pwd_${acct.id}`)}
                        aria-label="Copy password"
                        className="rounded p-1 text-white/75 hover:text-[#FFC928] hover:bg-white/10"
                      >
                        {pwdCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleUseDemo(acct)}
                    className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FFC928] px-4 py-2 text-xs sm:text-sm font-bold text-[#080B55] hover:bg-[#F0B810] transition-colors whitespace-nowrap"
                  >
                    {t('quickDemo.useBtn')} <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(acct.email, `email_${acct.id}`)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                  >
                    {emailCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" /> {t('quickDemo.copied')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> {t('quickDemo.copyEmail')}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-5 text-[11px] text-white/55">{t('quickDemo.envNotice')}</p>
      </div>
    </section>
  );
}
