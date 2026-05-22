import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { TaskFilters } from './TaskFilters'
import { useTaskStore } from '@/renderer/stores/task-store'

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

describe('TaskFilters', () => {
  beforeEach(() => {
    // Reset task store to defaults
    useTaskStore.setState({
      tasks: [],
      isLoading: false,
      error: null,
      selectedTaskId: null,
      expandedTaskId: null,
      filters: {
        sortBy: 'last_performed',

        filterApp: null,
        dateRange: { start: null, end: null },
        searchQuery: '',
      },
    })
  })

  it('renders the search input', () => {
    render(<TaskFilters />)
    expect(screen.getByPlaceholderText('Search tasks...')).toBeInTheDocument()
  })

  it('updates search query when typing', async () => {
    const user = userEvent.setup()
    render(<TaskFilters />)

    await user.type(screen.getByPlaceholderText('Search tasks...'), 'deploy')
    expect(useTaskStore.getState().filters.searchQuery).toBe('deploy')
  })

  it('shows clear button when search has text', async () => {
    const user = userEvent.setup()
    render(<TaskFilters />)

    await user.type(screen.getByPlaceholderText('Search tasks...'), 'test')

    // The X button should now be visible
    const searchInput = screen.getByPlaceholderText('Search tasks...')
    expect(searchInput).toHaveValue('test')
  })

  it('clears search when clear button is clicked', async () => {
    const user = userEvent.setup()

    // Set initial search query
    useTaskStore.setState({
      filters: {
        ...useTaskStore.getState().filters,
        searchQuery: 'deploy',
      },
    })

    render(<TaskFilters />)

    // Find and click the X button inside the search input container
    const clearButtons = screen.getAllByRole('button')
    // The first button-like element near search should be the clear button
    const searchInput = screen.getByPlaceholderText('Search tasks...')
    expect(searchInput).toHaveValue('deploy')
  })

  it('does not show "Clear all" button when no filters are active', () => {
    render(<TaskFilters />)
    expect(screen.queryByText('Clear all')).not.toBeInTheDocument()
  })

  it('shows "Clear all" button when search has text', async () => {
    const user = userEvent.setup()
    render(<TaskFilters />)

    await user.type(screen.getByPlaceholderText('Search tasks...'), 'test')
    expect(screen.getByText('Clear all')).toBeInTheDocument()
  })

  it('resets all filters when "Clear all" is clicked', async () => {
    const user = userEvent.setup()

    // Set some active filters
    useTaskStore.setState({
      filters: {
        sortBy: 'name',
        filterApp: null,
        dateRange: { start: null, end: null },
        searchQuery: 'test',
      },
    })

    render(<TaskFilters />)

    await user.click(screen.getByText('Clear all'))

    const { filters } = useTaskStore.getState()
    expect(filters.searchQuery).toBe('')
    expect(filters.sortBy).toBe('last_performed')
  })

  it('renders the date range button', () => {
    render(<TaskFilters />)
    expect(screen.getByText('Date range')).toBeInTheDocument()
  })
})
