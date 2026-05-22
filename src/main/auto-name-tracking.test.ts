/**
 * Auto-Name Tracking Tests
 *
 * Tests the in-memory Set that tracks which workflow sessions were auto-named.
 * Pure state module with no external dependencies — no mocking needed.
 */

import { describe, it, expect, afterEach } from 'vitest'
import {
  markSessionAutoNamed,
  isSessionAutoNamed,
  markSessionUserNamed,
  clearAutoNamedTracking,
} from './auto-name-tracking'

describe('auto-name-tracking', () => {
  // Use unique session IDs per test to avoid cross-test pollution from the
  // module-level Set. Clean up any IDs added during each test as a safety net.
  const usedIds: string[] = []

  function uniqueId(label: string): string {
    const id = `test-${label}-${Date.now()}-${Math.random()}`
    usedIds.push(id)
    return id
  }

  afterEach(() => {
    for (const id of usedIds) {
      clearAutoNamedTracking(id)
    }
    usedIds.length = 0
  })

  it('markSessionAutoNamed adds session to tracked set', () => {
    const id = uniqueId('add')
    markSessionAutoNamed(id)
    expect(isSessionAutoNamed(id)).toBe(true)
  })

  it('isSessionAutoNamed returns true for auto-named session', () => {
    const id = uniqueId('check-true')
    markSessionAutoNamed(id)
    expect(isSessionAutoNamed(id)).toBe(true)
  })

  it('isSessionAutoNamed returns false for unknown session', () => {
    const id = uniqueId('unknown')
    expect(isSessionAutoNamed(id)).toBe(false)
  })

  it('markSessionUserNamed removes session from tracked set', () => {
    const id = uniqueId('user-named')
    markSessionAutoNamed(id)
    expect(isSessionAutoNamed(id)).toBe(true)

    markSessionUserNamed(id)
    expect(isSessionAutoNamed(id)).toBe(false)
  })

  it('clearAutoNamedTracking removes session from tracked set', () => {
    const id = uniqueId('clear')
    markSessionAutoNamed(id)
    expect(isSessionAutoNamed(id)).toBe(true)

    clearAutoNamedTracking(id)
    expect(isSessionAutoNamed(id)).toBe(false)
  })

  it('multiple sessions can be tracked independently', () => {
    const id1 = uniqueId('multi-1')
    const id2 = uniqueId('multi-2')
    const id3 = uniqueId('multi-3')

    markSessionAutoNamed(id1)
    markSessionAutoNamed(id2)

    expect(isSessionAutoNamed(id1)).toBe(true)
    expect(isSessionAutoNamed(id2)).toBe(true)
    expect(isSessionAutoNamed(id3)).toBe(false)

    clearAutoNamedTracking(id1)
    expect(isSessionAutoNamed(id1)).toBe(false)
    expect(isSessionAutoNamed(id2)).toBe(true)
  })

  it('markSessionAutoNamed is idempotent', () => {
    const id = uniqueId('idempotent')
    markSessionAutoNamed(id)
    markSessionAutoNamed(id)
    markSessionAutoNamed(id)

    expect(isSessionAutoNamed(id)).toBe(true)

    // Single clear is enough even after multiple adds
    clearAutoNamedTracking(id)
    expect(isSessionAutoNamed(id)).toBe(false)
  })

  it('clearAutoNamedTracking is safe for non-existent session', () => {
    const id = uniqueId('nonexistent')
    // Should not throw
    expect(() => clearAutoNamedTracking(id)).not.toThrow()
    expect(isSessionAutoNamed(id)).toBe(false)
  })
})
