import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown, statusCode = 200, meta?: unknown) => ({
    statusCode,
    headers: {},
    body: JSON.stringify({ data, ...(meta ? { meta } : {}) })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))
  const enforceRateLimitMock = vi.fn(async () => ({ limit: 100, remaining: 99, reset: 0 }))
  const getRateLimitHeadersMock = vi.fn(() => ({ 'X-RateLimit-Remaining': '99' }))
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

import { handler } from './get-task.js'

const TASK_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'test-key' },
    auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
  } as unknown as AuthenticatedEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('getTaskHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns full task details with platforms', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'Deploy', description: 'Deploy to prod',
            confidence: 0.9, occurrenceCount: 5,
            taskPlatforms: [{ platform: { id: 'p1', name: 'GitHub', knowledge: 'CI/CD platform' } }],
            executions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.task.id).toBe(TASK_ID)
    expect(parsed.data.task.platforms).toHaveLength(1)
    expect(parsed.data.recent_executions).toEqual([])
  })

  it('returns task with recent executions when requested', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'Deploy', description: '',
            confidence: 0.85, occurrenceCount: 2,
            taskPlatforms: [],
            agentNotes: [],
            executions: [{
              id: 'exec-1', startedAt: new Date('2026-02-08T10:00:00Z'),
              context: { specificGoal: 'Deploy v2', outcome: 'Success' },
              steps: [{ position: 1, description: 'Click deploy', capture: { screenshotUrl: 'https://cdn.test/s.webp' } }],
            }],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID, include_executions: 1 }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.recent_executions).toHaveLength(1)
    expect(parsed.data.recent_executions[0].context).toBe('Deploy v2. Success')
    expect(parsed.data.recent_executions[0].steps[0].screenshot_url).toBe('https://cdn.test/s.webp')
  })

  it('returns agent notes before executions', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'Deploy', description: '',
            confidence: 0.85, occurrenceCount: 2,
            taskPlatforms: [],
            agentNotes: [{
              id: 'note-1',
              content: 'Use the fallback flow',
              source: 'claude-desktop',
              createdAt: new Date('2026-03-14T10:00:00Z'),
            }],
            executions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID, include_executions: 1 }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.agent_notes).toEqual([
      {
        id: 'note-1',
        content: 'Use the fallback flow',
        source: 'claude-desktop',
        created_at: '2026-03-14T10:00:00.000Z',
      },
    ])
  })

  it('returns 404 when task not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findUnique: vi.fn().mockResolvedValue(null) } })
    )

    const response = await handler(createEvent({ task_id: TASK_ID }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 404 when task belongs to different user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'other-user',
            taskPlatforms: [], executions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 400 for invalid task_id format', async () => {
    const response = await handler(createEvent({ task_id: 'not-a-uuid' }), ctx)
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('formats context with only specificGoal', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [],
            executions: [{
              id: 'exec-1', startedAt: new Date('2026-02-08T10:00:00Z'),
              context: { specificGoal: 'Only goal' },
              steps: [],
            }],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID, include_executions: 1 }), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.recent_executions[0].context).toBe('Only goal')
  })

  it('formats context with only outcome', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [],
            executions: [{
              id: 'exec-1', startedAt: new Date('2026-02-08T10:00:00Z'),
              context: { outcome: 'Just outcome' },
              steps: [],
            }],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID, include_executions: 1 }), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.recent_executions[0].context).toBe('Just outcome')
  })

  it('returns empty string for empty context object', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [],
            executions: [{
              id: 'exec-1', startedAt: new Date('2026-02-08T10:00:00Z'),
              context: {},
              steps: [],
            }],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID, include_executions: 1 }), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.recent_executions[0].context).toBe('')
  })

  it('returns empty string for null context', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [],
            executions: [{
              id: 'exec-1', startedAt: new Date('2026-02-08T10:00:00Z'),
              context: null,
              steps: [],
            }],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID, include_executions: 1 }), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.recent_executions[0].context).toBe('')
  })

  it('tracks MCP usage on success', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [], executions: [],
          }),
        },
      })
    )

    await handler(createEvent({ task_id: TASK_ID }), ctx)

    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        tool: 'nimbus_get_task',
        success: true,
        metadata: expect.objectContaining({ taskId: TASK_ID }),
      })
    )
  })

  it('tracks MCP usage on failure', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    await handler(createEvent({ task_id: TASK_ID }), ctx)

    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        tool: 'nimbus_get_task',
        success: false,
      })
    )
  })

  it('logs audit event on success', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [], executions: [],
          }),
        },
      })
    )

    await handler(createEvent({ task_id: TASK_ID }), ctx)

    expect(mocks.logAuditEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'data_access',
        userId: 'user-1',
        statusCode: 200,
        resourceType: 'task',
        resourceId: TASK_ID,
        action: 'read',
      })
    )
  })

  it('includes rate limit headers in response', async () => {
    mocks.getRateLimitHeadersMock.mockReturnValue({ 'X-RateLimit-Remaining': '50' })

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [], executions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent({ task_id: TASK_ID }), ctx)
    expect(response.headers['X-RateLimit-Remaining']).toBe('50')
  })

  it('uses userId for rate limit key when no API key header', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID, userId: 'user-1', name: 'T', description: '',
            confidence: 0.5, occurrenceCount: 1,
            taskPlatforms: [], executions: [],
          }),
        },
      })
    )

    const event = {
      body: JSON.stringify({ task_id: TASK_ID }),
      headers: {},
      auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
    } as unknown as AuthenticatedEvent

    await handler(event, ctx)

    expect(mocks.enforceRateLimitMock).toHaveBeenCalledWith('user:user-1')
  })

  it('defaults include_executions to 2', async () => {
    const findUniqueMock = vi.fn().mockResolvedValue({
      id: TASK_ID, userId: 'user-1', name: 'T', description: '',
      confidence: 0.5, occurrenceCount: 1,
      taskPlatforms: [], executions: [],
    })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findUnique: findUniqueMock } })
    )

    await handler(createEvent({ task_id: TASK_ID }), ctx)

    expect(findUniqueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          executions: expect.objectContaining({ take: 2 }),
        }),
      })
    )
  })
})
