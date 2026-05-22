/**
 * Rate Limiting for MCP API
 *
 * Implements per-API-key rate limiting using a sliding window approach.
 * Uses DynamoDB for distributed rate limit tracking across Lambda instances.
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import type { RateLimitCheck, RateLimitInfo } from '../types/mcp.js'
import { RateLimitedError } from './errors.js'

// DynamoDB client (singleton)
let dynamoClient: DynamoDBDocumentClient | null = null

function getDynamoClient(): DynamoDBDocumentClient {
  if (dynamoClient) {
    return dynamoClient
  }

  const client = new DynamoDBClient({
    region: process.env.AWS_REGION || 'us-east-1',
  })

  dynamoClient = DynamoDBDocumentClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  })

  return dynamoClient
}

// Rate limit configuration
const RATE_LIMITS = {
  // Requests per minute per API key
  requests_per_minute: 100,
  // Requests per hour per API key
  requests_per_hour: 1000,
  // Requests per day per API key
  requests_per_day: 10000,
} as const

const TABLE_NAME = process.env.RATE_LIMIT_TABLE || 'nimbus-rate-limits'

interface RateLimitRecord {
  pk: string // API key hash
  minute_count: number
  minute_window: number // Unix timestamp of window start
  hour_count: number
  hour_window: number
  day_count: number
  day_window: number
  ttl: number // DynamoDB TTL
}

/**
 * Check if a request is within rate limits
 *
 * Uses sliding window counters stored in DynamoDB for distributed
 * rate limiting across Lambda instances.
 */
export async function checkRateLimit(apiKeyHash: string): Promise<RateLimitCheck> {
  const client = getDynamoClient()
  const now = Math.floor(Date.now() / 1000) // Current Unix timestamp

  // Calculate window boundaries
  const minuteWindow = Math.floor(now / 60) * 60
  const hourWindow = Math.floor(now / 3600) * 3600
  const dayWindow = Math.floor(now / 86400) * 86400

  try {
    // Get current rate limit record
    const getResult = await client.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { pk: `rate:${apiKeyHash}` },
      })
    )

    const record = getResult.Item as RateLimitRecord | undefined

    // Calculate current counts (reset if window changed)
    let minuteCount = 0
    let hourCount = 0
    let dayCount = 0

    if (record) {
      minuteCount = record.minute_window === minuteWindow ? record.minute_count : 0
      hourCount = record.hour_window === hourWindow ? record.hour_count : 0
      dayCount = record.day_window === dayWindow ? record.day_count : 0
    }

    // Check if any limit is exceeded
    const minuteRemaining = RATE_LIMITS.requests_per_minute - minuteCount
    const hourRemaining = RATE_LIMITS.requests_per_hour - hourCount
    const dayRemaining = RATE_LIMITS.requests_per_day - dayCount

    // Find the most restrictive limit
    const remaining = Math.min(minuteRemaining, hourRemaining, dayRemaining)
    let limit: number = RATE_LIMITS.requests_per_minute
    let reset = minuteWindow + 60

    if (hourRemaining < minuteRemaining) {
      limit = RATE_LIMITS.requests_per_hour
      reset = hourWindow + 3600
    }
    if (dayRemaining < hourRemaining && dayRemaining < minuteRemaining) {
      limit = RATE_LIMITS.requests_per_day
      reset = dayWindow + 86400
    }

    const allowed = remaining > 0

    const info: RateLimitInfo = {
      remaining: Math.max(0, remaining),
      limit,
      reset,
    }

    return { allowed, info }
  } catch (error) {
    // Fail closed: deny requests when DynamoDB is unreachable to prevent abuse
    console.error('Rate limit check failed (denying request):', error)
    return {
      allowed: false,
      info: {
        remaining: 0,
        limit: RATE_LIMITS.requests_per_minute,
        reset: minuteWindow + 60,
      },
    }
  }
}

/**
 * Record a request for rate limiting
 *
 * Should be called after checkRateLimit if the request is allowed.
 */
