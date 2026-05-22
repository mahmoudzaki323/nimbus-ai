# COMPLETE
# Order: 2
# Depends on: CT-01-setup-production-environment (production S3 bucket must exist)
# Parallel group: 02-lambda-cold-start-optimization

## Summary

Create a CloudFront distribution in front of the S3 captures bucket to serve screenshots via CDN with proper caching, replacing direct S3 presigned URLs.

## Why This Matters

Currently, screenshot URLs are generated as S3 presigned URLs (via `generatePresignedUploadUrl` in `backend/src/lib/s3.ts`). For serving, the backend uses `getCloudFrontUrl()` which constructs a CloudFront URL -- but the CloudFront distribution does not exist yet. This means:

- **`CLOUDFRONT_URL` env var is required but may not point to a real distribution.** The `getCloudFrontBaseUrl()` function (line 32-37 of `s3.ts`) throws an error if `CLOUDFRONT_URL` is not set. If it is set to a non-existent domain, screenshot URLs return 403/404.
- **No CDN caching**: Without CloudFront, every screenshot request goes directly to S3, increasing latency for users far from `us-east-2` and increasing S3 request costs.
- **No edge caching**: MCP agents querying workflows may fetch many screenshots in rapid succession. CDN caching prevents redundant S3 reads.
- **No HTTPS with custom domain**: S3 website endpoints do not support custom SSL certificates. CloudFront provides free SSL via ACM.

The good news: the backend code is already written to generate CloudFront URLs. The `getCloudFrontUrl(s3Path)` function, `getScreenshotUrl()`, and `s3KeyFromScreenshotUrl()` all assume CloudFront exists. We just need to create the distribution.

## Current State

### Backend code that references CloudFront

| File | Function | Line | What it does |
|------|----------|------|-------------|
| `backend/src/lib/s3.ts` | `getCloudFrontBaseUrl()` | 32-37 | Reads `CLOUDFRONT_URL` env var, throws if missing |
| `backend/src/lib/s3.ts` | `getCloudFrontUrl(s3Path)` | 43-46 | Constructs `${CLOUDFRONT_URL}/${s3Path}` |
| `backend/src/lib/s3.ts` | `getScreenshotUrl(s3Path)` | 75-77 | Deprecated alias for `getCloudFrontUrl` |
| `backend/src/lib/s3.ts` | `checkHashExists()` | 139-178 | Returns CloudFront URL for existing screenshots |
| `backend/src/lib/s3.ts` | `s3KeyFromScreenshotUrl()` | 249-260 | Extracts S3 key from CloudFront URL |
| `backend/serverless.yml` | env var | 20 | `CLOUDFRONT_URL: ${env:CLOUDFRONT_URL}` |
| `backend/src/types/api.ts` | type | 275 | `screenshot_url: string // CloudFront URL` |

### What does NOT exist

- No CloudFront distribution in AWS.
- No Origin Access Identity (OAI) or Origin Access Control (OAC).
- No cache policy configured.
- The `CLOUDFRONT_URL` env var is defined in serverless.yml but may point to nothing.

## Steps

1. **Create an Origin Access Control (OAC) in CloudFront**
   OAC is the modern replacement for OAI. It allows CloudFront to access the S3 bucket without making the bucket public.
   ```bash
   aws cloudfront create-origin-access-control \
     --origin-access-control-config \
       Name=nimbus-captures-oac,\
       Description="OAC for Nimbus captures S3 bucket",\
       SigningProtocol=sigv4,\
       SigningBehavior=always,\
       OriginAccessControlOriginType=s3
   ```
   Note the returned `Id` for use in the distribution config.

2. **Create the CloudFront distribution**
   Use the AWS console or CLI. Key configuration:

   - **Origin**: `nimbus-captures-prod.s3.us-east-2.amazonaws.com` (the production S3 bucket).
   - **Origin Access**: Use the OAC created in step 1. Do NOT enable public S3 access.
   - **Origin path**: empty (screenshots are stored at the root of the bucket with user-prefixed paths).
   - **Viewer protocol policy**: Redirect HTTP to HTTPS.
   - **Allowed HTTP methods**: GET, HEAD only (no POST/PUT/DELETE -- uploads use presigned URLs directly to S3).
   - **Cache policy**: Use `CachingOptimized` (managed policy) as a starting point:
     - TTL: Min 1 day, Max 365 days, Default 1 day.
     - Screenshots are immutable (content-addressable by hash), so aggressive caching is safe.
   - **Price class**: Use `PriceClass_100` (US/Canada/Europe) initially to control costs. Expand later if needed.
   - **SSL certificate**: Use the default CloudFront certificate (`*.cloudfront.net`) initially. If a custom domain is desired (e.g., `cdn.nimbusai.cloud`), request an ACM certificate in `us-east-1` (CloudFront requires us-east-1 for certificates).
   - **Logging**: Enable access logs to an S3 bucket for debugging (optional but recommended).

