/**
 * Screen Capture Module
 *
 * Handles screen capture using Electron's desktopCapturer API.
 * Supports multiple displays and provides compressed screenshot buffers.
 */

import { desktopCapturer, nativeImage, screen } from 'electron'
import { createHash } from 'crypto'
import { DisplayInfo, ScreenDimensions, FrameHash } from './types'

// Cache for frame hashes for deduplication
const frameHashCache: FrameHash[] = []
const MAX_HASH_CACHE_SIZE = 10

/**
 * Get information about all connected displays
 */
export function getAllDisplays(): DisplayInfo[] {
  const displays = screen.getAllDisplays()
  return displays.map((display) => ({
    id: display.id,
    bounds: display.bounds,
    scaleFactor: display.scaleFactor,
    isPrimary: display.id === screen.getPrimaryDisplay().id
  }))
}

/**
 * Get the primary display information
 */
export function getPrimaryDisplay(): DisplayInfo {
  const display = screen.getPrimaryDisplay()
  return {
    id: display.id,
    bounds: display.bounds,
    scaleFactor: display.scaleFactor,
    isPrimary: true
  }
}

/**
 * Get screen dimensions for the primary display
 */
export function getScreenDimensions(): ScreenDimensions {
  const display = screen.getPrimaryDisplay()
  return {
    width: display.size.width,
    height: display.size.height,
    scale: display.scaleFactor
  }
}

/**
 * Capture a screenshot of the specified display
 * Returns raw PNG buffer from Electron's desktopCapturer
 */
export async function captureScreen(displayId?: number): Promise<Buffer | null> {
  try {
    const displays = screen.getAllDisplays()
    const targetDisplay = displayId
      ? displays.find((d) => d.id === displayId) || screen.getPrimaryDisplay()
      : screen.getPrimaryDisplay()

    // Get sources from desktopCapturer
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: targetDisplay.size.width * targetDisplay.scaleFactor,
        height: targetDisplay.size.height * targetDisplay.scaleFactor
      }
    })

    if (sources.length === 0) {
      console.error('[ScreenCapture] No screen sources available')
      return null
    }

    // Find the source that matches the target display
    // Note: The source id format is 'screen:0:0' for primary
    let targetSource = sources[0]

    // Try to match by display id if multiple displays
    if (displayId !== undefined && sources.length > 1) {
      const displayIndex = displays.findIndex((d) => d.id === displayId)
      if (displayIndex >= 0 && displayIndex < sources.length) {
        targetSource = sources[displayIndex]
      }
    }

    // Get the thumbnail as PNG buffer
    const thumbnail = targetSource.thumbnail
    if (thumbnail.isEmpty()) {
      console.error('[ScreenCapture] Empty thumbnail returned')
      return null
    }

    // Convert NativeImage to PNG buffer
    return thumbnail.toPNG()
  } catch (error) {
    console.error('[ScreenCapture] Failed to capture screen:', error)
    return null
  }
}

/**
 * Capture all displays and return an array of buffers
 */
export async function captureAllDisplays(): Promise<
  Array<{ displayId: number; buffer: Buffer }>
> {
  const displays = getAllDisplays()
  const results: Array<{ displayId: number; buffer: Buffer }> = []

  try {
    const maxSize = displays.reduce(
      (max, d) => ({
        width: Math.max(max.width, d.bounds.width * d.scaleFactor),
        height: Math.max(max.height, d.bounds.height * d.scaleFactor)
      }),
      { width: 0, height: 0 }
    )

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: maxSize
    })

    for (let i = 0; i < Math.min(sources.length, displays.length); i++) {
      const thumbnail = sources[i].thumbnail
      if (!thumbnail.isEmpty()) {
        results.push({
          displayId: displays[i].id,
          buffer: thumbnail.toPNG()
        })
      }
    }
  } catch (error) {
    console.error('[ScreenCapture] Failed to capture all displays:', error)
  }

  return results
}

