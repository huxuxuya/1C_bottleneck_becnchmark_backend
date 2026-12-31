import type {
  BenchmarkPayloadV1,
  BenchmarkResultItem,
  BenchmarkRunCard,
  BenchmarkRunEnvelope,
} from './types';

export interface ParsedSystemPassport {
  context?: string;
  source?: string;
  processor: string;
  physicalCores: number | null;
  logicalCores: number | null;
  sockets?: number | null;
  cpuMaxMHz?: number | null;
  virtualization?: string;
  boardModel?: string;
  memoryMb: number | null;
  platformVersion: string;
  platformType: string;
  osVersion: string;
  hostname: string;
  storage?: string;
}

export type ProbeGroupId =
  | 'key_ops'
  | 'transactions'
  | 'database'
  | 'cpu_bsl'
  | 'storage'
  | 'memory_session'
  | 'network_client'
  | 'other';

export interface ProbeGroupMeta {
  id: ProbeGroupId;
  label: string;
  order: number;
}

export const PROBE_GROUPS: Record<ProbeGroupId, ProbeGroupMeta> = {
  key_ops: { id: 'key_ops', label: 'Ключевые операции и интегральные', order: 1 },
  transactions: { id: 'transactions', label: 'Транзакции и фиксация (TX)', order: 2 },
  database: { id: 'database', label: 'База данных и запросы (DB)', order: 3 },
  cpu_bsl: { id: 'cpu_bsl', label: 'Процессор и код 1С (CPU / BSL)', order: 4 },
  storage: { id: 'storage', label: 'Диск и файловая подсистема', order: 5 },
  memory_session: { id: 'memory_session', label: 'Память, сеансы и сериализация', order: 6 },
  network_client: { id: 'network_client', label: 'Клиент-сервер, батчинг и сеть', order: 7 },
  other: { id: 'other', label: 'Прочие пробы', order: 8 },
};

export interface NormalizedProbe {
  code: string;
  name: string;
  group: ProbeGroupId;
  metricValue: number | null;
  unit: string;
  targetValue: number | null;
  indexValue: number | null;
  score: number | null;
  status: string;
  details: string;
  higherIsBetter: boolean;
  isAvailable: boolean;
  isBottleneck: boolean;
  isScored: boolean;
}

export interface GuestFinding {
  id: string;
  ruleCode: string;
  dataState: string;
  confidence: string;
  evidenceType: string;
  segment: string;
  operation: string;
  value: number | null;
  budget: number | null;
  unit: string;
  verdict: string;
  hypothesis: string;
  alternatives: string[];
  addressee: string;
  contradictions: string[];
  nextCondition: string;
}

export interface GuestPlanStep {
  id: string;
  ruleCode: string;
  checkCode: string;
  segment: string;
  operation: string;
  value: number | null;
  budget: number | null;
  unit: string;
  timeLimitSec: number | null;
  addressee: string;
  hypothesis: string;
  distinguishingHypotheses: string[];
  falsifyingObservation: string;
  condition: string;
}

export interface GuestPassportSummary {
  contractVersion: string;
  methodologyVersion: string;
  platformVersion: string;
  dbMode: string;
  dbmsType: string;
  dbmsPlacement: string;
  clientType: string;
  loadScale: number | null;
  runMode: string;
  executionNode: string;
  availableChecksCount: number | null;
  nativeApiServer: string | null;
  nativeApiClient: string | null;
  discrepancies: string[];
}

export interface GuestDiagnosticsSummary {
  present: boolean;
  contractVersion: string | null;
  passport: GuestPassportSummary | null;
  findings: GuestFinding[];
  omittedFindingsCount: number;
  deviationCount: number;
  planDecision: string | null;
  planReason: string | null;
  planComplete: boolean | null;
  planSteps: GuestPlanStep[];
  excludedBranchesCount: number;
  observationsCount: number;
  availableObservationsCount: number;
  stepsCount: number;
  controlsCount: number;
  comparisonReason: string | null;
  adaptationLimitations: string[];
}

export interface BenchmarkRunAnalysis {
  version: 'analysis/1';
  meta: BenchmarkRunCard;
  runStatus: string | null;
  friendlyCpu: string;
  serverPassport: ParsedSystemPassport | null;
  clientPassport: ParsedSystemPassport | null;
  probes: NormalizedProbe[];
  measuredCount: number;
  scoredCount: number;
  bottleneckCount: number;
  guest: GuestDiagnosticsSummary;
  payloadBytes: number;
}

export interface PassportComparisonRow {
  key: string;
  label: string;
  values: string[];
  hasDiff: boolean;
}

