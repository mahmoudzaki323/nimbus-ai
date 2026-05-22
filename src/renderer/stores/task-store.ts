/**
 * Task Store
 * Zustand store for task state management in the renderer
 */

import { create } from 'zustand'
import type { Task } from '../../shared/types'
import type { TaskDetailData } from '@/preload/index.d'
import { fuzzySearchTasks } from '../lib/fuzzy-search'

// Filter and sort options
export type TaskSortBy = 'last_performed' | 'name' | 'occurrence_count'

export interface TaskFilters {
  sortBy: TaskSortBy
  filterApp: string | null
  dateRange: {
    start: Date | null
    end: Date | null
  }
  searchQuery: string
}

// Task state interface
interface TaskState {
  // Data
  tasks: Task[]

  // UI State
  isLoading: boolean
  error: string | null
  selectedTaskId: string | null
  expandedTaskId: string | null

  // Task detail (full data for expanded view)
  taskDetail: TaskDetailData | null
  isDetailLoading: boolean
  detailError: string | null

  // Filters
  filters: TaskFilters

  // Fetch deduplication
  lastFetchedAt: number
}

// Task actions interface
interface TaskActions {
  // Data fetching
  fetchTasks: () => Promise<void>
  fetchTaskDetail: (taskId: string) => Promise<void>
  clearTaskDetail: () => void

  // Task management
  renameTask: (taskId: string, newName: string) => Promise<void>
  updateTaskDescription: (taskId: string, description: string) => Promise<void>
  deleteTask: (taskId: string) => Promise<void>
  markTaskVerified: (taskId: string, verified: boolean) => Promise<void>

  // Agent notes
  deleteAgentNote: (taskId: string, noteId: string) => Promise<void>
  addAgentNote: (taskId: string, content: string) => Promise<void>

  // UI actions
  selectTask: (taskId: string | null) => void
  expandTask: (taskId: string | null) => void

  // Filter actions
  setFilters: (filters: Partial<TaskFilters>) => void
  resetFilters: () => void

  // Error handling
  setError: (error: string | null) => void
  clearError: () => void
}

type TaskStore = TaskState & TaskActions

// Default filters
const defaultFilters: TaskFilters = {
  sortBy: 'last_performed',
  filterApp: null,
  dateRange: {
    start: null,
    end: null,
  },
  searchQuery: '',
}

