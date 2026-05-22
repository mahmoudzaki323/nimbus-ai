import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'

const mocks = vi.hoisted(() => {
  const getClientMock = vi.fn()
  const verifyClientSecretMock = vi.fn()
  const consumeAuthorizationCodeMock = vi.fn()
  const verifyPKCEMock = vi.fn()
  const storeRefreshTokenMock = vi.fn()
  const consumeRefreshTokenMock = vi.fn()
  const signMcpAccessTokenMock = vi.fn()

  return {
    CORS_HEADERS: { 'Access-Control-Allow-Origin': '*' },
    getClientMock,
    verifyClientSecretMock,
    consumeAuthorizationCodeMock,
    verifyPKCEMock,
    storeRefreshTokenMock,
    consumeRefreshTokenMock,
    signMcpAccessTokenMock,
  }
})

vi.mock('../../lib/response.js', () => ({
  CORS_HEADERS: mocks.CORS_HEADERS,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
}))

vi.mock('../../lib/mcp-jwt.js', () => ({
  signMcpAccessToken: mocks.signMcpAccessTokenMock,
}))

vi.mock('../../lib/oauth-store.js', () => ({
  getClient: mocks.getClientMock,
  verifyClientSecret: mocks.verifyClientSecretMock,
  consumeAuthorizationCode: mocks.consumeAuthorizationCodeMock,
  verifyPKCE: mocks.verifyPKCEMock,
  storeRefreshToken: mocks.storeRefreshTokenMock,
  consumeRefreshToken: mocks.consumeRefreshTokenMock,
}))

import { handler } from './token.js'

function createEvent(overrides: Partial<APIGatewayProxyEvent> = {}): APIGatewayProxyEvent {
  return {
    httpMethod: 'POST',
    path: '/oauth/token',
    queryStringParameters: null,
    headers: {},
    body: null,
    ...overrides,
  } as unknown as APIGatewayProxyEvent
}

function urlEncode(params: Record<string, string>): string {
  return new URLSearchParams(params).toString()
}

const ctx = { awsRequestId: 'req-1' } as never

const validAuthCode = {
  userId: 'user-1',
  email: 'test@test.com',
  apiKeyName: 'claude-desktop',
  clientId: 'client-1',
  redirectUri: 'http://localhost/callback',
  codeChallenge: 'challenge',
  codeChallengeMethod: 'S256',
  scope: 'mcp',
}

const validClient = {
  clientId: 'client-1',
  clientSecretHash: 'hash',
  clientName: 'Test',
  redirectUris: ['http://localhost/callback'],
  createdAt: '2026-01-01',
}

