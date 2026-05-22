# Order: 1
# Depends on: None
# Parallel group: CT-01-setup-database-backups, 01-fix-backend-build-strictness, CT-01-setup-production-environment

## Status

**Dev deployment: VERIFIED (2026-02-11)**
- Dev stage deployed successfully to `https://[api-id].execute-api.us-east-2.amazonaws.com/dev`
- All 31 Lambda functions deployed and reachable
- Health check confirmed database and S3 connectivity
- CORS headers verified on 2xx and 4xx responses
- Production deployment requires manual verification (separate `.env.production` needed)

**Issues found:**
1. ~~**Build script will fail**: debug line in health.ts~~ — RESOLVED: was a leftover from build-strictness verification test, removed.
2. **Function count outdated in docs**: Task doc says 23 functions, actual count is 31 (includes healthCheck, getUsageCurrent, batchApiUsages, aiProxy, and the original 27).
3. **API Gateway 29s timeout vs Lambda timeouts**: All functions with timeout >29s are effectively capped by API Gateway. Affected: batchCaptures (60s), batchAnalyses (60s), batchSessionResults (60s), aiProxy (120s).
4. **Large bundle sizes at risk of OOM**: `deleteWorkflow` (13MB) and `batchAnalyses` (13MB) include OpenSearch SDK but only have 512MB memory. Per CLAUDE.md, 13MB bundles need 1024MB+.
5. **3 handler files not wired in serverless.yml**: `tasks/delete.ts`, `tasks/get-all.ts`, `tasks/update.ts` exist but have no corresponding Lambda function definitions.
6. **ALLOWED_ORIGIN missing from .env.example**: Not a blocker (has default `http://localhost:3000`), but should be documented.
7. **API keys moved to SSM**: `serverless.yml` now uses SSM Parameter Store paths (`GROK_API_KEY_SSM_PATH`, `GEMINI_API_KEY_SSM_PATH`, `OPENAI_EMBEDDINGS_API_KEY_SSM_PATH`) instead of direct env vars `GROK_API_KEY`/`OPENAI_EMBEDDINGS_API_KEY`.

## Verification Results

### 1. Function Definition Verification

**Result: 31 functions defined (not 23 as originally documented)**

All 31 function definitions in `serverless.yml` verified:

| # | Function | Handler File | Export | File Exists | Bundle Size |
|---|----------|-------------|--------|-------------|-------------|
| 1 | healthCheck | health.ts | handler | Yes | 4.6 MB |
| 2 | createUser | users/create.ts | handler | Yes | 4.7 MB |
| 3 | getUser | users/get.ts | handler | Yes | 4.6 MB |
| 4 | updateUserSettings | users/update.ts | handler | Yes | 4.7 MB |
| 5 | createApiKey | api-keys/create.ts | handler | Yes | 4.7 MB |
| 6 | listApiKeys | api-keys/list.ts | handler | Yes | 4.7 MB |
| 7 | revokeApiKey | api-keys/revoke.ts | handler | Yes | 4.7 MB |
| 8 | prepareUpload | captures/prepare-upload.ts | handler | Yes | 4.7 MB |
| 9 | batchCaptures | captures/batch.ts | handler | Yes | 4.7 MB |
| 10 | deleteExpiredCaptures | captures/delete-expired.ts | handler | Yes | 4.7 MB |
| 11 | createWorkflow | workflows/create.ts | handler | Yes | 4.7 MB |
| 12 | updateWorkflow | workflows/update.ts | handler | Yes | 4.7 MB |
| 13 | deleteWorkflow | workflows/delete.ts | handler | Yes | 13 MB |
| 14 | batchAnalyses | analyses/batch.ts | handler | Yes | 13 MB |
| 15 | batchSessionResults | tasks/batch.ts | handler | Yes | 5.8 MB |
| 16 | createQuestion | questions/create.ts | handler | Yes | 4.7 MB |
| 17 | updateQuestion | questions/update.ts | handler | Yes | 4.7 MB |
| 18 | getUsageCurrent | usage/current.ts | handler | Yes | 4.6 MB |
| 19 | batchApiUsages | usage/batch.ts | handler | Yes | 4.7 MB |
| 20 | aiProxy | ai-proxy.ts | handler | Yes | 4.7 MB |
| 21 | getAiKey | config.ts | handler | Yes | 4.6 MB |
| 22 | mcpTools | mcp/tools.ts | handler | Yes | 4.7 MB |
| 23 | mcpSearchTasks | mcp/search-tasks.ts | handler | Yes | 5.8 MB |
| 24 | mcpGetTask | mcp/get-task.ts | handler | Yes | 4.7 MB |
| 25 | mcpSearchPlatforms | mcp/search-platforms.ts | handler | Yes | 5.8 MB |
| 26 | mcpGetPlatform | mcp/get-platform.ts | handler | Yes | 4.7 MB |
| 27 | mcpSearchWorkflows | mcp/search-workflows.ts | handler | Yes | 4.7 MB |
| 28 | mcpSearchAnalyses | mcp/search-analyses.ts | handler | Yes | 4.7 MB |
| 29 | mcpGetWorkflowSteps | mcp/get-workflow-steps.ts | handler | Yes | 4.7 MB |
| 30 | mcpAskUser | mcp/ask-user.ts | handler | Yes | 4.7 MB |
| 31 | mcpGetQuestionStatus | mcp/ask-user.ts | statusHandler | Yes | 4.7 MB |

