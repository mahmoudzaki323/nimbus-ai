import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { PlatformsTabContent } from './PlatformsTabContent'
import { usePlatformStore } from '@/renderer/stores/platform-store'
import type { Platform } from '@/shared/types'

// Mock MarkdownContent to simplify tests
vi.mock('@/renderer/components/shared/MarkdownContent', () => ({
  MarkdownContent: ({ content, className }: { content: string; className?: string }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'markdown-content', className }, content)
  },
}))

// Mock useAnalytics hook
vi.mock('@/renderer/hooks/useAnalytics', () => ({
  useAnalytics: () => ({ track: vi.fn() }),
}))

function createPlatform(overrides: Partial<Platform> = {}): Platform {
  return {
    id: 'platform-1',
    user_id: 'user-1',
    name: 'Google Chrome',
    type: 'app',
    identifiers: { bundleIds: ['com.google.Chrome'], domains: ['google.com'] },
    knowledge: 'A web browser used for browsing the internet.',
    first_seen_at: Date.now() - 86400000,
    last_seen_at: Date.now() - 3600000,
    workflow_count: 5,
    ...overrides,
  }
}

const mockFetchPlatforms = vi.fn().mockResolvedValue(undefined)

describe('PlatformsTabContent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePlatformStore.setState({
      platforms: [],
      isLoading: false,
      error: null,
      expandedPlatformId: null,
      filters: { sortBy: 'last_seen', filterType: 'all', searchQuery: '' },
      lastFetchedAt: 0,
      fetchPlatforms: mockFetchPlatforms,
    })
  })

  it('renders the search input', () => {
    render(<PlatformsTabContent />)
    expect(screen.getByPlaceholderText('Search platforms...')).toBeInTheDocument()
  })

  it('calls fetchPlatforms on mount', () => {
    render(<PlatformsTabContent />)
    expect(mockFetchPlatforms).toHaveBeenCalled()
  })

  it('shows loading skeletons when loading with no data', () => {
    usePlatformStore.setState({
      isLoading: true,
      platforms: [],
      fetchPlatforms: mockFetchPlatforms,
    })
    const { container } = render(<PlatformsTabContent />)
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBeGreaterThan(0)
  })

  it('shows error message when there is an error', () => {
    usePlatformStore.setState({
      error: 'Failed to load platforms',
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)
    expect(screen.getByText('Failed to load platforms')).toBeInTheDocument()
  })

  it('shows empty state when no platforms exist', () => {
    usePlatformStore.setState({
      isLoading: false,
      error: null,
      platforms: [],
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)
    expect(screen.getByText('No platforms yet')).toBeInTheDocument()
    expect(screen.getByText(/Platforms are automatically detected/)).toBeInTheDocument()
  })

  it('renders platform names when platforms exist', () => {
    usePlatformStore.setState({
      platforms: [
        createPlatform({ id: 'p1', name: 'Chrome' }),
        createPlatform({ id: 'p2', name: 'VS Code' }),
      ],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)
    expect(screen.getByText('Chrome')).toBeInTheDocument()
    expect(screen.getByText('VS Code')).toBeInTheDocument()
  })

  it('shows session count for platforms with workflows', () => {
    usePlatformStore.setState({
      platforms: [createPlatform({ workflow_count: 3 })],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)
    expect(screen.getByText('3 sessions')).toBeInTheDocument()
  })

  it('shows singular "session" for workflow_count of 1', () => {
    usePlatformStore.setState({
      platforms: [createPlatform({ workflow_count: 1 })],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)
    expect(screen.getByText('1 session')).toBeInTheDocument()
  })

  it('shows "No platforms match your filters" when filtered results are empty', () => {
    usePlatformStore.setState({
      platforms: [createPlatform({ name: 'Chrome', type: 'app' })],
      isLoading: false,
      filters: { sortBy: 'last_seen', filterType: 'website', searchQuery: '' },
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)
    expect(screen.getByText('No platforms match your filters')).toBeInTheDocument()
  })

  it('filters platforms by search query', async () => {
    const user = userEvent.setup()
    usePlatformStore.setState({
      platforms: [
        createPlatform({ id: 'p1', name: 'Chrome' }),
        createPlatform({ id: 'p2', name: 'VS Code', knowledge: '' }),
      ],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)

    await user.type(screen.getByPlaceholderText('Search platforms...'), 'Chrome')

    expect(screen.getByText('Chrome')).toBeInTheDocument()
    expect(screen.queryByText('VS Code')).not.toBeInTheDocument()
  })

  it('expands a platform card to show details when clicked', async () => {
    const user = userEvent.setup()
    usePlatformStore.setState({
      platforms: [createPlatform({ knowledge: 'Browser knowledge here' })],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)

    // Click on the collapsible trigger (the platform name area)
    await user.click(screen.getByText('Google Chrome'))

    // Knowledge section should now be visible
    expect(screen.getByText('Knowledge')).toBeInTheDocument()
    expect(screen.getByText('Browser knowledge here')).toBeInTheDocument()
  })

  it('shows domain identifiers when platform is expanded', async () => {
    const user = userEvent.setup()
    usePlatformStore.setState({
      platforms: [
        createPlatform({
          identifiers: { domains: ['example.com'], bundleIds: [] },
        }),
      ],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)

    await user.click(screen.getByText('Google Chrome'))
    expect(screen.getByText('example.com')).toBeInTheDocument()
  })

  it('shows bundle ID identifiers when platform is expanded', async () => {
    const user = userEvent.setup()
    usePlatformStore.setState({
      platforms: [
        createPlatform({
          identifiers: { domains: [], bundleIds: ['com.example.app'] },
        }),
      ],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)

    await user.click(screen.getByText('Google Chrome'))
    expect(screen.getByText('com.example.app')).toBeInTheDocument()
  })

  it('shows placeholder when platform has no knowledge', async () => {
    const user = userEvent.setup()
    usePlatformStore.setState({
      platforms: [createPlatform({ knowledge: '' })],
      isLoading: false,
      fetchPlatforms: mockFetchPlatforms,
    })
    render(<PlatformsTabContent />)

    await user.click(screen.getByText('Google Chrome'))
    expect(screen.getByText(/No knowledge accumulated yet/)).toBeInTheDocument()
  })
})
