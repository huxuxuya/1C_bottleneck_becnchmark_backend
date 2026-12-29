import type { BenchmarkPayloadV1, BenchmarkRunCard } from './types';

export interface SeedRunEntry {
  card: BenchmarkRunCard;
  payload: BenchmarkPayloadV1;
}

function buildSeed(params: {
  id: string;
  author_id: string;
  note: string;
  created_at: string;
  approved_at: string;
  approved_by: string;
  db_mode: string;
  dbms: string;
  platform_version: string;
  profile: string;
  cpu_model: string;
  physical_cores: number;
  logical_cores: number;
  memory_mb: number;
  overall_index: number;
  tpc1c_score: number | null;
  os: string;
  storage: string;
  results: Array<{ Код: string; Тест: string; Индекс: number; ДлительностьМс: number; Единица: string }>;
}): SeedRunEntry {
  const payload: BenchmarkPayloadV1 = {
    СхемаОбмена: 'BenchmarkRun/1',
    ИдентификаторПрогона: params.id,
    СтатусПрогона: 'ЗавершенУспешно',
    НачалоUtc: params.created_at,
    КонецUtc: params.created_at,
    Профиль: params.profile,
    РежимИБ: params.db_mode,
    СУБД: params.dbms,
    ВерсияПлатформы: params.platform_version,
    ОбщийИндекс: params.overall_index,
    TPC1C: params.tpc1c_score,
    Результаты: params.results,
    ПаспортаСистем: {
      Сервер: {
        Процессор: params.cpu_model,
        ФизическихЯдер: params.physical_cores,
        ЛогическихЯдер: params.logical_cores,
        ОперативнаяПамятьМБ: params.memory_mb,
        ВерсияПлатформы: params.platform_version,
        ОС: params.os,
        СУБД: params.dbms,
        РежимИБ: params.db_mode,
        ДисковаяПодсистема: params.storage,
      },
      Клиент: {
        Процессор: params.cpu_model,
        ФизическихЯдер: params.physical_cores,
        ЛогическихЯдер: params.logical_cores,
        ОперативнаяПамятьМБ: params.memory_mb,
        ВерсияПлатформы: params.platform_version,
        ОС: params.os,
      },
    },
    ДиагностикаГостя: {
      Виртуализация: params.storage.includes('VM') ? 'Обнаружена' : 'Физический хост',
      ЧастотаCPUМГц: 3600,
      СхемаПитания: 'Высокая производительность',
    },
  };

  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;

  const card: BenchmarkRunCard = {
    id: params.id,
    author_id: params.author_id,
    note: params.note,
    status: 'approved',
    rejection_reason: null,
    created_at: params.created_at,
    approved_at: params.approved_at,
    approved_by: params.approved_by,
    db_mode: params.db_mode,
    dbms: params.dbms,
    platform_version: params.platform_version,
    profile: params.profile,
    cpu_model: params.cpu_model,
    physical_cores: params.physical_cores,
    logical_cores: params.logical_cores,
    memory_mb: params.memory_mb,
    overall_index: params.overall_index,
    tpc1c_score: params.tpc1c_score,
    chunk_count: 1,
    payload_bytes: payloadBytes,
    schema_version: 'BenchmarkRun/1',
    results_count: params.results.length,
    is_reference: true,
  };

  return { card, payload };
}

