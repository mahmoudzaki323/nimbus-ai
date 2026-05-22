import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const signMock = vi.fn().mockResolvedValue('signed-jwt-token')
  const signJwtInstance = {
    setProtectedHeader: vi.fn().mockReturnThis(),
    setSubject: vi.fn().mockReturnThis(),
    setIssuedAt: vi.fn().mockReturnThis(),
    setExpirationTime: vi.fn().mockReturnThis(),
    setIssuer: vi.fn().mockReturnThis(),
    sign: signMock,
  }
  const SignJWTMock = vi.fn(() => signJwtInstance)
  const jwtVerifyMock = vi.fn()
  const ssmSendMock = vi.fn()

  return { SignJWTMock, signJwtInstance, signMock, jwtVerifyMock, ssmSendMock }
})

vi.mock('jose', () => ({
  SignJWT: mocks.SignJWTMock,
  jwtVerify: mocks.jwtVerifyMock,
}))

vi.mock('@aws-sdk/client-ssm', () => ({
  SSMClient: vi.fn(() => ({ send: mocks.ssmSendMock })),
  GetParameterCommand: vi.fn((input: unknown) => input),
}))

vi.mock('./logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

describe('signMcpAccessToken', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    process.env.MCP_JWT_SECRET_SSM_PATH = '/test/jwt-secret'
    mocks.ssmSendMock.mockResolvedValue({
      Parameter: { Value: 'test-secret-value' },
    })
    mocks.signMock.mockResolvedValue('signed-jwt-token')
  })

  it('calls SSM to get secret and returns signed JWT', async () => {
    const { signMcpAccessToken } = await import('./mcp-jwt.js')

    const result = await signMcpAccessToken('user-123', 'user@test.com')

    expect(mocks.ssmSendMock).toHaveBeenCalledWith(
      expect.objectContaining({ Name: '/test/jwt-secret', WithDecryption: true })
    )
    expect(result).toBe('signed-jwt-token')
  })

  it('sets correct JWT claims: sub=userId, email, HS256, issuer=nimbus-mcp', async () => {
    const { signMcpAccessToken } = await import('./mcp-jwt.js')

    await signMcpAccessToken('user-123', 'user@test.com')

    expect(mocks.SignJWTMock).toHaveBeenCalledWith({ email: 'user@test.com' })
    expect(mocks.signJwtInstance.setProtectedHeader).toHaveBeenCalledWith({ alg: 'HS256' })
    expect(mocks.signJwtInstance.setSubject).toHaveBeenCalledWith('user-123')
    expect(mocks.signJwtInstance.setIssuedAt).toHaveBeenCalled()
    expect(mocks.signJwtInstance.setExpirationTime).toHaveBeenCalledWith('1h')
    expect(mocks.signJwtInstance.setIssuer).toHaveBeenCalledWith('nimbus-mcp')
  })

  it('includes apiKeyName claim when provided', async () => {
    const { signMcpAccessToken } = await import('./mcp-jwt.js')

    await signMcpAccessToken('user-123', 'user@test.com', 'claude-desktop')

    expect(mocks.SignJWTMock).toHaveBeenCalledWith({
      email: 'user@test.com',
      apiKeyName: 'claude-desktop',
    })
  })

  it('throws when MCP_JWT_SECRET_SSM_PATH env var is not set', async () => {
    delete process.env.MCP_JWT_SECRET_SSM_PATH
    const { signMcpAccessToken } = await import('./mcp-jwt.js')

    await expect(signMcpAccessToken('user-123', 'user@test.com')).rejects.toThrow(
      'MCP_JWT_SECRET_SSM_PATH environment variable is required'
    )
  })

  it('throws when SSM parameter value is empty', async () => {
    mocks.ssmSendMock.mockResolvedValue({ Parameter: { Value: undefined } })
    const { signMcpAccessToken } = await import('./mcp-jwt.js')

    await expect(signMcpAccessToken('user-123', 'user@test.com')).rejects.toThrow(
      'SSM parameter /test/jwt-secret not found or empty'
    )
  })
})

describe('verifyMcpAccessToken', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    process.env.MCP_JWT_SECRET_SSM_PATH = '/test/jwt-secret'
    mocks.ssmSendMock.mockResolvedValue({
      Parameter: { Value: 'test-secret-value' },
    })
    mocks.jwtVerifyMock.mockResolvedValue({
      payload: { sub: 'user-123', email: 'user@test.com' },
    })
  })

  it('returns { userId, email } from valid Bearer token', async () => {
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    const result = await verifyMcpAccessToken('Bearer valid-token')

    expect(result).toEqual({ userId: 'user-123', email: 'user@test.com', apiKeyName: undefined })
    expect(mocks.jwtVerifyMock).toHaveBeenCalledWith(
      'valid-token',
      expect.any(Uint8Array),
      { issuer: 'nimbus-mcp' }
    )
  })

  it('throws on undefined Authorization header', async () => {
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    await expect(verifyMcpAccessToken(undefined)).rejects.toThrow(
      'Missing or invalid Authorization header'
    )
  })

  it('throws on Authorization header without Bearer prefix', async () => {
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    await expect(verifyMcpAccessToken('Basic some-token')).rejects.toThrow(
      'Missing or invalid Authorization header'
    )
  })

  it('throws when token payload has no subject', async () => {
    mocks.jwtVerifyMock.mockResolvedValue({
      payload: { email: 'user@test.com' },
    })
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    await expect(verifyMcpAccessToken('Bearer valid-token')).rejects.toThrow(
      'Invalid token: missing subject'
    )
  })

  it('returns empty string for email when token has no email claim', async () => {
    mocks.jwtVerifyMock.mockResolvedValue({
      payload: { sub: 'user-123' },
    })
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    const result = await verifyMcpAccessToken('Bearer valid-token')

    expect(result).toEqual({ userId: 'user-123', email: '', apiKeyName: undefined })
  })

  it('returns apiKeyName when present in token payload', async () => {
    mocks.jwtVerifyMock.mockResolvedValue({
      payload: { sub: 'user-123', email: 'user@test.com', apiKeyName: 'claude-desktop' },
    })
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    const result = await verifyMcpAccessToken('Bearer valid-token')

    expect(result).toEqual({
      userId: 'user-123',
      email: 'user@test.com',
      apiKeyName: 'claude-desktop',
    })
  })

  it('propagates jose verification errors', async () => {
    mocks.jwtVerifyMock.mockRejectedValue(new Error('JWTExpired: token expired'))
    const { verifyMcpAccessToken } = await import('./mcp-jwt.js')

    await expect(verifyMcpAccessToken('Bearer expired-token')).rejects.toThrow(
      'JWTExpired: token expired'
    )
  })
})
