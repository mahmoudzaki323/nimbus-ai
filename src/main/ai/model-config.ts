/**
 * AI Model Configuration Manager
 *
 * Fetches model names from the backend (backed by SSM) and caches them.
 * Allows switching models per call type without shipping a new desktop build.
 *
 * Falls back to hardcoded defaults when the backend is unreachable.
 */

import { net } from 'electron'
import { createLogger } from '../lib/logger'
import { getSyncApiClient } from '../sync/api-client'

const log = createLogger('model-config')

// ============================================================================
// Defaults (match the backend handler defaults)
// ============================================================================

const DEFAULT_PROMPT_A_MODEL = 'gemini-3-flash-preview'
const DEFAULT_PROMPT_B_MODEL = 'gemini-3-flash-preview'
const DEFAULT_CHAT_MODEL = 'grok-4-1-fast'

/** How often to refresh the config from the backend */
const REFRESH_INTERVAL_MS = 5 * 60 * 1000 // 5 minutes

// ============================================================================
// State
// ============================================================================

interface ModelConfig {
  promptA: string
  promptB: string
  chat: string
}

let cachedConfig: ModelConfig = {
  promptA: DEFAULT_PROMPT_A_MODEL,
  promptB: DEFAULT_PROMPT_B_MODEL,
  chat: DEFAULT_CHAT_MODEL,
}

let refreshTimer: ReturnType<typeof setInterval> | null = null

// ============================================================================
// Public API
// ============================================================================

export function getModelForPromptA(): string {
  return cachedConfig.promptA
}

export function getModelForPromptB(): string {
  return cachedConfig.promptB
}

export function getModelForChat(): string {
  return cachedConfig.chat
}

/**
 * Fetch the latest model config from the backend.
 * Safe to call at any time — failures are logged and the cached config is kept.
 */
export async function refreshModelConfig(): Promise<void> {
  try {
    const apiClient = getSyncApiClient()
    const response = await apiClient.getAiModels()

    if (response.success && response.data) {
      const prev = { ...cachedConfig }
      cachedConfig = {
        promptA: response.data.promptA || DEFAULT_PROMPT_A_MODEL,
        promptB: response.data.promptB || DEFAULT_PROMPT_B_MODEL,
        chat: response.data.chat || DEFAULT_CHAT_MODEL,
      }

      // Log changes
      if (prev.promptA !== cachedConfig.promptA ||
          prev.promptB !== cachedConfig.promptB ||
          prev.chat !== cachedConfig.chat) {
        log.info(cachedConfig, 'AI model config updated')
      } else {
        log.debug(cachedConfig, 'AI model config refreshed (no changes)')
      }
    } else {
      log.warn({ error: response.error, statusCode: response.statusCode }, 'failed to fetch AI model config, keeping cached values')
    }
  } catch (error) {
    log.warn({ err: error instanceof Error ? error.message : error }, 'failed to fetch AI model config, keeping cached values')
  }
}

/**
 * Start periodic refresh. Safe to call multiple times (idempotent).
 */
export function startModelConfigRefresh(): void {
  if (refreshTimer) return
  refreshTimer = setInterval(() => {
    if (!net.isOnline()) return
    void refreshModelConfig()
  }, REFRESH_INTERVAL_MS)
}

/**
 * Stop periodic refresh and reset to defaults.
 */
export function stopModelConfigRefresh(): void {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
}