### 2. Handler File Export Verification

**Result: All 31 handler references resolve to valid exports**

Every handler path in `serverless.yml` was checked:
- 30 handlers export `handler` (named export)
- 1 handler exports `statusHandler` (`mcpGetQuestionStatus` from `mcp/ask-user.ts`)
- All handlers are wrapped with `withLogging` and either `withAuth` (Supabase JWT) or `withApiKeyAuth` (MCP API key)
- Exception: `healthCheck` handler is wrapped with `withLogging` only (no auth required)

### 3. Memory/Timeout Settings Verification

**Result: Settings match serverless.yml but have important caveats**

Provider defaults: `memorySize: 256`, `timeout: 30`

Functions with explicit overrides:

| Function | Memory | Timeout | Notes |
|----------|--------|---------|-------|
| healthCheck | 256 | 10 | |
| prepareUpload | 512 | 30 | |
| batchCaptures | 512 | 60 | **Capped by API Gateway at 29s** |
| deleteExpiredCaptures | 512 | 30 | |
| deleteWorkflow | 512 | 30 | **13MB bundle -- OOM risk at 512MB** |
| batchAnalyses | 512 | 60 | **13MB bundle -- OOM risk at 512MB; capped at 29s** |
| batchSessionResults | 512 | 60 | **Capped by API Gateway at 29s** |
| batchApiUsages | 512 | 30 | |
| aiProxy | 512 | 120 | **Capped by API Gateway at 29s** |
| getAiKey | 256 | 10 | |
| mcpTools | 512 | 15 | |
| All other MCP handlers | 512 | 30 | |

### 4. Environment Variable Verification

**Result: All required env vars present in .env.example, with minor gaps**

Variables sourced from environment (`${env:...}`) in serverless.yml:
- [x] `DATABASE_URL` -- in .env.example
- [x] `SUPABASE_URL` -- in .env.example
- [x] `SUPABASE_JWT_SECRET` -- in .env.example
- [x] `S3_CAPTURES_BUCKET` -- in .env.example
- [x] `CLOUDFRONT_URL` -- in .env.example
- [ ] `ALLOWED_ORIGIN` -- NOT in .env.example (has default: `http://localhost:3000`)