/**
 * Calculate a hash for a screenshot buffer for content identification.
 * Uses MD5 for speed - not security critical.
 * Used by storage/AI pipeline for content-addressable hashing (NOT for dedup).
 */
export function calculateFrameHash(buffer: Buffer): string {
  return createHash('md5').update(buffer).digest('hex')
}

/**
 * Calculate a perceptual hash (dHash) for a screenshot buffer.
 *
 * dHash (difference hash) algorithm:
 * 1. Resize image to 9x8 via Electron nativeImage, extract RGBA bitmap
 * 2. Convert to grayscale: gray = R*0.299 + G*0.587 + B*0.114
 * 3. For each row, compare adjacent pixels: left < right → 1, else → 0
 * 4. Produces 64 bits representing the image's gradient structure
 *
 * Returns a 16-character hex string (64 bits).
 * Uses Electron's built-in nativeImage (no native module rebuild needed).
 */
export function calculatePerceptualHash(buffer: Buffer): string {
  const img = nativeImage.createFromBuffer(buffer)
  const resized = img.resize({ width: 9, height: 8 })
  const bitmap = resized.toBitmap() // RGBA: 9 * 8 * 4 = 288 bytes

  // Convert RGBA to grayscale (9x8 = 72 values)
  const gray: number[] = []
  for (let i = 0; i < 72; i++) {
    const offset = i * 4
    gray.push(bitmap[offset] * 0.299 + bitmap[offset + 1] * 0.587 + bitmap[offset + 2] * 0.114)
  }

  // Compare each pixel with its right neighbor: 8 rows × 8 diffs = 64 bits
  const bits: number[] = []
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = gray[y * 9 + x]
      const right = gray[y * 9 + x + 1]
      bits.push(left < right ? 1 : 0)
    }
  }

  // Pack 64 bits into 16-char hex string
  let hex = ''
  for (let i = 0; i < 64; i += 4) {
    const nibble = (bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]
    hex += nibble.toString(16)
  }

  return hex
}

// Popcount lookup for 4-bit values (0-15)
const POPCOUNT4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4]

/**
 * Calculate the Hamming distance between two hex hash strings.
 * Counts the number of differing bits.
 * For 64-bit dHash: 0 = identical, 64 = completely different.
 */
export function hammingDistance(hash1: string, hash2: string): number {
  if (hash1.length !== hash2.length) return Infinity

  let distance = 0
  for (let i = 0; i < hash1.length; i++) {
    distance += POPCOUNT4[parseInt(hash1[i], 16) ^ parseInt(hash2[i], 16)]
  }
  return distance
}

/**
 * Check if a frame is visually similar to recently captured frames.
 * Returns true if the frame should be skipped (is a perceptual duplicate).
 *
 * Uses dHash perceptual hashing with Hamming distance comparison.
 * Threshold 0.95 = max 3 differing bits out of 64.
 */
export function isFrameDuplicate(buffer: Buffer, threshold: number = 0.95): boolean {
  const newHash = calculatePerceptualHash(buffer)
  const now = Date.now()
  const maxDifferingBits = Math.floor(64 * (1 - threshold))

  // Check against cached hashes
  for (const cached of frameHashCache) {
    if (now - cached.timestamp < 10000 && hammingDistance(newHash, cached.hash) <= maxDifferingBits) {
      return true
    }
  }

  // Add to cache
  frameHashCache.push({ hash: newHash, timestamp: now })

  // Trim cache if too large
  while (frameHashCache.length > MAX_HASH_CACHE_SIZE) {
    frameHashCache.shift()
  }

  return false
}

/**
 * Clear the frame hash cache
 */
export function clearHashCache(): void {
  frameHashCache.length = 0
}

/**
 * Get screen capture statistics
 */
export interface ScreenCaptureStats {
  availableDisplays: number
  primaryDisplaySize: ScreenDimensions
  cachedHashCount: number
}

export function getScreenCaptureStats(): ScreenCaptureStats {
  return {
    availableDisplays: getAllDisplays().length,
    primaryDisplaySize: getScreenDimensions(),
    cachedHashCount: frameHashCache.length
  }
}
