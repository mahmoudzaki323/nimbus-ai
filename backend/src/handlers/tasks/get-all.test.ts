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

describe('getAllTasksHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns all tasks for the authenticated user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'task-1', userId: 'user-1', name: 'Deploy',
              description: 'Deploy to prod',
              firstSeenAt: new Date('2026-02-01'), lastSeenAt: new Date('2026-02-08'),
              occurrenceCount: 5, confidence: 0.9, userVerified: true,
              taskPlatforms: [
                { platform: { name: 'GitHub' } },
                { platform: { name: 'Terminal' } },
              ],
            },
            {
              id: 'task-2', userId: 'user-1', name: 'Test',
              description: null,
              firstSeenAt: new Date('2026-02-01'), lastSeenAt: new Date('2026-02-07'),
              occurrenceCount: 3, confidence: null, userVerified: false,
              taskPlatforms: [],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks).toHaveLength(2)
    expect(parsed.data.tasks[0].name).toBe('Deploy')
    expect(parsed.data.tasks[0].user_verified).toBe(true)
    expect(parsed.data.tasks[0].platforms).toEqual(['GitHub', 'Terminal'])
    expect(parsed.data.tasks[1].platforms).toEqual([])
  })

  it('returns empty array when no tasks exist', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: { findMany: vi.fn().mockResolvedValue([]) },
      })
    )

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks).toEqual([])
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(500)
  })

  it('respects limit and offset query parameters', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findMany: findManyMock } })
    )

    await handler(createEvent({ limit: '10', offset: '20' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10, skip: 20 })
    )
  })

  it('caps limit at 500', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findMany: findManyMock } })
    )

    await handler(createEvent({ limit: '999' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 })
    )
  })

  it('clamps negative offset to 0', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findMany: findManyMock } })
    )

    await handler(createEvent({ offset: '-10' }), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0 })
    )
  })

  it('defaults to limit 100 and offset 0', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findMany: findManyMock } })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100, skip: 0 })
    )
  })

  it('transforms null description and confidence to undefined', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'task-1', userId: 'user-1', name: 'Task',
              description: null,
              firstSeenAt: new Date('2026-02-01'), lastSeenAt: new Date('2026-02-08'),
              occurrenceCount: 1, confidence: null, userVerified: false,
              taskPlatforms: [],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks[0].description).toBeUndefined()
    expect(parsed.data.tasks[0].confidence).toBeUndefined()
  })

  it('converts firstSeenAt and lastSeenAt to ISO strings', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'task-1', userId: 'user-1', name: 'Task',
              description: 'desc',
              firstSeenAt: new Date('2026-01-15T12:30:00Z'),
              lastSeenAt: new Date('2026-02-10T14:00:00Z'),
              occurrenceCount: 3, confidence: 0.8, userVerified: true,
              taskPlatforms: [{ platform: { name: 'Chrome' } }],
            },
          ]),
        },
      })
    )

    const response = await handler(createEvent(), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.tasks[0].first_seen_at).toBe('2026-01-15T12:30:00.000Z')
    expect(parsed.data.tasks[0].last_seen_at).toBe('2026-02-10T14:00:00.000Z')
    expect(parsed.data.tasks[0].platforms).toEqual(['Chrome'])
  })

  it('queries with correct orderBy', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findMany: findManyMock } })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ lastSeenAt: 'desc' }, { occurrenceCount: 'desc' }],
      })
    )
  })
})
