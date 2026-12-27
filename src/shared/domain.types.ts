import type { Timestamp } from 'firebase-admin/firestore';
import type { Decision, Gender, Interest } from './domain.constants.js';

export interface UserDocument {
  fullName: string;
  dob: string;
  eligible: boolean;
  profileComplete: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ProfileDocument {
  firstName: string;
  age: number;
  gender: Gender;
  city: string;
  bio: string;
  interests: Interest[];
  imageId: string | null;
  active: boolean;
  updatedAt: Timestamp;
}

export interface DecisionDocument {
  targetUid: string;
  decision: Decision;
  decidedAt: Timestamp;
}

interface PairParticipantState {
  decision: Decision | null;
  decidedAt: Timestamp | null;
}

type PairStatus = 'pending' | 'matched' | 'closed';

export interface PairDocument {
  participantIds: [string, string];
  decisions: Record<string, PairParticipantState>;
  status: PairStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

interface MatchParticipantSnapshot {
  firstName: string;
  age: number;
  city: string;
  imageId: string | null;
}

export interface MatchDocument {
  participantIds: [string, string];
  matchedAt: Timestamp;
  participants: Record<string, MatchParticipantSnapshot>;
}

export interface ImageDocument {
  imageId: string;
  ownerUid: string;
  category: 'profile';
  storageFilename: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  etag: string;
  isPublic: boolean;
  status: 'active' | 'retained' | 'orphaned' | 'deleted';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AuthenticatedUser {
  uid: string;
  emailVerified: boolean;
}