// Create the task store
export const useTaskStore = create<TaskStore>()((set, get) => {
  const requireTasksApi = () => {
    const api = window.api?.workflows ?? window.api?.tasks
    if (!api) {
      const message = 'Workflows API unavailable. Preload not loaded.'
      set({ error: message, isLoading: false })
      throw new Error(message)
    }
    return api
  }

  return {
  // Initial state
  tasks: [],
  isLoading: false,
  error: null,
  selectedTaskId: null,
  expandedTaskId: null,
  taskDetail: null,
  isDetailLoading: false,
  detailError: null,
  filters: defaultFilters,
  lastFetchedAt: 0,

  // Fetch all tasks (from local SQLite — instant)
  fetchTasks: async () => {
    // Skip if fetched within the last 5 seconds (prevents duplicate calls on tab switches)
    const now = Date.now()
    const state = get()
    if (state.tasks.length > 0 && now - state.lastFetchedAt < 5000) {
      return
    }

    set({ isLoading: true, error: null })
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.getAll()

      if (!response.success || !response.tasks) {
        throw new Error(response.error || 'Failed to fetch tasks')
      }

      set({ tasks: response.tasks, isLoading: false, lastFetchedAt: Date.now() })
    } catch (err) {
      const error = err as { message?: string }
      set({
        error: error.message || 'Failed to fetch tasks',
        isLoading: false,
      })
    }
  },

  // Fetch full task detail with executions, steps, platforms
  fetchTaskDetail: async (taskId: string) => {
    set({ isDetailLoading: true, detailError: null })
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.getDetail(taskId)

      if (!response.success || !response.data) {
        throw new Error(response.error || 'Failed to fetch task detail')
      }

      set({ taskDetail: response.data, isDetailLoading: false })
    } catch (err) {
      const error = err as { message?: string }
      set({
        detailError: error.message || 'Failed to fetch task detail',
        isDetailLoading: false,
      })
    }
  },

  // Clear task detail state
  clearTaskDetail: () => {
    set({ taskDetail: null, isDetailLoading: false, detailError: null })
  },

  // Rename a task
  renameTask: async (taskId: string, newName: string) => {
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.update(taskId, { name: newName })

      if (!response.success) {
        throw new Error(response.error || 'Failed to rename task')
      }

      const tasks = get().tasks.map((task) =>
        task.id === taskId ? { ...task, name: newName } : task
      )
      set({ tasks })
    } catch (err) {
      const error = err as { message?: string }
      set({ error: error.message || 'Failed to rename task' })
      throw err
    }
  },

  // Update task description
  updateTaskDescription: async (taskId: string, description: string) => {
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.update(taskId, { description })

      if (!response.success) {
        throw new Error(response.error || 'Failed to update description')
      }

      const tasks = get().tasks.map((task) =>
        task.id === taskId ? { ...task, description } : task
      )
      set({ tasks })
    } catch (err) {
      const error = err as { message?: string }
      set({ error: error.message || 'Failed to update description' })
      throw err
    }
  },

  // Delete a task
  deleteTask: async (taskId: string) => {
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.delete(taskId)

      if (!response.success) {
        throw new Error(response.error || 'Failed to delete task')
      }

      const tasks = get().tasks.filter((task) => task.id !== taskId)
      set({ tasks })

      // Clear selection if deleted task was selected
      if (get().selectedTaskId === taskId) {
        set({ selectedTaskId: null, expandedTaskId: null, taskDetail: null })
      }
    } catch (err) {
      const error = err as { message?: string }
      set({ error: error.message || 'Failed to delete task' })
      throw err
    }
  },

  // Mark task as verified
  markTaskVerified: async (taskId: string, verified: boolean) => {
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.update(taskId, { user_verified: verified })

      if (!response.success) {
        throw new Error(response.error || 'Failed to update verification')
      }

      const tasks = get().tasks.map((task) =>
        task.id === taskId ? { ...task, user_verified: verified } : task
      )
      set({ tasks })
    } catch (err) {
      const error = err as { message?: string }
      set({ error: error.message || 'Failed to update verification' })
      throw err
    }
  },

  // Delete an agent note
  deleteAgentNote: async (taskId: string, noteId: string) => {
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.deleteAgentNote(taskId, noteId)

      if (!response.success) {
        throw new Error(response.error || 'Failed to delete note')
      }

      // Optimistically remove from local state
      const detail = get().taskDetail
      if (detail) {
        set({
          taskDetail: {
            ...detail,
            agent_notes: detail.agent_notes.filter((n) => n.id !== noteId),
          },
        })
      }
    } catch (err) {
      const error = err as { message?: string }
      set({ error: error.message || 'Failed to delete note' })
      throw err
    }
  },

  // Add an agent note (user-created)
  addAgentNote: async (taskId: string, content: string) => {
    try {
      const tasksApi = requireTasksApi()
      const response = await tasksApi.addAgentNote(taskId, content)

      if (!response.success || !response.note) {
        throw new Error(response.error || 'Failed to add note')
      }

      // Optimistically add to local state
      const detail = get().taskDetail
      if (detail) {
        set({
          taskDetail: {
            ...detail,
            agent_notes: [
              response.note,
              ...detail.agent_notes,
            ],
          },
        })
      }
    } catch (err) {
      const error = err as { message?: string }
      set({ error: error.message || 'Failed to add note' })
      throw err
    }
  },

  // Select a task
  selectTask: (taskId: string | null) => {
    set({ selectedTaskId: taskId })
  },

  // Expand a task to show details
  expandTask: (taskId: string | null) => {
    set({ expandedTaskId: taskId, taskDetail: null, detailError: null })
  },

  // Update filters
  setFilters: (filters: Partial<TaskFilters>) => {
    set((state) => ({
      filters: { ...state.filters, ...filters },
    }))
  },

  // Reset filters to default
  resetFilters: () => {
    set({ filters: defaultFilters })
  },

  // Set error
  setError: (error: string | null) => set({ error }),

  // Clear error
  clearError: () => set({ error: null }),
  }
})

// Selector helpers
export const useFilteredTasks = () => {
  const { tasks, filters } = useTaskStore()

  // Fuzzy search handles both filtering and relevance ordering
  let filtered = fuzzySearchTasks(tasks, filters.searchQuery)

  // Apply app/platform filter
  if (filters.filterApp) {
    filtered = filtered.filter((task) =>
      task.platforms.includes(filters.filterApp!)
    )
  }

  // Apply date range filter
  if (filters.dateRange.start) {
    const startTime = filters.dateRange.start.getTime()
    filtered = filtered.filter((task) => task.last_seen_at >= startTime)
  }
  if (filters.dateRange.end) {
    const endTime = filters.dateRange.end.getTime()
    filtered = filtered.filter((task) => task.last_seen_at <= endTime)
  }

  // When searching, results are already in relevance order from fuzzy search.
  // Only apply explicit sort when browsing (no search query).
  if (!filters.searchQuery) {
    filtered.sort((a, b) => {
      switch (filters.sortBy) {
        case 'last_performed':
          return b.last_seen_at - a.last_seen_at
        case 'name':
          return a.name.localeCompare(b.name)
        case 'occurrence_count':
          return b.occurrence_count - a.occurrence_count
        default:
          return 0
      }
    })
  }

  return filtered
}

// Get all unique platforms from tasks
export const useTaskApps = () => {
  const { tasks } = useTaskStore()
  const platforms = new Set<string>()
  tasks.forEach((task) => {
    task.platforms.forEach((p) => platforms.add(p))
  })
  return Array.from(platforms)
}
