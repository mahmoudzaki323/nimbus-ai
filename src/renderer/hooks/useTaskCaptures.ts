import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useCapturesStore } from '@/renderer/stores/captures-store'
import { useCaptureGroups } from '@/renderer/hooks/useCaptureGroups'
import { parseCapture } from '@/renderer/lib/capture-utils'
import { DEFAULT_CAPTURE_PAGE_SIZE } from '@/renderer/lib/pagination'
import type { WorkflowSummary } from '@/shared/types'
import type { TimelineCapture } from '@/renderer/types'

interface UseTaskCapturesOptions {
  sessions: WorkflowSummary[]
  initialWorkflowId?: string | null
}

export function useTaskCaptures({ sessions, initialWorkflowId }: UseTaskCapturesOptions) {
  const {
    selectCapture,
    openDetail,
    closeDetail,
    detailModalOpen,
    selectedCaptureId,
    setCaptures: syncCapturesToStore,
  } = useCapturesStore()

  const [viewingTaskId, setViewingTaskId] = useState<string | null>(initialWorkflowId ?? null)

  // Sync when initialWorkflowId changes (handles non-remount navigations)
  useEffect(() => {
    if (initialWorkflowId) {
      setViewingTaskId(initialWorkflowId)
    }
  }, [initialWorkflowId])

  const [taskCaptures, setTaskCaptures] = useState<TimelineCapture[]>([])
  const [capturesLoading, setCapturesLoading] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState<number>(DEFAULT_CAPTURE_PAGE_SIZE)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCaptures, setTotalCaptures] = useState(0)

  const viewingSession = useMemo(
    () => sessions.find((session) => session.id === viewingTaskId) ?? null,
    [sessions, viewingTaskId]
  )

  const dateGroups = useCaptureGroups(taskCaptures)

  const fetchTaskCaptures = useCallback(
    async (sessionId: string, page = 1) => {
      if (!window.api?.storage?.getCaptures) return

      setCapturesLoading(true)
      try {
        const result = await window.api.storage.getCaptures({
          limit: itemsPerPage,
          offset: (page - 1) * itemsPerPage,
          order: 'desc',
          workflowId: sessionId,
        })

        const captures = result.captures.map(parseCapture)

        setTaskCaptures(captures)
        syncCapturesToStore(captures)
        setTotalCaptures(result.total)
        setTotalPages(Math.ceil(result.total / itemsPerPage) || 1)
        setCurrentPage(page)
      } catch (error) {
        console.error('Failed to fetch task captures:', error)
        toast.error('Failed to load captures')
      } finally {
        setCapturesLoading(false)
      }
    },
    [itemsPerPage, syncCapturesToStore]
  )

  useEffect(() => {
    if (viewingTaskId) {
      fetchTaskCaptures(viewingTaskId, 1)
    }
  }, [itemsPerPage, viewingTaskId, fetchTaskCaptures])

  const openTask = useCallback(
    (sessionId: string) => {
      setViewingTaskId(sessionId)
      selectCapture(null)
      fetchTaskCaptures(sessionId, 1)
    },
    [fetchTaskCaptures, selectCapture]
  )

  const closeTask = useCallback(() => {
    setViewingTaskId(null)
    setTaskCaptures([])
    selectCapture(null)
    setCurrentPage(1)
  }, [selectCapture])

  const handlePageChange = useCallback(
    (page: number) => {
      if (viewingTaskId) {
        selectCapture(null)
        fetchTaskCaptures(viewingTaskId, page)
      }
    },
    [viewingTaskId, fetchTaskCaptures, selectCapture]
  )

  const handleItemsPerPageChange = useCallback(
    (value: string) => {
      const nextValue = Number(value)
      if (!Number.isFinite(nextValue) || nextValue === itemsPerPage) return
      selectCapture(null)
      setItemsPerPage(nextValue)
      setCurrentPage(1)
    },
    [itemsPerPage, selectCapture]
  )

  return {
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
  }
}
