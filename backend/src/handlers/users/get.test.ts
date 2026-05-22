import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown) => ({
    statusCode: 200, headers: {},
    body: JSON.stringify({ data })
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

import { handler } from './get.js'

function createEvent(): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('getUser', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns user profile for authenticated user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'user-1', email: 'test@example.com',
            createdAt: new Date('2026-02-01T10:00:00Z'),
            settings: { capture_enabled: true },
            subscription: { plan: 'free' },
          }),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.id).toBe('user-1')
    expect(parsed.data.email).toBe('test@example.com')
    expect(parsed.data.settings.capture_enabled).toBe(true)
  })

  it('returns 404 when user not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ user: { findUnique: vi.fn().mockResolvedValue(null) } })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 500 on database error', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(500)
  })
})
