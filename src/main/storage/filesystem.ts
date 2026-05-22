/**
 * Filesystem Storage Module
 *
 * Handles storing and retrieving screenshots from the local filesystem.
 * Screenshots are organized by date: ~/Library/Application Support/Nimbus/captures/YYYY/MM/DD/
 */

import { app } from 'electron'
import { join, dirname, extname, isAbsolute, relative, resolve } from 'path'
import {
  existsSync,
  mkdirSync,
  unlinkSync,
  readdirSync,
  statSync,
  rmdirSync,
  readFileSync,
  writeFileSync
} from 'fs'
import { writeFile, readFile, unlink, readdir, rmdir } from 'fs/promises'
import { createHash } from 'crypto'
import { encryptBuffer, decryptIfNeeded } from './encryption'

// ============================================================================
// Path Utilities
// ============================================================================

function getCapturesBasePath(): string {
  return join(app.getPath('userData'), 'captures')
}

/**
 * Validate and normalize screenshot paths before deletion.
 * Rejects any path outside the managed captures directory.
 */
export function normalizeManagedScreenshotPath(filePath: string): string | null {
  if (!filePath || filePath.trim().length === 0) {
    return null
  }
  if (!isAbsolute(filePath)) {
    console.error('[Storage] Rejected non-absolute screenshot path:', filePath)
    return null
  }

  const capturesBasePath = resolve(getCapturesBasePath())
  const resolvedPath = resolve(filePath)
  const relativePath = relative(capturesBasePath, resolvedPath)

  const escapesCapturesDir =
    relativePath.length === 0 ||
    relativePath.startsWith('..') ||
    isAbsolute(relativePath)

  if (escapesCapturesDir) {
    console.error('[Storage] Rejected screenshot path outside captures directory:', filePath)
    return null
  }

  const extension = extname(resolvedPath).toLowerCase()
  if (extension !== '.webp' && extension !== '.png') {
    console.error('[Storage] Rejected screenshot path with unsupported extension:', filePath)
    return null
  }

  return resolvedPath
}

/**
 * Generate the directory path for a given timestamp
 * Format: captures/YYYY/MM/DD/
 */
export function getDateDirectoryPath(timestamp: number): string {
  const date = new Date(timestamp)
  const year = date.getFullYear().toString()
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const day = date.getDate().toString().padStart(2, '0')

  return join(getCapturesBasePath(), year, month, day)
}

/**
 * Generate the full file path for a screenshot
 * Format: captures/YYYY/MM/DD/{timestamp}-{hash}.webp
 */
export function generateScreenshotPath(timestamp: number, buffer: Buffer): string {
  const dir = getDateDirectoryPath(timestamp)
  const hash = createHash('md5').update(buffer).digest('hex').substring(0, 8)
  const filename = `${timestamp}-${hash}.webp`

  return join(dir, filename)
}

/**
 * Extract hash from filename
 */
export function getHashFromFilename(filename: string): string | null {
  const match = filename.match(/^\d+-([a-f0-9]+)\.webp$/)
  return match ? match[1] : null
}

// ============================================================================
// Directory Operations
// ============================================================================

/**
 * Ensure the directory exists for a file path
 */
export function ensureDirectoryExists(filePath: string): void {
  const dir = dirname(filePath)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
}

/**
 * Get all year directories in the captures folder
 */
export function getYearDirectories(): string[] {
  const basePath = getCapturesBasePath()

  if (!existsSync(basePath)) {
    return []
  }

  return readdirSync(basePath, { withFileTypes: true })
    .filter((dirent) => dirent.isDirectory() && /^\d{4}$/.test(dirent.name))
    .map((dirent) => join(basePath, dirent.name))
}

/**
 * Get all capture files in a directory (recursively)
 */
