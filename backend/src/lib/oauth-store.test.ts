import { beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'crypto'

vi.hoisted(() => {
  process.env.RATE_LIMIT_TABLE = 'test-table'
})

const mocks = vi.hoisted(() => ({
  sendMock: vi.fn(),
}))

vi.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: vi.fn(() => ({})),
}))

vi.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: {
    from: vi.fn(() => ({ send: mocks.sendMock })),
  },
  GetCommand: vi.fn((input: unknown) => ({ _type: 'Get', ...input as object })),
  PutCommand: vi.fn((input: unknown) => ({ _type: 'Put', ...input as object })),
  DeleteCommand: vi.fn((input: unknown) => ({ _type: 'Delete', ...input as object })),
}))

vi.mock('./logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

import {
  registerClient,
  getClient,
  verifyClientSecret,
  storeAuthorizationCode,
  consumeAuthorizationCode,
  storeRefreshToken,
  consumeRefreshToken,
  verifyPKCE,
} from './oauth-store.js'

describe('registerClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.RATE_LIMIT_TABLE = 'test-table'
  })

  it('generates clientId as UUID and clientSecret with ncs_ prefix', async () => {
    mocks.sendMock.mockResolvedValue({})

    const result = await registerClient({})

    expect(result.clientId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    )
    expect(result.clientSecret).toMatch(/^ncs_/)
  })

  it('stores client in DynamoDB with pk pattern oauth:client:{id}', async () => {
    mocks.sendMock.mockResolvedValue({})

    const result = await registerClient({})

    expect(mocks.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        TableName: 'test-table',
        Item: expect.objectContaining({
          pk: `oauth:client:${result.clientId}`,
        }),
      })
    )
  })

  it('uses default clientName when not provided', async () => {
    mocks.sendMock.mockResolvedValue({})

    const result = await registerClient({})

    expect(result.client.clientName).toBe('MCP Client')
  })

  it('passes through custom clientName and redirectUris', async () => {
    mocks.sendMock.mockResolvedValue({})

    const result = await registerClient({
      clientName: 'My App',
      redirectUris: ['http://localhost:3000/callback'],
    })

    expect(result.client.clientName).toBe('My App')
    expect(result.client.redirectUris).toEqual(['http://localhost:3000/callback'])
  })

  it('returns clientId, plaintext clientSecret, and client object', async () => {
    mocks.sendMock.mockResolvedValue({})

    const result = await registerClient({ clientName: 'Test' })

    expect(result).toHaveProperty('clientId')
    expect(result).toHaveProperty('clientSecret')
    expect(result).toHaveProperty('client')
    expect(result.client.clientId).toBe(result.clientId)
    expect(result.client.clientSecretHash).toBe(sha256(result.clientSecret))
  })
})

describe('getClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns OAuthClient when item exists', async () => {
    const client = {
      clientId: 'client-1',
      clientSecretHash: 'hash',
      clientName: 'Test',
      redirectUris: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    mocks.sendMock.mockResolvedValue({ Item: client })

    const result = await getClient('client-1')

    expect(result).toEqual(client)
  })

  it('returns null when item does not exist', async () => {
    mocks.sendMock.mockResolvedValue({ Item: undefined })

    const result = await getClient('nonexistent')

    expect(result).toBeNull()
  })
})

