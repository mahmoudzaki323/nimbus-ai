import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { z } from 'zod'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import { validateBody, uuidSchema } from '../../lib/validation.js'
import type { AuthenticatedEvent } from '../../types/api.js'

/**
 * Single API usage record schema
 */
const apiUsagePayloadSchema = z.object({
  id: uuidSchema,
  service: z.string().max(50),
  operation: z.string().max(50),
  model: z.string().max(100),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  totalTokens: z.number().int().min(0),
  costCents: z.number().min(0),
  workflowId: uuidSchema.nullable().optional(),
  captureCount: z.number().int().min(0).nullable().optional(),
  success: z.boolean(),
  errorMessage: z.string().max(5000).nullable().optional(),
  latencyMs: z.number().int().min(0).nullable().optional(),
  createdAt: z.string().datetime('Invalid date format. Use ISO 8601.'),
})

/**
 * Batch API usages request schema
 */
const apiUsagesBatchRequestSchema = z.object({
  usages: z
    .array(apiUsagePayloadSchema)
    .min(1, 'At least one usage record is required')
    .max(100, 'Maximum 100 records per batch'),
})

/**
 * POST /api-usages/batch
 *
 * Batch upload API usage records from the desktop.
 * Called by the sync engine to persist AI usage data to the cloud.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Response: 200 OK
 * {
 *   "data": { "created": 10 }
 * }
 */
async function batchApiUsages(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const body = validateBody(event.body, apiUsagesBatchRequestSchema)

    const createdCount = await withDb(async (prisma) => {
      const result = await prisma.apiUsage.createMany({
        data: body.usages.map((u) => ({
          id: u.id,
          userId,
          service: u.service,
          operation: u.operation,
          model: u.model,
          inputTokens: u.inputTokens,
          outputTokens: u.outputTokens,
          totalTokens: u.totalTokens,
          costCents: u.costCents,
          workflowId: u.workflowId ?? null,
          captureCount: u.captureCount ?? null,
          success: u.success,
          errorMessage: u.errorMessage ?? null,
          latencyMs: u.latencyMs ?? null,
          source: 'desktop',
          createdAt: new Date(u.createdAt),
        })),
        skipDuplicates: true,
      })

      return result.count
    })

    return success({ created: createdCount })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(batchApiUsages), 'batchApiUsages')
