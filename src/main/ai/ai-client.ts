/**
 * AI Client (Desktop)
 *
 * Supports multiple AI providers (Grok, Gemini) via OpenAI SDK compatibility.
 * Provider is selected via the AI_PROVIDER env var ("grok" or "gemini").
 *
 * This is a standalone module with no dependencies on other new code —
 * only the OpenAI SDK and standard Node.js APIs.
 */

import OpenAI from 'openai'
import { createLogger } from '../lib/logger'
import { PerfTimer } from '../lib/perf'

const log = createLogger('ai-client')

// ============================================================================
// Provider Configuration
// ============================================================================

export type AIProvider = 'grok' | 'gemini'

interface ProviderConfig {
  baseURL: string
  model: string
  rateLimitPerMin: number
  pricing: { inputPer1M: number; outputPer1M: number }
}

const PROVIDER_CONFIGS: Record<AIProvider, ProviderConfig> = {
  grok: {
    baseURL: 'https://api.x.ai/v1',
    model: 'grok-4-1-fast',
    rateLimitPerMin: 480,
    pricing: { inputPer1M: 0.20, outputPer1M: 0.50 },
  },
  gemini: {
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    model: 'gemini-3-flash-preview',
    rateLimitPerMin: 1000,
    pricing: { inputPer1M: 0.5, outputPer1M: 3.00 },
  },
}

/**
 * Read the active AI provider from the AI_PROVIDER env var.
 * Defaults to "grok" if not set or invalid.
 */
export function getActiveProvider(): AIProvider {
  const env = process.env.AI_PROVIDER?.toLowerCase()
  if (env === 'gemini') return 'gemini'
  return 'grok'
}

/**
 * Get the config for the active provider.
 */
export function getActiveProviderConfig(): ProviderConfig & { provider: AIProvider } {
  const provider = getActiveProvider()
  return { ...PROVIDER_CONFIGS[provider], provider }
}

// ============================================================================
// General Configuration
// ============================================================================

const DEFAULT_TEMPERATURE = 0.3
const MAX_RETRIES = 3

/** Exponential backoff delays: 1s → 2s → 4s */
const RETRY_DELAYS_MS = [1000, 2000, 4000]

// ============================================================================
// Error Types
// ============================================================================

export class AIApiError extends Error {
  public readonly statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.name = 'AIApiError'
    this.statusCode = statusCode
  }
}

export class AIRateLimitError extends AIApiError {
  public readonly retryAfterMs: number

  constructor(message: string, retryAfterMs: number) {
    super(message, 429)
    this.name = 'AIRateLimitError'
    this.retryAfterMs = retryAfterMs
  }
}

export class AIAuthError extends AIApiError {
  constructor(message: string, statusCode: number = 401) {
    super(message, statusCode)
    this.name = 'AIAuthError'
  }
}

export class AIQuotaExceededError extends AIApiError {
  public readonly periodEnd: string

  constructor(message: string, periodEnd: string) {
    super(message, 429)
    this.name = 'AIQuotaExceededError'
    this.periodEnd = periodEnd
  }
}

// ============================================================================
// Types
// ============================================================================

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ChatMessageContent[]
}

export type ChatMessageContent =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface ImageAttachment {
  base64: string
  mediaType: 'image/webp'
}

export interface AnalyzeParams {
  systemPrompt: string
  messages: ChatMessage[]
  images?: ImageAttachment[]
  responseFormat?: 'text' | 'json'
  /** Override the default model for this call (e.g., per-prompt model from backend config). */
  model?: string
}

export interface AnalyzeResult {
  content: string
  usage: {
    inputTokens: number
    outputTokens: number
    totalTokens: number
  }
  latencyMs: number
}

// ============================================================================
// Rate Limiter
// ============================================================================

class RateLimiter {
  private timestamps: number[] = []
  private readonly maxPerMin: number

  constructor(maxPerMin: number = 480) {
    this.maxPerMin = maxPerMin
  }

  canProceed(): boolean {
    this.cleanup()
    return this.timestamps.length < this.maxPerMin
  }

  record(): void {
    this.timestamps.push(Date.now())
  }

  getResetTimeMs(): number {
    if (this.timestamps.length === 0) return 0
    const oldest = Math.min(...this.timestamps)
    return Math.max(0, oldest + 60000 - Date.now())
  }

  private cleanup(): void {
    const cutoff = Date.now() - 60000
    this.timestamps = this.timestamps.filter((t) => t > cutoff)
  }
}

// ============================================================================
// AI Client
// ============================================================================

export class AIClient {
  private client: OpenAI
  private rateLimiter: RateLimiter
  public readonly provider: AIProvider
  public readonly model: string

