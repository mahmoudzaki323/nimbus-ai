/**
 * Platforms IPC Handler Tests
 *
 * Tests the IPC handlers that expose platform read operations
 * to the renderer process via Electron IPC.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mockHandlers = new Map<string, Function>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      mockHandlers.set(channel, handler)
    }),
  },
}))

const mockGetLocalPlatforms = vi.fn()

vi.mock('../storage/database', () => ({
  getLocalPlatforms: (...args: any[]) => mockGetLocalPlatforms(...args),
}))

import { registerPlatformsIpcHandlers, PlatformsChannels } from './ipc'

// ============================================================================
// Helpers
// ============================================================================

function getHandler(channel: string): Function {
  const handler = mockHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler
}

const mockEvent = {} as any

// ============================================================================
// Tests
// ============================================================================

describe('Platforms IPC Handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHandlers.clear()
    registerPlatformsIpcHandlers()
  })

  // =========================================================================
  // Channel Registration
  // =========================================================================

  describe('Channel Registration', () => {
    it('registers the GET_PLATFORMS channel', () => {
      expect(mockHandlers.has(PlatformsChannels.GET_PLATFORMS)).toBe(true)
    })
  })

  // =========================================================================
  // GET_PLATFORMS
  // =========================================================================

  describe('platforms:get-all', () => {
    it('returns platforms on success', async () => {
      const mockPlatforms = [
        {
          id: 'plat-1',
          user_id: '',
          name: 'Chrome',
          type: 'app',
          identifiers: { bundleIds: ['com.google.Chrome'] },
          knowledge: 'Web browser',
          first_seen_at: 1000,
          last_seen_at: 2000,
          workflow_count: 5,
        },
      ]
      mockGetLocalPlatforms.mockReturnValue(mockPlatforms)

      const handler = getHandler(PlatformsChannels.GET_PLATFORMS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(true)
      expect(result.platforms).toEqual(mockPlatforms)
    })

    it('returns empty array when no platforms exist', async () => {
      mockGetLocalPlatforms.mockReturnValue([])

      const handler = getHandler(PlatformsChannels.GET_PLATFORMS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(true)
      expect(result.platforms).toEqual([])
    })

    it('returns error when database throws', async () => {
      mockGetLocalPlatforms.mockImplementation(() => {
        throw new Error('Database is locked')
      })

      const handler = getHandler(PlatformsChannels.GET_PLATFORMS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Database is locked')
    })

    it('returns "Unknown error" for non-Error throws', async () => {
      mockGetLocalPlatforms.mockImplementation(() => {
        throw 42
      })

      const handler = getHandler(PlatformsChannels.GET_PLATFORMS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Unknown error')
    })
  })
})
