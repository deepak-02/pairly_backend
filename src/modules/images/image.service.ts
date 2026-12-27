import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { FieldValue, type Timestamp } from 'firebase-admin/firestore';
import sharp from 'sharp';
import type { EnvConfig } from '../../config/env.js';
import { getFirestoreDb } from '../../config/firebase.js';
import { ensureStorageDirectory, resolveStoragePath } from '../../config/storage.js';
import { AppError } from '../../shared/app-error.js';
import { COLLECTIONS } from '../../shared/domain.constants.js';
import type {
  AuthenticatedUser,
  ImageDocument,
  MatchDocument,
  ProfileDocument,
  UserDocument,
} from '../../shared/domain.types.js';
import { assertEligibleAccount, generatePairId } from '../../shared/utils.js';

// Builds the fixed-route URL for an uploaded profile image.
export function resolveProfileImageUrl(env: EnvConfig, imageId: string | null): string | null {
  return imageId ? `${env.APP_BASE_URL}/images/profile?imageId=${encodeURIComponent(imageId)}` : null;
}

// Sniffs file magic bytes to reject spoofed MIME types, SVGs, or executables.
function detectImageFormat(buffer: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) return 'png';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp';
  }
  return null;
}

// Decodes, rotates, resizes, strips EXIF, and re-encodes an image as WebP.
async function processUploadedImage(rawBuffer: Buffer, env: EnvConfig) {
  if (rawBuffer.length === 0) {
    throw AppError.validation('Uploaded image file is empty.', [
      { field: 'image', message: 'Provide a non-empty JPEG, PNG, or WebP image.' },
    ]);
  }
  if (rawBuffer.length > env.MAX_IMAGE_SIZE_BYTES) {
    throw AppError.payloadTooLarge(`Image must be ${env.MAX_IMAGE_SIZE_MB} MB or smaller.`);
  }
  if (!detectImageFormat(rawBuffer)) {
    throw AppError.unsupportedMediaType('Unsupported or invalid image content. Only JPEG, PNG, and WebP images are allowed.');
  }

  try {
    const pipeline = sharp(rawBuffer, {
      limitInputPixels: env.IMAGE_MAX_INPUT_PIXELS,
      failOn: 'error',
      sequentialRead: true,
    });
    const meta = await pipeline.metadata();
    if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format) || !meta.width || !meta.height) {
      throw AppError.unsupportedMediaType('Unsupported or malformed image data.');
    }
    if (meta.width * meta.height > env.IMAGE_MAX_INPUT_PIXELS) {
      throw AppError.validation('Image dimensions exceed the maximum allowed resolution.');
    }
    // Omitting .withMetadata() strips EXIF/IPTC/XMP metadata automatically.
    const out = await pipeline
      .rotate()
      .resize({ width: env.IMAGE_MAX_WIDTH, height: env.IMAGE_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: env.IMAGE_WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });

    const etagHash = createHash('sha256').update(out.data).digest('hex').slice(0, 32);
    return { buffer: out.data, width: out.info.width, height: out.info.height, sizeBytes: out.info.size, etag: `"${etagHash}"` };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.unsupportedMediaType('Unable to decode image content. Upload a valid JPEG, PNG, or WebP image.');
  }
}

// Reads a previous user-uploaded image ref inside a tx so we can mark it retained.
async function loadRetainablePreviousImage(
  db: FirebaseFirestore.Firestore,
  tx: FirebaseFirestore.Transaction,
  ownerUid: string,
  previousImageId: string | null,
  nextImageId: string,
) {
  if (!previousImageId || previousImageId === nextImageId) return null;
  const ref = db.collection(COLLECTIONS.images).doc(previousImageId);
  const snap = await tx.get(ref);
  if (!snap.exists) return null;
  const doc = snap.data() as ImageDocument;
  return doc.category === 'profile' && doc.ownerUid === ownerUid ? ref : null;
}

