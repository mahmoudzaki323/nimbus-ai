import { describe, it, expect, beforeEach } from 'vitest'
import { useSyncStore, deriveSyncVisualState } from './sync-store'
import type { SyncState } from './sync-store'

describe('Sync Store', () => {
  beforeEach(() => {
    useSyncStore.setState({
      isOnline: true,
      state: 'idle',
      pendingCount: 0,
      failedCount: 0,
      lastSyncTime: null,
      lastError: null,
      lastErrorAt: null,
      consecutiveFailureCount: 0,
      isRetrying: false,
    })
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts online', () => {
      expect(useSyncStore.getState().isOnline).toBe(true)
    })

    it('starts idle', () => {
      expect(useSyncStore.getState().state).toBe('idle')
    })

    it('starts with zero pending count', () => {
      expect(useSyncStore.getState().pendingCount).toBe(0)
    })

    it('starts with zero failed count', () => {
      expect(useSyncStore.getState().failedCount).toBe(0)
    })

    it('starts with no last sync time', () => {
      expect(useSyncStore.getState().lastSyncTime).toBeNull()
    })

    it('starts with no error', () => {
      expect(useSyncStore.getState().lastError).toBeNull()
      expect(useSyncStore.getState().lastErrorAt).toBeNull()
    })

    it('starts with zero consecutive failures', () => {
      expect(useSyncStore.getState().consecutiveFailureCount).toBe(0)
    })

    it('starts not retrying', () => {
      expect(useSyncStore.getState().isRetrying).toBe(false)
    })
  })

  describe('forceSync', () => {
    it('calls forceSync API and manages retrying state', async () => {
      ;(window.api.sync.forceSync as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true })

      await useSyncStore.getState().forceSync()

      expect(window.api.sync.forceSync).toHaveBeenCalled()
      expect(useSyncStore.getState().isRetrying).toBe(false)
    })

    it('sets isRetrying during force sync', async () => {
      let resolvePromise: (value: unknown) => void
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      ;(window.api.sync.forceSync as ReturnType<typeof vi.fn>).mockReturnValue(promise)

      const syncPromise = useSyncStore.getState().forceSync()

      expect(useSyncStore.getState().isRetrying).toBe(true)

      resolvePromise!({ success: true })
      await syncPromise

      expect(useSyncStore.getState().isRetrying).toBe(false)
    })

    it('resets isRetrying even on error', async () => {
      ;(window.api.sync.forceSync as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Sync failed')
      )

      await useSyncStore.getState().forceSync()

      expect(useSyncStore.getState().isRetrying).toBe(false)
    })

    it('does nothing when API is unavailable', async () => {
      const original = window.api.sync.forceSync
      ;(window.api.sync as Record<string, unknown>).forceSync = undefined

      await useSyncStore.getState().forceSync()

      expect(useSyncStore.getState().isRetrying).toBe(false)
      ;(window.api.sync as Record<string, unknown>).forceSync = original
    })
  })

  describe('setState (IPC updates)', () => {
    it('updates state from IPC status update', () => {
      useSyncStore.setState({
        isOnline: false,
        state: 'syncing',
        pendingCount: 5,
        failedCount: 2,
        lastSyncTime: 1000,
        lastError: 'Network error',
        lastErrorAt: 999,
        consecutiveFailureCount: 3,
      })

      const state = useSyncStore.getState()
      expect(state.isOnline).toBe(false)
      expect(state.state).toBe('syncing')
      expect(state.pendingCount).toBe(5)
      expect(state.failedCount).toBe(2)
      expect(state.lastSyncTime).toBe(1000)
      expect(state.lastError).toBe('Network error')
      expect(state.lastErrorAt).toBe(999)
      expect(state.consecutiveFailureCount).toBe(3)
    })

    it('updates online status from network change', () => {
      useSyncStore.setState({ isOnline: false })
      expect(useSyncStore.getState().isOnline).toBe(false)

      useSyncStore.setState({ isOnline: true })
      expect(useSyncStore.getState().isOnline).toBe(true)
    })
  })

  describe('deriveSyncVisualState', () => {
    const baseState: SyncState = {
      isOnline: true,
      state: 'idle',
      pendingCount: 0,
      failedCount: 0,
      lastSyncTime: null,
      lastError: null,
      lastErrorAt: null,
      consecutiveFailureCount: 0,
      isRetrying: false,
    }

    it('returns "offline" when not online', () => {
      expect(deriveSyncVisualState({ ...baseState, isOnline: false })).toBe('offline')
    })

    it('returns "syncing" when state is syncing', () => {
      expect(deriveSyncVisualState({ ...baseState, state: 'syncing' })).toBe('syncing')
    })

    it('returns "error" when 3 or more consecutive failures', () => {
      expect(deriveSyncVisualState({ ...baseState, consecutiveFailureCount: 3 })).toBe('error')
      expect(deriveSyncVisualState({ ...baseState, consecutiveFailureCount: 5 })).toBe('error')
    })

    it('returns "warning" when 1-2 consecutive failures', () => {
      expect(deriveSyncVisualState({ ...baseState, consecutiveFailureCount: 1 })).toBe('warning')
      expect(deriveSyncVisualState({ ...baseState, consecutiveFailureCount: 2 })).toBe('warning')
    })

    it('returns "synced" when online with no failures', () => {
      expect(deriveSyncVisualState(baseState)).toBe('synced')
    })

    it('offline takes priority over syncing', () => {
      expect(deriveSyncVisualState({ ...baseState, isOnline: false, state: 'syncing' })).toBe('offline')
    })

    it('syncing takes priority over failure count', () => {
      expect(deriveSyncVisualState({ ...baseState, state: 'syncing', consecutiveFailureCount: 5 })).toBe('syncing')
    })
  })
})
