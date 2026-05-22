/**
 * Tasks API: Get All Agent Notes Handler
 *
 * GET /agent-notes
 *
 * Returns all agent notes for the authenticated user across all tasks.
 * Single bulk call used by desktop sync instead of per-task polling.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'

async function getNotesHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth

  try {
    const notes = await withDb(async (prisma) => {
      return prisma.agentNote.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: { id: true, taskId: true, content: true, source: true, createdAt: true },
      })
    })

    return success({
      notes: notes.map((n) => ({
        id: n.id,
        task_id: n.taskId,
        content: n.content,
        source: n.source,
        created_at: n.createdAt.toISOString(),
      })),
    }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getNotesHandler), 'getAgentNotes')
