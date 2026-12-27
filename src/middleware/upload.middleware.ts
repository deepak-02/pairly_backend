import type { RequestHandler } from 'express';
import multer from 'multer';
import type { EnvConfig } from '../config/env.js';
import { AppError } from '../shared/app-error.js';

const ALLOWED_UPLOAD_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Parses a single image upload into memory with strict size and MIME checks.
export function createProfileImageUploadMiddleware(env: EnvConfig): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.MAX_IMAGE_SIZE_BYTES, files: 1, fields: 0, parts: 1 },
    fileFilter: (_req, file, callback) => {
      if (!ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
        callback(AppError.unsupportedMediaType());
        return;
      }
      callback(null, true);
    },
  }).single('image');

  return (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof AppError) return next(err);
      if (err instanceof multer.MulterError) {
        return next(
          err.code === 'LIMIT_FILE_SIZE'
            ? AppError.payloadTooLarge(`Image must be ${env.MAX_IMAGE_SIZE_MB} MB or smaller.`)
            : AppError.validation('Invalid image upload request.', [
                { field: 'image', message: 'Expected a single file under field name "image".' },
              ]),
        );
      }
      return next(err);
    });
  };
}
