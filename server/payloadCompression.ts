import zlib from 'node:zlib';
import { MAX_PAYLOAD_BYTES } from '../src/shared/benchmarkParser';

export type PayloadEncoding = 'gzip+base64';

/**
 * Compresses a UTF-8 JSON string using gzip and encodes as base64 for compact Firestore storage.
 * Typical 1C BenchmarkRun/1 + guest/1 JSON compresses ~15-20x.
 */
export function compressPayloadToBase64(rawJson: string): string {
  const compressed = zlib.gzipSync(Buffer.from(rawJson, 'utf8'), { level: 6 });
  return compressed.toString('base64');
}

/**
 * Decompresses a gzip+base64 string back to the exact original UTF-8 JSON payload.
 * Enforces a hard maxOutputLength cap to guard against decompression bombs.
 */
export function decompressPayloadFromBase64(
  encoded: string,
  maxBytes: number = MAX_PAYLOAD_BYTES + 4096
): string {
  const buf = Buffer.from(encoded, 'base64');
  const decompressed = zlib.gunzipSync(buf, { maxOutputLength: maxBytes });
  return decompressed.toString('utf8');
}
