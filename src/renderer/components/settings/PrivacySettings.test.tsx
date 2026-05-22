import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { PrivacySettings } from './PrivacySettings'
import { useSettingsStore } from '@/renderer/stores/settings-store'

// Mock child components to isolate PrivacySettings tests
vi.mock('./BlockedAppsList', () => ({
  BlockedAppsList: () => <div data-testid="blocked-apps-list">BlockedAppsList</div>,
}))
vi.mock('./BlockedUrlsList', () => ({
  BlockedUrlsList: () => <div data-testid="blocked-urls-list">BlockedUrlsList</div>,
}))

describe('PrivacySettings', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      retentionDays: 90,
      errorReportingEnabled: true,
      analyticsEnabled: false,
    })
  })

  it('renders data retention section', () => {
    render(<PrivacySettings />)
    expect(screen.getByText('Data Retention')).toBeInTheDocument()
  })

  it('renders BlockedAppsList component', () => {
    render(<PrivacySettings />)
    expect(screen.getByTestId('blocked-apps-list')).toBeInTheDocument()
  })

  it('renders BlockedUrlsList component', () => {
    render(<PrivacySettings />)
    expect(screen.getByTestId('blocked-urls-list')).toBeInTheDocument()
  })

  it('renders diagnostics section', () => {
    render(<PrivacySettings />)
    expect(screen.getByText('Diagnostics')).toBeInTheDocument()
  })

  it('renders error reporting toggle', () => {
    render(<PrivacySettings />)
    expect(screen.getByText('Send anonymous crash reports')).toBeInTheDocument()
  })

  it('toggles error reporting', async () => {
    const user = userEvent.setup()
    render(<PrivacySettings />)

    const toggle = screen.getByRole('switch', { name: /crash reports/i })
    expect(toggle).toBeChecked()

    await user.click(toggle)
    expect(useSettingsStore.getState().errorReportingEnabled).toBe(false)
  })

  it('renders analytics toggle', () => {
    render(<PrivacySettings />)
    expect(
      screen.getByText('Help improve Nimbus by sharing anonymous usage data')
    ).toBeInTheDocument()
  })

  it('toggles analytics', async () => {
    const user = userEvent.setup()
    render(<PrivacySettings />)

    const toggle = screen.getByRole('switch', { name: /usage data/i })
    expect(toggle).not.toBeChecked()

    await user.click(toggle)
    expect(useSettingsStore.getState().analyticsEnabled).toBe(true)
  })
})
