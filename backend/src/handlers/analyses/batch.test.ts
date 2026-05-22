import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown) => ({
    statusCode: 200, headers: {},
    body: JSON.stringify({ data })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))
  const ensureIndicesMock = vi.fn().mockResolvedValue(undefined)
  const indexAnalysesBatchMock = vi.fn().mockResolvedValue(undefined)

  return { withDbMock, successMock, handleErrorMock, ensureIndicesMock, indexAnalysesBatchMock }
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

vi.mock('../../lib/opensearch.js', () => ({
  ensureIndices: mocks.ensureIndicesMock,
  indexAnalysesBatch: mocks.indexAnalysesBatchMock,
}))

import { handler } from './batch.js'

const WF_ID = '11111111-1111-4111-8111-111111111111'
const CAPTURE_ID = '22222222-2222-4222-8222-222222222222'
const ANALYSIS_ID = '33333333-3333-4333-8333-333333333333'

function createEvent(analyses: Array<Record<string, unknown>>): AuthenticatedEvent {
  return {
    body: JSON.stringify({ analyses }),
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

const BASE_ANALYSIS = {
  id: ANALYSIS_ID,
  workflowId: WF_ID,
  captureId: CAPTURE_ID,
  position: 1,
  rawResponse: '{"understanding":"test"}',
  understanding: 'User is testing',
  confidence: 0.85,
  understandingChanged: true,
  inputContext: { captureIds: [CAPTURE_ID], totalCaptures: 1 },
  latencyMs: 2300,
  tokensUsed: { input: 1200, output: 400, total: 1600 },
  createdAt: '2026-02-08T10:05:00.000Z',
}

describe('batchAnalyses', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates analyses and returns count', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findMany: vi.fn().mockResolvedValue([{ id: WF_ID, userId: 'user-1' }]),
        },
        analysis: {
          createMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      })
    )

    const response = await handler(createEvent([BASE_ANALYSIS]), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.created).toBe(1)
  })

  it('returns 403 when workflow belongs to different user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findMany: vi.fn().mockResolvedValue([{ id: WF_ID, userId: 'other-user' }]),
        },
      })
    )

    const response = await handler(createEvent([BASE_ANALYSIS]), ctx)
    expect(response.statusCode).toBe(403)
  })

  it('returns 400 for empty analyses array', async () => {
    const response = await handler(createEvent([]), ctx)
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

    const response = await handler(createEvent([BASE_ANALYSIS]), ctx)
    expect(response.statusCode).toBe(500)
  })
})
