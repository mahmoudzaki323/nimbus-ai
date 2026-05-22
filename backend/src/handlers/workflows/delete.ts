/**
 * Workflows API: Delete Workflow Handler
 *
 * DELETE /workflows/:id
 *
 * Deletes a workflow and all related data:
 * - PostgreSQL: cascade deletes captures, analyses, task_executions, questions, steps
 * - OpenSearch: deletes analysis documents (fire-and-forget)
 * - S3: deletes capture screenshots (fire-and-forget)
 *
 * Tasks and Platforms are NOT deleted (they're global, reusable entities).
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { withAuth, handleError, success, withDb, NotFoundError, AuthorizationError, withLogging } from '../../lib/index.js'
import { validatePath, workflowIdSchema } from '../../lib/validation.js'
import { deleteAnalysesByWorkflow } from '../../lib/opensearch.js'
import { batchDeleteObjects, s3KeyFromScreenshotUrl } from '../../lib/s3.js'

async function deleteWorkflowHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const { userId } = event.auth
  const { id } = validatePath(event.pathParameters, workflowIdSchema)

  try {
    // 1. Verify ownership and collect S3 keys before cascade delete
    const screenshotUrls = await withDb(async (prisma) => {
      const existing = await prisma.workflow.findUnique({
        where: { id },
        select: { userId: true },
      })

      if (!existing) {
        throw new NotFoundError('Workflow')
      }

      if (existing.userId !== userId) {
        throw new AuthorizationError()
      }

      // Collect screenshot URLs before deleting (cascade will remove captures)
      const captures = await prisma.capture.findMany({
        where: { workflowId: id },
        select: { screenshotUrl: true },
      })

      // Delete workflow (cascade handles captures, analyses, task_executions, questions, steps)
      await prisma.workflow.delete({
        where: { id },
      })

      return captures
        .map((c) => c.screenshotUrl)
        .filter((url): url is string => url !== null)
    })

    // 2. Fire-and-forget: clean up OpenSearch analysis documents
    void deleteAnalysesByWorkflow(userId, id).catch((err) =>
      console.error(`Background OpenSearch cleanup failed for workflow ${id}:`, err)
    )

    // 3. Fire-and-forget: clean up S3 screenshots
    if (screenshotUrls.length > 0) {
      const s3Keys = screenshotUrls
        .map((url) => s3KeyFromScreenshotUrl(url))
        .filter((key): key is string => key !== null)

      if (s3Keys.length > 0) {
        void batchDeleteObjects(s3Keys).catch((err) =>
          console.error(`Background S3 cleanup failed for workflow ${id}:`, err)
        )
      }
    }

    return success({ success: true }, 200)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(deleteWorkflowHandler), 'deleteWorkflow')