  constructor(apiKey: string, provider?: AIProvider) {
    this.provider = provider ?? getActiveProvider()
    const config = PROVIDER_CONFIGS[this.provider]
    this.model = config.model
    this.rateLimiter = new RateLimiter(config.rateLimitPerMin)
    this.client = new OpenAI({
      apiKey,
      baseURL: config.baseURL,
      fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
        const res = await globalThis.fetch(url, init)
        if (!res.ok) {
          const body = await res.clone().text()
          log.error({
            status: res.status,
            url: typeof url === 'string' ? url : url.toString(),
            responseBody: body.slice(0, 500),
            requestBodySize: init?.body ? String(init.body).length : 0,
          }, 'raw HTTP error from AI provider')
        }
        return res
      },
    })
    log.info({ provider: this.provider, model: this.model }, 'AI client initialized')
  }

  /**
   * Send a chat completion request with optional images.
   *
   * Images are embedded as base64 data URLs in the content array.
   * Retries on 429 and 5xx with exponential backoff.
   * Throws immediately on 401/403 auth errors.
   */
  async analyze(params: AnalyzeParams): Promise<AnalyzeResult> {
    const timer = PerfTimer.start('ai.analyze')
    const startTime = Date.now()

    // Build the OpenAI-compatible messages array
    const messages = this.buildMessages(params)
    timer.mark('buildMessages')

    let lastError: unknown

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      // Check rate limit before each attempt
      if (!this.rateLimiter.canProceed()) {
        const resetMs = this.rateLimiter.getResetTimeMs()
        throw new AIRateLimitError(
          `Rate limit exceeded. Reset in ${Math.ceil(resetMs / 1000)}s`,
          resetMs
        )
      }

      try {
        const effectiveModel = params.model ?? this.model
        const completion = await this.client.chat.completions.create({
          model: effectiveModel,
          messages,
          temperature: DEFAULT_TEMPERATURE,
          ...(params.responseFormat === 'json' && this.provider !== 'gemini' && {
            response_format: { type: 'json_object' },
          }),
        })

        this.rateLimiter.record()
        timer.mark('apiCall')

        const content = completion.choices[0]?.message?.content || ''
        const inputTokens = completion.usage?.prompt_tokens || 0
        const outputTokens = completion.usage?.completion_tokens || 0
        const totalTokens = completion.usage?.total_tokens || inputTokens + outputTokens

        timer.end()
        return {
          content,
          usage: { inputTokens, outputTokens, totalTokens },
          latencyMs: Date.now() - startTime,
        }
      } catch (error) {
        lastError = error
        // Log full error details for debugging
        if (error instanceof OpenAI.APIError) {
          log.error({ status: error.status, err: error.message, type: (error as any).type, code: (error as any).code }, 'API error')
        } else if (error instanceof Error) {
          log.error({ err: error.message }, 'unexpected error')
        }

        // Don't retry auth errors — throw immediately
        if (error instanceof OpenAI.APIError) {
          if (error.status === 401 || error.status === 403) {
            throw new AIAuthError(
              `Authentication failed: ${error.message}`,
              error.status
            )
          }

          // Retry on rate limit (429) and server errors (5xx)
          if (error.status === 429 || (error.status && error.status >= 500)) {
            if (attempt < MAX_RETRIES - 1) {
              const delay = RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]
              log.warn({ attempt: attempt + 1, status: error.status, delayMs: delay }, 'retrying after API error')
              await this.sleep(delay)
              continue
            }
          }
        }

        // Non-retryable or network error — check if it's a network error worth retrying
        if (error instanceof Error && this.isNetworkError(error)) {
          if (attempt < MAX_RETRIES - 1) {
            const delay = RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]
            log.warn({ attempt: attempt + 1, delayMs: delay, err: error.message }, 'retrying after network error')
            await this.sleep(delay)
            continue
          }
        }

        // Unknown error or final attempt — throw as AIApiError
        break
      }
    }

    // Convert the last error to a AIApiError if it isn't already
    timer.end()
    if (lastError instanceof AIApiError) {
      throw lastError
    }
    if (lastError instanceof OpenAI.APIError) {
      throw new AIApiError(lastError.message, lastError.status || 500)
    }
    if (lastError instanceof Error) {
      throw new AIApiError(lastError.message, 500)
    }
    throw new AIApiError('Unknown AI API error', 500)
  }

  // --------------------------------------------------------------------------
  // Private helpers
  // --------------------------------------------------------------------------

  /**
   * Build the OpenAI-compatible messages array.
   *
   * If images are provided, they're embedded as base64 data URLs
   * in the last user message's content array.
   */
  private buildMessages(
    params: AnalyzeParams
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    const result: OpenAI.Chat.ChatCompletionMessageParam[] = []

    // System prompt
    result.push({ role: 'system', content: params.systemPrompt })

    // User/assistant messages
    for (const msg of params.messages) {
      if (typeof msg.content === 'string') {
        result.push({ role: msg.role, content: msg.content })
      } else {
        // Content array with text and image parts
        const parts: OpenAI.Chat.ChatCompletionContentPart[] = msg.content.map(
          (part) => {
            if (part.type === 'text') {
              return { type: 'text' as const, text: part.text }
            }
            return {
              type: 'image_url' as const,
              image_url: { url: part.image_url.url },
            }
          }
        )
        result.push({
          role: msg.role,
          content: parts,
        } as OpenAI.Chat.ChatCompletionMessageParam)
      }
    }

    // If standalone images are provided (not already embedded in messages),
    // append them to the last user message or create one
    if (params.images && params.images.length > 0) {
      const lastUserIdx = this.findLastUserMessageIndex(result)
      if (lastUserIdx >= 0) {
        const existing = result[lastUserIdx]
        const existingContent =
          typeof existing.content === 'string'
            ? [{ type: 'text' as const, text: existing.content }]
            : (existing.content as OpenAI.Chat.ChatCompletionContentPart[]) || []

        const imageParts: OpenAI.Chat.ChatCompletionContentPart[] =
          params.images.map((img) => ({
            type: 'image_url' as const,
            image_url: {
              url: `data:${img.mediaType};base64,${img.base64}`,
            },
          }))

        result[lastUserIdx] = {
          role: 'user',
          content: [...existingContent, ...imageParts],
        }
      }
    }

    return result
  }

  private findLastUserMessageIndex(
    messages: OpenAI.Chat.ChatCompletionMessageParam[]
  ): number {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return i
    }
    return -1
  }

  private isNetworkError(error: Error): boolean {
    const msg = error.message.toLowerCase()
    return (
      msg.includes('network') ||
      msg.includes('timeout') ||
      msg.includes('econnreset') ||
      msg.includes('econnrefused') ||
      msg.includes('fetch failed')
    )
  }

  /**
   * Stream a chat completion, yielding content chunks as they arrive.
   *
   * Uses the OpenAI SDK's streaming mode. Each yielded value is a string
   * fragment of the assistant's response. The generator's return value
   * is the final AnalyzeResult with usage and latency.
   *
   * Throws immediately on auth/rate-limit errors (no mid-stream retry).
   */
  async *analyzeStream(params: AnalyzeParams): AsyncGenerator<string, AnalyzeResult, unknown> {
    const startTime = Date.now()
    const messages = this.buildMessages(params)

    if (!this.rateLimiter.canProceed()) {
      const resetMs = this.rateLimiter.getResetTimeMs()
      throw new AIRateLimitError(
        `Rate limit exceeded. Reset in ${Math.ceil(resetMs / 1000)}s`,
        resetMs
      )
    }

    try {
      const effectiveModel = params.model ?? this.model
      const stream = await this.client.chat.completions.create({
        model: effectiveModel,
        messages,
        temperature: DEFAULT_TEMPERATURE,
        stream: true,
        ...(params.responseFormat === 'json' && this.provider !== 'gemini' && {
          response_format: { type: 'json_object' },
        }),
      })

      this.rateLimiter.record()

      let fullContent = ''
      let usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content
        if (delta) {
          fullContent += delta
          yield delta
        }

        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens || 0,
            outputTokens: chunk.usage.completion_tokens || 0,
            totalTokens: chunk.usage.total_tokens || 0,
          }
        }
      }

      return {
        content: fullContent,
        usage,
        latencyMs: Date.now() - startTime,
      }
    } catch (error) {
      if (error instanceof OpenAI.APIError) {
        if (error.status === 401 || error.status === 403) {
          throw new AIAuthError(`Authentication failed: ${error.message}`, error.status)
        }
        if (error.status === 429) {
          throw new AIRateLimitError(error.message, RETRY_DELAYS_MS[0])
        }
        throw new AIApiError(error.message, error.status || 500)
      }
      if (error instanceof AIApiError) throw error
      throw new AIApiError(
        error instanceof Error ? error.message : 'Unknown streaming error',
        500
      )
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

// ============================================================================
// Proxy Client (C-7: API key stays server-side)
// ============================================================================

/**
 * A drop-in replacement for AIClient that routes AI requests through the
 * Nimbus backend proxy (POST /ai/proxy) instead of calling the AI provider
 * directly. The actual AI API key never reaches the desktop client.
 *
 * Uses the same analyze() interface so SessionAIService works identically
 * regardless of whether it's using AIClient or AIProxyClient.
 */
export class AIProxyClient {
  private rateLimiter: RateLimiter
  public readonly provider: AIProvider
  public readonly model: string

  // Lazy reference to SyncApiClient to avoid circular imports at module load.
  // Set via setApiClient() before first use.
  private apiClient: {
    proxyAiRequest: (payload: {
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
    }) => Promise<{
      success: boolean
      data?: {
        choices: Array<{ index: number; message: { role: string; content: string }; finish_reason: string }>
        usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
      }
      error?: string
      errorCode?: string
      statusCode: number
    }>
  } | null = null

  constructor(provider?: AIProvider) {
    this.provider = provider ?? getActiveProvider()
    const config = PROVIDER_CONFIGS[this.provider]
    this.model = config.model
    this.rateLimiter = new RateLimiter(config.rateLimitPerMin)
    log.info({ provider: this.provider, model: this.model }, 'AI proxy client initialized')
  }

  /**
   * Set the API client used for proxying. Must be called before analyze().
   */
  setApiClient(client: AIProxyClient['apiClient']): void {
    this.apiClient = client
  }

  /**
   * Send a chat completion request through the backend proxy.
   *
   * Same interface as AIClient.analyze() — builds messages, handles
   * retries, and maps errors to the same error types.
   */
  async analyze(params: AnalyzeParams): Promise<AnalyzeResult> {
    if (!this.apiClient) {
      throw new AIApiError('AI proxy client not initialized — call setApiClient() first', 500)
    }

    const startTime = Date.now()

    // Build the messages array (reuse the same logic as AIClient)
    const messages = this.buildMessages(params)

    let lastError: unknown

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      // Client-side rate limit check
      if (!this.rateLimiter.canProceed()) {
        const resetMs = this.rateLimiter.getResetTimeMs()
        throw new AIRateLimitError(
          `Rate limit exceeded. Reset in ${Math.ceil(resetMs / 1000)}s`,
          resetMs
        )
      }

      try {
        const effectiveModel = params.model ?? this.model
        const response = await this.apiClient.proxyAiRequest({
          model: effectiveModel,
          messages: messages as Array<{
            role: 'system' | 'user' | 'assistant'
            content: string | Array<{
              type: 'text' | 'image_url'
              text?: string
              image_url?: { url: string }
            }>
          }>,
          temperature: DEFAULT_TEMPERATURE,
          ...(params.responseFormat === 'json' && this.provider !== 'gemini' && {
            response_format: { type: 'json_object' as const },
          }),
        })

        // Handle proxy-level errors
        if (!response.success) {
          const status = response.statusCode

          // Auth error from the proxy (JWT expired)
          if (status === 401 || status === 403) {
            throw new AIAuthError(
              `Authentication failed: ${response.error || 'Unknown auth error'}`,
              status
            )
          }

          // Rate limit or quota exceeded
          if (status === 429) {
            // Distinguish monthly quota exceeded from regular rate limit
            const errorData = (response as any).data
            if (errorData?.error === 'quota_exceeded') {
              throw new AIQuotaExceededError(
                errorData.message || 'Monthly AI usage limit reached',
                errorData.periodEnd || ''
              )
            }
            throw new AIRateLimitError(
              response.error || 'Rate limit exceeded',
              RETRY_DELAYS_MS[attempt] || 4000
            )
          }

          // Upstream AI provider error (502 from proxy)
          if (status === 502) {
            // Extract the provider status from the error body if possible
            const providerStatus = (response as any).data?.providerStatus
            throw new AIApiError(
              `AI provider error: ${response.error || `HTTP ${providerStatus || status}`}`,
              providerStatus || status
            )
          }

          // Other errors
          throw new AIApiError(
            response.error || `AI proxy request failed with status ${status}`,
            status || 500
          )
        }

        this.rateLimiter.record()

        // Extract the completion data
        const data = response.data!
        const content = data.choices[0]?.message?.content || ''
        const inputTokens = data.usage?.prompt_tokens || 0
        const outputTokens = data.usage?.completion_tokens || 0
        const totalTokens = data.usage?.total_tokens || inputTokens + outputTokens

        return {
          content,
          usage: { inputTokens, outputTokens, totalTokens },
          latencyMs: Date.now() - startTime,
        }
      } catch (error) {
        lastError = error

        if (error instanceof Error) {
          log.error({ attempt: attempt + 1, err: error.message }, 'proxy request error')
        }

        // Don't retry auth errors
        if (error instanceof AIAuthError) {
          throw error
        }

        // Don't retry quota exceeded errors
        if (error instanceof AIQuotaExceededError) {
          throw error
        }

        // Retry on rate limit and server errors
        if (error instanceof AIApiError) {
          if (error.statusCode === 429 || error.statusCode >= 500) {
            if (attempt < MAX_RETRIES - 1) {
              const delay = RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]
              log.warn({ attempt: attempt + 1, statusCode: error.statusCode, delayMs: delay }, 'retrying proxy request')
              await this.sleep(delay)
              continue
            }
          }
        }

        // Network errors (timeout, connection reset, etc.)
        if (error instanceof Error && this.isNetworkError(error)) {
          if (attempt < MAX_RETRIES - 1) {
            const delay = RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]
            log.warn({ attempt: attempt + 1, delayMs: delay, err: error.message }, 'retrying proxy after network error')
            await this.sleep(delay)
            continue
          }
        }

        break
      }
    }

    // Convert the last error
    if (lastError instanceof AIApiError) throw lastError
    if (lastError instanceof Error) throw new AIApiError(lastError.message, 500)
    throw new AIApiError('Unknown AI proxy error', 500)
  }

  /**
   * Simulated streaming for the proxy path.
   *
   * The backend proxy doesn't support SSE yet, so this calls analyze()
   * and yields the response in small word-batches with micro-delays
   * to create a progressive reveal effect in the renderer.
   */
  async *analyzeStream(params: AnalyzeParams): AsyncGenerator<string, AnalyzeResult, unknown> {
    const result = await this.analyze(params)

    // Split into words (preserving whitespace) and yield in small batches
    const words = result.content.split(/(\s+)/)
    const BATCH_SIZE = 3
    for (let i = 0; i < words.length; i += BATCH_SIZE) {
      yield words.slice(i, i + BATCH_SIZE).join('')
      if (i + BATCH_SIZE < words.length) {
        await new Promise<void>(r => setTimeout(r, 8))
      }
    }

    return result
  }

  // --------------------------------------------------------------------------
  // Private helpers (same logic as AIClient)
  // --------------------------------------------------------------------------

  private buildMessages(
    params: AnalyzeParams
  ): Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }> {
    const result: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }> = []

    // System prompt
    result.push({ role: 'system', content: params.systemPrompt })

    // User/assistant messages
    for (const msg of params.messages) {
      if (typeof msg.content === 'string') {
        result.push({ role: msg.role, content: msg.content })
      } else {
        const parts = msg.content.map((part) => {
          if (part.type === 'text') {
            return { type: 'text' as const, text: part.text }
          }
          return {
            type: 'image_url' as const,
            image_url: { url: part.image_url.url },
          }
        })
        result.push({ role: msg.role, content: parts })
      }
    }

    // Append standalone images to the last user message
    if (params.images && params.images.length > 0) {
      const lastUserIdx = this.findLastUserMessageIndex(result)
      if (lastUserIdx >= 0) {
        const existing = result[lastUserIdx]
        const existingContent =
          typeof existing.content === 'string'
            ? [{ type: 'text' as const, text: existing.content }]
            : existing.content || []

        const imageParts = params.images.map((img) => ({
          type: 'image_url' as const,
          image_url: {
            url: `data:${img.mediaType};base64,${img.base64}`,
          },
        }))

        result[lastUserIdx] = {
          role: 'user',
          content: [...existingContent, ...imageParts],
        }
      }
    }

    return result
  }

  private findLastUserMessageIndex(
    messages: Array<{ role: string; content: unknown }>
  ): number {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return i
    }
    return -1
  }

  private isNetworkError(error: Error): boolean {
    const msg = error.message.toLowerCase()
    return (
      msg.includes('network') ||
      msg.includes('timeout') ||
      msg.includes('econnreset') ||
      msg.includes('econnrefused') ||
      msg.includes('fetch failed')
    )
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

// ============================================================================
// Cost Calculation
// ============================================================================

/**
 * Calculate cost in USD for a completion using the active provider's pricing.
 */
export function calculateCost(inputTokens: number, outputTokens: number, provider?: AIProvider): number {
  const p = provider ?? getActiveProvider()
  const pricing = PROVIDER_CONFIGS[p].pricing
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPer1M
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPer1M
  return inputCost + outputCost
}

/**
 * Calculate cost in USD cents for a completion.
 */
export function calculateCostCents(inputTokens: number, outputTokens: number, provider?: AIProvider): number {
  return Math.ceil(calculateCost(inputTokens, outputTokens, provider) * 100)
}
