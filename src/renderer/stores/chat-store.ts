import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { debug } from '@/renderer/lib/debug'

// ============================================================================
// Storage Limits Configuration
// ============================================================================

const STORAGE_LIMITS = {
  /** Maximum number of chat sessions */
  MAX_SESSIONS: 100,
  /** Maximum number of messages per session */
  MAX_MESSAGES_PER_SESSION: 1000,
  /** Maximum total storage size in bytes (50MB) */
  MAX_TOTAL_STORAGE_BYTES: 50 * 1024 * 1024,
  /** Warning threshold at 80% of limit */
  WARNING_THRESHOLD: 0.8
} as const

// ============================================================================
// Types
// ============================================================================

export interface ChatReference {
  type: 'task' | 'platform' | 'workflow'
  id: string
  name: string
  description: string
}

export interface ChatWorkflowOption {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  status: 'recording' | 'processing' | 'completed' | 'error' | 'unknown'
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  references?: ChatReference[]
}

export interface ChatSession {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
  updatedAt: number
}

interface ChatState {
  messages: ChatMessage[]
  isLoading: boolean
  error: string | null
  workflowOptions: ChatWorkflowOption[]
  selectedWorkflowId: string | null
  workflowSelectionSuggested: boolean
  workflowDigest: { total: number; workflows: Array<ChatWorkflowOption & { summary: string | null; source: 'local' | 'cloud' | 'merged' }> } | null
  selectedWorkflowDetail: {
    workflow: ChatWorkflowOption & { summary: string | null; source: 'local' | 'cloud' | 'merged' }
    tasks: Array<{ id: string; name: string; description: string; confidence: number }>
    platforms: Array<{ id: string; name: string; type: string; knowledge: string }>
    analyses: Array<{ id: string; understanding: string; confidence: number; created_at: number }>
    questions: Array<{ id: string; question_text: string; status: string }>
  } | null
  sessions: ChatSession[]
  activeSessionId: string | null
  isHistoryOpen: boolean
  // Streaming state (transient — not persisted)
  streamingMessageId: string | null
  streamingContent: string
  activeStreamId: string | null
  _sendSessionId: string | null
  sendMessage: (content: string) => Promise<void>
  clearChat: () => void
  dismissError: () => void
  setSelectedWorkflowId: (workflowId: string | null) => void
  saveCurrentSession: () => void
  loadSession: (sessionId: string) => void
  deleteSession: (sessionId: string) => void
  toggleHistory: () => void
  setHistoryOpen: (open: boolean) => void
  newChat: () => void
  _handleStreamChunk: (streamId: string, chunk: string) => void
  _handleStreamDone: (streamId: string, response: any) => void
  _handleStreamError: (streamId: string, error: string) => void
}

interface PersistedChatState {
  messages: ChatMessage[]
  sessions: ChatSession[]
  activeSessionId: string | null
}

// ============================================================================
// Storage Utilities
// ============================================================================

/**
 * Estimate the size of a chat session in bytes.
 */
function estimateSessionSize(session: ChatSession): number {
  // Rough estimation: 2 bytes per character (UTF-16) + overhead
  const messagesSize = session.messages.reduce((total, msg) => {
    return total + (msg.content.length * 2) + 200 // 200 bytes overhead per message
  }, 0)
  const titleSize = session.title.length * 2
  return messagesSize + titleSize + 500 // 500 bytes base overhead
}

/**
 * Calculate total storage size of all sessions.
 */
function calculateTotalStorageSize(sessions: ChatSession[]): number {
  return sessions.reduce((total, session) => total + estimateSessionSize(session), 0)
}

/**
 * Sort sessions by updatedAt (LRU - Least Recently Used first).
 */
function sortSessionsByLRU(sessions: ChatSession[]): ChatSession[] {
  return [...sessions].sort((a, b) => a.updatedAt - b.updatedAt)
}

/**
 * Enforce storage limits with LRU eviction.
 * Returns the pruned sessions and logs warnings.
 */
