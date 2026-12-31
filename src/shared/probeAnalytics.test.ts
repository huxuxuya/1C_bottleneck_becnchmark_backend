import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildComparisonMatrix,
  buildRunAnalysisSummary,
  computeMetricDelta,
  detectHigherIsBetter,
  extractGuestDiagnostics,
  normalizePayloadProbes,
  parseSystemPassport,
  resolveFriendlyCpuLabel,
} from './probeAnalytics';
import type { BenchmarkPayloadV1, BenchmarkRunEnvelope } from './types';

function makeEnvelope(
  id: string,
  overrides: {
    cpu?: string;
    platformVersion?: string;
    memoryMb?: number;
    overallIndex?: number;
    tpc1c?: number;
    bslNs?: number;
    bslStatus?: string;
    dbPointMs?: number;
    includeGuest?: boolean;
  }
): BenchmarkRunEnvelope {
  const passportStr = JSON.stringify({
    context: 'server',
    platformVersion: overrides.platformVersion ?? '8.5.1.1529',
    platformType: 'MacOS_x86_64',
    osVersion: 'Darwin 27.0.0 Darwin Kernel Version 27.0.0 RELEASE_ARM64_T6000',
    processor: overrides.cpu ?? 'x86_64',
    physicalCores: 10,
    logicalCores: 10,
    memoryMB: overrides.memoryMb ?? 16384,
  });

  const payload: BenchmarkPayloadV1 = {
    СхемаОбмена: 'BenchmarkRun/1',
    ИдентификаторПрогона: id,
    СтатусПрогона: 'Завершён',
    НачалоUtc: '2026-12-30T01:00:00Z',
    КонецUtc: '2026-12-30T01:05:00Z',
    ПаспортаСистем: {
      Сервер: passportStr,
    },
    Результаты: [
      {
        КодПробы: 'TPC_1C_EXPRESS',
        НаименованиеПробы: 'Экспресс-оценка TPC-1C',
        ЗначениеМетрики: overrides.tpc1c ?? 85.9,
        ЕдиницаИзмерения: 'баллы TPC-1C',
        ЦелевоеЗначение: 100,
        Баллы: overrides.tpc1c ?? 85.9,
        Статус: 'Измерено',
        Детали: 'Экспресс-прогон',
      },
      {
        КодПробы: 'BSL_ADAPTIVE_SPEED',
        НаименованиеПробы: 'Скорость адаптивного BSL',
        ЗначениеМетрики: overrides.bslNs ?? 1835,
        ЕдиницаИзмерения: 'нс/итер',
        ЦелевоеЗначение: 500,
        Баллы: 27,
        Статус: overrides.bslStatus ?? 'УзкоеМесто',
        Детали: 'Под Rosetta',
      },
      {
        КодПробы: 'DB_POINT_QUERY',
        НаименованиеПробы: 'Точечный запрос к БД',
        ЗначениеМетрики: overrides.dbPointMs ?? 12.5,
        ЕдиницаИзмерения: 'мс',
        ЦелевоеЗначение: 10,
        Баллы: 80,
        Статус: 'ОК',
        Детали: '1000 чтений',
      },
      {
        КодПробы: 'NET_PING_UNAVAIL',
        НаименованиеПробы: 'Сетевой пинг',
        ЗначениеМетрики: 0,
        ЕдиницаИзмерения: 'мс',
        Статус: 'Недоступно в BSL',
      },
    ],
    ДиагностикаГостя: overrides.includeGuest
      ? {
          ВерсияКонтракта: 'guest/1',
          Паспорт: {
            ВерсияКонтракта: 'guest-passport/1',
            ВерсияМетодики: '0.0.3',
            ВерсияПлатформы: overrides.platformVersion ?? '8.5.1.1529',
            РежимИБ: 'Файловый',
            ТипСУБД: '1CD',
            МасштабНагрузки: 2,
            УзелИсполнения: 'Локальный',
            КоличествоДоступныхПроверок: 31,
            Доступность: {
              NativeAPIСервер: { Состояние: 'Недоступно' },
            },
            РасхожденияПаспортов: ['x86_64 на ARM64_T6000'],
          },
          Выводы: [
            {
              Идентификатор: 'f-ok',
              КодПравила: 'R2',
              СостояниеДанных: 'Норма',
              Операция: 'Запрос БД',
              Значение: 12.5,
              Бюджет: 20,
              Единица: 'мс',
            },
            {
              Идентификатор: 'f-dev',
              КодПравила: 'R1',
              СостояниеДанных: 'Отклонение',
              УверенностьЛокализации: 'Высокая',
              ИзмеренныйУчасток: 'BSL',
              Операция: 'Адаптивный цикл',
              Значение: 1835,
              Бюджет: 500,
              Единица: 'нс/итер',
              Гипотеза: 'Эмуляция Rosetta замедляет CPU-цикл',
              Альтернативы: ['Троттлинг CPU'],
              Адресат: 'Администратор ОС',
            },
            {
              Идентификатор: 'f-unavail',
              КодПравила: 'R9',
              СостояниеДанных: 'Недоступно',
            },
          ],
          ПланДиагностики: {
            Решение: 'План',
            ПланПолный: true,
            Причина: 'Требуется подтверждение нативной сборки',
            Шаги: [
              {
                ИдентификаторШага: 's1',
                КодПравила: 'R1',
                КодДоступнойПроверки: 'CHECK_CPU_NATIVE',
                ГипотезыРазличаемые: ['Rosetta', 'Троттлинг'],
                ОпровергающееНаблюдение: 'Скорость не выросла на ARM64-сборке',
                Адресат: 'Инженер 1С',
                ПредельноеВремяСекунд: 30,
              },
            ],
            НеВключённыеВетки: [{ code: 'x' }, { code: 'y' }],
          },
          ОграниченияАдаптации: ['Файловый режим ограничивает замеры СУБД'],
        }
      : undefined,
  };

  return {
    meta: {
      id,
      author_id: 'tester@example.com',
      note: 'Тестовый стенд',
      status: 'approved',
      created_at: '2026-12-30T01:05:00Z',
      approved_at: '2026-12-30T01:10:00Z',
      approved_by: 'admin@example.com',
      rejection_reason: null,
      db_mode: 'Файловый',
      dbms: '1CD',
      platform_version: overrides.platformVersion ?? '8.5.1.1529',
      profile: 'Полная',
      cpu_model: overrides.cpu ?? 'x86_64',
      physical_cores: 10,
      logical_cores: 10,
      memory_mb: overrides.memoryMb ?? 16384,
      overall_index: overrides.overallIndex ?? 200,
      tpc1c_score: overrides.tpc1c ?? 85.9,
    },
    payload,
    payload_bytes: JSON.stringify(payload).length,
  };
}

