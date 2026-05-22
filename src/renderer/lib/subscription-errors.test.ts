import { describe, expect, it } from 'vitest'
import { normalizeSubscriptionErrorMessage } from './subscription-errors'

describe('normalizeSubscriptionErrorMessage', () => {
  it('returns fallback for empty values', () => {
    expect(normalizeSubscriptionErrorMessage(undefined, 'Fallback')).toBe('Fallback')
    expect(normalizeSubscriptionErrorMessage('', 'Fallback')).toBe('Fallback')
  })

  it('normalizes remote method wrapper errors', () => {
    const input = "Error invoking remote method 'subscription:create-checkout': Error: not_authenticated"
    expect(normalizeSubscriptionErrorMessage(input, 'Fallback')).toBe('Session expired. Please sign in again.')
  })

  it('maps generic server errors to a billing-specific message', () => {
    expect(normalizeSubscriptionErrorMessage('An unexpected error occurred', 'Fallback')).toBe(
      'Billing is temporarily unavailable. Please try again shortly.'
    )
  })

  it('maps rate limit errors to actionable copy', () => {
    expect(normalizeSubscriptionErrorMessage('Rate limit exceeded. Try again later.', 'Fallback')).toBe(
      'Too many billing attempts. Please wait a minute and try again.'
    )
  })

  it('passes through specific non-mapped messages', () => {
    expect(normalizeSubscriptionErrorMessage('Failed to create checkout session', 'Fallback')).toBe(
      'Failed to create checkout session'
    )
  })
})
