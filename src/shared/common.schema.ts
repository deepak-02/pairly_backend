import { z } from 'zod';
import { validateAdultDob } from './age.util.js';

// Trims edges and collapses repeated internal whitespace into single spaces.
export function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export const uidSchema = z
  .string({ error: 'UID must be a string.' })
  .min(1, 'UID is required.')
  .max(128, 'UID is too long.')
  .regex(/^[A-Za-z0-9_.:-]+$/, 'UID contains invalid characters.');

export const pairIdSchema = z
  .string({ error: 'Match ID must be a string.' })
  .regex(/^[a-f0-9]{64}$/, 'Match ID must be a valid canonical identifier.');

export const imageIdSchema = z
  .string({ error: 'Image ID must be a string.' })
  .min(3, 'Image ID is too short.')
  .max(80, 'Image ID is too long.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Image ID contains invalid characters.');

export const adultDobSchema = z
  .string({ error: 'Date of birth is required.' })
  .superRefine((value, ctx) => {
    const check = validateAdultDob(value);
    if (!check.valid) ctx.addIssue({ code: 'custom', message: check.message });
  });

// Parses a positive integer query param within [min, max].
export function queryIntInRange(min: number, max: number, fieldName: string) {
  return z
    .string({ error: `${fieldName} must be a single numeric value.` })
    .regex(/^\d+$/, `${fieldName} must be a positive integer.`)
    .transform((raw) => Number.parseInt(raw, 10))
    .refine((n) => n >= min && n <= max, `${fieldName} must be between ${min} and ${max}.`);
}
