import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { CaptureSettings } from './CaptureSettings'
import { useSettingsStore } from '@/renderer/stores/settings-store'

describe('CaptureSettings', () => {
  beforeEach(() => {
    // Reset store to defaults
    useSettingsStore.setState({
      captureFrequency: 5,
      captureOnClick: true,
      captureOnKeypress: true,
      captureOnAppSwitch: true,
      selectedScreen: null,
    })

    // Reset mock to return no screens (single display)
    ;(window.api.screens.getAll as ReturnType<typeof vi.fn>).mockResolvedValue([])
  })

  it('renders capture frequency section', () => {
    render(<CaptureSettings />)
    expect(screen.getByText('Capture Frequency')).toBeInTheDocument()
  })

  it('displays current capture frequency value', () => {
    useSettingsStore.setState({ captureFrequency: 5 })
    render(<CaptureSettings />)
    expect(screen.getByText('5 seconds')).toBeInTheDocument()
  })

  it('shows singular "second" when frequency is 1', () => {
    useSettingsStore.setState({ captureFrequency: 1 })
    render(<CaptureSettings />)
    expect(screen.getByText('1 second')).toBeInTheDocument()
  })

  it('renders capture triggers section', () => {
    render(<CaptureSettings />)
    expect(screen.getByText('Capture Triggers')).toBeInTheDocument()
  })

  it('renders all three toggle switches', () => {
    render(<CaptureSettings />)
    expect(screen.getByText('Capture on click')).toBeInTheDocument()
    expect(screen.getByText('Capture on keypress')).toBeInTheDocument()
    expect(screen.getByText('Capture on app switch')).toBeInTheDocument()
  })

  it('toggles capture on click', async () => {
    const user = userEvent.setup()
    render(<CaptureSettings />)

    const clickSwitch = screen.getByRole('switch', { name: /capture on click/i })
    expect(clickSwitch).toBeChecked()

    await user.click(clickSwitch)
    expect(useSettingsStore.getState().captureOnClick).toBe(false)
  })

  it('toggles capture on keypress', async () => {
    const user = userEvent.setup()
    render(<CaptureSettings />)

    const keypressSwitch = screen.getByRole('switch', { name: /capture on keypress/i })
    expect(keypressSwitch).toBeChecked()

    await user.click(keypressSwitch)
    expect(useSettingsStore.getState().captureOnKeypress).toBe(false)
  })

  it('toggles capture on app switch', async () => {
    const user = userEvent.setup()
    render(<CaptureSettings />)

    const appSwitchSwitch = screen.getByRole('switch', { name: /capture on app switch/i })
    expect(appSwitchSwitch).toBeChecked()

    await user.click(appSwitchSwitch)
    expect(useSettingsStore.getState().captureOnAppSwitch).toBe(false)
  })

  it('does not show screen selection when only one display', () => {
    render(<CaptureSettings />)
    expect(screen.queryByText('Screen Selection')).not.toBeInTheDocument()
  })

  it('shows screen selection when multiple displays detected', async () => {
    ;(window.api.screens.getAll as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: '1', name: 'Built-in Display', width: 2560, height: 1600, primary: true },
      { id: '2', name: 'External Monitor', width: 1920, height: 1080, primary: false },
    ])

    render(<CaptureSettings />)

    await waitFor(() => {
      expect(screen.getByText('Screen Selection')).toBeInTheDocument()
    })
  })

  it('subscribes to screen changes on mount', () => {
    render(<CaptureSettings />)
    expect(window.api.screens.onChanged).toHaveBeenCalled()
  })
})
