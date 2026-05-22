/**
 * useTheme Hook
 * 
 * Applies theme based on user settings (system, dark, light)
 * Updates document classList to toggle dark/light mode
 */

import { useEffect } from 'react'
import { useSettingsStore } from '@/renderer/stores/settings-store'

export function useTheme() {
    const theme = useSettingsStore((state) => state.theme)

    useEffect(() => {
        const root = document.documentElement

        const applyTheme = (isDark: boolean) => {
            if (isDark) {
                root.classList.add('dark')
                root.classList.remove('light')
            } else {
                root.classList.remove('dark')
                root.classList.add('light')
            }
        }

        if (theme === 'system') {
            // Use system preference
            const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
            applyTheme(mediaQuery.matches)

            // Listen for system theme changes
            const handler = (e: MediaQueryListEvent) => applyTheme(e.matches)
            mediaQuery.addEventListener('change', handler)
            return () => mediaQuery.removeEventListener('change', handler)
        } else {
            // Use explicit theme
            applyTheme(theme === 'dark')
        }
    }, [theme])

    return theme
}
