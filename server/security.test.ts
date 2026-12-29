import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { isAdminEmail } from './auth';
import { createRateLimiter, verifyApiKey } from './middleware';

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
