import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { getStripe, getStripeWebhookSecret } from '../../lib/stripe.js'
import { getPrismaClient } from '../../lib/db.js'
import { buildSubscription } from '../../lib/subscription.js'
import type Stripe from 'stripe'
import type { Prisma, PrismaClient } from '../../../../src/generated/prisma/index.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Custom error class for permanent failures that should NOT be retried.
 * Webhook returns 200 for these so Stripe does not re-deliver.
 */
class PermanentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PermanentError'
  }
}

/**
 * Extract a string ID from a Stripe field that may be a string or expanded object.
 * e.g. session.customer can be "cus_123" or { id: "cus_123", ... }
 */
function resolveStripeId(field: string | { id: string } | null | undefined): string | null {
  if (!field) return null
  if (typeof field === 'string') return field
  if (typeof field === 'object' && 'id' in field) return field.id
  return null
}

/**
 * Validate that a unix timestamp from Stripe is a sane value (> year 2020, < year 2100).
 */
function isValidUnixTimestamp(ts: unknown): ts is number {
  return typeof ts === 'number' && ts > 1_577_836_800 && ts < 4_102_444_800
}

/**
 * Extract current_period_end from a Stripe Subscription object.
 *
 * The field location varies by API version: top-level `current_period_end`
 * (older versions) or nested under `items.data[0].current_period_end` (newer).
 * Logs a warning if neither path yields a valid timestamp — this means the
 * subscription JSONB will lack `currentPeriodEnd` and quota billing period
 * will fall back to calendar month (potentially misaligned with Stripe).
 */
function extractPeriodEnd(subscription: Stripe.Subscription, context: string): string | undefined {
  const ts: unknown =
    (subscription as any).current_period_end ??
    subscription.items?.data?.[0]?.current_period_end

  if (isValidUnixTimestamp(ts)) {
    return new Date(ts * 1000).toISOString()
  }

  console.warn(
    `[Webhook] ${context}: could not extract current_period_end from subscription ${subscription.id}. ` +
      'Billing period will fall back to calendar month. Check Stripe API version compatibility.'
  )
  return undefined
}

/**
 * Atomic timestamp-guarded update.
 *
 * Uses updateMany with a WHERE clause that atomically checks the timestamp,
 * preventing TOCTOU races from concurrent webhook deliveries.
 * Returns the count of rows updated (0 = skipped due to newer event).
 *
 * KNOWN LIMITATION: Uses strict less-than (`lt`) on `subscriptionUpdatedAt`.
 * Stripe event timestamps are second-precision, so two different events with
 * the same `created` timestamp would cause the second to be skipped. This is
 * extremely rare — Stripe events for the same customer in the same second
 * only happen during rapid status transitions. The consequence is minor:
 * events carry full state (not deltas), so the next event self-corrects.
 * See POSTPONED-FIXES.md #30 for the event-ID dedup proposal.
 *
 * @param extraWhere - Additional WHERE conditions merged into the query.
 *   Used by handlePaymentFailed to atomically verify the user is on the pro
 *   plan, eliminating the TOCTOU race of a separate findUnique + update.
 *
 *   NOTE: The JSONB path filter (e.g. `{ subscription: { path: ['plan'], equals: 'pro' } }`)
 *   works at runtime via Prisma's query engine but is NOT in Prisma's generated
 *   TypeScript types — hence the `any` cast below. If a future Prisma major version
 *   changes JSONB query semantics, this would silently return 0 rows. Pin Prisma
 *   version and verify after upgrades.
 */
