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

import { handler } from './get-workflow.js'

const WF_ID = '11111111-1111-4111-8111-111111111111'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'test-key' },
    auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
  } as unknown as AuthenticatedEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('getWorkflowHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns workflow with deduplicated tasks', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue({
            id: WF_ID, userId: 'user-1', summary: 'Onboarding session',
            status: 'completed',
            startedAt: new Date('2026-02-08T10:00:00Z'),
            endedAt: new Date('2026-02-08T10:30:00Z'),
            captureCount: 20, analysisCount: 5,
            taskExecutions: [
              {
                id: 'exec-1',
                task: { id: 't1', name: 'Create account', description: 'Create a new user account' },
                startPosition: 0, endPosition: 10,
              },
              {
                id: 'exec-2',
                task: { id: 't2', name: 'Send welcome email', description: 'Send onboarding email' },
                startPosition: 11, endPosition: 15,
              },
              {
                id: 'exec-3',
                task: { id: 't1', name: 'Create account', description: 'Create a new user account' },
                startPosition: 16, endPosition: 20,
              },
            ],
          }),
        },
      })
    )

    const response = await handler(createEvent({ workflow_id: WF_ID }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.workflow.id).toBe(WF_ID)
    expect(parsed.data.workflow.name).toBe('Onboarding session')
    // t1 appears twice but should be deduplicated
    expect(parsed.data.tasks).toHaveLength(2)
    expect(parsed.data.tasks[0].id).toBe('t1')
    expect(parsed.data.tasks[1].id).toBe('t2')
  })

  it('truncates long summary in workflow name', async () => {
    const longSummary = 'A'.repeat(100)
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue({
            id: WF_ID, userId: 'user-1', summary: longSummary,
            status: 'completed',
            startedAt: new Date('2026-02-08T10:00:00Z'),
            endedAt: new Date('2026-02-08T10:30:00Z'),
            captureCount: 0, analysisCount: 0, taskExecutions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent({ workflow_id: WF_ID }), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.workflow.name.length).toBeLessThanOrEqual(80)
    expect(parsed.data.workflow.name).toMatch(/\.\.\.$/);
  })

  it('returns 404 when workflow not found', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ workflow: { findUnique: vi.fn().mockResolvedValue(null) } })
    )

    const response = await handler(createEvent({ workflow_id: WF_ID }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 404 when workflow belongs to different user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findUnique: vi.fn().mockResolvedValue({
            id: WF_ID, userId: 'other-user', taskExecutions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent({ workflow_id: WF_ID }), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 400 for invalid workflow_id', async () => {
    const response = await handler(createEvent({ workflow_id: 'bad-id' }), ctx)
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })
})
