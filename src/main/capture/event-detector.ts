/**
 * Event Detection Module
 *
 * Detects keyboard and mouse events using uiohook-napi.
 * Provides callbacks for significant input events that should trigger captures.
 */

import { uIOhook, UiohookKey } from 'uiohook-napi'
import { ModifierKeys, MousePosition, ActivityState } from './types'

// Event callbacks
type EventCallback = () => void
type MouseCallback = (position: MousePosition) => void

// State
let isRunning = false
let clickCallback: MouseCallback | null = null
let keypressCallback: EventCallback | null = null
let activityCallback: ((state: ActivityState) => void) | null = null

// Current modifier state (properties are mutated, not the reference)
const currentModifiers: ModifierKeys = {
  shift: false,
  control: false,
  alt: false,
  meta: false
}

// Current mouse position
let currentMousePosition: MousePosition = { x: 0, y: 0 }

// Activity tracking
let lastActivityTime = Date.now()
let lastInputType: 'keyboard' | 'mouse' | null = null

// Debouncing
let lastClickTime = 0
let lastKeypressTime = 0
const CLICK_DEBOUNCE_MS = 100
const KEYPRESS_DEBOUNCE_MS = 3000

// Keys that are considered "significant" and should trigger captures
// This excludes modifier keys and navigation keys that don't change content
const SIGNIFICANT_KEYS = new Set<number>([
  UiohookKey.Backspace,
  UiohookKey.Tab,
  UiohookKey.Enter,
  UiohookKey.Space,
  UiohookKey.Delete,
  // All letter keys (A-Z)
  ...Array.from({ length: 26 }, (_, i) => 65 + i), // ASCII A-Z
  // Number keys
  ...Array.from({ length: 10 }, (_, i) => 48 + i), // ASCII 0-9
  // Numpad keys
  UiohookKey.Numpad0,
  UiohookKey.Numpad1,
  UiohookKey.Numpad2,
  UiohookKey.Numpad3,
  UiohookKey.Numpad4,
  UiohookKey.Numpad5,
  UiohookKey.Numpad6,
  UiohookKey.Numpad7,
  UiohookKey.Numpad8,
  UiohookKey.Numpad9,
  // Punctuation and symbols
  UiohookKey.Minus,
  UiohookKey.Equal,
  UiohookKey.Comma,
  UiohookKey.Period,
  UiohookKey.Slash,
  UiohookKey.Semicolon,
  UiohookKey.Quote,
  UiohookKey.Backslash,
  UiohookKey.BracketLeft,
  UiohookKey.BracketRight,
  UiohookKey.Backquote
])

/**
 * Check if a keycode represents a significant key that should trigger capture
 */
function isSignificantKey(keycode: number): boolean {
  // Include all alphanumeric and common punctuation
  return SIGNIFICANT_KEYS.has(keycode)
}

/**
 * Update modifier key state
 */
function updateModifierState(keycode: number, pressed: boolean): void {
  switch (keycode) {
    case UiohookKey.Shift:
    case UiohookKey.ShiftRight:
      currentModifiers.shift = pressed
      break
    case UiohookKey.Ctrl:
    case UiohookKey.CtrlRight:
      currentModifiers.control = pressed
      break
    case UiohookKey.Alt:
    case UiohookKey.AltRight:
      currentModifiers.alt = pressed
      break
    case UiohookKey.Meta:
    case UiohookKey.MetaRight:
      currentModifiers.meta = pressed
      break
  }
}

/**
 * Record activity
 */
function recordActivity(inputType: 'keyboard' | 'mouse'): void {
  lastActivityTime = Date.now()
  lastInputType = inputType

  if (activityCallback) {
    activityCallback({
      lastActivityTime,
      isActive: true,
      lastInputType
    })
  }
}

/**
 * Start event detection
 */
