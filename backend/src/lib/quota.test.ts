import { beforeEach, describe, expect, it, vi } from 'vitest'

// Mock DB
const mockFindUnique = vi.fn()
const mockAggregate = vi.fn()

vi.mock('./db.js', () => ({
  getPrismaClient: () => Promise.resolve({
    user: { findUnique: mockFindUnique },
    apiUsage: { aggregate: mockAggregate },
  }),
}))

// Mock SSM (used by subscription.ts → getMonthlyLimitCents)
const mockGetSecureParameter = vi.fn()

vi.mock('./ssm.js', () => ({
  getSecureParameter: (...args: unknown[]) => mockGetSecureParameter(...args),
}))

// Set SSM path env vars BEFORE subscription.ts module-level reads
vi.hoisted(() => {
  process.env.FREE_MONTHLY_LIMIT_SSM_PATH = '/nimbus/test/free-limit'
  process.env.PRO_MONTHLY_LIMIT_SSM_PATH = '/nimbus/test/pro-limit'
})

import { getUsageQuota } from './quota.js'

describe('getUsageQuota', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Default: SSM returns valid limits
    mockGetSecureParameter.mockImplementation((path: string) => {
      if (path.includes('free')) return Promise.resolve('200')
      if (path.includes('pro')) return Promise.resolve('600')
      return Promise.reject(new Error('Unknown SSM path'))
    })
    // Default: no usage
    mockAggregate.mockResolvedValue({ _sum: { costCents: 0 } })
  })

  it('returns free plan defaults when user has no subscription', async () => {
    mockFindUnique.mockResolvedValue({ subscription: null, createdAt: new Date('2026-01-15T00:00:00Z') })

    const result = await getUsageQuota('user-1')

    expect(result.plan).toBe('free')
    expect(result.monthlyLimitCents).toBe(200)
    expect(result.exceeded).toBe(false)
    expect(result.totalCostCents).toBe(0)
  })

  it('returns pro plan with SSM limit when user has pro subscription', async () => {
    mockFindUnique.mockResolvedValue({
      subscription: { plan: 'pro', status: 'active', currentPeriodEnd: '2026-03-15T00:00:00.000Z' },
      createdAt: new Date('2026-01-01T00:00:00Z'),
    })

    const result = await getUsageQuota('user-1')

    expect(result.plan).toBe('pro')
    expect(result.monthlyLimitCents).toBe(600)
  })

  it('marks exceeded when usage meets the limit', async () => {
    mockFindUnique.mockResolvedValue({ subscription: null, createdAt: new Date('2026-01-01T00:00:00Z') })
    mockAggregate.mockResolvedValue({ _sum: { costCents: 200 } })

    const result = await getUsageQuota('user-1')

    expect(result.exceeded).toBe(true)
    expect(result.totalCostCents).toBe(200)
  })

  it('marks exceeded when usage exceeds the limit', async () => {
    mockFindUnique.mockResolvedValue({ subscription: null, createdAt: new Date('2026-01-01T00:00:00Z') })
    mockAggregate.mockResolvedValue({ _sum: { costCents: 999 } })

    const result = await getUsageQuota('user-1')

    expect(result.exceeded).toBe(true)
  })

  it('does not mark exceeded when usage is below limit', async () => {
    mockFindUnique.mockResolvedValue({ subscription: null, createdAt: new Date('2026-01-01T00:00:00Z') })
    mockAggregate.mockResolvedValue({ _sum: { costCents: 199 } })

    const result = await getUsageQuota('user-1')

    expect(result.exceeded).toBe(false)
  })

  it('treats null costCents sum as 0', async () => {
    mockFindUnique.mockResolvedValue({ subscription: null, createdAt: new Date('2026-01-01T00:00:00Z') })
    mockAggregate.mockResolvedValue({ _sum: { costCents: null } })

    const result = await getUsageQuota('user-1')

    expect(result.totalCostCents).toBe(0)
    expect(result.exceeded).toBe(false)
  })

  it('falls back to free plan for unrecognized plan name', async () => {
    mockFindUnique.mockResolvedValue({
      subscription: { plan: 'enterprise', status: 'active' },
      createdAt: new Date('2026-01-01T00:00:00Z'),
    })

    const result = await getUsageQuota('user-1')

    // getMonthlyLimitCents falls back to free for unknown plans
    expect(result.plan).toBe('enterprise')
    expect(result.monthlyLimitCents).toBe(200)
  })

  it('falls back to free plan when subscription is a non-object (string)', async () => {
    mockFindUnique.mockResolvedValue({ subscription: 'invalid', createdAt: new Date('2026-01-01T00:00:00Z') })

    const result = await getUsageQuota('user-1')

    expect(result.plan).toBe('free')
  })

  it('falls back to free plan when subscription is an array', async () => {
    mockFindUnique.mockResolvedValue({ subscription: ['pro'], createdAt: new Date('2026-01-01T00:00:00Z') })

    const result = await getUsageQuota('user-1')

    expect(result.plan).toBe('free')
  })

  it('falls back to free plan when user is not found', async () => {
    mockFindUnique.mockResolvedValue(null)

    const result = await getUsageQuota('user-1')

    expect(result.plan).toBe('free')
    expect(result.monthlyLimitCents).toBe(200)
  })

  describe('billing period calculation', () => {
    it('uses Stripe billing cycle when currentPeriodEnd is in the future', async () => {
      const futureEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      mockFindUnique.mockResolvedValue({
        subscription: { plan: 'pro', status: 'active', currentPeriodEnd: futureEnd },
        createdAt: new Date('2026-01-10T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      // Period end should match the subscription's period end
      expect(result.periodEnd.toISOString()).toBe(futureEnd)
      // Period start should be ~1 month before period end
      expect(result.periodStart.getTime()).toBeLessThan(result.periodEnd.getTime())
    })

    it('uses signup anniversary when currentPeriodEnd is in the past', async () => {
      const pastEnd = new Date('2020-01-01T00:00:00.000Z').toISOString()
      mockFindUnique.mockResolvedValue({
        subscription: { plan: 'pro', status: 'active', currentPeriodEnd: pastEnd },
        createdAt: new Date('2025-06-15T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      // Should use signup day (15th) as anchor, not 1st of month
      expect(result.periodStart.getUTCDate()).toBe(15)
    })

    it('uses signup anniversary when currentPeriodEnd is missing', async () => {
      mockFindUnique.mockResolvedValue({
        subscription: { plan: 'pro', status: 'active' },
        createdAt: new Date('2025-11-20T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      expect(result.periodStart.getUTCDate()).toBe(20)
    })

    it('uses signup anniversary when currentPeriodEnd is not a string', async () => {
      mockFindUnique.mockResolvedValue({
        subscription: { plan: 'pro', status: 'active', currentPeriodEnd: 12345 },
        createdAt: new Date('2025-08-10T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      expect(result.periodStart.getUTCDate()).toBe(10)
    })

    it('falls back to 1st of month when user has no createdAt', async () => {
      mockFindUnique.mockResolvedValue({
        subscription: null,
        createdAt: undefined,
      })

      const result = await getUsageQuota('user-1')

      const now = new Date()
      // No createdAt → anchor day defaults to 1
      expect(result.periodStart.getUTCDate()).toBe(1)
      expect(result.periodStart.getUTCMonth()).toBe(now.getUTCMonth())
    })

    it('clamps signup day 31 to shorter months', async () => {
      // User signed up on Jan 31, but Feb only has 28 days
      // On Feb 15, we haven't reached the Feb anchor (28th) yet,
      // so the current period started from Jan 31
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-02-15T12:00:00Z'))

      mockFindUnique.mockResolvedValue({
        subscription: null,
        createdAt: new Date('2025-01-31T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      // Period runs Jan 31 → just before Feb 28
      expect(result.periodStart.getUTCDate()).toBe(31)
      expect(result.periodStart.getUTCMonth()).toBe(0) // Jan

      vi.useRealTimers()
    })

    it('uses clamped anchor day when past it in a short month', async () => {
      // User signed up on the 31st. On Mar 1, we're past Feb 28 anchor.
      // Current period: Feb 28 → just before Mar 28 (next anchor clamped)
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))

      mockFindUnique.mockResolvedValue({
        subscription: null,
        createdAt: new Date('2025-01-31T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      // Feb has 28 days, anchor clamped to 28
      expect(result.periodStart.getUTCDate()).toBe(28)
      expect(result.periodStart.getUTCMonth()).toBe(1) // Feb

      vi.useRealTimers()
    })

    it('handles signup day after current day in month (period spans prev month)', async () => {
      vi.useFakeTimers()
      // It's March 5, user signed up on the 20th → period should be Feb 20 - Mar 19
      vi.setSystemTime(new Date('2026-03-05T12:00:00Z'))

      mockFindUnique.mockResolvedValue({
        subscription: null,
        createdAt: new Date('2025-09-20T00:00:00Z'),
      })

      const result = await getUsageQuota('user-1')

      expect(result.periodStart.getUTCDate()).toBe(20)
      expect(result.periodStart.getUTCMonth()).toBe(1) // Feb
      expect(result.periodEnd.getTime()).toBeLessThan(new Date('2026-03-20T00:00:00Z').getTime())

      vi.useRealTimers()
    })

    it('uses period boundaries for the aggregate query', async () => {
      const futureEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString()
      mockFindUnique.mockResolvedValue({
        subscription: { plan: 'pro', status: 'active', currentPeriodEnd: futureEnd },
        createdAt: new Date('2026-01-01T00:00:00Z'),
      })

      await getUsageQuota('user-1')

      // Verify the aggregate query uses the correct period boundaries
      expect(mockAggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            createdAt: expect.objectContaining({
              gte: expect.any(Date),
              lte: expect.any(Date),
            }),
          }),
        })
      )
    })
  })
})
