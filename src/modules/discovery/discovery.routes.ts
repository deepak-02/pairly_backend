import { Router } from 'express';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { authenticated, requireAuth } from '../../middleware/auth.middleware.js';
import { requireEligibleUser } from '../../middleware/eligibility.middleware.js';
import { parseQuery } from '../../middleware/validation.middleware.js';
import { queryIntInRange } from '../../shared/common.schema.js';
import { sendSuccess } from '../../shared/utils.js';

import { discoverProfiles } from './discovery.service.js';

// Mounts discovery excluding self, decided, inactive, and ineligible users.
export function createDiscoveryRouter(): Router {
  const router = Router();
  const env = getEnv();
  const querySchema = z
    .object({
      limit: queryIntInRange(1, env.DISCOVERY_MAX_LIMIT, 'limit').optional(),
      cursor: z.string().min(1).max(512).optional(),
    })
    .strict();

  router.get(
    '/profiles/discover',
    requireAuth,
    requireEligibleUser,
    authenticated(async (req, res, auth) => {
      const { limit = env.DISCOVERY_DEFAULT_LIMIT, cursor } =
        parseQuery(querySchema, req.query);
      sendSuccess(res, await discoverProfiles(auth.uid, limit, cursor));
    }),
  );

  return router;
}
