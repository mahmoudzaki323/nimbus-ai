/**
 * AI Proxy Handler
 *
 * Proxies AI analysis requests from the desktop app to xAI/Gemini APIs.
 * The actual AI API key never leaves the backend — clients send their
 * analysis payloads here, and the backend forwards them to the provider.
 *
 * This replaces the insecure pattern of distributing the shared API key
 * to every desktop client via GET /config/ai-key.
 *
 * Security: C-7 — Proxy AI requests through backend
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { z } from 'zod'
import { withAuth } from '../lib/auth.js'
import { withLogging } from '../lib/logger.js'
import { InternalError, BadRequestError } from '../lib/errors.js'
import { success, handleError, CORS_HEADERS } from '../lib/response.js'
import { validateBody } from '../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../lib/rate-limit.js'
import { getSecureParameter } from '../lib/ssm.js'
import { logAuditEvent, extractRequestContext } from '../lib/audit-log.js'
import type { AuthenticatedEvent } from '../types/api.js'
import { getUsageQuota } from '../lib/quota.js'

// ============================================================================
// Input Validation Schema
// ============================================================================

/**
 * Zod schema for the AI proxy request body.
 *
 * Mirrors the OpenAI chat completions request format used by both xAI and
 * Gemini (via OpenAI-compatible endpoints).
 *
 * Content can be a plain string (text-only messages) or an array of content
 * parts (text + image_url for vision requests with base64 screenshots).
 */
const contentPartSchema = z.object({
  type: z.enum(['text', 'image_url']),
  text: z.string().max(100_000).optional(),
  image_url: z.object({
    url: z.string().max(10_000_000), // base64 data URLs can be very large
  }).optional(),
})

const messageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.union([
    z.string().max(100_000),
    z.array(contentPartSchema).max(100),
  ]),
})

const aiProxySchema = z.object({
  model: z.string().min(1).max(100),
  messages: z.array(messageSchema).min(1).max(50),
  temperature: z.number().min(0).max(2).optional(),
  response_format: z.object({
    type: z.enum(['json_object', 'text']),
  }).optional(),
}).strict()

// ============================================================================
// Constants
// ============================================================================

/** SSM path for Grok API key */
const GROK_SSM_PATH = process.env.GROK_API_KEY_SSM_PATH

/**
 * Collect all configured Gemini API key SSM paths for round-robin.
 * Reads GEMINI_API_KEY_SSM_PATH (primary) + GEMINI_API_KEY_SSM_PATH_2..10.
 * Only paths that are set in env are included — empty slots are skipped.
 */
function getGeminiKeyPaths(): string[] {
  const paths: string[] = []
  if (process.env.GEMINI_API_KEY_SSM_PATH) paths.push(process.env.GEMINI_API_KEY_SSM_PATH)
  for (let i = 2; i <= 10; i++) {
    const p = process.env[`GEMINI_API_KEY_SSM_PATH_${i}`]
    if (p) paths.push(p)
  }
  return paths
}

/** Round-robin counter for Gemini keys (per Lambda container) */
let geminiRoundRobinIndex = 0

// ============================================================================
// Provider Endpoint Resolution
// ============================================================================

function getProviderBaseURL(model: string): string {
  // Gemini models start with "gemini"
  if (model.startsWith('gemini')) {
    return 'https://generativelanguage.googleapis.com/v1beta/openai'
  }
  // Default to xAI (Grok)
  return 'https://api.x.ai/v1'
}

function getProviderName(model: string): string {
  if (model.startsWith('gemini')) return 'gemini'
  return 'grok'
}

// ============================================================================
// Handler
// ============================================================================

/**
 * POST /ai/proxy
 *
 * Proxies AI chat completion requests to xAI or Gemini.
 * The AI API key is fetched from SSM and never exposed to the client.
 *
 * Headers:
 *   Authorization: Bearer <jwt_token>
 *
 * Request Body:
 * {
 *   "model": "grok-4-1-fast",
 *   "messages": [{ "role": "system", "content": "..." }, ...],
 *   "temperature": 0.3,
 *   "response_format": { "type": "json_object" }
 * }
 *
 * Response: 200 OK — the raw AI provider response (chat completions format)
 *
 * Errors:
 *   400 - Invalid request body
 *   401 - No valid auth token
 *   429 - Rate limit exceeded or monthly quota exceeded
 *   500 - AI provider error or missing configuration
 *   502 - Upstream AI provider returned an error
 */
