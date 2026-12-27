import { FieldPath, FieldValue, type WithFieldValue } from 'firebase-admin/firestore';
import { getFirestoreDb } from '../../config/firebase.js';
import { validateAdultDob } from '../../shared/age.util.js';
import { AppError } from '../../shared/app-error.js';
import { COLLECTIONS, type Decision } from '../../shared/domain.constants.js';
import type {
  DecisionDocument,
  MatchDocument,
  PairDocument,
  ProfileDocument,
  UserDocument,
} from '../../shared/domain.types.js';
import {
  assertEligibleAccount,
  decodeCursor,
  encodeCursor,
  generatePairId,
  sortParticipantIds,
  timestampToIso,
} from '../../shared/utils.js';

// Records accept/decline atomically on canonical pair state; never leaks unilateral decisions.
export async function submitDecision(actorUid: string, targetUid: string, decision: Decision) {
  if (actorUid === targetUid) {
    throw AppError.validation('You cannot submit a decision for your own profile.', [
      { field: 'targetUid', message: 'Target user must be different from the authenticated user.' },
    ]);
  }

  const pairId = generatePairId(actorUid, targetUid);
  const participantIds = sortParticipantIds(actorUid, targetUid);
  const db = getFirestoreDb();

  const users = db.collection(COLLECTIONS.users);
  const profiles = db.collection(COLLECTIONS.profiles);
  const pairRef = db.collection(COLLECTIONS.pairs).doc(pairId);
  const actorDecisionRef = users.doc(actorUid).collection(COLLECTIONS.decisions).doc(targetUid);
  const matchRef = db.collection(COLLECTIONS.matches).doc(pairId);

  return db.runTransaction(async (tx) => {
    const [actor, profile, target, otherProfile, pair, prior, match] = await tx.getAll(
      users.doc(actorUid), profiles.doc(actorUid), users.doc(targetUid), profiles.doc(targetUid),
      pairRef, actorDecisionRef, matchRef,
    );
    const actorProfile = profile?.data() as ProfileDocument | undefined;
    const targetProfile = otherProfile?.data() as ProfileDocument | undefined;
    const targetUser = target?.data() as UserDocument | undefined;
    if (!actorProfile) throw AppError.onboardingRequired();
    const actorAge = assertEligibleAccount(
      (actor?.data() as UserDocument | undefined) ?? null,
      actorProfile,
      { requireActive: true },
    );

    if (!targetUser || !targetProfile) throw AppError.notFound('Target profile is not available.');
    const targetDob = validateAdultDob(targetUser.dob);
    if (!targetUser.eligible || !targetUser.profileComplete || !targetDob.valid || !targetProfile.active) {
      throw AppError.notFound('Target profile is not available.');
    }

    const existingPair = pair?.data() as PairDocument | undefined;
    const existingDecisionDoc = prior?.data() as DecisionDocument | undefined;
    const existingMatch = match?.data() as MatchDocument | undefined;
    const result = existingMatch
      ? { targetUid, decision, matched: true, matchId: pairId, matchedAt: timestampToIso(existingMatch.matchedAt) }
      : { targetUid, decision, matched: false };
    const existingActorDecision =
      existingDecisionDoc?.decision ?? existingPair?.decisions[actorUid]?.decision ?? null;

    if (existingActorDecision !== null) {
      if (existingActorDecision !== decision) {
        throw AppError.conflict(
          'DECISION_CONFLICT',
          'Your decision for this profile has already been recorded and cannot be changed.',
        );
      }
      return result;
    }

    const targetState = existingPair?.decisions[targetUid] ?? {
      decision: null,
      decidedAt: null,
    };
    const serverNow = FieldValue.serverTimestamp();
    const isMutual = decision === 'accept' && targetState.decision === 'accept';
    const isClosed = decision === 'decline' || targetState.decision === 'decline';

    tx.set(actorDecisionRef, { targetUid, decision, decidedAt: serverNow });
    tx.set(pairRef, {
      participantIds,
      decisions: {
        [actorUid]: { decision, decidedAt: serverNow },
        [targetUid]: targetState,
      },
      status: isMutual ? 'matched' : isClosed ? 'closed' : 'pending',
      createdAt: existingPair?.createdAt ?? serverNow,
      updatedAt: serverNow,
    } satisfies WithFieldValue<PairDocument>);

    if (!isMutual) return { targetUid, decision, matched: false };
    if (existingMatch) return result;

    tx.set(matchRef, {
      participantIds,
      matchedAt: serverNow,
      participants: {
        [actorUid]: { firstName: actorProfile.firstName, age: actorAge, city: actorProfile.city, imageId: actorProfile.imageId },
        [targetUid]: { firstName: targetProfile.firstName, age: targetDob.age, city: targetProfile.city, imageId: targetProfile.imageId },
      },
    } satisfies WithFieldValue<MatchDocument>);
    return { targetUid, decision, matched: true, matchId: pairId, matchedAt: new Date().toISOString() };
  });
}

