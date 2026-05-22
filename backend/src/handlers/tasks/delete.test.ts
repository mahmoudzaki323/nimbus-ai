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

import { handler } from './delete.js'

const TASK_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(taskId?: string): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    pathParameters: { taskId },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('deleteTaskHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deletes task owned by user and returns success', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findFirst: vi.fn().mockResolvedValue({ id: TASK_ID }),
          delete: vi.fn().mockResolvedValue({ id: TASK_ID }),
        },
      })
    )

    const response = await handler(createEvent(TASK_ID), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.success).toBe(true)
  })

  it('returns 404 when task not found or not owned by user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
      })
    )

    const response = await handler(createEvent(TASK_ID), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns error when task ID is missing', async () => {
    const response = await handler(createEvent(undefined), ctx)
    expect(response.statusCode).toBe(500) // generic Error wrapped by handleError
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(createEvent(TASK_ID), ctx)
    expect(response.statusCode).toBe(500)
  })
})
