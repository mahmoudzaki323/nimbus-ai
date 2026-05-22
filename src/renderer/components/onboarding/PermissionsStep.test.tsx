import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import { PermissionsStep } from './PermissionsStep'

describe('PermissionsStep', () => {
  beforeEach(() => {
    useOnboardingStore.getState().resetOnboarding()
    vi.clearAllMocks()
  })

  it('updates accessibility card when polling detects granted permission', async () => {
    const checkMock = window.api.permissions.check as unknown as ReturnType<typeof vi.fn>
    checkMock
      .mockResolvedValueOnce({ screenRecording: 'granted', accessibility: 'denied' })
      .mockResolvedValue({ screenRecording: 'granted', accessibility: 'granted' })

    render(
      <PermissionsStep onNext={vi.fn()} onBack={vi.fn()} onComplete={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /open settings/i })).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /open settings/i })).not.toBeInTheDocument()
    }, { timeout: 3500 })

    expect(checkMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('re-checks permissions when app window regains focus', async () => {
    const checkMock = window.api.permissions.check as unknown as ReturnType<typeof vi.fn>
    checkMock.mockResolvedValue({ screenRecording: 'granted', accessibility: 'denied' })

    render(
      <PermissionsStep onNext={vi.fn()} onBack={vi.fn()} onComplete={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /open settings/i })).toBeInTheDocument()
    })

    checkMock.mockResolvedValue({ screenRecording: 'granted', accessibility: 'granted' })
    fireEvent(window, new Event('focus'))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /open settings/i })).not.toBeInTheDocument()
    })
  })

  it('relaunches once after permissions transition from missing to fully granted', async () => {
    const checkMock = window.api.permissions.check as unknown as ReturnType<typeof vi.fn>
    const relaunchMock = window.api.permissions.finalizeAndRelaunch as unknown as ReturnType<typeof vi.fn>

    checkMock.mockResolvedValue({ screenRecording: 'granted', accessibility: 'denied' })

    render(
      <PermissionsStep onNext={vi.fn()} onBack={vi.fn()} onComplete={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /open settings/i })).toBeInTheDocument()
    })

    checkMock.mockResolvedValue({ screenRecording: 'granted', accessibility: 'granted' })
    fireEvent(window, new Event('focus'))

    await waitFor(() => {
      expect(relaunchMock).toHaveBeenCalledTimes(1)
    })
  })

  it('does not relaunch when permissions are already fully granted on first check', async () => {
    const checkMock = window.api.permissions.check as unknown as ReturnType<typeof vi.fn>
    const relaunchMock = window.api.permissions.finalizeAndRelaunch as unknown as ReturnType<typeof vi.fn>

    checkMock.mockResolvedValue({ screenRecording: 'granted', accessibility: 'granted' })

    render(
      <PermissionsStep onNext={vi.fn()} onBack={vi.fn()} onComplete={vi.fn()} />
    )

    await waitFor(() => {
      expect(checkMock).toHaveBeenCalled()
    })

    expect(relaunchMock).not.toHaveBeenCalled()
  })

  it('ignores stale permission check responses that resolve out of order', async () => {
    const checkMock = window.api.permissions.check as unknown as ReturnType<typeof vi.fn>

    let resolveFirst!: (value: { screenRecording: 'granted' | 'denied' | 'not-determined'; accessibility: 'granted' | 'denied' | 'not-determined' }) => void
    let resolveSecond!: (value: { screenRecording: 'granted' | 'denied' | 'not-determined'; accessibility: 'granted' | 'denied' | 'not-determined' }) => void

    const firstRequest = new Promise<{ screenRecording: 'granted' | 'denied' | 'not-determined'; accessibility: 'granted' | 'denied' | 'not-determined' }>((resolve) => {
      resolveFirst = resolve
    })
    const secondRequest = new Promise<{ screenRecording: 'granted' | 'denied' | 'not-determined'; accessibility: 'granted' | 'denied' | 'not-determined' }>((resolve) => {
      resolveSecond = resolve
    })

    checkMock
      .mockReturnValueOnce(firstRequest)
      .mockReturnValueOnce(secondRequest)
      .mockResolvedValue({ screenRecording: 'granted', accessibility: 'granted' })

    render(
      <PermissionsStep onNext={vi.fn()} onBack={vi.fn()} onComplete={vi.fn()} />
    )

    fireEvent(window, new Event('focus'))

    resolveSecond({ screenRecording: 'granted', accessibility: 'granted' })

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /open settings/i })).not.toBeInTheDocument()
    })

    // Older response resolves later with denied status, but should be ignored.
    resolveFirst({ screenRecording: 'granted', accessibility: 'denied' })

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /open settings/i })).not.toBeInTheDocument()
    })
  })
})
