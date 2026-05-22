import { Tray, Menu, app, MenuItemConstructorOptions } from 'electron'
import { createTrayIcon, TrayIconState } from './tray-icons'
import { showMainWindow } from './window-manager'
import { showFloatingWindow, isFloatingWindowMinimized } from './floating-window'
import { getActiveTaskSessionSummary } from './task-sessions'
import { getCaptureEngineState } from './capture/engine'

/**
 * Tray Manager for Nimbus
 *
 * Implements the system tray (menubar) functionality:
 * - Tray icon with multiple states (recording, paused, syncing, error)
 * - Native context menu with items from spec Section 9.8
 * - Click to show/hide dashboard
 * - Status display and quick actions
 */

let tray: Tray | null = null

// Current state
let currentState: TrayIconState = 'paused'
let captureCountToday = 0
let lastSyncTime: Date | null = null

// Callbacks for menu actions
export interface TrayCallbacks {
  onPauseResume: () => void
  onEndTask?: () => void
  onOpenSettings: () => void
}

let callbacks: TrayCallbacks | null = null

/**
 * Create the system tray
 */
export function createTray(cbs: TrayCallbacks): Tray {
  if (tray) {
    console.log('[Tray] Already created')
    return tray
  }

  callbacks = cbs

  // Create tray with initial icon
  const icon = createTrayIcon(currentState)
  console.log('[Tray] Creating tray icon with state:', currentState)
  console.log('[Tray] Icon size:', icon.getSize())

  tray = new Tray(icon)
  console.log('[Tray] Tray object created successfully')

  // Set tooltip
  tray.setToolTip('Nimbus')
  console.log('[Tray] Tooltip set')

  // Build and set the context menu
  updateTrayMenu()
  console.log('[Tray] Context menu set')

  // Click handler - show minimized floating panel during recording, otherwise dashboard
  tray.on('click', () => {
    console.log('[Tray] Tray icon clicked')
    const engineState = getCaptureEngineState()
    if ((engineState === 'recording' || engineState === 'paused') && isFloatingWindowMinimized()) {
      showFloatingWindow({ focus: true })
    } else {
      showMainWindow()
    }
  })

  // Right-click shows context menu (already handled by setContextMenu on macOS)
  console.log('[Tray] Tray icon should now be visible in menubar')

  return tray
}

/**
 * Update the tray icon based on state
 */
export function updateTrayIcon(state: TrayIconState): void {
  if (!tray) return

  // Skip if state hasn't changed — avoids redundant icon re-creation
  if (state === currentState) return

  currentState = state
  const icon = createTrayIcon(state)

  tray.setImage(icon)
  // Keep menu-bar title empty; icon is the only status indicator.
  tray.setTitle('')

  updateTrayMenu()
}

/**
 * Update capture count
 */
export function updateCaptureCount(count: number): void {
  captureCountToday = count
  updateTrayMenu()
}

/**
 * Update last sync time
 */
export function updateLastSyncTime(time: Date | null): void {
  lastSyncTime = time
  updateTrayMenu()
}

/**
 * Refresh the tray menu (e.g., after task session changes)
 */
export function refreshTrayMenu(): void {
  updateTrayMenu()
}

/**
 * Format relative time for "Synced X ago"
 */
function formatRelativeTime(date: Date): string {
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffSeconds = Math.floor(diffMs / 1000)
  const diffMinutes = Math.floor(diffSeconds / 60)
  const diffHours = Math.floor(diffMinutes / 60)

  if (diffSeconds < 60) {
    return 'just now'
  } else if (diffMinutes < 60) {
    return `${diffMinutes} minute${diffMinutes === 1 ? '' : 's'} ago`
  } else if (diffHours < 24) {
    return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`
  } else {
    return 'more than a day ago'
  }
}

/**
 * Get status label based on current state
 */
function getStatusLabel(): string {
  switch (currentState) {
    case 'recording':
      return '● Observing'
    case 'paused':
      return '○ Paused'
    case 'syncing':
      return '↑ Syncing...'
    case 'error':
      return '! Error'
    default:
      return '○ Paused'
  }
}

/**
 * Get pause/resume label based on current state
 */
function getPauseResumeLabel(hasActiveSession: boolean): string {
  const engineState = getCaptureEngineState()
  if (engineState === 'recording') {
    return 'Pause Recording'
  }
  if (engineState === 'paused' || hasActiveSession) {
    return 'Resume Recording'
  }
  return 'Start Recording'
}

/**
 * Build and set the context menu
 *
 * Menu structure from spec Section 9.8:
 * ● Recording / ○ Paused
 * ──────────────
 * 1,247 captures today
 * Synced 2 minutes ago
 * ──────────────
 * ⏸ Pause Recording
 * 📂 Open Dashboard    ⌘D
 * ⚙️ Settings...       ⌘,
 * ──────────────
 * Quit Nimbus          ⌘Q
 */
function updateTrayMenu(): void {
  if (!tray) return

  const syncStatusLabel = lastSyncTime ? `Synced ${formatRelativeTime(lastSyncTime)}` : 'Not synced yet'
  const activeSession = getActiveTaskSessionSummary()

  const menuTemplate: MenuItemConstructorOptions[] = [
    // Status indicator
    {
      label: getStatusLabel(),
      enabled: false
    },
    { type: 'separator' },

    // Statistics
    {
      label: `${captureCountToday.toLocaleString()} captures today`,
      enabled: false
    },
    {
      label: syncStatusLabel,
      enabled: false
    },
    ...(activeSession
      ? [
        {
          label: `Task: ${activeSession.name}`,
          enabled: false
        }
      ]
      : []),
    { type: 'separator' },

    // Actions
    {
      label: getPauseResumeLabel(!!activeSession),
      click: () => {
        callbacks?.onPauseResume()
      }
    },
    ...(activeSession && callbacks?.onEndTask
      ? [
        {
          label: 'End Task',
          click: () => {
            callbacks?.onEndTask?.()
          }
        }
      ]
      : []),
    {
      label: 'Open Dashboard',
      accelerator: 'CommandOrControl+D',
      click: () => {
        showMainWindow()
      }
    },
    {
      label: 'Settings...',
      accelerator: 'CommandOrControl+,',
      click: () => {
        callbacks?.onOpenSettings()
        showMainWindow()
      }
    },
    { type: 'separator' },

    // Quit
    {
      label: 'Quit Nimbus',
      accelerator: 'CommandOrControl+Q',
      click: () => {
        app.quit()
      }
    }
  ]

  const contextMenu = Menu.buildFromTemplate(menuTemplate)
  tray.setContextMenu(contextMenu)
}

/**
 * Get current tray state
 */
export function getCurrentTrayState(): TrayIconState {
  return currentState
}

/**
 * Destroy the tray
 */
export function destroyTray(): void {
  if (tray) {
    tray.destroy()
    tray = null
    callbacks = null
  }
}
