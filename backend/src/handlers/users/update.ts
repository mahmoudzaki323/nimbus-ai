import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { NotFoundError } from '../../lib/errors.js'
import { success, handleError } from '../../lib/response.js'
import { validateBody, userSettingsUpdateSchema } from '../../lib/validation.js'
import type {
  AuthenticatedEvent,
  UserResponse,
  UserSettings,
} from '../../types/api.js'

/**
 * PATCH /users/me/settings
 *
 * Update the current user's settings.
 * Only provided fields are updated (partial update).
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body (all fields optional):
 * {
 *   "capture_enabled": true,
 *   "question_mode": "curious",
 *   "blocked_apps": ["com.apple.Safari"],
 *   "blocked_urls": ["*.bank.com/*"],
 *   "sensitive_detection": true,
 *   "retention_days": 90
 * }
 *
 * Response: 200 OK
 * {
 *   "data": {
 *     "id": "uuid",
 *     "email": "user@example.com",
 *     "createdAt": "2026-02-02T...",
 *     "settings": { ... updated settings ... },
 *     "subscription": { ... }
 *   }
 * }
 */
async function updateUserSettings(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    // Parse and validate request body
    const updates = validateBody(event.body, userSettingsUpdateSchema)

    // Get current user
    const currentUser = await withDb(async (prisma) => {
      return prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          settings: true,
        },
      })
    })

    if (!currentUser) {
      throw new NotFoundError('User')
    }

    // Merge updates with existing settings
    const currentSettings = (currentUser.settings as unknown as UserSettings) || {}
    const newSettings = {
      ...currentSettings,
      ...updates,
    } as UserSettings

    // Update user
    const user = await withDb(async (prisma) => {
      return prisma.user.update({
        where: { id: userId },
        data: {
          settings: newSettings as any,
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

export const handler = withLogging(withAuth(updateUserSettings), 'updateUserSettings')
