import {
  buildRunAnalysisSummary,
  extractGuestDiagnostics,
  normalizePayloadProbes,
  parseSystemPassport,
  resolveFriendlyCpuLabel,
  type BenchmarkRunAnalysis,
} from './probeAnalytics';
import type {
  BenchmarkPayloadV1,
  BenchmarkRunCard,
  RunCatalogFacets,
  RunQueryFilters,
  SubmitRunRequest,
} from './types';

export const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 MB (stored gzip+base64 in Firestore)
export const CHUNK_BYTE_LIMIT = 700_000; // Fits safely inside Firestore 1 MiB document limit
export const MAX_CHUNKS = 8;
export const RUN_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

export interface ValidationSuccess {
  ok: true;
  id: string;
  card: Omit<BenchmarkRunCard, 'created_at'>;
  analysis: BenchmarkRunAnalysis;
  rawPayloadJson: string;
  payloadBytes: number;
}

export interface ValidationFailure {
  ok: false;
  errors: string[];
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

function asTrimmedString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function asNonNegativeInt(val: unknown, max: number): number {
  const num = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(Math.round(num), max);
}

function asNonNegativeNumber(val: unknown): number | null {
  const num = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function normalizeDbMode(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('файл') || lower === 'file') return 'Файловый';
  if (lower.includes('клиент') || lower.includes('сервер') || lower === 'client-server') {
    return 'Клиент-серверный';
  }
  return raw || 'Клиент-серверный';
}

function normalizeProfile(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('быстр') || lower === 'fast' || lower === 'quick') return 'Быстрая';
  if (lower.includes('полн') || lower === 'full') return 'Полная';
  if (lower.includes('нагруз') || lower === 'load' || lower === 'stress') return 'Нагруз.';
  return raw || 'Полная';
}

function extractTpc1cFromResults(payload: BenchmarkPayloadV1): number | null {
  if (typeof payload.TPC1C === 'number' && Number.isFinite(payload.TPC1C)) {
    return Math.round(payload.TPC1C * 100) / 100;
  }
  for (const item of payload.Результаты) {
    if (!item || typeof item !== 'object') continue;
    const label = String(
      item.КодПробы ?? item.Код ?? item.НаименованиеПробы ?? item.Имя ?? item.Тест ?? ''
    ).toLowerCase();
    if (label.includes('tpc_1c') || label.includes('tpc-1c') || label.includes('тпс')) {
      const score = asNonNegativeNumber(item.Баллы ?? item.ЗначениеМетрики ?? item.Значение ?? item.Индекс);
      if (score !== null && score > 0) return score;
    }
  }
  return null;
}

function extractOverallIndexFromResults(payload: BenchmarkPayloadV1): number {
  if (typeof payload.ОбщийИндекс === 'number' && Number.isFinite(payload.ОбщийИндекс)) {
    return Math.round(payload.ОбщийИндекс * 100) / 100;
  }
  const indices: number[] = [];
  for (const item of payload.Результаты) {
    if (!item || typeof item !== 'object') continue;
    const val = asNonNegativeNumber(item.Индекс ?? item.Баллы);
    if (val !== null && val > 0) indices.push(val);
  }
  if (indices.length === 0) return 0;
  const avg = indices.reduce((acc, v) => acc + v, 0) / indices.length;
  return Math.round(avg * 100) / 100;
}

/**
 * Validates incoming POST /api/runs body and extracts indexed metadata fields.
 */
