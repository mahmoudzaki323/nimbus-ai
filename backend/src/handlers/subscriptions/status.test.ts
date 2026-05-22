import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { APIGatewayProxyEvent, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'

// Mock DB
const mockFindUnique = vi.fn()

vi.mock('../../lib/db.js', () => ({
  withDb: (fn: (prisma: unknown) => Promise<unknown>) =>
    fn({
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

import { handler } from './status.js'

describe('GET /subscriptions/status', () => {
  const mockContext = {} as Context

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns free/active for user with no subscription data', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      subscription: null,
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.data).toEqual({ plan: 'free', status: 'active' })
  })

  it('returns pro/active for Pro user', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      subscription: {
        plan: 'pro',
        status: 'active',
        currentPeriodEnd: '2026-03-01T00:00:00.000Z',
      },
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.data).toEqual({
      plan: 'pro',
      status: 'active',
      currentPeriodEnd: '2026-03-01T00:00:00.000Z',
    })
  })

  it('returns pro/canceled with currentPeriodEnd for canceled Pro user', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue({
      subscription: {
        plan: 'pro',
        status: 'canceled',
        currentPeriodEnd: '2026-02-28T00:00:00.000Z',
      },
    })

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.data).toEqual({
      plan: 'pro',
      status: 'canceled',
      currentPeriodEnd: '2026-02-28T00:00:00.000Z',
    })
  })

  it('returns free/active for user not found', async () => {
    const event = {
      auth: { userId: 'user-123', email: 'test@example.com', sub: 'user-123' },
    } as AuthenticatedEvent

    mockFindUnique.mockResolvedValue(null)

    const response = await handler(event, mockContext)

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.data).toEqual({ plan: 'free', status: 'active' })
  })

})
