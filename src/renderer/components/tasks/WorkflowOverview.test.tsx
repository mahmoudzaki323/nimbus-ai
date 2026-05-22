import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowSummary } from '@/shared/types'
import { WorkflowOverview } from './WorkflowOverview'

const mockUseWorkflowDetailStore = vi.fn()

vi.mock('@/renderer/stores/workflow-detail-store', () => ({
  useWorkflowDetailStore: () => mockUseWorkflowDetailStore(),
}))

const now = Date.now()

const baseSession: WorkflowSummary = {
  id: 'wf-1',
  name: 'Workflow coding',
  status: 'completed',
  startedAt: now - 60_000,
  endedAt: now - 10_000,
  captureCount: 22,
  analysisCount: 4,
  aiSummary: null,
}

function setupStore(overrides?: Record<string, unknown>) {
  const fetchWorkflowDetail = vi.fn().mockResolvedValue(undefined)
  mockUseWorkflowDetailStore.mockReturnValue({
    tasks: [],
    platforms: [],
    analyses: [],
    questions: [],
    workflow: {
      id: 'wf-1',
      name: 'Workflow coding',
      status: 'completed',
      started_at: now - 60_000,
      ended_at: now - 10_000,
      capture_count: 22,
      analysis_count: 4,
      ai_summary: null,
    },
    isLoading: false,
    error: null,
    fetchWorkflowDetail,
    ...overrides,
  })
  return { fetchWorkflowDetail }
}

describe('WorkflowOverview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('shows processing state instead of empty state while workflow intelligence is pending', () => {
    setupStore({
      workflow: {
        id: 'wf-1',
        name: 'Workflow coding',
        status: 'processing',
        started_at: now - 60_000,
        ended_at: now - 10_000,
        capture_count: 22,
        analysis_count: 4,
        ai_summary: null,
      },
      analyses: [
        {
          id: 'a1',
          workflow_id: 'wf-1',
          capture_id: 'c1',
          position: 1,
          raw_response: '',
          understanding: 'test',
          confidence: 0.9,
          understanding_changed: 1,
          input_context: '{}',
          latency_ms: 120,
          tokens_used: '{}',
          sync_status: 'synced',
          created_at: now - 20_000,
        },
      ],
    })

    render(<WorkflowOverview workflowId="wf-1" session={baseSession} />)

    expect(screen.getByText('Nimbus is organizing this workflow')).toBeInTheDocument()
    expect(
      screen.queryByText('No tasks were identified for this workflow.')
    ).not.toBeInTheDocument()
  })

  it('keeps processing state visible while workflow is still processing even if tasks already exist', () => {
    setupStore({
      workflow: {
        id: 'wf-1',
        name: 'Workflow coding',
        status: 'processing',
        started_at: now - 60_000,
        ended_at: now - 10_000,
        capture_count: 22,
        analysis_count: 4,
        ai_summary: null,
      },
      tasks: [
        {
          id: 't1',
          name: 'Task 1',
          description: 'Task description',
          confidence: 0.95,
          occurrenceCount: 1,
          userVerified: false,
          context: null,
          steps: [],
          platforms: [],
        },
      ],
      analyses: [
        {
          id: 'a1',
          workflow_id: 'wf-1',
          capture_id: 'c1',
          position: 1,
          raw_response: '',
          understanding: 'test',
          confidence: 0.9,
          understanding_changed: 1,
          input_context: '{}',
          latency_ms: 120,
          tokens_used: '{}',
          sync_status: 'synced',
          created_at: now - 20_000,
        },
      ],
    })

    render(<WorkflowOverview workflowId="wf-1" session={baseSession} />)

    expect(screen.getByText('Nimbus is organizing this workflow')).toBeInTheDocument()
    expect(screen.queryByText('No tasks were identified for this workflow.')).not.toBeInTheDocument()
  })

  it('shows final empty state when workflow is completed with no tasks identified', () => {
    setupStore({
      workflow: {
        id: 'wf-1',
        name: 'Workflow coding',
        status: 'completed',
        started_at: now - 60_000,
        ended_at: now - 10_000,
        capture_count: 22,
        analysis_count: 4,
        ai_summary: null,
      },
      analyses: [
        {
          id: 'a1',
          workflow_id: 'wf-1',
          capture_id: 'c1',
          position: 1,
          raw_response: '',
          understanding: 'test',
          confidence: 0.9,
          understanding_changed: 1,
          input_context: '{}',
          latency_ms: 120,
          tokens_used: '{}',
          sync_status: 'synced',
          created_at: now - 20_000,
        },
      ],
    })

    render(<WorkflowOverview workflowId="wf-1" session={baseSession} />)

    expect(screen.getByText('No tasks were identified for this workflow.')).toBeInTheDocument()
    expect(screen.queryByText('Nimbus is organizing this workflow')).not.toBeInTheDocument()
  })

  it('shows a long-processing hint when generation takes longer than expected', () => {
    vi.spyOn(Date, 'now').mockReturnValue(now + 180_000)

    setupStore({
      workflow: {
        id: 'wf-1',
        name: 'Workflow coding',
        status: 'processing',
        started_at: now - 240_000,
        ended_at: now - 180_000,
        capture_count: 22,
        analysis_count: 4,
        ai_summary: null,
      },
      analyses: [
        {
          id: 'a1',
          workflow_id: 'wf-1',
          capture_id: 'c1',
          position: 1,
          raw_response: '',
          understanding: 'test',
          confidence: 0.9,
          understanding_changed: 1,
          input_context: '{}',
          latency_ms: 120,
          tokens_used: '{}',
          sync_status: 'synced',
          created_at: now - 20_000,
        },
      ],
    })

    render(<WorkflowOverview workflowId="wf-1" session={baseSession} />)

    expect(
      screen.getByText('This is taking longer than expected, but analysis is still running in the background.')
    ).toBeInTheDocument()
  })

  it('polls workflow detail while intelligence is pending', async () => {
    vi.useFakeTimers()
    const { fetchWorkflowDetail } = setupStore({
      workflow: {
        id: 'wf-1',
        name: 'Workflow coding',
        status: 'processing',
        started_at: now - 60_000,
        ended_at: now - 10_000,
        capture_count: 22,
        analysis_count: 4,
        ai_summary: null,
      },
      analyses: [
        {
          id: 'a1',
          workflow_id: 'wf-1',
          capture_id: 'c1',
          position: 1,
          raw_response: '',
          understanding: 'test',
          confidence: 0.9,
          understanding_changed: 1,
          input_context: '{}',
          latency_ms: 120,
          tokens_used: '{}',
          sync_status: 'synced',
          created_at: now - 20_000,
        },
      ],
    })

    render(<WorkflowOverview workflowId="wf-1" session={baseSession} />)

    await act(async () => {
      await Promise.resolve()
    })
    expect(fetchWorkflowDetail).toHaveBeenCalledWith('wf-1')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500)
    })

    expect(fetchWorkflowDetail.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
})
