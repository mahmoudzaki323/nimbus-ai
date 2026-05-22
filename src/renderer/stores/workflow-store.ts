/**
 * Workflow Store
 * Zustand store for managing recording sessions (workflows) and AI status
 *
 * Replaces task-sessions-store.ts with the new workflow/session model.
 */

import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import type {
  SessionStatus,
  WorkflowSummary,
  AnalysisRecord,
  SessionSummary,
  AIServiceStatus
} from '@/shared/types'

interface WorkflowStoreState {
  // Active workflow state
  activeWorkflow: {
    id: string
    name: string
    status: SessionStatus
    startedAt: number
    captureCount: number
    analysisCount: number
    aiStatus: AIServiceStatus
  } | null

  // Recent workflows
  recentWorkflows: WorkflowSummary[]
  isLoading: boolean
  error: string | null

  // Quota exceeded state
  quotaExceeded: boolean
  quotaPeriodEnd: string | null
}

interface WorkflowStoreActions {
  // Session lifecycle
  startWorkflow: (workflowName?: string) => Promise<boolean>
  stopWorkflow: () => Promise<boolean>
  fetchRecentWorkflows: () => Promise<void>

  // Event handlers (called from IPC listeners)
  handleSessionStarted: (sessionId: string) => void
  handleSessionProcessing: (sessionId: string) => void
  handleSessionCompleted: (payload: { sessionId: string; summary: SessionSummary }) => void
  handleSessionError: (payload: { sessionId: string; error: string }) => void
  handleNewAnalysis: (analysis: AnalysisRecord) => void
  handleAiStatusChange: (status: string) => void

  // Error handling
  clearError: () => void
  clearQuotaExceeded: () => void
  reset: () => void
}

type WorkflowStore = WorkflowStoreState & WorkflowStoreActions

interface WorkflowSessionSummaryPayload {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  status: SessionStatus
  ai_summary: string | null
}

let fetchRecentWorkflowsRequestId = 0

function mapSessionToWorkflowSummary(
  session: WorkflowSessionSummaryPayload
): WorkflowSummary {
  return {
    id: session.id,
    name: session.name,
    status: session.status,
    startedAt: session.started_at,
    endedAt: session.ended_at ?? undefined,
    captureCount: session.capture_count,
    analysisCount: session.analysis_count,
    aiSummary: session.ai_summary
  }
}

