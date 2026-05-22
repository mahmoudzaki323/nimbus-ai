import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import { validateQuery, paginationSchema } from '../../lib/validation.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * GET /api-keys
 *
 * List all API keys for the authenticated user.
 * Does not return the actual key value (it's only shown on creation).
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Query Parameters:
 *   page (optional): Page number (default 1)
 *   limit (optional): Items per page (default 20, max 100)
 *
 * Response: 200 OK
 * {
 *   "data": [
 *     {
 *       "id": "uuid",
 *       "name": "My API Key",
 *       "keyPrefix": "nimbus_abc1",
 *       "status": "active",
 *       "createdAt": "2026-02-02T...",
 *       "lastUsedAt": "2026-02-02T...",
 *       "expiresAt": null
 *     }
 *   ],
 *   "meta": {
 *     "page": 1,
 *     "limit": 20,
 *     "total": 3,
 *     "hasMore": false
 *   }
 * }
 */
async function listApiKeys(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    // Parse and validate query parameters
    const { page, limit } = validateQuery(event.queryStringParameters, paginationSchema as any) as { page: number; limit: number }

    // Calculate offset
    const offset = (page - 1) * limit

    // Get API keys with count
    const [apiKeys, total] = await withDb(async (prisma) => {
      return Promise.all([
        prisma.apiKey.findMany({
          where: { userId },
          select: {
            id: true,
            name: true,
            keyPrefix: true,
            status: true,
            createdAt: true,
            lastUsedAt: true,
            expiresAt: true,
          },
          orderBy: { createdAt: 'desc' },
          skip: offset,
          take: limit,
        }),
        prisma.apiKey.count({
          where: { userId },
        }),
      ])
    })

    // Format response with expiration warning flag
    const thirtyDaysFromNow = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    const data = apiKeys.map((key) => ({
      id: key.id,
      name: key.name,
      keyPrefix: key.keyPrefix,
      status: key.status as 'active' | 'revoked',
      createdAt: key.createdAt.toISOString(),
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
      expiresAt: key.expiresAt?.toISOString() ?? null,
      isExpiringSoon: key.expiresAt ? key.expiresAt <= thirtyDaysFromNow && key.expiresAt > new Date() : false,
    }))

    return success(data, 200, {
      page,
      limit,
      total,
      hasMore: offset + apiKeys.length < total,
    })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(listApiKeys), 'listApiKeys')
