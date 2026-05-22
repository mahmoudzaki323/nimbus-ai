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

vi.mock('../../lib/errors.js', () => ({
  NotFoundError: class NotFoundError extends Error {
    statusCode = 404
    constructor(resource: string) {
      super(`${resource} not found`)
    }
  },
}))

import { handler } from './get-one.js'

function createEvent(taskId?: string): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    pathParameters: taskId ? { taskId } : {},
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

const mockTask = {
  id: 'task-1',
  userId: 'user-1',
  name: 'Deploy to Production',
  description: 'Deploy the app to production servers',
  confidence: 0.92,
  occurrenceCount: 5,
  userVerified: true,
  firstSeenAt: new Date('2026-02-01'),
  lastSeenAt: new Date('2026-02-08'),
  taskPlatforms: [
    {
      platform: {
        id: 'plat-1',
        name: 'GitHub',
        type: 'website',
        identifiers: { domains: ['github.com'] },
        knowledge: 'GitHub is used for code hosting',
      },
    },
  ],
  executions: [
    {
      id: 'exec-1',
      startedAt: new Date('2026-02-08T10:00:00Z'),
      context: { specificGoal: 'Deploy v2.1', outcome: 'Deployed successfully' },
      workflow: { id: 'wf-1', name: 'Morning deploy', startedAt: new Date('2026-02-08T09:00:00Z') },
      steps: [
        {
          id: 'step-1',
          position: 1,
          description: 'Open terminal and run deploy script',
          capture: { screenshotUrl: 'https://s3.example.com/shot1.webp' },
        },
        {
          id: 'step-2',
          position: 2,
          description: 'Verify deployment in browser',
          capture: { screenshotUrl: null },
        },
      ],
    },
  ],
}

describe('getOneTaskHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns full task detail with executions and steps', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: { findUnique: vi.fn().mockResolvedValue(mockTask) },
      })
    )

    const response = await handler(createEvent('task-1'), ctx)
    expect(response.statusCode).toBe(200)

    const parsed = JSON.parse(response.body)
    const { task, executions } = parsed.data

    // Task fields
    expect(task.id).toBe('task-1')
    expect(task.name).toBe('Deploy to Production')
    expect(task.confidence).toBe(0.92)
    expect(task.occurrence_count).toBe(5)
    expect(task.user_verified).toBe(true)
    expect(task.first_seen_at).toBe('2026-02-01T00:00:00.000Z')
    expect(task.last_seen_at).toBe('2026-02-08T00:00:00.000Z')

    // Platforms
    expect(task.platforms).toHaveLength(1)
    expect(task.platforms[0].name).toBe('GitHub')
    expect(task.platforms[0].type).toBe('website')
    expect(task.platforms[0].knowledge).toBe('GitHub is used for code hosting')

    // Executions
    expect(executions).toHaveLength(1)
    expect(executions[0].workflow_id).toBe('wf-1')
    expect(executions[0].workflow_name).toBe('Morning deploy')
    expect(executions[0].context.specificGoal).toBe('Deploy v2.1')

    // Steps
    expect(executions[0].steps).toHaveLength(2)
    expect(executions[0].steps[0].description).toBe('Open terminal and run deploy script')
    expect(executions[0].steps[0].screenshot_url).toBe('https://s3.example.com/shot1.webp')
    expect(executions[0].steps[1].screenshot_url).toBeNull()
  })

  it('returns 404 when task does not exist', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    )

    const response = await handler(createEvent('nonexistent'), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 404 when task belongs to different user', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            ...mockTask,
            userId: 'other-user',
          }),
        },
      })
    )

    const response = await handler(createEvent('task-1'), ctx)
    expect(response.statusCode).toBe(404)
  })

  it('returns 400 when taskId is missing', async () => {
    const event = createEvent()
    ;(event as unknown as { pathParameters: Record<string, string> }).pathParameters = {}

    const response = await handler(event, ctx)
    expect(response.statusCode).toBe(400)
  })

  it('handles execution with null context', async () => {
    const taskWithNullContext = {
      ...mockTask,
      executions: [
        {
          ...mockTask.executions[0],
          context: null,
        },
      ],
    }

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: { findUnique: vi.fn().mockResolvedValue(taskWithNullContext) },
      })
    )

    const response = await handler(createEvent('task-1'), ctx)
    expect(response.statusCode).toBe(200)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.executions[0].context).toBeNull()
  })

  it('handles database error gracefully', async () => {
    mocks.withDbMock.mockRejectedValue(new Error('DB error'))

    const response = await handler(createEvent('task-1'), ctx)
    expect(response.statusCode).toBe(500)
  })

  it('returns task with no platforms and no executions', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({
        task: {
          findUnique: vi.fn().mockResolvedValue({
            ...mockTask,
            taskPlatforms: [],
            executions: [],
          }),
        },
      })
    )

    const response = await handler(createEvent('task-1'), ctx)
    expect(response.statusCode).toBe(200)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.task.platforms).toEqual([])
    expect(parsed.data.executions).toEqual([])
  })

  it('handles execution context with only specificGoal', async () => {
    const task = {
      ...mockTask,
      executions: [{
        ...mockTask.executions[0],
        context: { specificGoal: 'Deploy v2.1' },
      }],
    }

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findUnique: vi.fn().mockResolvedValue(task) } })
    )

    const response = await handler(createEvent('task-1'), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.executions[0].context).toEqual({ specificGoal: 'Deploy v2.1' })
    expect(parsed.data.executions[0].context.outcome).toBeUndefined()
  })

  it('handles step with no capture', async () => {
    const task = {
      ...mockTask,
      executions: [{
        ...mockTask.executions[0],
        steps: [
          {
            id: 'step-1',
            position: 1,
            description: 'A step without capture',
            capture: null,
          },
        ],
      }],
    }

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findUnique: vi.fn().mockResolvedValue(task) } })
    )

    const response = await handler(createEvent('task-1'), ctx)
    expect(response.statusCode).toBe(200)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.executions[0].steps[0].screenshot_url).toBeNull()
  })

  it('returns 400 when pathParameters is null', async () => {
    const event = createEvent()
    ;(event as unknown as { pathParameters: null }).pathParameters = null

    const response = await handler(event, ctx)
    expect(response.statusCode).toBe(400)
  })

  it('handles execution with inputs array in context', async () => {
    const task = {
      ...mockTask,
      executions: [{
        ...mockTask.executions[0],
        context: { specificGoal: 'Deploy', inputs: ['param1', 'param2'], outcome: 'Done' },
      }],
    }

    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ task: { findUnique: vi.fn().mockResolvedValue(task) } })
    )

    const response = await handler(createEvent('task-1'), ctx)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.executions[0].context.inputs).toEqual(['param1', 'param2'])
    expect(parsed.data.executions[0].context.specificGoal).toBe('Deploy')
    expect(parsed.data.executions[0].context.outcome).toBe('Done')
  })
})
