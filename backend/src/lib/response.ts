import type { APIGatewayProxyResult } from 'aws-lambda'
import type { ApiResponse, ResponseMeta } from '../types/api.js'
import { ApiError, wrapError } from './errors.js'
import { createLogger } from './logger.js'

const log = createLogger('response')

/**
 * Build CORS headers for all responses.
 * Allow-Credentials is only included when origin is not '*',
 * because the CORS spec forbids credentials with wildcard origin.
 */
function buildCorsHeaders(): Record<string, string> {
  const origin = process.env.ALLOWED_ORIGIN || 'http://localhost:3000'
  const stage = process.env.NODE_ENV || 'dev'

  // Block wildcard origin in production and staging
  if (origin === '*' && (stage === 'prod' || stage === 'staging')) {
    throw new Error(
      `SECURITY: ALLOWED_ORIGIN must not be '*' in ${stage}. Set it to the actual frontend origin.`
    )
  }

  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers':
      'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  }
  if (origin !== '*') {
    headers['Access-Control-Allow-Credentials'] = 'true'
  }
  return headers
}

export const CORS_HEADERS = buildCorsHeaders()

/**
 * Common headers for all responses
 */
const COMMON_HEADERS = {
  'Content-Type': 'application/json',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store',
  'X-XSS-Protection': '0',
  ...CORS_HEADERS,
}

/**
 * Create a successful response
 */
export function success<T>(
  data: T,
  statusCode = 200,
  meta?: ResponseMeta
): APIGatewayProxyResult {
  const body: ApiResponse<T> = { data }
  if (meta) {
    body.meta = meta
  }

  return {
    statusCode,
    headers: COMMON_HEADERS,
    body: JSON.stringify(body),
  }
}

/**
 * Create a 201 Created response
 */
export function created<T>(data: T, meta?: ResponseMeta): APIGatewayProxyResult {
  return success(data, 201, meta)
}

/**
 * Create a 204 No Content response
 */
export function noContent(): APIGatewayProxyResult {
  return {
    statusCode: 204,
    headers: CORS_HEADERS,
    body: '',
  }
}

/**
 * Create an error response from an ApiError
 */
export function error(err: ApiError): APIGatewayProxyResult {
  return {
    statusCode: err.statusCode,
    headers: COMMON_HEADERS,
    body: JSON.stringify({
      error: err.toJSON(),
    } satisfies ApiResponse),
  }
}

/**
 * Handle any error and return appropriate response
 */
export function handleError(err: unknown): APIGatewayProxyResult {
  const apiError = wrapError(err)

  // Log errors for monitoring
  if (apiError.statusCode >= 500) {
    log.error({ code: apiError.code, statusCode: apiError.statusCode, err: apiError.message }, 'server error')
  } else {
    log.warn({ code: apiError.code, statusCode: apiError.statusCode, err: apiError.message }, 'client error')
  }

  return error(apiError)
}

/**
 * Create an OPTIONS response for CORS preflight
 */
export function corsPreflightResponse(): APIGatewayProxyResult {
  return {
    statusCode: 200,
    headers: CORS_HEADERS,
    body: '',
  }
}

/**
 * Wrapper for Lambda handlers with error handling
 */
export function withErrorHandling<T extends (...args: unknown[]) => Promise<APIGatewayProxyResult>>(
  handler: T
): T {
  return (async (...args: Parameters<T>) => {
    try {
      return await handler(...args)
    } catch (err) {
      return handleError(err)
    }
  }) as T
}
