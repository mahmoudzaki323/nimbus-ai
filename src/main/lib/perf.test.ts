/**
 * Performance Instrumentation Tests
 *
 * Tests timeAsync, timeSync, PerfTimer, and isPerfEnabled in both
 * enabled (NIMBUS_PERF=1) and disabled modes.
 *
 * Since `enabled` is read at module load, we use vi.resetModules() +
 * dynamic import() in beforeEach to re-import with different env vars.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mockDebug = vi.fn()

vi.mock('./logger', () => ({
  createLogger: vi.fn(() => ({
    debug: mockDebug,
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}))

// ============================================================================
// Types for dynamic import
// ============================================================================

type PerfModule = typeof import('./perf')

// ============================================================================
// Enabled Mode (NIMBUS_PERF=1)
// ============================================================================

describe('perf (enabled, NIMBUS_PERF=1)', () => {
  let perf: PerfModule

  beforeEach(async () => {
    vi.resetModules()
    mockDebug.mockClear()
    process.env.NIMBUS_PERF = '1'
    perf = await import('./perf')
  })

  afterEach(() => {
    delete process.env.NIMBUS_PERF
  })

  // =========================================================================
  // isPerfEnabled
  // =========================================================================

  describe('isPerfEnabled', () => {
    it('returns true when NIMBUS_PERF=1', () => {
      expect(perf.isPerfEnabled()).toBe(true)
    })
  })

  // =========================================================================
  // timeAsync
  // =========================================================================

  describe('timeAsync', () => {
    it('returns the correct value from the async function', async () => {
      const result = await perf.timeAsync('test.async', async () => 42)
      expect(result).toBe(42)
    })

    it('calls log.debug with op name and ms', async () => {
      await perf.timeAsync('test.op', async () => 'hello')

      expect(mockDebug).toHaveBeenCalledTimes(1)
      const [data, message] = mockDebug.mock.calls[0]
      expect(data.op).toBe('test.op')
      expect(typeof data.ms).toBe('number')
      expect(data.ms).toBeGreaterThanOrEqual(0)
      expect(message).toMatch(/^perf test\.op=/)
    })

    it('propagates errors from the async function', async () => {
      const error = new Error('async boom')
      await expect(
        perf.timeAsync('test.throw', async () => {
          throw error
        })
      ).rejects.toThrow('async boom')
    })

    it('still logs even when the async function throws', async () => {
      try {
        await perf.timeAsync('test.throw.log', async () => {
          throw new Error('fail')
        })
      } catch {
        // expected
      }

      expect(mockDebug).toHaveBeenCalledTimes(1)
      expect(mockDebug.mock.calls[0][0].op).toBe('test.throw.log')
    })
  })

  // =========================================================================
  // timeSync
  // =========================================================================

  describe('timeSync', () => {
    it('returns the correct value from the sync function', () => {
      const result = perf.timeSync('test.sync', () => 'synced')
      expect(result).toBe('synced')
    })

    it('calls log.debug with op name and ms', () => {
      perf.timeSync('test.hash', () => Buffer.alloc(0))

      expect(mockDebug).toHaveBeenCalledTimes(1)
      const [data, message] = mockDebug.mock.calls[0]
      expect(data.op).toBe('test.hash')
      expect(typeof data.ms).toBe('number')
      expect(message).toMatch(/^perf test\.hash=/)
    })

    it('propagates errors from the sync function', () => {
      expect(() =>
        perf.timeSync('test.sync.throw', () => {
          throw new Error('sync boom')
        })
      ).toThrow('sync boom')
    })

    it('still logs even when the sync function throws', () => {
      try {
        perf.timeSync('test.sync.throw.log', () => {
          throw new Error('fail')
        })
      } catch {
        // expected
      }

      expect(mockDebug).toHaveBeenCalledTimes(1)
      expect(mockDebug.mock.calls[0][0].op).toBe('test.sync.throw.log')
    })
  })

  // =========================================================================
  // PerfTimer
  // =========================================================================

  describe('PerfTimer', () => {
    it('logs total duration and span data on end()', () => {
      const timer = perf.PerfTimer.start('capture.total')
      timer.mark('screenshot')
      timer.mark('privacy')
      timer.end()

      expect(mockDebug).toHaveBeenCalledTimes(1)
      const [data, message] = mockDebug.mock.calls[0]

      expect(data.op).toBe('capture.total')
      expect(typeof data.ms).toBe('number')
      expect(data.ms).toBeGreaterThanOrEqual(0)
      expect(data.spans).toHaveProperty('screenshot')
      expect(data.spans).toHaveProperty('privacy')
      expect(typeof data.spans.screenshot).toBe('number')
      expect(typeof data.spans.privacy).toBe('number')
      expect(message).toMatch(/^perf capture\.total=/)
      expect(message).toContain('screenshot=')
      expect(message).toContain('privacy=')
    })

    it('end() is idempotent — calling twice does not log twice', () => {
      const timer = perf.PerfTimer.start('test.idempotent')
      timer.mark('step1')
      timer.end()
      timer.end()

      expect(mockDebug).toHaveBeenCalledTimes(1)
    })

    it('logs without spans when no marks are recorded', () => {
      const timer = perf.PerfTimer.start('test.nospans')
      timer.end()

      expect(mockDebug).toHaveBeenCalledTimes(1)
      const [data, message] = mockDebug.mock.calls[0]
      expect(data.op).toBe('test.nospans')
      expect(data.spans).toEqual({})
      expect(message).not.toContain('(')
    })

    it('ignores marks after end()', () => {
      const timer = perf.PerfTimer.start('test.afterend')
      timer.mark('before')
      timer.end()
      timer.mark('after') // should be ignored

      expect(mockDebug).toHaveBeenCalledTimes(1)
      const [data] = mockDebug.mock.calls[0]
      expect(data.spans).not.toHaveProperty('after')
    })
  })
})

// ============================================================================
// Disabled Mode (no NIMBUS_PERF)
// ============================================================================

describe('perf (disabled, no NIMBUS_PERF)', () => {
  let perf: PerfModule

  beforeEach(async () => {
    vi.resetModules()
    mockDebug.mockClear()
    delete process.env.NIMBUS_PERF
    perf = await import('./perf')
  })

  // =========================================================================
  // isPerfEnabled
  // =========================================================================

  describe('isPerfEnabled', () => {
    it('returns false when NIMBUS_PERF is not set', () => {
      expect(perf.isPerfEnabled()).toBe(false)
    })
  })

  // =========================================================================
  // timeAsync (disabled)
  // =========================================================================

  describe('timeAsync', () => {
    it('acts as a passthrough — calls fn and returns value', async () => {
      const fn = vi.fn(async () => 'result')
      const result = await perf.timeAsync('noop.async', fn)

      expect(fn).toHaveBeenCalledTimes(1)
      expect(result).toBe('result')
    })

    it('does not log anything', async () => {
      await perf.timeAsync('noop.async.nolog', async () => 99)
      expect(mockDebug).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // timeSync (disabled)
  // =========================================================================

  describe('timeSync', () => {
    it('acts as a passthrough — calls fn and returns value', () => {
      const fn = vi.fn(() => 'sync-result')
      const result = perf.timeSync('noop.sync', fn)

      expect(fn).toHaveBeenCalledTimes(1)
      expect(result).toBe('sync-result')
    })

    it('does not log anything', () => {
      perf.timeSync('noop.sync.nolog', () => 0)
      expect(mockDebug).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // PerfTimer (disabled)
  // =========================================================================

  describe('PerfTimer', () => {
    it('returns a no-op timer that does not throw', () => {
      const timer = perf.PerfTimer.start('noop.timer')
      expect(() => {
        timer.mark('step1')
        timer.mark('step2')
        timer.end()
      }).not.toThrow()
    })

    it('does not log anything', () => {
      const timer = perf.PerfTimer.start('noop.timer.nolog')
      timer.mark('a')
      timer.end()
      expect(mockDebug).not.toHaveBeenCalled()
    })
  })
})
