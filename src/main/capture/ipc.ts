/**
 * Capture Engine IPC Handlers
 *
 * Handles IPC communication between the main process and renderer
 * for capture engine control and status updates.
 */

import { ipcMain, BrowserWindow } from 'electron'
import { handleCaptureStateChange } from '../floating-window'
import { updateTrayIcon } from '../tray-manager'
import {
  initCaptureEngine,
  stopCaptureEngine,
  triggerManualCapture,
  getCaptureEngineState,
  getCaptureStatistics,
  getCaptureConfig,
  updateCaptureConfig,
  getCaptureEngineStatus,
  resetCaptureStatistics,
  CaptureEngineStatus
} from './engine'
import {
  CaptureConfig,
  CaptureStatistics,
  CaptureEngineState,
  RawCapture,
  ActiveApp
} from './types'
import {
  addBlockedApp,
  removeBlockedApp,
  addBlockedUrl,
  removeBlockedUrl,
  getAllBlockedApps,
  getAllBlockedUrls
} from './privacy-filter'
import {
  startRecording,
  stopRecording,
  pauseRecording,
  resumeRecording
} from '../recording-control'

// IPC Channel names
export const CAPTURE_IPC_CHANNELS = {
  // Engine control
  START: 'capture:start',
  STOP: 'capture:stop',
  PAUSE: 'capture:pause',
  RESUME: 'capture:resume',
  MANUAL_CAPTURE: 'capture:manual',

  // Status queries
  GET_STATE: 'capture:get-state',
  GET_STATISTICS: 'capture:get-statistics',
  GET_CONFIG: 'capture:get-config',
  GET_STATUS: 'capture:get-status',

  // Configuration
  UPDATE_CONFIG: 'capture:update-config',
  RESET_STATISTICS: 'capture:reset-statistics',

  // Privacy
  ADD_BLOCKED_APP: 'capture:add-blocked-app',
  REMOVE_BLOCKED_APP: 'capture:remove-blocked-app',
  ADD_BLOCKED_URL: 'capture:add-blocked-url',
  REMOVE_BLOCKED_URL: 'capture:remove-blocked-url',
  GET_BLOCKED_APPS: 'capture:get-blocked-apps',
  GET_BLOCKED_URLS: 'capture:get-blocked-urls',

  // Events (sent to renderer)
  STATE_CHANGED: 'capture:state-changed',
  STATISTICS_UPDATED: 'capture:statistics-updated',
  CAPTURE_SAVED: 'capture:saved',
  CAPTURE_ERROR: 'capture:error',
  PRIVACY_BLOCKED: 'capture:privacy-blocked'
} as const

// Keep track of registered handlers
let handlersRegistered = false
// Track the main window for targeted IPC
let mainWindowId: number | null = null

/**
 * Set the main window for targeted IPC events
 * Should be called when the main window is created
 */
export function setMainWindowForCapture(windowId: number): void {
  mainWindowId = windowId
  console.log(`[CaptureIPC] Main window set: ${windowId}`)
}

/**
 * Send event to all windows, prioritizing the main dashboard window first.
 * This keeps dashboard + floating panel state in sync.
 */
function sendToWindows(channel: string, data: unknown): void {
  const sentWindowIds = new Set<number>()

  if (mainWindowId !== null) {
    const mainWindow = BrowserWindow.fromId(mainWindowId)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, data)
      sentWindowIds.add(mainWindow.id)
    }
  }

  // Broadcast to remaining windows (e.g., floating panel)
  const windows = BrowserWindow.getAllWindows()
  for (const window of windows) {
    if (!window.isDestroyed() && !sentWindowIds.has(window.id)) {
      window.webContents.send(channel, data)
    }
  }
}

/**
 * Register capture engine IPC handlers
 */
