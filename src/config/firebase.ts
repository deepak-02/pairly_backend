import fs from 'node:fs';
import { applicationDefault, deleteApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { EnvConfig } from './env.js';

let firebaseApp: App | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

// Checks that a configured service-account JSON exists and targets the expected project.
function validateServiceAccountFile(credentialsPath: string, expectedProjectId: string): void {
  if (!fs.existsSync(credentialsPath)) {
    throw new Error(
      `GOOGLE_APPLICATION_CREDENTIALS points to a missing file: ${credentialsPath}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
  } catch {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS file is not valid JSON.');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS must contain a JSON object.');
  }

  const projectId = (parsed as { project_id?: unknown }).project_id;
  if (typeof projectId === 'string' && projectId !== expectedProjectId) {
    throw new Error(
      `Firebase project mismatch: credentials target "${projectId}" but FIREBASE_PROJECT_ID is "${expectedProjectId}".`,
    );
  }
}

// Initializes Firebase Admin once using GOOGLE_APPLICATION_CREDENTIALS or ADC.
export function initFirebase(env: EnvConfig): { app: App; auth: Auth; db: Firestore } {
  if (firebaseApp && authInstance && firestoreInstance) {
    return { app: firebaseApp, auth: authInstance, db: firestoreInstance };
  }

  const existingApps = getApps();
  if (existingApps.length > 0 && existingApps[0]) {
    firebaseApp = existingApps[0];
    authInstance = getAuth(firebaseApp);
    firestoreInstance = getFirestore(firebaseApp);
    return { app: firebaseApp, auth: authInstance, db: firestoreInstance };
  }

  if (env.GOOGLE_APPLICATION_CREDENTIALS) {
    validateServiceAccountFile(env.GOOGLE_APPLICATION_CREDENTIALS, env.FIREBASE_PROJECT_ID);
    process.env.GOOGLE_APPLICATION_CREDENTIALS = env.GOOGLE_APPLICATION_CREDENTIALS;
  }

  firebaseApp = initializeApp({
    credential: applicationDefault(),
    projectId: env.FIREBASE_PROJECT_ID,
  });

  authInstance = getAuth(firebaseApp);
  firestoreInstance = getFirestore(firebaseApp);
  firestoreInstance.settings({ ignoreUndefinedProperties: true });

  return { app: firebaseApp, auth: authInstance, db: firestoreInstance };
}

// Returns the initialized Firebase Admin Auth instance.
export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    throw new Error('Firebase Admin Auth has not been initialized. Call initFirebase() first.');
  }
  return authInstance;
}

// Returns the initialized Firestore Admin instance.
export function getFirestoreDb(): Firestore {
  if (!firestoreInstance) {
    throw new Error('Firebase Admin Firestore has not been initialized. Call initFirebase() first.');
  }
  return firestoreInstance;
}

// Terminates Firestore and deletes the Admin app during graceful shutdown.
export async function closeFirebase(): Promise<void> {
  if (firestoreInstance) {
    await firestoreInstance.terminate().catch(() => undefined);
    firestoreInstance = null;
  }
  authInstance = null;
  if (firebaseApp) {
    await deleteApp(firebaseApp).catch(() => undefined);
    firebaseApp = null;
  }
}
