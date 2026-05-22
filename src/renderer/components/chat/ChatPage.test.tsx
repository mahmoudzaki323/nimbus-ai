import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatPage } from './ChatPage'

const mockUseChatStore = vi.fn()

vi.mock('@/renderer/stores/chat-store', () => ({
  useChatStore: () => mockUseChatStore(),
}))

vi.mock('./ChatMessageList', () => ({
  ChatMessageList: () => <div data-testid="chat-message-list" />,
}))

vi.mock('./ChatInput', () => ({
  ChatInput: () => <div data-testid="chat-input" />,
}))

vi.mock('./ChatEmpty', () => ({
  ChatEmpty: () => <div data-testid="chat-empty" />,
}))

vi.mock('./ChatHistoryPanel', () => ({
  ChatHistoryPanel: () => <div data-testid="chat-history-panel" />,
}))

describe('ChatPage', () => {
  beforeEach(() => {
    mockUseChatStore.mockReturnValue({
      messages: [{ id: 'm1', role: 'user', content: 'hello', timestamp: Date.now() }],
      isLoading: false,
      error: null,
      sendMessage: vi.fn(),
      newChat: vi.fn(),
      dismissError: vi.fn(),
      toggleHistory: vi.fn(),
    })
  })

  it('uses plus icon for the New chat button', () => {
    const { container } = render(<ChatPage />)

    expect(screen.getByRole('button', { name: /new chat/i })).toBeInTheDocument()
    expect(container.querySelector('svg.lucide-plus')).not.toBeNull()
    expect(container.querySelector('svg.lucide-rotate-ccw')).toBeNull()
  })
})
