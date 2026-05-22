/**
 * Tasks API: Update Task Handler
 *
 * PUT /tasks/:taskId
 *
 * Updates task properties (name, description, verified status)
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, NotFoundError, withLogging } from '../../lib/index.js'
import { validateBody, updateTaskSchema, uuidSchema } from '../../lib/validation.js'
import { BadRequestError } from '../../lib/errors.js'

async function updateTaskHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth
  const taskId = event.pathParameters?.taskId

  if (!taskId) {
    return handleError(new BadRequestError('Task ID is required'))
  }

  try {
    uuidSchema.parse(taskId)
  } catch {
    return handleError(new BadRequestError('Invalid task ID format'))
  }

  try {
    // Parse and validate request body
    const body = validateBody(event.body, updateTaskSchema)
    const { name, description, user_verified } = body

    // Build update data
    const updateData: Record<string, unknown> = {}
    if (name !== undefined) updateData.name = name
    if (description !== undefined) updateData.description = description
    if (user_verified !== undefined) updateData.userVerified = user_verified

    if (Object.keys(updateData).length === 0) {
      return handleError(new Error('No update fields provided'))
    }

    // Update task
    const task = await withDb(async (prisma) => {
      // First verify ownership
      const existing = await prisma.task.findFirst({
        where: { id: taskId, userId },
      })

      if (!existing) {
        throw new NotFoundError('Task not found')
      }

      // Update task
      return prisma.task.update({
        where: { id: taskId },
        data: updateData,
      })
    })

    return success({ success: true, task: { id: task.id } }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(updateTaskHandler), 'updateTask')
