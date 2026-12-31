import type { BenchmarkRunAnalysis } from '../shared/probeAnalytics';
import type {
  AuthMeResponse,
  BenchmarkRunEnvelope,
  RunListResponse,
  RunQueryFilters,
  SubmitRunRequest,
} from '../shared/types';
import {
  approveRunDirect,
  deleteRunDirect,
  DirectApiError,
  fetchAuthMeDirect,
  fetchRunAnalysisDirect,
  fetchRunRawJsonDirect,
  fetchRunsDirect,
  rejectRunDirect,
  submitBenchmarkRunDirect,
} from './firestoreDirect';

export class ApiError extends Error {
  status: number;
  details?: string[];

  constructor(message: string, status: number, details?: string[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
const FORCE_DIRECT_FIRESTORE =
  String(import.meta.env.VITE_FIREBASE_DIRECT ?? '').toLowerCase() === 'true';

/**
 * Returns the configured HTTP API base origin (empty string for same-origin /api/*).
 */
export function getApiBaseUrl(): string {
  return RAW_API_BASE;
}

/**
 * Automatically switches to direct Firebase Firestore SDK mode when hosted on static
 * GitHub Pages (*.github.io) without an explicit VITE_API_BASE_URL backend configured.
 */
export function isDirectFirestoreMode(): boolean {
  if (RAW_API_BASE) return false;
  if (FORCE_DIRECT_FIRESTORE) return true;
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) {
    return true;
  }
  return false;
}

function apiUrl(path: string): string {
  return `${RAW_API_BASE}${path}`;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { error?: string; details?: string[] };
    return new ApiError(data.error || `Ошибка HTTP ${res.status}`, res.status, data.details);
  } catch {
    return new ApiError(`Ошибка HTTP ${res.status}`, res.status);
  }
}

function wrapDirectError(err: unknown): never {
  if (err instanceof ApiError) throw err;
  if (err instanceof DirectApiError) {
    throw new ApiError(err.message, err.status, err.details);
  }
  if (err instanceof Error) {
    const code = (err as { code?: string }).code ?? '';
    if (code === 'permission-denied' || err.message.includes('PERMISSION_DENIED')) {
      throw new ApiError('Недостаточно прав Firestore для выполнения операции.', 403);
    }
    throw new ApiError(err.message, 500);
  }
  throw new ApiError('Неизвестная ошибка обращения к Firestore.', 500);
}

function authHeaders(idToken?: string | null): HeadersInit {
  const headers: Record<string, string> = {};
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  return headers;
}

export async function fetchAuthMe(idToken: string): Promise<AuthMeResponse> {
  if (isDirectFirestoreMode()) {
    try {
      return await fetchAuthMeDirect();
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const res = await fetch(apiUrl('/api/auth/me'), {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as AuthMeResponse;
}

export async function fetchRuns(
  filters: RunQueryFilters,
  idToken?: string | null
): Promise<RunListResponse> {
  if (isDirectFirestoreMode()) {
    try {
      return await fetchRunsDirect(filters);
    } catch (err) {
      wrapDirectError(err);
    }
  }

  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.db_mode) params.set('db_mode', filters.db_mode);
  if (filters.dbms) params.set('dbms', filters.dbms);
  if (filters.profile) params.set('profile', filters.profile);
  if (filters.author_id) params.set('author_id', filters.author_id);
  if (filters.platform_version) params.set('platform_version', filters.platform_version);
  if (filters.min_cores && filters.min_cores > 0) params.set('min_cores', String(filters.min_cores));
  if (filters.search) params.set('search', filters.search);
  if (filters.sort_by) params.set('sort_by', filters.sort_by);
  if (filters.sort_dir) params.set('sort_dir', filters.sort_dir);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.offset) params.set('offset', String(filters.offset));

  const qs = params.toString();
  const res = await fetch(apiUrl(`/api/runs${qs ? `?${qs}` : ''}`), {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as RunListResponse;
}

export async function fetchRunAnalysis(
  id: string,
  idToken?: string | null
): Promise<BenchmarkRunAnalysis> {
  if (isDirectFirestoreMode()) {
    try {
      return await fetchRunAnalysisDirect(id);
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}/analysis`), {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as BenchmarkRunAnalysis;
}

export async function fetchRunRawJson(id: string, idToken?: string | null): Promise<string> {
  if (isDirectFirestoreMode()) {
    try {
      return await fetchRunRawJsonDirect(id);
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}`), {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return await res.text();
}

export async function fetchRunEnvelope(
  id: string,
  idToken?: string | null
): Promise<BenchmarkRunEnvelope> {
  const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}?format=envelope`), {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as BenchmarkRunEnvelope;
}

export async function downloadRunJson(id: string, idToken?: string | null): Promise<void> {
  const text = isDirectFirestoreMode()
    ? await fetchRunRawJson(id, idToken)
    : await (async () => {
        const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}?download=1`), {
          headers: authHeaders(idToken),
        });
        if (!res.ok) throw await parseError(res);
        return await res.text();
      })();

  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `benchmark-${id}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function submitBenchmarkRun(
  body: SubmitRunRequest,
  apiKey?: string
): Promise<{ id: string; status: string }> {
  if (isDirectFirestoreMode()) {
    try {
      return await submitBenchmarkRunDirect(body);
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && apiKey.trim()) {
    headers['X-API-Key'] = apiKey.trim();
  }
  const res = await fetch(apiUrl('/api/runs'), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as { id: string; status: string };
}

export async function approveRun(
  id: string,
  idToken: string
): Promise<{ id: string; status: string; approved_by: string; approved_at: string }> {
  if (isDirectFirestoreMode()) {
    try {
      return await approveRunDirect(id);
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}/approve`), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(idToken),
    },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as {
    id: string;
    status: string;
    approved_by: string;
    approved_at: string;
  };
}

export async function rejectRun(
  id: string,
  idToken: string,
  reason?: string
): Promise<{
  id: string;
  status: string;
  approved_by: string;
  approved_at: string;
  rejection_reason: string | null;
}> {
  if (isDirectFirestoreMode()) {
    try {
      return await rejectRunDirect(id, reason);
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}/reject`), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(idToken),
    },
    body: JSON.stringify({ reason: reason?.trim() || undefined }),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as {
    id: string;
    status: string;
    approved_by: string;
    approved_at: string;
    rejection_reason: string | null;
  };
}

export async function deleteRun(
  id: string,
  idToken: string
): Promise<{
  deleted: boolean;
  id: string;
  deleted_chunks: number;
}> {
  if (isDirectFirestoreMode()) {
    try {
      return await deleteRunDirect(id);
    } catch (err) {
      wrapDirectError(err);
    }
  }
  const res = await fetch(apiUrl(`/api/runs/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as {
    deleted: boolean;
    id: string;
    deleted_chunks: number;
  };
}
