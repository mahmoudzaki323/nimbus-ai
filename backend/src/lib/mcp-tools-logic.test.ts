import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  withDbMock: vi.fn(),
  searchTasksMock: vi.fn(),
  searchPlatformsMock: vi.fn(),
}))

vi.mock('./db.js', () => ({
  withDb: mocks.withDbMock,
}))

vi.mock('./search.js', () => ({
  searchTasks: mocks.searchTasksMock,
  searchPlatforms: mocks.searchPlatformsMock,
}))

import {
  executeSearchTasks,
  executeGetTask,
  executeSearchWorkflows,
  executeGetWorkflow,
  executeSearchPlatforms,
  executeAskUser,
  executeAddTaskNote,
  executeGetQuestionStatus,
} from './mcp-tools-logic.js'
import { BadRequestError, ConflictError, NotFoundError } from './errors.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function setupWithDb(prismaModels: Record<string, unknown>) {
  mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
    op(prismaModels)
  )
}

// ---------------------------------------------------------------------------
// SEARCH TASKS
// ---------------------------------------------------------------------------

describe('executeSearchTasks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('browses recent tasks when no query and no temporal filter', async () => {
    setupWithDb({
      task: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'task-1',
            name: 'Submit expense report',
            description: 'Submit a reimbursement',
            confidence: 0.9,
            occurrenceCount: 6,
            lastSeenAt: new Date('2026-03-14T08:00:00Z'),
            taskPlatforms: [{ platform: { id: 'p1', name: 'SAP Concur' } }],
          },
          {
            id: 'task-2',
            name: 'Update CRM',
            description: 'Update customer notes',
            confidence: 0.7,
            occurrenceCount: 2,
            lastSeenAt: new Date('2026-03-13T11:00:00Z'),
            taskPlatforms: [{ platform: { id: 'p2', name: 'Salesforce' } }],
          },
        ]),
      },
    })

    const result = await executeSearchTasks('user-1', {
      query: '',
      limit: 5,
    })

    expect(mocks.searchTasksMock).not.toHaveBeenCalled()
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks[0].id).toBe('task-1')
    expect(result.tasks[1].id).toBe('task-2')
    expect(result.total_matches).toBe(2)
  })

  it('browses recent tasks with platform filter without using search results first', async () => {
    const findManyMock = vi.fn().mockResolvedValue([
      {
        id: 'task-2',
        name: 'Update CRM',
        description: 'Update customer notes',
        confidence: 0.7,
        occurrenceCount: 2,
        lastSeenAt: new Date('2026-03-13T11:00:00Z'),
        taskPlatforms: [{ platform: { id: 'p2', name: 'Salesforce' } }],
      },
    ])

    setupWithDb({
      task: {
        findMany: findManyMock,
      },
    })

    const result = await executeSearchTasks('user-1', {
      query: '',
      platform_filter: 'sales',
      limit: 5,
    })

    expect(mocks.searchTasksMock).not.toHaveBeenCalled()
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          taskPlatforms: {
            some: {
              platform: {
                name: {
                  contains: 'sales',
                  mode: 'insensitive',
                },
              },
            },
          },
        }),
      })
    )
    expect(result.tasks).toHaveLength(1)
    expect(result.tasks[0].id).toBe('task-2')
  })

  it('calls searchTasks and fetches task details from prisma', async () => {
    mocks.searchTasksMock.mockResolvedValue([
      { id: 'task-1', score: 5 },
      { id: 'task-2', score: 3 },
    ])

    setupWithDb({
      task: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'task-1', name: 'Test', description: 'Run tests', confidence: 0.8,
            occurrenceCount: 5, lastSeenAt: new Date('2026-02-09'),
            taskPlatforms: [{ platform: { id: 'p2', name: 'VS Code' } }],
          },
          {
            id: 'task-2', name: 'Deploy', description: 'Deploy app', confidence: 0.9,
            occurrenceCount: 3, lastSeenAt: new Date('2026-02-08'),
            taskPlatforms: [{ platform: { id: 'p1', name: 'GitHub' } }],
          },
        ]),
      },
    })

    const result = await executeSearchTasks('user-1', {
      query: 'deploy',
      limit: 5,
    })

    expect(mocks.searchTasksMock).toHaveBeenCalledWith('user-1', 'deploy', 5, expect.any(Object))
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks[0].id).toBe('task-1')
    expect(result.tasks[0].name).toBe('Test')
    expect(result.tasks[0].platforms).toEqual(['VS Code'])
    expect(result.total_matches).toBe(2)
  })

  it('sorts results by score descending', async () => {
    mocks.searchTasksMock.mockResolvedValue([
      { id: 'task-a', score: 2 },
      { id: 'task-b', score: 8 },
      { id: 'task-c', score: 5 },
    ])

    setupWithDb({
      task: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'task-a', name: 'A', description: '', confidence: 0.5,
            occurrenceCount: 1, lastSeenAt: new Date(),
            taskPlatforms: [],
          },
          {
            id: 'task-b', name: 'B', description: '', confidence: 0.5,
            occurrenceCount: 1, lastSeenAt: new Date(),
            taskPlatforms: [],
          },
          {
            id: 'task-c', name: 'C', description: '', confidence: 0.5,
            occurrenceCount: 1, lastSeenAt: new Date(),
            taskPlatforms: [],
          },
        ]),
      },
    })

    const result = await executeSearchTasks('user-1', { query: 'test', limit: 10 })

    expect(result.tasks[0].id).toBe('task-b')
    expect(result.tasks[1].id).toBe('task-c')
    expect(result.tasks[2].id).toBe('task-a')
  })

  it('filters by platform_filter case-insensitively', async () => {
    mocks.searchTasksMock.mockResolvedValue([
      { id: 'task-1', score: 5 },
      { id: 'task-2', score: 3 },
    ])

    setupWithDb({
      task: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'task-1', name: 'Test', description: '', confidence: 0.8,
            occurrenceCount: 1, lastSeenAt: new Date(),
            taskPlatforms: [{ platform: { id: 'p1', name: 'GitHub' } }],
          },
        ]),
      },
    })

    const result = await executeSearchTasks('user-1', {
      query: 'test',
      platform_filter: 'github',
      limit: 5,
    })

    expect(mocks.searchTasksMock).toHaveBeenCalledWith('user-1', 'test', 25, expect.any(Object))
    expect(result.tasks).toHaveLength(1)
    expect(result.tasks[0].id).toBe('task-1')
    expect(result.total_matches).toBe(1)
  })

  it('returns empty when searchTasks returns empty array', async () => {
    mocks.searchTasksMock.mockResolvedValue([])

    const result = await executeSearchTasks('user-1', { query: 'nonexistent', limit: 5 })

    expect(result).toEqual({ tasks: [], total_matches: 0 })
    expect(mocks.withDbMock).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// GET TASK
// ---------------------------------------------------------------------------

describe('executeGetTask', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns task with platforms and formatted executions', async () => {
    setupWithDb({
      task: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'task-1', name: 'Deploy', description: 'Deploy app', confidence: 0.9,
          userId: 'user-1', occurrenceCount: 3,
          taskPlatforms: [
            { platform: { id: 'p1', name: 'GitHub', knowledge: 'Git hosting' } },
          ],
          executions: [
            {
              id: 'exec-1', startedAt: new Date('2026-02-10T10:00:00Z'),
              context: { specificGoal: 'Deploy v2', outcome: 'Success' },
              steps: [
                { position: 1, description: 'Run deploy', capture: { screenshotUrl: 'https://s3/img.png' } },
              ],
            },
          ],
        }),
      },
    })

    const result = await executeGetTask('user-1', { task_id: 'task-1', include_executions: 2 })

    expect(result.task.id).toBe('task-1')
    expect(result.task.name).toBe('Deploy')
    expect(result.task.platforms).toHaveLength(1)
    expect(result.task.platforms[0].name).toBe('GitHub')
    expect(result.task.platforms[0].knowledge).toBe('Git hosting')
    expect(result.recent_executions).toHaveLength(1)
    expect(result.recent_executions[0].id).toBe('exec-1')
    expect(result.recent_executions[0].performed_at).toBe('2026-02-10T10:00:00.000Z')
    expect(result.recent_executions[0].steps[0].screenshot_url).toBe('https://s3/img.png')
  })

  it('throws NotFoundError when task is null', async () => {
    setupWithDb({
      task: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    })

    await expect(
      executeGetTask('user-1', { task_id: 'nonexistent', include_executions: 2 })
    ).rejects.toThrow(NotFoundError)
  })

  it('throws NotFoundError when task userId does not match', async () => {
    setupWithDb({
      task: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'task-1', name: 'Deploy', description: 'Deploy app', confidence: 0.9,
          userId: 'other-user', occurrenceCount: 3,
          taskPlatforms: [],
          executions: [],
        }),
      },
    })

    await expect(
      executeGetTask('user-1', { task_id: 'task-1', include_executions: 2 })
    ).rejects.toThrow(NotFoundError)
  })

  it('formats execution context combining specificGoal and outcome', async () => {
    setupWithDb({
      task: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'task-1', name: 'Deploy', description: '', confidence: 0.9,
          userId: 'user-1', occurrenceCount: 1,
          taskPlatforms: [],
          executions: [
            {
              id: 'exec-1', startedAt: new Date('2026-02-10T10:00:00Z'),
              context: { specificGoal: 'Deploy v2', outcome: 'Succeeded' },
              steps: [],
            },
          ],
        }),
      },
    })

    const result = await executeGetTask('user-1', { task_id: 'task-1', include_executions: 2 })
    expect(result.recent_executions[0].context).toBe('Deploy v2. Succeeded')
  })

  it('handles empty/non-object execution context', async () => {
    setupWithDb({
      task: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'task-1', name: 'Deploy', description: '', confidence: 0.9,
          userId: 'user-1', occurrenceCount: 1,
          taskPlatforms: [],
          executions: [
            {
              id: 'exec-1', startedAt: new Date('2026-02-10T10:00:00Z'),
              context: null,
              steps: [],
            },
            {
              id: 'exec-2', startedAt: new Date('2026-02-11T10:00:00Z'),
              context: 'just a string',
              steps: [],
            },
          ],
        }),
      },
    })

    const result = await executeGetTask('user-1', { task_id: 'task-1', include_executions: 2 })
    expect(result.recent_executions[0].context).toBe('')
    expect(result.recent_executions[1].context).toBe('')
  })

  it('handles include_executions parameter', async () => {
    const findUniqueMock = vi.fn().mockResolvedValue({
      id: 'task-1', name: 'Deploy', description: '', confidence: 0.9,
      userId: 'user-1', occurrenceCount: 1,
      taskPlatforms: [],
      executions: [],
    })

    setupWithDb({
      task: { findUnique: findUniqueMock },
    })

    await executeGetTask('user-1', { task_id: 'task-1', include_executions: 3 })

    expect(findUniqueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          executions: expect.objectContaining({ take: 3 }),
        }),
      })
    )
  })
})

