import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  chunkPayloadString,
  computeFacets,
  filterAndSortRuns,
  MAX_CHUNKS,
  reassemblePayloadChunks,
  RUN_ID_REGEX,
  validateAndExtractRun,
} from '../shared/benchmarkParser';
import type { BenchmarkRunAnalysis } from '../shared/probeAnalytics';
import type {
  AuthMeResponse,
  BenchmarkRunCard,
  RunListResponse,
  RunQueryFilters,
  RunStatus,
  SubmitRunRequest,
} from '../shared/types';
import { compressGzipBase64Browser, decompressGzipBase64Browser } from './browserCompression';

const BOOTSTRAP_ADMIN_EMAIL = 'fedorkept@gmail.com';
const MAX_ANALYSIS_JSON_CHARS = 440_000;

export class DirectApiError extends Error {
  status: number;
  details?: string[];

  constructor(message: string, status: number, details?: string[]) {
    super(message);
    this.name = 'DirectApiError';
    this.status = status;
    this.details = details;
  }
}

function toIsoTimestamp(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const fn = (value as { toDate?: unknown }).toDate;
    if (typeof fn === 'function') {
      return (fn as () => Date)().toISOString();
    }
  }
  if (typeof value === 'string') return value;
  return null;
}

function docDataToCard(id: string, d: DocumentData): BenchmarkRunCard {
  return {
    id: typeof d.id === 'string' && d.id ? d.id : id,
    author_id: String(d.author_id ?? ''),
    note: typeof d.note === 'string' ? d.note : null,
    status: (d.status as RunStatus) ?? 'pending',
    rejection_reason: typeof d.rejection_reason === 'string' ? d.rejection_reason : null,
    created_at: toIsoTimestamp(d.created_at) ?? new Date().toISOString(),
    approved_at: toIsoTimestamp(d.approved_at),
    approved_by: typeof d.approved_by === 'string' ? d.approved_by : null,
    db_mode: String(d.db_mode ?? ''),
    dbms: String(d.dbms ?? ''),
    platform_version: String(d.platform_version ?? ''),
    profile: String(d.profile ?? ''),
    cpu_model: String(d.cpu_model ?? ''),
    physical_cores: Number(d.physical_cores ?? 0),
    logical_cores: Number(d.logical_cores ?? 0),
    memory_mb: Number(d.memory_mb ?? 0),
    overall_index: Number(d.overall_index ?? 0),
    tpc1c_score: d.tpc1c_score === null || d.tpc1c_score === undefined ? null : Number(d.tpc1c_score),
    chunk_count: Number(d.chunk_count ?? 1),
    payload_bytes: Number(d.payload_bytes ?? 0),
    schema_version: String(d.schema_version ?? 'BenchmarkRun/1'),
    results_count: Number(d.results_count ?? 0),
    run_status: typeof d.run_status === 'string' ? d.run_status : null,
    measured_count: typeof d.measured_count === 'number' ? d.measured_count : null,
    bottleneck_count: typeof d.bottleneck_count === 'number' ? d.bottleneck_count : null,
    has_guest: typeof d.has_guest === 'boolean' ? d.has_guest : null,
    guest_deviations: typeof d.guest_deviations === 'number' ? d.guest_deviations : null,
    virtualization: typeof d.virtualization === 'string' ? d.virtualization : null,
    board_model: typeof d.board_model === 'string' ? d.board_model : null,
    cpu_mhz: typeof d.cpu_mhz === 'number' ? d.cpu_mhz : null,
    payload_encoding: d.payload_encoding === 'gzip+base64' ? 'gzip+base64' : null,
  };
}

function serializeAnalysisSafely(analysis: BenchmarkRunAnalysis): string {
  let json = JSON.stringify(analysis);
  if (json.length <= MAX_ANALYSIS_JSON_CHARS) return json;

  const trimmed: BenchmarkRunAnalysis = {
    ...analysis,
    probes: analysis.probes.map((p) => ({
      ...p,
      details: p.details.length > 300 ? `${p.details.slice(0, 297)}…` : p.details,
    })),
    guest: {
      ...analysis.guest,
      findings: analysis.guest.findings.slice(0, 40),
    },
  };
  json = JSON.stringify(trimmed);
  if (json.length <= MAX_ANALYSIS_JSON_CHARS) return json;

  const minimal: BenchmarkRunAnalysis = {
    ...trimmed,
    probes: trimmed.probes.map((p) => ({ ...p, details: '' })),
    guest: {
      ...trimmed.guest,
      findings: trimmed.guest.findings.filter((f) => f.dataState === 'Отклонение').slice(0, 20),
    },
  };
  return JSON.stringify(minimal);
}