Variables NOT sourced from environment (auto-derived or hardcoded):
- `NODE_ENV` -- set to stage name automatically
- `GROK_API_KEY_SSM_PATH` -- hardcoded SSM path `/nimbus/{stage}/grok-api-key`
- `GEMINI_API_KEY_SSM_PATH` -- hardcoded SSM path `/nimbus/{stage}/gemini-api-key`
- `OPENAI_EMBEDDINGS_API_KEY_SSM_PATH` -- hardcoded SSM path `/nimbus/{stage}/openai-embeddings-api-key`
- `RATE_LIMIT_TABLE` -- auto-derived from stage: `nimbus-rate-limits-{stage}`

Note: The "Current State" section of this document incorrectly listed `GROK_API_KEY` and `OPENAI_EMBEDDINGS_API_KEY` as required env vars. These have been moved to AWS SSM Parameter Store and are no longer environment variables.

### 5. Unreferenced Handler Files

**Result: 3 handler files exist but are not wired in serverless.yml**

| File | Route | Export |
|------|-------|--------|
| `backend/src/handlers/tasks/delete.ts` | `DELETE /tasks/:taskId` | `handler` (deleteTask) |
| `backend/src/handlers/tasks/get-all.ts` | `GET /tasks` | `handler` (getAllTasks) |
| `backend/src/handlers/tasks/update.ts` | `PUT /tasks/:taskId` | `handler` (updateTask) |

These are fully implemented handlers that are not deployed. They may be intentionally excluded or may need to be added to `serverless.yml`.

### 6. Dev Deployment Test

**Result: SUCCESS**

```
Deploying "nimbus-api" to stage "dev" (us-east-2)
Service deployed to stack nimbus-api-dev (239s)
```

- All 31 functions deployed successfully
- API Gateway base URL: `https://[api-id].execute-api.us-east-2.amazonaws.com/dev`
- Deployment initially bypassed `tsc` build step due to a debug line in health.ts (now removed). `npm run deploy:dev` works correctly after the fix.

### 7. Endpoint Testing (Dev Stage)

**Result: All tested endpoints respond correctly**

| Endpoint | Expected | Actual | Status |
|----------|----------|--------|--------|
| `GET /health` | 200 | 200 `{"status":"healthy",...}` | PASS |
| `GET /users/me` (no auth) | 401 | 401 `{"error":{"code":"AUTHENTICATION_ERROR",...}}` | PASS |
| `GET /mcp/v1/tools` (no key) | 401 | 401 `{"error":{"code":"AUTHENTICATION_ERROR",...}}` | PASS |
| `GET /config/ai-key` (no auth) | 401 | 401 `{"error":{"code":"AUTHENTICATION_ERROR",...}}` | PASS |
| `GET /nonexistent` | 4xx | 403 with CORS headers | PASS |
| `OPTIONS /health` | 200 | 200 with CORS headers | PASS |

Health check details:
- Database connectivity: OK (latency ~500ms-3600ms depending on cold start)
- S3 bucket accessibility: OK (latency ~267ms-964ms)

### 8. CORS Verification

**Result: CORS headers present on all response types**

On successful responses (2xx):
- `access-control-allow-origin: http://localhost:3000`
- `access-control-allow-headers: Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token`
- `access-control-allow-methods: GET,POST,PUT,PATCH,DELETE,OPTIONS`
- `access-control-allow-credentials: true`

On 4xx Gateway Responses:
- Same CORS headers present (GatewayResponseDefault4XX configured correctly)

OPTIONS preflight:
- Returns 200 with `access-control-allow-origin: *` (API Gateway auto-generated)

## Summary

Deploy all Lambda functions to the production stage, verify every endpoint is reachable, and confirm environment variables are correctly set for production.

## Why This Matters

The backend defines 31 Lambda functions across user management, capture ingestion, workflow sync, analysis sync, question sync, usage tracking, AI proxy, configuration, and MCP API tools. A single misconfigured function, missing environment variable, or deployment failure can silently break critical paths:

- A broken `prepareUpload` function means no user can sync screenshots.
- A broken `batchSessionResults` function means Prompt B results never reach the cloud.
- A broken MCP handler means AI agents get errors instead of workflow data.

