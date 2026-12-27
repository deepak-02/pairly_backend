import type { z } from 'zod';
import { AppError, type ErrorDetail } from '../shared/app-error.js';

// Flattens Zod issues into safe field/message pairs for API error responses.
function formatZodIssues(issues: z.ZodIssue[]): ErrorDetail[] {
  return issues.map((issue) => ({
    ...(issue.path.length > 0 ? { field: issue.path.join('.') } : {}),
    message: issue.message,
  }));
}

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw AppError.validation(message, formatZodIssues(result.error.issues));
  return result.data;
}

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  return parse(schema, body, 'Please check the submitted information.');
}

export function parseQuery<T>(schema: z.ZodType<T>, query: Record<string, unknown>): T {
  for (const [field, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      throw AppError.validation('Repeated query parameters are not allowed.', [
        { field, message: `Query parameter "${field}" must be supplied only once.` },
      ]);
    }
    if (typeof value !== 'string') {
      throw AppError.validation('Invalid query parameter format.', [
        { field, message: `Query parameter "${field}" must be a plain string value.` },
      ]);
    }
  }
  return parse(schema, query, 'Invalid query parameters.');
}