// Saves a sanitized WebP photo into storage/ and commits metadata atomically.
export async function uploadProfileImage(ownerUid: string, rawBuffer: Buffer, env: EnvConfig) {
  await ensureStorageDirectory(env);
  const processed = await processUploadedImage(rawBuffer, env);

  const imageId = `img_${randomUUID().replaceAll('-', '')}`;
  const storageFilename = `${imageId}.webp`;
  const tempPath = resolveStoragePath(env, `tmp_${randomUUID().replaceAll('-', '')}.webp`);
  const finalPath = resolveStoragePath(env, storageFilename);

  await fs.writeFile(tempPath, processed.buffer, { mode: 0o640 });
  try {
    await fs.rename(tempPath, finalPath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }

  const db = getFirestoreDb();
  const userRef = db.collection(COLLECTIONS.users).doc(ownerUid);
  const profileRef = db.collection(COLLECTIONS.profiles).doc(ownerUid);
  const imageRef = db.collection(COLLECTIONS.images).doc(imageId);

  try {
    await db.runTransaction(async (tx) => {
      const [userSnap, profileSnap] = await Promise.all([tx.get(userRef), tx.get(profileRef)]);
      const user = userSnap.exists ? (userSnap.data() as UserDocument) : null;
      const profile = profileSnap.exists ? (profileSnap.data() as ProfileDocument) : null;
      assertEligibleAccount(user, profile, { requireActive: true });

      const prevRef = await loadRetainablePreviousImage(db, tx, ownerUid, profile!.imageId, imageId);
      const now = FieldValue.serverTimestamp();
      tx.set(imageRef, {
        imageId,
        ownerUid,
        category: 'profile',
        storageFilename,
        mimeType: 'image/webp',
        sizeBytes: processed.sizeBytes,
        width: processed.width,
        height: processed.height,
        etag: processed.etag,
        isPublic: false,
        status: 'active',
        createdAt: now as unknown as Timestamp,
        updatedAt: now as unknown as Timestamp,
      } satisfies ImageDocument);
      tx.update(profileRef, { imageId, updatedAt: now });
      if (prevRef) tx.update(prevRef, { status: 'retained', updatedAt: now });
    });
  } catch (err) {
    // Undo the disk write if the Firestore commit fails.
    await fs.unlink(finalPath).catch(() => undefined);
    throw err;
  }

  return { imageId, imageUrl: resolveProfileImageUrl(env, imageId)! };
}

// Clears the active image ref and retains any prior upload referenced by matches.
export async function removeProfileImage(ownerUid: string) {
  const db = getFirestoreDb();
  const userRef = db.collection(COLLECTIONS.users).doc(ownerUid);
  const profileRef = db.collection(COLLECTIONS.profiles).doc(ownerUid);

  return db.runTransaction(async (tx) => {
    const [userSnap, profileSnap] = await Promise.all([tx.get(userRef), tx.get(profileRef)]);
    const user = userSnap.exists ? (userSnap.data() as UserDocument) : null;
    const profile = profileSnap.exists ? (profileSnap.data() as ProfileDocument) : null;
    assertEligibleAccount(user, profile);

    const prevRef = await loadRetainablePreviousImage(db, tx, ownerUid, profile!.imageId, '');
    const now = FieldValue.serverTimestamp();
    tx.update(profileRef, { imageId: null, updatedAt: now });
    if (prevRef) tx.update(prevRef, { status: 'retained', updatedAt: now });

    return { imageId: null, imageUrl: null };
  });
}

// Checks caller authorization and verifies the WebP file exists before streaming.
export async function resolveAuthorizedImageFile(
  imageId: string,
  callerAuth: AuthenticatedUser,
  env: EnvConfig,
) {
  const db = getFirestoreDb();
  const imageSnap = await db.collection(COLLECTIONS.images).doc(imageId).get();
  const imageDoc = imageSnap.exists ? (imageSnap.data() as ImageDocument) : null;
  if (!imageDoc || imageDoc.status === 'deleted' || imageDoc.category !== 'profile' || !imageDoc.ownerUid) {
    throw AppError.notFound('Image not found.');
  }

  const ownerUid = imageDoc.ownerUid;
  if (callerAuth.uid !== ownerUid) {
    const [callerUserSnap, callerProfileSnap, ownerProfileSnap] = await db.getAll(
      db.collection(COLLECTIONS.users).doc(callerAuth.uid),
      db.collection(COLLECTIONS.profiles).doc(callerAuth.uid),
      db.collection(COLLECTIONS.profiles).doc(ownerUid),
    );
    assertEligibleAccount(
      callerUserSnap?.exists ? (callerUserSnap.data() as UserDocument) : null,
      callerProfileSnap?.exists ? (callerProfileSnap.data() as ProfileDocument) : null,
      { requireActive: true },
    );

    const ownerProfile = ownerProfileSnap?.exists ? (ownerProfileSnap.data() as ProfileDocument) : null;
    const isActiveImage =
      imageDoc.status === 'active' && ownerProfile?.active && ownerProfile.imageId === imageId;

    if (!isActiveImage) {
      const matchSnap = await db.collection(COLLECTIONS.matches).doc(generatePairId(callerAuth.uid, ownerUid)).get();
      const sharedInMatch =
        matchSnap.exists && (matchSnap.data() as MatchDocument).participants[ownerUid]?.imageId === imageId;
      if (!sharedInMatch) throw AppError.notFound('Image not found.');
    }
  }

  const filePath = resolveStoragePath(env, imageDoc.storageFilename);
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) throw AppError.notFound('Image file is unavailable.');
  } catch (err) {
    if (err instanceof AppError) throw err;
    const code = typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
    if (code === 'ENOENT') throw AppError.notFound('Image file is unavailable.');
    throw err;
  }

  return {
    filePath,
    mimeType: imageDoc.mimeType,
    sizeBytes: imageDoc.sizeBytes,
    etag: imageDoc.etag,
    cacheControl: 'private, max-age=300, must-revalidate',
  };
}
