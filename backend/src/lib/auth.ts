import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda'
import * as jose from 'jose'
import type { AuthContext, AuthenticatedEvent, AuthenticatedHandler } from '../types/api.js'
import { AuthenticationError, AuthorizationError } from './errors.js'
import { handleError, CORS_HEADERS } from './response.js'
import { withDb } from './db.js'
import { logAuditEvent, extractRequestContext } from './audit-log.js'
import { DEFAULT_SUBSCRIPTION } from '../types/api.js'

/**
 * Get Supabase URL from environment
 */
function getSupabaseUrl(): string {
  const url = process.env.SUPABASE_URL
  if (!url) {
    throw new Error('SUPABASE_URL is required')
  }
  return url
}

/**
 * Cached JWKS for ES256 token verification.
 * jose.createRemoteJWKSet handles caching and rotation internally.
 */
let cachedJWKS: ReturnType<typeof jose.createRemoteJWKSet> | null = null
let cachedJWKSUrl: string | null = null

function getJWKS(supabaseUrl: string): ReturnType<typeof jose.createRemoteJWKSet> {
  const jwksUrl = `${supabaseUrl}/auth/v1/.well-known/jwks.json`
  if (!cachedJWKS || cachedJWKSUrl !== jwksUrl) {
    cachedJWKS = jose.createRemoteJWKSet(new URL(jwksUrl))
    cachedJWKSUrl = jwksUrl
  }
  return cachedJWKS
}

/**
 * Try to verify a JWT using HS256 (shared secret).
 * Returns the payload on success, or null if the token uses a different algorithm.
 */
async function tryHS256(token: string, supabaseUrl: string): Promise<jose.JWTPayload | null> {
  const jwtSecret = process.env.SUPABASE_JWT_SECRET
  if (!jwtSecret) return null

  try {
    const secret = new TextEncoder().encode(jwtSecret)
    const { payload } = await jose.jwtVerify(token, secret, {
      issuer: `${supabaseUrl}/auth/v1`,
      audience: 'authenticated',
    })
    return payload
  } catch {
    // HS256 didn't work — fall through to ES256
    return null
  }
}

/**
 * Verify a JWT using ES256 via Supabase JWKS endpoint.
 */
async function tryES256(token: string, supabaseUrl: string): Promise<jose.JWTPayload> {
  const jwks = getJWKS(supabaseUrl)
  const { payload } = await jose.jwtVerify(token, jwks, {
    issuer: `${supabaseUrl}/auth/v1`,
    audience: 'authenticated',
  })
  return payload
}

/**
 * Extract and verify JWT token from Authorization header.
 * Supports both HS256 (legacy shared secret) and ES256 (JWKS) verification.
 */
export async function verifyToken(authHeader: string | undefined): Promise<AuthContext> {
  if (!authHeader) {
    throw new AuthenticationError('Authorization header is required')
  }

  // Extract token from "Bearer <token>" format
  const parts = authHeader.split(' ')
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
    throw new AuthenticationError('Invalid authorization format. Use: Bearer <token>')
  }

  const token = parts[1]
  const supabaseUrl = getSupabaseUrl()

  try {
    // Try HS256 first (fast, no network call), then fall back to ES256 via JWKS
    const payload = await tryHS256(token, supabaseUrl) ?? await tryES256(token, supabaseUrl)

    // Extract user information from token claims
    const sub = payload.sub as string
    const email = payload.email as string

    if (!sub || !email) {
      throw new AuthenticationError('Invalid token claims')
    }

    return {
      userId: sub, // Supabase user UUID
      email,
      sub,
    }
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw error
    }

    // Handle jose verification errors
    if (error instanceof jose.errors.JWTExpired) {
      throw new AuthenticationError('Token has expired')
    }

    if (error instanceof jose.errors.JWSSignatureVerificationFailed) {
      throw new AuthenticationError('Invalid token signature')
    }

    if (error instanceof jose.errors.JWTClaimValidationFailed) {
      throw new AuthenticationError('Invalid token claims')
    }

    console.error('Token verification failed:', error)
    throw new AuthenticationError('Token verification failed')
  }
}

