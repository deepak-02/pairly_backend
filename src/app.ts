import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { EnvConfig } from './config/env.js';
import { getLogger } from './config/logger.js';
import { mountSwagger } from './config/swagger.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { decisionRouter } from './modules/decisions/decision.routes.js';
import { createDiscoveryRouter } from './modules/discovery/discovery.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createImageRouter } from './modules/images/image.routes.js';
import { matchRouter } from './modules/matches/match.routes.js';
import { profileRouter } from './modules/profiles/profile.routes.js';
import { AppError } from './shared/app-error.js';
import { sendError } from './shared/utils.js';

const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

// Creates a rate limiter keyed by authenticated UID or IP returning normalized 429 JSON.
function makeLimiter(windowMs: number, max: number, prefix: string, message?: string) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) =>
      req.auth?.uid ? `${prefix}:${req.auth.uid}` : `${prefix}-ip:${ipKeyGenerator(req.ip ?? '127.0.0.1')}`,
    handler: (_req, res) => {
      sendError(res, AppError.rateLimited(message));
    },
  });
}

// Builds the Express app with middleware, Swagger, all routes, and error handling.
export function createApp(env: EnvConfig): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.set('query parser', 'simple');

  // Attach X-Request-Id for log correlation.
  app.use((req, res, next) => {
    const incoming = req.headers['x-request-id'];
    req.requestId = typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });

  app.use(
    pinoHttp({
      logger: getLogger(),
      genReqId: (req) => req.requestId ?? 'unknown',
      autoLogging: env.NODE_ENV !== 'test',
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: env.ENABLE_SWAGGER ? false : undefined,
    }),
  );

  const allowedOrigins = new Set(env.ALLOWED_ORIGINS);
  app.use(
    cors({
      origin: (origin, cb) =>
        !origin || allowedOrigins.has(origin)
          ? cb(null, true)
          : cb(AppError.forbidden('Origin is not allowed by CORS policy.')),
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id', 'If-None-Match'],
      exposedHeaders: ['X-Request-Id', 'ETag'],
      maxAge: 600,
    }),
  );

  app.use(express.json({ limit: env.JSON_BODY_LIMIT, strict: true }));
  app.use(makeLimiter(env.RATE_LIMIT_WINDOW_MS, env.RATE_LIMIT_MAX_REQUESTS, 'api'));

  mountSwagger(app, env);

  app.use(healthRouter);
  app.use(createAuthRouter(makeLimiter(env.RATE_LIMIT_WINDOW_MS, 15, 'auth', 'Too many auth attempts. Please wait and try again.')));
  app.use(profileRouter);
  app.use(createImageRouter(makeLimiter(env.RATE_LIMIT_WINDOW_MS, env.UPLOAD_RATE_LIMIT_MAX_REQUESTS, 'upload', 'Too many image upload attempts. Please wait and try again.')));
  app.use(createDiscoveryRouter());
  app.use(decisionRouter);
  app.use(matchRouter);

  app.use((_req, _res, next) => next(AppError.notFound('The requested endpoint does not exist.')));
  app.use(errorMiddleware);
  return app;
}
