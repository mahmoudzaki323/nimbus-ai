import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useTaskSessions } from './useTaskSessions'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'
import type { WorkflowSummary } from '@/shared/types'

function makeWorkflow(overrides: Partial<WorkflowSummary> = {}): WorkflowSummary {
  return {
    id: 'wf-1',
    name: 'Test Workflow',
    status: 'completed',
    startedAt: Date.now() - 60_000,
    captureCount: 10,
    analysisCount: 3,
    aiSummary: null,
    ...overrides,
  }
}

describe('useTaskSessions', () => {
  beforeEach(() => {
    useWorkflowStore.getState().reset()
    vi.clearAllMocks()

    // Mock list to return empty by default
    ;(window.api.storage.workflowSessions.list as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(window.api.storage.workflowSessions.getActive as ReturnType<typeof vi.fn>).mockResolvedValue(
      null
    )
  })

  it('returns initial state with empty sessions', async () => {
    const { result } = renderHook(() => useTaskSessions())

    await waitFor(() => {
      expect(result.current.sessionsLoading).toBe(false)
    })

    expect(result.current.sessions).toEqual([])
    expect(result.current.activeSession).toBeNull()
    expect(result.current.activeSessions).toEqual([])
    expect(result.current.completedSessions).toEqual([])
  })

  it('calls fetchRecentWorkflows on mount', () => {
    renderHook(() => useTaskSessions())

    // fetchRecentWorkflows should call the API
    expect(window.api.storage.workflowSessions.list).toHaveBeenCalled()
  })

  it('provides activeSession when there is an active workflow', async () => {
    useWorkflowStore.setState({
      activeWorkflow: {
        id: 'wf-active',
        name: 'Active Workflow',
        status: 'recording',
        startedAt: Date.now(),
        captureCount: 5,
        analysisCount: 1,
        aiStatus: 'idle',
      },
    })

    const { result } = renderHook(() => useTaskSessions())

    expect(result.current.activeSession).not.toBeNull()
    expect(result.current.activeSession?.id).toBe('wf-active')
    expect(result.current.activeSession?.name).toBe('Active Workflow')
    expect(result.current.activeSessions).toHaveLength(1)
  })

  it('filters active session out of completed sessions', async () => {
    const workflows: WorkflowSummary[] = [
      makeWorkflow({ id: 'wf-active', status: 'recording' }),
      makeWorkflow({ id: 'wf-completed-1', status: 'completed' }),
      makeWorkflow({ id: 'wf-completed-2', status: 'completed' }),
    ]

    useWorkflowStore.setState({
      activeWorkflow: {
        id: 'wf-active',
        name: 'Active Workflow',
        status: 'recording',
        startedAt: Date.now(),
        captureCount: 5,
        analysisCount: 1,
        aiStatus: 'idle',
      },
      recentWorkflows: workflows,
    })

    const { result } = renderHook(() => useTaskSessions())

    expect(result.current.completedSessions).toHaveLength(2)
    expect(result.current.completedSessions.every((s) => s.id !== 'wf-active')).toBe(true)
  })

  it('paginates completed sessions', () => {
    const workflows = Array.from({ length: 25 }, (_, i) =>
      makeWorkflow({ id: `wf-${i}`, status: 'completed', startedAt: Date.now() - i * 60_000 })
    )

    useWorkflowStore.setState({ recentWorkflows: workflows })

    const { result } = renderHook(() => useTaskSessions())

    // Default page size is 10 (DEFAULT_TASK_PAGE_SIZE)
    expect(result.current.pagedCompletedSessions.length).toBeLessThanOrEqual(
      result.current.tasksPerPage
    )
    expect(result.current.tasksTotalPages).toBeGreaterThan(1)
    expect(result.current.tasksPage).toBe(1)
  })

  it('setTasksPage changes the current page', () => {
    const workflows = Array.from({ length: 25 }, (_, i) =>
      makeWorkflow({ id: `wf-${i}`, status: 'completed', startedAt: Date.now() - i * 60_000 })
    )

    useWorkflowStore.setState({ recentWorkflows: workflows })

    const { result } = renderHook(() => useTaskSessions())

    act(() => {
      result.current.setTasksPage(2)
    })

    expect(result.current.tasksPage).toBe(2)
  })

  it('setTasksPerPage changes items per page', () => {
    const { result } = renderHook(() => useTaskSessions())

    act(() => {
      result.current.setTasksPerPage(20)
    })

    expect(result.current.tasksPerPage).toBe(20)
  })

  it('deleteSession calls the API and refreshes', async () => {
    ;(window.api.storage.workflowSessions.delete as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
    })

    const { result } = renderHook(() => useTaskSessions())

    let deleteResult: boolean
    await act(async () => {
      deleteResult = await result.current.deleteSession('wf-1')
    })

    expect(deleteResult!).toBe(true)
    expect(window.api.storage.workflowSessions.delete).toHaveBeenCalledWith('wf-1')
  })

  it('deleteSession returns false on API failure', async () => {
    ;(window.api.storage.workflowSessions.delete as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: false,
      error: 'Not found',
    })

    const { result } = renderHook(() => useTaskSessions())

    let deleteResult: boolean
    await act(async () => {
      deleteResult = await result.current.deleteSession('wf-nonexistent')
    })

    expect(deleteResult!).toBe(false)
  })

  it('deleteSession handles exceptions', async () => {
    ;(window.api.storage.workflowSessions.delete as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Network error')
    )

    const { result } = renderHook(() => useTaskSessions())

    let deleteResult: boolean
    await act(async () => {
      deleteResult = await result.current.deleteSession('wf-1')
    })

    expect(deleteResult!).toBe(false)
  })

  it('provides groupedCompletedSessions', () => {
    const today = new Date()
    today.setHours(10, 0, 0, 0)

    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)

    const workflows = [
      makeWorkflow({ id: 'wf-1', startedAt: today.getTime() }),
      makeWorkflow({ id: 'wf-2', startedAt: yesterday.getTime() }),
    ]

    useWorkflowStore.setState({ recentWorkflows: workflows })

    const { result } = renderHook(() => useTaskSessions())

    expect(result.current.groupedCompletedSessions.length).toBeGreaterThanOrEqual(1)
  })

  it('adjusts page when tasksPage exceeds totalPages', () => {
    // Start with 25 workflows = 3 pages
    const workflows = Array.from({ length: 25 }, (_, i) =>
      makeWorkflow({ id: `wf-${i}`, status: 'completed' })
    )

    useWorkflowStore.setState({ recentWorkflows: workflows })

    const { result } = renderHook(() => useTaskSessions())

    // Go to page 3
    act(() => {
      result.current.setTasksPage(3)
    })
    expect(result.current.tasksPage).toBe(3)

    // Now reduce workflows to 5 = 1 page
    act(() => {
      useWorkflowStore.setState({
        recentWorkflows: workflows.slice(0, 5),
      })
    })

    // Page should auto-adjust
    expect(result.current.tasksPage).toBeLessThanOrEqual(result.current.tasksTotalPages)
  })
})
