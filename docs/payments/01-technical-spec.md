# Stripe Subscription Integration — Technical Spec

> This document is a self-contained specification for implementing Stripe subscription payments in Nimbus. An AI coding agent should be able to complete this implementation using only this document and the codebase.

## Overview

Add Stripe Checkout-based subscriptions with two tiers: **Free** (default) and **Pro** ($15/month). Users click "Upgrade" in Settings, which opens Stripe's hosted Checkout page in their default browser. Stripe webhooks update the subscription state in our database. The Electron app detects the change when the user returns.

**Payment flow:** Electron app → Backend creates Stripe Checkout Session → `shell.openExternal(url)` → User pays on Stripe → Stripe webhook updates DB → App polls and detects change → Toast notification.

**Cancellation flow:** User clicks "Manage" → opens Stripe Customer Portal in browser → cancels there → Stripe webhook updates DB.

---

## 1. Backend: Install Stripe SDK

**File:** `backend/package.json`

```bash
cd backend && npm install stripe
```

This installs the `stripe` Node.js SDK. The package is ~1.5MB bundled — well within Lambda memory limits at 256MB.

---

## 2. Prisma Schema Changes

**File:** `prisma/schema.prisma`

Add two columns to the `User` model, immediately after the `subscription` JSONB field (line 25):

```prisma
  // Stripe integration
  stripeCustomerId     String?  @unique @map("stripe_customer_id") @db.VarChar(255)
  stripeSubscriptionId String?  @map("stripe_subscription_id") @db.VarChar(255)
```

- `stripeCustomerId` is `@unique` so webhook handlers can look up users by Stripe customer ID.
- `stripeSubscriptionId` stores the active subscription for portal session creation.
- Both are nullable — existing users have no Stripe data.

After editing the schema, run the migration:

```bash
npm run db:migrate -- --name add_stripe_fields
```

---

## 3. Clean Up SubscriptionInfo Type

**File:** `backend/src/types/api.ts`

### 3a. Replace the `SubscriptionInfo` interface (lines 108-116)

**Replace:**
```typescript
export interface SubscriptionInfo {
  plan: 'free' | 'pro' | 'enterprise'
  status: 'active' | 'canceled' | 'past_due'
  storage_used_gb: number
  storage_limit_gb: number
  api_calls_used: number
  api_calls_limit: number
  current_period_end?: string
}
```

**With:**
```typescript
export interface SubscriptionInfo {
  plan: 'free' | 'pro'
  status: 'active' | 'canceled' | 'past_due'
  monthlyLimitCents: number
  currentPeriodEnd?: string
}
```

### 3b. Replace the `DEFAULT_SUBSCRIPTION` constant (lines 205-212)

**Replace:**
```typescript
export const DEFAULT_SUBSCRIPTION: SubscriptionInfo = {
  plan: 'free',
  status: 'active',
  storage_used_gb: 0,
  storage_limit_gb: 5,
  api_calls_used: 0,
  api_calls_limit: 100,
}
```

**With:**
```typescript
export const DEFAULT_SUBSCRIPTION: SubscriptionInfo = {
  plan: 'free',
  status: 'active',
  monthlyLimitCents: 1500,
}
```

---

## 4. Create Shared Plan Constants

**New file:** `backend/src/lib/subscription.ts`

```typescript
/**
 * Subscription plan limits.
 *
 * monthlyLimitCents = maximum AI usage cost (in USD cents) allowed per calendar month.
 * Free: $15/month AI cost cap
 * Pro:  $50/month AI cost cap
 */
export const PLAN_LIMITS = {
  free: { monthlyLimitCents: 1500 },
  pro: { monthlyLimitCents: 5000 },
} as const

export type PlanName = keyof typeof PLAN_LIMITS

export const DEFAULT_MONTHLY_LIMIT_CENTS = PLAN_LIMITS.free.monthlyLimitCents

/**
 * Build a subscription JSONB object for a given plan.
 */
export function buildSubscription(
  plan: PlanName,
  status: 'active' | 'canceled' | 'past_due' = 'active',
  currentPeriodEnd?: string
) {
  return {
    plan,
    status,
    monthlyLimitCents: PLAN_LIMITS[plan].monthlyLimitCents,
    ...(currentPeriodEnd && { currentPeriodEnd }),
  }
}
```

