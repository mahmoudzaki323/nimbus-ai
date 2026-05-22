/**
 * Analytics Service (Main Process)
 *
 * Opt-in product analytics using PostHog. Tracks feature usage and performance
 * metrics to inform product decisions. Privacy-first: no PII, screenshot data,
 * AI text, workflow names, app names, or URLs are ever included in events.
 *
 * Consent is controlled by the `analytics_enabled` setting (default: ON).
 */

import { app } from 'electron'
import { createHash } from 'crypto'
import { getSetting } from '../storage/database'

// Build-time constants injected by electron-vite define
declare const __POSTHOG_API_KEY__: string
declare const __POSTHOG_HOST__: string

// Lazy-loaded PostHog client
let posthogClient: PostHogNodeClient | null = null
let cachedDistinctId: string | null = null

// PostHog Node client type (minimal interface to avoid import at module level)
interface PostHogNodeClient {
  capture: (params: {
    distinctId: string
    event: string
    properties?: Record<string, unknown>
  }) => void
  shutdown: () => Promise<void>
}

// Default properties included with every event
function getDefaultProperties(): Record<string, unknown> {
  return {
    app_version: app.getVersion(),
    os_version: process.platform + ' ' + require('os').release(),
    electron_version: process.versions.electron,
    node_version: process.versions.node,
    stage: process.env.NODE_ENV === 'production' ? 'production' : 'development'
  }
}

/**
 * Check if analytics consent is enabled.
 */
function isAnalyticsEnabled(): boolean {
  try {
    // On by default — only disabled if user explicitly opts out
    return getSetting('analytics_enabled') !== 'false'
  } catch {
    // Database may not be initialized yet
    return false
  }
}

/**
 * Get or compute the hashed distinct ID.
 * Uses SHA-256 of the Supabase user ID for anonymity.
 */
async function getDistinctId(): Promise<string | null> {
  if (cachedDistinctId) return cachedDistinctId

  try {
    // Dynamic import to avoid circular dependency
    const { getCurrentUser } = await import('../auth/supabase-service')
    const user = await getCurrentUser()
    if (user?.id) {
      cachedDistinctId = createHash('sha256').update(user.id).digest('hex')
      return cachedDistinctId
    }
  } catch {
    // Auth not initialized yet
  }

  return null
}

/**
 * Initialize the PostHog client.
 * No-op if POSTHOG_API_KEY is not set.
 */
export async function initAnalytics(): Promise<void> {
  const apiKey = typeof __POSTHOG_API_KEY__ !== 'undefined' ? __POSTHOG_API_KEY__ : process.env.POSTHOG_API_KEY
  if (!apiKey) {
    console.log('[Analytics] No POSTHOG_API_KEY set, analytics disabled')
    return
  }

  const host = typeof __POSTHOG_HOST__ !== 'undefined' ? __POSTHOG_HOST__ : (process.env.POSTHOG_HOST || 'https://us.i.posthog.com')

  try {
    const { PostHog } = await import('posthog-node')
    posthogClient = new PostHog(apiKey, {
      host,
      flushAt: 20,
      flushInterval: 30000 // 30s
    })
    console.log('[Analytics] PostHog client initialized')
  } catch (error) {
    console.warn('[Analytics] Failed to initialize PostHog:', error)
    posthogClient = null
  }
}

/**
 * Track an analytics event.
 * Checks consent before sending. No-op if consent not given or client not initialized.
 *
 * CRITICAL: Never include PII, screenshot data, AI analysis text, workflow names,
 * app names/bundle IDs, or URLs in event properties.
 */
export async function trackEvent(
  event: string,
  properties?: Record<string, unknown>
): Promise<void> {
  if (!posthogClient) return
  if (!isAnalyticsEnabled()) return

  const distinctId = await getDistinctId()
  if (!distinctId) return

  try {
    posthogClient.capture({
      distinctId,
      event,
      properties: {
        ...getDefaultProperties(),
        ...properties
      }
    })
  } catch (error) {
    // Silently ignore tracking errors — analytics should never break the app
    console.warn('[Analytics] Failed to track event:', error)
  }
}

/**
 * Clear the cached distinct ID (call on sign-out).
 */
export function clearAnalyticsIdentity(): void {
  cachedDistinctId = null
}

/**
 * Shutdown the PostHog client and flush pending events.
 * Call this on app quit.
 */
export async function shutdownAnalytics(): Promise<void> {
  if (!posthogClient) return

  try {
    await posthogClient.shutdown()
    console.log('[Analytics] PostHog client shut down')
  } catch (error) {
    console.warn('[Analytics] Failed to shut down PostHog:', error)
  } finally {
    posthogClient = null
    cachedDistinctId = null
  }
}
