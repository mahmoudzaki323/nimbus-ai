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

const WF_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(body: Record<string, unknown>, pathId = WF_ID): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    pathParameters: { id: pathId },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('updateWorkflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('updates workflow status and returns success', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue({ userId: 'user-1' }),
          update: vi.fn().mockResolvedValue({ id: WF_ID }),
        },
      })
    )

    const response = await handler(
      createEvent({ status: 'completed', endedAt: '2026-02-08T10:30:00.000Z', captureCount: 42 }),
      ctx
    )
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.success).toBe(true)
  })

  it('returns 404 when workflow not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
      })
    )

    const response = await handler(createEvent({ status: 'completed' }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 403 when workflow belongs to different user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue({ userId: 'other-user' }),
        },
      })
    )

    const response = await handler(createEvent({ status: 'completed' }), ctx)
    expect(response.statusCode).toBe(403)
  })

  it('returns 400 for invalid status value', async () => {
    const response = await handler(createEvent({ status: 'invalid' }), ctx)
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for invalid path parameter', async () => {
    const response = await handler(
      createEvent({ status: 'completed' }, 'not-a-uuid'),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: {}, pathParameters: { id: WF_ID }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })
})
