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
}))

import { handler } from './get-all.js'

function createEvent(queryParams?: Record<string, string>): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
    queryStringParameters: queryParams || null,
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('getAllPlatformsHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns all platforms for the authenticated user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'plat-1', name: 'GitHub', type: 'website',
              identifiers: { domains: ['github.com'], bundleIds: [] },
              knowledge: 'Code hosting platform',
              firstSeenAt: new Date('2026-01-15'), lastSeenAt: new Date('2026-02-10'),
              workflowCount: 12,
              taskPlatforms: [
                { task: { id: 'task-1', name: 'Code Review', occurrenceCount: 8 } },
                { task: { id: 'task-2', name: 'Deploy', occurrenceCount: 5 } },
              ],
            },
            {
              id: 'plat-2', name: 'VS Code', type: 'app',
              identifiers: { bundleIds: ['com.microsoft.VSCode'], domains: [] },
              knowledge: 'Code editor',
              firstSeenAt: new Date('2026-01-10'), lastSeenAt: new Date('2026-02-08'),
              workflowCount: 20,
              taskPlatforms: [],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms).toHaveLength(2)

    // First platform
    expect(parsed.data.platforms[0].name).toBe('GitHub')
    expect(parsed.data.platforms[0].type).toBe('website')
    expect(parsed.data.platforms[0].identifiers.domains).toEqual(['github.com'])
    expect(parsed.data.platforms[0].knowledge).toBe('Code hosting platform')
    expect(parsed.data.platforms[0].workflow_count).toBe(12)
    // Related tasks sorted by occurrence_count desc
    expect(parsed.data.platforms[0].related_tasks).toHaveLength(2)
    expect(parsed.data.platforms[0].related_tasks[0].name).toBe('Code Review')
    expect(parsed.data.platforms[0].related_tasks[0].occurrence_count).toBe(8)

    // Second platform
    expect(parsed.data.platforms[1].name).toBe('VS Code')
    expect(parsed.data.platforms[1].type).toBe('app')
    expect(parsed.data.platforms[1].related_tasks).toEqual([])
  })

  it('returns empty array when no platforms exist', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: { findMany: vi.fn().mockResolvedValue([]) },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms).toEqual([])
  })

  it('respects limit and offset parameters', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ platform: { findMany: findManyMock } })
    )

    await handler(createEvent({ limit: '5', offset: '10' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 5,
        skip: 10,
      })
    )
  })

  it('caps limit at 500', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ platform: { findMany: findManyMock } })
    )

    await handler(createEvent({ limit: '1000' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 })
    )
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(500)
  })

  it('handles platforms with null identifiers', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'plat-3', name: 'Unknown App', type: 'app',
              identifiers: null,
              knowledge: null,
              firstSeenAt: new Date('2026-02-01'), lastSeenAt: new Date('2026-02-01'),
              workflowCount: 1,
              taskPlatforms: [],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms[0].identifiers).toEqual({ bundleIds: [], domains: [] })
    expect(parsed.data.platforms[0].knowledge).toBe('')
  })

  it('clamps negative offset to 0', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ platform: { findMany: findManyMock } })
    )

    await handler(createEvent({ offset: '-5' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0 })
    )
  })

  it('defaults limit to 100 and offset to 0 when no query params', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ platform: { findMany: findManyMock } })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100, skip: 0 })
    )
  })

  it('uses default limit when non-numeric limit provided', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ platform: { findMany: findManyMock } })
    )

    await handler(createEvent({ limit: 'abc' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100 })
    )
  })

  it('sorts related_tasks by occurrence_count descending', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'plat-1', name: 'Slack', type: 'app',
              identifiers: { bundleIds: ['com.slack.Slack'] },
              knowledge: 'Team chat',
              firstSeenAt: new Date('2026-01-01'), lastSeenAt: new Date('2026-02-10'),
              workflowCount: 8,
              taskPlatforms: [
                { task: { id: 't1', name: 'Message', occurrenceCount: 2 } },
                { task: { id: 't2', name: 'Standup', occurrenceCount: 10 } },
                { task: { id: 't3', name: 'Review', occurrenceCount: 5 } },
              ],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    const parsed = JSON.parse(response.body)
    const tasks = parsed.data.platforms[0].related_tasks
    expect(tasks).toHaveLength(3)
    expect(tasks[0].name).toBe('Standup')
    expect(tasks[0].occurrence_count).toBe(10)
    expect(tasks[1].name).toBe('Review')
    expect(tasks[1].occurrence_count).toBe(5)
    expect(tasks[2].name).toBe('Message')
    expect(tasks[2].occurrence_count).toBe(2)
  })

  it('handles platforms with null firstSeenAt and lastSeenAt', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'plat-4', name: 'New App', type: 'app',
              identifiers: {},
              knowledge: '',
              firstSeenAt: null, lastSeenAt: null,
              workflowCount: 0,
              taskPlatforms: [],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms[0].first_seen_at).toBeUndefined()
    expect(parsed.data.platforms[0].last_seen_at).toBeUndefined()
  })

  it('handles identifiers with only bundleIds', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        platform: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'plat-5', name: 'Xcode', type: 'app',
              identifiers: { bundleIds: ['com.apple.Xcode'] },
              knowledge: 'IDE',
              firstSeenAt: new Date('2026-02-01'), lastSeenAt: new Date('2026-02-10'),
              workflowCount: 3,
              taskPlatforms: [],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.platforms[0].identifiers.bundleIds).toEqual(['com.apple.Xcode'])
    expect(parsed.data.platforms[0].identifiers.domains).toEqual([])
  })
})
