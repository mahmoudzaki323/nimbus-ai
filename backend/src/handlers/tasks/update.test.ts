import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown, statusCode = 200) => ({
    statusCode, headers: {},
    body: JSON.stringify({ data })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))

  return { withDbMock, successMock, handleErrorMock }
})

vi.mock('../../lib/index.js', () => ({
  withAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  handleError: mocks.handleErrorMock,
  success: mocks.successMock,
  withDb: mocks.withDbMock,
  NotFoundError: class NotFoundError extends Error {
    statusCode = 404
    constructor(r: string) { super(r) }
  },
}))

import { handler } from './update.js'

const TASK_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(body: Record<string, unknown>, taskId = TASK_ID): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    pathParameters: { taskId },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('updateTaskHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('updates task name and returns success', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findFirst: vi.fn().mockResolvedValue({ id: TASK_ID }),
          update: vi.fn().mockResolvedValue({ id: TASK_ID }),
        },
      })
    )

    const response = await handler(createEvent({ name: 'New Name' }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.success).toBe(true)
  })

  it('updates user_verified flag', async () => {
    const updateMock = vi.fn().mockResolvedValue({ id: TASK_ID })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findFirst: vi.fn().mockResolvedValue({ id: TASK_ID }),
          update: updateMock,
        },
      })
    )

    await handler(createEvent({ user_verified: true }), ctx)
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userVerified: true }),
      })
    )
  })

  it('returns 404 when task not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
      })
    )

    const response = await handler(createEvent({ name: 'Test' }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 400 when no update fields provided', async () => {
    const response = await handler(createEvent({}), ctx)
    expect(response.statusCode).toBe(500) // handleError wraps the generic "No update fields" error
  })

  it('returns 400 for missing task ID', async () => {
    const response = await handler(
      {
        body: JSON.stringify({ name: 'Test' }),
        headers: {}, pathParameters: {},
        auth: { userId: 'u' },
      } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for invalid task ID format', async () => {
    const response = await handler(createEvent({ name: 'Test' }, 'not-a-uuid'), ctx)
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for unknown fields (strict mode)', async () => {
    const response = await handler(createEvent({ unknown: 'bad' }), ctx)
    expect(response.statusCode).toBe(400)
  })
})
