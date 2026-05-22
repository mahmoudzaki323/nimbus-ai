import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, withDb, ConflictError, created, handleError, withLogging } from '../../lib/index.js'
import { validateBody, createUserSchema } from '../../lib/validation.js'
import {
  DEFAULT_USER_SETTINGS,
  DEFAULT_SUBSCRIPTION,
  type UserResponse,
} from '../../types/api.js'

/**
 * POST /users
 *
 * Create a new user record.
 * Requires authentication. Note: withAuth middleware already auto-creates
 * users on first authenticated request via getUserIdFromSub(), so this
 * endpoint is largely redundant but kept for explicit user creation flows.
 *
 * Request Body:
 * {
 *   "email": "user@example.com",
 *   "cognitoSub": "cognito-user-id"
 * }
 *
 * Response: 201 Created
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
async function createUserHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    // Parse and validate request body
    const body = validateBody(event.body, createUserSchema)

    // Check if user already exists
    const existingUser = await withDb(async (prisma) => {
      return prisma.user.findUnique({
        where: { email: event.auth.email },
        select: { id: true },
      })
    })

    if (existingUser) {
      throw new ConflictError('A user with this email already exists')
    }

    // Create the new user
    const user = await withDb(async (prisma) => {
      return prisma.user.create({
        data: {
          email: event.auth.email,
          settings: DEFAULT_USER_SETTINGS as any,
          subscription: DEFAULT_SUBSCRIPTION as any,
        },
        select: {
          id: true,
          email: true,
          createdAt: true,
          settings: true,
          subscription: true,
        },
      })
    })

    // Format response
    const response: UserResponse = {
      id: user.id,
      email: user.email,
      createdAt: user.createdAt.toISOString(),
      settings: user.settings as unknown as UserResponse['settings'],
      subscription: user.subscription as unknown as UserResponse['subscription'],
    }

    return created(response)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(createUserHandler), 'createUser')
