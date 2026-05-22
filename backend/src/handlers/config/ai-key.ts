/**
 * AI Key Distribution Endpoint
 *
 * Distributes a Gemini API key to authenticated desktop clients for direct
 * Prompt B calls. Prompt B (session-end analysis) is text-only and can take
 * 30-90s — longer than API Gateway's 29s hard timeout. By calling Gemini
 * directly, the desktop bypasses this limit.
 *
 * Prompt A and other AI calls continue through POST /ai/proxy.
 *
 * GET /config/ai-key
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { success, handleError } from '../../lib/response.js'
import { getSecureParameter } from '../../lib/ssm.js'
import { enforceRateLimit } from '../../lib/rate-limit.js'
import { getUsageQuota } from '../../lib/quota.js'
import { InternalError } from '../../lib/errors.js'
import type { AuthenticatedEvent } from '../../types/api.js'

// ============================================================================
// Constants
// ============================================================================

/** 24-hour key expiry */
const KEY_TTL_MS = 24 * 60 * 60 * 1000

/**
 * Collect all configured Gemini API key SSM paths for round-robin.
 * Same logic as ai-proxy.ts.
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

/** Round-robin counter (per Lambda container) */
let roundRobinIndex = 0

// ============================================================================
// Handler
// ============================================================================

async function getAiKey(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    // Rate limit
    await enforceRateLimit(`user:ai-key:${userId}`)

    // Check monthly quota
    const quota = await getUsageQuota(userId)
    if (quota.exceeded) {
      return success({
        key: null,
        expiresAt: null,
        quotaExceeded: true,
        periodEnd: quota.periodEnd.toISOString(),
      }, 429)
    }

    // Pick a Gemini key via round-robin
    const keyPaths = getGeminiKeyPaths()
    if (keyPaths.length === 0) {
      throw new InternalError('No Gemini API keys configured in SSM')
    }

    const keyIndex = roundRobinIndex % keyPaths.length
    roundRobinIndex++

    const apiKey = await getSecureParameter(keyPaths[keyIndex])
    const expiresAt = new Date(Date.now() + KEY_TTL_MS).toISOString()

    return success({ key: apiKey, expiresAt })
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withLogging(withAuth(getAiKey), 'getAiKey')
