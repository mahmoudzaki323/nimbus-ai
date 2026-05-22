import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useGlassMode, useGlassPlatformInfo } from './useGlassMode'

describe('useGlassMode', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('glass-mode')
  })

  afterEach(() => {
    document.documentElement.classList.remove('glass-mode')
  })

  it('returns false initially', () => {
    // Default mock returns false for isSupported
    const { result } = renderHook(() => useGlassMode())
    expect(result.current).toBe(false)
  })

  it('remains false when glass is not supported', async () => {
    ;(window.api.glass.isSupported as ReturnType<typeof vi.fn>).mockResolvedValue(false)

    const { result } = renderHook(() => useGlassMode())

    await waitFor(() => {
      expect(result.current).toBe(false)
    })

    expect(document.documentElement.classList.contains('glass-mode')).toBe(false)
  })

  it('sets glass-mode class and returns true when supported', async () => {
    ;(window.api.glass.isSupported as ReturnType<typeof vi.fn>).mockResolvedValue(true)

    const { result } = renderHook(() => useGlassMode())

    await waitFor(() => {
      expect(result.current).toBe(true)
    })

    expect(document.documentElement.classList.contains('glass-mode')).toBe(true)
  })

  it('removes glass-mode class on unmount', async () => {
    ;(window.api.glass.isSupported as ReturnType<typeof vi.fn>).mockResolvedValue(true)

    const { result, unmount } = renderHook(() => useGlassMode())

    await waitFor(() => {
      expect(result.current).toBe(true)
    })

    expect(document.documentElement.classList.contains('glass-mode')).toBe(true)

    unmount()

    expect(document.documentElement.classList.contains('glass-mode')).toBe(false)
  })

  it('handles glass API not available', async () => {
    const originalGlass = window.api.glass
    // Temporarily remove glass API
    Object.defineProperty(window.api, 'glass', {
      value: {},
      configurable: true,
      writable: true,
    })

    const { result } = renderHook(() => useGlassMode())

    // Should gracefully handle missing API
    await waitFor(() => {
      expect(result.current).toBe(false)
    })

    // Restore
    Object.defineProperty(window.api, 'glass', {
      value: originalGlass,
      configurable: true,
      writable: true,
    })
  })

  it('handles isSupported rejection gracefully', async () => {
    ;(window.api.glass.isSupported as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Glass API error')
    )

    const { result } = renderHook(() => useGlassMode())

    await waitFor(() => {
      expect(result.current).toBe(false)
    })

    expect(document.documentElement.classList.contains('glass-mode')).toBe(false)
  })

  it('removes glass-mode class when not supported after error', async () => {
    // Pre-add the class to simulate prior state
    document.documentElement.classList.add('glass-mode')

    ;(window.api.glass.isSupported as ReturnType<typeof vi.fn>).mockResolvedValue(false)

    const { result } = renderHook(() => useGlassMode())

    await waitFor(() => {
      expect(result.current).toBe(false)
    })

    expect(document.documentElement.classList.contains('glass-mode')).toBe(false)
  })
})

describe('useGlassPlatformInfo', () => {
  it('returns null initially', () => {
    const { result } = renderHook(() => useGlassPlatformInfo())
    expect(result.current).toBeNull()
  })

  it('returns platform info when available', async () => {
    const platformInfo = {
      platform: 'darwin',
      supported: true,
      enabled: true,
      reducedTransparency: false,
    }

    ;(window.api.glass.getPlatformInfo as ReturnType<typeof vi.fn>).mockResolvedValue(platformInfo)

    const { result } = renderHook(() => useGlassPlatformInfo())

    await waitFor(() => {
      expect(result.current).not.toBeNull()
    })

    expect(result.current).toEqual(platformInfo)
  })

  it('handles missing getPlatformInfo API', async () => {
    const originalGlass = window.api.glass
    Object.defineProperty(window.api, 'glass', {
      value: {},
      configurable: true,
      writable: true,
    })

    const { result } = renderHook(() => useGlassPlatformInfo())

    // Should stay null when API not available
    await waitFor(() => {
      expect(result.current).toBeNull()
    })

    Object.defineProperty(window.api, 'glass', {
      value: originalGlass,
      configurable: true,
      writable: true,
    })
  })

  it('handles getPlatformInfo rejection', async () => {
    ;(window.api.glass.getPlatformInfo as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Platform info error')
    )

    const { result } = renderHook(() => useGlassPlatformInfo())

    // Should handle error gracefully and stay null
    await waitFor(() => {
      expect(result.current).toBeNull()
    })
  })
})
