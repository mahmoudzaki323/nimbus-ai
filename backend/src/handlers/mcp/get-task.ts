/**
 * MCP API: Get Task Handler
 *
 * POST /mcp/v1/tools/nimbus_get_task
 *
 * Returns full task details including platforms
 * and optionally recent executions with steps and screenshots.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { getTaskInputSchema, type GetTaskOutput } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { NotFoundError } from '../../lib/errors.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'

async function getTaskHandler(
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
    const input = validateBody(event.body, getTaskInputSchema)
    const { task_id, include_executions } = input

    // Fetch task with all related data
    const task = await withDb(async (prisma) => {
      return prisma.task.findUnique({
        where: { id: task_id },
        include: {
          taskPlatforms: {
            include: {
              platform: {
                select: { id: true, name: true, knowledge: true },
              },
            },
          },
          agentNotes: {
            orderBy: { createdAt: 'desc' },
            take: 10,
            select: { id: true, content: true, source: true, createdAt: true },
          },
          executions:
            include_executions > 0
              ? {
                  take: include_executions,
                  orderBy: { startedAt: 'desc' },
                  include: {
                    steps: {
                      orderBy: { position: 'asc' },
                      include: {
                        capture: {
                          select: { screenshotUrl: true },
                        },
                      },
                    },
                  },
                }
              : false,
        },
      })
    })

    if (!task || task.userId !== userId) {
      throw new NotFoundError('Task')
    }

    // Format context from TaskExecution
    function formatExecutionContext(context: unknown): string {
      if (!context || typeof context !== 'object') return ''
      const ctx = context as Record<string, unknown>
      const parts: string[] = []
      if (ctx.specificGoal) parts.push(String(ctx.specificGoal))
      if (ctx.outcome) parts.push(String(ctx.outcome))
      return parts.join('. ') || ''
    }

    // Format response — cast through unknown because Prisma's conditional include
    // produces a union type that doesn't directly narrow to the included shape
    const executions = ((task.executions || []) as unknown) as Array<{
      id: string
      startedAt: Date
      context: unknown
      steps: Array<{
        position: number
        description: string
        capture: { screenshotUrl: string | null }
      }>
    }>

    const response: GetTaskOutput = {
      task: {
        id: task.id,
        name: task.name,
        description: task.description,
        confidence: task.confidence,
        occurrence_count: task.occurrenceCount,
        platforms: task.taskPlatforms.map((tp) => ({
          id: tp.platform.id,
          name: tp.platform.name,
          knowledge: tp.platform.knowledge,
        })),
      },
      agent_notes: (task.agentNotes || []).map((note) => ({
        id: note.id,
        content: note.content,
        source: note.source,
        created_at: note.createdAt.toISOString(),
      })),
      recent_executions: executions.map((exec) => ({
        id: exec.id,
        performed_at: exec.startedAt.toISOString(),
        context: formatExecutionContext(exec.context),
        steps: exec.steps.map((step) => ({
          position: step.position,
          description: step.description,
          screenshot_url: step.capture.screenshotUrl,
        })),
      })),
    }

    // Track usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_get_task',
      responseTimeMs: Date.now() - startTime,
      success: true,
      metadata: { taskId: task_id, includeExecutions: include_executions },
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
      resourceId: task_id,
      action: 'read',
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
      tool: 'nimbus_get_task',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

export const handler = withLogging(withDualAuth(getTaskHandler), 'mcpGetTask')
