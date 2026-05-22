import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'

// Mock Stripe
const mockConstructEvent = vi.fn()
const mockSubscriptionsRetrieve = vi.fn()

vi.mock('../../lib/stripe.js', () => ({
  getStripe: () => Promise.resolve({
    webhooks: {
      constructEvent: mockConstructEvent,
    },
    subscriptions: {
      retrieve: mockSubscriptionsRetrieve,
    },
  }),
  getStripeWebhookSecret: () => Promise.resolve('whsec_test'),
}))

// Mock DB — now uses getPrismaClient (not withDb) + updateMany for atomic guards
const mockFindUnique = vi.fn()
const mockUpdateMany = vi.fn()

vi.mock('../../lib/db.js', () => ({
  getPrismaClient: () => Promise.resolve({
    user: {
      findUnique: mockFindUnique,
      updateMany: mockUpdateMany,
    },
  }),
}))

// Mock subscription lib
const mockBuildSubscription = vi.fn()

vi.mock('../../lib/subscription.js', () => ({
  buildSubscription: (...args: unknown[]) => mockBuildSubscription(...args),
}))

process.env.STRIPE_SECRET_KEY_SSM_PATH = '/nimbus/test/stripe-secret-key'
process.env.STRIPE_WEBHOOK_SECRET_SSM_PATH = '/nimbus/test/stripe-webhook-secret'

import { handler } from './stripe.js'

