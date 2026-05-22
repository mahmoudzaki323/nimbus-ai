import { create } from 'zustand'
import type {
  TimelineFilter,
  TimelineCapture,
  DateGroup,
  GetCapturesOptions,
} from '@/renderer/types'
import { groupCapturesByDate } from '@/renderer/lib/grouping'
import { DEFAULT_CAPTURE_PAGE_SIZE } from '@/renderer/lib/pagination'
import { parseCapture } from '@/renderer/lib/capture-utils'

// Items per page for numbered pagination
const ITEMS_PER_PAGE = DEFAULT_CAPTURE_PAGE_SIZE

interface CapturesState {
  // Data
  captures: TimelineCapture[]
  dateGroups: DateGroup[]

  // Pagination - numbered pages
  pagination: {
    currentPage: number
    totalPages: number
    itemsPerPage: number
    total: number
    isLoading: boolean
    workflowId: string | null
  }

  // Filters
  filters: TimelineFilter

  // Selection
  selectedCaptureId: string | null
  detailModalOpen: boolean

  // Actions
  fetchCaptures: (page?: number) => Promise<void>
  refreshLatest: () => Promise<void>
  setFilter: (filter: Partial<TimelineFilter>) => void
  clearFilters: () => void
  selectCapture: (id: string | null) => void
  openDetail: (id: string) => void
  closeDetail: () => void
  deleteCapture: (id: string) => Promise<boolean>
  getScreenshot: (id: string) => Promise<string | null>
  navigateCaptures: (direction: 'prev' | 'next') => void
  setCaptures: (captures: TimelineCapture[]) => void

  // Helpers
  getCaptureById: (id: string) => TimelineCapture | undefined
  getSelectedCapture: () => TimelineCapture | undefined
}


