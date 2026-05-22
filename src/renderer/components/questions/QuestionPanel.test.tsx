import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { QuestionPanel } from './QuestionPanel'
import { useQuestionsStore } from '@/renderer/stores/questions-store'

describe('QuestionPanel', () => {
  beforeEach(() => {
    // Reset questions store
    useQuestionsStore.setState({
      pendingQuestions: [],
      pendingCount: 0,
      activeQuestion: null,
      isPanelVisible: false,
      stats: null,
      isLoading: false,
      error: null,
    })
  })

  it('does not render when panel is not visible', () => {
    useQuestionsStore.setState({
      isPanelVisible: false,
      activeQuestion: null,
    })

    const { container } = render(<QuestionPanel />)
    expect(container.innerHTML).toBe('')
  })

  it('does not render when no active question', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: null,
    })

    const { container } = render(<QuestionPanel />)
    expect(container.innerHTML).toBe('')
  })

  it('renders when visible with an active question', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    expect(screen.getByText('Quick question')).toBeInTheDocument()
    expect(screen.getByText('What are you working on?')).toBeInTheDocument()
  })

  it('renders suggested answer buttons', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What tool are you using?',
        suggested_answers: ['Chrome', 'VS Code', 'Terminal'],
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    expect(screen.getByText('Chrome')).toBeInTheDocument()
    expect(screen.getByText('VS Code')).toBeInTheDocument()
    expect(screen.getByText('Terminal')).toBeInTheDocument()
  })

  it('renders the free text input', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    expect(screen.getByPlaceholderText('Or type your answer...')).toBeInTheDocument()
  })

  it('renders the snooze button', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    expect(screen.getByText('Answer later (snooze 1 hour)')).toBeInTheDocument()
  })

  it('renders the close button', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    expect(screen.getByText('Close')).toBeInTheDocument()
  })

  it('send button is disabled when custom answer is empty', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    // The send button (with ArrowUp icon) should be disabled when no text entered
    const sendButton = screen.getByText('Send').closest('button')
    expect(sendButton).toBeDisabled()
  })

  it('allows typing a custom answer', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)

    const input = screen.getByPlaceholderText('Or type your answer...')
    fireEvent.change(input, { target: { value: 'Writing tests' } })
    expect(input).toHaveValue('Writing tests')
  })

  it('does not render suggested answers when none provided', () => {
    useQuestionsStore.setState({
      isPanelVisible: true,
      activeQuestion: {
        id: 'q-1',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        question_text: 'What are you working on?',
        suggested_answers: [],
        status: 'pending',
        created_at: Date.now(),
        expires_at: Date.now() + 86400000,
      },
    })

    render(<QuestionPanel />)
    // There should be no suggested answer buttons (only close, send, snooze buttons)
    const buttons = screen.getAllByRole('button')
    // Close button, Send button, Snooze button = 3 buttons total (no suggestion buttons)
    expect(buttons.length).toBe(3)
  })
})
