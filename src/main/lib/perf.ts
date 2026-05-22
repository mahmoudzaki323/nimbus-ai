/**
 * Performance Instrumentation (Desktop)
 *
 * Lightweight perf timing utility using Node.js perf_hooks.
 * Logs to Pino via createLogger('perf').
 * Zero-overhead when disabled (guarded by NIMBUS_PERF env var).
 *
 * Usage:
 *   import { timeAsync, timeSync, PerfTimer } from '../lib/perf'
 *
 *   // Simple wrappers
 *   const result = await timeAsync('capture.screenshot', () => captureScreen())
 *   const hash = timeSync('capture.hash', () => calculateFrameHash(buf))
 *
 *   // Manual timer with sub-spans
 *   const timer = PerfTimer.start('capture.total')
 *   timer.mark('screenshot')
 *   await captureScreen()
 *   timer.mark('privacy')
 *   checkPrivacy(...)
 *   timer.mark('storage')
 *   await saveCapture(...)
 *   timer.end()  // Logs: perf capture.total=142ms (screenshot=89ms privacy=3ms storage=50ms)
 */

import { performance } from 'node:perf_hooks'
import { createLogger } from './logger'

// ============================================================================
// Configuration
// ============================================================================

const enabled = process.env.NIMBUS_PERF === '1'

const log = createLogger('perf')

/** Monotonic counter to ensure unique mark names for concurrent operations. */
let counter = 0

// ============================================================================
// Public API — Simple Wrappers
// ============================================================================

/**
 * Time an async function and log its duration.
 * When disabled, acts as a zero-overhead passthrough.
 */
export async function timeAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (!enabled) return fn()

  const id = ++counter
  const startMark = `perf:${name}:${id}:start`
  const endMark = `perf:${name}:${id}:end`
  const measureName = `perf:${name}:${id}`

  performance.mark(startMark)
  try {
    const result = await fn()
    return result
  } finally {
    performance.mark(endMark)
    const measure = performance.measure(measureName, startMark, endMark)
    const ms = Math.round(measure.duration * 100) / 100
    log.debug({ op: name, ms }, `perf ${name}=${ms}ms`)
    performance.clearMarks(startMark)
    performance.clearMarks(endMark)
    performance.clearMeasures(measureName)
  }
}

/**
 * Time a synchronous function and log its duration.
 * When disabled, acts as a zero-overhead passthrough.
 */
export function timeSync<T>(name: string, fn: () => T): T {
  if (!enabled) return fn()

  const id = ++counter
  const startMark = `perf:${name}:${id}:start`
  const endMark = `perf:${name}:${id}:end`
  const measureName = `perf:${name}:${id}`

  performance.mark(startMark)
  try {
    const result = fn()
    return result
  } finally {
    performance.mark(endMark)
    const measure = performance.measure(measureName, startMark, endMark)
    const ms = Math.round(measure.duration * 100) / 100
    log.debug({ op: name, ms }, `perf ${name}=${ms}ms`)
    performance.clearMarks(startMark)
    performance.clearMarks(endMark)
    performance.clearMeasures(measureName)
  }
}

// ============================================================================
// PerfTimer — Manual Timer with Sub-spans
// ============================================================================

/** Interface for the PerfTimer (both real and no-op implementations). */
interface IPerfTimer {
  mark(spanName: string): void
  end(): void
}

/** No-op sentinel returned when perf is disabled. Frozen to prevent modification. */
const noopTimer: IPerfTimer = Object.freeze({
  mark(): void {},
  end(): void {},
})

/**
 * Manual performance timer with sub-span support.
 *
 * @example
 * const timer = PerfTimer.start('capture.total')
 * timer.mark('screenshot')
 * await captureScreen()
 * timer.mark('privacy')
 * checkPrivacy(...)
 * timer.end()
 */
export class PerfTimer implements IPerfTimer {
  private readonly name: string
  private readonly startTime: number
  private lastMarkTime: number
  private readonly spans: { name: string; ms: number }[]
  private ended: boolean

  private constructor(name: string) {
    this.name = name
    this.startTime = performance.now()
    this.lastMarkTime = this.startTime
    this.spans = []
    this.ended = false
  }

  /**
   * Start a new PerfTimer.
   * Returns a no-op sentinel when perf instrumentation is disabled.
   */
  static start(name: string): IPerfTimer {
    if (!enabled) return noopTimer
    return new PerfTimer(name)
  }

  /**
   * Record a span from the previous mark (or start) to now.
   */
  mark(spanName: string): void {
    if (this.ended) return

    const now = performance.now()
    const ms = Math.round((now - this.lastMarkTime) * 100) / 100
    this.spans.push({ name: spanName, ms })
    this.lastMarkTime = now
  }

  /**
   * End the timer and log the total duration + all spans.
   * Idempotent — calling twice has no effect.
   */
  end(): void {
    if (this.ended) return
    this.ended = true

    const totalMs = Math.round((performance.now() - this.startTime) * 100) / 100
    const spanObj: Record<string, number> = {}
    const spanParts: string[] = []

    for (const span of this.spans) {
      spanObj[span.name] = span.ms
      spanParts.push(`${span.name}=${span.ms}ms`)
    }

    const spanStr = spanParts.length > 0 ? ` (${spanParts.join(' ')})` : ''
    log.debug(
      { op: this.name, ms: totalMs, spans: spanObj },
      `perf ${this.name}=${totalMs}ms${spanStr}`
    )
  }
}

// ============================================================================
// Utility
// ============================================================================

/**
 * Check whether performance instrumentation is enabled.
 */
export function isPerfEnabled(): boolean {
  return enabled
}
