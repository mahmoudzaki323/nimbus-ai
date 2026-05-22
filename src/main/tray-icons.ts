import { nativeImage, NativeImage } from 'electron'

/**
 * Tray icon states for Nimbus
 *
 * All states use the Nimbus split-circle logo as a macOS template image.
 * Template images are black PNGs that macOS automatically inverts for
 * dark menu bars. The 32x32 @2x version is used for crisp Retina display.
 */

export type TrayIconState = 'recording' | 'paused' | 'syncing' | 'error'

// Nimbus split-circle logo as 32x32 PNG (@2x for 16pt menu bar icon).
// Black fill — macOS template image rendering handles light/dark automatically.
const LOGO_PNG_BASE64_2X =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAACXBIWXMAAAsTAAALEwEAmpwYAAABOElEQVR4nO2XTU4CQRBGX+AMoFcR5gbCCUxUUOAM7uZqCrg1/txFTSRtKimTyaR/h+l2w0tqM5t6PV919wycSOMMmAMboKIQQ2AJ7IEDYLTqEs0r4KPR1JQUuAe+Hc3bAiK61njGfTS/9TS2CdSN5xLTDlhofMlUgZWHBJr1DkxTmg89mXcRMLqYu1iBZWTzFIG/khkJ8pxRQN7EJHTIHDIKSL35BnOe0LyrgNEdZmVTSGDrEngoJCAxn9sE1oUEpGb/OQPGtSXHwE8hAYnbyq6QwMolsCgkcOkSGAAvmQUk5hEepj3ehrZ6JIKbjALXRHIFfPYs8KoxRzPRC6QPgS/ggg4M9ALZts6JVAHn1kthpMfoqvVfUAdWLh86Wak9mXd67ccISExPupOSBu4YKo1lFjpkTtDiFwngwAQFWCZtAAAAAElFTkSuQmCC'

/**
 * Create a native image for the given tray icon state.
 * All states use the Nimbus logo; state is communicated via context menu.
 */
const iconCache = new Map<TrayIconState, NativeImage>()

export function createTrayIcon(state: TrayIconState): NativeImage {
  const cached = iconCache.get(state)
  if (cached) return cached

  const pngBuffer = Buffer.from(LOGO_PNG_BASE64_2X, 'base64')
  const image = nativeImage.createFromBuffer(pngBuffer, { scaleFactor: 2.0 })

  if (image.isEmpty()) {
    console.error('[TrayIcons] Failed to create image from PNG buffer for state:', state)
  }

  // Set as template image for macOS (adapts to dark mode)
  image.setTemplateImage(true)

  iconCache.set(state, image)
  return image
}

/**
 * Get all tray icons as a map
 */
export function getAllTrayIcons(): Map<TrayIconState, NativeImage> {
  const icons = new Map<TrayIconState, NativeImage>()

  const states: TrayIconState[] = ['recording', 'paused', 'syncing', 'error']
  for (const state of states) {
    icons.set(state, createTrayIcon(state))
  }

  return icons
}