async function atomicSubscriptionUpdate(
  prisma: PrismaClient,
  customerId: string,
  eventTimestamp: Date,
  data: Record<string, unknown>,
  extraWhere?: Record<string, unknown>
): Promise<number> {
  // Cast required: Prisma's generated types for updateMany don't include the
  // `subscription` JSONB column in the User WHERE clause, but PostgreSQL and
  // the Prisma query engine support JSON path filtering at runtime.
  const result = await (prisma.user as any).updateMany({
    where: {
      stripeCustomerId: customerId,
      OR: [
        { subscriptionUpdatedAt: null },
        { subscriptionUpdatedAt: { lt: eventTimestamp } },
      ],
      ...extraWhere,
    },
    data: {
      ...data,
      subscriptionUpdatedAt: eventTimestamp,
    },
  })
  return result.count
}

// ---------------------------------------------------------------------------
// Main Handler
// ---------------------------------------------------------------------------

/**
 * POST /webhooks/stripe
 *
 * Handles Stripe webhook events. No JWT auth — uses Stripe signature verification.
 *
 * ASSUMPTION: Only card payments are supported. If delayed payment methods
 * (bank debits, SEPA, etc.) are added, handle `checkout.session.async_payment_succeeded`
 * and `checkout.session.async_payment_failed` events as well.
 *
 * Error strategy:
 * - Permanent errors (user not found, bad data) → return 200 (don't retry)
 * - Transient errors (DB down, Stripe API timeout) → return 500 (Stripe retries)
 *
 * Events handled:
 * - checkout.session.completed  → User completed payment, activate Pro
 * - checkout.session.expired    → Checkout session expired, log only
 * - customer.subscription.updated → Status change (cancel, past_due, etc.)
 * - customer.subscription.deleted → Subscription ended, revert to Free
 * - invoice.payment_failed → Payment failed on subscription invoice, mark as past_due
 * - invoice.paid → Payment succeeded, confirm/restore active status
 */
export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const sig = event.headers['Stripe-Signature'] || event.headers['stripe-signature']

  if (!sig || !event.body) {
    return { statusCode: 400, body: 'Missing signature or body', headers: {} }
  }

  // API Gateway may base64-encode the body
  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf-8')
    : event.body

  // Fetch webhook secret from SSM and initialize Stripe client
  let stripe: Stripe
  let webhookSecret: string
  let stripeEvent: Stripe.Event

  try {
    ;[stripe, webhookSecret] = await Promise.all([
      getStripe(),
      getStripeWebhookSecret(),
    ])
  } catch (err) {
    console.error('Failed to initialize Stripe or fetch webhook secret:', err instanceof Error ? err.message : 'unknown')
    return { statusCode: 500, body: 'Internal error', headers: {} }
  }

  try {
    stripeEvent = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)
  } catch (err) {
    console.error('Webhook signature verification failed:', err instanceof Error ? err.message : 'unknown')
    return { statusCode: 400, body: 'Invalid signature', headers: {} }
  }

  // Pass event timestamp to handlers for out-of-order detection
  const eventTimestamp = new Date(stripeEvent.created * 1000)

  try {
    switch (stripeEvent.type) {
      case 'checkout.session.completed':
        await handleCheckoutCompleted(stripe, stripeEvent.data.object as Stripe.Checkout.Session, eventTimestamp)
        break
      case 'checkout.session.expired':
        await handleCheckoutExpired(stripeEvent.data.object as Stripe.Checkout.Session)
        break
      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(stripeEvent.data.object as Stripe.Subscription, eventTimestamp)
        break
      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(stripeEvent.data.object as Stripe.Subscription, eventTimestamp)
        break
      case 'invoice.payment_failed':
        await handlePaymentFailed(stripeEvent.data.object as Stripe.Invoice, eventTimestamp)
        break
      case 'invoice.paid':
        await handleInvoicePaid(stripe, stripeEvent.data.object as Stripe.Invoice, eventTimestamp)
        break
      default:
        console.log(`Unhandled Stripe event type: ${stripeEvent.type}`)
    }
  } catch (err) {
    // Permanent errors → 200 (don't retry — data issue, not infrastructure)
    if (err instanceof PermanentError) {
      console.warn(`Permanent error handling ${stripeEvent.type}: ${err.message}`)
      return {
        statusCode: 200,
        body: JSON.stringify({ received: true, warning: err.message }),
        headers: { 'Content-Type': 'application/json' },
      }
    }

    // Transient errors → 500 (Stripe will retry with exponential backoff)
    console.error(`Transient error handling ${stripeEvent.type}:`, err instanceof Error ? err.message : 'unknown')
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Internal error' }),
      headers: { 'Content-Type': 'application/json' },
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({ received: true }),
    headers: { 'Content-Type': 'application/json' },
  }
}

