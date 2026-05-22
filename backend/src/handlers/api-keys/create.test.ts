import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const createdMock = vi.fn((data: unknown) => ({
    statusCode: 201, headers: {},
    body: JSON.stringify({ data })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))

  return { withDbMock, createdMock, handleErrorMock }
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
  created: mocks.createdMock,
  handleError: mocks.handleErrorMock,
}))

import { handler } from './create.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('createApiKey', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates API key and returns full key only on creation', async () => {
    let callCount = 0
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) => {
      callCount++
      if (callCount === 1) {
        // count active keys
        return op({ apiKey: { count: vi.fn().mockResolvedValue(0) } })
      }
      // create key
      return op({
        apiKey: {
          create: vi.fn().mockResolvedValue({
            id: 'key-1', name: 'Test Key', keyPrefix: 'nimbus_abcd',
            status: 'active',
            createdAt: new Date('2026-02-08'), lastUsedAt: null,
            expiresAt: new Date('2026-08-08'),
          }),
        },
      })
    })

    const response = await handler(createEvent({ name: 'Test Key' }), ctx)
    expect(response.statusCode).toBe(201)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.name).toBe('Test Key')
    // Full key should be present (starts with nimbus_)
    expect(parsed.data.key).toMatch(/^nimbus_/)
    expect(parsed.data.keyPrefix).toBe('nimbus_abcd')
    expect(parsed.data.status).toBe('active')
  })

  it('returns 400 when max keys reached', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ apiKey: { count: vi.fn().mockResolvedValue(25) } })
    )

    const response = await handler(createEvent({ name: 'Another Key' }), ctx)
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing name', async () => {
    const response = await handler(createEvent({}), ctx)
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: {}, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })
})
