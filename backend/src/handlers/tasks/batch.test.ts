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
  const generateEmbeddingsMock = vi.fn().mockResolvedValue([])
  const buildTaskEmbeddingTextMock = vi.fn(() => 'text')
  const buildPlatformEmbeddingTextMock = vi.fn(() => 'text')
  const storeTaskEmbeddingsMock = vi.fn().mockResolvedValue(undefined)
  const storePlatformEmbeddingsMock = vi.fn().mockResolvedValue(undefined)

  return {
    withDbMock, successMock, handleErrorMock,
    generateEmbeddingsMock, buildTaskEmbeddingTextMock, buildPlatformEmbeddingTextMock,
    storeTaskEmbeddingsMock, storePlatformEmbeddingsMock,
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

vi.mock('../../lib/embeddings.js', () => ({
  generateEmbeddings: mocks.generateEmbeddingsMock,
  buildTaskEmbeddingText: mocks.buildTaskEmbeddingTextMock,
  buildPlatformEmbeddingText: mocks.buildPlatformEmbeddingTextMock,
}))

vi.mock('../../lib/vector-search.js', () => ({
  storeTaskEmbeddings: mocks.storeTaskEmbeddingsMock,
  storePlatformEmbeddings: mocks.storePlatformEmbeddingsMock,
}))

import { handler } from './batch.js'

const WF_ID = '11111111-1111-4111-8111-111111111111'
const TASK_ID = '22222222-2222-4222-8222-222222222222'
const PLATFORM_ID = '33333333-3333-4333-8333-333333333333'
const EXEC_ID = '44444444-4444-4444-8444-444444444444'
const STEP_ID = '55555555-5555-4555-8555-555555555555'
const CAPTURE_ID = '66666666-6666-4666-8666-666666666666'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

const VALID_PAYLOAD = {
  tasks: [{
    id: TASK_ID, name: 'Deploy', description: 'Deploy to prod',
    confidence: 0.9, occurrenceCount: 1,
    firstSeenAt: '2026-02-08T10:00:00.000Z', lastSeenAt: '2026-02-08T10:30:00.000Z',
  }],
  taskExecutions: [{
    id: EXEC_ID, taskId: TASK_ID, workflowId: WF_ID,
    startPosition: 0, endPosition: 10,
    startedAt: '2026-02-08T10:00:00.000Z', endedAt: '2026-02-08T10:15:00.000Z',
    context: { specificGoal: 'Deploy v2' },
  }],
  steps: [{
    id: STEP_ID, taskExecutionId: EXEC_ID, captureId: CAPTURE_ID,
    position: 1, description: 'Click deploy button',
  }],
  platforms: [{
    id: PLATFORM_ID, name: 'GitHub', type: 'website' as const,
    identifiers: { domains: ['github.com'] },
    knowledge: 'Code hosting platform',
    firstSeenAt: '2026-02-08T10:00:00.000Z', lastSeenAt: '2026-02-08T10:30:00.000Z',
    workflowCount: 1,
  }],
  taskPlatforms: [{ taskId: TASK_ID, platformId: PLATFORM_ID }],
  executionPlatforms: [{ taskExecutionId: EXEC_ID, platformId: PLATFORM_ID }],
}

describe('batchSessionResults', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates tasks, platforms, executions, and steps', async () => {
    const upsertMock = vi.fn().mockResolvedValue({})
    const createManyMock = vi.fn().mockResolvedValue({ count: 1 })
    const stepCreateMock = vi.fn().mockResolvedValue({})

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findMany: vi.fn().mockResolvedValue([{ id: WF_ID, userId: 'user-1' }]),
        },
        $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
          fn({
            platform: { upsert: upsertMock },
            task: { upsert: upsertMock },
            taskExecution: { createMany: createManyMock },
            taskPlatform: { createMany: createManyMock },
            taskExecutionPlatform: { createMany: createManyMock },
          })
        ),
        step: { create: stepCreateMock },
      })
    )

    const response = await handler(createEvent(VALID_PAYLOAD), ctx)
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.success).toBe(true)
  })

  it('returns 403 when workflow belongs to different user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: {
          findMany: vi.fn().mockResolvedValue([{ id: WF_ID, userId: 'other-user' }]),
        },
      })
    )

    const response = await handler(createEvent(VALID_PAYLOAD), ctx)
    expect(response.statusCode).toBe(403)
  })

  it('accepts empty arrays for optional fields', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        workflow: { findMany: vi.fn().mockResolvedValue([]) },
        $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
          fn({
            platform: { upsert: vi.fn() },
            task: { upsert: vi.fn() },
            taskExecution: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
            taskPlatform: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
            taskExecutionPlatform: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
          })
        ),
        step: { create: vi.fn() },
      })
    )

    const response = await handler(
      createEvent({
        tasks: [], taskExecutions: [], steps: [],
        platforms: [], taskPlatforms: [], executionPlatforms: [],
      }),
      ctx
    )
    expect(response.statusCode).toBe(200)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: {}, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })
})
