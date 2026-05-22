/**
 * Tasks API: Delete Task Handler
 *
 * DELETE /tasks/:taskId
 *
 * Deletes a task and its related data
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, NotFoundError, withLogging } from '../../lib/index.js'

async function deleteTaskHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth
  const taskId = event.pathParameters?.taskId

  if (!taskId) {
    return handleError(new Error('Task ID is required'))
  }

  try {
    await withDb(async (prisma) => {
      // First verify ownership
      const task = await prisma.task.findFirst({
        where: { id: taskId, userId },
      })

      if (!task) {
        throw new NotFoundError('Task not found')
      }

      // Delete task (cascade will handle sequences, steps, etc.)
      await prisma.task.delete({
        where: { id: taskId },
      })
    })

    return success({ success: true }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(deleteTaskHandler), 'deleteTask')
