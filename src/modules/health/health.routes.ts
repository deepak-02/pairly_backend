import { Router } from 'express';
import { getEnv } from '../../config/env.js';
import { getFirestoreDb } from '../../config/firebase.js';
import { checkStorageReadiness } from '../../config/storage.js';
import { AppError } from '../../shared/app-error.js';
import { asyncHandler, sendSuccess } from '../../shared/utils.js';

const READINESS_TIMEOUT_MS = 3000;

// Rejects if a dependency check hangs longer than timeoutMs.
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Readiness check timed out')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const healthRouter = Router();

// Minimal liveness probe without config or secret details.
healthRouter.get('/health', (_req, res) => {
  sendSuccess(res, {
    status: 'ok',
    service: 'pairly-backend',
    timestamp: new Date().toISOString(),
  });
});

// Checks storage folder access and runs a bounded Firestore probe.
healthRouter.get(
  '/ready',
  asyncHandler(async (_req, res) => {
    if (!(await checkStorageReadiness(getEnv()))) {
      throw AppError.serviceUnavailable('Service dependencies are not ready.');
    }
    try {
      await withTimeout(getFirestoreDb().collection('_readiness').doc('probe').get(), READINESS_TIMEOUT_MS);
    } catch (err) {
      throw AppError.serviceUnavailable('Service dependencies are not ready.', err);
    }
    sendSuccess(res, { status: 'ready', timestamp: new Date().toISOString() });
  }),
);
