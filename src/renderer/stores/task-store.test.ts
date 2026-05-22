import { describe, it, expect, beforeEach } from 'vitest'
import { useTaskStore } from './task-store'
import type { Task } from '../../shared/types'

const mockTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'task-1',
  user_id: 'user-1',
  name: 'Deploy Application',
  description: 'Deploy the application to production',
  first_seen_at: Date.now() - 86400000,
  last_seen_at: Date.now(),
  occurrence_count: 5,
  platforms: ['VS Code', 'Terminal'],
  confidence: 0.9,
  user_verified: false,
  ...overrides,
})

describe('Task Store', () => {
  beforeEach(() => {
    // Reset store
    useTaskStore.setState({
      tasks: [],
      isLoading: false,
      error: null,
      selectedTaskId: null,
      expandedTaskId: null,
      taskDetail: null,
      isDetailLoading: false,
      detailError: null,
      filters: {
        sortBy: 'last_performed',
        filterApp: null,
        dateRange: { start: null, end: null },
        searchQuery: '',
      },
      lastFetchedAt: 0,
    })
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with empty tasks', () => {
      expect(useTaskStore.getState().tasks).toEqual([])
    })

    it('starts not loading', () => {
      expect(useTaskStore.getState().isLoading).toBe(false)
    })

    it('starts with no error', () => {
      expect(useTaskStore.getState().error).toBeNull()
    })

    it('starts with default filters', () => {
      const { filters } = useTaskStore.getState()
      expect(filters.sortBy).toBe('last_performed')
      expect(filters.filterApp).toBeNull()
      expect(filters.searchQuery).toBe('')
    })
  })

  describe('fetchTasks', () => {
    it('fetches tasks from the API', async () => {
      const tasks = [mockTask(), mockTask({ id: 'task-2', name: 'Code Review' })]
      ;(window.api.workflows.getAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
        tasks,
      })

      await useTaskStore.getState().fetchTasks()

      expect(useTaskStore.getState().tasks).toHaveLength(2)
      expect(useTaskStore.getState().isLoading).toBe(false)
    })

    it('sets error on fetch failure', async () => {
      ;(window.api.workflows.getAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'Network error',
      })

      await useTaskStore.getState().fetchTasks()

      expect(useTaskStore.getState().error).toBe('Network error')
      expect(useTaskStore.getState().isLoading).toBe(false)
    })
  })

  describe('renameTask', () => {
    it('renames a task optimistically', async () => {
      useTaskStore.setState({ tasks: [mockTask()] })
      ;(window.api.workflows.update as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      await useTaskStore.getState().renameTask('task-1', 'New Name')

      expect(useTaskStore.getState().tasks[0].name).toBe('New Name')
      expect(window.api.workflows.update).toHaveBeenCalledWith('task-1', { name: 'New Name' })
    })

    it('sets error on rename failure', async () => {
      useTaskStore.setState({ tasks: [mockTask()] })
      ;(window.api.workflows.update as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'Rename failed',
      })

      await expect(useTaskStore.getState().renameTask('task-1', 'New Name')).rejects.toThrow()
      expect(useTaskStore.getState().error).toBe('Rename failed')
    })
  })

  describe('deleteTask', () => {
    it('removes the task from the list', async () => {
      useTaskStore.setState({ tasks: [mockTask(), mockTask({ id: 'task-2', name: 'Other' })] })
      ;(window.api.workflows.delete as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      await useTaskStore.getState().deleteTask('task-1')

      expect(useTaskStore.getState().tasks).toHaveLength(1)
      expect(useTaskStore.getState().tasks[0].id).toBe('task-2')
    })

    it('clears selection and taskDetail if deleted task was selected', async () => {
      useTaskStore.setState({
        tasks: [mockTask()],
        selectedTaskId: 'task-1',
        expandedTaskId: 'task-1',
        taskDetail: { task: { id: 'task-1' } } as never,
      })
      ;(window.api.workflows.delete as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      await useTaskStore.getState().deleteTask('task-1')

      expect(useTaskStore.getState().selectedTaskId).toBeNull()
      expect(useTaskStore.getState().expandedTaskId).toBeNull()
      expect(useTaskStore.getState().taskDetail).toBeNull()
    })
  })

  describe('markTaskVerified', () => {
    it('marks a task as verified', async () => {
      useTaskStore.setState({ tasks: [mockTask()] })
      ;(window.api.workflows.update as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      await useTaskStore.getState().markTaskVerified('task-1', true)

      expect(useTaskStore.getState().tasks[0].user_verified).toBe(true)
      expect(window.api.workflows.update).toHaveBeenCalledWith('task-1', { user_verified: true })
    })
  })

  describe('fetchTasks deduplication', () => {
    it('skips fetch when fetched within last 5 seconds', async () => {
      const tasks = [mockTask()]
      ;(window.api.workflows.getAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
        tasks,
      })

      // First fetch
      await useTaskStore.getState().fetchTasks()
      expect(window.api.workflows.getAll).toHaveBeenCalledTimes(1)
      expect(useTaskStore.getState().tasks).toHaveLength(1)

      // Second fetch within 5 seconds — should be skipped
      await useTaskStore.getState().fetchTasks()
      expect(window.api.workflows.getAll).toHaveBeenCalledTimes(1)
    })

    it('refetches when tasks are empty even if recently fetched', async () => {
      const tasks = [mockTask()]
      ;(window.api.workflows.getAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
        tasks,
      })

      // Set lastFetchedAt to recent but tasks empty
      useTaskStore.setState({ lastFetchedAt: Date.now(), tasks: [] })

      await useTaskStore.getState().fetchTasks()
      expect(window.api.workflows.getAll).toHaveBeenCalledTimes(1)
    })
  })

  describe('fetchTaskDetail', () => {
    it('fetches task detail from the API', async () => {
      const detailData = {
        task: {
          id: 'task-1',
          name: 'Deploy',
          description: 'Deploy app',
          confidence: 0.9,
          occurrence_count: 3,
          user_verified: false,
          platforms: [],
        },
        executions: [],
      }
      ;(window.api.workflows as Record<string, unknown>).getDetail = vi.fn().mockResolvedValue({
        success: true,
        data: detailData,
      })

      await useTaskStore.getState().fetchTaskDetail('task-1')

      const state = useTaskStore.getState()
      expect(state.taskDetail).toEqual(detailData)
      expect(state.isDetailLoading).toBe(false)
      expect(state.detailError).toBeNull()
    })

    it('sets detail error on failure', async () => {
      ;(window.api.workflows as Record<string, unknown>).getDetail = vi.fn().mockResolvedValue({
        success: false,
        error: 'Not found',
      })

      await useTaskStore.getState().fetchTaskDetail('task-1')

      const state = useTaskStore.getState()
      expect(state.taskDetail).toBeNull()
      expect(state.isDetailLoading).toBe(false)
      expect(state.detailError).toBe('Not found')
    })

    it('sets detail loading state during fetch', async () => {
      let resolvePromise: (value: unknown) => void
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      ;(window.api.workflows as Record<string, unknown>).getDetail = vi.fn().mockReturnValue(promise)

      const fetchPromise = useTaskStore.getState().fetchTaskDetail('task-1')

      expect(useTaskStore.getState().isDetailLoading).toBe(true)

      resolvePromise!({ success: true, data: { task: { id: 'task-1' }, executions: [] } })
      await fetchPromise

      expect(useTaskStore.getState().isDetailLoading).toBe(false)
    })
  })

  describe('clearTaskDetail', () => {
    it('clears task detail state', () => {
      useTaskStore.setState({
        taskDetail: { task: { id: 'task-1' } } as never,
        isDetailLoading: true,
        detailError: 'some error',
      })

      useTaskStore.getState().clearTaskDetail()

      const state = useTaskStore.getState()
      expect(state.taskDetail).toBeNull()
      expect(state.isDetailLoading).toBe(false)
      expect(state.detailError).toBeNull()
    })
  })

  describe('UI actions', () => {
    it('selects a task', () => {
      useTaskStore.getState().selectTask('task-1')
      expect(useTaskStore.getState().selectedTaskId).toBe('task-1')
    })

    it('deselects a task', () => {
      useTaskStore.setState({ selectedTaskId: 'task-1' })
      useTaskStore.getState().selectTask(null)
      expect(useTaskStore.getState().selectedTaskId).toBeNull()
    })

    it('expands a task', () => {
      useTaskStore.getState().expandTask('task-1')
      expect(useTaskStore.getState().expandedTaskId).toBe('task-1')
    })

    it('clears taskDetail and detailError when expanding a task', () => {
      useTaskStore.setState({
        taskDetail: { task: { id: 'task-1' } } as never,
        detailError: 'old error',
      })

      useTaskStore.getState().expandTask('task-2')

      expect(useTaskStore.getState().expandedTaskId).toBe('task-2')
      expect(useTaskStore.getState().taskDetail).toBeNull()
      expect(useTaskStore.getState().detailError).toBeNull()
    })
  })

  describe('filter actions', () => {
    it('sets partial filters', () => {
      useTaskStore.getState().setFilters({ searchQuery: 'deploy' })
      expect(useTaskStore.getState().filters.searchQuery).toBe('deploy')
      // Other filters unchanged
      expect(useTaskStore.getState().filters.sortBy).toBe('last_performed')
    })

    it('sets sort by', () => {
      useTaskStore.getState().setFilters({ sortBy: 'name' })
      expect(useTaskStore.getState().filters.sortBy).toBe('name')
    })

    it('resets filters to defaults', () => {
      useTaskStore.getState().setFilters({
        searchQuery: 'test',
        sortBy: 'name',
      })

      useTaskStore.getState().resetFilters()

      const { filters } = useTaskStore.getState()
      expect(filters.searchQuery).toBe('')
      expect(filters.sortBy).toBe('last_performed')
    })
  })

  describe('error handling', () => {
    it('sets error', () => {
      useTaskStore.getState().setError('Something went wrong')
      expect(useTaskStore.getState().error).toBe('Something went wrong')
    })

    it('clears error', () => {
      useTaskStore.setState({ error: 'Something went wrong' })
      useTaskStore.getState().clearError()
      expect(useTaskStore.getState().error).toBeNull()
    })
  })
})
