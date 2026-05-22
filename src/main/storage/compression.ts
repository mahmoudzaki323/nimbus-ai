/**
 * Image Compression Module
 *
 * Handles screenshot compression using Sharp.
 * Converts images to WebP format with quality 40 and max width 1920px.
 */

// Lazy-load sharp to avoid native module loading issues at startup
let sharpModule: any = null

async function getSharp() {
  if (!sharpModule) {
    sharpModule = (await import('sharp')).default
  }
  return sharpModule
}

// ============================================================================
// Compression Configuration
// ============================================================================

export interface CompressionOptions {
  maxWidth: number
  quality: number
  format: 'webp' | 'jpeg' | 'png'
}

export const DEFAULT_COMPRESSION_OPTIONS: CompressionOptions = {
  maxWidth: 1920,
  quality: 40,
  format: 'webp'
}

// ============================================================================
// Compression Functions
// ============================================================================

/**
 * Compress a screenshot buffer
 *
 * - Converts to WebP format (or specified format)
 * - Resizes to max 1920px width (preserving aspect ratio)
 * - Uses quality 40 for fast encoding with acceptable quality for UI screenshots
 */
export async function compressScreenshot(
  buffer: Buffer,
  options: Partial<CompressionOptions> = {}
): Promise<Buffer> {
  const { maxWidth, quality, format } = {
    ...DEFAULT_COMPRESSION_OPTIONS,
    ...options
  }

  let pipeline = (await getSharp())(buffer).resize(maxWidth, null, {
    withoutEnlargement: true,
    fit: 'inside'
  })

  switch (format) {
    case 'webp':
      pipeline = pipeline.webp({ quality, effort: 2 })
      break
    case 'jpeg':
      pipeline = pipeline.jpeg({ quality })
      break
    case 'png':
      pipeline = pipeline.png({ compressionLevel: 9 })
      break
  }

  return await pipeline.toBuffer()
}

/**
 * Get image metadata (dimensions, format, etc.)
 */
export async function getImageMetadata(buffer: Buffer): Promise<{
  width: number | undefined
  height: number | undefined
  format: string | undefined
  size: number
}> {
  const metadata = await (await getSharp())(buffer).metadata()

  return {
    width: metadata.width,
    height: metadata.height,
    format: metadata.format,
    size: buffer.length
  }
}

/**
 * Calculate compression ratio
 */
export async function calculateCompressionRatio(
  originalBuffer: Buffer,
  compressedBuffer: Buffer
): Promise<number> {
  const originalSize = originalBuffer.length
  const compressedSize = compressedBuffer.length

  return originalSize / compressedSize
}

/**
 * Check if an image needs compression based on dimensions
 */
export async function needsCompression(
  buffer: Buffer,
  maxWidth: number = DEFAULT_COMPRESSION_OPTIONS.maxWidth
): Promise<boolean> {
  const metadata = await (await getSharp())(buffer).metadata()

  if (!metadata.width) {
    return false
  }

  return metadata.width > maxWidth
}

/**
 * Process and compress a raw screenshot from Electron's desktopCapturer
 *
 * desktopCapturer returns NativeImage which can be converted to PNG or JPEG buffer.
 * This function takes that buffer and compresses it to WebP.
 */
export async function processScreenshotCapture(
  nativeImageBuffer: Buffer,
  options: Partial<CompressionOptions> = {}
): Promise<{
  buffer: Buffer
  originalSize: number
  compressedSize: number
  compressionRatio: number
  width: number | undefined
  height: number | undefined
}> {
  const originalSize = nativeImageBuffer.length

  const compressedBuffer = await compressScreenshot(nativeImageBuffer, options)
  const compressedSize = compressedBuffer.length

  const metadata = await getImageMetadata(compressedBuffer)

  return {
    buffer: compressedBuffer,
    originalSize,
    compressedSize,
    compressionRatio: originalSize / compressedSize,
    width: metadata.width,
    height: metadata.height
  }
}

// ============================================================================
// Batch Processing
// ============================================================================

/**
 * Compress multiple screenshots in parallel
 */
export async function compressScreenshotBatch(
  buffers: Buffer[],
  options: Partial<CompressionOptions> = {},
  concurrency: number = 4
): Promise<Buffer[]> {
  const results: Buffer[] = []

  // Process in batches to limit memory usage
  for (let i = 0; i < buffers.length; i += concurrency) {
    const batch = buffers.slice(i, i + concurrency)
    const compressed = await Promise.all(batch.map((buf) => compressScreenshot(buf, options)))
    results.push(...compressed)
  }

  return results
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Estimate compressed size without actually compressing
 * (rough estimate based on typical compression ratios)
 */
export function estimateCompressedSize(originalSize: number, format: 'webp' | 'jpeg' | 'png'): number {
  // Typical compression ratios for screenshots
  const ratios = {
    webp: 0.15, // WebP typically achieves ~85% compression on screenshots
    jpeg: 0.2, // JPEG typically achieves ~80% compression
    png: 0.6 // PNG typically achieves ~40% compression (lossless)
  }

  return Math.round(originalSize * ratios[format])
}

/**
 * Create a thumbnail from a screenshot
 */
export async function createThumbnail(
  buffer: Buffer,
  maxWidth: number = 320,
  quality: number = 60
): Promise<Buffer> {
  return await (await getSharp())(buffer)
    .resize(maxWidth, null, {
      withoutEnlargement: true,
      fit: 'inside'
    })
    .webp({ quality, effort: 2 })
    .toBuffer()
}