export interface ProbeComparisonCell {
  runId: string;
  probe: NormalizedProbe | null;
  /** Signed improvement percentage relative to baseline (> 0 means BETTER than baseline, < 0 means WORSE) */
  improvementPct: number | null;
  /** Ratio vs baseline (> 1 means faster/better) */
  speedupFactor: number | null;
  verdict: 'baseline' | 'better' | 'worse' | 'equal' | 'missing';
}

export interface ProbeComparisonRow {
  code: string;
  name: string;
  group: ProbeGroupId;
  unit: string;
  targetValue: number | null;
  higherIsBetter: boolean;
  anyScored: boolean;
  anyAvailable: boolean;
  anyBottleneck: boolean;
  maxAbsDeltaPct: number;
  cells: ProbeComparisonCell[];
}

export interface ComparisonMatrix {
  baselineId: string;
  runs: Array<{
    id: string;
    label: string;
    sublabel: string;
    meta: BenchmarkRunCard;
    runStatus: string | null;
    serverPassport: ParsedSystemPassport | null;
    clientPassport: ParsedSystemPassport | null;
    guest: GuestDiagnosticsSummary;
    totalProbesCount: number;
    measuredCount: number;
    scoredCount: number;
    bottleneckCount: number;
  }>;
  passportRows: PassportComparisonRow[];
  probeRows: ProbeComparisonRow[];
  spotlightRows: ProbeComparisonRow[];
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Parses a system passport field from ПаспортаСистем.Сервер / Клиент.
 * Handles both JSON-encoded strings (real 1C BenchmarkRun/1 format) and plain objects.
 */
export function parseSystemPassport(raw: unknown): ParsedSystemPassport | null {
  if (!raw) return null;

  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }

  if (!obj) return null;

  const processor =
    asStr(obj.processor ?? obj.Процессор ?? obj.CPU ?? obj.cpuModel) || '';
  const physicalCores = asNum(
    obj.physicalCores ?? obj.ФизическихЯдер ?? obj.ЯдерФизических
  );
  const logicalCores = asNum(
    obj.logicalCores ?? obj.ЛогическихЯдер ?? obj.ЯдерЛогических
  );
  const memoryMb = asNum(
    obj.memoryMB ?? obj.memoryMb ?? obj.ОперативнаяПамятьМБ ?? obj.ПамятьМБ
  );
  const platformVersion = asStr(obj.platformVersion ?? obj.ВерсияПлатформы);
  const platformType = asStr(obj.platformType ?? obj.ТипПлатформы);
  const osVersion = asStr(obj.osVersion ?? obj.ОС);
  const hostname = asStr(obj.hostname ?? obj.ИмяКомпьютера);
  const storage = asStr(obj.storage ?? obj.ДисковаяПодсистема);

  const sockets = asNum(obj.sockets ?? obj.Сокетов);
  const cpuMaxMHz = asNum(obj.cpuMaxMHz ?? obj.МаксЧастотаМГц);
  const virtualization = asStr(obj.virtualization ?? obj.Виртуализация);
  const boardModel = asStr(obj.boardModel ?? obj.МодельПлаты ?? obj.Модель);

  return {
    context: asStr(obj.context) || undefined,
    source: asStr(obj.source) || undefined,
    processor,
    physicalCores: physicalCores !== null && physicalCores > 0 ? Math.round(physicalCores) : null,
    logicalCores: logicalCores !== null && logicalCores > 0 ? Math.round(logicalCores) : null,
    sockets: sockets !== null && sockets > 0 ? Math.round(sockets) : null,
    cpuMaxMHz: cpuMaxMHz !== null && cpuMaxMHz > 0 ? Math.round(cpuMaxMHz) : null,
    virtualization: virtualization || undefined,
    boardModel: boardModel || undefined,
    memoryMb: memoryMb !== null && memoryMb > 0 ? Math.round(memoryMb) : null,
    platformVersion,
    platformType,
    osVersion,
    hostname,
    storage: storage || undefined,
  };
}

/**
 * Produces a human-friendly CPU label even when 1C runs under Rosetta (reporting "x86_64").
 */
