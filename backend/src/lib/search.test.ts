import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  vectorSearchTasksMock: vi.fn(),
  vectorSearchPlatformsMock: vi.fn(),
  getPrismaClientMock: vi.fn(),
}))

vi.mock('./vector-search.js', () => ({
  vectorSearchTasks: mocks.vectorSearchTasksMock,
  vectorSearchPlatforms: mocks.vectorSearchPlatformsMock,
}))

vi.mock('./db.js', () => ({
  getPrismaClient: mocks.getPrismaClientMock,
}))

import { searchTasks, searchPlatforms } from './search.js'

const mockTaskFindMany = vi.fn()
const mockPlatformFindMany = vi.fn()

const mockPrisma = {
  task: { findMany: mockTaskFindMany },
  platform: { findMany: mockPlatformFindMany },
}

describe('searchTasks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getPrismaClientMock.mockResolvedValue(mockPrisma)
  })

  it('returns vector results when vector search finds results', async () => {
    const vectorResults = [
      { id: 'task-1', score: 0.95 },
      { id: 'task-2', score: 0.80 },
    ]
    mocks.vectorSearchTasksMock.mockResolvedValue(vectorResults)

    const result = await searchTasks('user-1', 'deploy app', 5)

    expect(result).toEqual(vectorResults)
    expect(mocks.vectorSearchTasksMock).toHaveBeenCalledWith('user-1', 'deploy app', 5, undefined)
  })

  it('does not call ILIKE when vector search returns results', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([{ id: 'task-1', score: 0.9 }])

    await searchTasks('user-1', 'deploy', 5)

    expect(mocks.getPrismaClientMock).not.toHaveBeenCalled()
    expect(mockTaskFindMany).not.toHaveBeenCalled()
  })

  it('falls back to ILIKE when vector search returns empty', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([])
    mockTaskFindMany.mockResolvedValue([
      { id: 'task-1' },
      { id: 'task-2' },
    ])

    const result = await searchTasks('user-1', 'deploy', 5)

    expect(mocks.getPrismaClientMock).toHaveBeenCalled()
    expect(mockTaskFindMany).toHaveBeenCalled()
    expect(result).toHaveLength(2)
    expect(result[0].id).toBe('task-1')
    expect(result[1].id).toBe('task-2')
  })

  it('ILIKE: searches by name OR description case-insensitively', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([])
    mockTaskFindMany.mockResolvedValue([])

    await searchTasks('user-1', 'deploy', 5)

    expect(mockTaskFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          OR: [
            { name: { contains: 'deploy', mode: 'insensitive' } },
            { description: { contains: 'deploy', mode: 'insensitive' } },
          ],
        }),
      })
    )
  })

  it('ILIKE: returns results scored from 1.0 descending by 0.01', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([])
    mockTaskFindMany.mockResolvedValue([
      { id: 'task-a' },
      { id: 'task-b' },
      { id: 'task-c' },
    ])

    const result = await searchTasks('user-1', 'test', 10)

    expect(result).toEqual([
      { id: 'task-a', score: 1.0 },
      { id: 'task-b', score: 0.99 },
      { id: 'task-c', score: 0.98 },
    ])
  })

  it('ILIKE: applies temporal filter', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([])
    mockTaskFindMany.mockResolvedValue([])

    const after = new Date('2026-01-01T00:00:00Z')
    const before = new Date('2026-02-01T00:00:00Z')

    await searchTasks('user-1', 'deploy', 5, { after, before })

    expect(mockTaskFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          lastSeenAt: { gte: after, lte: before },
        }),
      })
    )
  })

  it('ILIKE: handles empty query (no OR clause)', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([])
    mockTaskFindMany.mockResolvedValue([{ id: 'task-1' }])

    await searchTasks('user-1', '', 5)

    const call = mockTaskFindMany.mock.calls[0][0]
    expect(call.where.OR).toBeUndefined()
    expect(call.where.userId).toBe('user-1')
  })

  it('respects limit parameter', async () => {
    mocks.vectorSearchTasksMock.mockResolvedValue([])
    mockTaskFindMany.mockResolvedValue([])

    await searchTasks('user-1', 'deploy', 3)

    expect(mockTaskFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 3 })
    )
  })
})

describe('searchPlatforms', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getPrismaClientMock.mockResolvedValue(mockPrisma)
  })

  it('returns vector results when available', async () => {
    const vectorResults = [{ id: 'plat-1', score: 0.92 }]
    mocks.vectorSearchPlatformsMock.mockResolvedValue(vectorResults)

    const result = await searchPlatforms('user-1', 'github', 5)

    expect(result).toEqual(vectorResults)
    expect(mocks.vectorSearchPlatformsMock).toHaveBeenCalledWith('user-1', 'github', 5, undefined)
  })

  it('falls back to ILIKE when vector search returns empty', async () => {
    mocks.vectorSearchPlatformsMock.mockResolvedValue([])
    mockPlatformFindMany.mockResolvedValue([{ id: 'plat-1' }])

    const result = await searchPlatforms('user-1', 'github', 5)

    expect(mocks.getPrismaClientMock).toHaveBeenCalled()
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('plat-1')
  })

  it('ILIKE: searches by name OR knowledge', async () => {
    mocks.vectorSearchPlatformsMock.mockResolvedValue([])
    mockPlatformFindMany.mockResolvedValue([])

    await searchPlatforms('user-1', 'github', 5)

    expect(mockPlatformFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          OR: [
            { name: { contains: 'github', mode: 'insensitive' } },
            { knowledge: { contains: 'github', mode: 'insensitive' } },
          ],
        }),
      })
    )
  })

  it('ILIKE: returns scored results', async () => {
    mocks.vectorSearchPlatformsMock.mockResolvedValue([])
    mockPlatformFindMany.mockResolvedValue([
      { id: 'plat-1' },
      { id: 'plat-2' },
    ])

    const result = await searchPlatforms('user-1', 'code', 10)

    expect(result).toEqual([
      { id: 'plat-1', score: 1.0 },
      { id: 'plat-2', score: 0.99 },
    ])
  })

  it('ILIKE: applies temporal filter', async () => {
    mocks.vectorSearchPlatformsMock.mockResolvedValue([])
    mockPlatformFindMany.mockResolvedValue([])

    const after = new Date('2026-02-01T00:00:00Z')

    await searchPlatforms('user-1', 'github', 5, { after })

    expect(mockPlatformFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          lastSeenAt: { gte: after },
        }),
      })
    )
  })
})
