/**
 * Sentry Crash Reporting - Main Process
 *
 * Initializes Sentry for the Electron main process.
 * Gracefully no-ops if SENTRY_DSN is not set (dev builds).
 * Respects user consent via the error_reporting_enabled setting.
 */

import { app } from 'electron'

// Sentry is lazy-loaded to avoid crashing in test mode where electron.app
// may not be fully initialized when the module-level code runs.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Sentry: any = null
let initialized = false

/**
 * Check if the user has opted into error reporting.
 * Reads the setting from SQLite via the database module.
 * Returns true by default (opt-out model).
 */
function isErrorReportingEnabled(): boolean {
  try {
    // Lazy import to avoid circular dependencies at startup
    const { getSetting } = require('./storage/database')
    const value = getSetting('error_reporting_enabled')
    // Default to true if setting doesn't exist yet
    if (value === null || value === undefined) return true
    return value !== 'false'
  } catch {
    // Database may not be initialized yet during early startup.
    // Default to enabled so early crashes are still captured.
    return true
  }
}

/**
 * Strip absolute file paths from stack frames for privacy.
 * Converts /Users/john/Desktop/Nimbus/src/main/foo.ts -> src/main/foo.ts
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function stripFilePaths(event: any): any {
  if (event.exception?.values) {
    for (const exception of event.exception.values) {
      if (exception.stacktrace?.frames) {
        for (const frame of exception.stacktrace.frames) {
          if (frame.filename) {
            // Strip everything before src/ or node_modules/
            const srcIndex = frame.filename.indexOf('src/')
            const nodeModIndex = frame.filename.indexOf('node_modules/')
            if (srcIndex !== -1) {
              frame.filename = frame.filename.slice(srcIndex)
            } else if (nodeModIndex !== -1) {
              frame.filename = frame.filename.slice(nodeModIndex)
            }
          }
          // Remove absolute path info
          if (frame.abs_path) {
            const srcIndex = frame.abs_path.indexOf('src/')
            const nodeModIndex = frame.abs_path.indexOf('node_modules/')
            if (srcIndex !== -1) {
              frame.abs_path = frame.abs_path.slice(srcIndex)
            } else if (nodeModIndex !== -1) {
              frame.abs_path = frame.abs_path.slice(nodeModIndex)
            }
          }
        }
      }
    }
  }
  return event
}

export function initSentry(): void {
  // Skip Sentry entirely in test mode
  if (process.env.NIMBUS_TEST_MODE === 'true') {
    console.log('[Sentry] Test mode, crash reporting disabled')
    return
  }

  const dsn = process.env.SENTRY_DSN

  if (!dsn) {
    console.log('[Sentry] No SENTRY_DSN set, crash reporting disabled')
    return
  }

  try {
    // Lazy-load to avoid module-level crashes in test mode
    Sentry = require('@sentry/electron/main')
    Sentry!.init({
      dsn,
      release: app.getVersion(),
      environment: process.env.NODE_ENV || 'development',
      beforeSend(event) {
        // Check user consent
        if (!isErrorReportingEnabled()) {
          return null
        }
        // Strip file paths for privacy
        return stripFilePaths(event)
      },
    })
    initialized = true
    console.log('[Sentry] Crash reporting initialized')
  } catch (error) {
    console.warn('[Sentry] Failed to initialize:', error)
  }
}

export function isSentryInitialized(): boolean {
  return initialized
}
