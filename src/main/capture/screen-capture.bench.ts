/**
 * Screen Capture Benchmarks
 *
 * Measures hash calculation and duplicate detection throughput.
 * These functions run on every captured frame, so their performance
 * directly impacts capture pipeline latency.
 */

import { describe, bench, beforeAll, beforeEach } from 'vitest'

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
    pixels[i * 4] = gray // R
    pixels[i * 4 + 1] = gray // G
    pixels[i * 4 + 2] = gray // B
    pixels[i * 4 + 3] = 255 // A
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

// Pre-generate test buffers of realistic sizes
let buf100K: Buffer
let buf500K: Buffer
let buf2M: Buffer

describe('Screen Capture Benchmarks', () => {
  beforeAll(() => {
    buf100K = Buffer.alloc(100 * 1024, 0)
    for (let i = 0; i < buf100K.length; i++) {
      buf100K[i] = (i * 7 + 13) & 0xff
    }

    buf500K = Buffer.alloc(500 * 1024, 0)
    for (let i = 0; i < buf500K.length; i++) {
      buf500K[i] = (i * 11 + 37) & 0xff
    }

    buf2M = Buffer.alloc(2 * 1024 * 1024, 0)
    for (let i = 0; i < buf2M.length; i++) {
      buf2M[i] = (i * 3 + 97) & 0xff
    }
  })

  // ===========================================================================
  // calculateFrameHash (MD5)
  // ===========================================================================

  describe('calculateFrameHash', () => {
    bench('100KB buffer', () => {
      calculateFrameHash(buf100K)
    })

    bench('500KB buffer', () => {
      calculateFrameHash(buf500K)
    })

    bench('2MB buffer', () => {
      calculateFrameHash(buf2M)
    })
  })

  // ===========================================================================
  // calculatePerceptualHash (dHash via nativeImage mock)
  // ===========================================================================

  describe('calculatePerceptualHash', () => {
    bench('100KB buffer', () => {
      calculatePerceptualHash(buf100K)
    })

    bench('500KB buffer', () => {
      calculatePerceptualHash(buf500K)
    })

    bench('2MB buffer', () => {
      calculatePerceptualHash(buf2M)
    })
  })

  // ===========================================================================
  // hammingDistance
  // ===========================================================================

  describe('hammingDistance', () => {
    bench('identical 16-char hex strings', () => {
      hammingDistance('abcdef0123456789', 'abcdef0123456789')
    })

    bench('maximally different 16-char hex strings', () => {
      hammingDistance('ffffffffffffffff', '0000000000000000')
    })

    bench('partially different 16-char hex strings', () => {
      hammingDistance('abcdef0123456789', '123456789abcdef0')
    })
  })

  // ===========================================================================
  // isFrameDuplicate
  // ===========================================================================

  describe('isFrameDuplicate', () => {
    beforeEach(() => {
      clearHashCache()
    })

    bench('first frame (empty cache)', () => {
      clearHashCache()
      isFrameDuplicate(buf100K)
    })

    bench('subsequent frame (cache populated)', () => {
      // Cache is populated from beforeEach + previous iterations,
      // but we need at least one entry. Add one first call, then bench the second.
      isFrameDuplicate(buf100K)
      isFrameDuplicate(buf500K)
    })

    bench('duplicate detection (identical buffer)', () => {
      isFrameDuplicate(buf100K)
      isFrameDuplicate(buf100K)
    })
  })
})
