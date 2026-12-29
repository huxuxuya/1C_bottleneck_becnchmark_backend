import { Check, Eye, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { approveRun, fetchRuns, rejectRun } from '../api/client';
import { formatMemoryGb, formatUtcDate } from '../shared/benchmarkParser';
import type { BenchmarkRunCard, RunStatus } from '../shared/types';

interface ModerationViewProps {
  idToken: string;
  onInspectRun: (run: BenchmarkRunCard) => void;
  onModerationChanged: () => void;
  refreshTrigger: number;
}

const STATUS_TABS: Array<{ value: RunStatus | 'all'; label: string }> = [
  { value: 'pending', label: 'На модерации' },
  { value: 'approved', label: 'Одобренные' },
  { value: 'rejected', label: 'Отклонённые' },
  { value: 'all', label: 'Все' },
];

export function ModerationView({
  idToken,
  onInspectRun,
  onModerationChanged,
  refreshTrigger,
}: ModerationViewProps) {
  const [statusFilter, setStatusFilter] = useState<RunStatus | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [runs, setRuns] = useState<BenchmarkRunCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectDraftId, setRejectDraftId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRuns(
        {
          status: statusFilter,
          search: search.trim() || undefined,
          sort_by: 'created_at',
          sort_dir: 'desc',
          limit: 100,
        },
        idToken
      );
      setRuns(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить очередь модерации.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, idToken]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, refreshTrigger]);

  async function handleQuickApprove(run: BenchmarkRunCard) {
    setBusyId(run.id);
    setError(null);
    try {
      await approveRun(run.id, idToken);
      onModerationChanged();
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка одобрения замера.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmReject(run: BenchmarkRunCard) {
    setBusyId(run.id);
    setError(null);
    try {
      await rejectRun(run.id, idToken, rejectReason);
      setRejectDraftId(null);
      setRejectReason('');
      onModerationChanged();
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отклонения замера.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Модерация замеров
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Проверьте состав оборудования, заметку и сырой JSON перед публикацией прогона в
            публичном каталоге.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadQueue()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md self-start sm:self-auto whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Обновить очередь</span>
        </button>
      </div>

      {/* Segmented Status Bar + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div
          role="tablist"
          aria-label="Фильтр по статусу модерации"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start overflow-x-auto max-w-full"
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.value}
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                statusFilter === tab.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="sm:w-72">
          <label htmlFor="moderation-search" className="sr-only">
            Поиск в очереди модерации
          </label>
          <input
            id="moderation-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по автору, CPU, ID…"
            className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Moderation List */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {loading ? (
          <div className="p-8 text-sm text-slate-500">Загрузка замеров…</div>
        ) : runs.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">
              {statusFilter === 'pending'
                ? 'Очередь модерации пуста — новых замеров нет.'
                : 'Замеров с выбранным статусом не найдено.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Новые публикации через POST /api/runs автоматически попадают сюда со статусом pending.
            </p>
          </div>
        ) : (
          runs.map((run) => {
            const isRejectOpen = rejectDraftId === run.id;
            const statusText =
              run.status === 'approved'
                ? 'Одобрен'
                : run.status === 'rejected'
                  ? 'Отклонён'
                  : 'Ожидает проверки';
            const statusColor =
              run.status === 'approved'
                ? 'text-emerald-700'
                : run.status === 'rejected'
                  ? 'text-red-700'
                  : 'text-amber-700';

            return (
              <article key={run.id} className="p-5 hover:bg-slate-50/50">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-600">{run.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">{run.author_id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatUtcDate(run.created_at)}</span>
                    </div>

                    <h2 className="text-base font-bold text-slate-900">{run.cpu_model}</h2>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>{run.db_mode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-800">{run.dbms}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">1С {run.platform_version}</span>
                      <span aria-hidden="true">·</span>
                      <span>Профиль: {run.profile}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {run.physical_cores}c/{run.logical_cores}t · {formatMemoryGb(run.memory_mb)}
                      </span>
                    </div>

                    {run.note && <p className="text-sm text-slate-700 pt-1">{run.note}</p>}
                    {run.rejection_reason && (
                      <p className="text-xs text-red-700 pt-0.5">
                        Причина отклонения: {run.rejection_reason}
                      </p>
                    )}
                  </div>

                  {/* Metrics & Moderation Actions */}
                  <div className="flex flex-wrap lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0">
                    <div className="flex items-baseline gap-5 font-mono tabular-nums">
                      <div className="text-right">
                        <div className="text-[11px] font-sans text-slate-500">Индекс</div>
                        <div className="text-lg font-bold text-slate-900">
                          {run.overall_index.toLocaleString('ru-RU')}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] font-sans text-slate-500">TPC-1C</div>
                        <div className="text-base font-semibold text-slate-800">
                          {run.tpc1c_score !== null ? run.tpc1c_score.toFixed(1) : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectRun(run)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>JSON и детали</span>
                      </button>

                      {!run.is_reference && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === run.id}
                            onClick={() => void handleQuickApprove(run)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Одобрить</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === run.id}
                            onClick={() => {
                              setRejectDraftId(isRejectOpen ? null : run.id);
                              setRejectReason(run.rejection_reason ?? '');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50 rounded-md whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Отклонить</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline optional rejection reason confirmation */}
                {isRejectOpen && (
                  <div className="mt-4 pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <label htmlFor={`reject-reason-${run.id}`} className="sr-only">
                      Причина отклонения
                    </label>
                    <input
                      id={`reject-reason-${run.id}`}
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      maxLength={500}
                      placeholder="Причина отклонения (опционально, например: неполный прогон или дубль)"
                      className="flex-1 px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-600 focus:border-red-600"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setRejectDraftId(null);
                          setRejectReason('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        disabled={busyId === run.id}
                        onClick={() => void handleConfirmReject(run)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                      >
                        Подтвердить отклонение
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
