/**
 * Nimbus MCP Server Types
 *
 * These types match the Nimbus REST API responses.
 */

// ============================================================================
// API RESPONSE WRAPPER
// ============================================================================

export interface NimbusResponse<T> {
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

export interface NimbusError {
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}

// ============================================================================
// SEARCH TASKS
// ============================================================================

export interface SearchTasksInput {
  query?: string
  platform_filter?: string
  limit?: number
  after?: string
  before?: string
  last_days?: number
}

export interface TaskResult {
  id: string
  name: string
  description: string
  confidence: number
  occurrence_count: number
  last_performed: string | null
  platforms: string[]
}

export interface SearchTasksOutput {
  tasks: TaskResult[]
  total_matches: number
}

// ============================================================================
// SEARCH WORKFLOWS
// ============================================================================

export interface SearchWorkflowsInput {
  query?: string
  limit?: number
  after?: string
  before?: string
  last_days?: number
}

export interface WorkflowResult {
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
}

export interface SearchWorkflowsOutput {
  workflows: WorkflowResult[]
  total_matches: number
}

// ============================================================================
// GET TASK
// ============================================================================

export interface GetTaskInput {
  task_id: string
  include_executions?: number
}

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
// ADD TASK NOTE
// ============================================================================

export interface AddTaskNoteInput {
  task_id: string
  content: string
  source?: string
}

export interface AddTaskNoteOutput {
  note_id: string
  status: 'created'
}

// ============================================================================
// SEARCH PLATFORMS
// ============================================================================

export interface SearchPlatformsInput {
  query?: string
  limit?: number
  after?: string
  before?: string
  last_days?: number
}

export interface PlatformResult {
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
}

export interface SearchPlatformsOutput {
  platforms: PlatformResult[]
  total_matches: number
}

// ============================================================================
// GET WORKFLOW
// ============================================================================

export interface GetWorkflowInput {
  workflow_id: string
}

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
// ASK USER
// ============================================================================

export interface AskUserInput {
  question: string
  context?: string
  suggested_answers?: string[]
}

export interface AskUserOutput {
  question_id: string
  status: 'queued'
}

// ============================================================================
// GET QUESTION STATUS
// ============================================================================

export interface QuestionStatus {
  question_id: string
  question: string
  status: 'pending' | 'answered' | 'expired' | 'dismissed'
  answer: string | null
  answered_at: string | null
  created_at: string
  expires_at: string | null
}
