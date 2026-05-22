/**
 * Analytics Hook (Renderer Process)
 *
 * Provides a `track` function for renderer-side analytics events.
 * Uses PostHog JS SDK with privacy-first configuration:
 * - Autocapture disabled
 * - Session recording disabled
 * - Heatmaps disabled
 * - Only explicitly tracked events are sent
 *
 * Consent is checked via the settings store. If analytics_enabled is false,
 * all tracking calls are no-ops.
 */

import { useCallback, useEffect } from 'react'
import { useSettingsStore } from '@/renderer/stores/settings-store'
import { debug } from '@/renderer/lib/debug'

type PostHogJS = {
  init: (
    apiKey: string,
    options: Record<string, unknown>
  ) => void
  capture: (event: string, properties?: Record<string, unknown>) => void
  opt_out_capturing: () => void
  opt_in_capturing: () => void
  reset: () => void
  shutdown: () => void
}

let posthogInstance: PostHogJS | null = null
let initPromise: Promise<void> | null = null

async function ensurePostHog(): Promise<PostHogJS | null> {
  // @ts-expect-error - POSTHOG_API_KEY injected at build time via env
  const apiKey = import.meta.env.VITE_POSTHOG_API_KEY as string | undefined
  if (!apiKey) return null

  if (posthogInstance) return posthogInstance

  if (!initPromise) {
    initPromise = (async () => {
      try {
        const posthog = await import('posthog-js')
        const ph = posthog.default || posthog

        ph.init(apiKey, {
          // @ts-expect-error - POSTHOG_HOST injected at build time via env
          api_host: (import.meta.env.VITE_POSTHOG_HOST as string) || 'https://us.i.posthog.com',
          // Privacy-first: disable everything automatic
          autocapture: false,
          capture_pageview: false,
          capture_pageleave: false,
          disable_session_recording: true,
          enable_heatmaps: false,
          // Don't persist across sessions (Electron)
          persistence: 'memory',
          loaded: () => {
            posthogInstance = ph
          }
        })

        posthogInstance = ph
      } catch (error) {
        debug.warn('[Analytics] Failed to initialize PostHog JS:', error)
      }
    })()
  }

  await initPromise
  return posthogInstance
}

/**
 * React hook for tracking analytics events in the renderer.
 *
 * Returns a `track(event, properties?)` function that respects consent.
 * CRITICAL: Never include PII, screenshot data, AI text, workflow names,
 * app names, or URLs in properties.
 */
export function useAnalytics() {
  const analyticsEnabled = useSettingsStore((s) => s.analyticsEnabled)

  // Sync opt-in/opt-out state with PostHog (including initial mount)
  useEffect(() => {
    void ensurePostHog().then((ph) => {
      if (!ph) return
      if (analyticsEnabled) {
        ph.opt_in_capturing()
      } else {
        ph.opt_out_capturing()
      }
    })
  }, [analyticsEnabled])

  const track = useCallback(
    (event: string, properties?: Record<string, unknown>) => {
      if (!analyticsEnabled) return

      void ensurePostHog().then((ph) => {
        if (!ph) return
        ph.capture(event, properties)
      })
    },
    [analyticsEnabled]
  )

  return { track }
}
