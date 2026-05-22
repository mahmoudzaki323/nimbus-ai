/**
 * Sync IPC Handlers
 *
 * Exposes sync service functionality to the renderer process via IPC.
 */

import { ipcMain, BrowserWindow } from 'electron'
import { getSyncService } from './service'
import { getAiKeyManager } from './ai-key-manager'
import type {
  SyncStatus,
  SyncConfig,
  BatchProgress,
  SessionResultsPayload,
  QuestionPayload,
  QuestionUpdatePayload
} from './types'

// ============================================================================
// IPC Channels
// ============================================================================

const CHANNELS = {
  // Queries
  GET_STATUS: 'sync:get-status',
  GET_CONFIG: 'sync:get-config',
  GET_TIME_SINCE_SYNC: 'sync:get-time-since-sync',

  // Commands
  START: 'sync:start',
  STOP: 'sync:stop',
  PAUSE: 'sync:pause',
  RESUME: 'sync:resume',
  FORCE_SYNC: 'sync:force-sync',
  UPDATE_CONFIG: 'sync:update-config',

  // New data type sync commands
  SYNC_SESSION_RESULTS: 'sync:session-results',
  SYNC_QUESTION: 'sync:question',
  SYNC_QUESTION_UPDATE: 'sync:question-update',
  GET_AI_KEY: 'sync:get-ai-key',

  // Events (sent to renderer)
  STATUS_UPDATE: 'sync:status-update',
  PROGRESS_UPDATE: 'sync:progress-update',
  ERROR: 'sync:error',
  BATCH_COMPLETE: 'sync:batch-complete',
  NETWORK_CHANGE: 'sync:network-change'
}

// ============================================================================
// Event Forwarding
// ============================================================================

let eventListenersRegistered = false

function sendToRenderer(channel: string, data: unknown): void {
  // Send to all windows — the main window has the sync store,
  // but other windows (e.g. floating panel) might also need updates.
  // Using getAllWindows() instead of a single window reference avoids
  // the bug where getAllWindows()[0] could be the floating panel.
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, data)
    }
  }
}

/**
 * Register event listeners on the live sync service instance to forward
 * events to the renderer via IPC. Must be called AFTER initSyncService()
 * so the listeners are on the actual running instance.
 */
export function setupSyncEventForwarding(): void {
  if (eventListenersRegistered) return

  const service = getSyncService()

  service.on('status-change', (status: SyncStatus) => {
    sendToRenderer(CHANNELS.STATUS_UPDATE, status)
  })

  service.on('progress', (progress: BatchProgress) => {
    sendToRenderer(CHANNELS.PROGRESS_UPDATE, progress)
  })

  service.on('error', (error: { message: string; captureIds?: string[] }) => {
    sendToRenderer(CHANNELS.ERROR, error)
  })

  service.on('batch-complete', (result: { synced: number; failed: number }) => {
    sendToRenderer(CHANNELS.BATCH_COMPLETE, result)
  })

  service.on('network-change', (networkStatus: { isOnline: boolean; connectionType: string }) => {
    sendToRenderer(CHANNELS.NETWORK_CHANGE, networkStatus)
  })

  eventListenersRegistered = true
}

// ============================================================================
// IPC Handler Registration
// ============================================================================

export function registerSyncIpcHandlers(): void {
  // NOTE: IPC handlers use getSyncService() inline instead of a cached reference.
  // This ensures they always operate on the live instance, even if initSyncService()
  // replaces the singleton after this function runs.

  // ============================================
  // Query Handlers
  // ============================================

  ipcMain.handle(CHANNELS.GET_STATUS, (): SyncStatus => {
    return getSyncService().getStatus()
  })

  ipcMain.handle(CHANNELS.GET_CONFIG, (): SyncConfig | null => {
    return getSyncService().getConfig()
  })

  ipcMain.handle(CHANNELS.GET_TIME_SINCE_SYNC, (): string | null => {
    return getSyncService().getTimeSinceSync()
  })

  // ============================================
  // Command Handlers
  // ============================================

  ipcMain.handle(CHANNELS.START, (): { success: boolean; error?: string } => {
    try {
      getSyncService().start()
      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  })

  ipcMain.handle(CHANNELS.STOP, (): { success: boolean; error?: string } => {
    try {
      getSyncService().stop()
      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  })

  ipcMain.handle(CHANNELS.PAUSE, (): { success: boolean; error?: string } => {
    try {
      getSyncService().pause()
      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  })

  ipcMain.handle(CHANNELS.RESUME, (): { success: boolean; error?: string } => {
    try {
      getSyncService().resume()
      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  })

  ipcMain.handle(
    CHANNELS.FORCE_SYNC,
    async (): Promise<{ success: boolean; error?: string }> => {
      try {
        await getSyncService().forceSync()
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  ipcMain.handle(
    CHANNELS.UPDATE_CONFIG,
    (_event, config: Partial<SyncConfig>): { success: boolean; error?: string } => {
      try {
        // Strip apiBaseUrl from renderer-provided config to prevent redirect attacks
        const { apiBaseUrl: _stripped, ...safeConfig } = config
        getSyncService().updateConfig(safeConfig)
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // ============================================
  // New Data Type Sync Handlers
  // ============================================

  ipcMain.handle(
    CHANNELS.SYNC_SESSION_RESULTS,
    async (
      _event,
      results: SessionResultsPayload
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const success = await getSyncService().syncSessionResults(results)
        return { success }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  ipcMain.handle(
    CHANNELS.SYNC_QUESTION,
    async (
      _event,
      question: QuestionPayload
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const success = await getSyncService().syncQuestion(question)
        return { success }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  ipcMain.handle(
    CHANNELS.SYNC_QUESTION_UPDATE,
    async (
      _event,
      id: string,
      update: QuestionUpdatePayload
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const success = await getSyncService().syncQuestionUpdate(id, update)
        return { success }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  ipcMain.handle(
    CHANNELS.GET_AI_KEY,
    async (): Promise<{ success: boolean; key?: string; error?: string }> => {
      try {
        const keyManager = getAiKeyManager()
        const key = await keyManager.getKey()
        return { success: true, key }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  console.log('[Sync] IPC handlers registered')
}

export function unregisterSyncIpcHandlers(): void {
  ipcMain.removeHandler(CHANNELS.GET_STATUS)
  ipcMain.removeHandler(CHANNELS.GET_CONFIG)
  ipcMain.removeHandler(CHANNELS.GET_TIME_SINCE_SYNC)
  ipcMain.removeHandler(CHANNELS.START)
  ipcMain.removeHandler(CHANNELS.STOP)
  ipcMain.removeHandler(CHANNELS.PAUSE)
  ipcMain.removeHandler(CHANNELS.RESUME)
  ipcMain.removeHandler(CHANNELS.FORCE_SYNC)
  ipcMain.removeHandler(CHANNELS.UPDATE_CONFIG)
  ipcMain.removeHandler(CHANNELS.SYNC_SESSION_RESULTS)
  ipcMain.removeHandler(CHANNELS.SYNC_QUESTION)
  ipcMain.removeHandler(CHANNELS.SYNC_QUESTION_UPDATE)
  ipcMain.removeHandler(CHANNELS.GET_AI_KEY)

  eventListenersRegistered = false
  console.log('[Sync] IPC handlers unregistered')
}

// ============================================================================
// Exported Constants
// ============================================================================

export { CHANNELS as SYNC_IPC_CHANNELS }
