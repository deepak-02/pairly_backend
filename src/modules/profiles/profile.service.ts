import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { EnvConfig } from '../../config/env.js';
import { getFirestoreDb } from '../../config/firebase.js';
import { deriveFirstName, validateAdultDob } from '../../shared/age.util.js';
import { AppError } from '../../shared/app-error.js';
import { COLLECTIONS, type Gender, type Interest } from '../../shared/domain.constants.js';
import type { ProfileDocument, UserDocument } from '../../shared/domain.types.js';
import { assertEligibleAccount, timestampToIso } from '../../shared/utils.js';
import { resolveProfileImageUrl } from '../images/image.service.js';

interface CreateProfileInput {
  fullName: string;
  dob?: string;
  gender: Gender;
  city: string;
  bio: string;
  interests: Interest[];
}

interface UpdateProfileInput {
  fullName?: string;
  gender?: Gender;
  city?: string;
  bio?: string;
  interests?: Interest[];
}

// Fetches a user's private account and public profile docs together.
export async function getUserAndProfile(uid: string) {
  const db = getFirestoreDb();
  const [userSnap, profileSnap] = await db.getAll(
    db.collection(COLLECTIONS.users).doc(uid),
    db.collection(COLLECTIONS.profiles).doc(uid),
  );
  return {
    user: userSnap?.exists ? (userSnap.data() as UserDocument) : null,
    profile: profileSnap?.exists ? (profileSnap.data() as ProfileDocument) : null,
  };
}

// Maps a Firestore profile doc to the safe public DTO (no DOB or full name).
export function toPublicProfileDto(
  uid: string,
  profile: ProfileDocument,
  env: EnvConfig,
  overrideAge?: number,
) {
  return {
    uid,
    firstName: profile.firstName,
    age: overrideAge ?? profile.age,
    gender: profile.gender,
    city: profile.city,
    bio: profile.bio,
    interests: [...profile.interests],
    imageUrl: resolveProfileImageUrl(env, profile.imageId),
  };
}

// Maps private user + public profile docs into the owner-only DTO.
function toOwnProfileDto(
  uid: string,
  user: UserDocument,
  profile: ProfileDocument,
  env: EnvConfig,
  overrideAge?: number,
) {
  return {
    uid,
    fullName: user.fullName,
    firstName: profile.firstName,
    dob: user.dob,
    age: overrideAge ?? profile.age,
    gender: profile.gender,
    city: profile.city,
    bio: profile.bio,
    interests: [...profile.interests],
    imageId: profile.imageId,
    imageUrl: resolveProfileImageUrl(env, profile.imageId),
    eligible: user.eligible,
    profileComplete: user.profileComplete,
    onboardingRequired: !(user.eligible && user.profileComplete),
    active: profile.active,
    createdAt: timestampToIso(user.createdAt),
    updatedAt: timestampToIso(profile.updatedAt),
  };
}

// Compares two string arrays to detect identical onboarding retries.
function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

// Atomically completes onboarding, reusing signup DOB when present and keeping DOB immutable.
export async function createOwnProfile(uid: string, input: CreateProfileInput, env: EnvConfig) {
  const firstName = deriveFirstName(input.fullName);
  const db = getFirestoreDb();
  const userRef = db.collection(COLLECTIONS.users).doc(uid);
  const profileRef = db.collection(COLLECTIONS.profiles).doc(uid);

  const txResult = await db.runTransaction(async (tx) => {
    const [userSnap, profileSnap] = await Promise.all([tx.get(userRef), tx.get(profileRef)]);
    const existingUser = userSnap.exists ? (userSnap.data() as UserDocument) : null;

    const effectiveDob = existingUser ? existingUser.dob : input.dob;
    if (!effectiveDob) {
      throw AppError.validation('Date of birth is required.', [
        { field: 'dob', message: 'Date of birth is required to complete onboarding.' },
      ]);
    }
    if (existingUser && input.dob !== undefined && input.dob !== existingUser.dob) {
      throw AppError.conflict('DOB_IMMUTABLE', 'Date of birth cannot be modified after signup.', [
        { field: 'dob', message: 'Date of birth is immutable.' },
      ]);
    }

    const dobCheck = validateAdultDob(effectiveDob);
    if (!dobCheck.valid) {
      throw AppError.validation(dobCheck.message, [{ field: 'dob', message: dobCheck.message }]);
    }

    if (existingUser?.profileComplete && profileSnap.exists) {
      const existingProfile = profileSnap.data() as ProfileDocument;
      const isRetry =
        existingUser.fullName === input.fullName &&
        existingProfile.gender === input.gender &&
        existingProfile.city === input.city &&
        existingProfile.bio === input.bio &&
        arraysEqual(existingProfile.interests, input.interests);

      if (isRetry) {
        return { user: existingUser, profile: existingProfile, age: dobCheck.age, created: false };
      }
      throw AppError.conflict(
        'PROFILE_ALREADY_EXISTS',
        'Profile onboarding is already complete. Use PATCH /profiles/me to update your profile.',
      );
    }

    const nowTs = Timestamp.now();
    const serverNow = FieldValue.serverTimestamp();
    const userWrite: UserDocument = {
      fullName: input.fullName,
      dob: effectiveDob,
      eligible: true,
      profileComplete: true,
      createdAt: existingUser?.createdAt ?? (serverNow as unknown as Timestamp),
      updatedAt: serverNow as unknown as Timestamp,
    };
    const profileWrite: ProfileDocument = {
      firstName,
      age: dobCheck.age,
      gender: input.gender,
      city: input.city,
      bio: input.bio,
      interests: [...input.interests],
      imageId: null,
      active: true,
      updatedAt: serverNow as unknown as Timestamp,
    };

    tx.set(userRef, userWrite);
    tx.set(profileRef, profileWrite);
    return {
      user: { ...userWrite, createdAt: existingUser?.createdAt ?? nowTs, updatedAt: nowTs },
      profile: { ...profileWrite, updatedAt: nowTs },
      age: dobCheck.age,
      created: true,
    };
  });

  return {
    profile: toOwnProfileDto(uid, txResult.user, txResult.profile, env, txResult.age),
    created: txResult.created,
  };
}

