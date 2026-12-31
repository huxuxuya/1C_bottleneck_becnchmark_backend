import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

interface RateBucket {
  timestamps: number[];
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
}

/**
 * In-memory sliding-window rate limiter keyed by client IP.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, RateBucket>();

  function getClientKey(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket.remoteAddress || 'unknown';
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
    const now = Date.now();
    const key = getClientKey(req);
    const cutoff = now - options.windowMs;

    const bucket = buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Слишком много запросов на публикацию замеров. Повторите попытку позже.',
        retry_after_seconds: retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);

    // Opportunistic cleanup to keep map bounded
    if (buckets.size > 2000) {
      for (const [ip, b] of buckets.entries()) {
        if (b.timestamps.every((ts) => ts <= cutoff)) {
          buckets.delete(ip);
        }
      }
    }

    next();
  };
}

/**
 * Constant-time X-API-Key validator. Only enforced when BENCHMARK_API_KEY env var is configured.
 */
export function verifyApiKey(expectedKey: string | undefined, providedKey: string | undefined): boolean {
  const expected = expectedKey?.trim() ?? '';
  if (!expected) return true; // Optional protection: open with rate limiting if unset

  const provided = providedKey?.trim() ?? '';
  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function optionalApiKeyMiddleware(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.BENCHMARK_API_KEY;
  const provided = req.header('x-api-key');

  if (!verifyApiKey(expected, provided)) {
    res.status(401).json({
      error: 'Требуется корректный API-ключ в заголовке X-API-Key.',
    });
    return;
  }
  next();
}

function isAllowedAdminOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin) return true; // Same-origin or non-browser client
  try {
    const parsed = new URL(origin);
    if (hostHeader && parsed.host.toLowerCase() === hostHeader.toLowerCase()) {
      return true;
    }
    const appUrl = process.env.APP_URL;
    if (appUrl) {
      try {
        if (new URL(appUrl).origin === parsed.origin) return true;
      } catch {
        // Ignore invalid APP_URL
      }
    }
    const configuredOrigins = (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    for (const allowed of configuredOrigins) {
      try {
        if (new URL(allowed).origin === parsed.origin) return true;
      } catch {
        // Ignore malformed entry
      }
    }
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return true;
    }
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.run.app') || parsed.hostname.endsWith('.github.io'))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * CORS middleware for /api/*:
 * - Public 1C HTTP API endpoints (/api/runs GET/POST, /api/runs/:id GET) allow cross-origin JSON access.
 * - Authenticated moderation endpoints (/approve, /reject, /auth/me) never use wildcard CORS.
 */
export function apiCorsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  const requestedMethod = String(req.headers['access-control-request-method'] ?? '').toUpperCase();
  const isModerationOrAuth =
    req.method === 'DELETE' ||
    (req.method === 'OPTIONS' && requestedMethod === 'DELETE') ||
    req.path.endsWith('/approve') ||
    req.path.endsWith('/reject') ||
    req.path.startsWith('/auth/');

  if (isModerationOrAuth) {
    if (origin && isAllowedAdminOrigin(origin, req.headers.host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  } else {
    // Public catalog and 1C ingestion endpoints allow CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}
