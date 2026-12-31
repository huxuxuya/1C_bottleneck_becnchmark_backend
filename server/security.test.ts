import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { isAdminEmail } from './auth';
import { apiCorsMiddleware, createRateLimiter, verifyApiKey } from './middleware';

test('verifyApiKey allows open access when BENCHMARK_API_KEY is unset and enforces exact match when set', () => {
  assert.equal(verifyApiKey(undefined, undefined), true);
  assert.equal(verifyApiKey('', undefined), true);
  assert.equal(verifyApiKey('secret-1c-key', undefined), false);
  assert.equal(verifyApiKey('secret-1c-key', 'wrong-key'), false);
  assert.equal(verifyApiKey('secret-1c-key', 'secret-1c-key'), true);
});

test('isAdminEmail requires verified email and allowlist membership', () => {
  assert.equal(isAdminEmail('fedorkept@gmail.com', true), true);
  assert.equal(isAdminEmail('FEDORKEPT@GMAIL.COM', true), true);
  assert.equal(isAdminEmail('fedorkept@gmail.com', false), false);
  assert.equal(isAdminEmail('stranger@example.com', true), false);

  const prev = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = 'mod1@company.ru, mod2@company.ru';
  try {
    assert.equal(isAdminEmail('mod1@company.ru', true), true);
    assert.equal(isAdminEmail('mod2@company.ru', false), false);
  } finally {
    if (prev === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prev;
  }
});

test('createRateLimiter blocks requests exceeding maxRequests with HTTP 429', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });

  const makeReq = () =>
    ({
      headers: { 'x-forwarded-for': '203.0.113.10' },
      ip: '203.0.113.10',
      socket: { remoteAddress: '203.0.113.10' },
    }) as unknown as Request;

  let passed = 0;
  let lastStatus = 200;
  let retryAfter = '';

  const makeRes = () =>
    ({
      setHeader(k: string, v: string) {
        if (k.toLowerCase() === 'retry-after') retryAfter = v;
      },
      status(code: number) {
        lastStatus = code;
        return {
          json() {
            return undefined;
          },
        };
      },
    }) as unknown as Response;

  limiter(makeReq(), makeRes(), () => {
    passed += 1;
  });
  limiter(makeReq(), makeRes(), () => {
    passed += 1;
  });
  limiter(makeReq(), makeRes(), () => {
    passed += 1;
  });

  assert.equal(passed, 2);
  assert.equal(lastStatus, 429);
  assert.ok(Number(retryAfter) >= 1);
});

test('apiCorsMiddleware never emits wildcard CORS on DELETE requests and blocks untrusted origins', () => {
  const headers: Record<string, string> = {};
  const req = {
    method: 'DELETE',
    path: '/runs/60bcf281-79c8-4b31-a42e-9e90670c82ac',
    headers: {
      origin: 'https://evil.example.com',
      host: 'localhost:3000',
    },
  } as unknown as Request;
  const res = {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
  } as unknown as Response;

  let nextCalled = false;
  apiCorsMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(headers['access-control-allow-origin'], undefined);
  assert.match(headers['access-control-allow-methods'] ?? '', /DELETE/);

  // Trusted localhost origin receives explicit echo + Vary: Origin
  const okHeaders: Record<string, string> = {};
  apiCorsMiddleware(
    {
      method: 'DELETE',
      path: '/runs/60bcf281-79c8-4b31-a42e-9e90670c82ac',
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
    } as unknown as Request,
    {
      setHeader(k: string, v: string) {
        okHeaders[k.toLowerCase()] = v;
      },
    } as unknown as Response,
    () => {}
  );
  assert.equal(okHeaders['access-control-allow-origin'], 'http://localhost:3000');
  assert.equal(okHeaders['vary'], 'Origin');

  // HTTPS GitHub Pages origin is allowed explicitly; plain HTTP github.io is blocked
  const ghHttpsHeaders: Record<string, string> = {};
  apiCorsMiddleware(
    {
      method: 'DELETE',
      path: '/runs/60bcf281-79c8-4b31-a42e-9e90670c82ac',
      headers: { origin: 'https://myuser.github.io', host: 'api.example.run.app' },
    } as unknown as Request,
    {
      setHeader(k: string, v: string) {
        ghHttpsHeaders[k.toLowerCase()] = v;
      },
    } as unknown as Response,
    () => {}
  );
  assert.equal(ghHttpsHeaders['access-control-allow-origin'], 'https://myuser.github.io');
  assert.equal(ghHttpsHeaders['vary'], 'Origin');

  const ghHttpHeaders: Record<string, string> = {};
  apiCorsMiddleware(
    {
      method: 'DELETE',
      path: '/runs/60bcf281-79c8-4b31-a42e-9e90670c82ac',
      headers: { origin: 'http://myuser.github.io', host: 'api.example.run.app' },
    } as unknown as Request,
    {
      setHeader(k: string, v: string) {
        ghHttpHeaders[k.toLowerCase()] = v;
      },
    } as unknown as Response,
    () => {}
  );
  assert.equal(ghHttpHeaders['access-control-allow-origin'], undefined);

  // OPTIONS preflight requesting DELETE must also enforce strict admin origins
  const preflightEvil: Record<string, string> = {};
  let preflightStatus = 0;
  apiCorsMiddleware(
    {
      method: 'OPTIONS',
      path: '/runs/60bcf281-79c8-4b31-a42e-9e90670c82ac',
      headers: {
        origin: 'https://evil.example.com',
        host: 'api.example.run.app',
        'access-control-request-method': 'DELETE',
      },
    } as unknown as Request,
    {
      setHeader(k: string, v: string) {
        preflightEvil[k.toLowerCase()] = v;
      },
      status(code: number) {
        preflightStatus = code;
        return { end() {} };
      },
    } as unknown as Response,
    () => {}
  );
  assert.equal(preflightStatus, 204);
  assert.equal(preflightEvil['access-control-allow-origin'], undefined);
});
