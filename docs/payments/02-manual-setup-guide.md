# Stripe Setup — Manual Steps

> These are the steps **you** (the developer) need to do manually. The coding agent handles all the code changes described in `01-technical-spec.md`. This guide covers Stripe Dashboard configuration, environment variables, and deployment.

---

## Step 1: Create a Stripe Account

If you don't already have one:

1. Go to [https://dashboard.stripe.com/register](https://dashboard.stripe.com/register)
2. Create an account
3. You'll start in **test mode** (toggle in top-right). Stay in test mode until everything works.

---

## Step 2: Create the Pro Product & Price

1. Go to **Products** in the Stripe Dashboard → [https://dashboard.stripe.com/products](https://dashboard.stripe.com/products)
2. Click **+ Add product**
3. Fill in:
   - **Name:** `Nimbus Pro`
   - **Description:** `Nimbus Pro subscription — higher AI usage limits`
4. Under **Pricing**, click **Add price**:
   - **Model:** Standard pricing
   - **Price:** `$15.00`
   - **Billing period:** `Monthly`
   - **Currency:** USD
5. Click **Save product**
6. On the product page, find the Price you just created. Copy its **Price ID** (starts with `price_`). You'll need this for `STRIPE_PRO_PRICE_ID`.

---

## Step 3: Get Your API Keys

1. Go to **Developers → API keys** → [https://dashboard.stripe.com/apikeys](https://dashboard.stripe.com/apikeys)
2. Copy your **Secret key** (starts with `sk_test_` in test mode)
3. This is your `STRIPE_SECRET_KEY`

---

## Step 4: Configure the Customer Portal

1. Go to **Settings → Billing → Customer portal** → [https://dashboard.stripe.com/settings/billing/portal](https://dashboard.stripe.com/settings/billing/portal)
2. Enable these features:
   - **Update payment method** — ON
   - **Cancel subscription** — ON (set to "Cancel immediately" or "At end of billing period" — recommend "At end of billing period")
   - **Update subscription** — OFF (we only have one plan)
   - **Invoice history** — ON (optional, nice to have)
3. Click **Save**

---

## Step 5: Deploy the Backend (First Time)

Before setting up webhooks, deploy the code so the webhook endpoint exists:

```bash
cd backend

# Source environment variables (add Stripe vars to your .env first — see Step 6)
export $(grep -v '^#' ../.env | grep -v '^$' | xargs)

# Deploy to dev
npm run deploy:dev
```

After deploy, note the API Gateway URL from the output. It will look like:
```
https://xxxxxxxxxx.execute-api.us-east-2.amazonaws.com/dev
```

---

## Step 6: Create the Webhook

1. Go to **Developers → Webhooks** → [https://dashboard.stripe.com/webhooks](https://dashboard.stripe.com/webhooks)
2. Click **+ Add endpoint**
3. **Endpoint URL:** `https://YOUR-API-GATEWAY-URL/dev/webhooks/stripe`
   - Replace `YOUR-API-GATEWAY-URL` with your actual API Gateway URL from Step 5
   - Replace `dev` with `staging` or `prod` for other environments
4. **Select events to listen to** — click "Select events" and add:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
5. Click **Add endpoint**
6. On the webhook endpoint page, click **Reveal** under "Signing secret"
7. Copy the signing secret (starts with `whsec_`). This is your `STRIPE_WEBHOOK_SECRET`.

---

## Step 7: Create Success/Cancel Pages

After Stripe Checkout completes, users are redirected to a success or cancel URL. These are simple static pages.

**Option A: S3 Static Hosting (recommended)**

Create two simple HTML files and upload to S3 (or any static hosting):

**success.html:**
```html
<!DOCTYPE html>
<html>
<head><title>Payment Successful</title></head>
<body style="font-family: system-ui; text-align: center; padding: 80px 20px;">
  <h1>Payment Successful!</h1>
  <p>Your Nimbus Pro subscription is now active.</p>
  <p>You can close this tab and return to the Nimbus app.</p>
</body>
</html>
```

**cancel.html:**
```html
<!DOCTYPE html>
<html>
<head><title>Payment Canceled</title></head>
<body style="font-family: system-ui; text-align: center; padding: 80px 20px;">
  <h1>Payment Canceled</h1>
  <p>No charges were made. You can close this tab and return to Nimbus.</p>
</body>
</html>
```

Upload these to your S3 bucket or any URL and use those URLs for `STRIPE_SUCCESS_URL` and `STRIPE_CANCEL_URL`.

**Option B: Use placeholder URLs for now**

Set both to any valid URL (even `https://google.com`) during development. You can update them later.

---

## Step 8: Set Environment Variables

Add these to your `.env` file:

```bash
# Stripe
STRIPE_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxxxxxxx          # From Step 3
STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxxxxxxxxxx        # From Step 6
STRIPE_PRO_PRICE_ID=price_xxxxxxxxxxxxxxxxxxxxx          # From Step 2
STRIPE_SUCCESS_URL=https://your-domain.com/success.html  # From Step 7
STRIPE_CANCEL_URL=https://your-domain.com/cancel.html    # From Step 7
```

---

## Step 9: Run the Prisma Migration

After the agent has modified `prisma/schema.prisma`:

```bash
# From the project root
npm run db:migrate -- --name add_stripe_fields
```

This adds the `stripe_customer_id` and `stripe_subscription_id` columns to the `users` table.

---

## Step 10: Redeploy the Backend

```bash
cd backend
export $(grep -v '^#' ../.env | grep -v '^$' | xargs)
npm run deploy:dev
```

---

## Step 11: Test the Full Flow

### Test with Stripe CLI (webhook testing)

1. Install the Stripe CLI: [https://stripe.com/docs/stripe-cli](https://stripe.com/docs/stripe-cli)
2. Login: `stripe login`
3. Forward webhooks to your local/deployed endpoint:
   ```bash
   # For local testing with serverless-offline:
   stripe listen --forward-to http://localhost:3001/dev/webhooks/stripe

   # For deployed endpoint:
   stripe listen --forward-to https://YOUR-API-GATEWAY-URL/dev/webhooks/stripe
   ```
4. Trigger a test event:
   ```bash
   stripe trigger checkout.session.completed
   ```

### Test in the Electron app

1. Run the app: `npm run dev`
2. Sign in
3. Go to Settings → Account
4. Click **Upgrade to Pro** — should open Stripe Checkout in your browser
5. Use test card: `4242 4242 4242 4242`, any future expiry, any CVC, any ZIP
6. Complete payment
7. Return to the Nimbus app — should see "Pro" badge and toast notification
8. Click **Manage** — should open Stripe Customer Portal
9. Cancel the subscription in the portal
10. Return to app — should show "Cancels [date]"

### Test card numbers (Stripe test mode)

| Card Number | Scenario |
|-------------|----------|
| `4242 4242 4242 4242` | Successful payment |
| `4000 0000 0000 3220` | Requires 3D Secure authentication |
| `4000 0000 0000 0002` | Card declined |
| `4000 0000 0000 0341` | Attaching the card to a customer fails |

---

## Step 12: Go Live

When ready for production:

1. Toggle Stripe Dashboard out of test mode (top-right toggle)
2. Get **live** API keys (they start with `sk_live_` instead of `sk_test_`)
3. Create a **new webhook endpoint** for production with the same events
4. Get the **live** webhook signing secret
5. Update your production `.env` with live keys
6. Create the **same product/price** in live mode (or use Stripe's test→live migration)
7. Deploy to production:
   ```bash
   cd backend
   export $(grep -v '^#' ../.env | grep -v '^$' | xargs)
   npm run deploy:prod
   ```

**Important:** Test mode and live mode are completely separate in Stripe. Products, prices, customers, and webhooks created in test mode do NOT exist in live mode. You need to recreate them.

---

## Environment Variables Reference

| Variable | Example | Where to find it |
|----------|---------|-------------------|
| `STRIPE_SECRET_KEY` | `sk_test_abc123...` | Dashboard → Developers → API keys |
| `STRIPE_WEBHOOK_SECRET` | `whsec_abc123...` | Dashboard → Developers → Webhooks → your endpoint → Signing secret |
| `STRIPE_PRO_PRICE_ID` | `price_abc123...` | Dashboard → Products → Nimbus Pro → Price section |
| `STRIPE_SUCCESS_URL` | `https://nimbusai.cloud/payment/success` | URL you host (Step 7) |
| `STRIPE_CANCEL_URL` | `https://nimbusai.cloud/payment/cancel` | URL you host (Step 7) |
