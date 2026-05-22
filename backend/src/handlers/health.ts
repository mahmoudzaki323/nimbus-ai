import type { APIGatewayProxyResult } from 'aws-lambda'
import { S3Client, HeadBucketCommand } from '@aws-sdk/client-s3'
import { getPrismaClient } from '../lib/db.js'
import { CORS_HEADERS } from '../lib/response.js'
import { withLogging } from '../lib/logger.js'

const COMMON_HEADERS = {
  'Content-Type': 'application/json',
  ...CORS_HEADERS,
}

const healthCheck = async (): Promise<APIGatewayProxyResult> => {
  const checks: Record<string, { status: 'ok' | 'error'; latencyMs: number; error?: string }> = {}
  let overallHealthy = true

  // Check 1: Database connectivity
  const dbStart = Date.now()
  try {
    const prisma = await getPrismaClient()
    await prisma.$queryRaw`SELECT 1`
    checks.database = { status: 'ok', latencyMs: Date.now() - dbStart }
  } catch (err) {
    console.error('[Health] Database check failed:', err instanceof Error ? err.message : err)
    checks.database = {
      status: 'error',
      latencyMs: Date.now() - dbStart,
      error: 'Database check failed',
    }
    overallHealthy = false
  }

  // Check 2: S3 bucket accessibility
  const s3Start = Date.now()
  try {
    const bucketName = process.env.S3_CAPTURES_BUCKET
    if (!bucketName) {
      throw new Error('S3_CAPTURES_BUCKET environment variable is not set')
    }
    const s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' })
    await s3.send(new HeadBucketCommand({ Bucket: bucketName }))
    checks.s3 = { status: 'ok', latencyMs: Date.now() - s3Start }
  } catch (err) {
    console.error('[Health] S3 check failed:', err instanceof Error ? err.message : err)
    checks.s3 = {
      status: 'error',
      latencyMs: Date.now() - s3Start,
      error: 'Storage check failed',
    }
    overallHealthy = false
  }

  const response = {
    status: overallHealthy ? 'healthy' : 'degraded',
    version: '1.0.0',
    stage: process.env.NODE_ENV || 'unknown',
    timestamp: new Date().toISOString(),
    checks,
  }

  return {
    statusCode: overallHealthy ? 200 : 503,
    headers: COMMON_HEADERS,
    body: JSON.stringify(response),
  }
}

export const handler = withLogging(healthCheck, 'health')
