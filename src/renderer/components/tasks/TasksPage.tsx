import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useRecordingStartedFlag } from '@/renderer/stores/settings-store'
import { useTaskSessions } from '@/renderer/hooks/useTaskSessions'
import { useTaskCaptures } from '@/renderer/hooks/useTaskCaptures'
import { TaskGridView } from '@/renderer/components/tasks/TaskGridView'
import { CaptureTimelineView } from '@/renderer/components/tasks/CaptureTimelineView'
export function TasksPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    sessions,
    activeSession,
    sessionsLoading,
    error,
    fetchSessions,
    startSession,
    endActiveSession,
    deleteSession,
    activeSessions,
    completedSessions,
    groupedCompletedSessions,
    pagedCompletedSessions,
    tasksPage,
    tasksPerPage,
    tasksTotalPages,
    setTasksPage,
    setTasksPerPage,
  } = useTaskSessions()

  const workflowIdFromQuery = searchParams.get('workflowId')
  const tabFromQuery = searchParams.get('tab') as 'sessions' | 'tasks' | 'platforms' | null

  const {
    viewingTaskId,
    viewingSession,
    taskCaptures,
    dateGroups,
    capturesLoading,
    currentPage,
    itemsPerPage,
    totalPages,
    totalCaptures,
    selectedCaptureId,
    detailModalOpen,
    openTask,
    closeTask,
    fetchTaskCaptures,
    handlePageChange,
    handleItemsPerPageChange,
    selectCapture,
    openDetail,
    closeDetail,
  } = useTaskCaptures({ sessions, initialWorkflowId: workflowIdFromQuery })

  const { setHasEverStartedRecording } = useRecordingStartedFlag()
  const [recordingState, setRecordingState] = useState<'recording' | 'paused' | 'stopped'>('stopped')

  useEffect(() => {
    const syncRecordingState = async () => {
      try {
        if (window.api?.recording?.getStatus) {
          const status = await window.api.recording.getStatus()
          setRecordingState(status)
        }
      } catch (error) {
        console.error('Error fetching recording status:', error)
      }
    }

    syncRecordingState()

    if (window.api?.captureEngine?.onStateChange) {
      const unsubscribe = window.api.captureEngine.onStateChange((state: 'recording' | 'paused' | 'stopped') => {
        setRecordingState(state)
      })
      return unsubscribe
    }
  }, [])

  const handleBack = useCallback(() => {
    closeTask()
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('workflowId')
      return next
    }, { replace: true })
  }, [closeTask, setSearchParams])

  const handleTaskStarted = useCallback(async () => {
    setHasEverStartedRecording(true)
    await fetchSessions()
  }, [setHasEverStartedRecording, fetchSessions])

  const handlePauseResume = useCallback(async () => {
    try {
      if (recordingState === 'recording' && window.api?.recording?.pause) {
        const result = await window.api.recording.pause()
        if (result.success) {
          setRecordingState('paused')
          toast.info('Recording paused')
        } else {
          toast.error(result.error || 'Failed to pause recording')
        }
        return
      }

      if (recordingState !== 'recording' && activeSession) {
        const resumed = await startSession()
        if (resumed) {
          setRecordingState('recording')
          toast.success('Recording resumed')
        } else {
          toast.error('Failed to resume recording')
        }
      }
    } catch (error) {
      console.error('Error toggling recording state:', error)
      toast.error('Failed to update recording state')
    }
  }, [activeSession, recordingState, startSession])

  const handleEndTask = useCallback(async () => {
    const ended = await endActiveSession()
    if (ended) {
      toast.success('Task ended')
    } else {
      toast.error('Failed to end task')
    }
    await fetchSessions()

    if (viewingTaskId && viewingTaskId === activeSession?.id) {
      fetchTaskCaptures(viewingTaskId, currentPage)
    }
  }, [endActiveSession, fetchSessions, activeSession?.id, viewingTaskId, fetchTaskCaptures, currentPage])

  const handleTasksPageChange = useCallback((page: number) => {
    setTasksPage(page)
  }, [setTasksPage])

  const handleTasksPerPageChange = useCallback((value: string) => {
    const nextValue = Number(value)
    if (!Number.isFinite(nextValue) || nextValue === tasksPerPage) return
    setTasksPerPage(nextValue)
    setTasksPage(1)
  }, [tasksPerPage, setTasksPerPage, setTasksPage])

  const handleViewDetail = useCallback((id: string) => {
    selectCapture(id)
    openDetail(id)
  }, [selectCapture, openDetail])

  const handleDeleteSession = useCallback((sessionId: string) => {
    return deleteSession(sessionId)
  }, [deleteSession])

  if (viewingSession) {
    return (
      <CaptureTimelineView
        viewingSession={viewingSession}
        activeSession={activeSession}
        recordingState={recordingState}
        dateGroups={dateGroups}
        selectedCaptureId={selectedCaptureId}
        totalCaptures={totalCaptures}
        totalPages={totalPages}
        currentPage={currentPage}
        capturesLoading={capturesLoading}
        itemsPerPage={itemsPerPage}
        shownCapturesCount={taskCaptures.length}
        detailModalOpen={detailModalOpen}
        onBack={handleBack}
        onPauseResume={handlePauseResume}
        onEndTask={handleEndTask}
        onItemsPerPageChange={handleItemsPerPageChange}
        onPageChange={handlePageChange}
        onSelectCapture={selectCapture}
        onViewDetail={handleViewDetail}
        onDetailOpenChange={(open) => !open && closeDetail()}
      />
    )
  }

  // Workflow targeted but session data isn't ready yet — show loading, not the grid
  if (viewingTaskId || workflowIdFromQuery) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" />
      </div>
    )
  }

  return (
    <TaskGridView
      sessions={sessions}
      activeSession={activeSession}
      sessionsLoading={sessionsLoading}
      error={error}
      activeSessions={activeSessions}
      pagedCompletedSessions={pagedCompletedSessions}
      groupedCompletedSessions={groupedCompletedSessions}
      tasksPage={tasksPage}
      tasksTotalPages={tasksTotalPages}
      tasksPerPage={tasksPerPage}
      onTasksPageChange={handleTasksPageChange}
      onTasksPerPageChange={handleTasksPerPageChange}
      onOpenTask={openTask}
      onTaskStarted={handleTaskStarted}
      onDeleteSession={handleDeleteSession}
      onRetry={fetchSessions}
      initialTab={tabFromQuery ?? undefined}
    />
  )
}
