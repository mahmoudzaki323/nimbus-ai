# How to Update AI Cost Caps

AI cost caps control the **maximum amount Nimbus pays AI providers (Gemini/Grok) per user per month**. These are NOT charges to users — they protect your unit economics by capping how much AI usage each tier can consume.

## Current Defaults

| Tier | Cost Cap | What It Means |
|------|----------|---------------|
| **Free** | 200 cents ($2/mo) | Free users get $2 worth of AI calls before being cut off |
| **Pro** | 600 cents ($6/mo) | Pro users ($15/mo subscription) get $6 of AI — ~60% gross margin |

## How to Change Limits (No Deploy Required)

Use AWS SSM Parameter Store. Changes propagate within **5 minutes** (in-memory cache TTL).

### Set limits for dev environment

```bash
# Free tier cap
aws ssm put-parameter \
  --name /nimbus/dev/free-monthly-limit-cents \
  --value 200 \
  --type String \
  --overwrite

# Pro tier cap
aws ssm put-parameter \
  --name /nimbus/dev/pro-monthly-limit-cents \
  --value 600 \
  --type String \
  --overwrite
```

### Set limits for production

```bash
# Free tier cap
aws ssm put-parameter \
  --name /nimbus/prod/free-monthly-limit-cents \
  --value 200 \
  --type String \
  --overwrite

# Pro tier cap
aws ssm put-parameter \
  --name /nimbus/prod/pro-monthly-limit-cents \
  --value 600 \
  --type String \
  --overwrite
```

### Verify current values

```bash
aws ssm get-parameter --name /nimbus/dev/free-monthly-limit-cents
aws ssm get-parameter --name /nimbus/dev/pro-monthly-limit-cents
aws ssm get-parameter --name /nimbus/prod/free-monthly-limit-cents
aws ssm get-parameter --name /nimbus/prod/pro-monthly-limit-cents
```

## How the Fallback Chain Works

When the backend needs a plan's cost cap, it checks three sources in order:

1. **SSM Parameter Store** (5-min cache) — first priority, changeable without deploy
2. **Environment variable** (`FREE_MONTHLY_LIMIT_CENTS` / `PRO_MONTHLY_LIMIT_CENTS`) — set in `serverless.yml`, requires deploy to change
3. **Hardcoded default** in `backend/src/lib/subscription.ts` — last resort

If SSM parameters haven't been created yet, the system gracefully falls through to env vars or hardcoded defaults. No errors.

## What Happens When a User Hits Their Cap

1. `POST /ai/proxy` returns **429** with `{ error: "quota_exceeded", periodEnd: "..." }`
2. Desktop app pauses AI analysis (recording continues, just no new AI insights)
3. UI shows "Limit Reached" badge in Settings > Account
4. Free users see an "Upgrade to Pro" button
5. Usage resets at the start of the next billing period (1st of month for free, Stripe billing cycle for pro)

## Margin Calculator

To figure out what cap to set for Pro:

```
Pro subscription price:     $15/month
Desired gross margin:       X%
Max AI cost per pro user:   $15 × (1 - X/100)

Examples:
  50% margin → $15 × 0.50 = $7.50 → set value to 750
  60% margin → $15 × 0.40 = $6.00 → set value to 600
  70% margin → $15 × 0.30 = $4.50 → set value to 450
```

## Notes

- Values are in **cents** (e.g., 600 = $6.00)
- SSM parameters are **per stage** (`/nimbus/dev/...`, `/nimbus/prod/...`)
- `--type String` is required when creating a parameter for the first time
- `--overwrite` is required when updating an existing parameter
- Changes take up to 5 minutes to take effect (SSM cache TTL in `backend/src/lib/ssm.ts`)
- SSM Standard parameters are free (no AWS cost)
