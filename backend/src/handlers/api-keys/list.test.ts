import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown, statusCode = 200, meta?: unknown) => ({
    statusCode, headers: {},
    body: JSON.stringify({ data, ...(meta ? { meta } : {}) })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))

  return { withDbMock, successMock, handleErrorMock }
})

vi.mock('../../lib/auth.js', () => ({
  withAuth: (handler: unknown) => handler,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

vi.mock('../../lib/db.js', () => ({
  withDb: mocks.withDbMock,
}))

vi.mock('../../lib/response.js', () => ({
  success: mocks.successMock,
  handleError: mocks.handleErrorMock,
}))

import { handler } from './list.js'

function createEvent(query?: Record<string, string>): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    queryStringParameters: query || null,
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('listApiKeys', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns paginated API keys without exposing raw key values', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiKey: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'key-1', name: 'Key 1', keyPrefix: 'nimbus_abcd',
              status: 'active', createdAt: new Date('2026-02-01'),
              lastUsedAt: new Date('2026-02-08'), expiresAt: null,
            },
          ]),
          count: vi.fn().mockResolvedValue(1),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data).toHaveLength(1)
    expect(parsed.data[0].keyPrefix).toBe('nimbus_abcd')
    // Ensure no raw key is exposed
    expect(parsed.data[0].key).toBeUndefined()
    expect(parsed.data[0].keyHash).toBeUndefined()
  })

  it('includes isExpiringSoon flag for keys expiring within 30 days', async () => {
    const soonDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000) // 15 days from now
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiKey: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'key-1', name: 'Expiring Key', keyPrefix: 'nimbus_abcd',
              status: 'active', createdAt: new Date('2026-01-01'),
              lastUsedAt: null, expiresAt: soonDate,
            },
          ]),
          count: vi.fn().mockResolvedValue(1),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data[0].isExpiringSoon).toBe(true)
  })

  it('passes pagination parameters', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiKey: {
          findMany: findManyMock,
          count: vi.fn().mockResolvedValue(0),
        },
      })
    )

    await handler(createEvent({ page: '2', limit: '10' }), ctx)
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 })
    )
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(500)
  })
})
