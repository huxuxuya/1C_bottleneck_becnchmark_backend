import { MAX_PAYLOAD_BYTES } from '../shared/benchmarkParser';

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE)));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(encoded: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(encoded, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function readStreamWithCap(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          throw new Error(`Размер распакованного payload превышает лимит ${maxBytes} байт.`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Compresses a UTF-8 JSON string using native Web Streams gzip and encodes as base64.
 * Works in all modern browsers (GitHub Pages static mode) and Node 20+.
 */
export async function compressGzipBase64Browser(rawJson: string): Promise<string> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Браузер не поддерживает CompressionStream (gzip).');
  }
  const input = new TextEncoder().encode(rawJson);
  const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressed = await readStreamWithCap(stream, MAX_PAYLOAD_BYTES + 65536);
  return bytesToBase64(compressed);
}

/**
 * Decompresses a gzip+base64 string back to the exact original UTF-8 JSON string
 * with a hard output size cap against decompression bombs.
 */
export async function decompressGzipBase64Browser(
  encoded: string,
  maxBytes: number = MAX_PAYLOAD_BYTES + 4096
): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Браузер не поддерживает DecompressionStream (gzip).');
  }
  const compressed = base64ToBytes(encoded);
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'));
  const decompressed = await readStreamWithCap(stream, maxBytes);
  return new TextDecoder('utf-8').decode(decompressed);
}