// ---------------------------------------------------------------------------
// Event Handlers
// ---------------------------------------------------------------------------

async function handleCheckoutCompleted(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
  eventTimestamp: Date
): Promise<void> {
  const customerId = resolveStripeId(session.customer as string | { id: string })
  const subscriptionId = resolveStripeId(session.subscription as string | { id: string })

  if (!customerId || !subscriptionId) {
    throw new PermanentError('checkout.session.completed missing customer or subscription ID')
  }

  // Retrieve the subscription to get the current_period_end (outside DB transaction)
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  const periodEndISO = extractPeriodEnd(subscription, 'checkout.completed')

  const prisma = await getPrismaClient()

  const count = await atomicSubscriptionUpdate(prisma, customerId, eventTimestamp, {
    stripeSubscriptionId: subscriptionId,
    subscription: buildSubscription(
      'pro',
      'active',
      periodEndISO,
      eventTimestamp
    ) as unknown as Prisma.InputJsonValue,
  })

  if (count === 0) {
    // ERROR not WARN: if a user paid but we can't find them by stripeCustomerId,
    // their Pro activation silently fails and Stripe won't retry (we return 200).
    // Set up a CloudWatch alarm on this log pattern. See POSTPONED-FIXES.md #31.
    console.error(`CRITICAL: checkout.completed for ${customerId} matched 0 users — Pro NOT activated. Check stripeCustomerId mapping.`)
    return
  }

  console.log(`Activated Pro for customer ${customerId}`)
}

async function handleCheckoutExpired(session: Stripe.Checkout.Session): Promise<void> {
  const customerId = resolveStripeId(session.customer as string | { id: string })
  if (!customerId) {
    console.log('checkout.session.expired: No customer ID')
    return
  }

  // Just log it - no DB action needed for expired sessions
  console.log(`Checkout session expired for customer ${customerId}`)
}

async function handleSubscriptionUpdated(
  subscription: Stripe.Subscription,
  eventTimestamp: Date
): Promise<void> {
  const customerId = resolveStripeId(subscription.customer as string | { id: string })
  if (!customerId) {
    throw new PermanentError('subscription.updated missing customer ID')
  }

  const status = subscription.status
  const periodEndISO = extractPeriodEnd(subscription, 'subscription.updated')

  const prisma = await getPrismaClient()

  // If user canceled but period hasn't ended yet, keep pro access
  if (subscription.cancel_at_period_end && status === 'active') {
    const count = await atomicSubscriptionUpdate(prisma, customerId, eventTimestamp, {
      stripeSubscriptionId: subscription.id,
      subscription: buildSubscription(
        'pro',
        'canceled', // Show as canceled in UI, but limits stay at Pro level
        periodEndISO,
        eventTimestamp
      ) as unknown as Prisma.InputJsonValue,
    })

    if (count > 0) {
      console.log(`Subscription canceled (access until period end) for customer ${customerId}`)
    }
    return
  }

  // Map Stripe status to our status
  let ourStatus: 'active' | 'canceled' | 'past_due' = 'active'
  let plan: 'free' | 'pro' = 'pro'

  if (status === 'past_due') {
    ourStatus = 'past_due'
    plan = 'pro' // Keep pro limits during grace period
  } else if (status === 'canceled' || status === 'unpaid') {
    ourStatus = 'canceled'
    plan = 'free'
  } else if (status === 'active') {
    ourStatus = 'active'
    plan = 'pro'
  } else if (status === 'trialing') {
    // Trial period — grant pro access. If trials are not offered, this is a no-op
    // safety net. If you add trials later, this handles them correctly.
    ourStatus = 'active'
    plan = 'pro'
  } else if (status === 'incomplete' || status === 'incomplete_expired') {
    // Payment never completed — treat as free
    ourStatus = 'canceled'
    plan = 'free'
  }

  const count = await atomicSubscriptionUpdate(prisma, customerId, eventTimestamp, {
    stripeSubscriptionId: subscription.id,
    subscription: buildSubscription(plan, ourStatus, periodEndISO, eventTimestamp) as unknown as Prisma.InputJsonValue,
  })

  if (count > 0) {
    console.log(`Subscription updated to ${plan}/${ourStatus} for customer ${customerId}`)
  }
}

