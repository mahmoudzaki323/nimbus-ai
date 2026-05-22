/**
 * Quota Cache
 *
 * In-memory cache for the user's quota status.
 * Quota only changes when a session ends (new usage is recorded),
 * so we cache it and check synchronously at recording start
 * instead of making a blocking network call every time.
 *
 * Refresh points:
 * - App startup (fire-and-forget)
 * - After a recording session stops
 * - When ai-key-manager detects quota exceeded
 * - When usage:get-current handler fetches fresh data
 */

let cachedQuotaExceeded = false
let cachedPeriodEnd: string | null = null

export function isQuotaExceeded(): boolean {
  return cachedQuotaExceeded
}

export function getQuotaPeriodEnd(): string | null {
  return cachedPeriodEnd
}

export function setQuotaExceeded(exceeded: boolean, periodEnd?: string): void {
  cachedQuotaExceeded = exceeded
  cachedPeriodEnd = periodEnd ?? null
}

/**
 * Fetch quota status from the backend and update the cache.
 * Errors are swallowed — defaults to not exceeded on failure.
 */
export async function refreshQuotaCache(): Promise<void> {
  try {
    const { getCurrentUser } = await import('./auth')
    const user = await getCurrentUser()
    if (!user?.id) return

    const { getSyncApiClient } = await import('./sync/api-client')
    const apiClient = getSyncApiClient()
    const response = await apiClient.getUsageSummary()

    if (response.success && response.data) {
      cachedQuotaExceeded = response.data.quotaExceeded
      cachedPeriodEnd = response.data.periodEnd ?? null
    }
  } catch {
    // Graceful degradation: if refresh fails, keep current cached value
  }
}
