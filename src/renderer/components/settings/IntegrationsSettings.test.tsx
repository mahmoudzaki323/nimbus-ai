import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { IntegrationsSettings } from './IntegrationsSettings'

// Mock ApiKeyDisplay to isolate IntegrationsSettings tests
vi.mock('./ApiKeyDisplay', () => ({
  ApiKeyDisplay: () => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'api-key-display' }, 'API Key Display')
  },
}))

describe('IntegrationsSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the MCP title', () => {
    render(<IntegrationsSettings />)
    expect(screen.getByText('Model Context Protocol (MCP)')).toBeInTheDocument()
  })

  it('renders the MCP description', () => {
    render(<IntegrationsSettings />)
    expect(
      screen.getByText(/Connect AI agents to your Nimbus workflow memory/)
    ).toBeInTheDocument()
  })

  it('renders the Setup Guide button', () => {
    render(<IntegrationsSettings />)
    expect(screen.getByText('Setup Guide')).toBeInTheDocument()
  })

  it('renders the Available Tools button', () => {
    render(<IntegrationsSettings />)
    expect(screen.getByText('Available Tools')).toBeInTheDocument()
  })

  it('opens setup guide link when clicked', async () => {
    const user = userEvent.setup()
    render(<IntegrationsSettings />)

    await user.click(screen.getByText('Setup Guide'))
    expect(window.api.shell.openExternal).toHaveBeenCalledWith(
      'https://nimbusai.cloud/docs/mcp-setup'
    )
  })

  it('opens available tools link when clicked', async () => {
    const user = userEvent.setup()
    render(<IntegrationsSettings />)

    await user.click(screen.getByText('Available Tools'))
    expect(window.api.shell.openExternal).toHaveBeenCalledWith(
      'https://nimbusai.cloud/docs/mcp-tools'
    )
  })

  it('renders the ApiKeyDisplay component', () => {
    render(<IntegrationsSettings />)
    expect(screen.getByTestId('api-key-display')).toBeInTheDocument()
  })
})
