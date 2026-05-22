import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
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
  const executeSearchTasksMock = vi.fn()
  const logAuditEventMock = vi.fn()
  const extractRequestContextMock = vi.fn(() => ({}))

  return {
    successMock, handleErrorMock,
    enforceRateLimitMock, getRateLimitHeadersMock,
    trackMCPUsageMock, executeSearchTasksMock,
    logAuditEventMock, extractRequestContextMock,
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

vi.mock('../../lib/mcp-tools-logic.js', () => ({
  executeSearchTasks: mocks.executeSearchTasksMock,
}))

vi.mock('../../lib/audit-log.js', () => ({
  logAuditEvent: mocks.logAuditEventMock,
  extractRequestContext: mocks.extractRequestContextMock,
}))

import { handler } from './search-tasks.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'test-key' },
    auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
  } as unknown as AuthenticatedEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('searchTasksHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns matching tasks sorted by relevance score', async () => {
    mocks.executeSearchTasksMock.mockResolvedValue({
      tasks: [
        {
          id: 'task-1', name: 'Test', description: 'Run tests', confidence: 0.8,
          occurrence_count: 5, last_performed: '2026-02-09T00:00:00.000Z', platforms: ['VS Code'],
        },
        {
          id: 'task-2', name: 'Deploy', description: 'Deploy app', confidence: 0.9,
          occurrence_count: 3, last_performed: '2026-02-08T00:00:00.000Z', platforms: ['GitHub'],
        },
      ],
      total_matches: 2,
    })

    const response = await handler(createEvent({ query: 'deploy' }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks).toHaveLength(2)
    // task-1 has higher score (5) so it should be first
    expect(parsed.data.tasks[0].id).toBe('task-1')
    expect(parsed.data.tasks[1].id).toBe('task-2')
    expect(parsed.data.total_matches).toBe(2)
    expect(mocks.executeSearchTasksMock).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ query: 'deploy' })
    )
  })

  it('returns empty array when no search results', async () => {
    mocks.executeSearchTasksMock.mockResolvedValue({ tasks: [], total_matches: 0 })

    const response = await handler(createEvent({ query: 'nonexistent' }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks).toEqual([])
    expect(parsed.data.total_matches).toBe(0)
    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'nimbus_search_tasks', success: true })
    )
  })

  it('returns recent tasks when no query and no temporal filter', async () => {
    mocks.executeSearchTasksMock.mockResolvedValue({
      tasks: [
        {
          id: 'task-1',
          name: 'Submit expense report',
          description: 'Submit a reimbursement',
          confidence: 0.9,
          occurrence_count: 6,
          last_performed: '2026-03-14T08:00:00.000Z',
          platforms: ['SAP Concur'],
        },
      ],
      total_matches: 1,
    })

    const response = await handler(
      { body: JSON.stringify({}), headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(mocks.executeSearchTasksMock).toHaveBeenCalledWith(
      'u',
      expect.objectContaining({ query: '', limit: 5 })
    )
    expect(parsed.data.tasks).toHaveLength(1)
    expect(parsed.data.tasks[0].id).toBe('task-1')
    expect(parsed.data.total_matches).toBe(1)
  })

  it('supports browse mode with platform filter via shared logic', async () => {
    mocks.executeSearchTasksMock.mockResolvedValue({
      tasks: [
        {
          id: 'task-2',
          name: 'Update CRM',
          description: 'Update customer notes',
          confidence: 0.7,
          occurrence_count: 2,
          last_performed: '2026-03-13T11:00:00.000Z',
          platforms: ['Salesforce'],
        },
      ],
      total_matches: 1,
    })

    const response = await handler(createEvent({ platform_filter: 'sales' }), ctx)

    expect(response.statusCode).toBe(200)
    expect(mocks.executeSearchTasksMock).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ query: '', platform_filter: 'sales', limit: 5 })
    )
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks[0].id).toBe('task-2')
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('applies platform filter', async () => {
    mocks.executeSearchTasksMock.mockResolvedValue({ tasks: [], total_matches: 0 })

    const response = await handler(
      createEvent({ query: 'test', platform_filter: 'VS Code' }),
      ctx
    )
    expect(response.statusCode).toBe(200)
    expect(mocks.executeSearchTasksMock).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ query: 'test', platform_filter: 'VS Code' })
    )
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks).toHaveLength(0)
  })

  it('tracks failed usage on database error', async () => {
    mocks.executeSearchTasksMock.mockRejectedValue(new Error('DB connection failed'))

    const response = await handler(createEvent({ query: 'test' }), ctx)
    expect(response.statusCode).toBe(500)
    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'nimbus_search_tasks', success: false })
    )
  })
})
