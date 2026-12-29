import type {
  AuthMeResponse,
  BenchmarkRunEnvelope,
  RunListResponse,
  RunQueryFilters,
  SubmitRunRequest,
} from '../shared/types';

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

async function parseError(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { error?: string; details?: string[] };
    return new ApiError(data.error || `Ошибка HTTP ${res.status}`, res.status, data.details);
  } catch {
    return new ApiError(`Ошибка HTTP ${res.status}`, res.status);
  }
}

function authHeaders(idToken?: string | null): HeadersInit {
  const headers: Record<string, string> = {};
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  return headers;
}

export async function fetchAuthMe(idToken: string): Promise<AuthMeResponse> {
  const res = await fetch('/api/auth/me', {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as AuthMeResponse;
}

export async function fetchRuns(
  filters: RunQueryFilters,
  idToken?: string | null
): Promise<RunListResponse> {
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
  const res = await fetch(`/api/runs${qs ? `?${qs}` : ''}`, {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as RunListResponse;
}

export async function fetchRunEnvelope(
  id: string,
  idToken?: string | null
): Promise<BenchmarkRunEnvelope> {
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}?format=envelope`, {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as BenchmarkRunEnvelope;
}

export async function downloadRunJson(id: string, idToken?: string | null): Promise<void> {
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}?download=1`, {
    headers: authHeaders(idToken),
  });
  if (!res.ok) throw await parseError(res);
  const text = await res.text();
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
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && apiKey.trim()) {
    headers['X-API-Key'] = apiKey.trim();
  }
  const res = await fetch('/api/runs', {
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
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}/approve`, {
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
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}/reject`, {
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
