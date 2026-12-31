import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X, Home, ArrowLeftRight } from 'lucide-react';
import { WorkBridgeLogo } from '../WorkBridgeLogo.tsx';
import { LanguageSelect, LogoutConfirmModal } from '../ui/SessionControls.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { getDashboardPathForRole } from '../../lib/api.ts';
import { DynText } from '../../lib/dynamicTranslator.tsx';
import type { RoleSlug } from '../../../shared/types.ts';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function DashboardLayout({
  portalTitle,
  items,
  activeId,
  onSelect,
  children,
}: {
  portalTitle: string;
  items: SidebarNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  const { user, logout, switchRole } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  // Listen for logout requests triggered by profile buttons or voice assistant
  useEffect(() => {
    const onRequestLogout = () => setLogoutOpen(true);
    window.addEventListener('wb:request-logout', onRequestLogout);
    return () => window.removeEventListener('wb:request-logout', onRequestLogout);
  }, []);

  // Guard against browser back-button restoring stale authenticated views from bfcache
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !user) {
        navigate('/', { replace: true });
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [user, navigate]);

  const handleConfirmLogout = async () => {
    setLogoutBusy(true);
    await logout();
    setLogoutBusy(false);
    setLogoutOpen(false);
    // Redirect ALL 6 roles to the WorkBridge Homepage while keeping language preference intact
    navigate('/', { replace: true });
  };

  const handleSwitchWorkspace = async (nextRole: RoleSlug) => {
    if (!user || nextRole === (user.activeRole || user.role)) return;
    setSwitching(true);
    try {
      const updated = await switchRole(nextRole);
      navigate(getDashboardPathForRole(updated.activeRole || updated.role), { replace: true });
    } catch {
      // Keep current workspace if denied
    } finally {
      setSwitching(false);
    }
  };

  const activeItem = items.find((i) => i.id === activeId);
  const effectiveRole = user?.activeRole || user?.role;
  const canSwitchRoles = Boolean(user?.availableRoles && user.availableRoles.length > 1);

  const navContent = (
    <div className="flex flex-col h-full bg-[#080B55] text-white">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <Link to="/" className="flex items-center gap-2.5 min-w-0">
          <WorkBridgeLogo darkSurface compact />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold leading-tight text-white">WorkBridge</p>
            <p className="text-[11px] text-[#FFC928] truncate">{portalTitle}</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden rounded-lg p-1.5 text-white/80 hover:bg-white/10"
          aria-label={t('close')}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label={portalTitle}>
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                active
                  ? 'bg-[#FFC928] text-[#080B55] font-semibold'
                  : 'text-white/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-[#080B55]' : 'text-[#FFC928]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-1 shrink-0">
        <Link
          to="/"
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-white/75 hover:bg-white/10 hover:text-white"
        >
          <Home className="w-4 h-4" /> {t('nav.home')}
        </Link>
        <button
          type="button"
          onClick={() => setLogoutOpen(true)}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-white/75 hover:bg-red-500/20 hover:text-red-200"
        >
          <LogOut className="w-4 h-4" /> {t('nav.signOut')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F6FA]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 h-full shadow-2xl">{navContent}</div>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 min-h-16 bg-white border-b border-[#E5E7EB] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg p-2 text-[#080B55] hover:bg-[#F5F6FA]"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-[#6B7280] truncate">{portalTitle}</p>
              <h1 className="font-display text-base font-bold text-[#080B55] truncate">
                {activeItem?.label || portalTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 flex-wrap justify-end">
            {canSwitchRoles && user && effectiveRole && (
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#080B55]">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#080B55] shrink-0" />
                <select
                  aria-label={t('switchWorkspace')}
                  disabled={switching}
                  value={effectiveRole}
                  onChange={(e) => handleSwitchWorkspace(e.target.value as RoleSlug)}
                  className="rounded-lg border border-[#080B55]/25 bg-[#F5F6FA] px-2.5 py-1.5 text-xs font-semibold text-[#080B55] focus:border-[#080B55] focus:outline-none disabled:opacity-60"
                >
                  {user.availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {t(`role.${r}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <LanguageSelect compact id="dash-lang-select" />
            {user && (
              <div className="hidden sm:block text-right shrink-0 pl-2 border-l border-[#E5E7EB]">
                <p className="text-sm font-semibold text-[#0F172A] truncate max-w-[160px]">
                  <DynText text={user.fullName} mode="name" />
                </p>
                <p className="text-xs text-[#6B7280]">
                  {effectiveRole ? t(`role.${effectiveRole}`) : ''}
                  {user.isDemo ? ' · Demo' : ''}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setLogoutOpen(true)}
              data-testid="top-logout-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs sm:text-sm font-semibold text-red-700 hover:bg-red-600 hover:text-white hover:border-red-600 transition-colors shrink-0"
              aria-label={t('nav.signOut')}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('nav.signOut')}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>

      <LogoutConfirmModal
        open={logoutOpen}
        busy={logoutBusy}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={handleConfirmLogout}
      />
    </div>
  );
}
