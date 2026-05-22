/**
 * Platforms API: Get All Platforms Handler
 *
 * GET /platforms
 *
 * Returns all platforms for the authenticated user with related tasks.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'

async function getAllPlatformsHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth

  try {
    // Parse optional pagination
    const limit = Math.min(Number(event.queryStringParameters?.limit) || 100, 500)
    const offset = Math.max(Number(event.queryStringParameters?.offset) || 0, 0)

    const platforms = await withDb(async (prisma) => {
      return prisma.platform.findMany({
        where: { userId },
        orderBy: [{ lastSeenAt: 'desc' }, { workflowCount: 'desc' }],
        take: limit,
        skip: offset,
        select: {
          id: true,
          name: true,
          type: true,
          identifiers: true,
          knowledge: true,
          firstSeenAt: true,
          lastSeenAt: true,
          workflowCount: true,
          taskPlatforms: {
            select: {
              task: {
                select: { id: true, name: true, occurrenceCount: true },
              },
            },
            take: 5,
          },
        },
      })
    })

    // Transform to API response format
    const apiPlatforms = platforms.map((platform) => {
      const identifiers = (platform.identifiers || {}) as {
        bundleIds?: string[]
        domains?: string[]
      }

      return {
        id: platform.id,
        name: platform.name,
        type: platform.type,
        identifiers: {
          bundleIds: identifiers.bundleIds || [],
          domains: identifiers.domains || [],
        },
        knowledge: platform.knowledge || '',
        first_seen_at: platform.firstSeenAt?.toISOString(),
        last_seen_at: platform.lastSeenAt?.toISOString(),
        workflow_count: platform.workflowCount,
        related_tasks: platform.taskPlatforms
          .map((tp) => ({
            id: tp.task.id,
            name: tp.task.name,
            occurrence_count: tp.task.occurrenceCount,
          }))
          .sort((a, b) => b.occurrence_count - a.occurrence_count),
      }
    })

    return success({ platforms: apiPlatforms }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getAllPlatformsHandler), 'getAllPlatforms')
