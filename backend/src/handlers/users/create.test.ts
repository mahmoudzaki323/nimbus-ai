import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const withDbMock = vi.fn()
  const createdMock = vi.fn((data: unknown) => ({
    statusCode: 201, headers: {},
    body: JSON.stringify({ data })
  }))
  const handleErrorMock = vi.fn((error: unknown) => ({
    statusCode: (error as { statusCode?: number }).statusCode || 500,
    headers: {},
    body: JSON.stringify({ error: { message: (error as Error).message } })
  }))

  return { withDbMock, createdMock, handleErrorMock }
})

vi.mock('../../lib/index.js', () => ({
  withAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  withDb: mocks.withDbMock,
  created: mocks.createdMock,
  handleError: mocks.handleErrorMock,
  ConflictError: class ConflictError extends Error {
    statusCode = 409
    constructor(msg: string) { super(msg) }
  },
}))

import { handler } from './create.js'

function createEvent(body: Record<string, unknown>): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer token' },
    auth: { userId: 'user-1', email: 'test@example.com', sub: 'user-1' },
  } as unknown as AuthenticatedEvent
}

const ctx = {} as never

describe('createUserHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a new user and returns 201', async () => {
    // First withDb call: findUnique returns null (no existing user)
    // Second withDb call: create returns user
    let callCount = 0
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) => {
      callCount++
      if (callCount === 1) {
        return op({ user: { findUnique: vi.fn().mockResolvedValue(null) } })
      }
      return op({
        user: {
          create: vi.fn().mockResolvedValue({
            id: 'new-user', email: 'new@example.com',
            createdAt: new Date('2026-02-08T10:00:00Z'),
            settings: {}, subscription: {},
          }),
        },
      })
    })

    const response = await handler(
      createEvent({ email: 'new@example.com', cognitoSub: 'cognito-123' }),
      ctx
    )
    expect(response.statusCode).toBe(201)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.email).toBe('new@example.com')
  })

  it('returns 409 when user already exists', async () => {
    mocks.withDbMock.mockImplementation(async (op: (prisma: unknown) => unknown) =>
      op({ user: { findUnique: vi.fn().mockResolvedValue({ id: 'existing' }) } })
    )

    const response = await handler(
      createEvent({ email: 'existing@example.com', cognitoSub: 'cognito-123' }),
      ctx
    )
    expect(response.statusCode).toBe(409)
  })

  it('returns 400 for missing email', async () => {
    const response = await handler(
      createEvent({ cognitoSub: 'cognito-123' }),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for invalid email format', async () => {
    const response = await handler(
      createEvent({ email: 'not-an-email', cognitoSub: 'cognito-123' }),
      ctx
    )
    expect(response.statusCode).toBe(400)
  })

  it('returns 400 for missing body', async () => {
    const response = await handler(
      { body: null, headers: {}, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(400)
  })
})
