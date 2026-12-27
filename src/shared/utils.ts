import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';
import { validateAdultDob } from './age.util.js';
import { AppError } from './app-error.js';
import type { ProfileDocument, UserDocument } from './domain.types.js';

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

// Forwards rejected async route promises to the Express error middleware.
export function asyncHandler(handler: AsyncHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

// Wraps normal API payloads in the standard { success, data } envelope.
export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response {
  return res.status(statusCode).json({ success: true, data });
}

// Sends a normalized error JSON response and hides internal messages when expose is false.
export function sendError(res: Response, error: AppError): Response {
  return res.status(error.statusCode).json({
    error: {
      code: error.code,
      message: error.expose ? error.message : 'An unexpected server error occurred.',
      ...(error.expose && error.details?.length ? { details: error.details } : {}),
    },
  });
}

// Converts a Firestore Timestamp, Date, or date string into an ISO 8601 string.
export function timestampToIso(value: Timestamp | Date | string): string {
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) throw new Error('Invalid timestamp string.');
    return parsed.toISOString();
  }
  return value instanceof Date ? value.toISOString() : value.toDate().toISOString();
}

// Sorts two UIDs lexicographically so both sides share one pair order.
export function sortParticipantIds(uidA: string, uidB: string): [string, string] {
  return uidA < uidB ? [uidA, uidB] : [uidB, uidA];
}

// Builds the deterministic SHA-256 pair/match document ID from sorted UIDs.
export function generatePairId(uidA: string, uidB: string): string {
  return createHash('sha256')
    .update(JSON.stringify(sortParticipantIds(uidA, uidB)))
    .digest('hex');
}

// Verifies an account completed onboarding, is 18+, and (optionally) has an active profile.
export function assertEligibleAccount(
  user: UserDocument | null,
  profile: ProfileDocument | null,
  options: { requireActive?: boolean } = {},
): number {
  if (!user || !profile || !user.profileComplete) throw AppError.onboardingRequired();
  if (!user.eligible) throw AppError.ineligible();
  const dobCheck = validateAdultDob(user.dob);
  if (!dobCheck.valid) {
    throw AppError.ineligible('Adult eligibility could not be confirmed for this account.');
  }
  if (options.requireActive && !profile.active) {
    throw AppError.forbidden('Your profile is not currently active.');
  }
  return dobCheck.age;
}

const cursorPayloadSchema = z
  .object({
    v: z.literal(1),
    lastUid: z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
  })
  .strict();

// Packs the last seen document UID into an opaque base64url pagination cursor.
export function encodeCursor(lastUid: string): string {
  return Buffer.from(JSON.stringify({ v: 1, lastUid }), 'utf8').toString('base64url');
}

// Decodes and validates a pagination cursor, rejecting tampered or malformed values.
export function decodeCursor(raw: string): string {
  if (raw.length === 0 || raw.length > 512 || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    throw AppError.validation('Invalid pagination cursor.', [
      { field: 'cursor', message: 'The supplied cursor is malformed.' },
    ]);
  }
  try {
    const result = cursorPayloadSchema.safeParse(
      JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')),
    );
    if (!result.success) throw new Error('Schema mismatch');
    return result.data.lastUid;
  } catch {
    throw AppError.validation('Invalid pagination cursor.', [
      { field: 'cursor', message: 'The supplied cursor is malformed.' },
    ]);
  }
}
