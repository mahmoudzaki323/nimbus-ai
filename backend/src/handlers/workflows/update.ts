import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import {
  validateBody,
  validatePath,
  updateWorkflowSchema,
  workflowIdSchema,
} from '../../lib/validation.js'
import { NotFoundError, AuthorizationError } from '../../lib/errors.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * PUT /workflows/:id
 *
 * Update a workflow record (status, summary, counts) when a session ends.
 * Called by the desktop sync engine after Prompt B completes.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body:
 * {
 *   "status": "completed",
 *   "endedAt": "2026-02-06T12:30:00.000Z",
 *   "captureCount": 42,
 *   "analysisCount": 38,
 *   "totalTokensUsed": 15000,
 *   "summary": "User was debugging a React component..."
 * }
 *
 * Response: 200 OK
 * {
 *   "data": { "success": true }
 * }
 */
async function updateWorkflow(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const { id } = validatePath(event.pathParameters, workflowIdSchema)
    const body = validateBody(event.body, updateWorkflowSchema)

    await withDb(async (prisma) => {
      // Verify workflow exists and belongs to user
      const existing = await prisma.workflow.findUnique({
        where: { id },
        select: { userId: true },
      })

      if (!existing) {
        throw new NotFoundError('Workflow')
      }

      if (existing.userId !== userId) {
        throw new AuthorizationError()
      }

      await prisma.workflow.update({
        where: { id },
        data: {
          status: body.status,
          ...(body.endedAt && { endedAt: new Date(body.endedAt) }),
          ...(body.captureCount !== undefined && { captureCount: body.captureCount }),
          ...(body.analysisCount !== undefined && { analysisCount: body.analysisCount }),
          ...(body.totalTokensUsed !== undefined && { totalTokensUsed: body.totalTokensUsed }),
          ...(body.summary !== undefined && { summary: body.summary }),
          ...(body.errorMessage !== undefined && { errorMessage: body.errorMessage }),
          ...(body.name !== undefined && { name: body.name }),
        },
      })
    })

    return success({ success: true })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(updateWorkflow), 'updateWorkflow')