export function resolveFriendlyCpuLabel(
  cpuModel: string,
  serverPassport: ParsedSystemPassport | null,
  clientPassport: ParsedSystemPassport | null
): string {
  const candidates = [
    serverPassport?.processor,
    clientPassport?.processor,
    cpuModel,
  ].filter((c): c is string => Boolean(c && c.trim() && c !== 'Не указан'));

  const specific = candidates.find((c) => c.toLowerCase() !== 'x86_64' && c.toLowerCase() !== 'arm64');
  if (specific) return specific;

  const os = serverPassport?.osVersion || clientPassport?.osVersion || '';
  if (os.includes('ARM64_T6000')) return 'Apple Silicon M1 Pro/Max (Rosetta x86_64)';
  if (os.includes('ARM64_T6020')) return 'Apple Silicon M2 Pro/Max (Rosetta x86_64)';
  if (os.includes('ARM64_T6030') || os.includes('ARM64_T6031')) return 'Apple Silicon M3 Pro/Max (Rosetta x86_64)';
  if (os.includes('ARM64_T81')) return 'Apple Silicon (Rosetta x86_64)';

  if (candidates[0]) {
    const plat = serverPassport?.platformType || clientPassport?.platformType;
    return plat ? `${candidates[0]} (${plat})` : candidates[0];
  }

  return cpuModel || 'Не указан';
}

const KEY_OP_CODES = new Set([
  'TPC_1C_EXPRESS',
  'TPC_1C',
  'TPC_B_TX',
  'DOC_POSTING',
  'REPORT_BALANCE',
  'BSL_ADAPTIVE_SPEED',
  'DB_POINT_QUERY',
  'DB_JOIN_SORT',
  'TX_BATCH_COMMIT',
  'TX_SPLIT_COMMIT',
  'DISK_TEMP_IO',
  'MEM_COLLECTION',
]);

export const SPOTLIGHT_PROBE_ORDER = [
  'TPC_1C_EXPRESS',
  'TPC_B_TX',
  'DOC_POSTING',
  'REPORT_BALANCE',
  'BSL_ADAPTIVE_SPEED',
  'DB_POINT_QUERY',
  'DB_JOIN_SORT',
  'TX_BATCH_COMMIT',
  'TX_SPLIT_COMMIT',
  'DISK_TEMP_IO',
  'MEM_COLLECTION',
  '078_BATCH',
  '027_RTT',
];

function classifyProbeGroup(code: string): ProbeGroupId {
  const upper = code.toUpperCase();
  if (
    upper.startsWith('TPC_') ||
    upper === 'DOC_POSTING' ||
    upper === 'REPORT_BALANCE' ||
    upper === 'BSL_ADAPTIVE_SPEED'
  ) {
    return 'key_ops';
  }
  if (upper.startsWith('TX_') || upper.startsWith('REGISTER_')) return 'transactions';
  if (upper.startsWith('DB_') || upper.startsWith('VIRTUAL_') || upper.startsWith('DATA_')) {
    return 'database';
  }
  if (upper.startsWith('CPU_') || upper.startsWith('VCPU_') || upper.startsWith('RPHOST_') || upper.startsWith('EXT_')) {
    return 'cpu_bsl';
  }
  if (upper.startsWith('DISK_') || upper.startsWith('FILE_')) return 'storage';
  if (
    upper.startsWith('MEM_') ||
    upper.startsWith('SESSION_') ||
    upper.startsWith('VALUE_') ||
    upper.startsWith('PROCESS_')
  ) {
    return 'memory_session';
  }
  if (
    upper.startsWith('NET_') ||
    upper.startsWith('027_') ||
    upper.startsWith('078_') ||
    upper.startsWith('CLIENT_') ||
    upper.startsWith('WEB_') ||
    upper.startsWith('FORM_') ||
    upper.startsWith('UI_') ||
    upper.startsWith('TERMINAL_') ||
    upper.startsWith('RESPONSE_')
  ) {
    return 'network_client';
  }
  return 'other';
}

/**
 * Determines whether higher numeric values of ЗначениеМетрики indicate better performance.
 */
export function detectHigherIsBetter(code: string, unit: string): boolean {
  const u = unit.toLowerCase();
  const c = code.toUpperCase();

  if (
    u.includes('балл') ||
    u.includes('tpc') ||
    u.includes('миб/с') ||
    u.includes('мб/с') ||
    u.includes('iops') ||
    u.includes('оп/с') ||
    u.includes('раз') ||
    u.includes('транз/с') ||
    u.includes('итер/с') ||
    c.includes('SPEEDUP') ||
    c.includes('IOPS') ||
    c === 'TPC_1C_EXPRESS'
  ) {
    return true;
  }

  // Latency / duration units: lower is better
  if (
    u.startsWith('мс') ||
    u.includes('мс/') ||
    u.startsWith('нс') ||
    u.includes('нс/') ||
    u.includes('мкс') ||
    u === 'с' ||
    u.includes('сек')
  ) {
    return false;
  }

  // Default: if no latency unit, treat higher score as better
  return true;
}