### 4b. Update config.ts to use shared constant

**File:** `backend/src/handlers/config.ts`

- Remove line 10: `const DEFAULT_MONTHLY_LIMIT_CENTS = 1500`
- Add import at top: `import { DEFAULT_MONTHLY_LIMIT_CENTS } from '../lib/subscription.js'`
- The rest of the file is unchanged — it already reads `monthlyLimitCents` from the subscription JSONB.

### 4c. Update usage/current.ts to use shared constant

**File:** `backend/src/handlers/usage/current.ts`

- Remove line 10: `const DEFAULT_MONTHLY_LIMIT_CENTS = 1500`
- Add import at top: `import { DEFAULT_MONTHLY_LIMIT_CENTS } from '../../lib/subscription.js'`
- The rest of the file is unchanged.

---

## 5. Create Stripe Client Singleton

**New file:** `backend/src/lib/stripe.ts`

```typescript
import Stripe from 'stripe'

let stripeInstance: Stripe | null = null

/**
 * Get the Stripe client singleton.
 * Follows the same lazy-init pattern as db.ts and ssm.ts.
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

---

## 6. Create Subscription Handlers

### 6a. POST /subscriptions/checkout

**New file:** `backend/src/handlers/subscriptions/checkout.ts`

Creates a Stripe Checkout Session for the Pro plan. If the user doesn't have a Stripe Customer yet, one is created first.

```typescript
import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withDb } from '../../lib/db.js'
import { getStripe } from '../../lib/stripe.js'
import { BadRequestError } from '../../lib/errors.js'
import { success, handleError } from '../../lib/response.js'
import type { AuthenticatedEvent } from '../../types/api.js'

async function createCheckoutSession(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const stripe = getStripe()

    const result = await withDb(async (prisma) => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, stripeCustomerId: true, subscription: true },
      })

      if (!user) {
        throw new BadRequestError('User not found')
      }

      // Check if already on Pro
      if (user.subscription && typeof user.subscription === 'object' && !Array.isArray(user.subscription)) {
        const sub = user.subscription as Record<string, unknown>
        if (sub.plan === 'pro' && sub.status === 'active') {
          throw new BadRequestError('You already have an active Pro subscription')
        }
      }

      // Create Stripe Customer if needed
      let customerId = user.stripeCustomerId
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: { userId },
        })
        customerId = customer.id

        await prisma.user.update({
          where: { id: userId },
          data: { stripeCustomerId: customerId },
        })
      }

      // Create Checkout Session
      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        line_items: [
          {
            price: process.env.STRIPE_PRO_PRICE_ID!,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: process.env.STRIPE_SUCCESS_URL || 'https://nimbusai.cloud/payment/success',
        cancel_url: process.env.STRIPE_CANCEL_URL || 'https://nimbusai.cloud/payment/cancel',
        metadata: { userId },
        allow_promotion_codes: true,
      })

      return { url: session.url }
    })

    return success(result)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withAuth(createCheckoutSession)
```

### 6b. POST /subscriptions/portal

**New file:** `backend/src/handlers/subscriptions/portal.ts`

Creates a Stripe Billing Portal session so users can manage/cancel their subscription.

```typescript
import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withDb } from '../../lib/db.js'
import { getStripe } from '../../lib/stripe.js'
import { BadRequestError } from '../../lib/errors.js'
import { success, handleError } from '../../lib/response.js'
import type { AuthenticatedEvent } from '../../types/api.js'

async function createPortalSession(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth
    const stripe = getStripe()

    const result = await withDb(async (prisma) => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { stripeCustomerId: true },
      })

      if (!user?.stripeCustomerId) {
        throw new BadRequestError('No subscription to manage. Upgrade to Pro first.')
      }

      const session = await stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId,
        return_url: process.env.STRIPE_SUCCESS_URL || 'https://nimbusai.cloud/payment/success',
      })

      return { url: session.url }
    })

    return success(result)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withAuth(createPortalSession)
