import { BrowserWindow, shell, app } from 'electron'
import { join } from 'path'
import { applyGlassEffectOnLoad, isGlassSupported } from './liquid-glass'

/**
 * Window Manager for Nimbus
 *
 * Handles:
 * - Frameless window creation with custom titlebar support
 * - Window dimensions and constraints
 * - macOS traffic light positioning
 * - Vibrancy/transparency effects
 * - Hide on close behavior (macOS)
 */

let mainWindow: BrowserWindow | null = null
let isAppQuitting = false

/**
 * Window configuration from spec Section 9.6
 */
const WINDOW_CONFIG = {
  // Dimensions
  defaultWidth: 1200,
  defaultHeight: 800,
  minWidth: 900,
  minHeight: 600,

  // macOS traffic light position
  trafficLightPosition: { x: 16, y: 18 },

  // Background color (dark theme)
  backgroundColor: '#0f0f10'
}

/**
 * Create the main application window
 */
export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show()
    mainWindow.focus()
    return mainWindow
  }

  // Check if we should use liquid glass (macOS only, requires transparent window)
  const useGlass = process.platform === 'darwin' && isGlassSupported()

  mainWindow = new BrowserWindow({
    // Dimensions
    width: WINDOW_CONFIG.defaultWidth,
    height: WINDOW_CONFIG.defaultHeight,
    minWidth: WINDOW_CONFIG.minWidth,
    minHeight: WINDOW_CONFIG.minHeight,

    // Frameless window with macOS traffic lights
    frame: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: WINDOW_CONFIG.trafficLightPosition,

    // Visual effects: use transparent for liquid glass, or vibrancy as fallback
    // Note: vibrancy must NOT be set when using liquid glass (per library docs)
    transparent: useGlass,
    vibrancy: useGlass ? undefined : 'under-window',
    visualEffectState: useGlass ? undefined : 'active',
    backgroundColor: useGlass ? '#00000000' : WINDOW_CONFIG.backgroundColor,

    // Don't show until ready
    show: false,

    // Web preferences for security
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Apply liquid glass effect when content loads (macOS only)
  if (useGlass) {
    applyGlassEffectOnLoad(mainWindow)
  }

  // Show window when ready to prevent white flash
  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  // Fullscreen state updates for renderer layout adjustments
  const emitFullscreenState = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:fullscreen-changed', mainWindow.isFullScreen())
    }
  }

  mainWindow.on('enter-full-screen', emitFullscreenState)
  mainWindow.on('leave-full-screen', emitFullscreenState)
  mainWindow.webContents.on('did-finish-load', emitFullscreenState)

  // Handle window close - hide instead of close on macOS
  mainWindow.on('close', (event) => {
    if (process.platform === 'darwin' && !isAppQuitting) {
      event.preventDefault()
      mainWindow?.hide()
      return false
    }
    return true
  })

  // Handle window closed
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // Handle external links — only allow http: and https: schemes
  mainWindow.webContents.setWindowOpenHandler((details) => {
    try {
      const url = new URL(details.url)
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        shell.openExternal(details.url)
      } else {
        console.warn('[WindowManager] Blocked external URL with disallowed protocol:', url.protocol)
      }
    } catch {
      console.warn('[WindowManager] Blocked invalid external URL')
    }
    return { action: 'deny' }
  })

  // Log renderer failures and console output for diagnosis
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error('[Renderer] did-fail-load', {
      errorCode,
      errorDescription,
      validatedURL
    })
  })

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Renderer] render-process-gone', details)
  })

  mainWindow.webContents.on('console-message', (event) => {
    const levelLabel = ['debug', 'info', 'warn', 'error'][event.level] || 'log'
    console.log(`[Renderer][${levelLabel}] ${event.message} (${event.sourceId}:${event.line})`)
  })

  // Load the renderer
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

/**
 * Get the main window instance
 */
export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

/**
 * Show the main window
 */
export function showMainWindow(): void {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    }
    mainWindow.show()
    mainWindow.focus()
  } else {
    createMainWindow()
  }
}

/**
 * Hide the main window
 */
export function hideMainWindow(): void {
  mainWindow?.hide()
}

/**
 * Toggle main window visibility
 */
export function toggleMainWindow(): void {
  if (mainWindow?.isVisible()) {
    hideMainWindow()
  } else {
    showMainWindow()
  }
}

/**
 * Set app quitting state
 * When true, window will actually close instead of hide
 */
export function setAppQuitting(quitting: boolean): void {
  isAppQuitting = quitting
}

/**
 * Check if app is quitting
 */
export function isQuitting(): boolean {
  return isAppQuitting
}

/**
 * Destroy the main window
 */
export function destroyMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    isAppQuitting = true
    mainWindow.destroy()
    mainWindow = null
  }
}

/**
 * Register app lifecycle handlers for proper window behavior
 */
export function registerWindowLifecycleHandlers(): void {
  // On macOS, re-create window when dock icon is clicked
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    } else {
      showMainWindow()
    }
  })

  // Mark as quitting when about to quit
  app.on('before-quit', () => {
    setAppQuitting(true)
  })

  // On non-macOS platforms, quit when all windows are closed
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
