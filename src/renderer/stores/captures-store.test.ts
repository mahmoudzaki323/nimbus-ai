import { describe, it, expect, beforeEach } from 'vitest'
import { useCapturesStore } from './captures-store'
import type { TimelineCapture } from '@/renderer/types'

const mockCapture = (overrides: Partial<TimelineCapture> = {}): TimelineCapture => ({
  id: `cap-${Math.random().toString(36).slice(2, 8)}`,
  timestamp: Date.now(),
  screenshot_path: '/tmp/screenshot.webp',
  active_app: JSON.stringify({ bundle_id: 'com.test.app', name: 'TestApp', window_title: 'Title' }),
  active_url: null,
  trigger_type: 'periodic',
  mouse_position: null,
  created_at: Date.now(),
  sync_status: 'pending',
  sync_attempts: 0,
  last_sync_attempt: null,
  workflow_id: null,
  workflow_name: null,
  parsedActiveApp: { bundle_id: 'com.test.app', name: 'TestApp', window_title: 'Title' },
  ...overrides,
})

describe('Captures Store', () => {
  beforeEach(() => {
    useCapturesStore.setState({
      captures: [],
      dateGroups: [],
      pagination: {
        currentPage: 1,
        totalPages: 1,
        itemsPerPage: 20,
        total: 0,
        isLoading: false,
        workflowId: null,
      },
      filters: {},
      selectedCaptureId: null,
      detailModalOpen: false,
    })
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with empty captures', () => {
      expect(useCapturesStore.getState().captures).toEqual([])
    })

    it('starts with empty date groups', () => {
      expect(useCapturesStore.getState().dateGroups).toEqual([])
    })

    it('starts with default pagination', () => {
      const { pagination } = useCapturesStore.getState()
      expect(pagination.currentPage).toBe(1)
      expect(pagination.totalPages).toBe(1)
      expect(pagination.total).toBe(0)
      expect(pagination.isLoading).toBe(false)
      expect(pagination.workflowId).toBeNull()
    })

    it('starts with empty filters', () => {
      expect(useCapturesStore.getState().filters).toEqual({})
    })

    it('starts with no selected capture', () => {
      expect(useCapturesStore.getState().selectedCaptureId).toBeNull()
    })

    it('starts with detail modal closed', () => {
      expect(useCapturesStore.getState().detailModalOpen).toBe(false)
    })
  })

  describe('fetchCaptures', () => {
    it('fetches captures from API and updates state', async () => {
      const raw = {
        id: 'cap-1',
        timestamp: Date.now(),
        screenshot_path: '/tmp/s.webp',
        active_app: JSON.stringify({ bundle_id: 'com.test', name: 'App', window_title: 'Win' }),
        active_url: null,
        trigger_type: 'periodic',
        mouse_position: null,
        created_at: Date.now(),
        sync_status: 'pending',
        sync_attempts: 0,
        last_sync_attempt: null,
      }
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
        captures: [raw],
        total: 1,
      })

      await useCapturesStore.getState().fetchCaptures(1)

      const state = useCapturesStore.getState()
      expect(state.captures).toHaveLength(1)
      expect(state.captures[0].id).toBe('cap-1')
      expect(state.pagination.isLoading).toBe(false)
      expect(state.pagination.total).toBe(1)
    })

    it('sets loading state during fetch', async () => {
      let resolvePromise: (value: unknown) => void
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockReturnValue(promise)

      const fetchPromise = useCapturesStore.getState().fetchCaptures(1)

      expect(useCapturesStore.getState().pagination.isLoading).toBe(true)

      resolvePromise!({ captures: [], total: 0 })
      await fetchPromise

      expect(useCapturesStore.getState().pagination.isLoading).toBe(false)
    })

    it('handles API unavailable gracefully', async () => {
      const original = window.api.storage.getCaptures
      ;(window.api.storage as Record<string, unknown>).getCaptures = undefined

      await useCapturesStore.getState().fetchCaptures(1)

      expect(useCapturesStore.getState().captures).toEqual([])
      expect(useCapturesStore.getState().pagination.isLoading).toBe(false)

      // Restore
      ;(window.api.storage as Record<string, unknown>).getCaptures = original
    })

    it('handles fetch errors gracefully', async () => {
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Network error')
      )

      await useCapturesStore.getState().fetchCaptures(1)

      expect(useCapturesStore.getState().pagination.isLoading).toBe(false)
    })

    it('calculates correct total pages', async () => {
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
        captures: [],
        total: 45,
      })

      await useCapturesStore.getState().fetchCaptures(1)

      // 45 / 20 items per page = 3 pages (ceil)
      expect(useCapturesStore.getState().pagination.totalPages).toBe(3)
    })

    it('filters captures by app name', async () => {
      const captures = [
        {
          id: 'cap-1', timestamp: Date.now(), screenshot_path: null,
          active_app: JSON.stringify({ bundle_id: 'com.a', name: 'AppA', window_title: '' }),
          active_url: null, trigger_type: 'periodic', mouse_position: null,
          created_at: Date.now(), sync_status: 'pending', sync_attempts: 0, last_sync_attempt: null,
        },
        {
          id: 'cap-2', timestamp: Date.now(), screenshot_path: null,
          active_app: JSON.stringify({ bundle_id: 'com.b', name: 'AppB', window_title: '' }),
          active_url: null, trigger_type: 'periodic', mouse_position: null,
          created_at: Date.now(), sync_status: 'pending', sync_attempts: 0, last_sync_attempt: null,
        },
      ]
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
        captures,
        total: 2,
      })

      useCapturesStore.setState({ filters: { app: 'AppA' } })
      await useCapturesStore.getState().fetchCaptures(1)

      expect(useCapturesStore.getState().captures).toHaveLength(1)
      expect(useCapturesStore.getState().captures[0].id).toBe('cap-1')
    })
  })

  describe('selectCapture', () => {
    it('selects a capture by id', () => {
      useCapturesStore.getState().selectCapture('cap-1')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-1')
    })

    it('clears selection with null', () => {
      useCapturesStore.setState({ selectedCaptureId: 'cap-1' })
      useCapturesStore.getState().selectCapture(null)
      expect(useCapturesStore.getState().selectedCaptureId).toBeNull()
    })
  })

  describe('openDetail / closeDetail', () => {
    it('opens detail modal for a capture', () => {
      useCapturesStore.getState().openDetail('cap-1')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-1')
      expect(useCapturesStore.getState().detailModalOpen).toBe(true)
    })

    it('closes detail modal', () => {
      useCapturesStore.setState({ detailModalOpen: true })
      useCapturesStore.getState().closeDetail()
      expect(useCapturesStore.getState().detailModalOpen).toBe(false)
    })
  })

  describe('deleteCapture', () => {
    it('removes capture from list on success', async () => {
      const captures = [mockCapture({ id: 'cap-1' }), mockCapture({ id: 'cap-2' })]
      useCapturesStore.setState({ captures, pagination: { ...useCapturesStore.getState().pagination, total: 2 } })
      ;(window.api.storage.deleteCapture as ReturnType<typeof vi.fn>).mockResolvedValue(true)

      const result = await useCapturesStore.getState().deleteCapture('cap-1')

      expect(result).toBe(true)
      expect(useCapturesStore.getState().captures).toHaveLength(1)
      expect(useCapturesStore.getState().captures[0].id).toBe('cap-2')
      expect(useCapturesStore.getState().pagination.total).toBe(1)
    })

    it('clears selection when deleted capture was selected', async () => {
      const cap = mockCapture({ id: 'cap-1' })
      useCapturesStore.setState({
        captures: [cap],
        selectedCaptureId: 'cap-1',
        detailModalOpen: true,
      })
      ;(window.api.storage.deleteCapture as ReturnType<typeof vi.fn>).mockResolvedValue(true)

      await useCapturesStore.getState().deleteCapture('cap-1')

      expect(useCapturesStore.getState().selectedCaptureId).toBeNull()
      expect(useCapturesStore.getState().detailModalOpen).toBe(false)
    })

    it('returns false on delete failure', async () => {
      useCapturesStore.setState({ captures: [mockCapture({ id: 'cap-1' })] })
      ;(window.api.storage.deleteCapture as ReturnType<typeof vi.fn>).mockResolvedValue(false)

      const result = await useCapturesStore.getState().deleteCapture('cap-1')

      expect(result).toBe(false)
      expect(useCapturesStore.getState().captures).toHaveLength(1)
    })

    it('returns false on API error', async () => {
      useCapturesStore.setState({ captures: [mockCapture({ id: 'cap-1' })] })
      ;(window.api.storage.deleteCapture as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Delete error')
      )

      const result = await useCapturesStore.getState().deleteCapture('cap-1')

      expect(result).toBe(false)
    })

    it('handles API unavailable', async () => {
      const original = window.api.storage.deleteCapture
      ;(window.api.storage as Record<string, unknown>).deleteCapture = undefined

      const result = await useCapturesStore.getState().deleteCapture('cap-1')

      expect(result).toBe(false)
      ;(window.api.storage as Record<string, unknown>).deleteCapture = original
    })
  })

  describe('getScreenshot', () => {
    it('returns screenshot data', async () => {
      ;(window.api.storage.getScreenshot as ReturnType<typeof vi.fn>).mockResolvedValue('data:image/webp;base64,abc')

      const result = await useCapturesStore.getState().getScreenshot('cap-1')

      expect(result).toBe('data:image/webp;base64,abc')
    })

    it('returns null on error', async () => {
      ;(window.api.storage.getScreenshot as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('fail'))

      const result = await useCapturesStore.getState().getScreenshot('cap-1')

      expect(result).toBeNull()
    })

    it('handles API unavailable', async () => {
      const original = window.api.storage.getScreenshot
      ;(window.api.storage as Record<string, unknown>).getScreenshot = undefined

      const result = await useCapturesStore.getState().getScreenshot('cap-1')

      expect(result).toBeNull()
      ;(window.api.storage as Record<string, unknown>).getScreenshot = original
    })
  })

  describe('navigateCaptures', () => {
    const caps = [
      mockCapture({ id: 'cap-1' }),
      mockCapture({ id: 'cap-2' }),
      mockCapture({ id: 'cap-3' }),
    ]

    it('navigates to next capture', () => {
      useCapturesStore.setState({ captures: caps, selectedCaptureId: 'cap-1' })
      useCapturesStore.getState().navigateCaptures('next')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-2')
    })

    it('navigates to previous capture', () => {
      useCapturesStore.setState({ captures: caps, selectedCaptureId: 'cap-2' })
      useCapturesStore.getState().navigateCaptures('prev')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-1')
    })

    it('wraps around to first when navigating next at end', () => {
      useCapturesStore.setState({ captures: caps, selectedCaptureId: 'cap-3' })
      useCapturesStore.getState().navigateCaptures('next')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-1')
    })

    it('wraps around to last when navigating prev at start', () => {
      useCapturesStore.setState({ captures: caps, selectedCaptureId: 'cap-1' })
      useCapturesStore.getState().navigateCaptures('prev')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-3')
    })

    it('does nothing when captures is empty', () => {
      useCapturesStore.setState({ captures: [] })
      useCapturesStore.getState().navigateCaptures('next')
      expect(useCapturesStore.getState().selectedCaptureId).toBeNull()
    })

    it('selects last capture when no capture is selected and navigating prev', () => {
      useCapturesStore.setState({ captures: caps, selectedCaptureId: null })
      useCapturesStore.getState().navigateCaptures('prev')
      expect(useCapturesStore.getState().selectedCaptureId).toBe('cap-3')
    })
  })

  describe('setFilter / clearFilters', () => {
    it('sets a filter and triggers fetch', async () => {
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
        captures: [],
        total: 0,
      })

      useCapturesStore.getState().setFilter({ app: 'Safari' })

      expect(useCapturesStore.getState().filters.app).toBe('Safari')
      // Should have triggered fetchCaptures
      expect(window.api.storage.getCaptures).toHaveBeenCalled()
    })

    it('merges partial filters', async () => {
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
        captures: [],
        total: 0,
      })

      useCapturesStore.setState({ filters: { app: 'Safari' } })
      useCapturesStore.getState().setFilter({ taskId: 'task-1' })

      const { filters } = useCapturesStore.getState()
      expect(filters.app).toBe('Safari')
      expect(filters.taskId).toBe('task-1')
    })

    it('clears all filters', async () => {
      ;(window.api.storage.getCaptures as ReturnType<typeof vi.fn>).mockResolvedValue({
        captures: [],
        total: 0,
      })

      useCapturesStore.setState({ filters: { app: 'Safari', taskId: 'task-1' } })
      useCapturesStore.getState().clearFilters()

      expect(useCapturesStore.getState().filters).toEqual({})
    })
  })

  describe('setCaptures', () => {
    it('sets captures and generates date groups', () => {
      const caps = [mockCapture({ id: 'cap-1', timestamp: Date.now() })]
      useCapturesStore.getState().setCaptures(caps)

      expect(useCapturesStore.getState().captures).toHaveLength(1)
      expect(useCapturesStore.getState().dateGroups.length).toBeGreaterThan(0)
    })
  })

  describe('getCaptureById', () => {
    it('returns a capture by id', () => {
      const cap = mockCapture({ id: 'cap-1' })
      useCapturesStore.setState({ captures: [cap] })

      expect(useCapturesStore.getState().getCaptureById('cap-1')).toBeDefined()
      expect(useCapturesStore.getState().getCaptureById('cap-1')?.id).toBe('cap-1')
    })

    it('returns undefined for non-existent id', () => {
      expect(useCapturesStore.getState().getCaptureById('non-existent')).toBeUndefined()
    })
  })

  describe('getSelectedCapture', () => {
    it('returns the selected capture', () => {
      const cap = mockCapture({ id: 'cap-1' })
      useCapturesStore.setState({ captures: [cap], selectedCaptureId: 'cap-1' })

      expect(useCapturesStore.getState().getSelectedCapture()?.id).toBe('cap-1')
    })

    it('returns undefined when nothing selected', () => {
      expect(useCapturesStore.getState().getSelectedCapture()).toBeUndefined()
    })
  })
})
