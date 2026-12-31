import React, { createContext, useCallback, useContext, useState } from 'react';
import type { PublicUser, RoleSlug } from '../../shared/types.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';

interface AuthContextValue {
  user: PublicUser | null;
  token: string | null;
  login: (
    email: string,
    password: string,
    portal?: 'public' | 'admin' | 'support' | 'verification',
  ) => Promise<PublicUser>;
  register: (payload: Record<string, unknown>) => Promise<PublicUser>;
  bootstrapAdmin: (payload: {
    fullName: string;
    email: string;
    mobile: string;
    password: string;
  }) => Promise<PublicUser>;
  demoLogin: (role: 'worker' | 'employer') => Promise<PublicUser>;
  demoAccountLogin: (
    email: string,
    portal?: 'public' | 'admin' | 'support' | 'verification',
  ) => Promise<PublicUser>;
  switchRole: (role: RoleSlug) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Hold session token strictly in React memory (never persisted in localStorage/sessionStorage).
  const [user, setUser] = useState<PublicUser | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const applySession = useCallback((nextToken: string, nextUser: PublicUser) => {
    setAuthToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const login = useCallback(
    async (
      email: string,
      password: string,
      portal: 'public' | 'admin' | 'support' | 'verification' = 'public',
    ) => {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, portal }),
      });
      applySession(res.token, res.user);
      return res.user;
    },
    [applySession],
  );

  const register = useCallback(
    async (payload: Record<string, unknown>) => {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      applySession(res.token, res.user);
      return res.user;
    },
    [applySession],
  );

  const bootstrapAdmin = useCallback(
    async (payload: { fullName: string; email: string; mobile: string; password: string }) => {
      const res = await apiFetch<{ token: string; user: PublicUser }>(
        '/api/auth/bootstrap-admin',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      applySession(res.token, res.user);
      return res.user;
    },
    [applySession],
  );

  const demoLogin = useCallback(
    async (role: 'worker' | 'employer') => {
      const res = await apiFetch<{ token: string; user: PublicUser }>(
        '/api/auth/demo-session',
        {
          method: 'POST',
          body: JSON.stringify({ role }),
        },
      );
      applySession(res.token, res.user);
      return res.user;
    },
    [applySession],
  );

  const demoAccountLogin = useCallback(
    async (
      email: string,
      portal: 'public' | 'admin' | 'support' | 'verification' = 'public',
    ) => {
      const res = await apiFetch<{ token: string; user: PublicUser }>(
        '/api/auth/demo-login',
        {
          method: 'POST',
          body: JSON.stringify({ email, portal }),
        },
      );
      applySession(res.token, res.user);
      return res.user;
    },
    [applySession],
  );

  const switchRole = useCallback(
    async (role: RoleSlug) => {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/switch-role', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      applySession(res.token, res.user);
      return res.user;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error during logout
    }
    setAuthToken(null);
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setAuthToken(null);
      setToken(null);
      setUser(null);
    }
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        login,
        register,
        bootstrapAdmin,
        demoLogin,
        demoAccountLogin,
        switchRole,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
