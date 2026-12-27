import fs from 'node:fs/promises';
import path from 'node:path';
import type { EnvConfig } from './env.js';
import { AppError } from '../shared/app-error.js';

const SAFE_WEBP_FILENAME = /^[A-Za-z0-9_-]+\.webp$/;

// Resolves the single directory used for uploaded user profile images.
function getStorageDir(env: EnvConfig): string {
  return path.resolve(env.UPLOAD_DIR);
}

// Creates the upload directory if it does not exist yet.
export async function ensureStorageDirectory(env: EnvConfig): Promise<string> {
  const dir = getStorageDir(env);
  await fs.mkdir(dir, { recursive: true, mode: 0o750 });
  return dir;
}

// Demo portraits ship with the backend. User uploads stay in the configured directory.
export function resolveStoragePath(env: EnvConfig, filename: string): string {
  if (!SAFE_WEBP_FILENAME.test(filename)) {
    throw AppError.validation('Invalid image reference.');
  }

  const dir = filename.startsWith('demo_')
    ? path.resolve(import.meta.dirname, '../../demo-photos')
    : getStorageDir(env);
  const candidate = path.resolve(dir, filename);
  const expectedPrefix = dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
  if (!candidate.startsWith(expectedPrefix)) {
    throw AppError.forbidden('Access to the requested path is denied.');
  }
  return candidate;
}

// Checks that the upload folder is readable and writable.
export async function checkStorageReadiness(env: EnvConfig): Promise<boolean> {
  try {
    await fs.access(getStorageDir(env), fs.constants.R_OK | fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
