/**
 * MCP API: Get Workflow Handler
 *
 * POST /mcp/v1/tools/nimbus_get_workflow
 *
 * Returns a high-level overview of a recording session — which tasks
 * the user performed, deduplicated by task ID.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { getWorkflowInputSchema, type GetWorkflowOutput } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { NotFoundError } from '../../lib/errors.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'

function buildWorkflowName(summary: string | null, startedAt: Date): string {
  if (summary && summary.trim().length > 0) {
    const compact = summary.trim().replace(/\s+/g, ' ')
    return compact.length <= 80 ? compact : `${compact.slice(0, 77)}...`
  }
  return `Workflow ${startedAt.toISOString()}`
}

async function getWorkflowHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const startTime = Date.now()
  const { userId } = event.auth

  try {
    const apiKeyHeader = event.headers['X-Api-Key'] || event.headers['x-api-key'] || ''
    let rateLimitKey: string
    if (apiKeyHeader.length > 0) {
      const crypto = await import('crypto')
      rateLimitKey = crypto.createHash('sha256').update(apiKeyHeader).digest('hex')
    } else {
      rateLimitKey = `user:${userId}`
    }
    const rateLimitInfo = await enforceRateLimit(rateLimitKey)

    const input = validateBody(event.body, getWorkflowInputSchema)
    const { workflow_id } = input

    const workflow = await withDb(async (prisma) => {
      return prisma.workflow.findUnique({
        where: { id: workflow_id },
        include: {
          taskExecutions: {
            orderBy: { startPosition: 'asc' },
            include: {
              task: { select: { id: true, name: true, description: true } },
            },
          },
        },
      })
    })

    if (!workflow || workflow.userId !== userId) {
      throw new NotFoundError('Workflow')
    }

    // Deduplicate tasks by task ID (same task may be executed multiple times)
    const seenTaskIds = new Set<string>()
    const tasks: Array<{ id: string; name: string; description: string }> = []
    for (const execution of workflow.taskExecutions) {
      if (!seenTaskIds.has(execution.task.id)) {
        seenTaskIds.add(execution.task.id)
        tasks.push({
          id: execution.task.id,
          name: execution.task.name,
          description: execution.task.description,
        })
      }
    }

    const response: GetWorkflowOutput = {
      workflow: {
        id: workflow.id,
        name: buildWorkflowName(workflow.summary, workflow.startedAt),
        status: workflow.status,
        started_at: workflow.startedAt.toISOString(),
        ended_at: workflow.endedAt?.toISOString() || null,
        summary: workflow.summary,
        capture_count: workflow.captureCount,
        analysis_count: workflow.analysisCount,
      },
      tasks,
    }

    trackMCPUsage({
      userId,
      tool: 'nimbus_get_workflow',
      responseTimeMs: Date.now() - startTime,
      success: true,
      metadata: { workflowId: workflow_id },
    })

    logAuditEvent({
      timestamp: new Date().toISOString(),
      level: 'info',
      event: 'data_access',
      userId,
      ...extractRequestContext(event),
      statusCode: 200,
      latencyMs: Date.now() - startTime,
      resourceType: 'workflow',
      resourceId: workflow_id,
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
      tool: 'nimbus_get_workflow',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

export const handler = withLogging(withDualAuth(getWorkflowHandler), 'mcpGetWorkflow')
