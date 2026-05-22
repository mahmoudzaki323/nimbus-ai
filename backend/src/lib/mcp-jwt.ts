/**
 * MCP Access Token JWT Module
 *
 * Signs and verifies short-lived JWTs for the MCP remote server.
 * These tokens are issued during the OAuth flow and validated on
 * each MCP JSON-RPC request.
 *
 * - Algorithm: HMAC-SHA256
 * - Secret: Stored in AWS SSM Parameter Store
 * - Expiry: 1 hour (access token), 30 days (refresh token stored in DynamoDB)
 */

import * as jose from 'jose'
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm'
import { createLogger } from './logger.js'

const log = createLogger('mcp-jwt')

const MCP_JWT_ISSUER = 'nimbus-mcp'
const ACCESS_TOKEN_EXPIRY = '1h'

// Cache the secret in Lambda memory across invocations
let cachedSecret: Uint8Array | null = null
let cachedSecretPath: string | null = null

async function getJwtSecret(): Promise<Uint8Array> {
  const ssmPath = process.env.MCP_JWT_SECRET_SSM_PATH
  if (!ssmPath) {
    throw new Error('MCP_JWT_SECRET_SSM_PATH environment variable is required')
  }

  if (cachedSecret && cachedSecretPath === ssmPath) {
    return cachedSecret
  }

  const ssm = new SSMClient({ region: process.env.AWS_REGION || 'us-east-2' })
  const param = await ssm.send(
    new GetParameterCommand({ Name: ssmPath, WithDecryption: true })
  )

  if (!param.Parameter?.Value) {
    throw new Error(`SSM parameter ${ssmPath} not found or empty`)
  }

  cachedSecret = new TextEncoder().encode(param.Parameter.Value)
  cachedSecretPath = ssmPath
  log.info('MCP JWT secret loaded from SSM')
  return cachedSecret
}

export interface McpTokenPayload {
  userId: string
  email: string
  apiKeyName?: string
}

/**
 * Sign a short-lived JWT access token for the MCP remote server.
 */
export async function signMcpAccessToken(
  userId: string,
  email: string,
  apiKeyName?: string
): Promise<string> {
  const secret = await getJwtSecret()
  return new jose.SignJWT({
    email,
    ...(apiKeyName ? { apiKeyName } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .setIssuer(MCP_JWT_ISSUER)
    .sign(secret)
}

/**
 * Verify an MCP access token from the Authorization: Bearer header.
 * Returns the userId and email embedded in the token.
 */
export async function verifyMcpAccessToken(
  authHeader: string | undefined
): Promise<McpTokenPayload> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header')
  }

  const token = authHeader.split(' ')[1]
  const secret = await getJwtSecret()

  const { payload } = await jose.jwtVerify(token, secret, {
    issuer: MCP_JWT_ISSUER,
  })

  const userId = payload.sub
  const email = payload.email as string | undefined
  const apiKeyName = payload.apiKeyName as string | undefined

  if (!userId) {
    throw new Error('Invalid token: missing subject')
  }

  return { userId, email: email || '', apiKeyName }
}
