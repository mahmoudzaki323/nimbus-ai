import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useTaskCaptures } from './useTaskCaptures'
import { useCapturesStore } from '@/renderer/stores/captures-store'
import type { WorkflowSummary } from '@/shared/types'

// Mock sonner toast (already globally mocked in test-setup, but ensure it's available)
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}))

function makeSessions(count: number): WorkflowSummary[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `session-${i + 1}`,
    name: `Session ${i + 1}`,
    status: 'completed' as const,
    startedAt: Date.now() - (count - i) * 60_000,
    captureCount: 10 * (i + 1),
    analysisCount: 2 * (i + 1),
    aiSummary: null,
  }))
}

describe('useTaskCaptures', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useCapturesStore.getState().selectCapture(null)
    // Reset getCaptures mock to default
    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: [],
      total: 0,
    })
  })

  it('returns initial state with no task viewing', () => {
    const sessions = makeSessions(3)
    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    expect(result.current.viewingTaskId).toBeNull()
    expect(result.current.viewingSession).toBeNull()
    expect(result.current.taskCaptures).toEqual([])
    expect(result.current.capturesLoading).toBe(false)
    expect(result.current.currentPage).toBe(1)
    expect(result.current.totalPages).toBe(1)
    expect(result.current.totalCaptures).toBe(0)
  })

  it('openTask sets viewingTaskId and fetches captures', async () => {
    const sessions = makeSessions(3)
    const mockCaptures = [
      {
        id: 'cap-1',
        timestamp: Date.now(),
        screenshot_path: null,
        active_app: null,
        active_url: null,
        trigger_type: 'periodic',
        mouse_position: null,
        created_at: Date.now(),
        sync_status: 'pending',
        sync_attempts: 0,
        last_sync_attempt: null,
        workflow_id: 'session-1',
      },
    ]

    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: mockCaptures,
      total: 1,
    })

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    await act(async () => {
      result.current.openTask('session-1')
    })

    await waitFor(() => {
      expect(result.current.viewingTaskId).toBe('session-1')
      expect(result.current.capturesLoading).toBe(false)
    })

    expect(result.current.taskCaptures).toHaveLength(1)
    expect(result.current.totalCaptures).toBe(1)
  })

  it('viewingSession resolves to the correct session', async () => {
    const sessions = makeSessions(3)
    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: [],
      total: 0,
    })

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    await act(async () => {
      result.current.openTask('session-2')
    })

    await waitFor(() => {
      expect(result.current.viewingSession).not.toBeNull()
    })

    expect(result.current.viewingSession?.id).toBe('session-2')
    expect(result.current.viewingSession?.name).toBe('Session 2')
  })

  it('closeTask resets viewing state', async () => {
    const sessions = makeSessions(2)
    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: [],
      total: 0,
    })

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    await act(async () => {
      result.current.openTask('session-1')
    })

    await waitFor(() => {
      expect(result.current.viewingTaskId).toBe('session-1')
    })

    act(() => {
      result.current.closeTask()
    })

    expect(result.current.viewingTaskId).toBeNull()
    expect(result.current.taskCaptures).toEqual([])
    expect(result.current.currentPage).toBe(1)
  })

  it('handlePageChange fetches captures for given page', async () => {
    const sessions = makeSessions(1)
    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: [],
      total: 50,
    })

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    await act(async () => {
      result.current.openTask('session-1')
    })

    await waitFor(() => {
      expect(result.current.viewingTaskId).toBe('session-1')
    })

    await act(async () => {
      result.current.handlePageChange(2)
    })

    await waitFor(() => {
      expect(result.current.capturesLoading).toBe(false)
    })

    // Should have called getCaptures with offset for page 2
    const calls = (window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mock.calls
    const lastCall = calls[calls.length - 1][0]
    expect(lastCall.offset).toBeGreaterThan(0)
  })

  it('handleItemsPerPageChange updates items per page', async () => {
    const sessions = makeSessions(1)
    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: [],
      total: 0,
    })

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    act(() => {
      result.current.handleItemsPerPageChange('50')
    })

    expect(result.current.itemsPerPage).toBe(50)
  })

  it('handleItemsPerPageChange ignores invalid values', () => {
    const sessions = makeSessions(1)
    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    const initialPerPage = result.current.itemsPerPage

    act(() => {
      result.current.handleItemsPerPageChange('not-a-number')
    })

    expect(result.current.itemsPerPage).toBe(initialPerPage)
  })

  it('handles API error gracefully', async () => {
    const sessions = makeSessions(1)
    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Storage error')
    )

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    await act(async () => {
      result.current.openTask('session-1')
    })

    await waitFor(() => {
      expect(result.current.capturesLoading).toBe(false)
    })

    // Should not crash, captures remain empty
    expect(result.current.taskCaptures).toEqual([])
  })

  it('returns dateGroups derived from taskCaptures', async () => {
    const sessions = makeSessions(1)
    const now = Date.now()
    const mockCaptures = [
      {
        id: 'cap-1',
        timestamp: now,
        screenshot_path: null,
        active_app: null,
        active_url: null,
        trigger_type: 'periodic',
        mouse_position: null,
        created_at: now,
        sync_status: 'pending',
        sync_attempts: 0,
        last_sync_attempt: null,
      },
    ]

    ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
      captures: mockCaptures,
      total: 1,
    })

    const { result } = renderHook(() => useTaskCaptures({ sessions }))

    await act(async () => {
      result.current.openTask('session-1')
    })

    await waitFor(() => {
      expect(result.current.capturesLoading).toBe(false)
    })

    expect(result.current.dateGroups.length).toBeGreaterThanOrEqual(1)
    expect(result.current.dateGroups[0].captures).toHaveLength(1)
  })
})