// ---------------------------------------------------------------------------
// SEARCH WORKFLOWS
// ---------------------------------------------------------------------------

describe('executeSearchWorkflows', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('searches workflow summaries by ILIKE query', async () => {
    const findManyWorkflow = vi.fn()
    const findManyTaskExecution = vi.fn()

    // First call: summary ILIKE search
    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-1' }])
    // Second call: task execution search
    findManyTaskExecution.mockResolvedValueOnce([])
    // Third call: fetch full workflow data
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-1', userId: 'user-1', summary: 'Deployed the application',
        status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
        endedAt: new Date('2026-02-10T11:00:00Z'), captureCount: 10,
        analysisCount: 3,
        taskExecutions: [
          { task: { id: 't1', name: 'Deploy' }, startedAt: new Date(), startPosition: 1 },
        ],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
      taskExecution: { findMany: findManyTaskExecution },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: 'deploy',
      limit: 5,
    })

    expect(result.workflows).toHaveLength(1)
    expect(result.workflows[0].id).toBe('wf-1')
    expect(result.workflows[0].name).toBe('Deployed the application')
    expect(result.workflows[0].top_tasks).toEqual([{ id: 't1', name: 'Deploy' }])
  })

  it('falls back to recent workflows for generic queries', async () => {
    const findManyWorkflow = vi.fn()

    // For generic query ("workflows"), skips ILIKE, goes straight to recent fallback
    // First call: recent workflows fallback
    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-recent' }])
    // Second call: fetch full workflow data
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-recent', userId: 'user-1', summary: 'Recent work',
        status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
        endedAt: new Date('2026-02-10T11:00:00Z'), captureCount: 5,
        analysisCount: 2,
        taskExecutions: [],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: 'workflows',
      limit: 5,
    })

    expect(result.workflows).toHaveLength(1)
    expect(result.workflows[0].id).toBe('wf-recent')
  })

  it('falls back to recent when query empty but temporal filter exists', async () => {
    const findManyWorkflow = vi.fn()

    // Empty query with temporal filter -> skip ILIKE -> falls back to recent
    // First call: recent workflows fallback
    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-1' }])
    // Second call: fetch full workflow data
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-1', userId: 'user-1', summary: 'Work session',
        status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
        endedAt: null, captureCount: 3, analysisCount: 1,
        taskExecutions: [],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: '',
      limit: 5,
      last_days: 7,
    })

    expect(result.workflows).toHaveLength(1)
    expect(result.workflows[0].id).toBe('wf-1')
  })

  it('deduplicates workflow IDs from summary and task searches', async () => {
    const findManyWorkflow = vi.fn()
    const findManyTaskExecution = vi.fn()

    // Summary search returns wf-1
    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-1' }])
    // Task execution search returns wf-1 AND wf-2
    findManyTaskExecution.mockResolvedValueOnce([
      { workflowId: 'wf-1' },
      { workflowId: 'wf-2' },
    ])
    // Fetch full workflow data for both (deduplicated)
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-1', userId: 'user-1', summary: 'Deploy work',
        status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
        endedAt: null, captureCount: 5, analysisCount: 1,
        taskExecutions: [],
      },
      {
        id: 'wf-2', userId: 'user-1', summary: 'More deploy',
        status: 'completed', startedAt: new Date('2026-02-09T10:00:00Z'),
        endedAt: null, captureCount: 3, analysisCount: 1,
        taskExecutions: [],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
      taskExecution: { findMany: findManyTaskExecution },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: 'deploy',
      limit: 5,
    })

    expect(result.workflows).toHaveLength(2)
    // wf-1 appears first (from summary search, earlier in the ordered list)
    expect(result.workflows[0].id).toBe('wf-1')
    expect(result.workflows[1].id).toBe('wf-2')
  })

  it('builds workflow name from summary, truncating at 80 chars', async () => {
    const longSummary = 'A'.repeat(100)
    const findManyWorkflow = vi.fn()

    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-1' }])
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-1', userId: 'user-1', summary: longSummary,
        status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
        endedAt: null, captureCount: 5, analysisCount: 1,
        taskExecutions: [],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: 'workflows',
      limit: 5,
    })

    expect(result.workflows[0].name.length).toBe(80)
    expect(result.workflows[0].name.endsWith('...')).toBe(true)
  })

  it('falls back to "Workflow {date}" when summary is empty', async () => {
    const findManyWorkflow = vi.fn()
    const startedAt = new Date('2026-02-10T10:00:00Z')

    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-1' }])
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-1', userId: 'user-1', summary: '',
        status: 'completed', startedAt,
        endedAt: null, captureCount: 5, analysisCount: 1,
        taskExecutions: [],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: 'workflows',
      limit: 5,
    })

    expect(result.workflows[0].name).toBe(`Workflow ${startedAt.toISOString()}`)
  })

  it('returns top_tasks deduplicated per workflow', async () => {
    const findManyWorkflow = vi.fn()

    findManyWorkflow.mockResolvedValueOnce([{ id: 'wf-1' }])
    findManyWorkflow.mockResolvedValueOnce([
      {
        id: 'wf-1', userId: 'user-1', summary: 'Work',
        status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
        endedAt: null, captureCount: 5, analysisCount: 1,
        taskExecutions: [
          { task: { id: 't1', name: 'Deploy' }, startedAt: new Date(), startPosition: 1 },
          { task: { id: 't1', name: 'Deploy' }, startedAt: new Date(), startPosition: 2 },
          { task: { id: 't2', name: 'Test' }, startedAt: new Date(), startPosition: 3 },
        ],
      },
    ])

    setupWithDb({
      workflow: { findMany: findManyWorkflow },
    })

    const result = await executeSearchWorkflows('user-1', {
      query: 'workflows',
      limit: 5,
    })

    // t1 appears twice but should be deduplicated
    expect(result.workflows[0].top_tasks).toHaveLength(2)
    expect(result.workflows[0].top_tasks[0].id).toBe('t1')
    expect(result.workflows[0].top_tasks[1].id).toBe('t2')
  })
})