export function validateAndExtractRun(body: unknown): ValidationResult {
  const errors: string[] = [];

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: ['Тело запроса должно быть JSON-объектом.'] };
  }

  const req = body as Partial<SubmitRunRequest>;

  if (typeof req.author_id !== 'string') {
    errors.push('Поле author_id обязательно и должно быть строкой.');
  } else {
    const trimmedAuthor = req.author_id.trim();
    if (trimmedAuthor.length < 2 || trimmedAuthor.length > 100) {
      errors.push('Поле author_id должно содержать от 2 до 100 символов.');
    }
  }

  if (req.note !== undefined && req.note !== null && typeof req.note !== 'string') {
    errors.push('Поле note должно быть строкой.');
  } else if (typeof req.note === 'string' && req.note.trim().length > 1000) {
    errors.push('Поле note не должно превышать 1000 символов.');
  }

  if (!req.payload || typeof req.payload !== 'object' || Array.isArray(req.payload)) {
    errors.push('Поле payload обязательно и должно быть объектом BenchmarkRun/1.');
    return { ok: false, errors };
  }

  const payload = req.payload as Partial<BenchmarkPayloadV1>;

  if (payload.СхемаОбмена !== 'BenchmarkRun/1') {
    errors.push('Поле payload.СхемаОбмена должно быть равно "BenchmarkRun/1".');
  }

  if (typeof payload.ИдентификаторПрогона !== 'string' || !RUN_ID_REGEX.test(payload.ИдентификаторПрогона.trim())) {
    errors.push(
      'Поле payload.ИдентификаторПрогона обязательно (3–128 символов, латиница, цифры, дефис или подчёркивание).'
    );
  }

  if (!Array.isArray(payload.Результаты) || payload.Результаты.length === 0) {
    errors.push('Поле payload.Результаты должно быть непустым массивом.');
  } else if (payload.Результаты.length > 10000) {
    errors.push('Массив payload.Результаты превышает допустимый лимит (10 000 элементов).');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const validPayload = payload as BenchmarkPayloadV1;
  const rawPayloadJson = JSON.stringify(validPayload);
  const payloadBytes = new TextEncoder().encode(rawPayloadJson).byteLength;

  if (payloadBytes > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      errors: [`Размер payload превышает лимит 10 МБ (${payloadBytes} байт).`],
    };
  }

  const summary = req.summary && typeof req.summary === 'object' ? req.summary : {};
  const serverPassport = parseSystemPassport(validPayload.ПаспортаСистем?.Сервер);
  const clientPassport = parseSystemPassport(validPayload.ПаспортаСистем?.Клиент);
  const guest = extractGuestDiagnostics(validPayload);
  const probes = normalizePayloadProbes(validPayload);

  const id = validPayload.ИдентификаторПрогона.trim();
  const authorId = (req.author_id as string).trim();
  const noteRaw = typeof req.note === 'string' ? req.note.trim() : '';

  const rawDbMode = asTrimmedString(
    summary.db_mode ?? validPayload.РежимИБ ?? guest.passport?.dbMode,
    64
  );
  const dbMode = normalizeDbMode(rawDbMode);

  const rawDbms = asTrimmedString(
    summary.dbms ?? validPayload.СУБД ?? guest.passport?.dbmsType,
    64
  );
  const dbms =
    rawDbms && !rawDbms.toLowerCase().includes('не определён')
      ? rawDbms
      : dbMode === 'Файловый'
        ? '1CD (файловая)'
        : rawDbms || 'PostgreSQL';

  const platformVersion =
    asTrimmedString(
      summary.platform_version ??
        validPayload.ВерсияПлатформы ??
        guest.passport?.platformVersion ??
        serverPassport?.platformVersion ??
        clientPassport?.platformVersion,
      64
    ) || 'Не указана';

  const rawProfile = asTrimmedString(summary.profile ?? validPayload.Профиль, 64);
  const profile = normalizeProfile(rawProfile);

  const rawCpu = asTrimmedString(
    summary.cpu_model ?? serverPassport?.processor ?? clientPassport?.processor,
    200
  );
  const cpuModel = resolveFriendlyCpuLabel(rawCpu, serverPassport, clientPassport).slice(0, 200);

  const physicalCores = asNonNegativeInt(
    summary.physical_cores ?? serverPassport?.physicalCores ?? clientPassport?.physicalCores,
    1024
  );

  const logicalCores = asNonNegativeInt(
    summary.logical_cores ??
      serverPassport?.logicalCores ??
      clientPassport?.logicalCores ??
      physicalCores,
    2048
  );

  const memoryMb = asNonNegativeInt(
    summary.memory_mb ?? serverPassport?.memoryMb ?? clientPassport?.memoryMb,
    67_108_864
  );

  const overallIndex =
    asNonNegativeNumber(summary.overall_index) ?? extractOverallIndexFromResults(validPayload);

  const tpc1cScore =
    summary.tpc1c_score === null
      ? null
      : (asNonNegativeNumber(summary.tpc1c_score) ?? extractTpc1cFromResults(validPayload));

  const runStatus = asTrimmedString(validPayload.СтатусПрогона, 64) || null;
  const measuredCount = probes.filter((p) => p.isAvailable).length;
  const bottleneckCount = probes.filter((p) => p.isBottleneck).length;
  const virtualization =
    asTrimmedString(serverPassport?.virtualization ?? clientPassport?.virtualization, 64) || null;
  const boardModel =
    asTrimmedString(serverPassport?.boardModel ?? clientPassport?.boardModel, 128) || null;
  const cpuMhzRaw = serverPassport?.cpuMaxMHz ?? clientPassport?.cpuMaxMHz ?? null;
  const cpuMhz =
    cpuMhzRaw !== null && cpuMhzRaw > 0 && cpuMhzRaw <= 20000 ? Math.round(cpuMhzRaw) : null;

  const card: Omit<BenchmarkRunCard, 'created_at'> = {
    id,
    author_id: authorId,
    note: noteRaw.length > 0 ? noteRaw : null,
    status: 'pending',
    rejection_reason: null,
    approved_at: null,
    approved_by: null,
    db_mode: dbMode,
    dbms,
    platform_version: platformVersion,
    profile,
    cpu_model: cpuModel,
    physical_cores: physicalCores,
    logical_cores: logicalCores,
    memory_mb: memoryMb,
    overall_index: overallIndex,
    tpc1c_score: tpc1cScore,
    chunk_count: 1,
    payload_bytes: payloadBytes,
    schema_version: 'BenchmarkRun/1',
    results_count: validPayload.Результаты.length,
    run_status: runStatus,
    measured_count: measuredCount,
    bottleneck_count: bottleneckCount,
    has_guest: guest.present,
    guest_deviations: guest.deviationCount,
    virtualization,
    board_model: boardModel,
    cpu_mhz: cpuMhz,
    payload_encoding: 'gzip+base64',
  };

  const analysis = buildRunAnalysisSummary(
    { ...card, created_at: new Date().toISOString() },
    validPayload,
    payloadBytes
  );

  return {
    ok: true,
    id,
    rawPayloadJson,
    payloadBytes,
    card,
    analysis,
  };
}