describe('token handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.signMcpAccessTokenMock.mockResolvedValue('mock-access-token')
    mocks.storeRefreshTokenMock.mockResolvedValue('mock-refresh-token')
  })

  it('returns 200 for OPTIONS', async () => {
    const response = await handler(createEvent({ httpMethod: 'OPTIONS' }), ctx)
    expect(response.statusCode).toBe(200)
    expect(response.headers).toEqual(expect.objectContaining(mocks.CORS_HEADERS))
    expect(response.body).toBe('')
  })

  it('returns 405 for GET requests', async () => {
    const response = await handler(createEvent({ httpMethod: 'GET' }), ctx)
    expect(response.statusCode).toBe(405)
    const body = JSON.parse(response.body)
    expect(body.error).toBe('invalid_request')
  })

  it('returns 400 when grant_type is missing', async () => {
    const response = await handler(
      createEvent({ body: urlEncode({ client_id: 'c1' }) }),
      ctx,
    )
    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error).toBe('invalid_request')
    expect(body.error_description).toContain('grant_type')
  })

  it('returns 400 for unsupported grant_type', async () => {
    const response = await handler(
      createEvent({ body: urlEncode({ grant_type: 'client_credentials' }) }),
      ctx,
    )
    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error).toBe('unsupported_grant_type')
  })

  describe('client validation', () => {
    it('returns 401 when client_id not found', async () => {
      mocks.getClientMock.mockResolvedValue(null)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'unknown',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(401)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_client')
    })

    it('returns 401 when client_secret is invalid', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.verifyClientSecretMock.mockReturnValue(false)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            client_secret: 'wrong-secret',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(401)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_client')
    })

    it('skips secret verification when no client_secret provided', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)
      mocks.verifyPKCEMock.mockReturnValue(true)

      await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(mocks.verifyClientSecretMock).not.toHaveBeenCalled()
    })
  })

  describe('authorization_code grant', () => {
    it('returns tokens on valid code + PKCE verifier', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)
      mocks.verifyPKCEMock.mockReturnValue(true)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'valid-code',
            code_verifier: 'valid-verifier',
            redirect_uri: 'http://localhost/callback',
          }),
        }),
        ctx,
      )

      expect(response.statusCode).toBe(200)
      const body = JSON.parse(response.body)
      expect(body.access_token).toBe('mock-access-token')
      expect(body.refresh_token).toBe('mock-refresh-token')
      expect(body.token_type).toBe('Bearer')
      expect(mocks.signMcpAccessTokenMock).toHaveBeenCalledWith(
        'user-1',
        'test@test.com',
        'claude-desktop'
      )
      expect(mocks.storeRefreshTokenMock).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKeyName: 'claude-desktop',
        })
      )
    })

    it('returns 400 when code is missing', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_request')
      expect(body.error_description).toContain('code')
    })

    it('returns 400 when code is invalid or expired', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(null)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'expired-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
    })

    it('returns 400 on client_id mismatch', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue({
        ...validAuthCode,
        clientId: 'different-client',
      })

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
      expect(body.error_description).toContain('client_id mismatch')
    })

    it('returns 400 on redirect_uri mismatch', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'verifier',
            redirect_uri: 'http://evil.com/callback',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
      expect(body.error_description).toContain('redirect_uri mismatch')
    })

    it('returns 400 when code_verifier is missing', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_request')
      expect(body.error_description).toContain('code_verifier')
    })

    it('returns 400 when code was issued without PKCE', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue({
        ...validAuthCode,
        codeChallenge: '',
      })

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
      expect(body.error_description).toContain('without PKCE')
    })

    it('returns 400 when PKCE verification fails', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)
      mocks.verifyPKCEMock.mockReturnValue(false)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'bad-verifier',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
      expect(body.error_description).toContain('PKCE verification failed')
    })

    it('returns access_token, refresh_token, expires_in=3600', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)
      mocks.verifyPKCEMock.mockReturnValue(true)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )

      expect(response.statusCode).toBe(200)
      const body = JSON.parse(response.body)
      expect(body.access_token).toBe('mock-access-token')
      expect(body.refresh_token).toBe('mock-refresh-token')
      expect(body.expires_in).toBe(3600)
      expect(body.token_type).toBe('Bearer')
      expect(body.scope).toBe('mcp')
    })

    it('sets Cache-Control: no-store', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeAuthorizationCodeMock.mockResolvedValue(validAuthCode)
      mocks.verifyPKCEMock.mockReturnValue(true)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            code: 'test-code',
            code_verifier: 'verifier',
          }),
        }),
        ctx,
      )

      expect(response.headers!['Cache-Control']).toBe('no-store')
    })
  })

  describe('refresh_token grant', () => {
    it('returns new tokens on valid refresh token', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeRefreshTokenMock.mockResolvedValue({
        userId: 'user-1',
        email: 'test@test.com',
        clientId: 'client-1',
        scope: 'mcp',
      })

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'refresh_token',
            client_id: 'client-1',
            refresh_token: 'nrt_valid_token',
          }),
        }),
        ctx,
      )

      expect(response.statusCode).toBe(200)
      const body = JSON.parse(response.body)
      expect(body.access_token).toBe('mock-access-token')
      expect(body.refresh_token).toBe('mock-refresh-token')
      expect(body.expires_in).toBe(3600)
    })

    it('returns 400 when refresh_token is missing', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'refresh_token',
            client_id: 'client-1',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_request')
      expect(body.error_description).toContain('refresh_token')
    })

    it('returns 400 when refresh token is invalid/expired', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeRefreshTokenMock.mockResolvedValue(null)

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'refresh_token',
            client_id: 'client-1',
            refresh_token: 'nrt_expired',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
    })

    it('returns 400 on client_id mismatch', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.consumeRefreshTokenMock.mockResolvedValue({
        userId: 'user-1',
        email: 'test@test.com',
        clientId: 'different-client',
        scope: 'mcp',
      })

      const response = await handler(
        createEvent({
          body: urlEncode({
            grant_type: 'refresh_token',
            client_id: 'client-1',
            refresh_token: 'nrt_valid',
          }),
        }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.body)
      expect(body.error).toBe('invalid_grant')
      expect(body.error_description).toContain('client_id mismatch')
    })
  })
})