```

### 6c. GET /subscriptions/status

**New file:** `backend/src/handlers/subscriptions/status.ts`

Lightweight endpoint that reads subscription state from the DB (no Stripe API call).

```typescript
import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import { withAuth } from '../../lib/auth.js'
import { withDb } from '../../lib/db.js'
import { success, handleError } from '../../lib/response.js'
import type { AuthenticatedEvent } from '../../types/api.js'

async function getSubscriptionStatus(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  try {
    const { userId } = event.auth

    const result = await withDb(async (prisma) => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { subscription: true },
      })

      if (!user) {
        return { plan: 'free', status: 'active' }
      }

      if (user.subscription && typeof user.subscription === 'object' && !Array.isArray(user.subscription)) {
        const sub = user.subscription as Record<string, unknown>
        return {
          plan: (sub.plan as string) || 'free',
          status: (sub.status as string) || 'active',
          currentPeriodEnd: (sub.currentPeriodEnd as string) || undefined,
        }
      }

      return { plan: 'free', status: 'active' }
    })

    return success(result)
  } catch (error) {
    return handleError(error)
  }
}

export const handler = withAuth(getSubscriptionStatus)
```

---

## 7. Create Stripe Webhook Handler

**New file:** `backend/src/handlers/webhooks/stripe.ts`

This handler does NOT use `withAuth`. It verifies the Stripe webhook signature instead.

**Critical:** The raw request body is needed for signature verification. API Gateway may base64-encode it.

```typescript
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { getStripe } from '../../lib/stripe.js'
import { withDb } from '../../lib/db.js'
import { buildSubscription } from '../../lib/subscription.js'
import type Stripe from 'stripe'

/**
 * POST /webhooks/stripe
 *
 * Handles Stripe webhook events. No JWT auth — uses Stripe signature verification.
 *
 * Events handled:
 * - checkout.session.completed  → User completed payment, activate Pro
 * - customer.subscription.updated → Status change (cancel, past_due, etc.)
 * - customer.subscription.deleted → Subscription ended, revert to Free
 * - invoice.payment_failed → Payment failed, mark as past_due
 */
export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const stripe = getStripe()
  const sig = event.headers['Stripe-Signature'] || event.headers['stripe-signature']
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET

  if (!sig || !event.body || !webhookSecret) {
    return { statusCode: 400, body: 'Missing signature, body, or webhook secret', headers: {} }
  }

  // API Gateway may base64-encode the body
  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf-8')
    : event.body

  let stripeEvent: Stripe.Event
  try {
    stripeEvent = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)
  } catch (err) {
    console.error('Webhook signature verification failed:', err)
    return { statusCode: 400, body: 'Invalid signature', headers: {} }
  }

  try {
    switch (stripeEvent.type) {
      case 'checkout.session.completed':
        await handleCheckoutCompleted(stripeEvent.data.object as Stripe.Checkout.Session)
        break
      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(stripeEvent.data.object as Stripe.Subscription)
        break
      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(stripeEvent.data.object as Stripe.Subscription)
        break
      case 'invoice.payment_failed':
        await handlePaymentFailed(stripeEvent.data.object as Stripe.Invoice)
        break
      default:
        console.log(`Unhandled Stripe event type: ${stripeEvent.type}`)
    }
  } catch (err) {
    console.error(`Error handling ${stripeEvent.type}:`, err)
    // Return 200 anyway so Stripe doesn't retry indefinitely.
    // The error is logged for investigation.
  }

  return {
    statusCode: 200,
    body: JSON.stringify({ received: true }),
    headers: { 'Content-Type': 'application/json' },
  }
}

// ---------------------------------------------------------------------------
// Event Handlers
// ---------------------------------------------------------------------------

