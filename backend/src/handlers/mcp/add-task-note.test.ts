import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const successMock = vi.fn((data: unknown, statusCode = 200, meta?: unknown) => ({
    statusCode,
    headers: {},
    body: JSON.stringify({ data, ...(meta ? { meta } : {}) }),
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } }),
  }))
  const enforceRateLimitMock = vi.fn(async () => ({ limit: 100, remaining: 99, reset: 0 }))
  const getRateLimitHeadersMock = vi.fn(() => ({ 'X-RateLimit-Remaining': '99' }))
  const trackMCPUsageMock = vi.fn()
  const logAuditEventMock = vi.fn()
  const extractRequestContextMock = vi.fn(() => ({}))
  const executeAddTaskNoteMock = vi.fn()

  return {
    successMock,
    handleErrorMock,
    enforceRateLimitMock,
    getRateLimitHeadersMock,
    trackMCPUsageMock,
    logAuditEventMock,
    extractRequestContextMock,
    executeAddTaskNoteMock,
  }
})

vi.mock('../../lib/index.js', () => ({
  withDualAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  handleError: mocks.handleErrorMock,
  success: mocks.successMock,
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

vi.mock('../../lib/mcp-tools-logic.js', () => ({
  executeAddTaskNote: mocks.executeAddTaskNoteMock,
}))

import { handler } from './add-task-note.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'nimbus_test_key' },
    auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
  } as unknown as AuthenticatedEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('addTaskNoteHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a note and returns 201', async () => {
    mocks.executeAddTaskNoteMock.mockResolvedValue({
      note_id: 'note-1',
      status: 'created',
    })

    const response = await handler(
      createEvent({
        task_id: '11111111-1111-4111-8111-111111111111',
        content: 'Use the fallback flow',
      }),
      ctx
    )

    expect(response.statusCode).toBe(201)
    const parsed = JSON.parse(response.body)
    expect(parsed.data).toEqual({ note_id: 'note-1', status: 'created' })
    expect(mocks.executeAddTaskNoteMock).toHaveBeenCalledWith(
      'user-1',
      {
        task_id: '11111111-1111-4111-8111-111111111111',
        content: 'Use the fallback flow',
      },
      expect.objectContaining({
        apiKeyHash: expect.any(String),
      })
    )
    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'nimbus_add_task_note',
        success: true,
        metadata: { taskId: '11111111-1111-4111-8111-111111111111', noteId: 'note-1' },
      })
    )
  })

  it('returns 400 for invalid task_id format', async () => {
    const response = await handler(
      createEvent({ task_id: 'bad-id', content: 'Tip' }),
      ctx
    )

    expect(response.statusCode).toBe(400)
    expect(mocks.executeAddTaskNoteMock).not.toHaveBeenCalled()
  })

  it('tracks failed usage on error', async () => {
    mocks.executeAddTaskNoteMock.mockRejectedValue(
      Object.assign(new Error('Task not found'), { statusCode: 404, code: 'NOT_FOUND' })
    )

    const response = await handler(
      createEvent({
        task_id: '11111111-1111-4111-8111-111111111111',
        content: 'Tip',
      }),
      ctx
    )

    expect(response.statusCode).toBe(404)
    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'nimbus_add_task_note',
        success: false,
        errorCode: 'NOT_FOUND',
      })
    )
  })
})
