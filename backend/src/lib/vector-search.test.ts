import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getPrismaClientMock: vi.fn(),
  generateEmbeddingMock: vi.fn(),
  queryRawMock: vi.fn(),
  executeRawMock: vi.fn(),
}))

vi.mock('./db.js', () => ({
  getPrismaClient: mocks.getPrismaClientMock,
}))

vi.mock('./embeddings.js', () => ({
  generateEmbedding: mocks.generateEmbeddingMock,
}))

import {
  vectorSearchTasks,
  vectorSearchPlatforms,
  storeTaskEmbeddings,
  storePlatformEmbeddings,
} from './vector-search.js'

describe('vectorSearchTasks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getPrismaClientMock.mockResolvedValue({
      $queryRawUnsafe: mocks.queryRawMock,
      $executeRawUnsafe: mocks.executeRawMock,
    })
  })

  it('returns empty array when query is empty', async () => {
    const result = await vectorSearchTasks('user-1', '', 10)

    expect(result).toEqual([])
    expect(mocks.generateEmbeddingMock).not.toHaveBeenCalled()
  })

  it('returns empty array when embedding generation returns null', async () => {
    mocks.generateEmbeddingMock.mockResolvedValue(null)

    const result = await vectorSearchTasks('user-1', 'deploy app', 10)

    expect(result).toEqual([])
    expect(mocks.queryRawMock).not.toHaveBeenCalled()
  })

  it('calls prisma.$queryRawUnsafe with correct SQL and params', async () => {
    const embedding = [0.1, 0.2, 0.3]
    mocks.generateEmbeddingMock.mockResolvedValue(embedding)
    mocks.queryRawMock.mockResolvedValue([
      { id: 'task-1', score: 0.95 },
    ])

    await vectorSearchTasks('user-1', 'deploy', 5)

    expect(mocks.queryRawMock).toHaveBeenCalledWith(
      expect.stringContaining('SELECT id'),
      '[0.1,0.2,0.3]',   // vectorToSql output
      'user-1',            // userId
      5,                   // limit
      null,                // temporal.after ?? null
      null                 // temporal.before ?? null
    )
    // Verify the SQL references the tasks table
    const sql = mocks.queryRawMock.mock.calls[0][0]
    expect(sql).toContain('FROM tasks')
    expect(sql).toContain('embedding <=> $1::vector')
    expect(sql).toContain('user_id = $2::uuid')
  })

  it('passes temporal filter dates as SQL params', async () => {
    const embedding = [0.5, 0.6]
    mocks.generateEmbeddingMock.mockResolvedValue(embedding)
    mocks.queryRawMock.mockResolvedValue([])

    const after = new Date('2026-01-01T00:00:00Z')
    const before = new Date('2026-02-01T00:00:00Z')

    await vectorSearchTasks('user-1', 'deploy', 10, { after, before })

    expect(mocks.queryRawMock).toHaveBeenCalledWith(
      expect.any(String),
      '[0.5,0.6]',
      'user-1',
      10,
      after,
      before
    )
  })

  it('maps raw results to { id, score } format', async () => {
    mocks.generateEmbeddingMock.mockResolvedValue([0.1])
    mocks.queryRawMock.mockResolvedValue([
      { id: 'task-1', score: 0.95 },
      { id: 'task-2', score: 0.80 },
    ])

    const result = await vectorSearchTasks('user-1', 'test', 10)

    expect(result).toEqual([
      { id: 'task-1', score: 0.95 },
      { id: 'task-2', score: 0.80 },
    ])
  })

  it('returns empty array on database error', async () => {
    mocks.generateEmbeddingMock.mockResolvedValue([0.1])
    mocks.queryRawMock.mockRejectedValue(new Error('connection refused'))

    const result = await vectorSearchTasks('user-1', 'deploy', 10)

    expect(result).toEqual([])
  })

  it('logs error on database failure', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.generateEmbeddingMock.mockResolvedValue([0.1])
    mocks.queryRawMock.mockRejectedValue(new Error('connection refused'))

    await vectorSearchTasks('user-1', 'deploy', 10)

    expect(consoleSpy).toHaveBeenCalledWith(
      '[vector-search] Task search failed:',
      'connection refused'
    )
    consoleSpy.mockRestore()
  })
})

