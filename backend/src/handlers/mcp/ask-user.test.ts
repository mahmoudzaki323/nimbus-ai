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
  const enforceRateLimitMock = vi.fn(async () => ({ limit: 100, remaining: 99, reset: 0 }))
  const getRateLimitHeadersMock = vi.fn(() => ({}))
  const trackMCPUsageMock = vi.fn()
  const logAuditEventMock = vi.fn()
  const extractRequestContextMock = vi.fn(() => ({}))

  return {
    withDbMock, successMock, handleErrorMock,
    enforceRateLimitMock, getRateLimitHeadersMock,
    trackMCPUsageMock, logAuditEventMock, extractRequestContextMock,
  }
})

vi.mock('../../lib/index.js', () => ({
  withDualAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  handleError: mocks.handleErrorMock,
  success: mocks.successMock,
  withDb: mocks.withDbMock,
}))

vi.mock('../../lib/rate-limit.js', () => ({
  enforceRateLimit: mocks.enforceRateLimitMock,
  getRateLimitHeaders: mocks.getRateLimitHeadersMock,
}))

vi.mock('../../lib/mcp-usage.js', () => ({
  trackMCPUsage: mocks.trackMCPUsageMock,
}))

vi.mock('../../lib/audit-log.js', () => ({
  logAuditEvent: mocks.logAuditEventMock,
  extractRequestContext: mocks.extractRequestContextMock,
}))

import { handler, statusHandler } from './ask-user.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'test-key' },
    auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
  } as unknown as AuthenticatedEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('askUserHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a question and returns 201 with question_id', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: {
          count: vi.fn().mockResolvedValue(0),
          create: vi.fn().mockResolvedValue({ id: 'q-1' }),
        },
      })
    )

    const response = await handler(
      createEvent({ question: 'What are you working on?' }),
      ctx
    )
    expect(response.statusCode).toBe(201)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.question_id).toBe('q-1')
    expect(parsed.data.status).toBe('queued')
  })

  it('formats question with context when provided', async () => {
    const createMock = vi.fn().mockResolvedValue({ id: 'q-2' })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: {
          count: vi.fn().mockResolvedValue(0),
          create: createMock,
        },
      })
    )

    await handler(
      createEvent({ question: 'Why?', context: 'Need more info' }),
      ctx
    )

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          questionText: 'Why?\n\nContext: Need more info',
        }),
      })
    )
  })

  it('expires oldest questions when pending count reaches 10', async () => {
    const updateManyMock = vi.fn().mockResolvedValue({ count: 1 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: {
          count: vi.fn().mockResolvedValue(10),
          findMany: vi.fn().mockResolvedValue([{ id: 'old-q' }]),
          updateMany: updateManyMock,
          create: vi.fn().mockResolvedValue({ id: 'q-new' }),
        },
      })
    )

    const response = await handler(
      createEvent({ question: 'New question' }),
      ctx
    )
    expect(response.statusCode).toBe(201)
    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'expired' },
      })
    )
  })

  it('returns 400 for missing question', async () => {
    const response = await handler(
      { body: JSON.stringify({}), headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('tracks failed usage on error', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(
      createEvent({ question: 'test' }),
      ctx
    )
    expect(response.statusCode).toBe(500)
    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'nimbus_ask_user', success: false })
    )
  })
})

describe('getQuestionStatusHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns question status and answer', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'q-1', questionText: 'What?', status: 'answered',
            answer: 'Debugging', answeredAt: new Date('2026-02-08T10:00:00Z'),
            createdAt: new Date('2026-02-08T09:00:00Z'),
            expiresAt: new Date('2026-02-09T09:00:00Z'),
          }),
        },
      })
    )

    const response = await statusHandler(
      {
        body: null, headers: { 'x-api-key': 'k' },
        auth: { userId: 'user-1' },
        pathParameters: { questionId: 'q-1' },
      } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.status).toBe('answered')
    expect(parsed.data.answer).toBe('Debugging')
  })

  it('returns error when question not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ question: { findFirst: vi.fn().mockResolvedValue(null) } })
    )

    const response = await statusHandler(
      {
        body: null, headers: { 'x-api-key': 'k' },
        auth: { userId: 'user-1' },
        pathParameters: { questionId: 'q-999' },
      } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(500) // handleError wraps generic errors as 500
  })

  it('returns error when questionId is missing', async () => {
    const response = await statusHandler(
      {
        body: null, headers: { 'x-api-key': 'k' },
        auth: { userId: 'user-1' },
        pathParameters: {},
      } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(500)
  })
})
