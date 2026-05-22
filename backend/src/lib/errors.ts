import type { ErrorCode, ValidationError } from '../types/api.js'

/**
 * Base class for all API errors
 */
export class ApiError extends Error {
  readonly code: ErrorCode
  readonly statusCode: number
  readonly details?: ValidationError[]

  constructor(
    code: ErrorCode,
    message: string,
    statusCode: number,
    details?: ValidationError[]
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.statusCode = statusCode
    this.details = details

    // Maintains proper stack trace for where error was thrown
    Error.captureStackTrace(this, this.constructor)
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      ...(this.details && { details: this.details }),
    }
  }
}

/**
 * 400 Bad Request - Invalid request format or parameters
 */
export class BadRequestError extends ApiError {
  constructor(message: string, details?: ValidationError[]) {
    super('BAD_REQUEST', message, 400, details)
    this.name = 'BadRequestError'
  }
}

/**
 * 400 Validation Error - Request body failed validation
 */
export class ValidationApiError extends ApiError {
  constructor(message: string, details: ValidationError[]) {
    super('VALIDATION_ERROR', message, 400, details)
    this.name = 'ValidationApiError'
  }
}

/**
 * 401 Authentication Error - Missing or invalid token
 */
export class AuthenticationError extends ApiError {
  constructor(message = 'Authentication required') {
    super('AUTHENTICATION_ERROR', message, 401)
    this.name = 'AuthenticationError'
  }
}

/**
 * 403 Authorization Error - User lacks permission
 */
export class AuthorizationError extends ApiError {
  constructor(message = 'You do not have permission to perform this action') {
    super('AUTHORIZATION_ERROR', message, 403)
    this.name = 'AuthorizationError'
  }
}

/**
 * 404 Not Found - Resource does not exist
 */
export class NotFoundError extends ApiError {
  constructor(resource = 'Resource') {
    super('NOT_FOUND', `${resource} not found`, 404)
    this.name = 'NotFoundError'
  }
}

/**
 * 409 Conflict - Resource already exists or state conflict
 */
export class ConflictError extends ApiError {
  constructor(message: string) {
    super('CONFLICT', message, 409)
    this.name = 'ConflictError'
  }
}

/**
 * 429 Rate Limited - Too many requests
 */
export class RateLimitedError extends ApiError {
  readonly resetAt?: number // Unix timestamp

  constructor(message = 'Rate limit exceeded. Please try again later.', resetAt?: number) {
    super('RATE_LIMITED', message, 429)
    this.name = 'RateLimitedError'
    this.resetAt = resetAt
  }
}

/**
 * 500 Internal Server Error - Unexpected server error
 */
export class InternalError extends ApiError {
  constructor(message = 'An unexpected error occurred') {
    super('INTERNAL_ERROR', message, 500)
    this.name = 'InternalError'
  }
}

/**
 * 503 Service Unavailable - Temporary service outage
 */
export class ServiceUnavailableError extends ApiError {
  constructor(message = 'Service temporarily unavailable') {
    super('SERVICE_UNAVAILABLE', message, 503)
    this.name = 'ServiceUnavailableError'
  }
}

/**
 * Type guard to check if an error is an ApiError
 */
export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/**
 * Wrap unknown errors in an InternalError
 */
export function wrapError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error
  }

  // Log the original error for debugging (message only to avoid leaking sensitive data)
  console.error('Unhandled error:', error instanceof Error ? error.message : 'unknown')

  if (error instanceof Error) {
    // Detect database connection pool errors (Supabase/PgBouncer)
    const msg = error.message || ''
    if (
      msg.includes('MaxClientsInSessionMode') ||
      msg.includes('max clients reached') ||
      msg.includes('remaining connection slots') ||
      msg.includes('too many connections') ||
      msg.includes('Connection terminated') ||
      msg.includes('connection timeout')
    ) {
      return new ServiceUnavailableError('Database temporarily unavailable. Please try again in a moment.')
    }

    return new InternalError('An unexpected error occurred')
  }

  return new InternalError()
}
