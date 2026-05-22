/**
 * Compression Worker Thread
 *
 * Runs Sharp image compression off the main thread.
 * Receives PNG buffers, returns compressed WebP buffers.
 * Uses resolveWithObject to get buffer + metadata in a single pass.
 */

import { parentPort } from 'worker_threads'

// Lazy-load sharp in the worker's own V8 context
let sharpModule: any = null

async function getSharp() {
  if (!sharpModule) {
    sharpModule = (await import('sharp')).default
  }
  return sharpModule
}

interface CompressionJob {
  id: number
  buffer: Buffer
  maxWidth: number
  quality: number
  effort: number
}

if (parentPort) {
  parentPort.on('message', async (job: CompressionJob) => {
    try {
      const sharp = await getSharp()
      const originalSize = job.buffer.length

      const { data, info } = await sharp(job.buffer)
        .resize(job.maxWidth, null, {
          withoutEnlargement: true,
          fit: 'inside'
        })
        .webp({ quality: job.quality, effort: job.effort })
        .toBuffer({ resolveWithObject: true })

      parentPort!.postMessage(
        {
          id: job.id,
          buffer: data,
          originalSize,
          compressedSize: data.length,
          compressionRatio: originalSize / data.length,
          width: info.width,
          height: info.height
        },
        [data.buffer]
      )
    } catch (err) {
      parentPort!.postMessage({
        id: job.id,
        error: err instanceof Error ? err.message : String(err)
      })
    }
  })
}
