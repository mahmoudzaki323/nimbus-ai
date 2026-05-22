import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { TaskCard } from './TaskCard'
import type { Task } from '@/shared/types'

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

describe('TaskCard', () => {
  let handlers: {
    onExpand: ReturnType<typeof vi.fn>
    onDelete: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    handlers = {
      onExpand: vi.fn(),
      onDelete: vi.fn(),
    }
  })

  it('renders the task name', () => {
    render(<TaskCard task={createTask()} {...handlers} />)
    expect(screen.getByText('Deploy Application')).toBeInTheDocument()
  })

  it('displays occurrence count with correct pluralization', () => {
    render(<TaskCard task={createTask({ occurrence_count: 5 })} {...handlers} />)
    expect(screen.getByText(/5 occurrences/)).toBeInTheDocument()
  })

  it('displays singular "occurrence" for count of 1', () => {
    render(<TaskCard task={createTask({ occurrence_count: 1 })} {...handlers} />)
    expect(screen.getByText(/1 occurrence/)).toBeInTheDocument()
  })

  it('displays platform badges', () => {
    render(<TaskCard task={createTask({ platforms: ['Chrome', 'VS Code'] })} {...handlers} />)
    expect(screen.getByText('Chrome')).toBeInTheDocument()
    expect(screen.getByText('VS Code')).toBeInTheDocument()
  })

  it('shows max 2 platform badges with overflow indicator', () => {
    render(
      <TaskCard
        task={createTask({ platforms: ['Chrome', 'VS Code', 'Slack', 'Figma', 'Notion'] })}
        {...handlers}
      />
    )
    expect(screen.getByText('Chrome')).toBeInTheDocument()
    expect(screen.getByText('VS Code')).toBeInTheDocument()
    expect(screen.getByText('...')).toBeInTheDocument()
    expect(screen.queryByText('Slack')).not.toBeInTheDocument()
  })

  it('does not render platform badges when platforms is empty', () => {
    render(<TaskCard task={createTask({ platforms: [] })} {...handlers} />)
    expect(screen.queryByText('Chrome')).not.toBeInTheDocument()
  })

  it('shows "Verified" badge when user_verified is true', () => {
    render(<TaskCard task={createTask({ user_verified: true })} {...handlers} />)
    expect(screen.getByText('Verified')).toBeInTheDocument()
  })

  it('does not show "Verified" badge when user_verified is false', () => {
    render(<TaskCard task={createTask({ user_verified: false })} {...handlers} />)
    expect(screen.queryByText('Verified')).not.toBeInTheDocument()
  })

  it('shows confidence badge with percentage', () => {
    render(
      <TaskCard
        task={createTask({ confidence: 0.6, user_verified: false })}
        {...handlers}
      />
    )
    expect(screen.getByText('60%')).toBeInTheDocument()
  })

  it('does not show confidence badge when confidence is above 0.8', () => {
    render(
      <TaskCard
        task={createTask({ confidence: 0.9, user_verified: false })}
        {...handlers}
      />
    )
    expect(screen.queryByText('90%')).not.toBeInTheDocument()
  })

  it('does not show confidence badge when user_verified is true', () => {
    render(
      <TaskCard
        task={createTask({ confidence: 0.5, user_verified: true })}
        {...handlers}
      />
    )
    expect(screen.queryByText('50%')).not.toBeInTheDocument()
  })

  it('calls onExpand when card is clicked', async () => {
    const user = userEvent.setup()
    render(<TaskCard task={createTask()} {...handlers} />)

    await user.click(screen.getByText('Deploy Application'))
    expect(handlers.onExpand).toHaveBeenCalled()
  })

  it('applies selected styling when isSelected is true', () => {
    const { container } = render(
      <TaskCard task={createTask()} {...handlers} isSelected />
    )
    // The Card should have ring-2 and ring-primary classes for selected state
    const card = container.querySelector('.ring-2')
    expect(card).not.toBeNull()
  })

  it('shows relative time for last seen', () => {
    render(<TaskCard task={createTask({ last_seen_at: Date.now() - 3600000 })} {...handlers} />)
    // formatDistanceToNow should produce something like "about 1 hour ago"
    expect(screen.getByText(/ago/)).toBeInTheDocument()
  })
})
