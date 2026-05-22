import { describe, it, expect, beforeEach } from 'vitest'
import { useChatStore } from './chat-store'
import type { ChatMessage, ChatSession } from './chat-store'

const mockMessage = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: crypto.randomUUID(),
  role: 'user',
  content: 'Hello there',
  timestamp: Date.now(),
  ...overrides,
})

const mockSession = (overrides: Partial<ChatSession> = {}): ChatSession => ({
  id: crypto.randomUUID(),
  title: 'Test Session',
  messages: [mockMessage()],
  createdAt: Date.now() - 10000,
  updatedAt: Date.now(),
  ...overrides,
})

/**
 * Helper: call sendMessage, then simulate stream-done with the given response.
 * Returns after all state updates have settled.
 */
async function sendMessageAndComplete(
  content: string,
  response: {
    success: boolean
    message?: { id: string; role: string; content: string; timestamp: number; references?: unknown[] }
    error?: string
    workflowOptions?: unknown[]
    selectedWorkflowId?: string | null
    workflowSelectionSuggested?: boolean
    workflowDigest?: unknown
    selectedWorkflowDetail?: unknown
  },
  streamId = 'mock-stream-id'
) {
  ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId })

  await useChatStore.getState().sendMessage(content)

  // Simulate stream completion
  useChatStore.getState()._handleStreamDone(streamId, response)
}

