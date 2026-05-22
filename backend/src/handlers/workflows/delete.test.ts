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
  const deleteAnalysesByWorkflowMock = vi.fn().mockResolvedValue(undefined)
  const batchDeleteObjectsMock = vi.fn().mockResolvedValue(undefined)
  const s3KeyFromScreenshotUrlMock = vi.fn((url: string) => url.replace('https://cdn.test/', ''))

  return {
    withDbMock, successMock, handleErrorMock,
    deleteAnalysesByWorkflowMock, batchDeleteObjectsMock, s3KeyFromScreenshotUrlMock,
  }
})

vi.mock('../../lib/index.js', () => ({
  withAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  handleError: mocks.handleErrorMock,
  success: mocks.successMock,
  withDb: mocks.withDbMock,
  NotFoundError: class NotFoundError extends Error {
    statusCode = 404
    constructor(r: string) { super(`${r} not found`) }
  },
  AuthorizationError: class AuthorizationError extends Error {
    statusCode = 403
    constructor() { super('Forbidden') }
  },
}))

vi.mock('../../lib/opensearch.js', () => ({
  deleteAnalysesByWorkflow: mocks.deleteAnalysesByWorkflowMock,
}))

vi.mock('../../lib/s3.js', () => ({
  batchDeleteObjects: mocks.batchDeleteObjectsMock,
  s3KeyFromScreenshotUrl: mocks.s3KeyFromScreenshotUrlMock,
}))

import { handler } from './delete.js'

const WF_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(pathId = WF_ID): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    pathParameters: { id: pathId },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('deleteWorkflowHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deletes workflow, triggers S3 and OpenSearch cleanup', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue({ userId: 'user-1' }),
          delete: vi.fn().mockResolvedValue({ id: WF_ID }),
        },
        capture: {
          findMany: vi.fn().mockResolvedValue([
            { screenshotUrl: 'https://cdn.test/captures/a.webp' },
            { screenshotUrl: 'https://cdn.test/captures/b.webp' },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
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

    const response = await handler(createEvent(), ctx)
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

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(403)
  })

  it('throws validation error for invalid path parameter', async () => {
    // validatePath is called outside try-catch so errors propagate directly
    await expect(handler(createEvent('not-a-uuid'), ctx)).rejects.toThrow()
  })
})
