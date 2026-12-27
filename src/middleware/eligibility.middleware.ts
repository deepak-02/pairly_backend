import type { RequestHandler } from 'express';
import { getUserAndProfile } from '../modules/profiles/profile.service.js';
import { AppError } from '../shared/app-error.js';
import { assertEligibleAccount, asyncHandler } from '../shared/utils.js';

// Ensures the authenticated caller completed adult onboarding and has an active profile.
export const requireEligibleUser: RequestHandler = asyncHandler(async (req, _res, next) => {
  const uid = req.auth?.uid;
  if (!uid) throw AppError.authRequired();

  const { user, profile } = await getUserAndProfile(uid);
  assertEligibleAccount(user, profile, { requireActive: true });
  next();
});
