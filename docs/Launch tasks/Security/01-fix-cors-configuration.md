# Order: 1
# Depends on: None
# Parallel group: 01-remove-hardcoded-fallback-urls, 01-harden-token-storage, 01-add-api-key-expiration, 01-add-audit-logging
# Status: COMPLETE

## Summary
CORS defaults to `'*'` across the entire backend, allowing any origin to make authenticated requests.

## Why This Matters
An open CORS policy (`*`) means any website can make cross-origin requests to the Nimbus API from a user's browser. If a user is authenticated (e.g., via a browser-based admin panel in the future), a malicious site could issue API calls on their behalf. While the current threat surface is limited because the primary client is an Electron desktop app (which uses `net.request` and is not subject to browser CORS), locking down CORS is a defense-in-depth measure and is required before any web-based client is introduced.

**Important nuance:** Electron's `net.request` module does NOT send an `Origin` header, so CORS headers are irrelevant for desktop-to-API calls. The MCP server also uses direct HTTP (no browser). This means the real risk is future web clients or browser-based testing tools. The fix must not break the desktop app.

## Current State

CORS is set to wildcard `'*'` in 6 locations across 4 files:

1. **`backend/serverless.yml:23`** -- Environment variable default:
   ```yaml
   ALLOWED_ORIGIN: ${env:ALLOWED_ORIGIN, '*'}
   ```

2. **`backend/src/lib/response.ts:9`** -- Response helper used by ALL handlers:
   ```typescript
   'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
   ```

3. **`backend/src/lib/auth.ts:186`** -- `withAuth` middleware OPTIONS handler:
   ```typescript
   'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
   ```

4. **`backend/src/lib/auth.ts:289`** -- `withApiKeyAuth` middleware OPTIONS handler:
   ```typescript
   'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
   ```

5. **`backend/src/handlers/config.ts:74`** -- Rate-limit 429 response:
   ```typescript
   'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
   ```

6. **`backend/serverless.yml:372,384`** -- API Gateway error responses (hardcoded, not using env var):
   ```yaml
   gatewayresponse.header.Access-Control-Allow-Origin: "'*'"
   ```

## Steps

### Option A: Lock down CORS for web clients (recommended if a web dashboard exists or is planned)

1. **Set `ALLOWED_ORIGIN` environment variable for each deployment stage.**

   In the deployment environment (`.env` file or CI/CD secrets):
   ```bash
   # For dev
   ALLOWED_ORIGIN=http://localhost:3000
   # For staging
   ALLOWED_ORIGIN=https://staging.nimbusai.cloud
   # For production
   ALLOWED_ORIGIN=https://app.nimbusai.cloud
   ```

2. **Update `backend/serverless.yml:23`** -- Remove the `'*'` fallback so a missing env var causes an explicit error rather than silently opening CORS:
   ```yaml
   ALLOWED_ORIGIN: ${env:ALLOWED_ORIGIN}
   ```
   If a default is truly needed during local dev, use the local dev URL:
   ```yaml
   ALLOWED_ORIGIN: ${env:ALLOWED_ORIGIN, 'http://localhost:3000'}
   ```

3. **Update `backend/serverless.yml:372` and `backend/serverless.yml:384`** -- Replace hardcoded `'*'` in gateway responses with the environment variable. API Gateway GatewayResponse does not support `${stageVariables}` easily, so use a Serverless variable:
   ```yaml
   GatewayResponseDefault4XX:
     Type: AWS::ApiGateway::GatewayResponse
     Properties:
       ResponseParameters:
         gatewayresponse.header.Access-Control-Allow-Origin: "'${self:provider.environment.ALLOWED_ORIGIN}'"
         gatewayresponse.header.Access-Control-Allow-Headers: "'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token'"
         gatewayresponse.header.Access-Control-Allow-Methods: "'GET,POST,PUT,PATCH,DELETE,OPTIONS'"
       ResponseType: DEFAULT_4XX
       RestApiId:
         Ref: ApiGatewayRestApi
   ```
   Apply the same change to `GatewayResponseDefault5XX`.

4. **Update `backend/src/lib/response.ts:9`** -- Remove the `|| '*'` fallback:
   ```typescript
   'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '',
   ```
   Or better, throw at startup if not set:
   ```typescript
   const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN
   if (!ALLOWED_ORIGIN) {
     console.warn('ALLOWED_ORIGIN not set, CORS will reject all cross-origin requests')
   }

   const CORS_HEADERS = {
     'Access-Control-Allow-Origin': ALLOWED_ORIGIN || '',
     // ...rest unchanged
   }
   ```

5. **Update `backend/src/lib/auth.ts:186` and `backend/src/lib/auth.ts:289`** -- Both OPTIONS handlers should use the shared CORS headers from `response.ts` instead of duplicating them. Import and reuse `corsPreflightResponse()`:
   ```typescript
   // In withAuth (line ~182)
   if (event.httpMethod === 'OPTIONS') {
     return corsPreflightResponse()
   }

   // In withApiKeyAuth (line ~285)
   if (event.httpMethod === 'OPTIONS') {
     return corsPreflightResponse()
   }
   ```
   This eliminates 2 of the 6 duplication points.

6. **Update `backend/src/handlers/config.ts:74`** -- The rate-limit 429 response constructs headers manually. Replace with:
   ```typescript
   import { CORS_HEADERS } from '../lib/response.js'
   // ... then in the 429 response:
   headers: {
     'Content-Type': 'application/json',
     ...CORS_HEADERS,
   },
   ```
   This requires exporting `CORS_HEADERS` from `response.ts`.

### Option B: Keep `'*'` but document the rationale (if no web client is planned)

If Nimbus will only ever have desktop + MCP server clients (no browser-based web app), then `'*'` CORS is acceptable because:
- Electron `net.request` bypasses CORS entirely.
- The MCP server is a Node.js process, not a browser.
- All endpoints require `Authorization: Bearer <jwt>` or `X-Api-Key`, which cannot be forged cross-origin.

In this case:
1. Add a comment to `backend/serverless.yml` and `backend/src/lib/response.ts` documenting WHY `'*'` is acceptable.
2. Ensure `Access-Control-Allow-Credentials: 'true'` is NOT set alongside `'*'` (it is currently set in `response.ts:13` -- this is a spec violation and browsers will reject it). **Remove the `Allow-Credentials` header if origin is `*`.**

### Regardless of option chosen

7. **Fix the `Allow-Credentials` + `'*'` conflict in `backend/src/lib/response.ts:13`.**
   The current code has:
   ```typescript
   'Access-Control-Allow-Credentials': 'true',
   ```
   alongside `'*'` as origin. Per the CORS spec, browsers reject this combination. Either remove `Allow-Credentials` or set a specific origin. This is a bug regardless of which option is chosen.

## Verification

1. Deploy to dev/staging with the `ALLOWED_ORIGIN` set.
2. From the Electron desktop app, confirm all API calls succeed (they use `net.request`, CORS is irrelevant).
3. From a browser console on an allowed origin, confirm `fetch('https://api.nimbusai.cloud/users/me', { credentials: 'include' })` returns proper CORS headers.
4. From a browser console on a disallowed origin (e.g., `https://evil.com`), confirm the browser blocks the response.
5. Confirm API Gateway 4XX/5XX error responses also include the correct `Access-Control-Allow-Origin` header (test by sending a request with an invalid path).

## Estimated Effort
2-3 hours (code changes + testing across dev/staging environments)
