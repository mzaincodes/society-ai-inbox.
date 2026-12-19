'use client';
import useSWR, { type SWRConfiguration } from 'swr';

export const TOKEN_KEY = 'inbox.token';
export const USER_KEY = 'inbox.user';

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

export function getToken() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser(): { id: string; name: string; email: string; title: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null');
  } catch {
    return null;
  }
}

export function logout() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.location.href = '/login';
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`/api${path}`, { ...init, headers, body });
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/login')) {
    logout();
    throw new ApiError('Session expired', 401);
  }
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const msg = (data && (Array.isArray(data.errors) ? data.errors.join(' · ') : data.message)) || res.statusText;
    throw new ApiError(Array.isArray(msg) ? msg.join(' · ') : String(msg), res.status, data);
  }
  return data as T;
}

function safeJson(t: string) {
  try {
    return JSON.parse(t);
  } catch {
    return { message: t };
  }
}

export function useApi<T = any>(path: string | null, opts: SWRConfiguration = {}) {
  return useSWR<T>(path, (p: string) => api<T>(p), { revalidateOnFocus: true, ...opts });
}

export const fileUrl = (id: string) => `/api/files/${id}`;