export function normalizeProbe(item: BenchmarkResultItem, idx: number): NormalizedProbe {
  const code = asStr(item.КодПробы ?? item.Код ?? item.Имя) || `PROBE_${idx + 1}`;
  const name = asStr(item.НаименованиеПробы ?? item.Тест ?? item.Имя) || code;
  const unit = asStr(item.ЕдиницаИзмерения ?? item.Единица);
  const status = asStr(item.Статус) || 'Измерено';
  const details = asStr(item.Детали);

  const rawMetric = asNum(item.ЗначениеМетрики ?? item.Значение ?? item.ДлительностьМс);
  const targetValue = asNum(item.ЦелевоеЗначение);
  const indexValue = asNum(item.Индекс);
  const score = asNum(item.Баллы ?? item.Индекс);

  const lowerStatus = status.toLowerCase();
  const isAvailable = !lowerStatus.startsWith('недоступно');
  const isBottleneck =
    lowerStatus.includes('узкое') ||
    lowerStatus.includes('отклонен') ||
    lowerStatus.includes('крит');
  const isScored =
    isAvailable &&
    ((score !== null && score > 0) || (indexValue !== null && indexValue > 0) || KEY_OP_CODES.has(code.toUpperCase()));

  const higherIsBetter = detectHigherIsBetter(code, unit);

  return {
    code,
    name,
    group: classifyProbeGroup(code),
    metricValue: isAvailable ? rawMetric : null,
    unit,
    targetValue: targetValue !== null && targetValue > 0 ? targetValue : null,
    indexValue: indexValue !== null && indexValue > 0 ? Math.round(indexValue * 10) / 10 : null,
    score: score !== null && score > 0 ? Math.round(score * 10) / 10 : null,
    status,
    details,
    higherIsBetter,
    isAvailable,
    isBottleneck,
    isScored,
  };
}

export function normalizePayloadProbes(payload: BenchmarkPayloadV1): NormalizedProbe[] {
  if (!Array.isArray(payload.Результаты)) return [];
  return payload.Результаты.map((item, idx) => normalizeProbe(item, idx));
}

