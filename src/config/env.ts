import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const trustProxySchema = z
  .string()
  .optional()
  .default('false')
  .transform((raw): boolean | number | string => {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === '' || trimmed === 'false' || trimmed === '0') return false;
    if (trimmed === 'true') return true;
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
    return raw.trim();
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),

  APP_NAME: z.string().min(1).max(80).default('Pairly'),
  APP_BASE_URL: z
    .string()
    .url('APP_BASE_URL must be a valid URL.')
    .refine((value) => value.startsWith('http://') || value.startsWith('https://'), {
      message: 'APP_BASE_URL must use http or https.',
    })
    .transform((value) => value.replace(/\/+$/, ''))
    .default('http://localhost:5000'),

  FIREBASE_PROJECT_ID: z
    .string()
    .min(1, 'FIREBASE_PROJECT_ID is required.')
    .regex(/^[a-z0-9-]+$/, 'FIREBASE_PROJECT_ID must contain lowercase letters, numbers, or hyphens.'),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional().default(''),
  FIREBASE_WEB_API_KEY: z.string().optional().default(''),
  CHECK_TOKEN_REVOCATION: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .default('true')
    .transform((value) => value === 'true' || value === '1'),

  ALLOWED_ORIGINS: z
    .string()
    .optional()
    .default('')
    .transform((raw) =>
      raw
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  TRUST_PROXY: trustProxySchema,
  ENABLE_SWAGGER: z
    .enum(['true', 'false', '1', '0', ''])
    .optional()
    .default(''),

  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  UPLOAD_DIR: z.string().min(1).default('./storage'),
  MAX_IMAGE_SIZE_MB: z.coerce.number().min(0.5).max(20).default(5),
  IMAGE_MAX_WIDTH: z.coerce.number().int().min(200).max(4096).default(1200),
  IMAGE_MAX_HEIGHT: z.coerce.number().int().min(200).max(4096).default(1200),
  IMAGE_MAX_INPUT_PIXELS: z.coerce.number().int().min(100000).max(100000000).default(25000000),
  IMAGE_WEBP_QUALITY: z.coerce.number().int().min(40).max(100).default(85),

  JSON_BODY_LIMIT: z.string().min(2).default('100kb'),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(5).max(10000).default(120),
  UPLOAD_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(1000).default(15),

  DISCOVERY_DEFAULT_LIMIT: z.coerce.number().int().min(1).max(50).default(20),
  DISCOVERY_MAX_LIMIT: z.coerce.number().int().min(1).max(100).default(50),
});

export type EnvConfig = ReturnType<typeof parseEnv>;

let cachedEnv: EnvConfig | null = null;

// Parses and validates process environment variables, failing fast on bad config.
export function parseEnv(rawEnv: NodeJS.ProcessEnv = process.env) {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const parsed = result.data;
  if (parsed.ALLOWED_ORIGINS.includes('*')) {
    throw new Error(
      'Invalid environment configuration:\n  - ALLOWED_ORIGINS must list explicit origins and must not contain "*".',
    );
  }

  for (const origin of parsed.ALLOWED_ORIGINS) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(
        `Invalid environment configuration:\n  - ALLOWED_ORIGINS contains invalid URL: ${origin}`,
      );
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(
        `Invalid environment configuration:\n  - ALLOWED_ORIGINS entries must use http or https: ${origin}`,
      );
    }
  }

  if (parsed.DISCOVERY_DEFAULT_LIMIT > parsed.DISCOVERY_MAX_LIMIT) {
    throw new Error(
      'Invalid environment configuration:\n  - DISCOVERY_DEFAULT_LIMIT cannot exceed DISCOVERY_MAX_LIMIT.',
    );
  }

  const enableSwagger =
    parsed.ENABLE_SWAGGER === ''
      ? parsed.NODE_ENV !== 'production'
      : parsed.ENABLE_SWAGGER === 'true' || parsed.ENABLE_SWAGGER === '1';

  return {
    ...parsed,
    GOOGLE_APPLICATION_CREDENTIALS: parsed.GOOGLE_APPLICATION_CREDENTIALS.trim(),
    FIREBASE_WEB_API_KEY: parsed.FIREBASE_WEB_API_KEY.trim(),
    ENABLE_SWAGGER: enableSwagger,
    MAX_IMAGE_SIZE_BYTES: Math.floor(parsed.MAX_IMAGE_SIZE_MB * 1024 * 1024),
  };
}

// Returns the lazily parsed, cached environment config.
export function getEnv(): EnvConfig {
  if (!cachedEnv) {
    cachedEnv = parseEnv();
  }
  return cachedEnv;
}
