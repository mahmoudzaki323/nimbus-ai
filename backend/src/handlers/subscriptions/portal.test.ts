import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'

// Mock Stripe
const mockPortalSessionsCreate = vi.fn()

vi.mock('../../lib/stripe.js', () => ({
  getStripe: () => Promise.resolve({
    billingPortal: {
      sessions: {
        create: mockPortalSessionsCreate,
      },
    },
  }),
}))

// Mock DB
const mockFindUnique = vi.fn()

vi.mock('../../lib/db.js', () => ({
  getPrismaClient: () => Promise.resolve({
    user: {
      findUnique: mockFindUnique,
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

process.env.STRIPE_SUCCESS_URL = 'https://nimbusai.cloud/payment/success'

import { handler } from './portal.js'

describe('POST /subscriptions/portal', () => {
  const mockContext = {} as Context

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns portal URL for user with stripeCustomerId', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      stripeCustomerId: 'cus_test123',
      subscription: { plan: 'pro', status: 'active' },
    })

    mockPortalSessionsCreate.mockResolvedValue({
      url: 'https://billing.stripe.com/test-portal',
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.data.url).toBe('https://billing.stripe.com/test-portal')

    expect(mockPortalSessionsCreate).toHaveBeenCalledWith({
      customer: 'cus_test123',
      return_url: 'https://nimbusai.cloud/payment/success',
    })
  })

  it('returns 400 if user has no stripeCustomerId', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      stripeCustomerId: null,
      subscription: { plan: 'free', status: 'active' },
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error.message).toContain('No subscription to manage')
  })

  it('returns 400 if user does not exist', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue(null)

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error.message).toContain('User not found')
  })

  it('handles Stripe API errors gracefully', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      stripeCustomerId: 'cus_test123',
      subscription: { plan: 'pro', status: 'active' },
    })

    mockPortalSessionsCreate.mockRejectedValue(new Error('Stripe API error'))

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(500)
  })

  it('returns 400 if user has customerId but no pro subscription', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      stripeCustomerId: 'cus_test123',
      subscription: { plan: 'free', status: 'active' },
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error.message).toContain('No active Pro subscription')
  })
})