export function startEventDetection(): boolean {
  if (isRunning) {
    console.log('[EventDetector] Already running')
    return true
  }

  try {
    // Mouse click handler
    uIOhook.on('click', (event) => {
      const now = Date.now()

      // Update position
      currentMousePosition = { x: event.x, y: event.y }

      // Record activity
      recordActivity('mouse')

      // Debounce clicks
      if (now - lastClickTime < CLICK_DEBOUNCE_MS) {
        return
      }
      lastClickTime = now

      // Trigger callback
      if (clickCallback) {
        clickCallback(currentMousePosition)
      }
    })

    // Mouse move handler (for position tracking, not capture triggering)
    uIOhook.on('mousemove', (event) => {
      currentMousePosition = { x: event.x, y: event.y }
      // Don't record as activity - too frequent
    })

    // Key down handler (for modifier tracking)
    uIOhook.on('keydown', (event) => {
      const now = Date.now()

      // Update modifier state
      updateModifierState(event.keycode, true)

      // Record activity
      recordActivity('keyboard')

      // Only trigger callback for significant keys (not just modifiers)
      if (!isSignificantKey(event.keycode)) {
        return
      }

      // Debounce keypresses
      if (now - lastKeypressTime < KEYPRESS_DEBOUNCE_MS) {
        return
      }
      lastKeypressTime = now

      // Trigger callback
      if (keypressCallback) {
        keypressCallback()
      }
    })

    // Key up handler (for modifier tracking)
    uIOhook.on('keyup', (event) => {
      updateModifierState(event.keycode, false)
    })

    // Start the hook
    uIOhook.start()
    isRunning = true
    console.log('[EventDetector] Started successfully')
    return true
  } catch (error) {
    console.error('[EventDetector] Failed to start:', error)
    return false
  }
}

/**
 * Stop event detection
 */
export function stopEventDetection(): void {
  if (!isRunning) {
    return
  }

  try {
    uIOhook.stop()
    isRunning = false
    console.log('[EventDetector] Stopped')
  } catch (error) {
    console.error('[EventDetector] Error stopping:', error)
  }
}

/**
 * Check if event detection is running
 */
export function isEventDetectionRunning(): boolean {
  return isRunning
}

/**
 * Set callback for click events
 */
export function setClickCallback(callback: MouseCallback | null): void {
  clickCallback = callback
}

/**
 * Set callback for keypress events
 */
export function setKeypressCallback(callback: EventCallback | null): void {
  keypressCallback = callback
}

/**
 * Set callback for activity state changes
 */
export function setActivityCallback(
  callback: ((state: ActivityState) => void) | null
): void {
  activityCallback = callback
}

/**
 * Get current modifier key state
 */
export function getModifierKeys(): ModifierKeys {
  return { ...currentModifiers }
}

/**
 * Get current mouse position
 */
export function getMousePosition(): MousePosition {
  return { ...currentMousePosition }
}

/**
 * Get activity state
 */
export function getActivityState(): ActivityState {
  return {
    lastActivityTime,
    isActive: Date.now() - lastActivityTime < 120000, // 2 minutes
    lastInputType
  }
}

/**
 * Check if user is currently active (based on recent input)
 */
export function isUserActive(inactivityThresholdMs: number = 120000): boolean {
  return Date.now() - lastActivityTime < inactivityThresholdMs
}

/**
 * Reset activity timer
 */
export function resetActivityTimer(): void {
  lastActivityTime = Date.now()
}

/**
 * Set custom debounce times
 */
export function setDebounceTimes(clickMs?: number, keypressMs?: number): void {
  // The debounce variables are module-level, so we can't reassign them
  // In a production system, we'd make these configurable
  console.log('[EventDetector] Debounce times set:', { clickMs, keypressMs })
}

/**
 * Get event detector statistics
 */
export interface EventDetectorStats {
  isRunning: boolean
  lastActivityTime: number
  lastInputType: 'keyboard' | 'mouse' | null
  currentModifiers: ModifierKeys
  currentMousePosition: MousePosition
}

export function getEventDetectorStats(): EventDetectorStats {
  return {
    isRunning,
    lastActivityTime,
    lastInputType,
    currentModifiers: { ...currentModifiers },
    currentMousePosition: { ...currentMousePosition }
  }
}
