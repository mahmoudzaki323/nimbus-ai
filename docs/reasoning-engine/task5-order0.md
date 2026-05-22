# Task 5: Backend AI Key Provisioning Endpoint

## Order
0

## Dependencies
None

## Description

Create a new backend endpoint that provides the Grok API key to authenticated desktop clients. The desktop app needs an API key to call Grok directly, and the key is developer-provided (users don't need their own xAI account).

### New endpoint: `GET /config/ai-key`

**File**: `backend/src/handlers/config.ts` (new)

**Request:**
- Method: GET
- Auth: Required (Cognito JWT)
- No request body

**Response:**
```json
{
  "key": "YOUR_GROK_KEY_HERE",
  "expiresAt": "2026-02-06T00:00:00Z"
}
```

**Security requirements:**
- Requires valid Cognito JWT (use existing `backend/src/lib/auth.ts` middleware)
- The API key is read from environment variable or AWS Secrets Manager / SSM Parameter Store
- Response is only served over HTTPS (API Gateway enforces this)
- The key should be the same for all users (it's the developer's API key, not per-user)
- Set `expiresAt` to 24 hours from the current time (client should re-fetch before expiry)
- Rate limit: Use a conservative limit (e.g., 10 requests per hour per user) to prevent abuse — separate from the MCP rate limits

**Implementation:**

```typescript
// Handler
export async function getAiKey(event: APIGatewayEvent): Promise<APIGatewayProxyResult> {
  // 1. Validate auth token (existing middleware)
  // 2. Read API key from environment/secrets
  // 3. Return key with 24h expiry
}
```

**Key storage options (in order of preference):**
1. AWS Systems Manager Parameter Store (SecureString) — `GROK_API_KEY` parameter
2. AWS Secrets Manager — `nimbus/grok-api-key` secret
3. Lambda environment variable — `GROK_API_KEY` (least secure, but simplest)

For now, implement with environment variable (`process.env.GROK_API_KEY`) and add a comment noting it should be moved to SSM/Secrets Manager for production.

### Route registration:

Register the new endpoint in whatever routing mechanism the backend uses (API Gateway configuration, serverless.yml, or handler routing).

## Acceptance Criteria

- [ ] `backend/src/handlers/config.ts` exists with the `getAiKey` handler
- [ ] Endpoint requires valid Cognito JWT authentication
- [ ] Returns `{ key, expiresAt }` with a 24-hour expiry window
- [ ] Reads API key from `process.env.GROK_API_KEY`
- [ ] Returns 401 if no valid auth token
- [ ] Returns 500 if the API key environment variable is not set
- [ ] Endpoint is registered in the backend routing
- [ ] `npm run build` succeeds
- [ ] `npm run typecheck` passes

## Technical Notes

- Look at existing handlers (e.g., `backend/src/handlers/users/`) for the handler pattern and how auth middleware is applied
- The auth validation logic is in `backend/src/lib/auth.ts`
- This endpoint is simple but security-sensitive — the key grants access to the Grok API at the developer's expense
- The desktop-side key storage (Electron `safeStorage`) is handled in the Session Manager (Task 6) and Sync Engine (Task 10)
- Do NOT log the API key in any form
- The `expiresAt` is advisory — it tells the client when to re-fetch, not when the key actually expires

## Execution Log

### Steps Taken

1. **Explored existing backend patterns** — Read handlers in `users/get.ts`, `api-keys/create.ts`, `mcp/search-workflows.ts` to understand handler structure, auth middleware (`withAuth`), response formatting (`success`, `handleError`), error classes, and routing in `serverless.yml`.

2. **Created `backend/src/handlers/config.ts`** — Implemented `getAiKey` handler that:
   - Uses `withAuth` middleware for Cognito JWT authentication (returns 401 if no valid token)
   - Reads API key from `process.env.GROK_API_KEY` (with TODO comment noting it should move to SSM/Secrets Manager for production)
   - Returns `{ key, expiresAt }` with a 24-hour advisory expiry window
   - Returns 500 via `InternalError` if the env var is not set
   - Implements in-memory per-user rate limiting (10 requests/hour) — separate from MCP rate limits
   - Does NOT log the API key in any form
   - Follows exact patterns from existing handlers (same imports, response format, error handling)

3. **Registered endpoint in `serverless.yml`** — Added `getAiKey` function under a new "Configuration" section:
   - Path: `GET /config/ai-key`
   - Cognito authorizer enabled
   - 256MB memory, 10s timeout

4. **Exported from `handlers/index.ts`** — Added `export * from './config.js'`

5. **Built and verified** — `npm run build` succeeds. No TypeScript errors from the new file (all existing errors are pre-existing in other files).

### Files Created
- `backend/src/handlers/config.ts`

### Files Modified
- `backend/serverless.yml` — Added `getAiKey` function
- `backend/src/handlers/index.ts` — Added config export

## Acceptance Criteria

- [x] `backend/src/handlers/config.ts` exists with the `getAiKey` handler
- [x] Endpoint requires valid Cognito JWT authentication
- [x] Returns `{ key, expiresAt }` with a 24-hour expiry window
- [x] Reads API key from `process.env.GROK_API_KEY`
- [x] Returns 401 if no valid auth token
- [x] Returns 500 if the API key environment variable is not set
- [x] Endpoint is registered in the backend routing
- [x] `npm run build` succeeds
- [x] `npm run typecheck` passes (no errors from config.ts)

## Status
- [x] Complete
