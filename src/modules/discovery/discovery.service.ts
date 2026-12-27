import { getEnv } from '../../config/env.js';
import { FieldPath } from 'firebase-admin/firestore';
import { getFirestoreDb } from '../../config/firebase.js';
import { validateAdultDob } from '../../shared/age.util.js';
import { COLLECTIONS } from '../../shared/domain.constants.js';
import type { ProfileDocument, UserDocument } from '../../shared/domain.types.js';
import { toPublicProfileDto } from '../profiles/profile.service.js';
import { decodeCursor, encodeCursor } from '../../shared/utils.js';

export async function discoverProfiles(uid: string, limit: number, cursor?: string) {
  const startAfterUid = cursor ? decodeCursor(cursor) : null;

  const db = getFirestoreDb();
  const decisionsSnap = await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection(COLLECTIONS.decisions)
    .get();
  const excluded = new Set<string>([uid, ...decisionsSnap.docs.map((d) => d.id)]);

  const batchSize = Math.min(Math.max(limit * 2, 25), 100);
  const collected: ReturnType<typeof toPublicProfileDto>[] = [];
  let cursorUid = startAfterUid;
  const env = getEnv();

  while (collected.length <= limit) {
    let query = db
      .collection(COLLECTIONS.profiles)
      .where('active', '==', true)
      .orderBy(FieldPath.documentId())
      .limit(batchSize);
    if (cursorUid !== null) query = query.startAfter(cursorUid);

    const snap = await query.get();
    if (snap.empty) {
      break;
    }

    const candidates = snap.docs.filter((doc) => !excluded.has(doc.id));
    if (candidates.length > 0) {
      const userSnaps = await db.getAll(
        ...candidates.map((doc) => db.collection(COLLECTIONS.users).doc(doc.id)),
      );
      for (let idx = 0; idx < candidates.length; idx += 1) {
        const pDoc = candidates[idx];
        const uSnap = userSnaps[idx];
        if (!pDoc || !uSnap?.exists) continue;
        const user = uSnap.data() as UserDocument;
        if (!user.eligible || !user.profileComplete) continue;
        const dobCheck = validateAdultDob(user.dob);
        if (!dobCheck.valid) continue;

        collected.push(toPublicProfileDto(pDoc.id, pDoc.data() as ProfileDocument, env, dobCheck.age));
        if (collected.length > limit) break;
      }
    }

    cursorUid = snap.docs[snap.docs.length - 1]?.id ?? cursorUid;
    if (snap.docs.length < batchSize) {
      break;
    }
  }

  const hasMore = collected.length > limit;
  if (hasMore) collected.pop();
  const last = collected.at(-1);
  return {
    profiles: collected,
    nextCursor: hasMore && last ? encodeCursor(last.uid) : null,
    hasMore,
  };
}
