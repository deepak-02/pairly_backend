import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { getLogger } from '../config/logger.js';
import { AppError } from '../shared/app-error.js';
import { sendError } from '../shared/utils.js';

// Turns thrown Zod, Multer, JSON, and Firestore errors into consistent AppErrors.
function normalizeError(err: unknown): AppError {
  if (err instanceof AppError) return err;

  if (err instanceof ZodError) {
    return AppError.validation(
      'Please check the submitted information.',
      err.issues.map((issue) => ({
        ...(issue.path.length > 0 ? { field: issue.path.join('.') } : {}),
        message: issue.message,
      })),
    );
  }
  if (err instanceof multer.MulterError) {
    return err.code === 'LIMIT_FILE_SIZE'
      ? AppError.payloadTooLarge()
      : AppError.validation('Invalid multipart upload payload.');
  }
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (record.type === 'entity.too.large') {
      return AppError.payloadTooLarge('Request body exceeds the allowed size limit.');
    }
    if (err instanceof SyntaxError && record.status === 400 && 'body' in record) {
      return AppError.validation('Request body contains malformed JSON.');
    }
    const code = record.code;
    if (code === 14 || code === 'unavailable' || code === 4 || code === 'deadline-exceeded') {
      return AppError.serviceUnavailable('Database service is temporarily unavailable. Please try again.', err);
    }
    if (code === 8 || code === 'resource-exhausted') {
      return AppError.serviceUnavailable('Service capacity is temporarily exceeded. Please retry shortly.', err);
    }
    if (code === 6 || code === 'already-exists') {
      return AppError.conflict('RESOURCE_EXISTS', 'The requested resource already exists.');
    }
  }
  return AppError.internal(undefined, err);
}

// Logs failures safely and sends the normalized JSON error response.
export const errorMiddleware: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const normalized = normalizeError(err);
  const logger = getLogger();
  const meta = {
    requestId: req.requestId,
    code: normalized.code,
    statusCode: normalized.statusCode,
    method: req.method,
    path: req.path,
  };
  if (normalized.statusCode >= 500) {
    logger.error(
      { ...meta, err: err instanceof Error ? { name: err.name, message: err.message } : undefined },
      'Unhandled server error',
    );
  } else {
    logger.warn(meta, 'Request failed');
  }
  sendError(res, normalized);
};
