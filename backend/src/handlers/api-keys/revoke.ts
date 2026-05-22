import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { NotFoundError, AuthorizationError } from '../../lib/errors.js'
import { noContent, handleError } from '../../lib/response.js'
import { validatePath, apiKeyIdSchema } from '../../lib/validation.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * DELETE /api-keys/{id}
 *
 * Revoke an API key. The key will no longer be usable for authentication.
 * This is a soft delete - the record is kept but marked as revoked.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Path Parameters:
 *   id: The UUID of the API key to revoke
 *
 * Response: 204 No Content
 */
async function revokeApiKey(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    // Parse and validate path parameters
    const { id: keyId } = validatePath(event.pathParameters, apiKeyIdSchema)

    // Find the API key
    const apiKey = await withDb(async (prisma) => {
      return prisma.apiKey.findUnique({
        where: { id: keyId },
        select: {
          id: true,
          userId: true,
          status: true,
        },
      })
    })

    if (!apiKey) {
      throw new NotFoundError('API key')
    }

    // Verify ownership
    if (apiKey.userId !== userId) {
      throw new AuthorizationError('You do not have permission to revoke this API key')
    }

    // Check if already revoked
    if (apiKey.status === 'revoked') {
      // Idempotent - return success even if already revoked
      return noContent()
    }

    // Revoke the API key
    await withDb(async (prisma) => {
      return prisma.apiKey.update({
        where: { id: keyId },
        data: {
          status: 'revoked',
          revokedAt: new Date(),
        },
      })
    })

    return noContent()
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(revokeApiKey), 'revokeApiKey')