// ---------------------------------------------------------------------------
// GET WORKFLOW
// ---------------------------------------------------------------------------

describe('executeGetWorkflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns workflow with deduplicated task list', async () => {
    setupWithDb({
      workflow: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'wf-1', userId: 'user-1', summary: 'Deployed the application',
          status: 'completed', startedAt: new Date('2026-02-10T10:00:00Z'),
          endedAt: new Date('2026-02-10T11:00:00Z'), captureCount: 10,
          analysisCount: 3,
          taskExecutions: [
            { task: { id: 't1', name: 'Deploy', description: 'Deploy app' }, startedAt: new Date(), startPosition: 1 },
            { task: { id: 't1', name: 'Deploy', description: 'Deploy app' }, startedAt: new Date(), startPosition: 2 },
            { task: { id: 't2', name: 'Test', description: 'Run tests' }, startedAt: new Date(), startPosition: 3 },
          ],
        }),
      },
    })

    const result = await executeGetWorkflow('user-1', { workflow_id: 'wf-1' })

    expect(result.workflow.id).toBe('wf-1')
    expect(result.workflow.name).toBe('Deployed the application')
    expect(result.workflow.status).toBe('completed')
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks[0]).toEqual({ id: 't1', name: 'Deploy', description: 'Deploy app' })
    expect(result.tasks[1]).toEqual({ id: 't2', name: 'Test', description: 'Run tests' })
  })

  it('throws NotFoundError when workflow is null', async () => {
    setupWithDb({
      workflow: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    })

    await expect(
      executeGetWorkflow('user-1', { workflow_id: 'nonexistent' })
    ).rejects.toThrow(NotFoundError)
  })

  it('throws NotFoundError when workflow userId does not match', async () => {
    setupWithDb({
      workflow: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'wf-1', userId: 'other-user', summary: 'Work',
          status: 'completed', startedAt: new Date(), endedAt: null,
          captureCount: 5, analysisCount: 1,
          taskExecutions: [],
        }),
      },
    })

    await expect(
      executeGetWorkflow('user-1', { workflow_id: 'wf-1' })
    ).rejects.toThrow(NotFoundError)
  })
})

