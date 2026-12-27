export interface ErrorDetail {
  field?: string;
  message: string;
}

// Typed HTTP error normalized into JSON by errorMiddleware.
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ErrorDetail[];
  public readonly expose: boolean;

  // Stores HTTP status, code, optional details, and exposure flag.
  constructor(params: {
    statusCode: number;
    code: string;
    message: string;
    details?: ErrorDetail[];
    expose?: boolean;
    cause?: unknown;
  }) {
    super(params.message, params.cause !== undefined ? { cause: params.cause } : undefined);
    this.name = 'AppError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.details = params.details;
    this.expose = params.expose ?? params.statusCode < 500;
  }

  // 400 validation error.
  static validation(message = 'Please check the submitted information.', details?: ErrorDetail[]) {
    return new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message, details });
  }
  // 401 missing Bearer token.
  static authRequired(message = 'Authentication is required to access this resource.') {
    return new AppError({ statusCode: 401, code: 'AUTH_REQUIRED', message });
  }
  // 401 invalid or expired token.
  static authInvalid(message = 'Your session is invalid or has expired. Please sign in again.') {
    return new AppError({ statusCode: 401, code: 'AUTH_INVALID', message });
  }
  // 401 revoked token.
  static authRevoked(message = 'Your session has been revoked. Please sign in again.') {
    return new AppError({ statusCode: 401, code: 'AUTH_REVOKED', message });
  }
  // 403 permission denied.
  static forbidden(message = 'You do not have permission to perform this action.') {
    return new AppError({ statusCode: 403, code: 'FORBIDDEN', message });
  }
  // 403 onboarding not finished.
  static onboardingRequired(
    message = 'Complete adult profile onboarding before accessing this feature.',
  ) {
    return new AppError({ statusCode: 403, code: 'ONBOARDING_REQUIRED', message });
  }
  // 403 failed adult eligibility.
  static ineligible(message = 'This account is not eligible to use Pairly.') {
    return new AppError({ statusCode: 403, code: 'INELIGIBLE_ACCOUNT', message });
  }
  // 404 resource missing or hidden.
  static notFound(message = 'The requested resource could not be found.') {
    return new AppError({ statusCode: 404, code: 'NOT_FOUND', message });
  }
  // 409 conflicting state.
  static conflict(code: string, message: string, details?: ErrorDetail[]) {
    return new AppError({ statusCode: 409, code, message, details });
  }
  // 413 body or image too large.
  static payloadTooLarge(message = 'The uploaded payload exceeds the allowed size limit.') {
    return new AppError({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE', message });
  }
  // 415 unsupported or corrupt image.
  static unsupportedMediaType(message = 'Unsupported image format. Use JPEG, PNG, or WebP.') {
    return new AppError({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message });
  }
  // 429 rate limit exceeded.
  static rateLimited(message = 'Too many requests. Please wait a moment and try again.') {
    return new AppError({ statusCode: 429, code: 'RATE_LIMITED', message });
  }
  // 500 internal error (message hidden from clients).
  static internal(message = 'An unexpected server error occurred.', cause?: unknown) {
    return new AppError({ statusCode: 500, code: 'INTERNAL_ERROR', message, expose: false, cause });
  }
  // 503 dependency unavailable.
  static serviceUnavailable(
    message = 'The service is temporarily unavailable. Please try again shortly.',
    cause?: unknown,
  ) {
    return new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message, cause });
  }
}
