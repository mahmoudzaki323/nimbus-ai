import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'

const mocks = vi.hoisted(() => {
  const getClientMock = vi.fn()
  const storeAuthorizationCodeMock = vi.fn()
  const verifyApiKeyMock = vi.fn()

  return {
    CORS_HEADERS: { 'Access-Control-Allow-Origin': '*' },
    getClientMock,
    storeAuthorizationCodeMock,
    verifyApiKeyMock,
  }
})

vi.mock('../../lib/response.js', () => ({
  CORS_HEADERS: mocks.CORS_HEADERS,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
}))

vi.mock('../../lib/auth.js', () => ({
  verifyApiKey: mocks.verifyApiKeyMock,
}))

vi.mock('../../lib/oauth-store.js', () => ({
  getClient: mocks.getClientMock,
  storeAuthorizationCode: mocks.storeAuthorizationCodeMock,
}))

import { handler } from './authorize.js'

const validClient = {
  clientId: 'c1',
  clientSecretHash: 'h',
  clientName: 'Test',
  redirectUris: ['http://localhost/cb'],
  createdAt: '2026-01-01',
}

function createGetEvent(
  queryParams: Record<string, string> = {},
): APIGatewayProxyEvent {
  return {
    httpMethod: 'GET',
    path: '/oauth/authorize',
    queryStringParameters: {
      client_id: 'c1',
      redirect_uri: 'http://localhost/cb',
      code_challenge: 'ch',
      code_challenge_method: 'S256',
      state: 'st',
      ...queryParams,
    },
    headers: {},
    body: null,
  } as unknown as APIGatewayProxyEvent
}