// Reset only the caller's side. A prior decision from the other participant still counts.
export async function resetDecisions(uid: string) {
  const db = getFirestoreDb();
  const decisions = db.collection(COLLECTIONS.users).doc(uid).collection(COLLECTIONS.decisions);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(decisions);
    if (snapshot.empty) return { cleared: 0 };

    const refs = snapshot.docs.map(({ id }) =>
      db.collection(COLLECTIONS.pairs).doc(generatePairId(uid, id)),
    );
    const pairs = await tx.getAll(...refs);
    for (const [index, choice] of snapshot.docs.entries()) {
      const pair = pairs[index]!.data() as PairDocument | undefined;
      const ref = refs[index]!;
      const other = pair?.decisions[choice.id];
      tx.delete(choice.ref);
      tx.delete(db.collection(COLLECTIONS.matches).doc(ref.id));
      if (pair && other?.decision) {
        tx.set(ref, {
          ...pair,
          decisions: { [uid]: { decision: null, decidedAt: null }, [choice.id]: other },
          status: other.decision === 'accept' ? 'pending' : 'closed',
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (pair) {
        tx.delete(ref);
      }
    }
    return { cleared: snapshot.size };
  });
}

// Lists the caller's own decisions with opaque cursor pagination.
export async function listOwnDecisions(actorUid: string, options: { limit?: number; cursor?: string }) {
  const limit = options.limit ?? 20;
  let query = getFirestoreDb()
    .collection(COLLECTIONS.users)
    .doc(actorUid)
    .collection(COLLECTIONS.decisions)
    .orderBy(FieldPath.documentId())
    .limit(limit + 1);
  if (options.cursor) query = query.startAfter(decodeCursor(options.cursor));

  const snap = await query.get();
  const hasMore = snap.docs.length > limit;
  const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
  const decisions = pageDocs.map((doc) => {
    const data = doc.data() as DecisionDocument;
    return { targetUid: data.targetUid, decision: data.decision, decidedAt: timestampToIso(data.decidedAt) };
  });
  const last = decisions[decisions.length - 1];
  return { decisions, nextCursor: hasMore && last ? encodeCursor(last.targetUid) : null, hasMore };
}

// Returns the caller's own decision and mutual match status for timeout reconciliation.
export async function getOwnDecisionStatus(actorUid: string, targetUid: string) {
  if (actorUid === targetUid) {
    throw AppError.validation('Target user must be different from the authenticated user.', [
      { field: 'targetUid', message: 'Cannot query decision status for your own profile.' },
    ]);
  }
  const db = getFirestoreDb();
  const pairId = generatePairId(actorUid, targetUid);
  const [decisionSnap, matchSnap] = await db.getAll(
    db.collection(COLLECTIONS.users).doc(actorUid).collection(COLLECTIONS.decisions).doc(targetUid),
    db.collection(COLLECTIONS.matches).doc(pairId),
  );
  const decisionDoc = decisionSnap?.exists ? (decisionSnap.data() as DecisionDocument) : null;
  const matchDoc = matchSnap?.exists ? (matchSnap.data() as MatchDocument) : null;
  const isParticipant = Boolean(matchDoc?.participantIds.includes(actorUid));

  return {
    targetUid,
    decision: decisionDoc?.decision ?? null,
    decidedAt: decisionDoc ? timestampToIso(decisionDoc.decidedAt) : null,
    matched: isParticipant,
    matchId: isParticipant ? pairId : null,
    matchedAt: isParticipant && matchDoc ? timestampToIso(matchDoc.matchedAt) : null,
  };
}
