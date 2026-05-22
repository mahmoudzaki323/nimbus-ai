# Payments: Postponed Fixes

Items identified during the Stripe integration code review that were intentionally
deferred. Each item includes context on why it was deferred and when to revisit.

---

## #3 — Quota Bypass (Client Can Call AI Directly)

**Risk**: The desktop app fetches a Gemini API key and could theoretically call AI
directly, bypassing the backend's `POST /ai/proxy` cost tracking.

**Current mitigations**:
- Desktop app defaults to proxy mode (`_useProxy = true` in `ai-key-manager.ts`)
- The old `GET /config/ai-key` endpoint is deprecated with console warnings
- API key rotates every 24 hours

**Why deferred**: Low risk at current scale. Users would need to intentionally extract
the key. The proxy is the default path and tracks all usage.

**Revisit when**: User base grows to 100+ paying users, or if you see unexplained
discrepancies between Gemini usage in Google Cloud Console vs. your `api_usage` table.

---

## #10 — `/config/ai-key` Endpoint Still Active

**What**: `GET /config/ai-key` returns the raw Gemini API key to authenticated clients.

**Current state**:
- Marked `@deprecated` in code with console.warn logging
- Desktop app defaults to proxy mode (doesn't call this endpoint normally)
- Acts as safety net if the `POST /ai/proxy` endpoint fails

**Why deferred**: Tied to #3. Removing it eliminates the fallback path — if the proxy
goes down, AI stops working entirely. Keep as safety net until proxy is proven stable.

**Revisit when**: After 3+ months of stable proxy operation with zero fallback usage
(check CloudWatch logs for the deprecation warning).

---

## #15 — No Reconciliation Cron for Missed Webhooks

**What**: If Stripe webhook delivery fails all retries (3 days), the database gets out
of sync with Stripe. A user could be paying but stuck on "free", or canceled but still
on "pro".

**Current mitigations**:
- Stripe retries webhooks for 3 days with exponential backoff
- Atomic timestamp guards prevent out-of-order event processing
- Webhook handler returns 500 for transient errors (triggers Stripe retry)

**Why deferred**: Stripe's retry mechanism is very reliable. At current scale, you can
manually check the Stripe Dashboard if something seems off.

**Revisit when**: You have 50+ paying subscribers, or if a customer reports their plan
is out of sync. Consider building a manual `/admin/reconcile` endpoint first before
investing in an automated cron.

---

## #21 — `costCents` Uses Float (Precision Risk)

**What**: The `costCents` field in the `ApiUsage` model uses `Float` type. Floating-point
arithmetic has tiny rounding errors (e.g., `0.1 + 0.2 = 0.30000000000000004`).

**Practical impact**: At the scale of cents (5-50 cents per AI call), the error per value
is ~10^-15. You'd need billions of aggregated rows before the accumulated error reaches
1 cent.

**Why deferred**: Not a practical risk at current scale. The user confirmed this is not
needed unless per-token pricing is introduced.

**Revisit when**: If you move to sub-cent or per-token pricing. Migration would change
the Prisma schema from `Float` to `Decimal` (PostgreSQL `numeric` type).

---

## #27 — Missing Webhook Events (Dispute & Refund)

**What**: The webhook handler does not process `charge.dispute.created` or
`charge.refunded` events. If a customer disputes a charge or you issue a refund,
their subscription status in the database won't update automatically.

**Current handling**:
- Stripe sends email notifications for both events
- Disputes: You respond via Stripe Dashboard (7-21 day response window)
- Refunds: You process manually via Stripe Dashboard

**Why deferred**: Both events are extremely rare for SaaS products. At current scale,
email notifications + manual DB updates are sufficient.

**Revisit when**: You have 100+ paying subscribers, or if you want full automation for
support workflows. Implementation would add ~50 lines of webhook handler code.

---

## #30 — Same-Second Webhook Event Collision

**What**: The `atomicSubscriptionUpdate` function uses strict less-than (`lt`) on
`subscriptionUpdatedAt` to prevent out-of-order webhook processing. Stripe event
timestamps are second-precision, so two different events for the same customer with
the same `created` timestamp would cause the second event to be silently dropped.

**Current mitigations**:
- Stripe rarely fires two events for the same customer in the same second
- Events carry full state (not deltas), so the next event self-corrects
- The timestamp guard correctly handles 99.99% of out-of-order scenarios

**Fix proposal**: Add a `lastStripeEventId` column to the User table. Store the last
processed event ID alongside the timestamp. Before processing, check if the event ID
was already processed (dedup). This handles both same-second collisions and exact
event retries.

**Why deferred**: The collision scenario is extremely rare in practice. The consequence
is minor — one event is skipped, but the next event (seconds later) carries the
correct full state. The fix requires a schema migration.

**Revisit when**: If you observe `count: 0` warnings in webhook logs that correlate
with customer complaints about incorrect plan status.

---

## #31 — Silent Pro Activation Failure (No DLQ)

**What**: If `handleCheckoutCompleted` finds no user matching `stripeCustomerId`,
it logs an error and returns 200 to Stripe. Stripe will not retry. The user paid
but their Pro subscription was never activated.

**Current mitigations**:
- `checkout.ts` creates the Stripe customer and saves `stripeCustomerId` to the user
  record before creating the checkout session, so the mapping should always exist
- The handler now logs at ERROR level (`CRITICAL: checkout.completed ... matched 0 users`)
  for CloudWatch alarm visibility

**Fix proposal**: Create a `failed_webhooks` DLQ table. When `atomicSubscriptionUpdate`
returns 0 for `checkout.session.completed`, insert a record with the event ID, customer
ID, subscription ID, and timestamp. Build an admin endpoint or cron to review and
manually reconcile these failures.

**Why deferred**: The checkout flow (checkout.ts) always creates the Stripe customer
and saves the ID before creating the session, so this scenario should not happen in
normal operation. It would require a race condition or DB failure during customer
creation. At current scale, the ERROR log + CloudWatch alarm is sufficient.

**Revisit when**: You have 50+ paying subscribers, or if a customer reports paying
but not getting Pro access. Set up a CloudWatch metric filter on the pattern
`CRITICAL: checkout.completed` and alarm on count > 0.
