import { Check, Copy, RefreshCw, Send } from 'lucide-react';
import { useState } from 'react';
import {
  ApiError,
  getApiBaseUrl,
  isDirectFirestoreMode,
  submitBenchmarkRun,
} from '../api/client';
import type { SubmitRunRequest } from '../shared/types';

interface ApiDocsViewProps {
  onRunSubmitted: () => void;
}

function generateRunUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `run-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export function ApiDocsView({ onRunSubmitted }: ApiDocsViewProps) {
  const configuredApiBase = getApiBaseUrl();
  const directMode = isDirectFirestoreMode();
  const origin =
    configuredApiBase ||
    (directMode
      ? 'https://<ваш-cloud-run-backend>.run.app'
      : typeof window !== 'undefined'
        ? window.location.origin
        : 'https://your-app.run.app');

  // Interactive test submission form state
  const [runId, setRunId] = useState(() => generateRunUuid());
  const [authorId, setAuthorId] = useState('ivan@example.com');
  const [note, setNote] = useState('Xeon Gold 6338, NVMe, PostgreSQL 16');
  const [dbMode, setDbMode] = useState('Клиент-серверный');
  const [dbms, setDbms] = useState('PostgreSQL 16');
  const [platformVersion, setPlatformVersion] = useState('8.5.1.1529');
  const [profile, setProfile] = useState('Полная');
  const [cpuModel, setCpuModel] = useState('Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz');
  const [physicalCores, setPhysicalCores] = useState('32');
  const [logicalCores, setLogicalCores] = useState('64');
  const [memoryMb, setMemoryMb] = useState('131072');
  const [overallIndex, setOverallIndex] = useState('2755');
  const [tpc1cScore, setTpc1cScore] = useState('48.2');
  const [apiKey, setApiKey] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<{ id: string; status: string } | null>(null);
  const [submitError, setSubmitError] = useState<{ message: string; details?: string[] } | null>(null);
  const [copiedBlock, setCopiedBlock] = useState<'curl' | 'bsl' | null>(null);

  const curlExample = `curl -X POST "${origin}/api/runs" \\
  -H "Content-Type: application/json" \\
  -d '{
    "author_id": "ivan@example.com",
    "note": "Xeon Gold, NVMe, PostgreSQL 16",
    "summary": {
      "db_mode": "Клиент-серверный",
      "dbms": "PostgreSQL",
      "profile": "Полная",
      "overall_index": 2755,
      "tpc1c_score": 48.2
    },
    "payload": {
      "СхемаОбмена": "BenchmarkRun/1",
      "ИдентификаторПрогона": "550e8400-e29b-41d4-a716-446655440000",
      "СтатусПрогона": "ЗавершенУспешно",
      "Результаты": [
        { "Код": "CPU_BSL", "Тест": "Вычисления 1С", "Индекс": 2755, "ДлительностьМс": 1850 }
      ],
      "ПаспортаСистем": {
        "Сервер": {
          "Процессор": "Intel Xeon Gold 6338",
          "ФизическихЯдер": 32,
          "ЛогическихЯдер": 64,
          "ОперативнаяПамятьМБ": 131072,
          "ВерсияПлатформы": "8.5.1.1529"
        }
      }
    }
  }'`;

  const bslExample = `Защита = Новый ЗащищенноеСоединениеOpenSSL();
Соединение = Новый HTTPСоединение(
    "${origin.replace(/^https?:\/\//, '')}", , , , , 30, Защита);

Запрос = Новый HTTPЗапрос("/api/runs");
Запрос.Заголовки.Вставить("Content-Type", "application/json; charset=utf-8");
// При включённом ключе на сервере:
// Запрос.Заголовки.Вставить("X-API-Key", КлючДоступа);

Запрос.УстановитьТелоИзСтроки(
    ТекстJSON,
    КодировкаТекста.UTF8,
    ИспользованиеByteOrderMark.НеИспользовать);

Ответ = Соединение.ОтправитьДляОбработки(Запрос);
// 201 Created -> { "id": "...", "status": "pending" }`;

  async function handleCopy(kind: 'curl' | 'bsl', text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBlock(kind);
      setTimeout(() => setCopiedBlock(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitSuccess(null);
    setSubmitError(null);

    const parsedIndex = Number(overallIndex);
    const parsedTpc = tpc1cScore.trim() === '' ? null : Number(tpc1cScore);
    const nowIso = new Date().toISOString();

    const body: SubmitRunRequest = {
      author_id: authorId,
      note,
      summary: {
        db_mode: dbMode,
        dbms,
        platform_version: platformVersion,
        profile,
        cpu_model: cpuModel,
        physical_cores: Number(physicalCores) || 0,
        logical_cores: Number(logicalCores) || 0,
        memory_mb: Number(memoryMb) || 0,
        overall_index: Number.isFinite(parsedIndex) ? parsedIndex : 0,
        tpc1c_score: parsedTpc !== null && Number.isFinite(parsedTpc) ? parsedTpc : null,
      },
      payload: {
        СхемаОбмена: 'BenchmarkRun/1',
        ИдентификаторПрогона: runId.trim(),
        СтатусПрогона: 'ЗавершенУспешно',
        НачалоUtc: nowIso,
        КонецUtc: nowIso,
        Профиль: profile,
        РежимИБ: dbMode,
        СУБД: dbms,
        ВерсияПлатформы: platformVersion,
        ОбщийИндекс: Number.isFinite(parsedIndex) ? parsedIndex : 0,
        TPC1C: parsedTpc !== null && Number.isFinite(parsedTpc) ? parsedTpc : null,
        Результаты: [
          {
            Код: 'CPU_BSL',
            Тест: 'Вычисления встроенного языка 1С',
            Индекс: Number.isFinite(parsedIndex) ? parsedIndex : 0,
            ДлительностьМс: 1640,
            Единица: 'баллы',
          },
          {
            Код: 'DB_QUERY',
            Тест: 'Сложные запросы с временными таблицами',
            Индекс: Number.isFinite(parsedIndex) ? Math.round(parsedIndex * 0.96) : 0,
            ДлительностьМс: 2450,
            Единица: 'баллы',
          },
          ...(parsedTpc !== null && Number.isFinite(parsedTpc)
            ? [
                {
                  Код: 'TPC_1C',
                  Тест: 'Интегральный индекс TPC-1C',
                  Индекс: parsedTpc,
                  ДлительностьМс: 19200,
                  Единица: 'TPC-1C',
                },
              ]
            : []),
        ],
        ПаспортаСистем: {
          Сервер: {
            Процессор: cpuModel.trim(),
            ФизическихЯдер: Number(physicalCores) || 0,
            ЛогическихЯдер: Number(logicalCores) || 0,
            ОперативнаяПамятьМБ: Number(memoryMb) || 0,
            ВерсияПлатформы: platformVersion.trim(),
            СУБД: dbms.trim(),
            РежимИБ: dbMode,
          },
        },
        ДиагностикаГостя: {
          Источник: 'Веб-форма тестирования HTTP API',
        },
      },
    };

    try {
      const res = await submitBenchmarkRun(body, apiKey);
      setSubmitSuccess(res);
      onRunSubmitted();
    } catch (err) {
      if (err instanceof ApiError) {
        setSubmitError({ message: err.message, details: err.details });
      } else {
        setSubmitError({
          message: err instanceof Error ? err.message : 'Ошибка отправки замера.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          HTTP API и интеграция с 1С
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-3xl">
          Открытый JSON API с поддержкой CORS для публикации замеров BenchmarkRun/1 напрямую из
          обработки 1C Bottleneck Benchmark и загрузки одобренных эталонов обратно в базу.
        </p>
        {directMode && (
          <p className="mt-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-md px-3.5 py-2.5 max-w-3xl">
            Веб-интерфейс сейчас работает в статическом режиме GitHub Pages (прямой доступ к
            Firestore). Для отправки замеров из 1С по HTTP укажите адрес развёрнутого Cloud Run
            бэкенда (или задайте переменную репозитория{' '}
            <span className="font-mono text-slate-800">VITE_API_BASE_URL</span> в GitHub Actions).
          </p>
        )}
      </div>

      {/* Endpoints Overview */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Конечные точки HTTP API</h2>
          <span className="text-xs font-mono text-slate-500">{origin}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-5">Метод и путь</th>
                <th className="py-2.5 px-4">Доступ</th>
                <th className="py-2.5 px-5">Назначение и параметры</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                  POST /api/runs
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Публичный · Rate Limit · опц. X-API-Key
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Публикация замера из 1С (до 10 МБ, автоматическое gzip-сжатие в хранилище).
                  Возвращает 201 Created со статусом pending или 409 Conflict при дубле id.
                </td>
              </tr>
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                  GET /api/runs
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Публичный (approved) / Админ (all)
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Лёгкий список карточек без payload_json. Фильтры: db_mode, dbms, profile,
                  author_id, platform_version, min_cores, search, sort_by, sort_dir, limit, offset.
                </td>
              </tr>
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                  GET /api/runs/{'{id}'}/analysis
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Публичный (approved) / Админ (любой)
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Компактная предрассчитанная выжимка (~30 КБ) для мгновенного сравнения стендов и
                  разбора проб/guest/1 без скачивания мегабайтного JSON.
                </td>
              </tr>
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                  GET /api/runs/{'{id}'}
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Публичный (approved) / Админ (любой)
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Скачивание полного побайтово неизменённого JSON BenchmarkRun/1 для импорта в 1С.
                </td>
              </tr>
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-amber-700 whitespace-nowrap">
                  POST /api/runs/{'{id}'}/approve
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Bearer Firebase ID Token (ADMIN_EMAILS)
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Одобрение замера модератором и публикация в общем каталоге.
                </td>
              </tr>
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-red-700 whitespace-nowrap">
                  POST /api/runs/{'{id}'}/reject
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Bearer Firebase ID Token (ADMIN_EMAILS)
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Отклонение замера с опциональным полем reason в теле запроса.
                </td>
              </tr>
              <tr>
                <td className="py-3 px-5 font-mono text-xs font-semibold text-red-700 whitespace-nowrap">
                  DELETE /api/runs/{'{id}'}
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Bearer Firebase ID Token (ADMIN_EMAILS)
                </td>
                <td className="py-3 px-5 text-xs text-slate-700">
                  Безвозвратное каскадное удаление замера вместе со всеми сегментами payload_chunks и
                  документом analysis/v1.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Two-Column Split: Interactive Submission Form + Code Snippets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Interactive Test Submission Form */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Отправить тестовый замер (POST /api/runs)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Отправляет реальный документ BenchmarkRun/1 в очередь модерации (pending) с проверкой
            схемы и защитой от дублей по ИдентификаторПрогона.
          </p>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="submit-author" className="block text-xs font-medium text-slate-700 mb-1">
                  Автор (author_id) *
                </label>
                <input
                  id="submit-author"
                  type="text"
                  required
                  value={authorId}
                  onChange={(e) => setAuthorId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="submit-run-id" className="block text-xs font-medium text-slate-700 mb-1">
                  ИдентификаторПрогона (UUID) *
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="submit-run-id"
                    type="text"
                    required
                    value={runId}
                    onChange={(e) => setRunId(e.target.value)}
                    className="w-full min-w-0 px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setRunId(generateRunUuid())}
                    aria-label="Сгенерировать новый UUID прогона"
                    className="px-2.5 py-2 text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-md shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="submit-cpu" className="block text-xs font-medium text-slate-700 mb-1">
                Процессор (ПаспортаСистем.Сервер)
              </label>
              <input
                id="submit-cpu"
                type="text"
                value={cpuModel}
                onChange={(e) => setCpuModel(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="submit-db-mode" className="block text-xs font-medium text-slate-700 mb-1">
                  Режим ИБ
                </label>
                <select
                  id="submit-db-mode"
                  value={dbMode}
                  onChange={(e) => setDbMode(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="Клиент-серверный">Клиент-серверный</option>
                  <option value="Файловый">Файловый</option>
                </select>
              </div>
              <div>
                <label htmlFor="submit-dbms" className="block text-xs font-medium text-slate-700 mb-1">
                  СУБД
                </label>
                <input
                  id="submit-dbms"
                  type="text"
                  value={dbms}
                  onChange={(e) => setDbms(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="submit-platform" className="block text-xs font-medium text-slate-700 mb-1">
                  Платформа
                </label>
                <input
                  id="submit-platform"
                  type="text"
                  value={platformVersion}
                  onChange={(e) => setPlatformVersion(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="submit-profile" className="block text-xs font-medium text-slate-700 mb-1">
                  Профиль
                </label>
                <select
                  id="submit-profile"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="Полная">Полная</option>
                  <option value="Быстрая">Быстрая</option>
                  <option value="Нагруз.">Нагруз.</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label htmlFor="submit-pcores" className="block text-xs font-medium text-slate-700 mb-1">
                  Физ. ядра
                </label>
                <input
                  id="submit-pcores"
                  type="number"
                  min={0}
                  value={physicalCores}
                  onChange={(e) => setPhysicalCores(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="submit-lcores" className="block text-xs font-medium text-slate-700 mb-1">
                  Лог. ядра
                </label>
                <input
                  id="submit-lcores"
                  type="number"
                  min={0}
                  value={logicalCores}
                  onChange={(e) => setLogicalCores(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="submit-mem" className="block text-xs font-medium text-slate-700 mb-1">
                  ОЗУ, МБ
                </label>
                <input
                  id="submit-mem"
                  type="number"
                  min={0}
                  value={memoryMb}
                  onChange={(e) => setMemoryMb(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="submit-index" className="block text-xs font-medium text-slate-700 mb-1">
                  Индекс
                </label>
                <input
                  id="submit-index"
                  type="number"
                  step="0.1"
                  min={0}
                  value={overallIndex}
                  onChange={(e) => setOverallIndex(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="submit-tpc" className="block text-xs font-medium text-slate-700 mb-1">
                  TPC-1C
                </label>
                <input
                  id="submit-tpc"
                  type="number"
                  step="0.1"
                  min={0}
                  value={tpc1cScore}
                  onChange={(e) => setTpc1cScore(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="submit-note" className="block text-xs font-medium text-slate-700 mb-1">
                  Заметка о стенде
                </label>
                <input
                  id="submit-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="submit-apikey" className="block text-xs font-medium text-slate-700 mb-1">
                  X-API-Key (опц.)
                </label>
                <input
                  id="submit-apikey"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Если задан"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>

            {submitError && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                <div className="font-semibold">{submitError.message}</div>
                {submitError.details && submitError.details.length > 0 && (
                  <ul className="mt-1 list-disc list-inside space-y-0.5">
                    {submitError.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {submitSuccess && (
              <div
                role="status"
                className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900"
              >
                <span className="font-semibold">201 Created:</span> замер{' '}
                <span className="font-mono">{submitSuccess.id}</span> принят со статусом{' '}
                <span className="font-mono font-semibold">{submitSuccess.status}</span> и ожидает
                одобрения модератором.
              </div>
            )}

            <div className="pt-1 flex items-center justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Отправка…' : 'Отправить в POST /api/runs'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Code Examples */}
        <section className="lg:col-span-6 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Пример для 1С:Предприятие (BSL)</h3>
              <button
                type="button"
                onClick={() => void handleCopy('bsl', bslExample)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
              >
                {copiedBlock === 'bsl' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedBlock === 'bsl' ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
            <pre className="p-4 bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {bslExample}
            </pre>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Пример запроса cURL</h3>
              <button
                type="button"
                onClick={() => void handleCopy('curl', curlExample)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
              >
                {copiedBlock === 'curl' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedBlock === 'curl' ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
            <pre className="p-4 bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed max-h-72">
              {curlExample}
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
