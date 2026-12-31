import type { ActionKey, LanguageCode, ModuleKey, PublicUser } from '../../shared/types.ts';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const response = await fetch(path, {
    ...options,
    headers,
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) || `Request failed (${response.status})`;
    throw new ApiError(errMsg, response.status);
  }
  return data as T;
}

export function formatINR(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

export function formatDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const DATE_LOCALES: Record<LanguageCode, string> = {
  en: 'en-IN',
  kn: 'kn-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  ta: 'ta-IN',
  ml: 'ml-IN',
};

export function formatDateLocale(iso: string, lang: LanguageCode = 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString(DATE_LOCALES[lang] || 'en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return formatDate(iso);
  }
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function hasClientPermission(
  user: PublicUser | null,
  moduleKey: ModuleKey,
  action: ActionKey,
): boolean {
  if (!user) return false;
  const effective = user.activeRole || user.role;
  if (effective === 'worker' || effective === 'employer') return false;
  if (user.role === 'super_admin') return true;
  const actions = user.permissions?.[moduleKey] || [];
  return actions.includes(action);
}

export function getDashboardPathForRole(role: PublicUser['role']): string {
  if (role === 'worker') return '/worker';
  if (role === 'employer') return '/employer';
  if (role === 'support_manager') return '/support-manager/dashboard';
  if (role === 'verification_manager') return '/verification-manager/dashboard';
  return '/admin';
}

export function getRoleLabel(role: PublicUser['role']): string {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Admin';
    case 'verification_manager':
      return 'Verification Manager';
    case 'support_manager':
      return 'Support Manager';
    case 'employer':
      return 'Employer';
    case 'worker':
      return 'Worker';
    default:
      return role;
  }
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | boolean>>): void {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [
    headers.map(esc).join(','),
    ...rows.map((r) => r.map(esc).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