describe('probeAnalytics', () => {
  it('parses JSON-string and Russian-object system passports', () => {
    const fromJson = parseSystemPassport(
      JSON.stringify({
        processor: 'Apple M1 Pro',
        physicalCores: 10,
        logicalCores: 10,
        memoryMB: 32768,
        platformVersion: '8.5.1.1621',
        osVersion: 'Darwin 27.0.0 RELEASE_ARM64_T6000',
      })
    );
    assert.equal(fromJson?.processor, 'Apple M1 Pro');
    assert.equal(fromJson?.physicalCores, 10);
    assert.equal(fromJson?.memoryMb, 32768);

    const fromRuObj = parseSystemPassport({
      Процессор: 'AMD EPYC 9354',
      ФизическихЯдер: 32,
      ЛогическихЯдер: 64,
      ОперативнаяПамятьМБ: 131072,
      ВерсияПлатформы: '8.3.25.1374',
    });
    assert.equal(fromRuObj?.processor, 'AMD EPYC 9354');
    assert.equal(fromRuObj?.physicalCores, 32);
    assert.equal(fromRuObj?.logicalCores, 64);
    assert.equal(fromRuObj?.memoryMb, 131072);
  });

  it('resolves Rosetta Apple Silicon CPU label cleanly', () => {
    const passport = parseSystemPassport(
      JSON.stringify({
        processor: 'x86_64',
        osVersion: 'Darwin 27.0.0 ... RELEASE_ARM64_T6000',
      })
    );
    assert.equal(
      resolveFriendlyCpuLabel('x86_64', passport, null),
      'Apple Silicon M1 Pro/Max (Rosetta x86_64)'
    );
  });

  it('detects metric direction correctly for latency vs throughput units', () => {
    assert.equal(detectHigherIsBetter('DB_POINT_QUERY', 'мс'), false);
    assert.equal(detectHigherIsBetter('BSL_ADAPTIVE_SPEED', 'нс/итер'), false);
    assert.equal(detectHigherIsBetter('TPC_1C_EXPRESS', 'баллы TPC-1C'), true);
    assert.equal(detectHigherIsBetter('DISK_SEQ', 'МиБ/с'), true);
    assert.equal(detectHigherIsBetter('078_BATCH', 'раз'), true);
  });

  it('computes direction-aware deltas for lower-is-better and higher-is-better metrics', () => {
    // Lower is better: 50ms vs 100ms baseline -> +50% faster (2x)
    const fasterLatency = computeMetricDelta(100, 50, false);
    assert.equal(fasterLatency.verdict, 'better');
    assert.equal(fasterLatency.improvementPct, 50);
    assert.equal(fasterLatency.speedupFactor, 2);

    // Lower is better: 150ms vs 100ms baseline -> -50% slower
    const slowerLatency = computeMetricDelta(100, 150, false);
    assert.equal(slowerLatency.verdict, 'worse');
    assert.equal(slowerLatency.improvementPct, -50);

    // Higher is better: 120 vs 100 baseline -> +20% better
    const betterScore = computeMetricDelta(100, 120, true);
    assert.equal(betterScore.verdict, 'better');
    assert.equal(betterScore.improvementPct, 20);

    // Near equal (< 2%)
    const equalMetric = computeMetricDelta(100, 101, true);
    assert.equal(equalMetric.verdict, 'equal');
  });

  it('extracts extended guest/1 diagnostics with deviations prioritized', () => {
    const env = makeEnvelope('run-guest', { includeGuest: true });
    const guest = extractGuestDiagnostics(env.payload);

    assert.equal(guest.present, true);
    assert.equal(guest.contractVersion, 'guest/1');
    assert.equal(guest.passport?.methodologyVersion, '0.0.3');
    assert.equal(guest.passport?.availableChecksCount, 31);
    assert.equal(guest.passport?.discrepancies.length, 1);
    // Unavailable finding filtered out, deviation sorted first
    assert.equal(guest.findings.length, 2);
    assert.equal(guest.findings[0].dataState, 'Отклонение');
    assert.equal(guest.findings[0].ruleCode, 'R1');
    assert.equal(guest.deviationCount, 1);
    assert.equal(guest.planDecision, 'План');
    assert.equal(guest.planSteps.length, 1);
    assert.equal(guest.planSteps[0].checkCode, 'CHECK_CPU_NATIVE');
    assert.equal(guest.excludedBranchesCount, 2);
    assert.equal(guest.adaptationLimitations.length, 1);
  });

  it('normalizes probes and builds comparison matrix with baseline switching', () => {
    const runA = makeEnvelope('run-a', {
      cpu: 'x86_64',
      platformVersion: '8.5.1.1529',
      memoryMb: 16384,
      bslNs: 2000,
      dbPointMs: 20,
      includeGuest: true,
    });
    const runB = makeEnvelope('run-b', {
      cpu: 'Apple M1 Pro',
      platformVersion: '8.5.1.1621',
      memoryMb: 32768,
      bslNs: 500,
      bslStatus: 'ОК',
      dbPointMs: 10,
      includeGuest: false,
    });

    const probesA = normalizePayloadProbes(runA.payload);
    assert.equal(probesA.filter((p) => p.isAvailable).length, 3);
    assert.equal(probesA.filter((p) => p.isBottleneck).length, 1);

    const matrix = buildComparisonMatrix([runA, runB], 'run-a');
    assert.equal(matrix.baselineId, 'run-a');
    assert.equal(matrix.runs[0].label, 'Apple Silicon M1 Pro/Max (Rosetta x86_64)');
    assert.equal(matrix.runs[1].label, 'Apple M1 Pro');

    // Passport diffs detected on platform & RAM
    const ramRow = matrix.passportRows.find((r) => r.key === 'ram');
    assert.equal(ramRow?.hasDiff, true);
    const platRow = matrix.passportRows.find((r) => r.key === 'platform');
    assert.equal(platRow?.hasDiff, true);

    // BSL_ADAPTIVE_SPEED: 500 ns vs 2000 ns baseline -> +75% faster (4x)
    const bslRow = matrix.probeRows.find((r) => r.code === 'BSL_ADAPTIVE_SPEED');
    assert.ok(bslRow);
    assert.equal(bslRow.cells[0].verdict, 'baseline');
    assert.equal(bslRow.cells[1].verdict, 'better');
    assert.equal(bslRow.cells[1].improvementPct, 75);
    assert.equal(bslRow.cells[1].speedupFactor, 4);

    // Spotlight includes TPC_1C_EXPRESS, BSL_ADAPTIVE_SPEED, DB_POINT_QUERY
    assert.deepEqual(
      matrix.spotlightRows.map((r) => r.code),
      ['TPC_1C_EXPRESS', 'BSL_ADAPTIVE_SPEED', 'DB_POINT_QUERY']
    );
  });

  it('parses extended passport fields (sockets, cpuMaxMHz, virtualization, boardModel) and filters omitted guest findings', () => {
    const passport = parseSystemPassport(
      JSON.stringify({
        processor: 'Apple M1 Max',
        physicalCores: 10,
        logicalCores: 10,
        memoryMB: 65536,
        sockets: 1,
        cpuMaxMHz: 2400,
        virtualization: 'Физ. хост',
        boardModel: 'MacBookPro18,4',
      })
    );
    assert.equal(passport?.sockets, 1);
    assert.equal(passport?.cpuMaxMHz, 2400);
    assert.equal(passport?.virtualization, 'Физ. хост');
    assert.equal(passport?.boardModel, 'MacBookPro18,4');

    const env = makeEnvelope('run-m1max', {
      cpu: 'Apple M1 Max',
      memoryMb: 65536,
      includeGuest: true,
    });
    // Inject extended guest/1 fields matching real 103-probe payload
    const guestObj = env.payload.ДиагностикаГостя as Record<string, unknown>;
    guestObj.Выводы = [
      ...(guestObj.Выводы as unknown[]),
      { Идентификатор: 'f-omitted-1', КодПравила: 'R10', СостояниеДанных: 'Отсутствующие' },
      { Идентификатор: 'f-omitted-2', КодПравила: 'R11', СостояниеДанных: 'Отсутствующие' },
    ];
    guestObj.Наблюдения = [
      { Код: 'OBS1', Статус: 'Измерено' },
      { Код: 'OBS2', Статус: 'Недоступно в BSL' },
      { Код: 'OBS3', Статус: 'Измерено' },
    ];
    guestObj.Ступени = [{ Код: 'S1' }, { Код: 'S2' }];
    guestObj.Контроли = [{ Код: 'C1' }];
    guestObj.Сравнение = { Причина: 'Нет базового эталона' };

    const guest = extractGuestDiagnostics(env.payload);
    // 2 'Отсутствующие' + 1 'Недоступно' = 3 omitted findings filtered out
    assert.equal(guest.omittedFindingsCount, 3);
    assert.equal(guest.findings.length, 2);
    assert.equal(guest.observationsCount, 3);
    assert.equal(guest.availableObservationsCount, 2);
    assert.equal(guest.stepsCount, 2);
    assert.equal(guest.controlsCount, 1);
    assert.equal(guest.comparisonReason, 'Нет базового эталона');
  });

  it('builds compact BenchmarkRunAnalysis and feeds it directly into buildComparisonMatrix', () => {
    const runA = makeEnvelope('run-an-a', {
      cpu: 'Apple M1 Max',
      platformVersion: '8.5.1.1621',
      memoryMb: 65536,
      bslNs: 420,
      bslStatus: 'ОК',
      dbPointMs: 8,
      includeGuest: true,
    });
    const runB = makeEnvelope('run-an-b', {
      cpu: 'x86_64',
      platformVersion: '8.5.1.1529',
      memoryMb: 16384,
      bslNs: 1680,
      bslStatus: 'УзкоеМесто',
      dbPointMs: 16,
      includeGuest: false,
    });

    const analysisA = buildRunAnalysisSummary(runA.meta, runA.payload, runA.payload_bytes);
    const analysisB = buildRunAnalysisSummary(runB.meta, runB.payload, runB.payload_bytes);

    assert.equal(analysisA.version, 'analysis/1');
    assert.equal(analysisA.probes.length, 4);
    assert.equal(analysisA.measuredCount, 3);
    assert.equal(analysisA.bottleneckCount, 0);
    assert.equal(analysisA.guest.present, true);
    assert.equal(analysisB.bottleneckCount, 1);

    const matrix = buildComparisonMatrix([analysisA, analysisB], 'run-an-a');
    assert.equal(matrix.runs.length, 2);
    assert.equal(matrix.baselineId, 'run-an-a');

    const bslRow = matrix.probeRows.find((r) => r.code === 'BSL_ADAPTIVE_SPEED');
    assert.ok(bslRow);
    assert.equal(bslRow.cells[0].verdict, 'baseline');
    assert.equal(bslRow.cells[1].verdict, 'worse');
    assert.ok(matrix.passportRows.some((r) => r.key === 'coverage'));
    assert.ok(matrix.passportRows.some((r) => r.key === 'host'));
  });
});
