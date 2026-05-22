import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { getPrismaClient } from '../../lib/db.js'
import { getStripe } from '../../lib/stripe.js'
import { BadRequestError, InternalError } from '../../lib/errors.js'
import { success, handleError } from '../../lib/response.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import type { AuthenticatedEvent } from '../../types/api.js'

async function createPortalSession(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    // Parallelize independent cold-start work: rate limit (DynamoDB), Stripe (SSM), DB (Prisma)
    let rateLimitInfo, stripe, prisma
    try {
      ;[rateLimitInfo, stripe, prisma] = await Promise.all([
        enforceRateLimit(`user:portal:${userId}`),
        getStripe(),
        getPrismaClient(),
      ])
    } catch (initError) {
      console.error('[Portal] Service initialization failed:', initError)
      throw new InternalError('Payment service is temporarily unavailable. Please try again later.')
    }
    const rateLimitHeaders = getRateLimitHeaders(rateLimitInfo)

    let user
    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: { stripeCustomerId: true, subscription: true },
      })
    } catch (dbError) {
      console.error('[Portal] Database query failed:', dbError)
      throw new InternalError('Unable to verify account. Please try again later.')
    }

    if (!user) {
      throw new BadRequestError('User not found')
    }

    const customerId = user.stripeCustomerId
    if (!customerId) {
      throw new BadRequestError('No subscription to manage. Upgrade to Pro first.')
    }

    // Verify user actually has a pro subscription
    if (user?.subscription && typeof user.subscription === 'object' && !Array.isArray(user.subscription)) {
      const sub = user.subscription as Record<string, unknown>
      if (sub.plan !== 'pro') {
        throw new BadRequestError('No active Pro subscription to manage.')
      }
    } else {
      throw new BadRequestError('No active Pro subscription to manage.')
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: process.env.STRIPE_SUCCESS_URL || 'https://nimbusai.cloud/payment/success',
    })

    const response = success({ url: session.url })
    return { ...response, headers: { ...response.headers, ...rateLimitHeaders } }
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(createPortalSession), 'createPortalSession')
