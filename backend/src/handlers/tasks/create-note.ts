/**
 * Tasks API: Create Agent Note Handler
 *
 * POST /tasks/{taskId}/notes
 *
 * Creates a user-authored agent note on a task (synced from desktop).
 * Source is always set to "user" for notes created through this endpoint.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { NotFoundError, ApiError } from '../../lib/errors.js'
import { z } from 'zod'
import { validateBody } from '../../lib/validation.js'

const createNoteBodySchema = z.object({
  id: z.string().uuid().optional(),
  content: z.string().min(1).max(1000),
})

async function createNoteHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth
  const taskId = event.pathParameters?.taskId

  if (!taskId) {
    return handleError(new Error('taskId is required'))
  }

  try {
    const { id: clientId, content } = validateBody(event.body, createNoteBodySchema)

    const note = await withDb(async (prisma) => {
      // Verify task exists and belongs to user
      const task = await prisma.task.findFirst({
        where: { id: taskId, userId },
      })

      if (!task) {
        throw new NotFoundError('Task')
      }

      // Enforce 10-note limit per task
      const noteCount = await prisma.agentNote.count({
        where: { taskId },
      })

      if (noteCount >= 10) {
        throw new ApiError(
          'NOTE_LIMIT_REACHED' as any,
          'This task already has 10 notes. Delete an existing note before adding a new one.',
          409
        )
      }

      // If client provided an ID, use upsert to prevent duplicates on retry
      if (clientId) {
        return prisma.agentNote.upsert({
          where: { id: clientId },
          create: {
            id: clientId,
            taskId,
            userId,
            content,
            source: 'user',
          },
          update: {},
          select: { id: true, content: true, source: true, createdAt: true },
        })
      }

      return prisma.agentNote.create({
        data: {
          taskId,
          userId,
          content,
          source: 'user',
        },
        select: { id: true, content: true, source: true, createdAt: true },
      })
    })

    return success({
      id: note.id,
      content: note.content,
      source: note.source,
      created_at: note.createdAt.toISOString(),
    }, 201)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(createNoteHandler), 'createAgentNote')
