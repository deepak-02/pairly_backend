export const ALLOWED_GENDERS = ['Female', 'Male', 'Non-binary'] as const;
export type Gender = (typeof ALLOWED_GENDERS)[number];

export const ALLOWED_INTERESTS = [
  'Coffee',
  'Photography',
  'Hiking',
  'Music',
  'Cooking',
  'Books',
  'Fitness',
  'Travel',
  'Movies',
  'Art',
  'Cycling',
  'Dancing',
  'Gardening',
  'Gaming',
  'Badminton',
] as const;
export type Interest = (typeof ALLOWED_INTERESTS)[number];

export const PROFILE_LIMITS = {
  fullNameMin: 2,
  fullNameMax: 60,
  cityMin: 1,
  cityMax: 50,
  bioMax: 160,
  minInterests: 1,
  maxInterests: ALLOWED_INTERESTS.length,
  minAge: 18,
  maxAge: 120,
} as const;

export const COLLECTIONS = {
  users: 'users',
  profiles: 'profiles',
  decisions: 'decisions',
  pairs: 'pairs',
  matches: 'matches',
  images: 'images',
} as const;

export const DECISIONS = ['accept', 'decline'] as const;
export type Decision = (typeof DECISIONS)[number];
