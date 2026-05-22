import { describe, it, expect } from 'vitest'
import { resolveTemporalFilter, buildTemporalWhere } from './mcp.js'

describe('resolveTemporalFilter', () => {
  it('returns empty filter when no inputs provided', () => {
    const result = resolveTemporalFilter({})
    expect(result).toEqual({})
  })

  it('converts last_days to after Date', () => {
    const before = Date.now()
    const result = resolveTemporalFilter({ last_days: 7 })
    const after = Date.now()

    expect(result.after).toBeInstanceOf(Date)
    // The computed date should be approximately 7 days ago
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
    expect(result.after!.getTime()).toBeGreaterThanOrEqual(before - sevenDaysMs)
    expect(result.after!.getTime()).toBeLessThanOrEqual(after - sevenDaysMs)
    expect(result.before).toBeUndefined()
  })

  it('last_days overrides after when both provided', () => {
    const result = resolveTemporalFilter({
      last_days: 3,
      after: '2020-01-01T00:00:00Z',
    })

    // last_days wins — after should be ~3 days ago, not 2020
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000
    expect(result.after!.getTime()).toBeGreaterThan(Date.now() - threeDaysMs - 1000)
    expect(result.after!.getTime()).toBeLessThanOrEqual(Date.now() - threeDaysMs + 1000)
  })

  it('converts after ISO string to Date', () => {
    const result = resolveTemporalFilter({ after: '2026-02-01T00:00:00Z' })

    expect(result.after).toBeInstanceOf(Date)
    expect(result.after!.toISOString()).toBe('2026-02-01T00:00:00.000Z')
    expect(result.before).toBeUndefined()
  })

  it('converts before ISO string to Date', () => {
    const result = resolveTemporalFilter({ before: '2026-02-28T23:59:59Z' })

    expect(result.before).toBeInstanceOf(Date)
    expect(result.before!.toISOString()).toBe('2026-02-28T23:59:59.000Z')
    expect(result.after).toBeUndefined()
  })

  it('handles both after and before together', () => {
    const result = resolveTemporalFilter({
      after: '2026-01-01T00:00:00Z',
      before: '2026-02-01T00:00:00Z',
    })

    expect(result.after).toBeInstanceOf(Date)
    expect(result.before).toBeInstanceOf(Date)
    expect(result.after!.toISOString()).toBe('2026-01-01T00:00:00.000Z')
    expect(result.before!.toISOString()).toBe('2026-02-01T00:00:00.000Z')
  })
})

describe('buildTemporalWhere', () => {
  it('returns empty object when temporal is undefined', () => {
    const result = buildTemporalWhere(undefined)
    expect(result).toEqual({})
  })

  it('returns empty object when no after or before', () => {
    const result = buildTemporalWhere({})
    expect(result).toEqual({})
  })

  it('returns { [field]: { gte } } when only after', () => {
    const after = new Date('2026-02-01T00:00:00Z')
    const result = buildTemporalWhere({ after })

    expect(result).toEqual({
      lastSeenAt: { gte: after },
    })
  })

  it('returns { [field]: { lte } } when only before', () => {
    const before = new Date('2026-02-28T00:00:00Z')
    const result = buildTemporalWhere({ before })

    expect(result).toEqual({
      lastSeenAt: { lte: before },
    })
  })

  it('returns both gte and lte when both present', () => {
    const after = new Date('2026-01-01T00:00:00Z')
    const before = new Date('2026-02-01T00:00:00Z')
    const result = buildTemporalWhere({ after, before })

    expect(result).toEqual({
      lastSeenAt: { gte: after, lte: before },
    })
  })

  it('uses custom field name', () => {
    const after = new Date('2026-01-01T00:00:00Z')
    const result = buildTemporalWhere({ after }, 'createdAt')

    expect(result).toEqual({
      createdAt: { gte: after },
    })
  })

  it('defaults to lastSeenAt field', () => {
    const after = new Date('2026-01-15T00:00:00Z')
    const result = buildTemporalWhere({ after })

    expect(Object.keys(result)).toEqual(['lastSeenAt'])
  })
})
