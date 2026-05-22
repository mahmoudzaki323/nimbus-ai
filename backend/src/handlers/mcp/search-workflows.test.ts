import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const successMock = vi.fn((data: unknown, statusCode = 200) => ({
    statusCode,
    headers: {},
    body: JSON.stringify({ data })
  }))
  const handleErrorMock = vi.fn((error: unknown) => {
    throw error
  })
  const enforceRateLimitMock = vi.fn(async () => ({ limit: 100, remaining: 99, reset: 0 }))
  const getRateLimitHeadersMock = vi.fn(() => ({ 'X-RateLimit-Remaining': '99' }))
  const trackMCPUsageMock = vi.fn()

  return {
    withDbMock,
    successMock,
    handleErrorMock,
    enforceRateLimitMock,
    getRateLimitHeadersMock,
    trackMCPUsageMock
  }
})

vi.mock('../../lib/index.js', () => ({
  withDualAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  handleError: mocks.handleErrorMock,
  success: mocks.successMock,
  withDb: mocks.withDbMock
}))

vi.mock('../../lib/rate-limit.js', () => ({
  enforceRateLimit: mocks.enforceRateLimitMock,
  getRateLimitHeaders: mocks.getRateLimitHeadersMock
}))

vi.mock('../../lib/mcp-usage.js', () => ({
  trackMCPUsage: mocks.trackMCPUsageMock
}))

import { searchWorkflowsHandler } from './search-workflows.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: {
      'x-api-key': 'test-key'
    },
    auth: {
      userId: 'user-1',
      apiKeyId: 'key-1',
      scopes: []
    }
  } as unknown as AuthenticatedEvent
}

describe('searchWorkflowsHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns recent workflows for generic workflow queries when text match candidates are empty', async () => {
    const prisma = {
      workflow: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ id: 'wf-recent' }]) // fallback recent IDs
          .mockResolvedValueOnce([
            {
              id: 'wf-recent',
              summary: 'Recent workflow',
              status: 'completed',
              startedAt: new Date('2026-02-08T10:00:00.000Z'),
              endedAt: new Date('2026-02-08T10:05:00.000Z'),
              captureCount: 20,
              analysisCount: 4,
              taskExecutions: []
            }
          ])
      },
      taskExecution: {
        findMany: vi.fn().mockResolvedValueOnce([])
      }
    }

    mocks.withDbMock.mockImplementation(async (operation: (input: typeof prisma) => unknown) => operation(prisma))

    const response = await searchWorkflowsHandler(
      createEvent({ query: 'tell me about my workflows', limit: 5 }),
      { awsRequestId: 'req-1' } as never
    )

    const parsed = JSON.parse(response.body)
    expect(response.statusCode).toBe(200)
    expect(parsed.data.workflows).toHaveLength(1)
    expect(parsed.data.workflows[0].id).toBe('wf-recent')
    expect(prisma.workflow.findMany).toHaveBeenCalledTimes(2)
    expect(prisma.taskExecution.findMany).toHaveBeenCalledTimes(0)
  })

  it('deduplicates and preserves candidate ordering across summary and task-execution matches', async () => {
    const prisma = {
      workflow: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ id: 'wf-1' }, { id: 'wf-2' }]) // summary candidates
          .mockResolvedValueOnce([
            {
              id: 'wf-3',
              summary: 'Three',
              status: 'processing',
              startedAt: new Date('2026-02-08T10:03:00.000Z'),
              endedAt: null,
              captureCount: 8,
              analysisCount: 2,
              taskExecutions: []
            },
            {
              id: 'wf-2',
              summary: 'Two',
              status: 'completed',
              startedAt: new Date('2026-02-08T10:02:00.000Z'),
              endedAt: new Date('2026-02-08T10:06:00.000Z'),
              captureCount: 12,
              analysisCount: 3,
              taskExecutions: [
                { task: { id: 'task-1', name: 'Deploy' } },
                { task: { id: 'task-1', name: 'Deploy' } }
              ]
            },
            {
              id: 'wf-1',
              summary: 'One',
              status: 'recording',
              startedAt: new Date('2026-02-08T10:01:00.000Z'),
              endedAt: null,
              captureCount: 5,
              analysisCount: 1,
              taskExecutions: [{ task: { id: 'task-2', name: 'Review' } }]
            }
          ]) // hydrated workflow rows (intentionally unsorted)
      },
      taskExecution: {
        findMany: vi.fn().mockResolvedValueOnce([
          { workflowId: 'wf-2' },
          { workflowId: 'wf-3' }
        ])
      }
    }

    mocks.withDbMock.mockImplementation(async (operation: (input: typeof prisma) => unknown) => operation(prisma))

    const response = await searchWorkflowsHandler(
      createEvent({ query: 'deploy', limit: 5 }),
      { awsRequestId: 'req-2' } as never
    )

    const parsed = JSON.parse(response.body)
    const workflowIds = parsed.data.workflows.map((workflow: { id: string }) => workflow.id)
    expect(workflowIds).toEqual(['wf-1', 'wf-2', 'wf-3'])
    expect(parsed.data.workflows[1].top_tasks).toEqual([{ id: 'task-1', name: 'Deploy' }])
  })
})