export function getAllCaptureFiles(dirPath: string): string[] {
  const files: string[] = []

  if (!existsSync(dirPath)) {
    return files
  }

  const entries = readdirSync(dirPath, { withFileTypes: true })

  for (const entry of entries) {
    const fullPath = join(dirPath, entry.name)

    if (entry.isDirectory()) {
      files.push(...getAllCaptureFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.webp')) {
      files.push(fullPath)
    }
  }

  return files
}

// ============================================================================
// File Operations
// ============================================================================

/**
 * Save a screenshot buffer to disk
 */
export async function saveScreenshot(timestamp: number, buffer: Buffer): Promise<string> {
  const filePath = generateScreenshotPath(timestamp, buffer)
  ensureDirectoryExists(filePath)

  const encrypted = encryptBuffer(buffer)
  await writeFile(filePath, encrypted)

  console.log('[Storage] Screenshot saved (encrypted):', filePath)
  return filePath
}

/**
 * Save a screenshot buffer to disk (synchronous version for transactions)
 */
export function saveScreenshotSync(timestamp: number, buffer: Buffer): string {
  const filePath = generateScreenshotPath(timestamp, buffer)
  ensureDirectoryExists(filePath)

  const encrypted = encryptBuffer(buffer)
  writeFileSync(filePath, encrypted)

  console.log('[Storage] Screenshot saved (encrypted):', filePath)
  return filePath
}

/**
 * Read a screenshot from disk
 */
export async function readScreenshot(filePath: string): Promise<Buffer> {
  const raw = await readFile(filePath)
  // Support reading both encrypted and legacy unencrypted files
  return decryptIfNeeded(raw)
}

/**
 * Read a screenshot from disk (synchronous)
 */
export function readScreenshotSync(filePath: string): Buffer {
  const raw = readFileSync(filePath)
  // Support reading both encrypted and legacy unencrypted files
  return decryptIfNeeded(raw)
}

/**
 * Delete a screenshot from disk
 */
export async function deleteScreenshot(filePath: string): Promise<boolean> {
  try {
    if (existsSync(filePath)) {
      await unlink(filePath)
      console.log('[Storage] Screenshot deleted:', filePath)

      // Try to clean up empty directories
      await cleanupEmptyDirectories(dirname(filePath))
      return true
    }
    return false
  } catch (error) {
    console.error('[Storage] Failed to delete screenshot:', filePath, error)
    return false
  }
}

/**
 * Delete a screenshot from disk (synchronous)
 */
export function deleteScreenshotSync(filePath: string): boolean {
  try {
    if (existsSync(filePath)) {
      unlinkSync(filePath)
      console.log('[Storage] Screenshot deleted:', filePath)

      // Try to clean up empty directories
      cleanupEmptyDirectoriesSync(dirname(filePath))
      return true
    }
    return false
  } catch (error) {
    console.error('[Storage] Failed to delete screenshot:', filePath, error)
    return false
  }
}

/**
 * Check if a screenshot exists
 */
export function screenshotExists(filePath: string): boolean {
  return existsSync(filePath)
}

// ============================================================================
// Cleanup Operations
// ============================================================================

/**
 * Remove empty directories up to the base captures path
 */
async function cleanupEmptyDirectories(dirPath: string): Promise<void> {
  const basePath = getCapturesBasePath()

  // Don't delete above captures directory
  if (!dirPath.startsWith(basePath) || dirPath === basePath) {
    return
  }

  try {
    const entries = await readdir(dirPath)

    if (entries.length === 0) {
      await rmdir(dirPath)
      console.log('[Storage] Removed empty directory:', dirPath)

      // Recursively check parent
      await cleanupEmptyDirectories(dirname(dirPath))
    }
  } catch {
    // Directory might not exist or might have files, ignore
  }
}

/**
 * Remove empty directories (synchronous)
 */
function cleanupEmptyDirectoriesSync(dirPath: string): void {
  const basePath = getCapturesBasePath()

  if (!dirPath.startsWith(basePath) || dirPath === basePath) {
    return
  }

  try {
    const entries = readdirSync(dirPath)

    if (entries.length === 0) {
      rmdirSync(dirPath)
      console.log('[Storage] Removed empty directory:', dirPath)

      cleanupEmptyDirectoriesSync(dirname(dirPath))
    }
  } catch {
    // Directory might not exist or might have files, ignore
  }
}

/**
 * Delete all screenshots before a given timestamp
 * Returns the number of files deleted
 */
export async function deleteScreenshotsBefore(timestamp: number): Promise<number> {
  const basePath = getCapturesBasePath()
  let deletedCount = 0

  if (!existsSync(basePath)) {
    return 0
  }

  const allFiles = getAllCaptureFiles(basePath)

  for (const filePath of allFiles) {
    // Extract timestamp from filename
    const filename = filePath.split('/').pop() || ''
    const match = filename.match(/^(\d+)-/)

    if (match) {
      const fileTimestamp = parseInt(match[1], 10)

      if (fileTimestamp < timestamp) {
        const deleted = await deleteScreenshot(filePath)
        if (deleted) {
          deletedCount++
        }
      }
    }
  }

  return deletedCount
}

// ============================================================================
// Storage Metrics
// ============================================================================

/**
 * Calculate total storage used by screenshots
 */
export function calculateStorageUsed(): number {
  const basePath = getCapturesBasePath()

  if (!existsSync(basePath)) {
    return 0
  }

  const allFiles = getAllCaptureFiles(basePath)
  let totalBytes = 0

  for (const filePath of allFiles) {
    try {
      const stats = statSync(filePath)
      totalBytes += stats.size
    } catch {
      // File might have been deleted, ignore
    }
  }

  return totalBytes
}

/**
 * Get the list of all screenshots with their metadata
 */
export function getScreenshotList(): Array<{ path: string; timestamp: number; size: number }> {
  const basePath = getCapturesBasePath()

  if (!existsSync(basePath)) {
    return []
  }

  const allFiles = getAllCaptureFiles(basePath)
  const result: Array<{ path: string; timestamp: number; size: number }> = []

  for (const filePath of allFiles) {
    const filename = filePath.split('/').pop() || ''
    const match = filename.match(/^(\d+)-/)

    if (match) {
      try {
        const stats = statSync(filePath)
        result.push({
          path: filePath,
          timestamp: parseInt(match[1], 10),
          size: stats.size
        })
      } catch {
        // File might have been deleted, ignore
      }
    }
  }

  return result.sort((a, b) => b.timestamp - a.timestamp)
}

/**
 * Get captures base path for external use
 */
export function getCapturesBasePathExport(): string {
  return getCapturesBasePath()
}
