/**
 * MCP Tools Business Logic
 *
 * Extracted core logic from MCP Lambda handlers for reuse by both
 * the REST API endpoints and the MCP remote server (JSON-RPC).
 *
 * Each function takes a userId + validated input, runs Prisma queries,
 * and returns the typed MCP output. Callers handle their own auth,
 * rate limiting, response formatting, and usage tracking.
 */

import { withDb } from './db.js'
import { searchTasks, searchPlatforms } from './search.js'
import {
  type SearchTasksInput,
  type SearchTasksOutput,
  type GetTaskInput,
  type GetTaskOutput,
  type SearchWorkflowsInput,
  type SearchWorkflowsOutput,
  type GetWorkflowInput,
  type GetWorkflowOutput,
  type SearchPlatformsInput,
  type SearchPlatformsOutput,
  type AskUserInput,
  type AskUserOutput,
  type AddTaskNoteInput,
  type AddTaskNoteOutput,
  resolveTemporalFilter,
  buildTemporalWhere,
} from '../types/mcp.js'
import { BadRequestError, ConflictError, NotFoundError } from './errors.js'

// ============================================================================
// SEARCH TASKS
// ============================================================================

export async function executeSearchTasks(
  userId: string,
  input: SearchTasksInput
): Promise<SearchTasksOutput> {
  const { query, platform_filter, limit, after, before, last_days } = input
  const temporal = resolveTemporalFilter({ after, before, last_days })
  const normalizedQuery = query.trim()
  const normalizedPlatformFilter = platform_filter?.trim()

  if (!normalizedQuery) {
    const tasks = await withDb(async (prisma) => {
      return prisma.task.findMany({
        where: {
          userId,
          ...buildTemporalWhere(temporal, 'lastSeenAt'),
          ...(normalizedPlatformFilter
            ? {
                taskPlatforms: {
                  some: {
                    platform: {
                      name: {
                        contains: normalizedPlatformFilter,
                        mode: 'insensitive',
                      },
                    },
                  },
                },
              }
            : {}),
        },
        include: {
          taskPlatforms: {
            include: {
              platform: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { lastSeenAt: 'desc' },
        take: limit,
      })
    })

    return {
      tasks: tasks.map((task) => ({
        id: task.id,
        name: task.name,
        description: task.description,
        confidence: task.confidence,
        occurrence_count: task.occurrenceCount,
        last_performed: task.lastSeenAt?.toISOString() || null,
        platforms: task.taskPlatforms.map((tp) => tp.platform.name),
      })),
      total_matches: tasks.length,
    }
  }

  const candidateLimit = normalizedPlatformFilter
    ? Math.min(Math.max(limit * 5, 25), 100)
    : limit
  const searchResults = await searchTasks(userId, normalizedQuery, candidateLimit, temporal)

  if (searchResults.length === 0) {
    return { tasks: [], total_matches: 0 }
  }

  const taskIds = searchResults.map((r) => r.id)

  const tasks = await withDb(async (prisma) => {
    return prisma.task.findMany({
      where: {
        id: { in: taskIds },
        userId,
        ...(normalizedPlatformFilter
          ? {
              taskPlatforms: {
                some: {
                  platform: {
                    name: {
                      contains: normalizedPlatformFilter,
                      mode: 'insensitive',
                    },
                  },
                },
              },
            }
          : {}),
      },
      include: {
        taskPlatforms: {
          include: {
            platform: { select: { id: true, name: true } },
          },
        },
      },
    })
  })

  const scoreMap = new Map(searchResults.map((r) => [r.id, r.score]))
  const orderedTasks = [...tasks]
  orderedTasks.sort((a, b) => (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0))

  return {
    tasks: orderedTasks.slice(0, limit).map((task) => ({
      id: task.id,
      name: task.name,
      description: task.description,
      confidence: task.confidence,
      occurrence_count: task.occurrenceCount,
      last_performed: task.lastSeenAt?.toISOString() || null,
      platforms: task.taskPlatforms.map((tp) => tp.platform.name),
    })),
    total_matches: Math.min(orderedTasks.length, limit),
  }
}

// ============================================================================
// GET TASK
// ============================================================================

export async function executeGetTask(
  userId: string,
  input: GetTaskInput
): Promise<GetTaskOutput> {
  const { task_id, include_executions } = input

  const task = await withDb(async (prisma) => {
    return prisma.task.findUnique({
      where: { id: task_id },
      include: {
        taskPlatforms: {
          include: {
            platform: { select: { id: true, name: true, knowledge: true } },
          },
        },
        agentNotes: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: { id: true, content: true, source: true, createdAt: true },
        },
        executions:
          include_executions > 0
            ? {
                take: include_executions,
                orderBy: { startedAt: 'desc' },
                include: {
                  steps: {
                    orderBy: { position: 'asc' },
                    include: {
                      capture: { select: { screenshotUrl: true } },
                    },
                  },
                },
              }
            : false,
      },
    })
  })

  if (!task || task.userId !== userId) {
    throw new NotFoundError('Task')
  }

  function formatExecutionContext(context: unknown): string {
    if (!context || typeof context !== 'object') return ''
    const ctx = context as Record<string, unknown>
    const parts: string[] = []
    if (ctx.specificGoal) parts.push(String(ctx.specificGoal))
    if (ctx.outcome) parts.push(String(ctx.outcome))
    return parts.join('. ') || ''
  }

  const executions = ((task.executions || []) as unknown) as Array<{
    id: string
    startedAt: Date
    context: unknown
    steps: Array<{
      position: number
      description: string
      capture: { screenshotUrl: string | null }
    }>
  }>

  return {
    task: {
      id: task.id,
      name: task.name,
      description: task.description,
      confidence: task.confidence,
      occurrence_count: task.occurrenceCount,
      platforms: task.taskPlatforms.map((tp) => ({
        id: tp.platform.id,
        name: tp.platform.name,
        knowledge: tp.platform.knowledge,
      })),
    },
    agent_notes: (task.agentNotes || []).map((note) => ({
      id: note.id,
      content: note.content,
      source: note.source,
      created_at: note.createdAt.toISOString(),
    })),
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
}

// ============================================================================
// SEARCH WORKFLOWS
// ============================================================================

function buildWorkflowName(summary: string | null, startedAt: Date): string {
  if (summary && summary.trim().length > 0) {
    const compact = summary.trim().replace(/\s+/g, ' ')
    return compact.length <= 80 ? compact : `${compact.slice(0, 77)}...`
  }
  return `Workflow ${startedAt.toISOString()}`
}

function isGenericWorkflowQuery(query: string): boolean {
  const normalized = query.trim().toLowerCase()
  return /\b(workflow|workflows|session|sessions|recording|recordings|recorded)\b/.test(normalized)
}

export async function executeSearchWorkflows(
  userId: string,
  input: SearchWorkflowsInput
): Promise<SearchWorkflowsOutput> {
  const { query, limit, after, before, last_days } = input
  const temporal = resolveTemporalFilter({ after, before, last_days })

  const normalizedQuery = query.trim()
  const candidateLimit = Math.min(Math.max(limit * 4, limit), 50)
  const genericWorkflowQuery = isGenericWorkflowQuery(normalizedQuery)

  const workflows = await withDb(async (prisma) => {
    const orderedWorkflowIds: string[] = []
    const seenWorkflowIds = new Set<string>()
    const pushWorkflowId = (workflowId: string): void => {
      if (!seenWorkflowIds.has(workflowId)) {
        seenWorkflowIds.add(workflowId)
        orderedWorkflowIds.push(workflowId)
      }
    }

    if (normalizedQuery.length > 0 && !genericWorkflowQuery) {
      const summaryCandidates = await prisma.workflow.findMany({
        where: {
          userId,
          summary: { contains: normalizedQuery, mode: 'insensitive' },
          ...buildTemporalWhere(temporal, 'startedAt'),
        },
        select: { id: true },
        orderBy: { startedAt: 'desc' },
        take: candidateLimit,
      })
      summaryCandidates.forEach((workflow) => pushWorkflowId(workflow.id))

      const taskExecutionCandidates = await prisma.taskExecution.findMany({
        where: {
          workflow: { userId, ...buildTemporalWhere(temporal, 'startedAt') },
          task: {
            OR: [
              { name: { contains: normalizedQuery, mode: 'insensitive' } },
              { description: { contains: normalizedQuery, mode: 'insensitive' } },
            ],
          },
        },
        select: { workflowId: true },
        orderBy: { startedAt: 'desc' },
        distinct: ['workflowId'],
        take: candidateLimit,
      })
      taskExecutionCandidates.forEach((candidate) => pushWorkflowId(candidate.workflowId))
    }

    const hasTemporalFilter = Boolean(temporal.after || temporal.before)
    if (orderedWorkflowIds.length === 0 && (genericWorkflowQuery || !normalizedQuery.length || hasTemporalFilter)) {
      const recentWorkflows = await prisma.workflow.findMany({
        where: { userId, ...buildTemporalWhere(temporal, 'startedAt') },
        select: { id: true },
        orderBy: { startedAt: 'desc' },
        take: limit,
      })
      recentWorkflows.forEach((workflow) => pushWorkflowId(workflow.id))
    }

    if (orderedWorkflowIds.length === 0) {
      return []
    }

    const workflowsById = await prisma.workflow.findMany({
      where: { userId, id: { in: orderedWorkflowIds } },
      include: {
        taskExecutions: {
          orderBy: { startedAt: 'desc' },
          take: 5,
          include: {
            task: { select: { id: true, name: true } },
          },
        },
      },
    })

    const positionById = new Map(orderedWorkflowIds.map((workflowId, index) => [workflowId, index]))
    workflowsById.sort(
      (a, b) =>
        (positionById.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (positionById.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    )

    return workflowsById.slice(0, limit)
  })

  return {
    workflows: workflows.map((workflow) => {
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
    total_matches: workflows.length,
  }
}

// ============================================================================
// GET WORKFLOW
// ============================================================================

export async function executeGetWorkflow(
  userId: string,
  input: GetWorkflowInput
): Promise<GetWorkflowOutput> {
  const { workflow_id } = input

  const workflow = await withDb(async (prisma) => {
    return prisma.workflow.findUnique({
      where: { id: workflow_id },
      include: {
        taskExecutions: {
          orderBy: { startPosition: 'asc' },
          include: {
            task: { select: { id: true, name: true, description: true } },
          },
        },
      },
    })
  })

  if (!workflow || workflow.userId !== userId) {
    throw new NotFoundError('Workflow')
  }

  const seenTaskIds = new Set<string>()
  const tasks: Array<{ id: string; name: string; description: string }> = []
  for (const execution of workflow.taskExecutions) {
    if (!seenTaskIds.has(execution.task.id)) {
      seenTaskIds.add(execution.task.id)
      tasks.push({
        id: execution.task.id,
        name: execution.task.name,
        description: execution.task.description,
      })
    }
  }

  return {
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
}

// ============================================================================
// SEARCH PLATFORMS
// ============================================================================

export async function executeSearchPlatforms(
  userId: string,
  input: SearchPlatformsInput
): Promise<SearchPlatformsOutput> {
  const { query, limit, after, before, last_days } = input
  const temporal = resolveTemporalFilter({ after, before, last_days })

  if (!query && !temporal.after && !temporal.before) {
    return { platforms: [], total_matches: 0 }
  }

  const searchResults = await searchPlatforms(userId, query, limit, temporal)

  if (searchResults.length === 0) {
    return { platforms: [], total_matches: 0 }
  }

  const platformIds = searchResults.map((r) => r.id)

  const platforms = await withDb(async (prisma) => {
    return prisma.platform.findMany({
      where: { id: { in: platformIds }, userId },
      include: {
        taskPlatforms: {
          include: {
            task: { select: { id: true, name: true, occurrenceCount: true } },
          },
          take: 5,
        },
      },
    })
  })

  const scoreMap = new Map(searchResults.map((r) => [r.id, r.score]))
  platforms.sort((a, b) => (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0))

  return {
    platforms: platforms.map((platform) => {
      const relatedTasks = platform.taskPlatforms
        .map((tp) => ({
          id: tp.task.id,
          name: tp.task.name,
          occurrence_count: tp.task.occurrenceCount,
        }))
        .sort((a, b) => b.occurrence_count - a.occurrence_count)

      const identifiers = (platform.identifiers || {}) as {
        bundleIds?: string[]
        domains?: string[]
      }

      return {
        id: platform.id,
        name: platform.name,
        type: platform.type,
        identifiers: {
          bundleIds: identifiers.bundleIds || [],
          domains: identifiers.domains || [],
        },
        knowledge: platform.knowledge,
        workflow_count: platform.workflowCount,
        first_seen: platform.firstSeenAt.toISOString(),
        last_seen: platform.lastSeenAt.toISOString(),
        related_tasks: relatedTasks,
      }
    }),
    total_matches: platforms.length,
  }
}

// ============================================================================
// ASK USER
// ============================================================================

function formatQuestionText(question: string, context?: string): string {
  if (!context) return question
  return `${question}\n\nContext: ${context}`
}

export async function executeAskUser(
  userId: string,
  input: AskUserInput
): Promise<AskUserOutput> {
  const { question, context: questionContext, suggested_answers } = input

  const questionRecord = await withDb(async (prisma) => {
    const pendingCount = await prisma.question.count({
      where: { userId, status: 'pending' },
    })

    if (pendingCount >= 10) {
      const oldestQuestions = await prisma.question.findMany({
        where: { userId, status: 'pending' },
        orderBy: { createdAt: 'asc' },
        take: pendingCount - 9,
        select: { id: true },
      })

      if (oldestQuestions.length > 0) {
        await prisma.question.updateMany({
          where: { id: { in: oldestQuestions.map((q) => q.id) } },
          data: { status: 'expired' },
        })
      }
    }

    const now = new Date()
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000)

    return prisma.question.create({
      data: {
        userId,
        questionText: formatQuestionText(question, questionContext),
        suggestedAnswers: suggested_answers || [],
        status: 'pending',
        createdAt: now,
        expiresAt,
      },
      select: { id: true },
    })
  })

  return {
    question_id: questionRecord.id,
    status: 'queued',
  }
}

// ============================================================================
// ADD TASK NOTE
// ============================================================================

export async function executeAddTaskNote(
  userId: string,
  input: AddTaskNoteInput,
  options?: { apiKeyHash?: string; sourceName?: string }
): Promise<AddTaskNoteOutput> {
  const trimmedContent = input.content.trim()
  if (!trimmedContent) {
    throw new BadRequestError('Note content cannot be empty')
  }

  const noteRecord = await withDb(async (prisma) => {
    const task = await prisma.task.findUnique({
      where: { id: input.task_id },
      select: { id: true, userId: true },
    })

    if (!task || task.userId !== userId) {
      throw new NotFoundError('Task')
    }

    const noteCount = await prisma.agentNote.count({
      where: { taskId: input.task_id },
    })

    if (noteCount >= 10) {
      throw new ConflictError(
        'This task already has 10 notes. Delete an existing note before adding a new one.'
      )
    }

    let resolvedSource = input.source?.trim() || options?.sourceName || null
    if (!resolvedSource && options?.apiKeyHash) {
      const apiKey = await prisma.apiKey.findFirst({
        where: { keyHash: options.apiKeyHash, userId, status: 'active' },
        select: { name: true },
      })
      if (apiKey) {
        resolvedSource = apiKey.name
      }
    }

    return prisma.agentNote.create({
      data: {
        taskId: input.task_id,
        userId,
        content: trimmedContent,
        source: resolvedSource,
      },
      select: { id: true },
    })
  })

  return {
    note_id: noteRecord.id,
    status: 'created',
  }
}

// ============================================================================
// GET QUESTION STATUS
// ============================================================================

export interface GetQuestionStatusOutput {
  question_id: string
  question: string
  status: string
  answer: string | null
  answered_at: string | null
  created_at: string
  expires_at: string | null
}

export async function executeGetQuestionStatus(
  userId: string,
  questionId: string
): Promise<GetQuestionStatusOutput> {
  const question = await withDb(async (prisma) => {
    return prisma.question.findFirst({
      where: { id: questionId, userId },
      select: {
        id: true,
        questionText: true,
        status: true,
        answer: true,
        answeredAt: true,
        createdAt: true,
        expiresAt: true,
      },
    })
  })

  if (!question) {
    throw new NotFoundError('Question')
  }

  return {
    question_id: question.id,
    question: question.questionText,
    status: question.status,
    answer: question.answer,
    answered_at: question.answeredAt?.toISOString() || null,
    created_at: question.createdAt.toISOString(),
    expires_at: question.expiresAt?.toISOString() || null,
  }
}
