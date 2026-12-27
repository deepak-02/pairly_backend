import { Router } from 'express';
import { z } from 'zod';
import { authenticated, requireAuth } from '../../middleware/auth.middleware.js';
import { requireEligibleUser } from '../../middleware/eligibility.middleware.js';
import { parseQuery } from '../../middleware/validation.middleware.js';
import { pairIdSchema } from '../../shared/common.schema.js';
import { sendSuccess } from '../../shared/utils.js';
import { getMatch, listMatches } from './match.service.js';

const emptyQuerySchema = z.object({}).strict();
const detailsQuerySchema = z.object({ matchId: pairIdSchema }).strict();

export const matchRouter = Router();

// Mandatory assessment endpoint: returns a direct JSON array of caller matches (no envelope).
matchRouter.get(
  '/matches',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    parseQuery(emptyQuerySchema, req.query);
    res.json(await listMatches(auth.uid));
  }),
);

// Returns one match's details only if the caller participates; otherwise 404.
matchRouter.get(
  '/matches/details',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    const { matchId } = parseQuery(detailsQuerySchema, req.query);
    sendSuccess(res, await getMatch(auth.uid, matchId));
  }),
);