describe('verifyClientSecret', () => {
  it('returns true when secret matches stored hash', () => {
    const secret = 'ncs_abc123'
    const client = {
      clientId: 'c1',
      clientSecretHash: sha256(secret),
      clientName: 'Test',
      redirectUris: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    expect(verifyClientSecret(client, secret)).toBe(true)
  })

  it('returns false when secret does not match', () => {
    const client = {
      clientId: 'c1',
      clientSecretHash: sha256('correct-secret'),
      clientName: 'Test',
      redirectUris: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    expect(verifyClientSecret(client, 'wrong-secret')).toBe(false)
  })
})

describe('storeAuthorizationCode', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const codeInput = {
    userId: 'user-1',
    email: 'user@test.com',
    clientId: 'client-1',
    redirectUri: 'http://localhost:3000/callback',
    codeChallenge: 'challenge-value',
    codeChallengeMethod: 'S256',
    scope: 'openid',
  }

  it('generates random code and stores SHA-256 hash with 5-min TTL', async () => {
    mocks.sendMock.mockResolvedValue({})
    const now = Math.floor(Date.now() / 1000)

    const code = await storeAuthorizationCode(codeInput)

    expect(code).toBeTruthy()
    expect(typeof code).toBe('string')
    expect(mocks.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        Item: expect.objectContaining({
          pk: `oauth:code:${sha256(code)}`,
          codeHash: sha256(code),
          ttl: expect.any(Number),
        }),
      })
    )
    const putCall = mocks.sendMock.mock.calls[0][0]
    const ttl = putCall.Item.ttl
    expect(ttl).toBeGreaterThanOrEqual(now + 5 * 60 - 2)
    expect(ttl).toBeLessThanOrEqual(now + 5 * 60 + 2)
  })

  it('returns the plaintext code', async () => {
    mocks.sendMock.mockResolvedValue({})

    const code = await storeAuthorizationCode(codeInput)

    // Code should be a hex string (randomHex(32) = 64 hex chars)
    expect(code).toMatch(/^[0-9a-f]{64}$/)
  })

  it('includes all input fields in stored record', async () => {
    mocks.sendMock.mockResolvedValue({})

    await storeAuthorizationCode(codeInput)

    expect(mocks.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        Item: expect.objectContaining({
          userId: 'user-1',
          email: 'user@test.com',
          clientId: 'client-1',
          redirectUri: 'http://localhost:3000/callback',
          codeChallenge: 'challenge-value',
          codeChallengeMethod: 'S256',
          scope: 'openid',
        }),
      })
    )
  })
})

describe('consumeAuthorizationCode', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deletes and returns code record on first consume', async () => {
    const record = {
      codeHash: 'hash',
      userId: 'user-1',
      email: 'user@test.com',
      clientId: 'client-1',
      redirectUri: 'http://localhost:3000/callback',
      codeChallenge: 'challenge',
      codeChallengeMethod: 'S256',
      scope: 'openid',
      createdAt: '2026-01-01T00:00:00.000Z',
      ttl: Math.floor(Date.now() / 1000) + 300, // 5 min in future
    }
    mocks.sendMock.mockResolvedValue({ Attributes: record })

    const result = await consumeAuthorizationCode('some-code')

    expect(result).toEqual(record)
    expect(mocks.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        Key: { pk: `oauth:code:${sha256('some-code')}` },
        ConditionExpression: 'attribute_exists(pk)',
        ReturnValues: 'ALL_OLD',
      })
    )
  })

  it('returns null on ConditionalCheckFailedException (already consumed)', async () => {
    const error = new Error('ConditionalCheckFailedException')
    error.name = 'ConditionalCheckFailedException'
    mocks.sendMock.mockRejectedValue(error)

    const result = await consumeAuthorizationCode('consumed-code')

    expect(result).toBeNull()
  })

  it('returns null when code has expired (TTL in past)', async () => {
    const record = {
      codeHash: 'hash',
      userId: 'user-1',
      email: 'user@test.com',
      clientId: 'client-1',
      redirectUri: 'http://localhost:3000/callback',
      codeChallenge: 'challenge',
      codeChallengeMethod: 'S256',
      scope: 'openid',
      createdAt: '2026-01-01T00:00:00.000Z',
      ttl: Math.floor(Date.now() / 1000) - 100, // Expired
    }
    mocks.sendMock.mockResolvedValue({ Attributes: record })

    const result = await consumeAuthorizationCode('expired-code')

    expect(result).toBeNull()
  })

  it('propagates non-ConditionalCheckFailed errors', async () => {
    const error = new Error('InternalServerError')
    error.name = 'InternalServerError'
    mocks.sendMock.mockRejectedValue(error)

    await expect(consumeAuthorizationCode('some-code')).rejects.toThrow('InternalServerError')
  })
})

