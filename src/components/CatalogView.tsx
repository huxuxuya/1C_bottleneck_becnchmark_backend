import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  GitCompareArrows,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadRunJson, fetchRuns } from '../api/client';
import { formatMemoryGb, formatUtcDate } from '../shared/benchmarkParser';
import type {
  BenchmarkRunCard,
  RunCatalogFacets,
  SortDirection,
  SortField,
} from '../shared/types';

interface CatalogViewProps {
  onInspectRun: (run: BenchmarkRunCard) => void;
  refreshTrigger: number;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
  onClearCompare: () => void;
  onOpenCompare: () => void;
  onRunsLoaded?: (runs: BenchmarkRunCard[]) => void;
}

function cleanDbms(dbms: string, dbMode: string): string {
  if (dbms.toLowerCase().includes('не определён') && dbMode.toLowerCase().includes('файл')) {
    return '1CD (файловая)';
  }
  return dbms;
}

export function CatalogView({
  onInspectRun,
  refreshTrigger,
  compareIds,
  onToggleCompare,
  onClearCompare,
  onOpenCompare,
  onRunsLoaded,
}: CatalogViewProps) {
  const [runs, setRuns] = useState<BenchmarkRunCard[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<RunCatalogFacets>({
    db_modes: [],
    dbms_list: [],
    profiles: [],
    platform_versions: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [dbMode, setDbMode] = useState('');
  const [dbms, setDbms] = useState('');
  const [profile, setProfile] = useState('');
  const [authorFilter, setAuthorFilter] = useState('');
  const [minCores, setMinCores] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('overall_index');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const hasActiveFilters = Boolean(
    search.trim() || dbMode || dbms || profile || authorFilter.trim() || minCores
  );

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRuns({
        status: 'approved',
        db_mode: dbMode || undefined,
        dbms: dbms || undefined,
        profile: profile || undefined,
        author_id: authorFilter.trim() || undefined,
        min_cores: minCores ? Number(minCores) : undefined,
        search: search.trim() || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        limit: 100,
      });
      setRuns(data.items);
      setTotal(data.total);
      setFacets(data.facets);
      if (onRunsLoaded && !hasActiveFilters) {
        onRunsLoaded(data.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить каталог замеров.');
    } finally {
      setLoading(false);
    }
  }, [
    dbMode,
    dbms,
    profile,
    authorFilter,
    minCores,
    search,
    sortBy,
    sortDir,
    hasActiveFilters,
    onRunsLoaded,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCatalog();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadCatalog, refreshTrigger]);

  function handleSort(field: SortField) {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  }

  function handleResetFilters() {
    setSearch('');
    setDbMode('');
    setDbms('');
    setProfile('');
    setAuthorFilter('');
    setMinCores('');
  }

  async function handleDownload(e: React.MouseEvent, runId: string) {
    e.stopPropagation();
    setDownloadingId(runId);
    try {
      await downloadRunJson(runId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка скачивания JSON.');
    } finally {
      setDownloadingId(null);
    }
  }

  const summary = useMemo(() => {
    const topIndex = runs.reduce((max, r) => Math.max(max, r.overall_index), 0);
    const topTpc = runs.reduce((max, r) => Math.max(max, r.tpc1c_score ?? 0), 0);
    const latestPlatform = facets.platform_versions[0] ?? '—';
    return { topIndex, topTpc, latestPlatform };
  }, [runs, facets.platform_versions]);

  function renderSortIcon(field: SortField) {
    if (sortBy !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />;
    }
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
    ) : (
      <ArrowUp className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Intro + Summary KPI Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Каталог одобренных замеров
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Верифицированные результаты 1C Bottleneck Benchmark (BenchmarkRun/1) для сравнения
            производительности стендов и прямого импорта JSON в 1С:Предприятие.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
          <div className="bg-white px-4 py-2.5">
            <div className="text-xs text-slate-500">В выборке</div>
            <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {total}
            </div>
          </div>
          <div className="bg-white px-4 py-2.5">
            <div className="text-xs text-slate-500">Макс. индекс</div>
            <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {summary.topIndex > 0 ? summary.topIndex.toLocaleString('ru-RU') : '—'}
            </div>
          </div>
          <div className="bg-white px-4 py-2.5">
            <div className="text-xs text-slate-500">Макс. TPC-1C</div>
            <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {summary.topTpc > 0 ? summary.topTpc.toFixed(1) : '—'}
            </div>
          </div>
          <div className="bg-white px-4 py-2.5">
            <div className="text-xs text-slate-500">Платформа</div>
            <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900 pt-0.5">
              {summary.latestPlatform}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <section
        aria-label="Фильтры каталога замеров"
        className="bg-white border border-slate-200 rounded-lg p-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="catalog-search" className="block text-xs font-medium text-slate-600 mb-1">
              Поиск по процессору, заметке или автору
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="catalog-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Например: Xeon, Ryzen, NVMe, 8.5…"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-db-mode" className="block text-xs font-medium text-slate-600 mb-1">
              Режим ИБ
            </label>
            <select
              id="filter-db-mode"
              value={dbMode}
              onChange={(e) => setDbMode(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            >
              <option value="">Все режимы</option>
              {facets.db_modes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-dbms" className="block text-xs font-medium text-slate-600 mb-1">
              СУБД
            </label>
            <select
              id="filter-dbms"
              value={dbms}
              onChange={(e) => setDbms(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            >
              <option value="">Все СУБД</option>
              {facets.dbms_list.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-profile" className="block text-xs font-medium text-slate-600 mb-1">
              Профиль
            </label>
            <select
              id="filter-profile"
              value={profile}
              onChange={(e) => setProfile(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            >
              <option value="">Все профили</option>
              {facets.profiles.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-author" className="block text-xs font-medium text-slate-600 mb-1">
              Автор / Мин. ядер
            </label>
            <div className="flex items-center gap-2">
              <input
                id="filter-author"
                type="text"
                value={authorFilter}
                onChange={(e) => setAuthorFilter(e.target.value)}
                placeholder="Автор"
                className="w-full min-w-0 px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              <select
                aria-label="Минимум физических ядер"
                value={minCores}
                onChange={(e) => setMinCores(e.target.value)}
                className="w-20 shrink-0 px-2 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              >
                <option value="">Ядра</option>
                <option value="8">8+</option>
                <option value="16">16+</option>
                <option value="24">24+</option>
                <option value="32">32+</option>
              </select>
            </div>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Найдено записей: {total}</span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:text-blue-900"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Сбросить фильтры</span>
            </button>
          </div>
        )}
      </section>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center justify-between gap-4"
        >
          <p className="text-sm text-red-800">{error}</p>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            className="px-3 py-1.5 text-xs font-medium text-red-800 bg-white border border-red-300 hover:bg-red-50 rounded-md shrink-0"
          >
            Повторить
          </button>
        </div>
      )}

      {/* Data Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 pl-4 pr-2 w-10" aria-label="Выбор для сравнения">
                  <span className="sr-only">Сравнить</span>
                </th>
                <th className="py-3 px-3">Процессор и описание стенда</th>
                <th className="py-3 px-3 whitespace-nowrap">Режим ИБ / СУБД</th>
                <th className="py-3 px-3 whitespace-nowrap">Платформа / Профиль</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('physical_cores')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Ядра / ОЗУ</span>
                    {renderSortIcon('physical_cores')}
                  </button>
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('overall_index')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Общий индекс</span>
                    {renderSortIcon('overall_index')}
                  </button>
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('tpc1c_score')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>TPC-1C</span>
                    {renderSortIcon('tpc1c_score')}
                  </button>
                </th>
                <th className="py-3 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('created_at')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Автор / Дата</span>
                    {renderSortIcon('created_at')}
                  </button>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Экспорт</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 text-sm">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3.5 pl-4 pr-2">
                      <div className="h-4 w-4 bg-slate-200 rounded" />
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="h-4 w-56 bg-slate-200 rounded" />
                      <div className="mt-1.5 h-3 w-72 bg-slate-100 rounded" />
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="h-4 w-28 bg-slate-200 rounded" />
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="h-4 w-24 bg-slate-200 rounded" />
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="h-4 w-20 bg-slate-200 rounded ml-auto" />
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="h-4 w-16 bg-slate-200 rounded ml-auto" />
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="h-4 w-12 bg-slate-200 rounded ml-auto" />
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="h-4 w-28 bg-slate-200 rounded" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="h-7 w-24 bg-slate-200 rounded ml-auto" />
                    </td>
                  </tr>
                ))
              ) : runs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-6 text-center">
                    <p className="text-sm font-medium text-slate-800">
                      По выбранным условиям замеров не найдено.
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Измените фильтры или отправьте новый замер через HTTP API.
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="mt-4 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                      >
                        Сбросить фильтры
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                runs.map((run) => {
                  const isSelected = compareIds.includes(run.id);
                  const checkboxDisabled = !isSelected && compareIds.length >= 4;
                  return (
                    <tr
                      key={run.id}
                      onClick={() => onInspectRun(run)}
                      className={`cursor-pointer ${
                        isSelected ? 'bg-blue-50/50 hover:bg-blue-50/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className="py-3 pl-4 pr-2 align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={checkboxDisabled}
                          onChange={() => onToggleCompare(run.id)}
                          aria-label={`Выбрать стенд ${run.cpu_model} (${run.id.slice(0, 8)}) для сравнения`}
                          className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 disabled:opacity-40 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 max-w-sm">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectRun(run);
                          }}
                          className="text-left font-semibold text-slate-900 hover:text-blue-700 block truncate max-w-full focus-visible:outline-none focus-visible:underline"
                        >
                          {run.cpu_model}
                        </button>
                        {run.note || run.virtualization || run.board_model ? (
                          <p
                            className="mt-0.5 text-xs text-slate-500 truncate max-w-sm"
                            title={[run.note, run.virtualization, run.board_model]
                              .filter(Boolean)
                              .join(' · ')}
                          >
                            {[run.note, run.virtualization, run.board_model]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-slate-900 font-medium">
                          {cleanDbms(run.dbms, run.db_mode)}
                        </div>
                        <div className="text-xs text-slate-500">{run.db_mode}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono text-xs text-slate-900">
                          {run.platform_version}
                        </div>
                        <div className="text-xs text-slate-500">
                          {run.profile}
                          {run.results_count && run.results_count > 0 ? (
                            <span className="font-mono text-slate-400">
                              {' · '}
                              {run.measured_count !== null && run.measured_count !== undefined
                                ? `${run.measured_count}/${run.results_count}`
                                : `${run.results_count} пр.`}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <div className="text-slate-900">
                          {run.physical_cores > 0
                            ? `${run.physical_cores}c / ${run.logical_cores}t`
                            : '—'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {run.memory_mb > 0 ? formatMemoryGb(run.memory_mb) : '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <span className="text-base font-bold text-slate-900">
                          {run.overall_index.toLocaleString('ru-RU')}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <span className="font-semibold text-slate-800">
                          {run.tpc1c_score !== null ? run.tpc1c_score.toFixed(1) : '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-800 truncate max-w-[160px]">
                          {run.author_id}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {formatUtcDate(run.created_at)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={downloadingId === run.id}
                          onClick={(e) => void handleDownload(e, run.id)}
                          aria-label={`Скачать JSON замера ${run.id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:border-blue-600 hover:text-blue-700 rounded-md whitespace-nowrap disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{downloadingId === run.id ? 'Загрузка…' : 'Скачать JSON'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sticky Comparison Action Bar */}
      {compareIds.length > 0 && (
        <div
          role="region"
          aria-label="Панель сравнения стендов"
          className="sticky bottom-4 z-30 bg-slate-900 text-white rounded-lg border border-slate-800 shadow-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-sm">
            <GitCompareArrows className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
            <span>
              Выбрано для сравнения:{' '}
              <strong className="font-mono tabular-nums">{compareIds.length}</strong> из 4
              {compareIds.length === 1 && (
                <span className="text-slate-400 text-xs ml-2 hidden sm:inline">
                  (выберите ещё минимум 1 стенд)
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClearCompare}
              className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white rounded-md"
            >
              Сбросить
            </button>
            <button
              type="button"
              disabled={compareIds.length < 2}
              onClick={onOpenCompare}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-md whitespace-nowrap"
            >
              Сравнить стенды
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
