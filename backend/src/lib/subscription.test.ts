import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// SSM paths must be set before module load (subscription.ts reads them at import time)
vi.hoisted(() => {
  process.env.FREE_MONTHLY_LIMIT_SSM_PATH = '/nimbus/dev/free-monthly-limit-cents'
  process.env.PRO_MONTHLY_LIMIT_SSM_PATH = '/nimbus/dev/pro-monthly-limit-cents'
})

const mocks = vi.hoisted(() => ({
  getSecureParameterMock: vi.fn(),
}))

vi.mock('./ssm.js', () => ({
  getSecureParameter: mocks.getSecureParameterMock,
}))

import { getMonthlyLimitCents, subtractOneMonth } from './subscription.js'

describe('getMonthlyLimitCents', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.FREE_MONTHLY_LIMIT_CENTS
    delete process.env.PRO_MONTHLY_LIMIT_CENTS
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('returns SSM value when available', async () => {
    mocks.getSecureParameterMock.mockResolvedValue('300')

    const result = await getMonthlyLimitCents('free')
    expect(result).toBe(300)
    expect(mocks.getSecureParameterMock).toHaveBeenCalledWith('/nimbus/dev/free-monthly-limit-cents')
  })

  it('falls back to env var when SSM fails', async () => {
    process.env.FREE_MONTHLY_LIMIT_CENTS = '250'
    mocks.getSecureParameterMock.mockRejectedValue(new Error('SSM unavailable'))

    const result = await getMonthlyLimitCents('free')
    expect(result).toBe(250)
  })

  it('falls back to hardcoded default when SSM fails and no env var', async () => {
    mocks.getSecureParameterMock.mockRejectedValue(new Error('SSM unavailable'))

    const result = await getMonthlyLimitCents('free')
    expect(result).toBe(300) // hardcoded default
  })

  it('falls back to env var when SSM returns non-numeric value', async () => {
    process.env.FREE_MONTHLY_LIMIT_CENTS = '150'
    mocks.getSecureParameterMock.mockResolvedValue('not-a-number')

    const result = await getMonthlyLimitCents('free')
    expect(result).toBe(150)
  })

  it('returns pro hardcoded default when SSM fails', async () => {
    mocks.getSecureParameterMock.mockRejectedValue(new Error('SSM unavailable'))

    const result = await getMonthlyLimitCents('pro')
    expect(result).toBe(800) // hardcoded default
  })

  it('falls back to free tier for unrecognized plan names', async () => {
    mocks.getSecureParameterMock.mockRejectedValue(new Error('SSM unavailable'))

    const result = await getMonthlyLimitCents('enterprise')
    expect(result).toBe(300) // free tier default
  })

  it('ignores SSM zero/negative values and falls through', async () => {
    mocks.getSecureParameterMock.mockResolvedValue('0')

    const result = await getMonthlyLimitCents('free')
    expect(result).toBe(300) // hardcoded default (0 is not > 0)
  })
})

describe('subtractOneMonth', () => {
  it('handles normal month subtraction', () => {
    const result = subtractOneMonth(new Date('2026-03-15T12:00:00Z'))
    expect(result.toISOString()).toBe('2026-02-15T12:00:00.000Z')
  })

  it('clamps to last day of month when day overflows', () => {
    // Mar 31 - 1 month should be Feb 28 (not "Feb 31" → Mar 3)
    const result = subtractOneMonth(new Date('2026-03-31T12:00:00Z'))
    expect(result.getUTCMonth()).toBe(1) // February
    expect(result.getUTCDate()).toBe(28)
  })

  it('handles January → December year crossing', () => {
    const result = subtractOneMonth(new Date('2026-01-15T12:00:00Z'))
    expect(result.getUTCFullYear()).toBe(2025)
    expect(result.getUTCMonth()).toBe(11) // December
  })
})
