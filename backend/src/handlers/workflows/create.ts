import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withDb } from '../../lib/db.js'
import { created, handleError } from '../../lib/response.js'
import { withLogging } from '../../lib/logger.js'
import { validateBody, createWorkflowSchema } from '../../lib/validation.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * POST /workflows
 *
 * Create a workflow record when a recording session starts.
 * Called by the desktop sync engine after SessionManager.start().
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body:
 * {
 *   "id": "uuid",
 *   "startedAt": "2026-02-06T12:00:00.000Z"
 * }
 *
 * Response: 201 Created
 * {
 *   "data": {
 *     "id": "uuid",
 *     "status": "recording"
 *   }
 * }
 */
async function createWorkflow(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const body = validateBody(event.body, createWorkflowSchema)

    const workflow = await withDb(async (prisma) => {
      return prisma.workflow.create({
        data: {
          id: body.id,
          userId,
          startedAt: new Date(body.startedAt),
          status: 'recording',
          name: body.name ?? null,
        },
        select: {
          id: true,
          status: true,
        },
      })
    })

    return created({ id: workflow.id, status: workflow.status })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(createWorkflow), 'createWorkflow')
