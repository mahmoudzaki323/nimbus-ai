import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { FolderOpen, Target, Globe, AlertCircle, Plus, Trash2, RefreshCw } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Card } from '@/renderer/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { TaskGridCard } from '@/renderer/components/tasks/TaskGridCard'
import { Pagination } from '@/renderer/components/tasks/Pagination'
import { TasksTabContent } from '@/renderer/components/tasks/TasksTabContent'
import { PlatformsTabContent } from '@/renderer/components/tasks/PlatformsTabContent'
import { variants } from '@/renderer/lib/animations'
import { TASK_PAGE_SIZE_OPTIONS } from '@/renderer/lib/pagination'
import { useTaskStore } from '@/renderer/stores/task-store'
import { usePlatformStore } from '@/renderer/stores/platform-store'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'
import { useLibraryVisitedFlag } from '@/renderer/stores/settings-store'
import type { WorkflowSummary } from '@/shared/types'
import type { TaskDateGroup } from '@/renderer/lib/grouping'

interface TaskGridViewProps {
  sessions: WorkflowSummary[]
  activeSession: WorkflowSummary | null
  sessionsLoading: boolean
  error: string | null
  activeSessions: WorkflowSummary[]
  pagedCompletedSessions: WorkflowSummary[]
  groupedCompletedSessions: TaskDateGroup[]
  tasksPage: number
  tasksTotalPages: number
  tasksPerPage: number
  onTasksPageChange: (page: number) => void
  onTasksPerPageChange: (value: string) => void
  onOpenTask: (sessionId: string) => void
  onTaskStarted: () => void
  onDeleteSession: (sessionId: string) => Promise<boolean>
  onRetry?: () => void
  initialTab?: 'sessions' | 'tasks' | 'platforms'
}

