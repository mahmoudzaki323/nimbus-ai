import { describe, it, expect, beforeEach } from 'vitest'
import { useQuestionsStore } from './questions-store'
import type { Question, QuestionStats } from './questions-store'

const mockQuestion = (overrides: Partial<Question> = {}): Question => ({
  id: `q-${Math.random().toString(36).slice(2, 8)}`,
  user_id: 'user-1',
  workflow_id: 'wf-1',
  question_text: 'What are you working on?',
  suggested_answers: ['Coding', 'Debugging', 'Testing'],
  status: 'pending',
  created_at: Date.now(),
  expires_at: Date.now() + 24 * 60 * 60 * 1000,
  ...overrides,
})

const mockStats = (overrides: Partial<QuestionStats> = {}): QuestionStats => ({
  total: 10,
  pending: 3,
  answered: 5,
  expired: 1,
  dismissed: 1,
  answeredToday: 2,
  askedToday: 3,
  ...overrides,
})

describe('Questions Store', () => {
  beforeEach(() => {
    useQuestionsStore.getState().reset()
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with empty pending questions', () => {
      expect(useQuestionsStore.getState().pendingQuestions).toEqual([])
    })

    it('starts with zero pending count', () => {
      expect(useQuestionsStore.getState().pendingCount).toBe(0)
    })

    it('starts with no active question', () => {
      expect(useQuestionsStore.getState().activeQuestion).toBeNull()
    })

    it('starts with panel hidden', () => {
      expect(useQuestionsStore.getState().isPanelVisible).toBe(false)
    })

    it('starts with null stats', () => {
      expect(useQuestionsStore.getState().stats).toBeNull()
    })

    it('starts not loading', () => {
      expect(useQuestionsStore.getState().isLoading).toBe(false)
    })

    it('starts with no error', () => {
      expect(useQuestionsStore.getState().error).toBeNull()
    })
  })

  describe('fetchPendingQuestions', () => {
    it('fetches and normalizes pending questions', async () => {
      const q = mockQuestion({ id: 'q-1' })
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockResolvedValue({
        questions: [q],
      })

      await useQuestionsStore.getState().fetchPendingQuestions()

      expect(useQuestionsStore.getState().pendingQuestions).toHaveLength(1)
      expect(useQuestionsStore.getState().pendingQuestions[0].id).toBe('q-1')
      expect(useQuestionsStore.getState().pendingCount).toBe(1)
      expect(useQuestionsStore.getState().isLoading).toBe(false)
    })

    it('sets loading state during fetch', async () => {
      let resolvePromise: (value: unknown) => void
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockReturnValue(promise)

      const fetchPromise = useQuestionsStore.getState().fetchPendingQuestions()

      expect(useQuestionsStore.getState().isLoading).toBe(true)

      resolvePromise!({ questions: [] })
      await fetchPromise

      expect(useQuestionsStore.getState().isLoading).toBe(false)
    })

    it('sets error on fetch failure', async () => {
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Fetch failed')
      )

      await useQuestionsStore.getState().fetchPendingQuestions()

      expect(useQuestionsStore.getState().error).toBe('Fetch failed')
      expect(useQuestionsStore.getState().isLoading).toBe(false)
    })

    it('clears active question when it is no longer pending', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({
        activeQuestion: q,
        isPanelVisible: true,
      })
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockResolvedValue({
        questions: [], // q-1 not in pending anymore
      })

      await useQuestionsStore.getState().fetchPendingQuestions()

      expect(useQuestionsStore.getState().activeQuestion).toBeNull()
      expect(useQuestionsStore.getState().isPanelVisible).toBe(false)
    })

    it('keeps active question when it is still pending', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({
        activeQuestion: q,
        isPanelVisible: true,
      })
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockResolvedValue({
        questions: [q],
      })

      await useQuestionsStore.getState().fetchPendingQuestions()

      expect(useQuestionsStore.getState().activeQuestion).not.toBeNull()
      expect(useQuestionsStore.getState().isPanelVisible).toBe(true)
    })

    it('normalizes suggested_answers from JSON string', async () => {
      const q = mockQuestion({ id: 'q-1', suggested_answers: '["Option A", "Option B"]' as unknown as string[] })
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockResolvedValue({
        questions: [q],
      })

      await useQuestionsStore.getState().fetchPendingQuestions()

      expect(useQuestionsStore.getState().pendingQuestions[0].suggested_answers).toEqual(['Option A', 'Option B'])
    })
  })

  describe('fetchQuestionStats', () => {
    it('fetches and stores stats', async () => {
      const stats = mockStats()
      ;(window.api.questions.getStats as ReturnType<typeof vi.fn>).mockResolvedValue(stats)

      await useQuestionsStore.getState().fetchQuestionStats()

      expect(useQuestionsStore.getState().stats).toEqual(stats)
    })

    it('handles fetch error gracefully', async () => {
      ;(window.api.questions.getStats as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Stats fetch failed')
      )

      await useQuestionsStore.getState().fetchQuestionStats()

      // Should not crash, stats remain null
      expect(useQuestionsStore.getState().stats).toBeNull()
    })
  })

  describe('answerQuestion', () => {
    it('answers a question and updates state', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({
        pendingQuestions: [q],
        pendingCount: 1,
        activeQuestion: q,
        isPanelVisible: true,
        stats: mockStats(),
      })
      ;(window.api.questions.answer as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      const result = await useQuestionsStore.getState().answerQuestion('q-1', 'Coding')

      expect(result).toBe(true)
      expect(useQuestionsStore.getState().pendingQuestions).toHaveLength(0)
      expect(useQuestionsStore.getState().pendingCount).toBe(0)
      expect(useQuestionsStore.getState().activeQuestion).toBeNull()
      expect(useQuestionsStore.getState().isPanelVisible).toBe(false)
    })

    it('updates stats when answering', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({
        pendingQuestions: [q],
        pendingCount: 1,
        stats: mockStats({ pending: 3, answered: 5, answeredToday: 2 }),
      })
      ;(window.api.questions.answer as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      await useQuestionsStore.getState().answerQuestion('q-1', 'Coding')

      const stats = useQuestionsStore.getState().stats!
      expect(stats.pending).toBe(2)
      expect(stats.answered).toBe(6)
    })

    it('returns false on API failure', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({ pendingQuestions: [q], pendingCount: 1 })
      ;(window.api.questions.answer as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'Answer failed',
      })

      const result = await useQuestionsStore.getState().answerQuestion('q-1', 'Coding')

      expect(result).toBe(false)
      expect(useQuestionsStore.getState().error).toBe('Answer failed')
      // Pending list unchanged
      expect(useQuestionsStore.getState().pendingQuestions).toHaveLength(1)
    })

    it('returns false on exception', async () => {
      ;(window.api.questions.answer as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Network error')
      )

      const result = await useQuestionsStore.getState().answerQuestion('q-1', 'Coding')

      expect(result).toBe(false)
      expect(useQuestionsStore.getState().error).toBe('Network error')
    })
  })

  describe('dismissQuestion', () => {
    it('dismisses a question and updates state', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({
        pendingQuestions: [q],
        pendingCount: 1,
        activeQuestion: q,
        isPanelVisible: true,
        stats: mockStats({ pending: 3, dismissed: 1 }),
      })
      ;(window.api.questions.dismiss as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      const result = await useQuestionsStore.getState().dismissQuestion('q-1')

      expect(result).toBe(true)
      expect(useQuestionsStore.getState().pendingQuestions).toHaveLength(0)
      expect(useQuestionsStore.getState().pendingCount).toBe(0)
      expect(useQuestionsStore.getState().activeQuestion).toBeNull()
      expect(useQuestionsStore.getState().isPanelVisible).toBe(false)
      expect(useQuestionsStore.getState().stats!.dismissed).toBe(2)
      expect(useQuestionsStore.getState().stats!.pending).toBe(2)
    })

    it('returns false on failure', async () => {
      ;(window.api.questions.dismiss as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'Dismiss failed',
      })

      const result = await useQuestionsStore.getState().dismissQuestion('q-1')

      expect(result).toBe(false)
      expect(useQuestionsStore.getState().error).toBe('Dismiss failed')
    })

    it('returns false on exception', async () => {
      ;(window.api.questions.dismiss as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Network error')
      )

      const result = await useQuestionsStore.getState().dismissQuestion('q-1')

      expect(result).toBe(false)
    })
  })

  describe('snoozeQuestion', () => {
    it('snoozes a question and removes from pending', async () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.setState({
        pendingQuestions: [q],
        pendingCount: 1,
        activeQuestion: q,
        isPanelVisible: true,
        stats: mockStats({ pending: 3 }),
      })
      ;(window.api.questions.snooze as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      const result = await useQuestionsStore.getState().snoozeQuestion('q-1', 2)

      expect(result).toBe(true)
      expect(useQuestionsStore.getState().pendingQuestions).toHaveLength(0)
      expect(useQuestionsStore.getState().pendingCount).toBe(0)
      expect(useQuestionsStore.getState().activeQuestion).toBeNull()
      expect(useQuestionsStore.getState().isPanelVisible).toBe(false)
      expect(useQuestionsStore.getState().stats!.pending).toBe(2)
      expect(window.api.questions.snooze).toHaveBeenCalledWith('q-1', 2)
    })

    it('uses default 1 hour for snooze', async () => {
      ;(window.api.questions.snooze as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      await useQuestionsStore.getState().snoozeQuestion('q-1')

      expect(window.api.questions.snooze).toHaveBeenCalledWith('q-1', 1)
    })

    it('returns false on failure', async () => {
      ;(window.api.questions.snooze as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'Snooze failed',
      })

      const result = await useQuestionsStore.getState().snoozeQuestion('q-1')

      expect(result).toBe(false)
      expect(useQuestionsStore.getState().error).toBe('Snooze failed')
    })
  })

  describe('showPanel / hidePanel', () => {
    it('shows panel with a question', () => {
      const q = mockQuestion({ id: 'q-1' })
      useQuestionsStore.getState().showPanel(q)

      expect(useQuestionsStore.getState().activeQuestion?.id).toBe('q-1')
      expect(useQuestionsStore.getState().isPanelVisible).toBe(true)
    })

    it('hides panel', () => {
      vi.useFakeTimers()
      useQuestionsStore.setState({ isPanelVisible: true, activeQuestion: mockQuestion() })

      useQuestionsStore.getState().hidePanel()

      expect(useQuestionsStore.getState().isPanelVisible).toBe(false)
      // Active question is kept briefly for animation
      expect(useQuestionsStore.getState().activeQuestion).not.toBeNull()

      // After 300ms, active question should be cleared
      vi.advanceTimersByTime(300)
      expect(useQuestionsStore.getState().activeQuestion).toBeNull()

      vi.useRealTimers()
    })
  })

  describe('handleNewQuestion', () => {
    it('adds a new question to pending list and shows panel', () => {
      const q = mockQuestion({ id: 'q-new' })
      useQuestionsStore.setState({ stats: mockStats({ total: 10, pending: 3, askedToday: 2 }) })

      useQuestionsStore.getState().handleNewQuestion(q)

      const state = useQuestionsStore.getState()
      expect(state.pendingQuestions).toHaveLength(1)
      expect(state.pendingQuestions[0].id).toBe('q-new')
      expect(state.pendingCount).toBe(1)
      expect(state.activeQuestion?.id).toBe('q-new')
      expect(state.isPanelVisible).toBe(true)
      expect(state.stats!.total).toBe(11)
      expect(state.stats!.pending).toBe(4)
    })

    it('prepends new question to existing list', () => {
      const existing = mockQuestion({ id: 'q-old' })
      useQuestionsStore.setState({
        pendingQuestions: [existing],
        pendingCount: 1,
      })

      const newQ = mockQuestion({ id: 'q-new' })
      useQuestionsStore.getState().handleNewQuestion(newQ)

      expect(useQuestionsStore.getState().pendingQuestions[0].id).toBe('q-new')
      expect(useQuestionsStore.getState().pendingQuestions[1].id).toBe('q-old')
      expect(useQuestionsStore.getState().pendingCount).toBe(2)
    })
  })

  describe('handleQuestionsUpdated', () => {
    it('triggers fetch of pending questions and stats', async () => {
      ;(window.api.questions.getPending as ReturnType<typeof vi.fn>).mockResolvedValue({
        questions: [],
      })
      ;(window.api.questions.getStats as ReturnType<typeof vi.fn>).mockResolvedValue(mockStats())

      useQuestionsStore.getState().handleQuestionsUpdated()

      // Should have called both APIs
      expect(window.api.questions.getPending).toHaveBeenCalled()
      expect(window.api.questions.getStats).toHaveBeenCalled()
    })
  })

  describe('clearError', () => {
    it('clears the error', () => {
      useQuestionsStore.setState({ error: 'Some error' })
      useQuestionsStore.getState().clearError()
      expect(useQuestionsStore.getState().error).toBeNull()
    })
  })

  describe('reset', () => {
    it('resets all state to defaults', () => {
      useQuestionsStore.setState({
        pendingQuestions: [mockQuestion()],
        pendingCount: 5,
        activeQuestion: mockQuestion(),
        isPanelVisible: true,
        stats: mockStats(),
        isLoading: true,
        error: 'some error',
      })

      useQuestionsStore.getState().reset()

      const state = useQuestionsStore.getState()
      expect(state.pendingQuestions).toEqual([])
      expect(state.pendingCount).toBe(0)
      expect(state.activeQuestion).toBeNull()
      expect(state.isPanelVisible).toBe(false)
      expect(state.stats).toBeNull()
      expect(state.isLoading).toBe(false)
      expect(state.error).toBeNull()
    })
  })
})