async function handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
  const customerId = session.customer as string
  const subscriptionId = session.subscription as string

  if (!customerId || !subscriptionId) {
    console.warn('checkout.session.completed missing customer or subscription ID')
    return
  }

  // Retrieve the subscription to get the current_period_end
  const stripe = getStripe()
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)

  await withDb(async (prisma) => {
    await prisma.user.update({
      where: { stripeCustomerId: customerId },
      data: {
        stripeSubscriptionId: subscriptionId,
        subscription: buildSubscription(
          'pro',
          'active',
          new Date(subscription.current_period_end * 1000).toISOString()
        ),
      },
    })
  })

  console.log(`Activated Pro for customer ${customerId}`)
}

async function handleSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
  const customerId = subscription.customer as string
  const status = subscription.status

  // If user canceled but period hasn't ended yet, keep pro access
  if (subscription.cancel_at_period_end && status === 'active') {
    await withDb(async (prisma) => {
      await prisma.user.update({
        where: { stripeCustomerId: customerId },
        data: {
          subscription: buildSubscription(
            'pro',
            'canceled', // Show as canceled in UI, but limits stay at Pro level
            new Date(subscription.current_period_end * 1000).toISOString()
          ),
        },
      })
    })
    console.log(`Subscription canceled (access until period end) for customer ${customerId}`)
    return
  }

  // Map Stripe status to our status
  let ourStatus: 'active' | 'canceled' | 'past_due' = 'active'
  let plan: 'free' | 'pro' = 'pro'

  if (status === 'past_due') {
    ourStatus = 'past_due'
    plan = 'pro' // Keep pro limits during grace period
  } else if (status === 'canceled' || status === 'unpaid') {
    ourStatus = 'canceled'
    plan = 'free'
  } else if (status === 'active') {
    ourStatus = 'active'
    plan = 'pro'
  }

  await withDb(async (prisma) => {
    await prisma.user.update({
      where: { stripeCustomerId: customerId },
      data: {
        subscription: buildSubscription(
          plan,
          ourStatus,
          new Date(subscription.current_period_end * 1000).toISOString()
        ),
      },
    })
  })

  console.log(`Subscription updated to ${plan}/${ourStatus} for customer ${customerId}`)
}

async function handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
  const customerId = subscription.customer as string

  await withDb(async (prisma) => {
    await prisma.user.update({
      where: { stripeCustomerId: customerId },
      data: {
        stripeSubscriptionId: null,
        subscription: buildSubscription('free', 'active'),
      },
    })
  })

  console.log(`Subscription deleted, reverted to free for customer ${customerId}`)
}

async function handlePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
  const customerId = invoice.customer as string
  if (!customerId) return

  await withDb(async (prisma) => {
    // Keep pro limits during grace period so user can fix payment
    await prisma.user.update({
      where: { stripeCustomerId: customerId as string },
      data: {
        subscription: buildSubscription('pro', 'past_due'),
      },
    })
  })

  console.log(`Payment failed, marked as past_due for customer ${customerId}`)
}
```

---

## 8. Update serverless.yml

**File:** `backend/serverless.yml`

### 8a. Add environment variables to `provider.environment` (after line 24)

```yaml
    STRIPE_SECRET_KEY: ${env:STRIPE_SECRET_KEY}
    STRIPE_WEBHOOK_SECRET: ${env:STRIPE_WEBHOOK_SECRET}
    STRIPE_PRO_PRICE_ID: ${env:STRIPE_PRO_PRICE_ID}
    STRIPE_SUCCESS_URL: ${env:STRIPE_SUCCESS_URL, 'https://nimbusai.cloud/payment/success'}
    STRIPE_CANCEL_URL: ${env:STRIPE_CANCEL_URL, 'https://nimbusai.cloud/payment/cancel'}
