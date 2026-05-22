# Order: 1
# Depends on: None
# Parallel group: 01-fix-cors-configuration, 01-remove-hardcoded-fallback-urls, 01-harden-token-storage, 01-add-audit-logging
# Status: COMPLETE

## Summary
API keys have no enforced TTL by default -- they live forever unless manually revoked, creating a growing attack surface of long-lived credentials.

## Why This Matters
- **Credential sprawl.** Users create API keys for MCP access and forget about them. Each key is a permanent credential that can access all of the user's recorded data (screenshots, AI analyses, task patterns, platform knowledge).
- **No rotation incentive.** Without expiration, there is no forcing function to rotate keys. If a key is leaked (e.g., committed to a public repo, shared in a config file), it remains valid indefinitely.
- **Industry standard.** Most API platforms enforce maximum TTLs (e.g., GitHub tokens expire after 1 year max, AWS access keys have configurable expiration). Nimbus should follow this practice.

## Current State

### Schema: `prisma/schema.prisma` (ApiKey model, lines 383-408)
The `expiresAt` column already exists and is nullable:
```prisma
model ApiKey {
  id          String    @id @default(uuid()) @db.Uuid
  userId      String    @map("user_id") @db.Uuid
  name        String    @db.VarChar(255)
  keyPrefix   String    @map("key_prefix") @db.VarChar(12)
  keyHash     String    @map("key_hash") @db.VarChar(128)
  status      String    @default("active") @db.VarChar(20)
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz
  lastUsedAt  DateTime? @map("last_used_at") @db.Timestamptz
  expiresAt   DateTime? @map("expires_at") @db.Timestamptz
  revokedAt   DateTime? @map("revoked_at") @db.Timestamptz
  user        User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  // ...indexes
}
```

### Creation handler: `backend/src/handlers/api-keys/create.ts`
The handler accepts an optional `expiresAt` from the request body (lines 79):
```typescript
expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
```
If not provided, `expiresAt` is `null` (never expires).

### Validation: `backend/src/lib/validation.ts` (lines 137-152)
```typescript
export const createApiKeySchema = z
  .object({
    name: z.string().min(1).max(255),
    expiresAt: z.string().datetime().optional()
      .refine((val) => !val || new Date(val) > new Date(), 'Expiration date must be in the future'),
  })
  .strict()
```
No maximum TTL is enforced.

### Auth middleware: `backend/src/lib/auth.ts` (lines 236-253)
The `verifyApiKey` function already checks expiration:
```typescript
OR: [
  { expiresAt: null },
  { expiresAt: { gt: new Date() } },
],
```
So expired keys are already rejected. The problem is that keys are created without expiration by default.

### Desktop UI: `src/main/ipc-handlers.ts` (line 636)
The IPC handler for generating API keys sends a fixed name and no expiration:
```typescript
body: JSON.stringify({ name: 'MCP API Key' })
```

## Steps

### Backend changes

1. **Enforce a default TTL when `expiresAt` is not provided.**

   In `backend/src/handlers/api-keys/create.ts`, after line 63 (body validation):
   ```typescript
   // Default expiration: 1 year from now if not specified
   const DEFAULT_KEY_TTL_DAYS = 365
   const MAX_KEY_TTL_DAYS = 730 // 2 years maximum

   const expiresAt = body.expiresAt
     ? new Date(body.expiresAt)
     : new Date(Date.now() + DEFAULT_KEY_TTL_DAYS * 24 * 60 * 60 * 1000)

   // Enforce maximum TTL
   const maxExpiry = new Date(Date.now() + MAX_KEY_TTL_DAYS * 24 * 60 * 60 * 1000)
   if (expiresAt > maxExpiry) {
     throw new BadRequestError(`API key expiration cannot exceed ${MAX_KEY_TTL_DAYS} days`)
   }
   ```
   Update the Prisma create call to use this computed `expiresAt` instead of `body.expiresAt`.

2. **Update the validation schema to enforce max TTL.**

   In `backend/src/lib/validation.ts`, update `createApiKeySchema`:
   ```typescript
   export const createApiKeySchema = z
     .object({
       name: z.string().min(1).max(255),
       expiresAt: z.string().datetime('Invalid date format. Use ISO 8601.').optional()
         .refine(
           (val) => !val || new Date(val) > new Date(),
           'Expiration date must be in the future'
         )
         .refine(
           (val) => !val || new Date(val) <= new Date(Date.now() + 730 * 24 * 60 * 60 * 1000),
           'Expiration date cannot be more than 2 years in the future'
         ),
     })
     .strict()
   ```

3. **Add a key rotation warning to the list endpoint.**

   In `backend/src/handlers/api-keys/list.ts`, annotate keys that are expiring soon (within 30 days) in the response:
   ```typescript
   const keys = apiKeys.map(key => ({
     ...key,
     isExpiringSoon: key.expiresAt && new Date(key.expiresAt) <= new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
   }))
   ```

4. **Add a background cleanup for expired keys (optional).**

   Expired keys are already rejected by `verifyApiKey`, but they remain in the database. Add a periodic cleanup or a handler that marks expired keys as `status: 'expired'`:
   ```typescript
   // In a scheduled Lambda or as part of deleteExpiredCaptures handler:
   await prisma.apiKey.updateMany({
     where: {
       status: 'active',
       expiresAt: { lt: new Date() },
     },
     data: {
       status: 'expired',
     },
   })
   ```

### Desktop app changes

5. **Update the API key generation IPC handler to include expiration.**

   In `src/main/ipc-handlers.ts:636`:
   ```typescript
   // Before:
   body: JSON.stringify({ name: 'MCP API Key' })

   // After:
   const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
   body: JSON.stringify({ name: 'MCP API Key', expiresAt })
   ```

6. **Show expiration date in the UI where API keys are displayed.**

   Wherever the MCP setup instructions show the API key (likely in Settings or an onboarding flow), display:
   - The expiration date
   - A warning if expiring within 30 days
   - A "Regenerate" button

7. **(Optional) Add a notification system for expiring keys.**

   If the user has API keys expiring within 7 days, show an in-app notification prompting them to rotate. This requires the desktop app to periodically check key status from the backend.

### Migration for existing keys

8. **Set expiration on existing keys that have `expiresAt = null`.**

   Create a one-time migration script or add to a deployment step:
   ```sql
   -- Set existing keys to expire 1 year from now
   UPDATE api_keys
   SET expires_at = NOW() + INTERVAL '365 days'
   WHERE expires_at IS NULL AND status = 'active';
   ```

   Alternatively, handle this more gracefully by notifying users before enforcing:
   - Phase 1: Log warnings for null-expiry keys in `verifyApiKey`.
   - Phase 2 (30 days later): Set expiry to 1 year from migration date.
   - Phase 3 (1 year later): Keys without expiry are rejected.

## Verification

1. **Create a key without specifying expiration.** Confirm it gets a default TTL of 365 days (check the `expiresAt` in the response).
2. **Create a key with a custom expiration > 730 days.** Confirm the request is rejected with a validation error.
3. **Create a key with a 1-second TTL.** Wait 2 seconds, then use the key. Confirm it is rejected as expired.
4. **Check the list endpoint.** Confirm keys expiring within 30 days have `isExpiringSoon: true`.
5. **Run the existing test suite:** `cd backend && npm run test` -- ensure no regressions.

## Estimated Effort
3-4 hours (backend validation + default TTL + desktop UI updates + migration script)
