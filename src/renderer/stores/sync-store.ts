/**
 * Sync Status Store
 * Zustand store for tracking cloud sync engine state.
 *
 * Hydrates from `window.api.sync.getStatus()` on init, then subscribes
 * to real-time IPC events (`sync:status-update`, `sync:network-change`)
 * so the UI always reflects the sync engine's actual state.
 */

import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

// Sync visual state used by UI components to decide which icon/color to show
export type SyncVisualState = 'synced' | 'syncing' | 'offline' | 'warning' | 'error'

export interface SyncState {
  isOnline: boolean
  state: 'idle' | 'syncing' | 'paused' | 'error'
  pendingCount: number
  failedCount: number
  lastSyncTime: number | null
  lastError: string | null
  lastErrorAt: number | null
  consecutiveFailureCount: number
  /** True while forceSync is in flight */
  isRetrying: boolean
}

interface SyncActions {
  /** Trigger an immediate sync attempt */
  forceSync: () => Promise<void>
}

type SyncStore = SyncState & SyncActions

const INITIAL_STATE: SyncState = {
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

export const useSyncStore = create<SyncStore>()((set) => ({
  ...INITIAL_STATE,

  forceSync: async () => {
    if (!window.api?.sync?.forceSync) return
    set({ isRetrying: true })
    try {
      await window.api.sync.forceSync()
    } catch (error) {
      console.error('[SyncStore] forceSync failed:', error)
    } finally {
      set({ isRetrying: false })
    }
  },
}))

// --- Hydration & IPC subscription (runs once on import in browser) ---

function hydrateFromMain(): void {
  if (typeof window === 'undefined' || !window.api?.sync?.getStatus) return

  window.api.sync.getStatus().then((status) => {
    useSyncStore.setState({
      isOnline: status.isOnline,
      state: status.state as SyncState['state'],
      pendingCount: status.pendingCount,
      failedCount: status.failedCount,
      lastSyncTime: status.lastSyncTime,
      lastError: status.error,
      lastErrorAt: status.lastErrorAt,
      consecutiveFailureCount: status.consecutiveFailureCount,
    })
  }).catch((err) => {
    console.error('[SyncStore] Failed to hydrate:', err)
  })
}

function subscribeToIPC(): void {
  if (typeof window === 'undefined') return

  // Real-time sync status stream
  if (window.api?.sync?.onStatusUpdate) {
    window.api.sync.onStatusUpdate((status) => {
      useSyncStore.setState({
        isOnline: status.isOnline,
        state: status.state as SyncState['state'],
        pendingCount: status.pendingCount,
        failedCount: status.failedCount,
        lastSyncTime: status.lastSyncTime,
        lastError: status.error,
        lastErrorAt: status.lastErrorAt,
        consecutiveFailureCount: status.consecutiveFailureCount,
      })
    })
  }

  // Network online/offline transitions
  if (window.api?.sync?.onNetworkChange) {
    window.api.sync.onNetworkChange((status) => {
      useSyncStore.setState({ isOnline: status.isOnline })
    })
  }
}

if (typeof window !== 'undefined') {
  hydrateFromMain()
  subscribeToIPC()
}

// --- Derived selectors ---

/** Compute the visual state for the indicator icon/color */
export function deriveSyncVisualState(state: SyncState): SyncVisualState {
  if (!state.isOnline) return 'offline'
  if (state.state === 'syncing') return 'syncing'
  if (state.consecutiveFailureCount >= 3) return 'error'
  if (state.consecutiveFailureCount >= 1) return 'warning'
  return 'synced'
}

/** Hook returning the visual state for rendering */
export const useSyncVisualState = (): SyncVisualState => {
  return useSyncStore((s) => deriveSyncVisualState(s))
}

/** Hook returning the core status fields the indicator needs */
export const useSyncStatus = () =>
  useSyncStore(
    useShallow((s) => ({
      isOnline: s.isOnline,
      state: s.state,
      pendingCount: s.pendingCount,
      failedCount: s.failedCount,
      lastSyncTime: s.lastSyncTime,
      lastError: s.lastError,
      lastErrorAt: s.lastErrorAt,
      consecutiveFailureCount: s.consecutiveFailureCount,
      isRetrying: s.isRetrying,
      forceSync: s.forceSync,
    }))
  )
