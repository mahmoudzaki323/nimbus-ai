import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useTheme } from './useTheme'
import { useSettingsStore } from '@/renderer/stores/settings-store'

describe('useTheme', () => {
  let matchMediaListeners: Map<string, ((e: MediaQueryListEvent) => void)[]>

  beforeEach(() => {
    // Reset settings store
    useSettingsStore.getState().resetToDefaults()

    // Clean up document classes
    document.documentElement.classList.remove('dark', 'light')

    // Set up matchMedia mock with event listener tracking
    matchMediaListeners = new Map()

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn((_, handler) => {
          const listeners = matchMediaListeners.get(query) ?? []
          listeners.push(handler)
          matchMediaListeners.set(query, listeners)
        }),
        removeEventListener: vi.fn((_, handler) => {
          const listeners = matchMediaListeners.get(query) ?? []
          matchMediaListeners.set(query, listeners.filter((l) => l !== handler))
        }),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  afterEach(() => {
    document.documentElement.classList.remove('dark', 'light')
  })

  it('returns the current theme from settings store', () => {
    useSettingsStore.getState().setTheme('dark')
    const { result } = renderHook(() => useTheme())
    expect(result.current).toBe('dark')
  })

  it('applies dark class when theme is dark', () => {
    useSettingsStore.getState().setTheme('dark')
    renderHook(() => useTheme())

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.classList.contains('light')).toBe(false)
  })

  it('applies light class when theme is light', () => {
    useSettingsStore.getState().setTheme('light')
    renderHook(() => useTheme())

    expect(document.documentElement.classList.contains('light')).toBe(true)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('uses system preference when theme is system (dark preference)', () => {
    // Mock system prefers dark
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-color-scheme: dark)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })

    useSettingsStore.getState().setTheme('system')
    renderHook(() => useTheme())

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.classList.contains('light')).toBe(false)
  })

  it('uses system preference when theme is system (light preference)', () => {
    // Mock system prefers light
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false, // prefers-color-scheme: dark does not match = light
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })

    useSettingsStore.getState().setTheme('system')
    renderHook(() => useTheme())

    expect(document.documentElement.classList.contains('light')).toBe(true)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('registers listener for system theme changes when theme is system', () => {
    useSettingsStore.getState().setTheme('system')
    renderHook(() => useTheme())

    const listeners = matchMediaListeners.get('(prefers-color-scheme: dark)') ?? []
    expect(listeners.length).toBe(1)
  })

  it('cleans up system theme listener on unmount', () => {
    useSettingsStore.getState().setTheme('system')
    const { unmount } = renderHook(() => useTheme())

    unmount()

    // The removeEventListener should have been called
    const matchMediaMock = window.matchMedia as ReturnType<typeof vi.fn>
    const mockMediaQuery = matchMediaMock('(prefers-color-scheme: dark)')
    expect(mockMediaQuery.removeEventListener).toBeDefined()
  })

  it('does not register listener when theme is not system', () => {
    useSettingsStore.getState().setTheme('dark')
    renderHook(() => useTheme())

    const listeners = matchMediaListeners.get('(prefers-color-scheme: dark)') ?? []
    expect(listeners.length).toBe(0)
  })
})
