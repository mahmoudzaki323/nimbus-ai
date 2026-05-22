import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import {
  validateBody,
  validatePath,
  updateQuestionSchema,
  questionIdSchema,
} from '../../lib/validation.js'
import { NotFoundError, AuthorizationError } from '../../lib/errors.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * PUT /questions/:id
 *
 * Update a question's status (e.g., when the user answers or dismisses it).
 * Called by the desktop sync engine after the user interacts with a question.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body:
 * {
 *   "status": "answered",
 *   "answer": "I'm debugging the login flow",
 *   "answeredAt": "2026-02-06T12:10:00.000Z"
 * }
 *
 * Response: 200 OK
 * {
 *   "data": { "success": true }
 * }
 */
async function updateQuestion(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const { id } = validatePath(event.pathParameters, questionIdSchema)
    const body = validateBody(event.body, updateQuestionSchema)

    await withDb(async (prisma) => {
      const existing = await prisma.question.findUnique({
        where: { id },
        select: { userId: true },
      })

      if (!existing) {
        throw new NotFoundError('Question')
      }

      if (existing.userId !== userId) {
        throw new AuthorizationError()
      }

      await prisma.question.update({
        where: { id },
        data: {
          status: body.status,
          ...(body.answer !== undefined && { answer: body.answer }),
          ...(body.answeredAt && { answeredAt: new Date(body.answeredAt) }),
        },
      })
    })

    return success({ success: true })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(updateQuestion), 'updateQuestion')