describe('vectorSearchPlatforms', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getPrismaClientMock.mockResolvedValue({
      $queryRawUnsafe: mocks.queryRawMock,
      $executeRawUnsafe: mocks.executeRawMock,
    })
  })

  it('returns empty when query is empty', async () => {
    const result = await vectorSearchPlatforms('user-1', '', 10)

    expect(result).toEqual([])
    expect(mocks.generateEmbeddingMock).not.toHaveBeenCalled()
  })

  it('returns empty when embedding returns null', async () => {
    mocks.generateEmbeddingMock.mockResolvedValue(null)

    const result = await vectorSearchPlatforms('user-1', 'github', 10)

    expect(result).toEqual([])
    expect(mocks.queryRawMock).not.toHaveBeenCalled()
  })

  it('calls correct SQL for platforms table', async () => {
    mocks.generateEmbeddingMock.mockResolvedValue([0.3, 0.4])
    mocks.queryRawMock.mockResolvedValue([{ id: 'plat-1', score: 0.88 }])

    await vectorSearchPlatforms('user-1', 'github', 5)

    const sql = mocks.queryRawMock.mock.calls[0][0]
    expect(sql).toContain('FROM platforms')
    expect(sql).toContain('embedding <=> $1::vector')
    expect(sql).toContain('user_id = $2::uuid')
    expect(mocks.queryRawMock).toHaveBeenCalledWith(
      expect.any(String),
      '[0.3,0.4]',
      'user-1',
      5,
      null,
      null
    )
  })

  it('returns empty on database error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.generateEmbeddingMock.mockResolvedValue([0.1])
    mocks.queryRawMock.mockRejectedValue(new Error('timeout'))

    const result = await vectorSearchPlatforms('user-1', 'github', 10)

    expect(result).toEqual([])
    expect(consoleSpy).toHaveBeenCalledWith(
      '[vector-search] Platform search failed:',
      'timeout'
    )
    consoleSpy.mockRestore()
  })
})

describe('storeTaskEmbeddings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getPrismaClientMock.mockResolvedValue({
      $queryRawUnsafe: mocks.queryRawMock,
      $executeRawUnsafe: mocks.executeRawMock,
    })
  })

  it('executes UPDATE for each task with non-null embedding', async () => {
    mocks.executeRawMock.mockResolvedValue(1)

    await storeTaskEmbeddings(
      ['task-1', 'task-2'],
      [[0.1, 0.2], [0.3, 0.4]]
    )

    expect(mocks.executeRawMock).toHaveBeenCalledTimes(2)
    expect(mocks.executeRawMock).toHaveBeenCalledWith(
      'UPDATE tasks SET embedding = $1::vector WHERE id = $2::uuid',
      '[0.1,0.2]',
      'task-1'
    )
    expect(mocks.executeRawMock).toHaveBeenCalledWith(
      'UPDATE tasks SET embedding = $1::vector WHERE id = $2::uuid',
      '[0.3,0.4]',
      'task-2'
    )
  })

  it('skips tasks with null embeddings', async () => {
    mocks.executeRawMock.mockResolvedValue(1)

    await storeTaskEmbeddings(
      ['task-1', 'task-2', 'task-3'],
      [[0.1], null, [0.3]]
    )

    expect(mocks.executeRawMock).toHaveBeenCalledTimes(2)
    // task-2 should be skipped
    const calledTaskIds = mocks.executeRawMock.mock.calls.map(
      (call: unknown[]) => call[2]
    )
    expect(calledTaskIds).toContain('task-1')
    expect(calledTaskIds).toContain('task-3')
    expect(calledTaskIds).not.toContain('task-2')
  })

  it('continues after individual failures', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.executeRawMock
      .mockRejectedValueOnce(new Error('write failed'))
      .mockResolvedValueOnce(1)

    await storeTaskEmbeddings(
      ['task-1', 'task-2'],
      [[0.1], [0.2]]
    )

    // Both should have been attempted
    expect(mocks.executeRawMock).toHaveBeenCalledTimes(2)
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to store task embedding for task-1'),
      'write failed'
    )
    consoleSpy.mockRestore()
  })
})

describe('storePlatformEmbeddings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getPrismaClientMock.mockResolvedValue({
      $queryRawUnsafe: mocks.queryRawMock,
      $executeRawUnsafe: mocks.executeRawMock,
    })
  })

  it('executes UPDATE for each platform with non-null embedding', async () => {
    mocks.executeRawMock.mockResolvedValue(1)

    await storePlatformEmbeddings(
      ['plat-1', 'plat-2'],
      [[0.5, 0.6], [0.7, 0.8]]
    )

    expect(mocks.executeRawMock).toHaveBeenCalledTimes(2)
    expect(mocks.executeRawMock).toHaveBeenCalledWith(
      'UPDATE platforms SET embedding = $1::vector WHERE id = $2::uuid',
      '[0.5,0.6]',
      'plat-1'
    )
    expect(mocks.executeRawMock).toHaveBeenCalledWith(
      'UPDATE platforms SET embedding = $1::vector WHERE id = $2::uuid',
      '[0.7,0.8]',
      'plat-2'
    )
  })

  it('skips null embeddings', async () => {
    mocks.executeRawMock.mockResolvedValue(1)

    await storePlatformEmbeddings(
      ['plat-1', 'plat-2'],
      [null, [0.9]]
    )

    expect(mocks.executeRawMock).toHaveBeenCalledTimes(1)
    expect(mocks.executeRawMock).toHaveBeenCalledWith(
      expect.any(String),
      '[0.9]',
      'plat-2'
    )
  })

  it('continues after failures', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.executeRawMock
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValueOnce(1)

    await storePlatformEmbeddings(
      ['plat-1', 'plat-2'],
      [[0.1], [0.2]]
    )

    expect(mocks.executeRawMock).toHaveBeenCalledTimes(2)
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to store platform embedding for plat-1'),
      'disk full'
    )
    consoleSpy.mockRestore()
  })
})
