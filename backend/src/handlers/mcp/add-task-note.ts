/**
 * MCP API: Add Task Note Handler
 *
 * POST /mcp/v1/tools/nimbus_add_task_note
 *
 * Leaves a note on a task for future agents. Notes are tips,
 * gotchas, and workarounds discovered during task execution.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { addTaskNoteInputSchema, type AddTaskNoteOutput } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'
import { executeAddTaskNote } from '../../lib/mcp-tools-logic.js'

async function addTaskNoteHandler(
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
    const input = validateBody(event.body, addTaskNoteInputSchema)
    const response: AddTaskNoteOutput = await executeAddTaskNote(userId, input, {
      apiKeyHash: apiKeyHeader.length > 0 ? rateLimitKey : undefined,
    })

    // Track usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_add_task_note',
      responseTimeMs: Date.now() - startTime,
      success: true,
      metadata: { taskId: input.task_id, noteId: response.note_id },
    })

    logAuditEvent({
      timestamp: new Date().toISOString(),
      level: 'info',
      event: 'data_access',
      userId,
      ...extractRequestContext(event),
      statusCode: 201,
      latencyMs: Date.now() - startTime,
      resourceType: 'agent_note',
      resourceId: response.note_id,
      action: 'create',
    })

    const result = success(response, 201, {
      requestId: _context.awsRequestId,
      took: Date.now() - startTime,
    })

    return {
      ...result,
      headers: {
        ...result.headers,
        ...getRateLimitHeaders(rateLimitInfo),
      },
    }
  } catch (error) {
    // Track failed usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_add_task_note',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

export const handler = withLogging(withDualAuth(addTaskNoteHandler), 'mcpAddTaskNote')
