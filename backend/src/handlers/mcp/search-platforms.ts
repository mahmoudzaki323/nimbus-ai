/**
 * MCP API: Search Platforms Handler
 *
 * POST /mcp/v1/tools/nimbus_search_platforms
 *
 * Searches platforms (apps/websites) by name or knowledge content.
 * Returns platform details with related tasks.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { searchPlatformsInputSchema, type SearchPlatformsOutput, resolveTemporalFilter } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { searchPlatforms } from '../../lib/search.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'

async function searchPlatformsHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const startTime = Date.now()
  const { userId } = event.auth

  try {
    // Rate limit key: API key hash when present, userId for JWT auth
    const apiKeyHeader = event.headers['X-Api-Key'] || event.headers['x-api-key'] || ''
    let rateLimitKey: string
    if (apiKeyHeader.length > 0) {
      const crypto = await import('crypto')
      rateLimitKey = crypto.createHash('sha256').update(apiKeyHeader).digest('hex')
    } else {
      rateLimitKey = `user:${userId}`
    }

    // Enforce rate limit
    const rateLimitInfo = await enforceRateLimit(rateLimitKey)

    // Validate input
    const input = validateBody(event.body, searchPlatformsInputSchema)
    const { query, limit, after, before, last_days } = input
    const temporal = resolveTemporalFilter({ after, before, last_days })

    // If no query and no temporal filter, return empty results early
    if (!query && !temporal.after && !temporal.before) {
      const response: SearchPlatformsOutput = { platforms: [], total_matches: 0 }

      trackMCPUsage({
        userId,
        tool: 'nimbus_search_platforms',
        responseTimeMs: Date.now() - startTime,
        success: true,
      })

      const result = success(response, 200, {
        requestId: _context.awsRequestId,
        took: Date.now() - startTime,
      })

      return {
        ...result,
        headers: { ...result.headers, ...getRateLimitHeaders(rateLimitInfo) },
      }
    }

    // Search OpenSearch for matching platform IDs
    const searchResults = await searchPlatforms(userId, query, limit, temporal)

    if (searchResults.length === 0) {
      const response: SearchPlatformsOutput = { platforms: [], total_matches: 0 }

      trackMCPUsage({
        userId,
        tool: 'nimbus_search_platforms',
        responseTimeMs: Date.now() - startTime,
        success: true,
      })

      const result = success(response, 200, {
        requestId: _context.awsRequestId,
        took: Date.now() - startTime,
      })

      return {
        ...result,
        headers: { ...result.headers, ...getRateLimitHeaders(rateLimitInfo) },
      }
    }

    // Fetch full platform details with top related tasks
    const platformIds = searchResults.map((r) => r.id)

    const platforms = await withDb(async (prisma) => {
      return prisma.platform.findMany({
        where: {
          id: { in: platformIds },
          userId,
        },
        include: {
          taskPlatforms: {
            include: {
              task: {
                select: { id: true, name: true, occurrenceCount: true },
              },
            },
            take: 5,
          },
        },
      })
    })

    // Sort by OpenSearch relevance score
    const scoreMap = new Map(searchResults.map((r) => [r.id, r.score]))
    platforms.sort((a, b) => (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0))

    // Format response
    const response: SearchPlatformsOutput = {
      platforms: platforms.map((platform) => {
        // Sort related tasks by occurrence count DESC
        const relatedTasks = platform.taskPlatforms
          .map((tp) => ({
            id: tp.task.id,
            name: tp.task.name,
            occurrence_count: tp.task.occurrenceCount,
          }))
          .sort((a, b) => b.occurrence_count - a.occurrence_count)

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
          knowledge: platform.knowledge,
          workflow_count: platform.workflowCount,
          first_seen: platform.firstSeenAt.toISOString(),
          last_seen: platform.lastSeenAt.toISOString(),
          related_tasks: relatedTasks,
        }
      }),
      total_matches: platforms.length,
    }

    // Track usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_search_platforms',
      responseTimeMs: Date.now() - startTime,
      success: true,
    })

    logAuditEvent({
      timestamp: new Date().toISOString(),
      level: 'info',
      event: 'data_access',
      userId,
      ...extractRequestContext(event),
      statusCode: 200,
      latencyMs: Date.now() - startTime,
      resourceType: 'platform',
      action: 'search',
    })

    const result = success(response, 200, {
      requestId: _context.awsRequestId,
      took: Date.now() - startTime,
    })

    return {
      ...result,
      headers: { ...result.headers, ...getRateLimitHeaders(rateLimitInfo) },
    }
  } catch (error) {
    trackMCPUsage({
      userId,
      tool: 'nimbus_search_platforms',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

export const handler = withLogging(withDualAuth(searchPlatformsHandler), 'mcpSearchPlatforms')