// ---------------------------------------------------------------------------
// SEARCH PLATFORMS
// ---------------------------------------------------------------------------

describe('executeSearchPlatforms', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns empty when no query and no temporal filter', async () => {
    const result = await executeSearchPlatforms('user-1', {
      query: '',
      limit: 5,
    })

    expect(result).toEqual({ platforms: [], total_matches: 0 })
    expect(mocks.searchPlatformsMock).not.toHaveBeenCalled()
  })

  it('returns platforms sorted by search score', async () => {
    mocks.searchPlatformsMock.mockResolvedValue([
      { id: 'p1', score: 3 },
      { id: 'p2', score: 7 },
    ])

    setupWithDb({
      platform: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p1', name: 'GitHub', type: 'web', knowledge: 'Git hosting',
            identifiers: { bundleIds: [], domains: ['github.com'] },
            workflowCount: 5, firstSeenAt: new Date('2026-01-01'), lastSeenAt: new Date('2026-02-10'),
            taskPlatforms: [],
          },
          {
            id: 'p2', name: 'VS Code', type: 'desktop', knowledge: 'Code editor',
            identifiers: { bundleIds: ['com.microsoft.vscode'], domains: [] },
            workflowCount: 10, firstSeenAt: new Date('2026-01-01'), lastSeenAt: new Date('2026-02-10'),
            taskPlatforms: [],
          },
        ]),
      },
    })

    const result = await executeSearchPlatforms('user-1', { query: 'code', limit: 5 })

    // p2 has higher score (7) so it should come first
    expect(result.platforms[0].id).toBe('p2')
    expect(result.platforms[1].id).toBe('p1')
    expect(result.total_matches).toBe(2)
  })

  it('maps platform identifiers with fallback to empty arrays', async () => {
    mocks.searchPlatformsMock.mockResolvedValue([
      { id: 'p1', score: 5 },
      { id: 'p2', score: 4 },
    ])

    setupWithDb({
      platform: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p1', name: 'GitHub', type: 'web', knowledge: '',
            identifiers: null,
            workflowCount: 5, firstSeenAt: new Date('2026-01-01'), lastSeenAt: new Date('2026-02-10'),
            taskPlatforms: [],
          },
          {
            id: 'p2', name: 'Slack', type: 'desktop', knowledge: '',
            identifiers: { bundleIds: ['com.slack'], domains: ['slack.com'] },
            workflowCount: 3, firstSeenAt: new Date('2026-01-01'), lastSeenAt: new Date('2026-02-10'),
            taskPlatforms: [],
          },
        ]),
      },
    })

    const result = await executeSearchPlatforms('user-1', { query: 'tools', limit: 5 })

    // p1 has null identifiers, should get empty arrays
    expect(result.platforms.find((p) => p.id === 'p1')!.identifiers).toEqual({
      bundleIds: [],
      domains: [],
    })
    // p2 has valid identifiers
    expect(result.platforms.find((p) => p.id === 'p2')!.identifiers).toEqual({
      bundleIds: ['com.slack'],
      domains: ['slack.com'],
    })
  })

  it('includes related tasks sorted by occurrence_count', async () => {
    mocks.searchPlatformsMock.mockResolvedValue([{ id: 'p1', score: 5 }])

    setupWithDb({
      platform: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p1', name: 'GitHub', type: 'web', knowledge: 'Git hosting',
            identifiers: {},
            workflowCount: 5, firstSeenAt: new Date('2026-01-01'), lastSeenAt: new Date('2026-02-10'),
            taskPlatforms: [
              { task: { id: 't1', name: 'Deploy', occurrenceCount: 2 } },
              { task: { id: 't2', name: 'Review PR', occurrenceCount: 10 } },
              { task: { id: 't3', name: 'Create Issue', occurrenceCount: 5 } },
            ],
          },
        ]),
      },
    })

    const result = await executeSearchPlatforms('user-1', { query: 'github', limit: 5 })

    const relatedTasks = result.platforms[0].related_tasks
    expect(relatedTasks).toHaveLength(3)
    // Sorted by occurrence_count descending
    expect(relatedTasks[0].name).toBe('Review PR')
    expect(relatedTasks[0].occurrence_count).toBe(10)
    expect(relatedTasks[1].name).toBe('Create Issue')
    expect(relatedTasks[2].name).toBe('Deploy')
  })
})