3. **Update the S3 bucket policy**
   After creating the distribution, add a bucket policy that allows CloudFront OAC to read objects:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "AllowCloudFrontServicePrincipal",
         "Effect": "Allow",
         "Principal": {
           "Service": "cloudfront.amazonaws.com"
         },
         "Action": "s3:GetObject",
         "Resource": "arn:aws:s3:::nimbus-captures-prod/*",
         "Condition": {
           "StringEquals": {
             "AWS:SourceArn": "arn:aws:cloudfront::<account-id>:distribution/<distribution-id>"
           }
         }
       }
     ]
   }
   ```

4. **Set cache headers on S3 objects**
   Update the `PutObjectCommand` in `backend/src/lib/s3.ts` (inside `generatePresignedUploadUrl`) to include cache-control headers:
   ```typescript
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
   ```
   The `immutable` directive tells CloudFront and browsers that the content will never change (safe because paths are content-addressable by hash).

   Note: Since the desktop app uploads directly to S3 via presigned URLs, the `CacheControl` header must be set in the presigned URL parameters. Update the presigned URL generation to include this header.

5. **Update the `CLOUDFRONT_URL` environment variable**
   Set `CLOUDFRONT_URL` to the distribution domain name:
   ```
   CLOUDFRONT_URL=https://d1234567890.cloudfront.net
   ```
   Or if using a custom domain:
   ```
   CLOUDFRONT_URL=https://cdn.nimbusai.cloud
   ```
   Redeploy the backend so all Lambda functions use the new URL.

6. **Verify screenshot serving**
   ```bash
   # Get a screenshot URL from the MCP API or database
   curl -I "https://d1234567890.cloudfront.net/user-id/captures/ab/cd/abcdef1234.webp"
   ```
   Expected headers:
   - `HTTP/2 200`
   - `Content-Type: image/webp`
   - `Cache-Control: public, max-age=31536000, immutable`
   - `X-Cache: Hit from cloudfront` (after first request)

7. **Test the full flow**
   - From the desktop app, start a recording and capture several screenshots.
   - Wait for sync to complete.
   - Query the MCP API for a workflow and extract the screenshot URLs.
   - Verify the URLs are CloudFront URLs and return images.
   - Verify the second request for the same image returns `X-Cache: Hit from cloudfront`.

8. **Invalidation strategy (for edge cases)**
   Screenshots are immutable, so invalidation should rarely be needed. However, if a user deletes their account and data:
   - The `deleteExpiredCaptures` Lambda deletes from S3, but CloudFront may still serve cached copies.
   - For account deletion compliance (GDPR right to erasure), create a CloudFront invalidation for the user's path prefix: `/user-id/*`.
   - Document this in the account deletion procedure.

## Verification

- [ ] CloudFront distribution exists and is in `Deployed` status.
- [ ] OAC is configured and the S3 bucket policy allows CloudFront access.
- [ ] S3 bucket does NOT have public access (all access goes through CloudFront).
- [ ] `CLOUDFRONT_URL` env var points to the CloudFront domain in all Lambda functions.
- [ ] Screenshots are accessible via CloudFront URLs with correct `Content-Type`.
- [ ] `Cache-Control: public, max-age=31536000, immutable` header is present on responses.
- [ ] Second request for the same screenshot returns `X-Cache: Hit from cloudfront`.
- [ ] Desktop app sync + MCP query flow works end-to-end with CloudFront URLs.
- [ ] `backend/src/lib/s3.ts` sets `CacheControl` on uploaded objects.

## Estimated Effort

3-5 hours (CloudFront distribution creation: 1h including propagation wait, bucket policy + OAC: 30min, code changes for cache headers: 30min, env var update + deploy: 30min, testing: 1-2h).
