import { describe, it, expect, beforeEach } from 'vitest'
import { useWorkflowDetailStore } from './workflow-detail-store'

describe('Workflow Detail Store', () => {
  beforeEach(() => {
    useWorkflowDetailStore.getState().clear()
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with empty tasks', () => {
      expect(useWorkflowDetailStore.getState().tasks).toEqual([])
    })

    it('starts with empty platforms', () => {
      expect(useWorkflowDetailStore.getState().platforms).toEqual([])
    })

    it('starts with empty analyses', () => {
      expect(useWorkflowDetailStore.getState().analyses).toEqual([])
    })

    it('starts with empty questions', () => {
      expect(useWorkflowDetailStore.getState().questions).toEqual([])
    })

    it('starts with no workflow', () => {
      expect(useWorkflowDetailStore.getState().workflow).toBeNull()
    })

    it('starts not loading', () => {
      expect(useWorkflowDetailStore.getState().isLoading).toBe(false)
    })

    it('starts with no error', () => {
      expect(useWorkflowDetailStore.getState().error).toBeNull()
    })

    it('starts with no workflow id', () => {
      expect(useWorkflowDetailStore.getState().workflowId).toBeNull()
    })
  })

  describe('fetchWorkflowDetail', () => {
    it('fetches workflow detail and updates state', async () => {
      const mockData = {
        workflow: { id: 'wf-1', name: 'Test', started_at: Date.now(), capture_count: 5 },
        tasks: [{ id: 't-1', name: 'Task 1', description: 'desc' }],
        platforms: [{ id: 'p-1', name: 'VS Code', type: 'desktop' }],
        analyses: [{ id: 'a-1', understanding: 'test', confidence: 0.8 }],
        questions: [{ id: 'q-1', question_text: 'What?', status: 'pending' }],
      }
      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockResolvedValue(mockData)

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      const state = useWorkflowDetailStore.getState()
      expect(state.workflow).toEqual(mockData.workflow)
      expect(state.tasks).toHaveLength(1)
      expect(state.platforms).toHaveLength(1)
      expect(state.analyses).toHaveLength(1)
      expect(state.questions).toHaveLength(1)
      expect(state.isLoading).toBe(false)
      expect(state.error).toBeNull()
      expect(state.workflowId).toBe('wf-1')
    })

    it('sets loading state during fetch', async () => {
      let resolvePromise: (value: unknown) => void
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockReturnValue(promise)

      const fetchPromise = useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      expect(useWorkflowDetailStore.getState().isLoading).toBe(true)

      resolvePromise!({ workflow: null, tasks: [], platforms: [], analyses: [], questions: [] })
      await fetchPromise

      expect(useWorkflowDetailStore.getState().isLoading).toBe(false)
    })

    it('sets error on fetch failure', async () => {
      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Network error')
      )

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      expect(useWorkflowDetailStore.getState().error).toBe('Network error')
      expect(useWorkflowDetailStore.getState().isLoading).toBe(false)
    })

    it('skips duplicate fetch requests while same workflow is already loading', async () => {
      useWorkflowDetailStore.setState({
        workflowId: 'wf-1',
        isLoading: true,
      })

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      expect(window.api.storage.getWorkflowDetail).not.toHaveBeenCalled()
    })

    it('sets generic error for non-Error exceptions', async () => {
      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockRejectedValue('unknown')

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      expect(useWorkflowDetailStore.getState().error).toBe('Failed to load workflow detail')
    })

    it('handles API unavailable', async () => {
      const original = window.api.storage.getWorkflowDetail
      ;(window.api.storage as Record<string, unknown>).getWorkflowDetail = undefined

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      expect(useWorkflowDetailStore.getState().error).toBe('API unavailable')
      expect(useWorkflowDetailStore.getState().isLoading).toBe(false)

      ;(window.api.storage as Record<string, unknown>).getWorkflowDetail = original
    })

    it('refreshes data for same workflow even when already loaded', async () => {
      useWorkflowDetailStore.setState({
        workflowId: 'wf-1',
        tasks: [{ id: 'stale-task', name: 'Stale task', description: 'stale' } as never],
        isLoading: false,
      })

      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockResolvedValue({
        workflow: {
          id: 'wf-1',
          name: 'Workflow 1',
          status: 'completed',
          started_at: 1,
          ended_at: 2,
          capture_count: 3,
          analysis_count: 1,
          ai_summary: null,
        },
        tasks: [{ id: 'fresh-task', name: 'Fresh task', description: 'fresh' }],
        platforms: [],
        analyses: [],
        questions: [],
      })

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      expect(window.api.storage.getWorkflowDetail).toHaveBeenCalledWith('wf-1')
      expect(useWorkflowDetailStore.getState().tasks).toEqual([
        { id: 'fresh-task', name: 'Fresh task', description: 'fresh' },
      ])
    })

    it('re-fetches for a different workflow id', async () => {
      useWorkflowDetailStore.setState({
        workflowId: 'wf-1',
        tasks: [{ id: 't-1', name: 'Task', description: 'desc' } as never],
        isLoading: false,
      })

      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockResolvedValue({
        workflow: null, tasks: [], platforms: [], analyses: [], questions: [],
      })

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-2')

      expect(window.api.storage.getWorkflowDetail).toHaveBeenCalledWith('wf-2')
    })

    it('ignores stale results from older requests when workflow changes quickly', async () => {
      let resolveFirst!: (value: unknown) => void
      const firstRequest = new Promise((resolve) => {
        resolveFirst = resolve
      })

      const secondPayload = {
        workflow: {
          id: 'wf-2',
          name: 'Workflow 2',
          status: 'completed',
          started_at: 2,
          ended_at: 3,
          capture_count: 0,
          analysis_count: 0,
          ai_summary: null,
        },
        tasks: [],
        platforms: [],
        analyses: [],
        questions: [],
      }

      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(firstRequest)
        .mockResolvedValueOnce(secondPayload)

      const firstFetch = useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')
      const secondFetch = useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-2')

      await secondFetch

      resolveFirst({
        workflow: {
          id: 'wf-1',
          name: 'Workflow 1',
          status: 'completed',
          started_at: 1,
          ended_at: 2,
          capture_count: 0,
          analysis_count: 0,
          ai_summary: null,
        },
        tasks: [{ id: 'stale-task', name: 'Stale', description: 'stale' }],
        platforms: [],
        analyses: [],
        questions: [],
      })

      await firstFetch

      const state = useWorkflowDetailStore.getState()
      expect(state.workflowId).toBe('wf-2')
      expect(state.workflow?.id).toBe('wf-2')
      expect(state.tasks).toEqual([])
    })

    it('handles null fields in response gracefully', async () => {
      ;(window.api.storage.getWorkflowDetail as ReturnType<typeof vi.fn>).mockResolvedValue({
        workflow: null,
        tasks: null,
        platforms: null,
        analyses: null,
        questions: null,
      })

      await useWorkflowDetailStore.getState().fetchWorkflowDetail('wf-1')

      const state = useWorkflowDetailStore.getState()
      expect(state.workflow).toBeNull()
      expect(state.tasks).toEqual([])
      expect(state.platforms).toEqual([])
      expect(state.analyses).toEqual([])
      expect(state.questions).toEqual([])
    })
  })

  describe('clear', () => {
    it('resets all state to defaults', () => {
      useWorkflowDetailStore.setState({
        workflowId: 'wf-1',
        workflow: { id: 'wf-1', name: 'Test' } as never,
        tasks: [{ id: 't-1' } as never],
        platforms: [{ id: 'p-1' } as never],
        analyses: [{ id: 'a-1' } as never],
        questions: [{ id: 'q-1' } as never],
        isLoading: true,
        error: 'some error',
      })

      useWorkflowDetailStore.getState().clear()

      const state = useWorkflowDetailStore.getState()
      expect(state.workflowId).toBeNull()
      expect(state.workflow).toBeNull()
      expect(state.tasks).toEqual([])
      expect(state.platforms).toEqual([])
      expect(state.analyses).toEqual([])
      expect(state.questions).toEqual([])
      expect(state.isLoading).toBe(false)
      expect(state.error).toBeNull()
    })
  })
})
