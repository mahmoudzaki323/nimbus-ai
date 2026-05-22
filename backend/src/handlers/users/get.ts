import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { NotFoundError } from '../../lib/errors.js'
import { success, handleError } from '../../lib/response.js'
import type { AuthenticatedEvent, UserResponse } from '../../types/api.js'

/**
 * GET /users/me
 *
 * Get the current authenticated user's profile.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Response: 200 OK
 * {
 *   "data": {
 *     "id": "uuid",
 *     "email": "user@example.com",
 *     "createdAt": "2026-02-02T...",
 *     "settings": { ... },
 *     "subscription": { ... }
 *   }
 * }
 */
async function getUser(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    const user = await withDb(async (prisma) => {
      return prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          createdAt: true,
          settings: true,
          subscription: true,
        },
      })
    })

    if (!user) {
      throw new NotFoundError('User')
    }

    const response: UserResponse = {
      id: user.id,
      email: user.email,
      createdAt: user.createdAt.toISOString(),
      settings: user.settings as unknown as UserResponse['settings'],
      subscription: user.subscription as unknown as UserResponse['subscription'],
    }

    return success(response)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getUser), 'getUser')
