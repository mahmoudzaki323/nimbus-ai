/**
 * Image Compression Benchmarks
 *
 * Measures throughput of compressScreenshot, createThumbnail, and
 * processScreenshotCapture with REAL sharp (not mocked).
 *
 * NOTE: These benchmarks require sharp's native module to be compatible
 * with the current Node.js ABI. If rebuilt for Electron only, these
 * will be skipped gracefully.
 */

import { describe, bench, beforeAll } from 'vitest'

let testPngSmall: Buffer
let testPngLarge: Buffer
let sharpAvailable = false

// Dynamic import and buffer generation
beforeAll(async () => {
  try {
    const sharp = (await import('sharp')).default

    testPngSmall = await sharp({
      create: {
        width: 640,
        height: 480,
        channels: 3,
        background: { r: 100, g: 150, b: 200 },
      },
    })
      .png()
      .toBuffer()

    testPngLarge = await sharp({
      create: {
        width: 1920,
        height: 1080,
        channels: 3,
        background: { r: 50, g: 100, b: 150 },
      },
    })
      .png()
      .toBuffer()

    sharpAvailable = true
  } catch {
    console.warn('[compression.bench] sharp not available for current Node ABI — skipping benchmarks')
  }
})

describe('Image Compression Benchmarks', () => {
  // Import the functions under test (they lazy-load sharp internally)
  let compressScreenshot: typeof import('./compression').compressScreenshot
  let createThumbnail: typeof import('./compression').createThumbnail
  let processScreenshotCapture: typeof import('./compression').processScreenshotCapture

  beforeAll(async () => {
    const mod = await import('./compression')
    compressScreenshot = mod.compressScreenshot
    createThumbnail = mod.createThumbnail
    processScreenshotCapture = mod.processScreenshotCapture
  })

  bench(
    'compressScreenshot 640x480 PNG -> WebP',
    async () => {
      if (!sharpAvailable) return
      await compressScreenshot(testPngSmall, { format: 'webp' })
    },
    { skip: false }
  )

  bench(
    'compressScreenshot 1920x1080 PNG -> WebP',
    async () => {
      if (!sharpAvailable) return
      await compressScreenshot(testPngLarge, { format: 'webp' })
    },
    { skip: false }
  )

  bench(
    'compressScreenshot 1920x1080 PNG -> JPEG',
    async () => {
      if (!sharpAvailable) return
      await compressScreenshot(testPngLarge, { format: 'jpeg' })
    },
    { skip: false }
  )

  bench(
    'createThumbnail 1920x1080 -> 320px',
    async () => {
      if (!sharpAvailable) return
      await createThumbnail(testPngLarge, 320, 60)
    },
    { skip: false }
  )

  bench(
    'processScreenshotCapture full pipeline 1920x1080',
    async () => {
      if (!sharpAvailable) return
      await processScreenshotCapture(testPngLarge)
    },
    { skip: false }
  )
})
