import { FieldValue } from 'firebase-admin/firestore';
import type { EnvConfig } from '../../config/env.js';
import { getFirebaseAuth, getFirestoreDb } from '../../config/firebase.js';
import { validateAdultDob } from '../../shared/age.util.js';
import { AppError } from '../../shared/app-error.js';
import { COLLECTIONS } from '../../shared/domain.constants.js';
import type { AuthenticatedUser, ProfileDocument, UserDocument } from '../../shared/domain.types.js';
import { getOwnProfile } from '../profiles/profile.service.js';

interface SignupInput {
  email: string;
  password: string;
  dob: string;
}

interface LoginInput {
  email: string;
  password: string;
}

// Creates a Firebase Auth account after verifying 18+ DOB, then writes private users/{uid}.
export async function signupUser(input: SignupInput) {
  const dobCheck = validateAdultDob(input.dob);
  if (!dobCheck.valid) {
    throw AppError.validation(dobCheck.message, [{ field: 'dob', message: dobCheck.message }]);
  }

  const auth = getFirebaseAuth();
  let uid: string;
  try {
    uid = (await auth.createUser({ email: input.email, password: input.password, emailVerified: false })).uid;
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
    if (code === 'auth/email-already-exists') {
      throw AppError.conflict('EMAIL_EXISTS', 'An account with this email already exists.');
    }
    if (code === 'auth/invalid-email') {
      throw AppError.validation('Enter a valid email address.', [{ field: 'email', message: 'Enter a valid email address.' }]);
    }
    if (code === 'auth/invalid-password') {
      throw AppError.validation('Password does not meet security requirements.', [
        { field: 'password', message: 'Password must be at least 8 characters and include a number.' },
      ]);
    }
    throw err;
  }

  try {
    const now = FieldValue.serverTimestamp();
    await getFirestoreDb().collection(COLLECTIONS.users).doc(uid).set({
      fullName: '',
      dob: input.dob,
      eligible: true,
      profileComplete: false,
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    // Avoid leaving an orphaned Auth account without its verified DOB record.
    await auth.deleteUser(uid).catch(() => undefined);
    throw err;
  }

  return { uid, eligible: true, profileComplete: false, onboardingRequired: true };
}

// Signs in via Firebase Auth REST API and returns Firebase tokens plus onboarding flags.
export async function loginUser(input: LoginInput, env: EnvConfig) {
  if (!env.FIREBASE_WEB_API_KEY) {
    throw AppError.serviceUnavailable('Login is not configured. Set FIREBASE_WEB_API_KEY.');
  }

  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: input.email,
        password: input.password,
        returnSecureToken: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw AppError.serviceUnavailable('Authentication service is temporarily unavailable.', err);
  }

  const body = (await response.json().catch(() => ({}))) as {
    localId?: string;
    idToken?: string;
    refreshToken?: string;
    expiresIn?: string;
    error?: { message?: string };
  };

  if (!response.ok || !body.localId || !body.idToken) {
    const fbCode = body.error?.message ?? '';
    if (fbCode.startsWith('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      throw AppError.rateLimited('Too many login attempts. Please wait and try again.');
    }
    if (fbCode === 'USER_DISABLED') {
      throw AppError.forbidden('This account has been disabled.');
    }
    if (
      fbCode === 'INVALID_LOGIN_CREDENTIALS' ||
      fbCode === 'EMAIL_NOT_FOUND' ||
      fbCode === 'INVALID_PASSWORD'
    ) {
      throw new AppError({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect email or password.',
      });
    }
    if (fbCode === 'CONFIGURATION_NOT_FOUND' || fbCode === 'OPERATION_NOT_ALLOWED') {
      throw AppError.serviceUnavailable(
        'Email/Password authentication is not enabled in Firebase Authentication yet.',
      );
    }
    throw AppError.serviceUnavailable('Authentication service returned an unexpected response.');
  }

  const userRecord = await getFirebaseAuth().getUser(body.localId);
  const profile = await getOwnProfile(body.localId, env);

  return {
    tokenType: 'Bearer',
    idToken: body.idToken,
    refreshToken: body.refreshToken ?? null,
    expiresIn: Number.parseInt(body.expiresIn ?? '3600', 10),
    user: {
      ...profile,
      email: userRecord.email ?? input.email,
      emailVerified: userRecord.emailVerified,
    },
  };
}

// Revokes the caller's Firebase refresh tokens so active sessions are rejected immediately.
export async function logoutUser(uid: string) {
  await getFirebaseAuth().revokeRefreshTokens(uid);
  return { loggedOut: true };
}

// Fetches caller onboarding flags and refreshes stored age if outdated.
export async function getAuthSession(auth: AuthenticatedUser) {
  const db = getFirestoreDb();
  const userRef = db.collection(COLLECTIONS.users).doc(auth.uid);
  const profileRef = db.collection(COLLECTIONS.profiles).doc(auth.uid);
  const [userSnap, profileSnap] = await db.getAll(userRef, profileRef);

  if (!userSnap?.exists) {
    return {
      uid: auth.uid,
      emailVerified: auth.emailVerified,
      hasUserRecord: false,
      eligible: false,
      profileComplete: false,
      onboardingRequired: true,
      profileActive: false,
    };
  }

  const user = userSnap.data() as UserDocument;
  const profile = profileSnap?.exists ? (profileSnap.data() as ProfileDocument) : null;
  const dobCheck = validateAdultDob(user.dob);
  const eligible = Boolean(user.eligible) && dobCheck.valid;
  const profileComplete = Boolean(user.profileComplete) && profile !== null;

  if (eligible && profileComplete && dobCheck.valid && profile && profile.age !== dobCheck.age) {
    await profileRef.update({ age: dobCheck.age, updatedAt: FieldValue.serverTimestamp() });
  }

  return {
    uid: auth.uid,
    emailVerified: auth.emailVerified,
    hasUserRecord: true,
    eligible,
    profileComplete,
    onboardingRequired: !(eligible && profileComplete),
    profileActive: Boolean(profile?.active),
  };
}
