import { useState, useEffect, useCallback } from 'react'
import { Activity, AlertCircle, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/renderer/components/ui/card'
import { Progress } from '@/renderer/components/ui/progress'
import { Badge } from '@/renderer/components/ui/badge'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Button } from '@/renderer/components/ui/button'
import { toast } from 'sonner'
import { cn } from '@/renderer/lib/utils'
import { normalizeSubscriptionErrorMessage } from '@/renderer/lib/subscription-errors'

// UsageSummary type definition (matches preload API)
interface UsageSummary {
  usedPercent: number
  quotaExceeded: boolean
  periodStart: string
  periodEnd: string
  daysRemaining: number
}

interface UsageCardProps {
  className?: string
  /** Current plan name — used to hide "Upgrade to Pro" when already on Pro */
  plan?: string | null
}

/**
 * UsageCard displays monthly AI usage with a progress bar, billing period,
 * and days remaining. Polls for updates every 60 seconds and listens for
 * real-time quota exceeded events.
 */
export function UsageCard({ className, plan }: UsageCardProps) {
  const [usage, setUsage] = useState<UsageSummary | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isStartingCheckout, setIsStartingCheckout] = useState(false)

  // Fetch current usage from the main process
  const fetchUsage = useCallback(async () => {
    try {
      const result = await window.api.usage.getCurrent()

      if (result.success && result.data) {
        setUsage(result.data)
        setError(null)
      } else if (result.error === 'not_authenticated') {
        // Not signed in — silently hide the card
        setError(null)
        setUsage(null)
      } else {
        setError(result.error || 'Failed to fetch usage data')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    } finally {
      setIsLoading(false)
    }
  }, [])

  // Initial fetch on mount
  useEffect(() => {
    fetchUsage()
  }, [fetchUsage])

  // Poll every 60 seconds while component is mounted
  useEffect(() => {
    const interval = setInterval(fetchUsage, 60000)
    return () => clearInterval(interval)
  }, [fetchUsage])

  // Listen for real-time quota exceeded events
  useEffect(() => {
    const unsubscribe = window.api.usage.onQuotaExceeded(() => {
      // Immediately refresh usage data when quota is exceeded
      fetchUsage()
    })

    return unsubscribe
  }, [fetchUsage])

  // Format date range (e.g., "Feb 1 - Feb 28, 2026")
  const formatDateRange = (start: string, end: string): string => {
    const startDate = new Date(start)
    const endDate = new Date(end)

    const startMonth = startDate.toLocaleDateString('en-US', { month: 'short' })
    const endMonth = endDate.toLocaleDateString('en-US', { month: 'short' })
    const startDay = startDate.getDate()
    const endDay = endDate.getDate()
    const year = endDate.getFullYear()

    // Show month for both dates if they differ
    if (startMonth === endMonth) {
      return `${startMonth} ${startDay} - ${endDay}, ${year}`
    }
    return `${startMonth} ${startDay} - ${endMonth} ${endDay}, ${year}`
  }

  // Loading state
  if (isLoading) {
    return (
      <Card className={cn('glass-card', className)}>
        <CardHeader>
          <CardTitle className="text-base">Monthly Usage</CardTitle>
          <CardDescription>Loading usage data...</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
          <div className="flex justify-between">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-24" />
          </div>
        </CardContent>
      </Card>
    )
  }

  // Error state
  if (error) {
    return (
      <Card className={cn('glass-card border-destructive/50', className)}>
        <CardHeader>
          <CardTitle className="text-base">Monthly Usage</CardTitle>
          <CardDescription className="text-destructive">
            {error}
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  // Not authenticated or no data — hide the card entirely
  if (!usage) {
    return null
  }

  const { usedPercent, quotaExceeded, periodStart, periodEnd, daysRemaining } = usage
  return (
    <Card className={cn('glass-card', className)}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">Monthly Usage</CardTitle>
          {quotaExceeded && (
            <Badge variant="destructive" className="text-xs">
              Limit Reached
            </Badge>
          )}
        </div>
        <CardDescription>
          {formatDateRange(periodStart, periodEnd)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Progress bar */}
        <div className="space-y-2">
          <Progress
            value={Math.min(usedPercent, 100)}
            className="h-2"
          />
          <div className="flex items-center justify-between text-sm">
            <span className={cn(
              'font-medium',
              quotaExceeded ? 'text-destructive' : 'text-foreground'
            )}>
              {Math.round(usedPercent)}% used
            </span>
            <span className="text-muted-foreground">
              {daysRemaining} {daysRemaining === 1 ? 'day' : 'days'} remaining
            </span>
          </div>
        </div>

        {/* Quota exceeded message */}
        {quotaExceeded && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 px-3 py-3 space-y-2">
            <p className="text-sm text-destructive">
              Monthly limit reached. Usage will reset on {new Date(periodEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.
            </p>
            {plan !== 'pro' && (
              <Button
                size="sm"
                variant="destructive"
                className="w-full"
                disabled={isStartingCheckout}
                onClick={async () => {
                  if (isStartingCheckout) {
                    return
                  }

                  setIsStartingCheckout(true)
                  try {
                    if (!window.api?.subscription?.createCheckout) {
                      toast.error('Checkout is unavailable in this build.')
                      return
                    }
                    const result = await window.api.subscription.createCheckout()
                    if (!result.success) {
                      toast.error(
                        normalizeSubscriptionErrorMessage(
                          result.error,
                          'Failed to start checkout'
                        )
                      )
                    }
                  } catch (err) {
                    toast.error(normalizeSubscriptionErrorMessage(err, 'Failed to start checkout'))
                  } finally {
                    setIsStartingCheckout(false)
                  }
                }}
              >
                {isStartingCheckout ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Opening...
                  </>
                ) : (
                  'Upgrade to Pro'
                )}
              </Button>
            )}
          </div>
        )}

        {/* Normal usage message */}
        {!quotaExceeded && (
          <p className="text-xs text-muted-foreground">
            {usedPercent < 80
              ? 'You have plenty of allowance remaining this month.'
              : usedPercent < 95
              ? 'You are approaching your monthly limit.'
              : 'You are close to reaching your monthly limit.'}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
