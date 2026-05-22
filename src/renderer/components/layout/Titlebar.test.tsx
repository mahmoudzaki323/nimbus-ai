import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { Titlebar } from './Titlebar'
import { SidebarProvider } from '@/renderer/components/ui/sidebar'

// Mock debug module
vi.mock('@/renderer/lib/debug', () => ({
  debug: { warn: vi.fn(), log: vi.fn(), error: vi.fn() },
}))

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

function renderTitlebar(props: { onOpenCommandPalette?: () => void } = {}) {
  return render(
    <MemoryRouter>
      <SidebarProvider>
        <Titlebar {...props} />
      </SidebarProvider>
    </MemoryRouter>
  )
}

describe('Titlebar', () => {
  beforeEach(() => {
    mockNavigate.mockClear()
  })

  it('renders the titlebar header', () => {
    renderTitlebar()
    const header = screen.getByRole('banner')
    expect(header).toBeInTheDocument()
  })

  it('renders the keyboard shortcut hint', () => {
    renderTitlebar()
    expect(screen.getByText('⌘')).toBeInTheDocument()
  })

  it('renders the settings button with sr-only label', () => {
    renderTitlebar()
    expect(screen.getByText('Settings')).toBeInTheDocument()
  })

  it('calls onOpenCommandPalette when command palette button is clicked', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    renderTitlebar({ onOpenCommandPalette: onOpen })

    // Find the button that has the command key symbol
    const cmdButton = screen.getByText('⌘').closest('button')
    expect(cmdButton).not.toBeNull()
    await user.click(cmdButton!)

    expect(onOpen).toHaveBeenCalled()
  })

  it('navigates to /settings when settings button is clicked', async () => {
    const user = userEvent.setup()
    renderTitlebar()

    // Settings text is in sr-only span inside the button
    const settingsButton = screen.getByText('Settings').closest('button')
    expect(settingsButton).not.toBeNull()
    await user.click(settingsButton!)

    expect(mockNavigate).toHaveBeenCalledWith('/settings')
  })

  it('renders the header element', () => {
    const { container } = renderTitlebar()
    const header = container.querySelector('header')
    expect(header).not.toBeNull()
    expect(header!.className).toContain('h-12')
  })

  it('renders the command palette button with shortcut display', () => {
    renderTitlebar()
    // The command key symbol is visible
    expect(screen.getByText('⌘')).toBeInTheDocument()
  })

  it('does not crash when onOpenCommandPalette is not provided', async () => {
    const user = userEvent.setup()
    renderTitlebar()

    const cmdButton = screen.getByText('⌘').closest('button')
    // Should not throw when clicking without handler
    await user.click(cmdButton!)
  })
})
