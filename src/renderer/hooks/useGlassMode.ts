/**
 * Glass Mode Hook
 * 
 * Checks if native liquid glass is supported and applies the .glass-mode
 * class to the HTML element for CSS transparency.
 * 
 * On Windows/Linux or unsupported macOS, falls back to solid backgrounds.
 */

import { useEffect, useState } from 'react'
import { debug } from '@/renderer/lib/debug'

interface GlassPlatformInfo {
    platform: string
    supported: boolean
    enabled: boolean
    reducedTransparency: boolean
}

/**
 * Hook to manage glass mode state
 * Returns whether glass mode is active
 */
export function useGlassMode(): boolean {
    const [isGlassActive, setIsGlassActive] = useState(false)

    useEffect(() => {
        async function initGlassMode() {
            try {
                // Check if glass API is available
                if (!window.api?.glass?.isSupported) {
                    debug.log('[GlassMode] Glass API not available')
                    return
                }

                const supported = await window.api.glass.isSupported()

                if (supported) {
                    // Apply glass mode class to HTML element
                    document.documentElement.classList.add('glass-mode')
                    setIsGlassActive(true)
                    debug.log('[GlassMode] Glass mode enabled')
                } else {
                    // Ensure glass-mode class is removed for fallback
                    document.documentElement.classList.remove('glass-mode')
                    setIsGlassActive(false)
                    debug.log('[GlassMode] Glass not supported, using fallback')
                }
            } catch (error) {
                console.error('[GlassMode] Error initializing glass mode:', error)
                document.documentElement.classList.remove('glass-mode')
                setIsGlassActive(false)
            }
        }

        initGlassMode()

        // Cleanup on unmount
        return () => {
            document.documentElement.classList.remove('glass-mode')
        }
    }, [])

    return isGlassActive
}

/**
 * Hook to get detailed glass platform info
 */
export function useGlassPlatformInfo(): GlassPlatformInfo | null {
    const [info, setInfo] = useState<GlassPlatformInfo | null>(null)

    useEffect(() => {
        async function fetchInfo() {
            try {
                if (!window.api?.glass?.getPlatformInfo) {
                    return
                }
                const platformInfo = await window.api.glass.getPlatformInfo()
                setInfo(platformInfo)
            } catch (error) {
                console.error('[GlassMode] Error fetching platform info:', error)
            }
        }

        fetchInfo()
    }, [])

    return info
}

export default useGlassMode
