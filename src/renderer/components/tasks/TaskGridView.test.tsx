import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { TaskGridView } from './TaskGridView'
import { useTaskStore } from '@/renderer/stores/task-store'
import { usePlatformStore } from '@/renderer/stores/platform-store'
import type { WorkflowSummary } from '@/shared/types'
import type { TaskDateGroup } from '@/renderer/lib/grouping'

// Mock child components to isolate TaskGridView tests
vi.mock('@/renderer/components/tasks/TaskGridCard', () => ({
  TaskGridCard: ({
    session,
    isActive,
    onOpen,
    onDelete,
  }: {
    session: WorkflowSummary
    isActive: boolean
    onOpen: () => void
    onDelete: () => void
  }) => {
    const React = require('react')
    return React.createElement(
      'div',
      { 'data-testid': `session-card-${session.id}` },
      React.createElement('span', null, session.name),
      React.createElement('span', null, isActive ? 'Active' : 'Completed'),
      React.createElement('button', { onClick: onOpen }, 'Open'),
      React.createElement('button', { onClick: onDelete }, 'Delete')
    )
  },
}))

vi.mock('@/renderer/components/tasks/Pagination', () => ({
  Pagination: ({
    currentPage,
    totalPages,
  }: {
    currentPage: number
    totalPages: number
  }) => {
    const React = require('react')
    return React.createElement(
      'div',
      { 'data-testid': 'pagination' },
      `Page ${currentPage} of ${totalPages}`
    )
  },
}))

vi.mock('@/renderer/components/tasks/TasksTabContent', () => ({
  TasksTabContent: () => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'tasks-tab-content' }, 'Tasks Tab')
  },
}))

vi.mock('@/renderer/components/tasks/PlatformsTabContent', () => ({
  PlatformsTabContent: () => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'platforms-tab-content' }, 'Platforms Tab')
  },
}))

// Mock useAnalytics hook
vi.mock('@/renderer/hooks/useAnalytics', () => ({
  useAnalytics: () => ({ track: vi.fn() }),
}))

// Mock useWorkflowStore (used by instant-start buttons)
vi.mock('@/renderer/stores/workflow-store', () => ({
  useWorkflowStore: {
    getState: () => ({
      startWorkflow: vi.fn().mockResolvedValue(true),
      quotaExceeded: false,
    }),
  },
}))

function createSession(overrides: Partial<WorkflowSummary> = {}): WorkflowSummary {
  return {
    id: 'session-1',
    name: 'Test Session',
    status: 'completed',
    startedAt: Date.now() - 86400000,
    endedAt: Date.now() - 82800000,
    captureCount: 10,
    analysisCount: 3,
    ...overrides,
  }
}

