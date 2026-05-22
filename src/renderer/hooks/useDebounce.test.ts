import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useDebounce } from './useDebounce'

describe('useDebounce', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns initial value immediately', () => {
    const { result } = renderHook(() => useDebounce('hello', 300))
    expect(result.current).toBe('hello')
  })

  it('does not update value before delay elapses', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: 'hello', delay: 300 } }
    )

    rerender({ value: 'world', delay: 300 })

    act(() => {
      vi.advanceTimersByTime(200)
    })

    expect(result.current).toBe('hello')
  })

  it('updates value after delay elapses', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: 'hello', delay: 300 } }
    )

    rerender({ value: 'world', delay: 300 })

    act(() => {
      vi.advanceTimersByTime(300)
    })

    expect(result.current).toBe('world')
  })

  it('resets timer on rapid value changes', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: 'a', delay: 300 } }
    )

    rerender({ value: 'b', delay: 300 })
    act(() => { vi.advanceTimersByTime(100) })

    rerender({ value: 'c', delay: 300 })
    act(() => { vi.advanceTimersByTime(100) })

    rerender({ value: 'd', delay: 300 })
    act(() => { vi.advanceTimersByTime(100) })

    // Only 100ms since last change, should still be 'a'
    expect(result.current).toBe('a')

    act(() => { vi.advanceTimersByTime(200) })

    // Now 300ms since last change, should be 'd'
    expect(result.current).toBe('d')
  })

  it('uses default delay of 300ms', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value),
      { initialProps: { value: 'initial' } }
    )

    rerender({ value: 'updated' })

    act(() => { vi.advanceTimersByTime(299) })
    expect(result.current).toBe('initial')

    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current).toBe('updated')
  })

  it('cleans up timer on unmount', () => {
    const { result, rerender, unmount } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: 'hello', delay: 300 } }
    )

    rerender({ value: 'world', delay: 300 })
    unmount()

    act(() => { vi.advanceTimersByTime(500) })

    // After unmount, the last returned value should be the initial one
    expect(result.current).toBe('hello')
  })

  it('works with non-string types', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: 42, delay: 200 } }
    )

    rerender({ value: 99, delay: 200 })

    act(() => { vi.advanceTimersByTime(200) })
    expect(result.current).toBe(99)
  })

  it('handles delay change', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: 'hello', delay: 300 } }
    )

    // Change both value and delay
    rerender({ value: 'world', delay: 100 })

    act(() => { vi.advanceTimersByTime(100) })
    expect(result.current).toBe('world')
  })

  it('handles object values', () => {
    const obj1 = { name: 'Alice' }
    const obj2 = { name: 'Bob' }

    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: obj1, delay: 300 } }
    )

    rerender({ value: obj2, delay: 300 })

    act(() => { vi.advanceTimersByTime(300) })
    expect(result.current).toEqual({ name: 'Bob' })
  })
})
