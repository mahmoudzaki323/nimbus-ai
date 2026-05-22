// Handle EPIPE errors on stdout/stderr (prevents crash when output stream is closed)
// This must be FIRST, before any console.log calls
process.stdout?.on?.('error', (err) => {
  if (err.code === 'EPIPE') return // Silently ignore EPIPE
  throw err
})
process.stderr?.on?.('error', (err) => {
  if (err.code === 'EPIPE') return // Silently ignore EPIPE
  throw err
})

// Load environment variables first (must be before other imports that use them)
import 'dotenv/config'

// Initialize Sentry crash reporting as early as possible
import { initSentry } from './sentry'
initSentry()

import { app, globalShortcut, BrowserWindow } from 'electron'

// Local modules
import {
  createMainWindow,
  showMainWindow,
  registerWindowLifecycleHandlers,
  setAppQuitting,
  destroyMainWindow
} from './window-manager'
import { setupAppMenu } from './app-menu'
import { destroyFloatingWindow } from './floating-window'
import { registerIpcHandlers, checkPermissions, PermissionsStatus } from './ipc-handlers'
import { createTray, updateTrayIcon, updateLastSyncTime, destroyTray, TrayCallbacks } from './tray-manager'
import { initPowerMonitor, destroyPowerMonitor, SystemPowerState } from './power-monitor'
import { registerAuthHandlers, tryAutoLogin, getCurrentUser } from './auth'
import {
  registerProtocolHandler,
  handleDeepLink,
  setupMacOSDeepLinkHandler
} from './auth/oauth-handler'

// Local storage
import { initStorage, shutdownStorage, isStorageInitialized } from './storage'
import { registerStorageIpcHandlers, unregisterStorageIpcHandlers } from './storage/ipc'
import { markDatabaseShuttingDown, getSetting, setSetting } from './storage/database'
import { initTaskSessions } from './task-sessions'
import {
  startRecording,
  pauseRecording,
  resumeRecording,
  stopRecording
} from './recording-control'

// Capture engine
import {
  registerCaptureIpcHandlers,
  unregisterCaptureIpcHandlers,
  setMainWindowForCapture,
  stopCaptureEngine,
  getCaptureEngineState,
  getCaptureStatistics
} from './capture'

// Sync engine
import {
  registerSyncIpcHandlers,
  unregisterSyncIpcHandlers,
  setupSyncEventForwarding,
  initSyncService,
  shutdownSyncService,
  getSyncService
} from './sync'

// Question system
import {
  initQuestionService,
  shutdownQuestionService
} from './questions'

// Tasks system
import { registerTasksIpcHandlers } from './tasks/ipc'

// Platforms system
import { registerPlatformsIpcHandlers } from './platforms/ipc'

// Chat system
import { registerChatIpcHandlers } from './chat'

import { execFile } from 'child_process'
import { promisify } from 'util'
import { initAutoUpdater, shutdownAutoUpdater, isInstallingUpdate } from './auto-updater'

const execFileAsync = promisify(execFile)
import { getSessionAIOrchestrator } from './ai/session-ai-orchestrator'
import { initAnalytics, trackEvent, shutdownAnalytics } from './lib/analytics'
import { createLogger, logAppStartup, flushLogger } from './lib/logger'

const log = createLogger('app')

/** True when running under Playwright smoke tests (`NIMBUS_TEST_MODE=true`). */
export const isTestMode = process.env.NIMBUS_TEST_MODE === 'true'

/**
 * Nimbus Electron Main Process
 *
 * Features:
 * - Frameless window with custom titlebar support
 * - System tray with multiple states (recording, paused, syncing, error)
 * - IPC communication between main and renderer
 * - App lifecycle handlers (single instance, hide on close on macOS)
 * - Power monitor integration for activity detection
 * - Permissions check for screen recording and accessibility
 */

// Track whether we auto-paused due to power state transitions.
let autoPausedForPower = false

/**
 * Toggle recording pause state
 */
function toggleRecording(): void {
  const engineState = getCaptureEngineState()

  if (engineState === 'recording') {
    // Pause recording
    const result = pauseRecording()
    if (!result.success) {
      log.error({ err: result.error }, 'failed to pause recording')
      return
    }
    autoPausedForPower = false
    updateTrayIcon('paused')
    log.info('recording paused')
    return
  }

  // Start or resume recording
  const result = startRecording()
  if (!result.success) {
    log.error({ err: result.error }, 'failed to start recording')
    return
  }

  if (result.state === 'recording') {
    autoPausedForPower = false
    updateTrayIcon('recording')
    log.info(engineState === 'paused' ? 'recording resumed' : 'recording started')

    if (engineState === 'stopped') {
      const stats = getCaptureStatistics()
      log.info({ totalCaptures: stats.totalCaptures }, 'capture session started')
    }
  } else {
    log.error({ state: result.state }, 'recording did not enter recording state')
  }
}

