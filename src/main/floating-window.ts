import { BrowserWindow, screen, app } from 'electron'
import { join } from 'path'
import type { CaptureEngineState } from './capture/types'
import { hideMainWindow } from './window-manager'
import { applyGlassEffectOnLoad, isGlassSupported } from './liquid-glass'

/**
 * Floating window for compact recording controls and question answering.
 *
 * Design: Horizontal macOS-native control bar with expandable question panel
 * - Width: 520px (compact horizontal layout)
 * - Height: 44px (control bar only) OR 400px (with question panel expanded)
 * - Positioned top-right of active display
 * - Frameless with custom drag region
 * - Content expands BELOW the control bar (not modal overlay)
 */

const FLOATING_WINDOW_CONFIG = {
  compactWidth: 180,       // Compact: status dot + label + stop button
  questionWidth: 520,      // Question mode: full-width question panel
  height: 44,              // Compact height (control bar only)
  questionHeight: 520,     // Expanded height - tall enough for full question card without scroll
  margin: 16,
  backgroundColor: '#1e1e1e'
}

let floatingWindow: BrowserWindow | null = null
let autoFloatingEnabled = false
let isShowingQuestion = false
let isMinimized = false

function getFloatingBounds(showQuestion = false): Electron.Rectangle {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width } = display.workArea
  const windowWidth = showQuestion
    ? FLOATING_WINDOW_CONFIG.questionWidth
    : FLOATING_WINDOW_CONFIG.compactWidth
  const windowHeight = showQuestion
    ? FLOATING_WINDOW_CONFIG.questionHeight
    : FLOATING_WINDOW_CONFIG.height
  const margin = FLOATING_WINDOW_CONFIG.margin

  // Position at TOP-RIGHT of the display
  const targetX = Math.round(x + width - windowWidth - margin)
  const targetY = Math.round(y + margin)

  return {
    x: targetX,
    y: targetY,
    width: windowWidth,
    height: windowHeight
  }
}

function loadFloatingUrl(window: BrowserWindow): void {
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#/floating`)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'floating' })
  }
}

export function createFloatingWindow(): BrowserWindow {
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    return floatingWindow
  }

  const bounds = getFloatingBounds(false)

  // Check if we should use liquid glass (macOS only)
  const useGlass = process.platform === 'darwin' && isGlassSupported()

  floatingWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    transparent: useGlass,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: useGlass ? '#00000000' : FLOATING_WINDOW_CONFIG.backgroundColor,
    show: false,
    titleBarStyle: 'hidden',
    hasShadow: true,
    type: 'panel',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  floatingWindow.setAlwaysOnTop(true, 'floating')
  floatingWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  if (process.platform === 'darwin') {
    floatingWindow.setWindowButtonVisibility?.(false)
  }

  // Deny all external link opens from the floating window
  floatingWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' }
  })

  floatingWindow.on('closed', () => {
    floatingWindow = null
    isShowingQuestion = false
  })

  // Apply liquid glass effect when content loads (macOS only)
  if (useGlass) {
    applyGlassEffectOnLoad(floatingWindow, { cornerRadius: 12, windowButtonVisibility: false })
  }

  loadFloatingUrl(floatingWindow)

  return floatingWindow
}

export function getFloatingWindow(): BrowserWindow | null {
  return floatingWindow
}

export function showFloatingWindow(options: { hideMain?: boolean; focus?: boolean } = {}): void {
  isMinimized = false
  const { hideMain = false, focus = false } = options
  const window = createFloatingWindow()

  // Reset to current mode height
  const bounds = getFloatingBounds(isShowingQuestion)
  window.setBounds(bounds, false)

  if (hideMain) {
    hideMainWindow()
  }

  if (!window.isVisible()) {
    if (focus) {
      window.show()
    } else if (window.showInactive) {
      window.showInactive()
    } else {
      window.show()
    }
  }

  if (focus) {
    window.focus()
  }
}

export function hideFloatingWindow(): void {
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.hide()
  }
}

export function minimizeFloatingWindow(): void {
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.hide()
    isMinimized = true
  }
}

export function isFloatingWindowMinimized(): boolean {
  return isMinimized
}

export function destroyFloatingWindow(): void {
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.destroy()
  }
  floatingWindow = null
  isShowingQuestion = false
  isMinimized = false
}

/**
 * Resize the floating window to show/hide question panel
 * This is called from the renderer when question visibility changes
 */
export function setFloatingWindowMode(mode: 'compact' | 'question'): void {
  if (!floatingWindow || floatingWindow.isDestroyed()) return

  const wasShowingQuestion = isShowingQuestion
  isShowingQuestion = mode === 'question'

  const bounds = getFloatingBounds(isShowingQuestion)

  // Use animate: true for smooth transition
  floatingWindow.setBounds(bounds, true)

  // If switching to question mode, ensure window is visible and focused
  if (mode === 'question' && !wasShowingQuestion) {
    isMinimized = false
    if (!floatingWindow.isVisible()) {
      floatingWindow.show()
    }
    // Bring to front and focus so user sees the question
    floatingWindow.setAlwaysOnTop(true, 'pop-up-menu')
    floatingWindow.focus()
  } else if (mode === 'compact' && wasShowingQuestion) {
    // Return to normal floating level
    floatingWindow.setAlwaysOnTop(true, 'floating')
  }
}

export function handleCaptureStateChange(state: CaptureEngineState): void {
  if (state === 'recording') {
    autoFloatingEnabled = true
    showFloatingWindow({ hideMain: true })
    return
  }

  if (state === 'paused') {
    if (autoFloatingEnabled) {
      showFloatingWindow({ hideMain: false })
    }
    return
  }

  if (state === 'stopped') {
    autoFloatingEnabled = false
    isMinimized = false
    // Only hide if not showing a question
    if (!isShowingQuestion) {
      hideFloatingWindow()
    }
  }
}

export function setAutoFloatingEnabled(enabled: boolean): void {
  autoFloatingEnabled = enabled
}

export function isFloatingWindowShowingQuestion(): boolean {
  return isShowingQuestion
}
