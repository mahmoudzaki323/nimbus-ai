import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown, statusCode = 200) => ({
    statusCode,
    headers: {},
    body: JSON.stringify({ data }),
  }))
  const handleErrorMock = vi.fn((error: unknown) => {
    throw error
  })

  return {
    withDbMock,
    successMock,
    handleErrorMock,
  }
})

vi.mock('../../lib/auth.js', () => ({
  withAuth: (handler: unknown) => handler,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

vi.mock('../../lib/db.js', () => ({
  withDb: mocks.withDbMock,
}))

vi.mock('../../lib/response.js', () => ({
  success: mocks.successMock,
  handleError: mocks.handleErrorMock,
}))

import { handler } from './get-pending.js'

function createEvent(userId = 'user-1'): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    auth: { userId, email: 'test@example.com', sub: userId },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('getPendingQuestions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-15T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns pending questions for the authenticated user', async () => {
    const findManyMock = vi.fn().mockResolvedValue([
      {
        id: 'q1',
        questionText: 'What are you working on?',
        suggestedAnswers: ['Debugging', 'Adding feature'],
        status: 'pending',
        createdAt: new Date('2026-02-15T10:00:00.000Z'),
        expiresAt: new Date('2026-02-16T10:00:00.000Z'),
      },
      {
        id: 'q2',
        questionText: 'Which browser are you using?',
        suggestedAnswers: ['Chrome', 'Firefox', 'Safari'],
        status: 'pending',
        createdAt: new Date('2026-02-15T11:00:00.000Z'),
        expiresAt: null,
      },
    ])

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    const response = await handler(createEvent(), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.questions).toHaveLength(2)

    expect(parsed.data.questions[0]).toEqual({
      id: 'q1',
      questionText: 'What are you working on?',
      suggestedAnswers: ['Debugging', 'Adding feature'],
      status: 'pending',
      createdAt: '2026-02-15T10:00:00.000Z',
      expiresAt: '2026-02-16T10:00:00.000Z',
    })

    expect(parsed.data.questions[1]).toEqual({
      id: 'q2',
      questionText: 'Which browser are you using?',
      suggestedAnswers: ['Chrome', 'Firefox', 'Safari'],
      status: 'pending',
      createdAt: '2026-02-15T11:00:00.000Z',
      expiresAt: null,
    })
  })

  it('returns empty array when no pending questions exist', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    const response = await handler(createEvent(), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.questions).toEqual([])
  })

  it('filters out expired questions', async () => {
    const findManyMock = vi.fn().mockResolvedValue([
      {
        id: 'q1',
        questionText: 'Current question',
        suggestedAnswers: [],
        status: 'pending',
        createdAt: new Date('2026-02-15T11:00:00.000Z'),
        expiresAt: new Date('2026-02-16T12:00:00.000Z'),
      },
    ])

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { expiresAt: null },
            { expiresAt: { gt: new Date('2026-02-15T12:00:00.000Z') } },
          ],
        }),
      })
    )
  })

  it('only returns questions with status pending', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'pending',
        }),
      })
    )
  })

  it('orders questions by creation date descending', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
      })
    )
  })

  it('limits results to 20 questions', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 20,
      })
    )
  })

  it('filters by authenticated user ID', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent('user-123'), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-123',
        }),
      })
    )
  })

  it('selects only required fields', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        select: {
          id: true,
          questionText: true,
          suggestedAnswers: true,
          status: true,
          createdAt: true,
          expiresAt: true,
        },
      })
    )
  })

  it('handles questions with empty suggested answers', async () => {
    const findManyMock = vi.fn().mockResolvedValue([
      {
        id: 'q1',
        questionText: 'Open-ended question',
        suggestedAnswers: [],
        status: 'pending',
        createdAt: new Date('2026-02-15T10:00:00.000Z'),
        expiresAt: null,
      },
    ])

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.questions[0].suggestedAnswers).toEqual([])
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('Database connection failed'))

    await expect(handler(createEvent(), ctx)).rejects.toThrow('Database connection failed')
  })

  it('converts null expiresAt to null in response', async () => {
    const findManyMock = vi.fn().mockResolvedValue([
      {
        id: 'q1',
        questionText: 'Question without expiry',
        suggestedAnswers: [],
        status: 'pending',
        createdAt: new Date('2026-02-15T10:00:00.000Z'),
        expiresAt: null,
      },
    ])

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.questions[0].expiresAt).toBeNull()
  })

  it('formats ISO dates correctly in response', async () => {
    const createdAt = new Date('2026-02-15T10:30:45.123Z')
    const expiresAt = new Date('2026-02-16T10:30:45.123Z')

    const findManyMock = vi.fn().mockResolvedValue([
      {
        id: 'q1',
        questionText: 'Test question',
        suggestedAnswers: [],
        status: 'pending',
        createdAt,
        expiresAt,
      },
    ])

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.questions[0].createdAt).toBe('2026-02-15T10:30:45.123Z')
    expect(parsed.data.questions[0].expiresAt).toBe('2026-02-16T10:30:45.123Z')
  })

  it('returns questions for different users separately', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent('user-1'), ctx)
    await handler(createEvent('user-2'), ctx)

    expect(findManyMock).toHaveBeenCalledTimes(2)
    expect(findManyMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1' }),
      })
    )
    expect(findManyMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-2' }),
      })
    )
  })

  it('includes questions with null expiresAt in OR clause', async () => {
    const findManyMock = vi.fn().mockResolvedValue([])
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: { findMany: findManyMock },
      })
    )

    await handler(createEvent(), ctx)

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ expiresAt: null }]),
        }),
      })
    )
  })
})