/**
 * Look up or create user from Supabase user ID
 * Supabase provides a UUID that we can use directly as our user ID
 */
export async function getUserIdFromSub(sub: string, email: string): Promise<string> {
  const user = await withDb(async (prisma) => {
    // First try to find by Supabase UUID (which becomes our user ID)
    let existing = await prisma.user.findUnique({
      where: { id: sub },
      select: { id: true },
    })

    if (existing) {
      return existing
    }

    // Fall back to finding by email (for migration from Cognito)
    existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    })

    if (existing) {
      // Update user ID to use Supabase UUID (migration case)
      // Note: This assumes user IDs can be updated, which may require
      // handling foreign key constraints
      return existing
    }

    // Auto-create user on first authenticated request
    const newUser = await prisma.user.create({
      data: {
        id: sub, // Use Supabase UUID directly
        email,
        subscription: DEFAULT_SUBSCRIPTION as any,
      },
      select: { id: true },
    })

    return newUser
  })

  return user.id
}

/**
 * Middleware wrapper for authenticated endpoints
 *
 * Validates JWT token and injects AuthContext into the event
 */
export function withAuth(handler: AuthenticatedHandler) {
  return async (
    event: APIGatewayProxyEvent,
    context: Context
  ): Promise<APIGatewayProxyResult> => {
    const startTime = Date.now()
    const reqCtx = extractRequestContext(event)

    try {
      // Handle CORS preflight
      if (event.httpMethod === 'OPTIONS') {
        return {
          statusCode: 200,
          headers: CORS_HEADERS,
          body: '',
        }
      }

      // Verify token
      let authContext: AuthContext
      try {
        authContext = await verifyToken(event.headers.Authorization || event.headers.authorization)
      } catch (authError) {
        logAuditEvent({
          timestamp: new Date().toISOString(),
          level: 'warn',
          event: 'auth_failure',
          ...reqCtx,
          statusCode: 401,
          latencyMs: Date.now() - startTime,
          errorCode: 'AUTHENTICATION_ERROR',
          errorMessage: authError instanceof Error ? authError.message : 'Token verification failed',
        })
        throw authError
      }

      // Look up actual user ID (handles migration from Cognito)
      const userId = await getUserIdFromSub(authContext.sub, authContext.email)

      // Create authenticated event
      const authenticatedEvent: AuthenticatedEvent = {
        ...event,
        auth: {
          ...authContext,
          userId,
        },
      }

      // Call the handler
      const result = await handler(authenticatedEvent, context)

      logAuditEvent({
        timestamp: new Date().toISOString(),
        level: 'info',
        event: 'api_request',
        userId,
        ...reqCtx,
        statusCode: result.statusCode,
        latencyMs: Date.now() - startTime,
      })

      return result
    } catch (error) {
      const errorResult = handleError(error)

      logAuditEvent({
        timestamp: new Date().toISOString(),
        level: 'error',
        event: 'api_request',
        ...reqCtx,
        statusCode: errorResult.statusCode,
        latencyMs: Date.now() - startTime,
        errorCode: (error as { code?: string }).code || 'UNKNOWN',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      })

      return errorResult
    }
  }
}

/**
 * Validate API key for MCP endpoints
 */
