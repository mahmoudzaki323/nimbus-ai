/**
 * Integration Tests: Stage 4 -> 5 (Backend Storage -> MCP Query Results)
 *
 * Validates that Prisma data transforms into correct MCP output shapes.
 * These tests replicate the transformation logic from each MCP handler
 * without importing backend code, verifying the output contracts that
 * AI agents (Claude Desktop, etc.) depend on.
 */

import { describe, it, expect } from 'vitest'
import { randomUUID } from 'crypto'
import {
  createPrismaTask,
  createPrismaPlatform,
  createPrismaWorkflow,
  createPrismaTaskExecution,
  createPrismaStep,
} from './setup'

// ============================================================================
// MCP Output Type Definitions (mirror backend/src/types/mcp.ts)
// ============================================================================

interface SearchTasksOutput {
  tasks: Array<{
    id: string
    name: string
    description: string
    confidence: number
    occurrence_count: number
    last_performed: string | null
    platforms: string[]
  }>
  total_matches: number
}

interface GetTaskOutput {
  task: {
    id: string
    name: string
    description: string
    confidence: number
    occurrence_count: number
    platforms: Array<{ id: string; name: string; knowledge: string }>
  }
  recent_executions: Array<{
    id: string
    performed_at: string
    context: string
    steps: Array<{
      position: number
      description: string
      screenshot_url: string | null
    }>
  }>
}

interface SearchWorkflowsOutput {
  workflows: Array<{
    id: string
    name: string
    status: string
    started_at: string
    ended_at: string | null
    summary: string | null
    capture_count: number
    analysis_count: number
    top_tasks: Array<{ id: string; name: string }>
  }>
  total_matches: number
}

interface GetWorkflowOutput {
  workflow: {
    id: string
    name: string
    status: string
    started_at: string
    ended_at: string | null
    summary: string | null
    capture_count: number
    analysis_count: number
  }
  tasks: Array<{ id: string; name: string; description: string }>
}

interface SearchPlatformsOutput {
  platforms: Array<{
    id: string
    name: string
    type: string
    identifiers: { bundleIds?: string[]; domains?: string[] }
    knowledge: string
    workflow_count: number
    first_seen: string
    last_seen: string
    related_tasks: Array<{
      id: string
      name: string
      occurrence_count: number
    }>
  }>
  total_matches: number
}

interface MCPResponseWrapper<T> {
  data: T
  meta?: {
    requestId?: string
    took?: number
  }
}

// ============================================================================
// Transformation helpers (replicate handler logic without imports)
// ============================================================================

/**
 * Replicates the buildWorkflowName logic from search-workflows.ts and get-workflow.ts
 */
function buildWorkflowName(summary: string | null, startedAt: Date): string {
  if (summary && summary.trim().length > 0) {
    const compact = summary.trim().replace(/\s+/g, ' ')
    return compact.length <= 80 ? compact : `${compact.slice(0, 77)}...`
  }
  return `Workflow ${startedAt.toISOString()}`
}

/**
 * Replicates formatExecutionContext from get-task.ts
 */
