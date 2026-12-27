import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import { ALLOWED_GENDERS, ALLOWED_INTERESTS, DECISIONS } from '../shared/domain.constants.js';
import type { EnvConfig } from './env.js';

// Minimal Swagger definition for all 19 routes with input fields only (no response schemas/examples).
const swaggerSpec = {
  openapi: '3.0.3',
  info: { title: 'Pairly API', version: '1.0.0' },
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'Firebase ID Token' },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness check',
        responses: { 200: { description: 'OK' } },
      },
    },
    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Storage and Firestore readiness check',
        responses: { 200: { description: 'Ready' }, 503: { description: 'Unavailable' } },
      },
    },
    '/auth/signup': {
      post: {
        tags: ['Auth'],
        summary: 'Register adult account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password', 'dob'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password', minLength: 8 },
                  dob: { type: 'string', format: 'date', description: 'YYYY-MM-DD (18+)' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Account created' },
          400: { description: 'Validation error' },
          409: { description: 'Email exists' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Sign in with email and password',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Signed in with Bearer token and user details' },
          400: { description: 'Validation error' },
          401: { description: 'Invalid credentials' },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke caller session tokens',
        security: [{ BearerAuth: [] }],
        responses: { 200: { description: 'Logged out' }, 401: { description: 'Unauthorized' } },
      },
    },
    '/auth/session': {
      get: {
        tags: ['Auth'],
        summary: 'Get caller session and onboarding status',
        security: [{ BearerAuth: [] }],
        responses: { 200: { description: 'OK' }, 401: { description: 'Unauthorized' } },
      },
    },
    '/profiles/me': {
      get: {
        tags: ['Profiles'],
        summary: 'Get own profile or onboarding status',
        security: [{ BearerAuth: [] }],
        responses: { 200: { description: 'OK' }, 401: { description: 'Unauthorized' } },
      },
      post: {
        tags: ['Profiles'],
        summary: 'Complete profile onboarding',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['fullName', 'gender', 'city', 'interests'],
                properties: {
                  fullName: { type: 'string', minLength: 2, maxLength: 60 },
                  dob: { type: 'string', format: 'date', description: 'Optional if saved at signup' },
                  gender: { type: 'string', enum: [...ALLOWED_GENDERS] },
                  city: { type: 'string', minLength: 1, maxLength: 50 },
                  bio: { type: 'string', maxLength: 160 },
                  interests: { type: 'array', items: { type: 'string', enum: [...ALLOWED_INTERESTS] } },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Created' },
          200: { description: 'Idempotent retry' },
          400: { description: 'Validation error' },
          401: { description: 'Unauthorized' },
          409: { description: 'Already exists or DOB immutable' },
        },
      },
      patch: {
        tags: ['Profiles'],
        summary: 'Update editable profile fields',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  fullName: { type: 'string', minLength: 2, maxLength: 60 },
                  gender: { type: 'string', enum: [...ALLOWED_GENDERS] },
                  city: { type: 'string', minLength: 1, maxLength: 50 },
                  bio: { type: 'string', maxLength: 160 },
                  interests: { type: 'array', items: { type: 'string', enum: [...ALLOWED_INTERESTS] } },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Updated' },
          400: { description: 'Validation error' },
          401: { description: 'Unauthorized' },
          403: { description: 'Onboarding required or ineligible' },
        },
      },
    },
    '/profiles/details': {
      get: {
        tags: ['Profiles'],
        summary: 'Get sanitized public profile',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'uid', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'OK' },
          400: { description: 'Invalid query' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
          404: { description: 'Not found' },
        },
      },
    },
    '/profiles/discover': {
      get: {
        tags: ['Discovery'],
        summary: 'Discover eligible profiles excluding self and decided users',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50 } },
          { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'OK' },
          400: { description: 'Invalid query' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
        },
      },
    },
    '/profiles/me/image': {
      post: {
        tags: ['Images'],
        summary: 'Upload profile image (JPEG, PNG, or WebP)',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['image'],
                properties: { image: { type: 'string', format: 'binary' } },
              },
            },
          },
        },
        responses: {
          201: { description: 'Uploaded' },
          400: { description: 'Invalid upload' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
          413: { description: 'Too large' },
          415: { description: 'Unsupported image' },
        },
      },
      delete: {
        tags: ['Images'],
        summary: 'Remove active profile image',
        security: [{ BearerAuth: [] }],
        responses: {
          200: { description: 'Removed' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
        },
      },
    },
    '/images/profile': {
      get: {
        tags: ['Images'],
        summary: 'Fetch an authorized user profile image',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'imageId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'If-None-Match', in: 'header', required: false, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'WebP image' },
          304: { description: 'Not modified' },
          400: { description: 'Invalid imageId' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
          404: { description: 'Not found' },
        },
      },
    },
    '/decisions': {
      post: {
        tags: ['Decisions'],
        summary: 'Submit accept or decline decision',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['targetUid', 'decision'],
                properties: {
                  targetUid: { type: 'string' },
                  decision: { type: 'string', enum: [...DECISIONS] },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Recorded' },
          400: { description: 'Invalid payload or self-decision' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
          404: { description: 'Target unavailable' },
          409: { description: 'Conflicting decision' },
        },
      },
    },
    '/decisions/reset': {
      post: {
        tags: ['Decisions'],
        summary: 'Clear your decisions and shared matches while preserving other users’ choices',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['confirm'],
                additionalProperties: false,
                properties: { confirm: { type: 'boolean', enum: [true] } },
              },
            },
          },
        },
        responses: {
          200: { description: 'Number of decisions cleared' },
          400: { description: 'Explicit confirmation required' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
        },
      },
    },
    '/decisions/me': {
      get: {
        tags: ['Decisions'],
        summary: 'List caller decisions',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } },
          { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'OK' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
        },
      },
    },
    '/decisions/status': {
      get: {
        tags: ['Decisions'],
        summary: 'Get caller decision and mutual match status',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'targetUid', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'OK' },
          400: { description: 'Invalid targetUid' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
        },
      },
    },
    '/matches': {
      get: {
        tags: ['Matches'],
        summary: 'List mutual matches as a direct JSON array',
        security: [{ BearerAuth: [] }],
        responses: {
          200: { description: 'Match array or []' },
          400: { description: 'Unexpected query params' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
        },
      },
    },
    '/matches/details': {
      get: {
        tags: ['Matches'],
        summary: 'Get details for one match belonging to the caller',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'matchId', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'OK' },
          400: { description: 'Invalid matchId' },
          401: { description: 'Unauthorized' },
          403: { description: 'Ineligible' },
          404: { description: 'Not found' },
        },
      },
    },
  },
};

// Mounts Swagger UI at /docs when enabled.
export function mountSwagger(app: Express, env: EnvConfig): void {
  if (!env.ENABLE_SWAGGER) return;
  const spec = {
    ...swaggerSpec,
    info: { ...swaggerSpec.info, title: `${env.APP_NAME} API` },
    servers: [{ url: env.APP_BASE_URL }],
  };
  app.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      customSiteTitle: `${env.APP_NAME} API Docs`,
      swaggerOptions: { persistAuthorization: true, tryItOutEnabled: true, docExpansion: 'list' },
    }),
  );
}
