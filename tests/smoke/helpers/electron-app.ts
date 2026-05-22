import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { resolve } from 'path'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'

const ROOT = resolve(__dirname, '..', '..', '..')

/** Resolve the path to the Electron binary installed in node_modules. */
function electronPath(): string {
  // `require('electron')` returns the path to the binary
  return require('electron') as unknown as string
}

/**
 * Launch the Nimbus Electron app in test mode.
 *
 * Test mode (`NIMBUS_TEST_MODE=true`) causes the main process to:
 *  - Skip auto-login, sync start, AI orchestrator, analytics, auto-updater
 *  - Suppress DevTools opening
 *  - Skip tray creation, power monitor, and global shortcuts
 *
 * A temporary user-data directory is created per launch so the test
 * never touches the real `~/Library/Application Support/nimbus/` database.
 *
 * The app must be built first (`npm run build`).
 */
export async function launchApp(): Promise<{
  app: ElectronApplication
  window: Page
  userDataDir: string
}> {
  // Each test run gets its own isolated user-data directory
  const userDataDir = mkdtempSync(resolve(tmpdir(), 'nimbus-smoke-'))

  const app = await electron.launch({
    executablePath: electronPath(),
    args: [
      resolve(ROOT, 'out/main/index.cjs'),
      `--user-data-dir=${userDataDir}`,
    ],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      NIMBUS_TEST_MODE: 'true',
      // CRITICAL: unset ELECTRON_RUN_AS_NODE so Electron boots as a real
      // Electron main process (not a plain Node.js process). When this var
      // is set, `require('electron')` resolves to the npm package path
      // string instead of the Electron built-in API.
      ELECTRON_RUN_AS_NODE: '',
    },
    cwd: ROOT,
  })

  // Wait for the first BrowserWindow (main window)
  const window = await app.firstWindow()

  // Give the renderer time to hydrate
  await window.waitForLoadState('domcontentloaded')

  return { app, window, userDataDir }
}

/**
 * Gracefully close the Electron app and return the exit code.
 */
export async function closeApp(app: ElectronApplication): Promise<number> {
  const exitCode = await app.close()
  return exitCode
}
