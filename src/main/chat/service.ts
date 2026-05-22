/**
 * Chat Service
 *
 * Orchestrates the conversational AI chat:
 * 1. Retrieves relevant data from backend (tasks + platforms)
 * 2. Builds a prompt with the retrieved context
 * 3. Calls AI to generate a natural language response
 * 4. Parses references from the response
 */

import { randomUUID } from 'crypto'
import { AIClient, AIProxyClient, AIAuthError } from '../ai/ai-client'
import { getModelForChat } from '../ai/model-config'
import { getAiKeyManager } from '../sync/ai-key-manager'
import { getSyncApiClient } from '../sync/api-client'
import * as storage from '../storage'
import { buildSystemPrompt, parseReferences } from './prompts'
import type {
  ChatMessage,
  ChatResponse,
  ChatStreamResult,
  RetrievedContext,
  RetrievedWorkflow,
  RetrievedWorkflowDetail,
  RetrievedWorkflowOption,
  RetrievedTask,
  RetrievedPlatform,
} from './types'
import type { ChatMessage as AIChatMessage } from '../ai/ai-client'

interface ContextRetrievalResult {
  context: RetrievedContext
  workflowOptions: RetrievedWorkflowOption[]
  selectedWorkflowId: string | null
  workflowSelectionSuggested: boolean
}

interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  statusCode: number
}

// ============================================================================
// Chat Service
// ============================================================================

class ChatService {
  private aiClient: AIClient | AIProxyClient | null = null

  /**
   * Process a user message: retrieve context, call AI, return response.
   */
  async processMessage(
    userMessage: string,
    history: ChatMessage[],
    selectedWorkflowId?: string | null
  ): Promise<ChatResponse> {
    try {
      // Ensure AI client is ready
      await this.ensureAiClient()

      // 1. Retrieve relevant data from backend
      const contextResult = await this.retrieveContext(userMessage, selectedWorkflowId)
      const context = contextResult.context

      // 2. Build the system prompt with context
      const systemPrompt = buildSystemPrompt(context)

      // 3. Build AI messages from chat history
      const aiMessages = this.buildAiMessages(history, userMessage)

      // 4. Call AI
      const result = await this.aiClient!.analyze({
        systemPrompt,
        messages: aiMessages,
        responseFormat: 'text',
        model: getModelForChat(),
      })

      // 5. Parse references from response
      const { cleanContent, references } = parseReferences(result.content, context)

      const assistantMessage: ChatMessage = {
        id: randomUUID(),
        role: 'assistant',
        content: cleanContent,
        timestamp: Date.now(),
        references: references.length > 0 ? references : undefined,
      }

      console.log(
        `[Chat] Response generated in ${result.latencyMs}ms (${result.usage.totalTokens} tokens, ${references.length} refs)`
      )

      return {
        success: true,
        message: assistantMessage,
        workflowOptions: contextResult.workflowOptions,
        selectedWorkflowId: contextResult.selectedWorkflowId,
        workflowSelectionSuggested: contextResult.workflowSelectionSuggested,
        workflowDigest: {
          total: context.workflows.length,
          workflows: context.workflows
        },
        selectedWorkflowDetail: context.selectedWorkflow
      }
    } catch (error) {
      console.error('[Chat] Error processing message:', error)

      // Handle auth errors by refreshing key and retrying once
      if (error instanceof AIAuthError) {
        try {
          const aiKeyManager = getAiKeyManager()
          // Reset client so ensureAiClient() re-creates it
          this.aiClient = null
          await aiKeyManager.refreshKey()
          await this.ensureAiClient()

          // Retry the request
          return this.processMessage(userMessage, history, selectedWorkflowId)
        } catch {
          return {
            success: false,
            error: 'Authentication failed. Please sign in again.',
          }
        }
      }

      const errorMessage =
        error instanceof Error ? error.message : 'An unexpected error occurred'
      return { success: false, error: errorMessage }
    }
  }

