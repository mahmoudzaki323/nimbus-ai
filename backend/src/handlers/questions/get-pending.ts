import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * GET /questions/pending
 *
 * Fetch pending questions for the authenticated user.
 * Used by the desktop app to poll for questions created by MCP agents
 * (via nimbus_ask_user) that need to be delivered to the user.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Response: 200 OK
 * {
 *   "data": {
 *     "questions": [
 *       {
 *         "id": "uuid",
 *         "questionText": "What are you working on?",
 *         "suggestedAnswers": ["Debugging", "Adding feature"],
 *         "status": "pending",
 *         "createdAt": "2026-02-18T10:00:00.000Z",
 *         "expiresAt": "2026-02-19T10:00:00.000Z"
 *       }
 *     ]
 *   }
 * }
 */
async function getPendingQuestions(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    const questions = await withDb(async (prisma) => {
      return prisma.question.findMany({
        where: {
          userId,
          status: 'pending',
          OR: [
            { expiresAt: null },
            { expiresAt: { gt: new Date() } },
          ],
        },
        select: {
          id: true,
          questionText: true,
          suggestedAnswers: true,
          status: true,
          createdAt: true,
          expiresAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      })
    })

    return success({
      questions: questions.map((q) => ({
        id: q.id,
        questionText: q.questionText,
        suggestedAnswers: q.suggestedAnswers,
        status: q.status,
        createdAt: q.createdAt.toISOString(),
        expiresAt: q.expiresAt?.toISOString() ?? null,
      })),
    })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getPendingQuestions), 'getPendingQuestions')
