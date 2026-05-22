/**
 * Subscription Store
 * Zustand store for tracking the user's Stripe subscription state.
 *
 * Single source of truth — replaces independent fetches in
 * ProUpgradeBanner and AccountSettings.
 */

import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

export interface SubscriptionState {
  plan: string | null
  status: string | null
  currentPeriodEnd: string | null
  isLoading: boolean
  error: string | null
}

interface SubscriptionActions {
  /** Fetch subscription status from the backend (debounced). */
  fetchStatus: () => Promise<void>
  /** Reset store (e.g. on sign-out). */
  reset: () => void
}

type SubscriptionStore = SubscriptionState & SubscriptionActions

/** Minimum interval between fetches (30 seconds). */
const DEBOUNCE_MS = 30_000

let lastFetchAt = 0

const INITIAL_STATE: SubscriptionState = {
  plan: null,
  status: null,
  currentPeriodEnd: null,
  isLoading: true,
  error: null,
}

export const useSubscriptionStore = create<SubscriptionStore>()((set, get) => ({
  ...INITIAL_STATE,

  fetchStatus: async () => {
    // Debounce: skip if fetched recently
    const now = Date.now()
    if (now - lastFetchAt < DEBOUNCE_MS && get().plan !== null) return

    if (!window.api?.subscription?.getStatus) return

    lastFetchAt = now

    try {
      const result = await window.api.subscription.getStatus()
      if (result.success && result.data) {
        set({
          plan: result.data.plan,
          status: result.data.status,
          currentPeriodEnd: result.data.currentPeriodEnd ?? null,
          isLoading: false,
          error: null,
        })
      } else if (result.error === 'not_authenticated') {
        set({ ...INITIAL_STATE, isLoading: false, error: 'not_authenticated' })
      } else {
        set({ isLoading: false, error: result.error || 'Failed to fetch subscription status' })
      }
    } catch {
      set({ isLoading: false, error: 'Failed to fetch subscription status' })
    }
  },

  reset: () => {
    lastFetchAt = 0
    set(INITIAL_STATE)
  },
}))

/** Selector: just the plan string (for banner, feature gates). */
export function useSubscriptionPlan() {
  return useSubscriptionStore(useShallow((s) => ({
    plan: s.plan,
    isLoading: s.isLoading,
    fetchStatus: s.fetchStatus,
  })))
}

/** Selector: full subscription info (for Account page). */
export function useSubscription() {
  return useSubscriptionStore(useShallow((s) => ({
    plan: s.plan,
    status: s.status,
    currentPeriodEnd: s.currentPeriodEnd,
    isLoading: s.isLoading,
    error: s.error,
    fetchStatus: s.fetchStatus,
  })))
}
