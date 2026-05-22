# Security Launch Tasks — Implementation Report

**Date:** 2026-02-11
**Status:** All 6 tasks implemented, tested, and verified

## Test Results

| Check | Result |
|-------|--------|
| Backend typecheck (`tsc --noEmit`) | 0 errors |
| Desktop app typecheck (`tsc --noEmit`) | 0 errors |
| Backend tests (Vitest) | 4/4 passed |
| ESLint | 0 new warnings |
| Hardcoded URL grep | 0 matches |
| Merge conflicts | None |

**Total:** 28 files changed, 621 additions, 188 deletions

---

## 1. CORS Configuration

**Files changed:**
- `backend/serverless.yml`
- `backend/src/lib/response.ts`
- `backend/src/lib/auth.ts`
- `backend/src/handlers/config.ts`

**What was done:**
- Replaced `'*'` wildcard with configurable `ALLOWED_ORIGIN` (defaults to `http://localhost:3000`)
- Fixed CORS spec violation: `Access-Control-Allow-Credentials: true` is now conditional (excluded when origin is `*`)
- Centralized CORS headers into `response.ts` — eliminated 4 duplicate header definitions across `auth.ts` and `config.ts`
- API Gateway error responses (4XX/5XX) now use the same configured origin instead of hardcoded `'*'`

---

## 2. Hardcoded Fallback URLs Removed

**Files changed:**
- `src/main/config.ts` (new)
- `src/main/ipc-handlers.ts`
- `src/main/sync/api-client.ts`
- `src/main/sync/types.ts`
- `src/main/sync/service.ts`
- `src/main/index.ts`
- `.env.example`

**What was done:**
- Created centralized `getApiBaseUrl()` in `src/main/config.ts` — returns empty string + logs warning if `API_BASE_URL` is missing (no hardcoded fallback)
- Removed hardcoded `[api-id].execute-api.us-east-2.amazonaws.com/dev/` dev URL from `ipc-handlers.ts`
- Removed `api.nimbusai.cloud` placeholder from `src/main/sync/types.ts` (now defaults to empty string)
- Removed hardcoded staging AWS URL from `packages/mcp-server/src/api-client.ts` — now uses `api.nimbusai.cloud/mcp/v1` (the production custom domain)
- Sync service gracefully disables itself when URL not configured
- Startup warning logged if `API_BASE_URL` is unset
- `.env.example` updated to mark `API_BASE_URL` as required with a template URL

**Verification:** `grep -r "\\[api-id\\]" src/ packages/` returns 0 matches. No dev AWS URLs remain in codebase.

---

## 3. Token Storage Hardened

**Files changed:**
- `src/main/auth/token-storage.ts`
- `src/main/ipc-handlers.ts`
- `src/preload/index.ts`
- `src/preload/index.d.ts`
- `src/renderer/components/layout/InsecureStorageBanner.tsx` (new)
- `src/renderer/components/layout/AppLayout.tsx`
- `src/renderer/components/layout/index.ts`

**What was done:**
- Tokens stored without safeStorage are now prefixed with `UNSAFE:` for identification
- One-time warning logged to console when safeStorage is unavailable
- Updated electron-store encryption key comment: "obfuscation only — not a security boundary"
- Added `isTokenStorageSecure()` function exposed via IPC (`auth:is-storage-secure`)
- Preload bridge updated so renderer can query storage security status
- Renderer warning banner (`InsecureStorageBanner`) shown below titlebar when safeStorage is unavailable — dismissible, warns user to install a system keyring
- Fully backward compatible — existing stored tokens (plain base64 or safeStorage-encrypted) still readable

**Note:** macOS (Keychain) and Windows (DPAPI) always have safeStorage available. This is a safety net for Linux edge cases only.

---

## 4. API Key Expiration

**Files changed:**
- `backend/src/handlers/api-keys/create.ts`
- `backend/src/handlers/api-keys/list.ts`
- `backend/src/lib/validation.ts`
- `src/main/ipc-handlers.ts`
- `prisma/migrations/set_api_key_expiry/migration.sql` (new)

