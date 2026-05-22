/**
 * Tasks API: Get Single Task Detail Handler
 *
 * GET /tasks/{taskId}
 *
 * Returns full task detail including platforms
 * and recent executions with steps and screenshot URLs.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { NotFoundError } from '../../lib/errors.js'

async function getOneTaskHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth

  try {
    const taskId = event.pathParameters?.taskId
    if (!taskId) {
      return {
        statusCode: 400,
        headers: {},
        body: JSON.stringify({ error: { message: 'taskId is required' } }),
      }
    }

    const task = await withDb(async (prisma) => {
      return prisma.task.findUnique({
        where: { id: taskId },
        include: {
          taskPlatforms: {
            include: {
              platform: {
                select: {
                  id: true,
                  name: true,
                  type: true,
                  identifiers: true,
                  knowledge: true,
                },
              },
            },
          },
          agentNotes: {
            orderBy: { createdAt: 'desc' },
            take: 10,
            select: { id: true, content: true, source: true, createdAt: true },
          },
          executions: {
            take: 5,
            orderBy: { startedAt: 'desc' },
            include: {
              workflow: {
                select: { id: true, name: true, startedAt: true },
              },
              steps: {
                take: 30,
                orderBy: { position: 'asc' },
                include: {
                  capture: {
                    select: { screenshotUrl: true },
                  },
                },
              },
            },
          },
        },
      })
    })

    if (!task || task.userId !== userId) {
      throw new NotFoundError('Task')
    }

    // Cast executions through unknown because Prisma's conditional include
    // produces a union type that doesn't directly narrow to the included shape
    const executions = (task.executions as unknown) as Array<{
      id: string
      startedAt: Date
      context: unknown
      workflow: { id: string; name: string | null; startedAt: Date }
      steps: Array<{
        id: string
        position: number
        description: string
        capture: { screenshotUrl: string | null }
      }>
    }>

    const response = {
      task: {
        id: task.id,
        name: task.name,
        description: task.description,
        confidence: task.confidence,
        occurrence_count: task.occurrenceCount,
        user_verified: task.userVerified,
        first_seen_at: task.firstSeenAt?.toISOString(),
        last_seen_at: task.lastSeenAt?.toISOString(),
        platforms: task.taskPlatforms.map((tp) => ({
          id: tp.platform.id,
          name: tp.platform.name,
          type: tp.platform.type,
          identifiers: tp.platform.identifiers,
          knowledge: tp.platform.knowledge,
        })),
      },
      agent_notes: (task.agentNotes || []).map((n) => ({
        id: n.id,
        content: n.content,
        source: n.source,
        created_at: n.createdAt.toISOString(),
      })),
      executions: executions.map((exec) => {
        const ctx = exec.context as Record<string, unknown> | null
        return {
          id: exec.id,
          workflow_id: exec.workflow.id,
          workflow_name: exec.workflow.name,
          workflow_started_at: exec.workflow.startedAt.toISOString(),
          started_at: exec.startedAt.toISOString(),
          context: ctx
            ? {
                specificGoal: ctx.specificGoal as string | undefined,
                inputs: ctx.inputs as string[] | undefined,
                outcome: ctx.outcome as string | undefined,
              }
            : null,
          steps: exec.steps.map((step) => ({
            id: step.id,
            position: step.position,
            description: step.description,
            screenshot_url: step.capture?.screenshotUrl ?? null,
          })),
        }
      }),
    }

    return success(response, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getOneTaskHandler), 'getOneTask')