export const useWorkflowStore = create<WorkflowStore>()((set, get) => {
  // Set up IPC listeners on store creation
  if (typeof window !== 'undefined' && window.api) {
    // Workflow session updates (authoritative for active/inactive state)
    if (window.api.storage?.workflowSessions?.onChanged) {
      window.api.storage.workflowSessions.onChanged(() => {
        void get().fetchRecentWorkflows()
      })
    }

    // Capture engine state changes can affect active controls.
    if (window.api.captureEngine?.onStateChange) {
      window.api.captureEngine.onStateChange(() => {
        void get().fetchRecentWorkflows()
      })
    }

    // Session lifecycle events
    if (window.api.session?.onStarted) {
      window.api.session.onStarted((payload) => {
        get().handleSessionStarted(payload.sessionId)
      })
    }
    if (window.api.session?.onProcessing) {
      window.api.session.onProcessing((payload) => {
        get().handleSessionProcessing(payload.sessionId)
      })
    }
    if (window.api.session?.onCompleted) {
      window.api.session.onCompleted((payload) => {
        get().handleSessionCompleted(payload)
        void get().fetchRecentWorkflows()
      })
    }
    if (window.api.session?.onError) {
      window.api.session.onError((payload) => {
        get().handleSessionError(payload)
      })
    }

    // AI analysis events
    if (window.api.ai?.onNewAnalysis) {
      window.api.ai.onNewAnalysis((analysis) => {
        get().handleNewAnalysis(analysis as AnalysisRecord)
      })
    }
    if (window.api.ai?.onStatusChange) {
      window.api.ai.onStatusChange((status: string) => {
        get().handleAiStatusChange(status)
      })
    }

    // Quota exceeded: auto-stop recording when AI quota is exhausted mid-session
    if (window.api.usage?.onQuotaExceeded) {
      window.api.usage.onQuotaExceeded((data: { periodEnd: string }) => {
        const hasActiveWorkflow = !!get().activeWorkflow
        set({ quotaExceeded: true, quotaPeriodEnd: data.periodEnd })
        if (hasActiveWorkflow) {
          void get().stopWorkflow()
        }
      })
    }

    // Max duration auto-stop: recording was stopped by the main process after 40 min
    if (window.api.recording?.onAutoStopped) {
      window.api.recording.onAutoStopped((data: { reason: string }) => {
        set({ activeWorkflow: null })
        void get().fetchRecentWorkflows()
        if (data.reason === 'max_duration') {
          toast.info('Recording auto-saved after reaching the 40-minute limit.', {
            duration: 8000,
          })
        }
      })
    }
  }

  return {
    // Initial state
    activeWorkflow: null,
    recentWorkflows: [],
    isLoading: false,
    error: null,
    quotaExceeded: false,
    quotaPeriodEnd: null,

    startWorkflow: async (workflowName?: string) => {
      if (!window.api?.recording?.start) {
        set({ error: 'Recording API unavailable. Preload not loaded.' })
        return false
      }

      try {
        const result = await window.api.recording.start({ workflowName })
        if (!result.success) {
          // Check if this is a quota exceeded error
          if (result.error === 'quota_exceeded' || (result as any).quotaExceeded) {
            set({
              error: null,
              quotaExceeded: true,
              quotaPeriodEnd: (result as any).periodEnd ?? null,
            })
            return false
          }
          set({ error: result.error ?? 'Failed to start workflow' })
          return false
        }

        set({ error: null, quotaExceeded: false, quotaPeriodEnd: null })
        return true
      } catch (error) {
        console.error('[WorkflowStore] Failed to start workflow:', error)
        set({
          error: error instanceof Error ? error.message : 'Failed to start workflow'
        })
        return false
      }
    },

    stopWorkflow: async () => {
      if (!window.api?.recording?.stop) {
        set({ error: 'Recording API unavailable. Preload not loaded.' })
        return false
      }

      try {
        const result = await window.api.recording.stop()
        if (!result.success) {
          set({ error: result.error ?? 'Failed to stop workflow' })
          return false
        }

        set({ error: null })
        await get().fetchRecentWorkflows()
        return true
      } catch (error) {
        console.error('[WorkflowStore] Failed to stop workflow:', error)
        set({
          error: error instanceof Error ? error.message : 'Failed to stop workflow'
        })
        return false
      }
    },

    fetchRecentWorkflows: async () => {
      if (!window.api?.storage?.workflowSessions?.list || !window.api.storage.workflowSessions.getActive) {
        set({ isLoading: false })
        return
      }

      const requestId = ++fetchRecentWorkflowsRequestId
      set({ isLoading: true })

      try {
        const [sessions, activeSession] = await Promise.all([
          window.api.storage.workflowSessions.list(),
          window.api.storage.workflowSessions.getActive()
        ])

        if (requestId !== fetchRecentWorkflowsRequestId) {
          return
        }

        set((state) => {
          const existingActive = state.activeWorkflow
          const active = activeSession
            ? {
                id: activeSession.id,
                name: activeSession.name,
                status: 'recording' as SessionStatus,
                startedAt: activeSession.started_at,
                captureCount: activeSession.capture_count,
                analysisCount:
                  existingActive?.id === activeSession.id ? existingActive.analysisCount : 0,
                aiStatus:
                  existingActive?.id === activeSession.id ? existingActive.aiStatus : 'idle'
              }
            : null

          return {
            activeWorkflow: active,
            recentWorkflows: sessions.map(mapSessionToWorkflowSummary),
            isLoading: false,
            error: null
          }
        })
      } catch (error) {
        if (requestId !== fetchRecentWorkflowsRequestId) {
          return
        }

        console.error('[WorkflowStore] Failed to fetch workflows:', error)
        set({
          isLoading: false,
          error: error instanceof Error ? error.message : 'Failed to load workflows'
        })
      }
    },

    handleSessionStarted: (sessionId: string) => {
      set((state) => ({
        activeWorkflow: state.activeWorkflow
          ? state.activeWorkflow.id === sessionId
            ? { ...state.activeWorkflow, aiStatus: 'idle' }
            : state.activeWorkflow
          : state.activeWorkflow,
        error: null
      }))
    },

    handleSessionProcessing: (sessionId: string) => {
      set((state) => ({
        activeWorkflow: state.activeWorkflow
          ? state.activeWorkflow.id === sessionId
            ? { ...state.activeWorkflow, aiStatus: 'processing_session' }
            : state.activeWorkflow
          : null
      }))
    },

    handleSessionCompleted: (payload: { sessionId: string; summary: SessionSummary }) => {
      set((state) => ({
        activeWorkflow: state.activeWorkflow
          ? state.activeWorkflow.id === payload.sessionId
            ? { ...state.activeWorkflow, aiStatus: 'idle' }
            : state.activeWorkflow
          : null
      }))
    },

    handleSessionError: (payload: { sessionId: string; error: string }) => {
      set((state) => ({
        activeWorkflow: state.activeWorkflow
          ? state.activeWorkflow.id === payload.sessionId
            ? { ...state.activeWorkflow, aiStatus: 'idle' }
            : state.activeWorkflow
          : null,
        error: payload.error
      }))
    },

    handleNewAnalysis: (_analysis: AnalysisRecord) => {
      set((state) => ({
        activeWorkflow: state.activeWorkflow
          ? {
              ...state.activeWorkflow,
              analysisCount: state.activeWorkflow.analysisCount + 1
            }
          : null
      }))
    },

    handleAiStatusChange: (status: string) => {
      set((state) => ({
        activeWorkflow: state.activeWorkflow
          ? {
              ...state.activeWorkflow,
              aiStatus: status as AIServiceStatus
            }
          : null
      }))
    },

    clearError: () => set({ error: null }),

    clearQuotaExceeded: () => set({ quotaExceeded: false, quotaPeriodEnd: null }),

    reset: () =>
      set({
        activeWorkflow: null,
        recentWorkflows: [],
        isLoading: false,
        error: null,
        quotaExceeded: false,
        quotaPeriodEnd: null
      })
  }
})

// Selector hooks
export const useActiveWorkflow = () =>
  useWorkflowStore(
    useShallow((state) => ({
      activeWorkflow: state.activeWorkflow,
      startWorkflow: state.startWorkflow,
      stopWorkflow: state.stopWorkflow,
      error: state.error
    }))
  )

export const useRecentWorkflows = () =>
  useWorkflowStore(
    useShallow((state) => ({
      recentWorkflows: state.recentWorkflows,
      isLoading: state.isLoading,
      fetchRecentWorkflows: state.fetchRecentWorkflows
    }))
  )

export const useAiStatus = () =>
  useWorkflowStore((state) => state.activeWorkflow?.aiStatus ?? 'idle')

export const useAnalysisCount = () =>
  useWorkflowStore((state) => state.activeWorkflow?.analysisCount ?? 0)

export const useQuotaExceeded = () =>
  useWorkflowStore(
    useShallow((state) => ({
      quotaExceeded: state.quotaExceeded,
      periodEnd: state.quotaPeriodEnd,
      clearQuotaExceeded: state.clearQuotaExceeded,
    }))
  )
