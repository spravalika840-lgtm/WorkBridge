import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Mail, MapPin, Phone, ShieldCheck, Users, Zap, Wallet } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { FeedbackBanner } from '../components/ui/Primitives.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';

export function ForEmployersPage() {
  const { t } = useLanguage();
  return (
    <div>
      <section className="bg-[#080B55] text-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <p className="text-xs font-semibold tracking-wider text-[#FFC928] uppercase">
              {t('info.empKicker')}
            </p>
            <h1 className="font-display text-4xl font-extrabold leading-tight">
              {t('info.empTitle')}
            </h1>
            <p className="text-base text-white/80 max-w-2xl leading-relaxed">
              {t('info.empSubtitle')}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/register?role=employer"
                className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
              >
                {t('info.empRegisterBtn')} <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/contact"
                className="rounded-lg border border-white/30 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10"
              >
                {t('info.empSupportBtn')}
              </Link>
            </div>
          </div>
          <div className="lg:col-span-5">
            <img
              src="/src/assets/images/work_construction_site_1798525621008.jpg"
              alt="Site supervisor coordinating construction workers"
              referrerPolicy="no-referrer"
              className="w-full h-72 object-cover rounded-2xl border border-white/15"
            />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {[
          { icon: Zap, title: t('info.empCard1Title'), desc: t('info.empCard1Desc') },
          { icon: Users, title: t('info.empCard2Title'), desc: t('info.empCard2Desc') },
          { icon: ShieldCheck, title: t('info.empCard3Title'), desc: t('info.empCard3Desc') },
          { icon: Wallet, title: t('info.empCard4Title'), desc: t('info.empCard4Desc') },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-3">
              <div className="h-10 w-10 rounded-lg bg-[#080B55] text-[#FFC928] flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h2 className="font-display text-base font-bold text-[#0F172A]">{item.title}</h2>
              <p className="text-sm text-[#6B7280] leading-relaxed">{item.desc}</p>
            </div>
          );
        })}
      </section>
    </div>
  );
}

export function HowItWorksPage() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 space-y-12">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#080B55]">
          {t('info.howTitle')}
        </h1>
        <p className="mt-2 text-base text-[#6B7280]">
          {t('info.howSubtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          {
            title: t('info.howCol1Title'),
            points: [t('info.howCol1P1'), t('info.howCol1P2'), t('info.howCol1P3'), t('info.howCol1P4')],
            cta: { label: t('info.howCol1Cta'), to: '/register?role=worker' },
          },
          {
            title: t('info.howCol2Title'),
            points: [t('info.howCol2P1'), t('info.howCol2P2'), t('info.howCol2P3'), t('info.howCol2P4')],
            cta: { label: t('info.howCol2Cta'), to: '/register?role=employer' },
          },
          {
            title: t('info.howCol3Title'),
            points: [t('info.howCol3P1'), t('info.howCol3P2'), t('info.howCol3P3'), t('info.howCol3P4')],
            cta: { label: t('info.howCol3Cta'), to: '/admin-login' },
          },
        ].map((card) => (
          <div key={card.title} className="rounded-2xl bg-white border border-[#E5E7EB] p-7 flex flex-col">
            <h2 className="font-display text-xl font-bold text-[#080B55]">{card.title}</h2>
            <ul className="mt-5 space-y-3 text-sm text-[#374151] flex-1">
              {card.points.map((pt) => (
                <li key={pt} className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A] mt-0.5 shrink-0" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
            <Link
              to={card.cta.to}
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810]"
            >
              {card.cta.label}
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AboutPage() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-14 space-y-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-4">
          <p className="text-xs font-semibold tracking-wider text-[#B45309] uppercase">
            {t('info.aboutKicker')}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#080B55]">
            {t('info.aboutTitle')}
          </h1>
          <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed">
            {t('info.aboutP1')}
          </p>
          <p className="text-sm text-[#6B7280] leading-relaxed">
            {t('info.aboutP2')}
          </p>
        </div>
        <div className="lg:col-span-6">
          <img
            src="/src/assets/images/work_hospitality_facility_1798525620955.jpg"
            alt="Hospitality and facility team in modern lobby"
            referrerPolicy="no-referrer"
            className="w-full h-80 object-cover rounded-2xl border border-[#E5E7EB]"
          />
        </div>
      </div>
    </div>
  );
}

export function ContactPage() {
  const { t } = useLanguage();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    mobile: '',
    roleType: 'Worker',
    message: '',
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setFeedback({ msg: res.message, type: 'success' });
      setForm({ fullName: '', email: '', mobile: '', roleType: 'Worker', message: '' });
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Unable to send message.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 lg:grid-cols-12 gap-10">
      <div className="lg:col-span-5 space-y-5">
        <h1 className="font-display text-3xl font-bold text-[#080B55]">{t('info.contactTitle')}</h1>
        <p className="text-sm text-[#6B7280] leading-relaxed">
          {t('info.contactSubtitle')}
        </p>
        <div className="space-y-4 pt-2 text-sm text-[#374151]">
          <p className="flex items-center gap-3">
            <Phone className="w-4 h-4 text-[#080B55]" /> +91 80 4560 7890
          </p>
          <p className="flex items-center gap-3">
            <Mail className="w-4 h-4 text-[#080B55]" /> support@workbridge.in
          </p>
          <p className="flex items-start gap-3">
            <MapPin className="w-4 h-4 text-[#080B55] mt-0.5" /> MG Road Business Centre, Bengaluru, Karnataka 560001
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 rounded-2xl bg-white border border-[#E5E7EB] p-7 space-y-4"
      >
        {feedback && <FeedbackBanner message={feedback.msg} type={feedback.type} />}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('auth.fullName')}</label>
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
            />
          </div>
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
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('info.iAmA')}</label>
            <select
              value={form.roleType}
              onChange={(e) => setForm({ ...form, roleType: e.target.value })}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm"
            >
              <option value="Worker">{t('info.roleWorker')}</option>
              <option value="Employer">{t('info.roleEmployer')}</option>
              <option value="Organization">{t('info.roleOrg')}</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#374151] mb-1">{t('info.message')}</label>
          <textarea
            rows={4}
            required
            minLength={10}
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
            className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-60"
        >
          {saving ? t('info.sending') : t('info.sendMessage')}
        </button>
      </form>
    </div>
  );
}