function enforceStorageLimits(sessions: ChatSession[]): ChatSession[] {
  let result = [...sessions]
  
  // Check session count limit
  if (result.length > STORAGE_LIMITS.MAX_SESSIONS) {
    const excessCount = result.length - STORAGE_LIMITS.MAX_SESSIONS
    const sorted = sortSessionsByLRU(result)
    const pruned = sorted.splice(0, excessCount)
    result = sorted
    
    debug.warn(
      `[ChatStore] Pruned ${pruned.length} old session(s) due to MAX_SESSIONS limit (${STORAGE_LIMITS.MAX_SESSIONS}). ` +
      `Pruned: ${pruned.map(s => s.title).join(', ')}`
    )
  }
  
  // Check storage size limit
  let totalSize = calculateTotalStorageSize(result)
  while (totalSize > STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES && result.length > 1) {
    const sorted = sortSessionsByLRU(result)
    const pruned = sorted.shift()!
    result = sorted
    totalSize = calculateTotalStorageSize(result)
    
    debug.warn(
      `[ChatStore] Pruned session "${pruned.title}" due to MAX_TOTAL_STORAGE limit ` +
      `(${Math.round(STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES / 1024 / 1024)}MB). ` +
      `Current size: ${Math.round(totalSize / 1024 / 1024)}MB`
    )
  }
  
  // Log warning if approaching limits
  const sizePercent = totalSize / STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES
  const countPercent = result.length / STORAGE_LIMITS.MAX_SESSIONS
  
  if (sizePercent > STORAGE_LIMITS.WARNING_THRESHOLD) {
    debug.warn(
      `[ChatStore] Storage at ${Math.round(sizePercent * 100)}% of limit ` +
      `(${Math.round(totalSize / 1024 / 1024)}MB / ${Math.round(STORAGE_LIMITS.MAX_TOTAL_STORAGE_BYTES / 1024 / 1024)}MB)`
    )
  }
  
  if (countPercent > STORAGE_LIMITS.WARNING_THRESHOLD) {
    debug.warn(
      `[ChatStore] Session count at ${Math.round(countPercent * 100)}% of limit ` +
      `(${result.length} / ${STORAGE_LIMITS.MAX_SESSIONS})`
    )
  }
  
  return result
}

/**
 * Enforce message limit per session.
 */
function enforceMessageLimit(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length <= STORAGE_LIMITS.MAX_MESSAGES_PER_SESSION) {
    return messages
  }
  
  // Keep the most recent messages
  const pruned = messages.slice(-STORAGE_LIMITS.MAX_MESSAGES_PER_SESSION)
  debug.warn(
    `[ChatStore] Pruned ${messages.length - pruned.length} old message(s) ` +
    `due to MAX_MESSAGES_PER_SESSION limit (${STORAGE_LIMITS.MAX_MESSAGES_PER_SESSION})`
  )
  return pruned
}

/**
 * Validate and sanitize persisted state.
 * Returns null if state is corrupted beyond recovery.
 */
function validatePersistedState(state: unknown): PersistedChatState | null {
  try {
    if (!state || typeof state !== 'object') {
      debug.warn('[ChatStore] Invalid persisted state: not an object')
      return null
    }
    
    const persisted = state as Partial<PersistedChatState>
    
    // Validate sessions array
    if (!Array.isArray(persisted.sessions)) {
      debug.warn('[ChatStore] Invalid persisted state: sessions is not an array')
      return null
    }
    
    // Filter out invalid sessions
    const validSessions = persisted.sessions.filter((session): session is ChatSession => {
      return (
        session &&
        typeof session === 'object' &&
        typeof session.id === 'string' &&
        session.id.length > 0 &&
        typeof session.title === 'string' &&
        Array.isArray(session.messages) &&
        typeof session.createdAt === 'number' &&
        typeof session.updatedAt === 'number'
      )
    })
    
    if (validSessions.length !== persisted.sessions.length) {
      debug.warn(
        `[ChatStore] Filtered out ${persisted.sessions.length - validSessions.length} invalid session(s)`
      )
    }
    
    // Validate active session ID
    let activeSessionId: string | null = persisted.activeSessionId ?? null
    if (activeSessionId && !validSessions.some(s => s.id === activeSessionId)) {
      debug.warn('[ChatStore] Active session ID not found in sessions, clearing')
      activeSessionId = null
    }
    
    // Validate messages
    const validMessages = Array.isArray(persisted.messages) 
      ? persisted.messages.filter((msg): msg is ChatMessage => {
          return (
            msg &&
            typeof msg === 'object' &&
            typeof msg.id === 'string' &&
            (msg.role === 'user' || msg.role === 'assistant') &&
            typeof msg.content === 'string' &&
            typeof msg.timestamp === 'number'
          )
        })
      : []
    
    return {
      sessions: validSessions,
      activeSessionId,
      messages: validMessages
    }
  } catch (error) {
    console.error('[ChatStore] Error validating persisted state:', error)
    return null
  }
}

