import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { success, handleError } from '../../lib/response.js'
import { enforceRateLimit } from '../../lib/rate-limit.js'
import type { AuthenticatedEvent } from '../../types/api.js'
import { getUsageQuota } from '../../lib/quota.js'

/**
 * GET /usage/current
 *
 * Returns the current month's AI usage summary for the authenticated user.
 * Never exposes dollar amounts — only returns percentage used.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Response: 200 OK
 * {
 *   "data": {
 *     "usedPercent": 42.5,
 *     "quotaExceeded": false,
 *     "periodStart": "2026-02-01T00:00:00.000Z",
 *     "periodEnd": "2026-02-28T23:59:59.999Z",
 *     "daysRemaining": 18
 *   }
 * }
 */
async function getUsageCurrent(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const now = new Date()

    // Rate limit: DynamoDB-backed, distributed across all Lambda instances
    await enforceRateLimit(`user:usage:${userId}`)

    // Shared quota check (SSM call outside DB connection — see lib/quota.ts)
    const quota = await getUsageQuota(userId)

    const usedPercent = Math.min(100, Math.round((quota.totalCostCents / quota.monthlyLimitCents) * 1000) / 10)

    // Days remaining in billing period
    const msRemaining = quota.periodEnd.getTime() - now.getTime()
    const daysRemaining = Math.max(0, Math.ceil(msRemaining / (24 * 60 * 60 * 1000)))

    return success({
      usedPercent,
      quotaExceeded: quota.exceeded,
      periodStart: quota.periodStart.toISOString(),
      periodEnd: quota.periodEnd.toISOString(),
      daysRemaining,
    })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getUsageCurrent), 'getUsageCurrent')