// ---------------------------------------------------------------------------
// ASK USER
// ---------------------------------------------------------------------------

describe('executeAskUser', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates question with formatted text and 24h expiry', async () => {
    const createMock = vi.fn().mockResolvedValue({ id: 'q-1' })
    const countMock = vi.fn().mockResolvedValue(0)

    setupWithDb({
      question: {
        count: countMock,
        create: createMock,
      },
    })

    const result = await executeAskUser('user-1', {
      question: 'How do you deploy?',
      suggested_answers: ['CI/CD', 'Manual'],
    })

    expect(result).toEqual({ question_id: 'q-1', status: 'queued' })
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          questionText: 'How do you deploy?',
          suggestedAnswers: ['CI/CD', 'Manual'],
          status: 'pending',
        }),
      })
    )

    // Verify 24h expiry
    const callData = createMock.mock.calls[0][0].data
    const diff = callData.expiresAt.getTime() - callData.createdAt.getTime()
    expect(diff).toBe(24 * 60 * 60 * 1000)
  })

  it('expires oldest pending when count >= 10', async () => {
    const createMock = vi.fn().mockResolvedValue({ id: 'q-new' })
    const countMock = vi.fn().mockResolvedValue(10)
    const findManyMock = vi.fn().mockResolvedValue([{ id: 'q-old' }])
    const updateManyMock = vi.fn().mockResolvedValue({ count: 1 })

    setupWithDb({
      question: {
        count: countMock,
        findMany: findManyMock,
        updateMany: updateManyMock,
        create: createMock,
      },
    })

    await executeAskUser('user-1', { question: 'New question?' })

    // Should expire oldest pending questions
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', status: 'pending' },
        orderBy: { createdAt: 'asc' },
        take: 1, // pendingCount (10) - 9 = 1
      })
    )
    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['q-old'] } },
        data: { status: 'expired' },
      })
    )
  })

  it('includes context in question text when provided', async () => {
    const createMock = vi.fn().mockResolvedValue({ id: 'q-1' })
    const countMock = vi.fn().mockResolvedValue(0)

    setupWithDb({
      question: {
        count: countMock,
        create: createMock,
      },
    })

    await executeAskUser('user-1', {
      question: 'How do you deploy?',
      context: 'I need to automate this',
    })

    const callData = createMock.mock.calls[0][0].data
    expect(callData.questionText).toBe('How do you deploy?\n\nContext: I need to automate this')
  })
})

