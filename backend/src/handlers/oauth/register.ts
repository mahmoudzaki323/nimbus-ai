/**
 * OAuth 2.0 Dynamic Client Registration
 *
 * POST /oauth/register
 *
 * Implements RFC 7591 Dynamic Client Registration.
 * MCP clients call this before starting the authorization flow.
 * No auth required (per MCP spec).
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { CORS_HEADERS } from '../../lib/response.js'
import { withLogging } from '../../lib/logger.js'
import { registerClient } from '../../lib/oauth-store.js'

async function registerHandler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' }
  }

  try {
    const body = JSON.parse(event.body || '{}')

    const result = await registerClient({
      clientName: body.client_name || 'MCP Client',
      redirectUris: body.redirect_uris || [],
    })

    return {
      statusCode: 201,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: result.clientId,
        client_secret: result.clientSecret,
        client_name: result.client.clientName,
        redirect_uris: result.client.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    }
  } catch (error) {
    return {
      statusCode: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: 'invalid_client_metadata',
        error_description: error instanceof Error ? error.message : 'Registration failed',
      }),
    }
  }
}

export const handler = withLogging(registerHandler, 'oauthRegister')