```

### 8b. Add Lambda functions to `functions:` section

Add these at the end of the `functions:` block, before any closing yaml:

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

**Note:** The webhook endpoint has NO `cors: true` — Stripe calls it server-to-server.

---

## 9. Update .env.example

**File:** `.env.example`

Add at the end:

```
# ============================================================================
# Stripe (Subscription Payments)
# ============================================================================
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRO_PRICE_ID=price_...
STRIPE_SUCCESS_URL=https://nimbusai.cloud/payment/success
STRIPE_CANCEL_URL=https://nimbusai.cloud/payment/cancel
```

---

## 10. Desktop App: API Client Methods

**File:** `src/main/sync/api-client.ts`

Add these three methods to the `SyncApiClient` class (after the existing `getUsageSummary` method):

```typescript
  // ============================================================================
  // Subscriptions
  // ============================================================================

  /**
   * Create a Stripe Checkout session for Pro subscription upgrade.
   * Returns a URL to open in the user's default browser.
   */
  async createCheckoutSession(): Promise<ApiResponse<{ url: string }>> {
    return this.request<{ url: string }>('POST', '/subscriptions/checkout')
  }

  /**
   * Create a Stripe Customer Portal session for subscription management.
   * Returns a URL to open in the user's default browser.
   */
  async createPortalSession(): Promise<ApiResponse<{ url: string }>> {
    return this.request<{ url: string }>('POST', '/subscriptions/portal')
  }

  /**
   * Get the current user's subscription status.
   */
  async getSubscriptionStatus(): Promise<ApiResponse<{
    plan: string
    status: string
    currentPeriodEnd?: string
  }>> {
    return this.request('GET', '/subscriptions/status')
  }
