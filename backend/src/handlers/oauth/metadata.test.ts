import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'

const mocks = vi.hoisted(() => {
  return {
    CORS_HEADERS: { 'Access-Control-Allow-Origin': '*' },
  }
})

vi.mock('../../lib/response.js', () => ({
  CORS_HEADERS: mocks.CORS_HEADERS,
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
}))

import { handler } from './metadata.js'

function createEvent(overrides: Partial<APIGatewayProxyEvent> = {}): APIGatewayProxyEvent {
  return {
    httpMethod: 'GET',
    path: '/.well-known/oauth-authorization-server',
    queryStringParameters: null,
    headers: {},
    body: null,
    ...overrides,
  } as unknown as APIGatewayProxyEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('metadata handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.NODE_ENV
  })

  it('returns 200 for OPTIONS', async () => {
    const response = await handler(createEvent({ httpMethod: 'OPTIONS' }), ctx)
    expect(response.statusCode).toBe(200)
    expect(response.headers).toEqual(expect.objectContaining(mocks.CORS_HEADERS))
    expect(response.body).toBe('')
  })

  it('returns authorization server metadata for default path', async () => {
    const response = await handler(createEvent(), ctx)
    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.authorization_endpoint).toContain('/oauth/authorize')
    expect(body.token_endpoint).toContain('/oauth/token')
    expect(body.registration_endpoint).toContain('/oauth/register')
    expect(body.response_types_supported).toEqual(['code'])
    expect(body.grant_types_supported).toEqual(['authorization_code', 'refresh_token'])
    expect(body.scopes_supported).toEqual(['mcp'])
  })

  it('returns protected resource metadata when path includes oauth-protected-resource', async () => {
    const response = await handler(
      createEvent({ path: '/.well-known/oauth-protected-resource' }),
      ctx,
    )
    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.body)
    expect(body.resource).toBeDefined()
    expect(body.authorization_servers).toBeDefined()
    expect(body.scopes_supported).toEqual(['mcp'])
  })

  it('uses prod base URL when NODE_ENV is prod', async () => {
    process.env.NODE_ENV = 'prod'
    const response = await handler(createEvent(), ctx)
    const body = JSON.parse(response.body)
    expect(body.issuer).toBe('https://api.nimbusai.cloud')
    expect(body.authorization_endpoint).toBe('https://api.nimbusai.cloud/oauth/authorize')
  })

  it('uses dev base URL when NODE_ENV is dev', async () => {
    process.env.NODE_ENV = 'dev'
    const response = await handler(createEvent(), ctx)
    const body = JSON.parse(response.body)
    expect(body.issuer).toBe('https://api.nimbusai.cloud/dev')
    expect(body.authorization_endpoint).toBe('https://api.nimbusai.cloud/dev/oauth/authorize')
  })

  it('includes code_challenge_methods_supported: ["S256"]', async () => {
    const response = await handler(createEvent(), ctx)
    const body = JSON.parse(response.body)
    expect(body.code_challenge_methods_supported).toEqual(['S256'])
  })

  it('sets Cache-Control: public, max-age=3600', async () => {
    const response = await handler(createEvent(), ctx)
    expect(response.headers!['Cache-Control']).toBe('public, max-age=3600')
  })
})
