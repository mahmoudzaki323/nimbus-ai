/**
 * MCP API: Search Workflows Handler
 *
 * POST /mcp/v1/tools/nimbus_search_workflows
 *
 * Searches workflow sessions by query against summary/task names.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { searchWorkflowsInputSchema, type SearchWorkflowsOutput, resolveTemporalFilter, buildTemporalWhere } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'

function buildWorkflowName(summary: string | null, startedAt: Date): string {
  if (summary && summary.trim().length > 0) {
    const compact = summary.trim().replace(/\s+/g, ' ')
    return compact.length <= 80 ? compact : `${compact.slice(0, 77)}...`
  }
  return `Workflow ${startedAt.toISOString()}`
}

function isGenericWorkflowQuery(query: string): boolean {
  const normalized = query.trim().toLowerCase()
  return /\b(workflow|workflows|session|sessions|recording|recordings|recorded)\b/.test(normalized)
}

export async function searchWorkflowsHandler(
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

    const input = validateBody(event.body, searchWorkflowsInputSchema)
    const { query, limit, after, before, last_days } = input
    const temporal = resolveTemporalFilter({ after, before, last_days })

    const normalizedQuery = query.trim()
    const candidateLimit = Math.min(Math.max(limit * 4, limit), 50)
    const genericWorkflowQuery = isGenericWorkflowQuery(normalizedQuery)

    const workflows = await withDb(async (prisma) => {
      const orderedWorkflowIds: string[] = []
      const seenWorkflowIds = new Set<string>()
      const pushWorkflowId = (workflowId: string): void => {
        if (!seenWorkflowIds.has(workflowId)) {
          seenWorkflowIds.add(workflowId)
          orderedWorkflowIds.push(workflowId)
        }
      }

      if (normalizedQuery.length > 0 && !genericWorkflowQuery) {
        const summaryCandidates = await prisma.workflow.findMany({
          where: {
            userId,
            summary: { contains: normalizedQuery, mode: 'insensitive' },
            ...buildTemporalWhere(temporal, 'startedAt'),
          },
          select: { id: true },
          orderBy: { startedAt: 'desc' },
          take: candidateLimit,
        })
        summaryCandidates.forEach((workflow) => pushWorkflowId(workflow.id))

        const taskExecutionCandidates = await prisma.taskExecution.findMany({
          where: {
            workflow: { userId, ...buildTemporalWhere(temporal, 'startedAt') },
            task: {
              OR: [
                { name: { contains: normalizedQuery, mode: 'insensitive' } },
                { description: { contains: normalizedQuery, mode: 'insensitive' } },
              ],
            },
          },
          select: { workflowId: true },
          orderBy: { startedAt: 'desc' },
          distinct: ['workflowId'],
          take: candidateLimit,
        })
        taskExecutionCandidates.forEach((candidate) => pushWorkflowId(candidate.workflowId))
      }

      // For broad "tell me about my workflows"-style queries, or temporal-only queries, return recent workflows directly.
      const hasTemporalFilter = Boolean(temporal.after || temporal.before)
      if (orderedWorkflowIds.length === 0 && (genericWorkflowQuery || !normalizedQuery.length || hasTemporalFilter)) {
        const recentWorkflows = await prisma.workflow.findMany({
          where: { userId, ...buildTemporalWhere(temporal, 'startedAt') },
          select: { id: true },
          orderBy: { startedAt: 'desc' },
          take: limit,
        })
        recentWorkflows.forEach((workflow) => pushWorkflowId(workflow.id))
      }

      if (orderedWorkflowIds.length === 0) {
        return []
      }

      const workflowsById = await prisma.workflow.findMany({
        where: {
          userId,
          id: { in: orderedWorkflowIds },
        },
        include: {
          taskExecutions: {
            orderBy: { startedAt: 'desc' },
            take: 5,
            include: {
              task: { select: { id: true, name: true } },
            },
          },
        },
      })

      const positionById = new Map(orderedWorkflowIds.map((workflowId, index) => [workflowId, index]))
      workflowsById.sort(
        (a, b) =>
          (positionById.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (positionById.get(b.id) ?? Number.MAX_SAFE_INTEGER)
      )

      return workflowsById.slice(0, limit)
    })

    const response: SearchWorkflowsOutput = {
      workflows: workflows.map((workflow) => {
        const topTasks = Array.from(
          new Map(
            workflow.taskExecutions
              .map((execution) => execution.task)
              .filter((task) => Boolean(task?.id && task?.name))
              .map((task) => [task.id, { id: task.id, name: task.name }])
          ).values()
        ).slice(0, 3)

        return {
          id: workflow.id,
          name: buildWorkflowName(workflow.summary, workflow.startedAt),
          status: workflow.status,
          started_at: workflow.startedAt.toISOString(),
          ended_at: workflow.endedAt?.toISOString() || null,
          summary: workflow.summary,
          capture_count: workflow.captureCount,
          analysis_count: workflow.analysisCount,
          top_tasks: topTasks,
        }
      }),
      total_matches: workflows.length,
    }

    trackMCPUsage({
      userId,
      tool: 'nimbus_search_workflows',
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
      resourceType: 'workflow',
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
      tool: 'nimbus_search_workflows',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

export const handler = withLogging(withDualAuth(searchWorkflowsHandler), 'mcpSearchWorkflows')
