import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { format, formatDistanceToNow } from 'date-fns'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Cloud,
  FolderOpen,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Square,
  WifiOff,
} from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Card, CardContent } from '@/renderer/components/ui/card'
import { Badge } from '@/renderer/components/ui/badge'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'
import { useRecordingStartedFlag, useLibraryVisitedFlag } from '@/renderer/stores/settings-store'
import { useSettingsStore } from '@/renderer/stores/settings-store'
import { useTaskStore } from '@/renderer/stores/task-store'
import { usePlatformStore } from '@/renderer/stores/platform-store'
import { usePendingQuestions } from '@/renderer/stores/questions-store'
import { staggerContainer, staggerItem, transitions, prefersReducedMotion } from '@/renderer/lib/animations'
import { cn } from '@/renderer/lib/utils'
import { toast } from 'sonner'

type RecordingState = 'recording' | 'paused' | 'stopped'

interface SyncSnapshot {
  isOnline: boolean
  state: string
  pendingCount: number
  syncingCount: number
  failedCount: number
  lastSyncTime: number | null
  error: string | null
  lastErrorAt: number | null
  consecutiveFailureCount: number
}

/** Stat card data for the value summary row */
interface StatCardData {
  label: string
  value: string | number
  href: string
}

function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`
}

function formatRelativeTime(timestamp: number): string {
  const now = Date.now()
  const diff = now - timestamp
  const minutes = Math.floor(diff / (1000 * 60))
  const hours = Math.floor(diff / (1000 * 60 * 60))
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))

  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (hours < 24) return `${hours}h ago`
  if (days === 1) return 'yesterday'
  return `${days}d ago`
}

/**
 * Reusable stat card with consistent interactive states.
 * Uses glass-card for macOS translucency, hover-lift for feedback,
 * and focus-visible ring for keyboard accessibility.
 */
function StatCard({ label, value, href }: StatCardData & { href: string }) {
  const navigate = useNavigate()
  return (
    <button
      onClick={() => navigate(href)}
      aria-label={`${label}: ${value}. View details.`}
      className={cn(
        'glass-card rounded-lg border border-border/50 p-4 text-left',
        'transition-all duration-150 ease-out',
        'hover:scale-[1.02] hover:border-border/80 hover:shadow-md',
        'active:scale-[0.98]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </button>
  )
}

export function DashboardPage() {
  const navigate = useNavigate()
  const { activeWorkflow, recentWorkflows, isLoading, error, stopWorkflow, startWorkflow, fetchRecentWorkflows, clearError } =
    useWorkflowStore()
  const { hasEverStartedRecording, setHasEverStartedRecording } = useRecordingStartedFlag()
  const { hasVisitedLibrary } = useLibraryVisitedFlag()
  const mcpApiKey = useSettingsStore(s => s.mcpApiKey)

  const taskCount = useTaskStore(s => s.tasks.length)
  const fetchTasks = useTaskStore(s => s.fetchTasks)
  const platformCount = usePlatformStore(s => s.platforms.length)
  const fetchPlatforms = usePlatformStore(s => s.fetchPlatforms)

  const { questions: pendingQuestions, fetchPendingQuestions } = usePendingQuestions()

  const [recordingState, setRecordingState] = useState<RecordingState>('stopped')
  const [syncSnapshot, setSyncSnapshot] = useState<SyncSnapshot | null>(null)

  useEffect(() => {
    fetchRecentWorkflows()
  }, [fetchRecentWorkflows])

  useEffect(() => {
    fetchTasks()
    fetchPlatforms()
  }, [fetchTasks, fetchPlatforms])

  useEffect(() => {
    fetchPendingQuestions()
  }, [fetchPendingQuestions])

  useEffect(() => {
    const mapSyncSnapshot = (status: {
      isOnline?: boolean
      state?: string
      pendingCount?: number
      pending?: number
      syncingCount?: number
      failedCount?: number
      lastSyncTime?: number | null
      error?: string | null
      lastErrorAt?: number | null
      consecutiveFailureCount?: number
    }): SyncSnapshot => ({
      isOnline: status.isOnline !== false,
      state: typeof status.state === 'string' ? status.state : 'idle',
      pendingCount:
        typeof status.pendingCount === 'number' ? status.pendingCount : (status.pending ?? 0),
      syncingCount: typeof status.syncingCount === 'number' ? status.syncingCount : 0,
      failedCount: typeof status.failedCount === 'number' ? status.failedCount : 0,
      lastSyncTime: typeof status.lastSyncTime === 'number' ? status.lastSyncTime : null,
      error: typeof status.error === 'string' && status.error.trim().length > 0 ? status.error : null,
      lastErrorAt: typeof status.lastErrorAt === 'number' ? status.lastErrorAt : null,
      consecutiveFailureCount:
        typeof status.consecutiveFailureCount === 'number' ? status.consecutiveFailureCount : 0,
    })

    const syncState = async () => {
      try {
        if (window.api?.recording?.getStatus) {
          const status = await window.api.recording.getStatus()
          setRecordingState(status)
        }
        if (window.api?.sync?.getStatus) {
          const status = await window.api.sync.getStatus()
          setSyncSnapshot(mapSyncSnapshot(status))
        }
      } catch (error) {
        console.error('[Dashboard] Error fetching status:', error)
      }
    }

    syncState()

    const unsubscribers: Array<(() => void) | undefined> = []

    if (window.api?.captureEngine?.onStateChange) {
      const unsubscribeCapture = window.api.captureEngine.onStateChange((state: RecordingState) => {
        setRecordingState(state)
      })
      unsubscribers.push(unsubscribeCapture)
    }

    if (window.api?.sync?.onStatusUpdate) {
      const unsubscribeSyncStatus = window.api.sync.onStatusUpdate((status) => {
        setSyncSnapshot(mapSyncSnapshot(status))
      })
      unsubscribers.push(unsubscribeSyncStatus)
    }

    if (window.api?.sync?.onError) {
      const unsubscribeSyncError = window.api.sync.onError((error) => {
        setSyncSnapshot((prev) => ({
          isOnline: prev?.isOnline ?? true,
          state: 'error',
          pendingCount: prev?.pendingCount ?? 0,
          syncingCount: prev?.syncingCount ?? 0,
          failedCount: prev?.failedCount ?? 0,
          lastSyncTime: prev?.lastSyncTime ?? null,
          error: error.message,
          lastErrorAt: Date.now(),
          consecutiveFailureCount: (prev?.consecutiveFailureCount ?? 0) + 1,
        }))
      })
      unsubscribers.push(unsubscribeSyncError)
    }

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe?.())
    }
  }, [])

  const isRecording = recordingState === 'recording'
  const isPaused = recordingState === 'paused'

  const handlePauseResume = async () => {
    try {
      if (isRecording && window.api?.recording?.pause) {
        const result = await window.api.recording.pause()
        if (result.success) {
          setRecordingState('paused')
          toast.info('Recording paused')
        } else {
          toast.error(result.error || 'Failed to pause recording')
        }
      } else if (!isRecording && activeWorkflow) {
        const resumed = await startWorkflow()
        if (resumed) {
          toast.success('Recording resumed')
        } else {
          toast.error('Failed to resume recording')
        }
      }
    } catch {
      toast.error('Failed to update recording state')
    }
  }

  const handleEndWorkflow = async () => {
    try {
      const stopped = await stopWorkflow()
      if (stopped) {
        toast.success('Recording ended')
      } else {
        toast.error('Failed to end recording')
      }
    } catch {
      toast.error('Failed to end recording')
    }
  }

  const handleViewWorkflow = (workflowId: string) => {
    navigate(`/tasks?workflowId=${workflowId}`)
  }

  const handleWorkflowStarted = () => {
    setHasEverStartedRecording(true)
    toast.success('Workflow started')
  }

  const recentItems = useMemo(() => recentWorkflows.slice(0, 5), [recentWorkflows])

  const hasSyncIssues =
    !!syncSnapshot &&
    (!syncSnapshot.isOnline ||
      syncSnapshot.state === 'error' ||
      syncSnapshot.failedCount > 0 ||
      syncSnapshot.consecutiveFailureCount > 0 ||
      !!syncSnapshot.error)

  const backlogCount = (syncSnapshot?.pendingCount ?? 0) + (syncSnapshot?.syncingCount ?? 0)
  const hasPendingBacklog = backlogCount > 0

  // Getting started checklist
  const showGettingStarted = recentWorkflows.length < 3
  const checklistItems = [
    {
      label: 'Record your first workflow',
      completed: hasEverStartedRecording || recentWorkflows.length > 0,
      onClick: async () => {
        const started = await startWorkflow()
        if (started) {
          handleWorkflowStarted()
        } else {
          const { quotaExceeded } = useWorkflowStore.getState()
          if (!quotaExceeded) {
            toast.error('Failed to start recording')
          }
        }
      },
    },
    {
      label: 'Review what Nimbus learned',
      completed: hasVisitedLibrary,
      onClick: () => navigate('/tasks'),
    },
    {
      label: 'Connect Claude Desktop',
      completed: mcpApiKey !== null,
      onClick: () => navigate('/settings'),
    },
  ]

  // Stat cards data -- keeps the JSX clean
  const statCards: StatCardData[] = [
    { label: 'Workflows', value: recentWorkflows.length, href: '/tasks' },
    { label: 'Tasks Learned', value: taskCount, href: '/tasks?tab=tasks' },
    { label: 'Platforms', value: platformCount, href: '/tasks?tab=platforms' },
  ]

  return (
    <motion.div
      variants={staggerContainer(prefersReducedMotion ? 0 : 0.06)}
      initial="initial"
      animate="animate"
      className="mx-auto max-w-6xl space-y-4"
    >
      {/* ---------------------------------------------------------------- */}
      {/* 1. Header                                                        */}
      {/* ---------------------------------------------------------------- */}
      <motion.div variants={staggerItem} transition={transitions.snappy}>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {format(new Date(), 'EEEE, MMMM d')}
        </p>
      </motion.div>

      {/* ---------------------------------------------------------------- */}
      {/* 2. Compact recording controls                                    */}
      {/* Border and ring animate smoothly between recording states.       */}
      {/* The dot pulses during active recording using the design system   */}
      {/* recording-indicator class.                                       */}
      {/* ---------------------------------------------------------------- */}
      <motion.div
        variants={staggerItem}
        transition={transitions.snappy}
        className={cn(
          'glass-card flex items-center gap-3 rounded-lg border px-4 py-3',
          'transition-all duration-200 ease-out',
          isRecording
            ? 'border-status-recording/30 ring-1 ring-status-recording/20'
            : 'border-border/50'
        )}
      >
        {/* Recording state indicator dot */}
        <div
          className={cn(
            'h-2.5 w-2.5 shrink-0 rounded-full',
            isRecording && 'recording-indicator',
            isPaused && 'bg-status-paused',
            !isRecording && !isPaused && 'bg-muted-foreground/40'
          )}
          aria-hidden="true"
        />
        <p className="text-sm font-medium">
          {isRecording ? 'Observing' : isPaused ? 'Paused' : 'Ready'}
        </p>

        <div className="ml-auto flex items-center gap-2">
          {activeWorkflow ? (
            <>
              <Button
                variant={isRecording ? 'outline' : 'secondary'}
                size="sm"
                onClick={handlePauseResume}
                className={cn(
                  'h-8',
                  isRecording
                    ? 'border-border/60 bg-background/50 hover:bg-muted/40'
                    : 'bg-muted/70 hover:bg-muted'
                )}
              >
                {isRecording ? (
                  <Pause className="mr-2 h-4 w-4" />
                ) : (
                  <Play className="mr-2 h-4 w-4" />
                )}
                {isRecording ? 'Pause' : 'Resume'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleEndWorkflow}
                className="h-8 border-destructive/40 text-destructive hover:bg-destructive/10"
              >
                <Square className="mr-2 h-4 w-4" />
                End
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8"
                onClick={() => handleViewWorkflow(activeWorkflow.id)}
              >
                Open
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              className="h-8 rounded-full border-0 bg-primary/90 px-4 text-primary-foreground hover:bg-primary"
              onClick={async () => {
                const started = await startWorkflow()
                if (started) {
                  handleWorkflowStarted()
                } else {
                  const { quotaExceeded } = useWorkflowStore.getState()
                  if (!quotaExceeded) {
                    toast.error('Failed to start recording')
                  }
                }
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Start Recording
            </Button>
          )}
        </div>
      </motion.div>

      {/* ---------------------------------------------------------------- */}
      {/* 3. Value summary row                                             */}
      {/* Uses the extracted StatCard component for consistent interactive  */}
      {/* states, glass translucency, and keyboard accessibility.          */}
      {/* ---------------------------------------------------------------- */}
      <motion.div
        variants={staggerItem}
        transition={transitions.snappy}
        className="grid grid-cols-3 gap-3"
      >
        {statCards.map((card) => (
          <StatCard key={card.label} {...card} />
        ))}
      </motion.div>

      {/* ---------------------------------------------------------------- */}
      {/* 4. Getting started checklist                                     */}
      {/* Shown for new users (< 3 workflows). Uses AnimatePresence so it */}
      {/* exits gracefully once the user completes onboarding.             */}
      {/* ---------------------------------------------------------------- */}
      <AnimatePresence>
        {showGettingStarted && (
          <motion.div
            variants={staggerItem}
            transition={transitions.snappy}
            exit={{ opacity: 0, height: 0, marginTop: 0 }}
          >
            <Card className="glass-card border-border/50">
              <CardContent className="p-4">
                <p className="text-sm font-medium mb-3">Get started</p>
                <div className="space-y-1">
                  {checklistItems.map((item) => (
                    <button
                      key={item.label}
                      onClick={item.onClick}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm',
                        'transition-colors duration-150 hover:bg-accent/20',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
                      )}
                    >
                      {item.completed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-status-recording" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                      )}
                      <span className={cn(item.completed && 'text-muted-foreground line-through')}>
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---------------------------------------------------------------- */}
      {/* 5. Recent workflows + Pending questions — side-by-side on lg      */}
      {/* ---------------------------------------------------------------- */}
      <motion.div
        variants={staggerItem}
        transition={transitions.snappy}
        className="grid gap-4 lg:grid-cols-[2fr_1fr]"
      >
        {/* Recent Workflows */}
        <Card className="glass-card border-border/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h2 className="flex items-center gap-2 text-base font-medium">
                <FolderOpen className="h-4 w-4 text-muted-foreground" />
                Recent Workflows
              </h2>
              <Button variant="ghost" size="sm" onClick={() => navigate('/tasks')} className="h-8">
                View All
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </div>

            {error && (
              <div className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                <div className="flex items-center gap-2 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span className="flex-1">{error}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-destructive hover:text-destructive"
                    onClick={() => { clearError(); fetchRecentWorkflows() }}
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry
                  </Button>
                </div>
              </div>
            )}

            {isLoading && recentItems.length === 0 ? (
              <div className="divide-y divide-border/40">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-28" />
                    </div>
                    <Skeleton className="h-4 w-4" />
                  </div>
                ))}
              </div>
            ) : recentItems.length === 0 && !error ? (
              <div className="rounded-lg border border-border/40 bg-background/20 p-6 text-center">
                <FolderOpen className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
                <p className="text-sm font-medium">No workflows yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Start a recording to let Nimbus observe and learn your workflows.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {recentItems.map((workflow) => {
                  const isActive = activeWorkflow?.id === workflow.id
                  return (
                    <button
                      key={workflow.id}
                      onClick={() => handleViewWorkflow(workflow.id)}
                      className={cn(
                        'group flex w-full items-center justify-between gap-3 rounded-md px-2 py-3 text-left',
                        'transition-colors duration-150 hover:bg-accent/20',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{workflow.name}</p>
                        {workflow.aiSummary && (
                          <p className="mt-0.5 text-xs text-muted-foreground/80 line-clamp-1">
                            {workflow.aiSummary}
                          </p>
                        )}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {workflow.endedAt
                            ? formatDuration(workflow.endedAt - workflow.startedAt)
                            : 'In progress'}
                          {' \u2022 '}
                          {formatDistanceToNow(workflow.startedAt, { addSuffix: true })}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isActive && (
                          <Badge variant="secondary" className="h-5 border border-border/50 text-[10px]">
                            Active
                          </Badge>
                        )}
                        <ArrowRight className="h-4 w-4 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Pending Questions */}
        <Card className="glass-card border-border/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h2 className="flex items-center gap-2 text-base font-medium">
                <MessageSquareText className="h-4 w-4 text-muted-foreground" />
                Pending Questions
                {pendingQuestions.length > 0 && (
                  <Badge variant="secondary" className="ml-1">
                    {pendingQuestions.length}
                  </Badge>
                )}
              </h2>
            </div>

            {pendingQuestions.length === 0 ? (
              <div className="rounded-lg border border-border/40 bg-background/20 p-6 text-center">
                <MessageSquareText className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
                <p className="text-sm font-medium">No pending questions</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  During recording, AI may ask questions to better understand your workflows.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {pendingQuestions.map((question) => (
                  <button
                    key={question.id}
                    onClick={() => navigate('/questions')}
                    className={cn(
                      'group flex w-full items-start gap-3 rounded-md px-2 py-3 text-left',
                      'transition-colors duration-150 hover:bg-accent/20',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm line-clamp-2">{question.question_text}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatRelativeTime(question.created_at)}
                      </p>
                    </div>
                    <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ---------------------------------------------------------------- */}
      {/* 7. Sync status                                                   */}
      {/* Single-line footer. AnimatePresence prevents a layout jump when   */}
      {/* sync data has not yet loaded.                                     */}
      {/* ---------------------------------------------------------------- */}
      <AnimatePresence>
        {syncSnapshot && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transitions.fade}
            className="flex items-center gap-2 pb-1 text-xs text-muted-foreground"
          >
            {!syncSnapshot.isOnline ? (
              <WifiOff className="h-3.5 w-3.5" />
            ) : hasSyncIssues ? (
              <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
            ) : hasPendingBacklog ? (
              <Cloud className="h-3.5 w-3.5 animate-pulse" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-status-recording" />
            )}
            <span>
              {!syncSnapshot.isOnline
                ? 'Offline'
                : hasSyncIssues
                  ? syncSnapshot.error || 'Sync issue'
                  : hasPendingBacklog
                    ? `Syncing ${backlogCount} capture${backlogCount === 1 ? '' : 's'}...`
                    : 'All synced'}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
