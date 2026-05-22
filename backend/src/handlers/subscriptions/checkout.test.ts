import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'

// Mock Stripe
const mockCustomersCreate = vi.fn()
const mockCheckoutSessionsCreate = vi.fn()
const mockSubscriptionsRetrieve = vi.fn()

vi.mock('../../lib/stripe.js', () => ({
  getStripe: () => Promise.resolve({
    customers: {
      create: mockCustomersCreate,
    },
    checkout: {
      sessions: {
        create: mockCheckoutSessionsCreate,
      },
    },
    subscriptions: {
      retrieve: mockSubscriptionsRetrieve,
    },
  }),
}))

// Mock DB
const mockFindUnique = vi.fn()
const mockUpdate = vi.fn()

vi.mock('../../lib/db.js', () => ({
  getPrismaClient: () => Promise.resolve({
    user: {
      findUnique: mockFindUnique,
      update: mockUpdate,
    },
  }),
}))

// Mock logger
vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}))

// Mock auth - bypass authentication for tests
vi.mock('../../lib/auth.js', () => ({
  withAuth: (handler: unknown) => handler,
}))

// Mock rate limit - bypass DynamoDB in tests
vi.mock('../../lib/rate-limit.js', () => ({
  enforceRateLimit: () => Promise.resolve({ remaining: 99, limit: 100, reset: Math.floor(Date.now() / 1000) + 60 }),
  getRateLimitHeaders: () => ({}),
}))

// Set env vars
process.env.STRIPE_PRO_PRICE_ID = 'price_test123'
process.env.STRIPE_SUCCESS_URL = 'https://nimbusai.cloud/payment/success'
process.env.STRIPE_CANCEL_URL = 'https://nimbusai.cloud/payment/cancel'

import { handler } from './checkout.js'

describe('POST /subscriptions/checkout', () => {
  const mockContext = {} as Context

  beforeEach(() => {
    vi.clearAllMocks()
    const missingError = new Error('Not found') as Error & { code?: string }
    missingError.code = 'resource_missing'
    mockSubscriptionsRetrieve.mockRejectedValue(missingError)
  })

  it('returns checkout URL for free user', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      email: 'test@example.com',
      stripeCustomerId: null,
      subscription: { plan: 'free', status: 'active' },
    })

    mockCustomersCreate.mockResolvedValue({ id: 'cus_test123' })
    mockUpdate.mockResolvedValue({})
    mockCheckoutSessionsCreate.mockResolvedValue({
      url: 'https://checkout.stripe.com/test-session',
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.data.url).toBe('https://checkout.stripe.com/test-session')

    // Verify Stripe customer was created with idempotency key
    expect(mockCustomersCreate).toHaveBeenCalledWith(
      {
        email: 'test@example.com',
        metadata: { userId: 'user-123' },
      },
      { idempotencyKey: 'create-customer-user-123' }
    )

    // Verify customer ID was saved
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'user-123' },
      data: { stripeCustomerId: 'cus_test123' },
    })
  })

  it('uses existing Stripe customer if available', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      email: 'test@example.com',
      stripeCustomerId: 'cus_existing',
      subscription: { plan: 'free', status: 'active' },
    })

    mockCheckoutSessionsCreate.mockResolvedValue({
      url: 'https://checkout.stripe.com/test-session',
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    // Should not create new customer
    expect(mockCustomersCreate).not.toHaveBeenCalled()
    // Should use existing customer
    expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_existing',
      })
    )
  })

  it('rejects if user already has active Pro subscription', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      email: 'test@example.com',
      stripeCustomerId: 'cus_test',
      subscription: { plan: 'pro', status: 'active' },
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error.message).toContain('already have an active Pro subscription')
  })

  it('rejects when Stripe reports an existing active subscription ID', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      email: 'test@example.com',
      stripeCustomerId: 'cus_existing',
      stripeSubscriptionId: 'sub_active',
      subscription: { plan: 'free', status: 'active' },
    })

    mockSubscriptionsRetrieve.mockResolvedValue({ status: 'active' })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error.message).toContain('already have an active Pro subscription')
    expect(mockCheckoutSessionsCreate).not.toHaveBeenCalled()
  })

  it('returns 500 when Stripe subscription lookup fails with non-retryable errors', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      email: 'test@example.com',
      stripeCustomerId: 'cus_existing',
      stripeSubscriptionId: 'sub_active',
      subscription: { plan: 'free', status: 'active' },
    })

    mockSubscriptionsRetrieve.mockRejectedValue(new Error('Stripe connection failed'))

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(500)
    expect(mockCheckoutSessionsCreate).not.toHaveBeenCalled()
  })

  it('handles Stripe API errors gracefully', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      email: 'test@example.com',
      stripeCustomerId: null,
      subscription: { plan: 'free', status: 'active' },
    })

    mockCustomersCreate.mockRejectedValue(new Error('Stripe API error'))

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(500)
  })
})