async function aiProxy(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const startTime = Date.now()
  const reqCtx = extractRequestContext(event)

  try {
    const { userId } = event.auth

    // Rate limit: DynamoDB-backed, distributed across all Lambda instances
    const rateLimitInfo = await enforceRateLimit(`user:ai-proxy:${userId}`)
    const rateLimitHeaders = getRateLimitHeaders(rateLimitInfo)

    // Reject oversized payloads early to prevent OOM
    if ((event.body?.length || 0) > 5_000_000) {
      return handleError(new BadRequestError('Request body exceeds 5MB limit'))
    }

    // Validate request body
    const body = validateBody(event.body, aiProxySchema)

    // Check monthly usage quota (SSM call outside DB connection — see lib/quota.ts)
    // NOTE: There is a small race window between this check and the upstream AI call
    // completing (~2-5s). Two concurrent requests right at the limit could both pass.
    // The overage is bounded by concurrency and acceptable at current scale.
    const quota = await getUsageQuota(userId)
    if (quota.exceeded) {
      return success({
        error: 'quota_exceeded',
        message: 'Monthly AI usage limit reached',
        periodEnd: quota.periodEnd.toISOString(),
      }, 429)
    }

    // Determine provider
    const providerName = getProviderName(body.model)
    const baseURL = getProviderBaseURL(body.model)
    const upstreamBody = JSON.stringify({
      model: body.model,
      messages: body.messages,
      temperature: body.temperature ?? 0.3,
      ...(body.response_format && { response_format: body.response_format }),
    })

    // ----- Gemini: round-robin with failover across up to 10 API keys -----
    if (providerName === 'gemini') {
      const keyPaths = getGeminiKeyPaths()
      if (keyPaths.length === 0) {
        throw new InternalError('No Gemini API keys configured in SSM')
      }

      const startIndex = geminiRoundRobinIndex % keyPaths.length
      geminiRoundRobinIndex++

      let lastError: { status: number; body: string } | null = null

      for (let attempt = 0; attempt < keyPaths.length; attempt++) {
        const keyIndex = (startIndex + attempt) % keyPaths.length

        let apiKey: string
        try {
          apiKey = await getSecureParameter(keyPaths[keyIndex])
        } catch (err) {
          console.error(`[AI Proxy] Failed to fetch Gemini key ${keyIndex + 1}/${keyPaths.length} from SSM:`, err)
          lastError = { status: 500, body: 'SSM fetch failed' }
          continue // try next key
        }

        const response = await fetch(`${baseURL}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
          },
          body: upstreamBody,
        })

        if (response.ok) {
          const result = await response.json() as {
            usage?: { total_tokens?: number }
            [key: string]: unknown
          }
          const latencyMs = Date.now() - startTime

          logAuditEvent({
            timestamp: new Date().toISOString(),
            level: 'info',
            event: 'api_request',
            userId,
            ...reqCtx,
            statusCode: 200,
            latencyMs,
            resourceType: 'ai_proxy',
            action: 'proxy',
          })

          console.log(
            `[AI Proxy] Gemini request completed for user ${userId} (key ${keyIndex + 1}/${keyPaths.length}), ` +
              `model: ${body.model}, tokens: ${result.usage?.total_tokens || 'unknown'}, latency: ${latencyMs}ms`
          )

          return success(result)
        }

        const errorBody = await response.text()

        // Retryable with next key: 429 (rate limit/quota) or 5xx (server error)
        if (response.status === 429 || response.status >= 500) {
          console.warn(
            `[AI Proxy] Gemini key ${keyIndex + 1}/${keyPaths.length} returned ${response.status} for user ${userId}, trying next key`
          )
          lastError = { status: response.status, body: errorBody }
          continue
        }

        // Non-retryable (400, 401, 403, etc.) — fail immediately
        console.error(
          `[AI Proxy] Gemini provider returned ${response.status} for user ${userId}`
        )
        return {
          statusCode: 502,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
          body: JSON.stringify({
            error: {
              code: 'AI_PROVIDER_ERROR',
              message: `AI provider returned ${response.status}`,
              providerStatus: response.status,
            },
          }),
        }
      }

      // All keys exhausted
      console.error(
        `[AI Proxy] All ${keyPaths.length} Gemini keys exhausted for user ${userId} (last status: ${lastError?.status})`
      )
      return {
        statusCode: 502,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        body: JSON.stringify({
          error: {
            code: 'AI_PROVIDER_ERROR',
            message: `All ${keyPaths.length} Gemini API keys exhausted (last error: ${lastError?.status})`,
            providerStatus: lastError?.status,
          },
        }),
      }
    }

    // ----- Grok: single key, unchanged -----
    if (!GROK_SSM_PATH) {
      throw new InternalError(`AI service SSM path is not configured for provider: ${providerName}`)
    }

    let apiKey: string
    try {
      apiKey = await getSecureParameter(GROK_SSM_PATH)
    } catch (err) {
      console.error(`[AI Proxy] Failed to fetch ${providerName} API key from SSM:`, err)
      throw new InternalError('AI service is not configured')
    }

    const response = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: upstreamBody,
    })

    if (!response.ok) {
      await response.text() // consume body
      console.error(
        `[AI Proxy] Provider returned ${response.status} for user ${userId}`
      )

      return {
        statusCode: 502,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        body: JSON.stringify({
          error: {
            code: 'AI_PROVIDER_ERROR',
            message: `AI provider returned ${response.status}`,
            providerStatus: response.status,
          },
        }),
      }
    }

    const result = await response.json() as {
      usage?: { total_tokens?: number }
      [key: string]: unknown
    }
    const latencyMs = Date.now() - startTime

    logAuditEvent({
      timestamp: new Date().toISOString(),
      level: 'info',
      event: 'api_request',
      userId,
      ...reqCtx,
      statusCode: 200,
      latencyMs,
      resourceType: 'ai_proxy',
      action: 'proxy',
    })

    console.log(
      `[AI Proxy] Request completed for user ${userId}, model: ${body.model}, ` +
        `tokens: ${result.usage?.total_tokens || 'unknown'}, latency: ${latencyMs}ms`
    )

    const apiResponse = success(result)
    return { ...apiResponse, headers: { ...apiResponse.headers, ...rateLimitHeaders } }
  } catch (err) {
    return handleError(err)
  }
}

export const handler = withLogging(withAuth(aiProxy), 'aiProxy')
