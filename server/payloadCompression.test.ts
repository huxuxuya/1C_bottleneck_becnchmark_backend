import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compressPayloadToBase64,
  decompressPayloadFromBase64,
} from './payloadCompression';
import {
  compressGzipBase64Browser,
  decompressGzipBase64Browser,
} from '../src/api/browserCompression';

describe('payloadCompression', () => {
  it('round-trips a ~1.5 MB 1C BenchmarkRun/1 JSON losslessly with >10x compression', () => {
    const sampleResults = Array.from({ length: 120 }, (_, i) => ({
      КодПробы: `PROBE_${String(i).padStart(3, '0')}`,
      НаименованиеПробы: `Тестовая проба производительности 1С №${i}`,
      ЗначениеМетрики: Number((10.5 + i * 1.25).toFixed(2)),
      ЕдиницаИзмерения: i % 2 === 0 ? 'мс' : 'оп/с',
      Статус: i % 5 === 0 ? 'УзкоеМесто' : 'Измерено',
      Детали: 'Подробный диагностический комментарий с повторяющимися ключами платформы 1С:Предприятие 8.5',
    }));

    const sampleGuest = {
      ВерсияКонтракта: 'guest/1',
      Выводы: Array.from({ length: 800 }, (_, i) => ({
        Идентификатор: `finding-${i}`,
        КодПравила: `RULE_${i % 20}`,
        СостояниеДанных: i % 3 === 0 ? 'Отсутствующие' : 'Штатные',
        Операция: 'Последовательное чтение и транзакционная запись метаданных 1С',
        Гипотеза: 'Стандартная работа стенда без выраженного узкого места в данном узле',
      })),
    };

    const rawJson = JSON.stringify({
      СхемаОбмена: 'BenchmarkRun/1',
      ИдентификаторПрогона: '60bcf281-79c8-4b31-a42e-9e90670c82ac',
      Результаты: sampleResults,
      ДиагностикаГостя: sampleGuest,
    });

    const rawBytes = Buffer.byteLength(rawJson, 'utf8');
    assert.ok(rawBytes > 300_000, `Expected large JSON, got ${rawBytes}`);

    const encoded = compressPayloadToBase64(rawJson);
    const encodedBytes = Buffer.byteLength(encoded, 'utf8');
    const ratio = rawBytes / encodedBytes;

    assert.ok(ratio > 10, `Expected >10x compression ratio, got ${ratio.toFixed(2)}x`);

    const restored = decompressPayloadFromBase64(encoded);
    assert.equal(restored, rawJson);
  });

  it('interoperates byte-for-byte between Node zlib and browser Web Streams gzip+base64', async () => {
    const sample = JSON.stringify({
      СхемаОбмена: 'BenchmarkRun/1',
      ИдентификаторПрогона: 'pages-interop-test',
      Результаты: [{ КодПробы: 'TPC_1C_EXPRESS', ЗначениеМетрики: 84.6, Детали: 'Кириллица и UTF-8 ✓' }],
    });

    // Server -> Browser (downloading a 1C run from GitHub Pages direct mode)
    const serverEncoded = compressPayloadToBase64(sample);
    const browserDecoded = await decompressGzipBase64Browser(serverEncoded);
    assert.equal(browserDecoded, sample);

    // Browser -> Server (submitting a test run from GitHub Pages direct mode)
    const browserEncoded = await compressGzipBase64Browser(sample);
    const serverDecoded = decompressPayloadFromBase64(browserEncoded);
    assert.equal(serverDecoded, sample);

    // Browser decompression-bomb cap
    const big = await compressGzipBase64Browser('X'.repeat(120_000));
    await assert.rejects(
      () => decompressGzipBase64Browser(big, 30_000),
      /превышает лимит/i
    );
  });

  it('rejects compressed payloads exceeding maxOutputLength (decompression-bomb guard)', () => {
    const bigPayload = 'A'.repeat(200_000);
    const encoded = compressPayloadToBase64(bigPayload);

    assert.throws(
      () => decompressPayloadFromBase64(encoded, 50_000),
      /Cannot create a Buffer larger than|ERR_BUFFER_TOO_LARGE|length/i
    );
  });
});
