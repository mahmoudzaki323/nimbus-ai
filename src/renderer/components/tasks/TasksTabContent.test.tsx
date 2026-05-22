import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { TasksTabContent } from './TasksTabContent'
import { useTaskStore } from '@/renderer/stores/task-store'
import type { Task } from '@/shared/types'

// Mock useAnalytics hook
vi.mock('@/renderer/hooks/useAnalytics', () => ({
  useAnalytics: () => ({ track: vi.fn() }),
}))

// Mock Calendar component to simplify date range tests
vi.mock('@/renderer/components/ui/calendar', () => ({
  Calendar: () => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'calendar' }, 'Calendar')
  },
}))

function createTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    user_id: 'user-1',
    name: 'Deploy Application',
    description: 'Deploy the app to production',
    first_seen_at: Date.now() - 86400000,
    last_seen_at: Date.now() - 3600000,
    occurrence_count: 5,
    platforms: ['Chrome', 'VS Code'],
    confidence: 0.95,
    user_verified: false,
    ...overrides,
  }
}

const mockFetchTasks = vi.fn().mockResolvedValue(undefined)
const mockFetchTaskDetail = vi.fn().mockResolvedValue(undefined)
const mockExpandTask = vi.fn()

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('TasksTabContent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useTaskStore.setState({
      tasks: [],
      isLoading: false,
      error: null,
      selectedTaskId: null,
      expandedTaskId: null,
      taskDetail: null,
      isDetailLoading: false,
      detailError: null,
      filters: {
        sortBy: 'last_performed',
        filterApp: null,
        dateRange: { start: null, end: null },
        searchQuery: '',
      },
      lastFetchedAt: 0,
      fetchTasks: mockFetchTasks,
      fetchTaskDetail: mockFetchTaskDetail,
      expandTask: mockExpandTask,
    })
  })

  it('calls fetchTasks on mount', () => {
    renderWithRouter(<TasksTabContent />)
    expect(mockFetchTasks).toHaveBeenCalled()
  })

  it('shows loading skeletons when loading with no data', () => {
    useTaskStore.setState({
      isLoading: true,
      tasks: [],
      fetchTasks: mockFetchTasks,
    })
    const { container } = renderWithRouter(<TasksTabContent />)
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBeGreaterThan(0)
  })

  it('shows error message when there is an error', () => {
    useTaskStore.setState({
      error: 'Failed to load tasks',
      fetchTasks: mockFetchTasks,
    })
    renderWithRouter(<TasksTabContent />)
    expect(screen.getByText('Failed to load tasks')).toBeInTheDocument()
  })

  it('shows empty state when no tasks exist', () => {
    useTaskStore.setState({
      isLoading: false,
      error: null,
      tasks: [],
      fetchTasks: mockFetchTasks,
    })
    renderWithRouter(<TasksTabContent />)
    expect(screen.getByText('No tasks yet')).toBeInTheDocument()
    expect(screen.getByText(/Tasks are automatically detected/)).toBeInTheDocument()
  })

  it('renders task cards when tasks exist', () => {
    useTaskStore.setState({
      tasks: [
        createTask({ id: 't1', name: 'Task One' }),
        createTask({ id: 't2', name: 'Task Two' }),
      ],
      isLoading: false,
      fetchTasks: mockFetchTasks,
    })
    renderWithRouter(<TasksTabContent />)
    expect(screen.getByText('Task One')).toBeInTheDocument()
    expect(screen.getByText('Task Two')).toBeInTheDocument()
  })

  it('renders the search filter input', () => {
    renderWithRouter(<TasksTabContent />)
    expect(screen.getByPlaceholderText('Search tasks...')).toBeInTheDocument()
  })

  it('shows "No tasks match your filters" when search yields no results', async () => {
    const user = userEvent.setup()
    useTaskStore.setState({
      tasks: [createTask({ name: 'Deploy App' })],
      isLoading: false,
      fetchTasks: mockFetchTasks,
    })
    renderWithRouter(<TasksTabContent />)

    await user.type(screen.getByPlaceholderText('Search tasks...'), 'nonexistent')
    expect(screen.getByText('No tasks match your filters')).toBeInTheDocument()
  })

  it('shows TaskDetail view when a task is expanded', () => {
    const task = createTask({ id: 'task-expanded', name: 'Expanded Task' })
    useTaskStore.setState({
      tasks: [task],
      expandedTaskId: 'task-expanded',
      isLoading: false,
      taskDetail: {
        task: {
          id: 'task-expanded',
          name: 'Expanded Task',
          description: 'Details here',
          confidence: 0.95,
          occurrence_count: 5,
          user_verified: false,
          first_seen_at: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
          platforms: [],
        },
        executions: [],
      },
      isDetailLoading: false,
      fetchTasks: mockFetchTasks,
      fetchTaskDetail: mockFetchTaskDetail,
      expandTask: mockExpandTask,
    })
    renderWithRouter(<TasksTabContent />)
    // TaskDetail should be visible with the task name
    expect(screen.getByText('Expanded Task')).toBeInTheDocument()
  })

  it('does not show loading skeletons when loading but data already exists', () => {
    useTaskStore.setState({
      isLoading: true,
      tasks: [createTask()],
      fetchTasks: mockFetchTasks,
    })
    const { container } = renderWithRouter(<TasksTabContent />)
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons).toHaveLength(0)
  })
})