/**
 * Handle power state changes
 */
function handlePowerStateChange(state: SystemPowerState): void {
  log.info({ powerState: state }, 'power state changed')
  const engineState = getCaptureEngineState()

  switch (state) {
    case 'active':
      if (autoPausedForPower && engineState !== 'paused') {
        autoPausedForPower = false
      }
      // Resume only if Nimbus paused recording due to power transition.
      if (engineState === 'paused' && autoPausedForPower) {
        const result = resumeRecording()
        if (!result.success) {
          log.error({ err: result.error }, 'failed to auto-resume recording after power transition')
          break
        }
        autoPausedForPower = false
        updateTrayIcon('recording')
        log.info('recording auto-resumed - system active')
      }
      break

    case 'idle':
      log.debug('system idle - capture engine will reduce capture frequency')
      break

    case 'locked':
    case 'suspended':
      if (engineState === 'recording') {
        const result = pauseRecording()
        if (!result.success) {
          log.error({ err: result.error }, 'failed to auto-pause recording for power transition')
          break
        }
        autoPausedForPower = true
        updateTrayIcon('paused')
        log.info({ powerState: state }, 'recording auto-paused due to power state')
      }
      break
  }
}

/**
 * Handle idle state changes
 */
function handleIdleStateChange(isIdle: boolean, idleTime: number): void {
  log.debug({ isIdle, idleTimeSec: idleTime }, 'idle state changed')
}

/**
 * Handle battery state changes
 */
function handleBatteryChange(isOnBattery: boolean): void {
  log.debug({ isOnBattery }, 'battery state changed')
}

/**
 * Setup sync service event listeners for tray updates
 */
function setupSyncEventListeners(
  syncService: ReturnType<typeof getSyncService>
): void {
  syncService.on('status-change', (status) => {
    // Update tray icon based on sync state
    if (status.state === 'syncing') {
      updateTrayIcon('syncing')
    } else if (status.state === 'error') {
      updateTrayIcon('error')
    } else if (getCaptureEngineState() === 'recording') {
      updateTrayIcon('recording')
    } else {
      updateTrayIcon('paused')
    }

    // Update last sync time in tray
    if (status.lastSyncTime) {
      updateLastSyncTime(new Date(status.lastSyncTime))
    }
  })

  syncService.on('batch-complete', () => {
    // Restore normal tray icon after sync
    if (getCaptureEngineState() === 'recording') {
      updateTrayIcon('recording')
    } else {
      updateTrayIcon('paused')
    }
  })
}

/**
 * Check and log permissions status
 */
function logPermissionsStatus(): void {
  const permissions: PermissionsStatus = checkPermissions()
  log.info({ screenRecording: permissions.screenRecording, accessibility: permissions.accessibility }, 'permissions status')

  if (permissions.screenRecording !== 'granted') {
    log.warn('screen recording permission not granted — capture will not work')
  }
}

/**
 * Detect version change and reset stale macOS TCC permissions.
 *
 * When a new DMG is installed, the app binary's code directory hash changes.
 * macOS TCC entries from the old binary become stale — they appear "granted"
 * in System Settings but APIs return "denied". `tccutil reset` clears the
 * stale entries so the user gets fresh permission prompts.
 *
 * Returns true if stale permissions were detected and reset.
 */
async function handleStalePermissionsAfterUpdate(mainWindow: BrowserWindow | null): Promise<boolean> {
  if (process.platform !== 'darwin') return false

  const currentVersion = app.getVersion()
  const lastVersion = getSetting('last_run_version')

  // Always persist the current version
  setSetting('last_run_version', currentVersion)

  if (!lastVersion || lastVersion === currentVersion) return false

  log.info({ from: lastVersion, to: currentVersion }, 'app version changed')

  const permissions = checkPermissions()
  const screenDenied = permissions.screenRecording !== 'granted'
  const accessibilityDenied = permissions.accessibility !== 'granted'

  if (!screenDenied && !accessibilityDenied) {
    log.info('permissions still valid after update — no TCC reset needed')
    return false
  }

  log.warn(
    { screenRecording: permissions.screenRecording, accessibility: permissions.accessibility },
    'permissions denied after version change — resetting stale TCC entries'
  )

  const bundleId = 'com.nimbus.app'

  try {
    if (screenDenied) {
      await execFileAsync('/usr/bin/tccutil', ['reset', 'ScreenCapture', bundleId])
      log.info('reset stale ScreenCapture TCC entry')
    }
    if (accessibilityDenied) {
      await execFileAsync('/usr/bin/tccutil', ['reset', 'Accessibility', bundleId])
      log.info('reset stale Accessibility TCC entry')
    }
  } catch (err) {
    log.error({ err }, 'failed to reset TCC entries')
    return false
  }

  // Notify renderer so it can re-show the permissions onboarding step
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('permissions:stale-after-update')
  }

  return true
}

