import { Router } from 'express';
import { z } from 'zod';
import { authenticated, requireAuth } from '../../middleware/auth.middleware.js';
import { requireEligibleUser } from '../../middleware/eligibility.middleware.js';
import { parseBody, parseQuery } from '../../middleware/validation.middleware.js';
import { queryIntInRange, uidSchema } from '../../shared/common.schema.js';
import { DECISIONS } from '../../shared/domain.constants.js';
import { sendSuccess } from '../../shared/utils.js';
import { getOwnDecisionStatus, listOwnDecisions, resetDecisions, submitDecision } from './decision.service.js';

const submitSchema = z
  .object({
    targetUid: uidSchema,
    decision: z.enum(DECISIONS, { error: 'Decision must be either "accept" or "decline".' }),
  })
  .strict();
const statusQuerySchema = z.object({ targetUid: uidSchema }).strict();
const listQuerySchema = z
  .object({
    limit: queryIntInRange(1, 100, 'limit').optional(),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const decisionRouter = Router();

decisionRouter.post(
  '/decisions/reset',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    parseBody(z.strictObject({ confirm: z.literal(true) }), req.body);
    sendSuccess(res, await resetDecisions(auth.uid));
  }),
);

// Lists the caller's own recorded decisions.
decisionRouter.get(
  '/decisions/me',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    sendSuccess(
      res,
      await listOwnDecisions(auth.uid, parseQuery(listQuerySchema, req.query)),
    );
  }),
);

// Returns the caller's decision status without leaking the other person's unilateral choice.
decisionRouter.get(
  '/decisions/status',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    const { targetUid } = parseQuery(statusQuerySchema, req.query);
    sendSuccess(res, await getOwnDecisionStatus(auth.uid, targetUid));
  }),
);

// Submits an accept or decline decision transactionally.
decisionRouter.post(
  '/decisions',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    const { targetUid, decision } = parseBody(submitSchema, req.body);
    sendSuccess(res, await submitDecision(auth.uid, targetUid, decision));
  }),
);