export function registerCaptureIpcHandlers(): void {
  if (handlersRegistered) {
    console.log('[CaptureIPC] Handlers already registered')
    return
  }

  // Initialize capture engine with callbacks
  initCaptureEngine(undefined, {
    onStateChange: (state: CaptureEngineState) => {
      sendToWindows(CAPTURE_IPC_CHANNELS.STATE_CHANGED, state)
      handleCaptureStateChange(state)
      updateTrayIcon(state === 'recording' ? 'recording' : 'paused')
    },
    onStatisticsUpdate: (stats: CaptureStatistics) => {
      sendToWindows(CAPTURE_IPC_CHANNELS.STATISTICS_UPDATED, stats)
    },
    onCapture: (capture: RawCapture) => {
      // Send metadata only (not the full screenshot buffer)
      sendToWindows(CAPTURE_IPC_CHANNELS.CAPTURE_SAVED, {
        timestamp: capture.timestamp,
        triggerType: capture.triggerType,
        activeApp: capture.activeApp,
        activeUrl: capture.activeUrl
      })
    },
    onCaptureError: (error: Error) => {
      sendToWindows(CAPTURE_IPC_CHANNELS.CAPTURE_ERROR, {
        message: error.message,
        stack: error.stack
      })
    },
    onPrivacyBlock: (app: ActiveApp) => {
      sendToWindows(CAPTURE_IPC_CHANNELS.PRIVACY_BLOCKED, app)
    }
  })

  // Engine control handlers
  ipcMain.handle(CAPTURE_IPC_CHANNELS.START, async () => {
    const result = startRecording()
    if (!result.success && result.error) {
      console.error('[CaptureIPC] Error starting capture:', result.error)
    }
    return result
  })

  ipcMain.handle(CAPTURE_IPC_CHANNELS.STOP, async () => {
    const result = stopRecording()
    if (!result.success && result.error) {
      console.error('[CaptureIPC] Error stopping capture:', result.error)
    }
    return result
  })

  ipcMain.handle(CAPTURE_IPC_CHANNELS.PAUSE, async () => {
    const result = pauseRecording()
    if (!result.success && result.error) {
      console.error('[CaptureIPC] Error pausing capture:', result.error)
    }
    return result
  })

  ipcMain.handle(CAPTURE_IPC_CHANNELS.RESUME, async () => {
    const result = resumeRecording()
    if (!result.success && result.error) {
      console.error('[CaptureIPC] Error resuming capture:', result.error)
    }
    return result
  })

  ipcMain.handle(CAPTURE_IPC_CHANNELS.MANUAL_CAPTURE, async () => {
    await triggerManualCapture()
    return true
  })

  // Legacy recording status handler (used by preload recording.getStatus())
  ipcMain.handle('recording:status', async () => {
    const state = getCaptureEngineState()
    const stats = getCaptureStatistics()
    return {
      state,
      isRecording: state === 'recording',
      isPaused: state === 'paused',
      isStopped: state === 'stopped',
      captureCount: stats.totalCaptures,
      capturesThisSession: stats.capturesThisSession
    }
  })

  // Status query handlers
  ipcMain.handle(CAPTURE_IPC_CHANNELS.GET_STATE, async (): Promise<CaptureEngineState> => {
    return getCaptureEngineState()
  })

  ipcMain.handle(
    CAPTURE_IPC_CHANNELS.GET_STATISTICS,
    async (): Promise<CaptureStatistics> => {
      return getCaptureStatistics()
    }
  )

  ipcMain.handle(CAPTURE_IPC_CHANNELS.GET_CONFIG, async (): Promise<CaptureConfig> => {
    return getCaptureConfig()
  })

  ipcMain.handle(
    CAPTURE_IPC_CHANNELS.GET_STATUS,
    async (): Promise<CaptureEngineStatus> => {
      return getCaptureEngineStatus()
    }
  )

  // Configuration handlers
  ipcMain.handle(
    CAPTURE_IPC_CHANNELS.UPDATE_CONFIG,
    async (_, config: Partial<CaptureConfig>) => {
      updateCaptureConfig(config)
      return getCaptureConfig()
    }
  )

  ipcMain.handle(CAPTURE_IPC_CHANNELS.RESET_STATISTICS, async () => {
    resetCaptureStatistics()
    return true
  })

  // Privacy handlers
  ipcMain.handle(CAPTURE_IPC_CHANNELS.ADD_BLOCKED_APP, async (_, bundleId: string) => {
    addBlockedApp(bundleId)
    return getAllBlockedApps()
  })

  ipcMain.handle(
    CAPTURE_IPC_CHANNELS.REMOVE_BLOCKED_APP,
    async (_, bundleId: string) => {
      removeBlockedApp(bundleId)
      return getAllBlockedApps()
    }
  )

  ipcMain.handle(CAPTURE_IPC_CHANNELS.ADD_BLOCKED_URL, async (_, pattern: string) => {
    addBlockedUrl(pattern)
    return getAllBlockedUrls()
  })

  ipcMain.handle(CAPTURE_IPC_CHANNELS.REMOVE_BLOCKED_URL, async (_, pattern: string) => {
    removeBlockedUrl(pattern)
    return getAllBlockedUrls()
  })

  ipcMain.handle(
    CAPTURE_IPC_CHANNELS.GET_BLOCKED_APPS,
    async (): Promise<string[]> => {
      return getAllBlockedApps()
    }
  )

  ipcMain.handle(
    CAPTURE_IPC_CHANNELS.GET_BLOCKED_URLS,
    async (): Promise<string[]> => {
      return getAllBlockedUrls()
    }
  )

  handlersRegistered = true
  console.log('[CaptureIPC] Handlers registered')
}

/**
 * Unregister capture engine IPC handlers
 */
export function unregisterCaptureIpcHandlers(): void {
  if (!handlersRegistered) {
    return
  }

  // Stop engine first
  stopCaptureEngine()

  // Remove legacy recording:status handler
  try {
    ipcMain.removeHandler('recording:status')
  } catch {
    // Handler may not exist
  }

  // Remove all handlers
  Object.values(CAPTURE_IPC_CHANNELS).forEach((channel) => {
    // Only remove handle channels, not event channels
    if (!channel.includes('-')) {
      try {
        ipcMain.removeHandler(channel)
      } catch {
        // Handler may not exist
      }
    }
  })

  handlersRegistered = false
  console.log('[CaptureIPC] Handlers unregistered')
}

/**
 * Check if handlers are registered
 */
export function areCaptureIpcHandlersRegistered(): boolean {
  return handlersRegistered
}
