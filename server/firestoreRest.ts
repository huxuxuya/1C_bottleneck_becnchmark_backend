import { chunkPayloadString, reassemblePayloadChunks } from '../src/shared/benchmarkParser';
import type { BenchmarkRunCard, RunStatus } from '../src/shared/types';
import { getFirebaseAppletConfig } from './auth';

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

/**
 * Atomically creates a benchmark_runs/{id} document and all its payload_chunks/{i}
 * in a single Firestore :commit transaction with duplicate protection (exists: false).
 */
export async function createRunInFirestore(
  card: Omit<BenchmarkRunCard, 'created_at'>,
  rawPayloadJson: string,
  idToken?: string
): Promise<{ id: string; status: RunStatus }> {
  const { baseUrl, docRootPath } = getBaseDocsUrl();
  const chunks = chunkPayloadString(rawPayloadJson);

  const runDocName = `${docRootPath}/benchmark_runs/${card.id}`;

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
        },
      },
      currentDocument: { exists: false },
    });
  });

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

  const chunksRes = await fetch(
    `${baseUrl}/benchmark_runs/${safeId}/payload_chunks?pageSize=10`,
    {
      method: 'GET',
      headers: buildAuthHeaders(idToken),
    }
  );

  if (!chunksRes.ok) {
    const text = await chunksRes.text();
    if (chunksRes.status === 403) {
      throw new FirestorePermissionError('Доступ к payload этого замера ограничен.');
    }
    throw new Error(`Firestore get chunks failed (${chunksRes.status}): ${text}`);
  }

  const chunksPayload = (await chunksRes.json()) as { documents?: FirestoreDocument[] };
  const chunkItems = (chunksPayload.documents ?? []).map((doc) => ({
    index: Number(fromFirestoreValue(doc.fields?.index) ?? 0),
    data: String(fromFirestoreValue(doc.fields?.data) ?? ''),
  }));

  if (chunkItems.length === 0) {
    throw new FirestoreNotFoundError(`Payload для прогона ${id} не найден.`);
  }

  const rawPayloadJson = reassemblePayloadChunks(chunkItems);
  return { card, rawPayloadJson };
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
