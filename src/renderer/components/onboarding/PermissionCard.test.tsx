import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { PermissionCard } from './PermissionCard'

describe('PermissionCard', () => {
  it('shows Open Settings for denied permissions', () => {
    render(
      <PermissionCard
        icon={<span>icon</span>}
        title="Screen Recording"
        description="Required to capture screenshots"
        status="denied"
        onRequest={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: /open settings/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()
  })

  it('shows Allow for needed permissions', () => {
    render(
      <PermissionCard
        icon={<span>icon</span>}
        title="Screen Recording"
        description="Required to capture screenshots"
        status="needed"
        onRequest={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: /allow/i })).toBeInTheDocument()
  })

  it('calls onRequest when denied action is clicked', async () => {
    const onRequest = vi.fn()
    const user = userEvent.setup()

    render(
      <PermissionCard
        icon={<span>icon</span>}
        title="Screen Recording"
        description="Required to capture screenshots"
        status="denied"
        onRequest={onRequest}
      />
    )

    await user.click(screen.getByRole('button', { name: /open settings/i }))
    expect(onRequest).toHaveBeenCalledTimes(1)
  })
})