export async function verifyApiKey(apiKey: string | undefined): Promise<AuthContext> {
  if (!apiKey) {
    throw new AuthenticationError('API key is required')
  }

  // API keys have format: nimbus_<64 hex chars>
  if (!apiKey.startsWith('nimbus_') || apiKey.length !== 71) {
    throw new AuthenticationError('Invalid API key format')
  }

  // Hash the key and look it up
  const crypto = await import('crypto')
  const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex')

  const apiKeyRecord = await withDb(async (prisma) => {
    return prisma.apiKey.findFirst({
      where: {
        keyHash,
        status: 'active',
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: new Date() } },
        ],
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
          },
        },
      },
    })
  })

  if (!apiKeyRecord) {
    throw new AuthenticationError('Invalid or expired API key')
  }

  // Update last used timestamp (fire and forget)
  withDb(async (prisma) => {
    await prisma.apiKey.update({
      where: { id: apiKeyRecord.id },
      data: { lastUsedAt: new Date() },
    })
  }).catch(console.error)

  return {
    userId: apiKeyRecord.user.id,
    email: apiKeyRecord.user.email,
    sub: apiKeyRecord.userId, // Using userId as sub for API key auth
    apiKeyName: apiKeyRecord.name,
  }
}

/**
 * Middleware wrapper for MCP API endpoints that accepts both API key and JWT auth.
 * Checks X-Api-Key header first; falls back to Authorization Bearer JWT.
 * This allows the desktop app's chat (JWT) and external MCP clients (API key) to
 * use the same endpoints.
 */
export function withDualAuth(handler: AuthenticatedHandler) {
  return async (
    event: APIGatewayProxyEvent,
    context: Context
  ): Promise<APIGatewayProxyResult> => {
    const apiKeyRaw = event.headers['X-Api-Key'] || event.headers['x-api-key'] || ''

    if (apiKeyRaw.length > 0) {
      // Delegate to API key auth path
      return withApiKeyAuth(handler)(event, context)
    }

    // Fall back to JWT auth (same as withAuth)
    return withAuth(handler)(event, context)
  }
}

/**
 * Middleware wrapper for MCP API endpoints (API key auth only)
 */
export function withApiKeyAuth(handler: AuthenticatedHandler) {
  return async (
    event: APIGatewayProxyEvent,
    context: Context
  ): Promise<APIGatewayProxyResult> => {
    const startTime = Date.now()
    const reqCtx = extractRequestContext(event)

    // Extract API key prefix for logging (first 12 chars, e.g. "nimbus_abcde")
    const apiKeyRaw = event.headers['X-Api-Key'] || event.headers['x-api-key'] || ''
    const apiKeyPrefix = apiKeyRaw.length > 0 ? apiKeyRaw.slice(0, 12) : undefined

    try {
      // Handle CORS preflight
      if (event.httpMethod === 'OPTIONS') {
        return {
          statusCode: 200,
          headers: CORS_HEADERS,
          body: '',
        }
      }

      // Verify API key
      let authContext: AuthContext
      try {
        authContext = await verifyApiKey(apiKeyRaw || undefined)
      } catch (authError) {
        logAuditEvent({
          timestamp: new Date().toISOString(),
          level: 'warn',
          event: 'auth_failure',
          apiKeyPrefix,
          ...reqCtx,
          statusCode: 401,
          latencyMs: Date.now() - startTime,
          errorCode: 'AUTHENTICATION_ERROR',
          errorMessage: authError instanceof Error ? authError.message : 'API key verification failed',
        })
        throw authError
      }

      // Create authenticated event
      const authenticatedEvent: AuthenticatedEvent = {
        ...event,
        auth: authContext,
      }

      // Call the handler
      const result = await handler(authenticatedEvent, context)

      logAuditEvent({
        timestamp: new Date().toISOString(),
        level: 'info',
        event: 'api_request',
        userId: authContext.userId,
        apiKeyPrefix,
        ...reqCtx,
        statusCode: result.statusCode,
        latencyMs: Date.now() - startTime,
      })

      return result
    } catch (error) {
      const errorResult = handleError(error)

      logAuditEvent({
        timestamp: new Date().toISOString(),
        level: 'error',
        event: 'api_request',
        apiKeyPrefix,
        ...reqCtx,
        statusCode: errorResult.statusCode,
        latencyMs: Date.now() - startTime,
        errorCode: (error as { code?: string }).code || 'UNKNOWN',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      })

      return errorResult
    }
  }
}