export function extractGuestDiagnostics(payload: BenchmarkPayloadV1): GuestDiagnosticsSummary {
  const dg = payload.ДиагностикаГостя;
  if (!dg || typeof dg !== 'object') {
    return {
      present: false,
      contractVersion: null,
      passport: null,
      findings: [],
      omittedFindingsCount: 0,
      deviationCount: 0,
      planDecision: null,
      planReason: null,
      planComplete: null,
      planSteps: [],
      excludedBranchesCount: 0,
      observationsCount: 0,
      availableObservationsCount: 0,
      stepsCount: 0,
      controlsCount: 0,
      comparisonReason: null,
      adaptationLimitations: [],
    };
  }

  const rawPassport = dg.Паспорт as Record<string, unknown> | undefined;
  let passport: GuestPassportSummary | null = null;
  if (rawPassport && typeof rawPassport === 'object') {
    const avail = rawPassport.Доступность as Record<string, Record<string, unknown>> | undefined;
    passport = {
      contractVersion: asStr(rawPassport.ВерсияКонтракта),
      methodologyVersion: asStr(rawPassport.ВерсияМетодики),
      platformVersion: asStr(rawPassport.ВерсияПлатформы),
      dbMode: asStr(rawPassport.РежимИБ),
      dbmsType: asStr(rawPassport.ТипСУБД),
      dbmsPlacement: asStr(rawPassport.РазмещениеСУБД),
      clientType: asStr(rawPassport.ТипКлиента),
      loadScale: asNum(rawPassport.МасштабНагрузки),
      runMode: asStr(rawPassport.РежимПрогона),
      executionNode: asStr(rawPassport.УзелИсполнения),
      availableChecksCount: asNum(rawPassport.КоличествоДоступныхПроверок),
      nativeApiServer: asStr(avail?.NativeAPIСервер?.Состояние) || null,
      nativeApiClient: asStr(avail?.NativeAPIКлиент?.Состояние) || null,
      discrepancies: Array.isArray(rawPassport.РасхожденияПаспортов)
        ? rawPassport.РасхожденияПаспортов.map(String)
        : [],
    };
  }

  const rawFindings = Array.isArray(dg.Выводы) ? (dg.Выводы as Array<Record<string, unknown>>) : [];
  let omittedFindingsCount = 0;
  const findings: GuestFinding[] = rawFindings
    .filter((w) => {
      const state = asStr(w.СостояниеДанных).toLowerCase();
      const omit = state === '' || state === 'недоступно' || state === 'отсутствующие';
      if (omit) omittedFindingsCount++;
      return !omit;
    })
    .map((w, idx) => ({
      id: asStr(w.Идентификатор) || `finding-${idx}`,
      ruleCode: asStr(w.КодПравила),
      dataState: asStr(w.СостояниеДанных),
      confidence: asStr(w.УверенностьЛокализации),
      evidenceType: asStr(w.ТипСвидетельства),
      segment: asStr(w.ИзмеренныйУчасток),
      operation: asStr(w.Операция),
      value: asNum(w.Значение),
      budget: asNum(w.Бюджет),
      unit: asStr(w.Единица),
      verdict: asStr(w.Вердикт),
      hypothesis: asStr(w.Гипотеза),
      alternatives: Array.isArray(w.Альтернативы) ? w.Альтернативы.map(String) : [],
      addressee: asStr(w.Адресат),
      contradictions: Array.isArray(w.Противоречия) ? w.Противоречия.map(String) : [],
      nextCondition: asStr(w.УсловиеПроведения),
    }))
    .sort((a, b) => {
      const rank = (s: string) =>
        s === 'Отклонение'
          ? 0
          : s === 'Штатные' || s === 'Норма'
            ? 1
            : s === 'Без бюджета'
              ? 2
              : s === 'Контекстные'
                ? 3
                : 4;
      return rank(a.dataState) - rank(b.dataState);
    });

  const deviationCount = findings.filter((f) => f.dataState === 'Отклонение').length;

  const rawPlan = dg.ПланДиагностики as Record<string, unknown> | undefined;
  const rawSteps = Array.isArray(rawPlan?.Шаги)
    ? (rawPlan.Шаги as Array<Record<string, unknown>>)
    : [];

  const planSteps: GuestPlanStep[] = rawSteps.map((s, idx) => ({
    id: asStr(s.ИдентификаторШага) || `step-${idx}`,
    ruleCode: asStr(s.КодПравила),
    checkCode: asStr(s.КодДоступнойПроверки || s.КодПроверкиВыводаИсходный),
    segment: asStr(s.ИзмеренныйУчасток),
    operation: asStr(s.Операция),
    value: asNum(s.Значение),
    budget: asNum(s.Бюджет),
    unit: asStr(s.Единица),
    timeLimitSec: asNum(s.ПредельноеВремяСекунд),
    addressee: asStr(s.Адресат),
    hypothesis: asStr(s.ГипотезаИсходная),
    distinguishingHypotheses: Array.isArray(s.ГипотезыРазличаемые)
      ? s.ГипотезыРазличаемые.map(String)
      : [],
    falsifyingObservation: asStr(s.ОпровергающееНаблюдение),
    condition: asStr(s.УсловиеПроведения),
  }));

  const excludedBranchesCount = Array.isArray(rawPlan?.НеВключённыеВетки)
    ? rawPlan.НеВключённыеВетки.length
    : 0;

  const rawObs = Array.isArray(dg.Наблюдения) ? (dg.Наблюдения as Array<Record<string, unknown>>) : [];
  const observationsCount = rawObs.length;
  const availableObservationsCount = rawObs.filter((o) => {
    const st = asStr(o.Статус).toLowerCase();
    return st !== '' && !st.startsWith('недоступно');
  }).length;

  const stepsCount = Array.isArray(dg.Ступени) ? dg.Ступени.length : 0;
  const controlsCount = Array.isArray(dg.Контроли) ? dg.Контроли.length : 0;

  const rawComp = dg.Сравнение as Record<string, unknown> | undefined;
  const comparisonReason = asStr(rawComp?.Причина) || null;

  const adaptationLimitations = Array.isArray(dg.ОграниченияАдаптации)
    ? dg.ОграниченияАдаптации.map(String)
    : [];

  return {
    present: Boolean(passport || findings.length > 0 || planSteps.length > 0 || adaptationLimitations.length > 0),
    contractVersion: asStr(dg.ВерсияКонтракта) || passport?.contractVersion || null,
    passport,
    findings,
    omittedFindingsCount,
    deviationCount,
    planDecision: asStr(rawPlan?.Решение) || null,
    planReason: asStr(rawPlan?.Причина) || null,
    planComplete: typeof rawPlan?.ПланПолный === 'boolean' ? rawPlan.ПланПолный : null,
    planSteps,
    excludedBranchesCount,
    observationsCount,
    availableObservationsCount,
    stepsCount,
    controlsCount,
    comparisonReason,
    adaptationLimitations,
  };
}

