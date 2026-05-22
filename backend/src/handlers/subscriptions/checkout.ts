import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { getPrismaClient } from '../../lib/db.js'
import { getStripe } from '../../lib/stripe.js'
import { BadRequestError, InternalError } from '../../lib/errors.js'
import { success, handleError } from '../../lib/response.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import type { AuthenticatedEvent } from '../../types/api.js'

async function createCheckoutSession(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    const priceId = process.env.STRIPE_PRO_PRICE_ID
    if (!priceId) {
      throw new InternalError('STRIPE_PRO_PRICE_ID is not configured')
    }

    // Parallelize independent cold-start work: rate limit (DynamoDB), Stripe (SSM), DB (Prisma)
    let rateLimitInfo, stripe, prisma
    try {
      ;[rateLimitInfo, stripe, prisma] = await Promise.all([
        enforceRateLimit(`user:checkout:${userId}`),
        getStripe(),
        getPrismaClient(),
      ])
    } catch (initError) {
      console.error('[Checkout] Service initialization failed:', initError)
      throw new InternalError('Payment service is temporarily unavailable. Please try again later.')
    }
    const rateLimitHeaders = getRateLimitHeaders(rateLimitInfo)

    let user
    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, stripeCustomerId: true, stripeSubscriptionId: true, subscription: true },
      })
    } catch (dbError) {
      console.error('[Checkout] Database query failed:', dbError)
      throw new InternalError('Unable to verify account. Please try again later.')
    }

    if (!user) {
      throw new BadRequestError('User not found')
    }

    // Check if already on Pro (active or past_due - both have pro access)
    if (user.subscription && typeof user.subscription === 'object' && !Array.isArray(user.subscription)) {
      const sub = user.subscription as Record<string, unknown>
      if (sub.plan === 'pro' && (sub.status === 'active' || sub.status === 'past_due')) {
        throw new BadRequestError('You already have an active Pro subscription')
      }
    }

    // Idempotency: Check for existing active Stripe subscription
    const existingSubId = user.stripeSubscriptionId
    if (existingSubId) {
      // Verify with Stripe if subscription is actually active
      try {
        const existingSub = await stripe.subscriptions.retrieve(existingSubId)
        if (existingSub.status === 'active' || existingSub.status === 'past_due') {
          throw new BadRequestError('You already have an active Pro subscription')
        }
      } catch (stripeErr) {
        if (stripeErr instanceof BadRequestError) {
          throw stripeErr
        }

        const errorCode =
          typeof stripeErr === 'object' &&
          stripeErr !== null &&
          'code' in stripeErr &&
          typeof stripeErr.code === 'string'
            ? stripeErr.code
            : null

        // If subscription no longer exists in Stripe, proceed with new checkout.
        if (errorCode === 'resource_missing') {
          console.log(`Existing subscription ${existingSubId} not found in Stripe, proceeding with new checkout`)
        } else {
          console.error('[Checkout] Failed to verify existing subscription:', stripeErr)
          throw new InternalError('Failed to verify subscription status. Please try again later.')
        }
      }
    }

    // Create Stripe Customer if needed (idempotency key prevents duplicate customers on retries)
    let customerId = user.stripeCustomerId
    if (!customerId) {
      try {
        const customer = await stripe.customers.create(
          {
            email: user.email,
            metadata: { userId },
          },
          { idempotencyKey: `create-customer-${userId}` }
        )
        customerId = customer.id

        await prisma.user.update({
          where: { id: userId },
          data: { stripeCustomerId: customerId },
        })
      } catch (customerError) {
        console.error('[Checkout] Failed to create Stripe customer:', customerError)
        throw new InternalError('Failed to set up payment. Please try again later.')
      }
    }

    // Create Checkout Session
    let session
    try {
      session = await stripe.checkout.sessions.create({
        customer: customerId,
        line_items: [
          {
            price: priceId,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: `${process.env.STRIPE_SUCCESS_URL || 'https://nimbusai.cloud/payment/success'}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: process.env.STRIPE_CANCEL_URL || 'https://nimbusai.cloud/payment/cancel',
        metadata: { userId },
        allow_promotion_codes: true,
      })
    } catch (stripeError) {
      console.error('[Checkout] Stripe session creation failed:', stripeError)
      throw new InternalError('Failed to create checkout session. Please try again later.')
    }

    const response = success({ url: session.url })
    return { ...response, headers: { ...response.headers, ...rateLimitHeaders } }
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(createCheckoutSession), 'createCheckoutSession')
