/**
 * Auto-Updater Service
 *
 * Handles automatic update checking, downloading, and installation
 * using electron-updater with GitHub Releases as the update provider.
 *
 * - Checks for updates 10s after launch, then every 4 hours
 * - Does NOT auto-download — user must confirm via renderer UI
 * - Installs on app quit after download completes
 * - Skipped entirely in development mode (no app-update.yml)
 */

import { autoUpdater, UpdateInfo } from 'electron-updater'
import { BrowserWindow, app, ipcMain } from 'electron'
import { createLogger } from './lib/logger'
import { setAppQuitting } from './window-manager'

const log = createLogger('auto-updater')

/** Interval between periodic update checks (4 hours) */
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

/** Delay before first update check after launch (10 seconds) */
const INITIAL_CHECK_DELAY_MS = 10_000

let mainWindow: BrowserWindow | null = null
let checkInterval: ReturnType<typeof setInterval> | null = null
let isDownloading = false
let installingUpdate = false

/** Whether quitAndInstall has been triggered (used by before-quit handler to avoid blocking) */
export function isInstallingUpdate(): boolean {
  return installingUpdate
}

export function initAutoUpdater(window: BrowserWindow): void {
  if (!app.isPackaged) {
    log.info('skipping auto-updater in development mode')
    return
  }

  mainWindow = window

  // Configure electron-updater
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  // For private repos: baked-in token lets electron-updater access GitHub Releases API.
  // Set UPDATER_GITHUB_TOKEN env var at build time (a PAT with contents:read scope).
  // Public repos don't need this.
  const ghToken = process.env.UPDATER_GITHUB_TOKEN
  if (ghToken) {
    process.env.GH_TOKEN = ghToken
  }

  // ---- Events -> Renderer ----

  autoUpdater.on('checking-for-update', () => {
    log.debug('checking for updates')
    sendToRenderer('updater:checking')
  })

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    log.info({ version: info.version }, 'update available')
    sendToRenderer('updater:available', {
      version: info.version,
      releaseNotes: info.releaseNotes,
      releaseDate: info.releaseDate
    })
  })

  autoUpdater.on('update-not-available', () => {
    log.debug('no updates available')
    sendToRenderer('updater:not-available')
  })

  autoUpdater.on('download-progress', (progress) => {
    sendToRenderer('updater:download-progress', {
      percent: Math.round(progress.percent),
      bytesPerSecond: progress.bytesPerSecond,
      transferred: progress.transferred,
      total: progress.total
    })
  })

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    log.info({ version: info.version }, 'update downloaded')
    isDownloading = false
    sendToRenderer('updater:downloaded', {
      version: info.version
    })
  })

  autoUpdater.on('error', (err) => {
    const wasDownloading = isDownloading
    isDownloading = false
    log.error({ err: err.message }, 'auto-updater error')
    // Only surface errors to the user during active downloads.
    // Background check failures (e.g. 404 on private repo) are logged but not shown.
    if (wasDownloading) {
      sendToRenderer('updater:error', { message: err.message })
    }
  })

  // ---- IPC from Renderer ----

  ipcMain.handle('updater:check', async () => {
    return autoUpdater.checkForUpdates()
  })

  ipcMain.handle('updater:download', async () => {
    isDownloading = true
    return autoUpdater.downloadUpdate()
  })

  ipcMain.handle('updater:install', () => {
    log.info('installing update via quitAndInstall')
    installingUpdate = true
    setAppQuitting(true)
    autoUpdater.quitAndInstall(false, true)
  })

  // ---- Scheduled checks ----

  // Check after a short delay so we don't block startup
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      log.warn({ err: err.message }, 'initial update check failed')
    })
  }, INITIAL_CHECK_DELAY_MS)

  // Check periodically
  checkInterval = setInterval(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      log.warn({ err: err.message }, 'periodic update check failed')
    })
  }, CHECK_INTERVAL_MS)

  log.info('auto-updater initialized')
}

/**
 * Clean up auto-updater resources.
 * Call this during app shutdown.
 */
export function shutdownAutoUpdater(): void {
  if (checkInterval) {
    clearInterval(checkInterval)
    checkInterval = null
  }

  ipcMain.removeHandler('updater:check')
  ipcMain.removeHandler('updater:download')
  ipcMain.removeHandler('updater:install')

  mainWindow = null
}

function sendToRenderer(channel: string, data?: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data)
  }
}