/**
 * Tray callbacks
 */
const trayCallbacks: TrayCallbacks = {
  onPauseResume: () => {
    toggleRecording()
  },
  onEndTask: () => {
    try {
      const result = stopRecording()
      if (!result.success) {
        log.error({ err: result.error }, 'failed to end task from tray')
        return
      }

      autoPausedForPower = false
      updateTrayIcon('paused')
      log.info('task ended (tray)')
    } catch (error) {
      log.error({ err: error }, 'failed to end task from tray')
    }
  },
  onOpenSettings: () => {
    // Navigate to settings in the renderer
    // The renderer will handle this via the URL or IPC
    showMainWindow()
  }
}

/**
 * Initialize the application
 */
async function initializeApp(): Promise<void> {
  // Set app user model id for Windows
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.nimbus.app')
  }

  // Initialize local storage system (SQLite + filesystem)
  initStorage()
  log.info('local storage initialized')

  // Log app startup info
  logAppStartup()

  // Initialize analytics (after storage, so consent check works) — skip in test mode
  if (!isTestMode) {
    await initAnalytics()
  }

  // Initialize task session state
  initTaskSessions()
  log.info('task sessions initialized')

  // Register IPC handlers
  registerIpcHandlers()
  registerStorageIpcHandlers()
  registerCaptureIpcHandlers()
  registerAuthHandlers()
  registerSyncIpcHandlers()
  registerTasksIpcHandlers()
  registerPlatformsIpcHandlers()
  registerChatIpcHandlers()
  registerWindowLifecycleHandlers()
  log.info('all IPC handlers registered')

  // Enable DevTools in development (skip in test mode to avoid stealing focus)
  if (!isTestMode) {
    app.on('browser-window-created', (_, window) => {
      if (!app.isPackaged) {
        window.webContents.openDevTools()
      }
    })
  }

  // Create main window
  const mainWindow = createMainWindow()
  log.info('main window created')

  // Set up application menu (View -> Toggle Sidebar)
  setupAppMenu()

  // Set main window for targeted IPC capture events
  if (mainWindow) {
    setMainWindowForCapture(mainWindow.id)
  }

  // Initialize question service with main window reference
  initQuestionService(mainWindow || undefined)

  // Initialize auto-updater (skips in dev mode)
  if (mainWindow && !isTestMode) {
    initAutoUpdater(mainWindow)
  }

  // Create system tray
  if (!isTestMode) {
    createTray(trayCallbacks)
  }

  // Initialize power monitor
  if (!isTestMode) {
    initPowerMonitor({
      onPowerStateChange: handlePowerStateChange,
      onIdleStateChange: handleIdleStateChange,
      onBatteryChange: handleBatteryChange
    })
    log.info('power monitor initialized')
  }

  // Check permissions
  logPermissionsStatus()

  // Detect stale TCC permissions after app update (macOS only)
  if (mainWindow && !isTestMode) {
    const wasReset = await handleStalePermissionsAfterUpdate(mainWindow)
    if (wasReset) {
      log.info('stale TCC entries cleared — user will see fresh permission prompts')
    }
  }

  // Initialize sync service
  const syncService = initSyncService()
  setupSyncEventListeners(syncService)
  setupSyncEventForwarding()
  log.info('sync service initialized')

  // Register global shortcuts (skip in test mode — may conflict with other shortcuts)
  if (!isTestMode) {
    registerGlobalShortcuts()
  }

  // Skip auto-login, sync start, AI orchestrator, and analytics in test mode
  if (!isTestMode) {
    // Try to auto-login with stored credentials
    const autoLoginSuccess = await tryAutoLogin()
    log.info({ autoLoginSuccess }, 'auto-login attempt completed')

    // Start sync service if authenticated
    if (autoLoginSuccess) {
      syncService.start()
      log.info('sync service started (auto-login successful)')

      // Initialize production session AI pipeline
      const user = await getCurrentUser()
      if (user) {
        try {
          await getSessionAIOrchestrator().initialize()
          log.info('session AI orchestrator initialized')
        } catch (error) {
          log.error({ err: error }, 'failed to initialize session AI orchestrator')
        }
      }
    } else {
      log.info('session AI not initialized — auto-login failed')
    }

    // Start in paused state by default
    // User must explicitly start recording
    updateTrayIcon('paused')

    // Track app launch
    void trackEvent('app_launched', {
      version: app.getVersion(),
      os: process.platform,
      is_first_launch: !autoLoginSuccess
    })
  } else {
    log.info('test mode — skipping auto-login, sync, AI orchestrator, analytics')
  }
}

