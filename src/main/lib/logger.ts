/**
 * Structured Logger (Desktop)
 *
 * Provides a pino-based structured logger for the Electron main process.
 * - Dev: human-readable output via pino-pretty
 * - Production: JSON log file with rotation at ~/Library/Application Support/nimbus/logs/nimbus.log
 *
 * Usage:
 *   import { createLogger } from '../lib/logger'
 *   const log = createLogger('sync')
 *   log.info({ captureCount: 5 }, 'batch uploaded')
 */

import pino from 'pino'
import { join } from 'path'
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, renameSync } from 'fs'
import { app } from 'electron'

// ============================================================================
// Configuration
// ============================================================================

const isDev = !app.isPackaged
const LOG_LEVEL = isDev ? 'debug' : 'info'

/** Max log file size in bytes (10MB) */
const MAX_LOG_SIZE = 10 * 1024 * 1024

/** Max number of rotated log files to keep */
const MAX_LOG_FILES = 5

// ============================================================================
// Log Directory
// ============================================================================

function getLogDir(): string {
  return join(app.getPath('userData'), 'logs')
}

function getLogFilePath(): string {
  return join(getLogDir(), 'nimbus.log')
}

function ensureLogDir(): void {
  const logDir = getLogDir()
  if (!existsSync(logDir)) {
    mkdirSync(logDir, { recursive: true })
  }
}

// ============================================================================
// Log Rotation
// ============================================================================

/**
 * Rotate log files when the current file exceeds MAX_LOG_SIZE.
 * Keeps up to MAX_LOG_FILES rotated files: nimbus.1.log, nimbus.2.log, etc.
 */
function rotateIfNeeded(): void {
  const logPath = getLogFilePath()
  if (!existsSync(logPath)) return

  try {
    const stats = statSync(logPath)
    if (stats.size < MAX_LOG_SIZE) return

    const logDir = getLogDir()

    // Delete the oldest file if we're at the limit
    const oldestPath = join(logDir, `nimbus.${MAX_LOG_FILES}.log`)
    if (existsSync(oldestPath)) {
      unlinkSync(oldestPath)
    }

    // Shift existing files: nimbus.4.log -> nimbus.5.log, etc.
    for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
      const from = join(logDir, `nimbus.${i}.log`)
      const to = join(logDir, `nimbus.${i + 1}.log`)
      if (existsSync(from)) {
        renameSync(from, to)
      }
    }

    // Rename current log to nimbus.1.log
    renameSync(logPath, join(logDir, 'nimbus.1.log'))
  } catch {
    // Rotation is best-effort — don't crash the app
  }
}

/**
 * Get a list of all log files sorted by modification time (newest first).
 */
export function getLogFiles(): string[] {
  const logDir = getLogDir()
  if (!existsSync(logDir)) return []

  try {
    return readdirSync(logDir)
      .filter((f) => f.startsWith('nimbus') && f.endsWith('.log'))
      .map((f) => join(logDir, f))
      .sort((a, b) => {
        try {
          return statSync(b).mtimeMs - statSync(a).mtimeMs
        } catch {
          return 0
        }
      })
  } catch {
    return []
  }
}

// ============================================================================
// Logger Instance
// ============================================================================

let rootLogger: pino.Logger | null = null

function getRootLogger(): pino.Logger {
  if (rootLogger) return rootLogger

  if (isDev) {
    // Dev: pino-pretty to stdout
    rootLogger = pino({
      level: LOG_LEVEL,
      base: { app: 'nimbus', pid: process.pid },
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss.l',
          ignore: 'pid,hostname,app',
        },
      },
    })
  } else {
    // Production: JSON to file + stdout
    ensureLogDir()
    rotateIfNeeded()

    const logPath = getLogFilePath()

    rootLogger = pino(
      {
        level: LOG_LEVEL,
        base: { app: 'nimbus', pid: process.pid },
        timestamp: pino.stdTimeFunctions.isoTime,
      },
      pino.multistream([
        // Write to file (primary destination, sync to avoid sonic-boom crash on exit)
        { stream: pino.destination({ dest: logPath, sync: true }) },
        // Also write to stdout for debugging production via terminal
        { stream: process.stdout },
      ])
    )
  }

  return rootLogger
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Create a child logger scoped to a module.
 *
 * @param module - Module name (e.g. 'sync', 'ai', 'capture', 'storage')
 * @returns A pino child logger with `{ module }` context
 *
 * @example
 * const log = createLogger('sync')
 * log.info({ batchSize: 50 }, 'sync batch started')
 * log.error({ err }, 'sync batch failed')
 */
export function createLogger(module: string): pino.Logger {
  return getRootLogger().child({ module })
}

/**
 * Log application startup information.
 * Call once during app initialization.
 */
export function logAppStartup(): void {
  const log = createLogger('app')
  log.info(
    {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      packaged: app.isPackaged,
    },
    'nimbus starting'
  )
}

/**
 * Get the log directory path (for IPC exposure to renderer).
 */
export function getLogDirPath(): string {
  return getLogDir()
}

/**
 * Flush the logger (call before app exit).
 */
export function flushLogger(): void {
  if (rootLogger) {
    // pino.final is for extreme mode; for normal mode just let the stream flush
    const destination = (rootLogger as any)[pino.symbols.streamSym]
    if (destination && typeof destination.flushSync === 'function') {
      try {
        destination.flushSync()
      } catch {
        // Best effort
      }
    }
  }
}
