/**
 * Platform Store
 * Zustand store for platform state management in the renderer
 */

import { create } from 'zustand'
import type { Platform } from '../../shared/types'
import { fuzzySearchPlatforms } from '../lib/fuzzy-search'

// Filter and sort options
export type PlatformSortBy = 'last_seen' | 'name' | 'workflow_count'
export type PlatformFilterType = 'all' | 'app' | 'website' | 'both'

export interface PlatformFilters {
  sortBy: PlatformSortBy
  filterType: PlatformFilterType
  searchQuery: string
}

// Platform state interface
interface PlatformState {
  // Data
  platforms: Platform[]

  // UI State
  isLoading: boolean
  error: string | null
  expandedPlatformId: string | null

  // Filters
  filters: PlatformFilters

  // Fetch deduplication
  lastFetchedAt: number
}

// Platform actions interface
interface PlatformActions {
  // Data fetching
  fetchPlatforms: () => Promise<void>

  // UI actions
  expandPlatform: (platformId: string | null) => void

  // Filter actions
  setFilters: (filters: Partial<PlatformFilters>) => void
  resetFilters: () => void

  // Error handling
  setError: (error: string | null) => void
  clearError: () => void
}

type PlatformStore = PlatformState & PlatformActions

// Default filters
const defaultFilters: PlatformFilters = {
  sortBy: 'last_seen',
  filterType: 'all',
  searchQuery: '',
}

// Create the platform store
export const usePlatformStore = create<PlatformStore>()((set, get) => {
  return {
    // Initial state
    platforms: [],
    isLoading: false,
    error: null,
    expandedPlatformId: null,
    filters: defaultFilters,
    lastFetchedAt: 0,

    // Fetch all platforms (from local SQLite — instant)
    fetchPlatforms: async () => {
      // Skip if fetched within the last 5 seconds (prevents duplicate calls on tab switches)
      const now = Date.now()
      const state = get()
      if (state.platforms.length > 0 && now - state.lastFetchedAt < 5000) {
        return
      }

      set({ isLoading: true, error: null })
      try {
        const api = window.api?.platforms
        if (!api) {
          const message = 'Platforms API unavailable. Preload not loaded.'
          set({ error: message, isLoading: false })
          return
        }

        const response = await api.getAll()

        if (!response.success || !response.platforms) {
          throw new Error(response.error || 'Failed to fetch platforms')
        }

        set({ platforms: response.platforms, isLoading: false, lastFetchedAt: Date.now() })
      } catch (err) {
        const error = err as { message?: string }
        set({
          error: error.message || 'Failed to fetch platforms',
          isLoading: false,
        })
      }
    },

    // Expand a platform to show details
    expandPlatform: (platformId: string | null) => {
      set({ expandedPlatformId: platformId })
    },

    // Update filters
    setFilters: (filters: Partial<PlatformFilters>) => {
      set((state) => ({
        filters: { ...state.filters, ...filters },
      }))
    },

    // Reset filters to default
    resetFilters: () => {
      set({ filters: defaultFilters })
    },

    // Set error
    setError: (error: string | null) => set({ error }),

    // Clear error
    clearError: () => set({ error: null }),
  }
})

// Selector helpers
export const useFilteredPlatforms = () => {
  const { platforms, filters } = usePlatformStore()

  // Fuzzy search handles both filtering and relevance ordering
  let filtered = fuzzySearchPlatforms(platforms, filters.searchQuery)

  // Apply type filter
  if (filters.filterType !== 'all') {
    filtered = filtered.filter((platform) => platform.type === filters.filterType)
  }

  // When searching, results are already in relevance order from fuzzy search.
  // Only apply explicit sort when browsing (no search query).
  if (!filters.searchQuery) {
    filtered.sort((a, b) => {
      switch (filters.sortBy) {
        case 'last_seen':
          return b.last_seen_at - a.last_seen_at
        case 'name':
          return a.name.localeCompare(b.name)
        case 'workflow_count':
          return b.workflow_count - a.workflow_count
        default:
          return 0
      }
    })
  }

  return filtered
}

// Get platform count
export const usePlatformCount = () => {
  const { platforms } = usePlatformStore()
  return platforms.length
}
