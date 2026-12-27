import pino from 'pino';
import { getEnv } from './env.js';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.idToken',
  '*.firebaseIdToken',
  '*.refreshToken',
  '*.dob',
  '*.dateOfBirth',
  '*.email',
  '*.fullName',
  '*.serviceAccount',
  '*.privateKey',
  '*.private_key',
  '*.credentials',
  '*.authorization',
  '*.buffer',
];

let loggerInstance: pino.Logger | null = null;

// Builds a Pino logger that redacts tokens, PII, and credentials.
function createLogger(level: string, isDevelopment: boolean): pino.Logger {
  return pino({
    level,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    ...(isDevelopment
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  });
}

// Returns the shared application logger instance.
export function getLogger(): pino.Logger {
  if (!loggerInstance) {
    const env = getEnv();
    loggerInstance = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');
  }
  return loggerInstance;
}
