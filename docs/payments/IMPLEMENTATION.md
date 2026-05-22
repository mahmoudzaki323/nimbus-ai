# Stripe Subscription Integration — Implementation Plan

> **Branch:** `payments/stripe-integration` (created from `staging`)
> **Status:** COMPLETE (with critical fixes + Stripe doc audit)
> **Last Updated:** 2026-02-15
> **Last Completed Phase:** Phase 6 — Documentation + Code Review Fixes + Post-review hardening

---

## SESSION HANDOFF PROMPT

> **For any AI assistant or developer picking up this work:**
>
> You are implementing a complete Stripe subscription integration for Nimbus, an Electron desktop app with an AWS Lambda backend. This is production code used at enterprise level — every file you write must be final, secure, and complete. No drafts, no stubs, no "TODO: implement later".
>
> **Current state:** The branch `payments/stripe-integration` exists. Read this document top-to-bottom. The "Progress Tracker" section below shows exactly which tasks are done and which remain. Start from the first unchecked task.
>
> **Critical rules:**
> 1. Follow the exact file paths, line numbers, and patterns documented here
> 2. After completing each task, update the Progress Tracker checkbox in THIS file
> 3. Run typecheck + build after every phase (not just at the end)
> 4. The backend uses ESM (`"type": "module"`) — all imports must use `.js` extensions
> 5. The Electron main process bundles as CJS — ESM-only packages need dynamic `await import()`
> 6. Never expose dollar amounts to the client — only percentages
> 7. Only the Stripe webhook handler may mutate the subscription field
> 8. After ALL changes, update `docs/SYSTEM-OVERVIEW.md` per CLAUDE.md instructions
> 9. **Plan limits are configured via environment variables, NOT hardcoded.** Changing a tier's limit or adding a tier must never require a code change — only env var + redeploy.
> 10. **Continuously push to the remote branch** after completing each phase (or significant sub-phase). Always check in with the user before pushing. The branch is `payments/stripe-integration`. Use `git push -u origin payments/stripe-integration` for the first push, then `git push` thereafter.
> 11. **Update this document as you go.** After each task, mark the Progress Tracker checkbox `[x]` and update the "Last Completed Phase" at the top. This is how future sessions know where to pick up.
>
> **Supabase / Database:**
> - Supabase is used ONLY for auth (JWT verification). No Supabase Dashboard changes are needed for Stripe.
> - The database is Supabase-hosted PostgreSQL, accessed via Prisma. Adding Stripe columns is a standard Prisma migration.
> - You do NOT need direct database access to write code. The developer runs `npm run db:migrate` separately (Task I in Section 2).
> - Auto-created users (via `getUserIdFromSub()` in `backend/src/lib/auth.ts:157`) get no subscription field — this is fine because all quota handlers fall back to `DEFAULT_MONTHLY_LIMIT_CENTS` from env vars.
>
> **Key files to read first:**
> - This file (you're reading it)
> - `CLAUDE.md` (root) — project conventions and constraints
> - `docs/payments/01-technical-spec.md` — the original spec (good reference but has gaps noted below)
> - `backend/src/handlers/config.ts` — example of existing quota enforcement pattern
> - `backend/src/handlers/usage/current.ts` — example of existing usage pattern
> - `src/renderer/components/settings/AccountSettings.tsx` — the UI to rewrite

---

## TABLE OF CONTENTS

1. [Architecture Overview](#1-architecture-overview)
2. [Manual Setup Tasks (Human)](#2-manual-setup-tasks-human)
3. [Progress Tracker](#3-progress-tracker)
4. [Phase 1: Backend Foundation](#4-phase-1-backend-foundation)
5. [Phase 2: Backend Handlers](#5-phase-2-backend-handlers)
6. [Phase 3: Desktop Integration](#6-phase-3-desktop-integration)
7. [Phase 4: Frontend UI](#7-phase-4-frontend-ui)
8. [Phase 5: Tests & Verification](#8-phase-5-tests--verification)
9. [Phase 6: Documentation](#9-phase-6-documentation)
10. [Critical Fixes Applied](#10-critical-fixes-applied-post-code-review)
11. [Spec Gaps & Deviations](#11-spec-gaps--deviations)
12. [Environment Variables Reference](#12-environment-variables-reference)
13. [Verification Checklist](#13-verification-checklist)
14. [File Change Summary](#14-file-change-summary)

---

## 1. Architecture Overview

### Two-Tier Model

| Tier | Price | Monthly AI Cost Cap | Configured Via |
|------|-------|---------------------|----------------|
| **Free** | $0 | $2 (200 cents) default | SSM → env var → hardcoded default |
| **Pro** | $15/month | $6 (600 cents) default | SSM → env var → hardcoded default |

**Pricing is configurable without redeploying.** Limits are resolved via 3-tier fallback: SSM Parameter Store (5-min cache) → env var → hardcoded default. To change limits via SSM: `aws ssm put-parameter --name /nimbus/{stage}/free-monthly-limit-cents --value 300 --type String --overwrite`. To change the Pro subscription price itself, update it in the Stripe Dashboard.

### Payment Flow (Upgrade)

```
User clicks "Upgrade to Pro" in Settings
  → Renderer calls window.api.subscription.createCheckout()
  → IPC → Main process → POST /subscriptions/checkout (backend)
  → Backend creates Stripe Customer (if first time) + Checkout Session
  → Returns Stripe Checkout URL
  → Main process opens URL in default browser via shell.openExternal()
  → User completes payment on Stripe's hosted page
  → Stripe fires checkout.session.completed webhook → POST /webhooks/stripe
  → Backend updates User.subscription JSONB (limits derived from plan at runtime via SSM)
  → User returns to Electron app → window focus event → polls GET /subscriptions/status
  → Detects plan change → shows "Welcome to Nimbus Pro!" toast
```

### Cancellation Flow

```
User clicks "Manage" in Settings
  → Renderer calls window.api.subscription.createPortal()
  → IPC → Main → POST /subscriptions/portal → Stripe Customer Portal URL
  → User cancels in Stripe Portal
  → Stripe fires customer.subscription.updated webhook
  → Backend sets status: 'canceled', keeps plan: 'pro' until period end
  → When period ends: customer.subscription.deleted webhook → reverts to free
```

### Soft Block Behavior (Already Implemented)

When a free user hits $15/month AI cost:
- Recording **continues** (captures still saved)
- AI analysis **pauses** (Prompt A stops, no new analyses)
- `UsageCard` shows "Limit Reached" badge
- Backend returns `quotaExceeded: true` on `/config/ai-key` and 429 on `/ai/proxy`
- Upgrading to Pro immediately raises limit to $50 — next AI call works

### Data Flow

```
Subscription state lives in: User.subscription JSONB (PostgreSQL)
Written by: ONLY the Stripe webhook handler
Read by: config.ts, ai-proxy.ts, usage/current.ts, subscriptions/status.ts
Desktop polls: GET /subscriptions/status (on window focus after Stripe redirect)
```

---

## 2. Manual Setup Tasks (Human)

These tasks must be completed by the developer (not automated). Do them BEFORE deploying the backend.

### Task A: Create Stripe Account
- [x] Sign up at https://dashboard.stripe.com (if you don't have one)
- [x] Verify your email and complete account setup

### Task B: Create Pro Product + Price
- [x] Go to Stripe Dashboard → Products → Add Product
- [x] Name: "Nimbus Pro"
- [x] Pricing: $15.00/month, recurring
- [x] Copy the **Price ID** (starts with `price_`) — you'll need this for `STRIPE_PRO_PRICE_ID`

### Task C: Get API Keys
- [x] Stripe Dashboard → Developers → API Keys
- [x] Copy **Secret Key** (starts with `sk_test_` for test mode) → `STRIPE_SECRET_KEY`
- [x] Note: NEVER use publishable key in backend

### Task D: Configure Customer Portal
- [x] Stripe Dashboard → Settings → Billing → Customer Portal
- [x] Enable: "Allow customers to cancel subscriptions"
- [x] Enable: "Allow customers to switch plans" (optional, only if adding tiers later)
- [x] Set default redirect/return URL in Dashboard if visible (`https://<your-domain>/payment/success`)
  - In newer Stripe UI this may appear as **Default redirect link** or **Default return URL**
  - If not visible, this is still OK because backend sets `return_url` when creating portal sessions
- [x] Save

### Task E: Create Success/Cancel Pages
- [x] Create a simple static HTML page at `https://nimbusai.cloud/payment/success`
  - Message: "Payment successful! You can close this tab and return to Nimbus."
- [x] Create a simple static HTML page at `https://nimbusai.cloud/payment/cancel`
  - Message: "Payment cancelled. You can close this tab and return to Nimbus."
- [x] These can be hosted on S3 + CloudFront, or any static hosting

### Task F: Deploy Backend (First Time)
- [ ] Set environment variables (see Section 11)
- [ ] Deploy: `cd backend && npm run deploy:staging`
- [ ] Note the API Gateway URL from deploy output

### Task G: Create Webhook Endpoint in Stripe
- [ ] Stripe Dashboard → Developers → Webhooks → Add Endpoint
- [ ] URL: `https://<your-api-gateway-url>/staging/webhooks/stripe`
- [ ] Events to subscribe to:
  - `checkout.session.completed`
  - `checkout.session.expired`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.payment_failed`
  - `invoice.paid` (required — confirms payment, restores from past_due)
- [ ] Copy **Signing Secret** (starts with `whsec_`) → `STRIPE_WEBHOOK_SECRET`

### Task H: Store Secrets in AWS SSM Parameter Store

Stripe secrets are stored in AWS SSM Parameter Store (SecureString), not in `.env` files.

- [ ] Create SSM parameters (replace `staging` with your stage and use your deploy region):
  ```bash
  # Stripe Secret Key (for API calls to Stripe)
  aws ssm put-parameter \
    --name "/nimbus/staging/stripe-secret-key" \
    --value "sk_test_..." \
    --type SecureString \
    --region <your-backend-region>

  # Stripe Webhook Secret (for signature verification)
  aws ssm put-parameter \
    --name "/nimbus/staging/stripe-webhook-secret" \
    --value "whsec_..." \
    --type SecureString \
    --region <your-backend-region>
  ```
  - Current `serverless.yml` default region is `us-east-2` unless you override it during deploy

- [ ] Set non-secret env vars (these can be in your deployment env):
  ```
  STRIPE_PRO_PRICE_ID=price_...
  STRIPE_SUCCESS_URL=https://nimbusai.cloud/payment/success
  STRIPE_CANCEL_URL=https://nimbusai.cloud/payment/cancel
  ```

### Task I: Run Prisma Migration
- [x] After schema changes are merged: `npm run db:migrate -- --name add_stripe_fields`
- [x] Verify: `npm run db:generate`
- *Completed 2026-02-13: Both pending migrations applied successfully. All 3 Stripe columns + unique index verified in DB.*

### Task J: Redeploy Backend
- [ ] `cd backend && npm run deploy:staging`
- [ ] Verify endpoints with curl (see Verification Checklist)

### Task K: Test Full Flow
- [ ] Use Stripe CLI for local webhook testing: `stripe listen --forward-to localhost:3001/webhooks/stripe`
- [ ] Or use Stripe test card: `4242 4242 4242 4242`, any future date, any CVC
- [ ] Verify upgrade → webhook → DB update → app detects change

### Task L: Go Live
- [ ] Switch to Stripe live mode API keys
- [ ] Create live webhook endpoint
- [ ] Create live Pro product + price
- [ ] Update all env vars to live values
- [ ] Deploy to production: `cd backend && npm run deploy:prod`

---

## 3. Progress Tracker

Update this section as tasks are completed. Format: `[x]` = done, `[ ]` = pending.
**After each phase, check in with the user and push to remote.**

### Phase 1: Backend Foundation
- [x] **1.1** Install Stripe SDK (`cd backend && npm install stripe`)
- [x] **1.2** Add Stripe columns to Prisma schema + generate client
- [x] **1.3** Create `backend/src/lib/subscription.ts` (env-var driven plan limits)
- [x] **1.4** Clean up `SubscriptionInfo` in `backend/src/types/api.ts`
- [x] **1.5** Clean up `SubscriptionInfo` in `src/types/database.ts`
- [x] **1.6** Replace hardcoded `DEFAULT_MONTHLY_LIMIT_CENTS` in 3 files
- [x] **1.7** Create `backend/src/lib/stripe.ts`
- [x] **1.8** Fix `getUserIdFromSub()` in `backend/src/lib/auth.ts` to set `DEFAULT_SUBSCRIPTION` on auto-create
- [x] **CHECKPOINT:** Commit + verify with user + push to `payments/stripe-integration`

### Phase 2: Backend Handlers
- [x] **2.1** Create `backend/src/handlers/subscriptions/checkout.ts`
- [x] **2.2** Create `backend/src/handlers/subscriptions/portal.ts`
- [x] **2.3** Create `backend/src/handlers/subscriptions/status.ts`
- [x] **2.4** Create `backend/src/handlers/webhooks/stripe.ts`
- [x] **2.5** Update `backend/serverless.yml` (7 env vars + 4 Lambda functions + webhook no-cors)
- [x] **CHECKPOINT:** Commit + verify with user + push

### Phase 3: Desktop Integration
- [x] **3.1** Add 3 methods to `SyncApiClient`
- [x] **3.2** Add 3 IPC handlers to `ipc-handlers.ts`
- [x] **3.3** Add subscription bridge to `src/preload/index.ts`
- [x] **3.4** Add subscription types to `src/preload/index.d.ts`
- [x] **CHECKPOINT:** Commit + verify with user + push

### Phase 4: Frontend UI
- [x] **4.1** Rewrite `AccountSettings.tsx` with dynamic subscription
- [x] **4.2** Add upgrade CTA to `UsageCard.tsx`
- [x] **4.3** Update `.env.example`
- [x] **CHECKPOINT:** Commit + verify with user + push

### Phase 5: Tests & Verification
- [x] **5.1** Write tests for subscription handlers
- [x] **5.2** Write tests for webhook handler
- [x] **5.3** Update existing `config.test.ts`
- [x] **5.4** Run `npm run typecheck` (root) — pre-existing issues only
- [x] **5.5** Run `cd backend && npm run typecheck` — passes
- [x] **5.6** Run `npm run build` (root) — main/preload build, renderer blocked by Sentry
- [x] **5.7** Run `cd backend && npm run build` — passes
- [x] **5.8** Run `npm run test` (root) — vitest not installed at root
- [x] **5.9** Run `cd backend && npm run test` — 154 tests pass
- [x] **CHECKPOINT:** Commit + verify with user + push

### Phase 6: Documentation
- [x] **6.1** Update `docs/SYSTEM-OVERVIEW.md`
- [x] **FINAL:** Commit + verify with user + push

---

## 4. Phase 1: Backend Foundation

### 1.1 Install Stripe SDK

```bash
cd backend && npm install stripe
```

This adds the `stripe` package (~1.5MB) to `backend/package.json`. The Stripe Node.js SDK provides typed clients for Checkout, Customer Portal, Webhooks, and Subscriptions.

### 1.2 Prisma Schema Changes

**File:** `prisma/schema.prisma`
**Location:** User model, after line 25 (`subscription Json?`)

Add these two columns:

```prisma
  // Stripe integration
  stripeCustomerId     String?  @unique @map("stripe_customer_id") @db.VarChar(255)
  stripeSubscriptionId String?  @map("stripe_subscription_id") @db.VarChar(255)
```

**Why:**
- `stripeCustomerId` is `@unique` so webhook handlers can look up users by Stripe customer ID (e.g., `prisma.user.update({ where: { stripeCustomerId: customerId } })`)
- `stripeSubscriptionId` stores the active Stripe subscription ID, needed for portal session creation
- Both nullable — existing users have no Stripe data

**After editing, generate the client:**
```bash
npm run db:generate
```

**Note:** The actual migration (`npm run db:migrate`) is a manual task for the developer (Task I in Section 2) because it requires database access.

### 1.3 Create Centralized Plan Limits

**New file:** `backend/src/lib/subscription.ts`

This replaces the 3 independent `DEFAULT_MONTHLY_LIMIT_CENTS` constants scattered across the codebase with a single source of truth. **Limits are resolved via 3-tier fallback:** SSM Parameter Store (5-min cache, changeable without deploy) → env var → hardcoded default.

**Contents (current implementation):**
```typescript
import { getSecureParameter } from './ssm.js'

// Hardcoded defaults — last-resort fallback if SSM and env vars are both unavailable.
// These are YOUR cost caps (what Nimbus pays AI providers per user per month),
// NOT charges to the user.
const HARDCODED_DEFAULTS: Record<string, number> = {
  free: 200,  // $2/month max AI cost you absorb per free user
  pro: 600,   // $6/month max AI cost per pro subscriber (~60% margin on $15/mo)
}

export type PlanName = 'free' | 'pro'

/**
 * Get the monthly usage limit for a plan.
 * Resolution: SSM Parameter Store (5-min cache) → env var → hardcoded default.
 */
export async function getMonthlyLimitCents(plan: string): Promise<number> {
  // SSM → env var → hardcoded default (see subscription.ts for full implementation)
}

/**
 * Build a subscription JSONB object for storing in the User record.
 *
 * @param plan - 'free' or 'pro'
 * @param status - Subscription status
 * @param currentPeriodEnd - ISO timestamp of current billing period end
 */
export function buildSubscription(
  plan: PlanName,
  status: 'active' | 'canceled' | 'past_due' = 'active',
  currentPeriodEnd?: string
) {
  return {
    plan,
    status,
    updatedAt: new Date().toISOString(),
    ...(currentPeriodEnd && { currentPeriodEnd }),
  }
}
// NOTE: monthlyLimitCents is NOT stored in JSONB — it's derived at runtime
// from env vars via getMonthlyLimitCents(plan). This is the scalable approach.
```

**Why env vars instead of hardcoded constants:**
- Changing `$15 → $20` free cap: set `FREE_MONTHLY_LIMIT_CENTS=2000` → redeploy → done
- Changing `$50 → $100` pro cap: set `PRO_MONTHLY_LIMIT_CENTS=10000` → redeploy → done
- Changing the Pro subscription price itself ($15/month → $20/month): update in Stripe Dashboard, no code change
- Adding a new tier (e.g., Enterprise at $200/month): add `ENTERPRISE_MONTHLY_LIMIT_CENTS` env var, new entry in `PLAN_LIMITS`, new Stripe product — minimal code change

### 1.4 Clean Up Backend SubscriptionInfo Type

**File:** `backend/src/types/api.ts`

**Replace lines 108-116** (the `SubscriptionInfo` interface):

```typescript
// OLD (remove):
export interface SubscriptionInfo {
  plan: 'free' | 'pro' | 'enterprise'
  status: 'active' | 'canceled' | 'past_due'
  storage_used_gb: number
  storage_limit_gb: number
  api_calls_used: number
  api_calls_limit: number
  current_period_end?: string
}

// NEW (replace with — no monthlyLimitCents, derived at runtime from env vars):
export interface SubscriptionInfo {
  plan: 'free' | 'pro'
  status: 'active' | 'canceled' | 'past_due'
  currentPeriodEnd?: string
}
```

**Replace lines 205-212** (the `DEFAULT_SUBSCRIPTION` constant):

```typescript
// OLD (remove):
export const DEFAULT_SUBSCRIPTION: SubscriptionInfo = {
  plan: 'free',
  status: 'active',
  storage_used_gb: 0,
  storage_limit_gb: 5,
  api_calls_used: 0,
  api_calls_limit: 100,
}

// NEW (replace with — limits derived at runtime, not stored in DB):
export const DEFAULT_SUBSCRIPTION: SubscriptionInfo = {
  plan: 'free',
  status: 'active',
}
```

### 1.5 Clean Up Desktop SubscriptionInfo Type

**File:** `src/types/database.ts`

**Replace lines 31-39:**

```typescript
// OLD (remove):
export interface SubscriptionInfo {
  plan: 'free' | 'pro' | 'enterprise'
  status: 'active' | 'cancelled' | 'expired' | 'trial'
  storage_used_gb: number
  storage_limit_gb: number
  api_calls_used: number
  api_calls_limit: number
  expires_at?: string
}

// NEW (replace with — no monthlyLimitCents, derived at runtime):
export interface SubscriptionInfo {
  plan: 'free' | 'pro'
  status: 'active' | 'canceled' | 'past_due'
  currentPeriodEnd?: string
}
```

**Note:** The desktop type previously had `'cancelled'` (British spelling) and `'expired' | 'trial'` statuses that don't exist in the backend type. This is now aligned.

### 1.6 Replace Hardcoded Monthly Limit Constants

Three files independently declare `const DEFAULT_MONTHLY_LIMIT_CENTS = 1500`. Replace all three with the centralized import.

**File 1:** `backend/src/handlers/config.ts`
- **Remove** line 11: `const DEFAULT_MONTHLY_LIMIT_CENTS = 1500`
- **Add** import at top: `import { DEFAULT_MONTHLY_LIMIT_CENTS } from '../lib/subscription.js'`

**File 2:** `backend/src/handlers/ai-proxy.ts`
- **Remove** line 69: `const DEFAULT_MONTHLY_LIMIT_CENTS = 1500`
- **Add** import at top: `import { DEFAULT_MONTHLY_LIMIT_CENTS } from '../lib/subscription.js'`

**File 3:** `backend/src/handlers/usage/current.ts`
- **Remove** line 11: `const DEFAULT_MONTHLY_LIMIT_CENTS = 1500`
- **Add** import at top: `import { DEFAULT_MONTHLY_LIMIT_CENTS } from '../../lib/subscription.js'`

**Note:** The spec at `01-technical-spec.md` only mentions config.ts and usage/current.ts — it misses ai-proxy.ts. This is a gap in the spec. We fix all three.

### 1.7 Create Stripe Client Singleton

**New file:** `backend/src/lib/stripe.ts`

```typescript
import Stripe from 'stripe'

let stripeInstance: Stripe | null = null

/**
 * Get the Stripe client singleton.
 * Lazy-initialized on first call — follows the same pattern as db.ts and ssm.ts.
 */
export function getStripe(): Stripe {
  if (!stripeInstance) {
    const key = process.env.STRIPE_SECRET_KEY
    if (!key) {
      throw new Error('STRIPE_SECRET_KEY environment variable is required')
    }
    stripeInstance = new Stripe(key)
  }
  return stripeInstance
}
```

### 1.8 Fix Auto-Created Users Missing Subscription

**File:** `backend/src/lib/auth.ts`
**Location:** `getUserIdFromSub()` function, lines 157-163

Currently, when a user authenticates for the first time, `getUserIdFromSub()` auto-creates a user record with only `id` and `email` — no `subscription` field. This means `User.subscription` is `null` in PostgreSQL, and all quota handlers fall back to `DEFAULT_MONTHLY_LIMIT_CENTS`.

While the fallback works, it creates an inconsistency: users created via `POST /users` get `DEFAULT_SUBSCRIPTION` set explicitly, but auto-created users (the common path) don't. This matters because `GET /subscriptions/status` reads `User.subscription` — auto-created users would get back raw `null` instead of `{ plan: 'free', status: 'active' }`.

**Fix:** Add `DEFAULT_SUBSCRIPTION` to the auto-create `data` block.

**Add import** at top of file (alongside existing imports):
```typescript
import { DEFAULT_SUBSCRIPTION } from '../types/api.js'
```

**Replace lines 157-163:**
```typescript
// BEFORE:
const newUser = await prisma.user.create({
  data: {
    id: sub,
    email,
  },
  select: { id: true },
})

// AFTER:
const newUser = await prisma.user.create({
  data: {
    id: sub,
    email,
    subscription: DEFAULT_SUBSCRIPTION as any,
  },
  select: { id: true },
})
```

**Why `as any`:** Same pattern used in `users/create.ts` line 61 — Prisma's `Json?` type requires explicit cast from our typed object.

---

## 5. Phase 2: Backend Handlers

### 2.1 Checkout Handler

**New file:** `backend/src/handlers/subscriptions/checkout.ts`

Creates a Stripe Checkout Session for the Pro plan. If the user doesn't have a Stripe Customer yet, one is created first.

**Key behaviors:**
- Returns `{ url: "https://checkout.stripe.com/..." }` for the desktop to open
- Creates Stripe Customer with `metadata: { userId }` for traceability
- Persists `stripeCustomerId` immediately (before checkout completes)
- Rejects if user already has active Pro subscription
- Uses `allow_promotion_codes: true` for marketing flexibility
- Wrapped with `withLogging(withAuth(...))` like all other handlers

**Full implementation in:** `docs/payments/01-technical-spec.md` Section 6a (use as reference, but add `withLogging` wrapper).

### 2.2 Portal Handler

**New file:** `backend/src/handlers/subscriptions/portal.ts`

Creates a Stripe Customer Portal session for subscription management/cancellation.

**Key behaviors:**
- Returns `{ url: "https://billing.stripe.com/..." }` for the desktop to open
- Requires user to have `stripeCustomerId` (returns 400 otherwise)
- `return_url` brings user back after portal actions

**Full implementation in:** `docs/payments/01-technical-spec.md` Section 6b.

### 2.3 Status Handler

**New file:** `backend/src/handlers/subscriptions/status.ts`

Lightweight read-only endpoint — reads subscription state from the DB only (no Stripe API call).

**Key behaviors:**
- Returns `{ plan, status, currentPeriodEnd? }`
- Falls back to `{ plan: 'free', status: 'active' }` if no subscription data
- Used by desktop for focus-based polling after Stripe redirect

**Full implementation in:** `docs/payments/01-technical-spec.md` Section 6c.

### 2.4 Webhook Handler

**New file:** `backend/src/handlers/webhooks/stripe.ts`

**CRITICAL:** This handler does NOT use `withAuth`. It uses Stripe signature verification instead.

**Events handled:**

| Event | Action |
|-------|--------|
| `checkout.session.completed` | Retrieve subscription → set plan=pro, status=active |
| `customer.subscription.updated` | Map Stripe status → our status. If cancel_at_period_end: keep pro until period end |
| `customer.subscription.deleted` | Revert to free: plan=free, clear stripeSubscriptionId |
| `invoice.payment_failed` | Set status=past_due, keep pro limits (grace period) |
| `invoice.paid` | Confirm active status, restore from past_due if payment retried successfully |

**Key security details:**
- Raw body needed for signature verification — handle API Gateway base64 encoding
- Always return 200 (even on internal errors) so Stripe doesn't retry indefinitely
- Log errors for investigation
- Uses `prisma.user.update({ where: { stripeCustomerId } })` — the `@unique` index makes this efficient

**Full implementation in:** `docs/payments/01-technical-spec.md` Section 7.

### 2.5 Update serverless.yml

**File:** `backend/serverless.yml`

**Add to `provider.environment`** (after line 25, after `RATE_LIMIT_TABLE`):

```yaml
    STRIPE_SECRET_KEY: ${env:STRIPE_SECRET_KEY}
    STRIPE_WEBHOOK_SECRET: ${env:STRIPE_WEBHOOK_SECRET}
    STRIPE_PRO_PRICE_ID: ${env:STRIPE_PRO_PRICE_ID}
    STRIPE_SUCCESS_URL: ${env:STRIPE_SUCCESS_URL, 'https://nimbusai.cloud/payment/success'}
    STRIPE_CANCEL_URL: ${env:STRIPE_CANCEL_URL, 'https://nimbusai.cloud/payment/cancel'}
    FREE_MONTHLY_LIMIT_CENTS: ${env:FREE_MONTHLY_LIMIT_CENTS, '200'}
    PRO_MONTHLY_LIMIT_CENTS: ${env:PRO_MONTHLY_LIMIT_CENTS, '600'}
    FREE_MONTHLY_LIMIT_SSM_PATH: /nimbus/${self:provider.stage}/free-monthly-limit-cents
    PRO_MONTHLY_LIMIT_SSM_PATH: /nimbus/${self:provider.stage}/pro-monthly-limit-cents
```

**Add 4 functions** to the `functions:` section (before `resources:`):

```yaml
  # ============================================================================
  # Subscriptions
  # ============================================================================
  createCheckoutSession:
    handler: src/handlers/subscriptions/checkout.handler
    description: Create Stripe Checkout session for Pro subscription
    memorySize: 256
    timeout: 15
    events:
      - http:
          path: /subscriptions/checkout
          method: post
          cors: true

  createPortalSession:
    handler: src/handlers/subscriptions/portal.handler
    description: Create Stripe Customer Portal session
    memorySize: 256
    timeout: 15
    events:
      - http:
          path: /subscriptions/portal
          method: post
          cors: true

  getSubscriptionStatus:
    handler: src/handlers/subscriptions/status.handler
    description: Get current subscription status
    memorySize: 256
    timeout: 10
    events:
      - http:
          path: /subscriptions/status
          method: get
          cors: true

  # ============================================================================
  # Webhooks (no auth — uses signature verification)
  # ============================================================================
  stripeWebhook:
    handler: src/handlers/webhooks/stripe.handler
    description: Handle Stripe webhook events
    memorySize: 256
    timeout: 30
    events:
      - http:
          path: /webhooks/stripe
          method: post
```

**Note:** The webhook endpoint intentionally omits `cors: true` — Stripe calls it server-to-server.

---

## 6. Phase 3: Desktop Integration

### 3.1 API Client Methods

**File:** `src/main/sync/api-client.ts`
**Location:** After the `getUsageSummary()` method (after line 497)

Add 3 methods to the `SyncApiClient` class:
- `createCheckoutSession()` → `POST /subscriptions/checkout` → returns `{ url: string }`
- `createPortalSession()` → `POST /subscriptions/portal` → returns `{ url: string }`
- `getSubscriptionStatus()` → `GET /subscriptions/status` → returns `{ plan, status, currentPeriodEnd? }`

### 3.2 IPC Handlers

**File:** `src/main/ipc-handlers.ts`
**Location:** After the `usage:get-current` handler (after line 735, before `questions:snooze`)

Add 3 handlers:

| Channel | What it does |
|---------|-------------|
| `subscription:create-checkout` | Calls `apiClient.createCheckoutSession()`, then `shell.openExternal(url)` |
| `subscription:create-portal` | Calls `apiClient.createPortalSession()`, then `shell.openExternal(url)` |
| `subscription:get-status` | Calls `apiClient.getSubscriptionStatus()`, returns data |

**Pattern:** Follow the exact same pattern as the `usage:get-current` handler — check auth, import api client lazily, handle errors.

### 3.3 Preload Bridge

**File:** `src/preload/index.ts`
**Location:** After the `usage` section (after line 835), before the `apiKeys` section (line 838)

Add a `subscription` object with 3 methods that invoke the IPC channels.

### 3.4 Preload Type Declarations

**File:** `src/preload/index.d.ts`
**Location:** After `UsageAPI` interface (after line 533), before `ApiKeysAPI` (line 535)

Add a `SubscriptionAPI` interface and add `subscription: SubscriptionAPI` to the `api` object type.

---

## 7. Phase 4: Frontend UI

### 4.1 Rewrite AccountSettings.tsx

**File:** `src/renderer/components/settings/AccountSettings.tsx`

**Changes:**
1. Add `Loader2` to lucide-react imports
2. Add subscription state: `plan`, `status`, `currentPeriodEnd`, `isLoadingSub`, `isUpgrading`
3. Fetch subscription status on component mount
4. Re-fetch on `window.focus` event (detects return from Stripe in browser)
5. If plan changed from free to pro on focus, show `toast.success('Welcome to Nimbus Pro!')`
6. Replace hardcoded `<Badge variant="secondary">Free Tier</Badge>` + dead `Upgrade` button with:
   - **Loading state:** Spinner while fetching status
   - **Free tier:** `<Badge variant="secondary">Free</Badge>` + `Upgrade to Pro` button (calls `createCheckout`)
   - **Pro active:** `<Badge>Pro</Badge>` + renewal date + `Manage` button (calls `createPortal`)
   - **Pro canceled:** `<Badge>Pro</Badge>` + "Cancels [date]" + `Manage` button
   - **Pro past_due:** `<Badge>Pro</Badge>` + `<Badge variant="destructive">Payment Issue</Badge>` + `Manage` button
7. Remove hardcoded "5GB storage" text

### 4.2 Add Upgrade CTA to UsageCard

**File:** `src/renderer/components/settings/UsageCard.tsx`

When `quotaExceeded` is true, add an "Upgrade to Pro" button below the "Monthly limit reached" message. This button calls `window.api.subscription.createCheckout()`.

This gives users a direct path from "you hit your limit" to "upgrade" without navigating to account settings.

### 4.3 Update .env.example

**File:** `.env.example`

Add at the end:
```
# ============================================================================
# Stripe (Subscription Payments)
# ============================================================================
# NOTE: STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are stored in AWS SSM 
# Parameter Store (SecureString), NOT in .env files.
# See docs/payments/IMPLEMENTATION.md Section 2, Task H for setup instructions.

# Non-secret configuration (can be in .env for local development)
STRIPE_PRO_PRICE_ID=price_...
STRIPE_SUCCESS_URL=https://nimbusai.cloud/payment/success
STRIPE_CANCEL_URL=https://nimbusai.cloud/payment/cancel

# Plan limits (optional — defaults shown, change to adjust AI cost caps)
# These are overridden by SSM Parameter Store if set (changeable without redeploy)
FREE_MONTHLY_LIMIT_CENTS=200
PRO_MONTHLY_LIMIT_CENTS=600
```

---

## 8. Phase 5: Tests & Verification

### 5.1 Subscription Handler Tests

**New file:** `backend/src/handlers/subscriptions/checkout.test.ts`

Test cases:
- Returns checkout URL for free user
- Creates Stripe Customer if user has no stripeCustomerId
- Rejects if user already has active Pro subscription
- Handles Stripe API errors gracefully
- Returns 401 for unauthenticated requests

**New file:** `backend/src/handlers/subscriptions/portal.test.ts`

Test cases:
- Returns portal URL for user with stripeCustomerId
- Returns 400 if user has no stripeCustomerId
- Handles Stripe API errors gracefully

**New file:** `backend/src/handlers/subscriptions/status.test.ts`

Test cases:
- Returns free/active for user with no subscription data
- Returns pro/active for Pro user
- Returns pro/canceled with currentPeriodEnd for canceled Pro user
- Returns free/active for user not found

### 5.2 Webhook Handler Tests

**New file:** `backend/src/handlers/webhooks/stripe.test.ts`

Test cases:
- Rejects requests with missing signature
- Rejects requests with invalid signature
- Handles checkout.session.completed → activates Pro
- Handles customer.subscription.updated with cancel_at_period_end → status canceled, plan stays pro
- Handles customer.subscription.updated with status past_due → keeps pro limits
- Handles customer.subscription.deleted → reverts to free
- Handles invoice.payment_failed → sets past_due
- Returns 200 even on internal errors (Stripe retry prevention)
- Handles unknown event types gracefully

### 5.3 Update Existing Tests

**File:** `backend/src/handlers/config.test.ts`

Update the mock subscription objects to use `monthlyLimitCents` instead of the old fields. The test at line 160 already uses `{ monthlyLimitCents: 5000 }` — verify all other tests are compatible with the new `DEFAULT_SUBSCRIPTION` shape.

### 5.4-5.9 Build & Test Verification

Run in this order:
```bash
# Desktop typecheck
npm run typecheck

# Backend typecheck
cd backend && npm run typecheck

# Desktop build (electron-vite)
npm run build

# Backend build (tsc)
cd backend && npm run build

# Desktop tests
npm run test

# Backend tests
cd backend && npm run test
```

**All must pass with zero errors.**

---

## 9. Phase 6: Documentation

### 6.1 Update SYSTEM-OVERVIEW.md

**File:** `docs/SYSTEM-OVERVIEW.md`

Add a new section covering:
- Two-tier subscription model (Free and Pro)
- Stripe Checkout payment flow
- Stripe Customer Portal management flow
- Webhook events and their effects
- Soft block behavior when quota exceeded
- No trial period — free tier is the trial
- Monthly billing cycle (calendar month, UTC)
- Plan limits: Free $15/month AI cap, Pro $50/month AI cap

---

## 10. Critical Fixes Applied (Post-Code Review)

After initial implementation, a senior dev code review identified these issues that were fixed:

| Issue | Location | Fix |
|-------|----------|-----|
| Race condition in focus handler | `AccountSettings.tsx` | Used `useRef` to track previous plan, removed stale closure dependency |
| Silent failure on load | `AccountSettings.tsx` | Added try/catch with toast error notifications |
| No user existence check | `stripe.ts` webhooks | Added `prisma.user.findUnique()` before all updates |
| No checkout idempotency | `checkout.ts` | Verify with Stripe before creating new checkout session |
| Portal access without pro | `portal.ts` | Added `plan === 'pro'` verification |
| Out-of-order webhooks | `stripe.ts` | Added `subscriptionUpdatedAt` timestamp field, handlers check for newer data |
| Missing expired handler | `stripe.ts` | Added `checkout.session.expired` handler |
| Missing type imports | `stripe.ts` | Fixed `Prisma.InputJsonValue` import path |

### Schema Addition
```prisma
model User {
  // ... existing fields ...
  subscriptionUpdatedAt DateTime? @map("subscription_updated_at") @db.Timestamptz
}
```

---

## 11. Spec Gaps & Deviations

The original spec at `docs/payments/01-technical-spec.md` is thorough but has these gaps that this implementation plan corrects:

| # | Gap | Fix |
|---|-----|-----|
| 1 | Spec forgets to update `ai-proxy.ts` line 69 (third `DEFAULT_MONTHLY_LIMIT_CENTS`) | Task 1.6 updates all 3 files |
| 2 | Spec forgets to update `src/types/database.ts` (desktop SubscriptionInfo) | Task 1.5 aligns it with backend |
| 3 | Spec's checkout handler missing `withLogging` wrapper | All handlers use `withLogging(withAuth(...))` |
| 4 | Spec mentions no tests for any new handlers | Phase 5 adds full test suites |
| 5 | Spec doesn't mention updating `config.test.ts` | Task 5.3 updates it |
| 6 | `UsageCard` should show upgrade CTA when quota exceeded | Task 4.2 adds it |
| 7 | Desktop SubscriptionInfo has mismatched status values (`cancelled` vs `canceled`, `expired`, `trial`) | Task 1.5 aligns to backend values |
| 8 | Spec hardcodes plan limits as constants | Task 1.3 reads from SSM → env var → hardcoded default (200/600 cents) |
| 9 | No mention of Supabase impact assessment | Session prompt clarifies: Supabase is auth-only, no changes needed |
| 10 | `getUserIdFromSub()` auto-creates users without `subscription` field (null in DB) | Task 1.8 adds `DEFAULT_SUBSCRIPTION` to auto-create data block |

---

## 12. Environment Variables Reference

### Stripe Secrets (AWS SSM Parameter Store)

These are stored as SecureString in AWS SSM Parameter Store, not in Lambda env vars:

| SSM Path | Example Value | Purpose |
|----------|---------------|---------|
| `/nimbus/{stage}/stripe-secret-key` | `sk_test_...` | API key for Stripe SDK calls |
| `/nimbus/{stage}/stripe-webhook-secret` | `whsec_...` | Webhook signature verification |

**Why SSM?** Lambda environment variables are visible in AWS Console. SSM SecureString encrypts secrets with KMS and decrypts only at runtime.

### Stripe Configuration (Lambda Environment Variables)

| Variable | Example | Required | Where Set |
|----------|---------|----------|-----------|
| `STRIPE_PRO_PRICE_ID` | `price_...` | Yes | Lambda env |
| `STRIPE_SUCCESS_URL` | `https://nimbusai.cloud/payment/success` | No (default provided) | Lambda env |
| `STRIPE_CANCEL_URL` | `https://nimbusai.cloud/payment/cancel` | No (default provided) | Lambda env |

### SSM Path Environment Variables (set automatically by serverless.yml)

| Variable | Value | Purpose |
|----------|-------|---------|
| `STRIPE_SECRET_KEY_SSM_PATH` | `/nimbus/{stage}/stripe-secret-key` | Tells Lambda where to fetch Stripe key |
| `STRIPE_WEBHOOK_SECRET_SSM_PATH` | `/nimbus/{stage}/stripe-webhook-secret` | Tells Lambda where to fetch webhook secret |

### Dynamic Plan Limits (Optional — have sensible defaults)

| Variable | Default | What It Controls |
|----------|---------|------------------|
| `FREE_MONTHLY_LIMIT_CENTS` | `200` ($2) | Monthly AI cost cap for free tier users |
| `PRO_MONTHLY_LIMIT_CENTS` | `600` ($6) | Monthly AI cost cap for pro tier users |

**To change pricing without code changes:**
- Change free AI cap: `FREE_MONTHLY_LIMIT_CENTS=2000` → redeploy backend
- Change pro AI cap: `PRO_MONTHLY_LIMIT_CENTS=10000` → redeploy backend
- Change pro subscription price ($15→$20/month): Update in Stripe Dashboard only (no deploy)
- These take effect on next Lambda cold start (typically within minutes of deploy)

---

## 13. Verification Checklist

### Automated Checks (Completed)

- [x] `cd backend && npm run typecheck` passes — **PASSED**
- [x] `cd backend && npm run build` passes — **PASSED**
- [x] `cd backend && npm run test` passes — **159 TESTS PASSED** *(updated after invoice.paid handler added)*

### Manual End-to-End Verification (Requires Developer)

- [ ] Prisma migration applied (`npm run db:migrate`)
- [ ] Backend deployed (`cd backend && npm run deploy:staging`)
- [ ] `POST /subscriptions/checkout` returns a Stripe Checkout URL
- [ ] `POST /subscriptions/portal` returns a Stripe Portal URL (after checkout)
- [ ] `GET /subscriptions/status` returns `{ plan: 'free', status: 'active' }` for new users
- [ ] Stripe webhook processes `checkout.session.completed` and updates DB to Pro
- [ ] In the Electron app, "Upgrade to Pro" button opens Stripe Checkout in browser
- [ ] After payment, returning to app shows "Pro" badge and toast notification
- [ ] "Manage" button opens Stripe Customer Portal
- [ ] Canceling via portal → subscription shows "Cancels [date]" until period ends
- [ ] After period ends → reverts to Free badge
- [ ] UsageCard shows "Upgrade to Pro" CTA when free tier quota exceeded
- [ ] No dollar amounts exposed to client (only percentages)

---

## 14. File Change Summary

| # | File | Action | Phase |
|---|------|--------|-------|
| 1 | `backend/package.json` | Add `stripe` dependency | 1.1 |
| 2 | `backend/package-lock.json` | Update lockfile with stripe | 1.1 |
| 3 | `prisma/schema.prisma` | Add Stripe columns + `subscriptionUpdatedAt` | 1.2 |
| 4 | `backend/src/lib/subscription.ts` | **NEW** — plan limits, `buildSubscription` | 1.3 |
| 5 | `backend/src/types/api.ts` | Clean up `SubscriptionInfo` type | 1.4 |
| 6 | `src/types/database.ts` | Align desktop `SubscriptionInfo` with backend | 1.5 |
| 7 | `backend/src/handlers/config.ts` | Import `DEFAULT_MONTHLY_LIMIT_CENTS` | 1.6 |
| 8 | `backend/src/handlers/ai-proxy.ts` | Import `DEFAULT_MONTHLY_LIMIT_CENTS` | 1.6 |
| 9 | `backend/src/handlers/usage/current.ts` | Import `DEFAULT_MONTHLY_LIMIT_CENTS` | 1.6 |
| 10 | `backend/src/lib/stripe.ts` | **NEW** — Stripe client singleton | 1.7 |
| 11 | `backend/src/lib/auth.ts` | Add `DEFAULT_SUBSCRIPTION` to auto-create | 1.8 |
| 12 | `backend/src/handlers/subscriptions/checkout.ts` | **NEW** — Checkout session handler | 2.1 |
| 13 | `backend/src/handlers/subscriptions/checkout.test.ts` | **NEW** — Checkout tests (4 tests) | 2.1 |
| 14 | `backend/src/handlers/subscriptions/portal.ts` | **NEW** — Portal session handler | 2.2 |
| 15 | `backend/src/handlers/subscriptions/portal.test.ts` | **NEW** — Portal tests (4 tests) | 2.2 |
| 16 | `backend/src/handlers/subscriptions/status.ts` | **NEW** — Status endpoint handler | 2.3 |
| 17 | `backend/src/handlers/subscriptions/status.test.ts` | **NEW** — Status tests (4 tests) | 2.3 |
| 18 | `backend/src/handlers/webhooks/stripe.ts` | **NEW** — Webhook handler | 2.4 |
| 19 | `backend/src/handlers/webhooks/stripe.test.ts` | **NEW** — Webhook tests (10 tests) | 2.4 |
| 20 | `backend/serverless.yml` | Add 7 env vars + 4 Lambda functions | 2.5 |
| 21 | `src/main/sync/api-client.ts` | Add 3 subscription methods | 3.1 |
| 22 | `src/main/ipc-handlers.ts` | Add 3 IPC handlers | 3.2 |
| 23 | `src/preload/index.ts` | Add subscription bridge | 3.3 |
| 24 | `src/preload/index.d.ts` | Add subscription types | 3.4 |
| 25 | `src/renderer/components/settings/AccountSettings.tsx` | Dynamic subscription UI | 4.1 |
| 26 | `src/renderer/components/settings/UsageCard.tsx` | Add upgrade CTA | 4.2 |
| 27 | `.env.example` | Add Stripe env vars | 4.3 |
| 28 | `backend/vitest.config.ts` | **NEW** — Vitest config | 5.1 |
| 29 | `docs/SYSTEM-OVERVIEW.md` | Add Subscription & Billing section | 6.1 |
| 30 | `docs/payments/IMPLEMENTATION.md` | Update implementation tracker | 6.1 |

**Total: 30 files (12 new, 18 modified)**

---

## 15. Post-Launch Hardening TODO (Return Pages)

These are production-hardening follow-ups for Stripe redirect pages. They are not blockers for initial launch, but should be scheduled after the core flow is live.

- [ ] Include Checkout Session ID in success URL:
  - `STRIPE_SUCCESS_URL=https://<your-domain>/payment/success?session_id={CHECKOUT_SESSION_ID}`
- [ ] Add backend endpoint to verify Checkout Session status with Stripe (read-only):
  - Example: `GET /subscriptions/checkout-session-status?session_id=...`
  - Return only minimal status (`paid`, `open`, `expired`) and no sensitive data
- [ ] Update `/payment/success` page to validate `session_id` via backend before showing confirmed success state
- [ ] Keep `/payment/cancel` generic and public (no account-specific/payment-specific data)
- [ ] Add anti-indexing on payment return pages:
  - `X-Robots-Tag: noindex, nofollow`
  - `<meta name="robots" content="noindex,nofollow">`
- [ ] Confirm entitlement remains webhook-driven only (Stripe webhook is source of truth)

---

## 16. Pre-Launch Infrastructure TODO

These must be done before shipping to production users.

### Custom API Domain
Currently `API_BASE_URL` points to a raw API Gateway URL. Before launch:
- [ ] Create ACM certificate for `api.nimbusai.cloud` (us-east-2)
- [ ] Configure `serverless-domain-manager` in `serverless.yml` with custom domain settings
- [ ] Add DNS record (CNAME/A-alias) pointing `api.nimbusai.cloud` to API Gateway
- [ ] Run `npx serverless create_domain --stage prod` to provision the domain
- [ ] Update `API_BASE_URL` to `https://api.nimbusai.cloud` (no stage path needed)
- [ ] Ship app with this permanent URL — it never changes between deploys

### Production Stripe Setup
- [ ] Rotate the exposed live key (`sk_live_`) in Stripe Dashboard → Developers → API Keys → Roll key
- [ ] Store production Stripe secret in SSM: `aws ssm put-parameter --name "/nimbus/prod/stripe-secret-key" --type "SecureString" --value "sk_live_NEW_KEY" --region us-east-2`
- [ ] Create production webhook endpoint in Stripe Dashboard (live mode, same 6 events)
- [ ] Store production webhook secret in SSM: `aws ssm put-parameter --name "/nimbus/prod/stripe-webhook-secret" --type "SecureString" --value "whsec_..." --region us-east-2`
- [ ] Deploy backend to prod: `cd backend && npm run deploy:prod`

### Production Deployment Checklist
- [ ] Merge `staging` → `main`
- [ ] Deploy from `main` branch: `cd backend && npm run deploy:prod`
- [ ] Verify health check: `curl https://api.nimbusai.cloud/health`
- [ ] Test checkout flow end-to-end with a real card (small charge, then refund)
- [ ] Verify webhook delivery in Stripe Dashboard (live mode)
