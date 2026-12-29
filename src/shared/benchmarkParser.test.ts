import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chunkPayloadString,
  filterAndSortRuns,
  reassemblePayloadChunks,
  validateAndExtractRun,
} from './benchmarkParser';
import { REFERENCE_SEED_RUNS } from './seedRuns';

test('validateAndExtractRun accepts valid BenchmarkRun/1 and extracts indexed fields', () => {
  const result = validateAndExtractRun({
    author_id: 'ivan@example.com',
    note: 'Xeon Gold, NVMe, PostgreSQL 16',
    summary: {
      db_mode: 'Клиент-серверный',
      dbms: 'PostgreSQL',
      profile: 'Полная',
      overall_index: 2755,
      tpc1c_score: 48.2,
    },
    payload: {
      СхемаОбмена: 'BenchmarkRun/1',
      ИдентификаторПрогона: '550e8400-e29b-41d4-a716-446655440000',
      СтатусПрогона: 'ЗавершенУспешно',
      Результаты: [{ Код: 'CPU', Тест: 'Вычисления', Индекс: 2755, ДлительностьМс: 1500 }],
      ПаспортаСистем: {
        Сервер: {
          Процессор: 'Intel Xeon Gold 6338',
          ФизическихЯдер: 32,
          ЛогическихЯдер: 64,
          ОперативнаяПамятьМБ: 131072,
          ВерсияПлатформы: '8.5.1.1529',
        },
      },
    },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.id, '550e8400-e29b-41d4-a716-446655440000');
    assert.equal(result.card.status, 'pending');
    assert.equal(result.card.approved_at, null);
    assert.equal(result.card.approved_by, null);
    assert.equal(result.card.cpu_model, 'Intel Xeon Gold 6338');
    assert.equal(result.card.physical_cores, 32);
    assert.equal(result.card.logical_cores, 64);
    assert.equal(result.card.memory_mb, 131072);
    assert.equal(result.card.platform_version, '8.5.1.1529');
    assert.equal(result.card.overall_index, 2755);
    assert.equal(result.card.tpc1c_score, 48.2);
  }
});

test('validateAndExtractRun rejects invalid author_id, wrong schema, and empty results', () => {
  const res = validateAndExtractRun({
    author_id: 'a',
    payload: {
      СхемаОбмена: 'WrongSchema/2',
      ИдентификаторПрогона: '../bad/id',
      Результаты: [],
    },
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.ok(res.errors.length >= 3);
  }
});

test('chunkPayloadString and reassemblePayloadChunks round-trip large 1.8 MB payloads losslessly', () => {
  const bigString = JSON.stringify({
    СхемаОбмена: 'BenchmarkRun/1',
    blob: 'A'.repeat(1_800_000),
  });
  const chunks = chunkPayloadString(bigString, 650_000);
  assert.equal(chunks.length, 3);

  // Shuffle order before reassembling to verify index sorting
  const shuffled = chunks
    .map((data, index) => ({ index, data }))
    .reverse();

  assert.equal(reassemblePayloadChunks(shuffled), bigString);
});

test('filterAndSortRuns filters by db_mode, min_cores, search and sorts by tpc1c_score', () => {
  const cards = REFERENCE_SEED_RUNS.map((s) => s.card);

  const pgClientServer = filterAndSortRuns(cards, {
    db_mode: 'Клиент-серверный',
    min_cores: 32,
    sort_by: 'tpc1c_score',
    sort_dir: 'desc',
  });

  assert.equal(pgClientServer.total, 2);
  assert.equal(pgClientServer.items[0].cpu_model.includes('EPYC'), true);
  assert.equal(pgClientServer.items[1].cpu_model.includes('Xeon'), true);

  const searchRes = filterAndSortRuns(cards, {
    search: 'Ryzen',
  });
  assert.equal(searchRes.total, 1);
  assert.equal(searchRes.items[0].overall_index, 3420);
});