export async function fetchAuthMeDirect(): Promise<AuthMeResponse> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    return { authenticated: false, email: null, isAdmin: false };
  }
  if (!user.emailVerified) {
    return { authenticated: true, email: user.email, isAdmin: false };
  }
  if (user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
    return { authenticated: true, email: user.email, isAdmin: true };
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return {
      authenticated: true,
      email: user.email,
      isAdmin: adminSnap.exists(),
    };
  } catch {
    return { authenticated: true, email: user.email, isAdmin: false };
  }
}

export async function fetchRunsDirect(filters: RunQueryFilters): Promise<RunListResponse> {
  const effectiveStatus = filters.status ?? 'approved';
  const runsCol = collection(db, 'benchmark_runs');
  const q =
    effectiveStatus === 'all'
      ? query(runsCol, limit(200))
      : query(runsCol, where('status', '==', effectiveStatus), limit(200));

  const snapshot = await getDocs(q);
  const allCards = snapshot.docs.map((snap) => docDataToCard(snap.id, snap.data()));
  const facets = computeFacets(allCards);
  const result = filterAndSortRuns(allCards, {
    ...filters,
    status: effectiveStatus,
  });

  return {
    items: result.items,
    total: result.total,
    limit: result.limit,
    offset: result.offset,
    facets,
  };
}

export async function fetchRunAnalysisDirect(id: string): Promise<BenchmarkRunAnalysis> {
  if (!RUN_ID_REGEX.test(id)) {
    throw new DirectApiError('Некорректный формат идентификатора прогона.', 400);
  }

  const [metaSnap, analysisSnap] = await Promise.all([
    getDoc(doc(db, 'benchmark_runs', id)),
    getDoc(doc(db, 'benchmark_runs', id, 'analysis', 'v1')),
  ]);

  if (!metaSnap.exists()) {
    throw new DirectApiError(`Прогон ${id} не найден.`, 404);
  }

  const card = docDataToCard(metaSnap.id, metaSnap.data());
  if (!analysisSnap.exists()) {
    throw new DirectApiError(
      'Замер сохранён в устаревшем формате без предрассчитанной аналитики — его можно удалить в панели модерации.',
      422
    );
  }

  const summaryStr = analysisSnap.data().summary_json;
  if (typeof summaryStr !== 'string' || summaryStr.length <= 2) {
    throw new DirectApiError(
      'Повреждённый или устаревший документ аналитики замера — удалите его в панели модерации.',
      422
    );
  }

  const parsed = JSON.parse(summaryStr) as BenchmarkRunAnalysis;
  return {
    ...parsed,
    meta: {
      ...parsed.meta,
      ...card,
    },
  };
}

export async function fetchRunRawJsonDirect(id: string): Promise<string> {
  if (!RUN_ID_REGEX.test(id)) {
    throw new DirectApiError('Некорректный формат идентификатора прогона.', 400);
  }

  const metaSnap = await getDoc(doc(db, 'benchmark_runs', id));
  if (!metaSnap.exists()) {
    throw new DirectApiError(`Прогон ${id} не найден.`, 404);
  }

  const card = docDataToCard(metaSnap.id, metaSnap.data());
  const chunkCount = Math.min(Math.max(1, card.chunk_count ?? 1), MAX_CHUNKS);

  const chunkSnaps = await Promise.all(
    Array.from({ length: chunkCount }, (_, idx) =>
      getDoc(doc(db, 'benchmark_runs', id, 'payload_chunks', String(idx)))
    )
  );

  const chunkItems = chunkSnaps.map((snap, idx) => {
    if (!snap.exists()) {
      throw new DirectApiError(`Сегмент payload #${idx} для прогона ${id} не найден.`, 404);
    }
    const data = snap.data();
    return {
      index: Number(data.index ?? idx),
      data: String(data.data ?? ''),
      encoding: typeof data.encoding === 'string' ? data.encoding : null,
    };
  });

  const isGzip =
    chunkItems[0]?.encoding === 'gzip+base64' || card.payload_encoding === 'gzip+base64';
  if (!isGzip) {
    throw new DirectApiError(
      'Замер сохранён в устаревшем формате без gzip-сжатия. Удалите его в панели модерации.',
      422
    );
  }

  const assembled = reassemblePayloadChunks(chunkItems);
  return decompressGzipBase64Browser(assembled);
}

