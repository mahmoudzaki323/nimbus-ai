/**
 * Database CRUD Benchmarks
 *
 * Measures throughput of core SQLite operations using mocked better-sqlite3.
 * Since the native binary may be compiled for Electron's ABI, we use the
 * same in-memory mock approach as the test file.
 */

import { describe, bench, beforeAll, afterAll } from 'vitest'

// ============================================================================
// In-memory SQLite mock (same pattern as database.test.ts)
// ============================================================================

const mockStatement = {
  run: vi.fn((..._args: any[]) => ({ changes: 1 })),
  get: vi.fn((..._args: any[]) => undefined),
  all: vi.fn((..._args: any[]) => []),
}

const mockPragma = vi.fn(() => [])
const mockExec = vi.fn()
const mockPrepare = vi.fn(() => ({ ...mockStatement }))
const mockTransaction = vi.fn((fn: Function) => fn)
const mockClose = vi.fn()

vi.mock('better-sqlite3', () => {
  const MockDatabase = function () {
    return {
      pragma: mockPragma,
      exec: mockExec,
      prepare: mockPrepare,
      transaction: mockTransaction,
      close: mockClose,
    }
  }
  return { default: MockDatabase }
})

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/nimbus-bench-db'),
    getVersion: vi.fn(() => '0.1.0'),
  },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
}))

vi.mock('./field-encryption', () => ({
  encryptField: (value: string | null) => value,
  decryptField: (value: string | null) => value,
}))

vi.mock('../lib/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

vi.mock('fs', () => ({
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
}))

import * as database from './database'

describe('Database CRUD Benchmarks', () => {
  beforeAll(() => {
    database.initDatabase()
  })

  afterAll(() => {
    database.closeDatabase()
  })

  // ===========================================================================
  // saveCapture
  // ===========================================================================

  bench('saveCapture single capture', () => {
    // Mock the SELECT that saveCapture does after INSERT to return the row
    mockStatement.get.mockReturnValueOnce({
      id: 'cap-bench-1',
      timestamp: Date.now(),
      screenshot_path: '/tmp/screenshot.webp',
      active_app: '{"bundle_id":"com.google.Chrome","name":"Chrome","window_title":"GitHub"}',
      active_url: 'https://github.com',
      trigger_type: 'periodic',
      mouse_x: 500,
      mouse_y: 300,
      task_session_id: null,
      workflow_id: 'wf-bench-1',
      position: 1,
      sync_status: 'pending',
      created_at: Date.now(),
    })

    database.saveCapture({
      id: 'cap-bench-1',
      timestamp: Date.now(),
      screenshot_path: '/tmp/screenshot.webp',
      active_app: {
        bundle_id: 'com.google.Chrome',
        name: 'Chrome',
        window_title: 'GitHub',
      },
      active_url: 'https://github.com',
      trigger_type: 'periodic',
      mouse_position: { x: 500, y: 300 },
      workflow_id: 'wf-bench-1',
    })
  })

  // ===========================================================================
  // addToSyncQueue
  // ===========================================================================

  bench('addToSyncQueue enqueue', () => {
    database.addToSyncQueue('cap-bench-1', 'standard')
  })

  // ===========================================================================
  // getCaptures
  // ===========================================================================

  bench('getCaptures no filters', () => {
    mockStatement.all.mockReturnValueOnce([])
    database.getCaptures()
  })

  bench('getCaptures with limit', () => {
    mockStatement.all.mockReturnValueOnce([])
    database.getCaptures({ limit: 10 })
  })
})
