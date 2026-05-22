import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { ChatMessage } from './ChatMessage'
import type { ChatMessage as ChatMessageType } from '@/renderer/stores/chat-store'

// Mock ChatReferenceCard since it uses react-router
vi.mock('./ChatReferenceCard', () => ({
  ChatReferenceCard: ({ reference }: { reference: { name: string } }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'reference-card' }, reference.name)
  },
}))

function createMessage(overrides: Partial<ChatMessageType> = {}): ChatMessageType {
  return {
    id: 'msg-1',
    role: 'user',
    content: 'Hello world',
    timestamp: Date.now(),
    ...overrides,
  }
}

describe('ChatMessage', () => {
  it('renders user message content', () => {
    render(<ChatMessage message={createMessage({ role: 'user', content: 'Test message' })} />)
    expect(screen.getByText('Test message')).toBeInTheDocument()
  })

  it('renders assistant message content', () => {
    render(<ChatMessage message={createMessage({ role: 'assistant', content: 'AI response' })} />)
    expect(screen.getByText('AI response')).toBeInTheDocument()
  })

  it('shows avatar for assistant messages', () => {
    render(<ChatMessage message={createMessage({ role: 'assistant', content: 'Hi' })} />)
    expect(screen.getByText('N')).toBeInTheDocument()
  })

  it('does not show avatar for user messages', () => {
    render(<ChatMessage message={createMessage({ role: 'user', content: 'Hi' })} />)
    expect(screen.queryByText('N')).not.toBeInTheDocument()
  })

  it('renders bold text formatting', () => {
    render(<ChatMessage message={createMessage({ role: 'assistant', content: '**bold text**' })} />)
    const boldEl = screen.getByText('bold text')
    expect(boldEl.className).toContain('font-semibold')
  })

  it('renders italic text formatting', () => {
    render(<ChatMessage message={createMessage({ role: 'assistant', content: '*italic text*' })} />)
    const italicEl = screen.getByText('italic text')
    expect(italicEl.className).toContain('italic')
  })

  it('renders inline code formatting', () => {
    render(<ChatMessage message={createMessage({ role: 'assistant', content: '`code here`' })} />)
    const codeEl = screen.getByText('code here')
    expect(codeEl.tagName).toBe('CODE')
  })

  it('renders list items', () => {
    render(
      <ChatMessage
        message={createMessage({
          role: 'assistant',
          content: '- Item one\n- Item two\n- Item three',
        })}
      />
    )
    expect(screen.getByText('Item one')).toBeInTheDocument()
    expect(screen.getByText('Item two')).toBeInTheDocument()
    expect(screen.getByText('Item three')).toBeInTheDocument()
  })

  it('renders reference cards for assistant messages', () => {
    render(
      <ChatMessage
        message={createMessage({
          role: 'assistant',
          content: 'Check this out',
          references: [
            { type: 'task', id: 'task-1', name: 'My Task', description: 'desc' },
            { type: 'platform', id: 'plat-1', name: 'Chrome', description: 'browser' },
          ],
        })}
      />
    )
    const refs = screen.getAllByTestId('reference-card')
    expect(refs).toHaveLength(2)
    expect(screen.getByText('My Task')).toBeInTheDocument()
    expect(screen.getByText('Chrome')).toBeInTheDocument()
  })

  it('does not render reference cards for user messages', () => {
    render(
      <ChatMessage
        message={createMessage({
          role: 'user',
          content: 'Hello',
          references: [
            { type: 'task', id: 'task-1', name: 'My Task', description: 'desc' },
          ],
        })}
      />
    )
    expect(screen.queryByTestId('reference-card')).not.toBeInTheDocument()
  })

  it('does not render reference section when no references', () => {
    render(
      <ChatMessage
        message={createMessage({
          role: 'assistant',
          content: 'No refs',
          references: [],
        })}
      />
    )
    expect(screen.queryByTestId('reference-card')).not.toBeInTheDocument()
  })

  it('renders section title for standalone bold lines', () => {
    render(
      <ChatMessage
        message={createMessage({
          role: 'assistant',
          content: '**Overview**\n\nSome text here',
        })}
      />
    )
    const title = screen.getByText('Overview')
    expect(title.className).toContain('font-semibold')
    expect(title.className).toContain('uppercase')
  })

  it('renders multi-paragraph content', () => {
    render(
      <ChatMessage
        message={createMessage({
          role: 'assistant',
          content: 'First paragraph\n\nSecond paragraph',
        })}
      />
    )
    expect(screen.getByText('First paragraph')).toBeInTheDocument()
    expect(screen.getByText('Second paragraph')).toBeInTheDocument()
  })
})
