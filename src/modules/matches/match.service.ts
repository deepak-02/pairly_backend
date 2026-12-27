import { getEnv, type EnvConfig } from '../../config/env.js';
import { getFirestoreDb } from '../../config/firebase.js';
import { AppError } from '../../shared/app-error.js';
import { COLLECTIONS } from '../../shared/domain.constants.js';
import type { MatchDocument } from '../../shared/domain.types.js';
import { resolveProfileImageUrl } from '../images/image.service.js';
import { timestampToIso } from '../../shared/utils.js';

// Maps a match document to the other participant's safe summary fields.
function mapMatch(matchId: string, match: MatchDocument, callerUid: string, env: EnvConfig) {
  if (!match.participantIds.includes(callerUid)) return null;
  const otherUid = match.participantIds.find((id) => id !== callerUid);
  const snapshot = otherUid ? match.participants[otherUid] : undefined;
  if (!snapshot) return null;

  return {
    matchId,
    firstName: snapshot.firstName,
    age: snapshot.age,
    city: snapshot.city,
    image: resolveProfileImageUrl(env, snapshot.imageId),
    matchedAt: timestampToIso(match.matchedAt),
  };
}

export async function listMatches(uid: string) {
  const env = getEnv();
  const snap = await getFirestoreDb()
    .collection(COLLECTIONS.matches)
    .where('participantIds', 'array-contains', uid)
    .orderBy('matchedAt', 'desc')
    .get();

  return snap.docs
    .map((doc) => mapMatch(doc.id, doc.data() as MatchDocument, uid, env))
    .filter((item) => item !== null);
}

export async function getMatch(uid: string, matchId: string) {
  const snap = await getFirestoreDb().collection(COLLECTIONS.matches).doc(matchId).get();
  const mapped = snap.exists
    ? mapMatch(matchId, snap.data() as MatchDocument, uid, getEnv())
    : null;
  if (!mapped) throw AppError.notFound('Match not found.');
  return mapped;
}
