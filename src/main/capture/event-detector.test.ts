/**
 * Event Detector Tests
 *
 * Tests click/keypress debounce logic, modifier key tracking,
 * activity detection, and the inactivity threshold (2 min).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Capture registered uIOhook event handlers so we can simulate events.
// Use vi.hoisted so the variable is available inside the vi.mock factory.
const { hookHandlers, mockUIOhook } = vi.hoisted(() => {
  const handlers: Record<string, ((...args: unknown[]) => void)[]> = {}

  const mock = {
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      if (!handlers[event]) handlers[event] = []
      handlers[event].push(handler)
    }),
    start: vi.fn(),
    stop: vi.fn(),
  }

  return { hookHandlers: handlers, mockUIOhook: mock }
})

vi.mock('uiohook-napi', () => {
  // Use the real uiohook-napi key codes. Note: some modifier keycodes overlap
  // with the number key range (48-57) — e.g. Alt=0x38=56, ShiftRight=0x36=54.
  // This is intentional in the real library and the source code handles it.
  const UiohookKey = {
    Backspace: 0x0e,     // 14
    Tab: 0x0f,           // 15
    Enter: 0x1c,         // 28
    Space: 0x39,         // 57
    Delete: 0xe053,      // 57427
    Minus: 0x0c,         // 12
    Equal: 0x0d,         // 13
    Comma: 0x33,         // 51
    Period: 0x34,        // 52
    Slash: 0x35,         // 53
    Semicolon: 0x27,     // 39
    Quote: 0x28,         // 40
    Backslash: 0x2b,     // 43
    BracketLeft: 0x1a,   // 26
    BracketRight: 0x1b,  // 27
    Backquote: 0x29,     // 41
    Numpad0: 0x52,       // 82
    Numpad1: 0x4f,       // 79
    Numpad2: 0x50,       // 80
    Numpad3: 0x51,       // 81
    Numpad4: 0x4b,       // 75
    Numpad5: 0x4c,       // 76
    Numpad6: 0x4d,       // 77
    Numpad7: 0x47,       // 71
    Numpad8: 0x48,       // 72
    Numpad9: 0x49,       // 73
    Shift: 0x2a,         // 42
    ShiftRight: 0x36,    // 54
    Ctrl: 0x1d,          // 29
    CtrlRight: 0xe01d,   // 57373
    Alt: 0x38,           // 56
    AltRight: 0xe038,    // 57400
    Meta: 0xe05b,        // 57435
    MetaRight: 0xe05c,   // 57436
  }

  return {
    UiohookKey,
    uIOhook: mockUIOhook,
  }
})

import {
  startEventDetection,
  stopEventDetection,
  isEventDetectionRunning,
  setClickCallback,
  setKeypressCallback,
  getModifierKeys,
  getMousePosition,
  getActivityState,
  isUserActive,
  resetActivityTimer,
  getEventDetectorStats,
} from './event-detector'

// Helper to fire a simulated event through all registered handlers
function fireEvent(eventName: string, payload: Record<string, unknown>) {
  const handlers = hookHandlers[eventName]
  if (handlers) {
    for (const handler of handlers) {
      handler(payload)
    }
  }
}

describe('Event Detector', () => {
  // Counter to ensure each test starts at a unique, ever-increasing time.
  // This prevents module-level debounce timestamps from a prior test
  // being in the "future" relative to the current test's Date.now().
  let testEpoch = Date.now() + 1_000_000

  beforeEach(() => {
    testEpoch += 1_000_000 // Each test starts 1M ms later than the previous
    vi.useFakeTimers({ now: testEpoch })
    // Clear handlers from previous tests so we don't accumulate duplicates
    for (const key of Object.keys(hookHandlers)) {
      delete hookHandlers[key]
    }
    mockUIOhook.on.mockClear()
    mockUIOhook.start.mockClear()
    mockUIOhook.stop.mockClear()
    // Stop if running from a previous test
    stopEventDetection()
  })

  afterEach(() => {
    stopEventDetection()
    setClickCallback(null)
    setKeypressCallback(null)
    vi.useRealTimers()
  })

  // =========================================================================
  // startEventDetection / stopEventDetection
  // =========================================================================

  describe('start / stop', () => {
    it('starts event detection and sets isRunning to true', () => {
      expect(startEventDetection()).toBe(true)
      expect(isEventDetectionRunning()).toBe(true)
    })

    it('returns true if already running (idempotent)', () => {
      startEventDetection()
      expect(startEventDetection()).toBe(true)
    })

    it('stops event detection', () => {
      startEventDetection()
      stopEventDetection()
      expect(isEventDetectionRunning()).toBe(false)
    })

    it('stop is a no-op when not running', () => {
      expect(() => stopEventDetection()).not.toThrow()
    })
  })

  // =========================================================================
  // Click Debounce (100ms)
  // =========================================================================

  describe('Click Debounce (100ms)', () => {
    it('fires click callback on first click', () => {
      const cb = vi.fn()
      setClickCallback(cb)
      startEventDetection()

      // Advance time well past any leftover debounce from module init
      vi.advanceTimersByTime(200)
      fireEvent('click', { x: 10, y: 20 })
      expect(cb).toHaveBeenCalledTimes(1)
      expect(cb).toHaveBeenCalledWith({ x: 10, y: 20 })
    })

    it('suppresses clicks within 100ms debounce window', () => {
      const cb = vi.fn()
      setClickCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(200)
      fireEvent('click', { x: 10, y: 20 })
      vi.advanceTimersByTime(50) // only 50ms later
      fireEvent('click', { x: 15, y: 25 })
      expect(cb).toHaveBeenCalledTimes(1) // second click suppressed
    })

    it('allows click after 100ms debounce window', () => {
      const cb = vi.fn()
      setClickCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(200)
      fireEvent('click', { x: 10, y: 20 })
      vi.advanceTimersByTime(100) // exactly 100ms
      fireEvent('click', { x: 30, y: 40 })
      expect(cb).toHaveBeenCalledTimes(2)
    })

    it('does not crash if no click callback is set', () => {
      startEventDetection()
      vi.advanceTimersByTime(200)
      expect(() => fireEvent('click', { x: 0, y: 0 })).not.toThrow()
    })
  })

  // =========================================================================
  // Keypress Debounce (3000ms)
  // =========================================================================

  describe('Keypress Debounce (3000ms)', () => {
    it('fires keypress callback on significant key', () => {
      const cb = vi.fn()
      setKeypressCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(3100) // past any leftover debounce
      fireEvent('keydown', { keycode: 65 }) // A
      expect(cb).toHaveBeenCalledTimes(1)
    })

    it('suppresses keypresses within 3000ms debounce window', () => {
      const cb = vi.fn()
      setKeypressCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(3100)
      fireEvent('keydown', { keycode: 65 }) // A
      vi.advanceTimersByTime(2999)
      fireEvent('keydown', { keycode: 66 }) // B
      expect(cb).toHaveBeenCalledTimes(1)
    })

    it('allows keypress after 3000ms debounce window', () => {
      const cb = vi.fn()
      setKeypressCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(3100)
      fireEvent('keydown', { keycode: 65 }) // A
      vi.advanceTimersByTime(3000)
      fireEvent('keydown', { keycode: 66 }) // B
      expect(cb).toHaveBeenCalledTimes(2)
    })

    it('does not fire for modifier-only keys (Shift, Ctrl, Meta)', () => {
      const cb = vi.fn()
      setKeypressCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(3100)
      // Note: Only testing modifiers whose keycodes do NOT overlap with the
      // SIGNIFICANT_KEYS number range (48-57). Alt=0x38=56 and ShiftRight=0x36=54
      // fall within that range and ARE treated as significant keys.
      fireEvent('keydown', { keycode: 42 })    // Shift (0x2a) — not in 48-57
      fireEvent('keydown', { keycode: 29 })    // Ctrl (0x1d) — not in 48-57
      fireEvent('keydown', { keycode: 57435 }) // Meta (0xe05b) — not in 48-57
      expect(cb).not.toHaveBeenCalled()
    })

    it('fires for Enter, Space, Tab, Backspace, Delete', () => {
      const cb = vi.fn()
      setKeypressCallback(cb)
      startEventDetection()

      const significantCodes = [28, 57, 15, 14, 57427] // Enter, Space, Tab, Backspace, Delete (real UiohookKey codes)
      for (let i = 0; i < significantCodes.length; i++) {
        vi.advanceTimersByTime(3100) // past debounce each time
        fireEvent('keydown', { keycode: significantCodes[i] })
      }
      expect(cb).toHaveBeenCalledTimes(5)
    })

    it('fires for number keys', () => {
      const cb = vi.fn()
      setKeypressCallback(cb)
      startEventDetection()

      vi.advanceTimersByTime(3100) // past any leftover debounce
      fireEvent('keydown', { keycode: 48 }) // '0'
      expect(cb).toHaveBeenCalledTimes(1)
    })
  })

  // =========================================================================
  // Modifier Key Tracking
  // =========================================================================

  describe('Modifier Key Tracking', () => {
    it('tracks Shift key press and release', () => {
      startEventDetection()
      fireEvent('keydown', { keycode: 42 }) // Shift
      expect(getModifierKeys().shift).toBe(true)

      fireEvent('keyup', { keycode: 42 })
      expect(getModifierKeys().shift).toBe(false)
    })

    it('tracks Control key press and release', () => {
      startEventDetection()
      fireEvent('keydown', { keycode: 29 }) // Ctrl
      expect(getModifierKeys().control).toBe(true)

      fireEvent('keyup', { keycode: 29 })
      expect(getModifierKeys().control).toBe(false)
    })

    it('tracks Alt key press and release', () => {
      startEventDetection()
      fireEvent('keydown', { keycode: 56 }) // Alt
      expect(getModifierKeys().alt).toBe(true)

      fireEvent('keyup', { keycode: 56 })
      expect(getModifierKeys().alt).toBe(false)
    })

    it('tracks Meta key press and release', () => {
      startEventDetection()
      fireEvent('keydown', { keycode: 57435 }) // Meta (0xe05b)
      expect(getModifierKeys().meta).toBe(true)

      fireEvent('keyup', { keycode: 57435 })
      expect(getModifierKeys().meta).toBe(false)
    })

    it('tracks right-side modifier keys', () => {
      startEventDetection()
      fireEvent('keydown', { keycode: 54 }) // ShiftRight (0x36)
      expect(getModifierKeys().shift).toBe(true)
      fireEvent('keyup', { keycode: 54 })

      fireEvent('keydown', { keycode: 57373 }) // CtrlRight (0xe01d)
      expect(getModifierKeys().control).toBe(true)
      fireEvent('keyup', { keycode: 57373 })

      fireEvent('keydown', { keycode: 57400 }) // AltRight (0xe038)
      expect(getModifierKeys().alt).toBe(true)
      fireEvent('keyup', { keycode: 57400 })

      fireEvent('keydown', { keycode: 57436 }) // MetaRight (0xe05c)
      expect(getModifierKeys().meta).toBe(true)
      fireEvent('keyup', { keycode: 57436 })
    })

    it('getModifierKeys returns a copy (not the internal reference)', () => {
      startEventDetection()
      const mods = getModifierKeys()
      mods.shift = true
      expect(getModifierKeys().shift).toBe(false)
    })
  })

  // =========================================================================
  // Mouse Position Tracking
  // =========================================================================

  describe('Mouse Position Tracking', () => {
    it('updates position on mousemove', () => {
      startEventDetection()
      fireEvent('mousemove', { x: 100, y: 200 })
      expect(getMousePosition()).toEqual({ x: 100, y: 200 })
    })

    it('updates position on click', () => {
      startEventDetection()
      setClickCallback(vi.fn())
      vi.advanceTimersByTime(200)
      fireEvent('click', { x: 300, y: 400 })
      expect(getMousePosition()).toEqual({ x: 300, y: 400 })
    })

    it('getMousePosition returns a copy', () => {
      startEventDetection()
      const pos = getMousePosition()
      pos.x = 999
      expect(getMousePosition().x).not.toBe(999)
    })
  })

  // =========================================================================
  // Activity / Inactivity Detection
  // =========================================================================

  describe('Activity Detection', () => {
    it('records activity on click', () => {
      startEventDetection()
      vi.advanceTimersByTime(200)
      const before = Date.now()
      fireEvent('click', { x: 0, y: 0 })
      const state = getActivityState()
      expect(state.isActive).toBe(true)
      expect(state.lastInputType).toBe('mouse')
      expect(state.lastActivityTime).toBeGreaterThanOrEqual(before)
    })

    it('records activity on keydown', () => {
      startEventDetection()
      vi.advanceTimersByTime(200)
      fireEvent('keydown', { keycode: 65 })
      const state = getActivityState()
      expect(state.isActive).toBe(true)
      expect(state.lastInputType).toBe('keyboard')
    })

    it('does NOT record mousemove as activity', () => {
      startEventDetection()
      resetActivityTimer()
      const timeAfterReset = Date.now()

      vi.advanceTimersByTime(1000)
      fireEvent('mousemove', { x: 50, y: 50 })
      const state = getActivityState()
      expect(state.lastActivityTime).toBeLessThanOrEqual(timeAfterReset)
    })

    it('isUserActive returns false after inactivity threshold (2 min)', () => {
      startEventDetection()
      resetActivityTimer()
      expect(isUserActive()).toBe(true)

      vi.advanceTimersByTime(120_000) // 2 minutes
      expect(isUserActive()).toBe(false)
    })

    it('isUserActive returns true just before inactivity threshold', () => {
      startEventDetection()
      resetActivityTimer()
      vi.advanceTimersByTime(119_999)
      expect(isUserActive()).toBe(true)
    })

    it('isUserActive accepts custom threshold', () => {
      startEventDetection()
      resetActivityTimer()
      vi.advanceTimersByTime(5_000)
      expect(isUserActive(10_000)).toBe(true)
      expect(isUserActive(3_000)).toBe(false)
    })

    it('resetActivityTimer resets the activity clock', () => {
      startEventDetection()
      vi.advanceTimersByTime(150_000) // past threshold
      expect(isUserActive()).toBe(false)

      resetActivityTimer()
      expect(isUserActive()).toBe(true)
    })
  })

  // =========================================================================
  // getEventDetectorStats
  // =========================================================================

  describe('getEventDetectorStats', () => {
    it('returns correct stats when running', () => {
      startEventDetection()
      vi.advanceTimersByTime(200)
      fireEvent('click', { x: 5, y: 10 })

      const stats = getEventDetectorStats()
      expect(stats.isRunning).toBe(true)
      expect(stats.lastInputType).toBe('mouse')
      expect(stats.currentMousePosition).toEqual({ x: 5, y: 10 })
    })

    it('returns correct stats when stopped', () => {
      const stats = getEventDetectorStats()
      expect(stats.isRunning).toBe(false)
    })
  })
})