function createPostEvent(
  formParams: Record<string, string> = {},
): APIGatewayProxyEvent {
  const defaults: Record<string, string> = {
    api_key: 'nimbus_test',
    client_id: 'c1',
    redirect_uri: 'http://localhost/cb',
    code_challenge: 'ch',
    code_challenge_method: 'S256',
    state: 'st',
    scope: 'mcp',
  }
  const merged = { ...defaults, ...formParams }
  return {
    httpMethod: 'POST',
    path: '/oauth/authorize',
    queryStringParameters: null,
    headers: {},
    body: new URLSearchParams(merged).toString(),
  } as unknown as APIGatewayProxyEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('authorize handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 for OPTIONS', async () => {
    const event = {
      httpMethod: 'OPTIONS',
      path: '/oauth/authorize',
      queryStringParameters: null,
      headers: {},
      body: null,
    } as unknown as APIGatewayProxyEvent

    const response = await handler(event, ctx)
    expect(response.statusCode).toBe(200)
    expect(response.headers).toEqual(expect.objectContaining(mocks.CORS_HEADERS))
    expect(response.body).toBe('')
  })

  it('returns 405 for unsupported methods', async () => {
    const event = {
      httpMethod: 'DELETE',
      path: '/oauth/authorize',
      queryStringParameters: null,
      headers: {},
      body: null,
    } as unknown as APIGatewayProxyEvent

    const response = await handler(event, ctx)
    expect(response.statusCode).toBe(405)
    const body = JSON.parse(response.body)
    expect(body.error).toBe('method_not_allowed')
  })

  describe('GET: render auth page', () => {
    it('returns 400 when client_id is missing', async () => {
      const response = await handler(
        createGetEvent({ client_id: '' }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Missing client_id or redirect_uri')
    })

    it('returns 400 when redirect_uri is missing', async () => {
      const response = await handler(
        createGetEvent({ redirect_uri: '' }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Missing client_id or redirect_uri')
    })

    it('returns 400 when client not found', async () => {
      mocks.getClientMock.mockResolvedValue(null)

      const response = await handler(createGetEvent(), ctx)
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Invalid Client')
    })

    it('returns 400 when redirect_uri not registered for client', async () => {
      mocks.getClientMock.mockResolvedValue({
        ...validClient,
        redirectUris: ['http://other.com/cb'],
      })

      const response = await handler(createGetEvent(), ctx)
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Invalid Redirect URI')
    })

    it('returns 400 when code_challenge is missing', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)

      const response = await handler(
        createGetEvent({ code_challenge: '' }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Missing code_challenge')
    })

    it('returns 400 when code_challenge_method is not S256', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)

      const response = await handler(
        createGetEvent({ code_challenge_method: 'plain' }),
        ctx,
      )
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Unsupported code_challenge_method')
    })

    it('renders HTML auth page with 200 for valid params', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)

      const response = await handler(createGetEvent(), ctx)
      expect(response.statusCode).toBe(200)
      expect(response.headers!['Content-Type']).toBe('text/html')
      expect(response.body).toContain('Nimbus')
      expect(response.body).toContain('api_key')
      expect(response.body).toContain('Authorize')
    })
  })

  describe('POST: validate API key + issue code', () => {
    it('returns 400 when client_id or redirect_uri missing', async () => {
      const event = {
        httpMethod: 'POST',
        path: '/oauth/authorize',
        queryStringParameters: null,
        headers: {},
        body: new URLSearchParams({ api_key: 'nimbus_test' }).toString(),
      } as unknown as APIGatewayProxyEvent

      const response = await handler(event, ctx)
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Missing required parameters')
    })

    it('re-renders with error when code_challenge missing', async () => {
      const response = await handler(
        createPostEvent({ code_challenge: '' }),
        ctx,
      )
      expect(response.statusCode).toBe(200)
      expect(response.headers!['Content-Type']).toBe('text/html')
      expect(response.body).toContain('Missing code_challenge')
    })

    it('re-renders with error when code_challenge_method not S256', async () => {
      const response = await handler(
        createPostEvent({ code_challenge_method: 'plain' }),
        ctx,
      )
      expect(response.statusCode).toBe(200)
      expect(response.headers!['Content-Type']).toBe('text/html')
      expect(response.body).toContain('Unsupported code_challenge_method')
    })

    it('returns 400 when client not found', async () => {
      mocks.getClientMock.mockResolvedValue(null)

      const response = await handler(createPostEvent(), ctx)
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Invalid Client')
    })

    it('returns 400 when redirect_uri not registered', async () => {
      mocks.getClientMock.mockResolvedValue({
        ...validClient,
        redirectUris: ['http://other.com/cb'],
      })

      const response = await handler(createPostEvent(), ctx)
      expect(response.statusCode).toBe(400)
      expect(response.body).toContain('Invalid Redirect URI')
    })

    it('re-renders with error when API key is invalid', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.verifyApiKeyMock.mockRejectedValue(new Error('Invalid API key'))

      const response = await handler(createPostEvent(), ctx)
      expect(response.statusCode).toBe(200)
      expect(response.headers!['Content-Type']).toBe('text/html')
      expect(response.body).toContain('Invalid API key')
    })

    it('redirects with 302 and code on successful authorization', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.verifyApiKeyMock.mockResolvedValue({
        userId: 'user-1',
        email: 'test@test.com',
        apiKeyName: 'claude-desktop',
      })
      mocks.storeAuthorizationCodeMock.mockResolvedValue('auth-code-123')

      const response = await handler(createPostEvent(), ctx)
      expect(response.statusCode).toBe(302)
      expect(response.headers!['Location']).toContain('code=auth-code-123')
      expect(response.headers!['Cache-Control']).toBe('no-store')
      expect(mocks.storeAuthorizationCodeMock).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKeyName: 'claude-desktop',
        })
      )
    })

    it('includes state in redirect URL when provided', async () => {
      mocks.getClientMock.mockResolvedValue(validClient)
      mocks.verifyApiKeyMock.mockResolvedValue({
        userId: 'user-1',
        email: 'test@test.com',
        apiKeyName: 'claude-desktop',
      })
      mocks.storeAuthorizationCodeMock.mockResolvedValue('auth-code-456')

      const response = await handler(
        createPostEvent({ state: 'my-state-value' }),
        ctx,
      )
      expect(response.statusCode).toBe(302)
      expect(response.headers!['Location']).toContain('state=my-state-value')
      expect(response.headers!['Location']).toContain('code=auth-code-456')
    })
  })
})