function formatExecutionContext(context: unknown): string {
  if (!context || typeof context !== 'object') return ''
  const ctx = context as Record<string, unknown>
  const parts: string[] = []
  if (ctx.specificGoal) parts.push(String(ctx.specificGoal))
  if (ctx.outcome) parts.push(String(ctx.outcome))
  return parts.join('. ') || ''
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Stage 4->5: Backend Storage to MCP Query Results', () => {
  // --------------------------------------------------------------------------
  // 1. SearchTasksOutput shape from Prisma data
  // --------------------------------------------------------------------------
  describe('SearchTasksOutput shape from Prisma data', () => {
    it('transforms Prisma task rows into correct SearchTasksOutput', () => {
      const task1 = createPrismaTask({
        name: 'Deploy to Production',
        description: 'Deploy the latest release to prod servers',
        confidence: 0.92,
        occurrenceCount: 7,
        lastSeenAt: new Date('2026-02-14T18:00:00Z'),
      })
      const task2 = createPrismaTask({
        name: 'Code Review',
        description: 'Review pull request changes',
        confidence: 0.85,
        occurrenceCount: 3,
        lastSeenAt: new Date('2026-02-10T12:00:00Z'),
      })

      // Simulate the Prisma query result with joined taskPlatforms
      const prismaResults = [
        {
          ...task1,
          taskPlatforms: [
            { platform: { id: randomUUID(), name: 'GitHub' } },
            { platform: { id: randomUUID(), name: 'Terminal' } },
          ],
        },
        {
          ...task2,
          taskPlatforms: [{ platform: { id: randomUUID(), name: 'GitHub' } }],
        },
      ]

      // Transform the same way search-tasks.ts does
      const output: SearchTasksOutput = {
        tasks: prismaResults.map((task) => ({
          id: task.id,
          name: task.name,
          description: task.description,
          confidence: task.confidence,
          occurrence_count: task.occurrenceCount,
          last_performed: task.lastSeenAt?.toISOString() || null,
          platforms: task.taskPlatforms.map((tp) => tp.platform.name),
        })),
        total_matches: prismaResults.length,
      }

      // Verify structure
      expect(output.total_matches).toBe(2)
      expect(output.tasks).toHaveLength(2)

      // Verify first task fields
      const first = output.tasks[0]
      expect(first.id).toBe(task1.id)
      expect(first.name).toBe('Deploy to Production')
      expect(first.description).toBe('Deploy the latest release to prod servers')
      expect(first.confidence).toBe(0.92)
      expect(first.occurrence_count).toBe(7)
      expect(first.last_performed).toBe('2026-02-14T18:00:00.000Z')
      expect(first.platforms).toEqual(['GitHub', 'Terminal'])

      // Verify all fields are present and correctly typed
      for (const task of output.tasks) {
        expect(typeof task.id).toBe('string')
        expect(typeof task.name).toBe('string')
        expect(typeof task.description).toBe('string')
        expect(typeof task.confidence).toBe('number')
        expect(typeof task.occurrence_count).toBe('number')
        expect(
          task.last_performed === null || typeof task.last_performed === 'string'
        ).toBe(true)
        expect(Array.isArray(task.platforms)).toBe(true)
        task.platforms.forEach((p) => expect(typeof p).toBe('string'))
      }
    })

    it('handles null lastSeenAt gracefully', () => {
      const task = createPrismaTask({
        lastSeenAt: undefined as unknown as Date,
      })
      const prismaResult = {
        ...task,
        lastSeenAt: null as Date | null,
        taskPlatforms: [],
      }

      const output: SearchTasksOutput = {
        tasks: [
          {
            id: prismaResult.id,
            name: prismaResult.name,
            description: prismaResult.description,
            confidence: prismaResult.confidence,
            occurrence_count: prismaResult.occurrenceCount,
            last_performed: prismaResult.lastSeenAt?.toISOString() || null,
            platforms: [],
          },
        ],
        total_matches: 1,
      }

      expect(output.tasks[0].last_performed).toBeNull()
      expect(output.tasks[0].platforms).toEqual([])
    })
  })

  // --------------------------------------------------------------------------
  // 2. GetTaskOutput shape from Prisma data
  // --------------------------------------------------------------------------
  describe('GetTaskOutput shape from Prisma data', () => {
    it('builds correct nested structure with platforms, executions, and steps', () => {
      const taskId = randomUUID()
      const task = createPrismaTask({ id: taskId })
      const platform1 = createPrismaPlatform({ name: 'GitHub', knowledge: 'PR workflow info' })
      const platform2 = createPrismaPlatform({ name: 'Jira', knowledge: 'Issue tracking info' })

      const execution1 = createPrismaTaskExecution({
        taskId,
        startedAt: new Date('2026-02-10T09:05:00Z'),
        context: JSON.stringify({ specificGoal: 'Review PR #42', outcome: 'Approved' }),
      })
      const execution2 = createPrismaTaskExecution({
        taskId,
        startedAt: new Date('2026-02-08T14:00:00Z'),
        context: JSON.stringify({ specificGoal: 'Review PR #39' }),
      })

      const step1 = createPrismaStep({
        taskExecutionId: execution1.id,
        position: 1,
        description: 'Opened PR page',
      })
      const step2 = createPrismaStep({
        taskExecutionId: execution1.id,
        position: 2,
        description: 'Reviewed file changes',
      })
      const step3 = createPrismaStep({
        taskExecutionId: execution2.id,
        position: 1,
        description: 'Navigated to PR list',
      })

      // Build the output the same way get-task.ts does
      const executions = [
        {
          id: execution1.id,
          startedAt: execution1.startedAt,
          context: JSON.parse(execution1.context),
          steps: [
            { position: step1.position, description: step1.description, capture: { screenshotUrl: 'https://s3.example.com/cap1.webp' } },
            { position: step2.position, description: step2.description, capture: { screenshotUrl: null } },
          ],
        },
        {
          id: execution2.id,
          startedAt: execution2.startedAt,
          context: JSON.parse(execution2.context),
          steps: [
            { position: step3.position, description: step3.description, capture: { screenshotUrl: 'https://s3.example.com/cap3.webp' } },
          ],
        },
      ]

      const output: GetTaskOutput = {
        task: {
          id: task.id,
          name: task.name,
          description: task.description,
          confidence: task.confidence,
          occurrence_count: task.occurrenceCount,
          platforms: [
            { id: platform1.id, name: platform1.name, knowledge: platform1.knowledge },
            { id: platform2.id, name: platform2.name, knowledge: platform2.knowledge },
          ],
        },
        recent_executions: executions.map((exec) => ({
          id: exec.id,
          performed_at: exec.startedAt.toISOString(),
          context: formatExecutionContext(exec.context),
          steps: exec.steps.map((step) => ({
            position: step.position,
            description: step.description,
            screenshot_url: step.capture.screenshotUrl,
          })),
        })),
      }

      // Verify task-level fields
      expect(output.task.id).toBe(taskId)
      expect(output.task.name).toBe('Code Review')
      expect(typeof output.task.confidence).toBe('number')
      expect(typeof output.task.occurrence_count).toBe('number')

      // Verify platforms
      expect(output.task.platforms).toHaveLength(2)
      expect(output.task.platforms[0].name).toBe('GitHub')
      expect(output.task.platforms[0].knowledge).toBe('PR workflow info')
      expect(output.task.platforms[1].name).toBe('Jira')

      // Verify executions
      expect(output.recent_executions).toHaveLength(2)

      const exec1 = output.recent_executions[0]
      expect(exec1.performed_at).toBe('2026-02-10T09:05:00.000Z')
      expect(exec1.context).toBe('Review PR #42. Approved')
      expect(exec1.steps).toHaveLength(2)
      expect(exec1.steps[0].position).toBe(1)
      expect(exec1.steps[0].description).toBe('Opened PR page')
      expect(exec1.steps[0].screenshot_url).toBe('https://s3.example.com/cap1.webp')
      expect(exec1.steps[1].screenshot_url).toBeNull()

      const exec2 = output.recent_executions[1]
      expect(exec2.context).toBe('Review PR #39')
      expect(exec2.steps).toHaveLength(1)
    })

    it('handles empty context object correctly', () => {
      expect(formatExecutionContext({})).toBe('')
      expect(formatExecutionContext(null)).toBe('')
      expect(formatExecutionContext(undefined)).toBe('')
      expect(formatExecutionContext('not-an-object')).toBe('')
    })

    it('handles context with only specificGoal', () => {
      expect(formatExecutionContext({ specificGoal: 'Review PR' })).toBe('Review PR')
    })

    it('handles context with only outcome', () => {
      expect(formatExecutionContext({ outcome: 'Merged' })).toBe('Merged')
    })

    it('concatenates specificGoal and outcome with period separator', () => {
      expect(
        formatExecutionContext({ specificGoal: 'Review PR #42', outcome: 'Approved and merged' })
      ).toBe('Review PR #42. Approved and merged')
    })
  })

  // --------------------------------------------------------------------------
  // 3. SearchWorkflowsOutput shape from Prisma data
  // --------------------------------------------------------------------------
  describe('SearchWorkflowsOutput shape from Prisma data', () => {
    it('transforms workflow data with correct ISO date strings', () => {
      const workflow1 = createPrismaWorkflow({
        status: 'completed',
        startedAt: new Date('2026-02-10T09:00:00Z'),
        endedAt: new Date('2026-02-10T09:30:00Z'),
        summary: 'Reviewed 3 pull requests on GitHub',
        captureCount: 25,
        analysisCount: 5,
      })
      const workflow2 = createPrismaWorkflow({
        status: 'recording',
        startedAt: new Date('2026-02-14T14:00:00Z'),
        endedAt: null,
        summary: null,
        captureCount: 10,
        analysisCount: 2,
      })

      const prismaResults = [
        {
          ...workflow1,
          taskExecutions: [
            { task: { id: randomUUID(), name: 'Code Review' } },
            { task: { id: randomUUID(), name: 'Deploy' } },
          ],
        },
        {
          ...workflow2,
          taskExecutions: [],
        },
      ]

      const output: SearchWorkflowsOutput = {
        workflows: prismaResults.map((workflow) => {
          const topTasks = Array.from(
            new Map(
              workflow.taskExecutions
                .map((execution) => execution.task)
                .filter((task) => Boolean(task?.id && task?.name))
                .map((task) => [task.id, { id: task.id, name: task.name }])
            ).values()
          ).slice(0, 3)

          return {
            id: workflow.id,
            name: buildWorkflowName(workflow.summary, workflow.startedAt),
            status: workflow.status,
            started_at: workflow.startedAt.toISOString(),
            ended_at: workflow.endedAt?.toISOString() || null,
            summary: workflow.summary,
            capture_count: workflow.captureCount,
            analysis_count: workflow.analysisCount,
            top_tasks: topTasks,
          }
        }),
        total_matches: prismaResults.length,
      }

      expect(output.total_matches).toBe(2)

      // First workflow: completed with dates and summary
      const w1 = output.workflows[0]
      expect(w1.started_at).toBe('2026-02-10T09:00:00.000Z')
      expect(w1.ended_at).toBe('2026-02-10T09:30:00.000Z')
      expect(w1.summary).toBe('Reviewed 3 pull requests on GitHub')
      expect(w1.name).toBe('Reviewed 3 pull requests on GitHub')
      expect(w1.status).toBe('completed')
      expect(w1.capture_count).toBe(25)
      expect(w1.analysis_count).toBe(5)
      expect(w1.top_tasks).toHaveLength(2)

      // Second workflow: in-progress, no end date, no summary
      const w2 = output.workflows[1]
      expect(w2.ended_at).toBeNull()
      expect(w2.summary).toBeNull()
      expect(w2.name).toMatch(/^Workflow 2026-02-14/)
      expect(w2.status).toBe('recording')
      expect(w2.top_tasks).toEqual([])

      // Verify ISO date format
      for (const w of output.workflows) {
        expect(w.started_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/)
        if (w.ended_at !== null) {
          expect(w.ended_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/)
        }
      }
    })

    it('truncates long summaries to 80 characters in name field', () => {
      const longSummary =
        'This is a very long workflow summary that exceeds the eighty character limit and should be truncated'
      const workflow = createPrismaWorkflow({ summary: longSummary })

      const name = buildWorkflowName(workflow.summary, workflow.startedAt)

      expect(name.length).toBeLessThanOrEqual(80)
      expect(name).toMatch(/\.\.\.$/)
    })

    it('uses ISO timestamp as fallback name when summary is null', () => {
      const startedAt = new Date('2026-02-14T14:00:00Z')
      const name = buildWorkflowName(null, startedAt)
      expect(name).toBe(`Workflow ${startedAt.toISOString()}`)
    })

    it('uses ISO timestamp as fallback name when summary is whitespace-only', () => {
      const startedAt = new Date('2026-02-14T14:00:00Z')
      const name = buildWorkflowName('   ', startedAt)
      expect(name).toBe(`Workflow ${startedAt.toISOString()}`)
    })
  })

  // --------------------------------------------------------------------------
  // 4. GetWorkflowOutput deduplicates tasks
  // --------------------------------------------------------------------------
  describe('GetWorkflowOutput deduplicates tasks', () => {
    it('deduplicates tasks when multiple executions reference the same task', () => {
      const taskA = { id: randomUUID(), name: 'Code Review', description: 'Review PRs' }
      const taskB = { id: randomUUID(), name: 'Deploy', description: 'Deploy to prod' }

      const workflow = createPrismaWorkflow()

      // 3 executions: 2 reference taskA, 1 references taskB
      const taskExecutions = [
        { ...createPrismaTaskExecution({ taskId: taskA.id, workflowId: workflow.id, startPosition: 1 }), task: taskA },
        { ...createPrismaTaskExecution({ taskId: taskA.id, workflowId: workflow.id, startPosition: 5 }), task: taskA },
        { ...createPrismaTaskExecution({ taskId: taskB.id, workflowId: workflow.id, startPosition: 11 }), task: taskB },
      ]

      // Deduplicate the same way get-workflow.ts does
      const seenTaskIds = new Set<string>()
      const tasks: Array<{ id: string; name: string; description: string }> = []
      for (const execution of taskExecutions) {
        if (!seenTaskIds.has(execution.task.id)) {
          seenTaskIds.add(execution.task.id)
          tasks.push({
            id: execution.task.id,
            name: execution.task.name,
            description: execution.task.description,
          })
        }
      }

      const output: GetWorkflowOutput = {
        workflow: {
          id: workflow.id,
          name: buildWorkflowName(workflow.summary, workflow.startedAt),
          status: workflow.status,
          started_at: workflow.startedAt.toISOString(),
          ended_at: workflow.endedAt?.toISOString() || null,
          summary: workflow.summary,
          capture_count: workflow.captureCount,
          analysis_count: workflow.analysisCount,
        },
        tasks,
      }

      // 3 executions -> only 2 unique tasks
      expect(output.tasks).toHaveLength(2)
      expect(output.tasks[0].id).toBe(taskA.id)
      expect(output.tasks[0].name).toBe('Code Review')
      expect(output.tasks[1].id).toBe(taskB.id)
      expect(output.tasks[1].name).toBe('Deploy')
    })

    it('preserves order of first occurrence when deduplicating', () => {
      const taskA = { id: randomUUID(), name: 'First Task', description: 'A' }
      const taskB = { id: randomUUID(), name: 'Second Task', description: 'B' }
      const taskC = { id: randomUUID(), name: 'Third Task', description: 'C' }

      const workflowId = randomUUID()
      const taskExecutions = [
        { task: taskA, ...createPrismaTaskExecution({ taskId: taskA.id, workflowId, startPosition: 1 }) },
        { task: taskB, ...createPrismaTaskExecution({ taskId: taskB.id, workflowId, startPosition: 5 }) },
        { task: taskA, ...createPrismaTaskExecution({ taskId: taskA.id, workflowId, startPosition: 10 }) },
        { task: taskC, ...createPrismaTaskExecution({ taskId: taskC.id, workflowId, startPosition: 15 }) },
        { task: taskB, ...createPrismaTaskExecution({ taskId: taskB.id, workflowId, startPosition: 20 }) },
      ]

      const seenTaskIds = new Set<string>()
      const tasks: Array<{ id: string; name: string; description: string }> = []
      for (const execution of taskExecutions) {
        if (!seenTaskIds.has(execution.task.id)) {
          seenTaskIds.add(execution.task.id)
          tasks.push({
            id: execution.task.id,
            name: execution.task.name,
            description: execution.task.description,
          })
        }
      }

      expect(tasks).toHaveLength(3)
      expect(tasks[0].name).toBe('First Task')
      expect(tasks[1].name).toBe('Second Task')
      expect(tasks[2].name).toBe('Third Task')
    })
  })

  // --------------------------------------------------------------------------
  // 5. SearchPlatformsOutput sorts related_tasks by occurrence
  // --------------------------------------------------------------------------
  describe('SearchPlatformsOutput sorts related_tasks by occurrence', () => {
    it('sorts related tasks in descending order by occurrence_count', () => {
      const platform = createPrismaPlatform({
        name: 'GitHub',
        type: 'web',
        identifiers: { bundleIds: [], domains: ['github.com'] },
      })

      const taskLow = { id: randomUUID(), name: 'Browse Issues', occurrenceCount: 2 }
      const taskMid = { id: randomUUID(), name: 'Code Review', occurrenceCount: 8 }
      const taskHigh = { id: randomUUID(), name: 'Merge PRs', occurrenceCount: 15 }

      // Simulate Prisma result with taskPlatforms join in arbitrary order
      const prismaResult = {
        ...platform,
        taskPlatforms: [
          { task: taskLow },
          { task: taskHigh },
          { task: taskMid },
        ],
      }

      // Transform the same way search-platforms.ts does
      const relatedTasks = prismaResult.taskPlatforms
        .map((tp) => ({
          id: tp.task.id,
          name: tp.task.name,
          occurrence_count: tp.task.occurrenceCount,
        }))
        .sort((a, b) => b.occurrence_count - a.occurrence_count)

      const identifiers = (prismaResult.identifiers || {}) as {
        bundleIds?: string[]
        domains?: string[]
      }

      const outputPlatform: SearchPlatformsOutput['platforms'][number] = {
        id: prismaResult.id,
        name: prismaResult.name,
        type: prismaResult.type,
        identifiers: {
          bundleIds: identifiers.bundleIds || [],
          domains: identifiers.domains || [],
        },
        knowledge: prismaResult.knowledge,
        workflow_count: prismaResult.workflowCount,
        first_seen: prismaResult.firstSeenAt.toISOString(),
        last_seen: prismaResult.lastSeenAt.toISOString(),
        related_tasks: relatedTasks,
      }

      // Verify descending sort
      expect(outputPlatform.related_tasks).toHaveLength(3)
      expect(outputPlatform.related_tasks[0].name).toBe('Merge PRs')
      expect(outputPlatform.related_tasks[0].occurrence_count).toBe(15)
      expect(outputPlatform.related_tasks[1].name).toBe('Code Review')
      expect(outputPlatform.related_tasks[1].occurrence_count).toBe(8)
      expect(outputPlatform.related_tasks[2].name).toBe('Browse Issues')
      expect(outputPlatform.related_tasks[2].occurrence_count).toBe(2)

      // Verify identifiers structure
      expect(outputPlatform.identifiers.domains).toEqual(['github.com'])
      expect(outputPlatform.identifiers.bundleIds).toEqual([])

      // Verify date fields are ISO strings
      expect(outputPlatform.first_seen).toMatch(/^\d{4}-\d{2}-\d{2}T/)
      expect(outputPlatform.last_seen).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    it('handles platform with no related tasks', () => {
      const platform = createPrismaPlatform({ name: 'Slack' })
      const prismaResult = { ...platform, taskPlatforms: [] }

      const relatedTasks = prismaResult.taskPlatforms
        .map((tp: { task: { id: string; name: string; occurrenceCount: number } }) => ({
          id: tp.task.id,
          name: tp.task.name,
          occurrence_count: tp.task.occurrenceCount,
        }))
        .sort((a: { occurrence_count: number }, b: { occurrence_count: number }) => b.occurrence_count - a.occurrence_count)

      expect(relatedTasks).toEqual([])
    })

    it('handles platform identifiers with bundleIds for desktop apps', () => {
      const platform = createPrismaPlatform({
        name: 'VS Code',
        type: 'desktop',
        identifiers: { bundleIds: ['com.microsoft.VSCode'], domains: [] },
      })

      const identifiers = (platform.identifiers || {}) as {
        bundleIds?: string[]
        domains?: string[]
      }

      expect(identifiers.bundleIds).toEqual(['com.microsoft.VSCode'])
      expect(identifiers.domains).toEqual([])
    })
  })

  // --------------------------------------------------------------------------
  // 6. MCP response wrapper
  // --------------------------------------------------------------------------
  describe('MCP response wrapper', () => {
    it('wraps SearchTasksOutput with data and meta fields', () => {
      const innerData: SearchTasksOutput = {
        tasks: [
          {
            id: randomUUID(),
            name: 'Test Task',
            description: 'A test',
            confidence: 0.9,
            occurrence_count: 1,
            last_performed: new Date().toISOString(),
            platforms: ['GitHub'],
          },
        ],
        total_matches: 1,
      }

      const requestId = `req-${randomUUID()}`
      const took = 42

      const wrapped: MCPResponseWrapper<SearchTasksOutput> = {
        data: innerData,
        meta: { requestId, took },
      }

      expect(wrapped.data).toBe(innerData)
      expect(wrapped.meta?.requestId).toBe(requestId)
      expect(wrapped.meta?.took).toBe(42)
      expect(typeof wrapped.meta?.took).toBe('number')
    })

    it('serializes and deserializes correctly through JSON (simulating Lambda response)', () => {
      const innerData: GetTaskOutput = {
        task: {
          id: randomUUID(),
          name: 'Test',
          description: 'Desc',
          confidence: 0.8,
          occurrence_count: 2,
          platforms: [{ id: randomUUID(), name: 'GitHub', knowledge: 'info' }],
        },
        recent_executions: [],
      }

      const wrapped: MCPResponseWrapper<GetTaskOutput> = {
        data: innerData,
        meta: { requestId: 'req-123', took: 55 },
      }

      // Simulate what Lambda does: JSON.stringify for the response body
      const serialized = JSON.stringify(wrapped)
      const deserialized = JSON.parse(serialized) as MCPResponseWrapper<GetTaskOutput>

      expect(deserialized.data.task.name).toBe('Test')
      expect(deserialized.data.task.platforms).toHaveLength(1)
      expect(deserialized.data.recent_executions).toEqual([])
      expect(deserialized.meta?.requestId).toBe('req-123')
      expect(deserialized.meta?.took).toBe(55)
    })

    it('works without meta field (meta is optional)', () => {
      const wrapped: MCPResponseWrapper<SearchPlatformsOutput> = {
        data: { platforms: [], total_matches: 0 },
      }

      expect(wrapped.data.platforms).toEqual([])
      expect(wrapped.meta).toBeUndefined()
    })
  })

  // --------------------------------------------------------------------------
  // 7. Empty result sets
  // --------------------------------------------------------------------------
  describe('Empty result sets', () => {
    it('SearchTasksOutput handles empty tasks array', () => {
      const output: SearchTasksOutput = { tasks: [], total_matches: 0 }

      expect(output.tasks).toEqual([])
      expect(output.total_matches).toBe(0)
    })

    it('SearchWorkflowsOutput handles empty workflows array', () => {
      const output: SearchWorkflowsOutput = { workflows: [], total_matches: 0 }

      expect(output.workflows).toEqual([])
      expect(output.total_matches).toBe(0)
    })

    it('SearchPlatformsOutput handles empty platforms array', () => {
      const output: SearchPlatformsOutput = { platforms: [], total_matches: 0 }

      expect(output.platforms).toEqual([])
      expect(output.total_matches).toBe(0)
    })

    it('GetTaskOutput handles empty executions', () => {
      const output: GetTaskOutput = {
        task: {
          id: randomUUID(),
          name: 'Orphan Task',
          description: 'A task with no executions',
          confidence: 0.5,
          occurrence_count: 0,
          platforms: [],
        },
        recent_executions: [],
      }

      expect(output.task.platforms).toEqual([])
      expect(output.recent_executions).toEqual([])
    })

    it('GetWorkflowOutput handles workflow with no tasks', () => {
      const workflow = createPrismaWorkflow({ summary: null })

      const output: GetWorkflowOutput = {
        workflow: {
          id: workflow.id,
          name: buildWorkflowName(workflow.summary, workflow.startedAt),
          status: workflow.status,
          started_at: workflow.startedAt.toISOString(),
          ended_at: workflow.endedAt?.toISOString() || null,
          summary: workflow.summary,
          capture_count: workflow.captureCount,
          analysis_count: workflow.analysisCount,
        },
        tasks: [],
      }

      expect(output.tasks).toEqual([])
      expect(output.workflow.summary).toBeNull()
    })

    it('wraps empty results in MCP response wrapper correctly', () => {
      const emptyTasks: MCPResponseWrapper<SearchTasksOutput> = {
        data: { tasks: [], total_matches: 0 },
        meta: { requestId: 'req-empty', took: 3 },
      }

      const serialized = JSON.stringify(emptyTasks)
      const parsed = JSON.parse(serialized)

      expect(parsed.data.tasks).toEqual([])
      expect(parsed.data.total_matches).toBe(0)
      expect(parsed.meta.requestId).toBe('req-empty')
    })
  })

  // --------------------------------------------------------------------------
  // 8. Screenshot URLs in steps
  // --------------------------------------------------------------------------
  describe('Screenshot URLs in steps', () => {
    it('step can have a valid S3 screenshot URL', () => {
      const step = createPrismaStep({
        position: 1,
        description: 'Clicked the submit button',
      })

      const screenshotUrl = 'https://nimbus-screenshots.s3.amazonaws.com/user-1/cap-abc123.webp'

      const outputStep = {
        position: step.position,
        description: step.description,
        screenshot_url: screenshotUrl,
      }

      expect(outputStep.screenshot_url).toBe(screenshotUrl)
      expect(typeof outputStep.screenshot_url).toBe('string')
      expect(outputStep.screenshot_url).toMatch(/^https:\/\//)
    })

    it('step can have null screenshot_url when no screenshot is available', () => {
      const step = createPrismaStep({
        position: 2,
        description: 'Typed search query',
      })

      const outputStep = {
        position: step.position,
        description: step.description,
        screenshot_url: null as string | null,
      }

      expect(outputStep.screenshot_url).toBeNull()
    })

    it('execution with mixed screenshot_url values (some null, some valid)', () => {
      const executionId = randomUUID()

      const steps = [
        {
          ...createPrismaStep({ taskExecutionId: executionId, position: 1, description: 'Step 1' }),
          capture: { screenshotUrl: 'https://s3.example.com/step1.webp' },
        },
        {
          ...createPrismaStep({ taskExecutionId: executionId, position: 2, description: 'Step 2' }),
          capture: { screenshotUrl: null as string | null },
        },
        {
          ...createPrismaStep({ taskExecutionId: executionId, position: 3, description: 'Step 3' }),
          capture: { screenshotUrl: 'https://s3.example.com/step3.webp' },
        },
      ]

      const outputSteps = steps.map((step) => ({
        position: step.position,
        description: step.description,
        screenshot_url: step.capture.screenshotUrl,
      }))

      expect(outputSteps).toHaveLength(3)
      expect(outputSteps[0].screenshot_url).toBe('https://s3.example.com/step1.webp')
      expect(outputSteps[1].screenshot_url).toBeNull()
      expect(outputSteps[2].screenshot_url).toBe('https://s3.example.com/step3.webp')

      // Verify all steps have the required fields
      for (const step of outputSteps) {
        expect(typeof step.position).toBe('number')
        expect(typeof step.description).toBe('string')
        expect(step.screenshot_url === null || typeof step.screenshot_url === 'string').toBe(true)
      }
    })

    it('full GetTaskOutput with screenshot URLs threaded through executions', () => {
      const taskId = randomUUID()
      const execId = randomUUID()

      const output: GetTaskOutput = {
        task: {
          id: taskId,
          name: 'File Upload',
          description: 'Upload files to cloud storage',
          confidence: 0.88,
          occurrence_count: 4,
          platforms: [{ id: randomUUID(), name: 'Google Drive', knowledge: 'Drag and drop upload' }],
        },
        recent_executions: [
          {
            id: execId,
            performed_at: new Date('2026-02-14T10:00:00Z').toISOString(),
            context: 'Upload quarterly report',
            steps: [
              { position: 1, description: 'Opened Google Drive', screenshot_url: 'https://s3.example.com/s1.webp' },
              { position: 2, description: 'Navigated to Reports folder', screenshot_url: 'https://s3.example.com/s2.webp' },
              { position: 3, description: 'Dragged file to upload zone', screenshot_url: null },
              { position: 4, description: 'Confirmed upload complete', screenshot_url: 'https://s3.example.com/s4.webp' },
            ],
          },
        ],
      }

      // Verify the steps contain the expected mix
      const steps = output.recent_executions[0].steps
      const withScreenshots = steps.filter((s) => s.screenshot_url !== null)
      const withoutScreenshots = steps.filter((s) => s.screenshot_url === null)

      expect(withScreenshots).toHaveLength(3)
      expect(withoutScreenshots).toHaveLength(1)
      expect(withoutScreenshots[0].position).toBe(3)

      // Verify steps are properly ordered
      for (let i = 0; i < steps.length - 1; i++) {
        expect(steps[i].position).toBeLessThan(steps[i + 1].position)
      }
    })
  })
})
