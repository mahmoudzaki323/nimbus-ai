/**
 * Platforms IPC Handlers
 *
 * Exposes platform operations to the renderer process via IPC.
 * Reads from local SQLite for instant loading.
 */

import { ipcMain, IpcMainInvokeEvent } from 'electron'
import { getLocalPlatforms } from '../storage/database'
import type { Platform } from '../../shared/types'

// ============================================================================
// IPC Channel Names
// ============================================================================

export const PlatformsChannels = {
  GET_PLATFORMS: 'platforms:get-all',
} as const

// ============================================================================
// IPC Handler Registration
// ============================================================================

/**
 * Register all platforms IPC handlers
 * Should be called during app initialization
 */
export function registerPlatformsIpcHandlers(): void {
  // -------------------------------------------------------------------------
  // Get All Platforms (from local SQLite)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    PlatformsChannels.GET_PLATFORMS,
    async (
      _event: IpcMainInvokeEvent
    ): Promise<{ success: boolean; platforms?: Platform[]; error?: string }> => {
      try {
        const platforms = getLocalPlatforms()
        return { success: true, platforms }
      } catch (error) {
        console.error('[Platforms IPC] Error fetching platforms:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      }
    }
  )
}