// ---------------------------------------------------------------------------
// ADD TASK NOTE
// ---------------------------------------------------------------------------

describe('executeAddTaskNote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a note and resolves source from api key hash when omitted', async () => {
    const taskFindUniqueMock = vi.fn().mockResolvedValue({ id: 'task-1', userId: 'user-1' })
    const noteCountMock = vi.fn().mockResolvedValue(0)
    const apiKeyFindFirstMock = vi.fn().mockResolvedValue({ name: 'claude-desktop' })
    const agentNoteCreateMock = vi.fn().mockResolvedValue({ id: 'note-1' })

    setupWithDb({
      task: { findUnique: taskFindUniqueMock },
      agentNote: {
        count: noteCountMock,
        create: agentNoteCreateMock,
      },
      apiKey: {
        findFirst: apiKeyFindFirstMock,
      },
    })

    const result = await executeAddTaskNote(
      'user-1',
      { task_id: 'task-1', content: '  Use the fallback flow.  ' },
      { apiKeyHash: 'hash-123' }
    )

    expect(result).toEqual({ note_id: 'note-1', status: 'created' })
    expect(apiKeyFindFirstMock).toHaveBeenCalledWith({
      where: { keyHash: 'hash-123', userId: 'user-1', status: 'active' },
      select: { name: true },
    })
    expect(agentNoteCreateMock).toHaveBeenCalledWith({
      data: {
        taskId: 'task-1',
        userId: 'user-1',
        content: 'Use the fallback flow.',
        source: 'claude-desktop',
      },
      select: { id: true },
    })
  })

  it('preserves explicit source when provided', async () => {
    const agentNoteCreateMock = vi.fn().mockResolvedValue({ id: 'note-2' })

    setupWithDb({
      task: { findUnique: vi.fn().mockResolvedValue({ id: 'task-1', userId: 'user-1' }) },
      agentNote: {
        count: vi.fn().mockResolvedValue(0),
        create: agentNoteCreateMock,
      },
      apiKey: {
        findFirst: vi.fn(),
      },
    })

    await executeAddTaskNote(
      'user-1',
      { task_id: 'task-1', content: 'Tip', source: 'cursor' },
      { apiKeyHash: 'hash-123' }
    )

    expect(agentNoteCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'cursor',
        }),
      })
    )
  })

  it('uses sourceName fallback when provided by remote auth', async () => {
    const agentNoteCreateMock = vi.fn().mockResolvedValue({ id: 'note-3' })

    setupWithDb({
      task: { findUnique: vi.fn().mockResolvedValue({ id: 'task-1', userId: 'user-1' }) },
      agentNote: {
        count: vi.fn().mockResolvedValue(0),
        create: agentNoteCreateMock,
      },
      apiKey: {
        findFirst: vi.fn(),
      },
    })

    await executeAddTaskNote(
      'user-1',
      { task_id: 'task-1', content: 'Tip' },
      { sourceName: 'claude-desktop' }
    )

    expect(agentNoteCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'claude-desktop',
        }),
      })
    )
  })

  it('throws NotFoundError when task does not exist or is not owned by user', async () => {
    setupWithDb({
      task: { findUnique: vi.fn().mockResolvedValue(null) },
    })

    await expect(
      executeAddTaskNote('user-1', { task_id: 'task-404', content: 'Tip' })
    ).rejects.toThrow(NotFoundError)
  })

  it('throws ConflictError when task already has 10 notes', async () => {
    setupWithDb({
      task: { findUnique: vi.fn().mockResolvedValue({ id: 'task-1', userId: 'user-1' }) },
      agentNote: {
        count: vi.fn().mockResolvedValue(10),
      },
    })

    await expect(
      executeAddTaskNote('user-1', { task_id: 'task-1', content: 'Tip' })
    ).rejects.toThrow(ConflictError)
  })

  it('throws BadRequestError for blank note content', async () => {
    await expect(
      executeAddTaskNote('user-1', { task_id: 'task-1', content: '   ' })
    ).rejects.toThrow(BadRequestError)
  })
})