/**
 * Builds a compact ~25-45 KB precomputed analysis object for fast comparison and detail inspection.
 */
export function buildRunAnalysisSummary(
  meta: BenchmarkRunCard,
  payload: BenchmarkPayloadV1,
  payloadBytes?: number
): BenchmarkRunAnalysis {
  const serverPassport = parseSystemPassport(payload.ПаспортаСистем?.Сервер);
  const clientPassport = parseSystemPassport(payload.ПаспортаСистем?.Клиент);
  const friendlyCpu = resolveFriendlyCpuLabel(meta.cpu_model, serverPassport, clientPassport);
  const probes = normalizePayloadProbes(payload);
  const guest = extractGuestDiagnostics(payload);
  const measuredCount = probes.filter((p) => p.isAvailable).length;
  const scoredCount = probes.filter((p) => p.isScored).length;
  const bottleneckCount = probes.filter((p) => p.isBottleneck).length;
  const runStatus = asStr(payload.СтатусПрогона) || meta.run_status || null;

  return {
    version: 'analysis/1',
    meta: {
      ...meta,
      run_status: runStatus,
      measured_count: measuredCount,
      bottleneck_count: bottleneckCount,
      has_guest: guest.present,
      guest_deviations: guest.deviationCount,
      virtualization: serverPassport?.virtualization ?? clientPassport?.virtualization ?? meta.virtualization ?? null,
      board_model: serverPassport?.boardModel ?? clientPassport?.boardModel ?? meta.board_model ?? null,
      cpu_mhz: serverPassport?.cpuMaxMHz ?? clientPassport?.cpuMaxMHz ?? meta.cpu_mhz ?? null,
    },
    runStatus,
    friendlyCpu,
    serverPassport,
    clientPassport,
    probes,
    measuredCount,
    scoredCount,
    bottleneckCount,
    guest,
    payloadBytes: payloadBytes ?? meta.payload_bytes ?? 0,
  };
}

/**
 * Computes signed improvement percentage where positive = target is BETTER than baseline.
 */
export function computeMetricDelta(
  baselineVal: number | null,
  targetVal: number | null,
  higherIsBetter: boolean
): { improvementPct: number | null; speedupFactor: number | null; verdict: 'better' | 'worse' | 'equal' | 'missing' } {
  if (baselineVal === null || targetVal === null || baselineVal <= 0 || targetVal <= 0) {
    return { improvementPct: null, speedupFactor: null, verdict: 'missing' };
  }

  let improvementPct: number;
  let speedupFactor: number;

  if (higherIsBetter) {
    // Higher is better: target 120 vs baseline 100 -> +20% better, 1.2x
    improvementPct = ((targetVal - baselineVal) / baselineVal) * 100;
    speedupFactor = targetVal / baselineVal;
  } else {
    // Lower is better (ms / ns): target 50ms vs baseline 100ms -> +50% faster (saved 50% time), 2.0x faster
    // target 150ms vs baseline 100ms -> -50% slower
    improvementPct = ((baselineVal - targetVal) / baselineVal) * 100;
    speedupFactor = baselineVal / targetVal;
  }

  const roundedPct = Math.round(improvementPct * 10) / 10;
  const roundedFactor = Math.round(speedupFactor * 100) / 100;

  if (Math.abs(roundedPct) < 2) {
    return { improvementPct: roundedPct, speedupFactor: roundedFactor, verdict: 'equal' };
  }
  return {
    improvementPct: roundedPct,
    speedupFactor: roundedFactor,
    verdict: roundedPct > 0 ? 'better' : 'worse',
  };
}

function isRunAnalysis(
  item: BenchmarkRunAnalysis | BenchmarkRunEnvelope
): item is BenchmarkRunAnalysis {
  return 'version' in item && item.version === 'analysis/1' && Array.isArray(item.probes);
}

/**
 * Aligns 2–4 benchmark runs (from compact BenchmarkRunAnalysis or full BenchmarkRunEnvelope)
 * into a structured side-by-side comparison matrix.
 */
