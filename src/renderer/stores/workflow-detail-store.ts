/**
 * Workflow Detail Store
 * Zustand store for the workflow overview tab data
 * Fetches and manages tasks, platforms, analyses, and questions for a single workflow
 */

import { create } from 'zustand'
import type {
  WorkflowDetailData,
  WorkflowDetailMeta,
  WorkflowDetailTask,
  WorkflowDetailPlatform,
  WorkflowDetailAnalysis,
  WorkflowDetailQuestion,
} from '@/preload/index.d'

interface WorkflowDetailState {
  // Data
  tasks: WorkflowDetailTask[]
  platforms: WorkflowDetailPlatform[]
  analyses: WorkflowDetailAnalysis[]
  questions: WorkflowDetailQuestion[]
  workflow: WorkflowDetailMeta | null

  // UI state
  isLoading: boolean
  error: string | null
  workflowId: string | null

  // Actions
  fetchWorkflowDetail: (workflowId: string) => Promise<void>
  clear: () => void
}

let workflowDetailFetchRequestId = 0

export const useWorkflowDetailStore = create<WorkflowDetailState>((set, get) => ({
  tasks: [],
  platforms: [],
  analyses: [],
  questions: [],
  workflow: null,
  isLoading: false,
  error: null,
  workflowId: null,

  fetchWorkflowDetail: async (workflowId: string) => {
    // Avoid duplicate concurrent fetches for the same workflow.
    if (get().workflowId === workflowId && get().isLoading) {
      return
    }

    const requestId = ++workflowDetailFetchRequestId
    set({ isLoading: true, error: null, workflowId })

    try {
      if (!window.api?.storage?.getWorkflowDetail) {
        if (requestId !== workflowDetailFetchRequestId) {
          return
        }
        set({ isLoading: false, error: 'API unavailable' })
        return
      }

      const data: WorkflowDetailData = await window.api.storage.getWorkflowDetail(workflowId)

      if (requestId !== workflowDetailFetchRequestId) {
        return
      }

      set({
        workflow: data.workflow ?? null,
        tasks: data.tasks ?? [],
        platforms: data.platforms ?? [],
        analyses: data.analyses ?? [],
        questions: data.questions ?? [],
        workflowId,
        isLoading: false,
        error: null,
      })
    } catch (err) {
      if (requestId !== workflowDetailFetchRequestId) {
        return
      }
      console.error('[WorkflowDetailStore] Failed to fetch workflow detail:', err)
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to load workflow detail',
      })
    }
  },

  clear: () => {
    set({
      tasks: [],
      platforms: [],
      analyses: [],
      questions: [],
      workflow: null,
      isLoading: false,
      error: null,
      workflowId: null,
    })
  },
}))
