# Order: 1
# Depends on: None
# Parallel group: 01-fix-cors-configuration, 01-remove-hardcoded-fallback-urls, 01-harden-token-storage, 01-add-api-key-expiration
# Status: COMPLETE

## Summary
No structured access logging exists beyond rate-limit counters in DynamoDB. There is no way to answer "who accessed what data and when" for security investigations or compliance.

## Why This Matters
- **Incident response.** If an API key is compromised, there is no way to determine what data was accessed, when, or from which IP. The only trace is DynamoDB rate-limit counters (request counts per time window), which do not record individual requests or what endpoints were hit.
- **Abuse detection.** Without access logs, patterns like credential stuffing, data scraping, or unauthorized bulk downloads cannot be identified proactively.
- **Compliance readiness.** SOC 2, GDPR, and most enterprise security requirements mandate access logging for systems handling user data. Nimbus records user screenshots, AI analyses of user workflows, and platform knowledge -- this is sensitive data.
- **Debugging.** When users report "sync isn't working" or "my MCP queries return nothing," there is no server-side trace of what happened.

## Current State

### What exists today
- **`console.error` / `console.warn` in handlers.** These go to CloudWatch Logs automatically via Lambda, but they are unstructured, inconsistent, and only triggered on errors. Normal successful requests are not logged.
- **Rate-limit DynamoDB records** (`backend/src/lib/rate-limit.ts`). Stores per-key request counts in minute/hour/day windows. No request details, no user ID, no endpoint.
- **`handleError` in `backend/src/lib/response.ts:78-93`.** Logs server errors (5xx) with code, message, and stack. Logs client errors (4xx) with code and message. Does not log the request path, user ID, or IP.
- **`ApiUsage` model in Prisma schema.** Tracks Grok AI API usage (tokens, costs), not HTTP access to the Nimbus backend.

### What is NOT logged
- Successful API requests (200, 201, 204)
- Which user made the request (userId)
- Which endpoint was called (HTTP method + path)
- Source IP address
- Request/response sizes
- Latency per request
- API key used (for MCP endpoints)

### Files with existing logging
- `backend/src/lib/response.ts` -- error-only logging
- `backend/src/handlers/config.ts` -- no access logging
- `backend/src/handlers/api-keys/create.ts` -- no access logging
- `backend/src/handlers/mcp/*.ts` -- no access logging (only rate-limit enforcement)

## Steps

### 1. Create an audit logging utility

Create `backend/src/lib/audit-log.ts`:
```typescript
/**
 * Structured audit logging for all API requests.
 * Outputs JSON to stdout, which Lambda routes to CloudWatch Logs.
 * CloudWatch Logs Insights can then query across all handlers.
 */

import type { APIGatewayProxyEvent } from 'aws-lambda'

interface AuditLogEntry {
  timestamp: string
  level: 'info' | 'warn' | 'error'
  event: string // 'api_request', 'auth_failure', 'rate_limit', 'data_access'
  userId?: string
  apiKeyHash?: string // First 8 chars of key hash for identification without exposing the full hash
  httpMethod: string
  path: string
  statusCode: number
  sourceIp: string
  userAgent?: string
  latencyMs: number
  requestId: string // Lambda request ID
  // Data-access specific
  resourceType?: string // 'capture', 'workflow', 'task', 'platform', 'analysis', 'api_key'
  resourceId?: string
  action?: string // 'read', 'create', 'update', 'delete', 'search'
  // Error specific
  errorCode?: string
  errorMessage?: string
}

export function logAuditEvent(entry: AuditLogEntry): void {
  // Output as structured JSON -- CloudWatch Logs Insights can parse this
  console.log(JSON.stringify({
    _type: 'AUDIT',
    ...entry,
  }))
}

/**
 * Extract common fields from a Lambda event.
 */
export function extractRequestContext(event: APIGatewayProxyEvent) {
  return {
    httpMethod: event.httpMethod,
    path: event.path || event.resource,
    sourceIp: event.requestContext?.identity?.sourceIp || 'unknown',
    userAgent: event.headers?.['User-Agent'] || event.headers?.['user-agent'],
    requestId: event.requestContext?.requestId || 'unknown',
  }
}
```

### 2. Add audit logging to the auth middleware

Update `backend/src/lib/auth.ts` to log every authenticated request.