  /**
   * Stream a response: retrieve context, then stream AI tokens.
   *
   * Yields string chunks as they arrive from the AI provider.
   * The generator's return value contains the final metadata
   * (clean content with references parsed, context result).
   */
  async *processMessageStream(
    userMessage: string,
    history: ChatMessage[],
    selectedWorkflowId?: string | null
  ): AsyncGenerator<string, ChatStreamResult, unknown> {
    // Steps 1-3 are identical to processMessage
    await this.ensureAiClient()
    const contextResult = await this.retrieveContext(userMessage, selectedWorkflowId)
    const context = contextResult.context
    const systemPrompt = buildSystemPrompt(context)
    const aiMessages = this.buildAiMessages(history, userMessage)

    // Step 4: Stream AI response
    const generator = this.aiClient!.analyzeStream({
      systemPrompt,
      messages: aiMessages,
      responseFormat: 'text',
      model: getModelForChat(),
    })

    let analyzeResult: { content: string; usage: { inputTokens: number; outputTokens: number; totalTokens: number }; latencyMs: number } | undefined

    // Forward each chunk from the AI client
    while (true) {
      const iterResult = await generator.next()
      if (iterResult.done) {
        analyzeResult = iterResult.value
        break
      }
      yield iterResult.value
    }

    // Step 5: Parse references from complete content
    const { cleanContent, references } = parseReferences(analyzeResult!.content, context)

    console.log(
      `[Chat] Stream response generated in ${analyzeResult!.latencyMs}ms (${analyzeResult!.usage.totalTokens} tokens, ${references.length} refs)`
    )

    return {
      cleanContent,
      references,
      analyzeResult: analyzeResult!,
      contextResult,
    }
  }

  /**
   * Reset the AI client (e.g. after auth error, to force re-initialization).
   */
  resetClient(): void {
    this.aiClient = null
  }

  // --------------------------------------------------------------------------
  // Private helpers
  // --------------------------------------------------------------------------

  private async ensureAiClient(): Promise<void> {
    if (this.aiClient) return

    const aiKeyManager = getAiKeyManager()

    if (aiKeyManager.useProxy) {
      // Proxy mode (C-7): route AI requests through backend POST /ai/proxy.
      // The raw API key never reaches the desktop client.
      const proxyClient = new AIProxyClient()
      const apiClient = aiKeyManager.getProxyApiClient()
      proxyClient.setApiClient(apiClient)
      this.aiClient = proxyClient
    } else {
      // Direct mode (legacy): fetch raw key and call provider directly
      const apiKey = await aiKeyManager.getKey()
      this.aiClient = new AIClient(apiKey)
    }
  }

