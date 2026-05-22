/**
 * Nimbus API Client
 *
 * HTTP client for the Nimbus MCP REST API.
 */

import fetch from 'node-fetch'
import type {
  NimbusResponse,
  NimbusError,
  SearchTasksInput,
  SearchTasksOutput,
  SearchWorkflowsInput,
  SearchWorkflowsOutput,
  GetTaskInput,
  GetTaskOutput,
  SearchPlatformsInput,
  SearchPlatformsOutput,
  GetWorkflowInput,
  GetWorkflowOutput,
  AskUserInput,
  AskUserOutput,
  QuestionStatus,
  AddTaskNoteInput,
  AddTaskNoteOutput,
} from './types.js'

// Default MCP API URL — requires NIMBUS_API_URL env var or explicit URL in constructor
const DEFAULT_API_URL = 'https://api.nimbusai.cloud/mcp/v1'

export class NimbusAPIError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message)
    this.name = 'NimbusAPIError'
  }
}

export class NimbusClient {
  private apiUrl: string
  private apiKey: string

  constructor(apiKey: string, apiUrl?: string) {
    if (!apiKey) {
      throw new Error('NIMBUS_API_KEY is required')
    }
    this.apiKey = apiKey
    this.apiUrl = apiUrl || process.env.NIMBUS_API_URL || DEFAULT_API_URL
  }

  private async request<T>(
    endpoint: string,
    method: 'GET' | 'POST' = 'POST',
    body?: unknown
  ): Promise<T> {
    const url = `${this.apiUrl}${endpoint}`

    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': this.apiKey,
        'User-Agent': 'nimbus-mcp/1.2.1',
      },
      body: body ? JSON.stringify(body) : undefined,
    })

    const json = await response.json()

    if (!response.ok) {
      const error = json as NimbusError
      throw new NimbusAPIError(
        error.error?.code || 'UNKNOWN_ERROR',
        error.error?.message || 'An unknown error occurred',
        error.error?.details
      )
    }

    return (json as NimbusResponse<T>).data
  }

  async searchTasks(input: SearchTasksInput): Promise<SearchTasksOutput> {
    return this.request<SearchTasksOutput>('/tools/nimbus_search_tasks', 'POST', input)
  }

  async searchWorkflows(input: SearchWorkflowsInput): Promise<SearchWorkflowsOutput> {
    return this.request<SearchWorkflowsOutput>('/tools/nimbus_search_workflows', 'POST', input)
  }

  async getTask(input: GetTaskInput): Promise<GetTaskOutput> {
    return this.request<GetTaskOutput>('/tools/nimbus_get_task', 'POST', input)
  }

  async searchPlatforms(input: SearchPlatformsInput): Promise<SearchPlatformsOutput> {
    return this.request<SearchPlatformsOutput>('/tools/nimbus_search_platforms', 'POST', input)
  }

  async getWorkflow(input: GetWorkflowInput): Promise<GetWorkflowOutput> {
    return this.request<GetWorkflowOutput>('/tools/nimbus_get_workflow', 'POST', input)
  }

  async askUser(input: AskUserInput): Promise<AskUserOutput> {
    return this.request<AskUserOutput>('/tools/nimbus_ask_user', 'POST', input)
  }

  async getQuestionStatus(questionId: string): Promise<QuestionStatus> {
    return this.request<QuestionStatus>(`/questions/${questionId}`, 'GET')
  }

  async addTaskNote(input: AddTaskNoteInput): Promise<AddTaskNoteOutput> {
    return this.request<AddTaskNoteOutput>('/tools/nimbus_add_task_note', 'POST', input)
  }
}
