import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  GitCompareArrows,
  Link2,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { fetchRunAnalysis } from '../api/client';
import { formatUtcDate } from '../shared/benchmarkParser';
import {
  buildComparisonMatrix,
  computeMetricDelta,
  formatMetricValue,
  PROBE_GROUPS,
  type BenchmarkRunAnalysis,
  type ProbeComparisonCell,
  type ProbeComparisonRow,
  type ProbeGroupId,
} from '../shared/probeAnalytics';
import type { BenchmarkRunCard } from '../shared/types';

interface CompareViewProps {
  selectedIds: string[];
  allRuns: BenchmarkRunCard[];
  idToken: string | null;
  onAddRun: (id: string) => void;
  onRemoveRun: (id: string) => void;
  onClearAll: () => void;
  onSelectRuns: (ids: string[]) => void;
  onInspectRun: (run: BenchmarkRunCard) => void;
  onGoToCatalog: () => void;
}

type MatrixFilter = 'scored' | 'diff15' | 'bottlenecks' | 'measured';

const STAND_BAR_COLORS = ['bg-blue-700', 'bg-slate-700', 'bg-teal-700', 'bg-indigo-700'];

function formatDeltaBadge(
  improvementPct: number | null,
  speedupFactor: number | null,
  verdict: ProbeComparisonCell['verdict']
): { text: string; className: string } {
  if (verdict === 'baseline') {
    return { text: 'Эталон', className: 'text-slate-500 font-medium' };
  }
  if (verdict === 'missing' || improvementPct === null) {
    return { text: '—', className: 'text-slate-400' };
  }
  if (verdict === 'equal') {
    return { text: '≈ 0%', className: 'text-slate-500' };
  }

  const sign = improvementPct > 0 ? '+' : '';
  const pctText = `${sign}${improvementPct.toFixed(Math.abs(improvementPct) >= 10 ? 0 : 1)}%`;
  const factorText =
    speedupFactor !== null && (speedupFactor >= 1.5 || speedupFactor <= 0.67)
      ? ` (×${speedupFactor.toFixed(2)})`
      : '';

  if (verdict === 'better') {
    return { text: `${pctText}${factorText}`, className: 'text-emerald-700 font-semibold' };
  }
  return { text: `${pctText}${factorText}`, className: 'text-red-700 font-semibold' };
}

