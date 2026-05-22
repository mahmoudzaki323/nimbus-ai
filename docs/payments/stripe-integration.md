# Stripe Subscription Payments

Nimbus uses Stripe Checkout for subscription payments with two tiers: **Free** (default) and **Pro** ($15/month).

## Documents

| Document | Audience | Description |
|----------|----------|-------------|
| [01-technical-spec.md](01-technical-spec.md) | AI coding agent | Complete implementation spec with exact file paths, code, and line numbers. Self-contained — an agent can implement this without asking questions. |
| [02-manual-setup-guide.md](02-manual-setup-guide.md) | Developer (you) | Step-by-step instructions for Stripe Dashboard setup, environment variables, deployment, and testing. |

## Quick Summary

- **Free tier:** Default for all users. $15/month AI usage cap. Recording continues when limit hit (soft block) but AI analysis pauses.
- **Pro tier:** $15/month. $50/month AI usage cap. Managed via Stripe.
- **Payment flow:** "Upgrade to Pro" button → Stripe Checkout in browser → webhook updates DB → app detects change on focus.
- **Cancellation:** "Manage" button → Stripe Customer Portal → cancel at period end → webhook reverts to Free.
- **No free trial.** The free tier is the trial.

## Implementation Order

1. Developer: Create Stripe account, product, and price (manual setup guide Steps 1-3)
2. Agent: Implement all code changes (technical spec Sections 1-15)
3. Developer: Configure webhook, set env vars, run migration, deploy (manual setup guide Steps 4-11)
4. Developer: Test the full flow (manual setup guide Step 11)
