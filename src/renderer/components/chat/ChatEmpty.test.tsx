import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect } from 'vitest'
import { ChatEmpty } from './ChatEmpty'

describe('ChatEmpty', () => {
  it('renders heading', () => {
    render(<ChatEmpty />)
    expect(screen.getByText('Ask about your workflows')).toBeInTheDocument()
  })

  it('renders description text', () => {
    render(<ChatEmpty />)
    expect(
      screen.getByText(/ask me anything about your recorded workflows/i)
    ).toBeInTheDocument()
  })

  it('renders suggested prompt label', () => {
    render(<ChatEmpty />)
    expect(screen.getByText('Suggested prompt')).toBeInTheDocument()
  })

  it('renders the suggested prompt button', () => {
    render(<ChatEmpty />)
    expect(
      screen.getByRole('button', { name: /tell me about my workflows/i })
    ).toBeInTheDocument()
  })

  it('calls onSuggestedPrompt with the prompt text when button is clicked', async () => {
    const user = userEvent.setup()
    const onPrompt = vi.fn()
    render(<ChatEmpty onSuggestedPrompt={onPrompt} />)

    await user.click(screen.getByRole('button', { name: /tell me about my workflows/i }))
    expect(onPrompt).toHaveBeenCalledWith('tell me about my workflows')
  })

  it('does not crash when no onSuggestedPrompt handler provided', async () => {
    const user = userEvent.setup()
    render(<ChatEmpty />)

    // Should not throw when clicking without handler
    await user.click(screen.getByRole('button', { name: /tell me about my workflows/i }))
  })

  it('renders the NimbusLogo', () => {
    render(<ChatEmpty />)
    expect(screen.getByTestId('nimbus-logo')).toBeInTheDocument()
  })
})
