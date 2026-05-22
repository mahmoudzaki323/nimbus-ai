/**
 * OAuth 2.0 Metadata Endpoints
 *
 * GET /.well-known/oauth-authorization-server
 *   Returns OAuth Authorization Server Metadata (RFC 8414)
 *
 * GET /.well-known/oauth-protected-resource
 *   Returns OAuth Protected Resource Metadata (MCP spec)
 *
 * Both are public (no auth required).
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { CORS_HEADERS } from '../../lib/response.js'
import { withLogging } from '../../lib/logger.js'

function getBaseUrl(): string {
  const stage = process.env.NODE_ENV || 'dev'
  if (stage === 'prod') return 'https://api.nimbusai.cloud'
  return `https://api.nimbusai.cloud/${stage}`
}

async function metadataHandler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' }
  }

  const baseUrl = getBaseUrl()
  const path = event.path

  // OAuth Protected Resource Metadata
  if (path.includes('oauth-protected-resource')) {
    return {
      statusCode: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      body: JSON.stringify({
        resource: `${baseUrl}/mcp`,
        authorization_servers: [baseUrl],
        scopes_supported: ['mcp'],
      }),
    }
  }

  // OAuth Authorization Server Metadata (RFC 8414)
  return {
    statusCode: 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
    body: JSON.stringify({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/oauth/authorize`,
      token_endpoint: `${baseUrl}/oauth/token`,
      registration_endpoint: `${baseUrl}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'none'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['mcp'],
    }),
  }
}

export const handler = withLogging(metadataHandler, 'oauthMetadata')
