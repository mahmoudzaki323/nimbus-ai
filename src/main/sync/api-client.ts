/**
 * Sync API Client
 *
 * HTTP client for communicating with the Nimbus backend API.
 * Handles authentication, retries, and error handling.
 */

import { net } from 'electron'
import * as https from 'https'
import { getAccessToken, areTokensExpired, refreshToken } from '../auth'
import { getApiBaseUrl } from '../config'
import type {
  PrepareUploadRequest,
  PrepareUploadResponse,
  CapturesBatchRequest,
  CapturesBatchResponse,
  SyncConfig,
  WorkflowPayload,
  WorkflowUpdatePayload,
  AnalysisPayload,
  ApiUsagePayload,
  SessionResultsPayload,
  QuestionPayload,
  QuestionUpdatePayload
} from './types'

// ============================================================================
// Types
// ============================================================================

interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  errorCode?: string
  errorDetails?: Array<{ field?: string; message?: string; code?: string }>
  statusCode: number
}

interface ApiError extends Error {
  statusCode?: number
  isRetryable: boolean
}

// ============================================================================
// API Client Class
// ============================================================================

export class SyncApiClient {
  private baseUrl: string
  private timeout: number
  // Cooldown after terminal auth failure to prevent refresh spam
  private refreshCooldownUntil: number = 0
  private static REFRESH_COOLDOWN_MS = 60_000 // 60 seconds

  constructor(config: Pick<SyncConfig, 'apiBaseUrl'>) {
    this.baseUrl = config.apiBaseUrl
    this.timeout = 30000 // 30 second timeout
  }

  /**
   * Update the base URL
   */
  setBaseUrl(url: string): void {
    this.baseUrl = url
  }

  /**
   * Check if we're in a refresh cooldown period after a terminal auth failure
   */
  private isInRefreshCooldown(): boolean {
    return Date.now() < this.refreshCooldownUntil
  }

  /**
   * Try to refresh the token, with cooldown to prevent spam after terminal failures
   */
  private async tryRefreshToken(): Promise<boolean> {
    if (this.isInRefreshCooldown()) {
      return false
    }
    try {
      await refreshToken()
      // Success — clear any cooldown
      this.refreshCooldownUntil = 0
      return true
    } catch {
      // Terminal failure — enter cooldown to prevent repeated attempts
      this.refreshCooldownUntil = Date.now() + SyncApiClient.REFRESH_COOLDOWN_MS
      console.warn(`[SyncApiClient] Refresh failed, cooling down for ${SyncApiClient.REFRESH_COOLDOWN_MS / 1000}s`)
      return false
    }
  }

  /**
   * Get a valid access token, refreshing if expired or about to expire
   */
  private async getValidAccessToken(): Promise<string | null> {
    // Check if current token is expired or about to expire
    if (await areTokensExpired()) {
      console.log('[SyncApiClient] Token expired, refreshing...')
      const refreshed = await this.tryRefreshToken()
      if (!refreshed) {
        return null
      }
      console.log('[SyncApiClient] Token refreshed successfully')
    }
    return getAccessToken()
  }

