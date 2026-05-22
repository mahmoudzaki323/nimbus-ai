# Order: 1
# Depends on: None
# Parallel group: 01-fix-cors-configuration, 01-harden-token-storage, 01-add-api-key-expiration, 01-add-audit-logging
# Status: COMPLETE

## Summary
Multiple files contain hardcoded AWS API Gateway URLs and placeholder domains as fallbacks, leaking internal infrastructure details and risking requests to wrong environments.

## Why This Matters
- **Wrong-environment data leak:** If `API_BASE_URL` is unset, the desktop app silently sends authenticated requests (including JWT tokens and user screenshots) to a hardcoded dev endpoint (`[api-id].execute-api.us-east-2.amazonaws.com/dev/`). A production build with a missing env var would route all user data to the dev environment.
- **Stale URLs:** The `https://api.nimbusai.cloud` fallback does not resolve today. If that domain is ever registered by someone else, all sync traffic (including auth tokens) would be sent there.
- **Silent failures:** Because the fallback is a valid-looking URL, the app does not warn the user or developer that the configuration is missing. Requests just fail silently or go to the wrong place.

## Current State

Three files contain hardcoded fallback URLs:

1. **`src/main/ipc-handlers.ts:627`** -- API key generation handler:
   ```typescript
   const baseUrl = process.env.API_BASE_URL || 'https://[api-id].execute-api.us-east-2.amazonaws.com/dev/'
   ```
   This is a real AWS API Gateway dev endpoint URL hardcoded as a fallback.

2. **`src/main/sync/api-client.ts:552`** -- Singleton API client factory:
   ```typescript
   config || { apiBaseUrl: process.env.API_BASE_URL || 'https://api.nimbusai.cloud' }
   ```

3. **`src/main/sync/types.ts:60`** -- Default sync config:
   ```typescript
   apiBaseUrl: process.env.API_BASE_URL || 'https://api.nimbusai.cloud'
   ```

4. **`.env.example:63`** -- Documents `API_BASE_URL` but gives a non-functional placeholder:
   ```
   API_BASE_URL="https://api.nimbusai.cloud"
   ```

## Steps

1. **Create a centralized config accessor for `API_BASE_URL`.**

   Create or update `src/main/config.ts` (or add to an existing config module):
   ```typescript
   /**
    * Get the backend API base URL.
    * Throws if not configured -- this is a required setting for sync and API key features.
    */
   export function getApiBaseUrl(): string {
     const url = process.env.API_BASE_URL
     if (!url) {
       throw new Error(
         'API_BASE_URL is not configured. Set it in .env to your backend API Gateway URL. ' +
         'Example: API_BASE_URL=https://[api-id].execute-api.us-east-2.amazonaws.com/dev'
       )
     }
     return url.replace(/\/$/, '') // Strip trailing slash for consistency
   }
   ```

2. **Update `src/main/ipc-handlers.ts:627`** -- Replace the hardcoded fallback:
   ```typescript
   // Before:
   const baseUrl = process.env.API_BASE_URL || 'https://[api-id].execute-api.us-east-2.amazonaws.com/dev/'

   // After:
   import { getApiBaseUrl } from './config'
   // ...
   const baseUrl = getApiBaseUrl()
   ```
   Wrap the whole `api-keys:generate` handler body in a try/catch that returns a user-friendly error if the URL is missing:
   ```typescript
   } catch (error) {
     if (error instanceof Error && error.message.includes('API_BASE_URL')) {
       return { success: false, error: 'Backend API not configured. Please check your settings.' }
     }
     // ... existing error handling
   }
   ```

3. **Update `src/main/sync/api-client.ts:552`** -- Replace the fallback:
   ```typescript
   // Before:
   config || { apiBaseUrl: process.env.API_BASE_URL || 'https://api.nimbusai.cloud' }

   // After:
   import { getApiBaseUrl } from '../config'
   // ...
   config || { apiBaseUrl: getApiBaseUrl() }
   ```

4. **Update `src/main/sync/types.ts:60`** -- Remove the fallback from the default config object. Since `DEFAULT_SYNC_CONFIG` is a static object, it cannot call a function at module load time if we want to throw on missing config. Instead, set it to empty string and validate at usage time:
   ```typescript
   // Before:
   apiBaseUrl: process.env.API_BASE_URL || 'https://api.nimbusai.cloud'

   // After:
   apiBaseUrl: process.env.API_BASE_URL || ''
   ```
   Then ensure `SyncService` validates the URL before starting sync. In `src/main/sync/service.ts`, at the top of the `start()` method:
   ```typescript
   if (!this.config.apiBaseUrl) {
     console.error('[Sync] API_BASE_URL not configured. Sync is disabled.')
     return
   }
   ```

5. **Update `.env.example:63`** -- Make it clear this is required and give a template:
   ```bash
   # REQUIRED for cloud sync and API key generation
   # Get this URL from your serverless deployment output (ApiGatewayUrl)
   API_BASE_URL="https://xxxxxxxxxx.execute-api.us-east-2.amazonaws.com/dev"
   ```

6. **Add a startup check in `src/main/index.ts`** (optional but recommended) -- Log a warning at app startup if the URL is not set:
   ```typescript
   if (!process.env.API_BASE_URL) {
     console.warn('[Config] API_BASE_URL is not set. Cloud sync and API key generation will not work.')
   }
   ```

## Verification

1. **Missing env var test:** Remove `API_BASE_URL` from `.env`, start the app. Confirm:
   - A warning is logged at startup.
   - Attempting to generate an API key returns a clear error message (not a network timeout to a random URL).
   - Sync service logs that it is disabled, does not attempt requests.
2. **Valid env var test:** Set `API_BASE_URL` to the correct dev endpoint. Confirm sync and API key generation work as before.
3. **Search the codebase** for any remaining hardcoded URLs:
   ```bash
   grep -r "\\[api-id\\]" src/
   grep -r "api.nimbusai.cloud" src/
   ```
   Both should return zero results after the fix.

## Estimated Effort
1-2 hours
