/**
 * OAuth Store — DynamoDB-backed storage for OAuth 2.0 flow
 *
 * Stores OAuth clients (dynamic registration), authorization codes,
 * and refresh tokens. Reuses the existing nimbus-rate-limits DynamoDB
 * table with prefixed keys to avoid collisions.
 *
 * Key patterns:
 *   oauth:client:{client_id}      → client registration data
 *   oauth:code:{code_hash}        → authorization code (5 min TTL)
 *   oauth:refresh:{token_hash}    → refresh token (30 day TTL)
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  DeleteCommand,
} from '@aws-sdk/lib-dynamodb'
import crypto from 'crypto'
import { createLogger } from './logger.js'

const log = createLogger('oauth-store')

// Singleton DynamoDB client
let dynamoClient: DynamoDBDocumentClient | null = null

function getDynamo(): DynamoDBDocumentClient {
  if (dynamoClient) return dynamoClient
  const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-2' })
  dynamoClient = DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true },
  })
  return dynamoClient
}

const TABLE_NAME = process.env.RATE_LIMIT_TABLE || 'nimbus-rate-limits'

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function randomHex(bytes: number): string {
  return crypto.randomBytes(bytes).toString('hex')
}

// ============================================================================
// OAUTH CLIENT (Dynamic Registration)
// ============================================================================

export interface OAuthClient {
  clientId: string
  clientSecretHash: string
  clientName: string
  redirectUris: string[]
  createdAt: string
}

/**
 * Register a new OAuth client. Returns client_id and plaintext client_secret.
 */
export async function registerClient(input: {
  clientName?: string
  redirectUris?: string[]
}): Promise<{ clientId: string; clientSecret: string; client: OAuthClient }> {
  const clientId = crypto.randomUUID()
  const clientSecret = `ncs_${randomHex(32)}`
  const clientSecretHash = sha256(clientSecret)

  const client: OAuthClient = {
    clientId,
    clientSecretHash,
    clientName: input.clientName || 'MCP Client',
    redirectUris: input.redirectUris || [],
    createdAt: new Date().toISOString(),
  }

  await getDynamo().send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        pk: `oauth:client:${clientId}`,
        ...client,
        ttl: Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60, // 1 year
      },
    })
  )

  log.info({ clientId }, 'OAuth client registered')
  return { clientId, clientSecret, client }
}

/**
 * Get and validate an OAuth client by ID and secret.
 */
export async function getClient(clientId: string): Promise<OAuthClient | null> {
  const result = await getDynamo().send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { pk: `oauth:client:${clientId}` },
    })
  )

  if (!result.Item) return null
  return result.Item as unknown as OAuthClient
}

export function verifyClientSecret(client: OAuthClient, secret: string): boolean {
  return client.clientSecretHash === sha256(secret)
}

// ============================================================================
// AUTHORIZATION CODE
// ============================================================================

export interface AuthorizationCode {
  codeHash: string
  userId: string
  email: string
  apiKeyName?: string
  clientId: string
  redirectUri: string
  codeChallenge: string
  codeChallengeMethod: string
  scope: string
  createdAt: string
}

/**
 * Store an authorization code. Returns the plaintext code.
 */
export async function storeAuthorizationCode(input: {
  userId: string
  email: string
  apiKeyName?: string
  clientId: string
  redirectUri: string
  codeChallenge: string
  codeChallengeMethod: string
  scope: string
}): Promise<string> {
  const code = randomHex(32)
  const codeHash = sha256(code)

  const record: AuthorizationCode = {
    codeHash,
    userId: input.userId,
    email: input.email,
    apiKeyName: input.apiKeyName,
    clientId: input.clientId,
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    codeChallengeMethod: input.codeChallengeMethod,
    scope: input.scope,
    createdAt: new Date().toISOString(),
  }

  await getDynamo().send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        pk: `oauth:code:${codeHash}`,
        ...record,
        ttl: Math.floor(Date.now() / 1000) + 5 * 60, // 5 minutes
      },
    })
  )

  return code
}

/**
 * Consume an authorization code (one-time use). Returns the code data or null.
 * Uses atomic Delete with ConditionExpression to prevent TOCTOU race conditions
 * where concurrent requests could consume the same code.
 */
export async function consumeAuthorizationCode(code: string): Promise<AuthorizationCode | null> {
  const codeHash = sha256(code)
  const pk = `oauth:code:${codeHash}`

  try {
    const result = await getDynamo().send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: { pk },
        ConditionExpression: 'attribute_exists(pk)',
        ReturnValues: 'ALL_OLD',
      })
    )

    if (!result.Attributes) return null

    // Verify the code hasn't expired (TTL is in epoch seconds)
    const ttl = result.Attributes.ttl as number | undefined
    if (ttl && ttl < Math.floor(Date.now() / 1000)) {
      log.warn({ codeHash }, 'Authorization code expired')
      return null
    }

    return result.Attributes as unknown as AuthorizationCode
  } catch (err: any) {
    if (err.name === 'ConditionalCheckFailedException') return null
    throw err
  }
}

// ============================================================================
// REFRESH TOKEN
// ============================================================================

export interface RefreshTokenRecord {
  tokenHash: string
  userId: string
  email: string
  apiKeyName?: string
  clientId: string
  scope: string
  createdAt: string
}

/**
 * Store a refresh token. Returns the plaintext token.
 */
export async function storeRefreshToken(input: {
  userId: string
  email: string
  apiKeyName?: string
  clientId: string
  scope: string
}): Promise<string> {
  const token = `nrt_${randomHex(32)}`
  const tokenHash = sha256(token)

  const record: RefreshTokenRecord = {
    tokenHash,
    userId: input.userId,
    email: input.email,
    apiKeyName: input.apiKeyName,
    clientId: input.clientId,
    scope: input.scope,
    createdAt: new Date().toISOString(),
  }

  await getDynamo().send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        pk: `oauth:refresh:${tokenHash}`,
        ...record,
        ttl: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60, // 30 days
      },
    })
  )

  return token
}

/**
 * Consume a refresh token (one-time use with rotation). Returns the data or null.
 * Uses atomic Delete with ConditionExpression to prevent TOCTOU race conditions
 * where concurrent requests could consume the same token.
 */
export async function consumeRefreshToken(token: string): Promise<RefreshTokenRecord | null> {
  const tokenHash = sha256(token)
  const pk = `oauth:refresh:${tokenHash}`

  try {
    const result = await getDynamo().send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: { pk },
        ConditionExpression: 'attribute_exists(pk)',
        ReturnValues: 'ALL_OLD',
      })
    )

    if (!result.Attributes) return null

    // Verify the token hasn't expired (TTL is in epoch seconds)
    const ttl = result.Attributes.ttl as number | undefined
    if (ttl && ttl < Math.floor(Date.now() / 1000)) {
      log.warn({ tokenHash }, 'Refresh token expired')
      return null
    }

    return result.Attributes as unknown as RefreshTokenRecord
  } catch (err: any) {
    if (err.name === 'ConditionalCheckFailedException') return null
    throw err
  }
}

// ============================================================================
// PKCE VERIFICATION
// ============================================================================

/**
 * Verify a PKCE code_verifier against the stored code_challenge.
 * Only S256 is supported.
 */
export function verifyPKCE(codeVerifier: string, codeChallenge: string, method: string): boolean {
  if (method !== 'S256') return false
  const computed = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url')
  return computed === codeChallenge
}
