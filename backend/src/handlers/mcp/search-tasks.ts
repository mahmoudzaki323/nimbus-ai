/**
 * MCP API: Search Tasks Handler
 *
 * POST /mcp/v1/tools/nimbus_search_tasks
 *
 * Searches task patterns by query with optional platform filtering.
 * Uses OpenSearch for full-text search with PostgreSQL fallback.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { searchTasksInputSchema, type SearchTasksOutput } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'
import { executeSearchTasks } from '../../lib/mcp-tools-logic.js'

async function searchTasksHandler(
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
    const input = validateBody(event.body, searchTasksInputSchema)
    const response: SearchTasksOutput = await executeSearchTasks(userId, input)

    // Track usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_search_tasks',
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
      resourceType: 'task',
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
      tool: 'nimbus_search_tasks',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

export const handler = withLogging(withDualAuth(searchTasksHandler), 'mcpSearchTasks')
