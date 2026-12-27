import type { AuthenticatedUser } from './domain.types.js';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthenticatedUser;
    }
  }
}

export {};
