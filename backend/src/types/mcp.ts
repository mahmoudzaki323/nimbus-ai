/**
 * MCP API Types
 *
 * Types for the Model Context Protocol API endpoints.
 * See reasoning-refactor-spec.md Section 9 for full specification.
 */

import { z } from 'zod'

// ============================================================================
// MCP TOOL DEFINITIONS
// ============================================================================

/**
 * Tool input/output schema (JSON Schema format)
 */
export interface MCPToolSchema {
  type: 'object'
  properties: Record<string, MCPPropertySchema>
  required?: string[]
}

export interface MCPPropertySchema {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array'
  description?: string
  default?: unknown
  format?: string
  enum?: string[]
  items?: MCPPropertySchema
  properties?: Record<string, MCPPropertySchema>
}

/**
 * MCP Tool definition
 */
export interface MCPTool {
  name: string
  description: string
  inputSchema: MCPToolSchema
}

/**
 * MCP API response wrapper
 */
export interface MCPResponse<T = unknown> {
  data: T
  meta?: {
    requestId: string
    took?: number
    pagination?: {
      offset: number
      limit: number
      total: number
    }
  }
}

/**
 * MCP Error response
 */
export interface MCPError {
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}

// ============================================================================
// TEMPORAL FILTER (shared across search tools)
// ============================================================================

export interface TemporalFilter {
  after?: Date
  before?: Date
}

/** Resolve last_days/after/before into a clean { after?, before? } with Date objects */
export function resolveTemporalFilter(input: {
  after?: string
  before?: string
  last_days?: number
}): TemporalFilter {
  const filter: TemporalFilter = {}
  if (input.last_days) {
    filter.after = new Date(Date.now() - input.last_days * 24 * 60 * 60 * 1000)
  } else if (input.after) {
    filter.after = new Date(input.after)
  }
  if (input.before) {
    filter.before = new Date(input.before)
  }
  return filter
}

/** Build a Prisma-compatible date range filter. Returns {} if no temporal filter is active. */
export function buildTemporalWhere(
  temporal: TemporalFilter | undefined,
  field: string = 'lastSeenAt'
): Record<string, unknown> {
  if (!temporal?.after && !temporal?.before) return {}
  return {
    [field]: {
      ...(temporal.after ? { gte: temporal.after } : {}),
      ...(temporal.before ? { lte: temporal.before } : {}),
    },
  }
}

const temporalFilterFields = {
  after: z.string().datetime({ message: 'Invalid date format. Use ISO 8601.' }).optional()
    .describe('Only include results after this date (ISO 8601)'),
  before: z.string().datetime({ message: 'Invalid date format. Use ISO 8601.' }).optional()
    .describe('Only include results before this date (ISO 8601)'),
  last_days: z.number().int().min(1).max(365).optional()
    .describe('Only include results from the last N days (overrides "after" if both provided)'),
}

// ============================================================================
// SEARCH TASKS TYPES
// ============================================================================

export const searchTasksInputSchema = z.object({
  query: z.string().max(1000).optional().default('').describe('Natural language search query (omit to list recent)'),
  platform_filter: z.string().max(200).optional().describe('Filter by platform name'),
  limit: z.number().int().min(1).max(20).optional().default(5).describe('Max results to return'),
  ...temporalFilterFields,
})

export type SearchTasksInput = z.infer<typeof searchTasksInputSchema>

