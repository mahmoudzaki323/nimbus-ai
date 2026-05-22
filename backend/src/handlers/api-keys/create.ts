import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { randomBytes, createHash } from 'crypto'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { created, handleError } from '../../lib/response.js'
import { validateBody, createApiKeySchema } from '../../lib/validation.js'
import { BadRequestError } from '../../lib/errors.js'
import type { AuthenticatedEvent, ApiKeyCreatedResponse } from '../../types/api.js'

/** Maximum active API keys per user */
const MAX_KEYS_PER_USER = 25
/** Default API key TTL: 1 year (365 days) */
const DEFAULT_TTL_DAYS = 365
/** Maximum API key TTL: 2 years (730 days) */
const MAX_TTL_DAYS = 730

/**
 * Generate a secure API key
 *
 * Format: nimbus_<32 bytes hex> = nimbus_ + 64 chars = 71 chars total
 */
function generateApiKey(): string {
  const randomPart = randomBytes(32).toString('hex')
  return `nimbus_${randomPart}`
}

/**
 * Hash an API key for storage
 */
function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex')
}

/**
 * POST /api-keys
 *
 * Generate a new MCP API key for the authenticated user.
 * The full API key is only returned once on creation.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body:
 * {
 *   "name": "My API Key",
 *   "expiresAt": "2027-02-02T00:00:00.000Z" (optional)
 * }
 *
 * Response: 201 Created
 * {
 *   "data": {
 *     "id": "uuid",
 *     "name": "My API Key",
 *     "key": "nimbus_abc123...",  // Only shown once!
 *     "keyPrefix": "nimbus_abc1",
 *     "status": "active",
 *     "createdAt": "2026-02-02T...",
 *     "lastUsedAt": null,
 *     "expiresAt": null
 *   }
 * }
 */
async function createApiKey(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    // Enforce per-user API key limit
    const activeKeyCount = await withDb(async (prisma) => {
      return prisma.apiKey.count({
        where: { userId, status: 'active' }
      })
    })
    if (activeKeyCount >= MAX_KEYS_PER_USER) {
      throw new BadRequestError(`Maximum of ${MAX_KEYS_PER_USER} active API keys per user. Please revoke unused keys before creating new ones.`)
    }

    // Parse and validate request body
    const body = validateBody(event.body, createApiKeySchema)

    // Compute expiration: use provided value or default to 1 year
    const now = new Date()
    let expiresAt: Date
    if (body.expiresAt) {
      expiresAt = new Date(body.expiresAt)
      // Enforce max TTL of 2 years
      const maxDate = new Date(now.getTime() + MAX_TTL_DAYS * 24 * 60 * 60 * 1000)
      if (expiresAt > maxDate) {
        throw new BadRequestError(`Expiration date cannot be more than ${MAX_TTL_DAYS} days in the future`)
      }
    } else {
      expiresAt = new Date(now.getTime() + DEFAULT_TTL_DAYS * 24 * 60 * 60 * 1000)
    }

    // Generate the API key
    const key = generateApiKey()
    const keyHash = hashApiKey(key)
    const keyPrefix = key.substring(0, 12) // nimbus_xxxx

    // Create the API key record
    const apiKey = await withDb(async (prisma) => {
      return prisma.apiKey.create({
        data: {
          userId,
          name: body.name,
          keyPrefix,
          keyHash,
          status: 'active',
          expiresAt,
        },
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          status: true,
          createdAt: true,
          lastUsedAt: true,
          expiresAt: true,
        },
      })
    })

    // Return response with the full key (only time it's shown)
    const response: ApiKeyCreatedResponse = {
      id: apiKey.id,
      name: apiKey.name,
      key, // Full key - only returned on creation!
      keyPrefix: apiKey.keyPrefix,
      status: apiKey.status as 'active' | 'revoked',
      createdAt: apiKey.createdAt.toISOString(),
      lastUsedAt: apiKey.lastUsedAt?.toISOString() ?? null,
      expiresAt: apiKey.expiresAt?.toISOString() ?? null,
    }

    return created(response)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(createApiKey), 'createApiKey')
