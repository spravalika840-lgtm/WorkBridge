import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, Eye, EyeOff, Headset, Lock, ShieldCheck } from 'lucide-react';
import type { JobCategory } from '../../shared/types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { apiFetch, getDashboardPathForRole } from '../lib/api.ts';
import { WorkBridgeLogo } from '../components/WorkBridgeLogo.tsx';
import { FeedbackBanner, Modal } from '../components/ui/Primitives.tsx';
import { LanguageSelect } from '../components/ui/SessionControls.tsx';

export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login, demoLogin, demoAccountLogin } = useAuth();
  const { t } = useLanguage();

  const demoParam = params.get('demo') || '';
  const [email, setEmail] = useState(demoParam);
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');

  const nextUrl = params.get('next');
  const portalParam = params.get('portal');
  const isWorkerPortal = portalParam === 'worker';
  const isEmployerPortal = portalParam === 'employer';

  useEffect(() => {
    if (demoParam) setEmail(demoParam);
  }, [demoParam]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(email, password, 'public');
      navigate(nextUrl || getDashboardPathForRole(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async (role: 'worker' | 'employer') => {
    setError('');
    setLoading(true);
    try {
      const user = await demoLogin(role);
      navigate(nextUrl || getDashboardPathForRole(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setLoading(false);
    }
  };

  const handleSeededDemoLogin = async () => {
    if (!demoParam) return;
    setError('');
    setLoading(true);
    try {
      const user = await demoAccountLogin(demoParam, 'public');
      navigate(nextUrl || getDashboardPathForRole(user.activeRole || user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start seeded demo session.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail }),
      });
      setForgotMsg(res.message);
    } catch (err) {
      setForgotMsg(err instanceof Error ? err.message : 'Could not process request.');
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E5E7EB] shadow-sm p-7 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <WorkBridgeLogo darkSurface={false} className="justify-center" />
          <h1 className="font-display text-2xl font-bold text-[#080B55] pt-2">
            {isWorkerPortal
              ? t('auth.workerPortalTitle')
              : isEmployerPortal
                ? t('auth.employerPortalTitle')
                : t('auth.welcomeBack')}
          </h1>
          <p className="text-sm text-[#6B7280]">
            {isWorkerPortal
              ? t('auth.workerPortalSubtitle')
              : isEmployerPortal
                ? t('auth.employerPortalSubtitle')
                : t('auth.loginSubtitle')}
          </p>
        </div>

        {error && <FeedbackBanner message={error} type="error" onClose={() => setError('')} />}

        {demoParam && (
          <div className="rounded-xl bg-[#080B55] text-white p-3.5 space-y-2">
            <p className="text-[11px] font-semibold tracking-wider text-[#FFC928] uppercase">
              {t('quickDemo.kicker')}
            </p>
            <p className="text-xs text-white/85 font-mono truncate">{demoParam}</p>
            <button
              type="button"
              disabled={loading}
              onClick={handleSeededDemoLogin}
              className="w-full rounded-lg bg-[#FFC928] py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
            >
              {loading ? t('quickDemo.signingIn') : t('quickDemo.useBtn')}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.email')}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-lg border border-[#E5E7EB] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-[#374151]">{t('auth.password')}</label>
              <button
                type="button"
                onClick={() => {
                  setForgotMsg('');
                  setForgotEmail(email);
                  setForgotOpen(true);
                }}
                className="text-xs font-medium text-[#17165F] hover:underline"
              >
                {t('auth.forgotPassword')}
              </button>
            </div>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#E5E7EB] pl-3.5 pr-11 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#6B7280] hover:text-[#080B55]"
                aria-label={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                title={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
              >
                {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#FFC928] py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
          >
            {loading ? t('auth.signingIn') : t('auth.signInBtn')}
          </button>
        </form>

        <div className="border-t border-[#E5E7EB] pt-5 space-y-3">
          <p className="text-xs font-medium text-[#6B7280] text-center">
            {t('auth.explorePreview')}
          </p>
          <div className={`grid gap-2.5 ${isWorkerPortal || isEmployerPortal ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {!isEmployerPortal && (
              <button
                type="button"
                onClick={() => handleDemo('worker')}
                disabled={loading}
                className="rounded-lg border border-[#E5E7EB] py-2 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
              >
                {t('auth.tryWorkerDemo')}
              </button>
            )}
            {!isWorkerPortal && (
              <button
                type="button"
                onClick={() => handleDemo('employer')}
                disabled={loading}
                className="rounded-lg border border-[#E5E7EB] py-2 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
              >
                {t('auth.tryEmployerDemo')}
              </button>
            )}
          </div>
        </div>

        <div className="text-center text-sm text-[#6B7280] space-y-1.5">
          <p>
            {t('auth.newToWorkbridge')}{' '}
            <Link
              to={
                isWorkerPortal
                  ? '/register?portal=worker'
                  : isEmployerPortal
                    ? '/register?portal=employer'
                    : '/register'
              }
              state={{ skipEntryPopup: true }}
              className="font-semibold text-[#080B55] hover:underline"
            >
              {t('auth.createAccount')}
            </Link>
          </p>
          {isWorkerPortal && (
            <p className="text-xs">
              {t('auth.switchToEmployer')}{' '}
              <Link
                to="/login?portal=employer"
                state={{ skipEntryPopup: true }}
                className="font-semibold text-[#17165F] hover:underline"
              >
                {t('auth.employerPortalTitle')}
              </Link>
            </p>
          )}
          {isEmployerPortal && (
            <p className="text-xs">
              {t('auth.switchToWorker')}{' '}
              <Link
                to="/login?portal=worker"
                state={{ skipEntryPopup: true }}
                className="font-semibold text-[#17165F] hover:underline"
              >
                {t('auth.workerPortalTitle')}
              </Link>
            </p>
          )}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs">
            <Link to="/support-manager/login" className="font-semibold text-[#17165F] hover:underline">
              {t('auth.supportPortalLink')}
            </Link>
            <span>·</span>
            <Link to="/verification-manager/login" className="font-semibold text-[#17165F] hover:underline">
              {t('auth.verificationPortalLink')}
            </Link>
            <span>·</span>
            <Link to="/admin-login" className="font-semibold text-[#17165F] hover:underline">
              {t('auth.adminConsoleLink')}
            </Link>
          </div>
        </div>
      </div>

      <Modal open={forgotOpen} title={t('auth.recoverPasswordTitle')} onClose={() => setForgotOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleForgot} className="space-y-4">
          <p className="text-sm text-[#4B5563]">
            {t('auth.recoverDesc')}
          </p>
          <input
            type="email"
            required
            value={forgotEmail}
            onChange={(e) => setForgotEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-[#E5E7EB] px-3.5 py-2.5 text-sm"
          />
          {forgotMsg && <FeedbackBanner message={forgotMsg} type="info" />}
          <button
            type="submit"
            className="w-full rounded-lg bg-[#080B55] py-2.5 text-sm font-semibold text-white hover:bg-[#17165F]"
          >
            {t('auth.requestRecovery')}
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function RegisterPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { register } = useAuth();
  const { t } = useLanguage();

  const portalParam = params.get('portal');
  const isLockedPortal = portalParam === 'worker' || portalParam === 'employer';
  const initialRole =
    portalParam === 'employer' || params.get('role') === 'employer' ? 'employer' : 'worker';
  const [role, setRole] = useState<'worker' | 'employer'>(initialRole);
  useEffect(() => {
    if (portalParam === 'worker' || portalParam === 'employer') setRole(portalParam);
    else if (params.get('role') === 'employer' || params.get('role') === 'worker') {
      setRole(params.get('role') === 'employer' ? 'employer' : 'worker');
    }
  }, [portalParam, params]);
  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpNotice, setOtpNotice] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    mobile: '',
    email: '',
    password: '',
    confirmPassword: '',
    city: '',
    state: 'Karnataka',
    pinCode: '',
    preferredCategoryId: 'cat_construction',
    businessName: '',
    businessCategory: 'Construction & Infrastructure',
    address: '',
  });

  useEffect(() => {
    apiFetch<{ categories: JobCategory[] }>('/api/categories')
      .then((res) => setCategories(res.categories.filter((c) => c.isActive)))
      .catch(() => {});
  }, []);

  const handleOtpCheck = async () => {
    if (form.mobile.trim().length < 8) {
      setError(t('auth.errValidMobile'));
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ mobile: form.mobile, otp: otpCode || '123456' }),
      });
      setOtpVerified(true);
      setOtpNotice(res.message);
    } catch {
      setError(t('auth.errOtpFailed'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 6) {
      setError(t('auth.errMin6Password'));
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError(t('auth.errPasswordMismatch'));
      return;
    }
    if (!accepted) {
      setError(t('auth.errAcceptTerms'));
      return;
    }
    setLoading(true);
    try {
      const user = await register({
        role,
        fullName: form.fullName,
        mobile: form.mobile,
        email: form.email,
        password: form.password,
        city: form.city,
        state: form.state,
        pinCode: form.pinCode,
        preferredCategoryId: form.preferredCategoryId,
        businessName: form.businessName,
        businessCategory: form.businessCategory,
        address: form.address,
        otpConfirmed: otpVerified,
      });
      navigate(getDashboardPathForRole(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-[#E5E7EB] shadow-sm p-7 sm:p-8 space-y-6">
        <div className="text-center space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#080B55]">
            {isLockedPortal
              ? role === 'worker'
                ? t('auth.workerRegisterTitle')
                : t('auth.employerRegisterTitle')
              : t('auth.registerTitle')}
          </h1>
          <p className="text-sm text-[#6B7280]">
            {isLockedPortal
              ? role === 'worker'
                ? t('auth.workerPortalSubtitle')
                : t('auth.employerPortalSubtitle')
              : t('auth.registerSubtitleFull')}
          </p>
        </div>

        {!isLockedPortal ? (
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F5F6FA] border border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setRole('worker')}
              className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                role === 'worker' ? 'bg-[#080B55] text-white' : 'text-[#374151] hover:text-[#080B55]'
              }`}
            >
              {t('auth.registerAsWorker')}
            </button>
            <button
              type="button"
              onClick={() => setRole('employer')}
              className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                role === 'employer' ? 'bg-[#080B55] text-white' : 'text-[#374151] hover:text-[#080B55]'
              }`}
            >
              {t('auth.registerAsEmployer')}
            </button>
          </div>
        ) : (
          <div className="text-center text-xs text-[#6B7280]">
            {role === 'worker' ? (
              <>
                {t('auth.switchToEmployer')}{' '}
                <Link to="/register?portal=employer" className="font-semibold text-[#080B55] hover:underline">
                  {t('auth.employerRegisterTitle')}
                </Link>
              </>
            ) : (
              <>
                {t('auth.switchToWorker')}{' '}
                <Link to="/register?portal=worker" className="font-semibold text-[#080B55] hover:underline">
                  {t('auth.workerRegisterTitle')}
                </Link>
              </>
            )}
          </div>
        )}

        {error && <FeedbackBanner message={error} type="error" onClose={() => setError('')} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {role === 'worker' ? t('auth.fullName') : t('auth.employerContactName')}
              </label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.email')}</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          {role === 'employer' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.companyBusinessName')}</label>
                <input
                  type="text"
                  required
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.businessCategory')}</label>
                <input
                  type="text"
                  required
                  value={form.businessCategory}
                  onChange={(e) => setForm({ ...form, businessCategory: e.target.value })}
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.mobile')}</label>
              <input
                type="tel"
                required
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.otpPreview')}</label>
              <input
                type="text"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder={t('auth.otpPlaceholder')}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleOtpCheck}
              className="rounded-lg border border-[#080B55] px-3 py-2.5 text-xs font-semibold text-[#080B55] hover:bg-[#F5F6FA]"
            >
              {otpVerified ? t('auth.otpVerified') : t('auth.verifyOtp')}
            </button>
          </div>
          {otpNotice && <p className="text-xs text-[#17165F]">{otpNotice}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.city')}</label>
              <input
                type="text"
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.state')}</label>
              <input
                type="text"
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.pinCode')}</label>
              <input
                type="text"
                value={form.pinCode}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          {role === 'worker' ? (
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.preferredCategory')}</label>
              <select
                value={form.preferredCategoryId}
                onChange={(e) => setForm({ ...form, preferredCategoryId: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.businessAddress')}</label>
              <input
                type="text"
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.password')}</label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full rounded-lg border border-[#E5E7EB] pl-3 pr-10 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
                  aria-label={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.confirmPassword')}</label>
              <div className="relative">
                <input
                  type={showConfirmPwd ? 'text' : 'password'}
                  required
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  className="w-full rounded-lg border border-[#E5E7EB] pl-3 pr-10 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
                  aria-label={showConfirmPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                >
                  {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[#4B5563] cursor-pointer">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 accent-[#080B55]"
            />
            <span>{t('auth.acceptTerms')}</span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#FFC928] py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
          >
            {loading
              ? t('auth.creatingAccount')
              : role === 'worker'
                ? t('auth.createWorkerBtn')
                : t('auth.createEmployerBtn')}
          </button>
        </form>

        <p className="text-center text-sm text-[#6B7280]">
          {t('auth.alreadyRegistered')}{' '}
          <Link
            to={
              role === 'employer'
                ? '/login?portal=employer'
                : role === 'worker'
                  ? '/login?portal=worker'
                  : '/login'
            }
            state={{ skipEntryPopup: true }}
            className="font-semibold text-[#080B55] hover:underline"
          >
            {t('auth.signInBtn')}
          </Link>
        </p>
      </div>
    </div>
  );
}

export function AdminLoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login, bootstrapAdmin, demoAccountLogin } = useAuth();
  const { t } = useLanguage();

  const demoParam = params.get('demo') || '';
  const [setupRequired, setSetupRequired] = useState(false);
  const [checking, setChecking] = useState(true);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState(demoParam);
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (demoParam) setEmail(demoParam);
  }, [demoParam]);

  useEffect(() => {
    apiFetch<{ adminSetupRequired: boolean }>('/api/auth/status')
      .then((res) => setSetupRequired(res.adminSetupRequired))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.includes('@')) {
      setError(t('auth.errInvalidEmail'));
      return;
    }
    if (setupRequired && password.length < 8) {
      setError(t('auth.errMinPassword'));
      return;
    }
    setLoading(true);
    try {
      if (setupRequired) {
        await bootstrapAdmin({ fullName, email, mobile, password });
        navigate('/admin', { replace: true });
      } else {
        await login(email, password, 'admin');
        navigate('/admin', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080B55] flex flex-col items-center justify-center px-4 py-12 relative">
      <div className="absolute top-4 right-4">
        <LanguageSelect variant="dark" compact id="admin-login-lang" />
      </div>
      <div className="w-full max-w-md rounded-2xl bg-white p-7 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#080B55] text-[#FFC928]">
            {setupRequired ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#080B55]">
            {setupRequired ? t('auth.adminSetupTitle') : t('auth.adminLoginTitle')}
          </h1>
          <p className="text-xs text-[#6B7280] leading-relaxed">
            {setupRequired ? t('auth.adminSetupSubtitle') : t('auth.adminLoginSubtitle')}
          </p>
        </div>

        {error && <FeedbackBanner message={error} type="error" onClose={() => setError('')} />}

        {demoParam && !setupRequired && (
          <div className="rounded-xl bg-[#080B55] text-white p-3.5 space-y-2">
            <p className="text-[11px] font-semibold tracking-wider text-[#FFC928] uppercase">
              {t('quickDemo.kicker')}
            </p>
            <p className="text-xs text-white/85 font-mono truncate">{demoParam}</p>
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setError('');
                setLoading(true);
                try {
                  await demoAccountLogin(demoParam, 'admin');
                  navigate('/admin', { replace: true });
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Authentication failed.');
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full rounded-lg bg-[#FFC928] py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
            >
              {loading ? t('quickDemo.signingIn') : t('quickDemo.useBtn')}
            </button>
          </div>
        )}

        {!checking && (
          <form onSubmit={handleSubmit} className="space-y-4">
            {setupRequired && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    {t('auth.fullName')}
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Platform Administrator"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    {t('auth.mobile')}
                  </label>
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3.5 py-2.5 text-sm"
                  />
                </div>
              </>
            )}
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {t('auth.email')}
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@workbridge.in"
                className="w-full rounded-lg border border-[#E5E7EB] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                {setupRequired ? `${t('auth.password')} (min 8)` : t('auth.password')}
              </label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  autoComplete={setupRequired ? 'new-password' : 'current-password'}
                  minLength={setupRequired ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] pl-3.5 pr-11 py-2.5 text-sm focus:border-[#080B55] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#6B7280] hover:text-[#080B55] focus:outline-none focus:ring-2 focus:ring-[#080B55]/30"
                  aria-label={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                  title={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#FFC928] py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
            >
              {loading
                ? t('auth.signingIn')
                : setupRequired
                  ? t('auth.completeSetup')
                  : t('auth.signInBtn')}
            </button>
          </form>
        )}

        <div className="flex flex-col items-center gap-1.5 text-center text-xs text-[#6B7280]">
          <Link to="/login" className="font-semibold text-[#17165F] hover:underline">
            {t('auth.standardLoginLink')}
          </Link>
          <Link to="/" className="font-semibold text-[#080B55] hover:underline">
            {t('nav.home')}
          </Link>
        </div>
      </div>
    </div>
  );
}

function DedicatedStaffLoginPage({
  portal,
  titleKey,
  subtitleKey,
  redirectPath,
  placeholderEmail,
  icon,
}: {
  portal: 'support' | 'verification';
  titleKey: string;
  subtitleKey: string;
  redirectPath: string;
  placeholderEmail: string;
  icon: React.ReactNode;
}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login, demoAccountLogin } = useAuth();
  const { t } = useLanguage();
  const demoParam = params.get('demo') || '';
  const [email, setEmail] = useState(demoParam);
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (demoParam) setEmail(demoParam);
  }, [demoParam]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password, portal);
      navigate(redirectPath, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080B55] flex flex-col items-center justify-center px-4 py-12 relative">
      <div className="absolute top-4 right-4">
        <LanguageSelect variant="dark" compact id={`${portal}-login-lang`} />
      </div>
      <div className="w-full max-w-md rounded-2xl bg-white p-7 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#080B55] text-[#FFC928]">
            {icon}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#080B55]">{t(titleKey)}</h1>
          <p className="text-xs text-[#6B7280] leading-relaxed">{t(subtitleKey)}</p>
        </div>

        {error && <FeedbackBanner message={error} type="error" onClose={() => setError('')} />}

        {demoParam && (
          <div className="rounded-xl bg-[#080B55] text-white p-3.5 space-y-2">
            <p className="text-[11px] font-semibold tracking-wider text-[#FFC928] uppercase">
              {t('quickDemo.kicker')}
            </p>
            <p className="text-xs text-white/85 font-mono truncate">{demoParam}</p>
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setError('');
                setLoading(true);
                try {
                  await demoAccountLogin(demoParam, portal);
                  navigate(redirectPath, { replace: true });
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Sign-in failed.');
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full rounded-lg bg-[#FFC928] py-2 text-xs font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
            >
              {loading ? t('quickDemo.signingIn') : t('quickDemo.useBtn')}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.email')}</label>
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={placeholderEmail}
              className="w-full rounded-lg border border-[#E5E7EB] px-3.5 py-2.5 text-sm focus:border-[#080B55] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.password')}</label>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#E5E7EB] pl-3.5 pr-11 py-2.5 text-sm focus:border-[#080B55] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#6B7280] hover:text-[#080B55]"
                aria-label={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
                title={showPwd ? t('auth.hidePassword') : t('auth.showPassword')}
              >
                {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#FFC928] py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
          >
            {loading ? t('auth.signingIn') : t('auth.signInBtn')}
          </button>
        </form>

        <div className="rounded-lg bg-[#F5F6FA] border border-[#E5E7EB] px-3.5 py-2.5 text-center text-[11px] text-[#4B5563]">
          {t('auth.staffNoSignup')}
        </div>

        <div className="flex flex-col items-center gap-1.5 text-center text-xs text-[#6B7280]">
          <Link to="/login" className="font-semibold text-[#17165F] hover:underline">
            {t('auth.standardLoginLink')}
          </Link>
          <Link to="/" className="font-semibold text-[#080B55] hover:underline">
            {t('nav.home')}
          </Link>
        </div>
      </div>
    </div>
  );
}

export function SupportLoginPage() {
  return (
    <DedicatedStaffLoginPage
      portal="support"
      titleKey="auth.supportLoginTitle"
      subtitleKey="auth.supportLoginSubtitle"
      redirectPath="/support-manager/dashboard"
      placeholderEmail="support@workbridge.demo"
      icon={<Headset className="w-6 h-6" />}
    />
  );
}

export function VerificationLoginPage() {
  return (
    <DedicatedStaffLoginPage
      portal="verification"
      titleKey="auth.verificationLoginTitle"
      subtitleKey="auth.verificationLoginSubtitle"
      redirectPath="/verification-manager/dashboard"
      placeholderEmail="verify@workbridge.demo"
      icon={<ClipboardCheck className="w-6 h-6" />}
    />
  );
}