  /**
   * Retrieve relevant cloud and local context for chat.
   */
  private async retrieveContext(
    query: string,
    selectedWorkflowId?: string | null
  ): Promise<ContextRetrievalResult> {
    const apiClient = getSyncApiClient()
    const normalizedSelectedWorkflowId = selectedWorkflowId ?? null
    const workflowIntent = this.isWorkflowIntent(query)
    const shouldFetchWorkflowCloudData = workflowIntent || Boolean(normalizedSelectedWorkflowId)

    // Search cloud data in parallel. Workflow-specific lookups are gated by intent/selection.
    const [tasksResult, platformsResult, cloudWorkflowsResult] = await Promise.all([
      this.requestWithTimeout<{ tasks: RetrievedTask[]; total_matches: number }>(
        () =>
          apiClient.apiRequest<{ tasks: RetrievedTask[]; total_matches: number }>(
            'POST',
            '/mcp/v1/tools/nimbus_search_tasks',
            { query, limit: 5 }
          ),
        10000,
        'nimbus_search_tasks'
      ),
      this.requestWithTimeout<{ platforms: RetrievedPlatform[]; total_matches: number }>(
        () =>
          apiClient.apiRequest<{ platforms: RetrievedPlatform[]; total_matches: number }>(
            'POST',
            '/mcp/v1/tools/nimbus_search_platforms',
            { query, limit: 3 }
          ),
        10000,
        'nimbus_search_platforms'
      ),
      shouldFetchWorkflowCloudData
        ? this.requestWithTimeout<{
            workflows: Array<{
              id: string
              name: string
              status: string
              started_at: string
              ended_at: string | null
              summary: string | null
              capture_count: number
              analysis_count: number
            }>
            total_matches: number
          }>(
            () =>
              apiClient.apiRequest<{
                workflows: Array<{
                  id: string
                  name: string
                  status: string
                  started_at: string
                  ended_at: string | null
                  summary: string | null
                  capture_count: number
                  analysis_count: number
                }>
                total_matches: number
              }>('POST', '/mcp/v1/tools/nimbus_search_workflows', { query, limit: 6 }),
            12000,
            'nimbus_search_workflows'
          )
        : Promise.resolve({
            success: true,
            statusCode: 200,
            data: {
              workflows: [],
              total_matches: 0
            }
          } as ApiResponse<{
            workflows: Array<{
              id: string
              name: string
              status: string
              started_at: string
              ended_at: string | null
              summary: string | null
              capture_count: number
              analysis_count: number
            }>
            total_matches: number
          }>)
    ])

    this.logContextRequestFailure('nimbus_search_tasks', tasksResult)
    this.logContextRequestFailure('nimbus_search_platforms', platformsResult)
    if (shouldFetchWorkflowCloudData) {
      this.logContextRequestFailure('nimbus_search_workflows', cloudWorkflowsResult)
    }

    const tasks = tasksResult.success && tasksResult.data?.tasks ? tasksResult.data.tasks : []
    const platforms =
      platformsResult.success && platformsResult.data?.platforms ? platformsResult.data.platforms : []
    const workflows: RetrievedWorkflow[] =
      cloudWorkflowsResult.success && cloudWorkflowsResult.data?.workflows
        ? cloudWorkflowsResult.data.workflows.map((workflow) => ({
            id: workflow.id,
            name: workflow.name,
            status: this.normalizeWorkflowStatus(workflow.status),
            started_at: this.parseDateToMilliseconds(workflow.started_at),
            ended_at: workflow.ended_at ? this.parseDateToMilliseconds(workflow.ended_at) : null,
            capture_count: workflow.capture_count,
            analysis_count: workflow.analysis_count,
            summary: workflow.summary,
            source: 'cloud'
          }))
        : []

    const workflowOptions: RetrievedWorkflowOption[] = workflows.map((w) => ({
      id: w.id,
      name: w.name,
      started_at: w.started_at,
      ended_at: w.ended_at,
      capture_count: w.capture_count,
      analysis_count: w.analysis_count,
      status: w.status
    }))

    const effectiveWorkflowId =
      normalizedSelectedWorkflowId ??
      (workflowIntent && workflowOptions.length === 1 ? workflowOptions[0].id : null)

    const selectedWorkflow = effectiveWorkflowId
      ? this.getSelectedWorkflowDetail(effectiveWorkflowId, workflows.find((w) => w.id === effectiveWorkflowId) ?? null)
      : null

    console.log(
      `[Chat] Retrieved ${tasks.length} tasks, ${platforms.length} platforms, ${workflows.length} workflows for query: "${query}"`
    )

    return {
      context: {
        tasks,
        platforms,
        analyses: [],
        workflows,
        selectedWorkflow
      },
      workflowOptions,
      selectedWorkflowId: effectiveWorkflowId,
      workflowSelectionSuggested: workflowIntent && workflowOptions.length > 0 && !effectiveWorkflowId
    }
  }