**What was done:**
- **Default TTL: 365 days (1 year)** — applied when `expiresAt` not provided in create request
- **Max TTL: 730 days (2 years)** — requests beyond this rejected with `BadRequestError`
- Zod validation schema updated with max TTL refine check
- `isExpiringSoon` boolean added to list endpoint response (true if expiring within 30 days)
- Desktop app now sends 1-year expiry when generating MCP keys via IPC
- Migration SQL created to set 1-year expiry on existing active keys with null expiry

---

## 5. Audit Logging

**Files changed:**
- `backend/src/lib/audit-log.ts` (new)
- `backend/src/lib/auth.ts`
- `backend/src/handlers/config.ts`
- `backend/src/handlers/mcp/search-tasks.ts`
- `backend/src/handlers/mcp/search-platforms.ts`
- `backend/src/handlers/mcp/search-workflows.ts`
- `backend/src/handlers/mcp/search-analyses.ts`
- `backend/src/handlers/mcp/get-task.ts`
- `backend/src/handlers/mcp/get-platform.ts`
- `backend/src/handlers/mcp/get-workflow-steps.ts`
- `backend/src/handlers/mcp/ask-user.ts`

**What was done:**
- Created `audit-log.ts` with `AuditLogEntry` interface, `logAuditEvent()`, and `extractRequestContext()` helper
- Structured JSON logs output to stdout with `_type: 'AUDIT'` prefix (CloudWatch Logs Insights queryable)
- `withAuth` middleware: logs every authenticated request (info), handler errors (error), and auth failures (warn)
- `withApiKeyAuth` middleware: same pattern, plus includes `apiKeyPrefix` for identification
- All 8 MCP handlers: `data_access` events logged with `resourceType` and `action`
- Config handler: logs when AI API key is fetched

**Never logged:** Full API keys, JWT tokens, request bodies (may contain screenshots), Grok/Gemini API keys.

---

## 6. Grok + Gemini Keys to SSM Parameter Store

**Files changed:**
- `backend/src/lib/ssm.ts` (new)
- `backend/serverless.yml`
- `backend/src/handlers/config.ts`
- `backend/package.json` (added `@aws-sdk/client-ssm`)
- `.env.example`

**What was done:**
- Created SSM helper (`ssm.ts`) with `getSecureParameter()` and 5-minute in-memory cache
- Removed `GROK_API_KEY` plain-text env var from `serverless.yml` `provider.environment`
- Added `GROK_API_KEY_SSM_PATH` and `GEMINI_API_KEY_SSM_PATH` as non-secret env vars
- IAM permission scoped to `arn:aws:ssm:${Region}:${Account}:parameter/nimbus/${stage}/*`
- Config handler now supports `?provider=grok|gemini` query parameter (defaults to `grok` for backward compatibility)
- `PROVIDER_SSM_PATHS` map routes provider name to correct SSM path env var
- `.env.example` updated with SSM creation instructions for both providers

---

## Before You Deploy — Manual Steps Required

### 1. Create SSM parameters in AWS

```bash
# Grok
aws ssm put-parameter \
  --name "/nimbus/dev/grok-api-key" \
  --type "SecureString" \
  --value "xai-YOUR-KEY-HERE" \
  --region us-east-2

# Gemini
aws ssm put-parameter \
  --name "/nimbus/dev/gemini-api-key" \
  --type "SecureString" \
  --value "YOUR-GEMINI-KEY-HERE" \
  --region us-east-2
```

Repeat for staging/prod with the appropriate stage prefix.

### 2. Set `ALLOWED_ORIGIN` environment variable

```bash
# For dev
ALLOWED_ORIGIN=http://localhost:3000
# For staging
ALLOWED_ORIGIN=https://staging.nimbusai.cloud
# For production
ALLOWED_ORIGIN=https://app.nimbusai.cloud
```

### 3. Run the API key expiry migration

```sql
UPDATE api_keys
SET expires_at = NOW() + INTERVAL '365 days'
WHERE expires_at IS NULL AND status = 'active';
```

### 4. Ensure `API_BASE_URL` is set in `.env`

The desktop app will now refuse to sync and show a clear error if this is missing. Set it to your API Gateway URL.
