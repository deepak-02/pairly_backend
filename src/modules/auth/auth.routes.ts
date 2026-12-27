import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { authenticated, requireAuth } from '../../middleware/auth.middleware.js';
import { parseBody } from '../../middleware/validation.middleware.js';
import { adultDobSchema } from '../../shared/common.schema.js';
import { asyncHandler, sendSuccess } from '../../shared/utils.js';
import { getAuthSession, loginUser, logoutUser, signupUser } from './auth.service.js';

const emailSchema = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254);

const signupBodySchema = z
  .object({
    email: emailSchema,
    password: z
      .string({ error: 'Password is required.' })
      .min(8, 'Password must be at least 8 characters and include a number.')
      .max(128)
      .refine((val) => /[A-Za-z]/.test(val) && /\d/.test(val), {
        message: 'Password must be at least 8 characters and include a number.',
      }),
    dob: adultDobSchema,
  })
  .strict();

const loginBodySchema = z
  .object({
    email: emailSchema,
    password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(128),
  })
  .strict();

// Mounts signup, login, logout, and verified session routes.
export function createAuthRouter(authLimiter: RequestHandler): Router {
  const router = Router();

  router.post(
    '/auth/signup',
    authLimiter,
    asyncHandler(async (req, res) => {
      sendSuccess(res, await signupUser(parseBody(signupBodySchema, req.body)), 201);
    }),
  );

  router.post(
    '/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      sendSuccess(res, await loginUser(parseBody(loginBodySchema, req.body), getEnv()));
    }),
  );

  router.post(
    '/auth/logout',
    requireAuth,
    authenticated(async (_req, res, auth) => {
      sendSuccess(res, await logoutUser(auth.uid));
    }),
  );

  router.get(
    '/auth/session',
    requireAuth,
    authenticated(async (_req, res, auth) => {
      sendSuccess(res, await getAuthSession(auth));
    }),
  );

  return router;
}
