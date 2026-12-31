import express, { type Request, type Response } from 'express';
import {
  computeFacets,
  filterAndSortRuns,
  RUN_ID_REGEX,
  validateAndExtractRun,
} from '../src/shared/benchmarkParser';
import type { RunStatus, SortDirection, SortField } from '../src/shared/types';
import { extractBearerToken, verifyFirebaseIdToken, type VerifiedFirebaseUser } from './auth';
import {
  createRunInFirestore,
  deleteRunFromFirestore,
  FirestoreConflictError,
  FirestoreLegacyFormatError,
  FirestoreNotFoundError,
  FirestorePermissionError,
  getRunAnalysisFromFirestore,
  getRunWithPayloadFromFirestore,
  listRunsFromFirestore,
  moderateRunInFirestore,
} from './firestoreRest';
import { apiCorsMiddleware, createRateLimiter, optionalApiKeyMiddleware } from './middleware';

export const apiRouter = express.Router();

apiRouter.use(apiCorsMiddleware);

// Enforce 10 MB body limit on /api/* (compressed via gzip+base64 in Firestore)
apiRouter.use(express.json({ limit: '10mb' }));

// Rate limit POST /api/runs: 30 submissions per 15 minutes per IP
const submitRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
});

async function resolveOptionalUser(req: Request): Promise<VerifiedFirebaseUser | null> {
  const token = extractBearerToken(req.header('authorization'));
  if (!token) return null;
  try {
    return await verifyFirebaseIdToken(token);
  } catch {
    return null;
  }
}

async function requireAdmin(req: Request, res: Response): Promise<VerifiedFirebaseUser | null> {
  const token = extractBearerToken(req.header('authorization'));
  if (!token) {
    res.status(401).json({ error: 'Требуется авторизация через Google (Bearer token).' });
    return null;
  }

  let user: VerifiedFirebaseUser | null = null;
  try {
    user = await verifyFirebaseIdToken(token);
  } catch (err) {
    console.error('Token verification error:', err);
    res.status(401).json({ error: 'Не удалось проверить токен авторизации.' });
    return null;
  }

  if (!user) {
    res.status(401).json({ error: 'Токен авторизации недействителен или просрочен.' });
    return null;
  }

  if (!user.emailVerified || !user.isAdmin) {
    res.status(403).json({
      error: 'Доступ запрещён. Ваш Google-аккаунт не входит в список модераторов (ADMIN_EMAILS).',
    });
    return null;
  }

  return user;
}

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ ok: true, apiKeyRequired: Boolean(process.env.BENCHMARK_API_KEY?.trim()) });
});

apiRouter.get('/auth/me', async (req: Request, res: Response) => {
  const user = await resolveOptionalUser(req);
  if (!user) {
    res.json({ authenticated: false, email: null, isAdmin: false });
    return;
  }
  res.json({
    authenticated: true,
    email: user.email,
    isAdmin: user.isAdmin,
  });
});

/**
 * POST /api/runs — Ingest benchmark run from 1C client or API tool.
 */
apiRouter.post('/runs', submitRateLimiter, optionalApiKeyMiddleware, async (req: Request, res: Response) => {
  const validation = validateAndExtractRun(req.body);
  if (!validation.ok) {
    res.status(400).json({
      error: 'Ошибка валидации входного JSON замера.',
      details: validation.errors,
    });
    return;
  }

  try {
    const created = await createRunInFirestore(
      validation.card,
      validation.rawPayloadJson,
      validation.analysis
    );
    res.status(201).json({
      id: created.id,
      status: created.status,
    });
  } catch (err) {
    if (err instanceof FirestoreConflictError) {
      res.status(409).json({
        error: err.message,
        id: validation.id,
      });
      return;
    }
    if (err instanceof FirestorePermissionError) {
      console.error('POST /api/runs permission error:', err.message);
      res.status(403).json({ error: 'Хранилище отклонило запись замера.' });
      return;
    }
    console.error('POST /api/runs error:', err);
    res.status(500).json({ error: 'Внутренняя ошибка при сохранении замера.' });
  }
});

/**
 * GET /api/runs — Lightweight catalog list without heavy payload_json.
 * Public callers always receive status=approved only.
 * Verified admins may request status=pending|approved|rejected|all.
 */
