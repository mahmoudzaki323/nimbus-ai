import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { TaskDetail } from './TaskDetail'
import { useTaskStore } from '@/renderer/stores/task-store'
import type { Task } from '@/shared/types'

// Mock fetchTaskDetail to prevent the useEffect from calling the real API
const mockFetchTaskDetail = vi.fn()

function createTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    user_id: 'user-1',
    name: 'Deploy Application',
    description: 'Deploy the app to production',
    first_seen_at: Date.now() - 86400000 * 30, // 30 days ago
    last_seen_at: Date.now() - 3600000, // 1 hour ago
    occurrence_count: 5,
    platforms: ['Chrome', 'VS Code'],
    confidence: 0.95,
    user_verified: false,
    ...overrides,
  }
}

const defaultDetail = {
  task: {
    id: 'task-1',
    name: 'Deploy Application',
    description: 'Deploy the app to production',
    confidence: 0.95,
    occurrence_count: 5,
    user_verified: false,
    first_seen_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
    platforms: [],
  },
  executions: [],
}

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('TaskDetail', () => {
  let onBack: ReturnType<typeof vi.fn>

  beforeEach(() => {
    onBack = vi.fn()
    mockFetchTaskDetail.mockResolvedValue(undefined)

    // Reset the task store with loaded state so useEffect doesn't interfere
    useTaskStore.setState({
      tasks: [],
      isLoading: false,
      error: null,
      selectedTaskId: null,
      expandedTaskId: null,
      taskDetail: defaultDetail,
      isDetailLoading: false,
      detailError: null,
      fetchTaskDetail: mockFetchTaskDetail,
    })
  })

  it('renders the task name', () => {
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(screen.getByText('Deploy Application')).toBeInTheDocument()
  })

  it('renders the task description', () => {
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(screen.getByText('Deploy the app to production')).toBeInTheDocument()
  })

  it('renders occurrence count', () => {
    renderWithRouter(<TaskDetail task={createTask({ occurrence_count: 5 })} onBack={onBack} />)
    expect(screen.getByText(/5 occurrences/)).toBeInTheDocument()
  })

  it('renders singular occurrence count', () => {
    renderWithRouter(<TaskDetail task={createTask({ occurrence_count: 1 })} onBack={onBack} />)
    expect(screen.getByText(/1 occurrence/)).toBeInTheDocument()
  })

  it('shows "Verified" badge when user_verified is true', () => {
    useTaskStore.setState({
      taskDetail: {
        ...defaultDetail,
        task: { ...defaultDetail.task, user_verified: true },
      },
      isDetailLoading: false,
      fetchTaskDetail: mockFetchTaskDetail,
    })
    renderWithRouter(<TaskDetail task={createTask({ user_verified: true })} onBack={onBack} />)
    expect(screen.getByText('Verified')).toBeInTheDocument()
  })

  it('shows confidence percentage', () => {
    useTaskStore.setState({
      taskDetail: {
        ...defaultDetail,
        task: { ...defaultDetail.task, confidence: 0.65 },
      },
      isDetailLoading: false,
      fetchTaskDetail: mockFetchTaskDetail,
    })
    renderWithRouter(
      <TaskDetail
        task={createTask({ confidence: 0.65, user_verified: false })}
        onBack={onBack}
      />
    )
    expect(screen.getByText('65%')).toBeInTheDocument()
  })

  it('calls onBack when back button is clicked', async () => {
    const user = userEvent.setup()
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)

    const buttons = screen.getAllByRole('button')
    await user.click(buttons[0])
    expect(onBack).toHaveBeenCalled()
  })

  it('shows loading skeleton when detail is loading', () => {
    useTaskStore.setState({
      isDetailLoading: true,
      fetchTaskDetail: mockFetchTaskDetail,
    })
    const { container } = renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBeGreaterThan(0)
  })

  it('shows error state with retry button', () => {
    useTaskStore.setState({
      isDetailLoading: false,
      detailError: 'Failed to load task details',
      taskDetail: null,
      fetchTaskDetail: mockFetchTaskDetail,
    })
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(screen.getByText(/Failed to load/)).toBeInTheDocument()
    expect(screen.getByText('Retry')).toBeInTheDocument()
  })

  it('renders last seen relative time', () => {
    renderWithRouter(
      <TaskDetail
        task={createTask({ last_seen_at: Date.now() - 3600000 })}
        onBack={onBack}
      />
    )
    expect(screen.getByText(/ago/)).toBeInTheDocument()
  })

  it('renders first seen date', () => {
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(screen.getByText(/First seen/)).toBeInTheDocument()
  })

  it('does not have edit capabilities', () => {
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(screen.queryByText('Edit')).not.toBeInTheDocument()
    expect(screen.queryByText('Save')).not.toBeInTheDocument()
    expect(screen.queryByText('Cancel')).not.toBeInTheDocument()
  })

  it('renders platforms from detail data', () => {
    useTaskStore.setState({
      taskDetail: {
        ...defaultDetail,
        task: {
          ...defaultDetail.task,
          platforms: [
            { id: 'p1', name: 'Chrome', type: 'website' },
            { id: 'p2', name: 'VS Code', type: 'app' },
          ],
        },
      },
      isDetailLoading: false,
      fetchTaskDetail: mockFetchTaskDetail,
    })
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(screen.getByText('Chrome')).toBeInTheDocument()
    expect(screen.getByText('VS Code')).toBeInTheDocument()
  })

  it('calls fetchTaskDetail on mount', () => {
    renderWithRouter(<TaskDetail task={createTask()} onBack={onBack} />)
    expect(mockFetchTaskDetail).toHaveBeenCalledWith('task-1')
  })
})
