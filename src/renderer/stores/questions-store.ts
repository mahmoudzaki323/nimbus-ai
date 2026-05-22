/**
 * Questions Store
 * Zustand store for managing the intelligent questioning system
 *
 * Per Product_spec.md Section 5.5 - Intelligent Questioning
 * and task20-order4.md requirements
 */

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'

// Question types
export type QuestionStatus = 'pending' | 'answered' | 'expired' | 'dismissed'

// Question from AI analysis during workflow recording
export interface Question {
  id: string
  user_id: string
  workflow_id: string
  analysis_id?: string
  capture_id?: string
  question_text: string
  suggested_answers?: string[]
  status: QuestionStatus
  answer?: string
  answered_at?: number
  created_at: number
  expires_at: number
  capture?: {
    id: string
    screenshot_path?: string
    active_app?: {
      bundle_id: string | null
      name: string
      window_title: string
    }
    timestamp: number
  }
}

// Question statistics
export interface QuestionStats {
  total: number
  pending: number
  answered: number
  expired: number
  dismissed: number
  answeredToday: number
  askedToday: number
}

// Store state
interface QuestionsState {
  // Pending questions
  pendingQuestions: Question[]
  pendingCount: number

  // Currently active question (shown in panel)
  activeQuestion: Question | null
  isPanelVisible: boolean

  // Statistics
  stats: QuestionStats | null

  // Loading states
  isLoading: boolean
  error: string | null
}

// Store actions
interface QuestionsActions {
  // Fetch questions
  fetchPendingQuestions: () => Promise<void>
  fetchQuestionStats: () => Promise<void>

  // Answer/dismiss/snooze
  answerQuestion: (questionId: string, answer: string) => Promise<boolean>
  dismissQuestion: (questionId: string) => Promise<boolean>
  snoozeQuestion: (questionId: string, hours?: number) => Promise<boolean>

  // Panel visibility
  showPanel: (question: Question) => void
  hidePanel: () => void

  // Event handlers (called from IPC listeners)
  handleNewQuestion: (question: Question) => void
  handleQuestionsUpdated: () => void

  // Clear state
  clearError: () => void
  reset: () => void
}

type QuestionsStore = QuestionsState & QuestionsActions

function normalizeSuggestedAnswers(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string')
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string')
      }
    } catch {
      return undefined
    }
  }

  return undefined
}

function normalizeQuestion(question: Question): Question {
  return {
    ...question,
    suggested_answers: normalizeSuggestedAnswers(question.suggested_answers)
  }
}

function getStartOfTodayMs(): number {
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  return now.getTime()
}

// Default state
const DEFAULT_STATE: QuestionsState = {
  pendingQuestions: [],
  pendingCount: 0,
  activeQuestion: null,
  isPanelVisible: false,
  stats: null,
  isLoading: false,
  error: null
}