apiRouter.get('/runs', async (req: Request, res: Response) => {
  const user = await resolveOptionalUser(req);
  const requestedStatus = String(req.query.status ?? 'approved').trim().toLowerCase();

  let effectiveStatus: RunStatus | 'all' = 'approved';
  if (requestedStatus !== 'approved') {
    if (!user?.isAdmin) {
      res.status(403).json({
        error: 'Просмотр замеров со статусами pending/rejected/all доступен только модераторам.',
      });
      return;
    }
    if (
      requestedStatus === 'pending' ||
      requestedStatus === 'rejected' ||
      requestedStatus === 'all'
    ) {
      effectiveStatus = requestedStatus;
    } else {
      res.status(400).json({ error: 'Некорректное значение параметра status.' });
      return;
    }
  }

  try {
    const firestoreRuns = await listRunsFromFirestore({
      status: effectiveStatus,
      idToken: user?.isAdmin ? user.idToken : undefined,
    });

    const allCards = firestoreRuns;
    const facets = computeFacets(allCards);

    const rawSortBy = String(req.query.sort_by ?? 'overall_index');
    const sortBy: SortField =
      rawSortBy === 'tpc1c_score' ||
      rawSortBy === 'created_at' ||
      rawSortBy === 'physical_cores' ||
      rawSortBy === 'overall_index'
        ? rawSortBy
        : 'overall_index';

    const sortDir: SortDirection =
      String(req.query.sort_dir ?? 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

    const minCoresParsed = req.query.min_cores ? Number(req.query.min_cores) : undefined;
    const limitParsed = req.query.limit ? Number(req.query.limit) : 50;
    const offsetParsed = req.query.offset ? Number(req.query.offset) : 0;

    const result = filterAndSortRuns(allCards, {
      status: effectiveStatus,
      db_mode: typeof req.query.db_mode === 'string' ? req.query.db_mode : undefined,
      dbms: typeof req.query.dbms === 'string' ? req.query.dbms : undefined,
      profile: typeof req.query.profile === 'string' ? req.query.profile : undefined,
      author_id: typeof req.query.author_id === 'string' ? req.query.author_id : undefined,
      platform_version:
        typeof req.query.platform_version === 'string' ? req.query.platform_version : undefined,
      min_cores: Number.isFinite(minCoresParsed) ? minCoresParsed : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      sort_by: sortBy,
      sort_dir: sortDir,
      limit: Number.isFinite(limitParsed) ? limitParsed : 50,
      offset: Number.isFinite(offsetParsed) ? offsetParsed : 0,
    });

    res.json({
      items: result.items,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      facets,
    });
  } catch (err) {
    console.error('GET /api/runs error:', err);
    res.status(500).json({ error: 'Не удалось загрузить список замеров.' });
  }
});

/**
 * GET /api/runs/:id/analysis — Compact precomputed analysis summary (~25–45 KB)
 * for instant stand comparison and detail inspection without downloading multi-MB raw JSON.
 */
apiRouter.get('/runs/:id/analysis', async (req: Request, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!RUN_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Некорректный формат идентификатора прогона.' });
    return;
  }

  const user = await resolveOptionalUser(req);

  try {
    const analysis = await getRunAnalysisFromFirestore(id, user?.isAdmin ? user.idToken : undefined);
    if (analysis.meta.status !== 'approved' && !user?.isAdmin) {
      res.status(403).json({ error: 'Замер находится на модерации или отклонён.' });
      return;
    }
    res.json(analysis);
  } catch (err) {
    if (err instanceof FirestoreNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof FirestorePermissionError) {
      res.status(403).json({ error: err.message });
      return;
    }
    if (err instanceof FirestoreLegacyFormatError) {
      res.status(422).json({ error: err.message });
      return;
    }
    console.error(`GET /api/runs/${id}/analysis error:`, err);
    res.status(500).json({ error: 'Не удалось получить аналитику замера.' });
  }
});

/**
 * GET /api/runs/:id — Download full raw BenchmarkRun/1 JSON payload for 1C import.
 * Pass ?format=envelope to receive { meta, payload, payload_bytes } for the web UI inspector.
 */
