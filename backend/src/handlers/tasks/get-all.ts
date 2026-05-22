/**
 * Tasks API: Get All Tasks Handler
 *
 * GET /tasks
 *
 * Returns all tasks for the authenticated user
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'

async function getAllTasksHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth

  try {
    // Parse optional pagination
    const limit = Math.min(Number(event.queryStringParameters?.limit) || 100, 500)
    const offset = Math.max(Number(event.queryStringParameters?.offset) || 0, 0)

    const tasks = await withDb(async (prisma) => {
      return prisma.task.findMany({
        where: { userId },
        orderBy: [{ lastSeenAt: 'desc' }, { occurrenceCount: 'desc' }],
        take: limit,
        skip: offset,
        select: {
          id: true,
          name: true,
          description: true,
          firstSeenAt: true,
          lastSeenAt: true,
          occurrenceCount: true,
          confidence: true,
          userVerified: true,
          taskPlatforms: {
            select: {
              platform: {
                select: { name: true },
              },
            },
          },
        },
      })
    })

    // Transform to API response format (userId omitted for security)
    const apiTasks = tasks.map((task) => ({
      id: task.id,
      name: task.name,
      description: task.description || undefined,
      first_seen_at: task.firstSeenAt?.toISOString(),
      last_seen_at: task.lastSeenAt?.toISOString(),
      occurrence_count: task.occurrenceCount,
      confidence: task.confidence || undefined,
      user_verified: task.userVerified,
      platforms: task.taskPlatforms.map((tp) => tp.platform.name),
    }))

    return success({ tasks: apiTasks }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getAllTasksHandler), 'getAllTasks')