export const useCapturesStore = create<CapturesState>((set, get) => ({
  captures: [],
  dateGroups: [],
  pagination: {
    currentPage: 1,
    totalPages: 1,
    itemsPerPage: ITEMS_PER_PAGE,
    total: 0,
    isLoading: false,
    workflowId: null,
  },
  filters: {},
  selectedCaptureId: null,
  detailModalOpen: false,

  fetchCaptures: async (page = 1) => {
    const { filters, pagination } = get()

    if (!window.api?.storage?.getCaptures) {
      console.error('[CapturesStore] Storage API unavailable. Preload not loaded.')
      set({
        captures: [],
        dateGroups: [],
        pagination: {
          ...pagination,
          isLoading: false,
          totalPages: 1,
          workflowId: filters.workflowId || null,
        }
      })
      return
    }

    set({
      pagination: {
        ...pagination,
        currentPage: page,
        isLoading: true,
        workflowId: filters.workflowId || null,
      },
    })

    try {
      const options: GetCapturesOptions = {
        limit: pagination.itemsPerPage,
        offset: (page - 1) * pagination.itemsPerPage,
        order: 'desc',
      }

      // Apply date range filter
      if (filters.dateRange) {
        options.fromTimestamp = filters.dateRange.start.getTime()
        options.toTimestamp = filters.dateRange.end.getTime()
      }

      if (filters.workflowId !== undefined) {
        options.workflowId = filters.workflowId
      }

      const result = await window.api.storage.getCaptures(options)

      let captures = result.captures.map(parseCapture)

      // Filter by app if specified
      if (filters.app) {
        captures = captures.filter(
          (c) => c.parsedActiveApp?.name === filters.app
        )
      }

      // Filter by task if specified
      if (filters.taskId) {
        captures = captures.filter((c) => c.workflow_id === filters.taskId)
      }

      const dateGroups = groupCapturesByDate(captures)

      const totalPages = Math.ceil(result.total / pagination.itemsPerPage) || 1

      set({
        captures,
        dateGroups,
        pagination: {
          ...pagination,
          currentPage: page,
          totalPages,
          total: result.total,
          isLoading: false,
          workflowId: filters.workflowId || null,
        },
      })
    } catch (error) {
      console.error('Failed to fetch captures:', error)
      set({
        pagination: {
          ...pagination,
          isLoading: false,
          workflowId: filters.workflowId || null,
        },
      })
    }
  },

  refreshLatest: async () => {
    const { filters, pagination } = get()

    if (!window.api?.storage?.getCaptures) {
      console.error('[CapturesStore] Storage API unavailable. Preload not loaded.')
      return
    }

    try {
      const options: GetCapturesOptions = {
        limit: 1,
        offset: 0,
        order: 'desc'
      }

      if (filters.dateRange) {
        options.fromTimestamp = filters.dateRange.start.getTime()
        options.toTimestamp = filters.dateRange.end.getTime()
      }

      if (filters.workflowId !== undefined) {
        options.workflowId = filters.workflowId
      }

      const result = await window.api.storage.getCaptures(options)
      const latest = result.captures.map(parseCapture)

      let next = latest
      if (filters.app) {
        next = next.filter((c) => c.parsedActiveApp?.name === filters.app)
      }
      if (filters.taskId) {
        next = next.filter((c) => c.workflow_id === filters.taskId)
      }
      if (filters.workflowId !== undefined) {
        next = next.filter((c) => c.workflow_id === filters.workflowId)
      }

      if (next.length === 0) {
        return
      }

      const newest = next[0]
      const { captures } = get()
      const alreadyIncluded = captures.some((c) => c.id === newest.id)
      if (alreadyIncluded) {
        return
      }

      // Refresh current page to include new capture
      await get().fetchCaptures(pagination.currentPage)
    } catch (error) {
      console.error('Failed to refresh latest capture:', error)
    }
  },

  setFilter: (filter) => {
    set((state) => ({
      filters: { ...state.filters, ...filter },
    }))
    // Reset to page 1 when filters change
    get().fetchCaptures(1)
  },

  clearFilters: () => {
    set({ filters: {} })
    get().fetchCaptures(1)
  },

  selectCapture: (id) => {
    set({ selectedCaptureId: id })
  },

  openDetail: (id) => {
    set({ selectedCaptureId: id, detailModalOpen: true })
  },

  closeDetail: () => {
    set({ detailModalOpen: false })
  },

  setCaptures: (captures) => {
    const dateGroups = groupCapturesByDate(captures)
    set({ captures, dateGroups })
  },

  deleteCapture: async (id) => {
    try {
      if (!window.api?.storage?.deleteCapture) {
        console.error('[CapturesStore] Storage API unavailable. Cannot delete capture.')
        return false
      }
      const success = await window.api.storage.deleteCapture(id)

      if (success) {
        const { captures, selectedCaptureId, pagination } = get()
        const newCaptures = captures.filter((c) => c.id !== id)
        const dateGroups = groupCapturesByDate(newCaptures)

        set({
          captures: newCaptures,
          dateGroups,
          selectedCaptureId: selectedCaptureId === id ? null : selectedCaptureId,
          detailModalOpen: selectedCaptureId === id ? false : get().detailModalOpen,
          pagination: {
            ...pagination,
            total: Math.max(0, pagination.total - 1),
          }
        })
      }

      return success
    } catch (error) {
      console.error('Failed to delete capture:', error)
      return false
    }
  },

  getScreenshot: async (id) => {
    try {
      if (!window.api?.storage?.getScreenshot) {
        console.error('[CapturesStore] Storage API unavailable. Cannot load screenshot.')
        return null
      }
      return await window.api.storage.getScreenshot(id)
    } catch (error) {
      console.error('Failed to get screenshot:', error)
      return null
    }
  },

  navigateCaptures: (direction) => {
    const { captures, selectedCaptureId } = get()

    if (captures.length === 0) return

    const currentIndex = selectedCaptureId
      ? captures.findIndex((c) => c.id === selectedCaptureId)
      : -1

    let newIndex: number

    if (direction === 'prev') {
      newIndex = currentIndex <= 0 ? captures.length - 1 : currentIndex - 1
    } else {
      newIndex = currentIndex >= captures.length - 1 ? 0 : currentIndex + 1
    }

    set({ selectedCaptureId: captures[newIndex].id })
  },

  getCaptureById: (id) => {
    return get().captures.find((c) => c.id === id)
  },

  getSelectedCapture: () => {
    const { captures, selectedCaptureId } = get()
    return captures.find((c) => c.id === selectedCaptureId)
  },
}))
