import { beforeEach, describe, expect, it, vi } from 'vitest'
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

import { handler } from './batch.js'

function createEvent(usages: Array<Record<string, unknown>>): AuthenticatedEvent {
  return {
    body: JSON.stringify({ usages }),
    headers: { authorization: 'Bearer token' },
    auth: {
      userId: '11111111-1111-1111-1111-111111111111',
      email: 'test@example.com',
      sub: '11111111-1111-1111-1111-111111111111',
    },
  } as unknown as AuthenticatedEvent
}

const BASE_USAGE = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  service: 'gemini',
  operation: 'analyze',
  model: 'gemini-2.0-flash-exp',
  inputTokens: 1000,
  outputTokens: 500,
  totalTokens: 1500,
  costCents: 25,
  workflowId: '22222222-2222-4222-8222-222222222222',
  captureCount: 10,
  success: true,
  errorMessage: null,
  latencyMs: 1200,
  createdAt: '2026-02-15T12:00:00.000Z',
}

const ctx = {} as never

describe('batchApiUsages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates usage records successfully', async () => {
    const usages = [
      BASE_USAGE,
      {
        ...BASE_USAGE,
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
        createdAt: '2026-02-15T13:00:00.000Z',
      },
    ]

    const createManyMock = vi.fn().mockResolvedValue({ count: 2 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiUsage: { createMany: createManyMock },
      })
    )

    const response = await handler(createEvent(usages), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.created).toBe(2)

    expect(createManyMock).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          userId: '11111111-1111-1111-1111-111111111111',
          service: 'gemini',
          operation: 'analyze',
          model: 'gemini-2.0-flash-exp',
          inputTokens: 1000,
          outputTokens: 500,
          totalTokens: 1500,
          costCents: 25,
          workflowId: '22222222-2222-4222-8222-222222222222',
          captureCount: 10,
          success: true,
          errorMessage: null,
          latencyMs: 1200,
          source: 'desktop',
          createdAt: new Date('2026-02-15T12:00:00.000Z'),
        }),
        expect.objectContaining({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
          createdAt: new Date('2026-02-15T13:00:00.000Z'),
        }),
      ]),
      skipDuplicates: true,
    })
  })

  it('skips duplicate IDs idempotently', async () => {
    const usages = [BASE_USAGE, { ...BASE_USAGE }] // Same ID twice

    const createManyMock = vi.fn().mockResolvedValue({ count: 1 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiUsage: { createMany: createManyMock },
      })
    )

    const response = await handler(createEvent(usages), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.created).toBe(1) // Only one record created

    expect(createManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true })
    )
  })

  it('handles usage records with null optional fields', async () => {
    const usages = [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
        service: 'gemini',
        operation: 'analyze',
        model: 'gemini-2.0-flash-exp',
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        costCents: 25,
        success: false,
        errorMessage: 'API timeout',
        createdAt: '2026-02-15T12:00:00.000Z',
      },
    ]

    const createManyMock = vi.fn().mockResolvedValue({ count: 1 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiUsage: { createMany: createManyMock },
      })
    )

    const response = await handler(createEvent(usages), ctx)

    expect(response.statusCode).toBe(200)
    expect(createManyMock).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          workflowId: null,
          captureCount: null,
          latencyMs: null,
          errorMessage: 'API timeout',
        }),
      ],
      skipDuplicates: true,
    })
  })

  it('rejects empty batch', async () => {
    await expect(handler(createEvent([]), ctx)).rejects.toThrow()
  })

  it('rejects batch with more than 100 records', async () => {
    const usages = Array.from({ length: 101 }, (_, i) => ({
      ...BASE_USAGE,
      id: `${i}`.padStart(36, '0'),
    }))

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects invalid datetime format', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        createdAt: 'invalid-date',
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects invalid UUID', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        id: 'not-a-uuid',
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects negative token counts', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        inputTokens: -100,
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects negative cost', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        costCents: -50,
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects service name longer than 50 characters', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        service: 'a'.repeat(51),
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects operation name longer than 50 characters', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        operation: 'a'.repeat(51),
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects model name longer than 100 characters', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        model: 'a'.repeat(101),
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects error message longer than 5000 characters', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        errorMessage: 'a'.repeat(5001),
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('handles concurrent batch uploads', async () => {
    const batch1 = [
      { ...BASE_USAGE, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' },
      { ...BASE_USAGE, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2' },
    ]
    const batch2 = [
      { ...BASE_USAGE, id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3' },
      { ...BASE_USAGE, id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4' },
    ]

    const createManyMock = vi.fn().mockResolvedValue({ count: 2 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiUsage: { createMany: createManyMock },
      })
    )

    const [response1, response2] = await Promise.all([
      handler(createEvent(batch1), ctx),
      handler(createEvent(batch2), ctx),
    ])

    expect(response1.statusCode).toBe(200)
    expect(response2.statusCode).toBe(200)
    expect(createManyMock).toHaveBeenCalledTimes(2)
  })

  it('handles database error gracefully', async () => {
    const usages = [BASE_USAGE]

    mocks.withDbMock.mockRejectedValue(new Error('Database connection failed'))

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow(
      'Database connection failed'
    )
  })

  it('converts optional fields to null when undefined', async () => {
    const usages = [
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
        service: 'gemini',
        operation: 'analyze',
        model: 'gemini-2.0-flash-exp',
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        costCents: 25,
        success: true,
        createdAt: '2026-02-15T12:00:00.000Z',
      },
    ]

    const createManyMock = vi.fn().mockResolvedValue({ count: 1 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiUsage: { createMany: createManyMock },
      })
    )

    await handler(createEvent(usages), ctx)

    expect(createManyMock).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          workflowId: null,
          captureCount: null,
          errorMessage: null,
          latencyMs: null,
        }),
      ],
      skipDuplicates: true,
    })
  })

  it('rejects invalid workflow ID UUID', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        workflowId: 'not-a-uuid',
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects negative capture count', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        captureCount: -5,
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('rejects negative latency', async () => {
    const usages = [
      {
        ...BASE_USAGE,
        latencyMs: -100,
      },
    ]

    await expect(handler(createEvent(usages), ctx)).rejects.toThrow()
  })

  it('accepts exactly 100 records', async () => {
    const usages = Array.from({ length: 100 }, (_, i) => ({
      ...BASE_USAGE,
      id: `${i}`.padStart(8, '0') + '-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    }))

    const createManyMock = vi.fn().mockResolvedValue({ count: 100 })
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        apiUsage: { createMany: createManyMock },
      })
    )

    const response = await handler(createEvent(usages), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.created).toBe(100)
  })
})
