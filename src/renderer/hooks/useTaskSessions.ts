import { useCallback, useEffect, useMemo, useState } from 'react'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'
import { groupTasksByDate } from '@/renderer/lib/grouping'
import { DEFAULT_TASK_PAGE_SIZE } from '@/renderer/lib/pagination'
import type { WorkflowSummary } from '@/shared/types'

export function useTaskSessions() {
  const {
    recentWorkflows,
    activeWorkflow,
    isLoading,
    error,
    fetchRecentWorkflows,
    startWorkflow,
    stopWorkflow,
  } = useWorkflowStore()

  const [tasksPage, setTasksPage] = useState(1)
  const [tasksPerPage, setTasksPerPage] = useState<number>(DEFAULT_TASK_PAGE_SIZE)

  useEffect(() => {
    fetchRecentWorkflows()
  }, [fetchRecentWorkflows])

  // Build a WorkflowSummary-shaped active session for components
  const activeSession: WorkflowSummary | null = useMemo(() => {
    if (!activeWorkflow) return null
    return {
      id: activeWorkflow.id,
      name: activeWorkflow.name ?? `Workflow ${new Date(activeWorkflow.startedAt).toLocaleTimeString()}`,
      status: activeWorkflow.status,
      startedAt: activeWorkflow.startedAt,
      captureCount: activeWorkflow.captureCount,
      analysisCount: activeWorkflow.analysisCount,
      aiSummary: null
    }
  }, [activeWorkflow])

  // Active sessions list (currently only one active at a time)
  const activeSessions: WorkflowSummary[] = useMemo(
    () => (activeSession ? [activeSession] : []),
    [activeSession]
  )

  const completedSessions = useMemo(
    () =>
      recentWorkflows.filter((w: WorkflowSummary) => {
        if (!activeSession) return true
        return w.id !== activeSession.id
      }),
    [recentWorkflows, activeSession]
  )

  const tasksTotalPages = Math.ceil(completedSessions.length / tasksPerPage) || 1

  const pagedCompletedSessions = useMemo(() => {
    const start = (tasksPage - 1) * tasksPerPage
    return completedSessions.slice(start, start + tasksPerPage)
  }, [completedSessions, tasksPage, tasksPerPage])

  const groupedCompletedSessions = useMemo(
    () => groupTasksByDate(pagedCompletedSessions),
    [pagedCompletedSessions]
  )

  useEffect(() => {
    if (tasksPage > tasksTotalPages) {
      setTasksPage(tasksTotalPages)
    }
  }, [tasksPage, tasksTotalPages])

  const deleteSession = useCallback(async (sessionId: string) => {
    try {
      if (window.api?.storage?.workflowSessions?.delete) {
        const result = await window.api.storage.workflowSessions.delete(sessionId)
        if (!result.success) {
          console.error('Failed to delete workflow session:', result.error ?? 'Unknown error')
          return false
        }

        await fetchRecentWorkflows()
        return true
      }

      if (window.api?.storage?.deleteWorkflow) {
        const result = await window.api.storage.deleteWorkflow(sessionId)
        if (!result.success) {
          console.error('Failed to delete workflow session:', result.error ?? 'Unknown error')
          return false
        }

        await fetchRecentWorkflows()
        return true
      }
      return false
    } catch (err) {
      console.error('Failed to delete workflow:', err)
      return false
    }
  }, [fetchRecentWorkflows])

  return {
    sessions: recentWorkflows,
    activeSession,
    sessionsLoading: isLoading,
    error,
    fetchSessions: fetchRecentWorkflows,
    startSession: startWorkflow,
    endActiveSession: stopWorkflow,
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
  }
}
