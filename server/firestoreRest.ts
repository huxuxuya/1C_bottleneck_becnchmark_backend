import { chunkPayloadString, MAX_CHUNKS, reassemblePayloadChunks } from '../src/shared/benchmarkParser';
import type { BenchmarkRunAnalysis } from '../src/shared/probeAnalytics';
import type { BenchmarkRunCard, RunStatus } from '../src/shared/types';
import { getFirebaseAppletConfig } from './auth';
import {
  compressPayloadToBase64,
  decompressPayloadFromBase64,
  type PayloadEncoding,
} from './payloadCompression';

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null };

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export class FirestoreConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirestoreConflictError';
  }
}

export class FirestoreNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirestoreNotFoundError';
  }
}

export class FirestorePermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirestorePermissionError';
  }
}

export class FirestoreLegacyFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirestoreLegacyFormatError';
  }
}

function getBaseDocsUrl(): { baseUrl: string; docRootPath: string } {
  const { projectId, firestoreDatabaseId } = getFirebaseAppletConfig();
  const dbId = firestoreDatabaseId || '(default)';
  const docRootPath = `projects/${projectId}/databases/${dbId}/documents`;
  const baseUrl = `https://firestore.googleapis.com/v1/${docRootPath}`;
  return { baseUrl, docRootPath };
}

function toStringField(val: string | null | undefined): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  return { stringValue: val };
}

function toIntField(val: number): FirestoreValue {
  return { integerValue: String(Math.trunc(val)) };
}

function toOptionalIntField(val: number | null | undefined): FirestoreValue {
  if (val === null || val === undefined || !Number.isFinite(val)) return { nullValue: null };
  return { integerValue: String(Math.trunc(val)) };
}

function toOptionalBoolField(val: boolean | null | undefined): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  return { booleanValue: Boolean(val) };
}

function toNumberField(val: number | null | undefined): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  return { doubleValue: val };
}

function fromFirestoreValue(v: FirestoreValue | undefined): unknown {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  return null;
}

function docToCard(doc: FirestoreDocument): BenchmarkRunCard {
  const f = doc.fields ?? {};
  const idFromPath = doc.name.split('/').pop() ?? '';

  const rawMeasured = fromFirestoreValue(f.measured_count);
  const rawBottlenecks = fromFirestoreValue(f.bottleneck_count);
  const rawHasGuest = fromFirestoreValue(f.has_guest);
  const rawGuestDev = fromFirestoreValue(f.guest_deviations);
  const rawCpuMhz = fromFirestoreValue(f.cpu_mhz);
  const rawEncoding = fromFirestoreValue(f.payload_encoding);

  return {
    id: String(fromFirestoreValue(f.id) ?? idFromPath),
    author_id: String(fromFirestoreValue(f.author_id) ?? ''),
    note: (fromFirestoreValue(f.note) as string | null) ?? null,
    status: (fromFirestoreValue(f.status) as RunStatus) ?? 'pending',
    rejection_reason: (fromFirestoreValue(f.rejection_reason) as string | null) ?? null,
    created_at: String(fromFirestoreValue(f.created_at) ?? doc.createTime ?? new Date().toISOString()),
    approved_at: (fromFirestoreValue(f.approved_at) as string | null) ?? null,
    approved_by: (fromFirestoreValue(f.approved_by) as string | null) ?? null,
    db_mode: String(fromFirestoreValue(f.db_mode) ?? ''),
    dbms: String(fromFirestoreValue(f.dbms) ?? ''),
    platform_version: String(fromFirestoreValue(f.platform_version) ?? ''),
    profile: String(fromFirestoreValue(f.profile) ?? ''),
    cpu_model: String(fromFirestoreValue(f.cpu_model) ?? ''),
    physical_cores: Number(fromFirestoreValue(f.physical_cores) ?? 0),
    logical_cores: Number(fromFirestoreValue(f.logical_cores) ?? 0),
    memory_mb: Number(fromFirestoreValue(f.memory_mb) ?? 0),
    overall_index: Number(fromFirestoreValue(f.overall_index) ?? 0),
    tpc1c_score:
      fromFirestoreValue(f.tpc1c_score) === null ? null : Number(fromFirestoreValue(f.tpc1c_score)),
    chunk_count: Number(fromFirestoreValue(f.chunk_count) ?? 1),
    payload_bytes: Number(fromFirestoreValue(f.payload_bytes) ?? 0),
    schema_version: String(fromFirestoreValue(f.schema_version) ?? 'BenchmarkRun/1'),
    results_count: Number(fromFirestoreValue(f.results_count) ?? 0),
    run_status: (fromFirestoreValue(f.run_status) as string | null) ?? null,
    measured_count: rawMeasured === null ? null : Number(rawMeasured),
    bottleneck_count: rawBottlenecks === null ? null : Number(rawBottlenecks),
    has_guest: rawHasGuest === null ? null : Boolean(rawHasGuest),
    guest_deviations: rawGuestDev === null ? null : Number(rawGuestDev),
    virtualization: (fromFirestoreValue(f.virtualization) as string | null) ?? null,
    board_model: (fromFirestoreValue(f.board_model) as string | null) ?? null,
    cpu_mhz: rawCpuMhz === null ? null : Number(rawCpuMhz),
    payload_encoding: rawEncoding === 'gzip+base64' ? 'gzip+base64' : null,
  };
}

