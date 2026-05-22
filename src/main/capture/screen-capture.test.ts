/**
 * Screen Capture Deduplication Tests
 *
 * Tests the perceptual hash (dHash) frame deduplication logic that prevents
 * visually similar screenshots from being processed and sent to AI.
 * Reliability-critical — broken dedup wastes API tokens and storage.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Helper: generate deterministic RGBA bitmap (9*8*4=288 bytes) from a buffer
function generateBitmap(buffer: Buffer): Buffer {
  let seed = 0
  for (let j = 0; j < buffer.length; j++) {
    seed = ((seed << 5) - seed + buffer[j]) | 0
  }
  const pixels = Buffer.alloc(288) // 9 * 8 * 4 (RGBA)
  for (let i = 0; i < 72; i++) {
    seed = (seed * 1103515245 + 12345) | 0
    const gray = (seed >>> 16) & 0xff
    pixels[i * 4] = gray     // R
    pixels[i * 4 + 1] = gray // G
    pixels[i * 4 + 2] = gray // B
    pixels[i * 4 + 3] = 255  // A
  }
  return pixels
}

// Mock Electron before importing module under test
vi.mock('electron', () => ({
  screen: {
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
  },
  desktopCapturer: {
    getSources: vi.fn(async () => []),
  },
  nativeImage: {
    createFromBuffer: vi.fn((buffer: Buffer) => ({
      resize: vi.fn(() => ({
        toBitmap: vi.fn(() => generateBitmap(buffer)),
      })),
    })),
  },
}))

import {
  calculateFrameHash,
  calculatePerceptualHash,
  hammingDistance,
  isFrameDuplicate,
  clearHashCache,
} from './screen-capture'

describe('Frame Deduplication', () => {
  beforeEach(() => {
    clearHashCache()
  })

  // =========================================================================
  // calculateFrameHash (MD5 — unchanged, used by storage/AI pipeline)
  // =========================================================================

  describe('calculateFrameHash', () => {
    it('returns consistent MD5 hash for the same buffer', () => {
      const buffer = Buffer.from('test-screenshot-data')
      const hash1 = calculateFrameHash(buffer)
      const hash2 = calculateFrameHash(buffer)
      expect(hash1).toBe(hash2)
    })

    it('returns different hashes for different buffers', () => {
      const buffer1 = Buffer.from('screenshot-1')
      const buffer2 = Buffer.from('screenshot-2')
      expect(calculateFrameHash(buffer1)).not.toBe(calculateFrameHash(buffer2))
    })

    it('returns a 32-character hex string (MD5)', () => {
      const hash = calculateFrameHash(Buffer.from('data'))
      expect(hash).toMatch(/^[0-9a-f]{32}$/)
    })

    it('handles empty buffer', () => {
      const hash = calculateFrameHash(Buffer.alloc(0))
      expect(hash).toMatch(/^[0-9a-f]{32}$/)
    })
  })

  // =========================================================================
  // calculatePerceptualHash (dHash)
  // =========================================================================

  describe('calculatePerceptualHash', () => {
    it('returns a 16-character hex string (64 bits)', () => {
      const hash = calculatePerceptualHash(Buffer.from('test-data'))
      expect(hash).toMatch(/^[0-9a-f]{16}$/)
    })

    it('returns consistent hash for the same buffer', () => {
      const buffer = Buffer.from('consistent-data')
      const hash1 = calculatePerceptualHash(buffer)
      const hash2 = calculatePerceptualHash(buffer)
      expect(hash1).toBe(hash2)
    })

    it('returns different hashes for very different buffers', () => {
      const hash1 = calculatePerceptualHash(Buffer.from('aaaaaaaaaa'))
      const hash2 = calculatePerceptualHash(Buffer.from('zzzzzzzzzz'))
      expect(hash1).not.toBe(hash2)
    })
  })

  // =========================================================================
  // hammingDistance
  // =========================================================================

  describe('hammingDistance', () => {
    it('returns 0 for identical hashes', () => {
      expect(hammingDistance('abcdef0123456789', 'abcdef0123456789')).toBe(0)
    })

    it('returns correct distance for single bit difference', () => {
      // '8' = 1000, '0' = 0000 → 1 bit different
      expect(hammingDistance('8000000000000000', '0000000000000000')).toBe(1)
    })

    it('returns correct distance for multiple bit differences', () => {
      // 'f' = 1111, '0' = 0000 → 4 bits different per nibble
      expect(hammingDistance('f000000000000000', '0000000000000000')).toBe(4)
    })

    it('returns 64 for completely opposite 16-char hashes', () => {
      expect(hammingDistance('ffffffffffffffff', '0000000000000000')).toBe(64)
    })

    it('returns Infinity for different-length hashes', () => {
      expect(hammingDistance('abcd', 'abcdef')).toBe(Infinity)
    })
  })

  // =========================================================================
  // isFrameDuplicate (perceptual)
  // =========================================================================

  describe('isFrameDuplicate', () => {
    it('returns false for first frame', () => {
      const buffer = Buffer.from('first-frame')
      expect(isFrameDuplicate(buffer)).toBe(false)
    })

    it('returns true for identical consecutive frame', () => {
      const buffer = Buffer.from('identical-frame')
      isFrameDuplicate(buffer) // First time — adds to cache
      expect(isFrameDuplicate(buffer)).toBe(true) // Duplicate
    })

    it('returns false for different frames', () => {
      const frame1 = Buffer.from('frame-A')
      const frame2 = Buffer.from('frame-B')
      isFrameDuplicate(frame1)
      expect(isFrameDuplicate(frame2)).toBe(false)
    })

    it('detects duplicate among multiple unique frames', () => {
      const frames = Array.from({ length: 5 }, (_, i) =>
        Buffer.from(`frame-${i}`)
      )
      // Add all unique frames
      for (const frame of frames) {
        expect(isFrameDuplicate(frame)).toBe(false)
      }
      // Re-check the first frame — should be duplicate
      expect(isFrameDuplicate(frames[0])).toBe(true)
    })

    it('evicts oldest entries when cache exceeds 10', () => {
      // Fill cache with 10 unique frames
      const frames = Array.from({ length: 10 }, (_, i) =>
        Buffer.from(`frame-${i}`)
      )
      for (const frame of frames) {
        isFrameDuplicate(frame)
      }

      // Add an 11th frame — this should evict frame-0
      isFrameDuplicate(Buffer.from('frame-10'))

      // frame-0 was evicted from cache, so it should NOT be detected as duplicate
      expect(isFrameDuplicate(frames[0])).toBe(false)
    })

    it('ignores frames older than 10 seconds', () => {
      const buffer = Buffer.from('old-frame')

      // Mock Date.now to simulate time passage
      const realDateNow = Date.now
      let now = realDateNow()

      vi.spyOn(Date, 'now').mockImplementation(() => now)

      isFrameDuplicate(buffer) // First time at T=0

      // Advance time by 11 seconds
      now += 11000

      // Same frame, but >10s later — should NOT be detected as duplicate
      expect(isFrameDuplicate(buffer)).toBe(false)

      vi.spyOn(Date, 'now').mockRestore()
    })
  })

  // =========================================================================
  // clearHashCache
  // =========================================================================

  describe('clearHashCache', () => {
    it('clears all cached hashes', () => {
      const buffer = Buffer.from('cached-frame')
      isFrameDuplicate(buffer) // Add to cache
      expect(isFrameDuplicate(buffer)).toBe(true) // Confirmed in cache

      clearHashCache()

      // After clearing, same frame should NOT be a duplicate
      expect(isFrameDuplicate(buffer)).toBe(false)
    })
  })
})
