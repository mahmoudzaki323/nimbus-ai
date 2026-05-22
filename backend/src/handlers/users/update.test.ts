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

import { handler } from './update.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('updateUserSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('merges updates with existing settings', async () => {
    let callCount = 0
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) => {
      callCount++
      if (callCount === 1) {
        return op({
          user: {
            findUnique: vi.fn().mockResolvedValue({
              id: 'user-1',
              settings: { capture_enabled: true, question_mode: 'curious' },
            }),
          },
        })
      }
      return op({
        user: {
          update: vi.fn().mockResolvedValue({
            id: 'user-1', email: 'test@example.com',
            createdAt: new Date('2026-02-01'),
            settings: { capture_enabled: false, question_mode: 'curious' },
            subscription: {},
          }),
        },
      })
    })

    const response = await handler(createEvent({ capture_enabled: false }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.settings.capture_enabled).toBe(false)
    expect(parsed.data.settings.question_mode).toBe('curious')
  })

  it('returns 404 when user not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ user: { findUnique: vi.fn().mockResolvedValue(null) } })
    )

    const response = await handler(createEvent({ capture_enabled: true }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 400 for invalid question_mode', async () => {
    const response = await handler(
      createEvent({ question_mode: 'invalid_mode' }),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for retention_days below minimum', async () => {
    const response = await handler(
      createEvent({ retention_days: 5 }),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for unknown fields (strict mode)', async () => {
    const response = await handler(
      createEvent({ unknown_field: 'value' }),
      ctx
    )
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
