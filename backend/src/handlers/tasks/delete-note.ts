/**
 * Tasks API: Delete Agent Note Handler
 *
 * DELETE /tasks/{taskId}/notes/{noteId}
 *
 * Deletes an agent note from a task. Only the owning user can delete.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { NotFoundError } from '../../lib/errors.js'

async function deleteNoteHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth
  const taskId = event.pathParameters?.taskId
  const noteId = event.pathParameters?.noteId

  if (!taskId || !noteId) {
    return handleError(new Error('taskId and noteId are required'))
  }

  try {
    await withDb(async (prisma) => {
      // Verify note exists, belongs to the task, and user owns it
      const note = await prisma.agentNote.findFirst({
        where: { id: noteId, taskId, userId },
      })

      if (!note) {
        throw new NotFoundError('Agent note')
      }

      await prisma.agentNote.delete({
        where: { id: noteId },
      })
    })

    return success({ success: true }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(deleteNoteHandler), 'deleteAgentNote')
