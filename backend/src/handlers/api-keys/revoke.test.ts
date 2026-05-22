import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const noContentMock = vi.fn(() => ({
    statusCode: 204, headers: {}, body: ''
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))

  return { withDbMock, noContentMock, handleErrorMock }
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
  noContent: mocks.noContentMock,
  handleError: mocks.handleErrorMock,
}))

import { handler } from './revoke.js'

const KEY_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(pathId: string): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    pathParameters: { id: pathId },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('revokeApiKey', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('revokes an active API key and returns 204', async () => {
    let callCount = 0
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) => {
      callCount++
      if (callCount === 1) {
        return op({
          apiKey: {
            findUnique: vi.fn().mockResolvedValue({
              id: KEY_ID, userId: 'user-1', status: 'active',
            }),
          },
        })
      }
      return op({
        apiKey: {
          update: vi.fn().mockResolvedValue({ id: KEY_ID, status: 'revoked' }),
        },
      })
    })

    const response = await handler(createEvent(KEY_ID), ctx)
    expect(response.statusCode).toBe(204)
  })

  it('returns 204 idempotently for already revoked key', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiKey: {
          findUnique: vi.fn().mockResolvedValue({
            id: KEY_ID, userId: 'user-1', status: 'revoked',
          }),
        },
      })
    )

    const response = await handler(createEvent(KEY_ID), ctx)
    expect(response.statusCode).toBe(204)
  })

  it('returns 404 when API key not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ apiKey: { findUnique: vi.fn().mockResolvedValue(null) } })
    )

    const response = await handler(createEvent(KEY_ID), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 403 when trying to revoke another user\'s key', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiKey: {
          findUnique: vi.fn().mockResolvedValue({
            id: KEY_ID, userId: 'other-user', status: 'active',
          }),
        },
      })
    )

    const response = await handler(createEvent(KEY_ID), ctx)
    expect(response.statusCode).toBe(403)
  })

  it('returns 400 for invalid UUID path parameter', async () => {
    const response = await handler(createEvent('not-a-uuid'), ctx)
    expect(response.statusCode).toBe(400)
  })
})