export function CompareView({
  selectedIds,
  allRuns,
  idToken,
  onAddRun,
  onRemoveRun,
  onClearAll,
  onSelectRuns,
  onInspectRun,
  onGoToCatalog,
}: CompareViewProps) {
  const [analysesById, setAnalysesById] = useState<Record<string, BenchmarkRunAnalysis>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const [errorsById, setErrorsById] = useState<Record<string, string>>({});
  const [baselineId, setBaselineId] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  const mountedRef = useRef(true);
  const loadedOrInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Matrix filter controls
  const [matrixFilter, setMatrixFilter] = useState<MatrixFilter>('scored');
  const [groupFilter, setGroupFilter] = useState<ProbeGroupId | 'all'>('all');
  const [probeSearch, setProbeSearch] = useState('');
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  // Keep baselineId valid as selectedIds change
  useEffect(() => {
    if (selectedIds.length === 0) {
      setBaselineId('');
    } else if (!selectedIds.includes(baselineId)) {
      setBaselineId(selectedIds[0]);
    }
  }, [selectedIds, baselineId]);

  // Fetch compact analysis summaries (~30 KB) for selectedIds
  useEffect(() => {
    const missing = selectedIds.filter((id) => !loadedOrInFlightRef.current.has(id));
    if (missing.length === 0) return;

    for (const id of missing) {
      loadedOrInFlightRef.current.add(id);
    }

    setLoadingIds((prev) => {
      const next = { ...prev };
      for (const id of missing) next[id] = true;
      return next;
    });

    for (const id of missing) {
      fetchRunAnalysis(id, idToken)
        .then((analysis) => {
          if (!mountedRef.current) return;
          setAnalysesById((prev) => ({ ...prev, [id]: analysis }));
          setErrorsById((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        })
        .catch((err: unknown) => {
          loadedOrInFlightRef.current.delete(id);
          if (!mountedRef.current) return;
          setErrorsById((prev) => ({
            ...prev,
            [id]: err instanceof Error ? err.message : 'Ошибка загрузки замера',
          }));
        })
        .finally(() => {
          if (!mountedRef.current) return;
          setLoadingIds((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
        });
    }
  }, [selectedIds, idToken]);

  const orderedAnalyses = useMemo(
    () =>
      selectedIds
        .map((id) => analysesById[id])
        .filter((item): item is BenchmarkRunAnalysis => Boolean(item)),
    [selectedIds, analysesById]
  );

  const isAnyLoading = selectedIds.some((id) => Boolean(loadingIds[id]));
  const availableToAdd = useMemo(
    () => allRuns.filter((r) => !selectedIds.includes(r.id)),
    [allRuns, selectedIds]
  );

  const matrix = useMemo(() => {
    if (orderedAnalyses.length < 2) return null;
    return buildComparisonMatrix(orderedAnalyses, baselineId || orderedAnalyses[0].meta.id);
  }, [orderedAnalyses, baselineId]);

  const filteredGroupedProbes = useMemo(() => {
    if (!matrix) return [];
    const q = probeSearch.trim().toLowerCase();

    const rows = matrix.probeRows.filter((row) => {
      if (!showUnavailable && !row.anyAvailable) return false;
      if (groupFilter !== 'all' && row.group !== groupFilter) return false;
      if (q && !row.name.toLowerCase().includes(q) && !row.code.toLowerCase().includes(q)) {
        return false;
      }

      if (matrixFilter === 'scored') return row.anyScored;
      if (matrixFilter === 'diff15') return row.maxAbsDeltaPct >= 15;
      if (matrixFilter === 'bottlenecks') return row.anyBottleneck;
      return true;
    });

    const map = new Map<ProbeGroupId, ProbeComparisonRow[]>();
    for (const row of rows) {
      const list = map.get(row.group) ?? [];
      list.push(row);
      map.set(row.group, list);
    }

    return Array.from(map.entries())
      .map(([groupId, items]) => ({
        group: PROBE_GROUPS[groupId],
        items,
      }))
      .sort((a, b) => a.group.order - b.group.order);
  }, [matrix, matrixFilter, groupFilter, probeSearch, showUnavailable]);

  const filterCounts = useMemo(() => {
    if (!matrix) return { scored: 0, diff15: 0, bottlenecks: 0, measured: 0 };
    return {
      scored: matrix.probeRows.filter((r) => r.anyScored).length,
      diff15: matrix.probeRows.filter((r) => r.anyAvailable && r.maxAbsDeltaPct >= 15).length,
      bottlenecks: matrix.probeRows.filter((r) => r.anyBottleneck).length,
      measured: matrix.probeRows.filter((r) => r.anyAvailable).length,
    };
  }, [matrix]);

  async function handleCopyShareUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Fallback ignored
    }
  }

  function toggleExpandRow(code: string) {
    setExpandedRows((prev) => ({ ...prev, [code]: !prev[code] }));
  }

  // Empty or single-run state
  if (selectedIds.length < 2) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Сравнение стендов 1С
            </h1>
            <p className="mt-1 text-sm text-slate-600 max-w-2xl">
              Выберите от 2 до 4 одобренных замеров, чтобы сопоставить паспорта систем, ключевые
              подсистемы, 87 проб и диагностику гостя (guest/1) относительно эталонного стенда.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToCatalog}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md self-start whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Вернуться в каталог</span>
          </button>
        </div>

        <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <GitCompareArrows className="w-6 h-6 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                {selectedIds.length === 0
                  ? 'Стенды для сравнения ещё не выбраны'
                  : 'Выбран 1 стенд — добавьте ещё хотя бы один для сравнения'}
              </h2>
              <p className="text-sm text-slate-600">
                Отметьте нужные строки чекбоксами в каталоге замеров или выберите стенды прямо здесь.
              </p>
            </div>
          </div>

          {selectedIds.length === 1 && (
            <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50 flex items-center justify-between gap-4">
              {(() => {
                const card = allRuns.find((r) => r.id === selectedIds[0]);
                return (
                  <>
                    <div className="min-w-0 text-sm">
                      <div className="font-semibold text-slate-900 truncate">
                        {card?.cpu_model ?? selectedIds[0]}
                      </div>
                      {card && (
                        <div className="text-xs text-slate-500">
                          {card.author_id} · {card.platform_version} · индекс {card.overall_index}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveRun(selectedIds[0])}
                      aria-label="Убрать стенд из сравнения"
                      className="text-xs font-medium text-slate-600 hover:text-red-700 shrink-0"
                    >
                      Убрать
                    </button>
                  </>
                );
              })()}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {availableToAdd.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="compare-empty-add" className="sr-only">
                  Добавить стенд для сравнения
                </label>
                <select
                  id="compare-empty-add"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      onAddRun(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">+ Добавить стенд из каталога…</option>
                  {availableToAdd.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.cpu_model} · {r.platform_version} (инд. {r.overall_index}) — {r.author_id}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedIds.length === 0 && allRuns.length >= 2 && (
              <button
                type="button"
                onClick={() => onSelectRuns([allRuns[0].id, allRuns[1].id])}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
              >
                Сравнить два первых замера
              </button>
            )}

            <button
              type="button"
              onClick={onGoToCatalog}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              Выбрать в каталоге
            </button>
          </div>
        </section>
      </div>
    );
  }

  const baselineRun = matrix?.runs.find((r) => r.id === matrix.baselineId) ?? matrix?.runs[0];
  const anyGuestPresent = Boolean(matrix?.runs.some((r) => r.guest.present));

  return (
    <div className="space-y-6">
      {/* Page Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Сравнение стендов ({selectedIds.length})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Отклонения рассчитываются относительно выбранного эталона с учётом смысла метрики:
            <span className="text-emerald-700 font-medium"> зелёный — быстрее / выше</span>,
            <span className="text-red-700 font-medium"> красный — медленнее / ниже</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {selectedIds.length < 4 && availableToAdd.length > 0 && (
            <div className="relative">
              <label htmlFor="compare-add-stand" className="sr-only">
                Добавить стенд к сравнению
              </label>
              <Plus
                className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <select
                id="compare-add-stand"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    onAddRun(e.target.value);
                    e.target.value = '';
                  }
                }}
                className="pl-8 pr-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 max-w-[230px]"
              >
                <option value="">Добавить стенд ({selectedIds.length}/4)…</option>
                {availableToAdd.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.cpu_model} · {r.platform_version} ({r.overall_index})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleCopyShareUrl()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            ) : (
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copiedLink ? 'Ссылка скопирована' : 'Скопировать ссылку'}</span>
          </button>

          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:text-red-700 hover:border-red-300 rounded-md whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Очистить</span>
          </button>
        </div>
      </div>

      {/* Individual Load Errors */}
      {Object.keys(errorsById).length > 0 && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-4 space-y-1 text-xs text-red-800">
          {Object.entries(errorsById).map(([id, msg]) => (
            <div key={id} className="flex items-center justify-between gap-2">
              <span>
                Не удалось загрузить замер <span className="font-mono">{id}</span>: {msg}
              </span>
              <button
                type="button"
                onClick={() => onRemoveRun(id)}
                className="font-semibold underline shrink-0"
              >
                Убрать
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Loading State */}
      {isAnyLoading && !matrix && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
          Загрузка полных JSON-пакетов выбранных стендов…
        </div>
      )}

      {matrix && baselineRun && (
        <>
          {/* 1. Stand Summary Header Cards */}
          <section aria-label="Сравниваемые стенды">
            <div
              className={`grid grid-cols-1 gap-4 ${
                matrix.runs.length === 2
                  ? 'md:grid-cols-2'
                  : matrix.runs.length === 3
                    ? 'md:grid-cols-3'
                    : 'md:grid-cols-2 xl:grid-cols-4'
              }`}
            >
              {matrix.runs.map((run, idx) => {
                const isBase = run.id === matrix.baselineId;
                const overallDelta = isBase
                  ? null
                  : computeMetricDelta(
                      baselineRun.meta.overall_index,
                      run.meta.overall_index,
                      true
                    );
                const tpcDelta = isBase
                  ? null
                  : computeMetricDelta(
                      baselineRun.meta.tpc1c_score,
                      run.meta.tpc1c_score,
                      true
                    );
                const overallBadge = isBase
                  ? { text: 'Эталон', className: 'text-blue-700 font-semibold' }
                  : formatDeltaBadge(
                      overallDelta?.improvementPct ?? null,
                      overallDelta?.speedupFactor ?? null,
                      overallDelta?.verdict ?? 'missing'
                    );
                const tpcBadge = isBase
                  ? { text: 'Эталон', className: 'text-slate-500' }
                  : formatDeltaBadge(
                      tpcDelta?.improvementPct ?? null,
                      tpcDelta?.speedupFactor ?? null,
                      tpcDelta?.verdict ?? 'missing'
                    );

                return (
                  <article
                    key={run.id}
                    className={`bg-white border rounded-lg p-4 flex flex-col justify-between gap-4 ${
                      isBase ? 'border-blue-600 ring-1 ring-blue-600/20' : 'border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                              STAND_BAR_COLORS[idx % STAND_BAR_COLORS.length]
                            }`}
                            aria-hidden="true"
                          />
                          <h2 className="text-sm font-bold text-slate-900 truncate" title={run.label}>
                            {run.label}
                          </h2>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onInspectRun(run.meta)}
                            aria-label={`Открыть детали стенда ${run.label}`}
                            title="Открыть карточку замера"
                            className="p-1 text-slate-400 hover:text-blue-700 rounded"
                          >
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveRun(run.id)}
                            aria-label={`Убрать стенд ${run.label} из сравнения`}
                            title="Убрать из сравнения"
                            className="p-1 text-slate-400 hover:text-red-700 rounded"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1 text-xs text-slate-500 truncate">
                        {run.sublabel} · {formatUtcDate(run.meta.created_at)}
                      </div>
                      {run.meta.note && (
                        <p
                          className="mt-1 text-xs text-slate-600 line-clamp-1"
                          title={run.meta.note}
                        >
                          {run.meta.note}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                      <div>
                        <div className="text-[11px] text-slate-500">Общий индекс</div>
                        <div className="mt-0.5 flex items-baseline gap-2">
                          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                            {run.meta.overall_index.toLocaleString('ru-RU')}
                          </span>
                          <span className={`text-xs font-mono tabular-nums ${overallBadge.className}`}>
                            {overallBadge.text}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">TPC-1C</div>
                        <div className="mt-0.5 flex items-baseline gap-2">
                          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                            {run.meta.tpc1c_score !== null
                              ? run.meta.tpc1c_score.toFixed(1)
                              : '—'}
                          </span>
                          <span className={`text-xs font-mono tabular-nums ${tpcBadge.className}`}>
                            {tpcBadge.text}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                      <div className="text-slate-600">
                        Проб:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {run.measuredCount}/{run.totalProbesCount}
                        </span>
                        {' · '}узких:{' '}
                        <span
                          className={`font-mono font-semibold ${
                            run.bottleneckCount > 0 ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {run.bottleneckCount}
                        </span>
                      </div>

                      {isBase ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          <Star className="w-3.5 h-3.5 fill-blue-700" aria-hidden="true" />
                          <span>Эталон</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setBaselineId(run.id)}
                          className="font-medium text-slate-600 hover:text-blue-700 underline-offset-2 hover:underline"
                        >
                          Сделать эталоном
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* 2. Environment & Passport Diff Table */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Сравнение паспортов и конфигурации стендов
              </h2>
              <span className="text-xs text-slate-500">
                Отличающиеся параметры подсвечены
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600 bg-white">
                    <th className="py-2.5 px-4 w-52">Параметр</th>
                    {matrix.runs.map((run) => (
                      <th key={run.id} className="py-2.5 px-4">
                        <span className="text-slate-900">{run.label}</span>
                        {run.id === matrix.baselineId && (
                          <span className="ml-1.5 text-[11px] font-medium text-blue-700">
                            (эталон)
                          </span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matrix.passportRows.map((row) => (
                    <tr key={row.key} className={row.hasDiff ? 'bg-amber-50/40' : ''}>
                      <td className="py-2.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                        <span>{row.label}</span>
                        {row.hasDiff && (
                          <span className="ml-2 text-[11px] font-semibold text-amber-800">
                            Отличается
                          </span>
                        )}
                      </td>
                      {row.values.map((val, i) => (
                        <td
                          key={`${row.key}-${matrix.runs[i].id}`}
                          className="py-2.5 px-4 text-slate-900 font-mono text-xs"
                        >
                          {val}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. Visual Subsystem Spotlight */}
          {matrix.spotlightRows.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Ключевые подсистемы (визуальное сравнение)
                </h2>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  {matrix.runs.map((run, idx) => (
                    <span key={run.id} className="inline-flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-xs ${
                          STAND_BAR_COLORS[idx % STAND_BAR_COLORS.length]
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate max-w-[160px]">{run.label}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {matrix.spotlightRows.map((row) => {
                  const numericVals = row.cells
                    .map((c) => c.probe?.metricValue ?? c.probe?.score ?? null)
                    .filter((v): v is number => v !== null && v > 0);
                  const maxVal = numericVals.length > 0 ? Math.max(...numericVals) : 1;

                  return (
                    <div key={row.code} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <span className="text-sm font-semibold text-slate-900">{row.name}</span>
                          <span className="ml-2 text-xs font-mono text-slate-400">{row.code}</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.higherIsBetter ? '↑ больше лучше' : '↓ меньше лучше'}
                          {row.targetValue !== null
                            ? ` · цель: ${formatMetricValue(row.targetValue, row.unit)}`
                            : ''}
                        </div>
                      </div>

                      <div className="space-y-2.5 sm:space-y-1.5">
                        {row.cells.map((cell, idx) => {
                          const val = cell.probe?.metricValue ?? cell.probe?.score ?? null;
                          const pctWidth =
                            val !== null && maxVal > 0 ? Math.max(4, Math.round((val / maxVal) * 100)) : 0;
                          const delta = formatDeltaBadge(
                            cell.improvementPct,
                            cell.speedupFactor,
                            cell.verdict
                          );

                          return (
                            <div
                              key={`${row.code}-${cell.runId}`}
                              className="flex flex-col gap-1 sm:grid sm:grid-cols-12 sm:items-center sm:gap-2 text-xs"
                            >
                              <div className="flex items-baseline justify-between gap-2 sm:contents">
                                <div
                                  className="sm:col-span-3 truncate text-slate-600"
                                  title={matrix.runs[idx].label}
                                >
                                  {matrix.runs[idx].label}
                                </div>
                                <div className="sm:hidden text-right font-mono tabular-nums shrink-0">
                                  <span className="text-slate-900 font-medium">
                                    {formatMetricValue(val, row.unit)}
                                  </span>
                                  <span className={`ml-1.5 ${delta.className}`}>{delta.text}</span>
                                </div>
                              </div>
                              <div className="sm:col-span-5">
                                <div className="h-2.5 bg-slate-100 rounded-xs overflow-hidden">
                                  {val !== null && (
                                    <div
                                      className={`h-full ${
                                        cell.probe?.isBottleneck
                                          ? 'bg-red-600'
                                          : STAND_BAR_COLORS[idx % STAND_BAR_COLORS.length]
                                      }`}
                                      style={{ width: `${pctWidth}%` }}
                                    />
                                  )}
                                </div>
                              </div>
                              <div className="hidden sm:block sm:col-span-4 text-right font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-900 font-medium">
                                  {formatMetricValue(val, row.unit)}
                                </span>
                                <span className={`ml-2 ${delta.className}`}>{delta.text}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Guest/1 Diagnostics Comparison (if any run includes guest/1) */}
          {anyGuestPresent && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Диагностика гостя (guest/1) — отклонения и план проверок
                </h2>
                <span className="text-xs text-slate-500">
                  Сравнение вердиктов и шагов уточнения
                </span>
              </div>

              <div
                className={`grid grid-cols-1 divide-y md:divide-y-0 md:divide-x divide-slate-200 ${
                  matrix.runs.length === 2
                    ? 'md:grid-cols-2'
                    : matrix.runs.length === 3
                      ? 'md:grid-cols-3'
                      : 'md:grid-cols-2 xl:grid-cols-4'
                }`}
              >
                {matrix.runs.map((run) => {
                  const deviations = run.guest.findings.filter(
                    (f) => f.dataState === 'Отклонение'
                  );
                  return (
                    <div key={run.id} className="p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 truncate">{run.label}</span>
                        <span className="font-mono text-slate-500 shrink-0">
                          {run.guest.present ? run.guest.contractVersion || 'guest/1' : 'нет данных'}
                        </span>
                      </div>

                      {!run.guest.present ? (
                        <p className="text-slate-500">
                          В этом замере блок ДиагностикаГостя (guest/1) не передан.
                        </p>
                      ) : (
                        <>
                          <div className="text-slate-600 space-y-0.5">
                            <div>
                              Доступно проверок:{' '}
                              <span className="font-mono font-semibold text-slate-900">
                                {run.guest.passport?.availableChecksCount ?? '—'}
                              </span>
                              {' · '}отклонений:{' '}
                              <span
                                className={`font-mono font-semibold ${
                                  deviations.length > 0 ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {deviations.length}
                              </span>
                            </div>
                            {run.guest.planDecision && (
                              <div>
                                План: <span className="font-medium text-slate-800">{run.guest.planDecision}</span>
                                {` (${run.guest.planSteps.length} шаг.)`}
                              </div>
                            )}
                          </div>

                          {deviations.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-slate-100">
                              <div className="font-semibold text-red-800 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Отклонения</span>
                              </div>
                              {deviations.map((f) => (
                                <div key={f.id} className="bg-red-50/50 border border-red-200/70 rounded p-2.5 space-y-1">
                                  <div className="font-mono font-semibold text-red-900">
                                    {f.ruleCode}: {f.operation || f.segment}
                                  </div>
                                  {f.value !== null && f.budget !== null && (
                                    <div className="font-mono tabular-nums text-red-800">
                                      {formatMetricValue(f.value, f.unit)} vs{' '}
                                      {formatMetricValue(f.budget, f.unit)}
                                    </div>
                                  )}
                                  {f.hypothesis && (
                                    <p className="text-slate-700 leading-snug">{f.hypothesis}</p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {run.guest.planSteps.length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-slate-100">
                              <div className="font-semibold text-slate-700">
                                Рекомендованные шаги плана
                              </div>
                              <ul className="space-y-1 text-slate-600">
                                {run.guest.planSteps.slice(0, 4).map((step) => (
                                  <li key={step.id} className="flex items-baseline justify-between gap-2">
                                    <span className="font-mono text-blue-700 font-medium">
                                      {step.checkCode}
                                    </span>
                                    <span className="text-slate-500 truncate">{step.addressee}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {run.guest.passport && run.guest.passport.discrepancies.length > 0 && (
                            <div className="pt-2 border-t border-slate-100 text-amber-800">
                              Расхождений паспортов: {run.guest.passport.discrepancies.length}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 5. Full Grouped Probe Matrix */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Детальная матрица проб
                </h2>

                <div
                  role="group"
                  aria-label="Режим фильтрации матрицы проб"
                  className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md text-xs"
                >
                  {(
                    [
                      { id: 'scored', label: `Ключевые (${filterCounts.scored})` },
                      { id: 'diff15', label: `Отличия ≥ 15% (${filterCounts.diff15})` },
                      { id: 'bottlenecks', label: `Узкие места (${filterCounts.bottlenecks})` },
                      { id: 'measured', label: `Все измеренные (${filterCounts.measured})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMatrixFilter(tab.id)}
                      className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                        matrixFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Поиск пробы по коду или названию"
                    value={probeSearch}
                    onChange={(e) => setProbeSearch(e.target.value)}
                    placeholder="Поиск пробы (код или название)…"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <select
                  aria-label="Фильтр по группе проб"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value as ProbeGroupId | 'all')}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">Все группы</option>
                  {Object.values(PROBE_GROUPS)
                    .sort((a, b) => a.order - b.order)
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                </select>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showUnavailable}
                    onChange={(e) => setShowUnavailable(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Показать недоступные</span>
                </label>
              </div>
            </div>

            {filteredGroupedProbes.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                По заданному фильтру проб не найдено. Попробуйте переключить режим на «Все
                измеренные».
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4 min-w-[240px]">Проба / Цель</th>
                      {matrix.runs.map((run) => (
                        <th key={run.id} className="py-2.5 px-4 text-right min-w-[160px]">
                          <div className="text-slate-900 truncate max-w-[200px] ml-auto">
                            {run.label}
                          </div>
                          <div className="text-[11px] font-normal text-slate-500">
                            {run.id === matrix.baselineId
                              ? 'Эталон'
                              : `${run.meta.platform_version}`}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGroupedProbes.map(({ group, items }) => (
                      <Fragment key={group.id}>
                        <tr className="bg-slate-100/80 border-y border-slate-200">
                          <td
                            colSpan={matrix.runs.length + 1}
                            className="py-2 px-4 text-xs font-semibold text-slate-700"
                          >
                            {group.label} ({items.length})
                          </td>
                        </tr>
                        {items.map((row) => {
                          const anyDetails = row.cells.some((c) => Boolean(c.probe?.details));
                          const isExpanded = Boolean(expandedRows[row.code]);
                          return (
                            <Fragment key={row.code}>
                              <tr
                                onClick={() => anyDetails && toggleExpandRow(row.code)}
                                className={`border-b border-slate-100 ${
                                  anyDetails ? 'cursor-pointer hover:bg-slate-50' : ''
                                } ${row.anyBottleneck ? 'bg-red-50/30' : ''}`}
                              >
                                <td className="py-2.5 px-4 align-top">
                                  <div className="flex items-start gap-1.5">
                                    {anyDetails ? (
                                      isExpanded ? (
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
                                      <div className="font-medium text-slate-900">{row.name}</div>
                                      <div className="text-[11px] font-mono text-slate-400 flex flex-wrap gap-x-2">
                                        <span>{row.code}</span>
                                        {row.targetValue !== null && (
                                          <span>
                                            цель: {formatMetricValue(row.targetValue, row.unit)}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                {row.cells.map((cell) => {
                                  const val =
                                    cell.probe?.metricValue ?? cell.probe?.score ?? null;
                                  const delta = formatDeltaBadge(
                                    cell.improvementPct,
                                    cell.speedupFactor,
                                    cell.verdict
                                  );

                                  return (
                                    <td
                                      key={`${row.code}-${cell.runId}`}
                                      className="py-2.5 px-4 text-right align-top font-mono tabular-nums whitespace-nowrap"
                                    >
                                      {cell.probe && cell.probe.isAvailable ? (
                                        <div>
                                          <div
                                            className={`font-medium ${
                                              cell.probe.isBottleneck
                                                ? 'text-red-700 font-bold'
                                                : 'text-slate-900'
                                            }`}
                                          >
                                            {formatMetricValue(val, row.unit)}
                                          </div>
                                          <div className={`text-[11px] ${delta.className}`}>
                                            {delta.text}
                                            {cell.probe.isBottleneck ? ' · Узкое место' : ''}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-xs text-slate-400">
                                          {cell.probe?.status || '—'}
                                        </span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>

                              {isExpanded && anyDetails && (
                                <tr className="bg-slate-50/70 border-b border-slate-200">
                                  <td className="py-2.5 px-4 text-xs text-slate-500 align-top">
                                    Детали пробы
                                  </td>
                                  {row.cells.map((cell) => (
                                    <td
                                      key={`${row.code}-${cell.runId}-details`}
                                      className="py-2.5 px-4 text-xs text-slate-700 align-top whitespace-pre-wrap"
                                    >
                                      {cell.probe?.details || '—'}
                                    </td>
                                  ))}
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