export function buildComparisonMatrix(
  items: Array<BenchmarkRunAnalysis | BenchmarkRunEnvelope>,
  baselineId: string
): ComparisonMatrix {
  const analyses: BenchmarkRunAnalysis[] = items.map((item) =>
    isRunAnalysis(item)
      ? item
      : buildRunAnalysisSummary(item.meta, item.payload, item.payload_bytes)
  );

  const effectiveBaseline =
    analyses.some((a) => a.meta.id === baselineId) ? baselineId : (analyses[0]?.meta.id ?? '');

  const parsedRuns = analyses.map((analysis) => {
    const probeMap = new Map<string, NormalizedProbe>();
    for (const p of analysis.probes) {
      probeMap.set(p.code, p);
    }

    return {
      id: analysis.meta.id,
      label: analysis.friendlyCpu,
      sublabel: `${analysis.meta.author_id} · ${analysis.meta.platform_version}`,
      meta: analysis.meta,
      runStatus: analysis.runStatus,
      serverPassport: analysis.serverPassport,
      clientPassport: analysis.clientPassport,
      guest: analysis.guest,
      probes: analysis.probes,
      probeMap,
      totalProbesCount: analysis.probes.length,
      measuredCount: analysis.measuredCount,
      scoredCount: analysis.scoredCount,
      bottleneckCount: analysis.bottleneckCount,
    };
  });

  // Build passport diff rows
  const passportExtractors: Array<{ key: string; label: string; get: (r: (typeof parsedRuns)[number]) => string }> = [
    { key: 'cpu', label: 'Процессор', get: (r) => r.label },
    {
      key: 'cores',
      label: 'Ядра (физ / лог)',
      get: (r) => {
        const p = r.serverPassport?.physicalCores ?? r.clientPassport?.physicalCores ?? r.meta.physical_cores;
        const l = r.serverPassport?.logicalCores ?? r.clientPassport?.logicalCores ?? r.meta.logical_cores;
        const mhz = r.serverPassport?.cpuMaxMHz ?? r.meta.cpu_mhz;
        if (p <= 0) return '—';
        return mhz ? `${p} / ${l || p} (${mhz} МГц)` : `${p} / ${l || p}`;
      },
    },
    {
      key: 'ram',
      label: 'Память ОЗУ',
      get: (r) => {
        const mb = r.serverPassport?.memoryMb ?? r.clientPassport?.memoryMb ?? r.meta.memory_mb;
        if (!mb || mb <= 0) return '—';
        const gb = mb / 1024;
        return gb >= 10 ? `${Math.round(gb)} ГБ` : `${gb.toFixed(1)} ГБ`;
      },
    },
    {
      key: 'host',
      label: 'Среда / Модель',
      get: (r) => {
        const virt = r.serverPassport?.virtualization ?? r.meta.virtualization;
        const board = r.serverPassport?.boardModel ?? r.meta.board_model;
        return [virt, board].filter(Boolean).join(' · ') || '—';
      },
    },
    {
      key: 'platform',
      label: 'Платформа 1С',
      get: (r) =>
        r.guest.passport?.platformVersion ||
        r.serverPassport?.platformVersion ||
        r.clientPassport?.platformVersion ||
        r.meta.platform_version ||
        '—',
    },
    {
      key: 'db_mode',
      label: 'Режим ИБ / СУБД',
      get: (r) => {
        const mode = r.guest.passport?.dbMode || r.meta.db_mode;
        const rawDbms = r.meta.dbms;
        const dbms =
          rawDbms.toLowerCase().includes('не определён') && mode.toLowerCase().includes('файл')
            ? '1CD (файловая)'
            : rawDbms;
        return `${mode} · ${dbms}`;
      },
    },
    {
      key: 'profile',
      label: 'Профиль / Масштаб',
      get: (r) => {
        const scale = r.guest.passport?.loadScale;
        return scale ? `${r.meta.profile} (масштаб ${scale})` : r.meta.profile;
      },
    },
    {
      key: 'coverage',
      label: 'Покрытие проб',
      get: (r) => {
        const base = `${r.measuredCount} из ${r.totalProbesCount}`;
        return r.runStatus ? `${base} · ${r.runStatus}` : base;
      },
    },
    {
      key: 'os',
      label: 'ОС / Платформа ОС',
      get: (r) => {
        const p = r.serverPassport ?? r.clientPassport;
        if (!p) return '—';
        const shortOs = p.osVersion ? p.osVersion.split(' ').slice(0, 3).join(' ') : '';
        return [p.platformType, shortOs].filter(Boolean).join(' · ') || '—';
      },
    },
    {
      key: 'guest_checks',
      label: 'Диагностика гостя',
      get: (r) => {
        if (!r.guest.present) return 'Не передана';
        const checks = r.guest.passport?.availableChecksCount;
        const devs = r.guest.deviationCount;
        return `${r.guest.contractVersion || 'guest/1'}${checks ? ` · ${checks} пров.` : ''} · откл.: ${devs}`;
      },
    },
  ];

  const passportRows: PassportComparisonRow[] = passportExtractors.map((ext) => {
    const values = parsedRuns.map(ext.get);
    const unique = new Set(values.map((v) => v.trim().toLowerCase()));
    return {
      key: ext.key,
      label: ext.label,
      values,
      hasDiff: unique.size > 1,
    };
  });

  // Collect union of all probe codes preserving order
  const probeCatalog = new Map<
    string,
    { name: string; group: ProbeGroupId; unit: string; targetValue: number | null; higherIsBetter: boolean }
  >();

  for (const run of parsedRuns) {
    for (const p of run.probes) {
      const existing = probeCatalog.get(p.code);
      if (!existing) {
        probeCatalog.set(p.code, {
          name: p.name,
          group: p.group,
          unit: p.unit,
          targetValue: p.targetValue,
          higherIsBetter: p.higherIsBetter,
        });
      } else {
        if (!existing.unit && p.unit) existing.unit = p.unit;
        if (existing.targetValue === null && p.targetValue !== null) existing.targetValue = p.targetValue;
      }
    }
  }

  const baselineRun = parsedRuns.find((r) => r.id === effectiveBaseline) ?? parsedRuns[0];

  const probeRows: ProbeComparisonRow[] = [];
  for (const [code, meta] of probeCatalog.entries()) {
    const baseProbe = baselineRun?.probeMap.get(code) ?? null;
    const baseValue = baseProbe?.metricValue ?? baseProbe?.score ?? null;

    let anyScored = false;
    let anyAvailable = false;
    let anyBottleneck = false;
    let maxAbsDeltaPct = 0;

    const cells: ProbeComparisonCell[] = parsedRuns.map((run) => {
      const probe = run.probeMap.get(code) ?? null;
      if (probe?.isScored) anyScored = true;
      if (probe?.isAvailable) anyAvailable = true;
      if (probe?.isBottleneck) anyBottleneck = true;

      if (run.id === effectiveBaseline) {
        return {
          runId: run.id,
          probe,
          improvementPct: 0,
          speedupFactor: 1,
          verdict: probe && probe.isAvailable ? 'baseline' : 'missing',
        };
      }

      const targetVal = probe?.metricValue ?? probe?.score ?? null;
      const delta = computeMetricDelta(baseValue, targetVal, meta.higherIsBetter);
      if (delta.improvementPct !== null) {
        maxAbsDeltaPct = Math.max(maxAbsDeltaPct, Math.abs(delta.improvementPct));
      }

      return {
        runId: run.id,
        probe,
        improvementPct: delta.improvementPct,
        speedupFactor: delta.speedupFactor,
        verdict: delta.verdict,
      };
    });

    probeRows.push({
      code,
      name: meta.name,
      group: meta.group,
      unit: meta.unit,
      targetValue: meta.targetValue,
      higherIsBetter: meta.higherIsBetter,
      anyScored,
      anyAvailable,
      anyBottleneck,
      maxAbsDeltaPct,
      cells,
    });
  }

  // Sort rows by group order, scored first, then spotlight order, then code
  probeRows.sort((a, b) => {
    const gDiff = PROBE_GROUPS[a.group].order - PROBE_GROUPS[b.group].order;
    if (gDiff !== 0) return gDiff;
    if (a.anyScored !== b.anyScored) return a.anyScored ? -1 : 1;
    const sA = SPOTLIGHT_PROBE_ORDER.indexOf(a.code);
    const sB = SPOTLIGHT_PROBE_ORDER.indexOf(b.code);
    if (sA !== -1 || sB !== -1) {
      return (sA === -1 ? 999 : sA) - (sB === -1 ? 999 : sB);
    }
    return a.name.localeCompare(b.name, 'ru');
  });

  // Spotlight rows for visual subsystem bars
  const spotlightRows = SPOTLIGHT_PROBE_ORDER.map((code) =>
    probeRows.find((r) => r.code === code && r.anyAvailable)
  ).filter((r): r is ProbeComparisonRow => Boolean(r));

  return {
    baselineId: effectiveBaseline,
    runs: parsedRuns.map(({ probes: _p, probeMap: _m, ...rest }) => rest),
    passportRows,
    probeRows,
    spotlightRows,
  };
}

export function formatMetricValue(value: number | null, unit?: string): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  let formatted: string;
  if (abs >= 1000) {
    formatted = Math.round(value).toLocaleString('ru-RU');
  } else if (abs >= 100) {
    formatted = (Math.round(value * 10) / 10).toLocaleString('ru-RU');
  } else {
    formatted = (Math.round(value * 100) / 100).toLocaleString('ru-RU');
  }
  return unit ? `${formatted} ${unit}` : formatted;
}
