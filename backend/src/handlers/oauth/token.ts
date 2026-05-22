/**
 * OAuth 2.0 Token Endpoint
 *
 * POST /oauth/token
 *
 * Handles two grant types:
 *   - authorization_code: Exchanges auth code for access + refresh tokens
 *   - refresh_token: Rotates refresh token and issues new access token
 *
 * Body is application/x-www-form-urlencoded (per OAuth 2.0 spec).
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { CORS_HEADERS } from '../../lib/response.js'
import { withLogging } from '../../lib/logger.js'
import { signMcpAccessToken } from '../../lib/mcp-jwt.js'
import {
  getClient,
  verifyClientSecret,
  consumeAuthorizationCode,
  verifyPKCE,
  storeRefreshToken,
  consumeRefreshToken,
} from '../../lib/oauth-store.js'

function oauthError(
  statusCode: number,
  error: string,
  description: string
): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ error, error_description: description }),
  }
}

async function tokenHandler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' }
  }

  if (event.httpMethod !== 'POST') {
    return oauthError(405, 'invalid_request', 'Method not allowed')
  }

  // Parse URL-encoded body
  const params = new URLSearchParams(event.body || '')
  const grantType = params.get('grant_type')
  const clientId = params.get('client_id') || ''
  const clientSecret = params.get('client_secret') || ''

  if (!grantType) {
    return oauthError(400, 'invalid_request', 'grant_type is required')
  }

  // Validate client (optional for public clients using PKCE)
  let client = null
  if (clientId) {
    client = await getClient(clientId)
    if (!client) {
      return oauthError(401, 'invalid_client', 'Unknown client_id')
    }
    // Only verify secret if one was provided (public clients may not have one)
    if (clientSecret && !verifyClientSecret(client, clientSecret)) {
      return oauthError(401, 'invalid_client', 'Invalid client_secret')
    }
  }

  switch (grantType) {
  case 'authorization_code':
    return handleAuthorizationCodeGrant(params, clientId)
  case 'refresh_token':
    return handleRefreshTokenGrant(params, clientId)
  default:
    return oauthError(400, 'unsupported_grant_type', `Unsupported grant_type: ${grantType}`)
  }
}

async function handleAuthorizationCodeGrant(
  params: URLSearchParams,
  clientId: string
): Promise<APIGatewayProxyResult> {
  const code = params.get('code')
  const redirectUri = params.get('redirect_uri') || ''
  const codeVerifier = params.get('code_verifier') || ''

  if (!code) {
    return oauthError(400, 'invalid_request', 'code is required')
  }

  // Consume the authorization code (one-time use)
  const authCode = await consumeAuthorizationCode(code)
  if (!authCode) {
    return oauthError(400, 'invalid_grant', 'Invalid, expired, or already-used authorization code')
  }

  // Verify client_id matches
  if (clientId && authCode.clientId !== clientId) {
    return oauthError(400, 'invalid_grant', 'client_id mismatch')
  }

  // Verify redirect_uri matches
  if (redirectUri && authCode.redirectUri !== redirectUri) {
    return oauthError(400, 'invalid_grant', 'redirect_uri mismatch')
  }

  // Verify PKCE (mandatory — code_verifier is always required)
  if (!codeVerifier) {
    return oauthError(400, 'invalid_request', 'code_verifier is required')
  }
  if (!authCode.codeChallenge) {
    return oauthError(400, 'invalid_grant', 'Authorization code was issued without PKCE. Re-authorize with code_challenge.')
  }
  if (!verifyPKCE(codeVerifier, authCode.codeChallenge, authCode.codeChallengeMethod)) {
    return oauthError(400, 'invalid_grant', 'PKCE verification failed')
  }

  // Issue tokens
  const accessToken = await signMcpAccessToken(
    authCode.userId,
    authCode.email,
    authCode.apiKeyName
  )
  const refreshToken = await storeRefreshToken({
    userId: authCode.userId,
    email: authCode.email,
    apiKeyName: authCode.apiKeyName,
    clientId: authCode.clientId,
    scope: authCode.scope,
  })

  return {
    statusCode: 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Pragma': 'no-cache' },
    body: JSON.stringify({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: authCode.scope,
    }),
  }
}

async function handleRefreshTokenGrant(
  params: URLSearchParams,
  clientId: string
): Promise<APIGatewayProxyResult> {
  const refreshToken = params.get('refresh_token')

  if (!refreshToken) {
    return oauthError(400, 'invalid_request', 'refresh_token is required')
  }

  // Consume old refresh token (one-time use, will be rotated)
  const tokenRecord = await consumeRefreshToken(refreshToken)
  if (!tokenRecord) {
    return oauthError(400, 'invalid_grant', 'Invalid or expired refresh token')
  }

  // Verify client_id matches
  if (clientId && tokenRecord.clientId !== clientId) {
    return oauthError(400, 'invalid_grant', 'client_id mismatch')
  }

  // Issue new tokens (rotation)
  const newAccessToken = await signMcpAccessToken(
    tokenRecord.userId,
    tokenRecord.email,
    tokenRecord.apiKeyName
  )
  const newRefreshToken = await storeRefreshToken({
    userId: tokenRecord.userId,
    email: tokenRecord.email,
    apiKeyName: tokenRecord.apiKeyName,
    clientId: tokenRecord.clientId,
    scope: tokenRecord.scope,
  })

  return {
    statusCode: 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Pragma': 'no-cache' },
    body: JSON.stringify({
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: newRefreshToken,
      scope: tokenRecord.scope,
    }),
  }
}

export const handler = withLogging(tokenHandler, 'oauthToken')
