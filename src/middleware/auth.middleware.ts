import type { Request, Response, RequestHandler } from 'express';
import { getEnv } from '../config/env.js';
import { getFirebaseAuth } from '../config/firebase.js';
import { AppError } from '../shared/app-error.js';
import { asyncHandler } from '../shared/utils.js';

// Parses a strict "Bearer <token>" Authorization header.
function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const parts = header.split(' ');
  if (parts.length !== 2) return null;
  const [scheme, token] = parts;
  return scheme === 'Bearer' && token && token.trim() === token && token.length >= 10
    ? token
    : null;
}

// Maps Firebase Admin Auth errors into safe API errors.
function mapFirebaseAuthError(error: unknown): AppError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  if (code === 'auth/id-token-revoked') return AppError.authRevoked();
  if (code === 'auth/user-disabled') return AppError.forbidden('This account has been disabled.');
  if (code === 'auth/internal-error') {
    return AppError.serviceUnavailable('Authentication service is temporarily unavailable.');
  }
  return AppError.authInvalid();
}

// Rejects requests without a valid Firebase Bearer ID token and sets req.auth.
export const requireAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header) throw AppError.authRequired();
  const token = extractBearerToken(header);
  if (!token) throw AppError.authInvalid('Authorization header must use format: Bearer <token>.');

  try {
    const decoded = await getFirebaseAuth().verifyIdToken(token, getEnv().CHECK_TOKEN_REVOCATION);
    if (!decoded.uid || typeof decoded.uid !== 'string') throw AppError.authInvalid();
    req.auth = {
      uid: decoded.uid,
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch (err) {
    throw err instanceof AppError ? err : mapFirebaseAuthError(err);
  }
  next();
});

// Narrow the optional Express auth field once for all protected handlers.
export function authenticated(handler: (req: Request, res: Response, auth: NonNullable<Request['auth']>) => Promise<unknown>) {
  return asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.authRequired();
    return handler(req, res, req.auth);
  });
}
