import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  GitCompareArrows,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadRunJson, fetchRunAnalysis, fetchRunRawJson } from '../api/client';
import { formatMemoryGb, formatUtcDate } from '../shared/benchmarkParser';
import {
  formatMetricValue,
  PROBE_GROUPS,
  type BenchmarkRunAnalysis,
  type NormalizedProbe,
  type ProbeGroupId,
} from '../shared/probeAnalytics';
import type { BenchmarkRunCard } from '../shared/types';

interface RunDetailModalProps {
  run: BenchmarkRunCard | null;
  idToken: string | null;
  canModerate: boolean;
  isCompared?: boolean;
  compareFull?: boolean;
  onToggleCompare?: (id: string) => void;
  onClose: () => void;
  onApprove?: (id: string) => Promise<void>;
  onReject?: (id: string, reason: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

type DrawerTab = 'probes' | 'guest' | 'json';
type ProbeFilter = 'scored' | 'bottlenecks' | 'measured' | 'all';

function statusLabel(status: BenchmarkRunCard['status']): { text: string; className: string } {
  if (status === 'approved') return { text: 'Одобрен', className: 'text-emerald-700' };
  if (status === 'rejected') return { text: 'Отклонён', className: 'text-red-700' };
  return { text: 'На модерации', className: 'text-amber-700' };
}

function probeStatusClass(probe: NormalizedProbe): string {
  if (probe.isBottleneck) return 'text-red-700 font-semibold';
  if (!probe.isAvailable) return 'text-slate-400';
  const low = probe.status.toLowerCase();
  if (low === 'ок' || low === 'успешно' || low === 'измерено') return 'text-emerald-700 font-medium';
  return 'text-slate-600';
}

function findingStateClass(state: string): string {
  if (state === 'Отклонение') return 'text-red-700 font-semibold';
  if (state === 'Норма' || state === 'Штатные') return 'text-emerald-700 font-semibold';
  return 'text-slate-600 font-medium';
}

function cleanDbmsLabel(dbms: string, dbMode: string): string {
  if (dbms.toLowerCase().includes('не определён') && dbMode.toLowerCase().includes('файл')) {
    return '1CD (файловая)';
  }
  return dbms;
}

function formatBytesKb(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
  return `${Math.round(bytes / 1024)} КБ`;
}

export function RunDetailModal({
  run,
  idToken,
  canModerate,
  isCompared = false,
  compareFull = false,
  onToggleCompare,
  onClose,
  onApprove,
  onReject,
  onDelete,
}: RunDetailModalProps) {
  const [analysis, setAnalysis] = useState<BenchmarkRunAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Lazy-loaded raw JSON for Tab 3
  const [rawJsonText, setRawJsonText] = useState<string | null>(null);
  const [rawJsonLoading, setRawJsonLoading] = useState(false);
  const [rawJsonError, setRawJsonError] = useState<string | null>(null);
  const rawJsonLoadedIdRef = useRef<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionBusy, setActionBusy] = useState<'approve' | 'reject' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [drawerTab, setDrawerTab] = useState<DrawerTab>('probes');
  const [probeFilter, setProbeFilter] = useState<ProbeFilter>('scored');
  const [expandedProbes, setExpandedProbes] = useState<Record<string, boolean>>({});
  const [showLimitations, setShowLimitations] = useState(false);

  // Fast-load compact analysis/v1 (~30 KB)
  useEffect(() => {
    if (!run) {
      setAnalysis(null);
      setRawJsonText(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRawJsonText(null);
    setRawJsonError(null);
    setRawJsonLoading(false);
    rawJsonLoadedIdRef.current = null;
    setActionError(null);
    setConfirmDelete(false);
    setDrawerTab('probes');
    setProbeFilter('scored');
    setExpandedProbes({});
    setShowLimitations(false);
    setRejectionReason(run.rejection_reason ?? '');

    fetchRunAnalysis(run.id, idToken)
      .then((data) => {
        if (!cancelled) setAnalysis(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить аналитику замера.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [run, idToken]);

  // Lazy-load full raw JSON only when user selects the "Исходный JSON" tab
  useEffect(() => {
    if (!run || drawerTab !== 'json') return;
    if (rawJsonLoadedIdRef.current === run.id) return;

    let cancelled = false;
    setRawJsonLoading(true);
    setRawJsonError(null);

    fetchRunRawJson(run.id, idToken)
      .then((text) => {
        if (cancelled) return;
        rawJsonLoadedIdRef.current = run.id;
        // Pretty-print smaller JSONs; keep multi-MB payloads compact to avoid UI lag
        if (text.length <= 350_000) {
          try {
            setRawJsonText(JSON.stringify(JSON.parse(text), null, 2));
            return;
          } catch {
            // fallback to raw text
          }
        }
        setRawJsonText(text);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRawJsonError(err instanceof Error ? err.message : 'Не удалось загрузить исходный JSON.');
        }
      })
      .finally(() => {
        if (!cancelled) setRawJsonLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [run, idToken, drawerTab]);

  useEffect(() => {
    if (!run) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [run, onClose]);

  const meta = analysis?.meta ?? run;
  const probes = analysis?.probes ?? [];
  const bottlenecks = useMemo(() => probes.filter((p) => p.isBottleneck), [probes]);

  const filteredProbeGroups = useMemo(() => {
    const filtered = probes.filter((p) => {
      if (probeFilter === 'scored') return p.isScored;
      if (probeFilter === 'bottlenecks') return p.isBottleneck;
      if (probeFilter === 'measured') return p.isAvailable;
      return true;
    });

    const byGroup = new Map<ProbeGroupId, NormalizedProbe[]>();
    for (const p of filtered) {
      const list = byGroup.get(p.group) ?? [];
      list.push(p);
      byGroup.set(p.group, list);
    }

    return Array.from(byGroup.entries())
      .map(([groupId, items]) => ({
        group: PROBE_GROUPS[groupId],
        items,
      }))
      .sort((a, b) => a.group.order - b.group.order);
  }, [probes, probeFilter]);

  if (!run || !meta) return null;

  const currentRunId = meta.id;
  const statusInfo = statusLabel(meta.status);
  const serverPassport = analysis?.serverPassport ?? null;
  const clientPassport = analysis?.clientPassport ?? null;
  const activePassport = serverPassport ?? clientPassport;
  const guest = analysis?.guest ?? null;
  const guestDeviations = guest ? guest.findings.filter((f) => f.dataState === 'Отклонение') : [];

  const effectivePhysical =
    serverPassport?.physicalCores ?? clientPassport?.physicalCores ?? meta.physical_cores;
  const effectiveLogical =
    serverPassport?.logicalCores ?? clientPassport?.logicalCores ?? meta.logical_cores;
  const effectiveMemMb =
    serverPassport?.memoryMb ?? clientPassport?.memoryMb ?? meta.memory_mb;
  const effectiveVirt =
    serverPassport?.virtualization ?? clientPassport?.virtualization ?? meta.virtualization;
  const effectiveBoard =
    serverPassport?.boardModel ?? clientPassport?.boardModel ?? meta.board_model;
  const effectiveMhz =
    serverPassport?.cpuMaxMHz ?? clientPassport?.cpuMaxMHz ?? meta.cpu_mhz;

  const jsonPreviewText =
    rawJsonText && rawJsonText.length > 120_000
      ? `${rawJsonText.slice(0, 120_000)}\n\n… [показаны первые 120 КБ из ${formatBytesKb(
          rawJsonText.length
        )} — используйте «Копировать» или «Скачать JSON» для полного файла]`
      : rawJsonText;

  function toggleProbeRow(code: string) {
    setExpandedProbes((prev) => ({ ...prev, [code]: !prev[code] }));
  }

  async function handleCopyJson() {
    if (!rawJsonText) return;
    try {
      await navigator.clipboard.writeText(rawJsonText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionError('Не удалось скопировать JSON в буфер обмена.');
    }
  }

  async function handleDownload() {
    try {
      await downloadRunJson(currentRunId, idToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось скачать JSON.');
    }
  }

  async function handleApproveClick() {
    if (!onApprove) return;
    setActionBusy('approve');
    setActionError(null);
    try {
      await onApprove(currentRunId);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ошибка при одобрении.');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleRejectClick() {
    if (!onReject) return;
    setActionBusy('reject');
    setActionError(null);
    try {
      await onReject(currentRunId, rejectionReason);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ошибка при отклонении.');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDeleteClick() {
    if (!onDelete) return;
    setActionBusy('delete');
    setActionError(null);
    try {
      await onDelete(currentRunId);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ошибка при удалении замера.');
    } finally {
      setActionBusy(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-detail-title"
      className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-4xl h-full flex flex-col border-l border-slate-200 overflow-hidden">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="run-detail-title" className="text-lg font-bold text-slate-900 truncate">
              {analysis?.friendlyCpu || meta.cpu_model}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className={`font-semibold ${statusInfo.className}`}>{statusInfo.text}</span>
              {analysis?.runStatus && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600">{analysis.runStatus}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono">{meta.id}</span>
              <span aria-hidden="true">·</span>
              <span>{meta.author_id}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatUtcDate(meta.created_at)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onToggleCompare && meta.status === 'approved' && (
              <button
                type="button"
                disabled={!isCompared && compareFull}
                onClick={() => onToggleCompare(currentRunId)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap disabled:opacity-50 ${
                  isCompared
                    ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-blue-600 hover:text-blue-700'
                }`}
              >
                <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isCompared ? 'В сравнении' : 'К сравнению'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              aria-label="Скачать JSON замера"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">JSON</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть карточку замера"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Key Performance Indices */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="text-xs text-slate-500">Общий индекс</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {meta.overall_index.toLocaleString('ru-RU')}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">TPC-1C</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {meta.tpc1c_score !== null ? meta.tpc1c_score.toFixed(1) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Измерено проб</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {analysis ? `${analysis.measuredCount} / ${probes.length}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Узкие места / Отклонения</div>
              <div
                className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
                  bottlenecks.length > 0 || (guest?.deviationCount ?? 0) > 0
                    ? 'text-red-700'
                    : 'text-emerald-700'
                }`}
              >
                {analysis
                  ? `${bottlenecks.length}${guest?.present ? ` · ${guest.deviationCount} гость` : ''}`
                  : '—'}
              </div>
            </div>
          </div>

          {/* Note & Moderation Metadata */}
          {(meta.note || meta.rejection_reason || meta.approved_by) && (
            <div className="space-y-2 pb-5 border-b border-slate-200 text-sm">
              {meta.note && (
                <div>
                  <span className="text-xs font-medium text-slate-500 block">Описание стенда</span>
                  <p className="mt-0.5 text-slate-800">{meta.note}</p>
                </div>
              )}
              {meta.rejection_reason && (
                <div>
                  <span className="text-xs font-medium text-red-700 block">Причина отклонения</span>
                  <p className="mt-0.5 text-red-800">{meta.rejection_reason}</p>
                </div>
              )}
              {meta.approved_by && (
                <div className="text-xs text-slate-500">
                  Модератор: <span className="text-slate-700">{meta.approved_by}</span>
                  {meta.approved_at ? ` · ${formatUtcDate(meta.approved_at)}` : ''}
                </div>
              )}
            </div>
          )}

          {/* Stand Configuration & Parsed Passports */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Паспорт стенда и окружение 1С
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Режим ИБ / СУБД</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {guest?.passport?.dbMode || meta.db_mode} ·{' '}
                  {cleanDbmsLabel(meta.dbms, meta.db_mode)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Платформа 1С</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {guest?.passport?.platformVersion ||
                    activePassport?.platformVersion ||
                    meta.platform_version}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Ядра / Память</dt>
                <dd className="font-mono tabular-nums text-slate-900 text-right">
                  {effectivePhysical > 0
                    ? `${effectivePhysical} физ / ${effectiveLogical} лог${
                        effectiveMhz ? ` (${effectiveMhz} МГц)` : ''
                      }`
                    : '—'}
                  {' · '}
                  {effectiveMemMb > 0 ? formatMemoryGb(effectiveMemMb) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Профиль / Масштаб</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {meta.profile}
                  {guest?.passport?.loadScale ? ` · масштаб ${guest.passport.loadScale}` : ''}
                </dd>
              </div>
              {(effectiveVirt || effectiveBoard) && (
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">Среда / Модель</dt>
                  <dd className="text-slate-900 text-right font-mono text-xs">
                    {[effectiveVirt, effectiveBoard].filter(Boolean).join(' · ')}
                  </dd>
                </div>
              )}
              {(analysis?.payloadBytes || meta.payload_bytes) ? (
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">Размер пакета</dt>
                  <dd className="text-slate-900 text-right font-mono text-xs tabular-nums">
                    {formatBytesKb(analysis?.payloadBytes || meta.payload_bytes || 0)}
                    {meta.payload_encoding === 'gzip+base64' ? ' · gzip' : ''}
                  </dd>
                </div>
              ) : null}
              {activePassport?.osVersion && (
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100 sm:col-span-2">
                  <dt className="text-slate-500 shrink-0">ОС / Платформа ОС</dt>
                  <dd className="text-slate-900 text-right font-mono text-xs break-all">
                    {[activePassport.platformType, activePassport.osVersion]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                </div>
              )}
              {activePassport?.storage && (
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100 sm:col-span-2">
                  <dt className="text-slate-500 shrink-0">Дисковая подсистема</dt>
                  <dd className="text-slate-900 text-right">{activePassport.storage}</dd>
                </div>
              )}
              {guest?.passport && (
                <>
                  <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Диагностика гостя</dt>
                    <dd className="font-mono text-xs text-slate-900 text-right">
                      {guest.contractVersion || 'guest/1'}
                      {guest.passport.methodologyVersion
                        ? ` · методика ${guest.passport.methodologyVersion}`
                        : ''}
                      {guest.passport.availableChecksCount !== null
                        ? ` · ${guest.passport.availableChecksCount} пров.`
                        : ''}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Узел / Native API</dt>
                    <dd className="text-xs text-slate-900 text-right">
                      {guest.passport.executionNode || '—'}
                      {guest.passport.nativeApiServer
                        ? ` · сервер: ${guest.passport.nativeApiServer}`
                        : ''}
                    </dd>
                  </div>
                </>
              )}
            </dl>
          </section>

          {/* Immediate Bottlenecks & Guest Deviations Callout */}
          {analysis && (bottlenecks.length > 0 || guestDeviations.length > 0) && (
            <section
              aria-label="Выявленные узкие места"
              className="border border-red-200 bg-red-50/50 rounded-lg p-4 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                <span>Выявленные узкие места и отклонения</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-800">
                {bottlenecks.map((p) => (
                  <li key={p.code} className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>
                      <span className="font-semibold text-red-800">{p.name}</span>{' '}
                      <span className="font-mono text-slate-500">({p.code})</span>
                    </span>
                    <span className="font-mono tabular-nums text-red-800 font-semibold">
                      {formatMetricValue(p.metricValue, p.unit)}
                      {p.targetValue !== null
                        ? ` (цель: ${formatMetricValue(p.targetValue, p.unit)})`
                        : ''}
                    </span>
                  </li>
                ))}
                {guestDeviations.map((f) => (
                  <li key={f.id} className="pt-1 border-t border-red-200/70">
                    <span className="font-mono font-semibold text-red-800">{f.ruleCode}</span>
                    {': '}
                    <span className="font-medium text-slate-900">{f.operation || f.segment}</span>
                    {f.value !== null && f.budget !== null && (
                      <span className="font-mono tabular-nums text-red-800 ml-1.5">
                        {formatMetricValue(f.value, f.unit)} vs бюджет{' '}
                        {formatMetricValue(f.budget, f.unit)}
                      </span>
                    )}
                    {f.hypothesis && (
                      <p className="mt-0.5 text-slate-700">{f.hypothesis}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Analysis Loading / Inner Tabs */}
          {loading ? (
            <div className="py-8 text-sm text-slate-500">Загрузка аналитики замера…</div>
          ) : error ? (
            <div className="p-4 border border-red-200 bg-red-50 rounded-md text-sm text-red-700">
              {error}
            </div>
          ) : analysis ? (
            <div className="space-y-4">
              {/* Inner Drawer Tab Bar */}
              <div
                role="tablist"
                aria-label="Разделы замера"
                className="flex items-center gap-6 border-b border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'probes'}
                  onClick={() => setDrawerTab('probes')}
                  className={`pb-2.5 text-sm font-medium border-b-2 whitespace-nowrap ${
                    drawerTab === 'probes'
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Пробы ({analysis.measuredCount} из {probes.length})
                </button>
                {guest?.present && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={drawerTab === 'guest'}
                    onClick={() => setDrawerTab('guest')}
                    className={`pb-2.5 text-sm font-medium border-b-2 whitespace-nowrap ${
                      drawerTab === 'guest'
                        ? 'border-blue-700 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Диагностика гостя ({guest.findings.length} выв. · {guest.planSteps.length} шаг.)
                  </button>
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'json'}
                  onClick={() => setDrawerTab('json')}
                  className={`pb-2.5 text-sm font-medium border-b-2 whitespace-nowrap ${
                    drawerTab === 'json'
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Исходный JSON
                </button>
              </div>

              {/* TAB 1: PROBES */}
              {drawerTab === 'probes' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="group"
                      aria-label="Фильтр проб"
                      className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md text-xs"
                    >
                      {(
                        [
                          { id: 'scored', label: `Ключевые (${analysis.scoredCount})` },
                          { id: 'bottlenecks', label: `Узкие места (${bottlenecks.length})` },
                          { id: 'measured', label: `Все измеренные (${analysis.measuredCount})` },
                          { id: 'all', label: `Все (${probes.length})` },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setProbeFilter(opt.id)}
                          className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                            probeFilter === opt.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-xs text-slate-500">
                      Нажмите на строку с деталями, чтобы раскрыть комментарий
                    </span>
                  </div>

                  {filteredProbeGroups.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 border border-slate-200 rounded-md">
                      По выбранному фильтру проб нет.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {filteredProbeGroups.map(({ group, items }) => (
                        <div
                          key={group.id}
                          className="border border-slate-200 rounded-md overflow-hidden"
                        >
                          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-between">
                            <span>{group.label}</span>
                            <span className="font-mono text-slate-500">{items.length}</span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs sm:text-sm">
                              <thead>
                                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                                  <th className="py-2 px-3">Проба</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Значение</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Цель</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Баллы</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Статус</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {items.map((probe) => {
                                  const hasDetails = Boolean(probe.details);
                                  const isOpen = Boolean(expandedProbes[probe.code]);
                                  return (
                                    <tr
                                      key={probe.code}
                                      onClick={() => hasDetails && toggleProbeRow(probe.code)}
                                      className={`${
                                        hasDetails ? 'cursor-pointer hover:bg-slate-50' : ''
                                      } ${probe.isBottleneck ? 'bg-red-50/40' : ''}`}
                                    >
                                      <td className="py-2 px-3 align-top">
                                        <div className="flex items-start gap-1.5">
                                          {hasDetails ? (
                                            isOpen ? (
                                              <ChevronDown
                                                className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0"
                                                aria-hidden="true"
                                              />
                                            ) : (
                                              <ChevronRight
                                                className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0"
                                                aria-hidden="true"
                                              />
                                            )
                                          ) : (
                                            <span className="w-3.5 shrink-0" />
                                          )}
                                          <div className="min-w-0">
                                            <div className="font-medium text-slate-900">
                                              {probe.name}
                                            </div>
                                            <div className="text-[11px] font-mono text-slate-400">
                                              {probe.code}
                                            </div>
                                            {isOpen && probe.details && (
                                              <p className="mt-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-2 whitespace-pre-wrap">
                                                {probe.details}
                                              </p>
                                            )}
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap align-top">
                                        {formatMetricValue(probe.metricValue, probe.unit)}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap align-top">
                                        {formatMetricValue(probe.targetValue, probe.unit)}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap align-top">
                                        {probe.score !== null ? probe.score.toLocaleString('ru-RU') : '—'}
                                      </td>
                                      <td
                                        className={`py-2 px-3 text-right whitespace-nowrap align-top text-xs ${probeStatusClass(
                                          probe
                                        )}`}
                                      >
                                        {probe.status}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 2: GUEST DIAGNOSTICS (guest/1) */}
              {drawerTab === 'guest' && guest?.present && (
                <section className="space-y-6">
                  {/* Compact guest/1 coverage summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border border-slate-200 rounded-md p-3.5 bg-slate-50/60">
                    <div>
                      <div className="text-slate-500">Наблюдения</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900">
                        {guest.availableObservationsCount} / {guest.observationsCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Значимые выводы</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900">
                        {guest.findings.length}
                        {guest.omittedFindingsCount > 0 && (
                          <span className="font-normal text-slate-500">
                            {' '}
                            (скрыто {guest.omittedFindingsCount})
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Ступени нагрузки</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900">
                        {guest.stepsCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Контроли</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900">
                        {guest.controlsCount}
                      </div>
                    </div>
                  </div>

                  {/* Passport Discrepancies */}
                  {guest.passport && guest.passport.discrepancies.length > 0 && (
                    <div className="border border-amber-200 bg-amber-50/50 rounded-md p-4">
                      <h4 className="text-xs font-semibold text-amber-900 uppercase tracking-wide">
                        Расхождения паспортов ({guest.passport.discrepancies.length})
                      </h4>
                      <ul className="mt-2 space-y-1 text-xs text-amber-950 list-disc list-inside">
                        {guest.passport.discrepancies.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Findings (Выводы) */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Выводы диагностики ({guest.findings.length})
                      </h4>
                      {guest.omittedFindingsCount > 0 && (
                        <span className="text-xs text-slate-500">
                          Записи со статусом «Отсутствующие» и «Недоступно» скрыты (
                          {guest.omittedFindingsCount})
                        </span>
                      )}
                    </div>
                    {guest.findings.length === 0 ? (
                      <p className="text-xs text-slate-500">Значимых выводов не зафиксировано.</p>
                    ) : (
                      <div className="space-y-3">
                        {guest.findings.map((finding) => (
                          <div
                            key={finding.id}
                            className={`border rounded-md p-4 space-y-2 text-xs ${
                              finding.dataState === 'Отклонение'
                                ? 'border-red-200 bg-red-50/30'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-mono font-bold text-slate-900">
                                  {finding.ruleCode || finding.id}
                                </span>
                                <span className={findingStateClass(finding.dataState)}>
                                  {finding.dataState}
                                </span>
                                {finding.confidence && (
                                  <>
                                    <span className="text-slate-300" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="text-slate-600">
                                      Уверенность: {finding.confidence}
                                    </span>
                                  </>
                                )}
                                {finding.evidenceType && (
                                  <>
                                    <span className="text-slate-300" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="text-slate-500">{finding.evidenceType}</span>
                                  </>
                                )}
                              </div>
                              {finding.value !== null && (
                                <span className="font-mono tabular-nums font-semibold text-slate-900">
                                  {formatMetricValue(finding.value, finding.unit)}
                                  {finding.budget !== null
                                    ? ` / бюджет ${formatMetricValue(finding.budget, finding.unit)}`
                                    : ''}
                                </span>
                              )}
                            </div>

                            {(finding.segment || finding.operation) && (
                              <div className="text-slate-700 font-medium">
                                {[finding.segment, finding.operation].filter(Boolean).join(' — ')}
                              </div>
                            )}

                            {finding.hypothesis && (
                              <p className="text-slate-800 leading-relaxed">
                                <span className="font-semibold text-slate-600">Гипотеза: </span>
                                {finding.hypothesis}
                              </p>
                            )}

                            {finding.verdict && (
                              <p className="text-slate-700 leading-relaxed">
                                <span className="font-semibold text-slate-600">Вердикт: </span>
                                {finding.verdict}
                              </p>
                            )}

                            {finding.alternatives.length > 0 && (
                              <div>
                                <span className="font-semibold text-slate-600">Альтернативы: </span>
                                <span className="text-slate-700">
                                  {finding.alternatives.join('; ')}
                                </span>
                              </div>
                            )}

                            {finding.contradictions.length > 0 && (
                              <div className="text-amber-800">
                                <span className="font-semibold">Противоречия: </span>
                                {finding.contradictions.join('; ')}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 pt-1 border-t border-slate-100">
                              {finding.addressee && <span>Адресат: {finding.addressee}</span>}
                              {finding.nextCondition && <span>Условие: {finding.nextCondition}</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Plan Steps (ПланДиагностики.Шаги) */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-slate-900">
                        План уточняющей диагностики ({guest.planSteps.length})
                      </h4>
                      <span className="text-xs text-slate-500">
                        {guest.planDecision ? `Решение: ${guest.planDecision}` : ''}
                        {guest.excludedBranchesCount > 0
                          ? ` · исключено веток: ${guest.excludedBranchesCount}`
                          : ''}
                      </span>
                    </div>

                    {guest.planReason && (
                      <p className="text-xs text-slate-600">{guest.planReason}</p>
                    )}

                    {guest.planSteps.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Дополнительных шагов плана не требуется.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {guest.planSteps.map((step, idx) => (
                          <div
                            key={step.id}
                            className="border border-slate-200 rounded-md p-3.5 text-xs space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="font-semibold text-slate-900">
                                Шаг {idx + 1}:{' '}
                                <span className="font-mono text-blue-700">{step.checkCode}</span>
                                {step.ruleCode ? (
                                  <span className="ml-2 font-mono text-slate-500">
                                    ({step.ruleCode})
                                  </span>
                                ) : null}
                              </div>
                              <div className="text-slate-500 font-mono tabular-nums">
                                {step.timeLimitSec !== null ? `≤ ${step.timeLimitSec} с` : ''}
                                {step.addressee ? ` · ${step.addressee}` : ''}
                              </div>
                            </div>
                            {step.distinguishingHypotheses.length > 0 && (
                              <div className="text-slate-700">
                                <span className="font-semibold text-slate-600">
                                  Различаемые гипотезы:{' '}
                                </span>
                                {step.distinguishingHypotheses.join(' vs ')}
                              </div>
                            )}
                            {step.falsifyingObservation && (
                              <div className="text-slate-700">
                                <span className="font-semibold text-slate-600">
                                  Опровергающее наблюдение:{' '}
                                </span>
                                {step.falsifyingObservation}
                              </div>
                            )}
                            {step.condition && (
                              <div className="text-slate-500">Условие: {step.condition}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Built-in A->C Comparison note if present */}
                  {guest.comparisonReason && (
                    <div className="border border-slate-200 rounded-md p-3.5 text-xs text-slate-600">
                      <span className="font-semibold text-slate-700">Сравнение A→C в пакете: </span>
                      {guest.comparisonReason}
                    </div>
                  )}

                  {/* Adaptation Limitations */}
                  {guest.adaptationLimitations.length > 0 && (
                    <div className="border border-slate-200 rounded-md">
                      <button
                        type="button"
                        onClick={() => setShowLimitations((prev) => !prev)}
                        className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <span>
                          Ограничения адаптации методики ({guest.adaptationLimitations.length})
                        </span>
                        {showLimitations ? (
                          <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                      {showLimitations && (
                        <ul className="px-4 pb-3 pt-1 border-t border-slate-100 space-y-1.5 text-xs text-slate-600 list-disc list-inside">
                          {guest.adaptationLimitations.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 3: LAZY-LOADED RAW JSON */}
              {drawerTab === 'json' && (
                <section>
                  <div className="flex items-center justify-between gap-4 mb-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Исходный JSON (BenchmarkRun/1 · {formatBytesKb(analysis.payloadBytes)})
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!rawJsonText}
                        onClick={handleCopyJson}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md whitespace-nowrap"
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{copied ? 'Скопировано' : 'Копировать'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Скачать JSON</span>
                      </button>
                    </div>
                  </div>
                  {rawJsonLoading ? (
                    <div className="py-8 text-xs text-slate-500">Загрузка полного JSON…</div>
                  ) : rawJsonError ? (
                    <div className="p-4 border border-red-200 bg-red-50 rounded-md text-xs text-red-700">
                      {rawJsonError}
                    </div>
                  ) : (
                    <pre className="p-4 bg-slate-900 text-slate-100 text-xs font-mono rounded-md overflow-x-auto max-h-96 leading-relaxed">
                      {jsonPreviewText ?? ''}
                    </pre>
                  )}
                </section>
              )}
            </div>
          ) : null}
        </div>

        {/* Moderation & Delete Action Footer (Admin only) */}
        {canModerate && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 space-y-3">
            {actionError && (
              <p className="text-xs text-red-700 font-medium" role="alert">
                {actionError}
              </p>
            )}

            {confirmDelete ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5">
                <p className="text-xs text-red-900">
                  Удалить замер <strong className="font-mono">{meta.id}</strong> безвозвратно из
                  базы вместе с payload и аналитикой?
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => void handleDeleteClick()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{actionBusy === 'delete' ? 'Удаление…' : 'Удалить навсегда'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                {meta.payload_encoding === 'gzip+base64' ? (
                  <>
                    <label htmlFor="rejection-reason-input" className="sr-only">
                      Причина отклонения (опционально)
                    </label>
                    <input
                      id="rejection-reason-input"
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      maxLength={500}
                      placeholder="Причина отклонения (опционально)"
                      className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </>
                ) : (
                  <p className="flex-1 text-xs text-amber-800">
                    Замер в устаревшем формате — рекомендуется удалить его из базы.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onDelete && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-red-700 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50 rounded-md whitespace-nowrap"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>Удалить</span>
                    </button>
                  )}
                  {meta.payload_encoding === 'gzip+base64' && (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={handleRejectClick}
                        className="px-4 py-2 text-sm font-medium text-amber-800 bg-white border border-amber-300 hover:bg-amber-50 disabled:opacity-50 rounded-md whitespace-nowrap"
                      >
                        {actionBusy === 'reject' ? 'Отклонение…' : 'Отклонить'}
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={handleApproveClick}
                        className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                      >
                        {actionBusy === 'approve' ? 'Одобрение…' : 'Одобрить'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
