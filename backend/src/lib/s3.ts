import { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/**
 * S3 client singleton
 */
let s3Client: S3Client | null = null

function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      region: process.env.AWS_REGION || 'us-east-1',
    })
  }
  return s3Client
}

/**
 * Get bucket name from environment
 */
function getBucketName(): string {
  const bucket = process.env.S3_CAPTURES_BUCKET
  if (!bucket) {
    throw new Error('S3_CAPTURES_BUCKET environment variable is required')
  }
  return bucket
}

/**
 * Get CloudFront distribution base URL
 */
function getCloudFrontBaseUrl(): string {
  const url = process.env.CLOUDFRONT_URL
  if (!url) {
    throw new Error('CLOUDFRONT_URL environment variable is required')
  }
  return url.replace(/\/$/, '') // Remove trailing slash
}

/**
 * Get full CloudFront URL for an S3 path
 */
export function getCloudFrontUrl(s3Path: string): string {
  const baseUrl = getCloudFrontBaseUrl()
  return `${baseUrl}/${s3Path}`
}

/**
 * Generate S3 path for a capture screenshot
 *
 * Content-addressable format:
 * {user_id}/captures/{hash_prefix_1}/{hash_prefix_2}/{hash}.{ext}
 */
export function generateS3Path(
  userId: string,
  // Kept for compatibility with existing callers; no longer used in key generation.
  _timestamp: number,
  hash: string,
  contentType: string
): string {
  const normalizedHash = hash.toLowerCase()
  const prefix1 = normalizedHash.slice(0, 2)
  const prefix2 = normalizedHash.slice(2, 4)

  // Determine file extension from content type
  const extension = contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg'

  return `${userId}/captures/${prefix1}/${prefix2}/${normalizedHash}.${extension}`
}

/**
 * Generate CloudFront URL for a given S3 path
 * @deprecated Use getCloudFrontUrl instead
 */
export function getScreenshotUrl(s3Path: string): string {
  return getCloudFrontUrl(s3Path)
}

/**
 * Generate presigned URL for uploading a screenshot
 *
 * @param userId User ID
 * @param captureId Capture ID (for logging/tracking)
 * @param timestamp Timestamp in milliseconds
 * @param hash Screenshot hash
 * @param contentType Image content type
 * @param expiresIn URL expiration time in seconds (default 15 minutes)
 */
export async function generatePresignedUploadUrl(
  userId: string,
  captureId: string,
  timestamp: number,
  hash: string,
  contentType: string,
  expiresIn?: number
): Promise<{ uploadUrl: string; s3Path: string; screenshotUrl: string }> {
  const client = getS3Client()
  const bucket = getBucketName()
  const s3Path = generateS3Path(userId, timestamp, hash, contentType)
  const ttlSeconds = clampUploadUrlTtlSeconds(expiresIn)

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: s3Path,
    ContentType: contentType,
    CacheControl: 'public, max-age=31536000, immutable',
    Metadata: {
      'capture-id': captureId,
      'user-id': userId,
      'capture-hash': hash,
    },
  })

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: ttlSeconds })
  const screenshotUrl = getScreenshotUrl(s3Path)

  return {
    uploadUrl,
    s3Path,
    screenshotUrl,
  }
}

function clampUploadUrlTtlSeconds(explicitTtl?: number): number {
  const envValue = Number(process.env.CAPTURE_UPLOAD_URL_TTL_SECONDS)
  const candidate = Number.isFinite(explicitTtl)
    ? (explicitTtl as number)
    : Number.isFinite(envValue)
      ? envValue
      : 900
  return Math.max(300, Math.min(900, Math.floor(candidate)))
}

/**
 * Check if an object exists in S3 by hash
 *
 * Used for deduplication - if we already have a screenshot with this hash,
 * we don't need to upload it again.
 */
export async function checkHashExists(
  userId: string,
  hash: string
): Promise<{ exists: boolean; screenshotUrl?: string }> {
  const client = getS3Client()
  const bucket = getBucketName()
  const normalizedHash = hash.toLowerCase()
  const prefix1 = normalizedHash.slice(0, 2)
  const prefix2 = normalizedHash.slice(2, 4)

  const candidates = ['webp', 'png', 'jpg'].map(
    (extension) => `${userId}/captures/${prefix1}/${prefix2}/${normalizedHash}.${extension}`
  )

  const checks = await Promise.all(
    candidates.map(async (key) => {
      try {
        await client.send(
          new HeadObjectCommand({
            Bucket: bucket,
            Key: key
          })
        )
        return key
      } catch {
        return null
      }
    })
  )

  const foundKey = checks.find((key): key is string => typeof key === 'string')
  if (!foundKey) {
    return { exists: false }
  }

  return {
    exists: true,
    screenshotUrl: getCloudFrontUrl(foundKey)
  }
}

/**
 * Verify that an upload was completed successfully
 *
 * @param s3Path The S3 path to check
 */
export async function verifyUploadComplete(s3Path: string): Promise<boolean> {
  const client = getS3Client()
  const bucket = getBucketName()

  try {
    const command = new HeadObjectCommand({
      Bucket: bucket,
      Key: s3Path,
    })

    await client.send(command)
    return true
  } catch {
    // Object doesn't exist or other error
    return false
  }
}

/**
 * Batch generate presigned URLs for multiple captures
 */
export async function batchGeneratePresignedUrls(
  userId: string,
  captures: Array<{
    id: string
    hash: string
    contentType: string
    timestamp?: number
  }>
): Promise<
  Array<{
    id: string
    upload_url: string
    screenshot_url: string
  }>
> {
  // Use current timestamp if not provided (will be updated when batch is submitted)
  const now = Date.now()

  const results = await Promise.all(
    captures.map(async (capture) => {
      const { uploadUrl, screenshotUrl } = await generatePresignedUploadUrl(
        userId,
        capture.id,
        capture.timestamp || now,
        capture.hash,
        capture.contentType
      )

      return {
        id: capture.id,
        upload_url: uploadUrl,
        screenshot_url: screenshotUrl,
      }
    })
  )

  return results
}

/**
 * Extract S3 key from a CloudFront screenshot URL.
 * CloudFront URL format: https://{domain}/{s3Key}
 */
export function s3KeyFromScreenshotUrl(screenshotUrl: string): string | null {
  const cloudFrontBase = getCloudFrontBaseUrl()
  if (screenshotUrl.startsWith(cloudFrontBase)) {
    return screenshotUrl.slice(cloudFrontBase.length + 1) // +1 for the /
  }
  // Fallback: extract path from full URL
  try {
    return new URL(screenshotUrl).pathname.slice(1) // Remove leading /
  } catch {
    return null
  }
}

/**
 * Batch delete S3 objects by key.
 * S3 allows up to 1000 objects per DeleteObjects request; this chunks if needed.
 */
export async function batchDeleteObjects(
  keys: string[]
): Promise<{ deleted: number; errors: number }> {
  if (keys.length === 0) return { deleted: 0, errors: 0 }

  const client = getS3Client()
  const bucket = getBucketName()
  let totalDeleted = 0
  let totalErrors = 0

  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000)
    try {
      const command = new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: chunk.map((key) => ({ Key: key })),
          Quiet: true,
        },
      })
      const response = await client.send(command)
      totalErrors += response.Errors?.length ?? 0
      totalDeleted += chunk.length - (response.Errors?.length ?? 0)
    } catch (error) {
      console.error(`Failed to batch delete ${chunk.length} S3 objects:`, error)
      totalErrors += chunk.length
    }
  }

  return { deleted: totalDeleted, errors: totalErrors }
}