function buildAuthHeaders(idToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  return headers;
}

const MAX_ANALYSIS_JSON_CHARS = 440_000;

function serializeAnalysisSafely(analysis: BenchmarkRunAnalysis): string {
  let json = JSON.stringify(analysis);
  if (json.length <= MAX_ANALYSIS_JSON_CHARS) return json;

  // Trim verbose probe details and non-deviation findings to guarantee rule compliance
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

/**
 * Atomically creates a benchmark_runs/{id} document, its gzip+base64 payload_chunks/{i},
 * and precomputed analysis/v1 document in a single Firestore :commit transaction.
 */
export async function createRunInFirestore(
  card: Omit<BenchmarkRunCard, 'created_at'>,
  rawPayloadJson: string,
  analysis?: BenchmarkRunAnalysis,
  idToken?: string
): Promise<{ id: string; status: RunStatus }> {
  const { baseUrl, docRootPath } = getBaseDocsUrl();

  const compressedBase64 = compressPayloadToBase64(rawPayloadJson);
  const chunks = chunkPayloadString(compressedBase64, 650_000);
  if (chunks.length > MAX_CHUNKS) {
    throw new Error(
      `Сжатый payload (${chunks.length} сегм.) превышает лимит хранения (${MAX_CHUNKS} сегм.).`
    );
  }

  const runDocName = `${docRootPath}/benchmark_runs/${card.id}`;
  const encoding: PayloadEncoding = 'gzip+base64';

  const fields: Record<string, FirestoreValue> = {
    id: { stringValue: card.id },
    author_id: { stringValue: card.author_id },
    note: toStringField(card.note),
    status: { stringValue: card.status },
    rejection_reason: toStringField(card.rejection_reason),
    approved_at: { nullValue: null },
    approved_by: { nullValue: null },
    db_mode: { stringValue: card.db_mode },
    dbms: { stringValue: card.dbms },
    platform_version: { stringValue: card.platform_version },
    profile: { stringValue: card.profile },
    cpu_model: { stringValue: card.cpu_model },
    physical_cores: toIntField(card.physical_cores),
    logical_cores: toIntField(card.logical_cores),
    memory_mb: toIntField(card.memory_mb),
    overall_index: toNumberField(card.overall_index),
    tpc1c_score: toNumberField(card.tpc1c_score),
    chunk_count: toIntField(chunks.length),
    payload_bytes: toIntField(card.payload_bytes ?? Buffer.byteLength(rawPayloadJson, 'utf8')),
    schema_version: { stringValue: 'BenchmarkRun/1' },
    results_count: toIntField(card.results_count ?? 1),
    run_status: toStringField(card.run_status),
    measured_count: toOptionalIntField(card.measured_count),
    bottleneck_count: toOptionalIntField(card.bottleneck_count),
    has_guest: toOptionalBoolField(card.has_guest),
    guest_deviations: toOptionalIntField(card.guest_deviations),
    virtualization: toStringField(card.virtualization),
    board_model: toStringField(card.board_model),
    cpu_mhz: toOptionalIntField(card.cpu_mhz),
    payload_encoding: { stringValue: encoding },
  };

  const writes: Array<Record<string, unknown>> = [
    {
      update: {
        name: runDocName,
        fields,
      },
      updateTransforms: [
        {
          fieldPath: 'created_at',
          setToServerValue: 'REQUEST_TIME',
        },
      ],
      currentDocument: { exists: false },
    },
  ];

  chunks.forEach((chunkData, idx) => {
    writes.push({
      update: {
        name: `${runDocName}/payload_chunks/${idx}`,
        fields: {
          index: toIntField(idx),
          total_chunks: toIntField(chunks.length),
          data: { stringValue: chunkData },
          encoding: { stringValue: encoding },
        },
      },
      currentDocument: { exists: false },
    });
  });

  if (analysis) {
    const summaryJson = serializeAnalysisSafely({
      ...analysis,
      meta: {
        ...analysis.meta,
        chunk_count: chunks.length,
        payload_encoding: encoding,
      },
    });
    if (summaryJson.length <= MAX_ANALYSIS_JSON_CHARS) {
      writes.push({
        update: {
          name: `${runDocName}/analysis/v1`,
          fields: {
            version: { stringValue: 'analysis/1' },
            summary_json: { stringValue: summaryJson },
          },
        },
        currentDocument: { exists: false },
      });
    }
  }

  const res = await fetch(`${baseUrl}:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(idToken),
    body: JSON.stringify({ writes }),
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 409 || text.includes('ALREADY_EXISTS')) {
      throw new FirestoreConflictError(`Прогон с идентификатором ${card.id} уже существует.`);
    }
    if (res.status === 403 || text.includes('PERMISSION_DENIED')) {
      throw new FirestorePermissionError(`Firestore rejected create: ${text}`);
    }
    throw new Error(`Firestore commit failed (${res.status}): ${text}`);
  }

  return { id: card.id, status: card.status };
}

/**
 * Queries benchmark_runs lightweight cards without reading payload_chunks.
 */
export async function listRunsFromFirestore(options: {
  status: RunStatus | 'all';
  idToken?: string;
}): Promise<BenchmarkRunCard[]> {
  const { baseUrl } = getBaseDocsUrl();

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: 'benchmark_runs' }],
    limit: 200,
  };

  if (options.status !== 'all') {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: 'status' },
        op: 'EQUAL',
        value: { stringValue: options.status },
      },
    };
  }

  const res = await fetch(`${baseUrl}:runQuery`, {
    method: 'POST',
    headers: buildAuthHeaders(options.idToken),
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 403 || text.includes('PERMISSION_DENIED')) {
      throw new FirestorePermissionError(`Firestore rejected list: ${text}`);
    }
    throw new Error(`Firestore runQuery failed (${res.status}): ${text}`);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  const cards: BenchmarkRunCard[] = [];
  for (const row of rows) {
    if (row.document) {
      cards.push(docToCard(row.document));
    }
  }
  return cards;
}

/**
 * Fetches a single benchmark run metadata card and reassembles its full raw JSON payload.
 * Transparently supports both gzip+base64 and legacy plain UTF-8 chunks.
 */
export async function getRunWithPayloadFromFirestore(
  id: string,
  idToken?: string
): Promise<{ card: BenchmarkRunCard; rawPayloadJson: string }> {
  const { baseUrl } = getBaseDocsUrl();
  const safeId = encodeURIComponent(id);

  const metaRes = await fetch(`${baseUrl}/benchmark_runs/${safeId}`, {
    method: 'GET',
    headers: buildAuthHeaders(idToken),
  });

  if (metaRes.status === 404) {
    throw new FirestoreNotFoundError(`Прогон ${id} не найден.`);
  }
  if (metaRes.status === 403) {
    throw new FirestorePermissionError('Доступ к этому замеру ограничен.');
  }
  if (!metaRes.ok) {
    const text = await metaRes.text();
    throw new Error(`Firestore get run failed (${metaRes.status}): ${text}`);
  }

  const metaDoc = (await metaRes.json()) as FirestoreDocument;
  const card = docToCard(metaDoc);

  const chunkCount = Math.min(Math.max(1, card.chunk_count ?? 1), MAX_CHUNKS);
  const chunkPromises = Array.from({ length: chunkCount }, async (_, idx) => {
    const chunkRes = await fetch(
      `${baseUrl}/benchmark_runs/${safeId}/payload_chunks/${idx}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(idToken),
      }
    );
    if (!chunkRes.ok) {
      const text = await chunkRes.text();
      if (chunkRes.status === 403) {
        throw new FirestorePermissionError('Доступ к payload этого замера ограничен.');
      }
      if (chunkRes.status === 404) {
        throw new FirestoreNotFoundError(`Сегмент payload #${idx} для прогона ${id} не найден.`);
      }
      throw new Error(`Firestore get chunk ${idx} failed (${chunkRes.status}): ${text}`);
    }
    const chunkDoc = (await chunkRes.json()) as FirestoreDocument;
    return {
      index: Number(fromFirestoreValue(chunkDoc.fields?.index) ?? idx),
      data: String(fromFirestoreValue(chunkDoc.fields?.data) ?? ''),
      encoding: (fromFirestoreValue(chunkDoc.fields?.encoding) as string | null) ?? null,
    };
  });

  const chunkItems = await Promise.all(chunkPromises);

  if (chunkItems.length === 0) {
    throw new FirestoreNotFoundError(`Payload для прогона ${id} не найден.`);
  }

  const assembled = reassemblePayloadChunks(chunkItems);
  const isGzip =
    chunkItems[0]?.encoding === 'gzip+base64' || card.payload_encoding === 'gzip+base64';
  if (!isGzip) {
    throw new FirestoreLegacyFormatError(
      'Замер сохранён в устаревшем формате без gzip-сжатия. Удалите его в панели модерации.'
    );
  }

  const rawPayloadJson = decompressPayloadFromBase64(assembled);
  return { card, rawPayloadJson };
}