  private requestWithTimeout<T>(
    requestFactory: () => Promise<ApiResponse<T>>,
    timeoutMs: number,
    requestName: string
  ): Promise<ApiResponse<T>> {
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null

    const timeoutPromise = new Promise<ApiResponse<T>>((resolve) => {
      timeoutHandle = setTimeout(() => {
        resolve({
          success: false,
          error: `${requestName} timed out after ${timeoutMs}ms`,
          statusCode: 408
        })
      }, timeoutMs)
    })

    return Promise.race([requestFactory(), timeoutPromise])
      .then((result) => {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle)
        }
        return result
      })
      .catch((error) => {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle)
        }
        return {
          success: false,
          error: error instanceof Error ? error.message : `${requestName} failed`,
          statusCode: 0
        }
      })
  }

  private logContextRequestFailure<T>(requestName: string, result: ApiResponse<T>): void {
    if (result.success) {
      return
    }

    const statusCode = result.statusCode ?? 0
    const errorMessage = result.error ?? 'unknown error'
    console.warn(`[Chat] ${requestName} failed (status=${statusCode}): ${errorMessage}`)
  }

  private parseDateToMilliseconds(value: string): number {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : Date.now()
  }

  /**
   * Convert chat history + new message into AI message format.
   */
  private buildAiMessages(
    history: ChatMessage[],
    currentMessage: string
  ): AIChatMessage[] {
    const messages: AIChatMessage[] = []

    // Include history (last 20 messages max to avoid token overflow)
    const recentHistory = history.slice(-20)
    for (const msg of recentHistory) {
      messages.push({
        role: msg.role === 'user' ? 'user' : 'assistant',
        content: msg.content,
      })
    }

    // Add current message
    messages.push({ role: 'user', content: currentMessage })

    return messages
  }

  private isWorkflowIntent(query: string): boolean {
    const normalized = query.toLowerCase()

    // High-confidence explicit references.
    if (/\[\[workflow:[^\]]+\]\]/.test(query)) {
      return true
    }
    if (/\bmy (workflow|workflows|session|sessions|recording|recordings)\b/.test(normalized)) {
      return true
    }

    // Common false positives where "workflow/tools/analyze" are generic, not Nimbus-recording intent.
    const negativePatterns = [
      /\bworkflow for\b/,
      /\bhow did i do\b/,
      /\btools? for\b/,
      /\banaly[sz]e (my|the) (performance|results|data)\b/
    ]
    if (negativePatterns.some((pattern) => pattern.test(normalized))) {
      return false
    }

    const positivePatterns = [
      /\b(workflow|workflows|session|sessions|recording|recordings)\b/,
      /\bmy tools?\b/,
      /\bwhat tools? did i\b/,
      /\bwhat did i (record|capture|do)\b/,
      /\bshow me (my|the) (workflow|session|recording)\b/,
      /\btell me about my workflows?\b/,
      /\bwhich workflow\b/
    ]
    return positivePatterns.some((pattern) => pattern.test(normalized))
  }

  private normalizeWorkflowStatus(
    status: string | null | undefined
  ): RetrievedWorkflowOption['status'] {
    if (status === 'recording' || status === 'processing' || status === 'completed' || status === 'error') {
      return status
    }
    return 'unknown'
  }

  private getSelectedWorkflowDetail(
    workflowId: string,
    workflow: RetrievedWorkflow | null
  ): RetrievedWorkflowDetail | null {
    try {
      const detail = storage.getWorkflowDetail(workflowId)
      if (!workflow) {
        return null
      }

      return {
        workflow,
        tasks: detail.tasks.map((task) => ({
          id: task.id,
          name: task.name,
          description: task.description,
          confidence: task.confidence
        })),
        platforms: detail.platforms.map((platform) => ({
          id: platform.id,
          name: platform.name,
          type: platform.type,
          knowledge: platform.knowledge
        })),
        analyses: detail.analyses.map((analysis) => ({
          id: analysis.id,
          understanding: analysis.understanding,
          confidence: analysis.confidence,
          created_at: analysis.created_at
        })),
        questions: detail.questions.map((question) => ({
          id: question.id,
          question_text: question.question_text,
          status: question.status
        }))
      }
    } catch (error) {
      console.error(`[Chat] Failed to load selected workflow detail (${workflowId}):`, error)
      return null
    }
  }
}

// ============================================================================
// Singleton
// ============================================================================

let chatServiceInstance: ChatService | null = null

export function getChatService(): ChatService {
  if (!chatServiceInstance) {
    chatServiceInstance = new ChatService()
  }
  return chatServiceInstance
}
