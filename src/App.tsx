import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { LanguageProvider } from './context/LanguageContext.tsx';
import { PublicLayout } from './components/layout/PublicLayout.tsx';
import { VoiceAssistant } from './components/VoiceAssistant.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { FindJobsPage } from './pages/FindJobsPage.tsx';
import { JobDetailPage } from './pages/JobDetailPage.tsx';
import {
  AboutPage,
  ContactPage,
  ForEmployersPage,
  HowItWorksPage,
} from './pages/InfoPages.tsx';
import {
  AdminLoginPage,
  LoginPage,
  RegisterPage,
  SupportLoginPage,
  VerificationLoginPage,
} from './pages/AuthPages.tsx';
import { WorkerPortal } from './pages/worker/WorkerPortal.tsx';
import { EmployerPortal } from './pages/employer/EmployerPortal.tsx';
import { AdminPortal } from './pages/admin/AdminPortal.tsx';
import { SupportManagerPortal } from './pages/support/SupportManagerPortal.tsx';
import { VerificationManagerPortal } from './pages/verification/VerificationManagerPortal.tsx';
import type { RoleSlug } from '../shared/types.ts';

function RequireRole({
  roles,
  redirectTo = '/login',
  children,
}: {
  roles: RoleSlug[];
  redirectTo?: string;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!user) return <Navigate to={redirectTo} replace />;
  const effectiveRole = user.activeRole || user.role;
  if (!roles.includes(effectiveRole)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Website Routes */}
            <Route
              path="/"
              element={
                <PublicLayout>
                  <HomePage />
                </PublicLayout>
              }
            />
            <Route
              path="/find-jobs"
              element={
                <PublicLayout>
                  <FindJobsPage />
                </PublicLayout>
              }
            />
            <Route
              path="/jobs/:id"
              element={
                <PublicLayout>
                  <JobDetailPage />
                </PublicLayout>
              }
            />
            <Route
              path="/for-employers"
              element={
                <PublicLayout>
                  <ForEmployersPage />
                </PublicLayout>
              }
            />
            <Route
              path="/how-it-works"
              element={
                <PublicLayout>
                  <HowItWorksPage />
                </PublicLayout>
              }
            />
            <Route
              path="/about"
              element={
                <PublicLayout>
                  <AboutPage />
                </PublicLayout>
              }
            />
            <Route
              path="/contact"
              element={
                <PublicLayout>
                  <ContactPage />
                </PublicLayout>
              }
            />
            <Route
              path="/login"
              element={
                <PublicLayout>
                  <LoginPage />
                </PublicLayout>
              }
            />
            <Route
              path="/register"
              element={
                <PublicLayout>
                  <RegisterPage />
                </PublicLayout>
              }
            />
            <Route path="/admin-login" element={<AdminLoginPage />} />
            <Route path="/support-manager/login" element={<SupportLoginPage />} />
            <Route path="/verification-manager/login" element={<VerificationLoginPage />} />
            <Route path="/support/login" element={<Navigate to="/support-manager/login" replace />} />
            <Route path="/verification/login" element={<Navigate to="/verification-manager/login" replace />} />

            {/* Role-Protected Portal Routes (enforces effective activeRole) */}
            <Route
              path="/worker/*"
              element={
                <RequireRole roles={['worker']}>
                  <WorkerPortal />
                </RequireRole>
              }
            />
            <Route
              path="/employer/*"
              element={
                <RequireRole roles={['employer']}>
                  <EmployerPortal />
                </RequireRole>
              }
            />
            <Route
              path="/support-manager/dashboard/*"
              element={
                <RequireRole
                  roles={['support_manager']}
                  redirectTo="/support-manager/login"
                >
                  <SupportManagerPortal />
                </RequireRole>
              }
            />
            <Route
              path="/verification-manager/dashboard/*"
              element={
                <RequireRole
                  roles={['verification_manager']}
                  redirectTo="/verification-manager/login"
                >
                  <VerificationManagerPortal />
                </RequireRole>
              }
            />
            <Route path="/support/*" element={<Navigate to="/support-manager/dashboard" replace />} />
            <Route path="/verification/*" element={<Navigate to="/verification-manager/dashboard" replace />} />
            <Route
              path="/admin/*"
              element={
                <RequireRole
                  roles={['super_admin', 'admin', 'verification_manager', 'support_manager']}
                  redirectTo="/admin-login"
                >
                  <AdminPortal />
                </RequireRole>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <VoiceAssistant />
        </BrowserRouter>
      </LanguageProvider>
    </AuthProvider>
  );
}
