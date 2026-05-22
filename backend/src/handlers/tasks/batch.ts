import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import { withLogging } from '../../lib/logger.js'
import { validateBody, sessionResultsRequestSchema } from '../../lib/validation.js'
import { AuthorizationError } from '../../lib/errors.js'
import type { AuthenticatedEvent } from '../../types/api.js'
import type { Prisma } from '../../../../src/generated/prisma/index.js'
import { generateEmbeddings, buildTaskEmbeddingText, buildPlatformEmbeddingText } from '../../lib/embeddings.js'
import { storeTaskEmbeddings, storePlatformEmbeddings } from '../../lib/vector-search.js'

/**
 * POST /tasks/batch
 *
 * Upload session results from Prompt B processing.
 * Creates/updates tasks, task executions, steps, platforms, and join tables.
 *
 * Uses upsert for tasks and platforms (they may already exist from prior sessions).
 * Uses createMany with skipDuplicates for executions, steps, and join tables.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body: SessionResultsPayload
 *
 * Response: 200 OK
 * {
 *   "data": { "success": true }
 * }
 */
async function batchSessionResults(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const body = validateBody(event.body, sessionResultsRequestSchema)

    await withDb(async (prisma) => {
      // Verify all referenced workflows belong to this user
      const workflowIds = [...new Set(body.taskExecutions.map((e) => e.workflowId))]
      if (workflowIds.length > 0) {
        const workflows = await prisma.workflow.findMany({
          where: { id: { in: workflowIds } },
          select: { id: true, userId: true },
        })
        for (const wf of workflows) {
          if (wf.userId !== userId) {
            throw new AuthorizationError()
          }
        }
      }

      // Main transaction: platforms, tasks, executions, join tables
      // Steps are inserted separately below (they may have FK issues with captures
      // that haven't synced yet, and PostgreSQL poisons the entire transaction on any error)
      await prisma.$transaction(async (tx) => {
        // 1. Upsert platforms (may exist from prior sessions)
        for (const platform of body.platforms) {
          await tx.platform.upsert({
            where: { id: platform.id },
            create: {
              id: platform.id,
              userId,
              name: platform.name,
              type: platform.type,
              identifiers: platform.identifiers as Prisma.InputJsonValue,
              knowledge: platform.knowledge,
              firstSeenAt: new Date(platform.firstSeenAt),
              lastSeenAt: new Date(platform.lastSeenAt),
              workflowCount: platform.workflowCount,
            },
            update: {
              name: platform.name,
              type: platform.type,
              identifiers: platform.identifiers as Prisma.InputJsonValue,
              knowledge: platform.knowledge,
              lastSeenAt: new Date(platform.lastSeenAt),
              workflowCount: platform.workflowCount,
            },
          })
        }

        // 2. Upsert tasks (may exist from prior sessions, occurrence count grows)
        for (const task of body.tasks) {
          await tx.task.upsert({
            where: { id: task.id },
            create: {
              id: task.id,
              userId,
              name: task.name,
              description: task.description,
              confidence: task.confidence,
              occurrenceCount: task.occurrenceCount,
              firstSeenAt: new Date(task.firstSeenAt),
              lastSeenAt: new Date(task.lastSeenAt),
            },
            update: {
              name: task.name,
              description: task.description,
              confidence: task.confidence,
              occurrenceCount: task.occurrenceCount,
              lastSeenAt: new Date(task.lastSeenAt),
            },
          })
        }

        // 3. Create task executions
        if (body.taskExecutions.length > 0) {
          await tx.taskExecution.createMany({
            data: body.taskExecutions.map((exec) => ({
              id: exec.id,
              taskId: exec.taskId,
              workflowId: exec.workflowId,
              userId,
              startPosition: exec.startPosition,
              endPosition: exec.endPosition,
              startedAt: new Date(exec.startedAt),
              endedAt: new Date(exec.endedAt),
              context: exec.context as Prisma.InputJsonValue,
            })),
            skipDuplicates: true,
          })
        }

        // 4. Create task-platform join records
        if (body.taskPlatforms.length > 0) {
          await tx.taskPlatform.createMany({
            data: body.taskPlatforms.map((tp) => ({
              taskId: tp.taskId,
              platformId: tp.platformId,
            })),
            skipDuplicates: true,
          })
        }

        // 5. Create execution-platform join records
        if (body.executionPlatforms.length > 0) {
          await tx.taskExecutionPlatform.createMany({
            data: body.executionPlatforms.map((ep) => ({
              taskExecutionId: ep.taskExecutionId,
              platformId: ep.platformId,
            })),
            skipDuplicates: true,
          })
        }
      }, { timeout: 30000 })

      // 6. Generate embeddings for semantic search (non-blocking)
      // Runs after transaction commits so data is persisted even if embedding fails.
      try {
        if (body.tasks.length > 0) {
          const taskTexts = body.tasks.map((t) =>
            buildTaskEmbeddingText(t.name, t.description)
          )
          const taskEmbeddings = await generateEmbeddings(taskTexts)
          await storeTaskEmbeddings(
            body.tasks.map((t) => t.id),
            taskEmbeddings
          )
        }

        if (body.platforms.length > 0) {
          const platformTexts = body.platforms.map((p) =>
            buildPlatformEmbeddingText(p.name, p.type, p.knowledge)
          )
          const platformEmbeddings = await generateEmbeddings(platformTexts)
          await storePlatformEmbeddings(
            body.platforms.map((p) => p.id),
            platformEmbeddings
          )
        }
      } catch (embeddingError) {
        console.error(
          '[tasks/batch] Embedding generation failed (non-blocking):',
          embeddingError instanceof Error ? embeddingError.message : embeddingError
        )
      }

      // 7. Insert steps best-effort OUTSIDE the transaction
      // Steps reference captureId (FK to captures table). If a capture hasn't synced
      // to the cloud yet, the FK constraint fails. In PostgreSQL, any error inside a
      // transaction poisons ALL subsequent statements, so steps must be handled separately.
      if (body.steps.length > 0) {
        let stepsCreated = 0
        let stepsSkipped = 0
        for (const step of body.steps) {
          try {
            await prisma.step.create({
              data: {
                id: step.id,
                taskExecutionId: step.taskExecutionId,
                captureId: step.captureId,
                position: step.position,
                description: step.description,
              },
            })
            stepsCreated++
          } catch {
            stepsSkipped++
          }
        }
        if (stepsSkipped > 0) {
          console.warn(`[tasks/batch] ${stepsCreated} steps created, ${stepsSkipped} skipped (FK/duplicate)`)
        }
      }
    })

    return success({ success: true })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(batchSessionResults), 'batchSessionResults')