export async function recordRequest(apiKeyHash: string): Promise<void> {
  const client = getDynamoClient()
  const now = Math.floor(Date.now() / 1000)

  const minuteWindow = Math.floor(now / 60) * 60
  const hourWindow = Math.floor(now / 3600) * 3600
  const dayWindow = Math.floor(now / 86400) * 86400

  // TTL: expire after 25 hours (to keep day counters valid)
  const ttl = now + 90000

  try {
    await client.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { pk: `rate:${apiKeyHash}` },
        UpdateExpression: `
          SET minute_count = if_not_exists(minute_count, :zero) + :one,
              minute_window = :minute_window,
              hour_count = if_not_exists(hour_count, :zero) + :one,
              hour_window = :hour_window,
              day_count = if_not_exists(day_count, :zero) + :one,
              day_window = :day_window,
              #ttl = :ttl
        `,
        ConditionExpression: `
          attribute_not_exists(minute_window) OR minute_window = :minute_window
        `,
        ExpressionAttributeNames: {
          '#ttl': 'ttl',
        },
        ExpressionAttributeValues: {
          ':zero': 0,
          ':one': 1,
          ':minute_window': minuteWindow,
          ':hour_window': hourWindow,
          ':day_window': dayWindow,
          ':ttl': ttl,
        },
      })
    )
  } catch (error: unknown) {
    // If condition failed, it means window changed - reset counters
    if ((error as { name?: string }).name === 'ConditionalCheckFailedException') {
      await client.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { pk: `rate:${apiKeyHash}` },
          UpdateExpression: `
            SET minute_count = :one,
                minute_window = :minute_window,
                hour_count = if_not_exists(hour_count, :zero) + :one,
                hour_window = :hour_window,
                day_count = if_not_exists(day_count, :zero) + :one,
                day_window = :day_window,
                #ttl = :ttl
          `,
          ExpressionAttributeNames: {
            '#ttl': 'ttl',
          },
          ExpressionAttributeValues: {
            ':zero': 0,
            ':one': 1,
            ':minute_window': minuteWindow,
            ':hour_window': hourWindow,
            ':day_window': dayWindow,
            ':ttl': ttl,
          },
        })
      )
    } else {
      console.error('Failed to record rate limit:', error)
    }
  }
}

/**
 * Rate limiting middleware helper
 *
 * Checks rate limit and throws RateLimitedError if exceeded.
 */
export async function enforceRateLimit(apiKeyHash: string): Promise<RateLimitInfo> {
  const { allowed, info } = await checkRateLimit(apiKeyHash)

  if (!allowed) {
    throw new RateLimitedError(
      `Rate limit exceeded. Try again after ${new Date(info.reset * 1000).toISOString()}`,
      info.reset
    )
  }

  // Record this request
  await recordRequest(apiKeyHash)

  return info
}

/**
 * Get rate limit headers for response
 */
export function getRateLimitHeaders(info: RateLimitInfo): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(info.limit),
    'X-RateLimit-Remaining': String(info.remaining),
    'X-RateLimit-Reset': String(info.reset),
  }
}

/**
 * In-memory rate limiter for development/testing
 * Falls back to this when DynamoDB is not available
 */
const inMemoryLimits = new Map<string, { count: number; resetAt: number }>()

export async function checkRateLimitInMemory(apiKeyHash: string): Promise<RateLimitCheck> {
  const now = Date.now()
  const windowMs = 60000 // 1 minute window

  const record = inMemoryLimits.get(apiKeyHash)

  if (!record || now > record.resetAt) {
    // New window
    inMemoryLimits.set(apiKeyHash, { count: 1, resetAt: now + windowMs })
    return {
      allowed: true,
      info: {
        remaining: RATE_LIMITS.requests_per_minute - 1,
        limit: RATE_LIMITS.requests_per_minute,
        reset: Math.floor((now + windowMs) / 1000),
      },
    }
  }

  record.count++
  const remaining = RATE_LIMITS.requests_per_minute - record.count

  return {
    allowed: remaining >= 0,
    info: {
      remaining: Math.max(0, remaining),
      limit: RATE_LIMITS.requests_per_minute,
      reset: Math.floor(record.resetAt / 1000),
    },
  }
}
