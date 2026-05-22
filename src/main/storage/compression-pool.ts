/**
 * Compression Worker Pool
 *
 * Manages a pool of worker threads for off-main-thread image compression.
 * Falls back to main-thread compression if workers fail to initialize.
 */

import { Worker } from 'worker_threads'
import { join } from 'path'
import { DEFAULT_COMPRESSION_OPTIONS } from './compression'
import type { CompressionOptions } from './compression'

const POOL_SIZE = 1
const WORKER_TIMEOUT_MS = 10_000

interface PendingJob {
  resolve: (result: CompressionResult) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout> | null
}

export interface CompressionResult {
  buffer: Buffer
  originalSize: number
  compressedSize: number
  compressionRatio: number
  width: number | undefined
  height: number | undefined
}

interface WorkerState {
  worker: Worker
  currentJobId: number | null // null = idle, number = processing this job
}

let workers: WorkerState[] = []
let pendingJobs = new Map<number, PendingJob>()
let jobQueue: Array<{ id: number; buffer: Buffer; options: Partial<CompressionOptions> }> = []
let nextJobId = 0
let initialized = false
let initFailed = false

function getWorkerPath(): string {
  return join(__dirname, 'compression-worker.cjs')
}

function createWorker(): WorkerState {
  const worker = new Worker(getWorkerPath())

  worker.on('message', (result: any) => {
    const job = pendingJobs.get(result.id)
    if (!job) return
    pendingJobs.delete(result.id)
    if (job.timer) clearTimeout(job.timer)

    const workerState = workers.find(w => w.worker === worker)
    if (workerState) workerState.currentJobId = null

    if ('error' in result && !('buffer' in result)) {
      job.reject(new Error(result.error))
    } else {
      job.resolve({
        buffer: Buffer.isBuffer(result.buffer)
          ? result.buffer
          : Buffer.from(result.buffer.buffer, result.buffer.byteOffset, result.buffer.byteLength),
        originalSize: result.originalSize,
        compressedSize: result.compressedSize,
        compressionRatio: result.compressionRatio,
        width: result.width,
        height: result.height
      })
    }

    processQueue()
  })

  worker.on('error', (err) => {
    console.error('[CompressionPool] Worker error:', err.message)
    handleWorkerDeath(worker, err)
  })

  worker.on('exit', (code) => {
    if (code !== 0) {
      console.error(`[CompressionPool] Worker exited with code ${code}`)
      handleWorkerDeath(worker, new Error(`Worker exited with code ${code}`))
    }
  })

  return { worker, currentJobId: null }
}

function handleWorkerDeath(deadWorker: Worker, err: Error): void {
  const idx = workers.findIndex(w => w.worker === deadWorker)
  if (idx === -1) return

  const workerState = workers[idx]

  // Reject only this worker's in-flight job
  if (workerState.currentJobId !== null) {
    const job = pendingJobs.get(workerState.currentJobId)
    if (job) {
      if (job.timer) clearTimeout(job.timer)
      job.reject(err)
      pendingJobs.delete(workerState.currentJobId)
    }
  }

  // Replace the dead worker
  workers.splice(idx, 1)
  try {
    workers.push(createWorker())
  } catch (spawnErr) {
    console.error('[CompressionPool] Failed to replace worker:', spawnErr)
  }

  processQueue()
}

export function initPool(): void {
  if (initialized || initFailed) return

  try {
    for (let i = 0; i < POOL_SIZE; i++) {
      workers.push(createWorker())
    }
    initialized = true
    console.log(`[CompressionPool] Initialized with ${POOL_SIZE} worker(s)`)
  } catch (err) {
    console.error('[CompressionPool] Failed to initialize, falling back to main thread:', err)
    initFailed = true
    workers = []
  }
}

function processQueue(): void {
  if (jobQueue.length === 0) return

  const idle = workers.find(w => w.currentJobId === null)
  if (!idle) return

  const next = jobQueue.shift()!
  dispatch(idle, next.id, next.buffer, next.options)
}

function dispatch(
  workerState: WorkerState,
  id: number,
  buffer: Buffer,
  options: Partial<CompressionOptions>
): void {
  const { maxWidth, quality } = { ...DEFAULT_COMPRESSION_OPTIONS, ...options }

  workerState.currentJobId = id

  // Reset timeout to start from dispatch time (not queue time)
  const pending = pendingJobs.get(id)!
  if (pending.timer) clearTimeout(pending.timer)
  pending.timer = setTimeout(() => {
    pendingJobs.delete(id)
    workerState.currentJobId = null
    pending.reject(new Error('Compression worker timed out'))
    processQueue()
  }, WORKER_TIMEOUT_MS)

  workerState.worker.postMessage(
    { id, buffer, maxWidth, quality, effort: 2 },
    [buffer.buffer]
  )
}

/**
 * Compress a screenshot in a worker thread.
 * Falls back to main-thread compression if the pool isn't available.
 */
export async function compressInWorker(
  buffer: Buffer,
  options: Partial<CompressionOptions> = {}
): Promise<CompressionResult> {
  if (!initialized && !initFailed) {
    initPool()
  }

  if (initFailed || workers.length === 0) {
    const { processScreenshotCapture } = await import('./compression')
    return processScreenshotCapture(buffer, options)
  }

  const id = nextJobId++

  return new Promise<CompressionResult>((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, timer: null })
    jobQueue.push({ id, buffer, options })
    processQueue()
  })
}

/**
 * Shut down all worker threads. Call on app quit.
 */
export async function shutdownPool(): Promise<void> {
  // Reject all pending jobs first
  for (const [, job] of pendingJobs) {
    if (job.timer) clearTimeout(job.timer)
    job.reject(new Error('Pool shutting down'))
  }
  pendingJobs.clear()
  jobQueue = []

  // Then terminate workers
  const terminations = workers.map(w => w.worker.terminate())
  await Promise.allSettled(terminations)
  workers = []
  initialized = false

  console.log('[CompressionPool] Shut down')
}
