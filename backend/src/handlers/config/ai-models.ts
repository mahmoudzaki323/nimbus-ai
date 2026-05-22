/**
 * AI Model Configuration Endpoint
 *
 * Returns the current AI model names for each call type (Prompt A, Prompt B, Chat).
 * Models are stored in SSM Parameter Store so they can be changed without
 * redeploying — e.g., to swap models during an outage or upgrade.
 *
 * GET /config/ai-models
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withLogging } from '../../lib/logger.js'
import { success, handleError } from '../../lib/response.js'
import { getSecureParameter } from '../../lib/ssm.js'
import type { AuthenticatedEvent } from '../../types/api.js'

// ============================================================================
// Defaults (used when SSM parameter doesn't exist)
// ============================================================================

const DEFAULT_PROMPT_A_MODEL = 'gemini-3-flash-preview'
const DEFAULT_PROMPT_B_MODEL = 'gemini-3-flash-preview'
const DEFAULT_CHAT_MODEL = 'grok-4-1-fast'

// ============================================================================
// SSM Paths (from environment)
// ============================================================================

const PROMPT_A_SSM_PATH = process.env.AI_MODEL_PROMPT_A_SSM_PATH
const PROMPT_B_SSM_PATH = process.env.AI_MODEL_PROMPT_B_SSM_PATH
const CHAT_SSM_PATH = process.env.AI_MODEL_CHAT_SSM_PATH

// ============================================================================
// Handler
// ============================================================================

async function getAiModels(
  _event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const [promptA, promptB, chat] = await Promise.all([
      safeGetParameter(PROMPT_A_SSM_PATH, DEFAULT_PROMPT_A_MODEL),
      safeGetParameter(PROMPT_B_SSM_PATH, DEFAULT_PROMPT_B_MODEL),
      safeGetParameter(CHAT_SSM_PATH, DEFAULT_CHAT_MODEL),
    ])

    return success({ promptA, promptB, chat })
  } catch (error) {
    return handleError(error)
  }
}

/**
 * Read an SSM parameter, falling back to the default if the path is
 * not configured or the parameter doesn't exist.
 */
async function safeGetParameter(path: string | undefined, fallback: string): Promise<string> {
  if (!path) return fallback
  try {
    return await getSecureParameter(path)
  } catch {
    return fallback
  }
}

export const handler = withLogging(withAuth(getAiModels), 'getAiModels')