/**
 * Splits a UTF-8 JSON string into chunks guaranteed to fit under Firestore's 1 MiB limit.
 */
export function chunkPayloadString(jsonStr: string, maxChars = 650_000): string[] {
  if (jsonStr.length === 0) return ['{}'];
  const chunks: string[] = [];
  for (let i = 0; i < jsonStr.length; i += maxChars) {
    chunks.push(jsonStr.slice(i, i + maxChars));
  }
  return chunks;
}

export function reassemblePayloadChunks(
  chunks: Array<{ index: number; data: string }>
): string {
  return [...chunks]
    .sort((a, b) => a.index - b.index)
    .map((c) => c.data)
    .join('');
}

export function computeFacets(runs: BenchmarkRunCard[]): RunCatalogFacets {
  const dbModes = new Set<string>();
  const dbmsSet = new Set<string>();
  const profiles = new Set<string>();
  const platforms = new Set<string>();

  for (const r of runs) {
    if (r.db_mode) dbModes.add(r.db_mode);
    if (r.dbms) dbmsSet.add(r.dbms);
    if (r.profile) profiles.add(r.profile);
    if (r.platform_version && r.platform_version !== 'Не указана') {
      platforms.add(r.platform_version);
    }
  }

  return {
    db_modes: Array.from(dbModes).sort(),
    dbms_list: Array.from(dbmsSet).sort(),
    profiles: Array.from(profiles).sort(),
    platform_versions: Array.from(platforms).sort().reverse(),
  };
}

/**
 * Filters, sorts, and paginates benchmark run cards cleanly.
 */
export function filterAndSortRuns(
  allRuns: BenchmarkRunCard[],
  filters: RunQueryFilters
): { items: BenchmarkRunCard[]; total: number; limit: number; offset: number } {
  const searchLower = filters.search?.trim().toLowerCase() ?? '';
  const authorLower = filters.author_id?.trim().toLowerCase() ?? '';
  const platformLower = filters.platform_version?.trim().toLowerCase() ?? '';
  const minCores = typeof filters.min_cores === 'number' && Number.isFinite(filters.min_cores)
    ? filters.min_cores
    : 0;

  const filtered = allRuns.filter((run) => {
    if (filters.status && filters.status !== 'all' && run.status !== filters.status) {
      return false;
    }
    if (filters.db_mode && run.db_mode.toLowerCase() !== filters.db_mode.trim().toLowerCase()) {
      return false;
    }
    if (filters.dbms && run.dbms.toLowerCase() !== filters.dbms.trim().toLowerCase()) {
      return false;
    }
    if (filters.profile && run.profile.toLowerCase() !== filters.profile.trim().toLowerCase()) {
      return false;
    }
    if (authorLower && !run.author_id.toLowerCase().includes(authorLower)) {
      return false;
    }
    if (platformLower && !run.platform_version.toLowerCase().includes(platformLower)) {
      return false;
    }
    if (minCores > 0 && run.physical_cores < minCores) {
      return false;
    }
    if (searchLower) {
      const haystack = [
        run.cpu_model,
        run.note ?? '',
        run.author_id,
        run.dbms,
        run.platform_version,
        run.id,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchLower)) {
        return false;
      }
    }
    return true;
  });

  const sortBy = filters.sort_by ?? 'overall_index';
  const sortDir = filters.sort_dir ?? 'desc';
  const dirMult = sortDir === 'asc' ? 1 : -1;

  filtered.sort((a, b) => {
    let diff = 0;
    if (sortBy === 'overall_index') {
      diff = a.overall_index - b.overall_index;
    } else if (sortBy === 'tpc1c_score') {
      const aScore = a.tpc1c_score ?? -1;
      const bScore = b.tpc1c_score ?? -1;
      diff = aScore - bScore;
    } else if (sortBy === 'physical_cores') {
      diff = a.physical_cores - b.physical_cores;
    } else {
      diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    }
    if (diff === 0) {
      return a.id.localeCompare(b.id);
    }
    return diff * dirMult;
  });

  const limit = Math.min(Math.max(1, Math.trunc(filters.limit ?? 50)), 200);
  const offset = Math.max(0, Math.trunc(filters.offset ?? 0));
  const items = filtered.slice(offset, offset + limit);

  return {
    items,
    total: filtered.length,
    limit,
    offset,
  };
}

export function formatMemoryGb(memoryMb: number): string {
  if (!memoryMb || memoryMb <= 0) return '—';
  const gb = memoryMb / 1024;
  return gb >= 10 ? `${Math.round(gb)} ГБ` : `${gb.toFixed(1)} ГБ`;
}

export function formatUtcDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