// Returns the caller's profile (refreshing stale age) or an incomplete onboarding flag.
export async function getOwnProfile(uid: string, env: EnvConfig) {
  const { user, profile } = await getUserAndProfile(uid);
  if (!user || !profile || !user.profileComplete) {
    return {
      uid,
      eligible: Boolean(user?.eligible),
      profileComplete: false,
      onboardingRequired: true,
      profile: null,
    };
  }

  const dobCheck = validateAdultDob(user.dob);
  const currentAge = dobCheck.valid ? dobCheck.age : profile.age;
  if (dobCheck.valid && profile.age !== dobCheck.age) {
    await getFirestoreDb().collection(COLLECTIONS.profiles).doc(uid).update({
      age: dobCheck.age,
      updatedAt: FieldValue.serverTimestamp(),
    });
    profile.age = dobCheck.age;
    profile.updatedAt = Timestamp.now();
  }
  return toOwnProfileDto(uid, user, profile, env, currentAge);
}

// Updates editable profile fields atomically while keeping DOB and age server-controlled.
export async function updateOwnProfile(uid: string, input: UpdateProfileInput, env: EnvConfig) {
  const db = getFirestoreDb();
  const userRef = db.collection(COLLECTIONS.users).doc(uid);
  const profileRef = db.collection(COLLECTIONS.profiles).doc(uid);

  const txResult = await db.runTransaction(async (tx) => {
    const [userSnap, profileSnap] = await Promise.all([tx.get(userRef), tx.get(profileRef)]);
    const user = userSnap.exists ? (userSnap.data() as UserDocument) : null;
    const profile = profileSnap.exists ? (profileSnap.data() as ProfileDocument) : null;
    const age = assertEligibleAccount(user, profile);

    const nextFullName = input.fullName ?? user!.fullName;
    const nextFirstName = deriveFirstName(nextFullName);
    const nextGender = input.gender ?? profile!.gender;
    const nextCity = input.city ?? profile!.city;
    const nextBio = input.bio ?? profile!.bio;
    const nextInterests = input.interests ? [...input.interests] : [...profile!.interests];
    const serverNow = FieldValue.serverTimestamp();
    const nowTs = Timestamp.now();

    tx.update(userRef, { fullName: nextFullName, updatedAt: serverNow });
    tx.update(profileRef, {
      firstName: nextFirstName,
      age,
      gender: nextGender,
      city: nextCity,
      bio: nextBio,
      interests: nextInterests,
      updatedAt: serverNow,
    });

    return {
      user: { ...user!, fullName: nextFullName, updatedAt: nowTs },
      profile: {
        ...profile!,
        firstName: nextFirstName,
        age,
        gender: nextGender,
        city: nextCity,
        bio: nextBio,
        interests: nextInterests,
        updatedAt: nowTs,
      },
      age,
    };
  });

  return toOwnProfileDto(uid, txResult.user, txResult.profile, env, txResult.age);
}

// Returns sanitized public profile fields for an active, eligible target user.
export async function getSanitizedProfileDetails(targetUid: string, env: EnvConfig) {
  const { user, profile } = await getUserAndProfile(targetUid);
  if (!user || !profile || !user.eligible || !user.profileComplete || !profile.active) {
    throw AppError.notFound('Profile not found.');
  }
  const dobCheck = validateAdultDob(user.dob);
  if (!dobCheck.valid) throw AppError.notFound('Profile not found.');
  return toPublicProfileDto(targetUid, profile, env, dobCheck.age);
}