export async function submitBenchmarkRunDirect(
  body: SubmitRunRequest
): Promise<{ id: string; status: string }> {
  const validation = validateAndExtractRun(body);
  if (!validation.ok) {
    throw new DirectApiError('Ошибка валидации входного JSON замера.', 400, validation.errors);
  }

  const compressedBase64 = await compressGzipBase64Browser(validation.rawPayloadJson);
  const chunks = chunkPayloadString(compressedBase64, 650_000);
  if (chunks.length > MAX_CHUNKS) {
    throw new DirectApiError(
      `Сжатый payload (${chunks.length} сегм.) превышает лимит хранения (${MAX_CHUNKS} сегм.).`,
      413
    );
  }

  const runRef = doc(db, 'benchmark_runs', validation.id);
  const batch = writeBatch(db);

  batch.set(runRef, {
    id: validation.card.id,
    author_id: validation.card.author_id,
    note: validation.card.note,
    status: 'pending',
    rejection_reason: null,
    created_at: serverTimestamp(),
    approved_at: null,
    approved_by: null,
    db_mode: validation.card.db_mode,
    dbms: validation.card.dbms,
    platform_version: validation.card.platform_version,
    profile: validation.card.profile,
    cpu_model: validation.card.cpu_model,
    physical_cores: Math.trunc(validation.card.physical_cores),
    logical_cores: Math.trunc(validation.card.logical_cores),
    memory_mb: Math.trunc(validation.card.memory_mb),
    overall_index: validation.card.overall_index,
    tpc1c_score: validation.card.tpc1c_score,
    chunk_count: chunks.length,
    payload_bytes:
      validation.card.payload_bytes ?? new TextEncoder().encode(validation.rawPayloadJson).byteLength,
    schema_version: 'BenchmarkRun/1',
    results_count: Math.trunc(validation.card.results_count ?? 1),
    run_status: validation.card.run_status ?? null,
    measured_count: validation.card.measured_count ?? null,
    bottleneck_count: validation.card.bottleneck_count ?? null,
    has_guest: validation.card.has_guest ?? null,
    guest_deviations: validation.card.guest_deviations ?? null,
    virtualization: validation.card.virtualization ?? null,
    board_model: validation.card.board_model ?? null,
    cpu_mhz: validation.card.cpu_mhz ?? null,
    payload_encoding: 'gzip+base64',
  });

  chunks.forEach((chunkData, idx) => {
    batch.set(doc(db, 'benchmark_runs', validation.id, 'payload_chunks', String(idx)), {
      index: idx,
      total_chunks: chunks.length,
      data: chunkData,
      encoding: 'gzip+base64',
    });
  });

  const summaryJson = serializeAnalysisSafely({
    ...validation.analysis,
    meta: {
      ...validation.analysis.meta,
      chunk_count: chunks.length,
      payload_encoding: 'gzip+base64',
    },
  });
  if (summaryJson.length <= MAX_ANALYSIS_JSON_CHARS) {
    batch.set(doc(db, 'benchmark_runs', validation.id, 'analysis', 'v1'), {
      version: 'analysis/1',
      summary_json: summaryJson,
    });
  }

  await batch.commit();
  return { id: validation.id, status: 'pending' };
}

export async function approveRunDirect(
  id: string
): Promise<{ id: string; status: string; approved_by: string; approved_at: string }> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new DirectApiError('Требуется авторизация через Google.', 401);
  }
  await updateDoc(doc(db, 'benchmark_runs', id), {
    status: 'approved',
    approved_at: serverTimestamp(),
    approved_by: user.email,
    rejection_reason: null,
  });
  return {
    id,
    status: 'approved',
    approved_by: user.email,
    approved_at: new Date().toISOString(),
  };
}

export async function rejectRunDirect(
  id: string,
  reason?: string
): Promise<{
  id: string;
  status: string;
  approved_by: string;
  approved_at: string;
  rejection_reason: string | null;
}> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new DirectApiError('Требуется авторизация через Google.', 401);
  }
  const rejectionReason = reason?.trim() ? reason.trim().slice(0, 500) : null;
  await updateDoc(doc(db, 'benchmark_runs', id), {
    status: 'rejected',
    approved_at: serverTimestamp(),
    approved_by: user.email,
    rejection_reason: rejectionReason,
  });
  return {
    id,
    status: 'rejected',
    approved_by: user.email,
    approved_at: new Date().toISOString(),
    rejection_reason: rejectionReason,
  };
}

export async function deleteRunDirect(
  id: string
): Promise<{ deleted: boolean; id: string; deleted_chunks: number }> {
  if (!RUN_ID_REGEX.test(id)) {
    throw new DirectApiError('Некорректный идентификатор прогона.', 400);
  }
  const runRef = doc(db, 'benchmark_runs', id);
  const metaSnap = await getDoc(runRef);
  if (!metaSnap.exists()) {
    throw new DirectApiError(`Прогон ${id} не найден.`, 404);
  }

  const chunkCount = Math.min(Math.max(1, Number(metaSnap.data().chunk_count ?? 1)), MAX_CHUNKS);
  const batch = writeBatch(db);
  for (let idx = 0; idx < chunkCount; idx += 1) {
    batch.delete(doc(db, 'benchmark_runs', id, 'payload_chunks', String(idx)));
  }
  batch.delete(doc(db, 'benchmark_runs', id, 'analysis', 'v1'));
  batch.delete(runRef);

  await batch.commit();
  return { deleted: true, id, deleted_chunks: chunkCount };
}
