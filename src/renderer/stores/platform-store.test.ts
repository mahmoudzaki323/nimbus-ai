import { describe, it, expect, beforeEach } from 'vitest'
import { usePlatformStore } from './platform-store'
import type { Platform } from '../../shared/types'

const mockPlatform = (overrides: Partial<Platform> = {}): Platform => ({
  id: 'plat-1',
  user_id: 'user-1',
  name: 'GitHub',
  type: 'website',
  identifiers: { domains: ['github.com'] },
  knowledge: 'Repository hosting platform.',
  first_seen_at: Date.now() - 86400000,
  last_seen_at: Date.now(),
  workflow_count: 10,
  ...overrides,
})

describe('Platform Store', () => {
  beforeEach(() => {
    usePlatformStore.setState({
      platforms: [],
      isLoading: false,
      error: null,
      expandedPlatformId: null,
      filters: {
        sortBy: 'last_seen',
        filterType: 'all',
        searchQuery: '',
      },
      lastFetchedAt: 0,
    })
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with empty platforms', () => {
      expect(usePlatformStore.getState().platforms).toEqual([])
    })

    it('starts not loading', () => {
      expect(usePlatformStore.getState().isLoading).toBe(false)
    })

    it('starts with no error', () => {
      expect(usePlatformStore.getState().error).toBeNull()
    })

    it('starts with default filters', () => {
      const { filters } = usePlatformStore.getState()
      expect(filters.sortBy).toBe('last_seen')
      expect(filters.filterType).toBe('all')
      expect(filters.searchQuery).toBe('')
    })
  })

  describe('fetchPlatforms', () => {
    it('fetches platforms from the API', async () => {
      const platforms = [
        mockPlatform(),
        mockPlatform({ id: 'plat-2', name: 'VS Code', type: 'app' }),
      ]
      window.api.platforms = {
        getAll: vi.fn().mockResolvedValue({ success: true, platforms }),
      }

      await usePlatformStore.getState().fetchPlatforms()

      expect(usePlatformStore.getState().platforms).toHaveLength(2)
      expect(usePlatformStore.getState().isLoading).toBe(false)
      expect(usePlatformStore.getState().error).toBeNull()
    })

    it('sets error on fetch failure', async () => {
      window.api.platforms = {
        getAll: vi.fn().mockResolvedValue({
          success: false,
          error: 'Network error',
        }),
      }

      await usePlatformStore.getState().fetchPlatforms()

      expect(usePlatformStore.getState().error).toBe('Network error')
      expect(usePlatformStore.getState().isLoading).toBe(false)
    })

    it('sets error when API is unavailable', async () => {
      const originalPlatforms = window.api?.platforms
      // @ts-expect-error - Testing unavailable API
      window.api.platforms = undefined

      await usePlatformStore.getState().fetchPlatforms()

      expect(usePlatformStore.getState().error).toBeTruthy()
      expect(usePlatformStore.getState().isLoading).toBe(false)

      // Restore
      if (originalPlatforms) {
        window.api.platforms = originalPlatforms
      }
    })

    it('skips fetch when fetched within last 5 seconds', async () => {
      const platforms = [mockPlatform()]
      const getAllMock = vi.fn().mockResolvedValue({ success: true, platforms })
      window.api.platforms = { getAll: getAllMock }

      // First fetch
      await usePlatformStore.getState().fetchPlatforms()
      expect(getAllMock).toHaveBeenCalledTimes(1)

      // Second fetch within 5 seconds — should be skipped
      await usePlatformStore.getState().fetchPlatforms()
      expect(getAllMock).toHaveBeenCalledTimes(1)
    })

    it('refetches when platforms are empty even if recently fetched', async () => {
      const platforms = [mockPlatform()]
      const getAllMock = vi.fn().mockResolvedValue({ success: true, platforms })
      window.api.platforms = { getAll: getAllMock }

      // Set lastFetchedAt to recent but platforms empty
      usePlatformStore.setState({ lastFetchedAt: Date.now(), platforms: [] })

      await usePlatformStore.getState().fetchPlatforms()
      expect(getAllMock).toHaveBeenCalledTimes(1)
    })

    it('sets lastFetchedAt after successful fetch', async () => {
      const platforms = [mockPlatform()]
      window.api.platforms = {
        getAll: vi.fn().mockResolvedValue({ success: true, platforms }),
      }

      const before = Date.now()
      await usePlatformStore.getState().fetchPlatforms()

      expect(usePlatformStore.getState().lastFetchedAt).toBeGreaterThanOrEqual(before)
    })

    it('handles exception from API call', async () => {
      window.api.platforms = {
        getAll: vi.fn().mockRejectedValue(new Error('Connection refused')),
      }

      await usePlatformStore.getState().fetchPlatforms()

      expect(usePlatformStore.getState().error).toBe('Connection refused')
      expect(usePlatformStore.getState().isLoading).toBe(false)
    })
  })

  describe('UI actions', () => {
    it('expands a platform', () => {
      usePlatformStore.getState().expandPlatform('plat-1')
      expect(usePlatformStore.getState().expandedPlatformId).toBe('plat-1')
    })

    it('collapses a platform', () => {
      usePlatformStore.setState({ expandedPlatformId: 'plat-1' })
      usePlatformStore.getState().expandPlatform(null)
      expect(usePlatformStore.getState().expandedPlatformId).toBeNull()
    })
  })

  describe('filter actions', () => {
    it('sets partial filters', () => {
      usePlatformStore.getState().setFilters({ searchQuery: 'github' })
      expect(usePlatformStore.getState().filters.searchQuery).toBe('github')
      // Other filters unchanged
      expect(usePlatformStore.getState().filters.sortBy).toBe('last_seen')
    })

    it('sets sort by', () => {
      usePlatformStore.getState().setFilters({ sortBy: 'name' })
      expect(usePlatformStore.getState().filters.sortBy).toBe('name')
    })

    it('sets filter type', () => {
      usePlatformStore.getState().setFilters({ filterType: 'app' })
      expect(usePlatformStore.getState().filters.filterType).toBe('app')
    })

    it('resets filters to defaults', () => {
      usePlatformStore.getState().setFilters({
        searchQuery: 'test',
        filterType: 'website',
        sortBy: 'name',
      })

      usePlatformStore.getState().resetFilters()

      const { filters } = usePlatformStore.getState()
      expect(filters.searchQuery).toBe('')
      expect(filters.filterType).toBe('all')
      expect(filters.sortBy).toBe('last_seen')
    })
  })

  describe('error handling', () => {
    it('sets error', () => {
      usePlatformStore.getState().setError('Something went wrong')
      expect(usePlatformStore.getState().error).toBe('Something went wrong')
    })

    it('clears error', () => {
      usePlatformStore.setState({ error: 'Something went wrong' })
      usePlatformStore.getState().clearError()
      expect(usePlatformStore.getState().error).toBeNull()
    })
  })
})
