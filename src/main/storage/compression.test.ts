/**
 * Compression Module Tests
 *
 * Tests image compression (PNG → WebP), resizing, thumbnail generation,
 * batch processing, and utility functions.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ============================================================================
// Sharp Mock
// ============================================================================

const mockMetadata = vi.fn().mockResolvedValue({
  width: 2560,
  height: 1440,
  format: 'png',
})

const mockToBuffer = vi.fn().mockResolvedValue(Buffer.from('compressed-data'))

const mockWebp = vi.fn(() => ({ toBuffer: mockToBuffer }))
const mockJpeg = vi.fn(() => ({ toBuffer: mockToBuffer }))
const mockPng = vi.fn(() => ({ toBuffer: mockToBuffer }))

const mockResize = vi.fn(() => ({
  webp: mockWebp,
  jpeg: mockJpeg,
  png: mockPng,
  toBuffer: mockToBuffer,
  metadata: mockMetadata,
}))

const mockSharp = vi.fn(() => ({
  resize: mockResize,
  webp: mockWebp,
  jpeg: mockJpeg,
  png: mockPng,
  toBuffer: mockToBuffer,
  metadata: mockMetadata,
}))

vi.mock('sharp', () => ({
  default: mockSharp,
}))

import {
  compressScreenshot,
  getImageMetadata,
  calculateCompressionRatio,
  needsCompression,
  processScreenshotCapture,
  compressScreenshotBatch,
  estimateCompressedSize,
  createThumbnail,
  DEFAULT_COMPRESSION_OPTIONS,
} from './compression'

describe('Compression Module', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset default mock return values
    mockMetadata.mockResolvedValue({
      width: 2560,
      height: 1440,
      format: 'png',
    })
    mockToBuffer.mockResolvedValue(Buffer.from('compressed-data'))
  })

  // =========================================================================
  // Default Options
  // =========================================================================

  describe('DEFAULT_COMPRESSION_OPTIONS', () => {
    it('has maxWidth of 1920', () => {
      expect(DEFAULT_COMPRESSION_OPTIONS.maxWidth).toBe(1920)
    })

    it('has quality of 40', () => {
      expect(DEFAULT_COMPRESSION_OPTIONS.quality).toBe(40)
    })

    it('has format of webp', () => {
      expect(DEFAULT_COMPRESSION_OPTIONS.format).toBe('webp')
    })
  })

  // =========================================================================
  // compressScreenshot
  // =========================================================================

  describe('compressScreenshot', () => {
    it('compresses to WebP with default options', async () => {
      const input = Buffer.from('raw-png-data')
      const result = await compressScreenshot(input)

      expect(mockSharp).toHaveBeenCalledWith(input)
      expect(mockResize).toHaveBeenCalledWith(1920, null, {
        withoutEnlargement: true,
        fit: 'inside',
      })
      expect(mockWebp).toHaveBeenCalledWith({ quality: 40, effort: 2 })
      expect(result).toEqual(Buffer.from('compressed-data'))
    })

    it('uses custom maxWidth', async () => {
      const input = Buffer.from('raw-png-data')
      await compressScreenshot(input, { maxWidth: 1280 })

      expect(mockResize).toHaveBeenCalledWith(1280, null, {
        withoutEnlargement: true,
        fit: 'inside',
      })
    })

    it('uses custom quality', async () => {
      const input = Buffer.from('raw-png-data')
      await compressScreenshot(input, { quality: 60 })

      expect(mockWebp).toHaveBeenCalledWith({ quality: 60, effort: 2 })
    })

    it('compresses to JPEG when specified', async () => {
      const input = Buffer.from('raw-png-data')
      await compressScreenshot(input, { format: 'jpeg' })

      expect(mockJpeg).toHaveBeenCalledWith({ quality: 40 })
    })

    it('compresses to PNG when specified', async () => {
      const input = Buffer.from('raw-png-data')
      await compressScreenshot(input, { format: 'png' })

      expect(mockPng).toHaveBeenCalledWith({ compressionLevel: 9 })
    })

    it('returns a Buffer', async () => {
      const input = Buffer.from('raw-png-data')
      const result = await compressScreenshot(input)

      expect(Buffer.isBuffer(result)).toBe(true)
    })
  })

  // =========================================================================
  // getImageMetadata
  // =========================================================================

  describe('getImageMetadata', () => {
    it('returns width, height, format, and size', async () => {
      const input = Buffer.from('some-image-data')
      const result = await getImageMetadata(input)

      expect(result).toEqual({
        width: 2560,
        height: 1440,
        format: 'png',
        size: input.length,
      })
    })

    it('returns buffer length as size', async () => {
      const input = Buffer.alloc(12345)
      const result = await getImageMetadata(input)

      expect(result.size).toBe(12345)
    })

    it('handles undefined metadata fields', async () => {
      mockMetadata.mockResolvedValueOnce({
        width: undefined,
        height: undefined,
        format: undefined,
      })

      const input = Buffer.from('some-data')
      const result = await getImageMetadata(input)

      expect(result.width).toBeUndefined()
      expect(result.height).toBeUndefined()
      expect(result.format).toBeUndefined()
    })
  })

  // =========================================================================
  // calculateCompressionRatio
  // =========================================================================

  describe('calculateCompressionRatio', () => {
    it('calculates correct ratio', async () => {
      const original = Buffer.alloc(1000)
      const compressed = Buffer.alloc(200)

      const ratio = await calculateCompressionRatio(original, compressed)
      expect(ratio).toBe(5) // 1000/200
    })

    it('returns 1 when sizes are equal', async () => {
      const original = Buffer.alloc(500)
      const compressed = Buffer.alloc(500)

      const ratio = await calculateCompressionRatio(original, compressed)
      expect(ratio).toBe(1)
    })
  })

  // =========================================================================
  // needsCompression
  // =========================================================================

  describe('needsCompression', () => {
    it('returns true when width exceeds maxWidth', async () => {
      mockMetadata.mockResolvedValueOnce({ width: 2560 })
      const result = await needsCompression(Buffer.from('data'))

      expect(result).toBe(true)
    })

    it('returns false when width is within maxWidth', async () => {
      mockMetadata.mockResolvedValueOnce({ width: 1920 })
      const result = await needsCompression(Buffer.from('data'))

      expect(result).toBe(false)
    })

    it('returns false when width is undefined', async () => {
      mockMetadata.mockResolvedValueOnce({ width: undefined })
      const result = await needsCompression(Buffer.from('data'))

      expect(result).toBe(false)
    })

    it('accepts custom maxWidth', async () => {
      mockMetadata.mockResolvedValueOnce({ width: 1280 })
      const result = await needsCompression(Buffer.from('data'), 1000)

      expect(result).toBe(true)
    })
  })

  // =========================================================================
  // processScreenshotCapture
  // =========================================================================

  describe('processScreenshotCapture', () => {
    it('returns compressed buffer with metadata', async () => {
      mockMetadata.mockResolvedValueOnce({
        width: 1920,
        height: 1080,
        format: 'webp',
      })

      const input = Buffer.alloc(50000, 'x')
      const result = await processScreenshotCapture(input)

      expect(result.buffer).toEqual(Buffer.from('compressed-data'))
      expect(result.originalSize).toBe(50000)
      expect(result.compressedSize).toBe(Buffer.from('compressed-data').length)
      expect(result.compressionRatio).toBe(50000 / Buffer.from('compressed-data').length)
      expect(result.width).toBe(1920)
      expect(result.height).toBe(1080)
    })

    it('passes custom options through', async () => {
      mockMetadata.mockResolvedValueOnce({ width: 1280, height: 720, format: 'webp' })
      const input = Buffer.from('raw')
      await processScreenshotCapture(input, { maxWidth: 1280, quality: 60 })

      expect(mockResize).toHaveBeenCalledWith(1280, null, {
        withoutEnlargement: true,
        fit: 'inside',
      })
    })
  })

  // =========================================================================
  // compressScreenshotBatch
  // =========================================================================

  describe('compressScreenshotBatch', () => {
    it('compresses multiple buffers', async () => {
      const buffers = [
        Buffer.from('img1'),
        Buffer.from('img2'),
        Buffer.from('img3'),
      ]

      const results = await compressScreenshotBatch(buffers)

      expect(results).toHaveLength(3)
      expect(results.every(Buffer.isBuffer)).toBe(true)
    })

    it('processes in batches limited by concurrency', async () => {
      const buffers = Array.from({ length: 8 }, (_, i) => Buffer.from(`img${i}`))

      const results = await compressScreenshotBatch(buffers, {}, 4)

      expect(results).toHaveLength(8)
    })

    it('returns empty array for empty input', async () => {
      const results = await compressScreenshotBatch([])
      expect(results).toEqual([])
    })
  })

  // =========================================================================
  // estimateCompressedSize
  // =========================================================================

  describe('estimateCompressedSize', () => {
    it('estimates WebP at ~15% of original', () => {
      const estimate = estimateCompressedSize(100000, 'webp')
      expect(estimate).toBe(15000) // 100000 * 0.15
    })

    it('estimates JPEG at ~20% of original', () => {
      const estimate = estimateCompressedSize(100000, 'jpeg')
      expect(estimate).toBe(20000) // 100000 * 0.2
    })

    it('estimates PNG at ~60% of original', () => {
      const estimate = estimateCompressedSize(100000, 'png')
      expect(estimate).toBe(60000) // 100000 * 0.6
    })

    it('rounds to nearest integer', () => {
      const estimate = estimateCompressedSize(33, 'webp')
      expect(estimate).toBe(Math.round(33 * 0.15))
    })
  })

  // =========================================================================
  // createThumbnail
  // =========================================================================

  describe('createThumbnail', () => {
    it('creates thumbnail with default width 320 and quality 60', async () => {
      const input = Buffer.from('screenshot-data')
      const result = await createThumbnail(input)

      expect(mockSharp).toHaveBeenCalledWith(input)
      expect(mockResize).toHaveBeenCalledWith(320, null, {
        withoutEnlargement: true,
        fit: 'inside',
      })
      expect(mockWebp).toHaveBeenCalledWith({ quality: 60, effort: 2 })
      expect(Buffer.isBuffer(result)).toBe(true)
    })

    it('accepts custom width and quality', async () => {
      const input = Buffer.from('screenshot-data')
      await createThumbnail(input, 200, 40)

      expect(mockResize).toHaveBeenCalledWith(200, null, {
        withoutEnlargement: true,
        fit: 'inside',
      })
      expect(mockWebp).toHaveBeenCalledWith({ quality: 40, effort: 2 })
    })
  })
})