describe('POST /webhooks/stripe', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Default: updateMany succeeds and updates 1 row
    mockUpdateMany.mockResolvedValue({ count: 1 })
  })

  const createEvent = (overrides: Partial<APIGatewayProxyEvent> = {}): APIGatewayProxyEvent => ({
    httpMethod: 'POST',
    headers: { 'stripe-signature': 'sig_test' },
    body: JSON.stringify({ type: 'test' }),
    isBase64Encoded: false,
    ...overrides,
  } as APIGatewayProxyEvent)

  it('rejects requests with missing signature', async () => {
    const event = createEvent({ headers: {} })

    const response = await handler(event)

    expect(response.statusCode).toBe(400)
    expect(response.body).toContain('Missing signature')
  })

  it('rejects requests with invalid signature', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error('Invalid signature')
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(400)
    expect(response.body).toBe('Invalid signature')
  })

  it('handles checkout.session.completed - activates Pro', async () => {
    const session = {
      id: 'cs_test',
      customer: 'cus_test',
      subscription: 'sub_test',
    }

    mockConstructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: { object: session },
    })

    mockSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_test',
      current_period_end: 1709251200, // 2024-03-01T00:00:00Z
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'active',
      currentPeriodEnd: '2024-03-01T00:00:00.000Z',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_test')
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          stripeCustomerId: 'cus_test',
        }),
        data: expect.objectContaining({
          stripeSubscriptionId: 'sub_test',
        }),
      })
    )
  })

  it('handles checkout.session.completed with expanded customer object', async () => {
    const session = {
      id: 'cs_test',
      customer: { id: 'cus_expanded' },
      subscription: { id: 'sub_expanded' },
    }

    mockConstructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: { object: session },
    })

    mockSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_expanded',
      current_period_end: 1709251200,
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'active',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_expanded')
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          stripeCustomerId: 'cus_expanded',
        }),
      })
    )
  })

  it('handles checkout.session.expired - logs without DB changes', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'checkout.session.expired',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'cs_expired',
          customer: 'cus_test',
        },
      },
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockUpdateMany).not.toHaveBeenCalled()
    expect(mockFindUnique).not.toHaveBeenCalled()
  })

  it('handles customer.subscription.updated with cancel_at_period_end', async () => {
    const subscription = {
      id: 'sub_test',
      customer: 'cus_test',
      status: 'active',
      cancel_at_period_end: true,
      current_period_end: 1709251200,
    }

    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      created: Math.floor(Date.now() / 1000),
      data: { object: subscription },
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'canceled',
      currentPeriodEnd: '2024-03-01T00:00:00.000Z',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockBuildSubscription).toHaveBeenCalledWith(
      'pro',
      'canceled',
      '2024-03-01T00:00:00.000Z',
      expect.any(Date)
    )
    // Should also update stripeSubscriptionId
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stripeSubscriptionId: 'sub_test',
        }),
      })
    )
  })

  it('handles customer.subscription.updated with past_due status', async () => {
    const subscription = {
      id: 'sub_test',
      customer: 'cus_test',
      status: 'past_due',
      cancel_at_period_end: false,
      current_period_end: 1709251200,
    }

    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      created: Math.floor(Date.now() / 1000),
      data: { object: subscription },
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'past_due',
      currentPeriodEnd: '2024-03-01T00:00:00.000Z',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockBuildSubscription).toHaveBeenCalledWith(
      'pro',
      'past_due',
      expect.any(String),
      expect.any(Date)
    )
  })

  it('handles customer.subscription.updated with trialing status - grants pro', async () => {
    const subscription = {
      id: 'sub_test',
      customer: 'cus_test',
      status: 'trialing',
      cancel_at_period_end: false,
      current_period_end: 1709251200,
    }

    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      created: Math.floor(Date.now() / 1000),
      data: { object: subscription },
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'active',
      currentPeriodEnd: '2024-03-01T00:00:00.000Z',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockBuildSubscription).toHaveBeenCalledWith(
      'pro',
      'active',
      expect.any(String),
      expect.any(Date)
    )
  })

  it('handles customer.subscription.updated with incomplete status', async () => {
    const subscription = {
      id: 'sub_test',
      customer: 'cus_test',
      status: 'incomplete',
      cancel_at_period_end: false,
      current_period_end: 1709251200,
    }

    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      created: Math.floor(Date.now() / 1000),
      data: { object: subscription },
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'free',
      status: 'canceled',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockBuildSubscription).toHaveBeenCalledWith(
      'free',
      'canceled',
      expect.any(String),
      expect.any(Date)
    )
  })

  it('handles customer.subscription.deleted - reverts to free', async () => {
    const subscription = {
      id: 'sub_test',
      customer: 'cus_test',
    }

    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.deleted',
      created: Math.floor(Date.now() / 1000),
      data: { object: subscription },
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'free',
      status: 'active',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stripeSubscriptionId: null,
        }),
      })
    )
    expect(mockBuildSubscription).toHaveBeenCalledWith('free', 'active', undefined, expect.any(Date))
  })

  it('handles invoice.payment_failed - marks past_due for pro subscription invoices', async () => {
    const invoice = {
      id: 'inv_test',
      customer: 'cus_test',
      subscription: 'sub_test',
    }

    mockConstructEvent.mockReturnValue({
      type: 'invoice.payment_failed',
      created: Math.floor(Date.now() / 1000),
      data: { object: invoice },
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'past_due',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    // No findUnique — pro check is merged into atomicSubscriptionUpdate WHERE clause
    expect(mockUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        stripeCustomerId: 'cus_test',
        subscription: { path: ['plan'], equals: 'pro' },
      }),
    }))
    expect(mockBuildSubscription).toHaveBeenCalledWith('pro', 'past_due', undefined, expect.any(Date))
  })

  it('ignores invoice.payment_failed for non-subscription invoices', async () => {
    const invoice = {
      id: 'inv_test',
      customer: 'cus_test',
      // No subscription field
    }

    mockConstructEvent.mockReturnValue({
      type: 'invoice.payment_failed',
      created: Math.floor(Date.now() / 1000),
      data: { object: invoice },
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockFindUnique).not.toHaveBeenCalled()
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })

  it('ignores invoice.payment_failed for non-pro users', async () => {
    const invoice = {
      id: 'inv_test',
      customer: 'cus_test',
      subscription: 'sub_test',
    }

    mockConstructEvent.mockReturnValue({
      type: 'invoice.payment_failed',
      created: Math.floor(Date.now() / 1000),
      data: { object: invoice },
    })

    // updateMany returns 0 because JSONB path filter { plan: 'pro' } won't match a free user
    mockUpdateMany.mockResolvedValue({ count: 0 })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    // updateMany IS called, but the JSONB path filter ensures it matches 0 rows for non-pro users
    expect(mockUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        subscription: { path: ['plan'], equals: 'pro' },
      }),
    }))
  })

  it('handles invoice.paid - confirms active Pro status', async () => {
    const invoice = {
      id: 'inv_test',
      customer: 'cus_test',
      subscription: 'sub_test',
    }

    mockConstructEvent.mockReturnValue({
      type: 'invoice.paid',
      created: Math.floor(Date.now() / 1000),
      data: { object: invoice },
    })

    mockSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_test',
      current_period_end: 1709251200,
    })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'active',
      currentPeriodEnd: '2024-03-01T00:00:00.000Z',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_test')
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stripeSubscriptionId: 'sub_test',
        }),
      })
    )
    expect(mockBuildSubscription).toHaveBeenCalledWith(
      'pro',
      'active',
      expect.any(String),
      expect.any(Date)
    )
  })

  it('returns 500 on transient errors so Stripe retries', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          customer: 'cus_test',
          subscription: 'sub_test',
        },
      },
    })

    // Stripe API failure is a transient error
    mockSubscriptionsRetrieve.mockRejectedValue(new Error('Stripe connection timeout'))

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(500)
  })

  it('returns 200 for permanent errors (missing customer ID)', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          customer: null,
          subscription: 'sub_test',
        },
      },
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.warning).toBeDefined()
  })

  it('skips update when a newer event was already processed (atomic guard)', async () => {
    const subscription = {
      id: 'sub_test',
      customer: 'cus_test',
      status: 'active',
      cancel_at_period_end: false,
      current_period_end: 1709251200,
    }

    mockConstructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      created: Math.floor(Date.now() / 1000),
      data: { object: subscription },
    })

    // updateMany returns 0 = newer update exists, skip
    mockUpdateMany.mockResolvedValue({ count: 0 })

    mockBuildSubscription.mockReturnValue({
      plan: 'pro',
      status: 'active',
      updatedAt: new Date().toISOString(),
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockUpdateMany).toHaveBeenCalled()
  })

  it('handles unknown event types gracefully', async () => {
    mockConstructEvent.mockReturnValue({
      type: 'unknown.event',
      data: {},
    })

    const event = createEvent()
    const response = await handler(event)

    expect(response.statusCode).toBe(200)
  })

  it('handles base64-encoded body from API Gateway', async () => {
    const body = JSON.stringify({ type: 'test' })
    const base64Body = Buffer.from(body).toString('base64')

    mockConstructEvent.mockReturnValue({
      type: 'unknown.event',
      data: {},
    })

    const event = createEvent({
      body: base64Body,
      isBase64Encoded: true,
    })

    const response = await handler(event)

    expect(response.statusCode).toBe(200)
    expect(mockConstructEvent).toHaveBeenCalledWith(
      body,
      'sig_test',
      'whsec_test'
    )
  })
})