In the `withAuth` wrapper (after successful authentication, before calling the handler):
```typescript
import { logAuditEvent, extractRequestContext } from './audit-log.js'

// Inside withAuth, after getting userId:
const startTime = Date.now()
const ctx = extractRequestContext(event)

try {
  const result = await handler(authenticatedEvent, context)

  logAuditEvent({
    timestamp: new Date().toISOString(),
    level: 'info',
    event: 'api_request',
    userId,
    ...ctx,
    statusCode: result.statusCode,
    latencyMs: Date.now() - startTime,
  })

  return result
} catch (error) {
  // ... existing error handling, plus:
  logAuditEvent({
    timestamp: new Date().toISOString(),
    level: 'error',
    event: 'api_request',
    userId,
    ...ctx,
    statusCode: 500,
    latencyMs: Date.now() - startTime,
    errorMessage: error instanceof Error ? error.message : 'Unknown error',
  })
  return handleError(error)
}
```

Apply the same pattern to `withApiKeyAuth`, logging the `apiKeyHash` (first 8 chars) in addition to `userId`.

### 3. Log authentication failures

In `verifyToken` and `verifyApiKey`, log failed attempts:
```typescript
// In verifyToken catch block:
logAuditEvent({
  timestamp: new Date().toISOString(),
  level: 'warn',
  event: 'auth_failure',
  httpMethod: 'unknown', // Caller should pass this
  path: 'unknown',
  sourceIp: 'unknown',
  statusCode: 401,
  requestId: 'unknown',
  latencyMs: 0,
  errorMessage: 'Token verification failed',
})
```

Better approach: pass the event to `verifyToken` so it can log source IP. Or handle this in the middleware (Step 2) by catching auth errors specifically.

### 4. Add data-access logging to sensitive endpoints

For endpoints that return user data (captures, workflows, analyses, tasks), add resource-level audit entries:

Example for MCP search handlers (`backend/src/handlers/mcp/search-tasks.ts`):
```typescript
logAuditEvent({
  timestamp: new Date().toISOString(),
  level: 'info',
  event: 'data_access',
  userId: event.auth.userId,
  apiKeyHash: apiKeyHash.substring(0, 8),
  ...extractRequestContext(event),
  statusCode: 200,
  latencyMs: Date.now() - startTime,
  resourceType: 'task',
  action: 'search',
})
```

For the AI key endpoint (`backend/src/handlers/config.ts`), log that a Grok API key was fetched:
```typescript
logAuditEvent({
  timestamp: new Date().toISOString(),
  level: 'info',
  event: 'data_access',
  userId,
  ...ctx,
  statusCode: 200,
  latencyMs: Date.now() - startTime,
  resourceType: 'config',
  action: 'read',
})
```

### 5. Set up CloudWatch Logs Insights queries

Create a reference document or saved queries for common investigations:

```
# All requests by a specific user in the last 24h
fields @timestamp, httpMethod, path, statusCode, latencyMs
| filter _type = "AUDIT" and userId = "USER_UUID"
| sort @timestamp desc
| limit 200

# All auth failures in the last hour
fields @timestamp, sourceIp, errorMessage, path
| filter _type = "AUDIT" and event = "auth_failure"
| sort @timestamp desc

# All data access via a specific API key
fields @timestamp, userId, path, resourceType, action
| filter _type = "AUDIT" and apiKeyHash = "abcd1234"
| sort @timestamp desc

# Top IPs by request count (abuse detection)
fields sourceIp
| filter _type = "AUDIT"
| stats count(*) as requests by sourceIp
| sort requests desc
| limit 20

# Slow requests (>5s)
fields @timestamp, path, latencyMs, userId
| filter _type = "AUDIT" and latencyMs > 5000
| sort latencyMs desc
```

### 6. (Optional) Configure CloudWatch log retention

By default, CloudWatch Logs never expire. Set a retention policy to control costs:

In `backend/serverless.yml`, add under `resources`:
```yaml
NimbusApiLogGroup:
  Type: AWS::Logs::LogGroup
  Properties:
    RetentionInDays: 90
```

Or set this per-function if different retention is needed for different handlers.

## Verification

1. **Deploy to dev.** Make a few API calls (create user, generate API key, search tasks).
2. **Check CloudWatch Logs.** Open the Lambda function's log group in the AWS Console. Filter for `"_type": "AUDIT"`. Confirm structured JSON entries appear with all expected fields.
3. **Test auth failure logging.** Send a request with an invalid Bearer token. Confirm an `auth_failure` entry is logged with the source IP.
4. **Run a CloudWatch Logs Insights query.** Use one of the saved queries from Step 5. Confirm results are returned and filterable.
5. **Verify no sensitive data in logs.** Confirm that logs do NOT contain:
   - Full API keys (only first 8 chars of hash)
   - JWT tokens
   - Request bodies (which may contain screenshots or personal data)
   - Grok API keys

## Estimated Effort
4-6 hours (audit log utility + integration into auth middleware + MCP handlers + CloudWatch configuration + testing)
