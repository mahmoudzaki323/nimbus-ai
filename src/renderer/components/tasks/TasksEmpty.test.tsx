import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect } from 'vitest'
import { TasksEmpty } from './TasksEmpty'

describe('TasksEmpty', () => {
  describe('default (unfiltered) state', () => {
    it('shows "No workflows detected yet" heading', () => {
      render(<TasksEmpty />)
      expect(screen.getByText('No workflows detected yet')).toBeInTheDocument()
    })

    it('shows explanatory text about automatic detection', () => {
      render(<TasksEmpty />)
      expect(
        screen.getByText(/keep working and nimbus will start recognizing/i)
      ).toBeInTheDocument()
    })

    it('shows Screen Capture explanation', () => {
      render(<TasksEmpty />)
      expect(screen.getByText('Screen Capture')).toBeInTheDocument()
    })

    it('shows AI Detection explanation', () => {
      render(<TasksEmpty />)
      expect(screen.getByText('AI Detection')).toBeInTheDocument()
    })

    it('does not show reset button', () => {
      render(<TasksEmpty />)
      expect(screen.queryByRole('button', { name: /clear all filters/i })).not.toBeInTheDocument()
    })
  })

  describe('filtered state', () => {
    it('shows "No workflows match your filters" heading', () => {
      render(<TasksEmpty isFiltered />)
      expect(screen.getByText('No workflows match your filters')).toBeInTheDocument()
    })

    it('shows reset button when handler is provided', () => {
      const onReset = vi.fn()
      render(<TasksEmpty isFiltered onResetFilters={onReset} />)
      expect(screen.getByRole('button', { name: /clear all filters/i })).toBeInTheDocument()
    })

    it('calls onResetFilters when reset button is clicked', async () => {
      const user = userEvent.setup()
      const onReset = vi.fn()
      render(<TasksEmpty isFiltered onResetFilters={onReset} />)

      await user.click(screen.getByRole('button', { name: /clear all filters/i }))
      expect(onReset).toHaveBeenCalledOnce()
    })

    it('does not show reset button when handler is not provided', () => {
      render(<TasksEmpty isFiltered />)
      expect(screen.queryByRole('button', { name: /clear all filters/i })).not.toBeInTheDocument()
    })

    it('does not show Screen Capture explanation when filtered', () => {
      render(<TasksEmpty isFiltered />)
      expect(screen.queryByText('Screen Capture')).not.toBeInTheDocument()
    })
  })
})
