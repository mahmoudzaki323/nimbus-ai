import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'

const mocks = vi.hoisted(() => {
  const registerClientMock = vi.fn()

  return {
    CORS_HEADERS: { 'Access-Control-Allow-Origin': '*' },
    registerClientMock,
  }
})

vi.mock('../../lib/response.js', () => ({
  CORS_HEADERS: mocks.CORS_HEADERS,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
}))

vi.mock('../../lib/oauth-store.js', () => ({
  registerClient: mocks.registerClientMock,
}))

import { handler } from './register.js'

function createEvent(overrides: Partial<APIGatewayProxyEvent> = {}): APIGatewayProxyEvent {
  return {
    httpMethod: 'POST',
    path: '/oauth/register',
    queryStringParameters: null,
    headers: {},
    body: null,
    ...overrides,
  } as unknown as APIGatewayProxyEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('register handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 for OPTIONS', async () => {
    const response = await handler(createEvent({ httpMethod: 'OPTIONS' }), ctx)
    expect(response.statusCode).toBe(200)
    expect(response.headers).toEqual(expect.objectContaining(mocks.CORS_HEADERS))
    expect(response.body).toBe('')
  })

  it('creates client and returns 201 with client_id and client_secret', async () => {
    mocks.registerClientMock.mockResolvedValue({
      clientId: 'new-client-id',
      clientSecret: 'ncs_secret123',
      client: {
        clientId: 'new-client-id',
        clientSecretHash: 'hash',
        clientName: 'Test Client',
        redirectUris: ['http://localhost/callback'],
        createdAt: '2026-01-01',
      },
    })

    const response = await handler(
      createEvent({
        body: JSON.stringify({
          client_name: 'Test Client',
          redirect_uris: ['http://localhost/callback'],
        }),
      }),
      ctx,
    )

    expect(response.statusCode).toBe(201)
    const body = JSON.parse(response.body)
    expect(body.client_id).toBe('new-client-id')
    expect(body.client_secret).toBe('ncs_secret123')
  })

  it('uses default client_name when not provided', async () => {
    mocks.registerClientMock.mockResolvedValue({
      clientId: 'id-1',
      clientSecret: 'ncs_sec',
      client: {
        clientId: 'id-1',
        clientSecretHash: 'h',
        clientName: 'MCP Client',
        redirectUris: [],
        createdAt: '2026-01-01',
      },
    })

    await handler(createEvent({ body: JSON.stringify({}) }), ctx)

    expect(mocks.registerClientMock).toHaveBeenCalledWith({
      clientName: 'MCP Client',
      redirectUris: [],
    })
  })

  it('passes client_name and redirect_uris from request body', async () => {
    mocks.registerClientMock.mockResolvedValue({
      clientId: 'id-2',
      clientSecret: 'ncs_sec2',
      client: {
        clientId: 'id-2',
        clientSecretHash: 'h',
        clientName: 'Custom App',
        redirectUris: ['http://example.com/cb'],
        createdAt: '2026-01-01',
      },
    })

    await handler(
      createEvent({
        body: JSON.stringify({
          client_name: 'Custom App',
          redirect_uris: ['http://example.com/cb'],
        }),
      }),
      ctx,
    )

    expect(mocks.registerClientMock).toHaveBeenCalledWith({
      clientName: 'Custom App',
      redirectUris: ['http://example.com/cb'],
    })
  })

  it('returns correct grant_types and response_types', async () => {
    mocks.registerClientMock.mockResolvedValue({
      clientId: 'id-3',
      clientSecret: 'ncs_sec3',
      client: {
        clientId: 'id-3',
        clientSecretHash: 'h',
        clientName: 'MCP Client',
        redirectUris: [],
        createdAt: '2026-01-01',
      },
    })

    const response = await handler(createEvent({ body: JSON.stringify({}) }), ctx)
    const body = JSON.parse(response.body)
    expect(body.grant_types).toEqual(['authorization_code', 'refresh_token'])
    expect(body.response_types).toEqual(['code'])
    expect(body.token_endpoint_auth_method).toBe('client_secret_post')
  })

  it('returns 400 with invalid_client_metadata on error', async () => {
    mocks.registerClientMock.mockRejectedValue(new Error('DynamoDB failure'))

    const response = await handler(
      createEvent({ body: JSON.stringify({ client_name: 'Bad' }) }),
      ctx,
    )

    expect(response.statusCode).toBe(400)
    const body = JSON.parse(response.body)
    expect(body.error).toBe('invalid_client_metadata')
    expect(body.error_description).toBe('DynamoDB failure')
  })

  it('handles empty body gracefully', async () => {
    mocks.registerClientMock.mockResolvedValue({
      clientId: 'id-4',
      clientSecret: 'ncs_sec4',
      client: {
        clientId: 'id-4',
        clientSecretHash: 'h',
        clientName: 'MCP Client',
        redirectUris: [],
        createdAt: '2026-01-01',
      },
    })

    const response = await handler(createEvent({ body: null }), ctx)
    expect(response.statusCode).toBe(201)
    expect(mocks.registerClientMock).toHaveBeenCalledWith({
      clientName: 'MCP Client',
      redirectUris: [],
    })
  })
})