export const REFERENCE_SEED_RUNS: SeedRunEntry[] = [
  buildSeed({
    id: 'ref-ryzen-7950x-pg16-001',
    author_id: 'dmitry.volkov@1c-perf.ru',
    note: 'AMD Ryzen 9 7950X, DDR5 128 ГБ, NVMe PCIe 4.0 RAID1, PostgreSQL 16 Pro (tuned shared_buffers=32GB)',
    created_at: '2026-12-22T09:14:00.000Z',
    approved_at: '2026-12-22T10:02:00.000Z',
    approved_by: 'fedorkept@gmail.com',
    db_mode: 'Клиент-серверный',
    dbms: 'PostgreSQL 16',
    platform_version: '8.5.1.1529',
    profile: 'Полная',
    cpu_model: 'AMD Ryzen 9 7950X 16-Core Processor',
    physical_cores: 16,
    logical_cores: 32,
    memory_mb: 131072,
    overall_index: 3420,
    tpc1c_score: 62.4,
    os: 'Ubuntu 24.04 LTS x86_64',
    storage: '2x Samsung PM9A3 NVMe RAID1',
    results: [
      { Код: 'CPU_BSL', Тест: 'Вычисления встроенного языка 1С', Индекс: 3680, ДлительностьМс: 1420, Единица: 'баллы' },
      { Код: 'DB_QUERY', Тест: 'Сложные запросы с временными таблицами', Индекс: 3390, ДлительностьМс: 2180, Единица: 'баллы' },
      { Код: 'DOC_POST', Тест: 'Массовое проведение документов (ERP)', Индекс: 3210, ДлительностьМс: 4890, Единица: 'баллы' },
      { Код: 'DISK_IO', Тест: 'Журнал регистрации и временные файлы', Индекс: 3400, ДлительностьМс: 950, Единица: 'баллы' },
      { Код: 'TPC_1C', Тест: 'Интегральный индекс TPC-1C (Гилёв)', Индекс: 62.4, ДлительностьМс: 18400, Единица: 'TPC-1C' },
    ],
  }),
  buildSeed({
    id: 'ref-epyc-9354p-mssql22-002',
    author_id: 'infra@erp-group.ru',
    note: 'Продакшн-кластер ERP: EPYC 9354P, MS SQL Server 2022 Enterprise, NVMe RAID10, tempdb на 8 файлов',
    created_at: '2026-12-20T14:40:00.000Z',
    approved_at: '2026-12-20T15:15:00.000Z',
    approved_by: 'fedorkept@gmail.com',
    db_mode: 'Клиент-серверный',
    dbms: 'MS SQL 2022',
    platform_version: '8.3.25.1374',
    profile: 'Нагруз.',
    cpu_model: 'AMD EPYC 9354P 32-Core Processor',
    physical_cores: 32,
    logical_cores: 64,
    memory_mb: 262144,
    overall_index: 3145,
    tpc1c_score: 56.8,
    os: 'Windows Server 2022 Datacenter',
    storage: '4x Micron 7450 PRO NVMe RAID10',
    results: [
      { Код: 'CPU_BSL', Тест: 'Вычисления встроенного языка 1С', Индекс: 2980, ДлительностьМс: 1710, Единица: 'баллы' },
      { Код: 'DB_QUERY', Тест: 'Сложные запросы с временными таблицами', Индекс: 3310, ДлительностьМс: 2040, Единица: 'баллы' },
      { Код: 'DOC_POST', Тест: 'Массовое проведение документов (ERP)', Индекс: 3240, ДлительностьМс: 4610, Единица: 'баллы' },
      { Код: 'LOCK_CONT', Тест: 'Многопоточная конкуренция блокировок', Индекс: 3050, ДлительностьМс: 3120, Единица: 'баллы' },
      { Код: 'TPC_1C', Тест: 'Интегральный индекс TPC-1C (Гилёв)', Индекс: 56.8, ДлительностьМс: 19900, Единица: 'TPC-1C' },
    ],
  }),
  buildSeed({
    id: 'ref-xeon-gold-6338-pg16-003',
    author_id: 'ivan@example.com',
    note: 'Xeon Gold 6338, NVMe, PostgreSQL 16 (стандартный стенд 1С-Кластер)',
    created_at: '2026-12-19T11:25:00.000Z',
    approved_at: '2026-12-19T12:00:00.000Z',
    approved_by: 'fedorkept@gmail.com',
    db_mode: 'Клиент-серверный',
    dbms: 'PostgreSQL 16',
    platform_version: '8.5.1.1529',
    profile: 'Полная',
    cpu_model: 'Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz',
    physical_cores: 32,
    logical_cores: 64,
    memory_mb: 131072,
    overall_index: 2755,
    tpc1c_score: 48.2,
    os: 'Astra Linux 1.8 Server',
    storage: '2x Intel D7-P5520 NVMe',
    results: [
      { Код: 'CPU_BSL', Тест: 'Вычисления встроенного языка 1С', Индекс: 2610, ДлительностьМс: 2020, Единица: 'баллы' },
      { Код: 'DB_QUERY', Тест: 'Сложные запросы с временными таблицами', Индекс: 2890, ДлительностьМс: 2590, Единица: 'баллы' },
      { Код: 'DOC_POST', Тест: 'Массовое проведение документов (ERP)', Индекс: 2765, ДлительностьМс: 5410, Единица: 'баллы' },
      { Код: 'DISK_IO', Тест: 'Журнал регистрации и временные файлы', Индекс: 2755, ДлительностьМс: 1280, Единица: 'баллы' },
      { Код: 'TPC_1C', Тест: 'Интегральный индекс TPC-1C (Гилёв)', Индекс: 48.2, ДлительностьМс: 22100, Единица: 'TPC-1C' },
    ],
  }),
  buildSeed({
    id: 'ref-core-i9-14900k-1cd-004',
    author_id: 'sergey.dev',
    note: 'Рабочая станция разработчика: Core i9-14900K, файловая база 1CD на Samsung 990 Pro',
    created_at: '2026-12-18T16:05:00.000Z',
    approved_at: '2026-12-18T16:40:00.000Z',
    approved_by: 'fedorkept@gmail.com',
    db_mode: 'Файловый',
    dbms: '1CD',
    platform_version: '8.5.1.1529',
    profile: 'Быстрая',
    cpu_model: 'Intel(R) Core(TM) i9-14900K',
    physical_cores: 24,
    logical_cores: 32,
    memory_mb: 65536,
    overall_index: 2510,
    tpc1c_score: 43.9,
    os: 'Windows 11 Pro 24H2',
    storage: 'Samsung 990 PRO 2TB NVMe',
    results: [
      { Код: 'CPU_BSL', Тест: 'Вычисления встроенного языка 1С', Индекс: 3910, ДлительностьМс: 1180, Единица: 'баллы' },
      { Код: 'DB_QUERY', Тест: 'Запросы файловой ИБ (1CD)', Индекс: 2140, ДлительностьМс: 3420, Единица: 'баллы' },
      { Код: 'DOC_POST', Тест: 'Проведение документов в монопольном режиме', Индекс: 1990, ДлительностьМс: 6150, Единица: 'баллы' },
      { Код: 'DISK_IO', Тест: 'Случайная запись 4K', Индекс: 2000, ДлительностьМс: 1520, Единица: 'баллы' },
    ],
  }),
  buildSeed({
    id: 'ref-xeon-silver-4314-pg15-005',
    author_id: 'ops@retail-chain.ru',
    note: 'Типовой сервер филиала: Xeon Silver 4314, SAS SSD, PostgreSQL 15 (1C сборка)',
    created_at: '2026-12-15T08:30:00.000Z',
    approved_at: '2026-12-15T09:10:00.000Z',
    approved_by: 'fedorkept@gmail.com',
    db_mode: 'Клиент-серверный',
    dbms: 'PostgreSQL 15',
    platform_version: '8.3.24.1667',
    profile: 'Быстрая',
    cpu_model: 'Intel(R) Xeon(R) Silver 4314 CPU @ 2.40GHz',
    physical_cores: 16,
    logical_cores: 32,
    memory_mb: 65536,
    overall_index: 1840,
    tpc1c_score: 31.6,
    os: 'Debian 12 Bookworm',
    storage: '2x Enterprise SAS SSD RAID1',
    results: [
      { Код: 'CPU_BSL', Тест: 'Вычисления встроенного языка 1С', Индекс: 1920, ДлительностьМс: 2710, Единица: 'баллы' },
      { Код: 'DB_QUERY', Тест: 'Сложные запросы с временными таблицами', Индекс: 1810, ДлительностьМс: 3880, Единица: 'баллы' },
      { Код: 'DOC_POST', Тест: 'Массовое проведение документов', Индекс: 1790, ДлительностьМс: 7340, Единица: 'баллы' },
    ],
  }),
  buildSeed({
    id: 'ref-m3-max-vm-1cd-006',
    author_id: 'alex.mac@studio1c.ru',
    note: 'Ноутбук архитектора: Apple M3 Max (Parallels ARM64 VM, 12 vCPU, 32 ГБ RAM), файловая ИБ',
    created_at: '2026-12-12T19:00:00.000Z',
    approved_at: '2026-12-12T20:10:00.000Z',
    approved_by: 'fedorkept@gmail.com',
    db_mode: 'Файловый',
    dbms: '1CD',
    platform_version: '8.3.25.1374',
    profile: 'Быстрая',
    cpu_model: 'Apple M3 Max (Virtual ARM64)',
    physical_cores: 12,
    logical_cores: 12,
    memory_mb: 32768,
    overall_index: 1695,
    tpc1c_score: null,
    os: 'Windows 11 ARM64 (Parallels VM)',
    storage: 'Apple Fabric NVMe (Virtual Disk VM)',
    results: [
      { Код: 'CPU_BSL', Тест: 'Вычисления встроенного языка 1С', Индекс: 2150, ДлительностьМс: 2380, Единица: 'баллы' },
      { Код: 'DB_QUERY', Тест: 'Запросы файловой ИБ (1CD)', Индекс: 1520, ДлительностьМс: 4410, Единица: 'баллы' },
      { Код: 'DISK_IO', Тест: 'Операции с файлом 1Cv8.1CD', Индекс: 1415, ДлительностьМс: 2290, Единица: 'баллы' },
    ],
  }),
];

export const REFERENCE_SEED_MAP = new Map<string, SeedRunEntry>(
  REFERENCE_SEED_RUNS.map((entry) => [entry.card.id, entry])
);