// Create the questions store
export const useQuestionsStore = create<QuestionsStore>()(
  persist(
    (set, get) => {
      const requireQuestionsApi = () => {
        if (!window.api?.questions) {
          const message = 'Questions API unavailable. Preload not loaded.'
          set({ isLoading: false, error: message })
          throw new Error(message)
        }
        return window.api.questions
      }

      return {
        // Initial state
        ...DEFAULT_STATE,

        // Fetch pending questions
        fetchPendingQuestions: async () => {
          set({ isLoading: true, error: null })

          try {
            const questionsApi = requireQuestionsApi()
            const result = await questionsApi.getPending()
            const normalizedQuestions = result.questions.map((question) =>
              normalizeQuestion(question as Question)
            )

            // If the currently active question is no longer in the pending list,
            // clear it so it doesn't re-appear (e.g. answered in another window)
            const currentActive = get().activeQuestion
            const activeStillPending =
              currentActive &&
              normalizedQuestions.some((q) => q.id === currentActive.id)

            set({
              pendingQuestions: normalizedQuestions,
              pendingCount: normalizedQuestions.length,
              isLoading: false,
              ...(currentActive && !activeStillPending
                ? { activeQuestion: null, isPanelVisible: false }
                : {})
            })
          } catch (error) {
            console.error('[QuestionsStore] Error fetching pending questions:', error)
            set({
              error: error instanceof Error ? error.message : 'Failed to fetch questions',
              isLoading: false
            })
          }
        },

        // Fetch question statistics
        fetchQuestionStats: async () => {
          try {
            const questionsApi = requireQuestionsApi()
            const stats = await questionsApi.getStats()
            set({ stats })
          } catch (error) {
            console.error('[QuestionsStore] Error fetching question stats:', error)
          }
        },

        // Answer a question
        answerQuestion: async (questionId: string, answer: string) => {
          try {
            const questionsApi = requireQuestionsApi()
            const result = await questionsApi.answer(questionId, answer)

            if (result.success) {
              const now = Date.now()
              const startOfToday = getStartOfTodayMs()
              // Remove from pending questions
              set((state) => ({
                pendingQuestions: state.pendingQuestions.filter((q) => q.id !== questionId),
                pendingCount: Math.max(0, state.pendingCount - 1),
                // Hide panel if this was the active question
                activeQuestion:
                  state.activeQuestion?.id === questionId ? null : state.activeQuestion,
                isPanelVisible:
                  state.activeQuestion?.id === questionId ? false : state.isPanelVisible,
                stats: state.stats
                  ? {
                      ...state.stats,
                      pending: Math.max(0, state.stats.pending - 1),
                      answered: state.stats.answered + 1,
                      answeredToday:
                        now >= startOfToday ? state.stats.answeredToday + 1 : state.stats.answeredToday
                    }
                  : state.stats
              }))
              return true
            } else {
              set({ error: result.error || 'Failed to answer question' })
              return false
            }
          } catch (error) {
            console.error('[QuestionsStore] Error answering question:', error)
            set({ error: error instanceof Error ? error.message : 'Failed to answer question' })
            return false
          }
        },

        // Dismiss a question
        dismissQuestion: async (questionId: string) => {
          try {
            const questionsApi = requireQuestionsApi()
            const result = await questionsApi.dismiss(questionId)

            if (result.success) {
              // Remove from pending questions
              set((state) => ({
                pendingQuestions: state.pendingQuestions.filter((q) => q.id !== questionId),
                pendingCount: Math.max(0, state.pendingCount - 1),
                // Hide panel if this was the active question
                activeQuestion:
                  state.activeQuestion?.id === questionId ? null : state.activeQuestion,
                isPanelVisible:
                  state.activeQuestion?.id === questionId ? false : state.isPanelVisible,
                stats: state.stats
                  ? {
                      ...state.stats,
                      pending: Math.max(0, state.stats.pending - 1),
                      dismissed: state.stats.dismissed + 1
                    }
                  : state.stats
              }))
              return true
            } else {
              set({ error: result.error || 'Failed to dismiss question' })
              return false
            }
          } catch (error) {
            console.error('[QuestionsStore] Error dismissing question:', error)
            set({ error: error instanceof Error ? error.message : 'Failed to dismiss question' })
            return false
          }
        },

        // Snooze a question
        snoozeQuestion: async (questionId: string, hours: number = 1) => {
          try {
            const questionsApi = requireQuestionsApi()
            const result = await questionsApi.snooze(questionId, hours)

            if (result.success) {
              // Remove from visible pending questions (it's snoozed)
              set((state) => ({
                pendingQuestions: state.pendingQuestions.filter((q) => q.id !== questionId),
                pendingCount: Math.max(0, state.pendingCount - 1),
                // Hide panel if this was the active question
                activeQuestion:
                  state.activeQuestion?.id === questionId ? null : state.activeQuestion,
                isPanelVisible:
                  state.activeQuestion?.id === questionId ? false : state.isPanelVisible,
                stats: state.stats
                  ? {
                      ...state.stats,
                      pending: Math.max(0, state.stats.pending - 1)
                    }
                  : state.stats
              }))
              return true
            } else {
              set({ error: result.error || 'Failed to snooze question' })
              return false
            }
          } catch (error) {
            console.error('[QuestionsStore] Error snoozing question:', error)
            set({ error: error instanceof Error ? error.message : 'Failed to snooze question' })
            return false
          }
        },

        // Show question panel
        showPanel: (question: Question) => {
          set({
            activeQuestion: normalizeQuestion(question),
            isPanelVisible: true
          })
        },

        // Hide question panel
        hidePanel: () => {
          set({
            isPanelVisible: false,
            // Keep activeQuestion for animation exit
          })
          // Clear activeQuestion after a brief delay for animation
          setTimeout(() => {
            set({ activeQuestion: null })
          }, 300)
        },

        // Handle new question from IPC
        handleNewQuestion: (question: Question) => {
          const normalizedQuestion = normalizeQuestion(question)
          const startOfToday = getStartOfTodayMs()
          set((state) => ({
            pendingQuestions: [normalizedQuestion, ...state.pendingQuestions],
            pendingCount: state.pendingCount + 1,
            // Show the panel with the new question
            activeQuestion: normalizedQuestion,
            isPanelVisible: true,
            stats: state.stats
              ? {
                  ...state.stats,
                  total: state.stats.total + 1,
                  pending: state.stats.pending + 1,
                  askedToday:
                    normalizedQuestion.created_at >= startOfToday
                      ? state.stats.askedToday + 1
                      : state.stats.askedToday
                }
              : state.stats
          }))
        },

        // Handle questions updated from IPC
        handleQuestionsUpdated: () => {
          void get().fetchPendingQuestions()
          void get().fetchQuestionStats()
        },

        // Clear error
        clearError: () => set({ error: null }),

        // Reset store
        reset: () => set(DEFAULT_STATE)
      }
    },
    {
      name: 'nimbus-questions',
      storage: createJSONStorage(() => localStorage),
      // Only persist certain fields
      partialize: () => ({
        // Don't persist questions themselves - always fetch fresh
        // Just persist panel visibility preference
      })
    }
  )
)

// Selector hooks for optimized re-renders (using useShallow to prevent infinite loops)
export const usePendingQuestions = () =>
  useQuestionsStore(
    useShallow((state) => ({
      questions: state.pendingQuestions,
      count: state.pendingCount,
      isLoading: state.isLoading,
      error: state.error,
      fetchPendingQuestions: state.fetchPendingQuestions
    }))
  )

export const useQuestionPanel = () =>
  useQuestionsStore(
    useShallow((state) => ({
      activeQuestion: state.activeQuestion,
      isPanelVisible: state.isPanelVisible,
      showPanel: state.showPanel,
      hidePanel: state.hidePanel,
      answerQuestion: state.answerQuestion,
      dismissQuestion: state.dismissQuestion,
      snoozeQuestion: state.snoozeQuestion
    }))
  )

export const useQuestionStats = () =>
  useQuestionsStore(
    useShallow((state) => ({
      stats: state.stats,
      fetchQuestionStats: state.fetchQuestionStats
    }))
  )

export const useQuestionBadge = () => useQuestionsStore((state) => state.pendingCount)