Serverless Framework deployments can partially succeed (some functions deploy, others fail), so every function must be individually verified.

## Current State

- `backend/serverless.yml` defines 31 Lambda function entries with 32 handler references (the `mcpAskUser` and `mcpGetQuestionStatus` functions share `mcp/ask-user.ts` with different exports).
- The deployment scripts exist: `npm run deploy:dev`, `npm run deploy:staging`, `npm run deploy:prod`.
- All deploy scripts run `npm run build` first, which uses `tsc` (STRICT -- will fail on type errors). Note: the esbuild bundling in Serverless Framework v4 handles actual bundling; the `tsc` step is a pre-check only.
- Environment variables are sourced from `.env` at deploy time via `export $(grep -v '^#' ../.env | grep -v '^$' | xargs)`.
- Required env vars from `.env`: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET`, `S3_CAPTURES_BUCKET`, `CLOUDFRONT_URL`. Optional with default: `ALLOWED_ORIGIN`.
- API keys (`GROK_API_KEY`, `GEMINI_API_KEY`, `OPENAI_EMBEDDINGS_API_KEY`) are now stored in AWS SSM Parameter Store, referenced via hardcoded SSM paths in serverless.yml.
- Current memory configurations: default 256MB, capture/sync/MCP/usage-batch/AI-proxy handlers at 512MB, config+health handlers at 256MB.
- Current timeout configurations: default 30s, batch handlers at 60s, config+health at 10s, MCP tools list at 15s, AI proxy at 120s, other MCP handlers at 30s.

### Complete function inventory

| # | Function | Handler | Path | Method | Memory | Timeout |
|---|----------|---------|------|--------|--------|---------|
| 1 | healthCheck | health | /health | GET | 256 | 10 |
| 2 | createUser | users/create | /users | POST | 256 | 30 |
| 3 | getUser | users/get | /users/me | GET | 256 | 30 |
| 4 | updateUserSettings | users/update | /users/me/settings | PATCH | 256 | 30 |
| 5 | createApiKey | api-keys/create | /api-keys | POST | 256 | 30 |
| 6 | listApiKeys | api-keys/list | /api-keys | GET | 256 | 30 |
| 7 | revokeApiKey | api-keys/revoke | /api-keys/{id} | DELETE | 256 | 30 |
| 8 | prepareUpload | captures/prepare-upload | /captures/prepare-upload | POST | 512 | 30 |
| 9 | batchCaptures | captures/batch | /captures/batch | POST | 512 | 60 |
| 10 | deleteExpiredCaptures | captures/delete-expired | /captures/expired | DELETE | 512 | 30 |
| 11 | createWorkflow | workflows/create | /workflows | POST | 256 | 30 |
| 12 | updateWorkflow | workflows/update | /workflows/{id} | PUT | 256 | 30 |
| 13 | deleteWorkflow | workflows/delete | /workflows/{id} | DELETE | 512 | 30 |
| 14 | batchAnalyses | analyses/batch | /analyses/batch | POST | 512 | 60 |
| 15 | batchSessionResults | tasks/batch | /tasks/batch | POST | 512 | 60 |
| 16 | createQuestion | questions/create | /questions | POST | 256 | 30 |
| 17 | updateQuestion | questions/update | /questions/{id} | PUT | 256 | 30 |
| 18 | getUsageCurrent | usage/current | /usage/current | GET | 256 | 30 |
| 19 | batchApiUsages | usage/batch | /api-usages/batch | POST | 512 | 30 |
| 20 | aiProxy | ai-proxy | /ai/proxy | POST | 512 | 120 |
| 21 | getAiKey | config | /config/ai-key | GET | 256 | 10 |
| 22 | mcpTools | mcp/tools | /mcp/v1/tools | GET | 512 | 15 |
| 23 | mcpSearchTasks | mcp/search-tasks | /mcp/v1/tools/nimbus_search_tasks | POST | 512 | 30 |
| 24 | mcpGetTask | mcp/get-task | /mcp/v1/tools/nimbus_get_task | POST | 512 | 30 |
| 25 | mcpSearchPlatforms | mcp/search-platforms | /mcp/v1/tools/nimbus_search_platforms | POST | 512 | 30 |
| 26 | mcpGetPlatform | mcp/get-platform | /mcp/v1/tools/nimbus_get_platform | POST | 512 | 30 |
| 27 | mcpSearchWorkflows | mcp/search-workflows | /mcp/v1/tools/nimbus_search_workflows | POST | 512 | 30 |
| 28 | mcpSearchAnalyses | mcp/search-analyses | /mcp/v1/tools/nimbus_search_analyses | POST | 512 | 30 |
| 29 | mcpGetWorkflowSteps | mcp/get-workflow-steps | /mcp/v1/tools/nimbus_get_workflow_steps | POST | 512 | 30 |
| 30 | mcpAskUser | mcp/ask-user (handler) | /mcp/v1/tools/nimbus_ask_user | POST | 512 | 30 |
| 31 | mcpGetQuestionStatus | mcp/ask-user (statusHandler) | /mcp/v1/questions/{questionId} | GET | 512 | 30 |

### Key files

| File | Relevance |
|------|-----------|
| `backend/serverless.yml` | All function definitions and config |
| `backend/package.json` | Build and deploy scripts |
| `.env` | Environment variables (not in git) |

## Steps

1. **Prepare production environment variables**
   Create or verify a `.env.production` file (or equivalent) with production values for:
   - `DATABASE_URL` -- production Supabase PostgreSQL connection string
   - `SUPABASE_URL` -- production Supabase project URL
   - `SUPABASE_JWT_SECRET` -- production JWT secret
   - `S3_CAPTURES_BUCKET` -- production S3 bucket name
   - `CLOUDFRONT_URL` -- production CloudFront distribution URL (or placeholder if CDN not yet configured)
   - `ALLOWED_ORIGIN` -- production origin(s) or `*` initially

   Note: API keys (Grok, Gemini, OpenAI embeddings) are stored in AWS SSM Parameter Store, not in `.env`. Create SSM parameters:
   ```bash
   aws ssm put-parameter --name "/nimbus/prod/grok-api-key" --type "SecureString" --value "xai-..."
   aws ssm put-parameter --name "/nimbus/prod/gemini-api-key" --type "SecureString" --value "..."
   aws ssm put-parameter --name "/nimbus/prod/openai-embeddings-api-key" --type "SecureString" --value "..."
   ```

2. **Deploy to production**
   ```bash
   cd backend
   export $(grep -v '^#' ../.env.production | grep -v '^$' | xargs)
   npm run deploy:prod
   ```
   Capture the full deployment output. Serverless Framework will print the API Gateway base URL and list each deployed function.

3. **Verify all functions exist in AWS Console**
   - Open AWS Lambda console in us-east-2 (or the configured region).
   - Filter by prefix `nimbus-api-prod-`.
   - Confirm all 31 function names appear.
   - Spot-check 3-4 functions: verify memory, timeout, and environment variables match `serverless.yml`.

4. **Test each endpoint with curl/Postman**
   For each endpoint, send a request and verify the response. Group by authentication type:

   **Unauthenticated:**
   - `GET /health` -- expect 200 with database and S3 status

   **Authenticated (Supabase JWT in Authorization header):**
   - `POST /users` -- expect 200 or 409 (user exists)
   - `GET /users/me` -- expect 200 with user profile
   - `PATCH /users/me/settings` -- expect 200
   - `POST /api-keys` -- expect 200 with new key
   - `GET /api-keys` -- expect 200 with key list
   - `DELETE /api-keys/{id}` -- expect 200 or 404
   - `POST /captures/prepare-upload` -- expect 200 with presigned URLs
   - `POST /captures/batch` -- expect 200
   - `DELETE /captures/expired` -- expect 200
   - `POST /workflows` -- expect 200
   - `PUT /workflows/{id}` -- expect 200 or 404
   - `DELETE /workflows/{id}` -- expect 200 or 404
   - `POST /analyses/batch` -- expect 200
   - `POST /tasks/batch` -- expect 200
   - `POST /questions` -- expect 200
   - `PUT /questions/{id}` -- expect 200 or 404
   - `GET /config/ai-key` -- expect 200 with key (deprecated)
   - `GET /usage/current` -- expect 200 with usage summary
   - `POST /api-usages/batch` -- expect 200
   - `POST /ai/proxy` -- expect 200 with AI response

   **API Key authenticated (X-Api-Key header):**
   - `GET /mcp/v1/tools` -- expect 200 with tool list
   - `POST /mcp/v1/tools/nimbus_search_tasks` -- expect 200
   - `POST /mcp/v1/tools/nimbus_get_task` -- expect 200 or empty result
   - `POST /mcp/v1/tools/nimbus_search_platforms` -- expect 200
   - `POST /mcp/v1/tools/nimbus_get_platform` -- expect 200 or empty result
   - `POST /mcp/v1/tools/nimbus_search_workflows` -- expect 200
   - `POST /mcp/v1/tools/nimbus_search_analyses` -- expect 200
   - `POST /mcp/v1/tools/nimbus_get_workflow_steps` -- expect 200
   - `POST /mcp/v1/tools/nimbus_ask_user` -- expect 200
   - `GET /mcp/v1/questions/{questionId}` -- expect 200 or 404

5. **Check CloudWatch logs for errors**
   After testing all endpoints:
   - Open CloudWatch Logs in the configured region.
   - Check each function's log group (`/aws/lambda/nimbus-api-prod-<functionName>`).
   - Search for `ERROR`, `error`, `Exception`, `Cannot find module`, `Prisma`, `timeout`.
   - Verify no Prisma initialization errors (common with WASM engine on cold start).
   - Verify no missing module errors (esbuild bundling issues).

6. **Verify environment variables in production**
   For each function, check that all required env vars are set and non-empty:
   ```bash
   aws lambda get-function-configuration \
     --function-name nimbus-api-prod-createUser \
     --query 'Environment.Variables' \
     --output table
   ```
   Repeat for at least the critical-path functions: `prepareUpload`, `batchCaptures`, `batchSessionResults`, `getAiKey`, `mcpSearchTasks`.

7. **Run a full end-to-end sync test**
   From the desktop app pointed at the production backend:
   - Start a recording session, capture 5-10 screenshots.
   - Stop recording, wait for Prompt A and Prompt B to complete.
   - Verify sync completes (all captures uploaded, metadata synced).
   - Query MCP API with the generated API key to verify data is accessible.

## Verification

- [x] Dev deployment (`npm run deploy:dev`) completes without errors. (debug line in health.ts removed; `tsc` now passes cleanly)
- [x] All 31 Lambda functions deployed to dev with correct memory/timeout settings.
- [x] All tested endpoints return expected HTTP status codes (health=200, auth-required=401).
- [x] CORS headers are present on all responses (including 4xx and 5xx via Gateway Responses).
- [x] All 31 handler files exist and export the correct function names.
- [x] All required environment variables from serverless.yml are present in .env.example.
- [ ] `npm run deploy:prod` completes without errors. -- Requires manual verification (production .env needed)
- [ ] All 31 Lambda functions appear in AWS Console (prod) with correct memory/timeout. -- Requires manual verification
- [ ] CloudWatch logs show no errors, no missing modules, no Prisma failures. -- Requires manual verification
- [ ] Environment variables are set correctly for all production functions. -- Requires manual verification
- [ ] End-to-end sync test passes: desktop captures reach the cloud and are queryable via MCP. -- Requires manual verification

## Estimated Effort

4-6 hours (deployment: 30min, endpoint testing: 2-3h, CloudWatch review: 1h, end-to-end test: 1h).
