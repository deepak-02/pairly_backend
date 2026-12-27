import { Router } from 'express';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { authenticated, requireAuth } from '../../middleware/auth.middleware.js';
import { requireEligibleUser } from '../../middleware/eligibility.middleware.js';
import { parseBody, parseQuery } from '../../middleware/validation.middleware.js';
import { adultDobSchema, normalizeWhitespace, uidSchema } from '../../shared/common.schema.js';
import {
  ALLOWED_GENDERS,
  ALLOWED_INTERESTS,
  PROFILE_LIMITS,
} from '../../shared/domain.constants.js';
import { asyncHandler, sendSuccess } from '../../shared/utils.js';
import {
  createOwnProfile,
  getOwnProfile,
  getSanitizedProfileDetails,
  updateOwnProfile,
} from './profile.service.js';

const fullNameSchema = z
  .string({ error: 'Full name is required.' })
  .transform(normalizeWhitespace)
  .refine((v) => v.length >= PROFILE_LIMITS.fullNameMin, `Full name must be at least ${PROFILE_LIMITS.fullNameMin} characters.`)
  .refine((v) => v.length <= PROFILE_LIMITS.fullNameMax, `Full name must be at most ${PROFILE_LIMITS.fullNameMax} characters.`);

const citySchema = z
  .string({ error: 'City is required.' })
  .transform(normalizeWhitespace)
  .refine((v) => v.length >= PROFILE_LIMITS.cityMin, 'City is required.')
  .refine((v) => v.length <= PROFILE_LIMITS.cityMax, `City must be at most ${PROFILE_LIMITS.cityMax} characters.`);

const bioSchema = z
  .string({ error: 'Bio must be a string.' })
  .transform((v) => v.trim())
  .refine((v) => v.length <= PROFILE_LIMITS.bioMax, `Bio must be at most ${PROFILE_LIMITS.bioMax} characters.`);

const genderSchema = z.enum(ALLOWED_GENDERS, {
  error: `Gender must be one of: ${ALLOWED_GENDERS.join(', ')}.`,
});

const interestsSchema = z
  .array(z.enum(ALLOWED_INTERESTS, { error: `Interests must be drawn from: ${ALLOWED_INTERESTS.join(', ')}.` }))
  .min(PROFILE_LIMITS.minInterests, `Select at least ${PROFILE_LIMITS.minInterests} interest.`)
  .max(PROFILE_LIMITS.maxInterests, `Select at most ${PROFILE_LIMITS.maxInterests} interests.`)
  .refine((items) => new Set(items).size === items.length, 'Interests must not contain duplicate values.');

const profileFields = z.strictObject({
  fullName: fullNameSchema,
  gender: genderSchema,
  city: citySchema,
  bio: bioSchema,
  interests: interestsSchema,
});

const createProfileSchema = profileFields.extend({
  dob: adultDobSchema.optional(),
  bio: bioSchema.default(''),
});

const updateProfileSchema = profileFields.partial()
  .refine((data) => Object.values(data).some((v) => v !== undefined), 'Provide at least one editable profile field.');

const detailsQuerySchema = z.object({ uid: uidSchema }).strict();

export const profileRouter = Router();

// Gets the caller's own profile or incomplete onboarding state.
profileRouter.get(
  '/profiles/me',
  requireAuth,
  authenticated(async (_req, res, auth) => {
    sendSuccess(res, await getOwnProfile(auth.uid, getEnv()));
  }),
);

// Completes adult profile onboarding atomically.
profileRouter.post(
  '/profiles/me',
  requireAuth,
  authenticated(async (req, res, auth) => {
    const { profile, created } = await createOwnProfile(
      auth.uid,
      parseBody(createProfileSchema, req.body),
      getEnv(),
    );
    sendSuccess(res, profile, created ? 201 : 200);
  }),
);

// Updates editable fields on the caller's profile.
profileRouter.patch(
  '/profiles/me',
  requireAuth,
  requireEligibleUser,
  authenticated(async (req, res, auth) => {
    sendSuccess(
      res,
      await updateOwnProfile(
        auth.uid,
        parseBody(updateProfileSchema, req.body),
        getEnv(),
      ),
    );
  }),
);

// Returns sanitized public details for a target UID.
profileRouter.get(
  '/profiles/details',
  requireAuth,
  requireEligibleUser,
  asyncHandler(async (req, res) => {
    const { uid } = parseQuery(detailsQuerySchema, req.query);
    sendSuccess(res, await getSanitizedProfileDetails(uid, getEnv()));
  }),
);