export interface SearchTasksOutput {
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

// ============================================================================
// SEARCH WORKFLOWS TYPES
// ============================================================================

export const searchWorkflowsInputSchema = z.object({
  query: z.string().max(1000).optional().default('').describe('Natural language query for matching workflows (omit to list recent)'),
  limit: z.number().int().min(1).max(20).optional().default(5).describe('Max results to return'),
  ...temporalFilterFields,
})

export type SearchWorkflowsInput = z.infer<typeof searchWorkflowsInputSchema>

export interface SearchWorkflowsOutput {
  workflows: Array<{
    id: string
    name: string
    status: string
    started_at: string
    ended_at: string | null
    summary: string | null
    capture_count: number
    analysis_count: number
    top_tasks: Array<{
      id: string
      name: string
    }>
  }>
  total_matches: number
}

// ============================================================================
// GET WORKFLOW TYPES
// ============================================================================

export const getWorkflowInputSchema = z.object({
  workflow_id: z.string().uuid().describe('UUID of the workflow'),
})

export type GetWorkflowInput = z.infer<typeof getWorkflowInputSchema>

export interface GetWorkflowOutput {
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
  tasks: Array<{
    id: string
    name: string
    description: string
  }>
}

// ============================================================================
// GET TASK TYPES
// ============================================================================

export const getTaskInputSchema = z.object({
  task_id: z.string().uuid().describe('UUID of the task'),
  include_executions: z
    .number()
    .int()
    .min(1)
    .max(5)
    .optional()
    .default(2)
    .describe('Number of recent executions to include (1-5, default 2). Each execution includes steps with screenshot URLs.'),
})

export type GetTaskInput = z.infer<typeof getTaskInputSchema>

export interface GetTaskOutput {
  task: {
    id: string
    name: string
    description: string
    confidence: number
    occurrence_count: number
    platforms: Array<{
      id: string
      name: string
      knowledge: string
    }>
  }
  agent_notes: Array<{
    id: string
    content: string
    source: string | null
    created_at: string
  }>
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

// ============================================================================
// SEARCH PLATFORMS TYPES
// ============================================================================

export const searchPlatformsInputSchema = z.object({
  query: z.string().max(1000).optional().default('').describe('Platform name or natural language query (omit to list recent)'),
  limit: z.number().int().min(1).max(20).optional().default(5).describe('Max results to return'),
  ...temporalFilterFields,
})

export type SearchPlatformsInput = z.infer<typeof searchPlatformsInputSchema>

export interface SearchPlatformsOutput {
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

// ============================================================================
// ASK USER TYPES
// ============================================================================

export const askUserInputSchema = z.object({
  question: z.string().min(1).max(1000).describe('Question to ask the user'),
  context: z.string().max(5000).optional().describe("Why you're asking"),
  suggested_answers: z
    .array(z.string().max(500))
    .max(5)
    .optional()
    .describe('Suggested quick responses'),
})

export type AskUserInput = z.infer<typeof askUserInputSchema>

export interface AskUserOutput {
  question_id: string
  status: 'queued'
}

// ============================================================================
// ADD TASK NOTE TYPES
// ============================================================================

export const addTaskNoteInputSchema = z.object({
  task_id: z.string().uuid().describe('UUID of the task to add a note to'),
  content: z.string().min(1).max(1000).describe('A gotcha, workaround, or non-obvious tip for future agents'),
  source: z.string().max(255).optional().describe('Who is leaving this note (e.g. "cursor", "claude-desktop"). Auto-filled from API key name if omitted.'),
})

export type AddTaskNoteInput = z.infer<typeof addTaskNoteInputSchema>

export interface AddTaskNoteOutput {
  note_id: string
  status: 'created'
}

// ============================================================================
// RATE LIMITING TYPES
// ============================================================================

export interface RateLimitInfo {
  remaining: number
  limit: number
  reset: number // Unix timestamp
}

export interface RateLimitCheck {
  allowed: boolean
  info: RateLimitInfo
}

// ============================================================================
// MCP USAGE TRACKING TYPES
// ============================================================================

export interface MCPUsageRecord {
  userId: string
  tool: string
  timestamp: Date
  responseTimeMs: number
  success: boolean
  errorCode?: string
}

// ============================================================================
// TEMPORAL FILTER JSON SCHEMA (shared across search tool manifests)
// ============================================================================

const temporalProperties: Record<string, MCPPropertySchema> = {
  after: {
    type: 'string',
    description: 'Only include results after this date (ISO 8601, e.g. "2026-02-20T00:00:00Z")',
  },
  before: {
    type: 'string',
    description: 'Only include results before this date (ISO 8601)',
  },
  last_days: {
    type: 'number',
    description: 'Only include results from the last N days (e.g. 7 for last week). Overrides "after" if both provided.',
  },
}

// ============================================================================
// TOOL MANIFEST
// ============================================================================

export const MCP_TOOLS: MCPTool[] = [
  {
    name: 'nimbus_search_tasks',
    description:
      'Search how the user does something. A "task" is a recurring action the user performs — like "submit an expense report", "onboard a new vendor", or "schedule a meeting". Search by the action, NOT by the subject matter it\'s applied to. Good queries: "submit an expense report", "schedule a meeting", "update the forecast". Bad queries: "Q3 budget", "week 7 readings", "client proposal". Returns task names, descriptions, and platforms. Pass a task_id to nimbus_get_task for the full playbook with steps, screenshots, and platform knowledge. Leave query blank to browse the user\'s most recent tasks. Supports time filtering with after, before, or last_days.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The action to search for — use a verb phrase like "submit an expense report" or "schedule a meeting", not a topic like "Q3 budget" or "week 7". Leave blank to browse recent tasks.',
        },
        platform_filter: {
          type: 'string',
          description: 'Filter results by platform name (e.g., "SAP Concur", "Salesforce")',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default 5, max 20)',
        },
        ...temporalProperties,
      },
    },
  },
  {
    name: 'nimbus_get_task',
    description:
      'Get the full playbook for a task. Returns everything needed to replicate or understand it: description, platform-specific knowledge (how to navigate each app), agent notes (tips from previous agents about gotchas and workarounds), and recent executions with step-by-step screenshots showing exactly how the user performed it. Includes 2 recent executions by default — set include_executions (1-5) to control how many.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: {
          type: 'string',
          description: 'UUID of the task to retrieve',
        },
        include_executions: {
          type: 'number',
          description:
            'Number of recent executions to include (1-5, default 2). Each execution includes steps with screenshot URLs.',
        },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'nimbus_search_workflows',
    description:
      'Search the user\'s recording sessions. Each workflow is one recorded block of work — everything the user did between pressing Record and Stop. Use this to find a specific session (e.g., "setting up the new hire\'s accounts" or "yesterday\'s budget review"), or browse recent activity with time filters like last_days. Returns session summary, capture/analysis counts, and the top tasks identified. Pass a workflow_id to nimbus_get_workflow for the full task breakdown.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Natural language query for matching workflows (optional when using time filters)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default 5, max 20)',
        },
        ...temporalProperties,
      },
    },
  },
  {
    name: 'nimbus_get_workflow',
    description:
      'Get a high-level overview of a recording session — which tasks the user performed, in what order, with brief descriptions and the platforms involved. Use this to understand what happened in a session without the fine details. To drill into a specific task\'s steps and screenshots, pass its task_id to nimbus_get_task. Requires a workflow_id from nimbus_search_workflows.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: {
          type: 'string',
          description: 'UUID of the workflow to retrieve',
        },
      },
      required: ['workflow_id'],
    },
  },
  {
    name: 'nimbus_search_platforms',
    description:
      'Before operating in any app or website on the user\'s behalf, check here first. Returns the full accumulated knowledge Nimbus has about the platform -- how to navigate it, where things are, UI quirks -- along with every task the user has performed on it and usage history. Even if no matching task exists for what the user is asking, the platform knowledge tells you how the app works from the user\'s perspective so you don\'t go in blind. Also useful for discovering what the user does on a given platform when you\'re unsure which task to look up. Supports time filtering with after, before, or last_days.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Platform name or natural language query (optional when using time filters)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default 5, max 20)',
        },
        ...temporalProperties,
      },
    },
  },
  {
    name: 'nimbus_ask_user',
    description:
      'Ask the user a question when Nimbus data alone isn\'t enough. Delivered as a notification in the Nimbus desktop app. This is async — poll nimbus_get_question_status for their answer. Only use this after checking tasks, workflows, and platforms first.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'Question to ask the user',
        },
        context: {
          type: 'string',
          description: "Why you're asking this question",
        },
        suggested_answers: {
          type: 'array',
          description: 'Suggested quick responses (max 5)',
          items: { type: 'string' },
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'nimbus_get_question_status',
    description:
      'Poll for the user\'s answer to a question sent via nimbus_ask_user. Returns status (pending/answered/expired/dismissed) and the answer text if they responded. Pass the question_id from the nimbus_ask_user response.',
    inputSchema: {
      type: 'object',
      properties: {
        question_id: {
          type: 'string',
          description: 'Question ID from nimbus_ask_user response (UUID format)',
        },
      },
      required: ['question_id'],
    },
  },
  {
    name: 'nimbus_add_task_note',
    description:
      'Leave a note on a task for future agents. Only use this when you hit something unexpected — a workaround, a gotcha, a broken approach, or something non-obvious that would save the next agent time. Do NOT leave notes for straightforward tasks that went smoothly. Future agents see these notes via nimbus_get_task. Example: "Clipboard API is blocked in NotebookLM — use document.execCommand(\'insertText\') instead."',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: {
          type: 'string',
          description: 'UUID of the task to add a note to',
        },
        content: {
          type: 'string',
          description: 'A gotcha, workaround, or non-obvious tip for future agents (max 1000 chars)',
        },
        source: {
          type: 'string',
          description: 'Who is leaving this note (e.g. "cursor", "claude-desktop"). Auto-filled from API key name if omitted.',
        },
      },
      required: ['task_id', 'content'],
    },
  },
]
