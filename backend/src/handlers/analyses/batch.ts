import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import { validateBody, analysesBatchRequestSchema } from '../../lib/validation.js'
import { AuthorizationError } from '../../lib/errors.js'
import type { AuthenticatedEvent } from '../../types/api.js'
import type { Prisma } from '../../../../src/generated/prisma/index.js'
import { ensureIndices, indexAnalysesBatch } from '../../lib/opensearch.js'

/**
 * POST /analyses/batch
 *
 * Batch upload AI analyses (Prompt A responses) from the desktop.
 * Called by the sync engine to persist analyses to the cloud.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body:
 * {
 *   "analyses": [
 *     {
 *       "id": "uuid",
 *       "workflowId": "uuid",
 *       "captureId": "uuid",
 *       "position": 1,
 *       "rawResponse": "...",
 *       "understanding": "User is editing a file...",
 *       "confidence": 0.85,
 *       "understandingChanged": true,
 *       "inputContext": { "captureIds": [...], "totalCaptures": 5 },
 *       "latencyMs": 2300,
 *       "tokensUsed": { "input": 1200, "output": 400, "total": 1600 },
 *       "createdAt": "2026-02-06T12:05:00.000Z"
 *     }
 *   ]
 * }
 *
 * Response: 200 OK
 * {
 *   "data": { "created": 10 }
 * }
 */
async function batchAnalyses(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const body = validateBody(event.body, analysesBatchRequestSchema)

    const createdCount = await withDb(async (prisma) => {
      // Verify all referenced workflows belong to this user
      const workflowIds = [...new Set(body.analyses.map((a) => a.workflowId))]
      const workflows = await prisma.workflow.findMany({
        where: { id: { in: workflowIds } },
        select: { id: true, userId: true },
      })

      const userWorkflowIds = new Set(
        workflows.filter((w) => w.userId === userId).map((w) => w.id)
      )

      for (const wfId of workflowIds) {
        if (!userWorkflowIds.has(wfId)) {
          throw new AuthorizationError()
        }
      }

      // Batch insert, skipping duplicates
      const result = await prisma.analysis.createMany({
        data: body.analyses.map((a) => ({
          id: a.id,
          workflowId: a.workflowId,
          captureId: a.captureId,
          position: a.position,
          rawResponse: a.rawResponse,
          understanding: a.understanding,
          confidence: a.confidence,
          understandingChanged: a.understandingChanged,
          inputContext: a.inputContext as Prisma.InputJsonValue,
          latencyMs: a.latencyMs,
          tokensUsed: a.tokensUsed as Prisma.InputJsonValue,
          createdAt: new Date(a.createdAt),
        })),
        skipDuplicates: true,
      })

      return result.count
    })

    // Fire-and-forget: index analyses in OpenSearch for full-text search
    void (async () => {
      try {
        await ensureIndices()
        await indexAnalysesBatch(
          userId,
          body.analyses.map((a) => ({
            id: a.id,
            workflowId: a.workflowId,
            understanding: a.understanding,
            confidence: a.confidence,
            createdAt: new Date(a.createdAt),
          }))
        )
      } catch (error) {
        console.error('OpenSearch analysis indexing failed (non-blocking):', error)
      }
    })()

    return success({ created: createdCount })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(batchAnalyses), 'batchAnalyses')