export function TaskGridView({
  sessions,
  activeSession,
  sessionsLoading,
  error,
  activeSessions,
  pagedCompletedSessions,
  groupedCompletedSessions,
  tasksPage,
  tasksTotalPages,
  tasksPerPage,
  onTasksPageChange,
  onTasksPerPageChange,
  onOpenTask,
  onTaskStarted,
  onDeleteSession,
  onRetry,
  initialTab,
}: TaskGridViewProps) {
  const [sessionToDelete, setSessionToDelete] = useState<WorkflowSummary | null>(null)
  const [activeTab, setActiveTab] = useState<string>(initialTab ?? 'sessions')
  const { hasVisitedLibrary, setHasVisitedLibrary } = useLibraryVisitedFlag()

  useEffect(() => {
    if (!hasVisitedLibrary) {
      setHasVisitedLibrary(true)
    }
  }, [hasVisitedLibrary, setHasVisitedLibrary])

  // Get counts for tab badges
  const taskCount = useTaskStore((s) => s.tasks.length)
  const platformCount = usePlatformStore((s) => s.platforms.length)

  const handleDeleteSession = useCallback(async () => {
    if (!sessionToDelete) return

    const success = await onDeleteSession(sessionToDelete.id)

    if (success) {
      toast.success('Session deleted')
    } else {
      toast.error('Failed to delete session')
    }

    setSessionToDelete(null)
  }, [sessionToDelete, onDeleteSession])

  return (
    <motion.div
      variants={variants.fadeIn}
      initial="initial"
      animate="animate"
      className="mx-auto max-w-5xl"
    >
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Your sessions, tasks, and platform knowledge
          </p>
        </div>
        {activeTab === 'sessions' && (
          <Button
            size="sm"
            className="h-8 px-3 rounded-full border-0 bg-primary/50 text-foreground shadow-sm hover:bg-primary/60"
            disabled={!!activeSession}
            onClick={async () => {
              const { startWorkflow } = useWorkflowStore.getState()
              const started = await startWorkflow()
              if (started) {
                onTaskStarted()
              } else {
                toast.error('Failed to start recording')
              }
            }}
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            New Session
          </Button>
        )}
      </div>

      {error && activeTab === 'sessions' && (
        <Card className="mb-6 border-destructive/40 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <p className="flex-1 text-sm">{error}</p>
            {onRetry && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 text-destructive hover:text-destructive"
                onClick={onRetry}
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </Button>
            )}
          </div>
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <div className="flex items-center justify-between">
          <TabsList className="inline-flex w-fit items-center gap-1 rounded-full bg-muted/40 p-1">
            <TabsTrigger value="sessions" className="gap-2 px-3 rounded-full">
              <FolderOpen className="h-4 w-4" />
              Sessions
            </TabsTrigger>
            <TabsTrigger value="tasks" className="gap-2 px-3 rounded-full">
              <Target className="h-4 w-4" />
              Tasks
            </TabsTrigger>
            <TabsTrigger value="platforms" className="gap-2 px-3 rounded-full">
              <Globe className="h-4 w-4" />
              Platforms
            </TabsTrigger>
          </TabsList>
          {activeTab === 'sessions' && groupedCompletedSessions.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Per page</span>
              <Select value={String(tasksPerPage)} onValueChange={onTasksPerPageChange}>
                <SelectTrigger className="h-7 w-[72px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_PAGE_SIZE_OPTIONS.map((option) => (
                    <SelectItem key={option} value={String(option)}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {/* Sessions Tab */}
        <TabsContent value="sessions" className="space-y-6">
          {sessionsLoading && sessions.length === 0 ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Card key={i} className="p-4">
                  <div className="h-16 bg-muted animate-pulse rounded" />
                </Card>
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-center py-16">
              <FolderOpen className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium mb-2">No sessions yet</h3>
              <p className="text-muted-foreground mb-6">
                Start a session to capture your workflows
              </p>
              <Button
                size="sm"
                className="h-9 px-4 rounded-full border-0 bg-primary/50 text-foreground shadow-sm hover:bg-primary/60"
                disabled={!!activeSession}
                onClick={async () => {
                  const { startWorkflow } = useWorkflowStore.getState()
                  const started = await startWorkflow()
                  if (started) {
                    onTaskStarted()
                  } else {
                    toast.error('Failed to start recording')
                  }
                }}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                New Session
              </Button>
            </div>
          ) : (
            <div className="space-y-8">
              {activeSessions.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
                    Active
                  </h2>
                  <div className="flex flex-col gap-1">
                    {activeSessions.map((session) => (
                      <TaskGridCard
                        key={session.id}
                        session={session}
                        isActive={true}
                        onOpen={() => onOpenTask(session.id)}
                        onDelete={() => setSessionToDelete(session)}
                        onRename={async (newName) => {
                          await window.api?.storage?.workflowSessions?.rename?.(session.id, newName)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {groupedCompletedSessions.length > 0 && (
                <div className="space-y-6">
                  {groupedCompletedSessions.map((group) => (
                    <div key={group.date.toISOString()} className="space-y-3">
                      <h3 className="text-sm font-medium text-foreground/80">
                        {group.label}
                      </h3>
                      <div className="flex flex-col gap-1">
                        {group.sessions.map((session) => (
                          <TaskGridCard
                            key={session.id}
                            session={session}
                            isActive={false}
                            onOpen={() => onOpenTask(session.id)}
                            onDelete={() => setSessionToDelete(session)}
                            onRename={async (newName) => {
                              await window.api?.storage?.workflowSessions?.rename?.(session.id, newName)
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                  <Pagination
                    currentPage={tasksPage}
                    totalPages={tasksTotalPages}
                    onPageChange={onTasksPageChange}
                    isLoading={sessionsLoading}
                  />
                </div>
              )}
            </div>
          )}
        </TabsContent>

        {/* Tasks Tab */}
        <TabsContent value="tasks" className="space-y-6">
          <TasksTabContent />
        </TabsContent>

        {/* Platforms Tab */}
        <TabsContent value="platforms" className="space-y-6">
          <PlatformsTabContent />
        </TabsContent>
      </Tabs>

      {sessionToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="glass-bg rounded-lg shadow-xl border p-6 max-w-md w-full"
          >
            <h3 className="text-lg font-semibold mb-2">Delete Session</h3>
            <p className="text-muted-foreground mb-4">
              Are you sure you want to delete this session?
              All captures, screenshots, AI analyses, and related data will be permanently deleted.
            </p>
            <p className="text-destructive text-sm mb-6">
              This action cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setSessionToDelete(null)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={handleDeleteSession}>
                <Trash2 className="mr-2 h-4 w-4" />
                Delete Session
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  )
}