// ============================================================================
// Session Utilities
// ============================================================================

function generateSessionTitle(messages: ChatMessage[]): string {
  const firstUserMessage = messages.find((message) => message.role === 'user')
  if (!firstUserMessage) return 'New chat'
  const content = firstUserMessage.content.trim()
  if (content.length <= 50) return content
  return `${content.slice(0, 47)}...`
}

function buildSession(messages: ChatMessage[]): ChatSession {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title: generateSessionTitle(messages),
    messages,
    createdAt: messages[0]?.timestamp ?? now,
    updatedAt: now
  }
}

function updateSessionMessages(session: ChatSession, messages: ChatMessage[]): ChatSession {
  // Enforce message limit
  const limitedMessages = enforceMessageLimit(messages)
  
  return {
    ...session,
    messages: limitedMessages,
    title: generateSessionTitle(limitedMessages),
    updatedAt: Date.now()
  }
}

// ============================================================================
// Store
// ============================================================================

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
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

      sendMessage: async (content: string) => {
        const priorState = get()
        const previousMessages = priorState.messages
        const selectedWorkflowId = priorState.selectedWorkflowId

        const userMessage: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          content,
          timestamp: Date.now()
        }

        // Capture the session ID at send time so the response goes to the
        // correct chat even if the user switches away before it arrives.
        const sendSessionId = priorState.activeSessionId

        const streamingMessageId = crypto.randomUUID()

        set((state) => ({
          messages: [...state.messages, userMessage],
          isLoading: true,
          error: null,
          streamingMessageId,
          streamingContent: '',
          _sendSessionId: sendSessionId
        }))

        try {
          const { streamId } = await window.api.chat.sendStream(content, previousMessages, {
            selectedWorkflowId
          })

          // Store the active stream ID — chunks/done/error handlers will
          // use this to correlate events to the correct request.
          set({ activeStreamId: streamId })
        } catch (error) {
          console.error('Chat sendStream error:', error)
          set((state) => ({
            isLoading: false,
            streamingMessageId: null,
            streamingContent: '',
            activeStreamId: null,
            _sendSessionId: null,
            // Only show error if user is still on the same chat
            error: state.activeSessionId === sendSessionId
              ? 'Something went wrong. Please try again.'
              : state.error
          }))
        }
      },

      clearChat: () => {
        set({
          messages: [],
          error: null,
          activeSessionId: null,
          workflowOptions: [],
          selectedWorkflowId: null,
          workflowSelectionSuggested: false,
          workflowDigest: null,
          selectedWorkflowDetail: null,
          isHistoryOpen: false
        })
        window.api.chat.clear().catch(console.error)
      },

      dismissError: () => {
        set({ error: null })
      },

      setSelectedWorkflowId: (workflowId: string | null) => {
        set({ selectedWorkflowId: workflowId })
      },

      saveCurrentSession: () => {
        const { messages, activeSessionId, sessions } = get()
        if (messages.length === 0) return

        if (activeSessionId) {
          const hasActiveSession = sessions.some((session) => session.id === activeSessionId)
          if (!hasActiveSession) {
            // Session was deleted, create a new one
            const newSession = buildSession(messages)
            set({
              sessions: enforceStorageLimits([newSession, ...sessions]),
              activeSessionId: newSession.id
            })
            return
          }

          set({
            sessions: sessions.map((session) =>
              session.id === activeSessionId
                ? updateSessionMessages(session, messages)
                : session
            )
          })
          return
        }

        const newSession = buildSession(messages)
        set({
          sessions: enforceStorageLimits([newSession, ...sessions]),
          activeSessionId: newSession.id
        })
      },

      loadSession: (sessionId: string) => {
        const { sessions, messages, activeSessionId } = get()
        let nextSessions = sessions

        // Save current session before switching
        if (messages.length > 0) {
          if (activeSessionId) {
            const hasActiveSession = sessions.some((session) => session.id === activeSessionId)
            if (hasActiveSession) {
              nextSessions = sessions.map((session) =>
                session.id === activeSessionId
                  ? updateSessionMessages(session, messages)
                  : session
              )
            } else {
              nextSessions = enforceStorageLimits([buildSession(messages), ...sessions])
            }
          } else {
            nextSessions = enforceStorageLimits([buildSession(messages), ...sessions])
          }
        }

        const targetSession = nextSessions.find((session) => session.id === sessionId)
        if (!targetSession) {
          set({ sessions: nextSessions })
          return
        }

        set({
          sessions: nextSessions,
          messages: targetSession.messages,
          activeSessionId: sessionId,
          isLoading: false,
          isHistoryOpen: false,
          error: null,
          workflowOptions: [],
          selectedWorkflowId: null,
          workflowSelectionSuggested: false,
          workflowDigest: null,
          selectedWorkflowDetail: null
        })
        window.api.chat.clear().catch(console.error)
      },

      deleteSession: (sessionId: string) => {
        const { activeSessionId } = get()
        set((state) => ({
          sessions: state.sessions.filter((session) => session.id !== sessionId),
          ...(activeSessionId === sessionId
            ? {
                messages: [],
                activeSessionId: null,
                error: null,
                workflowOptions: [],
                selectedWorkflowId: null,
                workflowSelectionSuggested: false,
                workflowDigest: null,
                selectedWorkflowDetail: null
              }
            : {})
        }))
      },

      toggleHistory: () => {
        set((state) => ({ isHistoryOpen: !state.isHistoryOpen }))
      },

      setHistoryOpen: (open: boolean) => {
        set({ isHistoryOpen: open })
      },

      newChat: () => {
        const { messages, activeSessionId, sessions } = get()
        let nextSessions = sessions

        // Save current session before creating new one
        if (messages.length > 0) {
          if (activeSessionId) {
            const hasActiveSession = sessions.some((session) => session.id === activeSessionId)
            if (hasActiveSession) {
              nextSessions = sessions.map((session) =>
                session.id === activeSessionId
                  ? updateSessionMessages(session, messages)
                  : session
              )
            } else {
              nextSessions = enforceStorageLimits([buildSession(messages), ...sessions])
            }
          } else {
            nextSessions = enforceStorageLimits([buildSession(messages), ...sessions])
          }
        }

        set({
          sessions: nextSessions,
          messages: [],
          activeSessionId: null,
          isLoading: false,
          error: null,
          isHistoryOpen: false,
          workflowOptions: [],
          selectedWorkflowId: null,
          workflowSelectionSuggested: false,
          workflowDigest: null,
          selectedWorkflowDetail: null
        })

        window.api.chat.clear().catch(console.error)
      },

      // ---------------------------------------------------------------
      // Streaming handlers (called from IPC event listeners)
      // ---------------------------------------------------------------

      _handleStreamChunk: (streamId: string, chunk: string) => {
        const state = get()
        if (state.activeStreamId !== streamId) return

        set({ streamingContent: state.streamingContent + chunk })
      },

      _handleStreamDone: (streamId: string, response: any) => {
        const state = get()
        if (state.activeStreamId !== streamId) return

        if (response.success && response.message) {
          const assistantMessage: ChatMessage = {
            id: response.message.id,
            role: 'assistant',
            content: response.message.content,
            timestamp: response.message.timestamp,
            references: response.message.references
          }

          const sendSessionId = state._sendSessionId

          set((state) => {
            // Check if the user navigated away from the original chat
            const userSwitchedAway = state.activeSessionId !== sendSessionId

            // Reconstruct the message list that was present when the
            // user message was sent. We need the messages minus the
            // user message that was appended, then re-add both.
            // However, the user message is already in state.messages
            // (it was pushed in sendMessage), so we just append the
            // assistant message.
            const originMessages = userSwitchedAway
              ? [
                  // If the user switched away, we can't rely on
                  // state.messages (it belongs to the new chat). Find
                  // the originating session's messages or fall back to
                  // what we can reconstruct.
                  ...(sendSessionId
                    ? (state.sessions.find((s) => s.id === sendSessionId)?.messages ?? [])
                    : []),
                  ...(sendSessionId
                    ? []
                    : state.messages),
                  assistantMessage
                ]
              : [...state.messages, assistantMessage]
            const updatedMessages = enforceMessageLimit(originMessages)

            let nextSessions = state.sessions
            let nextActiveSessionId = state.activeSessionId

            if (sendSessionId) {
              // The message was sent from an existing session
              const hasSession = state.sessions.some(
                (session) => session.id === sendSessionId
              )

              if (hasSession) {
                // Update the originating session in-place
                nextSessions = state.sessions.map((session) =>
                  session.id === sendSessionId
                    ? updateSessionMessages(session, updatedMessages)
                    : session
                )
              } else {
                // Session was deleted while waiting — create a new one
                const newSession = buildSession(updatedMessages)
                nextSessions = enforceStorageLimits([newSession, ...state.sessions])
                if (!userSwitchedAway) {
                  nextActiveSessionId = newSession.id
                }
              }
            } else {
              // The message was sent from a fresh (unsaved) chat
              const newSession = buildSession(updatedMessages)
              nextSessions = enforceStorageLimits([newSession, ...state.sessions])
              if (!userSwitchedAway) {
                nextActiveSessionId = newSession.id
              }
            }

            // Clear streaming fields
            const streamingClear = {
              streamingMessageId: null as string | null,
              streamingContent: '',
              activeStreamId: null as string | null,
              _sendSessionId: null as string | null
            }

            // Only update the visible messages / workflow context if the
            // user is still on the same chat that originated the request.
            if (userSwitchedAway) {
              return {
                isLoading: false,
                sessions: nextSessions,
                ...streamingClear
              }
            }

            return {
              messages: updatedMessages,
              isLoading: false,
              workflowOptions: response.workflowOptions ?? state.workflowOptions,
              selectedWorkflowId: response.selectedWorkflowId ?? state.selectedWorkflowId,
              workflowSelectionSuggested: response.workflowSelectionSuggested ?? false,
              workflowDigest: response.workflowDigest ?? null,
              selectedWorkflowDetail: response.selectedWorkflowDetail ?? null,
              sessions: nextSessions,
              activeSessionId: nextActiveSessionId,
              ...streamingClear
            }
          })
        } else {
          const sendSessionId = state._sendSessionId
          set((state) => ({
            isLoading: false,
            streamingMessageId: null,
            streamingContent: '',
            activeStreamId: null,
            _sendSessionId: null,
            // Only show error if user is still on the same chat
            error: state.activeSessionId === sendSessionId
              ? (response.error || 'Failed to get a response. Please try again.')
              : state.error
          }))
        }
      },

      _handleStreamError: (streamId: string, errorMsg: string) => {
        const state = get()
        if (state.activeStreamId !== streamId) return

        const sendSessionId = state._sendSessionId
        set((state) => ({
          isLoading: false,
          streamingMessageId: null,
          streamingContent: '',
          activeStreamId: null,
          _sendSessionId: null,
          // Only show error if user is still on the same chat
          error: state.activeSessionId === sendSessionId
            ? errorMsg
            : state.error
        }))
      }
    }),
    {
      name: 'nimbus-chat',
      partialize: (state) => ({
        messages: state.messages,
        sessions: state.sessions,
        activeSessionId: state.activeSessionId
      }),
      // Use electron-store instead of localStorage (bypasses 5MB limit)
      storage: createJSONStorage(() => ({
        getItem: async (name: string): Promise<string | null> => {
          try {
            const value = await window.api.chat.getStore(name)
            // Handle both string and object storage
            if (value === null || value === undefined) return null
            if (typeof value === 'string') return value
            return JSON.stringify(value)
          } catch (error) {
            console.error('[ChatStore] Failed to get from store:', error)
            return null
          }
        },
        setItem: async (name: string, value: string) => {
          try {
            // Parse if it's a JSON string, store as object for electron-store efficiency
            let parsed: unknown = value
            try {
              parsed = JSON.parse(value)
            } catch {
              // Not JSON, store as-is
            }
            await window.api.chat.setStore(name, parsed)
          } catch (error) {
            console.error('[ChatStore] Failed to save to store:', error)
          }
        },
        removeItem: async (name: string) => {
          try {
            await window.api.chat.setStore(name, undefined)
          } catch (error) {
            console.error('[ChatStore] Failed to remove from store:', error)
          }
        }
      })),
      onRehydrateStorage: () => (state) => {
        if (!state) {
          debug.warn('[ChatStore] No persisted state found, starting fresh')
          return
        }
        
        // Validate and sanitize the persisted state
        const validated = validatePersistedState(state)
        
        if (!validated) {
          console.error('[ChatStore] Persisted state was corrupted, resetting to defaults')
          // Return defaults - zustand will use the initial state
          return
        }
        
        // Apply validated state
        state.messages = validated.messages
        state.sessions = validated.sessions
        state.activeSessionId = validated.activeSessionId
        
        // Enforce limits on rehydrate
        state.sessions = enforceStorageLimits(state.sessions)
        state.messages = enforceMessageLimit(state.messages)
        
        debug.log(
          `[ChatStore] Rehydrated ${state.sessions.length} session(s), ` +
          `${state.messages.length} message(s) in active chat`
        )
      }
    }
  )
)