```

---

## 11. Desktop App: IPC Handlers

**File:** `src/main/ipc-handlers.ts`

Add these handlers after the `usage:get-current` handler (after line 720). Follow the exact same pattern as the usage handler:

```typescript
  // ============================================================================
  // Subscriptions
  // ============================================================================

  ipcMain.handle('subscription:create-checkout', async () => {
    try {
      const user = await getCurrentUser()
      if (!user?.id) return { success: false, error: 'not_authenticated' }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()
      const response = await apiClient.createCheckoutSession()

      if (response.success && response.data?.url) {
        const { shell } = await import('electron')
        await shell.openExternal(response.data.url)
        return { success: true }
      }
      return { success: false, error: response.error || 'Failed to create checkout session' }
    } catch (error) {
      console.error('[IPC] Error creating checkout session:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  ipcMain.handle('subscription:create-portal', async () => {
    try {
      const user = await getCurrentUser()
      if (!user?.id) return { success: false, error: 'not_authenticated' }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()
      const response = await apiClient.createPortalSession()

      if (response.success && response.data?.url) {
        const { shell } = await import('electron')
        await shell.openExternal(response.data.url)
        return { success: true }
      }
      return { success: false, error: response.error || 'Failed to open billing portal' }
    } catch (error) {
      console.error('[IPC] Error creating portal session:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  ipcMain.handle('subscription:get-status', async () => {
    try {
      const user = await getCurrentUser()
      if (!user?.id) return { success: false, error: 'not_authenticated' }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()
      const response = await apiClient.getSubscriptionStatus()

      if (response.success && response.data) {
        return { success: true, data: response.data }
      }
      return { success: false, error: response.error || 'Failed to fetch subscription status' }
    } catch (error) {
      console.error('[IPC] Error fetching subscription status:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })
```

---

## 12. Preload Bridge

### 12a. Runtime bridge

**File:** `src/preload/index.ts`

Add a `subscription` section to the `api` object, after the `usage` section (after line 818) and before the `apiKeys` section:

```typescript
  // ============================================
  // Subscriptions
  // ============================================
  subscription: {
    createCheckout: () => ipcRenderer.invoke('subscription:create-checkout') as Promise<{
      success: boolean
      error?: string
    }>,
    createPortal: () => ipcRenderer.invoke('subscription:create-portal') as Promise<{
      success: boolean
      error?: string
    }>,
    getStatus: () => ipcRenderer.invoke('subscription:get-status') as Promise<{
      success: boolean
      data?: {
        plan: string
        status: string
        currentPeriodEnd?: string
      }
      error?: string
    }>,
  },
```

### 12b. Type declarations

**File:** `src/preload/index.d.ts`

Add the subscription type to the `api` interface. Find where the `usage` and `apiKeys` types are declared and add between them:

```typescript
  subscription: {
    createCheckout: () => Promise<{ success: boolean; error?: string }>
    createPortal: () => Promise<{ success: boolean; error?: string }>
    getStatus: () => Promise<{
      success: boolean
      data?: { plan: string; status: string; currentPeriodEnd?: string }
      error?: string
    }>
  }
```

---

## 13. Update AccountSettings Component

**File:** `src/renderer/components/settings/AccountSettings.tsx`

### 13a. Add imports

Add `useEffect` to the React import:
```typescript
import { useState, useEffect } from 'react'
```

Add `Loader2` to the lucide-react import:
```typescript
import { LogOut, Key, Mail, Crown, Info, Loader2 } from 'lucide-react'
```

### 13b. Add subscription state

Inside the `AccountSettings` function, after the existing `useState` declarations (after line 54), add:

```typescript
  // Subscription state
  const [subscription, setSubscription] = useState<{
    plan: string
    status: string
    currentPeriodEnd?: string
  } | null>(null)
  const [isLoadingSub, setIsLoadingSub] = useState(true)
  const [isUpgrading, setIsUpgrading] = useState(false)

  // Fetch subscription status on mount
  useEffect(() => {
    const fetchStatus = async () => {
      const result = await window.api.subscription.getStatus()
      if (result.success && result.data) {
        setSubscription(result.data)
      }
      setIsLoadingSub(false)
    }
    fetchStatus()
  }, [])

  // Re-fetch when window regains focus (user returns from Stripe in browser)
  useEffect(() => {
    const handleFocus = async () => {
      const result = await window.api.subscription.getStatus()
      if (result.success && result.data) {
        // Detect upgrade: was free/null, now pro
        const wasPro = subscription?.plan === 'pro'
        setSubscription(result.data)
        if (!wasPro && result.data.plan === 'pro') {
          toast.success('Welcome to Nimbus Pro!')
        }
      }
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [subscription?.plan])
```

### 13c. Update CardDescription

Change line 104 from:
```tsx
<CardDescription>Your account details and subscription status.</CardDescription>
```
To:
```tsx
<CardDescription>Your account details.</CardDescription>
```

### 13d. Replace the subscription section

Replace lines 122-141 (from `<Separator />` through the closing `</div>` of the subscription block) with:

```tsx
          <Separator />

          {/* Subscription */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                <Crown className="h-5 w-5 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium">Subscription</p>
                <div className="flex items-center gap-2">
                  {isLoadingSub ? (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : subscription?.plan === 'pro' ? (
                    <>
                      <Badge>Pro</Badge>
                      {subscription.status === 'past_due' && (
                        <Badge variant="destructive">Payment Issue</Badge>
                      )}
                      {subscription.status === 'canceled' && (
                        <span className="text-sm text-muted-foreground">
                          Cancels {subscription.currentPeriodEnd
                            ? new Date(subscription.currentPeriodEnd).toLocaleDateString()
                            : 'at period end'}
                        </span>
                      )}
                      {subscription.status === 'active' && subscription.currentPeriodEnd && (
                        <span className="text-sm text-muted-foreground">
                          Renews {new Date(subscription.currentPeriodEnd).toLocaleDateString()}
                        </span>
                      )}
                    </>
                  ) : (
                    <Badge variant="secondary">Free</Badge>
                  )}
                </div>
              </div>
            </div>
            {subscription?.plan === 'pro' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const result = await window.api.subscription.createPortal()
                  if (!result.success) {
                    toast.error(result.error || 'Failed to open billing portal')
                  }
                }}
              >
                Manage
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={isLoadingSub || isUpgrading}
                onClick={async () => {
                  setIsUpgrading(true)
                  const result = await window.api.subscription.createCheckout()
                  if (!result.success) {
                    toast.error(result.error || 'Failed to start checkout')
                  }
                  setIsUpgrading(false)
                }}
              >
                {isUpgrading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Opening...
                  </>
                ) : (
                  'Upgrade to Pro'
                )}
              </Button>
            )}
          </div>
```

### 13e. Update JSDoc header

Remove `* - Subscription status` from the JSDoc comment at the top of the file (line 7). Replace with:
```
 * - Subscription management (Free/Pro with Stripe)
```

---

## 14. Soft Block Behavior

When a free user hits their AI usage limit, recording continues but AI analysis pauses. This is already implemented:

- `backend/src/handlers/config.ts` returns `quotaExceeded: true` instead of an AI key when the limit is reached.
- The desktop AI orchestrator receives this and pauses AI processing.
- The `UsageCard` component already shows a "Limit Reached" badge.

**No changes needed** for soft block — it works with the existing quota system. When a user upgrades to Pro, the webhook sets `monthlyLimitCents: 5000`, and the next `config.ts` call will return the AI key again.

---

## 15. Update SYSTEM-OVERVIEW.md

**File:** `docs/SYSTEM-OVERVIEW.md`

Add a section about the subscription/payment flow. Include:
- Two tiers: Free (default, $15/month AI cap) and Pro ($15/month, $50/month AI cap)
- Stripe Checkout for payment (opens in browser)
- Stripe Customer Portal for management/cancellation
- Webhook events that update subscription state
- Soft block behavior when free limit reached
- No trial period

---

## Verification Checklist

1. `npm run typecheck` passes (root — checks desktop app types)
2. `cd backend && npm run typecheck` passes
3. Prisma migration applied successfully
4. Backend deploys without errors: `cd backend && npm run deploy:dev`
5. `POST /subscriptions/checkout` returns a Stripe Checkout URL
6. `POST /subscriptions/portal` returns a Stripe Portal URL (after checkout)
7. `GET /subscriptions/status` returns `{ plan: 'free', status: 'active' }` for new users
8. Stripe webhook processes `checkout.session.completed` and updates DB to Pro
9. In the Electron app, "Upgrade to Pro" button opens Stripe Checkout in browser
10. After payment, returning to app shows "Pro" badge and toast notification
11. "Manage" button opens Stripe Customer Portal
12. Canceling via portal → subscription shows "Cancels [date]" until period ends
13. After period ends → reverts to Free badge

## File Summary

| # | File | Action |
|---|------|--------|
| 1 | `backend/package.json` | Add `stripe` dependency |
| 2 | `prisma/schema.prisma` | Add `stripeCustomerId`, `stripeSubscriptionId` to User |
| 3 | `backend/src/types/api.ts` | Clean up `SubscriptionInfo`, remove storage fields |
| 4 | `backend/src/lib/subscription.ts` | **NEW** — plan limits, `buildSubscription` helper |
| 5 | `backend/src/lib/stripe.ts` | **NEW** — Stripe client singleton |
| 6 | `backend/src/handlers/subscriptions/checkout.ts` | **NEW** — create Checkout session |
| 7 | `backend/src/handlers/subscriptions/portal.ts` | **NEW** — create Portal session |
| 8 | `backend/src/handlers/subscriptions/status.ts` | **NEW** — get subscription status |
| 9 | `backend/src/handlers/webhooks/stripe.ts` | **NEW** — webhook handler |
| 10 | `backend/src/handlers/config.ts` | Import shared `DEFAULT_MONTHLY_LIMIT_CENTS` |
| 11 | `backend/src/handlers/usage/current.ts` | Import shared `DEFAULT_MONTHLY_LIMIT_CENTS` |
| 12 | `backend/serverless.yml` | Add 4 functions + 5 env vars |
| 13 | `.env.example` | Add Stripe env vars |
| 14 | `src/main/sync/api-client.ts` | Add 3 subscription methods |
| 15 | `src/main/ipc-handlers.ts` | Add 3 IPC handlers |
| 16 | `src/preload/index.ts` | Add subscription bridge |
| 17 | `src/preload/index.d.ts` | Add subscription types |
| 18 | `src/renderer/components/settings/AccountSettings.tsx` | Dynamic subscription UI |
| 19 | `docs/SYSTEM-OVERVIEW.md` | Document subscription flow |
