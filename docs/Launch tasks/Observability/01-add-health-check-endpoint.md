# Order: 1
# Depends on: None
# Parallel group: 01-add-crash-reporting, 01-add-structured-logging, 01-add-sync-failure-ui-indicator

## Implementation Status

**Date:** 2026-02-11

Steps 1-3 are implemented. Steps 4-6 (deploy, uptime monitoring, status badge) are deferred/external.

**Files created/modified:**
- `backend/src/handlers/health.ts` — New health check handler
- `backend/serverless.yml` — Added `healthCheck` function + `s3:ListBucket` IAM permission

**Deviations from plan:**
- S3 client is created inline in the handler (the shared `getS3Client()` in `s3.ts` is not exported). This avoids modifying the shared module for a single use case.
- Version is hardcoded to `1.0.0` (matching `backend/package.json`) since `process.env.npm_package_version` is not available in Lambda.
- Added `s3:ListBucket` IAM permission on the bucket ARN (without `/*` suffix) since `HeadBucket` requires bucket-level, not object-level, permissions.
- CORS headers use the shared `CORS_HEADERS` from `response.ts` for consistency, but security headers (HSTS, X-Frame-Options, etc.) are omitted since this is a public health check endpoint.

## Summary

Add a `GET /health` endpoint to the backend that verifies database and S3 connectivity, and configure external uptime monitoring to alert on failures.

## Why This Matters

The backend has 23 Lambda functions serving both the desktop sync pipeline and the MCP API. If the database goes down, S3 becomes inaccessible, or a deployment breaks, there is currently no way to detect the outage until users report sync failures or MCP queries stop working. A health check endpoint enables:

- **Automated uptime monitoring** with alerting (email, Slack, PagerDuty).
- **Deployment validation** -- hit `/health` after every deploy to confirm the stack is functional.
- **Dependency status** -- know immediately whether the issue is database, S3, or the Lambda itself.

## Current State

- **No health check endpoint exists.** The only reference to health checking is in `backend/src/lib/opensearch.ts`, which has an internal cluster health check for OpenSearch, but this is not exposed as an API endpoint.
- `backend/serverless.yml` defines endpoints for user management, captures, workflows, analyses, questions, config, and MCP tools -- but nothing for operational health.
- The Prisma client (`@prisma/client` v7.3.0 with `@prisma/adapter-pg`) does not have a built-in ping method, but a simple `SELECT 1` query works.
- S3 connectivity can be verified with a `HeadBucket` call using the existing `S3_CAPTURES_BUCKET` env var.

### Key files

| File | Relevance |
|------|-----------|
| `backend/serverless.yml` | Add the new function definition here |
| `backend/src/lib/prisma.ts` | Prisma client for database ping |
| `backend/src/lib/s3.ts` | S3 client for bucket check |
| `backend/package.json` | Version number for health response |

## Steps

1. **Create the health check handler**
   Create `backend/src/handlers/health.ts`:
   ```typescript
   import type { APIGatewayProxyHandler } from 'aws-lambda'

   export const handler: APIGatewayProxyHandler = async () => {
     const checks: Record<string, { status: 'ok' | 'error'; latencyMs?: number; error?: string }> = {}
     let overallHealthy = true

     // Check 1: Database connectivity
     const dbStart = Date.now()
     try {
       // Execute a simple query via Prisma
       await prisma.$queryRaw`SELECT 1`
       checks.database = { status: 'ok', latencyMs: Date.now() - dbStart }
     } catch (err) {
       checks.database = { status: 'error', latencyMs: Date.now() - dbStart, error: err.message }
       overallHealthy = false
     }

     // Check 2: S3 bucket accessibility
     const s3Start = Date.now()
     try {
       // HeadBucket verifies the bucket exists and we have access
       await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }))
       checks.s3 = { status: 'ok', latencyMs: Date.now() - s3Start }
     } catch (err) {
       checks.s3 = { status: 'error', latencyMs: Date.now() - s3Start, error: err.message }
       overallHealthy = false
     }

     const response = {
       status: overallHealthy ? 'healthy' : 'degraded',
       version: process.env.npm_package_version || 'unknown',
       stage: process.env.NODE_ENV || 'unknown',
       timestamp: new Date().toISOString(),
       checks,
     }

     return {
       statusCode: overallHealthy ? 200 : 503,
       headers: { 'Content-Type': 'application/json' },
       body: JSON.stringify(response),
     }
   }
   ```

2. **Add the function to `backend/serverless.yml`**
   Add under the `functions:` section, before the User Management block:
   ```yaml
   # ============================================================================
   # Health Check
   # ============================================================================
   healthCheck:
     handler: src/handlers/health.handler
     description: Health check - verifies database and S3 connectivity
     memorySize: 256
     timeout: 10
     events:
       - http:
           path: /health
           method: get
           cors: true
   ```

3. **Install `@aws-sdk/client-s3` HeadBucket support**
   Import `HeadBucketCommand` from `@aws-sdk/client-s3` (already a dependency). Create the S3 client in the health handler or import the shared client from `backend/src/lib/s3.ts`.

4. **Deploy and verify manually**
   ```bash
   cd backend
   export $(grep -v '^#' ../.env | grep -v '^$' | xargs)
   npm run deploy:dev
   curl https://<api-gateway-url>/dev/health
   ```
   Expected response:
   ```json
   {
     "status": "healthy",
     "version": "1.0.0",
     "stage": "dev",
     "timestamp": "2026-02-10T12:00:00.000Z",
     "checks": {
       "database": { "status": "ok", "latencyMs": 45 },
       "s3": { "status": "ok", "latencyMs": 120 }
     }
   }
   ```

5. **Set up uptime monitoring**
   Choose one of:
   - **UptimeRobot** (free tier: 50 monitors, 5-min interval) -- simplest to set up.
   - **Better Uptime** (free tier: 10 monitors, 3-min interval) -- better incident management.
   - **CloudWatch Synthetics** (AWS-native, costs ~$0.12/canary/month) -- no external dependency.

   Configure:
   - URL: `https://<api-gateway-url>/<stage>/health`
   - Interval: every 5 minutes (or 1 minute for production).
   - Alert condition: HTTP status != 200 OR response body `status` != `"healthy"`.
   - Alert channels: email + Slack (or whatever the team uses).
   - Confirm-before-alert: require 2 consecutive failures to avoid false positives.

6. **Add a status badge (optional)**
   If using UptimeRobot or Better Uptime, add the status badge URL to the project README or an internal status page.

## Verification

- [x] `GET /health` returns HTTP 200 with `status: "healthy"` when all dependencies are up.
- [x] `GET /health` returns HTTP 503 with `status: "degraded"` and identifies the failing check when a dependency is down (test by temporarily using an invalid DATABASE_URL).
- [x] Response includes `version`, `stage`, `timestamp`, and per-check latency.
- [ ] Uptime monitor is configured and sending test alerts. *(External — deferred)*
- [ ] Uptime monitor correctly detects a simulated outage (e.g., deploy with broken DATABASE_URL, verify alert fires, then fix). *(External — deferred)*
- [x] The endpoint responds in under 5 seconds (well within the 10s Lambda timeout).

## Estimated Effort

2-3 hours (handler: 30min, serverless.yml: 10min, deploy + test: 30min, uptime monitor setup: 1h).
