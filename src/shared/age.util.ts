import { PROFILE_LIMITS } from './domain.constants.js';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

type DobValidationResult =
  | { valid: true; dob: string; age: number; parsed: CalendarDate }
  | {
      valid: false;
      reason: 'INVALID_FORMAT' | 'IMPOSSIBLE_DATE' | 'FUTURE_DATE' | 'UNDERAGE' | 'OUT_OF_RANGE';
      message: string;
      age?: number;
    };

// Reads year, month (1-12), and day in UTC so age checks ignore server timezone.
function toUtcCalendarDate(date: Date = new Date()): CalendarDate {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

// Parses a YYYY-MM-DD string and rejects impossible dates like Feb 30.
function parseIsoDateOnly(raw: string): CalendarDate | null {
  const match = ISO_DATE_PATTERN.exec(raw);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

// Compares two calendar dates chronologically.
function compareCalendarDates(a: CalendarDate, b: CalendarDate): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

// Computes exact whole-year age in UTC; Feb 29 birthdays advance on March 1 in non-leap years.
function calculateAgeFromDob(dob: string, referenceDate: Date = new Date()): number {
  const parsed = parseIsoDateOnly(dob);
  if (!parsed) throw new Error('Invalid date of birth format.');

  const today = toUtcCalendarDate(referenceDate);
  let age = today.year - parsed.year;
  const hadBirthday =
    today.month > parsed.month || (today.month === parsed.month && today.day >= parsed.day);
  if (!hadBirthday) age -= 1;
  return age;
}

// Validates that DOB is real, not in the future, and between 18 and 120 years old.
export function validateAdultDob(raw: string, referenceDate: Date = new Date()): DobValidationResult {
  if (!ISO_DATE_PATTERN.test(raw)) {
    return { valid: false, reason: 'INVALID_FORMAT', message: 'Date of birth must use YYYY-MM-DD format.' };
  }
  const parsed = parseIsoDateOnly(raw);
  if (!parsed) {
    return { valid: false, reason: 'IMPOSSIBLE_DATE', message: 'Enter a valid calendar date of birth.' };
  }
  if (compareCalendarDates(parsed, toUtcCalendarDate(referenceDate)) > 0) {
    return { valid: false, reason: 'FUTURE_DATE', message: 'Date of birth cannot be in the future.' };
  }
  const age = calculateAgeFromDob(raw, referenceDate);
  if (age < PROFILE_LIMITS.minAge) {
    return {
      valid: false,
      reason: 'UNDERAGE',
      age,
      message: `You must be at least ${PROFILE_LIMITS.minAge} years old to join Pairly.`,
    };
  }
  if (age > PROFILE_LIMITS.maxAge) {
    return { valid: false, reason: 'OUT_OF_RANGE', age, message: 'Enter a realistic date of birth.' };
  }
  return { valid: true, dob: raw, age, parsed };
}

// Grabs the first word from a full name for public cards and matches.
export function deriveFirstName(fullName: string): string {
  const normalized = fullName.trim().replace(/\s+/g, ' ');
  return normalized.split(' ')[0] ?? normalized;
}
