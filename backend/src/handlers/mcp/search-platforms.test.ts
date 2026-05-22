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
  const searchPlatformsMock = vi.fn()
  const logAuditEventMock = vi.fn()
  const extractRequestContextMock = vi.fn(() => ({}))

  return {
    withDbMock, successMock, handleErrorMock,
    enforceRateLimitMock, getRateLimitHeadersMock,
    trackMCPUsageMock, searchPlatformsMock,
    logAuditEventMock, extractRequestContextMock,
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

vi.mock('../../lib/search.js', () => ({
  searchPlatforms: mocks.searchPlatformsMock,
}))

vi.mock('../../lib/audit-log.js', () => ({
  logAuditEvent: mocks.logAuditEventMock,
  extractRequestContext: mocks.extractRequestContextMock,
}))

import { handler } from './search-platforms.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'test-key' },
    auth: { userId: 'user-1', apiKeyId: 'key-1', scopes: [] },
  } as unknown as AuthenticatedEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('searchPlatformsHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns matching platforms with related tasks sorted by occurrence', async () => {
    mocks.searchPlatformsMock.mockResolvedValue([{ id: 'p1', score: 5 }])

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: {
          findMany: vi.fn().mockResolvedValue([{
            id: 'p1', userId: 'user-1', name: 'VS Code', type: 'app',
            identifiers: { bundleIds: ['com.microsoft.VSCode'], domains: [] },
            knowledge: 'Code editor', workflowCount: 10,
            firstSeenAt: new Date('2026-01-01'),
            lastSeenAt: new Date('2026-02-08'),
            taskPlatforms: [
              { task: { id: 't1', name: 'Debug', occurrenceCount: 2 } },
              { task: { id: 't2', name: 'Deploy', occurrenceCount: 8 } },
            ],
          }]),
        },
      })
    )

    const response = await handler(createEvent({ query: 'VS Code' }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms).toHaveLength(1)
    expect(parsed.data.platforms[0].name).toBe('VS Code')
    expect(parsed.data.platforms[0].identifiers.bundleIds).toEqual(['com.microsoft.VSCode'])
    expect(parsed.data.platforms[0].first_seen).toBeDefined()
    // Related tasks should be sorted by occurrence_count DESC
    expect(parsed.data.platforms[0].related_tasks[0].name).toBe('Deploy')
    expect(parsed.data.platforms[0].related_tasks[1].name).toBe('Debug')
  })

  it('returns empty array when no search results', async () => {
    mocks.searchPlatformsMock.mockResolvedValue([])

    const response = await handler(createEvent({ query: 'nonexistent' }), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms).toEqual([])
    expect(parsed.data.total_matches).toBe(0)
  })

  it('returns empty results when no query and no temporal filter', async () => {
    const response = await handler(
      { body: JSON.stringify({}), headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms).toEqual([])
    expect(parsed.data.total_matches).toBe(0)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('tracks failed usage on error', async () => {
    mocks.searchPlatformsMock.mockRejectedValue(new Error('Search failed'))

    const response = await handler(createEvent({ query: 'test' }), ctx)
    expect(response.statusCode).toBe(500)
    expect(mocks.trackMCPUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'nimbus_search_platforms', success: false })
    )
  })
})
