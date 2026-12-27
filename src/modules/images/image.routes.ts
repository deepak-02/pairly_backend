import fs from 'node:fs';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { authenticated, requireAuth } from '../../middleware/auth.middleware.js';
import { requireEligibleUser } from '../../middleware/eligibility.middleware.js';
import { createProfileImageUploadMiddleware } from '../../middleware/upload.middleware.js';
import { parseQuery } from '../../middleware/validation.middleware.js';
import { AppError } from '../../shared/app-error.js';
import { imageIdSchema } from '../../shared/common.schema.js';
import { sendSuccess } from '../../shared/utils.js';
import { removeProfileImage, resolveAuthorizedImageFile, uploadProfileImage } from './image.service.js';

const imageQuerySchema = z.object({ imageId: imageIdSchema }).strict();

// Mounts authenticated image serving, upload, and delete routes.
export function createImageRouter(uploadLimiter: RequestHandler): Router {
  const router = Router();
  const env = getEnv();

  router.get(
    '/images/profile',
    requireAuth,
    authenticated(async (req, res, auth) => {
      const { imageId } = parseQuery(imageQuerySchema, req.query);
      const resolved = await resolveAuthorizedImageFile(imageId, auth, env);

      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader('Cache-Control', resolved.cacheControl);
      res.setHeader('ETag', resolved.etag);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (req.headers['if-none-match'] === resolved.etag) {
        res.status(304).end();
        return;
      }

      res.setHeader('Content-Length', String(resolved.sizeBytes));
      const stream = fs.createReadStream(resolved.filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Image file is unavailable.' } });
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    }),
  );

  router.post(
    '/profiles/me/image',
    requireAuth,
    requireEligibleUser,
    uploadLimiter,
    createProfileImageUploadMiddleware(env),
    authenticated(async (req, res, auth) => {
      if (!req.file) {
        throw AppError.validation('An image file is required.', [
          { field: 'image', message: 'Attach a JPEG, PNG, or WebP file using field name "image".' },
        ]);
      }
      sendSuccess(res, await uploadProfileImage(auth.uid, req.file.buffer, env), 201);
    }),
  );

  router.delete(
    '/profiles/me/image',
    requireAuth,
    requireEligibleUser,
    authenticated(async (_req, res, auth) => {
      sendSuccess(res, await removeProfileImage(auth.uid));
    }),
  );

  return router;
}
