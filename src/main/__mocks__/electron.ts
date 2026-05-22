/**
 * Electron API mocks for Vitest
 *
 * Mocks the Electron APIs used by main process code so tests
 * can run in a plain Node environment without Electron.
 */

import { vi } from 'vitest'

// ============================================================================
// screen
// ============================================================================

export const screen = {
  getAllDisplays: vi.fn(() => [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      size: { width: 1920, height: 1080 },
      scaleFactor: 2,
    },
  ]),
  getPrimaryDisplay: vi.fn(() => ({
    id: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    size: { width: 1920, height: 1080 },
    scaleFactor: 2,
  })),
}

// ============================================================================
// desktopCapturer
// ============================================================================

export const desktopCapturer = {
  getSources: vi.fn(async () => [
    {
      id: 'screen:0:0',
      name: 'Entire Screen',
      thumbnail: {
        isEmpty: () => false,
        toPNG: () => Buffer.from('fake-screenshot-png'),
        toJPEG: () => Buffer.from('fake-screenshot-jpeg'),
        getSize: () => ({ width: 1920, height: 1080 }),
      },
    },
  ]),
}

// ============================================================================
// ipcMain
// ============================================================================

export const ipcMain = {
  handle: vi.fn(),
  on: vi.fn(),
  once: vi.fn(),
  removeHandler: vi.fn(),
  removeAllListeners: vi.fn(),
}

// ============================================================================
// safeStorage
// ============================================================================

export const safeStorage = {
  encryptString: vi.fn((str: string) => Buffer.from(`encrypted:${str}`)),
  decryptString: vi.fn((buf: Buffer) => {
    const str = buf.toString()
    return str.startsWith('encrypted:') ? str.slice(10) : str
  }),
  isEncryptionAvailable: vi.fn(() => true),
}

// ============================================================================
// BrowserWindow
// ============================================================================

export class BrowserWindow {
  webContents = {
    send: vi.fn(),
    openDevTools: vi.fn(),
    on: vi.fn(),
  }
  on = vi.fn()
  once = vi.fn()
  show = vi.fn()
  hide = vi.fn()
  close = vi.fn()
  focus = vi.fn()
  blur = vi.fn()
  minimize = vi.fn()
  maximize = vi.fn()
  isDestroyed = vi.fn(() => false)
  isVisible = vi.fn(() => true)
  setPosition = vi.fn()
  getPosition = vi.fn(() => [0, 0])
  setSize = vi.fn()
  getSize = vi.fn(() => [800, 600])
  loadURL = vi.fn()
  loadFile = vi.fn()

  static getAllWindows = vi.fn(() => [])
  static getFocusedWindow = vi.fn(() => null)

  constructor(_options?: Record<string, unknown>) {
    // no-op
  }
}

// ============================================================================
// Notification
// ============================================================================

export class Notification {
  static isSupported = vi.fn(() => true)
  show = vi.fn()
  on = vi.fn()
  close = vi.fn()

  constructor(_options?: Record<string, unknown>) {
    // no-op
  }
}

// ============================================================================
// app
// ============================================================================

export const app = {
  getPath: vi.fn((name: string) => {
    if (name === 'userData') return '/tmp/nimbus-test'
    if (name === 'home') return '/tmp'
    if (name === 'appData') return '/tmp'
    return '/tmp'
  }),
  getVersion: vi.fn(() => '0.1.0-test'),
  getName: vi.fn(() => 'nimbus-test'),
  isReady: vi.fn(() => true),
  on: vi.fn(),
  once: vi.fn(),
  quit: vi.fn(),
  whenReady: vi.fn(() => Promise.resolve()),
}

// ============================================================================
// shell
// ============================================================================

export const shell = {
  openExternal: vi.fn(async () => {}),
  openPath: vi.fn(async () => ({ error: '' })),
}

// ============================================================================
// net
// ============================================================================

export const net = {
  isOnline: vi.fn(() => true),
  request: vi.fn(),
}

// ============================================================================
// nativeTheme
// ============================================================================

export const nativeTheme = {
  shouldUseDarkColors: true,
  themeSource: 'dark' as const,
  on: vi.fn(),
}

// ============================================================================
// Default export (some imports use `import electron from 'electron'`)
// ============================================================================

export default {
  screen,
  desktopCapturer,
  ipcMain,
  safeStorage,
  BrowserWindow,
  Notification,
  app,
  shell,
  net,
  nativeTheme,
}
