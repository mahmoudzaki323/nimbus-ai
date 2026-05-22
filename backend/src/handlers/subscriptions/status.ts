import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import type { AuthenticatedEvent } from '../../types/api.js'

async function getSubscriptionStatus(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    const result = await withDb(async (prisma) => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { subscription: true },
      })

      if (!user) {
        return { plan: 'free', status: 'active' }
      }

      if (user.subscription && typeof user.subscription === 'object' && !Array.isArray(user.subscription)) {
        const sub = user.subscription as Record<string, unknown>
        return {
          plan: (sub.plan as string) || 'free',
          status: (sub.status as string) || 'active',
          currentPeriodEnd: (sub.currentPeriodEnd as string) || undefined,
        }
      }

      return { plan: 'free', status: 'active' }
    })

    return success(result)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getSubscriptionStatus), 'getSubscriptionStatus')
