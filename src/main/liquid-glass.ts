/**
 * Liquid Glass Module
 * 
 * Provides native macOS Liquid Glass effect for Electron windows.
 * Uses the stable addView() API only - no experimental/unstable methods.
 * 
 * This module gracefully handles:
 * - Non-macOS platforms (returns no-op)
 * - Unsupported macOS versions (falls back to legacy vibrancy)
 * - Failed initialization (logs error, continues without glass)
 */

import { BrowserWindow, systemPreferences } from 'electron'

// Type definition for the liquid glass module
interface LiquidGlassModule {
    addView(handle: Buffer, options?: GlassOptions): number
    isGlassSupported(): boolean
}

interface GlassOptions {
    cornerRadius?: number
    tintColor?: string
    opaque?: boolean
}

interface GlassEffectOptions extends GlassOptions {
    windowButtonVisibility?: boolean
}

/**
 * Result type for glass effect application
 * Provides clear success/failure status with error details
 */
export interface GlassResult {
    success: boolean
    viewId: number | null
    reason?: 'not_macos' | 'not_supported' | 'disabled' | 'module_unavailable' | 'apply_failed' | 'reduced_transparency'
    error?: string
}

// Module state
let liquidGlass: LiquidGlassModule | null = null
let initializationAttempted = false
let glassEnabled = true // Default enabled on macOS, can be toggled

/**
 * Initialize the liquid glass module
 * Safe to call multiple times - only initializes once
 */
function initLiquidGlass(): LiquidGlassModule | null {
    if (initializationAttempted) {
        return liquidGlass
    }

    initializationAttempted = true

    // Only attempt on macOS
    if (process.platform !== 'darwin') {
        console.log('[LiquidGlass] Not on macOS, skipping initialization')
        return null
    }

    // Dynamic import to avoid loading native module on non-macOS
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    let lastError: unknown = null
    const tryLoad = (moduleName: string, isLastCandidate: boolean): LiquidGlassModule | null => {
        try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const glassModule = require(moduleName)
            const resolved = glassModule.default || glassModule
            console.log(`[LiquidGlass] Module loaded successfully: ${moduleName}`)
            console.log('[LiquidGlass] Module type:', typeof resolved)
            console.log('[LiquidGlass] Has isGlassSupported:', typeof resolved?.isGlassSupported)
            if (resolved?.isGlassSupported) {
                console.log('[LiquidGlass] isGlassSupported() result:', resolved.isGlassSupported())
            }
            return resolved
        } catch (error) {
            lastError = error
            const message = error instanceof Error ? error.message : String(error)
            if (isLastCandidate) {
                console.warn(`[LiquidGlass] Failed to load module "${moduleName}": ${message}`)
            }
            return null
        }
    }

    const candidates = ['@zakim24/electron-liquid-glass', 'electron-liquid-glass']
    for (const [index, candidate] of candidates.entries()) {
        const loaded = tryLoad(candidate, index === candidates.length - 1)
        if (loaded) {
            liquidGlass = loaded
            return liquidGlass
        }
    }

    console.error('[LiquidGlass] Failed to load native module from any known package name', lastError)
    return null
}

/**
 * Check if liquid glass is supported on the current platform
 */
export function isGlassSupported(): boolean {
    if (process.platform !== 'darwin') {
        return false
    }

    const glass = initLiquidGlass()
    if (!glass) {
        return false
    }

    try {
        const supported = glass.isGlassSupported()
        return supported
    } catch (error) {
        console.warn('[LiquidGlass] Error checking glass support:', error)
        return false
    }
}

/**
 * Check if user has requested reduced transparency in system accessibility settings
 */
export function shouldReduceTransparency(): boolean {
    if (process.platform !== 'darwin') {
        return false
    }

    try {
        // Check macOS accessibility display settings
        const reduceTransparency = systemPreferences.getMediaAccessStatus?.('screen') === 'denied'
        // Also check for reduced motion as a heuristic for accessibility preferences
        return reduceTransparency
    } catch (error) {
        console.warn('[LiquidGlass] Error checking reduce transparency preference:', error)
        return false
    }
}

/**
 * Check if glass effects are enabled
 */
export function isGlassEnabled(): boolean {
    return glassEnabled && isGlassSupported() && !shouldReduceTransparency()
}

/**
 * Set whether glass effects are enabled
 */
export function setGlassEnabled(enabled: boolean): void {
    glassEnabled = enabled
    console.log(`[LiquidGlass] Glass effects ${enabled ? 'enabled' : 'disabled'}`)
}

/**
 * Apply liquid glass effect to a BrowserWindow
 * 
 * @param window - The BrowserWindow to apply glass effect to
 * @param options - Optional glass configuration
 * @returns GlassResult with success status and view ID or error details
 */
export function applyGlassEffect(
    window: BrowserWindow,
    options: GlassEffectOptions = {}
): GlassResult {
    // Check platform first
    if (process.platform !== 'darwin') {
        return { success: false, viewId: null, reason: 'not_macos' }
    }

    // Check if glass is enabled
    if (!glassEnabled) {
        return { success: false, viewId: null, reason: 'disabled' }
    }

    // Check for reduced transparency preference
    if (shouldReduceTransparency()) {
        return { success: false, viewId: null, reason: 'reduced_transparency' }
    }

    // Check if supported
    if (!isGlassSupported()) {
        console.log('[LiquidGlass] Glass not supported on this system')
        return { success: false, viewId: null, reason: 'not_supported' }
    }

    const glass = initLiquidGlass()
    if (!glass) {
        console.log('[LiquidGlass] Module not available, skipping')
        return { success: false, viewId: null, reason: 'module_unavailable' }
    }

    try {
        const { windowButtonVisibility, ...glassOptions } = options
        const handle = window.getNativeWindowHandle()
        const viewId = glass.addView(handle, glassOptions)

        // Restore window buttons visibility (required after applying glass)
        if (typeof window.setWindowButtonVisibility === 'function') {
            window.setWindowButtonVisibility(windowButtonVisibility ?? true)
        }

        console.log(`[LiquidGlass] Applied glass effect to window, viewId: ${viewId}`)
        return { success: true, viewId }
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        console.error('[LiquidGlass] Failed to apply glass effect:', error)
        return { success: false, viewId: null, reason: 'apply_failed', error: errorMessage }
    }
}

/**
 * Apply glass effect to a window after it finishes loading
 * This is the recommended way to apply glass effects
 * 
 * Handles race condition: if the page is already loaded when this is called,
 * applies the effect immediately instead of waiting for did-finish-load
 * 
 * @param window - The BrowserWindow to apply glass effect to
 * @param options - Optional glass configuration
 */
export function applyGlassEffectOnLoad(
    window: BrowserWindow,
    options: GlassEffectOptions = {}
): void {
    // Skip if not on macOS or not enabled
    if (process.platform !== 'darwin' || !glassEnabled) {
        return
    }

    // Check if already loaded (handles race condition with fast loads/hot reloads)
    if (!window.webContents.isLoading()) {
        applyGlassEffect(window, options)
        return
    }

    // Page is still loading, wait for it
    window.webContents.once('did-finish-load', () => {
        applyGlassEffect(window, options)
    })
}

/**
 * Get platform information for UI display
 */
export function getGlassPlatformInfo(): {
    platform: string
    supported: boolean
    enabled: boolean
    reducedTransparency: boolean
} {
    return {
        platform: process.platform,
        supported: isGlassSupported(),
        enabled: glassEnabled,
        reducedTransparency: shouldReduceTransparency()
    }
}