describe('storeRefreshToken', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const tokenInput = {
    userId: 'user-1',
    email: 'user@test.com',
    clientId: 'client-1',
    scope: 'openid',
  }

  it('generates token with nrt_ prefix and stores SHA-256 hash', async () => {
    mocks.sendMock.mockResolvedValue({})

    const token = await storeRefreshToken(tokenInput)

    expect(token).toMatch(/^nrt_/)
    expect(mocks.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        Item: expect.objectContaining({
          pk: `oauth:refresh:${sha256(token)}`,
          tokenHash: sha256(token),
        }),
      })
    )
  })

  it('sets TTL to 30 days', async () => {
    mocks.sendMock.mockResolvedValue({})
    const now = Math.floor(Date.now() / 1000)

    await storeRefreshToken(tokenInput)

    const putCall = mocks.sendMock.mock.calls[0][0]
    const ttl = putCall.Item.ttl
    const thirtyDays = 30 * 24 * 60 * 60
    expect(ttl).toBeGreaterThanOrEqual(now + thirtyDays - 2)
    expect(ttl).toBeLessThanOrEqual(now + thirtyDays + 2)
  })
})

describe('consumeRefreshToken', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deletes and returns token record on first consume', async () => {
    const record = {
      tokenHash: 'hash',
      userId: 'user-1',
      email: 'user@test.com',
      clientId: 'client-1',
      scope: 'openid',
      createdAt: '2026-01-01T00:00:00.000Z',
      ttl: Math.floor(Date.now() / 1000) + 86400, // 1 day in future
    }
    mocks.sendMock.mockResolvedValue({ Attributes: record })

    const result = await consumeRefreshToken('nrt_sometoken')

    expect(result).toEqual(record)
    expect(mocks.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        Key: { pk: `oauth:refresh:${sha256('nrt_sometoken')}` },
        ConditionExpression: 'attribute_exists(pk)',
        ReturnValues: 'ALL_OLD',
      })
    )
  })

  it('returns null on ConditionalCheckFailedException', async () => {
    const error = new Error('ConditionalCheckFailedException')
    error.name = 'ConditionalCheckFailedException'
    mocks.sendMock.mockRejectedValue(error)

    const result = await consumeRefreshToken('nrt_consumed')

    expect(result).toBeNull()
  })

  it('returns null when token has expired', async () => {
    const record = {
      tokenHash: 'hash',
      userId: 'user-1',
      email: 'user@test.com',
      clientId: 'client-1',
      scope: 'openid',
      createdAt: '2026-01-01T00:00:00.000Z',
      ttl: Math.floor(Date.now() / 1000) - 100, // Expired
    }
    mocks.sendMock.mockResolvedValue({ Attributes: record })

    const result = await consumeRefreshToken('nrt_expired')

    expect(result).toBeNull()
  })
})

describe('verifyPKCE', () => {
  it('returns true for valid S256 code_verifier matching code_challenge', () => {
    const codeVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url')

    expect(verifyPKCE(codeVerifier, codeChallenge, 'S256')).toBe(true)
  })

  it('returns false when verifier does not match challenge', () => {
    const codeChallenge = crypto
      .createHash('sha256')
      .update('correct-verifier')
      .digest('base64url')

    expect(verifyPKCE('wrong-verifier', codeChallenge, 'S256')).toBe(false)
  })

  it('returns false when method is not S256', () => {
    const codeVerifier = 'test-verifier'
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url')

    expect(verifyPKCE(codeVerifier, codeChallenge, 'plain')).toBe(false)
  })
})
