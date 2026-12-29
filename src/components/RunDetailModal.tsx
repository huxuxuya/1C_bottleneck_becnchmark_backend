import { Check, Copy, Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { downloadRunJson, fetchRunEnvelope } from '../api/client';
import { formatMemoryGb, formatUtcDate } from '../shared/benchmarkParser';
import type { BenchmarkRunCard, BenchmarkRunEnvelope } from '../shared/types';

interface RunDetailModalProps {
  run: BenchmarkRunCard | null;
  idToken: string | null;
  canModerate: boolean;
  onClose: () => void;
  onApprove?: (id: string) => Promise<void>;
  onReject?: (id: string, reason: string) => Promise<void>;
}

function statusLabel(status: BenchmarkRunCard['status']): { text: string; className: string } {
  if (status === 'approved') return { text: 'Одобрен', className: 'text-emerald-700' };
  if (status === 'rejected') return { text: 'Отклонён', className: 'text-red-700' };
  return { text: 'На модерации', className: 'text-amber-700' };
}

export function RunDetailModal({
  run,
  idToken,
  canModerate,
  onClose,
  onApprove,
  onReject,
}: RunDetailModalProps) {
  const [envelope, setEnvelope] = useState<BenchmarkRunEnvelope | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionBusy, setActionBusy] = useState<'approve' | 'reject' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!run) {
      setEnvelope(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActionError(null);
    setRejectionReason(run.rejection_reason ?? '');

    fetchRunEnvelope(run.id, idToken)
      .then((data) => {
        if (!cancelled) setEnvelope(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить детали замера.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [run, idToken]);

  useEffect(() => {
    if (!run) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [run, onClose]);

  if (!run) return null;

  const meta = envelope?.meta ?? run;
  const payload = envelope?.payload ?? null;
  const rawJsonText = payload ? JSON.stringify(payload, null, 2) : '';
  const statusInfo = statusLabel(meta.status);
  const serverPassport = payload?.ПаспортаСистем?.Сервер ?? payload?.ПаспортаСистем?.Клиент ?? null;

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
      await downloadRunJson(meta.id, idToken);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось скачать JSON.');
    }
  }

  async function handleApproveClick() {
    if (!onApprove) return;
    setActionBusy('approve');
    setActionError(null);
    try {
      await onApprove(meta.id);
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
      await onReject(meta.id, rejectionReason);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ошибка при отклонении.');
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
      <div className="bg-white w-full max-w-3xl h-full flex flex-col border-l border-slate-200 overflow-hidden">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="run-detail-title" className="text-lg font-bold text-slate-900 truncate">
              {meta.cpu_model}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className={`font-semibold ${statusInfo.className}`}>{statusInfo.text}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{meta.id}</span>
              <span aria-hidden="true">·</span>
              <span>{meta.author_id}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatUtcDate(meta.created_at)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку замера"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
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
              <div className="text-xs text-slate-500">Ядра (физ / лог)</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {meta.physical_cores} / {meta.logical_cores}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Память ОЗУ</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {formatMemoryGb(meta.memory_mb)}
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

          {/* Stand Configuration Grid */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Конфигурация стенда</h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Режим ИБ</dt>
                <dd className="font-medium text-slate-900 text-right">{meta.db_mode}</dd>
              </div>
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">СУБД</dt>
                <dd className="font-medium text-slate-900 text-right">{meta.dbms}</dd>
              </div>
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Платформа 1С</dt>
                <dd className="font-mono text-slate-900 text-right">{meta.platform_version}</dd>
              </div>
              <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">Профиль</dt>
                <dd className="font-medium text-slate-900 text-right">{meta.profile}</dd>
              </div>
              {serverPassport?.ОС && (
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">ОС сервера</dt>
                  <dd className="text-slate-900 text-right">{String(serverPassport.ОС)}</dd>
                </div>
              )}
              {Boolean(serverPassport?.ДисковаяПодсистема) && (
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">Диски</dt>
                  <dd className="text-slate-900 text-right">
                    {String(serverPassport?.ДисковаяПодсистема)}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Payload Loading / Results Table / Raw JSON */}
          {loading ? (
            <div className="py-8 text-sm text-slate-500">Загрузка полного JSON замера…</div>
          ) : error ? (
            <div className="p-4 border border-red-200 bg-red-50 rounded-md text-sm text-red-700">
              {error}
            </div>
          ) : payload ? (
            <>
              <section>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Результаты тестов ({payload.Результаты.length})
                </h3>
                <div className="border border-slate-200 rounded-md overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-2 px-3">Тест</th>
                        <th className="py-2 px-3 text-right">Значение / Индекс</th>
                        <th className="py-2 px-3 text-right">Время, мс</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payload.Результаты.map((item, idx) => (
                        <tr key={`${item.Код ?? idx}`} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 text-slate-800">
                            <span className="font-medium">
                              {String(item.Тест ?? item.Имя ?? item.Код ?? `Тест ${idx + 1}`)}
                            </span>
                            {item.Код && (
                              <span className="ml-2 text-xs font-mono text-slate-400">
                                {String(item.Код)}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                            {item.Индекс !== undefined
                              ? item.Индекс
                              : item.Значение !== undefined
                                ? item.Значение
                                : '—'}
                            {item.Единица ? ` ${item.Единица}` : ''}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {item.ДлительностьМс !== undefined
                              ? Number(item.ДлительностьМс).toLocaleString('ru-RU')
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section>
                <div className="flex items-center justify-between gap-4 mb-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Исходный JSON (BenchmarkRun/1)
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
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
                <pre className="p-4 bg-slate-900 text-slate-100 text-xs font-mono rounded-md overflow-x-auto max-h-72 leading-relaxed">
                  {rawJsonText}
                </pre>
              </section>
            </>
          ) : null}
        </div>

        {/* Moderation Action Footer (Admin only, non-reference runs) */}
        {canModerate && !meta.is_reference && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 space-y-3">
            {actionError && (
              <p className="text-xs text-red-700 font-medium" role="alert">
                {actionError}
              </p>
            )}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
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
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={handleRejectClick}
                  className="px-4 py-2 text-sm font-medium text-red-700 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50 rounded-md whitespace-nowrap"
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
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