const defaultProps = {
  sessions: [] as WorkflowSummary[],
  activeSession: null,
  sessionsLoading: false,
  error: null,
  activeSessions: [] as WorkflowSummary[],
  pagedCompletedSessions: [] as WorkflowSummary[],
  groupedCompletedSessions: [] as TaskDateGroup[],
  tasksPage: 1,
  tasksTotalPages: 1,
  tasksPerPage: 10,
  onTasksPageChange: vi.fn(),
  onTasksPerPageChange: vi.fn(),
  onOpenTask: vi.fn(),
  onTaskStarted: vi.fn(),
  onDeleteSession: vi.fn().mockResolvedValue(true),
  onRetry: vi.fn(),
}

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('TaskGridView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useTaskStore.setState({ tasks: [] })
    usePlatformStore.setState({ platforms: [] })
  })

  it('renders the Library heading', () => {
    renderWithRouter(<TaskGridView {...defaultProps} />)
    expect(screen.getByText('Library')).toBeInTheDocument()
  })

  it('renders the subheading', () => {
    renderWithRouter(<TaskGridView {...defaultProps} />)
    expect(screen.getByText(/Your sessions, tasks, and platform knowledge/)).toBeInTheDocument()
  })

  it('renders Sessions, Tasks, and Platforms tabs', () => {
    renderWithRouter(<TaskGridView {...defaultProps} />)
    expect(screen.getByText('Sessions')).toBeInTheDocument()
    expect(screen.getByText('Tasks')).toBeInTheDocument()
    expect(screen.getByText('Platforms')).toBeInTheDocument()
  })

  it('shows loading skeletons when sessions are loading with no data', () => {
    const { container } = renderWithRouter(
      <TaskGridView {...defaultProps} sessionsLoading={true} sessions={[]} />
    )
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBeGreaterThan(0)
  })

  it('shows empty state when no sessions exist', () => {
    renderWithRouter(<TaskGridView {...defaultProps} sessions={[]} />)
    expect(screen.getByText('No sessions yet')).toBeInTheDocument()
    expect(screen.getByText(/Start a session to capture your workflows/)).toBeInTheDocument()
  })

  it('renders the "New Session" button on sessions tab', () => {
    renderWithRouter(<TaskGridView {...defaultProps} />)
    expect(screen.getAllByText('New Session').length).toBeGreaterThan(0)
  })

  it('shows error card with error message', () => {
    renderWithRouter(
      <TaskGridView {...defaultProps} error="Network error occurred" />
    )
    expect(screen.getByText('Network error occurred')).toBeInTheDocument()
  })

  it('shows Retry button when error and onRetry provided', () => {
    renderWithRouter(
      <TaskGridView {...defaultProps} error="Something went wrong" />
    )
    expect(screen.getByText('Retry')).toBeInTheDocument()
  })

  it('calls onRetry when Retry button is clicked', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    renderWithRouter(
      <TaskGridView {...defaultProps} error="Error" onRetry={onRetry} />
    )

    await user.click(screen.getByText('Retry'))
    expect(onRetry).toHaveBeenCalled()
  })

  it('renders active sessions under "Active" heading', () => {
    const activeSession = createSession({ id: 'active-1', name: 'Active Session', status: 'recording' })
    renderWithRouter(
      <TaskGridView
        {...defaultProps}
        sessions={[activeSession]}
        activeSessions={[activeSession]}
      />
    )
    // The heading "Active" is an h2
    const heading = screen.getByRole('heading', { name: 'Active', level: 2 })
    expect(heading).toBeInTheDocument()
    expect(screen.getByText('Active Session')).toBeInTheDocument()
  })

  it('renders grouped completed sessions', () => {
    const session = createSession({ id: 'completed-1', name: 'Done Session' })
    const groups: TaskDateGroup[] = [
      {
        label: 'Today',
        date: new Date(),
        sessions: [session],
      },
    ]
    renderWithRouter(
      <TaskGridView
        {...defaultProps}
        sessions={[session]}
        groupedCompletedSessions={groups}
      />
    )
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.getByText('Done Session')).toBeInTheDocument()
  })

  it('renders pagination when grouped sessions exist', () => {
    const session = createSession()
    const groups: TaskDateGroup[] = [
      { label: 'Today', date: new Date(), sessions: [session] },
    ]
    renderWithRouter(
      <TaskGridView
        {...defaultProps}
        sessions={[session]}
        groupedCompletedSessions={groups}
        tasksPage={1}
        tasksTotalPages={3}
      />
    )
    expect(screen.getByTestId('pagination')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
  })

  it('calls onOpenTask when a session card Open button is clicked', async () => {
    const user = userEvent.setup()
    const onOpenTask = vi.fn()
    const session = createSession({ id: 'open-me', name: 'Open Me' })
    const groups: TaskDateGroup[] = [
      { label: 'Today', date: new Date(), sessions: [session] },
    ]
    renderWithRouter(
      <TaskGridView
        {...defaultProps}
        sessions={[session]}
        groupedCompletedSessions={groups}
        onOpenTask={onOpenTask}
      />
    )

    await user.click(screen.getAllByText('Open')[0])
    expect(onOpenTask).toHaveBeenCalledWith('open-me')
  })

  it('shows delete confirmation dialog when Delete is clicked', async () => {
    const user = userEvent.setup()
    const session = createSession({ id: 'del-1', name: 'Delete Me' })
    const groups: TaskDateGroup[] = [
      { label: 'Today', date: new Date(), sessions: [session] },
    ]
    renderWithRouter(
      <TaskGridView
        {...defaultProps}
        sessions={[session]}
        groupedCompletedSessions={groups}
      />
    )

    await user.click(screen.getAllByText('Delete')[0])
    // Dialog heading
    expect(screen.getByRole('heading', { name: 'Delete Session' })).toBeInTheDocument()
    expect(screen.getByText(/This action cannot be undone/)).toBeInTheDocument()
    expect(screen.getByText('Cancel')).toBeInTheDocument()
  })

  it('dismisses delete dialog when Cancel is clicked', async () => {
    const user = userEvent.setup()
    const session = createSession({ id: 'del-2', name: 'Cancelable' })
    const groups: TaskDateGroup[] = [
      { label: 'Today', date: new Date(), sessions: [session] },
    ]
    renderWithRouter(
      <TaskGridView
        {...defaultProps}
        sessions={[session]}
        groupedCompletedSessions={groups}
      />
    )

    await user.click(screen.getAllByText('Delete')[0])
    expect(screen.getByRole('heading', { name: 'Delete Session' })).toBeInTheDocument()

    await user.click(screen.getByText('Cancel'))
    // Dialog should be dismissed
    expect(screen.queryByText('This action cannot be undone.')).not.toBeInTheDocument()
  })

  it('switches to Tasks tab when clicked', async () => {
    const user = userEvent.setup()
    renderWithRouter(<TaskGridView {...defaultProps} />)

    await user.click(screen.getByText('Tasks'))
    expect(screen.getByTestId('tasks-tab-content')).toBeInTheDocument()
  })

  it('switches to Platforms tab when clicked', async () => {
    const user = userEvent.setup()
    renderWithRouter(<TaskGridView {...defaultProps} />)

    await user.click(screen.getByText('Platforms'))
    expect(screen.getByTestId('platforms-tab-content')).toBeInTheDocument()
  })

  it('hides "New Session" button on non-sessions tabs', async () => {
    const user = userEvent.setup()
    renderWithRouter(<TaskGridView {...defaultProps} />)

    await user.click(screen.getByText('Tasks'))
    // The New Session button should not be visible on non-sessions tabs
    expect(screen.queryByText('New Session')).not.toBeInTheDocument()
  })

  it('disables New Session button when there is an active session', () => {
    const activeSession = createSession({ id: 'active', status: 'recording' })
    renderWithRouter(
      <TaskGridView {...defaultProps} activeSession={activeSession} sessions={[]} />
    )
    const newSessionButtons = screen.getAllByRole('button', { name: /New Session/i })
    // At least one should be disabled
    const disabledButton = newSessionButtons.find((btn) => (btn as HTMLButtonElement).disabled)
    expect(disabledButton).toBeDefined()
  })
})
