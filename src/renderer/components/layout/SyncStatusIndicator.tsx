import { useCallback, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Cloud,
  CloudOff,
  RefreshCw,
  AlertTriangle,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/renderer/lib/utils'
import { prefersReducedMotion, getTransition, transitions } from '@/renderer/lib/animations'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/renderer/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/renderer/components/ui/tooltip'
import {
  useSyncStatus,
  useSyncVisualState,
  type SyncVisualState,
} from '@/renderer/stores'

// Toast IDs for deduplication
const TOAST_ID_WARNING = 'sync-warning'
const TOAST_ID_PERSISTENT = 'sync-persistent'

// Thresholds
const WARNING_TOAST_THRESHOLD = 5
const PERSISTENT_TOAST_MINUTES = 10

interface SyncStatusIndicatorProps {
  className?: string
}

/**
 * Sync status indicator placed in the sidebar footer.
 *
 * Visual states:
 *  - synced:  green cloud-check  (all good)
 *  - syncing: animated refresh   (actively uploading)
 *  - offline: gray cloud-off     (no network)
 *  - warning: yellow triangle    (1-2 consecutive failures)
 *  - error:   red exclamation    (3+ consecutive failures)
 *
 * Clicking opens a popover with status details and a retry button.
 */
export function SyncStatusIndicator({ className }: SyncStatusIndicatorProps) {
  const {
    isOnline,
    pendingCount,
    failedCount,
    lastSyncTime,
    lastError,
    consecutiveFailureCount,
    isRetrying,
    forceSync,
  } = useSyncStatus()
  const visualState = useSyncVisualState()

  // --- Toast notifications for prolonged failures ---
  const warningToastShown = useRef(false)
  const persistentToastShown = useRef(false)

  useEffect(() => {
    // Reset toast gates when sync recovers
    if (consecutiveFailureCount === 0) {
      warningToastShown.current = false
      persistentToastShown.current = false
      toast.dismiss(TOAST_ID_WARNING)
      toast.dismiss(TOAST_ID_PERSISTENT)
      return
    }

    // Warning toast at 5 consecutive failures
    if (consecutiveFailureCount >= WARNING_TOAST_THRESHOLD && !warningToastShown.current) {
      warningToastShown.current = true
      toast.warning('Sync is having trouble. Your captures are saved locally but not backed up.', {
        id: TOAST_ID_WARNING,
        duration: 8000,
      })
    }

    // Persistent toast after 10 minutes of continuous failure
    if (consecutiveFailureCount > 0 && !persistentToastShown.current) {
      const failureStartMs = Date.now() - consecutiveFailureCount * 5000
      const minutesSinceStart = (Date.now() - failureStartMs) / 60_000
      if (minutesSinceStart >= PERSISTENT_TOAST_MINUTES) {
        persistentToastShown.current = true
        toast.error(
          `Sync has been failing for ${Math.round(minutesSinceStart)} minutes. ${pendingCount} captures are not backed up.`,
          {
            id: TOAST_ID_PERSISTENT,
            duration: Infinity,
            action: {
              label: 'Retry',
              onClick: () => void forceSync(),
            },
          }
        )
      }
    }
  }, [consecutiveFailureCount, pendingCount, forceSync])

  const handleRetry = useCallback(() => {
    void forceSync()
  }, [forceSync])

  const tooltipText = getTooltipText(visualState, pendingCount, lastSyncTime, lastError)
  const showBadge = pendingCount > 0 && visualState !== 'syncing'

  return (
    <Popover>
      <TooltipProvider delayDuration={400}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                className={cn(
                  'flex items-center gap-2 px-3 py-2 rounded-md w-full',
                  'transition-colors duration-150',
                  'hover:bg-sidebar-accent/50',
                  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                  className
                )}
                aria-label={tooltipText}
              >
                {/* Icon with state transition */}
                <div className="relative flex items-center justify-center w-4 h-4 shrink-0">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={visualState}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={getTransition(transitions.snappy)}
                      className="flex items-center justify-center"
                    >
                      <SyncIcon state={visualState} isRetrying={isRetrying} />
                    </motion.div>
                  </AnimatePresence>

                  {/* Pending count badge */}
                  {showBadge && (
                    <span
                      className={cn(
                        'absolute -top-1.5 -right-2 flex items-center justify-center',
                        'min-w-[14px] h-[14px] px-0.5 rounded-full',
                        'text-[9px] font-semibold leading-none',
                        'bg-muted-foreground/20 text-muted-foreground'
                      )}
                    >
                      {pendingCount > 99 ? '99+' : pendingCount}
                    </span>
                  )}
                </div>

                {/* Status label - hidden when sidebar is collapsed */}
                <span className="text-xs text-muted-foreground truncate group-data-[collapsible=icon]:hidden">
                  {getStatusLabel(visualState, pendingCount)}
                </span>
              </button>
            </PopoverTrigger>
          </TooltipTrigger>

          <TooltipContent side="right" className="max-w-[200px]">
            <p className="text-xs">{tooltipText}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      {/* Sync details popover */}
      <PopoverContent side="right" align="end" className="w-64 p-0">
        <SyncDetailsPanel
          isOnline={isOnline}
          visualState={visualState}
          pendingCount={pendingCount}
          failedCount={failedCount}
          lastSyncTime={lastSyncTime}
          lastError={lastError}
          isRetrying={isRetrying}
          onRetry={handleRetry}
        />
      </PopoverContent>
    </Popover>
  )
}

// --- Sub-components ---

interface SyncIconProps {
  state: SyncVisualState
  isRetrying: boolean
}

function SyncIcon({ state, isRetrying }: SyncIconProps) {
  if (isRetrying) {
    return <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
  }

  switch (state) {
    case 'synced':
      return <Cloud className="h-4 w-4 text-status-recording" />
    case 'syncing':
      return prefersReducedMotion ? (
        <RefreshCw className="h-4 w-4 text-status-syncing" />
      ) : (
        <RefreshCw className="h-4 w-4 text-status-syncing animate-spin" />
      )
    case 'offline':
      return <CloudOff className="h-4 w-4 text-muted-foreground/60" />
    case 'warning':
      return <AlertTriangle className="h-4 w-4 text-status-paused" />
    case 'error':
      return <AlertCircle className="h-4 w-4 text-status-error" />
  }
}

interface SyncDetailsPanelProps {
  isOnline: boolean
  visualState: SyncVisualState
  pendingCount: number
  failedCount: number
  lastSyncTime: number | null
  lastError: string | null
  isRetrying: boolean
  onRetry: () => void
}

function SyncDetailsPanel({
  isOnline,
  visualState,
  pendingCount,
  failedCount,
  lastSyncTime,
  lastError,
  isRetrying,
  onRetry,
}: SyncDetailsPanelProps) {
  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border/50">
        <SyncIcon state={visualState} isRetrying={false} />
        <span className="text-xs font-medium">
          {getStatusHeading(visualState)}
        </span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-3 py-2.5 text-xs">
        <span className="text-muted-foreground">Status</span>
        <span className="text-right font-medium">
          <StatusDot state={visualState} />
          {isOnline ? 'Online' : 'Offline'}
        </span>

        <span className="text-muted-foreground">Pending</span>
        <span className="text-right font-medium">{pendingCount}</span>

        {failedCount > 0 && (
          <>
            <span className="text-muted-foreground">Failed</span>
            <span className="text-right font-medium text-status-error">{failedCount}</span>
          </>
        )}

        <span className="text-muted-foreground">Last sync</span>
        <span className="text-right font-medium">
          {lastSyncTime ? formatRelativeTime(lastSyncTime) : 'Never'}
        </span>
      </div>

      {/* Error message */}
      {lastError && (
        <div className="px-3 pb-2">
          <p className="text-[10px] text-status-error/80 leading-tight line-clamp-2">
            {lastError}
          </p>
        </div>
      )}

      {/* Retry button */}
      <div className="border-t border-border/50 px-3 py-2">
        <button
          onClick={onRetry}
          disabled={isRetrying}
          className={cn(
            'flex items-center justify-center gap-1.5 w-full px-3 py-1.5 rounded-md',
            'text-xs font-medium transition-colors duration-150',
            'bg-secondary hover:bg-secondary/80',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
          )}
        >
          {isRetrying ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
          {isRetrying ? 'Retrying...' : 'Retry Now'}
        </button>
      </div>
    </div>
  )
}

function StatusDot({ state }: { state: SyncVisualState }) {
  const colorClass = {
    synced: 'bg-status-recording',
    syncing: 'bg-status-syncing',
    offline: 'bg-muted-foreground/50',
    warning: 'bg-status-paused',
    error: 'bg-status-error',
  }[state]

  return <span className={cn('inline-block w-1.5 h-1.5 rounded-full mr-1.5', colorClass)} />
}

// --- Helpers ---

function getTooltipText(
  state: SyncVisualState,
  pendingCount: number,
  lastSyncTime: number | null,
  lastError: string | null
): string {
  switch (state) {
    case 'synced':
      return lastSyncTime
        ? `All data synced. Last sync: ${formatRelativeTime(lastSyncTime)}`
        : 'All data synced'
    case 'syncing':
      return `Syncing ${pendingCount} capture${pendingCount !== 1 ? 's' : ''}...`
    case 'offline':
      return pendingCount > 0
        ? `Offline. ${pendingCount} capture${pendingCount !== 1 ? 's' : ''} pending.`
        : 'Offline'
    case 'warning':
      return lastError
        ? `Sync having issues. ${pendingCount} pending. ${lastError}`
        : `Sync having issues. ${pendingCount} capture${pendingCount !== 1 ? 's' : ''} pending.`
    case 'error':
      return `Sync failing. ${pendingCount} capture${pendingCount !== 1 ? 's' : ''} not backed up. Click to retry.`
  }
}

function getStatusLabel(state: SyncVisualState, pendingCount: number): string {
  switch (state) {
    case 'synced':
      return 'Synced'
    case 'syncing':
      return pendingCount > 0 ? `Syncing ${pendingCount}` : 'Syncing'
    case 'offline':
      return 'Offline'
    case 'warning':
      return 'Sync issues'
    case 'error':
      return 'Sync failed'
  }
}

function getStatusHeading(state: SyncVisualState): string {
  switch (state) {
    case 'synced':
      return 'Cloud Sync'
    case 'syncing':
      return 'Syncing...'
    case 'offline':
      return 'Offline'
    case 'warning':
      return 'Sync Issues'
    case 'error':
      return 'Sync Failed'
  }
}

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp
  const diffSec = Math.floor(diffMs / 1000)

  if (diffSec < 10) return 'just now'
  if (diffSec < 60) return `${diffSec}s ago`

  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`

  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`

  const diffDays = Math.floor(diffHr / 24)
  return `${diffDays}d ago`
}
