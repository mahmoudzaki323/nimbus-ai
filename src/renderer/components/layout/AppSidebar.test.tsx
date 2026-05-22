import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { AppSidebar } from './AppSidebar'
import { SidebarProvider } from '@/renderer/components/ui/sidebar'
import { useQuestionsStore } from '@/renderer/stores/questions-store'

// Mock NimbusWordmark separately since the test-setup only mocks NimbusLogo/NimbusLogoMark
vi.mock('@/renderer/components/brand/NimbusLogo', () => ({
  NimbusLogo: ({ size, className }: { size?: number; className?: string }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'nimbus-logo', className, style: { width: size, height: size } })
  },
  NimbusLogoMark: ({ size, className }: { size?: number; className?: string }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'nimbus-logo-mark', className, style: { width: size, height: size } })
  },
  NimbusWordmark: ({ height, className }: { height?: number; className?: string }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'nimbus-wordmark', className, style: { height } })
  },
}))

// Mock RecordingStatus and SyncStatusIndicator to isolate AppSidebar tests
vi.mock('./RecordingStatus', () => ({
  RecordingStatus: ({ isRecording }: { isRecording?: boolean }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'recording-status' }, isRecording ? 'Recording' : 'Ready')
  },
}))

vi.mock('./SyncStatusIndicator', () => ({
  SyncStatusIndicator: () => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'sync-status' }, 'Sync')
  },
}))

// Mock useAnalytics
vi.mock('@/renderer/hooks/useAnalytics', () => ({
  useAnalytics: () => ({ track: vi.fn() }),
}))

// Mock debug module
vi.mock('@/renderer/lib/debug', () => ({
  debug: { warn: vi.fn(), log: vi.fn(), error: vi.fn() },
}))

function renderSidebar(
  props: {
    isRecording?: boolean
    initialRoute?: string
    updaterState?: Parameters<typeof AppSidebar>[0]['updaterState']
    onDownloadUpdate?: Parameters<typeof AppSidebar>[0]['onDownloadUpdate']
    onInstallUpdate?: Parameters<typeof AppSidebar>[0]['onInstallUpdate']
  } = {}
) {
  return render(
    <MemoryRouter initialEntries={[props.initialRoute || '/']}>
      <SidebarProvider>
        <AppSidebar
          isRecording={props.isRecording}
          updaterState={props.updaterState}
          onDownloadUpdate={props.onDownloadUpdate}
          onInstallUpdate={props.onInstallUpdate}
        />
      </SidebarProvider>
    </MemoryRouter>
  )
}

describe('AppSidebar', () => {
  beforeEach(() => {
    useQuestionsStore.setState({
      pendingQuestions: [],
      pendingCount: 0,
      activeQuestion: null,
      isPanelVisible: false,
      stats: null,
      isLoading: false,
      error: null,
    })
  })

  it('renders the Nimbus wordmark', () => {
    renderSidebar()
    expect(screen.getByTestId('nimbus-wordmark')).toBeInTheDocument()
  })

  it('renders all navigation items', () => {
    renderSidebar()
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.getByText('Library')).toBeInTheDocument()
    expect(screen.getByText('Chat')).toBeInTheDocument()
    expect(screen.getByText('Questions')).toBeInTheDocument()
  })

  it('renders the Settings link in footer', () => {
    renderSidebar()
    expect(screen.getByText('Settings')).toBeInTheDocument()
  })

  it('renders recording status component', () => {
    renderSidebar({ isRecording: true })
    expect(screen.getByTestId('recording-status')).toBeInTheDocument()
    expect(screen.getByText('Recording')).toBeInTheDocument()
  })

  it('renders sync status indicator', () => {
    renderSidebar()
    expect(screen.getByTestId('sync-status')).toBeInTheDocument()
  })

  it('passes isRecording to RecordingStatus', () => {
    renderSidebar({ isRecording: false })
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('shows question badge count when there are pending questions', () => {
    useQuestionsStore.setState({
      pendingCount: 3,
      pendingQuestions: [
        {
          id: 'q-1',
          user_id: 'u-1',
          workflow_id: 'wf-1',
          question_text: 'Q1',
          status: 'pending',
          created_at: Date.now(),
          expires_at: Date.now() + 86400000,
        },
        {
          id: 'q-2',
          user_id: 'u-1',
          workflow_id: 'wf-1',
          question_text: 'Q2',
          status: 'pending',
          created_at: Date.now(),
          expires_at: Date.now() + 86400000,
        },
        {
          id: 'q-3',
          user_id: 'u-1',
          workflow_id: 'wf-1',
          question_text: 'Q3',
          status: 'pending',
          created_at: Date.now(),
          expires_at: Date.now() + 86400000,
        },
      ],
    })

    renderSidebar()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('does not show question badge when count is 0', () => {
    useQuestionsStore.setState({ pendingCount: 0, pendingQuestions: [] })
    renderSidebar()
    // Should not display any badge number
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('navigation links have correct href paths', () => {
    renderSidebar()
    // Check that links point to the right routes
    const dashboardLink = screen.getByText('Dashboard').closest('a')
    expect(dashboardLink).toHaveAttribute('href', '/')

    const workflowsLink = screen.getByText('Library').closest('a')
    expect(workflowsLink).toHaveAttribute('href', '/tasks')

    const chatLink = screen.getByText('Chat').closest('a')
    expect(chatLink).toHaveAttribute('href', '/chat')

    const questionsLink = screen.getByText('Questions').closest('a')
    expect(questionsLink).toHaveAttribute('href', '/questions')

    const settingsLink = screen.getByText('Settings').closest('a')
    expect(settingsLink).toHaveAttribute('href', '/settings')
  })

  it('does not show update action when there is no available update', () => {
    renderSidebar()
    expect(screen.queryByText(/update/i)).not.toBeInTheDocument()
  })

  it('shows update action and triggers download callback when update is available', () => {
    const onDownloadUpdate = vi.fn()
    renderSidebar({
      updaterState: {
        status: 'available',
        version: '1.2.3',
      },
      onDownloadUpdate,
    })

    const updateButton = screen.getByRole('button', { name: /update v1\.2\.3/i })
    expect(updateButton).toBeInTheDocument()

    fireEvent.click(updateButton)
    expect(onDownloadUpdate).toHaveBeenCalledTimes(1)
  })

  it('shows disabled downloading state with progress label', () => {
    renderSidebar({
      updaterState: {
        status: 'downloading',
        version: '1.2.3',
        progressPercent: 47,
      },
    })

    const downloadButton = screen.getByRole('button', { name: /downloading 47%/i })
    expect(downloadButton).toBeDisabled()
  })

  it('shows install action when update is downloaded and triggers install callback', () => {
    const onInstallUpdate = vi.fn()
    renderSidebar({
      updaterState: {
        status: 'downloaded',
        version: '1.2.3',
        progressPercent: 100,
      },
      onInstallUpdate,
    })

    const installButton = screen.getByRole('button', { name: /install v1\.2\.3/i })
    expect(installButton).toBeInTheDocument()

    fireEvent.click(installButton)
    expect(onInstallUpdate).toHaveBeenCalledTimes(1)
  })
})
