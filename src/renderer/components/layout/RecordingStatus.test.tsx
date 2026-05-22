import { render, screen } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { RecordingStatus } from './RecordingStatus'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'

describe('RecordingStatus', () => {
  beforeEach(() => {
    // Reset workflow store to defaults between tests
    useWorkflowStore.setState({
      activeWorkflow: null,
      recentWorkflows: [],
      isLoading: false,
      error: null,
    })
  })

  it('shows "Ready" when not recording and no active workflow', () => {
    render(<RecordingStatus />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('has correct aria-label when ready', () => {
    render(<RecordingStatus />)
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Recording ready')
  })

  it('shows "Recording" when isRecording is true', () => {
    render(<RecordingStatus isRecording />)
    expect(screen.getByText('Recording')).toBeInTheDocument()
  })

  it('has correct aria-label when recording', () => {
    render(<RecordingStatus isRecording />)
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Recording active')
  })

  it('shows "Paused" when there is an active workflow but not recording', () => {
    useWorkflowStore.setState({
      activeWorkflow: {
        id: 'wf-1',
        name: 'Test Workflow',
        status: 'recording',
        startedAt: Date.now(),
        captureCount: 5,
        analysisCount: 2,
        aiStatus: 'idle',
      },
    })

    render(<RecordingStatus isRecording={false} />)
    expect(screen.getByText('Paused')).toBeInTheDocument()
  })

  it('has correct aria-label when paused', () => {
    useWorkflowStore.setState({
      activeWorkflow: {
        id: 'wf-1',
        name: 'Test Workflow',
        status: 'recording',
        startedAt: Date.now(),
        captureCount: 0,
        analysisCount: 0,
        aiStatus: 'idle',
      },
    })

    render(<RecordingStatus isRecording={false} />)
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Recording paused')
  })

  it('shows AI analyzing text when aiStatus is analyzing', () => {
    useWorkflowStore.setState({
      activeWorkflow: {
        id: 'wf-1',
        name: 'Test Workflow',
        status: 'recording',
        startedAt: Date.now(),
        captureCount: 5,
        analysisCount: 3,
        aiStatus: 'analyzing',
      },
    })

    render(<RecordingStatus isRecording />)
    expect(screen.getByText('AI analyzing...')).toBeInTheDocument()
  })

  it('shows analysis count when active workflow and not analyzing', () => {
    useWorkflowStore.setState({
      activeWorkflow: {
        id: 'wf-1',
        name: 'Test Workflow',
        status: 'recording',
        startedAt: Date.now(),
        captureCount: 10,
        analysisCount: 7,
        aiStatus: 'idle',
      },
    })

    render(<RecordingStatus isRecording />)
    expect(screen.getByText('7 analyses')).toBeInTheDocument()
  })

  it('does not show AI status when no active workflow', () => {
    render(<RecordingStatus />)
    expect(screen.queryByText(/analyses/)).not.toBeInTheDocument()
    expect(screen.queryByText('AI analyzing...')).not.toBeInTheDocument()
  })

  it('applies custom className', () => {
    render(<RecordingStatus className="custom-class" />)
    const statusEl = screen.getByRole('status')
    expect(statusEl.className).toContain('custom-class')
  })
})
