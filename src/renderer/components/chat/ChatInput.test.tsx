import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { ChatInput } from './ChatInput'

describe('ChatInput', () => {
  let onSend: ReturnType<typeof vi.fn>

  beforeEach(() => {
    onSend = vi.fn()
  })

  it('renders the textarea with placeholder', () => {
    render(<ChatInput onSend={onSend} isLoading={false} />)
    expect(screen.getByPlaceholderText('Ask about your workflows...')).toBeInTheDocument()
  })

  it('renders the send button', () => {
    render(<ChatInput onSend={onSend} isLoading={false} />)
    expect(screen.getByRole('button')).toBeInTheDocument()
  })

  it('send button is disabled when textarea is empty', () => {
    render(<ChatInput onSend={onSend} isLoading={false} />)
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('send button is enabled when textarea has text', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={false} />)

    await user.type(screen.getByPlaceholderText('Ask about your workflows...'), 'Hello')
    expect(screen.getByRole('button')).toBeEnabled()
  })

  it('calls onSend with trimmed message when button is clicked', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={false} />)

    await user.type(screen.getByPlaceholderText('Ask about your workflows...'), '  Hello world  ')
    await user.click(screen.getByRole('button'))

    expect(onSend).toHaveBeenCalledWith('Hello world')
  })

  it('clears textarea after sending', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={false} />)

    const textarea = screen.getByPlaceholderText('Ask about your workflows...')
    await user.type(textarea, 'Hello world')
    await user.click(screen.getByRole('button'))

    expect(textarea).toHaveValue('')
  })

  it('sends message on Enter key', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={false} />)

    const textarea = screen.getByPlaceholderText('Ask about your workflows...')
    await user.type(textarea, 'Hello world{Enter}')

    expect(onSend).toHaveBeenCalledWith('Hello world')
  })

  it('does not send on Shift+Enter (allows newline)', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={false} />)

    const textarea = screen.getByPlaceholderText('Ask about your workflows...')
    await user.type(textarea, 'Hello{Shift>}{Enter}{/Shift}')

    expect(onSend).not.toHaveBeenCalled()
  })

  it('does not send empty or whitespace-only messages', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={false} />)

    const textarea = screen.getByPlaceholderText('Ask about your workflows...')
    await user.type(textarea, '   {Enter}')

    expect(onSend).not.toHaveBeenCalled()
  })

  it('disables textarea when isLoading is true', () => {
    render(<ChatInput onSend={onSend} isLoading={true} />)
    expect(screen.getByPlaceholderText('Ask about your workflows...')).toBeDisabled()
  })

  it('disables send button when isLoading is true', async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} isLoading={true} />)

    // Even with text, button should be disabled during loading
    // We can't type when disabled, so we test the button is disabled
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('does not call onSend when isLoading is true', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ChatInput onSend={onSend} isLoading={false} />)

    const textarea = screen.getByPlaceholderText('Ask about your workflows...')
    await user.type(textarea, 'Hello')

    // Switch to loading state
    rerender(<ChatInput onSend={onSend} isLoading={true} />)

    // Try to click send
    await user.click(screen.getByRole('button'))
    expect(onSend).not.toHaveBeenCalled()
  })
})
