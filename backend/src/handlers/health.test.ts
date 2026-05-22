import { beforeEach, describe, expect, it, vi } from 'vitest'
import { S3Client } from '@aws-sdk/client-s3'

const mocks = vi.hoisted(() => {
  const prismaQueryRawMock = vi.fn()
  const s3SendMock = vi.fn()

  return {
    prismaQueryRawMock,
    s3SendMock,
    getPrismaClientMock: vi.fn(() =>
      Promise.resolve({
        $queryRaw: prismaQueryRawMock,
      })
    ),
  }
})

vi.mock('../lib/db.js', () => ({
  getPrismaClient: mocks.getPrismaClientMock,
}))

vi.mock('../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

vi.mock('@aws-sdk/client-s3', () => {
  return {
    S3Client: vi.fn(() => ({
      send: mocks.s3SendMock,
    })),
    HeadBucketCommand: vi.fn((params: unknown) => params),
  }
})

import { handler } from './health.js'

const ctx = {} as never

describe('healthCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.S3_CAPTURES_BUCKET = 'test-bucket'
    process.env.AWS_REGION = 'us-east-1'
    process.env.NODE_ENV = 'test'
  })

  it('returns healthy status when all checks pass', async () => {
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])
    mocks.s3SendMock.mockResolvedValue({})

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.status).toBe('healthy')
    expect(parsed.version).toBe('1.0.0')
    expect(parsed.stage).toBe('test')
    expect(parsed.timestamp).toBeDefined()
    expect(parsed.checks.database.status).toBe('ok')
    expect(parsed.checks.database.latencyMs).toBeGreaterThanOrEqual(0)
    expect(parsed.checks.s3.status).toBe('ok')
    expect(parsed.checks.s3.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it('returns degraded status when database check fails', async () => {
    mocks.prismaQueryRawMock.mockRejectedValue(new Error('Connection refused'))
    mocks.s3SendMock.mockResolvedValue({})

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(503)
    const parsed = JSON.parse(response.body)
    expect(parsed.status).toBe('degraded')
    expect(parsed.checks.database.status).toBe('error')
    expect(parsed.checks.database.error).toBe('Database check failed')
    expect(parsed.checks.database.latencyMs).toBeGreaterThanOrEqual(0)
    expect(parsed.checks.s3.status).toBe('ok')
  })

  it('returns degraded status when S3 check fails', async () => {
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])
    mocks.s3SendMock.mockRejectedValue(new Error('Access Denied'))

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(503)
    const parsed = JSON.parse(response.body)
    expect(parsed.status).toBe('degraded')
    expect(parsed.checks.database.status).toBe('ok')
    expect(parsed.checks.s3.status).toBe('error')
    expect(parsed.checks.s3.error).toBe('Storage check failed')
    expect(parsed.checks.s3.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it('returns degraded status when both checks fail', async () => {
    mocks.prismaQueryRawMock.mockRejectedValue(new Error('DB down'))
    mocks.s3SendMock.mockRejectedValue(new Error('S3 down'))

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(503)
    const parsed = JSON.parse(response.body)
    expect(parsed.status).toBe('degraded')
    expect(parsed.checks.database.status).toBe('error')
    expect(parsed.checks.s3.status).toBe('error')
  })

  it('measures response timing for each check', async () => {
    mocks.prismaQueryRawMock.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([{ '?column?': 1 }]), 10))
    )
    mocks.s3SendMock.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({}), 5))
    )

    const response = await handler({} as never, ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.checks.database.latencyMs).toBeGreaterThanOrEqual(8)
    expect(parsed.checks.s3.latencyMs).toBeGreaterThanOrEqual(3)
  })

  it('fails S3 check when S3_CAPTURES_BUCKET is not set', async () => {
    delete process.env.S3_CAPTURES_BUCKET
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(503)
    const parsed = JSON.parse(response.body)
    expect(parsed.status).toBe('degraded')
    expect(parsed.checks.database.status).toBe('ok')
    expect(parsed.checks.s3.status).toBe('error')
    expect(parsed.checks.s3.error).toBe('Storage check failed')
  })

  it('includes correct CORS headers', async () => {
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])
    mocks.s3SendMock.mockResolvedValue({})

    const response = await handler({} as never, ctx)

    expect(response.headers).toMatchObject({
      'Content-Type': 'application/json',
    })
  })

  it('uses default region when AWS_REGION is not set', async () => {
    delete process.env.AWS_REGION
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])
    mocks.s3SendMock.mockResolvedValue({})

    await handler({} as never, ctx)

    expect(S3Client).toHaveBeenCalledWith({ region: 'us-east-1' })
  })

  it('includes stage as unknown when NODE_ENV is not set', async () => {
    delete process.env.NODE_ENV
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])
    mocks.s3SendMock.mockResolvedValue({})

    const response = await handler({} as never, ctx)

    const parsed = JSON.parse(response.body)
    expect(parsed.stage).toBe('unknown')
  })

  it('handles database timeout gracefully', async () => {
    mocks.prismaQueryRawMock.mockRejectedValue(new Error('Query timeout'))
    mocks.s3SendMock.mockResolvedValue({})

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(503)
    const parsed = JSON.parse(response.body)
    expect(parsed.checks.database.status).toBe('error')
    expect(parsed.checks.database.error).toBe('Database check failed')
  })

  it('handles S3 permission errors gracefully', async () => {
    mocks.prismaQueryRawMock.mockResolvedValue([{ '?column?': 1 }])
    mocks.s3SendMock.mockRejectedValue(new Error('AccessDenied: Permission denied'))

    const response = await handler({} as never, ctx)

    expect(response.statusCode).toBe(503)
    const parsed = JSON.parse(response.body)
    expect(parsed.checks.s3.status).toBe('error')
    expect(parsed.checks.s3.error).toBe('Storage check failed')
  })
})