/**
 * Register global keyboard shortcuts
 */
function registerGlobalShortcuts(): void {
  // Toggle recording (Cmd+Shift+R)
  globalShortcut.register('CommandOrControl+Shift+R', () => {
    toggleRecording()
  })

  // Show dashboard (Cmd+D) - only works when app has focus
  // This is handled by menu accelerators for global access
}

/**
 * Clean up before quit.
 * Async to properly await in-flight operations (sync ticks, etc.)
 * before closing the database — prevents native mutex crash.
 */
async function cleanup(): Promise<void> {
  log.info('cleaning up...')

  globalShortcut.unregisterAll()

  // Stop any active recording so the session is properly ended in SQLite
  // (sets ended_at, preventing stale "still recording" state on next launch).
  // stopRecording() fires Prompt B asynchronously via the orchestrator.
  const stopResult = stopRecording()

  // Give Prompt B a chance to complete before tearing everything down.
  // If it finishes in time, the session is fully finalized (tasks, steps, platforms).
  // If it times out, the workflow stays in 'processing' state and will be
  // recovered on next launch by runWorkflowRecovery().
  if (stopResult.aiSessionId) {
    const completed = await getSessionAIOrchestrator().awaitSessionEnd(stopResult.aiSessionId, 15_000)
    if (completed) {
      log.info('Prompt B completed before quit')
    } else {
      log.warn('Prompt B timed out during quit — will recover on next launch')
    }
  }

  stopCaptureEngine()
  unregisterCaptureIpcHandlers()

  // Await sync service shutdown — waits for any in-flight sync tick to finish
  // so it doesn't try to use the database after we close it.
  await shutdownSyncService()
  unregisterSyncIpcHandlers()

  shutdownQuestionService()

  getSessionAIOrchestrator().shutdown()

  shutdownAutoUpdater()

  await shutdownAnalytics()

  unregisterStorageIpcHandlers()

  // Mark DB as shutting down right before closing it. All services and their
  // background timers are already stopped above, so no callbacks will race
  // with db.close(). Placing this earlier caused uncaught exceptions when
  // timers (backup, cleanup, question expiration) fired in the gap.
  markDatabaseShuttingDown()

  if (isStorageInitialized()) {
    await shutdownStorage()
  }

  destroyPowerMonitor()
  destroyTray()
  destroyFloatingWindow()
  destroyMainWindow()

  log.info('cleanup complete')
  flushLogger()
}

// =============================================================================
// App Entry Point
// =============================================================================

// Register OAuth protocol handler (nimbus://) before app.whenReady()
registerProtocolHandler(app)

// Request single instance lock
const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  // Another instance is already running — use console here since logger may not be ready
  console.log('Another instance is already running. Quitting.')
  app.quit()
} else {
  // Handle second instance attempt (Windows/Linux deep links come through here)
  app.on('second-instance', (_event, commandLine) => {
    const oauthUrl = commandLine.find((arg) => arg.startsWith('nimbus://'))
    if (oauthUrl) {
      handleDeepLink(oauthUrl).catch((error) => {
        log.error({ err: error }, 'failed to handle deep link')
      })
    }
    log.info('second instance attempted, focusing existing window')
    showMainWindow()
  })

  // macOS: Handle deep links via open-url event
  setupMacOSDeepLinkHandler(app, (url) => {
    handleDeepLink(url).catch((error) => {
      log.error({ err: error }, 'failed to handle deep link')
    })
  })

  // App is ready
  app.whenReady().then(() => {
    initializeApp().catch((error) => {
      log.error({ err: error }, 'failed to initialize app')
      app.quit()
    })
  })

  // Handle before-quit
  // Use a flag to prevent re-entrance when we call app.quit() after async cleanup.
  let cleanupDone = false
  app.on('before-quit', (event) => {
    setAppQuitting(true)

    if (cleanupDone || isInstallingUpdate()) {
      return // Let quit proceed — either cleanup done or updater needs unblocked quit
    }

    // Prevent Electron from quitting until async cleanup finishes.
    // This ensures in-flight sync ticks complete before we close the database,
    // preventing a native mutex crash (uv_mutex_destroy on a locked mutex).
    event.preventDefault()
    cleanup()
      .catch((err) => {
        log.error({ err }, 'error during cleanup')
      })
      .finally(() => {
        cleanupDone = true
        app.quit()
      })
  })

  // Handle will-quit
  app.on('will-quit', () => {
    // Final cleanup
    globalShortcut.unregisterAll()
  })
}
