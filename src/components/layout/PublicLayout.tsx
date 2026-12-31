import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Menu, X, Phone, Mail, MapPin } from 'lucide-react';
import { WorkBridgeLogo } from '../WorkBridgeLogo.tsx';
import { LanguageSelect } from '../ui/SessionControls.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { getDashboardPathForRole } from '../../lib/api.ts';
import { EntryPopup } from '../EntryPopup.tsx';

const NAV_LINKS = [
  { key: 'nav.home', to: '/' },
  { key: 'nav.findJobs', to: '/find-jobs' },
  { key: 'nav.bulkHiring', to: '/for-employers' },
  { key: 'nav.howItWorks', to: '/how-it-works' },
  { key: 'nav.about', to: '/about' },
  { key: 'nav.contact', to: '/contact' },
];

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSaved, setNewsletterSaved] = useState(false);
  const { user } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  const handleNewsletter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.trim() || !newsletterEmail.includes('@')) return;
    setNewsletterSaved(true);
    setNewsletterEmail('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6FA]">
      <EntryPopup />
      {/* Royal Navy Sticky Header */}
      <header className="sticky top-0 z-40 bg-[#080B55] border-b border-white/10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <Link to="/" className="shrink-0" onClick={() => setMenuOpen(false)}>
            <WorkBridgeLogo darkSurface />
          </Link>

          <nav className="hidden lg:flex items-center gap-6" aria-label="Primary">
            {NAV_LINKS.map((item) => {
              const active =
                item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-[#FFC928]' : 'text-white/85 hover:text-white'
                  }`}
                >
                  {t(item.key)}
                  {active && (
                    <span className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-[#FFC928] rounded-full" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center gap-3 shrink-0">
            <LanguageSelect variant="dark" compact id="pub-lang-desktop" />
            {user ? (
              <button
                type="button"
                onClick={() => navigate(getDashboardPathForRole(user.activeRole || user.role))}
                className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-semibold text-[#080B55] hover:bg-[#F0B810] transition-colors whitespace-nowrap shrink-0"
              >
                {t('nav.dashboard')} <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <Link
                  to="/login"
                  className="text-sm font-medium text-white/90 hover:text-white px-3 py-2 whitespace-nowrap shrink-0"
                >
                  {t('nav.login')}
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-semibold text-[#080B55] hover:bg-[#F0B810] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('nav.register')} <ArrowRight className="w-4 h-4" />
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="lg:hidden rounded-lg p-2 text-white hover:bg-white/10"
            aria-label="Toggle navigation menu"
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {menuOpen && (
          <div className="lg:hidden border-t border-white/10 bg-[#080B55] px-4 py-4 space-y-2">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                className="block rounded-lg px-3 py-2.5 text-sm font-medium text-white/90 hover:bg-white/10"
              >
                {t(item.key)}
              </Link>
            ))}
            <div className="pt-2 px-2">
              <LanguageSelect variant="dark" compact id="pub-lang-mobile" />
            </div>
            <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate(getDashboardPathForRole(user.activeRole || user.role));
                  }}
                  className="w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080B55]"
                >
                  {t('nav.dashboard')}
                </button>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMenuOpen(false)}
                    className="w-full text-center rounded-lg border border-white/25 px-4 py-2.5 text-sm font-medium text-white"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMenuOpen(false)}
                    className="w-full text-center rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080B55]"
                  >
                    {t('nav.register')}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      {/* Deep Navy Corporate Footer */}
      <footer className="bg-[#080B55] text-white border-t border-white/10 mt-auto">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-4 space-y-4">
            <WorkBridgeLogo darkSurface />
            <p className="text-xs font-medium tracking-wider text-[#FFC928]">
              {t('brandTagline')}
            </p>
            <p className="text-sm text-white/75 leading-relaxed max-w-sm">
              {t('footer.description')}
            </p>
            <div className="space-y-1.5 text-xs text-white/70 pt-2">
              <p className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#FFC928]" /> +91 80 4560 7890
              </p>
              <p className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#FFC928]" /> support@workbridge.in
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#FFC928]" /> MG Road Business Centre, Bengaluru
              </p>
            </div>
          </div>

          <div className="lg:col-span-2">
            <h4 className="font-display text-sm font-bold text-white mb-4">{t('footer.quickLinks')}</h4>
            <ul className="space-y-2.5 text-sm text-white/75">
              {NAV_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="hover:text-[#FFC928] transition-colors">
                    {t(item.key)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h4 className="font-display text-sm font-bold text-white mb-4">{t('footer.portals')}</h4>
            <ul className="space-y-2.5 text-sm text-white/75">
              <li>
                <Link to="/register?role=worker" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.workerPortal')}
                </Link>
              </li>
              <li>
                <Link to="/register?role=employer" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.employerPortal')}
                </Link>
              </li>
              <li>
                <Link to="/find-jobs?urgent=true" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.urgentHiring')}
                </Link>
              </li>
              <li>
                <Link to="/find-jobs?bulk=true" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.bulkRecruitment')}
                </Link>
              </li>
              <li>
                <Link to="/support-manager/login" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.supportSignIn')}
                </Link>
              </li>
              <li>
                <Link to="/verification-manager/login" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.verificationSignIn')}
                </Link>
              </li>
              <li>
                <Link to="/admin-login" className="hover:text-[#FFC928] transition-colors">
                  {t('footer.adminSignIn')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-4">
            <div className="rounded-xl bg-[#17165F] border border-white/10 p-5">
              <h4 className="font-display text-sm font-bold text-white">{t('footer.alertsTitle')}</h4>
              <p className="mt-1.5 text-xs text-white/70">
                {t('footer.alertsDesc')}
              </p>
              <form onSubmit={handleNewsletter} className="mt-4 flex gap-2">
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => {
                    setNewsletterEmail(e.target.value);
                    setNewsletterSaved(false);
                  }}
                  placeholder={t('footer.emailPlaceholder')}
                  className="flex-1 min-w-0 rounded-lg bg-[#080B55] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#FFC928]"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#FFC928] px-3.5 py-2 text-[#080B55] font-semibold hover:bg-[#F0B810] shrink-0"
                  aria-label={t('footer.subscribe')}
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
              {newsletterSaved && (
                <p className="mt-2 text-xs text-[#FFC928]">
                  {t('footer.alertsSaved')}
                </p>
              )}
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-white/60">
            <p>{t('footer.copyright', { year: new Date().getFullYear() })}</p>
            <p>{t('footer.demoDisclaimer')}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
