import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const successMock = vi.fn((data: unknown, statusCode = 200) => ({
    statusCode,
    headers: {},
    body: JSON.stringify({ data }),
  }))
  const handleErrorMock = vi.fn((error: unknown) => {
    throw error
  })
  const getUsageQuotaMock = vi.fn()
  const enforceRateLimitMock = vi.fn()

  return {
    successMock,
    handleErrorMock,
    getUsageQuotaMock,
    enforceRateLimitMock,
  }
})

vi.mock('../../lib/auth.js', () => ({
  withAuth: (handler: unknown) => handler,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

vi.mock('../../lib/response.js', () => ({
  success: mocks.successMock,
  handleError: mocks.handleErrorMock,
}))

vi.mock('../../lib/quota.js', () => ({
  getUsageQuota: mocks.getUsageQuotaMock,
}))

vi.mock('../../lib/rate-limit.js', () => ({
  enforceRateLimit: mocks.enforceRateLimitMock,
}))

import { handler } from './current.js'

function createEvent(userId = 'user-1'): AuthenticatedEvent {
  return {
    body: null,
    headers: { authorization: 'Bearer token' },
    auth: { userId, email: 'test@example.com', sub: userId },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('getUsageCurrent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-15T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns usage percentage and days remaining for free plan', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 85,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.usedPercent).toBe(42.5) // 85/200 * 100 = 42.5
    expect(parsed.data.quotaExceeded).toBe(false)
    expect(parsed.data.periodStart).toBe('2026-02-01T00:00:00.000Z')
    expect(parsed.data.periodEnd).toBe('2026-02-28T23:59:59.999Z')
    expect(parsed.data.daysRemaining).toBe(14) // 28 - 15 + 1 = 14
  })

  it('returns usage percentage and days remaining for pro plan', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'pro',
      totalCostCents: 300,
      monthlyLimitCents: 600,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.usedPercent).toBe(50.0) // 300/600 * 100 = 50
    expect(parsed.data.quotaExceeded).toBe(false)
  })

  it('caps usage percentage at 100', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 250,
      monthlyLimitCents: 200,
      exceeded: true,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.usedPercent).toBe(100) // Capped at 100
    expect(parsed.data.quotaExceeded).toBe(true)
  })

  it('rounds usage percentage to one decimal place', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 67,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.usedPercent).toBe(33.5) // 67/200 * 100 = 33.5
  })

  it('calculates days remaining correctly at month start', async () => {
    vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'))

    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 0,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.daysRemaining).toBe(28)
  })

  it('calculates days remaining correctly at month end', async () => {
    vi.setSystemTime(new Date('2026-02-28T23:59:00.000Z'))

    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 0,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.daysRemaining).toBe(1)
  })

  it('clamps negative days remaining to 0', async () => {
    vi.setSystemTime(new Date('2026-03-01T00:00:00.000Z'))

    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 0,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.daysRemaining).toBe(0)
  })

  it('enforces rate limit for user', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 0,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    await handler(createEvent('user-123'), ctx)

    expect(mocks.enforceRateLimitMock).toHaveBeenCalledWith('user:usage:user-123')
  })

  it('handles quota exceeded flag correctly', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 200,
      monthlyLimitCents: 200,
      exceeded: true,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.usedPercent).toBe(100)
    expect(parsed.data.quotaExceeded).toBe(true)
  })

  it('handles Stripe billing period with custom dates', async () => {
    vi.setSystemTime(new Date('2026-02-20T12:00:00.000Z'))

    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'pro',
      totalCostCents: 100,
      monthlyLimitCents: 600,
      exceeded: false,
      periodStart: new Date('2026-02-10T00:00:00.000Z'),
      periodEnd: new Date('2026-03-10T00:00:00.000Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.periodStart).toBe('2026-02-10T00:00:00.000Z')
    expect(parsed.data.periodEnd).toBe('2026-03-10T00:00:00.000Z')
    expect(parsed.data.daysRemaining).toBe(18) // Feb 20 12:00 to Mar 10 00:00
  })

  it('returns zero usage when totalCostCents is 0', async () => {
    mocks.getUsageQuotaMock.mockResolvedValue({
      plan: 'free',
      totalCostCents: 0,
      monthlyLimitCents: 200,
      exceeded: false,
      periodStart: new Date('2026-02-01T00:00:00.000Z'),
      periodEnd: new Date('2026-02-28T23:59:59.999Z'),
    })

    const response = await handler(createEvent(), ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.data.usedPercent).toBe(0)
    expect(parsed.data.quotaExceeded).toBe(false)
  })

  it('handles rate limit error', async () => {
    mocks.enforceRateLimitMock.mockRejectedValue(new Error('Rate limit exceeded'))

    await expect(handler(createEvent(), ctx)).rejects.toThrow('Rate limit exceeded')
  })

  it('handles getUsageQuota error', async () => {
    mocks.enforceRateLimitMock.mockResolvedValue(undefined)
    mocks.getUsageQuotaMock.mockRejectedValue(new Error('SSM error'))

    await expect(handler(createEvent(), ctx)).rejects.toThrow('SSM error')
  })
})