apiRouter.get('/runs/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!RUN_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Некорректный формат идентификатора прогона.' });
    return;
  }

  const user = await resolveOptionalUser(req);
  const wantEnvelope = String(req.query.format ?? '') === 'envelope';
  const wantDownload = String(req.query.download ?? '') === '1';

  try {
    const { card, rawPayloadJson } = await getRunWithPayloadFromFirestore(
      id,
      user?.isAdmin ? user.idToken : undefined
    );

    if (card.status !== 'approved' && !user?.isAdmin) {
      res.status(403).json({ error: 'Замер находится на модерации или отклонён.' });
      return;
    }

    if (wantEnvelope) {
      res.json({
        meta: card,
        payload: JSON.parse(rawPayloadJson),
        payload_bytes: Buffer.byteLength(rawPayloadJson, 'utf8'),
      });
      return;
    }

    if (wantDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="benchmark-${id}.json"`);
    }
    res.type('application/json; charset=utf-8').send(rawPayloadJson);
  } catch (err) {
    if (err instanceof FirestoreNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof FirestorePermissionError) {
      res.status(403).json({ error: err.message });
      return;
    }
    if (err instanceof FirestoreLegacyFormatError) {
      res.status(422).json({ error: err.message });
      return;
    }
    console.error(`GET /api/runs/${id} error:`, err);
    res.status(500).json({ error: 'Не удалось получить JSON замера.' });
  }
});

/**
 * POST /api/runs/:id/approve — Admin-only moderation approval.
 */
apiRouter.post('/runs/:id/approve', async (req: Request, res: Response) => {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const id = String(req.params.id ?? '').trim();
  if (!RUN_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Некорректный идентификатор прогона.' });
    return;
  }

  try {
    const updated = await moderateRunInFirestore({
      id,
      status: 'approved',
      moderatorEmail: admin.email,
      rejectionReason: null,
      idToken: admin.idToken,
    });
    res.json({
      id: updated.id,
      status: updated.status,
      approved_by: updated.approved_by,
      approved_at: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof FirestoreNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof FirestorePermissionError) {
      res.status(403).json({ error: err.message });
      return;
    }
    console.error(`POST /api/runs/${id}/approve error:`, err);
    res.status(500).json({ error: 'Не удалось одобрить замер.' });
  }
});

/**
 * POST /api/runs/:id/reject — Admin-only moderation rejection with optional reason.
 */
apiRouter.post('/runs/:id/reject', async (req: Request, res: Response) => {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const id = String(req.params.id ?? '').trim();
  if (!RUN_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Некорректный идентификатор прогона.' });
    return;
  }

  const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const rejectionReason = rawReason.length > 0 ? rawReason.slice(0, 500) : null;

  try {
    const updated = await moderateRunInFirestore({
      id,
      status: 'rejected',
      moderatorEmail: admin.email,
      rejectionReason,
      idToken: admin.idToken,
    });
    res.json({
      id: updated.id,
      status: updated.status,
      approved_by: updated.approved_by,
      approved_at: new Date().toISOString(),
      rejection_reason: rejectionReason,
    });
  } catch (err) {
    if (err instanceof FirestoreNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof FirestorePermissionError) {
      res.status(403).json({ error: err.message });
      return;
    }
    console.error(`POST /api/runs/${id}/reject error:`, err);
    res.status(500).json({ error: 'Не удалось отклонить замер.' });
  }
});

/**
 * DELETE /api/runs/:id — Admin-only permanent cascading deletion of a benchmark run
 * along with its payload_chunks and analysis/v1 subdocuments.
 */
apiRouter.delete('/runs/:id', async (req: Request, res: Response) => {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const id = String(req.params.id ?? '').trim();
  if (!RUN_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Некорректный идентификатор прогона.' });
    return;
  }

  try {
    const deleted = await deleteRunFromFirestore(id, admin.idToken);
    res.json({
      deleted: true,
      id: deleted.id,
      deleted_chunks: deleted.deletedChunks,
    });
  } catch (err) {
    if (err instanceof FirestoreNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof FirestorePermissionError) {
      res.status(403).json({ error: err.message });
      return;
    }
    console.error(`DELETE /api/runs/${id} error:`, err);
    res.status(500).json({ error: 'Не удалось удалить замер.' });
  }
});

// JSON body size / syntax error handler scoped to /api
apiRouter.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err) {
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr.type === 'entity.too.large') {
      res.status(413).json({ error: 'Размер тела запроса превышает лимит 10 МБ.' });
      return;
    }
    if (bodyErr.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Некорректный синтаксис JSON в теле запроса.' });
      return;
    }
  }
  next(err);
});
