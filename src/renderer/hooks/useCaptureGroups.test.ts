import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useCaptureGroups, useTimeGroups } from './useCaptureGroups'
import type { TimelineCapture } from '@/renderer/types'

function makeCapture(overrides: Partial<TimelineCapture> = {}): TimelineCapture {
  return {
    id: overrides.id ?? 'cap-1',
    timestamp: overrides.timestamp ?? Date.now(),
    screenshot_path: null,
    active_app: null,
    active_url: null,
    trigger_type: 'periodic',
    mouse_position: null,
    created_at: Date.now(),
    sync_status: 'pending',
    sync_attempts: 0,
    last_sync_attempt: null,
    ...overrides,
  }
}

describe('useCaptureGroups', () => {
  it('returns empty array for empty input', () => {
    const { result } = renderHook(() => useCaptureGroups([]))
    expect(result.current).toEqual([])
  })

  it('groups captures from the same day together', () => {
    const today = new Date()
    today.setHours(10, 0, 0, 0)
    const laterToday = new Date()
    laterToday.setHours(14, 0, 0, 0)

    const captures = [
      makeCapture({ id: 'c1', timestamp: today.getTime() }),
      makeCapture({ id: 'c2', timestamp: laterToday.getTime() }),
    ]

    const { result } = renderHook(() => useCaptureGroups(captures))
    expect(result.current).toHaveLength(1)
    expect(result.current[0].captures).toHaveLength(2)
    expect(result.current[0].label).toBe('Today')
  })

  it('separates captures from different days', () => {
    const today = new Date()
    today.setHours(10, 0, 0, 0)

    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)

    const captures = [
      makeCapture({ id: 'c1', timestamp: today.getTime() }),
      makeCapture({ id: 'c2', timestamp: yesterday.getTime() }),
    ]

    const { result } = renderHook(() => useCaptureGroups(captures))
    expect(result.current).toHaveLength(2)
  })

  it('sorts groups by date descending (newest first)', () => {
    const today = new Date()
    today.setHours(10, 0, 0, 0)

    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)

    const captures = [
      makeCapture({ id: 'c1', timestamp: yesterday.getTime() }),
      makeCapture({ id: 'c2', timestamp: today.getTime() }),
    ]

    const { result } = renderHook(() => useCaptureGroups(captures))
    expect(result.current[0].label).toBe('Today')
    expect(result.current[1].label).toBe('Yesterday')
  })

  it('memoizes result when captures reference is the same', () => {
    const captures = [makeCapture({ id: 'c1' })]
    const { result, rerender } = renderHook(() => useCaptureGroups(captures))
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
  })
})

describe('useTimeGroups', () => {
  it('returns empty array for empty input', () => {
    const { result } = renderHook(() => useTimeGroups([]))
    expect(result.current).toEqual([])
  })

  it('groups captures within 15 minutes together', () => {
    const base = new Date()
    base.setHours(10, 0, 0, 0)

    const captures = [
      makeCapture({ id: 'c1', timestamp: base.getTime() }),
      makeCapture({ id: 'c2', timestamp: base.getTime() + 5 * 60_000 }),
      makeCapture({ id: 'c3', timestamp: base.getTime() + 10 * 60_000 }),
    ]

    const { result } = renderHook(() => useTimeGroups(captures))
    expect(result.current).toHaveLength(1)
    expect(result.current[0].captures).toHaveLength(3)
  })

  it('separates captures more than 15 minutes apart', () => {
    const base = new Date()
    base.setHours(10, 0, 0, 0)

    const captures = [
      makeCapture({ id: 'c1', timestamp: base.getTime() }),
      makeCapture({ id: 'c2', timestamp: base.getTime() + 30 * 60_000 }),
    ]

    const { result } = renderHook(() => useTimeGroups(captures))
    expect(result.current).toHaveLength(2)
  })

  it('assigns time range labels to groups', () => {
    const base = new Date()
    base.setHours(10, 0, 0, 0)

    const captures = [
      makeCapture({ id: 'c1', timestamp: base.getTime() }),
      makeCapture({ id: 'c2', timestamp: base.getTime() + 5 * 60_000 }),
    ]

    const { result } = renderHook(() => useTimeGroups(captures))
    expect(result.current[0].label).toBeTruthy()
    // Label should contain time info
    expect(result.current[0].label).toContain(' - ')
  })

  it('handles single capture', () => {
    const captures = [makeCapture({ id: 'c1' })]
    const { result } = renderHook(() => useTimeGroups(captures))
    expect(result.current).toHaveLength(1)
    expect(result.current[0].captures).toHaveLength(1)
  })
})