describe('Chat Store', () => {
  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      isLoading: false,
      error: null,
      workflowOptions: [],
      selectedWorkflowId: null,
      workflowSelectionSuggested: false,
      workflowDigest: null,
      selectedWorkflowDetail: null,
      sessions: [],
      activeSessionId: null,
      isHistoryOpen: false,
      streamingMessageId: null,
      streamingContent: '',
      activeStreamId: null,
      _sendSessionId: null,
    })
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with empty messages', () => {
      expect(useChatStore.getState().messages).toEqual([])
    })

    it('starts not loading', () => {
      expect(useChatStore.getState().isLoading).toBe(false)
    })

    it('starts with no error', () => {
      expect(useChatStore.getState().error).toBeNull()
    })

    it('starts with empty sessions', () => {
      expect(useChatStore.getState().sessions).toEqual([])
    })

    it('starts with no active session', () => {
      expect(useChatStore.getState().activeSessionId).toBeNull()
    })

    it('starts with history closed', () => {
      expect(useChatStore.getState().isHistoryOpen).toBe(false)
    })

    it('starts with no selected workflow', () => {
      expect(useChatStore.getState().selectedWorkflowId).toBeNull()
    })

    it('starts with null streaming state', () => {
      const state = useChatStore.getState()
      expect(state.streamingMessageId).toBeNull()
      expect(state.streamingContent).toBe('')
      expect(state.activeStreamId).toBeNull()
      expect(state._sendSessionId).toBeNull()
    })
  })

  describe('sendMessage', () => {
    it('sends a message and receives response', async () => {
      const response = {
        success: true,
        message: {
          id: 'msg-response',
          role: 'assistant',
          content: 'Hello! How can I help?',
          timestamp: Date.now(),
        },
      }

      await sendMessageAndComplete('Hello', response)

      const state = useChatStore.getState()
      expect(state.messages).toHaveLength(2) // user + assistant
      expect(state.messages[0].role).toBe('user')
      expect(state.messages[0].content).toBe('Hello')
      expect(state.messages[1].role).toBe('assistant')
      expect(state.messages[1].content).toBe('Hello! How can I help?')
      expect(state.isLoading).toBe(false)
    })

    it('sets loading state during send', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      // Loading should be true and user message added immediately
      expect(useChatStore.getState().isLoading).toBe(true)
      expect(useChatStore.getState().messages).toHaveLength(1) // user message added immediately

      // Complete the stream
      useChatStore.getState()._handleStreamDone('stream-1', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      expect(useChatStore.getState().isLoading).toBe(false)
    })

    it('sets error on failed response', async () => {
      await sendMessageAndComplete('Hello', {
        success: false,
        error: 'AI service unavailable',
      })

      expect(useChatStore.getState().error).toBe('AI service unavailable')
      expect(useChatStore.getState().isLoading).toBe(false)
    })

    it('handles exception during sendStream call', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Network error')
      )

      await useChatStore.getState().sendMessage('Hello')

      expect(useChatStore.getState().error).toBe('Something went wrong. Please try again.')
      expect(useChatStore.getState().isLoading).toBe(false)
    })

    it('creates a new session on first message', async () => {
      await sendMessageAndComplete('Hello', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      expect(useChatStore.getState().sessions).toHaveLength(1)
      expect(useChatStore.getState().activeSessionId).not.toBeNull()
    })

    it('updates existing session on subsequent messages', async () => {
      const session = mockSession({ id: 'sess-1' })
      useChatStore.setState({
        sessions: [session],
        activeSessionId: 'sess-1',
        messages: session.messages,
      })

      await sendMessageAndComplete('Follow up', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      expect(useChatStore.getState().sessions).toHaveLength(1)
      expect(useChatStore.getState().sessions[0].id).toBe('sess-1')
    })

    it('includes references from response', async () => {
      const refs = [{ type: 'task' as const, id: 't-1', name: 'Deploy', description: 'Deploy task' }]

      await sendMessageAndComplete('How do I deploy?', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now(), references: refs },
      })

      const assistantMsg = useChatStore.getState().messages.find((m) => m.role === 'assistant')
      expect(assistantMsg?.references).toEqual(refs)
    })
  })

  describe('streaming', () => {
    it('accumulates chunks in streamingContent', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      useChatStore.getState()._handleStreamChunk('stream-1', 'Hello ')
      expect(useChatStore.getState().streamingContent).toBe('Hello ')

      useChatStore.getState()._handleStreamChunk('stream-1', 'world!')
      expect(useChatStore.getState().streamingContent).toBe('Hello world!')
    })

    it('ignores chunks from stale streams', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      useChatStore.getState()._handleStreamChunk('stream-1', 'Hello ')
      // Chunk from a different stream should be ignored
      useChatStore.getState()._handleStreamChunk('stale-stream', 'IGNORED')
      expect(useChatStore.getState().streamingContent).toBe('Hello ')
    })

    it('clears streaming fields on stream done', async () => {
      await sendMessageAndComplete('Hello', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      const state = useChatStore.getState()
      expect(state.streamingMessageId).toBeNull()
      expect(state.streamingContent).toBe('')
      expect(state.activeStreamId).toBeNull()
      expect(state._sendSessionId).toBeNull()
    })

    it('clears streaming fields on stream error', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      useChatStore.getState()._handleStreamError('stream-1', 'Connection lost')

      const state = useChatStore.getState()
      expect(state.error).toBe('Connection lost')
      expect(state.isLoading).toBe(false)
      expect(state.streamingMessageId).toBeNull()
      expect(state.streamingContent).toBe('')
      expect(state.activeStreamId).toBeNull()
    })

    it('ignores stream done from stale streams', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      // Try to complete with a stale stream ID
      useChatStore.getState()._handleStreamDone('stale-stream', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      // Should still be loading since the active stream wasn't completed
      expect(useChatStore.getState().isLoading).toBe(true)
      expect(useChatStore.getState().activeStreamId).toBe('stream-1')
    })

    it('ignores stream error from stale streams', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      useChatStore.getState()._handleStreamError('stale-stream', 'Connection lost')

      // Should still be loading since the active stream wasn't errored
      expect(useChatStore.getState().isLoading).toBe(true)
      expect(useChatStore.getState().error).toBeNull()
    })

    it('sets streamingMessageId during send', async () => {
      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      expect(useChatStore.getState().streamingMessageId).not.toBeNull()
      expect(useChatStore.getState().activeStreamId).toBe('stream-1')
    })
  })

  describe('clearChat', () => {
    it('clears messages and resets state', () => {
      useChatStore.setState({
        messages: [mockMessage()],
        error: 'some error',
        activeSessionId: 'sess-1',
        workflowOptions: [{ id: 'wf-1', name: 'Test', started_at: 0, ended_at: null, capture_count: 0, analysis_count: 0, status: 'completed' as const }],
        selectedWorkflowId: 'wf-1',
        isHistoryOpen: true,
      })

      useChatStore.getState().clearChat()

      const state = useChatStore.getState()
      expect(state.messages).toEqual([])
      expect(state.error).toBeNull()
      expect(state.activeSessionId).toBeNull()
      expect(state.workflowOptions).toEqual([])
      expect(state.selectedWorkflowId).toBeNull()
      expect(state.isHistoryOpen).toBe(false)
    })

    it('calls chat.clear API', () => {
      useChatStore.getState().clearChat()
      expect(window.api.chat.clear).toHaveBeenCalled()
    })
  })

  describe('dismissError', () => {
    it('clears the error', () => {
      useChatStore.setState({ error: 'Some error' })
      useChatStore.getState().dismissError()
      expect(useChatStore.getState().error).toBeNull()
    })
  })

  describe('setSelectedWorkflowId', () => {
    it('sets selected workflow id', () => {
      useChatStore.getState().setSelectedWorkflowId('wf-1')
      expect(useChatStore.getState().selectedWorkflowId).toBe('wf-1')
    })

    it('clears selected workflow id', () => {
      useChatStore.setState({ selectedWorkflowId: 'wf-1' })
      useChatStore.getState().setSelectedWorkflowId(null)
      expect(useChatStore.getState().selectedWorkflowId).toBeNull()
    })
  })

  describe('session management', () => {
    describe('saveCurrentSession', () => {
      it('does nothing when messages are empty', () => {
        useChatStore.setState({ messages: [] })
        useChatStore.getState().saveCurrentSession()
        expect(useChatStore.getState().sessions).toEqual([])
      })

      it('creates a new session when no active session', () => {
        useChatStore.setState({ messages: [mockMessage({ content: 'Hello world' })] })
        useChatStore.getState().saveCurrentSession()

        expect(useChatStore.getState().sessions).toHaveLength(1)
        expect(useChatStore.getState().activeSessionId).not.toBeNull()
      })

      it('updates existing active session', () => {
        const session = mockSession({ id: 'sess-1' })
        useChatStore.setState({
          sessions: [session],
          activeSessionId: 'sess-1',
          messages: [mockMessage({ content: 'Updated content' })],
        })

        useChatStore.getState().saveCurrentSession()

        expect(useChatStore.getState().sessions).toHaveLength(1)
        expect(useChatStore.getState().sessions[0].id).toBe('sess-1')
      })
    })

    describe('loadSession', () => {
      it('loads a session and sets messages', () => {
        const msg = mockMessage({ content: 'Session message' })
        const session = mockSession({ id: 'sess-1', messages: [msg] })
        useChatStore.setState({ sessions: [session] })

        useChatStore.getState().loadSession('sess-1')

        expect(useChatStore.getState().messages).toHaveLength(1)
        expect(useChatStore.getState().messages[0].content).toBe('Session message')
        expect(useChatStore.getState().activeSessionId).toBe('sess-1')
        expect(useChatStore.getState().isHistoryOpen).toBe(false)
      })

      it('saves current session before loading another', () => {
        const currentMsg = mockMessage({ content: 'Current' })
        const targetMsg = mockMessage({ content: 'Target' })
        const targetSession = mockSession({ id: 'sess-2', messages: [targetMsg] })
        useChatStore.setState({
          messages: [currentMsg],
          sessions: [targetSession],
          activeSessionId: null,
        })

        useChatStore.getState().loadSession('sess-2')

        // Should have 2 sessions now (saved current + target)
        expect(useChatStore.getState().sessions.length).toBeGreaterThanOrEqual(2)
        expect(useChatStore.getState().activeSessionId).toBe('sess-2')
      })

      it('handles loading non-existent session', () => {
        useChatStore.setState({ sessions: [] })
        useChatStore.getState().loadSession('non-existent')
        // Should not crash
        expect(useChatStore.getState().activeSessionId).toBeNull()
      })

      it('clears workflow state when loading session', () => {
        const session = mockSession({ id: 'sess-1' })
        useChatStore.setState({
          sessions: [session],
          selectedWorkflowId: 'wf-1',
          workflowSelectionSuggested: true,
        })

        useChatStore.getState().loadSession('sess-1')

        expect(useChatStore.getState().selectedWorkflowId).toBeNull()
        expect(useChatStore.getState().workflowSelectionSuggested).toBe(false)
      })
    })

    describe('deleteSession', () => {
      it('removes session from list', () => {
        const s1 = mockSession({ id: 'sess-1' })
        const s2 = mockSession({ id: 'sess-2' })
        useChatStore.setState({ sessions: [s1, s2] })

        useChatStore.getState().deleteSession('sess-1')

        expect(useChatStore.getState().sessions).toHaveLength(1)
        expect(useChatStore.getState().sessions[0].id).toBe('sess-2')
      })

      it('clears state when deleting active session', () => {
        const session = mockSession({ id: 'sess-1' })
        useChatStore.setState({
          sessions: [session],
          activeSessionId: 'sess-1',
          messages: [mockMessage()],
          selectedWorkflowId: 'wf-1',
        })

        useChatStore.getState().deleteSession('sess-1')

        expect(useChatStore.getState().sessions).toEqual([])
        expect(useChatStore.getState().messages).toEqual([])
        expect(useChatStore.getState().activeSessionId).toBeNull()
        expect(useChatStore.getState().selectedWorkflowId).toBeNull()
      })

      it('does not clear messages when deleting non-active session', () => {
        const s1 = mockSession({ id: 'sess-1' })
        const s2 = mockSession({ id: 'sess-2' })
        const msg = mockMessage()
        useChatStore.setState({
          sessions: [s1, s2],
          activeSessionId: 'sess-1',
          messages: [msg],
        })

        useChatStore.getState().deleteSession('sess-2')

        expect(useChatStore.getState().messages).toHaveLength(1)
        expect(useChatStore.getState().activeSessionId).toBe('sess-1')
      })
    })
  })

  describe('history toggle', () => {
    it('toggles history open/closed', () => {
      expect(useChatStore.getState().isHistoryOpen).toBe(false)

      useChatStore.getState().toggleHistory()
      expect(useChatStore.getState().isHistoryOpen).toBe(true)

      useChatStore.getState().toggleHistory()
      expect(useChatStore.getState().isHistoryOpen).toBe(false)
    })

    it('sets history open directly', () => {
      useChatStore.getState().setHistoryOpen(true)
      expect(useChatStore.getState().isHistoryOpen).toBe(true)

      useChatStore.getState().setHistoryOpen(false)
      expect(useChatStore.getState().isHistoryOpen).toBe(false)
    })
  })

  describe('newChat', () => {
    it('starts a new chat with empty messages', () => {
      useChatStore.setState({
        messages: [mockMessage()],
        activeSessionId: 'sess-1',
        sessions: [mockSession({ id: 'sess-1' })],
        error: 'some error',
        selectedWorkflowId: 'wf-1',
        isHistoryOpen: true,
      })

      useChatStore.getState().newChat()

      expect(useChatStore.getState().messages).toEqual([])
      expect(useChatStore.getState().activeSessionId).toBeNull()
      expect(useChatStore.getState().error).toBeNull()
      expect(useChatStore.getState().selectedWorkflowId).toBeNull()
      expect(useChatStore.getState().isHistoryOpen).toBe(false)
    })

    it('saves current session before starting new', () => {
      const msg = mockMessage({ content: 'Previous chat' })
      useChatStore.setState({
        messages: [msg],
        sessions: [],
        activeSessionId: null,
      })

      useChatStore.getState().newChat()

      // Previous chat should have been saved as a session
      expect(useChatStore.getState().sessions).toHaveLength(1)
      expect(useChatStore.getState().messages).toEqual([])
    })

    it('calls chat.clear API', () => {
      useChatStore.getState().newChat()
      expect(window.api.chat.clear).toHaveBeenCalled()
    })

    it('sets isLoading to false', () => {
      useChatStore.setState({ isLoading: true })
      useChatStore.getState().newChat()
      expect(useChatStore.getState().isLoading).toBe(false)
    })
  })

  describe('sendMessage session switching', () => {
    it('updates originating session when user switches away during send', async () => {
      const session = mockSession({ id: 'sess-1' })
      useChatStore.setState({
        sessions: [session],
        activeSessionId: 'sess-1',
        messages: session.messages,
      })

      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello from sess-1')

      // Simulate user switching to a different session
      useChatStore.setState({ activeSessionId: 'sess-2' })

      useChatStore.getState()._handleStreamDone('stream-1', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      // Should NOT update visible messages (user is on a different chat)
      // But should update the originating session in the sessions array
      const state = useChatStore.getState()
      expect(state.isLoading).toBe(false)
      const updatedSession = state.sessions.find((s) => s.id === 'sess-1')
      expect(updatedSession).toBeDefined()
      // The originating session should have the response
      expect(updatedSession!.messages.some((m) => m.content === 'reply')).toBe(true)
    })

    it('does not show error when user switched away on failure', async () => {
      const session = mockSession({ id: 'sess-1' })
      useChatStore.setState({
        sessions: [session],
        activeSessionId: 'sess-1',
        messages: session.messages,
      })

      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      // User switches away before response
      useChatStore.setState({ activeSessionId: 'sess-2' })

      useChatStore.getState()._handleStreamDone('stream-1', {
        success: false,
        error: 'AI service unavailable',
      })

      // Error should NOT be set because user switched away
      expect(useChatStore.getState().error).toBeNull()
    })

    it('does not show error when user switched away on stream error', async () => {
      const session = mockSession({ id: 'sess-1' })
      useChatStore.setState({
        sessions: [session],
        activeSessionId: 'sess-1',
        messages: session.messages,
      })

      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      // User switches away
      useChatStore.setState({ activeSessionId: 'sess-2' })

      useChatStore.getState()._handleStreamError('stream-1', 'Connection lost')

      expect(useChatStore.getState().error).toBeNull()
    })

    it('creates new session when originating session was deleted during send', async () => {
      const session = mockSession({ id: 'sess-1' })
      useChatStore.setState({
        sessions: [session],
        activeSessionId: 'sess-1',
        messages: session.messages,
      })

      ;(window.api.chat.sendStream as ReturnType<typeof vi.fn>).mockResolvedValue({ streamId: 'stream-1' })

      await useChatStore.getState().sendMessage('Hello')

      // Delete the session while waiting
      useChatStore.setState({ sessions: [], activeSessionId: 'sess-1' })

      useChatStore.getState()._handleStreamDone('stream-1', {
        success: true,
        message: { id: 'r', role: 'assistant', content: 'reply', timestamp: Date.now() },
      })

      // A new session should have been created
      const state = useChatStore.getState()
      expect(state.sessions).toHaveLength(1)
      expect(state.sessions[0].id).not.toBe('sess-1')
      // Active session should be updated to the new one (user didn't switch away)
      expect(state.activeSessionId).toBe(state.sessions[0].id)
    })
  })

  describe('loadSession', () => {
    it('sets isLoading to false when loading a session', () => {
      const session = mockSession({ id: 'sess-1' })
      useChatStore.setState({
        sessions: [session],
        isLoading: true,
      })

      useChatStore.getState().loadSession('sess-1')

      expect(useChatStore.getState().isLoading).toBe(false)
    })
  })
})
