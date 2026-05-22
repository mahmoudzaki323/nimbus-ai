import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const createdMock = vi.fn((data: unknown) => ({
    statusCode: 201, headers: {},
    body: JSON.stringify({ data })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))

  return { withDbMock, createdMock, handleErrorMock }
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
  created: mocks.createdMock,
  handleError: mocks.handleErrorMock,
}))

import { handler } from './create.js'

const Q_ID = '11111111-1111-4111-8111-111111111111'
const WF_ID = '22222222-2222-4222-8222-222222222222'
const ANALYSIS_ID = '33333333-3333-4333-8333-333333333333'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('createQuestion', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a new question and returns 201', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: Q_ID }),
        },
      })
    )

    const response = await handler(
      createEvent({
        id: Q_ID, workflowId: WF_ID, analysisId: ANALYSIS_ID,
        questionText: 'What are you doing?',
        suggestedAnswers: ['Debugging', 'Refactoring'],
        status: 'pending',
        expiresAt: '2026-02-09T10:00:00.000Z',
      }),
      ctx
    )
    expect(response.statusCode).toBe(201)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.id).toBe(Q_ID)
  })

  it('creates question without optional fields', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        question: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: Q_ID }),
        },
      })
    )

    const response = await handler(
      createEvent({
        id: Q_ID,
        questionText: 'Simple question',
        status: 'pending',
      }),
      ctx
    )
    expect(response.statusCode).toBe(201)
  })

  it('returns 400 for missing questionText', async () => {
    const response = await handler(
      createEvent({ id: Q_ID, status: 'pending' }),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for invalid status', async () => {
    const response = await handler(
      createEvent({ id: Q_ID, questionText: 'test', status: 'invalid' }),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: {}, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(
      createEvent({
        id: Q_ID, questionText: 'test', status: 'pending',
      }),
      ctx
    )
    expect(response.statusCode).toBe(500)
  })
})