// ---------------------------------------------------------------------------
// GET QUESTION STATUS
// ---------------------------------------------------------------------------

describe('executeGetQuestionStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns question details in correct format', async () => {
    const createdAt = new Date('2026-02-10T10:00:00Z')
    const expiresAt = new Date('2026-02-11T10:00:00Z')
    const answeredAt = new Date('2026-02-10T12:00:00Z')

    setupWithDb({
      question: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'q-1',
          questionText: 'How do you deploy?',
          status: 'answered',
          answer: 'Via CI/CD pipeline',
          answeredAt,
          createdAt,
          expiresAt,
        }),
      },
    })

    const result = await executeGetQuestionStatus('user-1', 'q-1')

    expect(result).toEqual({
      question_id: 'q-1',
      question: 'How do you deploy?',
      status: 'answered',
      answer: 'Via CI/CD pipeline',
      answered_at: '2026-02-10T12:00:00.000Z',
      created_at: '2026-02-10T10:00:00.000Z',
      expires_at: '2026-02-11T10:00:00.000Z',
    })
  })

  it('throws NotFoundError when question not found', async () => {
    setupWithDb({
      question: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    })

    await expect(
      executeGetQuestionStatus('user-1', 'nonexistent')
    ).rejects.toThrow(NotFoundError)
  })
})