async function handleSubscriptionDeleted(
  subscription: Stripe.Subscription,
  eventTimestamp: Date
): Promise<void> {
  const customerId = resolveStripeId(subscription.customer as string | { id: string })
  if (!customerId) {
    throw new PermanentError('subscription.deleted missing customer ID')
  }

  const prisma = await getPrismaClient()

  const count = await atomicSubscriptionUpdate(prisma, customerId, eventTimestamp, {
    stripeSubscriptionId: null,
    subscription: buildSubscription('free', 'active', undefined, eventTimestamp) as unknown as Prisma.InputJsonValue,
  })

  if (count > 0) {
    console.log(`Subscription deleted, reverted to free for customer ${customerId}`)
  }
}

async function handleInvoicePaid(
  stripe: Stripe,
  invoice: Stripe.Invoice,
  eventTimestamp: Date
): Promise<void> {
  const customerId = resolveStripeId(invoice.customer as string | { id: string })
  const subscriptionId = resolveStripeId(
    (invoice as unknown as Record<string, unknown>).subscription as string | { id: string } | null
  )
  if (!customerId || !subscriptionId) return

  // Retrieve current subscription to get the period end (OUTSIDE db connection)
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  const periodEndISO = extractPeriodEnd(subscription, 'invoice.paid')

  const prisma = await getPrismaClient()

  const count = await atomicSubscriptionUpdate(prisma, customerId, eventTimestamp, {
    stripeSubscriptionId: subscriptionId,
    subscription: buildSubscription(
      'pro',
      'active',
      periodEndISO,
      eventTimestamp
    ) as unknown as Prisma.InputJsonValue,
  })

  if (count > 0) {
    console.log(`Invoice paid, confirmed active Pro for customer ${customerId}`)
  }
}

async function handlePaymentFailed(
  invoice: Stripe.Invoice,
  eventTimestamp: Date
): Promise<void> {
  const customerId = resolveStripeId(invoice.customer as string | { id: string })
  if (!customerId) return

  // Only act on subscription invoices — ignore one-off invoices
  const subscriptionId = resolveStripeId(
    (invoice as unknown as Record<string, unknown>).subscription as string | { id: string } | null
  )
  if (!subscriptionId) {
    console.log(`Ignoring payment_failed for non-subscription invoice ${invoice.id}`)
    return
  }

  const prisma = await getPrismaClient()

  // Atomically verify user is on pro plan AND update to past_due in one query.
  // The JSONB path filter in extraWhere eliminates the TOCTOU race that a
  // separate findUnique + update would have.
  const count = await atomicSubscriptionUpdate(prisma, customerId, eventTimestamp, {
    subscription: buildSubscription('pro', 'past_due', undefined, eventTimestamp) as unknown as Prisma.InputJsonValue,
  }, {
    subscription: { path: ['plan'], equals: 'pro' },
  })

  if (count === 0) {
    console.log(`Ignoring payment_failed for customer ${customerId} — not a pro user or newer update exists`)
    return
  }

  console.log(`Payment failed, marked as past_due for customer ${customerId}`)
}