  /**
   * Make an authenticated API request using Electron's net module
   */
  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    timeoutMs?: number
  ): Promise<ApiResponse<T>> {
    const result = await this.requestOnce<T>(method, path, body, timeoutMs)

    // On 401, try refreshing the token and retrying once
    if (result.statusCode === 401) {
      console.log('[SyncApiClient] Got 401, attempting token refresh...')
      const refreshed = await this.tryRefreshToken()
      if (refreshed) {
        console.log('[SyncApiClient] Token refreshed, retrying request...')
        const retryResult = await this.requestOnce<T>(method, path, body, timeoutMs)
        if (retryResult.statusCode === 401) {
          // Refresh succeeded but backend still rejects — config mismatch,
          // enter cooldown to stop the infinite loop
          this.refreshCooldownUntil = Date.now() + SyncApiClient.REFRESH_COOLDOWN_MS
          console.error('[SyncApiClient] Token refreshed but still rejected by backend — possible JWT secret mismatch. Redeploy backend?')
        }
        return retryResult
      }
      // Refresh failed or in cooldown — return the original 401
      return result
    }

    return result
  }

  /**
   * Execute a single authenticated API request
   */
  private async requestOnce<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    timeoutMs?: number
  ): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${path}`

    // Get a valid access token (refreshing if needed)
    const accessToken = await this.getValidAccessToken()
    if (!accessToken) {
      return {
        success: false,
        error: 'Not authenticated',
        statusCode: 401
      }
    }

    return new Promise((resolve) => {
      try {
        const request = net.request({
          method,
          url
        })

        // Set headers
        request.setHeader('Authorization', `Bearer ${accessToken}`)
        request.setHeader('Content-Type', 'application/json')
        request.setHeader('Accept', 'application/json')

        // Timeout handling (use override or default)
        const effectiveTimeout = timeoutMs ?? this.timeout
        const timeoutId = setTimeout(() => {
          request.abort()
          resolve({
            success: false,
            error: 'Request timeout',
            statusCode: 408
          })
        }, effectiveTimeout)

        let responseData = ''
        let statusCode = 0

        request.on('response', (response) => {
          statusCode = response.statusCode

          response.on('data', (chunk) => {
            responseData += chunk.toString()
          })

          response.on('end', () => {
            clearTimeout(timeoutId)

            try {
              const parsed = JSON.parse(responseData)

              if (statusCode >= 200 && statusCode < 300) {
                resolve({
                  success: true,
                  data: parsed.data || parsed,
                  statusCode
                })
              } else {
                const errorPayload = parsed?.error ?? null
                const errorMessage =
                  errorPayload?.message ||
                  parsed?.message ||
                  (typeof responseData === 'string' && responseData.length > 0 ? responseData : 'Request failed')
                resolve({
                  success: false,
                  data: parsed?.data,
                  error: errorMessage,
                  errorCode: errorPayload?.code,
                  errorDetails: Array.isArray(errorPayload?.details) ? errorPayload.details : undefined,
                  statusCode
                })
              }
            } catch {
              if (statusCode >= 200 && statusCode < 300) {
                resolve({
                  success: true,
                  data: undefined,
                  statusCode
                })
              } else {
                resolve({
                  success: false,
                  error: `HTTP ${statusCode}: ${responseData}`,
                  statusCode
                })
              }
            }
          })

          response.on('error', (error) => {
            clearTimeout(timeoutId)
            resolve({
              success: false,
              error: error.message,
              statusCode: 0
            })
          })
        })

        request.on('error', (error) => {
          clearTimeout(timeoutId)
          resolve({
            success: false,
            error: error.message,
            statusCode: 0
          })
        })

        // Always write a body for POST/PUT — Electron's net.request can
        // fail silently when Content-Type is set but no body is written.
        if (body !== undefined && body !== null) {
          request.write(JSON.stringify(body))
        } else if (method === 'POST' || method === 'PUT') {
          request.write('{}')
        }

        request.end()
      } catch (error) {
        const errorMsg = error instanceof Error
          ? error.message
          : `Unknown error (type=${typeof error}, value=${String(error)})`
        console.error(`[SyncApiClient] requestOnce ${method} ${path} threw:`, error)
        resolve({
          success: false,
          error: errorMsg,
          statusCode: 0
        })
      }
    })
  }

  /**
   * Check if an error is retryable
   */
  isRetryableError(statusCode: number): boolean {
    // Retry on network errors (0), timeouts (408), and server errors (5xx)
    return statusCode === 0 || statusCode === 408 || statusCode >= 500
  }

  /**
   * Request presigned URLs for screenshot uploads
   *
   * POST /captures/prepare-upload
   */
  async prepareUpload(
    request: PrepareUploadRequest
  ): Promise<ApiResponse<PrepareUploadResponse>> {
    return this.request<PrepareUploadResponse>('POST', '/captures/prepare-upload', request)
  }

  /**
   * Submit capture metadata after S3 uploads
   *
   * POST /captures/batch
   */
  async submitBatch(
    request: CapturesBatchRequest
  ): Promise<ApiResponse<CapturesBatchResponse>> {
    return this.request<CapturesBatchResponse>('POST', '/captures/batch', request)
  }

  /**
   * Get all tasks for the authenticated user
   *
   * GET /tasks
   */
  async getTasks(): Promise<ApiResponse<{
    tasks: Array<{
      id: string
      user_id: string
      name: string
      description?: string
      first_seen_at?: string
      last_seen_at?: string
      occurrence_count: number
      confidence?: number
      user_verified: boolean
      platforms?: string[]
    }>
  }>> {
    return this.request('GET', '/tasks')
  }

  /**
   * Get full detail for a single task including executions, steps, and platforms
   *
   * GET /tasks/:taskId
   */
  async getTaskDetail(taskId: string): Promise<ApiResponse<{
    task: {
      id: string
      name: string
      description: string
      confidence: number
      occurrence_count: number
      user_verified: boolean
      first_seen_at?: string
      last_seen_at?: string
      platforms: Array<{
        id: string
        name: string
        type: string
        identifiers: { bundleIds?: string[]; domains?: string[] }
        knowledge: string
      }>
    }
    agent_notes?: Array<{
      id: string
      content: string
      source: string | null
      created_at: string
    }>
    executions: Array<{
      id: string
      workflow_id: string
      workflow_name: string | null
      workflow_started_at: string
      started_at: string
      context: {
        specificGoal?: string
        inputs?: string[]
        outcome?: string
      } | null
      steps: Array<{
        id: string
        position: number
        description: string
        screenshot_url: string | null
      }>
    }>
  }>> {
    return this.request('GET', `/tasks/${taskId}`)
  }

  /**
   * Create an agent note on a task (sync from desktop to cloud).
   *
   * POST /tasks/:taskId/notes
   */
  async createTaskNote(taskId: string, noteId: string, content: string): Promise<ApiResponse<{
    id: string
    content: string
    source: string | null
    created_at: string
  }>> {
    return this.request('POST', `/tasks/${taskId}/notes`, { id: noteId, content })
  }

  /**
   * Delete an agent note from the cloud.
   *
   * DELETE /tasks/:taskId/notes/:noteId
   */
  async deleteTaskNote(taskId: string, noteId: string): Promise<ApiResponse<{ success: boolean }>> {
    return this.request('DELETE', `/tasks/${taskId}/notes/${noteId}`)
  }

  /**
   * Get all agent notes for the user (bulk sync endpoint).
   *
   * GET /agent-notes
   */
  async getAgentNotes(): Promise<ApiResponse<{
    notes: Array<{
      id: string
      task_id: string
      content: string
      source: string | null
      created_at: string
    }>
  }>> {
    return this.request('GET', '/agent-notes')
  }

  /**
   * Get all platforms for the authenticated user
   *
   * GET /platforms
   */
  async getPlatforms(): Promise<ApiResponse<{
    platforms: Array<{
      id: string
      name: string
      type: string
      identifiers: { bundleIds?: string[]; domains?: string[] }
      knowledge: string
      first_seen_at?: string
      last_seen_at?: string
      workflow_count: number
      related_tasks: Array<{ id: string; name: string; occurrence_count: number }>
    }>
  }>> {
    return this.request('GET', '/platforms')
  }

  /**
   * Rename a task
   *
   * PUT /tasks/:taskId
   */
  async updateTask(taskId: string, updates: {
    name?: string
    description?: string
    user_verified?: boolean
  }): Promise<ApiResponse<{ success: boolean }>> {
    return this.request('PUT', `/tasks/${taskId}`, updates)
  }

  /**
   * Delete a task
   *
   * DELETE /tasks/:taskId
   */
  async deleteTask(taskId: string): Promise<ApiResponse<{ success: boolean }>> {
    return this.request('DELETE', `/tasks/${taskId}`)
  }

  // ============================================================================
  // Workflow Sync Methods
  // ============================================================================

  /**
   * Create a workflow record in the cloud
   *
   * POST /workflows
   */
  async createWorkflow(
    workflow: WorkflowPayload
  ): Promise<ApiResponse<{ id: string; status: string }>> {
    return this.request<{ id: string; status: string }>('POST', '/workflows', workflow)
  }

  /**
   * Get a workflow record from the cloud
   *
   * GET /workflows/:id
   */
  async getWorkflow(id: string): Promise<ApiResponse<{
    id: string
    status: string
    startedAt: string
    endedAt?: string
    captureCount: number
    analysisCount: number
    totalTokensUsed: number
    summary?: string
    errorMessage?: string
  }>> {
    return this.request<{
      id: string
      status: string
      startedAt: string
      endedAt?: string
      captureCount: number
      analysisCount: number
      totalTokensUsed: number
      summary?: string
      errorMessage?: string
    }>('GET', `/workflows/${id}`)
  }

  /**
   * Update a workflow record in the cloud
   *
   * PUT /workflows/:id
   */
  async updateWorkflow(
    id: string,
    update: WorkflowUpdatePayload
  ): Promise<ApiResponse<{ success: boolean }>> {
    return this.request<{ success: boolean }>('PUT', `/workflows/${id}`, update)
  }

  /**
   * Delete a workflow and all related cloud data
   *
   * DELETE /workflows/:id
   */
  async deleteWorkflow(id: string): Promise<ApiResponse<{ success: boolean }>> {
    return this.request<{ success: boolean }>('DELETE', `/workflows/${id}`)
  }

  /**
   * Upload AI analyses in a batch
   *
   * POST /analyses/batch
   */
  async submitAnalysesBatch(
    analyses: AnalysisPayload[]
  ): Promise<ApiResponse<{ created: number }>> {
    return this.request<{ created: number }>('POST', '/analyses/batch', { analyses })
  }

  /**
   * Upload session results (tasks, executions, steps, platforms, join tables)
   *
   * POST /tasks/batch
   */
  async submitSessionResults(
    results: SessionResultsPayload
  ): Promise<ApiResponse<{ success: boolean }>> {
    return this.request<{ success: boolean }>('POST', '/tasks/batch', results)
  }

  /**
   * Upload a question generated by the desktop AI
   *
   * POST /questions
   */
  async submitQuestion(
    question: QuestionPayload
  ): Promise<ApiResponse<{ id: string }>> {
    return this.request<{ id: string }>('POST', '/questions', question)
  }

  /**
   * Update a question (e.g., when user answers it)
   *
   * PUT /questions/:id
   */
  async updateQuestion(
    id: string,
    update: QuestionUpdatePayload
  ): Promise<ApiResponse<{ success: boolean }>> {
    return this.request<{ success: boolean }>('PUT', `/questions/${id}`, update)
  }

  /**
   * Fetch pending cloud questions for the authenticated user.
   * Used to poll for questions created by MCP agents (nimbus_ask_user).
   *
   * GET /questions/pending
   */
  async getPendingCloudQuestions(): Promise<ApiResponse<{
    questions: Array<{
      id: string
      questionText: string
      suggestedAnswers: string[] | null
      status: string
      createdAt: string
      expiresAt: string | null
    }>
  }>> {
    return this.request('GET', '/questions/pending')
  }

  /**
   * Generic authenticated request (for chat, MCP queries, etc.)
   */
  async apiRequest<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown
  ): Promise<ApiResponse<T>> {
    return this.request<T>(method, path, body)
  }

  /**
   * Upload API usage records in a batch
   *
   * POST /api-usages/batch
   */
  async submitApiUsagesBatch(
    usages: ApiUsagePayload[]
  ): Promise<ApiResponse<{ created: number }>> {
    return this.request<{ created: number }>('POST', '/api-usages/batch', { usages })
  }

  /**
   * Get current month usage summary
   *
   * GET /usage/current
   */
  async getUsageSummary(): Promise<
    ApiResponse<{
      usedPercent: number
      quotaExceeded: boolean
      periodStart: string
      periodEnd: string
      daysRemaining: number
    }>
  > {
    return this.request('GET', '/usage/current')
  }

  /**
   * Fetch the AI API key from the backend
   *
   * @deprecated Use proxyAiRequest() instead — POST /ai/proxy keeps the key
   * server-side. This method is kept for backward compatibility but will be
   * removed in a future release.
   *
   * GET /config/ai-key
   */
  async getAiKey(): Promise<
    ApiResponse<{ key: string | null; expiresAt: string | null; quotaExceeded?: boolean; periodEnd?: string }>
  > {
    return this.request('GET', '/config/ai-key')
  }

  // ============================================================================
  // AI Model Configuration
  // ============================================================================

  /**
   * Fetch the current AI model names for Prompt A, Prompt B, and Chat.
   * Models are configured in SSM and can be changed without a redeploy.
   *
   * GET /config/ai-models
   */
  async getAiModels(): Promise<
    ApiResponse<{ promptA: string; promptB: string; chat: string }>
  > {
    return this.request('GET', '/config/ai-models')
  }

  // ============================================================================
  // Subscriptions
  // ============================================================================

  /**
   * Create a Stripe Checkout session for Pro subscription upgrade.
   * Returns a URL to open in the user's default browser.
   */
  async createCheckoutSession(): Promise<ApiResponse<{ url: string }>> {
    return this.request<{ url: string }>('POST', '/subscriptions/checkout', {})
  }

  /**
   * Create a Stripe Customer Portal session for subscription management.
   * Returns a URL to open in the user's default browser.
   */
  async createPortalSession(): Promise<ApiResponse<{ url: string }>> {
    return this.request<{ url: string }>('POST', '/subscriptions/portal', {})
  }

  /**
   * Get the current user's subscription status.
   */
  async getSubscriptionStatus(): Promise<ApiResponse<{
    plan: string
    status: string
    currentPeriodEnd?: string
  }>> {
    return this.request('GET', '/subscriptions/status')
  }

  /**
   * Proxy an AI chat completion request through the backend.
   *
   * The backend holds the AI API key and forwards the request to the
   * AI provider (xAI or Gemini). The key never reaches the desktop client.
   *
   * POST /ai/proxy
   */
  async proxyAiRequest(payload: {
    model: string
    messages: Array<{
      role: 'system' | 'user' | 'assistant'
      content: string | Array<{
        type: 'text' | 'image_url'
        text?: string
        image_url?: { url: string }
      }>
    }>
    temperature?: number
    response_format?: { type: 'json_object' | 'text' }
  }): Promise<ApiResponse<{
    id?: string
    object?: string
    model?: string
    choices: Array<{
      index: number
      message: { role: string; content: string }
      finish_reason: string
    }>
    usage?: {
      prompt_tokens: number
      completion_tokens: number
      total_tokens: number
    }
  }>> {
    // AI calls can take up to 120 seconds (matching Lambda timeout)
    return this.request('POST', '/ai/proxy', payload, 120_000)
  }

  /**
   * Upload a screenshot directly to S3 using presigned URL
   */
  async uploadToS3(
    presignedUrl: string,
    screenshotBuffer: Buffer,
    contentType: string
  ): Promise<{ success: boolean; error?: string; code?: 'UPLOAD_URL_EXPIRED' }> {
    return new Promise((resolve) => {
      try {
        if (!presignedUrl || typeof presignedUrl !== 'string') {
          resolve({ success: false, error: `Invalid presigned URL: ${typeof presignedUrl}` })
          return
        }

        // Use Node.js https module — Chromium's net/fetch both reject these presigned URLs
        const parsed = new URL(presignedUrl)
        const options: https.RequestOptions = {
          hostname: parsed.hostname,
          port: 443,
          path: parsed.pathname + parsed.search,
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
            'Content-Length': screenshotBuffer.length.toString()
          }
        }

        const timeoutId = setTimeout(() => {
          req.destroy()
          resolve({ success: false, error: 'Upload timeout' })
        }, 60000)

        const req = https.request(options, (res) => {
          clearTimeout(timeoutId)
          let body = ''
          res.on('data', (chunk) => { body += chunk })
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              resolve({ success: true })
            } else {
              const expiredToken = /ExpiredToken|Request has expired|RequestTimeTooSkewed/i.test(body)
              resolve({
                success: false,
                error: `S3 upload failed: ${res.statusCode} - ${body}`,
                code: expiredToken ? 'UPLOAD_URL_EXPIRED' : undefined
              })
            }
          })
        })

        req.on('error', (error) => {
          clearTimeout(timeoutId)
          resolve({ success: false, error: error.message })
        })

        req.write(screenshotBuffer)
        req.end()
      } catch (error) {
        resolve({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        })
      }
    })
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

let apiClientInstance: SyncApiClient | null = null

export function getSyncApiClient(config?: Pick<SyncConfig, 'apiBaseUrl'>): SyncApiClient {
  if (!apiClientInstance) {
    apiClientInstance = new SyncApiClient(
      config || { apiBaseUrl: getApiBaseUrl() }
    )
  } else if (config) {
    apiClientInstance.setBaseUrl(config.apiBaseUrl)
  }
  return apiClientInstance
}

export function createApiError(message: string, statusCode?: number): ApiError {
  const error = new Error(message) as ApiError
  error.statusCode = statusCode
  error.isRetryable =
    statusCode === undefined ||
    statusCode === 0 ||
    statusCode === 408 ||
    statusCode >= 500
  return error
}