/**
 * Fetches the precomputed analysis/v1 document directly in a single parallel read.
 */
export async function getRunAnalysisFromFirestore(
  id: string,
  idToken?: string
): Promise<BenchmarkRunAnalysis> {
  const { baseUrl } = getBaseDocsUrl();
  const safeId = encodeURIComponent(id);
  const headers = buildAuthHeaders(idToken);

  const [metaRes, analysisRes] = await Promise.all([
    fetch(`${baseUrl}/benchmark_runs/${safeId}`, { method: 'GET', headers }),
    fetch(`${baseUrl}/benchmark_runs/${safeId}/analysis/v1`, { method: 'GET', headers }),
  ]);

  if (metaRes.status === 404) {
    throw new FirestoreNotFoundError(`Прогон ${id} не найден.`);
  }
  if (metaRes.status === 403) {
    throw new FirestorePermissionError('Доступ к этому замеру ограничен.');
  }
  if (!metaRes.ok) {
    const text = await metaRes.text();
    throw new Error(`Firestore get run failed (${metaRes.status}): ${text}`);
  }

  const metaDoc = (await metaRes.json()) as FirestoreDocument;
  const card = docToCard(metaDoc);

  if (analysisRes.status === 403) {
    throw new FirestorePermissionError('Доступ к аналитике этого замера ограничен.');
  }
  if (!analysisRes.ok) {
    throw new FirestoreLegacyFormatError(
      'Замер сохранён в устаревшем формате без предрассчитанной аналитики — его можно удалить в панели модерации.'
    );
  }

  const analysisDoc = (await analysisRes.json()) as FirestoreDocument;
  const summaryStr = fromFirestoreValue(analysisDoc.fields?.summary_json);
  if (typeof summaryStr !== 'string' || summaryStr.length <= 2) {
    throw new FirestoreLegacyFormatError(
      'Повреждённый или устаревший документ аналитики замера — удалите его в панели модерации.'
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

/**
 * Approves or rejects a benchmark run using the admin's verified Firebase ID token.
 */
export async function moderateRunInFirestore(params: {
  id: string;
  status: 'approved' | 'rejected';
  moderatorEmail: string;
  rejectionReason: string | null;
  idToken: string;
}): Promise<{ id: string; status: 'approved' | 'rejected'; approved_by: string }> {
  const { baseUrl, docRootPath } = getBaseDocsUrl();
  const runDocName = `${docRootPath}/benchmark_runs/${params.id}`;

  const fields: Record<string, FirestoreValue> = {
    status: { stringValue: params.status },
    approved_by: { stringValue: params.moderatorEmail },
    rejection_reason:
      params.status === 'rejected' && params.rejectionReason
        ? { stringValue: params.rejectionReason.slice(0, 500) }
        : { nullValue: null },
  };

  const writes = [
    {
      update: {
        name: runDocName,
        fields,
      },
      updateMask: {
        fieldPaths: ['status', 'approved_by', 'rejection_reason'],
      },
      updateTransforms: [
        {
          fieldPath: 'approved_at',
          setToServerValue: 'REQUEST_TIME',
        },
      ],
      currentDocument: { exists: true },
    },
  ];

  const res = await fetch(`${baseUrl}:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(params.idToken),
    body: JSON.stringify({ writes }),
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 404 || text.includes('NOT_FOUND')) {
      throw new FirestoreNotFoundError(`Прогон ${params.id} не найден.`);
    }
    if (res.status === 403 || text.includes('PERMISSION_DENIED')) {
      throw new FirestorePermissionError(
        `Недостаточно прав Firestore для модерации: проверьте email в allowlist правил.`
      );
    }
    throw new Error(`Firestore moderation failed (${res.status}): ${text}`);
  }

  return {
    id: params.id,
    status: params.status,
    approved_by: params.moderatorEmail,
  };
}

/**
 * Permanently deletes a benchmark run together with its payload_chunks and analysis/v1 subdocuments.
 * Works on both current and older runs (Firestore batch deletes on absent subdocs are idempotent).
 */
export async function deleteRunFromFirestore(
  id: string,
  idToken: string
): Promise<{ id: string; deletedChunks: number }> {
  const { baseUrl, docRootPath } = getBaseDocsUrl();
  const safeId = encodeURIComponent(id);
  const headers = buildAuthHeaders(idToken);

  const metaRes = await fetch(`${baseUrl}/benchmark_runs/${safeId}`, {
    method: 'GET',
    headers,
  });

  if (metaRes.status === 404) {
    throw new FirestoreNotFoundError(`Прогон ${id} не найден.`);
  }
  if (metaRes.status === 403) {
    throw new FirestorePermissionError('Недостаточно прав Firestore для удаления замера.');
  }
  if (!metaRes.ok) {
    const text = await metaRes.text();
    throw new Error(`Firestore read before delete failed (${metaRes.status}): ${text}`);
  }

  const metaDoc = (await metaRes.json()) as FirestoreDocument;
  const card = docToCard(metaDoc);
  const chunkCount = Math.min(Math.max(1, card.chunk_count ?? 1), MAX_CHUNKS);
  const runDocName = `${docRootPath}/benchmark_runs/${id}`;

  const writes: Array<Record<string, unknown>> = [];
  for (let idx = 0; idx < chunkCount; idx += 1) {
    writes.push({ delete: `${runDocName}/payload_chunks/${idx}` });
  }
  writes.push({ delete: `${runDocName}/analysis/v1` });
  writes.push({
    delete: runDocName,
    currentDocument: { exists: true },
  });

  const commitRes = await fetch(`${baseUrl}:commit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ writes }),
  });

  if (!commitRes.ok) {
    const text = await commitRes.text();
    if (commitRes.status === 404 || text.includes('NOT_FOUND')) {
      throw new FirestoreNotFoundError(`Прогон ${id} уже удалён.`);
    }
    if (commitRes.status === 403 || text.includes('PERMISSION_DENIED')) {
      throw new FirestorePermissionError(
        'Недостаточно прав Firestore для удаления замера: проверьте email в allowlist правил.'
      );
    }
    throw new Error(`Firestore delete commit failed (${commitRes.status}): ${text}`);
  }

  return { id, deletedChunks: chunkCount };
}
